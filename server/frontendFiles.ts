import { readdir } from 'node:fs/promises';
import path from 'node:path';
import type { Request, RequestHandler, Response } from 'express';
import type { UserAccount } from '../src/domain/types.ts';
import { authenticateFirebaseToken, bearerToken, type IdentityDependencies } from './firebaseAuth.ts';
import { ApiError, sendApiError } from './requestControl.ts';
import { isAllowedImportedPublicAsset, isImportedPublicAssetPath } from './publicAssetPolicy.ts';

interface FrontendFilesOptions {
  root: string;
  production: boolean;
  identityDependencies?: IdentityDependencies;
  authenticateQa?: (token: string) => UserAccount | null;
}

function privateResponse(res: Response): void {
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.vary('Authorization');
}

function requestPath(req: Request): string {
  try {
    const decoded = decodeURIComponent(req.path);
    if (/[\u0000-\u001f\u007f]/.test(decoded)) throw new Error('Invalid path');
    return decoded;
  } catch {
    throw new ApiError(400, 'PATH_INVALID', 'Invalid file path.');
  }
}

// Classification only: this value is NEVER used to construct a filesystem path.
// Exact manifest lookup below also denies aliases not recognized here.
function isSourcePath(value: string): boolean {
  const segments = path.posix.normalize(value.replace(/\\/g, '/')).split('/');
  return segments.some((segment) => /^(?:downloads(?:[ .]*|:.*)|downlo~[0-9]+[ .]*)$/i.test(segment));
}

function fileError(res: Response, error: unknown): void {
  if (res.destroyed || res.writableEnded) return;
  if (res.headersSent) { res.destroy(); return; }
  const code = (error as NodeJS.ErrnoException)?.code;
  sendApiError(res, new ApiError(code === 'ENOENT' || code === 'ENOTDIR' ? 404 : 500,
    'FILE_UNAVAILABLE', 'The requested file is unavailable.'));
}

/**
 * Snapshot immutable build files; never resolve an HTTP pathname against disk.
 * This prevents Windows case/8.3/ADS aliases from bypassing the downloads gate.
 * Symlinks (including directory symlinks) are deliberately not published.
 * Restart the process after replacing the build or adding handoff files.
 */
export async function createFrontendFiles(options: FrontendFilesOptions): Promise<{
  downloads: RequestHandler;
  assets: RequestHandler;
}> {
  const publicFiles = new Map<string, string>();
  const sourceFiles = new Map<string, string>();
  const root = path.resolve(options.root);
  async function scan(directory: string, segments: string[] = []): Promise<void> {
    let entries;
    try { entries = await readdir(directory, { withFileTypes: true }); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT' && !segments.length) return;
      throw error;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue;
      const relative = [...segments, entry.name];
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) await scan(absolute, relative);
      else if (entry.isFile()) {
        const relativePath = relative.join('/');
        if (isImportedPublicAssetPath(relativePath) && !isAllowedImportedPublicAsset(relativePath)) continue;
        const files = relative.some((segment) => segment.toLowerCase() === 'downloads') ? sourceFiles : publicFiles;
        files.set('/' + relativePath, absolute);
      }
    }
  }
  await scan(root);

  const downloads: RequestHandler = (req, res, next) => {
    let pathname: string;
    try { pathname = requestPath(req); }
    catch (error) { privateResponse(res); sendApiError(res, error); return; }
    // This middleware is mounted before Vite as well as production assets.
    // Refuse reference media even if an old/incorrect build still contains it.
    if (isImportedPublicAssetPath(pathname) && !isAllowedImportedPublicAsset(pathname.slice(1))) {
      privateResponse(res);
      res.status(404).json({ error: 'File not found.' });
      return;
    }
    if (!isSourcePath(pathname) && !sourceFiles.has(pathname)) { next(); return; }
    privateResponse(res);
    void (async () => {
      const token = bearerToken(req);
      if (!options.production && options.authenticateQa && token.split('.').length === 2) {
        const user = options.authenticateQa(token);
        if (!user || user.status !== 'ACTIVE') throw new ApiError(401, 'AUTH_INVALID', 'Invalid QA session.');
        if (user.role !== 'super_admin') throw new ApiError(403, 'ADMIN_REQUIRED', 'Only Admin may download source files.');
      } else {
        const identity = await authenticateFirebaseToken(token, options.identityDependencies);
        req.apiIdentity = identity;
        if (identity.role !== 'super_admin' || !identity.isAdmin) {
          throw new ApiError(403, 'ADMIN_REQUIRED', 'Only Admin may download source files.');
        }
      }
      if (res.destroyed || res.writableEnded) return;
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.setHeader('Allow', 'GET, HEAD');
        throw new ApiError(405, 'METHOD_NOT_ALLOWED', 'Use GET or HEAD to download a file.');
      }
      const filename = sourceFiles.get(pathname);
      if (!filename) throw new ApiError(404, 'FILE_NOT_FOUND', 'The requested source file is unavailable.');

      // Recheck auth for every request, including HEAD, Range and conditional GET.
      // Source bytes must never be served from a shared/conditional cache.
      for (const header of ['range', 'if-range', 'if-none-match', 'if-modified-since', 'if-match', 'if-unmodified-since']) {
        delete req.headers[header];
      }
      res.attachment(path.basename(filename));
      res.sendFile(filename, { etag: false, lastModified: false, acceptRanges: false, cacheControl: false },
        (error) => { if (error) fileError(res, error); });
    })().catch((error) => sendApiError(res, error));
  };

  const assets: RequestHandler = (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') { next(); return; }
    let pathname: string;
    try { pathname = requestPath(req); }
    catch (error) { sendApiError(res, error); return; }
    const filename = publicFiles.get(pathname === '/' ? '/index.html' : pathname);
    if (!filename) {
      if (path.posix.extname(pathname) || pathname.startsWith('/assets/') || pathname.startsWith('/src/assets/')) {
        res.status(404).json({ error: 'File not found.' });
      } else next();
      return;
    }
    if (path.basename(filename) === 'index.html' || path.basename(filename) === 'sw.js') {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    }
    if (path.basename(filename) === 'sw.js') res.setHeader('Service-Worker-Allowed', '/');
    res.sendFile(filename, (error) => { if (error) fileError(res, error); });
  };
  return { downloads, assets };
}
