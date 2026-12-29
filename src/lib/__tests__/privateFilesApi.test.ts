import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import type { ChatAttachment, DocumentRecord, PrivateFileReceipt } from '../../domain/types';

const mocks = vi.hoisted(() => ({ auth: { currentUser: null as any }, transport: vi.fn() }));
vi.mock('../firebase', () => ({ auth: mocks.auth }));
vi.mock('../apiClient', () => ({ authenticatedFetch: mocks.transport }));
import {
  capturePrivateFileSession, encodeFileMetadata, hasPrivateFileReceipt, MAX_PRIVATE_FILE_BYTES,
  hasLegacyCachedFiles, metadataCacheKey, metadataOnlyRecoveryStorage, privateFileErrorMessage, PrivateFileError,
  privateFilesApi, privateFileMimeType, stripPrivateFileBytes, validatePrivateFile, writeMetadataCache,
} from '../privateFilesApi';

const operationId = '0ea52cfe-48d5-4c13-9506-4986dfbce787';
const bytes = 'Original business file';
const file = () => new File([bytes], 'Chứng từ.txt', { type: 'text/plain' });
const receipt: PrivateFileReceipt = { fileId: 'fil_' + 'a'.repeat(64), fileName: 'Chứng từ.txt', mimeType: 'text/plain',
  sizeBytes: new TextEncoder().encode(bytes).byteLength, checksumSha256: createHash('sha256').update(bytes).digest('hex'), uploadedAt: '2026-12-29T12:00:00.000Z' };
const attachment: ChatAttachment = { ...receipt, id: 'att-test', fileSizeKb: 1, category: 'COMMERCIAL_INVOICE', accessLevel: 'DEPARTMENT', uploadStatus: 'UPLOADED' };
const metadata = { operationId, threadId: 'dm:user-a:user-b', attachmentId: attachment.id, category: attachment.category, accessLevel: attachment.accessLevel };
const document: DocumentRecord = { id: 'doc-test', name: 'Original document', category: 'COMMERCIAL_INVOICE', linkedType: 'INTERNAL', linkedRef: '', accessLevel: 'DEPARTMENT', mimeType: 'text/plain', currentVersion: 1, createdAt: receipt.uploadedAt,
  versions: [{ version: 1, ...receipt, uploadedBy: 'Staff', fileSizeKb: 1, notes: 'Initial' }] };
