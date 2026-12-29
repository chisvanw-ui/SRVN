import { randomUUID } from 'node:crypto';
import { Firestore } from 'firebase-admin/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CrmService } from '../crmService.ts';
import type { ApiIdentity } from '../firebaseAuth.ts';
import type { RoleId } from '../../src/domain/types.ts';
import { workspaceDocId } from '../../src/domain/workspaceAccess.ts';

// Never use the application's configured project or ADC in this suite.
const emulator = process.env.FIRESTORE_EMULATOR_HOST || '';
const localEmulator = /^(localhost|127\.0\.0\.1|\[::1\]):\d+$/.test(emulator);
const projectId = 'demo-srvn-crm';
const staff: Array<{ uid: string; role: RoleId; managerId?: string }> = [
  { uid: 'admin', role: 'super_admin' }, { uid: 'director', role: 'executive_director' },
  { uid: 'manager_a', role: 'sales_manager', managerId: 'director' }, { uid: 'manager_b', role: 'sales_manager', managerId: 'director' },
  { uid: 'sale_a', role: 'sales_executive', managerId: 'manager_a' }, { uid: 'sale_b', role: 'sales_executive', managerId: 'manager_a' },
  { uid: 'sale_c', role: 'sales_executive', managerId: 'manager_b' }, { uid: 'pricing', role: 'pricing_ops' },
];
function identity(uid: string): ApiIdentity {
  const user = staff.find((person) => person.uid === uid)!;
  return { uid, email: `${uid}@example.test`, displayName: `Staff ${uid}`, title: user.role, role: user.role,
    departmentId: 'sales', managerId: user.managerId, isAdmin: uid === 'admin', tokenExpiresAt: Date.now() + 3600_000 };
}
function draft(taxCode = '0123456789') {
  return { companyName: 'Private customer company', taxCode, country: 'VN', industry: 'Logistics', city: 'HCM',
    segment: 'SMB', stage: 'NEW', creditLimitUsd: 5000, paymentTermDays: 30, estimatedAnnualRevenueUsd: 25000,
    contacts: [{ id: 'contact_one', name: 'Private contact', role: 'Director', email: 'private@example.test', phone: '0900000000', primary: true }] };
}
const commandKey = () => randomUUID();
let db: Firestore;
let service: CrmService;
const customerRef = (customerId: string) => db.doc(`workspace_records/${workspaceDocId('customer', customerId)}`);
async function create(uid = 'sale_a', taxCode = '0123456789') {
  return service.createCustomer(identity(uid), { customer: draft(taxCode), idempotencyKey: commandKey() });
}
async function offer(customerId: string, expectedRevision = 1, targetOwnerId = 'sale_b', uid = 'sale_a') {
  return (await service.createRequest(identity(uid), { type: 'TRANSFER', customerId, targetOwnerId, expectedRevision,
    reason: 'Chuyển theo phân công chăm sóc khách hàng.', idempotencyKey: commandKey() })).request;
}
async function accept(requestId: string, expectedRevision = 1, uid = 'sale_b') {
  return (await service.respond(identity(uid), requestId, { decision: 'ACCEPT', expectedRevision, idempotencyKey: commandKey() })).request;
}

