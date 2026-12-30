import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  auth: { currentUser: null as any, authStateReady: vi.fn() },
  fetch: vi.fn(),
}));
vi.mock('../firebase', () => ({ auth: h.auth }));
import { fetchSourceDownload, triggerSourceDownload, SOURCE_DOWNLOAD_TIMEOUT_MS } from '../sourceDownloads';

const filename = 'sunrise-business-os-full-source.zip';
const contents = 'private source fixture';
function response() { return new Response(contents, { headers: { 'Content-Type': 'application/zip' } }); }
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((yes) => { resolve = yes; });
  return { promise, resolve };
}

beforeEach(() => {
  h.auth.currentUser = { uid: 'admin', getIdToken: vi.fn().mockResolvedValue('firebase-admin-token') };
  h.auth.authStateReady.mockResolvedValue(undefined);
  h.fetch.mockReset().mockResolvedValue(response());
  vi.stubGlobal('fetch', h.fetch);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('authenticated source downloads', () => {
  it('fetches a full source blob with a same-origin bearer and no caching or redirects', async () => {
    const blob = await fetchSourceDownload(filename, { expectedUser: h.auth.currentUser });
    expect(await blob.text()).toBe(contents);
    expect(h.fetch).toHaveBeenCalledWith('/downloads/' + filename, expect.objectContaining({
      headers: { Authorization: 'Bearer firebase-admin-token' },
      cache: 'no-store', credentials: 'same-origin', redirect: 'error',
    }));
  });

  it('rejects signed-out and changed sessions before any transport', async () => {
    const expectedUser = h.auth.currentUser;
    h.auth.currentUser = null;
    await expect(fetchSourceDownload(filename)).rejects.toMatchObject({ code: 'AUTH_REQUIRED' });
    await expect(fetchSourceDownload(filename, { expectedUser })).rejects.toMatchObject({ code: 'AUTH_SESSION_CHANGED' });
    expect(h.fetch).not.toHaveBeenCalled();
  });

  it('refreshes an expired Firebase token once without retrying forbidden responses', async () => {
    h.auth.currentUser.getIdToken.mockResolvedValueOnce('expired').mockResolvedValueOnce('fresh');
    h.fetch.mockResolvedValueOnce(new Response('', { status: 401 })).mockResolvedValueOnce(response());
    await fetchSourceDownload(filename);
    expect(h.auth.currentUser.getIdToken).toHaveBeenLastCalledWith(true);
    expect(h.fetch).toHaveBeenCalledTimes(2);
    expect(h.fetch.mock.calls[1][1].headers.Authorization).toBe('Bearer fresh');
    h.fetch.mockClear().mockResolvedValueOnce(new Response('', { status: 403 }));
    await expect(fetchSourceDownload(filename)).rejects.toMatchObject({ code: 'ADMIN_REQUIRED' });
    expect(h.fetch).toHaveBeenCalledTimes(1);
  });

  it.each([
    [403, 'application/json', 'Forbidden', 'ADMIN_REQUIRED'],
    [404, 'application/json', 'Missing', 'SOURCE_NOT_FOUND'],
    [503, 'application/json', 'Unavailable', 'SOURCE_DOWNLOAD_FAILED'],
    [200, 'text/html', '<html>SPA fallback</html>', 'SOURCE_RESPONSE_INVALID'],
    [200, 'application/json', '{"error":"not a ZIP"}', 'SOURCE_RESPONSE_INVALID'],
    [200, 'application/zip', '', 'SOURCE_RESPONSE_INVALID'],
  ])('never treats HTTP %s %s as a successful source file', async (status, type, body, code) => {
    h.fetch.mockResolvedValueOnce(new Response(body, { status, headers: { 'Content-Type': type } }));
    await expect(fetchSourceDownload(filename)).rejects.toMatchObject({ code });
  });

  it('rejects a session switch while the protected response or its bytes are pending', async () => {
    const pending = deferred<Response>();
    h.fetch.mockReturnValueOnce(pending.promise);
    const operation = fetchSourceDownload(filename);
    await vi.waitFor(() => expect(h.fetch).toHaveBeenCalled());
    h.auth.currentUser = { uid: 'another-admin', getIdToken: vi.fn() };
    pending.resolve(response());
    await expect(operation).rejects.toMatchObject({ code: 'AUTH_SESSION_CHANGED' });

    const body = deferred<Blob>();
    h.fetch.mockResolvedValueOnce({ ok: true, status: 200, headers: new Headers({ 'Content-Type': 'application/zip' }), blob: () => body.promise });
    h.auth.currentUser.getIdToken.mockResolvedValue('second-admin-token');
    const second = fetchSourceDownload(filename);
    await vi.waitFor(() => expect(h.fetch).toHaveBeenCalledTimes(2));
    h.auth.currentUser = null;
    body.resolve(new Blob([contents]));
    await expect(second).rejects.toMatchObject({ code: 'AUTH_SESSION_CHANGED' });
  });

  it('honors cancellation and refuses arbitrary paths or external credential destinations', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(fetchSourceDownload(filename, { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
    for (const invalid of ['../server.ts', 'https://example.test/file.zip', '//other.example/file.zip']) {
      await expect(fetchSourceDownload(invalid as any)).rejects.toMatchObject({ code: 'SOURCE_PATH_INVALID' });
    }
    expect(h.fetch).not.toHaveBeenCalled();
  });

  it('bounds a stalled Firebase token request and ignores a token arriving after timeout', async () => {
    vi.useFakeTimers();
    const pending = deferred<string>();
    h.auth.currentUser.getIdToken.mockReturnValueOnce(pending.promise);
    const operation = fetchSourceDownload(filename);
    const rejected = expect(operation).rejects.toMatchObject({ code: 'SOURCE_DOWNLOAD_TIMEOUT' });
    await vi.advanceTimersByTimeAsync(SOURCE_DOWNLOAD_TIMEOUT_MS + 1);
    await rejected;
    pending.resolve('too-late-token');
    await Promise.resolve();
    expect(h.fetch).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('bounds a stalled body read and aborts the network request without returning stale bytes', async () => {
    vi.useFakeTimers();
    const pending = deferred<Blob>();
    h.fetch.mockResolvedValueOnce({ ok: true, status: 200, headers: new Headers({ 'Content-Type': 'application/zip' }), blob: () => pending.promise });
    const operation = fetchSourceDownload(filename);
    const rejected = expect(operation).rejects.toMatchObject({ code: 'SOURCE_DOWNLOAD_TIMEOUT' });
    await vi.advanceTimersByTimeAsync(SOURCE_DOWNLOAD_TIMEOUT_MS + 1);
    await rejected;
    expect(h.fetch.mock.calls[0][1].signal.aborted).toBe(true);
    pending.resolve(new Blob([contents]));
    await Promise.resolve();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('starts a blob download with the original filename and releases the object URL', () => {
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:source-fixture');
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const anchor = { href: '', download: '', rel: '', click: vi.fn(), remove: vi.fn() };
    vi.stubGlobal('document', { createElement: () => anchor, body: { appendChild: vi.fn() } });
    vi.stubGlobal('window', { setTimeout: (callback: () => void) => { callback(); return 0; } });
    const blob = new Blob([contents]);
    triggerSourceDownload(filename, blob);
    expect(create).toHaveBeenCalledWith(blob);
    expect(anchor.download).toBe(filename);
    expect(anchor.click).toHaveBeenCalledTimes(1);
    expect(anchor.remove).toHaveBeenCalledTimes(1);
    expect(revoke).toHaveBeenCalledWith('blob:source-fixture');
  });

  it('still releases the object URL when the browser refuses to create the download element', () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:failed-source');
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.stubGlobal('document', { createElement: () => { throw new Error('Browser download unavailable'); } });
    vi.stubGlobal('window', { setTimeout: (callback: () => void) => { callback(); return 0; } });
    expect(() => triggerSourceDownload(filename, new Blob([contents]))).toThrow('Browser download unavailable');
    expect(revoke).toHaveBeenCalledWith('blob:failed-source');
  });
});
