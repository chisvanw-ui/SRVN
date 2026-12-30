import { ApiError } from './requestControl.ts';
import { MAX_PRIVATE_FILE_BYTES, PRIVATE_FILE_ID, sha256, type FileBytesIdentity, type PrivateFileStore } from './privateFileStore.ts';
import { readPrivateFileStorageConfig } from './privateFileStorageConfig.mjs';

const CONTROL_BODY_LIMIT = 16 * 1024;
export const CLOUD_FILE_DEADLINE_MS = 25_000;
type Configuration = { url: string; secretKey: string; bucket: string };
type ProviderError = { statusCode?: unknown; code?: unknown; error?: unknown };

function unavailable(): ApiError {
  return new ApiError(503, 'FILE_STORAGE_UNAVAILABLE', 'Kho tệp đám mây chưa sẵn sàng. Vui lòng thử lại hoặc liên hệ quản trị viên.');
}
function integrity(): ApiError {
  return new ApiError(503, 'FILE_INTEGRITY_ERROR', 'Nội dung tệp không khớp bản gốc đã lưu. Cần kiểm tra hoặc khôi phục bản sao lưu.');
}
function validate(identity: FileBytesIdentity): void {
  if (!PRIVATE_FILE_ID.test(identity.fileId) || !/^[a-f0-9]{64}$/.test(identity.checksumSha256)
    || !Number.isSafeInteger(identity.sizeBytes) || identity.sizeBytes < 1 || identity.sizeBytes > MAX_PRIVATE_FILE_BYTES) {
    throw new ApiError(400, 'INVALID_FILE', 'Thông tin tệp không hợp lệ.');
  }
}

/** Hosted Supabase Storage REST, private bucket, server secret only.
 * Firebase membership and document/thread authorization stay in the service.
 * No public URLs, automatic retries, overwrite, deletion or disk fallback.
 */
export class SupabasePrivateFileStore implements PrivateFileStore {
  private readonly config: Configuration;
  private readonly fetcher: typeof fetch;
  private readonly deadlineMs: number;

  constructor(config: Configuration, options: { fetcher?: typeof fetch; deadlineMs?: number } = {}) {
    // Validate even when constructed directly. Test transports are injected;
    // an environment variable can never redirect credentials to a local server.
    const checked = readPrivateFileStorageConfig({ SRVN_FILES_PROVIDER: 'supabase', SUPABASE_URL: config.url,
      SUPABASE_SECRET_KEY: config.secretKey, SRVN_FILES_BUCKET: config.bucket });
    if (checked.provider !== 'supabase') throw unavailable();
    this.config = checked;
    this.fetcher = options.fetcher ?? fetch;
    this.deadlineMs = options.deadlineMs ?? CLOUD_FILE_DEADLINE_MS;
    if (!Number.isSafeInteger(this.deadlineMs) || this.deadlineMs < 1 || this.deadlineMs > CLOUD_FILE_DEADLINE_MS) throw unavailable();
  }

