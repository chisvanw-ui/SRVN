import { FieldValue, type Firestore, type Transaction } from 'firebase-admin/firestore';
import { ROLE_PERMISSIONS, hasPermission } from '../src/domain/rbac.ts';
import { buildWorkspaceStoredRecord, isFinanceRole, workspaceDocId, type WorkspaceRecordKind, type WorkspaceStoredRecord } from '../src/domain/workspaceAccess.ts';
import type { ChatAttachment, DocumentCategory, DocumentRecord, DocumentVersion, PrivateFileReceipt, RoleId } from '../src/domain/types.ts';
import type { ApiIdentity } from './firebaseAuth.ts';
import { getServerDb } from './firebaseAdmin.ts';
import { ApiError } from './requestControl.ts';
import { MAX_PRIVATE_FILE_BYTES, PRIVATE_FILE_ID, sha256, type PrivateFileStore } from './privateFileStore.ts';
import { createPrivateFileStore } from './privateFileStoreFactory.ts';

type Json = Record<string, unknown>;
type Access = DocumentRecord['accessLevel'];
type DocumentInput = Pick<DocumentRecord, 'name' | 'category' | 'linkedType' | 'linkedRef' | 'accessLevel'> & { contentPreview?: string };
type Source = { threadId: string; messageId: string; attachmentId: string };
type Binding = { kind: 'chat'; threadId: string; attachmentId: string; category: DocumentCategory; accessLevel: Access }
  | { kind: 'document'; documentId: string; version: number };
export interface PrivateFileRecord extends PrivateFileReceipt {
  schemaVersion: 1; storageKey: string; uploadedBy: string; departmentId: string;
  fingerprint: string; binding: Binding; source?: Source;
}
type Upload = { file: PrivateFileReceipt; fingerprint: string; notes: string; operationId: string;
  chat?: Extract<Binding, { kind: 'chat' }>; document?: DocumentInput; documentId?: string; expectedRevision?: number;
  source?: Source; sourceFileId?: string };
export interface DocumentFileResult { ok: true; file: PrivateFileReceipt; document: DocumentRecord; revision: number; }
export interface ChatFileResult { ok: true; file: PrivateFileReceipt; attachment: ChatAttachment; }

const CATEGORIES = ['BILL_OF_LADING', 'AIR_WAYBILL', 'COMMERCIAL_INVOICE', 'PACKING_LIST', 'CERT_OF_ORIGIN', 'CUSTOMS_DECLARATION', 'QUOTATION_PDF', 'CONTRACT'];
const ACCESS_LEVELS = ['PUBLIC_TEAM', 'DEPARTMENT', 'FINANCE_ONLY', 'CONFIDENTIAL'];
const MIME_EXTENSIONS: Record<string, string[]> = {
  'application/pdf': ['pdf'], 'image/png': ['png'], 'image/jpeg': ['jpg', 'jpeg'], 'image/webp': ['webp'],
  'application/vnd.ms-excel': ['xls'], 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['xlsx'],
  'application/msword': ['doc'], 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['docx'],
  'text/plain': ['txt'], 'text/csv': ['csv'],
};
function fail(status: number, code: string, message: string): never { throw new ApiError(status, code, message); }
function object(value: unknown): Json {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(400, 'INVALID_INPUT', 'Thông tin tệp không hợp lệ.');
  return value as Json;
}
function text(value: unknown, maximum: number, required = true): string {
  if (typeof value !== 'string' || value.length > maximum || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) fail(400, 'INVALID_INPUT', 'Trường thông tin không hợp lệ.');
  const result = value.trim();
  if (required && !result) fail(400, 'INVALID_INPUT', 'Vui lòng nhập đầy đủ thông tin tệp.');
  return result;
}
function id(value: unknown): string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_:-]{1,128}$/.test(value)) fail(400, 'INVALID_ID', 'Mã tệp hoặc bản ghi không hợp lệ.');
  return value;
}
function selection<T extends string>(value: unknown, options: readonly string[]): T {
  if (typeof value !== 'string' || !options.includes(value)) fail(400, 'INVALID_INPUT', 'Phân loại tệp không hợp lệ.');
  return value as T;
}
function documentInput(raw: unknown): DocumentInput {
  const data = object(raw);
  const linkedType = selection<DocumentRecord['linkedType']>(data.linkedType, ['SHIPMENT', 'QUOTATION', 'CUSTOMER', 'INTERNAL']);
  const result: DocumentInput = { name: text(data.name, 180), category: selection(data.category, CATEGORIES), linkedType,
    linkedRef: text(data.linkedRef ?? '', 128, linkedType !== 'INTERNAL'), accessLevel: selection(data.accessLevel, ACCESS_LEVELS) };
  if (data.contentPreview !== undefined) result.contentPreview = text(data.contentPreview, 2000, false);
  return result;
}
function sourceInput(data: Json): Source { return { threadId: id(data.threadId), messageId: id(data.messageId), attachmentId: id(data.attachmentId) }; }
function digest(value: unknown): string {
  const stable = (item: unknown): unknown => Array.isArray(item) ? item.map(stable) : item && typeof item === 'object'
    ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b)).map(([key, child]) => [key, stable(child)])) : item;
  return sha256(JSON.stringify(stable(value)));
}

