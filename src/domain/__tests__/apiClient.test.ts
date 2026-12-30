import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ auth: { authStateReady: vi.fn(), currentUser: null as any } }));
vi.mock('../../lib/firebase', () => mocks);
import { authenticatedFetch, getDeliveryAttempt, getStoredDeliveryAttempt, clearStoredDeliveryAttempt, isCompleteEmailDelivery } from '../../lib/apiClient';

describe('authenticated API transport', () => {
  beforeEach(() => {
    mocks.auth.authStateReady.mockResolvedValue(undefined);
    mocks.auth.currentUser = { uid: 'staff-a', getIdToken: vi.fn().mockResolvedValue('id-token') };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 200 })));
  });
  afterEach(() => vi.unstubAllGlobals());
  it('attaches the Firebase token and preserves email idempotency', async () => {
    await authenticatedFetch('/api/email/send', { method: 'POST', headers: { 'Idempotency-Key': 'attempt-1' }, body: '{}' });
    const request = vi.mocked(fetch).mock.calls[0][1]!;
    expect(new Headers(request.headers).get('Authorization')).toBe('Bearer id-token');
    expect(new Headers(request.headers).get('Idempotency-Key')).toBe('attempt-1');
    expect(request.cache).toBe('no-store');
  });
  it('never sends credentials to an external or ambiguous URL', async () => {
    for (const path of ['https://example.com/api/email', '//example.com/api/email', '/api/\\example.com', '/api/\nemail']) {
      await expect(authenticatedFetch(path)).rejects.toThrow('relative /api/');
    }
    expect(fetch).not.toHaveBeenCalled();
  });
  it('fails before networking when signed out', async () => {
    mocks.auth.currentUser = null;
    await expect(authenticatedFetch('/api/ai/assist')).rejects.toThrow('AUTH_REQUIRED');
    expect(fetch).not.toHaveBeenCalled();
  });
  it('refreshes once on 401, preserving the original request body', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response('{}', { status: 401 }));
    await authenticatedFetch('/api/email/send', { method: 'POST', body: '{"confirmed":true}' });
    expect(mocks.auth.currentUser.getIdToken).toHaveBeenCalledWith(true);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(vi.mocked(fetch).mock.calls[1][1]?.body).toBe('{"confirmed":true}');
  });
  it('does not retry network failures or service errors', async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new TypeError('network disconnected'));
    await expect(authenticatedFetch('/api/email/send')).rejects.toThrow('network disconnected');
    expect(fetch).toHaveBeenCalledTimes(1);
    vi.mocked(fetch).mockClear().mockResolvedValueOnce(new Response('{}', { status: 503 }));
    expect((await authenticatedFetch('/api/email/send')).status).toBe(503);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it('honors cancellation before fetching', async () => {
    const controller = new AbortController(); controller.abort();
    await expect(authenticatedFetch('/api/schedules/search', { signal: controller.signal })).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
  });
  it('reuses the delivery key until the content changes', () => {
    const first = getDeliveryAttempt({ to: 'customer@example.test', body: 'Quotation' }, null);
    expect(getDeliveryAttempt({ to: 'customer@example.test', body: 'Quotation' }, first)).toBe(first);
    expect(getDeliveryAttempt({ to: 'other@example.test', body: 'Quotation' }, first).key).not.toBe(first.key);
  });
  it('does not send a token whose account changed while the token was loading', async () => {
    mocks.auth.currentUser.getIdToken.mockImplementationOnce(async () => {
      mocks.auth.currentUser = { uid: 'staff-b', getIdToken: vi.fn() };
      return 'old-id-token';
    });
    await expect(authenticatedFetch('/api/email/send')).rejects.toThrow('AUTH_SESSION_CHANGED');
    expect(fetch).not.toHaveBeenCalled();
  });
  it('rejects a late response after account change instead of exposing its data', async () => {
    vi.mocked(fetch).mockImplementationOnce(async () => {
      mocks.auth.currentUser = { uid: 'staff-b', getIdToken: vi.fn() };
      return new Response('{"private":"staff-a"}', { status: 200 });
    });
    await expect(authenticatedFetch('/api/email/send')).rejects.toThrow('AUTH_SESSION_CHANGED');
    expect(fetch).toHaveBeenCalledOnce();
  });
  it('rejects A → sign out → A while loading a token even though the UID is unchanged', async () => {
    mocks.auth.currentUser.getIdToken.mockImplementationOnce(async () => {
      mocks.auth.currentUser = { uid: 'staff-a', getIdToken: vi.fn() };
      return 'old-session-token';
    });
    await expect(authenticatedFetch('/api/crm/requests')).rejects.toThrow('AUTH_SESSION_CHANGED');
    expect(fetch).not.toHaveBeenCalled();
  });
  it('does not dispatch a CRM command under a new identity after authStateReady', async () => {
    const expectedUser = mocks.auth.currentUser;
    mocks.auth.authStateReady.mockImplementationOnce(async () => {
      mocks.auth.currentUser = { uid: 'staff-b', getIdToken: vi.fn() };
    });
    await expect(authenticatedFetch('/api/crm/requests', { method: 'POST' }, expectedUser)).rejects.toThrow('AUTH_SESSION_CHANGED');
    expect(fetch).not.toHaveBeenCalled();
  });
  it('does not retry a refresh if the account changes during it', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response('{}', { status: 401 }));
    mocks.auth.currentUser.getIdToken.mockResolvedValueOnce('old-token').mockImplementationOnce(async () => {
      mocks.auth.currentUser = null;
      return 'refreshed-old-token';
    });
    await expect(authenticatedFetch('/api/email/send')).rejects.toThrow('AUTH_SESSION_CHANGED');
    expect(fetch).toHaveBeenCalledOnce();
  });
  it('retains separate uncertain operations when A, B and then A are retried', async () => {
    const storage = new Map<string, string>();
    vi.stubGlobal('sessionStorage', { getItem: (key: string) => storage.get(key) || null, setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key) });
    const namespace = `test-${crypto.randomUUID()}`;
    const first = await getStoredDeliveryAttempt(namespace, { body: 'Message A' });
    const second = await getStoredDeliveryAttempt(namespace, { body: 'Message B' });
    const retry = await getStoredDeliveryAttempt(namespace, { body: 'Message A' });
    expect(retry.key).toBe(first.key);
    expect(second.key).not.toBe(first.key);
    expect([...storage.values()].join('')).not.toContain('Message A');
    clearStoredDeliveryAttempt(namespace, second);
    expect((await getStoredDeliveryAttempt(namespace, { body: 'Message A' })).key).toBe(first.key);
  });
  it('clears a delivery only when all requested recipients are accepted', () => {
    const recipients = ['customer@example.com', 'copy@example.com'];
    expect(isCompleteEmailDelivery({ ok: true, accepted: recipients, rejected: [] }, recipients)).toBe(true);
    expect(isCompleteEmailDelivery({ ok: true, accepted: [recipients[0]], rejected: [recipients[1]] }, recipients)).toBe(false);
    expect(isCompleteEmailDelivery({ ok: true, accepted: [recipients[0]], rejected: [] }, recipients)).toBe(false);
    expect(isCompleteEmailDelivery({ ok: true }, recipients)).toBe(false);
  });
});
