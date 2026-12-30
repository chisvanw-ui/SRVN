import type { RoleId, UserAccount } from './types.ts';
import { getManagedSalesTeamIds } from './rbac.ts';

/** Version 2 stores a map, so Rules can validate the same ownership fields the UI uses. */
export const WORKSPACE_SCHEMA_VERSION = 2 as const;
export const WORKSPACE_KINDS = [
  'customer', 'carrier', 'rate', 'rfq', 'quotation', 'shipment', 'invoice', 'task',
  'chat_thread', 'chat_message', 'calendar_event', 'document', 'port', 'kpi_target',
  'email', 'email_log', 'notification', 'notice',
] as const;
export type WorkspaceRecordKind = typeof WORKSPACE_KINDS[number];
export const WORKSPACE_COLLECTION_TO_KIND = {
  customers: 'customer', carriers: 'carrier', rates: 'rate', rfqs: 'rfq', quotations: 'quotation',
  shipments: 'shipment', invoices: 'invoice', tasks: 'task', chatThreads: 'chat_thread',
  chatMessages: 'chat_message', calendarEvents: 'calendar_event', documents: 'document',
  ports: 'port', kpiTargets: 'kpi_target', emails: 'email', notifications: 'notification',
} as const satisfies Record<string, WorkspaceRecordKind>;
export type SyncedStateKey = keyof typeof WORKSPACE_COLLECTION_TO_KIND;


export const COMMERCIAL_KINDS: readonly WorkspaceRecordKind[] = ['customer', 'quotation', 'shipment'];
export const PERSONAL_KINDS: readonly WorkspaceRecordKind[] = ['email', 'email_log', 'notification'];
export const SHARED_KINDS: readonly WorkspaceRecordKind[] = ['carrier', 'rate', 'rfq', 'task', 'calendar_event', 'port', 'notice'];
export const MAX_OWNER_QUERY_IDS = 5;
export const MAX_WORKSPACE_PAYLOAD_BYTES = 118000;

export interface WorkspaceAccessActor {
  uid: string;
  name: string;
  role: RoleId;
  isAdmin?: boolean;
  departmentId?: string;
}

export interface WorkspaceAccessFields {
  ownerId: string;
  departmentId: string;
  readerIds: string[];
  channelId: string;
  visibility: string;
  financeOnly: boolean;
}

export interface WorkspaceStoredRecord extends WorkspaceAccessFields {
  schemaVersion: typeof WORKSPACE_SCHEMA_VERSION;
  kind: WorkspaceRecordKind;
  entityId: string;
  payload: Record<string, unknown>;
  deleted: boolean;
  revision: number;
  updatedBy: string;
  updatedByName?: string;
  updatedAt?: unknown;
}

export interface WorkspaceReadPlan {
  key: string;
  kinds: WorkspaceRecordKind[];
  ownerIds?: string[];
  visibility?: string[];
  readerId?: string;
  departmentId?: string;
  financeOnly?: boolean;
  channelIds?: string[];
}

const validId = (value: unknown): value is string => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
const asString = (value: unknown): string => typeof value === 'string' ? value : '';
const asIds = (value: unknown): string[] => Array.isArray(value) && value.every(validId) ? Array.from(new Set(value)) : [];

export function isWorkspaceKind(value: unknown): value is WorkspaceRecordKind {
  return typeof value === 'string' && (WORKSPACE_KINDS as readonly string[]).includes(value);
}

export function payloadByteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

export function parseWorkspacePayload(payload: string): Record<string, unknown> {
  const value: unknown = JSON.parse(payload);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Workspace payload must be an object.');
  if (payloadByteLength(payload) > MAX_WORKSPACE_PAYLOAD_BYTES) throw new Error('Workspace payload exceeds 118 KB.');
  return value as Record<string, unknown>;
}

export function isFinanceRole(role: RoleId): boolean {
  return role === 'super_admin' || role === 'executive_director' || role === 'finance_controller';
}

