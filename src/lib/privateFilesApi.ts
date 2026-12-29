import type { User as FirebaseUser } from 'firebase/auth';
import type { ChatAttachment, DocumentCategory, DocumentRecord, Language, PrivateFileReceipt } from '../domain/types';
import { validateAttachmentUpload } from '../domain/connectEngine';
import { authenticatedFetch } from './apiClient';
import { auth } from './firebase';

export const MAX_PRIVATE_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_CHAT_ATTACHMENTS = 4;
export const PRIVATE_FILE_ACCEPT = '.pdf,.png,.jpg,.jpeg,.webp,.xls,.xlsx,.doc,.docx,.csv,.txt';
export type DocumentUploadInput = Pick<DocumentRecord, 'name' | 'category' | 'linkedType' | 'linkedRef' | 'accessLevel' | 'contentPreview'>;
export interface AttachmentContext { threadId: string; messageId: string }
export interface AttachmentClassification { category: DocumentCategory; accessLevel: DocumentRecord['accessLevel'] }
export interface PrivateFileRequestOptions { signal?: AbortSignal; expectedUser?: FirebaseUser }
export interface DocumentFileResult { ok: true; document: DocumentRecord; revision: number; file: PrivateFileReceipt }
export interface ChatFileResult { ok: true; file: PrivateFileReceipt; attachment: ChatAttachment }
export interface FileDownloadResult { ok: boolean; blobUrl?: string; previewText?: string; error?: string }

export class PrivateFileError extends Error {
  constructor(readonly code: string, message: string, readonly status = 0) {
    super(message);
    this.name = 'PrivateFileError';
  }
}

const MIME_BY_EXTENSION: Record<string, string> = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  txt: 'text/plain', csv: 'text/csv',
};

export function privateFileMimeType(file: Pick<File, 'name' | 'type'>): string {
  // Browser MIME hints vary between Windows applications; the server verifies the bytes.
  return MIME_BY_EXTENSION[file.name.split('.').pop()?.toLowerCase() || ''] || 'application/octet-stream';
}

export function validatePrivateFile(file: Pick<File, 'name' | 'type' | 'size'>): void {
  if (!file.name || file.name.length > 180 || file.name.trim() !== file.name
    || /[\u0000-\u001f\u007f\\/:<>"|?*]/.test(file.name) || /^[.]/.test(file.name) || /[. ]$/.test(file.name)
    || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(file.name)) {
    throw new PrivateFileError('INVALID_FILENAME', 'Rename the file using a supported filename (up to 180 characters).');
  }
  const check = validateAttachmentUpload(file.name, privateFileMimeType(file), file.size);
  if (!check.valid) throw new PrivateFileError('INVALID_FILE', check.reason || 'Unsupported file.');
}

export function hasPrivateFileReceipt(value: Partial<PrivateFileReceipt> | undefined | null): value is PrivateFileReceipt {
  return Boolean(value && typeof value.fileId === 'string' && /^fil_[a-f0-9]{64}$/.test(value.fileId)
    && typeof value.fileName === 'string' && value.fileName.length > 0
    && typeof value.mimeType === 'string' && value.mimeType.length > 0
    && Number.isSafeInteger(value.sizeBytes) && value.sizeBytes! > 0 && value.sizeBytes! <= MAX_PRIVATE_FILE_BYTES
    && typeof value.checksumSha256 === 'string' && /^[a-f0-9]{64}$/i.test(value.checksumSha256)
    && typeof value.uploadedAt === 'string' && Number.isFinite(Date.parse(value.uploadedAt)));
}

/** Only metadata crosses JSON persistence; original bytes remain in the user's draft or private server store. */
export function stripPrivateFileBytes<T>(value: T): T {
  if (value === undefined) return value;
  return JSON.parse(JSON.stringify(value, (key, item) => {
    if (key === 'localDataBase64') return undefined;
    if (typeof Blob !== 'undefined' && item instanceof Blob) return undefined;
    if (item instanceof ArrayBuffer || ArrayBuffer.isView(item)) return undefined;
    if (key === 'payload' && typeof item === 'string' && item.includes('localDataBase64')) {
      try { return JSON.stringify(stripPrivateFileBytes(JSON.parse(item))); } catch { return undefined; }
    }
    return item;
  })) as T;
}

export const metadataCacheKey = (key: string): string => `${key}:file-metadata-v1`;

/** Old cache keys may contain the only surviving original. Never overwrite them. */
export function writeMetadataCache(storage: Pick<Storage, 'setItem'>, key: string, value: unknown): void {
  storage.setItem(metadataCacheKey(key), JSON.stringify(stripPrivateFileBytes(value)));
}

export function hasLegacyCachedFiles(storage: Pick<Storage, 'getItem'>, keys: string[]): boolean {
  return keys.some((key) => (storage.getItem(key) || '').includes('localDataBase64'));
}

export function metadataOnlyRecoveryStorage(storage?: Pick<Storage, 'getItem' | 'setItem'>): Pick<Storage, 'getItem' | 'setItem'> | undefined {
  if (!storage) return undefined;
  return {
    getItem(key) {
      const read = (name: string): unknown[] => {
        try { const value: unknown = JSON.parse(storage.getItem(name) || '[]'); return Array.isArray(value) ? stripPrivateFileBytes(value) : []; }
        catch { return []; }
      };
      return JSON.stringify([...read(key), ...read(metadataCacheKey(key))]);
    },
    setItem(key, value) { writeMetadataCache(storage, key, JSON.parse(value)); },
  };
}

export function encodeFileMetadata(metadata: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(metadata));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  const encoded = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  if (encoded.length > 8192) throw new PrivateFileError('METADATA_TOO_LARGE', 'File metadata exceeds the upload limit.');
  return encoded;
}

