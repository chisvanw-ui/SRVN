import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import type { LocalScheduleEntry } from '../domain/localScheduleBank';
import type { TemplateLayoutProfile } from '../domain/pdfTemplateEngine';
import type { RoleId } from '../domain/types';

export type WorkspaceRecordKind =
  | 'customer'
  | 'carrier'
  | 'rate'
  | 'rfq'
  | 'quotation'
  | 'shipment'
  | 'invoice'
  | 'task'
  | 'chat_thread'
  | 'chat_message'
  | 'calendar_event'
  | 'document'
  | 'port'
  | 'kpi_target'
  | 'email'
  | 'email_log'
  | 'notification'
  | 'notice';

export const WORKSPACE_COLLECTION_TO_KIND = {
  customers: 'customer',
  carriers: 'carrier',
  rates: 'rate',
  rfqs: 'rfq',
  quotations: 'quotation',
  shipments: 'shipment',
  invoices: 'invoice',
  tasks: 'task',
  chatThreads: 'chat_thread',
  chatMessages: 'chat_message',
  calendarEvents: 'calendar_event',
  documents: 'document',
  ports: 'port',
  kpiTargets: 'kpi_target',
  emails: 'email',
  notifications: 'notification',
} as const satisfies Record<string, WorkspaceRecordKind>;

export type SyncedStateKey = keyof typeof WORKSPACE_COLLECTION_TO_KIND;

export interface WorkspaceRecordEnvelope {
  docId: string;
  kind: WorkspaceRecordKind;
  entityId: string;
  payload: string;
  deleted: boolean;
  updatedBy: string;
  updatedByName?: string;
}

export interface WorkspaceSyncActor {
  uid: string;
  name: string;
  role: RoleId;
  isAdmin?: boolean;
}

export interface WorkspaceDiffEntry {
  kind: WorkspaceRecordKind;
  entityId: string;
  payload: string;
  deleted: boolean;
}

export const MAX_WORKSPACE_PAYLOAD_BYTES = 118000;
export const MAX_QUOTE_TEMPLATE_PAYLOAD_BYTES = 178000;
const MAX_BATCH_OPS = 300;

function clampStr(val: string | undefined, max: number, fallback = ''): string {
  const clean = (val ?? fallback).trim();
  return clean.slice(0, max);
}

function safeId(val: string, fallback = 'id_default'): string {
  const cleaned = (val || '').replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  return cleaned || fallback;
}

function shortHash(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36).slice(0, 7);
}

export function computeRecordDocId(kind: WorkspaceRecordKind, entityId: string): string {
  const raw = `${kind}__${(entityId || '').replace(/[^a-zA-Z0-9_\-]/g, '_')}`;
  if (raw.length <= 128) return raw;
  const hash = shortHash(`${kind}:${entityId}`);
  return `${raw.slice(0, 120)}_${hash}`;
}

export function getEntityId(kind: WorkspaceRecordKind, item: unknown): string | null {
  if (!item || typeof item !== 'object') return null;
  const obj = item as Record<string, unknown>;
  if (kind === 'port') {
    return typeof obj.code === 'string' && obj.code.trim() ? obj.code.trim() : null;
  }
  return typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : null;
}

/**
 * Mirrors firestore.rules `canWriteWorkspaceKind(k)` so client only submits writes allowed for caller's RBAC tier.
 */
export function canRoleWriteWorkspaceKind(
  role: RoleId | undefined,
  isAdminFlag: boolean,
  kind: WorkspaceRecordKind
): boolean {
  if (isAdminFlag || role === 'super_admin') return true;
  if (!role) return false;
  if (kind === 'rate' || kind === 'carrier' || kind === 'port') {
    return role === 'pricing_ops';
  }
  if (kind === 'invoice') {
    return role === 'executive_director' || role === 'finance_controller';
  }
  if (kind === 'kpi_target') {
    return role === 'executive_director' || role === 'sales_manager' || role === 'finance_controller';
  }
  if (kind === 'customer' || kind === 'quotation') {
    return role === 'executive_director' || role === 'sales_manager' || role === 'sales_executive';
  }
  return true;
}

/**
 * Serializes an operational record cleanly while stripping oversized base64 attachment blobs
 * so Firestore document limits and quota caps are never violated.
 */
export function serializeWorkspaceItem(kind: WorkspaceRecordKind, item: unknown): string {
  try {
    return JSON.stringify(item, (key, value) => {
      if (key === 'localDataBase64' && typeof value === 'string' && value.length > 4096) {
        return undefined;
      }
      if (kind === 'chat_message' && key === 'deliveryStatus' && value === 'SENDING') {
        return 'SENT';
      }
      return value;
    });
  } catch {
    return '{}';
  }
}

