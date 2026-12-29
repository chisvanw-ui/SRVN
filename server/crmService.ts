import { createHash } from 'node:crypto';
import { FieldValue, FieldPath, type Firestore, type Transaction, type DocumentReference } from 'firebase-admin/firestore';
import type { Customer, RoleId } from '../src/domain/types.ts';
import { ROLE_PERMISSIONS } from '../src/domain/rbac.ts';
import { buildWorkspaceStoredRecord, workspaceDocId, type WorkspaceStoredRecord } from '../src/domain/workspaceAccess.ts';
import { normalizeCustomerCountry, normalizeCustomerTaxIdentity, CustomerIdentityError, type CustomerTaxIdentity } from '../src/domain/customerIdentity.ts';
import { isCustomerTransferPending, type CustomerTaxMatch, type CustomerTaxLookupResult, type CustomerTransferAction, type CustomerTransferLegView, type CustomerTransferRequestView, type CustomerTransferStatus, type CustomerTransferType } from '../src/domain/customerTransfers.ts';
import type { ApiIdentity } from './firebaseAuth.ts';
import { getServerDb } from './firebaseAdmin.ts';
import { ApiError } from './requestControl.ts';

type Json = Record<string, unknown>;
type Staff = { uid: string; name: string; role: RoleId; status: string; managerId: string; admin: boolean };
type Registry = { schemaVersion: 1; key: string; countryCode: string; normalizedTaxCode: string; customerId: string; ownerId: string; revision: number; updatedAt?: unknown };
type RecordAndCustomer = { ref: DocumentReference; storage: WorkspaceStoredRecord; customer: Customer };
type LoadedRegistry = { ref: DocumentReference; data: Registry | null; identity: CustomerTaxIdentity };
type Command = { schemaVersion: 1; actorUid: string; operation: string; fingerprint: string; entityId: string; createdAt: unknown };
interface StoredRequest extends Omit<CustomerTransferRequestView, 'allowedActions'> {
  schemaVersion: 1;
  viewerIds: string[];
  reviewerIds: string[];
  ownerContexts: Record<string, { role: RoleId; managerId: string }>;
  decisionReason?: string;
  staleReason?: string;
  completedBy?: string;
}
type RequestContext = { records: Map<string, RecordAndCustomer>; owners: Map<string, Staff>; staleReason?: string };
const WRITERS: RoleId[] = ['super_admin', 'executive_director', 'sales_manager', 'sales_executive'];
const MAX_DIRECTORY = 500;
const PAGE_SIZE = 30;
const stages = ['NEW', 'QUALIFIED', 'PROPOSAL', 'NEGOTIATION', 'WON', 'LOST'];
const segments = ['VIP', 'ENTERPRISE', 'GROWTH', 'SMB'];
const pending = isCustomerTransferPending;

function fail(status: number, code: string, message: string, details: Json = {}): never { throw new ApiError(status, code, message, details); }
function inputObject(value: unknown): Json {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(400, 'INVALID_INPUT', 'Dữ liệu yêu cầu không hợp lệ.');
  return value as Json;
}
function text(value: unknown, maximum: number, required = false): string {
  if (typeof value !== 'string' || value.length > maximum) fail(400, 'INVALID_INPUT', 'Trường thông tin không hợp lệ hoặc quá dài.');
  const clean = value.trim();
  if (required && !clean) fail(400, 'INVALID_INPUT', 'Vui lòng điền đầy đủ thông tin bắt buộc.');
  return clean;
}
function id(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(value)) fail(400, 'INVALID_ID', 'Mã bản ghi không hợp lệ.');
  return value;
}
function revision(value: unknown): number {
  if (!Number.isInteger(value) || Number(value) < 1) fail(400, 'INVALID_REVISION', 'Cần phiên bản cloud hiện tại của bản ghi.');
  return Number(value);
}
function amount(value: unknown, maximum: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > maximum) fail(400, 'INVALID_INPUT', 'Giá trị số không hợp lệ.');
  return value;
}
function decisionReason(value: unknown, decision: string): string {
  const reason = value === undefined ? '' : text(value, 1000);
  if (['REJECT', 'CANCEL'].includes(decision) && reason.length < 3) fail(400, 'DECISION_REASON_REQUIRED', 'Vui lòng nêu lý do từ 3 đến 1000 ký tự.');
  return reason;
}
function fingerprint(value: unknown): string {
  const stable = (item: unknown): unknown => Array.isArray(item) ? item.map(stable) : item && typeof item === 'object'
    ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b)).map(([key, child]) => [key, stable(child)])) : item;
  return createHash('sha256').update(JSON.stringify(stable(value))).digest('hex');
}
function key(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{16,128}$/.test(value)) fail(400, 'IDEMPOTENCY_REQUIRED', 'Cần mã thao tác hợp lệ để thử lại an toàn.');
  return value;
}
function taxIdentity(taxCode: unknown, country: unknown): CustomerTaxIdentity | null {
  try { return normalizeCustomerTaxIdentity(text(taxCode, 120), text(country, 80, true)); }
  catch (error) { if (error instanceof CustomerIdentityError) fail(400, error.code, error.message); throw error; }
}
function countryCode(country: unknown): string {
  try { return normalizeCustomerCountry(text(country, 80, true)); }
  catch (error) { if (error instanceof CustomerIdentityError) fail(400, error.code, error.message); throw error; }
}
function profile(uid: string, data: Json | undefined, admin = false): Staff | null {
  if (!data || data.uid !== uid || typeof data.role !== 'string' || !Object.hasOwn(ROLE_PERMISSIONS, data.role)) return null;
  return { uid, role: data.role as RoleId, name: typeof data.displayName === 'string' ? data.displayName.slice(0, 120) : 'Staff',
    status: typeof data.status === 'string' ? data.status : '', managerId: typeof data.managerId === 'string' ? data.managerId : '', admin };
}
function globalStaff(actor: Staff): boolean { return actor.role === 'executive_director' || actor.role === 'super_admin' && actor.admin; }
function ownTeam(actor: Staff, owner: Staff): boolean {
  return actor.uid === owner.uid || actor.role === 'sales_manager' && owner.role === 'sales_executive' && owner.managerId === actor.uid;
}
function canRead(actor: Staff, owner: Staff): boolean {
  return globalStaff(actor) || ['pricing_ops', 'finance_controller'].includes(actor.role) || ownTeam(actor, owner);
}
function canWrite(actor: Staff, owner: Staff): boolean { return WRITERS.includes(actor.role) && (globalStaff(actor) || ownTeam(actor, owner)); }
function canReview(actor: Staff, request: StoredRequest, owners: Map<string, Staff>): boolean {
  if (actor.status !== 'ACTIVE' || request.requesterId === actor.uid || request.participantIds.includes(actor.uid) || !request.reviewerIds.includes(actor.uid)) return false;
  return globalStaff(actor) || actor.role === 'sales_manager' && [...owners.values()].every((owner) => ownTeam(actor, owner));
}
function ensureWriter(actor: Staff): void { if (!WRITERS.includes(actor.role)) fail(403, 'CRM_WRITE_FORBIDDEN', 'Vai trò hiện tại không được thay đổi khách hàng.'); }
function ensureOwner(owner: Staff | null): asserts owner is Staff {
  if (!owner || owner.status !== 'ACTIVE' || !WRITERS.includes(owner.role) || owner.role === 'super_admin' && !owner.admin) fail(409, 'CUSTOMER_OWNER_INACTIVE', 'Người phụ trách cần đang hoạt động và có vai trò kinh doanh hợp lệ.');
}