/** Extension and byte signatures are checked independently of the browser MIME hint.
 * Downloads are always attachments with nosniff; files are never executed or rendered inline. */
export function validatePrivateFile(fileName: unknown, mimeType: unknown, bytes: Buffer): { fileName: string; mimeType: string } {
  const name = text(fileName, 180);
  const mime = text(mimeType, 120);
  if (name !== fileName || /[\\/:<>"|?*\r\n\t]/.test(name) || /^[.]/.test(name)
    || /[. ]$/.test(name) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) fail(400, 'INVALID_FILENAME', 'Tên tệp chứa ký tự không được hỗ trợ.');
  if (!Buffer.isBuffer(bytes) || bytes.length < 1 || bytes.length > MAX_PRIVATE_FILE_BYTES) fail(413, 'FILE_SIZE_LIMIT', 'Mỗi tệp phải có dung lượng từ 1 byte đến 10 MiB.');
  const extension = name.split('.').pop()!.toLowerCase();
  if (!Object.hasOwn(MIME_EXTENSIONS, mime) || !MIME_EXTENSIONS[mime].includes(extension)) fail(415, 'FILE_TYPE_UNSUPPORTED', 'Loại tệp hoặc phần mở rộng không được hỗ trợ.');
  const prefix = bytes.subarray(0, 12);
  let matches = true;
  if (mime === 'application/pdf') matches = prefix.subarray(0, 5).toString('ascii') === '%PDF-';
  else if (mime === 'image/png') matches = prefix.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  else if (mime === 'image/jpeg') matches = prefix.subarray(0, 3).equals(Buffer.from([255, 216, 255]));
  else if (mime === 'image/webp') matches = prefix.subarray(0, 4).toString('ascii') === 'RIFF' && prefix.subarray(8, 12).toString('ascii') === 'WEBP';
  else if (mime.includes('openxmlformats')) matches = prefix.subarray(0, 4).equals(Buffer.from([80, 75, 3, 4]));
  else if (mime === 'application/msword' || mime === 'application/vnd.ms-excel') matches = prefix.subarray(0, 8).equals(Buffer.from([208, 207, 17, 224, 161, 177, 26, 225]));
  else if (mime.startsWith('text/')) {
    matches = !bytes.includes(0);
    // Excel Unicode Text exports can be UTF-16. Preserve the original bytes;
    // NUL code units require a valid BOM and well-formed text.
    const utf16 = bytes[0] === 255 && bytes[1] === 254 ? 'utf-16le' : bytes[0] === 254 && bytes[1] === 255 ? 'utf-16be' : '';
    if (utf16) {
      try { new TextDecoder(utf16, { fatal: true }).decode(bytes); matches = bytes.length % 2 === 0; }
      catch { matches = false; }
    }
  }
  if (!matches) fail(415, 'FILE_CONTENT_MISMATCH', 'Nội dung tệp không khớp loại tệp đã chọn.');
  return { fileName: name, mimeType: mime };
}

function accessAllowed(actor: ApiIdentity, access: Access, departmentId: string): boolean {
  if (access === 'PUBLIC_TEAM') return true;
  if (access === 'FINANCE_ONLY') return isFinanceRole(actor.role);
  if (access === 'CONFIDENTIAL') return isFinanceRole(actor.role) || actor.role === 'sales_manager';
  return access === 'DEPARTMENT' && (actor.isAdmin || actor.role === 'executive_director' || Boolean(departmentId && actor.departmentId === departmentId));
}
function receipt(file: PrivateFileRecord | PrivateFileReceipt): PrivateFileReceipt {
  return { fileId: file.fileId, fileName: file.fileName, mimeType: file.mimeType, sizeBytes: file.sizeBytes,
    checksumSha256: file.checksumSha256, uploadedAt: file.uploadedAt };
}
function chatAttachment(file: PrivateFileRecord): ChatAttachment {
  if (file.binding.kind !== 'chat') fail(403, 'FILE_FORBIDDEN', 'Không thể truy cập tệp này.');
  return { id: file.binding.attachmentId, ...receipt(file), fileSizeKb: Math.ceil(file.sizeBytes / 1024),
    category: file.binding.category, accessLevel: file.binding.accessLevel, uploadStatus: 'UPLOADED' };
}

class Context {
  readonly db: Firestore;
  readonly tx: Transaction;
  constructor(db: Firestore, tx: Transaction) { this.db = db; this.tx = tx; }

  async actor(identity: ApiIdentity): Promise<ApiIdentity> {
    if (!Number.isFinite(identity.tokenExpiresAt) || identity.tokenExpiresAt <= Date.now()) fail(401, 'AUTH_INVALID', 'Phiên đăng nhập đã hết hạn.');
    const [profile, ready] = await this.tx.getAll(this.db.doc('users/' + id(identity.uid)), this.db.doc('settings/workspace_sync'));
    const data = profile.data();
    if (!data || data.uid !== identity.uid || data.status !== 'ACTIVE' || !Object.hasOwn(ROLE_PERMISSIONS, data.role)) fail(403, 'MEMBERSHIP_INACTIVE', 'Quyền thành viên không còn hợp lệ.');
    let isAdmin = false;
    if (data.role === 'super_admin') {
      const marker = await this.tx.get(this.db.doc('admins/' + identity.uid));
      isAdmin = marker.exists && marker.get('uid') === identity.uid;
      if (!isAdmin) fail(403, 'ADMIN_UNVERIFIED', 'Quyền Admin chưa được xác minh.');
    }
    if (!hasPermission(data.role as RoleId, 'documents:view')) fail(403, 'FILE_FORBIDDEN', 'Vai trò hiện tại không được sử dụng kho tệp.');
    if (ready.get('schemaVersion') !== 2 || ready.get('migrationCompleted') !== true) fail(409, 'WORKSPACE_MIGRATION_REQUIRED', 'Workspace chưa hoàn tất đồng bộ. Vui lòng liên hệ quản trị viên.');
    return { ...identity, role: data.role, displayName: typeof data.displayName === 'string' ? data.displayName : identity.displayName,
      departmentId: typeof data.departmentId === 'string' ? data.departmentId : '', isAdmin };
  }

  async record(kind: WorkspaceRecordKind, entityId: string, optional = false): Promise<WorkspaceStoredRecord | null> {
    const snap = await this.tx.get(this.db.doc('workspace_records/' + workspaceDocId(kind, id(entityId))));
    if (!snap.exists && optional) return null;
    const row = snap.data() as WorkspaceStoredRecord | undefined;
    if (!row || row.schemaVersion !== 2 || row.kind !== kind || row.entityId !== entityId || row.deleted !== false
      || !row.payload || row.payload.id !== entityId || !Number.isInteger(row.revision) || row.revision < 1) {
      fail(409, 'RECORD_NOT_READY', 'Bản ghi chưa được đồng bộ hoặc không còn khả dụng.');
    }
    return row;
  }

  async thread(actor: ApiIdentity, threadId: string): Promise<WorkspaceStoredRecord> {
    const row = (await this.record('chat_thread', threadId))!;
    const finance = row.payload.linkedEntityType === 'PROFIT_APPROVAL' || row.payload.channelKind === 'PROFIT_APPROVAL';
    if (row.financeOnly !== finance || (finance && !isFinanceRole(actor.role))
      || (row.payload.companyId && row.payload.companyId !== 'sunrise-vn')) fail(403, 'THREAD_FORBIDDEN', 'Không thể truy cập kênh trao đổi này.');
    const dm = row.payload.type === 'DM' || threadId.startsWith('dm:');
    const readers = row.readerIds;
    if (!Array.isArray(readers) || JSON.stringify(readers) !== JSON.stringify(row.payload.participantIds || [])
      || row.departmentId !== (row.payload.departmentId || '')) fail(403, 'THREAD_FORBIDDEN', 'Quyền kênh trao đổi không hợp lệ.');
    const allowed = dm ? row.visibility === 'DM' && readers.length === 2 && readers.includes(actor.uid)
      : row.visibility === 'COMPANY' && row.payload.visibility !== 'PRIVATE'
        || row.visibility === 'PRIVATE' && row.payload.visibility === 'PRIVATE' && (readers.includes(actor.uid) || actor.isAdmin
          || actor.role === 'executive_director' || Boolean(row.departmentId && row.departmentId === actor.departmentId));
    if (!allowed) fail(403, 'THREAD_FORBIDDEN', 'Bạn không có quyền truy cập kênh trao đổi này.');
    return row;
  }

  async document(actor: ApiIdentity, documentId: string): Promise<WorkspaceStoredRecord> {
    const row = (await this.record('document', documentId))!;
    if (row.visibility !== row.payload.accessLevel || !accessAllowed(actor, row.visibility as Access, row.departmentId)) fail(403, 'DOCUMENT_FORBIDDEN', 'Bạn không có quyền truy cập chứng từ này.');
    return row;
  }

  async file(fileId: string, optional = false): Promise<PrivateFileRecord | null> {
    if (!PRIVATE_FILE_ID.test(fileId)) fail(404, 'ORIGINAL_UNAVAILABLE', 'Chưa có bản gốc. Vui lòng tải lại tệp.');
    const snap = await this.tx.get(this.db.doc('private_files/' + fileId));
    if (!snap.exists && optional) return null;
    const file = snap.data() as PrivateFileRecord | undefined;
    if (!file || file.schemaVersion !== 1 || file.fileId !== fileId || file.storageKey !== fileId
      || !Number.isSafeInteger(file.sizeBytes) || file.sizeBytes < 1 || file.sizeBytes > MAX_PRIVATE_FILE_BYTES
      || !/^[a-f0-9]{64}$/.test(file.checksumSha256) || !file.binding) fail(404, 'ORIGINAL_UNAVAILABLE', 'Chưa có bản gốc đã được máy chủ xác nhận.');
    return file;
  }

  async documentFile(actor: ApiIdentity, documentId: string, version: number): Promise<PrivateFileRecord> {
    const row = await this.document(actor, documentId);
    const document = row.payload as unknown as DocumentRecord;
    if (!Number.isSafeInteger(document.currentVersion) || document.currentVersion < version || !Array.isArray(document.versions)) {
      fail(409, 'DOCUMENT_HISTORY_INVALID', 'Lịch sử chứng từ cần được kiểm tra trước khi tải tệp.');
    }
    const entries = document.versions.filter((item) => item.version === version);
    if (entries.length > 1) fail(409, 'DOCUMENT_HISTORY_INVALID', 'Lịch sử chứng từ có phiên bản trùng nhau; cần đối soát trước khi tải tệp.');
    const entry = entries[0];
    if (!entry?.fileId) fail(404, 'ORIGINAL_UNAVAILABLE', 'Phiên bản cũ chưa có bản gốc. Cần tải lại tệp.');
    const stored = (await this.file(entry.fileId))!;
    if (stored.binding.kind !== 'document' || stored.binding.documentId !== documentId || stored.binding.version !== version
      || stored.sizeBytes !== entry.sizeBytes || stored.checksumSha256 !== entry.checksumSha256) fail(403, 'FILE_FORBIDDEN', 'Phiên bản tệp không thuộc chứng từ này.');
    return stored;
  }

  async messageFile(actor: ApiIdentity, source: Source): Promise<PrivateFileRecord> {
    await this.thread(actor, source.threadId);
    const row = (await this.record('chat_message', source.messageId))!;
    if (row.channelId !== workspaceDocId('chat_thread', source.threadId) || row.payload.channel !== source.threadId
      || row.payload.deletedAt || row.ownerId !== row.payload.senderId) fail(403, 'FILE_FORBIDDEN', 'Tin nhắn không còn khả dụng trong kênh này.');
    const attachments = Array.isArray(row.payload.attachments) ? row.payload.attachments as ChatAttachment[] : [];
    const matches = attachments.filter((item) => item.id === source.attachmentId);
    if (matches.length > 1) fail(409, 'ATTACHMENT_REFERENCE_AMBIGUOUS', 'Tin nhắn có mã tệp trùng nhau; cần đối soát trước khi tải hoặc khôi phục.');
    const attachment = matches[0];
    if (!attachment?.fileId || attachment.uploadStatus !== 'UPLOADED') fail(404, 'ORIGINAL_UNAVAILABLE', 'Tệp cũ chưa có bản gốc. Cần tải lại tệp.');
    const file = (await this.file(attachment.fileId))!;
    if (file.binding.kind !== 'chat' || file.binding.threadId !== source.threadId || file.binding.attachmentId !== source.attachmentId
      || file.uploadedBy !== row.ownerId || file.checksumSha256 !== attachment.checksumSha256 || file.sizeBytes !== attachment.sizeBytes
      || !accessAllowed(actor, file.binding.accessLevel, file.departmentId)) fail(403, 'FILE_FORBIDDEN', 'Bạn không có quyền tải tệp đính kèm này.');
    return file;
  }

  async legacyAttachment(actor: ApiIdentity, source: Source) {
    await this.thread(actor, source.threadId);
    const row = (await this.record('chat_message', source.messageId))!;
    if (row.channelId !== workspaceDocId('chat_thread', source.threadId) || row.payload.channel !== source.threadId
      || row.payload.deletedAt || row.ownerId !== row.payload.senderId) fail(403, 'FILE_FORBIDDEN', 'Tin nhắn không còn khả dụng.');
    const attachments = Array.isArray(row.payload.attachments) ? row.payload.attachments as ChatAttachment[] : [];
    const matches = attachments.filter((item) => item.id === source.attachmentId);
    if (matches.length > 1) fail(409, 'ATTACHMENT_REFERENCE_AMBIGUOUS', 'Tin nhắn có mã tệp trùng nhau; giữ nguyên bản gốc để đối soát.');
    const attachment = matches[0];
    if (!attachment) fail(404, 'ORIGINAL_UNAVAILABLE', 'Không còn thông tin tệp đính kèm.');
    if (attachment.fileId) return { existing: await this.messageFile(actor, source) };
    // Preserve and import only exact bytes already supplied in the canonical legacy
    // message. Never turn a preview, checksum or filename into a replacement file.
    const encoded = attachment.localDataBase64;
    if (typeof encoded !== 'string' || !encoded || encoded.length > Math.ceil(MAX_PRIVATE_FILE_BYTES / 3) * 4
      || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) {
      fail(404, 'ORIGINAL_UNAVAILABLE', 'Tệp cũ không còn bản gốc có thể khôi phục. Vui lòng tải lại tệp.');
    }
    const bytes = Buffer.from(encoded, 'base64');
    if (bytes.toString('base64') !== encoded) fail(409, 'LEGACY_FILE_INVALID', 'Dữ liệu tệp cũ cần được kiểm tra.');
    const fileInfo = validatePrivateFile(attachment.fileName, attachment.mimeType, bytes);
    const owner = await this.tx.get(this.db.doc('users/' + id(row.ownerId)));
    const departmentId = typeof owner.get('departmentId') === 'string' ? owner.get('departmentId') : '';
    const access = selection<Access>(attachment.accessLevel, ACCESS_LEVELS);
    const category = selection<DocumentCategory>(attachment.category, CATEGORIES);
    if (!accessAllowed(actor, access, departmentId)) fail(403, 'FILE_FORBIDDEN', 'Bạn không có quyền khôi phục tệp đính kèm này.');
    const fingerprint = digest({ source, owner: row.ownerId, departmentId, category, access, ...fileInfo, checksumSha256: sha256(bytes), sizeBytes: bytes.length });
    return { row, attachment, bytes, fileInfo, departmentId, category, access, fingerprint };
  }
}

export class PrivateFilesService {
  private readonly database: () => Firestore;
  private readonly store: PrivateFileStore;
  constructor(database: () => Firestore = getServerDb, store: PrivateFileStore = createPrivateFileStore()) { this.database = database; this.store = store; }

  private async transaction<T>(identity: ApiIdentity, run: (context: Context, actor: ApiIdentity) => Promise<T>): Promise<T> {
    const db = this.database();
    return db.runTransaction(async (tx) => {
      const context = new Context(db, tx);
      return run(context, await context.actor(identity));
    }, { maxAttempts: 4 });
  }

  private prepare(identity: ApiIdentity, raw: unknown, bytes: Buffer, kind: 'chat' | 'document', source?: Source, sourceFileId?: string): Upload {
    const data = object(raw);
    if (typeof data.operationId !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(data.operationId)) fail(400, 'OPERATION_ID_REQUIRED', 'Cần mã thao tác để tải lại an toàn.');
    const fileInfo = validatePrivateFile(data.fileName, data.mimeType, bytes);
    const operationId = data.operationId.toLowerCase();
    const upload: Upload = { operationId, file: { ...fileInfo, fileId: 'fil_' + digest([identity.uid, operationId]),
      sizeBytes: bytes.length, checksumSha256: sha256(bytes), uploadedAt: new Date().toISOString() },
      notes: text(data.notes ?? '', 1000, false), fingerprint: '' };
    if (kind === 'chat') {
      const attachmentId = id(data.attachmentId);
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(attachmentId)) fail(400, 'INVALID_ID', 'Mã attachment mới không hợp lệ.');
      upload.chat = { kind: 'chat', threadId: id(data.threadId), attachmentId,
        category: selection(data.category, CATEGORIES), accessLevel: selection(data.accessLevel, ACCESS_LEVELS) };
    }
    else if (data.documentId !== undefined) {
      if (data.document !== undefined || source) fail(400, 'INVALID_INPUT', 'Thao tác phiên bản không hợp lệ.');
      upload.documentId = id(data.documentId);
      if (!Number.isSafeInteger(data.expectedRevision) || Number(data.expectedRevision) < 1) fail(400, 'REVISION_REQUIRED', 'Cần phiên bản hiện tại của chứng từ.');
      upload.expectedRevision = Number(data.expectedRevision);
    } else {
      upload.document = documentInput(data.document);
      upload.documentId = 'doc-' + digest([identity.uid, operationId]).slice(0, 48);
    }
    if (source) { upload.source = source; upload.sourceFileId = sourceFileId; }
    // Revision is a precondition for the first commit, not a new file operation.
    // A retry after a lost response may already see the newer document revision;
    // the same operation/file must still return its receipt, never append again.
    upload.fingerprint = digest({ ...upload, expectedRevision: undefined, file: { ...upload.file, uploadedAt: '' }, fingerprint: '' });
    return upload;
  }

  private async apply(context: Context, actor: ApiIdentity, upload: Upload, write: boolean): Promise<ChatFileResult | DocumentFileResult> {
    if (!hasPermission(actor.role, 'documents:write')) fail(403, 'FILE_WRITE_FORBIDDEN', 'Vai trò hiện tại không được tải tệp lên.');
    const existing = await context.file(upload.file.fileId, true);
    if (existing && (existing.uploadedBy !== actor.uid || existing.fingerprint !== upload.fingerprint)) fail(409, 'OPERATION_CONFLICT', 'Mã thao tác đã được dùng cho tệp hoặc nội dung khác.');
    if (upload.source) {
      const source = await context.messageFile(actor, upload.source);
      if (source.fileId !== upload.sourceFileId || source.checksumSha256 !== upload.file.checksumSha256) fail(409, 'SOURCE_CHANGED', 'Tệp nguồn đã thay đổi. Vui lòng chọn lại tệp.');
    }
    let document: DocumentRecord | undefined;
    let storage: WorkspaceStoredRecord | undefined;
    let binding: Binding;
    if (upload.chat) {
      await context.thread(actor, upload.chat.threadId);
      if (!accessAllowed(actor, upload.chat.accessLevel, actor.departmentId)) fail(403, 'FILE_WRITE_FORBIDDEN', 'Bạn không có quyền sử dụng mức bảo mật đã chọn.');
      binding = upload.chat;
    } else {
      const documentId = upload.documentId!;
      if (existing) {
        storage = await context.document(actor, documentId);
        if (existing.binding.kind !== 'document' || existing.binding.documentId !== documentId) fail(409, 'OPERATION_CONFLICT', 'Tham chiếu tệp không khớp thao tác.');
        document = storage.payload as unknown as DocumentRecord;
        // The current document can have newer versions after a lost-response retry.
        if (!document.versions?.some((item) => item.fileId === existing.fileId && item.checksumSha256 === existing.checksumSha256)) fail(409, 'DOCUMENT_CHANGED', 'Phiên bản đã lưu không còn khớp chứng từ.');
        return { ok: true, file: receipt(existing), document, revision: storage.revision };
      }
      let previous: WorkspaceStoredRecord | undefined;
      if (upload.document) {
        if (!accessAllowed(actor, upload.document.accessLevel, actor.departmentId)) fail(403, 'DOCUMENT_FORBIDDEN', 'Bạn không có quyền sử dụng mức bảo mật đã chọn.');
        if (await context.record('document', documentId, true)) fail(409, 'DOCUMENT_EXISTS', 'Mã chứng từ đã tồn tại.');
        document = { ...upload.document, id: documentId, mimeType: upload.file.mimeType, createdAt: upload.file.uploadedAt,
          currentVersion: 0, versions: [] };
      } else {
        previous = await context.document(actor, documentId);
        if (previous.revision !== upload.expectedRevision) fail(409, 'REVISION_CONFLICT', 'Chứng từ đã có thay đổi. Vui lòng tải lại trước khi thêm phiên bản.');
        document = previous.payload as unknown as DocumentRecord;
        if (!Number.isSafeInteger(document.currentVersion) || document.currentVersion < 1 || !Array.isArray(document.versions)
          || document.versions.length !== document.currentVersion || document.versions.some((item, index) => item.version !== index + 1)) {
          fail(409, 'DOCUMENT_HISTORY_INVALID', 'Lịch sử chứng từ cần được kiểm tra trước khi thêm phiên bản.');
        }
      }
      if (document.versions.length >= 150) fail(413, 'DOCUMENT_HISTORY_FULL', 'Chứng từ đã đạt giới hạn phiên bản. Vui lòng tạo chứng từ mới.');
      const nextVersion = document.currentVersion + 1;
      const version: DocumentVersion = { version: nextVersion, ...receipt(upload.file), uploadedBy: actor.displayName,
        fileSizeKb: Math.ceil(upload.file.sizeBytes / 1024), notes: upload.notes || (nextVersion === 1 ? 'Initial upload' : 'New version') };
      document = { ...document, mimeType: upload.file.mimeType, currentVersion: nextVersion, versions: [...document.versions, version] };
      try {
        storage = buildWorkspaceStoredRecord('document', documentId, JSON.stringify(document), {
          uid: actor.uid, name: actor.displayName, role: actor.role, isAdmin: actor.isAdmin, departmentId: actor.departmentId,
        }, false, previous);
      } catch { fail(413, 'DOCUMENT_HISTORY_FULL', 'Thông tin chứng từ vượt giới hạn đồng bộ. Vui lòng tạo chứng từ mới.'); }
      binding = { kind: 'document', documentId, version: nextVersion };
    }
    const file: PrivateFileRecord = existing || { schemaVersion: 1, ...upload.file, storageKey: upload.file.fileId,
      uploadedBy: actor.uid, departmentId: actor.departmentId, fingerprint: upload.fingerprint, binding,
      ...(upload.source ? { source: upload.source } : {}) };
    if (write && !existing) {
      context.tx.create(context.db.doc('private_files/' + file.fileId), file);
      if (storage) context.tx.set(context.db.doc('workspace_records/' + workspaceDocId('document', document!.id)), { ...storage, updatedAt: FieldValue.serverTimestamp() });
      context.tx.create(context.db.doc('audit_logs/file_' + file.fileId.slice(4)), {
        actorUid: actor.uid, actorName: actor.displayName, actorRole: actor.role, module: binding.kind === 'chat' ? 'connect' : 'documents',
        action: upload.source ? 'CHAT_FILE_COPIED_TO_VAULT' : binding.kind === 'chat' ? 'CHAT_FILE_UPLOADED' : 'DOCUMENT_VERSION_UPLOADED',
        entityId: binding.kind === 'chat' ? binding.threadId : binding.documentId,
        summary: 'Original file stored: ' + file.fileName + ' (' + file.sizeBytes + ' bytes)',
        severity: 'INFO', createdAt: FieldValue.serverTimestamp(),
      });
    }
    return binding.kind === 'chat' ? { ok: true, file: receipt(file), attachment: chatAttachment(file) }
      : { ok: true, file: receipt(file), document: document!, revision: storage!.revision };
  }

  private async upload(identity: ApiIdentity, upload: Upload, bytes: Buffer): Promise<ChatFileResult | DocumentFileResult> {
    // Check access before byte storage, then recheck membership, scope and revision in
    // the final transaction. A crash between these steps leaves a private orphan,
    // never a metadata receipt pointing at a file that has not been durably stored.
    await this.transaction(identity, (context, actor) => this.apply(context, actor, upload, false));
    await this.store.put(upload.file, bytes);
    return this.transaction(identity, (context, actor) => this.apply(context, actor, upload, true));
  }

  async uploadChat(identity: ApiIdentity, metadata: unknown, bytes: Buffer): Promise<ChatFileResult> {
    return this.upload(identity, this.prepare(identity, metadata, bytes, 'chat'), bytes) as Promise<ChatFileResult>;
  }
  async uploadDocument(identity: ApiIdentity, metadata: unknown, bytes: Buffer): Promise<DocumentFileResult> {
    return this.upload(identity, this.prepare(identity, metadata, bytes, 'document'), bytes) as Promise<DocumentFileResult>;
  }
  async copyToVault(identity: ApiIdentity, raw: unknown): Promise<DocumentFileResult> {
    const input = object(raw);
    if (input.confirmShare !== true) fail(400, 'SHARE_CONFIRMATION_REQUIRED', 'Cần xác nhận phạm vi chia sẻ trước khi sao chép tệp vào kho.');
    const source = sourceInput(input);
    const downloaded = await this.downloadChat(identity, source);
    const metadata = { ...input, fileName: downloaded.file.fileName, mimeType: downloaded.file.mimeType };
    return this.upload(identity, this.prepare(identity, metadata, downloaded.bytes, 'document', source, downloaded.file.fileId), downloaded.bytes) as Promise<DocumentFileResult>;
  }

  /** Explicit recovery of a legacy inline original. Successful durable storage and
   * metadata transaction replace only that attachment; all other originals survive. */
  async importLegacyChat(identity: ApiIdentity, raw: unknown): Promise<ChatFileResult> {
    const source = sourceInput(object(raw));
    const original = await this.transaction(identity, (context, actor) => context.legacyAttachment(actor, source));
    if (original.existing) {
      await this.store.read(original.existing);
      return { ok: true, file: receipt(original.existing), attachment: chatAttachment(original.existing) };
    }
    const file: PrivateFileRecord = { schemaVersion: 1, ...original.fileInfo!, fileId: 'fil_' + digest(['legacy-chat', original.fingerprint]),
      storageKey: 'fil_' + digest(['legacy-chat', original.fingerprint]), fingerprint: original.fingerprint!,
      sizeBytes: original.bytes!.length, checksumSha256: sha256(original.bytes!), uploadedAt: new Date().toISOString(),
      uploadedBy: original.row!.ownerId, departmentId: original.departmentId!, source,
      binding: { kind: 'chat', threadId: source.threadId, attachmentId: source.attachmentId, category: original.category!, accessLevel: original.access! } };
    await this.store.put(file, original.bytes!);
    return this.transaction(identity, async (context, actor) => {
      if (!hasPermission(actor.role, 'documents:write')) fail(403, 'FILE_WRITE_FORBIDDEN', 'Bạn không có quyền khôi phục tệp.');
      const current = await context.legacyAttachment(actor, source);
      if (current.existing) {
        if (current.existing.fileId !== file.fileId) fail(409, 'SOURCE_CHANGED', 'Tệp đã được cập nhật; hãy tải lại tin nhắn.');
        return { ok: true, file: receipt(current.existing), attachment: chatAttachment(current.existing) };
      }
      if (current.fingerprint !== original.fingerprint) fail(409, 'SOURCE_CHANGED', 'Tệp nguồn đã thay đổi; hãy thử lại.');
      const previousFile = await context.file(file.fileId, true);
      if (previousFile && previousFile.fingerprint !== file.fingerprint) fail(409, 'OPERATION_CONFLICT', 'Thông tin khôi phục không khớp.');
      const storedFile = previousFile || file;
      const attachment = chatAttachment(storedFile);
      const row = current.row!;
      const attachments = (row.payload.attachments as ChatAttachment[]).map((entry) => {
        if (entry.id !== source.attachmentId) return entry;
        const { localDataBase64: _original, ...metadata } = entry;
        return { ...metadata, ...attachment };
      });
      const storage = buildWorkspaceStoredRecord('chat_message', source.messageId, JSON.stringify({ ...row.payload, attachments }), {
        uid: actor.uid, name: actor.displayName, role: actor.role, isAdmin: actor.isAdmin, departmentId: actor.departmentId,
      }, false, row);
      if (!previousFile) {
        context.tx.create(context.db.doc('private_files/' + file.fileId), storedFile);
        context.tx.create(context.db.doc('audit_logs/file_' + file.fileId.slice(4)), {
          actorUid: actor.uid, actorName: actor.displayName, actorRole: actor.role, module: 'connect', action: 'LEGACY_CHAT_FILE_RECOVERED',
          entityId: source.messageId, summary: 'Recovered original: ' + file.fileName + ' (' + file.sizeBytes + ' bytes)',
          severity: 'INFO', createdAt: FieldValue.serverTimestamp(),
        });
      }
      context.tx.set(context.db.doc('workspace_records/' + workspaceDocId('chat_message', source.messageId)), { ...storage, updatedAt: FieldValue.serverTimestamp() });
      return { ok: true, file: receipt(storedFile), attachment };
    });
  }
  async downloadChat(identity: ApiIdentity, rawSource: unknown): Promise<{ file: PrivateFileReceipt; bytes: Buffer }> {
    const source = sourceInput(object(rawSource));
    return this.download(identity, (context, actor) => context.messageFile(actor, source));
  }
  async downloadDocument(identity: ApiIdentity, rawId: unknown, rawVersion: unknown): Promise<{ file: PrivateFileReceipt; bytes: Buffer }> {
    const documentId = id(rawId);
    const version = typeof rawVersion === 'string' && /^[1-9][0-9]{0,5}$/.test(rawVersion) ? Number(rawVersion) : rawVersion;
    if (!Number.isSafeInteger(version) || Number(version) < 1) fail(400, 'INVALID_VERSION', 'Phiên bản không hợp lệ.');
    return this.download(identity, (context, actor) => context.documentFile(actor, documentId, Number(version)));
  }

  private async download(identity: ApiIdentity, authorize: (context: Context, actor: ApiIdentity) => Promise<PrivateFileRecord>): Promise<{ file: PrivateFileReceipt; bytes: Buffer }> {
    const file = await this.transaction(identity, authorize);
    const bytes = await this.store.read(file);
    // Cloud reads can outlive a membership or document/message change. Recheck the
    // current binding before releasing bytes; a newly valid reference to another
    // file must not authorize the bytes already read from the original reference.
    const current = await this.transaction(identity, authorize);
    if (digest(current) !== digest(file)) fail(409, 'SOURCE_CHANGED', 'Tệp hoặc tham chiếu đã thay đổi trong lúc tải. Vui lòng thử lại.');
    return { file: receipt(current), bytes };
  }
}