export function subscribeWorkspaceRecords(
  onData: (records: WorkspaceRecordEnvelope[]) => void,
  onStatusChange?: (status: 'CONNECTED' | 'ERROR') => void
): Unsubscribe {
  const path = 'workspace_records';
  const q = query(collection(db, path), limit(800));
  return onSnapshot(
    q,
    (snap) => {
      const rows: WorkspaceRecordEnvelope[] = [];
      snap.forEach((d) => {
        const data = d.data() as Record<string, unknown>;
        if (
          typeof data.kind === 'string' &&
          typeof data.entityId === 'string' &&
          typeof data.payload === 'string'
        ) {
          rows.push({
            docId: d.id,
            kind: data.kind as WorkspaceRecordKind,
            entityId: data.entityId,
            payload: data.payload,
            deleted: Boolean(data.deleted),
            updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : '',
            updatedByName: typeof data.updatedByName === 'string' ? data.updatedByName : undefined,
          });
        }
      });
      onStatusChange?.('CONNECTED');
      onData(rows);
    },
    (error) => {
      onStatusChange?.('ERROR');
      console.error('Firestore Error (workspace_records listen):', error);
    }
  );
}

export async function flushWorkspaceDiffs(
  changes: WorkspaceDiffEntry[],
  actor: WorkspaceSyncActor
): Promise<{ written: number; skipped: number }> {
  const allowed = changes.filter((c) => {
    if (!canRoleWriteWorkspaceKind(actor.role, Boolean(actor.isAdmin), c.kind)) {
      return false;
    }
    if (!c.entityId || c.entityId.length > 128) return false;
    if (c.payload.length < 2 || c.payload.length > MAX_WORKSPACE_PAYLOAD_BYTES) {
      console.warn(
        `[workspaceCloudSync] Skipped oversized ${c.kind}:${c.entityId} (${c.payload.length} bytes)`
      );
      return false;
    }
    return true;
  });

  if (allowed.length === 0) {
    return { written: 0, skipped: changes.length };
  }

  let written = 0;
  for (let i = 0; i < allowed.length; i += MAX_BATCH_OPS) {
    const chunk = allowed.slice(i, i + MAX_BATCH_OPS);
    const batch = writeBatch(db);
    for (const item of chunk) {
      const docId = computeRecordDocId(item.kind, item.entityId);
      const ref = doc(db, 'workspace_records', docId);
      batch.set(ref, {
        kind: item.kind,
        entityId: clampStr(item.entityId, 128, docId),
        payload: item.payload,
        deleted: Boolean(item.deleted),
        updatedBy: safeId(actor.uid),
        updatedByName: clampStr(actor.name, 120, 'Staff'),
        updatedAt: serverTimestamp(),
      });
    }
    try {
      await batch.commit();
      written += chunk.length;
    } catch (error) {
      console.error('[workspaceCloudSync] Batch commit failed:', error);
      // Fallback: write individually so one bad record doesn't block all others
      for (const item of chunk) {
        const docId = computeRecordDocId(item.kind, item.entityId);
        try {
          await setDoc(doc(db, 'workspace_records', docId), {
            kind: item.kind,
            entityId: clampStr(item.entityId, 128, docId),
            payload: item.payload,
            deleted: Boolean(item.deleted),
            updatedBy: safeId(actor.uid),
            updatedByName: clampStr(actor.name, 120, 'Staff'),
            updatedAt: serverTimestamp(),
          });
          written += 1;
        } catch (innerErr) {
          console.warn(`[workspaceCloudSync] Skipped ${docId}:`, innerErr);
        }
      }
    }
  }

  return { written, skipped: changes.length - written };
}

export async function upsertSingleWorkspaceRecord(
  kind: WorkspaceRecordKind,
  entityId: string,
  data: unknown,
  actor: { uid: string; name: string },
  deleted = false
): Promise<void> {
  const docId = computeRecordDocId(kind, entityId);
  const payload = serializeWorkspaceItem(kind, data);
  if (payload.length > MAX_WORKSPACE_PAYLOAD_BYTES) {
    throw new Error('Dữ liệu quá lớn để lưu lên máy chủ (vượt quá 118KB).');
  }
  const path = `workspace_records/${docId}`;
  try {
    await setDoc(doc(db, 'workspace_records', docId), {
      kind,
      entityId: clampStr(entityId, 128, docId),
      payload,
      deleted,
      updatedBy: safeId(actor.uid),
      updatedByName: clampStr(actor.name, 120, 'Staff'),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeWorkspaceKind<T>(
  kind: WorkspaceRecordKind,
  onData: (items: T[]) => void,
  maxDocs = 200
): Unsubscribe {
  const q = query(collection(db, 'workspace_records'), where('kind', '==', kind), limit(maxDocs));
  return onSnapshot(
    q,
    (snap) => {
      const items: T[] = [];
      snap.forEach((d) => {
        const data = d.data() as Record<string, unknown>;
        if (data.deleted === true || typeof data.payload !== 'string') return;
        try {
          items.push(JSON.parse(data.payload) as T);
        } catch {
          // ignore malformed payload
        }
      });
      onData(items);
    },
    (error) => {
      console.error(`Firestore Error (workspace_records:${kind}):`, error);
    }
  );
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
