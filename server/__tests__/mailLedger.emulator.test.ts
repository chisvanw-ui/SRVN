import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { FirestoreDeliveryLedger } from '../mailService.ts';
import { getServerDb } from '../firebaseAdmin.ts';

// The suite cannot target a live database. It is skipped without an explicitly
// running loopback emulator and uses a separate demo project from Rules tests.
const localEmulator = /^(localhost|127\.0\.0\.1|\[::1\]):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || '');
const ownerId = `ledger-test-${crypto.randomUUID()}`;
const receipt = { messageId: 'emulator-only-message', accepted: ['test@example.com'], rejected: [] };

describe.skipIf(!localEmulator)('Firestore SMTP ledger transactions (emulator only)', () => {
  beforeAll(() => {
    vi.stubEnv('FIREBASE_PROJECT_ID', 'demo-srvn-ledger');
    vi.stubEnv('FIRESTORE_DATABASE_ID', '(default)');
  });

  afterAll(async () => {
    const db = getServerDb();
    const records = await db.collection('email_deliveries').where('ownerId', '==', ownerId).get();
    const batch = db.batch();
    records.docs.forEach((doc) => batch.delete(doc.ref));
    await batch.commit();
    await db.terminate();
    vi.unstubAllEnvs();
  });

  it('allows only one of 15 simultaneous reservations and replays SENT from a new adapter', async () => {
    const ledger = new FirestoreDeliveryLedger();
    const key = crypto.randomUUID();
    const outcomes = await Promise.allSettled(Array.from({ length: 15 }, () => ledger.reserve(ownerId, key, 'same-fingerprint', 'WORKSPACE')));
    expect(outcomes.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    for (const result of outcomes) if (result.status === 'rejected') expect(result.reason).toMatchObject({ code: 'DELIVERY_PENDING' });
    await ledger.finish(ownerId, key, 'SENT', receipt);
    const restarted = new FirestoreDeliveryLedger();
    expect(await restarted.reserve(ownerId, key, 'same-fingerprint', 'WORKSPACE')).toEqual(receipt);
    await expect(restarted.reserve(ownerId, key, 'changed-fingerprint', 'WORKSPACE')).rejects.toMatchObject({ code: 'KEY_CONFLICT' });
  }, 30_000);

  it('preserves UNKNOWN across adapters and isolates another user’s status lookup', async () => {
    const ledger = new FirestoreDeliveryLedger();
    const key = crypto.randomUUID();
    await ledger.reserve(ownerId, key, 'fingerprint', 'INVITE');
    await ledger.finish(ownerId, key, 'UNKNOWN');
    const restarted = new FirestoreDeliveryLedger();
    await expect(restarted.reserve(ownerId, key, 'fingerprint', 'INVITE')).rejects.toMatchObject({ code: 'DELIVERY_UNKNOWN' });
    expect(await restarted.get('another-owner', key)).toBeNull();
    expect((await restarted.get(ownerId, key))?.status).toBe('UNKNOWN');
  }, 15_000);
});