export function capturePrivateFileSession(uid?: string) {
  const user = auth.currentUser;
  if (!user || (uid && user.uid !== uid)) throw new PrivateFileError('AUTH_REQUIRED', 'Sign in with your company account.');
  return { user, assertCurrent() {
    if (auth.currentUser !== user) throw new PrivateFileError('AUTH_SESSION_CHANGED', 'Your session changed. Reopen the request.');
  } };
}

function pathPart(value: string): string {
  if (!value || value.length > 128 || /[\u0000-\u001f\u007f/\\]/.test(value)) {
    throw new PrivateFileError('INVALID_CONTEXT', 'Invalid file context.');
  }
  return encodeURIComponent(value);
}

function assertOperationId(operationId: string): void {
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(operationId)) {
    throw new PrivateFileError('INVALID_OPERATION', 'A stable upload operation ID is required.');
  }
}

async function withPrivateRequest<T>(options: PrivateFileRequestOptions, run: (signal: AbortSignal, user: FirebaseUser) => Promise<T>): Promise<T> {
  if (options.expectedUser && options.expectedUser !== auth.currentUser) throw new PrivateFileError('AUTH_SESSION_CHANGED', 'Your session changed.');
  const session = capturePrivateFileSession(options.expectedUser?.uid);
  if (options.expectedUser && options.expectedUser !== session.user) throw new PrivateFileError('AUTH_SESSION_CHANGED', 'Your session changed.');
  const controller = new AbortController();
  const cancel = () => controller.abort(options.signal?.reason);
  options.signal?.throwIfAborted();
  options.signal?.addEventListener('abort', cancel, { once: true });
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, 90_000);
  try {
    const result = await run(controller.signal, session.user);
    controller.signal.throwIfAborted();
    session.assertCurrent();
    return result;
  } catch (error) {
    if (timedOut) throw new PrivateFileError('TIMEOUT', 'The server has not confirmed this upload. Retry with the same request.');
    if (controller.signal.aborted) throw new PrivateFileError('ABORTED', 'File operation cancelled.');
    session.assertCurrent();
    throw error;
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', cancel);
  }
}

async function readJson(response: Response): Promise<Record<string, any>> {
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new PrivateFileError(
    typeof data?.code === 'string' ? data.code : `HTTP_${response.status}`,
    typeof data?.error === 'string' ? data.error.slice(0, 500) : `File request failed (${response.status}).`, response.status,
  );
  if (!data || typeof data !== 'object' || data.ok !== true) throw new PrivateFileError('INVALID_RECEIPT', 'The server did not return a confirmed file receipt.');
  return data;
}

function documentResult(data: Record<string, any>): DocumentFileResult {
  const document = data.document as DocumentRecord | undefined;
  if (!document || typeof document.id !== 'string' || !document.id || !Number.isInteger(document.currentVersion)
    || !Number.isInteger(data.revision) || data.revision < 1 || !Array.isArray(document.versions) || !hasPrivateFileReceipt(data.file)) {
    throw new PrivateFileError('INVALID_RECEIPT', 'The server did not confirm the document version.');
  }
  // A lost-response retry can return the same confirmed file alongside a newer current version.
  const version = document.versions.find((item) => item.fileId === data.file.fileId);
  if (!version || version.fileId !== data.file.fileId || version.sizeBytes !== data.file.sizeBytes
    || version.checksumSha256 !== data.file.checksumSha256) {
    throw new PrivateFileError('INVALID_RECEIPT', 'Document and file receipts do not match.');
  }
  return data as DocumentFileResult;
}