class Context {
  readonly people = new Map<string, Staff | null>();
  private readonly customers = new Map<string, RecordAndCustomer | null>();
  readonly db: Firestore;
  readonly tx: Transaction;
  readonly identity: ApiIdentity;
  constructor(db: Firestore, tx: Transaction, identity: ApiIdentity) { this.db = db; this.tx = tx; this.identity = identity; }
  async person(uid: string): Promise<Staff | null> {
    if (this.people.has(uid)) return this.people.get(uid)!;
    const snap = await this.tx.get(this.db.doc(`users/${id(uid)}`));
    let person = profile(uid, snap.data());
    if (person?.role === 'super_admin') {
      const marker = await this.tx.get(this.db.doc(`admins/${uid}`));
      person = { ...person, admin: marker.exists && marker.get('uid') === uid };
    }
    this.people.set(uid, person);
    return person;
  }
  async actor(): Promise<Staff> {
    if (!Number.isFinite(this.identity.tokenExpiresAt) || this.identity.tokenExpiresAt <= Date.now()) fail(401, 'AUTH_INVALID', 'Phiên đăng nhập đã hết hạn.');
    const actor = await this.person(this.identity.uid);
    if (!actor || actor.status !== 'ACTIVE' || actor.role === 'super_admin' && !actor.admin) fail(403, 'MEMBERSHIP_INACTIVE', 'Quyền thành viên không còn hợp lệ.');
    if (!ROLE_PERMISSIONS[actor.role].includes('crm:view')) fail(403, 'CRM_READ_FORBIDDEN', 'Vai trò hiện tại không được xem CRM.');
    const [workspace, registry] = await this.tx.getAll(this.db.doc('settings/workspace_sync'), this.db.doc('settings/customer_identity'));
    if (workspace.get('schemaVersion') !== 2 || workspace.get('migrationCompleted') !== true || registry.get('schemaVersion') !== 1 || registry.get('migrationCompleted') !== true) {
      fail(503, 'CUSTOMER_IDENTITY_MIGRATION_REQUIRED', 'Danh mục mã số thuế chưa được đối soát và bật đồng bộ. Liên hệ Admin trước khi thay đổi khách hàng.');
    }
    return actor;
  }
  async customer(customerId: string, missingAllowed = false): Promise<RecordAndCustomer | null> {
    if (this.customers.has(customerId)) {
      const cached = this.customers.get(customerId)!;
      if (!cached && !missingAllowed) fail(404, 'CUSTOMER_NOT_FOUND', 'Khách hàng không còn tồn tại.');
      return cached;
    }
    const ref = this.db.doc(`workspace_records/${workspaceDocId('customer', id(customerId))}`);
    const snap = await this.tx.get(ref);
    const data = snap.data();
    if (!data || data.deleted === true) {
      this.customers.set(customerId, null);
      if (missingAllowed) return null;
      fail(404, 'CUSTOMER_NOT_FOUND', 'Khách hàng không còn tồn tại.');
    }
    if (data.schemaVersion !== 2 || data.kind !== 'customer' || data.entityId !== customerId || !data.payload || data.payload.id !== customerId || data.ownerId !== data.payload.ownerId || !Number.isInteger(data.revision) || data.revision < 1) {
      fail(503, 'CUSTOMER_RECORD_INVALID', 'Hồ sơ khách hàng cần được đối soát trước khi thay đổi.');
    }
    const record = { ref, storage: data as WorkspaceStoredRecord, customer: data.payload as Customer };
    this.customers.set(customerId, record);
    return record;
  }
  async registry(identity: CustomerTaxIdentity): Promise<LoadedRegistry> {
    const ref = this.db.doc(`customer_tax_identities/${identity.key}`);
    const snap = await this.tx.get(ref);
    const data = snap.exists ? snap.data() as Registry : null;
    if (data && (data.schemaVersion !== 1 || data.key !== identity.key || data.countryCode !== identity.countryCode || data.normalizedTaxCode !== identity.normalizedTaxCode || !Number.isInteger(data.revision) || data.revision < 1 || !/^[a-zA-Z0-9_-]{1,128}$/.test(data.customerId) || !/^[a-zA-Z0-9_-]{1,128}$/.test(data.ownerId))) {
      fail(503, 'CUSTOMER_IDENTITY_INCONSISTENT', 'Danh mục mã số thuế cần được đối soát.');
    }
    return { ref, data, identity };
  }
  async currentRegistry(record: RecordAndCustomer): Promise<LoadedRegistry | null> {
    let identity: CustomerTaxIdentity | null;
    try { identity = normalizeCustomerTaxIdentity(record.customer.taxCode, record.customer.country); }
    catch { fail(503, 'CUSTOMER_IDENTITY_INCONSISTENT', 'Mã số thuế hiện tại cần được đối soát.'); }
    if (!identity) return null;
    const claim = await this.registry(identity);
    if (!claim.data || claim.data.customerId !== record.customer.id || claim.data.ownerId !== record.customer.ownerId) fail(503, 'CUSTOMER_IDENTITY_INCONSISTENT', 'Hồ sơ khách hàng chưa khớp danh mục mã số thuế.');
    return claim;
  }
}

