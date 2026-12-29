import express, { type Request, type Response, type RequestHandler } from 'express';
import { PrivateFilesService } from './privateFilesService.ts';
import { MAX_PRIVATE_FILE_BYTES } from './privateFileStore.ts';
import { ApiError, createRateLimiter, sendApiError } from './requestControl.ts';

function metadata(req: Request): unknown {
  const raw = req.get('X-Sunrise-File-Metadata');
  if (!raw || raw.length > 8192 || !/^[A-Za-z0-9_-]+$/.test(raw)) throw new ApiError(400, 'FILE_METADATA_INVALID', 'Thông tin tải tệp không hợp lệ.');
  try {
    const bytes = Buffer.from(raw, 'base64url');
    if (bytes.toString('base64url') !== raw) throw new Error('Noncanonical metadata');
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch { throw new ApiError(400, 'FILE_METADATA_INVALID', 'Không đọc được thông tin tải tệp.'); }
}
function parserError(error: unknown): ApiError {
  const type = (error as { type?: string })?.type;
  if (type === 'entity.too.large') return new ApiError(413, 'FILE_SIZE_LIMIT', 'Mỗi tệp tối đa 10 MiB.');
  if (type === 'encoding.unsupported') return new ApiError(415, 'FILE_ENCODING_UNSUPPORTED', 'Không hỗ trợ nén request tải tệp.');
  return new ApiError(400, 'FILE_REQUEST_INVALID', 'Yêu cầu tải tệp không hoàn chỉnh hoặc không hợp lệ.');
}

/** Mounted behind Firebase auth, BEFORE the application's general JSON parser. */
export function createPrivateFilesRouter(service = new PrivateFilesService(), options: { downloadTimeoutMs?: number } = {}): express.Router {
  const downloadTimeoutMs = options.downloadTimeoutMs ?? 90_000;
  if (!Number.isSafeInteger(downloadTimeoutMs) || downloadTimeoutMs < 1 || downloadTimeoutMs > 90_000) {
    throw new RangeError('File download deadline must be between 1 and 90000 milliseconds.');
  }
  const router = express.Router();
  const uploads = createRateLimiter({ maxRequests: 20, windowMs: 60_000 });
  const raw = express.raw({ type: 'application/octet-stream', limit: MAX_PRIVATE_FILE_BYTES, inflate: false });
  const json = express.json({ limit: 12 * 1024, inflate: false });
  let activeWrites = 0;
  let activeReads = 0;
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.vary('Authorization');
    next();
  });
  const write = (binary: boolean, run: (req: Request, input: unknown) => Promise<unknown>): RequestHandler => (req, res) => {
    if (!req.apiIdentity) { sendApiError(res, new ApiError(401, 'AUTH_REQUIRED', 'Vui lòng đăng nhập.')); return; }
    if (activeWrites >= 2) { res.setHeader('Retry-After', '3'); sendApiError(res, new ApiError(429, 'FILE_UPLOAD_BUSY', 'Máy chủ đang lưu tệp. Vui lòng thử lại.')); return; }
    let input: unknown;
    try {
      if (!req.is(binary ? 'application/octet-stream' : 'application/json')) throw new ApiError(415, 'FILE_REQUEST_TYPE', 'Định dạng yêu cầu không được hỗ trợ.');
      if (binary) input = metadata(req);
    } catch (error) { sendApiError(res, error); return; }
    activeWrites += 1;
    // Slow/incomplete bodies cannot occupy both upload slots indefinitely.
    const timer = setTimeout(() => req.destroy(), 45_000);
    timer.unref();
    (binary ? raw : json)(req, res, (error?: unknown) => {
      clearTimeout(timer);
      if (error) { activeWrites -= 1; sendApiError(res, parserError(error)); return; }
      if (req.aborted || res.destroyed) { activeWrites -= 1; return; }
      void run(req, binary ? input : req.body).then((result) => {
        if (!res.destroyed && !res.writableEnded) res.json(result);
      }).catch((reason) => sendApiError(res, reason)).finally(() => { activeWrites -= 1; });
    });
  };
  router.post('/chat', uploads, write(true, (req, input) => service.uploadChat(req.apiIdentity!, input, req.body)));
  router.post('/documents', uploads, write(true, (req, input) => service.uploadDocument(req.apiIdentity!, input, req.body)));
  router.post('/vault-copy', uploads, write(false, (req, input) => service.copyToVault(req.apiIdentity!, input)));
  router.post('/legacy-chat-import', uploads, write(false, (req, input) => service.importLegacyChat(req.apiIdentity!, input)));

  const download = (run: (req: Request) => ReturnType<PrivateFilesService['downloadChat']>): RequestHandler => async (req, res) => {
    if (!req.apiIdentity) { sendApiError(res, new ApiError(401, 'AUTH_REQUIRED', 'Vui lòng đăng nhập.')); return; }
    if (activeReads >= 6) { res.setHeader('Retry-After', '3'); sendApiError(res, new ApiError(429, 'FILE_DOWNLOAD_BUSY', 'Máy chủ đang đọc nhiều tệp. Vui lòng thử lại.')); return; }
    activeReads += 1;
    let processingDone = false;
    let outputComplete = false;
    let released = false;
    // A stalled peer must not reserve all six slots indefinitely. Keep the slot
    // until backend work AND output are finished, even if the deadline closes TCP.
    const timer = setTimeout(() => res.destroy(), downloadTimeoutMs);
    timer.unref();
    const release = () => {
      if (released || !processingDone || !outputComplete) return;
      released = true; activeReads -= 1;
      res.off('finish', finish); res.off('close', finish);
    };
    const finish = () => { clearTimeout(timer); outputComplete = true; release(); };
    res.once('finish', finish); res.once('close', finish);
    try {
      const { file, bytes } = await run(req);
      if (req.aborted || res.destroyed || res.writableEnded) return;
      const fallback = file.fileName.replace(/[^A-Za-z0-9._-]/g, '_');
      const encoded = encodeURIComponent(file.fileName).replace(/['()*]/g, (char) => '%' + char.charCodeAt(0).toString(16).toUpperCase());
      res.setHeader('Content-Disposition', 'attachment; filename="' + fallback + '"; filename*=UTF-8\'\'' + encoded);
      res.setHeader('Content-Type', file.mimeType);
      res.setHeader('Content-Length', bytes.length);
      res.setHeader('X-Checksum-Sha256', file.checksumSha256);
      res.status(200).end(bytes);
    } catch (error) { sendApiError(res, error); }
    finally {
      processingDone = true;
      if (res.destroyed || res.writableFinished || req.aborted) { clearTimeout(timer); outputComplete = true; }
      release();
    }
  };
  router.get('/chat/:threadId/messages/:messageId/attachments/:attachmentId', download((req) => service.downloadChat(req.apiIdentity!, req.params)));
  router.get('/documents/:id/versions/:version', download((req) => service.downloadDocument(req.apiIdentity!, req.params.id, req.params.version)));
  router.use((_req: Request, res: Response) => res.status(404).json({ ok: false, code: 'FILE_ENDPOINT_NOT_FOUND', error: 'Không tìm thấy thao tác tệp.' }));
  return router;
}
