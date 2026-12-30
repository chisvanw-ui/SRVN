import { auth } from './firebase';
import type { User as FirebaseUser } from 'firebase/auth';

/** Send credentials only to this application's API; refresh an expired ID token once. */
export async function authenticatedFetch(path: string, init: RequestInit = {}, expectedUser?: FirebaseUser): Promise<Response> {
  if (!path.startsWith('/api/') || /[\\\r\n]/.test(path)) {
    throw new Error('Authenticated requests must use a relative /api/ URL.');
  }
  init.signal?.throwIfAborted();
  await auth.authStateReady();
  const user = auth.currentUser;
  if (expectedUser && user !== expectedUser) throw new Error('AUTH_SESSION_CHANGED: Please sign in again.');
  const headers = new Headers(init.headers);
  const assertSameSession = () => {
    if (user && auth.currentUser !== user) throw new Error('AUTH_SESSION_CHANGED: Please sign in again.');
  };
  if (user) {
    const token = await user.getIdToken();
    assertSameSession();
    headers.set('Authorization', `Bearer ${token}`);
  }
  const legacyDevelopmentSession = import.meta.env.DEV && path.startsWith('/api/connect/') &&
    /^Bearer [^.\s]+\.[^.\s]+$/.test(headers.get('Authorization') || '');
  if ((!user && !legacyDevelopmentSession) || !headers.get('Authorization')?.startsWith('Bearer ')) {
    throw new Error('AUTH_REQUIRED: Vui lòng đăng nhập lại / Please sign in again.');
  }
  const request = { ...init, headers, credentials: 'same-origin' as const, cache: 'no-store' as const };
  init.signal?.throwIfAborted();
  assertSameSession();
  let response = await fetch(path, request);
  assertSameSession();
  // A rejected credential is checked before every protected handler. No network/5xx retry
  // is performed here, particularly for email or other requests with side effects.
  if (response.status === 401 && user && auth.currentUser === user) {
    init.signal?.throwIfAborted();
    const refreshedToken = await user.getIdToken(true);
    assertSameSession();
    headers.set('Authorization', `Bearer ${refreshedToken}`);
    response = await fetch(path, { ...request, headers });
    assertSameSession();
  }
  return response;
}

export interface EmailDeliveryReceipt {
  ok?: boolean;
  error?: string;
  messageId?: string;
  deliveryState?: string;
  accepted?: string[];
  rejected?: string[];
  duplicate?: boolean;
}

/** A partial SMTP receipt must retain its operation ID so retries cannot resend accepted mail. */
export function isCompleteEmailDelivery(receipt: EmailDeliveryReceipt, recipients: string[]): boolean {
  if (!receipt.ok || receipt.rejected?.length || !recipients.length) return false;
  const accepted = new Set((receipt.accepted || []).map((email) => email.trim().toLowerCase()));
  return recipients.every((email) => accepted.has(email.trim().toLowerCase()));
}

export interface DeliveryAttempt {
  fingerprint: string;
  key: string;
}

/** Keep the same key after an uncertain response; a changed message is a new operation. */
export function getDeliveryAttempt(payload: unknown, previous: DeliveryAttempt | null): DeliveryAttempt {
  const fingerprint = JSON.stringify(payload);
  if (previous?.fingerprint === fingerprint) return previous;
  return { fingerprint, key: crypto.randomUUID() };
}

const storedAttempts = new Map<string, DeliveryAttempt>();

/** Persist only a content digest and operation ID, never recipients, body or PDF bytes. */
export async function getStoredDeliveryAttempt(storageKey: string, payload: unknown): Promise<DeliveryAttempt> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(payload)));
  const fingerprint = Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, '0')).join('');
  const attemptStorageKey = `${storageKey}:${fingerprint}`;
  let previous = storedAttempts.get(attemptStorageKey);
  try {
    const raw = sessionStorage.getItem(attemptStorageKey);
    if (raw) {
      const parsed = JSON.parse(raw) as DeliveryAttempt;
      if (/^[a-f0-9]{64}$/.test(parsed.fingerprint) && /^[a-f0-9-]{36}$/i.test(parsed.key)) previous = parsed;
    }
  } catch { /* Keep the operation ID in memory when session storage is unavailable. */ }
  const attempt = previous?.fingerprint === fingerprint ? previous : { fingerprint, key: crypto.randomUUID() };
  storedAttempts.set(attemptStorageKey, attempt);
  try { sessionStorage.setItem(attemptStorageKey, JSON.stringify(attempt)); } catch { /* Memory fallback. */ }
  return attempt;
}

export function clearStoredDeliveryAttempt(storageKey: string, attempt: DeliveryAttempt): void {
  const attemptStorageKey = `${storageKey}:${attempt.fingerprint}`;
  storedAttempts.delete(attemptStorageKey);
  try { sessionStorage.removeItem(attemptStorageKey); } catch { /* Storage can be disabled. */ }
}