function publicStorage(storage: WorkspaceStoredRecord): WorkspaceStoredRecord { return JSON.parse(JSON.stringify(storage)) as WorkspaceStoredRecord; }
function result(record: RecordAndCustomer) { return { customer: record.customer, storage: publicStorage(record.storage) }; }
function recordFor(customer: Customer, actor: Staff, previous?: WorkspaceStoredRecord): WorkspaceStoredRecord {
  return buildWorkspaceStoredRecord('customer', customer.id, JSON.stringify(customer), { uid: actor.uid, name: actor.name, role: actor.role, isAdmin: actor.admin }, false, previous);
}
function saveCustomer(context: Context, record: RecordAndCustomer): void {
  context.tx.set(record.ref, { ...record.storage, updatedAt: FieldValue.serverTimestamp() });
}
function saveClaim(context: Context, claim: LoadedRegistry, customer: Customer): void {
  context.tx.set(claim.ref, { schemaVersion: 1, ...claim.identity, customerId: customer.id, ownerId: customer.ownerId,
    revision: (claim.data?.revision || 0) + 1, updatedAt: FieldValue.serverTimestamp() });
}
function audit(context: Context, actor: Staff, event: string, entityId: string, summary: string, suffix: string): void {
  const auditId = `crm_${fingerprint([entityId, event, suffix]).slice(0, 48)}`;
  context.tx.create(context.db.doc(`audit_logs/${auditId}`), {
    actorUid: actor.uid, actorName: actor.name, actorRole: actor.role, module: 'crm', action: event,
    entityId, summary: summary.slice(0, 1600), severity: 'INFO', createdAt: FieldValue.serverTimestamp(),
  });
}
async function command(context: Context, operation: string, input: unknown, idempotencyKey: unknown) {
  const commandKey = key(idempotencyKey);
  const ref = context.db.doc(`customer_commands/${fingerprint([context.identity.uid, commandKey])}`);
  const snap = await context.tx.get(ref);
  const hash = fingerprint({ operation, input });
  const receipt = snap.exists ? snap.data() as Command : null;
  if (receipt && (receipt.actorUid !== context.identity.uid || receipt.operation !== operation || receipt.fingerprint !== hash)) fail(409, 'IDEMPOTENCY_CONFLICT', 'Mã thao tác đã dùng cho nội dung khác.');
  return { ref, receipt, hash, save: (entityId: string) => context.tx.create(ref, { schemaVersion: 1, actorUid: context.identity.uid, operation, fingerprint: hash, entityId, createdAt: FieldValue.serverTimestamp() }) };
}
function match(record: RecordAndCustomer, owner: Staff, actor: Staff): CustomerTaxMatch {
  const visible = canRead(actor, owner);
  return { customerId: record.customer.id, taxCode: record.customer.taxCode, country: record.customer.country,
    ownerId: owner.uid, ownerName: owner.name, revision: record.storage.revision, canOpen: visible,
    canRequest: WRITERS.includes(actor.role) && owner.uid !== actor.uid && owner.status === 'ACTIVE' && WRITERS.includes(owner.role)
      && (owner.role !== 'super_admin' || owner.admin) && (actor.role !== 'sales_manager' || canWrite(actor, owner)),
    ...(visible ? { code: record.customer.code, companyName: record.customer.companyName } : {}) };
}
async function duplicate(context: Context, actor: Staff, claim: LoadedRegistry): Promise<never> {
  if (!claim.data) fail(503, 'CUSTOMER_IDENTITY_INCONSISTENT', 'Danh mục mã số thuế chưa nhất quán.');
  const record = (await context.customer(claim.data.customerId))!;
  const owner = await context.person(record.customer.ownerId);
  if (!owner || owner.uid !== claim.data.ownerId) fail(503, 'CUSTOMER_IDENTITY_INCONSISTENT', 'Danh mục mã số thuế chưa nhất quán.');
  const current = await context.currentRegistry(record);
  if (current?.identity.key !== claim.identity.key) fail(503, 'CUSTOMER_IDENTITY_INCONSISTENT', 'Danh mục mã số thuế chưa nhất quán.');
  fail(409, 'DUPLICATE_TAX_CODE', 'Mã số thuế này đã có khách hàng phụ trách. Hãy mở hồ sơ hoặc gửi yêu cầu chuyển/hoán đổi.', { collision: match(record, owner, actor) });
}

async function loadRequest(context: Context, requestId: string): Promise<StoredRequest> {
  const snap = await context.tx.get(context.db.doc(`customer_transfer_requests/${id(requestId)}`));
  if (!snap.exists) fail(404, 'CUSTOMER_REQUEST_NOT_FOUND', 'Yêu cầu chuyển khách hàng không tồn tại.');
  return validateRequest(snap.data(), requestId);
}

function validateRequest(data: Json | undefined, requestId: string): StoredRequest {
  const request = data as unknown as StoredRequest;
  if (request.schemaVersion !== 1 || request.id !== requestId || !['TRANSFER', 'SWAP'].includes(request.type)
      || !Array.isArray(request.legs) || request.legs.length !== (request.type === 'SWAP' ? 2 : 1)
      || !Array.isArray(request.participantIds) || new Set(request.participantIds).size !== 2
      || !Array.isArray(request.consentIds) || request.consentIds.some((uid) => !request.participantIds.includes(uid))
      || !Array.isArray(request.viewerIds) || !Array.isArray(request.reviewerIds) || !request.ownerContexts
      || !Number.isInteger(request.revision) || request.revision < 1
      || !['WAITING_CONSENT','PENDING_APPROVAL','APPROVED','REJECTED','CANCELLED','STALE'].includes(request.status)) {
    fail(503, 'CUSTOMER_REQUEST_INVALID', 'Yêu cầu cần được đối soát trước khi xử lý.');
  }
  return request;
}

async function validManager(context: Context, owner: Staff): Promise<boolean> {
  if (!owner.managerId) return true;
  if (owner.managerId === owner.uid || !/^[a-zA-Z0-9_-]{1,128}$/.test(owner.managerId)) return false;
  const manager = await context.person(owner.managerId);
  if (!manager || manager.status !== 'ACTIVE' || manager.role === 'super_admin' && !manager.admin) return false;
  return owner.role === 'sales_executive' ? manager.role === 'sales_manager'
    : owner.role === 'sales_manager' ? globalStaff(manager) : true;
}

