export type InviteDeliveryState = 'SENDING' | 'SENT' | 'PENDING' | 'UNKNOWN' | 'FAILED';
export interface InviteDeliveryAttempt {
  key: string;
  state: InviteDeliveryState;
  lang?: 'vi' | 'en';
}

const memoryAttempts = new Map<string, InviteDeliveryAttempt>();
const states: InviteDeliveryState[] = ['SENDING', 'SENT', 'PENDING', 'UNKNOWN', 'FAILED'];

export function inviteDeliveryStorageKey(actorId: string, inviteId: string, code: string): string {
  return `sunrise_invite_delivery:${actorId}:${inviteId}:${code}`;
}

export function readInviteDeliveryAttempt(storageKey: string): InviteDeliveryAttempt | null {
  try {
    const raw = sessionStorage.getItem(storageKey);
    if (raw) {
      const value = JSON.parse(raw) as InviteDeliveryAttempt;
      if (/^[a-f0-9-]{36}$/i.test(value.key) && states.includes(value.state)) {
        memoryAttempts.set(storageKey, value);
        return value;
      }
    }
  } catch {
    // Memory fallback keeps retry identity when storage is unavailable in this tab.
  }
  return memoryAttempts.get(storageKey) || null;
}

export function saveInviteDeliveryAttempt(storageKey: string, attempt: InviteDeliveryAttempt): void {
  memoryAttempts.set(storageKey, attempt);
  try {
    sessionStorage.setItem(storageKey, JSON.stringify(attempt));
  } catch {
    // Do not lose the in-memory idempotency key after a storage quota or permission error.
  }
}

/** A fresh key is allowed only after a confirmed success and a new explicit send action. */
export function beginInviteDeliveryAttempt(storageKey: string, lang: 'vi' | 'en' = 'vi'): InviteDeliveryAttempt {
  const previous = readInviteDeliveryAttempt(storageKey);
  const attempt: InviteDeliveryAttempt = {
    key: previous && previous.state !== 'SENT' ? previous.key : globalThis.crypto.randomUUID(),
    state: 'SENDING',
    lang: previous && previous.state !== 'SENT' ? previous.lang || lang : lang,
  };
  saveInviteDeliveryAttempt(storageKey, attempt);
  return attempt;
}