describe.skipIf(!localEmulator)('Authoritative CRM transactions (loopback emulator only)', () => {
  beforeAll(() => { db = new Firestore({ projectId, host: emulator, ssl: false }); service = new CrmService(() => db); });
  beforeEach(async () => {
    const response = await fetch(`http://${emulator}/emulator/v1/projects/${projectId}/databases/(default)/documents`, { method: 'DELETE' });
    if (!response.ok) throw new Error('Could not reset isolated CRM emulator project.');
    const batch = db.batch();
    for (const user of staff) batch.set(db.doc(`users/${user.uid}`), { ...user, displayName: `Staff ${user.uid}`, status: 'ACTIVE' });
    batch.set(db.doc('admins/admin'), { uid: 'admin' });
    batch.set(db.doc('settings/workspace_sync'), { schemaVersion: 2, migrationCompleted: true });
    batch.set(db.doc('settings/customer_identity'), { schemaVersion: 1, migrationCompleted: true });
    await batch.commit();
  });
  afterAll(async () => { if (db) await db.terminate(); });

  it('allows one of 15 competing tax claims, redacts other Sales data, and creates one audit', async () => {
    const attempts = await Promise.allSettled(Array.from({ length: 15 }, (_, index) => service.createCustomer(identity(index % 2 ? 'sale_a' : 'sale_b'), {
      customer: { ...draft(index % 2 ? '012.345.678-9' : '0123456789'), country: index % 2 ? 'Việt Nam' : 'VN' }, idempotencyKey: commandKey(),
    })));
    expect(attempts.filter((attempt) => attempt.status === 'fulfilled')).toHaveLength(1);
    const rejected = attempts.filter((attempt) => attempt.status === 'rejected');
    expect(rejected).toHaveLength(14);
    for (const attempt of rejected) if (attempt.status === 'rejected') expect(attempt.reason).toMatchObject({ code: 'DUPLICATE_TAX_CODE', status: 409 });
    const records = await db.collection('workspace_records').get();
    expect(records.size).toBe(1);
    const winner = records.docs[0].data();
    const outsider = winner.ownerId === 'sale_a' ? 'sale_b' : 'sale_a';
    const lookup = await service.taxCheck(identity(outsider), { taxCode: '0123456789', country: 'VN' });
    expect(lookup.status).toBe('DUPLICATE');
    expect(lookup.matches[0]).toMatchObject({ ownerId: winner.ownerId, canOpen: false, canRequest: true, revision: 1 });
    expect(lookup.matches[0]).not.toHaveProperty('companyName');
    expect(lookup.matches[0]).not.toHaveProperty('code');
    expect(JSON.stringify(lookup)).not.toMatch(/Private contact|private@example|creditLimitUsd|activities|contracts/);
    expect((await db.collection('customer_tax_identities').get()).size).toBe(1);
    expect((await db.collection('audit_logs').where('action', '==', 'CUSTOMER_CREATED').get()).size).toBe(1);
    await expect(service.summary(identity(outsider), winner.entityId)).rejects.toMatchObject({ code: 'CUSTOMER_SCOPE_FORBIDDEN' });
  }, 30_000);

  it('replays only a matching command and reauthorizes after a customer leaves the caller', async () => {
    const input = { customer: draft(), idempotencyKey: commandKey() };
    const created = await service.createCustomer(identity('sale_a'), input);
    const replay = await service.createCustomer(identity('sale_a'), input);
    expect(replay.customer.id).toBe(created.customer.id);
    expect(replay.storage.revision).toBe(1);
    await expect(service.createCustomer(identity('sale_a'), { ...input, customer: { ...draft(), companyName: 'Different intent' } })).rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });
    const moved = await service.reassign(identity('director'), created.customer.id, { newOwnerId: 'sale_c', expectedRevision: 1,
      reason: 'Phân công lại theo khu vực.', idempotencyKey: commandKey() });
    expect(moved.storage.ownerId).toBe('sale_c');
    await expect(service.createCustomer(identity('sale_a'), input)).rejects.toMatchObject({ code: 'CUSTOMER_SCOPE_FORBIDDEN' });
    expect((await db.collection('customer_commands').get()).size).toBe(2);
  });

  it('rejects coerced stage and segment arrays before storing any customer data', async () => {
    for (const invalid of [{ stage: ['WON'] }, { segment: ['SMB'] }, { stage: { value: 'NEW' } }, { segment: null }]) {
      await expect(service.createCustomer(identity('sale_a'), { customer: { ...draft(), ...invalid }, idempotencyKey: commandKey() }))
        .rejects.toMatchObject({ code: 'INVALID_INPUT', status: 400 });
    }
    for (const collection of ['workspace_records', 'customer_tax_identities', 'customer_commands', 'audit_logs']) {
      expect((await db.collection(collection).get()).empty).toBe(true);
    }
    const won = await service.createCustomer(identity('sale_a'), { customer: { ...draft(), stage: 'WON' }, idempotencyKey: commandKey() });
    expect(won.customer).toMatchObject({ stage: 'WON', segment: 'SMB', isLead: false });
  });

  it('preserves an unchanged identity revision and pending consent while recording a safe replay receipt', async () => {
    const created = await create();
    const request = await offer(created.customer.id);
    const before = (await customerRef(created.customer.id).get()).data();
    const claimBefore = (await db.doc('customer_tax_identities/VN__0123456789').get()).data();
    const input = { taxCode: created.customer.taxCode, country: 'VN', expectedRevision: 1, idempotencyKey: commandKey() };
    const unchanged = await service.updateIdentity(identity('sale_a'), created.customer.id, input);
    expect(unchanged.storage.revision).toBe(1);
    expect((await service.updateIdentity(identity('sale_a'), created.customer.id, input)).storage.revision).toBe(1);
    expect((await customerRef(created.customer.id).get()).data()).toEqual(before);
    expect((await db.doc('customer_tax_identities/VN__0123456789').get()).data()).toEqual(claimBefore);
    expect((await db.collection('customer_commands').where('operation', '==', 'CUSTOMER_IDENTITY').get()).size).toBe(1);
    expect((await db.collection('audit_logs').where('action', '==', 'CUSTOMER_IDENTITY_UPDATED').get()).empty).toBe(true);
    await expect(service.updateIdentity(identity('sale_a'), created.customer.id, { ...input, taxCode: '0987654321' }))
      .rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });
    expect((await accept(request.id)).status).toBe('PENDING_APPROVAL');
    expect((await service.approve(identity('manager_a'), request.id, { decision: 'APPROVE', expectedRevision: 2, idempotencyKey: commandKey() })).request.status).toBe('APPROVED');
    await expect(service.updateIdentity(identity('sale_a'), created.customer.id, input)).rejects.toMatchObject({ code: 'CUSTOMER_SCOPE_FORBIDDEN' });
  });

  it('keeps unidentified leads separate and moves normalized identities atomically', async () => {
    const one = await create('sale_a', ''); const two = await create('sale_b', '');
    expect(one.customer.taxCode).toBe(''); expect(two.customer.taxCode).toBe('');
    expect((await db.collection('customer_tax_identities').get()).size).toBe(0);
    const updated = await service.updateIdentity(identity('sale_a'), one.customer.id, { taxCode: '012.3456789', country: 'Việt Nam', expectedRevision: 1, idempotencyKey: commandKey() });
    expect(updated.storage.revision).toBe(2);
    await expect(service.updateIdentity(identity('sale_b'), two.customer.id, { taxCode: '0123456789', country: 'VN', expectedRevision: 1, idempotencyKey: commandKey() })).rejects.toMatchObject({ code: 'DUPLICATE_TAX_CODE' });
    expect((await customerRef(two.customer.id).get()).get('payload.taxCode')).toBe('');
    await service.updateIdentity(identity('sale_a'), one.customer.id, { taxCode: '0999999999', country: 'VN', expectedRevision: 2, idempotencyKey: commandKey() });
    expect((await db.doc('customer_tax_identities/VN__0123456789').get()).exists).toBe(false);
    expect((await db.doc('customer_tax_identities/VN__0999999999').get()).get('customerId')).toBe(one.customer.id);
    await expect(service.updateIdentity(identity('sale_a'), one.customer.id, { taxCode: '0888888888', country: 'VN', expectedRevision: 2, idempotencyKey: commandKey() })).rejects.toMatchObject({ code: 'CUSTOMER_REVISION_CONFLICT' });
  });

  it('fails closed without migration readiness or when the registry points to another identity', async () => {
    await db.doc('settings/customer_identity').delete();
    await expect(create()).rejects.toMatchObject({ code: 'CUSTOMER_IDENTITY_MIGRATION_REQUIRED', status: 503 });
    expect((await db.collection('workspace_records').get()).empty).toBe(true);
    await db.doc('settings/customer_identity').set({ schemaVersion: 1, migrationCompleted: true });
    const record = await create();
    await db.doc('customer_tax_identities/VN__0000000000').set({ schemaVersion: 1, key: 'VN__0000000000', countryCode: 'VN', normalizedTaxCode: '0000000000', customerId: record.customer.id, ownerId: 'sale_a', revision: 1 });
    await expect(service.taxCheck(identity('sale_b'), { taxCode: '0000000000', country: 'VN' })).rejects.toMatchObject({ code: 'CUSTOMER_IDENTITY_INCONSISTENT' });
  });

  it('requires exact tax proof before requesting a foreign customer and permits a recipient request', async () => {
    const { customer } = await create();
    const input = { type: 'TRANSFER', customerId: customer.id, targetOwnerId: 'sale_b', expectedRevision: 1,
      reason: 'Chuyển về sale chăm sóc phù hợp.', idempotencyKey: commandKey() };
    await expect(service.createRequest(identity('sale_b'), input)).rejects.toMatchObject({ code: 'CUSTOMER_LOOKUP_REQUIRED' });
    await expect(service.createRequest(identity('sale_b'), { ...input, lookupTaxCode: '0000000000', lookupCountry: 'VN' })).rejects.toMatchObject({ code: 'CUSTOMER_LOOKUP_REQUIRED' });
    const { request } = await service.createRequest(identity('sale_b'), { ...input, lookupTaxCode: customer.taxCode, lookupCountry: customer.country });
    expect(request.consentIds).toEqual(['sale_b']);
    expect(request.legs[0].companyName).toBe('');
    expect(request.legs[0].customerCode).toBe('');
    expect(request.allowedActions).toEqual(['REJECT', 'CANCEL']);
    expect((await accept(request.id, 1, 'sale_a')).status).toBe('PENDING_APPROVAL');
  });

  it('swaps both customers and claims only after consent and independent approval, leaving historical records unchanged', async () => {
    const one = await create('sale_a', '0123456789'); const two = await create('sale_b', '0987654321');
    const history = { ownerId: 'sale_a', revision: 7, payload: { salesOwnerId: 'sale_a', customerId: one.customer.id } };
    await db.doc('workspace_records/quotation__historical').set(history);
    await db.doc('workspace_records/shipment__historical').set(history);
    const input = { type: 'SWAP', customerId: one.customer.id, targetOwnerId: 'sale_b', expectedRevision: 1,
      swapCustomerId: two.customer.id, swapExpectedRevision: 1, reason: 'Đổi khách hàng theo vùng phụ trách.', idempotencyKey: commandKey() };
    await expect(service.createRequest(identity('sale_a'), input)).rejects.toMatchObject({ code: 'CUSTOMER_LOOKUP_REQUIRED' });
    const created = await service.createRequest(identity('sale_a'), { ...input, swapLookupTaxCode: two.customer.taxCode, swapLookupCountry: 'VN' });
    expect(created.request.status).toBe('WAITING_CONSENT');
    expect(created.request.consentIds).toEqual(['sale_a']);
    const managerPending = await service.listRequests(identity('manager_a'), undefined, true);
    expect(managerPending.requests[0].allowedActions).toEqual([]);
    await expect(service.approve(identity('manager_a'), created.request.id, { decision: 'APPROVE', expectedRevision: 1, idempotencyKey: commandKey() })).rejects.toMatchObject({ code: 'CUSTOMER_APPROVAL_FORBIDDEN' });
    const ready = await accept(created.request.id);
    expect(ready.status).toBe('PENDING_APPROVAL');
    await expect(service.approve(identity('sale_a'), ready.id, { decision: 'APPROVE', expectedRevision: 2, idempotencyKey: commandKey() })).rejects.toMatchObject({ code: 'CUSTOMER_APPROVAL_FORBIDDEN' });
    const approval = { decision: 'APPROVE', expectedRevision: 2, idempotencyKey: commandKey() };
    const approved = await service.approve(identity('manager_a'), ready.id, approval);
    expect(approved.request.status).toBe('APPROVED');
    expect(approved.changedCustomerIds).toEqual([one.customer.id, two.customer.id]);
    expect(approved).not.toHaveProperty('customer');
    expect((await customerRef(one.customer.id).get()).data()).toMatchObject({ ownerId: 'sale_b', revision: 2, payload: { ownerId: 'sale_b', ownerName: 'Staff sale_b' } });
    expect((await customerRef(two.customer.id).get()).data()).toMatchObject({ ownerId: 'sale_a', revision: 2, payload: { ownerId: 'sale_a', ownerName: 'Staff sale_a' } });
    expect((await db.doc('customer_tax_identities/VN__0123456789').get()).get('ownerId')).toBe('sale_b');
    expect((await db.doc('customer_tax_identities/VN__0987654321').get()).get('ownerId')).toBe('sale_a');
    expect((await db.doc('workspace_records/quotation__historical').get()).data()).toEqual(history);
    expect((await db.doc('workspace_records/shipment__historical').get()).data()).toEqual(history);
    expect((await service.approve(identity('manager_a'), ready.id, approval)).request.revision).toBe(3);
    expect((await customerRef(one.customer.id).get()).get('revision')).toBe(2);
    expect((await db.collection('audit_logs').where('action', '==', 'CUSTOMER_REQUEST_APPROVED').get()).size).toBe(1);
    expect((await service.listRequests(identity('sale_a'), undefined, true)).requests).toEqual([]);
  });

  it('requires both participants to consent to a manager proposal and enforces request revisions', async () => {
    const { customer } = await create();
    const request = await offer(customer.id, 1, 'sale_b', 'manager_a');
    expect(request.consentIds).toEqual([]);
    await expect(service.respond(identity('manager_a'), request.id, { decision: 'ACCEPT', expectedRevision: 1, idempotencyKey: commandKey() })).rejects.toMatchObject({ code: 'CUSTOMER_DECISION_FORBIDDEN' });
    const first = await accept(request.id, 1, 'sale_a');
    expect(first.status).toBe('WAITING_CONSENT');
    await expect(service.respond(identity('sale_b'), request.id, { decision: 'ACCEPT', expectedRevision: 1, idempotencyKey: commandKey() })).rejects.toMatchObject({ code: 'REQUEST_REVISION_CONFLICT' });
    expect((await accept(request.id, 2, 'sale_b')).status).toBe('PENDING_APPROVAL');
    const stored = (await db.doc(`customer_transfer_requests/${request.id}`).get()).data()!;
    expect(stored.reviewerIds).not.toContain('manager_a');
    expect(stored.viewerIds).toContain('manager_a');
    expect((await service.listRequests(identity('manager_a'))).requests[0].allowedActions).toEqual(['CANCEL']);
    for (const decision of ['APPROVE', 'REJECT']) {
      await expect(service.approve(identity('manager_a'), request.id, { decision, expectedRevision: 3,
        reason: 'Người tạo không được tự duyệt.', idempotencyKey: commandKey() })).rejects.toMatchObject({ code: 'CUSTOMER_APPROVAL_FORBIDDEN' });
    }
    expect((await customerRef(customer.id).get()).get('ownerId')).toBe('sale_a');
    expect((await service.approve(identity('director'), request.id, { decision: 'APPROVE', expectedRevision: 3, idempotencyKey: commandKey() })).request.status).toBe('APPROVED');
  });

  it('requires an approver other than the maker and preserves cancellation for earlier proposals', async () => {
    const { customer } = await create();
    const request = await offer(customer.id, 1, 'sale_b', 'manager_a');
    await accept(request.id, 1, 'sale_a');
    await accept(request.id, 2, 'sale_b');
    // A pre-upgrade request may still list its maker as a reviewer. Current
    // authorization, not that sealed list alone, must enforce Maker-Checker.
    await db.doc(`customer_transfer_requests/${request.id}`).update({ reviewerIds: ['manager_a', 'director', 'admin'] });
    await expect(service.approve(identity('manager_a'), request.id, { decision: 'APPROVE', expectedRevision: 3, idempotencyKey: commandKey() }))
      .rejects.toMatchObject({ code: 'CUSTOMER_APPROVAL_FORBIDDEN' });
    expect((await service.respond(identity('manager_a'), request.id, { decision: 'CANCEL', expectedRevision: 3,
      reason: 'Hủy đề nghị để phân công lại.', idempotencyKey: commandKey() })).request.status).toBe('CANCELLED');

    await db.doc('users/director').update({ status: 'LOCKED' });
    await db.doc('users/admin').update({ status: 'LOCKED' });
    await expect(offer(customer.id, 1, 'sale_b', 'manager_a')).rejects.toMatchObject({ code: 'CUSTOMER_APPROVER_REQUIRED' });
    expect((await db.collection('customer_transfer_requests').get()).size).toBe(1);
    expect((await db.collection('customer_commands').where('operation', '==', 'CUSTOMER_REQUEST_CREATE').get()).size).toBe(1);
  });

  it('requires a director or verified Admin for cross-team requests', async () => {
    const { customer } = await create();
    const request = await offer(customer.id, 1, 'sale_c');
    const ready = await accept(request.id, 1, 'sale_c');
    expect((await service.listRequests(identity('manager_a'))).requests).toEqual([]);
    await expect(service.approve(identity('manager_a'), ready.id, { decision: 'APPROVE', expectedRevision: 2, idempotencyKey: commandKey() })).rejects.toMatchObject({ code: 'CUSTOMER_REQUEST_FORBIDDEN' });
    const approved = await service.approve(identity('director'), ready.id, { decision: 'APPROVE', expectedRevision: 2, idempotencyKey: commandKey() });
    expect(approved.request.status).toBe('APPROVED');
  });

  it('never treats manager participation as permission to move customers across teams', async () => {
    const foreign = await create('sale_c', '0123456789'); const own = await create('manager_a', '0987654321');
    const lookup = await service.taxCheck(identity('manager_a'), { taxCode: foreign.customer.taxCode, country: 'VN' });
    expect(lookup.matches[0].canRequest).toBe(false);
    await expect(service.createRequest(identity('manager_a'), { type: 'TRANSFER', customerId: foreign.customer.id, targetOwnerId: 'manager_a',
      lookupTaxCode: foreign.customer.taxCode, lookupCountry: 'VN', expectedRevision: 1, reason: 'Xin nhận ngoài team.', idempotencyKey: commandKey() })).rejects.toMatchObject({ code: 'CUSTOMER_SCOPE_FORBIDDEN' });
    await expect(service.createRequest(identity('manager_a'), { type: 'TRANSFER', customerId: own.customer.id, targetOwnerId: 'sale_c',
      expectedRevision: 1, reason: 'Gửi ngoài team.', idempotencyKey: commandKey() })).rejects.toMatchObject({ code: 'CUSTOMER_SCOPE_FORBIDDEN' });
  });

  it('invalidates a stale revision without partially swapping either record', async () => {
    const one = await create(); const two = await create('sale_b', '0987654321');
    const { request } = await service.createRequest(identity('sale_a'), { type: 'SWAP', customerId: one.customer.id, targetOwnerId: 'sale_b', expectedRevision: 1,
      swapCustomerId: two.customer.id, swapExpectedRevision: 1, swapLookupTaxCode: two.customer.taxCode, swapLookupCountry: 'VN', reason: 'Đổi khách hàng.', idempotencyKey: commandKey() });
    await accept(request.id);
    await customerRef(two.customer.id).update({ revision: 2, 'payload.stage': 'QUALIFIED' });
    const input = { decision: 'APPROVE', expectedRevision: 2, idempotencyKey: commandKey() };
    await expect(service.approve(identity('manager_a'), request.id, input)).rejects.toMatchObject({ code: 'REQUEST_STALE', details: { request: { status: 'STALE', allowedActions: [] } } });
    await expect(service.approve(identity('manager_a'), request.id, input)).rejects.toMatchObject({ code: 'REQUEST_STALE' });
    expect((await customerRef(one.customer.id).get()).get('ownerId')).toBe('sale_a');
    expect((await customerRef(two.customer.id).get()).get('ownerId')).toBe('sale_b');
    expect((await db.doc('customer_tax_identities/VN__0123456789').get()).get('ownerId')).toBe('sale_a');
    expect((await db.doc(`customer_transfer_requests/${request.id}`).get()).get('status')).toBe('STALE');
    expect((await db.collection('audit_logs').where('action', '==', 'CUSTOMER_REQUEST_STALE').get()).size).toBe(1);
  });

  it('removes a former manager from results when team membership changes and rechecks locked users', async () => {
    const { customer } = await create(); const request = await offer(customer.id); await accept(request.id);
    await db.doc('users/sale_b').update({ managerId: 'manager_b' });
    expect((await service.listRequests(identity('manager_a'))).requests).toEqual([]);
    const participant = await service.listRequests(identity('sale_a'));
    expect(participant.requests[0]).toMatchObject({ status: 'STALE', allowedActions: [] });
    await db.doc('users/sale_a').update({ status: 'LOCKED' });
    await expect(service.listRequests(identity('sale_a'))).rejects.toMatchObject({ code: 'MEMBERSHIP_INACTIVE' });
    await db.doc('admins/admin').delete();
    await expect(service.listRequests(identity('admin'))).rejects.toMatchObject({ code: 'MEMBERSHIP_INACTIVE' });
    await expect(service.listRequests({ ...identity('director'), tokenExpiresAt: Date.now() - 1 })).rejects.toMatchObject({ code: 'AUTH_INVALID' });
  });

  it('saves refusal reasons and allows only the requester to cancel while preserving owners', async () => {
    const { customer } = await create(); const first = await offer(customer.id);
    await expect(service.respond(identity('sale_b'), first.id, { decision: 'REJECT', expectedRevision: 1, reason: 'x', idempotencyKey: commandKey() })).rejects.toMatchObject({ code: 'DECISION_REASON_REQUIRED' });
    const rejected = await service.respond(identity('sale_b'), first.id, { decision: 'REJECT', expectedRevision: 1, reason: 'Chưa đủ thời gian chăm sóc.', idempotencyKey: commandKey() });
    expect(rejected.request).toMatchObject({ status: 'REJECTED', decisionReason: 'Chưa đủ thời gian chăm sóc.' });
    const second = await offer(customer.id);
    await expect(service.respond(identity('sale_b'), second.id, { decision: 'CANCEL', expectedRevision: 1, reason: 'Không phải người tạo.', idempotencyKey: commandKey() })).rejects.toMatchObject({ code: 'CUSTOMER_DECISION_FORBIDDEN' });
    expect((await service.respond(identity('sale_a'), second.id, { decision: 'CANCEL', expectedRevision: 1, reason: 'Hủy yêu cầu ban đầu.', idempotencyKey: commandKey() })).request.status).toBe('CANCELLED');
    expect((await customerRef(customer.id).get()).get('ownerId')).toBe('sale_a');
  });

  it('preserves manager scope for direct reassignment and can recover an inactive owner', async () => {
    const { customer } = await create();
    await expect(service.reassign(identity('sale_a'), customer.id, { newOwnerId: 'sale_b', expectedRevision: 1, reason: 'Chuyển trực tiếp.', idempotencyKey: commandKey() })).rejects.toMatchObject({ code: 'CUSTOMER_REASSIGN_FORBIDDEN' });
    await expect(service.reassign(identity('manager_a'), customer.id, { newOwnerId: 'sale_c', expectedRevision: 1, reason: 'Ngoài team.', idempotencyKey: commandKey() })).rejects.toMatchObject({ code: 'CUSTOMER_SCOPE_FORBIDDEN' });
    await db.doc('users/sale_a').update({ status: 'LOCKED' });
    const moved = await service.reassign(identity('manager_a'), customer.id, { newOwnerId: 'sale_b', expectedRevision: 1, reason: 'Thành viên cũ đã nghỉ.', idempotencyKey: commandKey() });
    expect(moved.customer.ownerId).toBe('sale_b');
  });

  it('pages pending requests separately from completed history and binds cursor to its filter', async () => {
    const { customer } = await create(); const seed = await offer(customer.id);
    const original = (await db.doc(`customer_transfer_requests/${seed.id}`).get()).data()!;
    const batch = db.batch();
    batch.delete(db.doc(`customer_transfer_requests/${seed.id}`));
    for (let index = 0; index < 65; index += 1) {
      const requestId = `page_${String(index).padStart(3, '0')}`;
      batch.set(db.doc(`customer_transfer_requests/${requestId}`), { ...original, id: requestId,
        status: index < 35 ? 'WAITING_CONSENT' : 'CANCELLED', createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, index)).toISOString() });
    }
    await batch.commit();
    const first = await service.listRequests(identity('sale_b'), undefined, true);
    expect(first.requests).toHaveLength(30); expect(first.requests.every((request) => request.status === 'WAITING_CONSENT')).toBe(true);
    expect(first.nextCursor).toBeTruthy();
    const second = await service.listRequests(identity('sale_b'), first.nextCursor, true);
    expect(second.requests).toHaveLength(5); expect(second.nextCursor).toBeNull();
    expect(new Set([...first.requests, ...second.requests].map((request) => request.id)).size).toBe(35);
    await expect(service.listRequests(identity('sale_b'), first.nextCursor, false)).rejects.toMatchObject({ code: 'INVALID_CURSOR' });
    expect((await service.listRequests(identity('sale_b'))).requests.every((request) => request.status === 'CANCELLED')).toBe(true);
  });
});
