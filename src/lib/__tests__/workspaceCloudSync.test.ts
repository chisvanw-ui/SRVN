import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildWorkspaceStoredRecord } from '../../domain/workspaceAccess';

const sdk = vi.hoisted(() => ({
  commit: vi.fn(), set: vi.fn(), setDoc: vi.fn(), getDoc: vi.fn(), onSnapshot: vi.fn(),
  listeners: [] as Array<{ query: unknown; onData: (snapshot: unknown) => void; onError: (error: unknown) => void }>,
}));
vi.mock('../firebase', () => ({ db: {}, OperationType: { WRITE: 'write' }, handleFirestoreError: (error: unknown) => { throw error; } }));
vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, path: string) => ({ path }), doc: (_db: unknown, ...path: string[]) => ({ path: path.join('/') }),
  query: (collection: unknown, ...constraints: unknown[]) => ({ collection, constraints }),
  where: (...args: unknown[]) => args, limit: (count: number) => ['limit', count],
  serverTimestamp: () => 'SERVER_TIMESTAMP', writeBatch: () => ({ set: sdk.set, commit: sdk.commit }),
  setDoc: sdk.setDoc, getDoc: sdk.getDoc, deleteDoc: vi.fn(), runTransaction: vi.fn(),
  onSnapshot: (...args: unknown[]) => {
    sdk.onSnapshot(...args);
    const offset = typeof args[1] === 'object' ? 2 : 1;
    sdk.listeners.push({ query: args[0], onData: args[offset] as (snapshot: unknown) => void, onError: args[offset + 1] as (error: unknown) => void });
    return vi.fn();
  },
}));
import { decodeWorkspaceEnvelope, flushWorkspaceDiffs, serializeWorkspaceItem, subscribeWorkspaceRecords, requiresCustomerCommand } from '../workspaceCloudSync';

const actor = { uid: 'admin', name: 'Admin', role: 'super_admin' as const, departmentId: 'sales' };
const customer = (id: string) => ({ kind: 'customer' as const, entityId: id, payload: JSON.stringify({ id, ownerId: 'admin', companyName: id }), deleted: false });
const rate = (id: string) => ({ kind: 'rate' as const, entityId: id, payload: JSON.stringify({ id, baseBuyRate: 100 }), deleted: false });
beforeEach(() => {
  vi.clearAllMocks(); sdk.listeners.length = 0;
  sdk.commit.mockResolvedValue(undefined);
  sdk.getDoc.mockResolvedValue({ exists: () => true, data: () => ({ schemaVersion: 2, migrationCompleted: true }) });
});
describe('workspace writes acknowledge only complete successful batches', () => {
  it('keeps a failed batch unacknowledged and never falls back to partial individual writes', async () => {
    sdk.commit.mockRejectedValue({ code: 'unavailable' });
    const result = await flushWorkspaceDiffs([rate('a'), rate('b')], actor);
    expect(result.written).toBe(0); expect(result.acknowledged).toEqual([]);
    expect(result.failed.map((row) => row.reason)).toEqual(['NETWORK', 'NETWORK']);
    expect(sdk.setDoc).not.toHaveBeenCalled();
  });
  it('emits revisioned map payloads and limits each batch to five operations', async () => {
    const result = await flushWorkspaceDiffs(Array.from({ length: 12 }, (_, i) => rate(`c${i}`)), actor);
    expect(sdk.commit).toHaveBeenCalledTimes(3); expect(result.acknowledged).toHaveLength(12);
    const data = sdk.set.mock.calls[0][1];
    expect(data.payload).toEqual({ id: 'c0', baseBuyRate: 100 });
    expect(data.schemaVersion).toBe(2); expect(data.revision).toBe(1);
  });
  it('returns validation/role failures without acknowledging or submitting them', async () => {
    const result = await flushWorkspaceDiffs([
      { kind: 'rate', entityId: 'r', payload: '{"id":"r"}', deleted: false },
      { kind: 'quotation', entityId: 'c', payload: '{"id":"c"}', deleted: false },
    ], { ...actor, role: 'sales_executive' });
    expect(result.failed.map((row) => row.reason)).toEqual(['FORBIDDEN', 'INVALID']);
    expect(sdk.commit).not.toHaveBeenCalled();
  });
  it('round-trips shipment overhead and the signed quotation discount without rewriting historical defaults', async () => {
    const shipment = {
      id: 'from-quote', salesOwnerId: 'admin', profitApproved: false, commissionRate: 0.1, overheadUsd: 50,
      costLines: [{ id: 'discount', currency: 'USD', quotedBuy: 0, actualBuy: 0, quotedSell: -100, actualSell: -100 }],
    };
    const payload = serializeWorkspaceItem('shipment', shipment);
    const result = await flushWorkspaceDiffs([{ kind: 'shipment', entityId: shipment.id, payload, deleted: false }], actor);
    expect(result.written).toBe(1);
    const stored = sdk.set.mock.calls[0][1];
    expect(stored.payload).toEqual(shipment);
    const decoded = decodeWorkspaceEnvelope('shipment__from-quote', stored);
    expect(JSON.parse(decoded!.payload)).toEqual(shipment);

    const { overheadUsd: _overhead, ...legacy } = shipment;
    const legacyStored = buildWorkspaceStoredRecord('shipment', legacy.id, serializeWorkspaceItem('shipment', legacy), actor);
    expect(legacyStored.payload).not.toHaveProperty('overheadUsd');
    expect(JSON.parse(decodeWorkspaceEnvelope('shipment__from-quote', { ...legacyStored })!.payload)).not.toHaveProperty('overheadUsd');
  });
  it('keeps forbidden customer commands out of otherwise valid batches', async () => {
    const result = await flushWorkspaceDiffs([customer('a'), rate('r')], actor);
    expect(result.failed).toEqual([{ key: 'customer::a', reason: 'FORBIDDEN' }]);
    expect(result.acknowledged.map((row) => row.key)).toEqual(['rate::r']);
    expect(sdk.set).toHaveBeenCalledOnce();
  });
  it('permits regular CRM edits but blocks every generic identity/owner/deletion path', async () => {
    const source = { id: 'a', ownerId: 'admin', ownerName: 'Admin', taxCode: '0123456789', country: 'VN', stage: 'NEW' };
    const previous = buildWorkspaceStoredRecord('customer', 'a', JSON.stringify(source), actor);
    const edit = { ...customer('a'), previous, payload: JSON.stringify({ ...source, stage: 'QUALIFIED' }) };
    expect(requiresCustomerCommand(edit)).toBe(false);
    const result = await flushWorkspaceDiffs([edit], actor);
    expect(result.written).toBe(1); expect(result.acknowledged[0].storage.revision).toBe(2);
    for (const field of ['ownerId', 'ownerName', 'taxCode', 'country']) {
      expect(requiresCustomerCommand({ ...edit, payload: JSON.stringify({ ...source, [field]: 'changed' }) })).toBe(true);
    }
    expect(requiresCustomerCommand({ ...edit, deleted: true })).toBe(true);
    expect(requiresCustomerCommand({ ...edit, previous: { ...previous, deleted: true } })).toBe(true);
  });
});