async function requestContext(context: Context, request: StoredRequest): Promise<RequestContext> {
  const owners = new Map<string, Staff>();
  const records = new Map<string, RecordAndCustomer>();
  let staleReason: string | undefined;
  for (const uid of request.participantIds) {
    const owner = await context.person(uid);
    const expected = request.ownerContexts[uid];
    if (owner) owners.set(uid, owner);
    if (!owner || owner.status !== 'ACTIVE' || !WRITERS.includes(owner.role) || owner.role === 'super_admin' && !owner.admin
        || !expected || expected.role !== owner.role || expected.managerId !== owner.managerId || !await validManager(context, owner)) {
      staleReason ||= 'PARTICIPANT_CHANGED';
    }
  }
  for (const leg of request.legs) {
    const record = await context.customer(leg.customerId, true);
    if (!record) { staleReason ||= 'CUSTOMER_REMOVED'; continue; }
    records.set(leg.customerId, record);
    const currentOwner = await context.person(record.customer.ownerId);
    if (currentOwner) owners.set(currentOwner.uid, currentOwner);
    if (record.customer.ownerId !== leg.fromOwnerId || record.storage.revision !== leg.expectedRevision) staleReason ||= 'CUSTOMER_CHANGED';
  }
  const requester = await context.person(request.requesterId);
  if (!requester || requester.status !== 'ACTIVE' || !WRITERS.includes(requester.role) || requester.role === 'super_admin' && !requester.admin
      || !request.participantIds.includes(requester.uid) && !(globalStaff(requester) || requester.role === 'sales_manager' && [...owners.values()].every((owner) => canWrite(requester, owner)))) {
    staleReason ||= 'REQUESTER_CHANGED';
  }
  return { records, owners, ...(staleReason ? { staleReason } : {}) };
}

function mayViewRequest(actor: Staff, request: StoredRequest, current: RequestContext): boolean {
  if (!request.viewerIds.includes(actor.uid)) return false;
  if (request.participantIds.includes(actor.uid)) return true;
  if (globalStaff(actor)) return true;
  return actor.role === 'sales_manager' && current.records.size === request.legs.length
    && request.participantIds.every((uid) => current.owners.has(uid))
    && [...current.owners.values()].every((owner) => canWrite(actor, owner));
}

function allowedActions(actor: Staff, request: StoredRequest, current: RequestContext): CustomerTransferAction[] {
  if (!pending(request.status) || current.staleReason || !mayViewRequest(actor, request, current)) return [];
  const actions: CustomerTransferAction[] = [];
  if (request.status === 'WAITING_CONSENT' && request.participantIds.includes(actor.uid)) {
    if (!request.consentIds.includes(actor.uid)) actions.push('ACCEPT');
    actions.push('REJECT');
  }
  if (request.status === 'PENDING_APPROVAL' && canReview(actor, request, current.owners)) actions.push('APPROVE', 'REJECT');
  if (request.requesterId === actor.uid) actions.push('CANCEL');
  return actions;
}

function requestView(actor: Staff, request: StoredRequest, current: RequestContext): CustomerTransferRequestView {
  return {
    id: request.id, type: request.type, requesterId: request.requesterId,
    participantIds: [...request.participantIds], consentIds: [...request.consentIds],
    legs: request.legs.map((leg) => {
      const record = current.records.get(leg.customerId);
      const owner = record ? current.owners.get(record.customer.ownerId) : undefined;
      const visible = globalStaff(actor) || !!owner && canRead(actor, owner);
      return { ...leg, ...(visible ? {} : { customerCode: '', companyName: '' }) };
    }),
    status: request.status, revision: request.revision, reason: request.reason,
    ...(request.decisionReason ? { decisionReason: request.decisionReason } : {}),
    createdAt: request.createdAt, updatedAt: request.updatedAt, allowedActions: allowedActions(actor, request, current),
  };
}

function saveRequest(context: Context, request: StoredRequest): void {
  context.tx.set(context.db.doc(`customer_transfer_requests/${request.id}`), request);
}

function markStale(context: Context, actor: Staff, request: StoredRequest, reason: string): StoredRequest {
  const stale: StoredRequest = { ...request, status: 'STALE', revision: request.revision + 1, updatedAt: new Date().toISOString(), staleReason: reason };
  saveRequest(context, stale);
  audit(context, actor, 'CUSTOMER_REQUEST_STALE', request.id, `Customer request invalidated: ${reason}.`, String(stale.revision));
  return stale;
}

function finishRequest(result: { request: CustomerTransferRequestView; changedCustomerIds?: string[] }) {
  if (result.request.status === 'STALE') fail(409, 'REQUEST_STALE', 'Khách hàng, phân công hoặc quyền thành viên đã thay đổi. Vui lòng tạo yêu cầu mới.', { request: result.request });
  return result;
}

async function reviewers(context: Context, participants: Staff[], requesterId: string): Promise<string[]> {
  const directory = await context.tx.get(context.db.collection('users').limit(MAX_DIRECTORY + 1));
  if (directory.size > MAX_DIRECTORY) fail(503, 'CRM_DIRECTORY_LIMIT', 'Cần cấu hình danh mục người duyệt trước khi tiếp tục.');
  const result: string[] = [];
  for (const doc of directory.docs) {
    let staff = profile(doc.id, doc.data());
    if (!staff || staff.status !== 'ACTIVE' || staff.uid === requesterId || participants.some((person) => person.uid === staff!.uid)) continue;
    if (staff.role === 'super_admin') {
      const marker = await context.tx.get(context.db.doc(`admins/${staff.uid}`));
      staff = { ...staff, admin: marker.exists && marker.get('uid') === staff.uid };
    }
    context.people.set(staff.uid, staff);
    if (globalStaff(staff) || staff.role === 'sales_manager' && participants.every((owner) => ownTeam(staff!, owner))) result.push(staff.uid);
  }
  return result.sort();
}

function requireLookupProof(actor: Staff, owner: Staff, record: RecordAndCustomer, proof: CustomerTaxIdentity | null): void {
  if (canRead(actor, owner)) return;
  let actual: CustomerTaxIdentity | null;
  try { actual = normalizeCustomerTaxIdentity(record.customer.taxCode, record.customer.country); } catch { actual = null; }
  if (!proof || !actual || proof.key !== actual.key) fail(403, 'CUSTOMER_LOOKUP_REQUIRED', 'Hãy tra cứu chính xác mã số thuế trước khi yêu cầu khách hàng ngoài phạm vi.');
}

function leg(record: RecordAndCustomer, owner: Staff, target: Staff): CustomerTransferLegView {
  return { customerId: record.customer.id, customerCode: record.customer.code, companyName: record.customer.companyName,
    taxCode: record.customer.taxCode, country: record.customer.country, fromOwnerId: owner.uid, fromOwnerName: owner.name,
    toOwnerId: target.uid, toOwnerName: target.name, expectedRevision: record.storage.revision };
}

function parseCursor(value: unknown, pendingOnly: boolean): { createdAt: string; id: string } | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || value.length > 600 || !/^[a-zA-Z0-9_-]+$/.test(value)) fail(400, 'INVALID_CURSOR', 'Trang yêu cầu không hợp lệ.');
  try {
    const parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
    if (parsed.pendingOnly !== pendingOnly || typeof parsed.createdAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(parsed.createdAt) || !/^[a-zA-Z0-9_-]{1,128}$/.test(parsed.id)) throw new Error('Invalid cursor');
    return { createdAt: parsed.createdAt, id: parsed.id };
  } catch { fail(400, 'INVALID_CURSOR', 'Trang yêu cầu không hợp lệ.'); }
}