async function upload(path: string, file: File, metadata: Record<string, unknown>, options: PrivateFileRequestOptions): Promise<Record<string, any>> {
  validatePrivateFile(file);
  assertOperationId(String(metadata.operationId || ''));
  const header = encodeFileMetadata({ ...metadata, fileName: file.name, mimeType: privateFileMimeType(file) });
  return withPrivateRequest(options, async (signal, user) => {
    const response = await authenticatedFetch(path, {
      method: 'POST', signal, headers: { 'Content-Type': 'application/octet-stream', 'X-Sunrise-File-Metadata': header }, body: file,
    }, user);
    const data = await readJson(response);
    if (!hasPrivateFileReceipt(data.file) || data.file.sizeBytes !== file.size) throw new PrivateFileError('INVALID_RECEIPT', 'The server did not confirm the original file bytes.');
    return data;
  });
}

async function download(path: string, expected: { fileId?: string; sizeBytes?: number; checksumSha256?: string }, options: PrivateFileRequestOptions): Promise<Blob> {
  if (!expected.fileId) throw new PrivateFileError('FILE_UNAVAILABLE', 'The original file is unavailable. Upload it again.');
  return withPrivateRequest(options, async (signal, user) => {
    const response = await authenticatedFetch(path, { signal }, user);
    if (!response.ok) { await readJson(response); throw new Error('Unreachable'); }
    const declaredSize = Number(response.headers.get('content-length'));
    if (declaredSize > MAX_PRIVATE_FILE_BYTES) throw new PrivateFileError('INVALID_RECEIPT', 'Downloaded file exceeds the allowed size.');
    const reader = response.body?.getReader();
    if (!reader) throw new PrivateFileError('FILE_UNAVAILABLE', 'The server returned no original file.');
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    let size = 0;
    try {
      while (true) {
        signal.throwIfAborted();
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_PRIVATE_FILE_BYTES) throw new PrivateFileError('INVALID_RECEIPT', 'Downloaded file exceeds the allowed size.');
        chunks.push(new Uint8Array(value));
      }
    } catch (error) { await reader.cancel().catch(() => undefined); throw error; }
    finally { reader.releaseLock(); }
    if (!size || (expected.sizeBytes !== undefined && size !== expected.sizeBytes)) throw new PrivateFileError('INVALID_RECEIPT', 'Downloaded file size does not match the receipt.');
    const blob = new Blob(chunks, { type: response.headers.get('content-type') || 'application/octet-stream' });
    if (expected.checksumSha256 && /^[a-f0-9]{64}$/i.test(expected.checksumSha256)) {
      const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
      const actual = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
      if (actual !== expected.checksumSha256.toLowerCase()) throw new PrivateFileError('INVALID_RECEIPT', 'Downloaded file checksum does not match the receipt.');
    }
    return blob;
  });
}