  private async withinDeadline<T>(operation: (signal: AbortSignal) => Promise<T>): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.deadlineMs);
    try {
      const value = await operation(controller.signal);
      controller.signal.throwIfAborted();
      return value;
    } catch (error) {
      // Provider response bodies, URLs and secret keys never cross the API.
      if (controller.signal.aborted) throw new ApiError(503, 'FILE_STORAGE_TIMEOUT', 'Kho tệp đám mây phản hồi quá chậm. Vui lòng thử lại cùng thao tác.');
      throw error instanceof ApiError ? error : unavailable();
    } finally {
      clearTimeout(timer);
      // Also close a response body if validation failed before it was consumed.
      controller.abort();
    }
  }

  private request(route: string, signal: AbortSignal, init: RequestInit = {}): Promise<Response> {
    signal.throwIfAborted();
    return this.fetcher(`${this.config.url}/storage/v1/${route}`, { ...init, signal, redirect: 'error',
      headers: { apikey: this.config.secretKey, 'accept-encoding': 'identity', ...init.headers } });
  }

  private async boundedBody(response: Response, maximum: number, signal: AbortSignal, object = false): Promise<Buffer> {
    const fail = object ? integrity : unavailable;
    const encoding = response.headers.get('content-encoding');
    if (encoding && encoding !== 'identity') throw fail();
    const rawLength = response.headers.get('content-length');
    if (rawLength !== null && (!/^\d+$/.test(rawLength) || Number(rawLength) > maximum)) throw fail();
    if (!response.body) throw fail();
    const reader = response.body.getReader();
    const chunks: Buffer[] = [];
    let size = 0;
    try {
      for (;;) {
        signal.throwIfAborted();
        const next = await reader.read();
        signal.throwIfAborted();
        if (next.done) break;
        size += next.value.byteLength;
        if (size > maximum) throw fail();
        chunks.push(Buffer.from(next.value));
      }
      if (rawLength !== null && Number(rawLength) !== size) throw fail();
      return Buffer.concat(chunks, size);
    } finally { await reader.cancel().catch(() => undefined); reader.releaseLock(); }
  }

  private async json(response: Response, signal: AbortSignal): Promise<Record<string, unknown>> {
    const raw = await this.boundedBody(response, CONTROL_BODY_LIMIT, signal);
    try {
      const data: unknown = JSON.parse(raw.toString('utf8'));
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw unavailable();
      return data as Record<string, unknown>;
    } catch { throw unavailable(); }
  }

  private async privateBucket(signal: AbortSignal): Promise<void> {
    const response = await this.request(`bucket/${this.config.bucket}`, signal);
    if (!response.ok) throw unavailable();
    const bucket = await this.json(response, signal);
    if (bucket.id !== this.config.bucket || bucket.public !== false) throw unavailable();
  }

  private key(identity: FileBytesIdentity): string {
    return `${this.config.bucket}/private-files/v1/${identity.fileId}.blob`;
  }

  private async readOriginal(identity: FileBytesIdentity, signal: AbortSignal): Promise<Buffer> {
    const response = await this.request(`object/authenticated/${this.key(identity)}`, signal,
      { headers: { 'cache-control': 'no-cache' } });
    if (!response.ok) {
      const error: ProviderError = await this.json(response, signal);
      if (response.status === 404 || error.code === 'NoSuchKey' || error.error === 'NoSuchKey') {
        throw new ApiError(503, 'ORIGINAL_FILE_MISSING', 'Không tìm thấy bản gốc trên đám mây. Cần khôi phục bản sao lưu hoặc tải lại tệp.');
      }
      throw unavailable();
    }
    const bytes = await this.boundedBody(response, identity.sizeBytes, signal, true);
    if (bytes.length !== identity.sizeBytes || sha256(bytes) !== identity.checksumSha256) throw integrity();
    return bytes;
  }

  async read(identity: FileBytesIdentity): Promise<Buffer> {
    validate(identity);
    return this.withinDeadline(async (signal) => {
      await this.privateBucket(signal);
      return this.readOriginal(identity, signal);
    });
  }

  async put(identity: FileBytesIdentity, bytes: Buffer): Promise<void> {
    validate(identity);
    if (!Buffer.isBuffer(bytes) || bytes.length !== identity.sizeBytes || sha256(bytes) !== identity.checksumSha256) {
      throw new ApiError(400, 'INVALID_FILE', 'Nội dung và thông tin tệp không khớp.');
    }
    await this.withinDeadline(async (signal) => {
      await this.privateBucket(signal);
      const response = await this.request(`object/${this.key(identity)}`, signal, { method: 'POST',
        headers: { 'content-type': 'application/octet-stream', 'cache-control': 'no-store', 'x-upsert': 'false' },
        body: new Uint8Array(bytes) });
      const result: ProviderError = await this.json(response, signal);
      const exists = (response.status === 400 && String(result.statusCode) === '409')
        || (response.status === 409 && ['KeyAlreadyExists', 'ResourceAlreadyExists'].includes(String(result.code ?? result.error)));
      if (!response.ok && !exists) throw unavailable();
      // An upload ACK alone is not sufficient. Retries and concurrent writers
      // must observe the exact original; an existing different object is kept.
      await this.readOriginal(identity, signal);
    });
  }
}