export class CrmService {
  private readonly database: () => Firestore;
  constructor(database: () => Firestore = getServerDb) { this.database = database; }
  private async transaction<T>(identity: ApiIdentity, work: (context: Context, actor: Staff) => Promise<T>): Promise<T> {
    const db = this.database();
    return db.runTransaction(async (tx) => { const context = new Context(db, tx, identity); return work(context, await context.actor()); });
  }
  async taxCheck(identity: ApiIdentity, body: unknown): Promise<CustomerTaxLookupResult> {
    const input = inputObject(body);
    const normalized = taxIdentity(input.taxCode, input.country);
    const exclude = input.excludeCustomerId ? id(input.excludeCustomerId) : '';
    return this.transaction(identity, async (context, actor) => {
      if (exclude) {
        const excluded = (await context.customer(exclude))!;
        const owner = await context.person(excluded.customer.ownerId);
        if (!owner || !canWrite(actor, owner)) fail(403, 'CUSTOMER_SCOPE_FORBIDDEN', 'Không được loại trừ khách hàng ngoài phạm vi phụ trách.');
      }
      if (!normalized) return { status: 'UNIDENTIFIED', identity: null, matches: [] };
      const claim = await context.registry(normalized);
      if (!claim.data) return { status: 'AVAILABLE', identity: normalized, matches: [] };
      const record = (await context.customer(claim.data.customerId))!;
      const owner = await context.person(record.customer.ownerId);
      if (!owner || owner.uid !== claim.data.ownerId) fail(503, 'CUSTOMER_IDENTITY_INCONSISTENT', 'Danh mục mã số thuế chưa nhất quán.');
      const current = await context.currentRegistry(record);
      if (current?.identity.key !== claim.identity.key) fail(503, 'CUSTOMER_IDENTITY_INCONSISTENT', 'Danh mục mã số thuế chưa nhất quán.');
      return record.customer.id === exclude ? { status: 'AVAILABLE', identity: normalized, matches: [] }
        : { status: 'DUPLICATE', identity: normalized, matches: [match(record, owner, actor)] };
    });
  }
  async summary(identity: ApiIdentity, customerId: string): Promise<CustomerTaxMatch> {
    return this.transaction(identity, async (context, actor) => {
      const record = (await context.customer(customerId))!;
      const owner = await context.person(record.customer.ownerId);
      if (!owner || !canRead(actor, owner)) fail(403, 'CUSTOMER_SCOPE_FORBIDDEN', 'Không có quyền mở hồ sơ khách hàng này.');
      return match(record, owner, actor);
    });
  }
  async createCustomer(identity: ApiIdentity, body: unknown) {
    const input = inputObject(body);
    const source = inputObject(input.customer);
    const allowed = ['companyName','taxCode','industry','country','city','segment','stage','isLead','ownerId','ownerName','creditLimitUsd','paymentTermDays','estimatedAnnualRevenueUsd','contacts','nextFollowUpDate'];
    if (Object.keys(source).some((field) => !allowed.includes(field))) fail(400, 'INVALID_CUSTOMER_FIELDS', 'Khách hàng mới có trường không được hỗ trợ.');
    const normalized = taxIdentity(source.taxCode ?? '', source.country);
    const country = countryCode(source.country);
    if (typeof source.stage !== 'string' || !stages.includes(source.stage)
        || typeof source.segment !== 'string' || !segments.includes(source.segment)) fail(400, 'INVALID_INPUT', 'Phân loại khách hàng không hợp lệ.');
    if (!Array.isArray(source.contacts) || source.contacts.length > 30) fail(400, 'INVALID_INPUT', 'Danh sách liên hệ không hợp lệ.');
    const contacts = source.contacts.map((item, index) => {
      const contact = inputObject(item);
      return { id: contact.id ? id(contact.id) : `contact-${index + 1}`, name: text(contact.name ?? '', 120), role: text(contact.role ?? '', 100),
        email: text(contact.email ?? '', 200), phone: text(contact.phone ?? '', 60), primary: contact.primary === true };
    });
    const normalizedInput = { companyName: text(source.companyName, 180, true), taxCode: text(source.taxCode ?? '', 120), country,
      city: text(source.city ?? '', 100), industry: text(source.industry ?? '', 100), segment: source.segment as Customer['segment'], stage: source.stage as Customer['stage'],
      ownerId: source.ownerId ? id(source.ownerId) : identity.uid, contacts,
      creditLimitUsd: amount(source.creditLimitUsd ?? 0, 1e12), paymentTermDays: amount(source.paymentTermDays ?? 0, 3650),
      estimatedAnnualRevenueUsd: amount(source.estimatedAnnualRevenueUsd ?? 0, 1e12),
      ...(source.nextFollowUpDate ? { nextFollowUpDate: text(source.nextFollowUpDate, 40) } : {}) };
    return this.transaction(identity, async (context, actor) => {
      ensureWriter(actor);
      const receipt = await command(context, 'CUSTOMER_CREATE', normalizedInput, input.idempotencyKey);
      if (receipt.receipt) {
        const existing = (await context.customer(receipt.receipt.entityId))!;
        const owner = await context.person(existing.customer.ownerId);
        if (!owner || !canRead(actor, owner)) fail(403, 'CUSTOMER_SCOPE_FORBIDDEN', 'Khách hàng đã chuyển khỏi phạm vi của phiên hiện tại.');
        return result(existing);
      }
      const owner = await context.person(normalizedInput.ownerId); ensureOwner(owner);
      if (!canWrite(actor, owner)) fail(403, 'CUSTOMER_SCOPE_FORBIDDEN', 'Không được tạo khách hàng cho người ngoài phạm vi phụ trách.');
      const claim = normalized ? await context.registry(normalized) : null;
      if (claim?.data) return duplicate(context, actor, claim);
      const customerId = `cust_${fingerprint([actor.uid, key(input.idempotencyKey)]).slice(0, 32)}`;
      const existing = await context.tx.get(context.db.doc(`workspace_records/${workspaceDocId('customer', customerId)}`));
      if (existing.exists) fail(409, 'CUSTOMER_ALREADY_EXISTS', 'Mã khách hàng đã tồn tại hoặc đã được lưu trữ.');
      const customer: Customer = { ...normalizedInput, id: customerId, code: `CUS-${customerId.slice(5).toUpperCase()}`,
        ownerName: owner.name, isLead: normalizedInput.stage !== 'WON', activities: [], contracts: [], createdAt: new Date().toISOString().slice(0, 10) };
      const created = { customer, storage: recordFor(customer, actor), ref: context.db.doc(`workspace_records/${workspaceDocId('customer', customerId)}`) };
      saveCustomer(context, created); if (claim) saveClaim(context, claim, customer);
      receipt.save(customerId); audit(context, actor, 'CUSTOMER_CREATED', customerId, `Created customer ${customer.code}.`, receipt.hash);
      return result(created);
    });
  }
  async updateIdentity(identity: ApiIdentity, customerId: string, body: unknown) {
    const input = inputObject(body); const customerKey = id(customerId);
    const taxCode = text(input.taxCode, 120); const country = countryCode(input.country);
    const normalized = taxIdentity(taxCode, country); const expectedRevision = revision(input.expectedRevision);
    return this.transaction(identity, async (context, actor) => {
      ensureWriter(actor);
      const receipt = await command(context, 'CUSTOMER_IDENTITY', { customerId: customerKey, taxCode, country, expectedRevision }, input.idempotencyKey);
      const record = (await context.customer(customerKey))!; const owner = await context.person(record.customer.ownerId);
      if (!owner || !canWrite(actor, owner)) fail(403, 'CUSTOMER_SCOPE_FORBIDDEN', 'Không được sửa nhận dạng khách hàng ngoài phạm vi.');
      if (receipt.receipt) return result(record);
      if (record.storage.revision !== expectedRevision) fail(409, 'CUSTOMER_REVISION_CONFLICT', 'Khách hàng đã thay đổi. Tải lại trước khi sửa mã số thuế.');
      const oldClaim = await context.currentRegistry(record);
      // Saving an unchanged identity must not invalidate pending transfers, whose
      // consent is bound to this customer revision. Still consume the command key
      // so an uncertain response can be retried without executing another intent.
      if (record.customer.taxCode === taxCode && record.customer.country === country) {
        receipt.save(customerKey);
        return result(record);
      }
      const newClaim = normalized ? oldClaim?.identity.key === normalized.key ? oldClaim : await context.registry(normalized) : null;
      if (newClaim?.data && newClaim.data.customerId !== customerKey) return duplicate(context, actor, newClaim);
      const customer = { ...record.customer, taxCode, country };
      const updated = { ...record, customer, storage: recordFor(customer, actor, record.storage) };
      saveCustomer(context, updated);
      if (oldClaim && oldClaim.identity.key !== newClaim?.identity.key) context.tx.delete(oldClaim.ref);
      if (newClaim) saveClaim(context, newClaim, customer);
      receipt.save(customerKey); audit(context, actor, 'CUSTOMER_IDENTITY_UPDATED', customerKey, 'Updated customer tax identity.', receipt.hash);
      return result(updated);
    });
  }
  async reassign(identity: ApiIdentity, customerId: string, body: unknown) {
    const input = inputObject(body); const customerKey = id(customerId); const newOwnerId = id(input.newOwnerId);
    const expectedRevision = revision(input.expectedRevision); const reason = text(input.reason, 1000, true);
    return this.transaction(identity, async (context, actor) => {
      if (!globalStaff(actor) && actor.role !== 'sales_manager') fail(403, 'CUSTOMER_REASSIGN_FORBIDDEN', 'Chỉ quản lý được chuyển trực tiếp người phụ trách.');
      const receipt = await command(context, 'CUSTOMER_REASSIGN', { customerKey, newOwnerId, expectedRevision, reason }, input.idempotencyKey);
      const record = (await context.customer(customerKey))!;
      const [owner, target] = await Promise.all([context.person(record.customer.ownerId), context.person(newOwnerId)]);
      ensureOwner(target);
      if (!owner || !canWrite(actor, owner) || !canWrite(actor, target)) fail(403, 'CUSTOMER_SCOPE_FORBIDDEN', 'Không được chuyển khách hàng ngoài phạm vi quản lý.');
      if (receipt.receipt) return result(record);
      if (record.storage.revision !== expectedRevision) fail(409, 'CUSTOMER_REVISION_CONFLICT', 'Khách hàng đã thay đổi. Tải lại trước khi chuyển.');
      if (owner.uid === target.uid) fail(400, 'OWNER_UNCHANGED', 'Người phụ trách mới phải khác người hiện tại.');
      const claim = await context.currentRegistry(record);
      const customer = { ...record.customer, ownerId: target.uid, ownerName: target.name };
      const updated = { ...record, customer, storage: recordFor(customer, actor, record.storage) };
      saveCustomer(context, updated); if (claim) saveClaim(context, claim, customer);
      receipt.save(customerKey); audit(context, actor, 'CUSTOMER_REASSIGNED', customerKey, `Reassigned ${record.customer.code}: ${owner.uid} → ${target.uid}. ${reason}`, receipt.hash);
      return result(updated);
    });
  }