const documentInput = { name: document.name, category: document.category, linkedType: document.linkedType, linkedRef: document.linkedRef, accessLevel: document.accessLevel };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const decode = (encoded: string) => JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth.currentUser = { uid: 'user-a', getIdToken: vi.fn() };
  mocks.transport.mockImplementation(async () => json({ ok: true, file: receipt, attachment }));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('private original-file API', () => {
  it('sends original File bytes separately from Unicode metadata and pins the authenticated user', async () => {
    const original = file();
    const result = await privateFilesApi.uploadChat(original, metadata);
    const [path, options, expectedUser] = mocks.transport.mock.calls[0];
    expect(path).toBe('/api/files/chat');
    expect(options.body).toBe(original);
    expect(options.headers['Content-Type']).toBe('application/octet-stream');
    expect(decode(options.headers['X-Sunrise-File-Metadata'])).toEqual({ ...metadata, fileName: original.name, mimeType: original.type });
    expect(options.headers['X-Sunrise-File-Metadata']).not.toMatch(/[+/=]/);
    expect(expectedUser).toBe(mocks.auth.currentUser);
    expect(result.attachment.uploadStatus).toBe('UPLOADED');
  });

  it('retains the supplied operation identity after an uncertain upload response', async () => {
    const original = file();
    mocks.transport.mockRejectedValueOnce(new TypeError('response lost'));
    await expect(privateFilesApi.uploadChat(original, metadata)).rejects.toThrow('response lost');
    await privateFilesApi.uploadChat(original, metadata);
    const headers = mocks.transport.mock.calls.map((call) => call[1].headers['X-Sunrise-File-Metadata']);
    expect(headers[0]).toBe(headers[1]);
    expect(mocks.transport.mock.calls[1][1].body).toBe(original);
  });

  it.each([
    { ok: true, file: { ...receipt, sizeBytes: receipt.sizeBytes + 1 }, attachment },
    { ok: true, file: { ...receipt, checksumSha256: 'fake' }, attachment },
    { ok: true, file: receipt, attachment: { ...attachment, uploadStatus: 'UPLOADING' } },
    { ok: true, file: receipt, attachment: { ...attachment, fileId: 'fil_' + 'b'.repeat(64) } },
    { ok: true, file: receipt, attachment: { ...attachment, category: 'CONTRACT' } },
    { ok: true, file: receipt, attachment: { ...attachment, accessLevel: 'PUBLIC_TEAM' } },
    { ok: true, preview: 'A preview is not an original file' },
  ])('rejects an incomplete or mismatched upload ACK %#', async (response) => {
    mocks.transport.mockResolvedValueOnce(json(response));
    await expect(privateFilesApi.uploadChat(file(), metadata)).rejects.toMatchObject({ code: 'INVALID_RECEIPT' });
  });

  it('preserves structured not-yet-synced and permission failures instead of returning a preview', async () => {
    mocks.transport.mockResolvedValueOnce(json({ code: 'RECORD_NOT_READY', error: 'Wait for thread synchronization.' }, 409));
    await expect(privateFilesApi.uploadChat(file(), metadata)).rejects.toMatchObject({ code: 'RECORD_NOT_READY', status: 409 });
    mocks.transport.mockResolvedValueOnce(json({ code: 'FILE_FORBIDDEN', error: 'Forbidden' }, 403));
    await expect(privateFilesApi.downloadChat(attachment, { threadId: metadata.threadId, messageId: 'msg-test' })).rejects.toMatchObject({ code: 'FILE_FORBIDDEN', status: 403 });
  });

  it('downloads only through the original thread/message/attachment context and verifies bytes', async () => {
    mocks.transport.mockResolvedValueOnce(new Response(bytes, { headers: { 'Content-Type': receipt.mimeType } }));
    const result = await privateFilesApi.downloadChat(attachment, { threadId: metadata.threadId, messageId: 'msg-test' });
    expect(mocks.transport.mock.calls[0][0]).toBe('/api/files/chat/dm%3Auser-a%3Auser-b/messages/msg-test/attachments/att-test');
    expect(await result.text()).toBe(bytes);
  });

  it('rejects missing, truncated, or corrupted original bytes', async () => {
    await expect(privateFilesApi.downloadChat({ ...attachment, fileId: undefined }, { threadId: 'thread', messageId: 'msg' })).rejects.toMatchObject({ code: 'FILE_UNAVAILABLE' });
    expect(mocks.transport).not.toHaveBeenCalled();
    mocks.transport.mockResolvedValueOnce(new Response('short'));
    await expect(privateFilesApi.downloadChat(attachment, { threadId: 'thread', messageId: 'msg' })).rejects.toMatchObject({ code: 'INVALID_RECEIPT' });
    mocks.transport.mockResolvedValueOnce(new Response('X'.repeat(receipt.sizeBytes)));
    await expect(privateFilesApi.downloadChat(attachment, { threadId: 'thread', messageId: 'msg' })).rejects.toMatchObject({ code: 'INVALID_RECEIPT' });
  });

  it('confirms the uploaded version even when a retry receipt includes a newer current version', async () => {
    const newer = { ...document.versions[0], version: 2, fileId: 'fil_' + 'b'.repeat(64) };
    mocks.transport.mockResolvedValueOnce(json({ ok: true, file: receipt, document: { ...document, currentVersion: 2, versions: [...document.versions, newer] }, revision: 2 }));
    const result = await privateFilesApi.uploadVersion(file(), { operationId, documentId: document.id, expectedRevision: 1, notes: 'Initial' });
    expect(result.document.currentVersion).toBe(2);
    expect(result.file.fileId).toBe(receipt.fileId);
  });

  it('rejects a document ACK that has no matching version', async () => {
    mocks.transport.mockResolvedValueOnce(json({ ok: true, file: receipt, document: { ...document, versions: [] }, revision: 1 }));
    await expect(privateFilesApi.uploadDocument(file(), { operationId, document: documentInput, notes: '' })).rejects.toMatchObject({ code: 'INVALID_RECEIPT' });
  });

  it('downloads an explicitly selected historical document version', async () => {
    mocks.transport.mockResolvedValueOnce(new Response(bytes));
    const result = await privateFilesApi.downloadDocument(document, 1);
    expect(mocks.transport.mock.calls[0][0]).toBe('/api/files/documents/doc-test/versions/1');
    expect(await result.text()).toBe(bytes);
    await expect(privateFilesApi.downloadDocument(document, 2)).rejects.toMatchObject({ code: 'FILE_UNAVAILABLE' });
  });

  it('carries explicit sharing confirmation and the selected scope when copying to Vault', async () => {
    mocks.transport.mockResolvedValueOnce(json({ ok: true, file: receipt, document, revision: 1 }));
    await privateFilesApi.copyToVault({ operationId, threadId: metadata.threadId, messageId: 'msg-test', attachmentId: attachment.id,
      document: { ...documentInput, accessLevel: 'PUBLIC_TEAM' }, notes: 'Shared deliberately', confirmShare: true });
    const [path, options] = mocks.transport.mock.calls[0];
    expect(path).toBe('/api/files/vault-copy');
    expect(JSON.parse(options.body)).toMatchObject({ confirmShare: true, document: { accessLevel: 'PUBLIC_TEAM' } });
  });

  it('imports a legacy original only through its canonical message context, with no browser bytes', async () => {
    const context = { threadId: metadata.threadId, messageId: 'msg-legacy' };
    const result = await privateFilesApi.importLegacyChat(context, attachment.id);
    expect(result.attachment.fileId).toBe(receipt.fileId);
    const [path, options] = mocks.transport.mock.calls[0];
    expect(path).toBe('/api/files/legacy-chat-import');
    expect(JSON.parse(options.body)).toEqual({ ...context, attachmentId: attachment.id });
    mocks.transport.mockResolvedValueOnce(json({ code: 'ORIGINAL_UNAVAILABLE', error: 'Original missing' }, 404));
    await expect(privateFilesApi.importLegacyChat(context, attachment.id)).rejects.toMatchObject({ code: 'ORIGINAL_UNAVAILABLE' });
  });

  it('rejects a response after a user switch and does not accept a stale expected user', async () => {
    const previousUser = mocks.auth.currentUser;
    mocks.transport.mockImplementationOnce(async () => {
      mocks.auth.currentUser = { uid: 'user-b' };
      return json({ ok: true, file: receipt, attachment });
    });
    await expect(privateFilesApi.uploadChat(file(), metadata)).rejects.toMatchObject({ code: 'AUTH_SESSION_CHANGED' });
    await expect(privateFilesApi.uploadChat(file(), metadata, { expectedUser: previousUser })).rejects.toMatchObject({ code: 'AUTH_SESSION_CHANGED' });
    mocks.auth.currentUser = null;
    expect(() => capturePrivateFileSession()).toThrow();
  });

  it('stops before transport for a cancelled request and preserves cancellation during upload', async () => {
    const cancelled = new AbortController(); cancelled.abort();
    await expect(privateFilesApi.uploadChat(file(), metadata, { signal: cancelled.signal })).rejects.toThrow();
    expect(mocks.transport).not.toHaveBeenCalled();
    const controller = new AbortController();
    mocks.transport.mockImplementationOnce((_path, init) => new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
    }));
    const request = privateFilesApi.uploadChat(file(), metadata, { signal: controller.signal });
    await vi.waitFor(() => expect(mocks.transport).toHaveBeenCalledOnce());
    controller.abort();
    await expect(request).rejects.toMatchObject({ code: 'ABORTED' });
  });

  it('times out an unconfirmed upload without performing a second request', async () => {
    vi.useFakeTimers();
    mocks.transport.mockImplementationOnce((_path, init) => new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
    }));
    const request = expect(privateFilesApi.uploadChat(file(), metadata)).rejects.toMatchObject({ code: 'TIMEOUT' });
    await vi.advanceTimersByTimeAsync(90_000);
    await request;
    expect(mocks.transport).toHaveBeenCalledOnce();
  });
});

