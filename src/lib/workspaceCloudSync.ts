import {
  collection, deleteDoc, doc, getDoc, limit, onSnapshot, query, runTransaction,
  serverTimestamp, setDoc, where, writeBatch,
  type QueryConstraint, type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import type { LocalScheduleEntry } from '../domain/localScheduleBank';
import type { TemplateLayoutProfile } from '../domain/pdfTemplateEngine';
import type { RoleId, UserAccount } from '../domain/types';
import {
  buildWorkspaceReadPlans, buildWorkspaceStoredRecord, isWorkspaceKind, parseWorkspacePayload,
  workspaceDocId, WORKSPACE_SCHEMA_VERSION,
  MAX_WORKSPACE_PAYLOAD_BYTES, MAX_OWNER_QUERY_IDS,
  type WorkspaceAccessActor, type WorkspaceStoredRecord, type WorkspaceReadPlan,
  type WorkspaceRecordKind,
} from '../domain/workspaceAccess';

export { MAX_WORKSPACE_PAYLOAD_BYTES } from '../domain/workspaceAccess';
export type { WorkspaceRecordKind } from '../domain/workspaceAccess';
export const computeRecordDocId = workspaceDocId;

export { WORKSPACE_COLLECTION_TO_KIND } from '../domain/workspaceAccess';
export type { SyncedStateKey } from '../domain/workspaceAccess';

export interface WorkspaceRecordEnvelope {
  docId: string;
  kind: WorkspaceRecordKind;
  entityId: string;
  /** Adapter keeps the existing state comparison API while Firestore stores an inspectable map. */
  payload: string;
  deleted: boolean;
  updatedBy: string;
  updatedByName?: string;
  storage: WorkspaceStoredRecord;
}
export interface WorkspaceSyncActor extends WorkspaceAccessActor {}
export interface WorkspaceDiffEntry {
  kind: WorkspaceRecordKind;
  entityId: string;
  payload: string;
  deleted: boolean;
  previous?: WorkspaceStoredRecord;
}
export type WorkspaceSyncStatus = 'CONNECTED' | 'ERROR' | 'MIGRATION_REQUIRED';
export interface WorkspaceSnapshotMeta { fromCache: boolean }
export interface WorkspaceFlushResult {
  written: number;
  skipped: number;
  acknowledged: Array<{ key: string; payload: string; deleted: boolean; storage: WorkspaceStoredRecord }>;
  failed: Array<{ key: string; reason: 'FORBIDDEN' | 'INVALID' | 'CONFLICT' | 'NETWORK' | 'COMMAND_REQUIRED'; message?: string }>;
}
export const MAX_QUOTE_TEMPLATE_PAYLOAD_BYTES = 178000;
// Five writes leave room for actor, owner, company policy and channel dependency rule reads.
const MAX_BATCH_OPS = 5;

function clampStr(val: string | undefined, max: number, fallback = ''): string {
  return (val ?? fallback).trim().slice(0, max);
}
function safeId(val: string, fallback = 'id_default'): string {
  return (val || '').replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128) || fallback;
}
export function getEntityId(kind: WorkspaceRecordKind, item: unknown): string | null {
  if (!item || typeof item !== 'object') return null;
  const value = (item as Record<string, unknown>)[kind === 'port' ? 'code' : 'id'];
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

export function canRoleWriteWorkspaceKind(role: RoleId | undefined, isAdminFlag: boolean, kind: WorkspaceRecordKind): boolean {
  if (isAdminFlag || role === 'super_admin') return true;
  if (!role) return false;
  if (['rate', 'carrier', 'port'].includes(kind)) return role === 'pricing_ops';
  if (kind === 'invoice') return role === 'finance_controller';
  if (kind === 'kpi_target') return ['executive_director', 'sales_manager', 'finance_controller'].includes(role);
  if (kind === 'customer' || kind === 'quotation') return ['executive_director', 'sales_manager', 'sales_executive'].includes(role);
  // Shipment creates (from an owned quote) and finance approval are further checked by Rules.
  return true;
}

export function serializeWorkspaceItem(kind: WorkspaceRecordKind, item: unknown): string {
  // Preserve optional financial snapshots (including shipment.overheadUsd) and
  // signed discount cost lines. Do not inject defaults into historical records:
  // their missing overhead is interpreted as 0 only by the calculation engine.
  return JSON.stringify(item, (key, value) => {
    if (key === 'localDataBase64') return undefined;
    // Delivery progress is local UI state, never a new cloud content revision.
    if (kind === 'chat_message' && key === 'deliveryStatus' && (value === 'SENDING' || value === 'FAILED')) return 'SENT';
    return value;
  });
}

/** Customer identity and ownership are transactionally managed with the tax registry. */
export function requiresCustomerCommand(change: WorkspaceDiffEntry): boolean {
  if (change.kind !== 'customer') return false;
  if (!change.previous || change.previous.deleted || change.deleted) return true;
  const next = parseWorkspacePayload(change.payload);
  return ['ownerId', 'ownerName', 'taxCode', 'country'].some((field) => next[field] !== change.previous!.payload[field]);
}

function sameJsonValue(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (Array.isArray(left)) return Array.isArray(right) && left.length === right.length && left.every((value, index) => sameJsonValue(value, right[index]));
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object' || Array.isArray(right)) return false;
  const before = left as Record<string, unknown>; const after = right as Record<string, unknown>;
  return Object.keys(before).length === Object.keys(after).length
    && Object.keys(before).every((key) => Object.hasOwn(after, key) && sameJsonValue(before[key], after[key]));
}

/** New document/version receipts must be committed by the private-file backend. */
export function requiresDocumentCommand(change: WorkspaceDiffEntry): boolean {
  if (change.kind !== 'document') return false;
  if (!change.previous) return true;
  const next = parseWorkspacePayload(change.payload);
  return ['versions', 'currentVersion'].some((field) =>
    Object.hasOwn(next, field) !== Object.hasOwn(change.previous!.payload, field)
    || !sameJsonValue(next[field], change.previous!.payload[field]));
}

export const DOCUMENT_COMMAND_REQUIRED_MESSAGE = 'Tài liệu mới và phiên bản mới phải được tải tệp qua máy chủ. Bản nháp chưa được lưu; hãy dùng chức năng tải tệp lên / New documents and versions require a server file upload. The draft has not been saved.';
export const FILE_MIGRATION_REQUIRED_MESSAGE = 'FILE_MIGRATION_REQUIRED: Bản ghi còn chứa tệp cũ trên máy chủ. Cần sao lưu và chuyển đổi tệp trước khi lưu thay đổi; bản gốc chưa bị sửa / Back up and migrate this record’s legacy file before editing. The remote original is unchanged.';
export const CHAT_ATTACHMENTS_IMMUTABLE_MESSAGE = 'CHAT_ATTACHMENTS_IMMUTABLE: Không thể thay hoặc gỡ tệp của tin nhắn đã gửi. Hãy gửi tệp bằng tin nhắn mới; bản gốc chưa bị sửa / Published attachments cannot be changed or removed. Send the file in a new message; the original is unchanged.';

/** Published attachment lists can only change in an explicit authoritative import. */
export function requiresChatAttachmentCommand(change: WorkspaceDiffEntry): boolean {
  if (change.kind !== 'chat_message' || !change.previous) return false;
  const next = parseWorkspacePayload(change.payload);
  return Object.hasOwn(next, 'attachments') !== Object.hasOwn(change.previous.payload, 'attachments')
    || !sameJsonValue(next.attachments, change.previous.payload.attachments);
}

/** A generic metadata rewrite must not erase the only surviving legacy file copy. */
export function hasLegacyInlineFileData(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  if (Array.isArray(value)) return value.some(hasLegacyInlineFileData);
  const data = value as Record<string, unknown>;
  return Object.hasOwn(data, 'localDataBase64') || Object.values(data).some(hasLegacyInlineFileData);
}

export function decodeWorkspaceEnvelope(docId: string, data: Record<string, unknown>): WorkspaceRecordEnvelope | null {
  if (data.schemaVersion !== WORKSPACE_SCHEMA_VERSION || !isWorkspaceKind(data.kind)
    || typeof data.entityId !== 'string' || !data.payload || typeof data.payload !== 'object'
    || Array.isArray(data.payload) || !Number.isInteger(data.revision) || Number(data.revision) < 1) return null;
  const payload = serializeWorkspaceItem(data.kind, data.payload);
  if (getEntityId(data.kind, data.payload) !== data.entityId) return null;
  return {
    docId, kind: data.kind, entityId: data.entityId, payload, deleted: data.deleted === true,
    updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : '',
    updatedByName: typeof data.updatedByName === 'string' ? data.updatedByName : undefined,
    storage: data as unknown as WorkspaceStoredRecord,
  };
}

function constraintsForPlan(plan: WorkspaceReadPlan): QueryConstraint[] {
  const constraints: QueryConstraint[] = [where('schemaVersion', '==', WORKSPACE_SCHEMA_VERSION)];
  const values = (field: string, list: string[]) => constraints.push(where(field, list.length === 1 ? '==' : 'in', list.length === 1 ? list[0] : list));
  values('kind', plan.kinds);
  if (plan.kinds.length === 1 && plan.kinds[0] === 'chat_thread') constraints.push(where('deleted', '==', false));
  if (plan.ownerIds) values('ownerId', plan.ownerIds);
  if (plan.visibility) values('visibility', plan.visibility);
  if (plan.readerId) constraints.push(where('readerIds', 'array-contains', plan.readerId));
  if (plan.departmentId) constraints.push(where('departmentId', '==', plan.departmentId));
  if (plan.financeOnly !== undefined) constraints.push(where('financeOnly', '==', plan.financeOnly));
  if (plan.channelIds) values('channelId', plan.channelIds);
  return constraints;
}

export function subscribeWorkspaceRecords(
  onData: (records: WorkspaceRecordEnvelope[], meta: WorkspaceSnapshotMeta) => void,
  onStatusChange?: (status: WorkspaceSyncStatus) => void,
  actor?: WorkspaceSyncActor,
  users: UserAccount[] = [],
): Unsubscribe {
  let stopped = false;
  let failed = false;
  const listeners = new Map<string, Unsubscribe>();
  const rows = new Map<string, Map<string, WorkspaceRecordEnvelope>>();
  const ready = new Map<string, boolean>();
  const basePlans = actor ? buildWorkspaceReadPlans(actor, users) : [];
  let messageKeys = new Set<string>();
  let messageScope = '';
  const allRecords = () => {
    const result = new Map<string, WorkspaceRecordEnvelope>();
    for (const group of rows.values()) for (const [id, row] of group) result.set(id, row);
    return [...result.values()];
  };
  const emit = () => {
    if (stopped || failed || basePlans.some((plan) => !ready.has(plan.key))) return;
    const records = allRecords();
    const threadIds = records.filter((row) => row.kind === 'chat_thread' && !row.deleted).map((row) => row.docId).sort();
    const nextScope = threadIds.join('|');
    if (nextScope !== messageScope) {
      messageScope = nextScope;
      for (const key of messageKeys) { listeners.get(key)?.(); listeners.delete(key); rows.delete(key); ready.delete(key); }
      messageKeys = new Set();
      for (let index = 0; index < threadIds.length; index += MAX_OWNER_QUERY_IDS) {
        const ids = threadIds.slice(index, index + MAX_OWNER_QUERY_IDS);
        const key = `messages:${ids.join(',')}`;
        messageKeys.add(key);
        attach({ key, kinds: ['chat_message'], channelIds: ids });
      }
    }
    if ([...messageKeys].some((key) => !ready.has(key))) return;
    const fromCache = [...ready.values()].some((confirmed) => !confirmed);
    onData(allRecords(), { fromCache });
    if (!fromCache) onStatusChange?.('CONNECTED');
  };
  const attach = (plan: WorkspaceReadPlan) => {
    rows.set(plan.key, new Map());
    const unsubscribe = onSnapshot(
      query(collection(db, 'workspace_records'), ...constraintsForPlan(plan)),
      { includeMetadataChanges: true },
      (snapshot) => {
        if (stopped || snapshot.metadata.hasPendingWrites) return;
        const bucket = rows.get(plan.key);
        if (!bucket) return;
        // A previous snapshot may have been skipped while a local write was pending.
        // Rebuild from the complete accepted snapshot so unchanged cached documents are not omitted.
        bucket.clear();
        snapshot.forEach((document) => {
          const row = decodeWorkspaceEnvelope(document.id, document.data());
          if (row) bucket.set(row.docId, row);
        });
        ready.set(plan.key, !snapshot.metadata.fromCache);
        emit();
      },
      (error) => {
        if (stopped) return;
        failed = true;
        onStatusChange?.('ERROR');
        console.error('[workspaceCloudSync] Scoped listener failed:', error);
      },
    );
    listeners.set(plan.key, unsubscribe);
  };
  void (async () => {
    if (!actor) { onStatusChange?.('ERROR'); return; }
    try {
      const gate = await getDoc(doc(db, 'settings', 'workspace_sync'));
      if (stopped) return;
      if (!gate.exists() || gate.data().schemaVersion !== WORKSPACE_SCHEMA_VERSION || gate.data().migrationCompleted !== true) {
        onStatusChange?.('MIGRATION_REQUIRED');
        return;
      }
      // Complete scoped snapshots: no global limit(800) that silently drops older business records.
      for (const plan of basePlans) attach(plan);
    } catch (error) {
      if (!stopped) onStatusChange?.('ERROR');
      console.error('[workspaceCloudSync] Readiness check failed:', error);
    }
  })();
  return () => { stopped = true; for (const unsubscribe of listeners.values()) unsubscribe(); };
}

export async function flushWorkspaceDiffs(changes: WorkspaceDiffEntry[], actor: WorkspaceSyncActor): Promise<WorkspaceFlushResult> {
  const result: WorkspaceFlushResult = { written: 0, skipped: 0, acknowledged: [], failed: [] };
  const valid: Array<{ item: WorkspaceDiffEntry; storage: WorkspaceStoredRecord }> = [];
  for (const change of changes) {
    const key = `${change.kind}::${change.entityId}`;
    if (!canRoleWriteWorkspaceKind(actor.role, Boolean(actor.isAdmin), change.kind)) {
      result.failed.push({ key, reason: 'FORBIDDEN' }); continue;
    }
    try {
      if (hasLegacyInlineFileData(change.previous?.payload)) {
        result.failed.push({ key, reason: 'COMMAND_REQUIRED', message: FILE_MIGRATION_REQUIRED_MESSAGE }); continue;
      }
      const item = { ...change, payload: serializeWorkspaceItem(change.kind, parseWorkspacePayload(change.payload)) };
      if (requiresCustomerCommand(item)) {
        result.failed.push({ key, reason: 'FORBIDDEN' }); continue;
      }
      if (requiresDocumentCommand(item)) {
        result.failed.push({ key, reason: 'COMMAND_REQUIRED', message: DOCUMENT_COMMAND_REQUIRED_MESSAGE }); continue;
      }
      if (requiresChatAttachmentCommand(item)) {
        result.failed.push({ key, reason: 'COMMAND_REQUIRED', message: CHAT_ATTACHMENTS_IMMUTABLE_MESSAGE }); continue;
      }
      valid.push({ item, storage: buildWorkspaceStoredRecord(item.kind, item.entityId, item.payload, actor, item.deleted, item.previous) });
    } catch {
      result.failed.push({ key, reason: 'INVALID' });
    }
  }
  for (let offset = 0; offset < valid.length; offset += MAX_BATCH_OPS) {
    const chunk = valid.slice(offset, offset + MAX_BATCH_OPS);
    try {
      const batch = writeBatch(db);
      for (const { item, storage } of chunk) {
        batch.set(doc(db, 'workspace_records', computeRecordDocId(item.kind, item.entityId)), { ...storage, updatedAt: serverTimestamp() });
      }
      await batch.commit();
      for (const { item, storage } of chunk) {
        result.acknowledged.push({ key: `${item.kind}::${item.entityId}`, payload: item.payload, deleted: item.deleted, storage });
      }
      result.written += chunk.length;
    } catch (error) {
      // Keep the batch atomic. A failed write is never marked synced or retried as partial individual writes.
      const code = (error as { code?: string })?.code || '';
      const reason = code.includes('permission-denied') ? 'FORBIDDEN' : code.includes('failed-precondition') ? 'CONFLICT' : 'NETWORK';
      for (const { item } of chunk) result.failed.push({ key: `${item.kind}::${item.entityId}`, reason });
      console.error('[workspaceCloudSync] Batch not acknowledged:', error);
    }
  }
  result.skipped = changes.length - result.written;
  return result;
}

export async function upsertSingleWorkspaceRecord(
  kind: WorkspaceRecordKind, entityId: string, data: unknown,
  actor: { uid: string; name: string; role?: RoleId; departmentId?: string }, deleted = false,
): Promise<void> {
  const docId = computeRecordDocId(kind, entityId);
  const payload = serializeWorkspaceItem(kind, data);
  parseWorkspacePayload(payload);
  try {
    await runTransaction(db, async (transaction) => {
      const ref = doc(db, 'workspace_records', docId);
      const snapshot = await transaction.get(ref);
      const previous = snapshot.exists() ? decodeWorkspaceEnvelope(docId, snapshot.data())?.storage : undefined;
      if (snapshot.exists() && !previous) throw new Error('Legacy record requires the approved v2 migration.');
      if (hasLegacyInlineFileData(previous?.payload)) {
        throw new Error(`COMMAND_REQUIRED: ${FILE_MIGRATION_REQUIRED_MESSAGE}`);
      }
      if (requiresCustomerCommand({ kind, entityId, payload, deleted, previous })) {
        throw new Error('Customer creation, deletion, tax identity and ownership require a server CRM command.');
      }
      if (requiresDocumentCommand({ kind, entityId, payload, deleted, previous })) {
        throw new Error(`COMMAND_REQUIRED: ${DOCUMENT_COMMAND_REQUIRED_MESSAGE}`);
      }
      if (requiresChatAttachmentCommand({ kind, entityId, payload, deleted, previous })) {
        throw new Error(`COMMAND_REQUIRED: ${CHAT_ATTACHMENTS_IMMUTABLE_MESSAGE}`);
      }
      const record = buildWorkspaceStoredRecord(kind, entityId, payload, {
        ...actor, role: actor.role || 'sales_executive',
      }, deleted, previous);
      transaction.set(ref, { ...record, updatedAt: serverTimestamp() });
    });
  } catch (error) { handleFirestoreError(error, OperationType.WRITE, `workspace_records/${docId}`); }
}

export function subscribeWorkspaceKind<T>(
  kind: WorkspaceRecordKind, onData: (items: T[]) => void, _maxDocs = 200,
  actor?: WorkspaceAccessActor,
): Unsubscribe {
  if (!actor) { console.error('[workspaceCloudSync] An authenticated actor is required for a scoped subscription.'); return () => {}; }
  let stopped = false;
  const unsubscribers: Unsubscribe[] = [];
  const groups = new Map<string, Map<string, T>>();
  const plans = buildWorkspaceReadPlans(actor, []).filter((plan) => plan.kinds.includes(kind)).map((plan) => ({ ...plan, kinds: [kind] }));
  void (async () => {
    try {
      const gate = await getDoc(doc(db, 'settings', 'workspace_sync'));
      if (stopped || !gate.exists() || gate.data().schemaVersion !== WORKSPACE_SCHEMA_VERSION || gate.data().migrationCompleted !== true) return;
      for (const plan of plans) {
        unsubscribers.push(onSnapshot(query(collection(db, 'workspace_records'), ...constraintsForPlan(plan)), (snapshot) => {
          if (stopped || snapshot.metadata.hasPendingWrites) return;
          const rows = new Map<string, T>();
          snapshot.forEach((document) => {
            const row = decodeWorkspaceEnvelope(document.id, document.data());
            if (row && !row.deleted) rows.set(row.docId, JSON.parse(row.payload) as T);
          });
          groups.set(plan.key, rows);
          if (groups.size !== plans.length) return;
          const merged = new Map<string, T>();
          for (const group of groups.values()) for (const [id, item] of group) merged.set(id, item);
          onData([...merged.values()]);
        }, (error) => console.error(`[workspaceCloudSync] ${kind} scoped subscription failed:`, error)));
      }
    } catch (error) { console.error(`[workspaceCloudSync] ${kind} readiness check failed:`, error); }
  })();
  return () => { stopped = true; unsubscribers.forEach((unsubscribe) => unsubscribe()); };
}

// --- /sailing_schedules (Shared Internal Sailing Schedule Bank) ---

export function subscribeSailingSchedules(
  onData: (entries: LocalScheduleEntry[]) => void
): Unsubscribe {
  const q = query(collection(db, 'sailing_schedules'), limit(500));
  return onSnapshot(
    q,
    (snap) => {
      const list: LocalScheduleEntry[] = [];
      snap.forEach((d) => {
        const data = d.data() as Record<string, unknown>;
        const updatedAtRaw = data.updatedAt as { toDate?: () => Date } | string | undefined;
        const updatedAt =
          typeof updatedAtRaw === 'string'
            ? updatedAtRaw
            : updatedAtRaw && typeof updatedAtRaw.toDate === 'function'
            ? updatedAtRaw.toDate().toISOString()
            : new Date().toISOString();
        list.push({
          id: typeof data.id === 'string' ? data.id : d.id,
          carrier: typeof data.carrier === 'string' ? data.carrier : '',
          service: typeof data.serviceName === 'string' ? data.serviceName : '—',
          vesselVoyage: typeof data.vesselVoyage === 'string' ? data.vesselVoyage : '',
          pol: typeof data.pol === 'string' ? data.pol : '',
          pod: typeof data.pod === 'string' ? data.pod : '',
          etd: typeof data.etd === 'string' ? data.etd : '',
          eta: typeof data.eta === 'string' ? data.eta : '',
          transitDays: typeof data.transitDays === 'number' ? data.transitDays : null,
          isDirect: Boolean(data.isDirect),
          tsHub: typeof data.tsHub === 'string' ? data.tsHub : '',
          cyCutoff: typeof data.cyCutoff === 'string' ? data.cyCutoff : '',
          siCutoff: typeof data.siCutoff === 'string' ? data.siCutoff : '',
          notes: typeof data.notes === 'string' ? data.notes : '',
          updatedAt,
        });
      });
      list.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
      onData(list);
    },
    (error) => {
      console.error('Firestore Error (sailing_schedules listen):', error);
    }
  );
}

export async function upsertSailingSchedules(
  entries: LocalScheduleEntry[],
  actor: { uid: string; name: string }
): Promise<void> {
  if (entries.length === 0) return;
  for (let i = 0; i < entries.length; i += MAX_BATCH_OPS) {
    const chunk = entries.slice(i, i + MAX_BATCH_OPS);
    const batch = writeBatch(db);
    for (const e of chunk) {
      const id = safeId(e.id, `sch_${Date.now().toString(36)}`);
      const payload: Record<string, unknown> = {
        id,
        carrier: clampStr(e.carrier, 120, 'Carrier'),
        serviceName: clampStr(e.service, 120),
        vesselVoyage: clampStr(e.vesselVoyage, 160),
        pol: clampStr(e.pol, 40, 'VNSGN'),
        pod: clampStr(e.pod, 40, 'SGSIN'),
        etd: clampStr(e.etd, 60),
        eta: clampStr(e.eta, 60),
        isDirect: Boolean(e.isDirect),
        tsHub: clampStr(e.tsHub, 60),
        cyCutoff: clampStr(e.cyCutoff, 60),
        siCutoff: clampStr(e.siCutoff, 60),
        notes: clampStr(e.notes, 1000),
        updatedBy: safeId(actor.uid),
        updatedByName: clampStr(actor.name, 120, 'Staff'),
        updatedAt: serverTimestamp(),
      };
      if (typeof e.transitDays === 'number' && Number.isFinite(e.transitDays)) {
        payload.transitDays = Math.min(365, Math.max(0, Math.round(e.transitDays)));
      }
      batch.set(doc(db, 'sailing_schedules', id), payload);
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'sailing_schedules');
    }
  }
}