  async createRequest(identity: ApiIdentity, body: unknown) {
    const input = inputObject(body);
    if (input.type !== 'TRANSFER' && input.type !== 'SWAP') fail(400, 'INVALID_REQUEST_TYPE', 'Chọn chuyển hoặc hoán đổi khách hàng.');
    const type: CustomerTransferType = input.type;
    const customerId = id(input.customerId); const targetOwnerId = id(input.targetOwnerId);
    const expectedRevision = revision(input.expectedRevision); const reason = text(input.reason, 1000, true);
    const swapCustomerId = type === 'SWAP' ? id(input.swapCustomerId) : '';
    const swapExpectedRevision = type === 'SWAP' ? revision(input.swapExpectedRevision) : null;
    if (swapCustomerId === customerId) fail(400, 'INVALID_SWAP', 'Hai khách hàng hoán đổi phải khác nhau.');
    const lookup = input.lookupTaxCode === undefined ? null : taxIdentity(input.lookupTaxCode, input.lookupCountry);
    const swapLookup = input.swapLookupTaxCode === undefined ? null : taxIdentity(input.swapLookupTaxCode, input.swapLookupCountry);
    const normalizedInput = { type, customerId, targetOwnerId, expectedRevision, swapCustomerId, swapExpectedRevision, reason,
      lookup: lookup?.key || null, swapLookup: swapLookup?.key || null };
    return finishRequest(await this.transaction(identity, async (context, actor) => {
      ensureWriter(actor);
      const receipt = await command(context, 'CUSTOMER_REQUEST_CREATE', normalizedInput, input.idempotencyKey);
      if (receipt.receipt) {
        const existing = await loadRequest(context, receipt.receipt.entityId);
        const current = await requestContext(context, existing);
        if (!mayViewRequest(actor, existing, current)) fail(403, 'CUSTOMER_REQUEST_FORBIDDEN', 'Yêu cầu không còn thuộc phạm vi hiện tại.');
        const updated = pending(existing.status) && current.staleReason ? markStale(context, actor, existing, current.staleReason) : existing;
        return { request: requestView(actor, updated, current) };
      }
      const record = (await context.customer(customerId))!;
      const owner = await context.person(record.customer.ownerId); const target = await context.person(targetOwnerId);
      ensureOwner(owner); ensureOwner(target);
      if (owner.uid === target.uid) fail(400, 'OWNER_UNCHANGED', 'Người nhận phải khác người đang phụ trách.');
      const participants = [owner, target];
      if (actor.role === 'sales_manager' && !participants.every((staff) => canWrite(actor, staff))) {
        fail(403, 'CUSTOMER_SCOPE_FORBIDDEN', 'Quản lý Sales chỉ được tạo yêu cầu trong team mình.');
      }
      if (!participants.some((staff) => staff.uid === actor.uid) && !(globalStaff(actor) || actor.role === 'sales_manager' && participants.every((staff) => canWrite(actor, staff)))) {
        fail(403, 'CUSTOMER_REQUEST_FORBIDDEN', 'Chỉ người liên quan hoặc quản lý trong phạm vi được tạo yêu cầu.');
      }
      requireLookupProof(actor, owner, record, lookup);
      if (record.storage.revision !== expectedRevision) fail(409, 'CUSTOMER_REVISION_CONFLICT', 'Khách hàng đã thay đổi. Tra cứu lại trước khi gửi yêu cầu.');
      if (!await validManager(context, owner) || !await validManager(context, target)) fail(409, 'CUSTOMER_TEAM_INVALID', 'Cơ cấu quản lý cần được cập nhật trước khi chuyển khách hàng.');
      await context.currentRegistry(record);
      const records = new Map<string, RecordAndCustomer>([[customerId, record]]);
      const legs = [leg(record, owner, target)];
      if (type === 'SWAP') {
        const swap = (await context.customer(swapCustomerId))!;
        if (swap.customer.ownerId !== target.uid) fail(409, 'INVALID_SWAP_OWNER', 'Khách hàng đổi lại phải thuộc người nhận.');
        requireLookupProof(actor, target, swap, swapLookup);
        if (swap.storage.revision !== swapExpectedRevision) fail(409, 'CUSTOMER_REVISION_CONFLICT', 'Khách hàng đổi lại đã thay đổi. Tra cứu lại trước khi gửi.');
        await context.currentRegistry(swap);
        records.set(swapCustomerId, swap); legs.push(leg(swap, target, owner));
      }
      const reviewerIds = await reviewers(context, participants, actor.uid);
      if (!reviewerIds.length) fail(409, 'CUSTOMER_APPROVER_REQUIRED', 'Cần quản lý hoặc Admin độc lập, không phải người tạo yêu cầu hay bên giao/nhận, để duyệt.');
      const requestId = `cr_${fingerprint([actor.uid, key(input.idempotencyKey)]).slice(0, 40)}`;
      const existing = await context.tx.get(context.db.doc(`customer_transfer_requests/${requestId}`));
      if (existing.exists) fail(409, 'CUSTOMER_REQUEST_EXISTS', 'Mã yêu cầu đã tồn tại.');
      const now = new Date().toISOString();
      const participantIds = participants.map((staff) => staff.uid);
      const request: StoredRequest = {
        schemaVersion: 1, id: requestId, type, requesterId: actor.uid, participantIds,
        consentIds: participantIds.includes(actor.uid) ? [actor.uid] : [], legs,
        status: 'WAITING_CONSENT', revision: 1, reason, createdAt: now, updatedAt: now,
        reviewerIds, viewerIds: [...new Set([...participantIds, ...reviewerIds, actor.uid])].sort(),
        ownerContexts: Object.fromEntries(participants.map((staff) => [staff.uid, { role: staff.role, managerId: staff.managerId }])),
      };
      const current: RequestContext = { records, owners: new Map(participants.map((staff) => [staff.uid, staff])) };
      saveRequest(context, request); receipt.save(requestId);
      audit(context, actor, 'CUSTOMER_REQUEST_CREATED', requestId, `Created ${type.toLowerCase()} request. ${reason}`, String(request.revision));
      return { request: requestView(actor, request, current) };
    }));
  }

