import { canUserAccessThread, canUserViewEntityType } from '../src/domain/connectEngine.ts';
import { canAccessSalesScopedRecord } from '../src/domain/rbac.ts';
import { COMMERCIAL_KINDS, PERSONAL_KINDS, SHARED_KINDS, isFinanceRole, workspaceDocId } from '../src/domain/workspaceAccess.ts';
import type { WorkspaceRecordKind, WorkspaceStoredRecord } from '../src/domain/workspaceAccess.ts';
import type { ChatLinkedEntityType, ChatMessage, ChatThreadMeta, UserAccount } from '../src/domain/types.ts';
import { getServerDb } from './firebaseAdmin.ts';
import { identityToUser } from './firebaseAuth.ts';
import type { ApiIdentity } from './firebaseAuth.ts';
import { ApiError } from './requestControl.ts';

const LINK_KIND: Record<ChatLinkedEntityType, WorkspaceRecordKind> = {
  CUSTOMER: 'customer', RFQ: 'rfq', RATE: 'rate', QUOTATION: 'quotation',
  BOOKING: 'shipment', SHIPMENT: 'shipment', PROFIT_APPROVAL: 'shipment',
  TASK: 'task', DOCUMENT: 'document', INVOICE: 'invoice',
};

export function validCloudRecord(value: unknown, kind: WorkspaceRecordKind, entityId: string): value is WorkspaceStoredRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const row = value as WorkspaceStoredRecord;
  return row.schemaVersion === 2 && row.deleted === false && row.kind === kind && row.entityId === entityId
    && Boolean(row.payload && typeof row.payload === 'object' && !Array.isArray(row.payload))
    && row.payload.id === entityId && Number.isInteger(row.revision) && row.revision >= 1;
}

export function canReadLinkedRecord(identity: ApiIdentity, row: WorkspaceStoredRecord, owners: UserAccount[] = []): boolean {
  if (COMMERCIAL_KINDS.includes(row.kind)) {
    const payloadOwner = row.kind === 'customer' ? row.payload.ownerId : row.payload.salesOwnerId;
    return typeof payloadOwner === 'string' && payloadOwner === row.ownerId
      && canAccessSalesScopedRecord(identityToUser(identity), row.ownerId, owners);
  }
  if (PERSONAL_KINDS.includes(row.kind)) return row.ownerId === identity.uid;
  if (row.kind === 'invoice' || row.kind === 'kpi_target') return isFinanceRole(identity.role);
  if (row.kind === 'document') {
    if (row.visibility !== row.payload.accessLevel) return false;
    if (row.visibility === 'PUBLIC_TEAM') return true;
    if (row.visibility === 'FINANCE_ONLY') return isFinanceRole(identity.role);
    if (row.visibility === 'CONFIDENTIAL') return isFinanceRole(identity.role) || identity.role === 'sales_manager';
    return row.visibility === 'DEPARTMENT' && (identity.role === 'super_admin' || identity.role === 'executive_director'
      || Boolean(identity.departmentId && identity.departmentId === row.departmentId));
  }
  return SHARED_KINDS.includes(row.kind);
}

export async function loadCloudThreadContext(identity: ApiIdentity, threadId: string, taskIds: string[] = []) {
  if (!threadId || threadId.length > 128) throw new ApiError(400, 'THREAD_INVALID', 'Kênh trao đổi không hợp lệ.');
  const db = getServerDb();
  const migration = await db.doc('settings/workspace_sync').get();
  if (migration.get('schemaVersion') !== 2 || migration.get('migrationCompleted') !== true) {
    throw new ApiError(409, 'WORKSPACE_MIGRATION_REQUIRED', 'Dữ liệu workspace cần được kiểm tra và chuyển đổi trước khi dùng AI cho chat.');
  }
  const threadDocId = workspaceDocId('chat_thread', threadId);
  const snapshot = await db.doc(`workspace_records/${threadDocId}`).get();
  const row = snapshot.data();
  if (!snapshot.exists || !validCloudRecord(row, 'chat_thread', threadId)) throw new ApiError(403, 'THREAD_FORBIDDEN', 'Không thể truy cập kênh trao đổi này.');
  const thread = row.payload as unknown as ChatThreadMeta;
  if (!['DM', 'CHANNEL'].includes(thread.type) || !canUserAccessThread(identityToUser(identity), thread)) {
    throw new ApiError(403, 'THREAD_FORBIDDEN', 'Bạn không có quyền truy cập kênh trao đổi này.');
  }
  const messagesSnapshot = await db.collection('workspace_records')
    .where('schemaVersion', '==', 2).where('kind', '==', 'chat_message')
    .where('channelId', '==', threadDocId).where('deleted', '==', false)
    .orderBy('payload.timestamp', 'desc').limit(40).get();
  const messages = messagesSnapshot.docs.flatMap((document) => {
    const data = document.data();
    if (!validCloudRecord(data, 'chat_message', String(data.entityId || '')) || data.payload.channel !== threadId || data.payload.deletedAt) return [];
    return [data.payload as unknown as ChatMessage];
  }).reverse();

  let linkedRecord: Record<string, unknown> | null = null;
  const linkedKind = thread.linkedEntityType ? LINK_KIND[thread.linkedEntityType] : undefined;
  if (linkedKind && thread.linkedEntityId && thread.linkedEntityId.length <= 128 && canUserViewEntityType(identityToUser(identity), thread.linkedEntityType!)) {
    const linked = await db.doc(`workspace_records/${workspaceDocId(linkedKind, thread.linkedEntityId)}`).get();
    const data = linked.data();
    if (validCloudRecord(data, linkedKind, thread.linkedEntityId)) {
      const owners: UserAccount[] = [];
      if (identity.role === 'sales_manager' && COMMERCIAL_KINDS.includes(linkedKind) && data.ownerId !== identity.uid && /^[A-Za-z0-9_-]{1,128}$/.test(data.ownerId)) {
        const owner = await db.doc(`users/${data.ownerId}`).get();
        if (owner.exists && owner.get('status') === 'ACTIVE') owners.push({ id: owner.id, role: owner.get('role'), managerId: owner.get('managerId'), status: 'ACTIVE' } as UserAccount);
      }
      if (canReadLinkedRecord(identity, data, owners)) linkedRecord = data.payload;
    }
  }
  const validIds = [...new Set(taskIds.filter((id) => typeof id === 'string' && id.length > 0 && id.length <= 128))].slice(0, 20);
  const taskSnapshots = validIds.length ? await db.getAll(...validIds.map((id) => db.doc(`workspace_records/${workspaceDocId('task', id)}`))) : [];
  const tasks = taskSnapshots.flatMap((document, index) => {
    const data = document.data();
    if (!validCloudRecord(data, 'task', validIds[index])) return [];
    if (data.payload.sourceThreadId !== threadId && !(thread.linkedCode && data.payload.linkedEntity === thread.linkedCode)) return [];
    return [data.payload];
  });
  return { thread, messages, linkedRecord, tasks };
}