const snapshot = (rows: Array<{ id: string; data: () => unknown }>, pending = false) => ({
  metadata: { hasPendingWrites: pending, fromCache: false }, forEach: (callback: (row: unknown) => void) => rows.forEach(callback),
  // Regression: acknowledgement metadata may contain no added changes after a skipped local-pending snapshot.
  docChanges: () => [],
});
describe('scoped subscriptions', () => {
  it('blocks subscriptions before a reviewed migration readiness marker and never emits empty cloud data', async () => {
    sdk.getDoc.mockResolvedValue({ exists: () => false });
    const status = vi.fn(); const data = vi.fn(); const stop = subscribeWorkspaceRecords(data, status, actor);
    await vi.waitFor(() => expect(status).toHaveBeenCalledWith('MIGRATION_REQUIRED'));
    expect(sdk.onSnapshot).not.toHaveBeenCalled(); expect(data).not.toHaveBeenCalled(); stop();
  });
  it('rebuilds full accepted snapshots after an initial snapshot with local pending writes', async () => {
    const onData = vi.fn(); const stop = subscribeWorkspaceRecords(onData, undefined, { ...actor, uid: 'sales', role: 'sales_executive' });
    await vi.waitFor(() => expect(sdk.listeners.length).toBeGreaterThan(0));
    const row = (id: string) => ({ id: `rate__${id}`, data: () => buildWorkspaceStoredRecord('rate', id, JSON.stringify({ id, baseBuyRate: 100 }), actor) });
    sdk.listeners[0].onData(snapshot([row('r1'), row('r2')], true));
    for (const listener of sdk.listeners.slice(1)) listener.onData(snapshot([]));
    expect(onData).not.toHaveBeenCalled();
    sdk.listeners[0].onData(snapshot([row('r1'), row('r2')]));
    expect(onData.mock.calls.at(-1)?.[0]).toHaveLength(2); stop();
  });
  it('reports a listener rejection and never emits another partial authorized projection', async () => {
    const status = vi.fn(); const data = vi.fn(); const stop = subscribeWorkspaceRecords(data, status, actor);
    await vi.waitFor(() => expect(sdk.listeners.length).toBeGreaterThan(0));
    sdk.listeners[0].onError({ code: 'permission-denied' });
    for (const listener of sdk.listeners) listener.onData(snapshot([]));
    expect(status).toHaveBeenCalledWith('ERROR'); expect(data).not.toHaveBeenCalled(); stop();
  });
});
