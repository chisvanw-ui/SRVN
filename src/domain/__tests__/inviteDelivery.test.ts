import { afterEach, describe, expect, it, vi } from 'vitest';
import { beginInviteDeliveryAttempt, readInviteDeliveryAttempt, saveInviteDeliveryAttempt } from '../../lib/inviteDelivery';

afterEach(() => vi.unstubAllGlobals());

describe('invitation email retry identity', () => {
  it('keeps the same key after lost responses, pending delivery, and failures', () => {
    const storageKey = `test:${crypto.randomUUID()}`;
    const first = beginInviteDeliveryAttempt(storageKey);
    for (const state of ['UNKNOWN', 'PENDING', 'FAILED', 'SENDING'] as const) {
      saveInviteDeliveryAttempt(storageKey, { ...first, state });
      expect(beginInviteDeliveryAttempt(storageKey).key).toBe(first.key);
    }
  });

  it('creates a new key only for an explicit resend after confirmed success', () => {
    const storageKey = `test:${crypto.randomUUID()}`;
    const first = beginInviteDeliveryAttempt(storageKey);
    saveInviteDeliveryAttempt(storageKey, { ...first, state: 'SENT' });
    const second = beginInviteDeliveryAttempt(storageKey);
    expect(second.key).not.toBe(first.key);
  });

  it('preserves the original email language on retry even when the UI language changed', () => {
    const storageKey = `test:${crypto.randomUUID()}`;
    const first = beginInviteDeliveryAttempt(storageKey, 'vi');
    saveInviteDeliveryAttempt(storageKey, { ...first, state: 'UNKNOWN' });
    expect(beginInviteDeliveryAttempt(storageKey, 'en').lang).toBe('vi');
  });

  it('restores an uncertain attempt after a component reload and tolerates blocked storage', () => {
    const saved = { key: crypto.randomUUID(), state: 'UNKNOWN' as const };
    vi.stubGlobal('sessionStorage', { getItem: () => JSON.stringify(saved), setItem: vi.fn() });
    expect(readInviteDeliveryAttempt('restored')).toEqual(saved);
    expect(beginInviteDeliveryAttempt('restored').key).toBe(saved.key);
    vi.stubGlobal('sessionStorage', { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } });
    expect(beginInviteDeliveryAttempt('restored').key).toBe(saved.key);
  });
});