export const privateFilesApi = {
  async importLegacyChat(context: AttachmentContext, attachmentId: string, options: PrivateFileRequestOptions = {}): Promise<ChatFileResult> {
    pathPart(context.threadId); pathPart(context.messageId); pathPart(attachmentId);
    return withPrivateRequest(options, async (signal, user) => {
      const data = await readJson(await authenticatedFetch('/api/files/legacy-chat-import', {
        method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...context, attachmentId }),
      }, user));
      const attachment = data.attachment as ChatAttachment | undefined;
      if (!hasPrivateFileReceipt(data.file) || !attachment || !hasPrivateFileReceipt(attachment) || attachment.id !== attachmentId
        || attachment.uploadStatus !== 'UPLOADED' || attachment.fileId !== data.file.fileId
        || attachment.checksumSha256 !== data.file.checksumSha256 || attachment.sizeBytes !== data.file.sizeBytes) {
        throw new PrivateFileError('INVALID_RECEIPT', 'The original legacy file was not confirmed.');
      }
      return data as ChatFileResult;
    });
  },
  async uploadChat(file: File, metadata: AttachmentClassification & { operationId: string; threadId: string; attachmentId: string }, options: PrivateFileRequestOptions = {}): Promise<ChatFileResult> {
    const data = await upload('/api/files/chat', file, { ...metadata }, options);
    const attachment = data.attachment as ChatAttachment | undefined;
    if (!attachment || !hasPrivateFileReceipt(attachment) || attachment.id !== metadata.attachmentId || attachment.uploadStatus !== 'UPLOADED'
      || attachment.fileId !== data.file.fileId || attachment.sizeBytes !== file.size
      || attachment.checksumSha256 !== data.file.checksumSha256 || attachment.category !== metadata.category
      || attachment.accessLevel !== metadata.accessLevel) throw new PrivateFileError('INVALID_RECEIPT', 'The server did not confirm this attachment.');
    return data as ChatFileResult;
  },
  async uploadDocument(file: File, metadata: { operationId: string; document: DocumentUploadInput; notes: string }, options: PrivateFileRequestOptions = {}): Promise<DocumentFileResult> {
    return documentResult(await upload('/api/files/documents', file, metadata, options));
  },
  async uploadVersion(file: File, metadata: { operationId: string; documentId: string; expectedRevision: number; notes: string }, options: PrivateFileRequestOptions = {}): Promise<DocumentFileResult> {
    return documentResult(await upload('/api/files/documents', file, metadata, options));
  },
  async copyToVault(input: AttachmentContext & { attachmentId: string; operationId: string; document: DocumentUploadInput; notes: string; confirmShare: true }, options: PrivateFileRequestOptions = {}): Promise<DocumentFileResult> {
    assertOperationId(input.operationId);
    return withPrivateRequest(options, async (signal, user) => documentResult(await readJson(await authenticatedFetch('/api/files/vault-copy', {
      method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
    }, user))));
  },
  async downloadChat(attachment: ChatAttachment, context: AttachmentContext, options: PrivateFileRequestOptions = {}): Promise<Blob> {
    return download(`/api/files/chat/${pathPart(context.threadId)}/messages/${pathPart(context.messageId)}/attachments/${pathPart(attachment.id)}`, attachment, options);
  },
  async downloadDocument(document: DocumentRecord, versionNumber: number, options: PrivateFileRequestOptions = {}): Promise<Blob> {
    const version = document.versions.find((item) => item.version === versionNumber);
    if (!version?.fileId) throw new PrivateFileError('FILE_UNAVAILABLE', 'The original document version is unavailable. Upload it again.');
    return download(`/api/files/documents/${pathPart(document.id)}/versions/${versionNumber}`, version, options);
  },
};