describe('file boundaries and metadata-only persistence', () => {
  it('validates byte sizes without the old KB/bytes confusion', () => {
    expect(() => validatePrivateFile({ name: 'report.pdf', type: 'application/pdf', size: MAX_PRIVATE_FILE_BYTES })).not.toThrow();
    for (const size of [0, -1, NaN, 1.5, MAX_PRIVATE_FILE_BYTES + 1]) expect(() => validatePrivateFile({ name: 'report.pdf', type: 'application/pdf', size })).toThrow();
    expect(() => validatePrivateFile({ name: 'payload.html', type: 'text/plain', size: 10 })).toThrow();
  });
  it('normalizes known extensions before the server checks original signatures', () => {
    expect(privateFileMimeType({ name: 'invoice.xlsx', type: '' })).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    expect(privateFileMimeType({ name: 'report.csv', type: 'application/vnd.ms-excel' })).toBe('text/csv');
    expect(privateFileMimeType({ name: 'unknown.xyz', type: '' })).toBe('application/octet-stream');
    expect(() => validatePrivateFile({ name: 'unknown.xyz', type: '', size: 1 })).toThrow();
  });
  it('caps encoded metadata instead of pushing it into an arbitrary request header', () => {
    expect(() => encodeFileMetadata({ notes: 'x'.repeat(10_000) })).toThrow();
    expect(decode(encodeFileMetadata({ name: 'Chứng từ gốc' }))).toEqual({ name: 'Chứng từ gốc' });
  });
  it('scrubs small and large base64, File objects, and nested serialized recovery payloads', () => {
    const result = stripPrivateFileBytes({ messages: [{ localDataBase64: 'YQ==', file: file(), receipt }],
      previous: { storage: { payload: { attachments: [{ localDataBase64: 'a'.repeat(9000) }] } } },
      payload: JSON.stringify({ attachments: [{ localDataBase64: 'YQ==', fileId: receipt.fileId }] }), bytes: new Uint8Array([1, 2]) });
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain('localDataBase64');
    expect(serialized).not.toContain('YQ==');
    expect(result.messages[0]).not.toHaveProperty('file');
    expect(result).not.toHaveProperty('bytes');
    expect(JSON.parse(result.payload).attachments[0].fileId).toBe(receipt.fileId);
    expect(hasPrivateFileReceipt(receipt)).toBe(true);
    expect(hasPrivateFileReceipt({ ...receipt, fileId: 'legacy-attachment' })).toBe(false);
  });
  it('keeps legacy cache and recovery bytes unchanged while writing only metadata to a separate key', () => {
    const legacy = JSON.stringify({ messages: [{ id: 'm1', localDataBase64: 'YQ==' }] });
    const legacyRecovery = JSON.stringify([{ reason: 'OLD', drafts: { payload: JSON.stringify({ localDataBase64: 'YQ==' }) } }]);
    const values = new Map([['state', legacy], ['recovery', legacyRecovery]]);
    const storage = { getItem: (key: string) => values.get(key) || null, setItem: (key: string, value: string) => { values.set(key, value); } };
    writeMetadataCache(storage, 'state', JSON.parse(legacy));
    expect(values.get('state')).toBe(legacy);
    expect(values.get(metadataCacheKey('state'))).not.toContain('localDataBase64');
    expect(hasLegacyCachedFiles(storage, ['state', 'recovery'])).toBe(true);
    const recovery = metadataOnlyRecoveryStorage(storage)!;
    expect(recovery.getItem('recovery')).not.toContain('localDataBase64');
    recovery.setItem('recovery', JSON.stringify([{ reason: 'NEW', drafts: { localDataBase64: 'Zg==', id: 'new' } }]));
    expect(values.get('recovery')).toBe(legacyRecovery);
    expect(values.get(metadataCacheKey('recovery'))).not.toContain('localDataBase64');
    expect(JSON.parse(recovery.getItem('recovery')!)).toHaveLength(2);
  });
  it('distinguishes a stale revision from an operation conflict in both interface languages', () => {
    const conflict = privateFileErrorMessage(new PrivateFileError('OPERATION_CONFLICT', 'Thông tin cũ', 409), 'en');
    const stale = privateFileErrorMessage(new PrivateFileError('REVISION_CONFLICT', 'Thông tin cũ', 409), 'en');
    expect(conflict).toContain('request ID');
    expect(stale).toContain('document has changed');
    expect(privateFileErrorMessage(new PrivateFileError('FILE_SIZE_LIMIT', 'Error', 413), 'vi')).toContain('10 MiB');
  });
});