  async listRequests(identity: ApiIdentity, cursor?: unknown, pendingOnly = false): Promise<{ requests: CustomerTransferRequestView[]; nextCursor: string | null }> {
    const page = parseCursor(cursor, pendingOnly);
    return this.transaction(identity, async (context, actor) => {
      ensureWriter(actor);
      let query = context.db.collection('customer_transfer_requests').where('viewerIds', 'array-contains', actor.uid)
        .orderBy('createdAt', 'desc').orderBy(FieldPath.documentId(), 'desc').limit(PAGE_SIZE + 1);
      if (pendingOnly) query = query.where('status', 'in', ['WAITING_CONSENT', 'PENDING_APPROVAL']);
      if (page) query = query.startAfter(page.createdAt, page.id);
      const snapshot = await context.tx.get(query);
      const documents = snapshot.docs.slice(0, PAGE_SIZE);
      // Complete every read before invalidating stale requests. Firestore rejects
      // reads after writes, and current team changes must also invalidate this read.
      const loaded: Array<{ request: StoredRequest; current: RequestContext }> = [];
      for (const doc of documents) {
        const request = validateRequest(doc.data(), doc.id);
        loaded.push({ request, current: await requestContext(context, request) });
      }
      const requests: CustomerTransferRequestView[] = [];
      for (const item of loaded) {
        const request = pending(item.request.status) && item.current.staleReason
          ? markStale(context, actor, item.request, item.current.staleReason) : item.request;
        if ((!pendingOnly || pending(request.status)) && mayViewRequest(actor, request, item.current)) requests.push(requestView(actor, request, item.current));
      }
      const last = documents.at(-1);
      return { requests, nextCursor: snapshot.size > PAGE_SIZE && last
        ? Buffer.from(JSON.stringify({ createdAt: last.get('createdAt'), id: last.id, pendingOnly })).toString('base64url') : null };
    });
  }