export async function deleteCloudSailingSchedule(scheduleId: string): Promise<void> {
  const id = safeId(scheduleId);
  const path = `sailing_schedules/${id}`;
  try {
    await deleteDoc(doc(db, 'sailing_schedules', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- /quote_templates (Shared Quotation PDF Templates) ---

export function subscribeQuoteTemplates(
  onData: (templates: TemplateLayoutProfile[]) => void
): Unsubscribe {
  const q = query(collection(db, 'quote_templates'), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      const list: TemplateLayoutProfile[] = [];
      snap.forEach((d) => {
        const data = d.data() as Record<string, unknown>;
        if (typeof data.payload !== 'string') return;
        try {
          const parsed = JSON.parse(data.payload) as TemplateLayoutProfile;
          if (parsed && typeof parsed.id === 'string' && typeof parsed.name === 'string') {
            list.push(parsed);
          }
        } catch {
          // ignore malformed template
        }
      });
      onData(list);
    },
    (error) => {
      console.error('Firestore Error (quote_templates listen):', error);
    }
  );
}

export async function saveCloudQuoteTemplate(
  template: TemplateLayoutProfile,
  actor: { uid: string; name: string }
): Promise<{ savedToCloud: boolean; reason?: string }> {
  const id = safeId(template.id, `tpl_${Date.now().toString(36)}`);
  const serialized = JSON.stringify({ ...template, id });
  if (serialized.length > MAX_QUOTE_TEMPLATE_PAYLOAD_BYTES) {
    return {
      savedToCloud: false,
      reason: 'Ảnh nền mẫu PDF quá lớn (>178KB), chỉ lưu tạm trên máy này. Hãy nén ảnh nhỏ hơn để chia sẻ toàn đội.',
    };
  }
  const path = `quote_templates/${id}`;
  try {
    await setDoc(doc(db, 'quote_templates', id), {
      id,
      name: clampStr(template.name, 160, 'Custom Template'),
      payload: serialized,
      updatedBy: safeId(actor.uid),
      updatedByName: clampStr(actor.name, 120, 'Staff'),
      updatedAt: serverTimestamp(),
    });
    return { savedToCloud: true };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCloudQuoteTemplate(templateId: string): Promise<void> {
  const id = safeId(templateId);
  const path = `quote_templates/${id}`;
  try {
    await deleteDoc(doc(db, 'quote_templates', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