/** Preserves the existing document ID algorithm; existing records keep their original addresses. */
export function workspaceDocId(kind: WorkspaceRecordKind, entityId: string): string {
  const raw = `${kind}__${(entityId || '').replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  if (raw.length <= 128) return raw;
  let hash = 2166136261;
  const input = `${kind}:${entityId}`;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `${raw.slice(0, 120)}_${(hash >>> 0).toString(36).slice(0, 7)}`;
}

export function deriveWorkspaceAccess(
  kind: WorkspaceRecordKind,
  payload: Record<string, unknown>,
  actor: WorkspaceAccessActor,
  previous?: WorkspaceAccessFields,
): WorkspaceAccessFields {
  const access: WorkspaceAccessFields = {
    ownerId: '', departmentId: '', readerIds: [], channelId: '', visibility: 'COMPANY', financeOnly: false,
  };
  if (COMMERCIAL_KINDS.includes(kind)) {
    const ownerId = kind === 'customer' ? payload.ownerId : payload.salesOwnerId;
    if (!validId(ownerId)) throw new Error(`Missing or invalid owner for ${kind}.`);
    return { ...access, ownerId, visibility: 'COMMERCIAL' };
  }
  if (kind === 'invoice' || kind === 'kpi_target') return { ...access, visibility: 'FINANCE', financeOnly: true };
  if (PERSONAL_KINDS.includes(kind)) {
    const ownerId = previous?.ownerId || actor.uid;
    if (!validId(ownerId)) throw new Error('Missing private record owner.');
    return { ...access, ownerId, visibility: 'PERSONAL' };
  }
  if (kind === 'chat_thread') {
    const dm = payload.type === 'DM' || asString(payload.id).startsWith('dm:');
    const readerIds = asIds(payload.participantIds);
    const adminIds = asIds(payload.adminIds);
    if (readerIds.length > 50 || adminIds.some((id) => !readerIds.includes(id))) {
      throw new Error('Channel administrators must be included in its participants.');
    }
    if (dm && readerIds.length !== 2) throw new Error('A direct message needs exactly two participants.');
    return {
      ...access,
      ownerId: asString(payload.createdBy) || previous?.ownerId || actor.uid,
      departmentId: asString(payload.departmentId), readerIds,
      visibility: dm ? 'DM' : payload.visibility === 'PRIVATE' ? 'PRIVATE' : 'COMPANY',
      financeOnly: payload.linkedEntityType === 'PROFIT_APPROVAL' || payload.channelKind === 'PROFIT_APPROVAL',
    };
  }
  if (kind === 'chat_message') {
    if (!validId(payload.senderId) || !asString(payload.channel)) throw new Error('Message sender and channel are required.');
    return { ...access, ownerId: payload.senderId, visibility: 'CHANNEL', channelId: workspaceDocId('chat_thread', asString(payload.channel)) };
  }
  if (kind === 'document') {
    const visibility = asString(payload.accessLevel);
    if (!['PUBLIC_TEAM', 'DEPARTMENT', 'FINANCE_ONLY', 'CONFIDENTIAL'].includes(visibility)) throw new Error('Invalid document access level.');
    return {
      ...access, visibility, ownerId: previous?.ownerId || actor.uid,
      departmentId: previous?.departmentId ?? actor.departmentId ?? '', financeOnly: visibility === 'FINANCE_ONLY',
    };
  }
  return access;
}

export function buildWorkspaceStoredRecord(
  kind: WorkspaceRecordKind, entityId: string, payload: string, actor: WorkspaceAccessActor,
  deleted = false, previous?: WorkspaceStoredRecord,
): WorkspaceStoredRecord {
  if (!validId(actor.uid) || !entityId || entityId.length > 128) throw new Error('Invalid workspace identity.');
  const parsed = parseWorkspacePayload(payload);
  if (asString(kind === 'port' ? parsed.code : parsed.id) !== entityId) throw new Error('Payload ID does not match its envelope.');
  return {
    schemaVersion: WORKSPACE_SCHEMA_VERSION, kind, entityId, payload: parsed, deleted,
    revision: (previous?.revision ?? 0) + 1,
    ...deriveWorkspaceAccess(kind, parsed, actor, previous),
    updatedBy: actor.uid, updatedByName: actor.name.trim().slice(0, 120) || 'Staff',
  };
}

export function buildWorkspaceReadPlans(actor: WorkspaceAccessActor, users: UserAccount[]): WorkspaceReadPlan[] {
  const finance = isFinanceRole(actor.role);
  const elevated = actor.role === 'super_admin' || actor.role === 'executive_director';
  const plans: WorkspaceReadPlan[] = [{ key: 'shared', kinds: [...SHARED_KINDS] }];
  const scope = getManagedSalesTeamIds({ id: actor.uid, role: actor.role }, users);
  if (scope === 'ALL') plans.push({ key: 'commercial', kinds: [...COMMERCIAL_KINDS] });
  else for (let offset = 0; offset < scope.length; offset += MAX_OWNER_QUERY_IDS) {
    const owners = scope.slice(offset, offset + MAX_OWNER_QUERY_IDS);
    plans.push({ key: `commercial:${owners.join(',')}`, kinds: [...COMMERCIAL_KINDS], ownerIds: owners });
  }
  if (finance) plans.push({ key: 'invoices', kinds: ['invoice'] });
  if (finance || actor.role === 'sales_manager') plans.push({ key: 'kpi', kinds: ['kpi_target'] });
  plans.push({ key: 'personal', kinds: [...PERSONAL_KINDS], ownerIds: [actor.uid] });
  const financeFilter = finance ? {} : { financeOnly: false };
  plans.push({ key: 'channels:company', kinds: ['chat_thread'], visibility: ['COMPANY'], ...financeFilter });
  plans.push({ key: 'channels:member', kinds: ['chat_thread'], visibility: ['DM', 'PRIVATE'], readerId: actor.uid, ...financeFilter });
  if (elevated) plans.push({ key: 'channels:private', kinds: ['chat_thread'], visibility: ['PRIVATE'], ...financeFilter });
  else if (actor.departmentId) plans.push({ key: 'channels:department', kinds: ['chat_thread'], visibility: ['PRIVATE'], departmentId: actor.departmentId, ...financeFilter });
  const docVisibility = ['PUBLIC_TEAM'];
  if (finance) docVisibility.push('FINANCE_ONLY');
  if (finance || actor.role === 'sales_manager') docVisibility.push('CONFIDENTIAL');
  if (elevated) docVisibility.push('DEPARTMENT');
  plans.push({ key: 'documents:role', kinds: ['document'], visibility: docVisibility });
  if (!elevated && actor.departmentId) plans.push({ key: 'documents:department', kinds: ['document'], visibility: ['DEPARTMENT'], departmentId: actor.departmentId });
  return plans;
}

export interface LegacyWorkspaceExport {
  docId: string;
  kind: unknown;
  entityId: unknown;
  payload: unknown;
  deleted?: boolean;
  updatedBy?: string;
  updatedByName?: string;
  updatedAt?: unknown;
  [key: string]: unknown;
}

/** Offline planning only. Ambiguous records are preserved in quarantine, never discarded or guessed. */
export function planWorkspaceMigration(records: LegacyWorkspaceExport[], users: UserAccount[]) {
  const converted: Array<{ docId: string; data: WorkspaceStoredRecord; original: LegacyWorkspaceExport }> = [];
  const quarantined: Array<{ original: LegacyWorkspaceExport; reason: string }> = [];
  const seen = new Set<string>();
  for (const original of records) {
    try {
      if (!isWorkspaceKind(original.kind) || typeof original.entityId !== 'string') throw new Error('Unknown kind or missing entityId.');
      if (!validId(original.docId) || seen.has(original.docId)) throw new Error('Invalid or duplicate document ID.');
      seen.add(original.docId);
      if (original.schemaVersion === WORKSPACE_SCHEMA_VERSION) {
        const data = original as unknown as WorkspaceStoredRecord;
        if (!data.payload || typeof data.payload !== 'object' || !Number.isInteger(data.revision)) throw new Error('Invalid v2 record.');
        converted.push({ docId: original.docId, data, original });
        continue;
      }
      if (typeof original.payload !== 'string') throw new Error('Legacy payload must be a JSON string.');
      const parsed = parseWorkspacePayload(original.payload);
      const actor = users.find((user) => user.id === original.updatedBy);
      if (!actor) throw new Error('Updater missing from supplied directory; provide an explicit owner mapping.');
      if (original.deleted && Object.keys(parsed).length === 0) throw new Error('Legacy tombstone has no payload; recover the original record from backup.');
      const data = buildWorkspaceStoredRecord(original.kind, original.entityId, original.payload, {
        uid: actor.id, name: original.updatedByName || actor.name, role: actor.role, departmentId: actor.departmentId,
      }, Boolean(original.deleted));
      if (COMMERCIAL_KINDS.includes(original.kind) && !users.some((user) => user.id === data.ownerId)) {
        throw new Error('Commercial owner missing from supplied directory.');
      }
      if (original.kind === 'email' && parsed.fromEmail !== actor.email) {
        throw new Error('Email ownership is ambiguous; updater does not match sender.');
      }
      converted.push({ docId: original.docId, data: { ...data, updatedAt: original.updatedAt }, original });
    } catch (error) {
      quarantined.push({ original, reason: error instanceof Error ? error.message : 'Invalid record.' });
    }
  }
  return { schemaVersion: WORKSPACE_SCHEMA_VERSION, inputCount: records.length, converted, quarantined, readyForReview: quarantined.length === 0 };
}
