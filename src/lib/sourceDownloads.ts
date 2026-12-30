import type { User as FirebaseUser } from 'firebase/auth';
import { auth } from './firebase';

export const SOURCE_DOWNLOAD_FILES = [
  'sunrise-business-os-code-only.zip',
  'sunrise-business-os-full-source.zip',
  'CHATGPT_HANDOFF.md',
] as const;
export type SourceDownloadFile = typeof SOURCE_DOWNLOAD_FILES[number];
export const SOURCE_DOWNLOAD_TIMEOUT_MS = 60_000;

export class SourceDownloadError extends Error {
  code: string;
  constructor(code: string) { super(code); this.name = 'SourceDownloadError'; this.code = code; }
}

interface SourceDownloadOptions {
  expectedUser?: FirebaseUser;
  qaToken?: string;
  signal?: AbortSignal;
}

function abortable<T>(operation: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return operation;
  return new Promise((resolve, reject) => {
    const abort = () => { signal.removeEventListener('abort', abort); reject(signal.reason); };
    if (signal.aborted) { void operation.catch(() => {}); reject(signal.reason); return; }
    signal.addEventListener('abort', abort, { once: true });
    operation.then(
      (value) => { signal.removeEventListener('abort', abort); resolve(value); },
      (error) => { signal.removeEventListener('abort', abort); reject(error); },
    );
  });
}

/** Bound auth/token/response time, including Firebase promises that cannot be cancelled. */
export async function fetchSourceDownload(filename: SourceDownloadFile, options: SourceDownloadOptions = {}): Promise<Blob> {
  const controller = new AbortController();
  const abort = () => controller.abort(options.signal?.reason);
  if (options.signal?.aborted) abort();
  else options.signal?.addEventListener('abort', abort, { once: true });
  const timeout = setTimeout(() => controller.abort(new SourceDownloadError('SOURCE_DOWNLOAD_TIMEOUT')), SOURCE_DOWNLOAD_TIMEOUT_MS);
  try { return await fetchSourceDownloadBody(filename, { ...options, signal: controller.signal }); }
  finally {
    clearTimeout(timeout);
    options.signal?.removeEventListener('abort', abort);
  }
}

/** Credentials are sent only to the fixed same-origin source endpoints. */
async function fetchSourceDownloadBody(filename: SourceDownloadFile, options: SourceDownloadOptions): Promise<Blob> {
  if (!SOURCE_DOWNLOAD_FILES.includes(filename)) throw new SourceDownloadError('SOURCE_PATH_INVALID');
  const { signal } = options;
  signal?.throwIfAborted();
  await abortable(auth.authStateReady(), signal);
  const user = auth.currentUser;
  if (options.expectedUser && options.expectedUser !== user) throw new SourceDownloadError('AUTH_SESSION_CHANGED');
  if (options.qaToken && user && !options.expectedUser) throw new SourceDownloadError('AUTH_SESSION_CHANGED');
  const assertSession = () => {
    signal?.throwIfAborted();
    if (auth.currentUser !== user) throw new SourceDownloadError('AUTH_SESSION_CHANGED');
  };
  let token: string;
  if (user) token = await abortable(user.getIdToken(), signal);
  else if (import.meta.env.DEV && /^[^.\s]+\.[^.\s]+$/.test(options.qaToken || '')) token = options.qaToken!;
  else throw new SourceDownloadError('AUTH_REQUIRED');
  assertSession();
  const request = (credential: string) => fetch('/downloads/' + encodeURIComponent(filename), {
    headers: { Authorization: 'Bearer ' + credential },
    cache: 'no-store', credentials: 'same-origin', redirect: 'error', signal,
  });
  let response = await abortable(request(token), signal);
  assertSession();
  if (response.status === 401 && user) {
    token = await abortable(user.getIdToken(true), signal);
    assertSession();
    response = await abortable(request(token), signal);
    assertSession();
  }
  if (!response.ok) {
    throw new SourceDownloadError(response.status === 401 ? 'AUTH_REQUIRED'
      : response.status === 403 ? 'ADMIN_REQUIRED'
        : response.status === 404 ? 'SOURCE_NOT_FOUND' : 'SOURCE_DOWNLOAD_FAILED');
  }
  // A stale service worker or an incorrect hosting route must not become a
  // successful-looking ZIP download containing the SPA or a JSON error.
  if (response.redirected || /(?:text\/html|application\/(?:problem\+)?json)/i.test(response.headers.get('content-type') || '')) {
    throw new SourceDownloadError('SOURCE_RESPONSE_INVALID');
  }
  const blob = await abortable(response.blob(), signal);
  assertSession();
  if (!blob.size) throw new SourceDownloadError('SOURCE_RESPONSE_INVALID');
  return blob;
}

/** Start a browser download only after the entire authorized response arrived. */
export function triggerSourceDownload(filename: SourceDownloadFile, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  let anchor: HTMLAnchorElement | undefined;
  try {
    anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.rel = 'noopener';
    document.body.appendChild(anchor);
    anchor.click();
  } finally {
    anchor?.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