  async respond(identity: ApiIdentity, requestId: string, body: unknown) {
    const input = inputObject(body); const requestKey = id(requestId); const expectedRevision = revision(input.expectedRevision);
    if (!['ACCEPT', 'REJECT', 'CANCEL'].includes(String(input.decision))) fail(400, 'INVALID_DECISION', 'Quyết định phản hồi không hợp lệ.');
    const decision = input.decision as 'ACCEPT' | 'REJECT' | 'CANCEL';
    const reason = decisionReason(input.reason, decision);
    return finishRequest(await this.transaction(identity, async (context, actor) => {
      ensureWriter(actor);
      const receipt = await command(context, 'CUSTOMER_REQUEST_RESPOND', { requestKey, expectedRevision, decision, reason }, input.idempotencyKey);
      const request = await loadRequest(context, requestKey); const current = await requestContext(context, request);
      if (!mayViewRequest(actor, request, current)) fail(403, 'CUSTOMER_REQUEST_FORBIDDEN', 'Không được phản hồi yêu cầu ngoài phạm vi.');
      if (pending(request.status) && current.staleReason) {
        const stale = markStale(context, actor, request, current.staleReason);
        if (!receipt.receipt) receipt.save(requestKey);
        return { request: requestView(actor, stale, current) };
      }
      if (receipt.receipt) return { request: requestView(actor, request, current) };
      if (request.status === 'STALE') return { request: requestView(actor, request, current) };
      if (!pending(request.status)) fail(409, 'CUSTOMER_REQUEST_CLOSED', 'Yêu cầu đã kết thúc.');
      if (request.revision !== expectedRevision) fail(409, 'REQUEST_REVISION_CONFLICT', 'Yêu cầu đã có phản hồi mới. Vui lòng tải lại.');
      if (!allowedActions(actor, request, current).includes(decision) || decision === 'REJECT' && request.status !== 'WAITING_CONSENT') {
        fail(403, 'CUSTOMER_DECISION_FORBIDDEN', 'Bạn không được thực hiện phản hồi này.');
      }
      const consentIds = decision === 'ACCEPT' ? [...new Set([...request.consentIds, actor.uid])].sort() : request.consentIds;
      const status: CustomerTransferStatus = decision === 'CANCEL' ? 'CANCELLED' : decision === 'REJECT' ? 'REJECTED'
        : request.participantIds.every((uid) => consentIds.includes(uid)) ? 'PENDING_APPROVAL' : 'WAITING_CONSENT';
      const updated: StoredRequest = { ...request, consentIds, status, revision: request.revision + 1, updatedAt: new Date().toISOString(),
        ...(reason ? { decisionReason: reason } : {}),
        ...(!pending(status) ? { completedBy: actor.uid } : {}) };
      saveRequest(context, updated); receipt.save(requestKey);
      audit(context, actor, `CUSTOMER_REQUEST_${decision}`, requestKey, `Customer request ${decision.toLowerCase()}. ${reason}`, String(updated.revision));
      return { request: requestView(actor, updated, current) };
    }));
  }

  async approve(identity: ApiIdentity, requestId: string, body: unknown) {
    const input = inputObject(body); const requestKey = id(requestId); const expectedRevision = revision(input.expectedRevision);
    if (input.decision !== 'APPROVE' && input.decision !== 'REJECT') fail(400, 'INVALID_DECISION', 'Quyết định duyệt không hợp lệ.');
    const decision: 'APPROVE' | 'REJECT' = input.decision;
    const reason = decisionReason(input.reason, decision);
    return finishRequest(await this.transaction(identity, async (context, actor) => {
      ensureWriter(actor);
      const receipt = await command(context, 'CUSTOMER_REQUEST_APPROVE', { requestKey, expectedRevision, decision, reason }, input.idempotencyKey);
      const request = await loadRequest(context, requestKey); const current = await requestContext(context, request);
      if (!mayViewRequest(actor, request, current)) fail(403, 'CUSTOMER_REQUEST_FORBIDDEN', 'Không được duyệt yêu cầu ngoài phạm vi.');
      if (pending(request.status) && current.staleReason) {
        const stale = markStale(context, actor, request, current.staleReason);
        if (!receipt.receipt) receipt.save(requestKey);
        return { request: requestView(actor, stale, current) };
      }
      if (receipt.receipt) return { request: requestView(actor, request, current), ...(request.status === 'APPROVED' ? { changedCustomerIds: request.legs.map((item) => item.customerId) } : {}) };
      if (request.status === 'STALE') return { request: requestView(actor, request, current) };
      if (!pending(request.status)) fail(409, 'CUSTOMER_REQUEST_CLOSED', 'Yêu cầu đã kết thúc.');
      if (request.revision !== expectedRevision) fail(409, 'REQUEST_REVISION_CONFLICT', 'Yêu cầu đã có phản hồi mới. Vui lòng tải lại.');
      if (request.status !== 'PENDING_APPROVAL' || !request.participantIds.every((uid) => request.consentIds.includes(uid))
          || !allowedActions(actor, request, current).includes(decision)) fail(403, 'CUSTOMER_APPROVAL_FORBIDDEN', 'Cần đủ đồng thuận và người duyệt độc lập trong phạm vi quản lý.');
      const updates: Array<{ record: RecordAndCustomer; claim: LoadedRegistry | null }> = [];
      if (decision === 'APPROVE') {
        for (const item of request.legs) {
          const record = current.records.get(item.customerId)!; const owner = current.owners.get(item.toOwnerId)!;
          const claim = await context.currentRegistry(record);
          const customer = { ...record.customer, ownerId: owner.uid, ownerName: owner.name };
          updates.push({ record: { ...record, customer, storage: recordFor(customer, actor, record.storage) }, claim });
        }
      }
      for (const update of updates) {
        saveCustomer(context, update.record); if (update.claim) saveClaim(context, update.claim, update.record.customer);
        current.records.set(update.record.customer.id, update.record);
      }
      const updated: StoredRequest = { ...request, status: decision === 'APPROVE' ? 'APPROVED' : 'REJECTED',
        revision: request.revision + 1, updatedAt: new Date().toISOString(), completedBy: actor.uid,
        ...(reason ? { decisionReason: reason } : {}) };
      saveRequest(context, updated); receipt.save(requestKey);
      audit(context, actor, decision === 'APPROVE' ? 'CUSTOMER_REQUEST_APPROVED' : 'CUSTOMER_REQUEST_REJECTED', requestKey,
        `${request.type} ${decision.toLowerCase()}: ${request.legs.map((item) => `${item.customerId} ${item.fromOwnerId} → ${item.toOwnerId}`).join('; ')}. ${reason}`, String(updated.revision));
      return { request: requestView(actor, updated, current), ...(updates.length ? { changedCustomerIds: updates.map((item) => item.record.customer.id) } : {}) };
    }));
  }
}