export function privateFileErrorMessage(error: unknown, lang: Language = 'vi'): string {
  const code = error instanceof PrivateFileError ? error.code : '';
  const messages: Record<string, [string, string]> = {
    AUTH_REQUIRED: ['Vui lòng đăng nhập tài khoản công ty để tải tệp.', 'Sign in with your company account to transfer files.'],
    AUTH_SESSION_CHANGED: ['Phiên hoặc quyền truy cập đã thay đổi. Hãy mở lại yêu cầu.', 'Your session or access changed. Reopen the request.'],
    CLOUD_NOT_READY: ['Đang chờ đồng bộ workspace. Tệp vẫn được giữ để thử lại.', 'Waiting for workspace synchronization. Your file is kept for retry.'],
    LOCAL_CHANGES_PENDING: ['Thông tin chứng từ còn thay đổi chưa đồng bộ. Hãy chờ lưu xong rồi thử tải phiên bản mới.', 'Document details have unsaved changes. Wait for synchronization before uploading a new version.'],
    THREAD_NOT_READY: ['Kênh chưa được máy chủ xác nhận. Hãy chờ đồng bộ rồi thử lại.', 'The thread is not confirmed yet. Wait for synchronization and retry.'],
    FILE_UNAVAILABLE: ['Chưa có tệp gốc trên máy chủ. Cần tải lại tệp.', 'The original file is unavailable on the server. Upload it again.'],
    TIMEOUT: ['Chưa nhận được xác nhận lưu tệp. Hãy thử lại; mã yêu cầu được giữ để tránh trùng.', 'No storage confirmation was received. Retry with the retained request ID.'],
    ABORTED: ['Đã hủy thao tác tệp.', 'File operation cancelled.'],
    INVALID_RECEIPT: ['Máy chủ chưa xác nhận tệp gốc hợp lệ. Chưa tính là tải lên thành công.', 'The server did not confirm a valid original file. This upload is not marked complete.'],
    RECORD_NOT_READY: ['Kênh hoặc tin nhắn chưa được máy chủ xác nhận. Hãy chờ đồng bộ rồi thử lại; tệp vẫn được giữ.', 'The thread or message is not confirmed yet. Wait for synchronization and retry; your file is kept.'],
    ORIGINAL_UNAVAILABLE: ['Chưa có tệp gốc trên máy chủ. Cần tải lại tệp.', 'The original file is unavailable on the server. Upload it again.'],
    ORIGINAL_FILE_MISSING: ['Máy chủ không tìm thấy tệp gốc đã lưu. Hãy liên hệ quản trị viên để kiểm tra bản sao lưu.', 'The stored original is missing. Ask an administrator to check the backup.'],
    FILE_INTEGRITY_ERROR: ['Tệp gốc không khớp checksum đã lưu. Hãy liên hệ quản trị viên.', 'The original file does not match its stored checksum. Contact an administrator.'],
    FILE_STORAGE_UNAVAILABLE: ['Kho tệp trên máy chủ chưa sẵn sàng. Hãy thử lại sau; chưa xác nhận lưu tệp.', 'Server file storage is unavailable. Retry later; this upload is not confirmed.'],
    REVISION_CONFLICT: ['Chứng từ đã có phiên bản mới. Kiểm tra lịch sử vừa đồng bộ rồi thử lại.', 'The document has changed. Review the synchronized history before retrying.'],
    OPERATION_CONFLICT: ['Mã yêu cầu đã được dùng cho nội dung khác. Hãy kiểm tra kết quả trước đó rồi tạo yêu cầu mới.', 'This request ID was used for different content. Review the earlier result before starting a new request.'],
    FILE_STORAGE_FULL: ['Ổ lưu tệp trên máy chủ đã đầy. Hãy liên hệ quản trị viên; tệp chưa được xác nhận lưu.', 'Server file storage is full. Contact an administrator; this upload is not confirmed.'],
    FILE_UPLOAD_BUSY: ['Máy chủ đang xử lý lượt tải khác. Tệp vẫn được giữ; hãy thử lại sau.', 'The server is processing other uploads. Your file is kept; retry shortly.'],
    FILE_DOWNLOAD_BUSY: ['Máy chủ đang bận tải tệp. Hãy thử lại sau.', 'The server is busy downloading files. Retry shortly.'],
    FILE_CONTENT_MISMATCH: ['Nội dung tệp không khớp loại tệp. Hãy xuất lại đúng định dạng rồi chọn lại.', 'The file contents do not match its type. Export it in the correct format and select it again.'],
    FILE_TYPE_UNSUPPORTED: ['Loại tệp hoặc phần mở rộng chưa được hỗ trợ. Chọn PDF, ảnh PNG/JPEG/WebP, Word, Excel, TXT hoặc CSV.', 'The file type or extension is unsupported. Choose PDF, PNG/JPEG/WebP, Word, Excel, TXT or CSV.'],
    FILE_SIZE_LIMIT: ['Mỗi tệp phải có dung lượng từ 1 byte đến 10 MiB.', 'Each file must contain between 1 byte and 10 MiB.'],
    DOCUMENT_FORBIDDEN: ['Bạn không có quyền truy cập chứng từ hoặc phạm vi đã chọn.', 'You cannot access this document or the selected scope.'],
    THREAD_FORBIDDEN: ['Bạn không còn quyền truy cập cuộc trò chuyện này.', 'You no longer have access to this conversation.'],
    SHARE_CONFIRMATION_REQUIRED: ['Cần chọn phạm vi và xác nhận chia sẻ bản sao vào Kho chứng từ.', 'Select an access scope and confirm sharing the copy to Document Vault.'],
    SOURCE_CHANGED: ['Tệp nguồn đã thay đổi. Hãy mở lại tin nhắn và kiểm tra bản gốc trước khi thử lại.', 'The source file changed. Reopen the message and review the original before retrying.'],
    FILE_FORBIDDEN: ['Bạn không có quyền tải tệp này.', 'You do not have permission to download this file.'],
    FILE_WRITE_FORBIDDEN: ['Bạn không có quyền tải tệp với mức bảo mật đã chọn.', 'You cannot upload files with the selected access level.'],
    INVALID_FILENAME: ['Tên tệp cần tối đa 180 ký tự, không chứa ký tự dành riêng của Windows. Hãy đổi tên rồi chọn lại.', 'Use a filename up to 180 characters without Windows-reserved characters. Rename the file and select it again.'],
  };
  if (messages[code]) return messages[code][lang === 'vi' ? 0 : 1];
  if (error instanceof PrivateFileError && error.status === 409) return lang === 'vi'
    ? 'Dữ liệu hoặc kênh cần đồng bộ lại. Tệp vẫn được giữ; hãy kiểm tra và thử lại.'
    : 'The record or thread needs synchronization. Your file is kept; review and retry.';
  if (error instanceof Error && error.message) return error.message.slice(0, 500);
  return lang === 'vi' ? 'Không thể xác nhận thao tác tệp. Hãy kiểm tra kết nối và thử lại.' : 'The file operation was not confirmed. Check your connection and retry.';
}

export function downloadBlobUrl(blobUrl: string, fileName: string): void {
  const anchor = document.createElement('a');
  anchor.href = blobUrl;
  anchor.download = fileName;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
}
