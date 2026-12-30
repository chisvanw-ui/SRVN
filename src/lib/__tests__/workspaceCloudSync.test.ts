import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildWorkspaceStoredRecord } from '../../domain/workspaceAccess';

const sdk = vi.hoisted(() => ({
  commit: vi.fn(), set: vi.fn(), setDoc: vi.fn(), getDoc: vi.fn(), onSnapshot: vi.fn(),
  runTransaction: vi.fn(), transactionGet: vi.fn(), transactionSet: vi.fn(),
  listeners: [] as Array<{ query: unknown; onData: (snapshot: unknown) => void; onError: (error: unknown) => void }>,
}));
vi.mock('../firebase', () => ({ db: {}, OperationType: { WRITE: 'write' }, handleFirestoreError: (error: unknown) => { throw error; } }));
vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, path: string) => ({ path }), doc: (_db: unknown, ...path: string[]) => ({ path: path.join('/') }),
  query: (collection: unknown, ...constraints: unknown[]) => ({ collection, constraints }),
  where: (...args: unknown[]) => args, limit: (count: number) => ['limit', count],
  serverTimestamp: () => 'SERVER_TIMESTAMP', writeBatch: () => ({ set: sdk.set, commit: sdk.commit }),
  setDoc: sdk.setDoc, getDoc: sdk.getDoc, deleteDoc: vi.fn(), runTransaction: sdk.runTransaction,
  onSnapshot: (...args: unknown[]) => {
    sdk.onSnapshot(...args);
    const offset = typeof args[1] === 'object' ? 2 : 1;
    sdk.listeners.push({ query: args[0], onData: args[offset] as (snapshot: unknown) => void, onError: args[offset + 1] as (error: unknown) => void });
    return vi.fn();
  },
}));
import { decodeWorkspaceEnvelope, flushWorkspaceDiffs, serializeWorkspaceItem, subscribeWorkspaceRecords, requiresCustomerCommand,
  requiresDocumentCommand, upsertSingleWorkspaceRecord, DOCUMENT_COMMAND_REQUIRED_MESSAGE,
  FILE_MIGRATION_REQUIRED_MESSAGE, hasLegacyInlineFileData,
  requiresChatAttachmentCommand, CHAT_ATTACHMENTS_IMMUTABLE_MESSAGE } from '../workspaceCloudSync';

const actor = { uid: 'admin', name: 'Admin', role: 'super_admin' as const, departmentId: 'sales' };
const customer = (id: string) => ({ kind: 'customer' as const, entityId: id, payload: JSON.stringify({ id, ownerId: 'admin', companyName: id }), deleted: false });
const rate = (id: string) => ({ kind: 'rate' as const, entityId: id, payload: JSON.stringify({ id, baseBuyRate: 100 }), deleted: false });
const version = {
  version: 1, uploadedAt: '2026-12-29T10:00:00.000Z', uploadedBy: 'Admin', fileSizeKb: 1,
  checksumSha256: 'a'.repeat(64), notes: 'Stored version', fileId: `fil_${'b'.repeat(64)}`,
  fileName: 'review.pdf', mimeType: 'application/pdf', sizeBytes: 1024,
};
const storedDocument = () => buildWorkspaceStoredRecord('document', 'doc-a', JSON.stringify({
  id: 'doc-a', name: 'Original', accessLevel: 'PUBLIC_TEAM', currentVersion: 1, versions: [version],
}), actor);
const attachmentReceipt = (id = 'attachment-a') => ({
  id, fileId: version.fileId, fileName: version.fileName, mimeType: version.mimeType, fileSizeKb: version.fileSizeKb,
  sizeBytes: version.sizeBytes, checksumSha256: version.checksumSha256, uploadedAt: version.uploadedAt,
  category: 'CONTRACT', accessLevel: 'PUBLIC_TEAM', uploadStatus: 'UPLOADED',
});
beforeEach(() => {
  vi.clearAllMocks(); sdk.listeners.length = 0;
  sdk.commit.mockResolvedValue(undefined);
  sdk.getDoc.mockResolvedValue({ exists: () => true, data: () => ({ schemaVersion: 2, migrationCompleted: true }) });
  sdk.transactionGet.mockResolvedValue({ exists: () => false });
  sdk.runTransaction.mockImplementation(async (_db, callback) => callback({ get: sdk.transactionGet, set: sdk.transactionSet }));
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

describe('private file receipts and authoritative document versions', () => {
  it('never serializes inline file bytes, even tiny strings, empty values or nested nonstring values', () => {
    const source = { id: 'message', localDataBase64: 'YQ==', attachments: [
      { id: 'one', localDataBase64: '', fileId: version.fileId, previewSnippet: 'Readable metadata' },
      { id: 'two', localDataBase64: { bytes: [1, 2] }, fileName: 'legacy.txt' },
    ], extra: { localDataBase64: null } };
    const encoded = serializeWorkspaceItem('chat_message', source);
    expect(encoded).not.toContain('localDataBase64'); expect(encoded).not.toContain('YQ==');
    expect(JSON.parse(encoded).attachments).toEqual([
      { id: 'one', fileId: version.fileId, previewSnippet: 'Readable metadata' }, { id: 'two', fileName: 'legacy.txt' },
    ]);
    expect(source.localDataBase64).toBe('YQ==');
    expect(serializeWorkspaceItem('document', { id: 'd', versions: [{ localDataBase64: 'YQ==' }] })).not.toContain('YQ==');
  });

  it('keeps delivery progress local by serializing failed and sending messages to the same canonical status', () => {
    const message = { id: 'message', text: 'Ready to retry', deliveryStatus: 'FAILED' };
    const expected = serializeWorkspaceItem('chat_message', { ...message, deliveryStatus: 'SENT' });
    expect(serializeWorkspaceItem('chat_message', message)).toBe(expected);
    expect(serializeWorkspaceItem('chat_message', { ...message, deliveryStatus: 'SENDING' })).toBe(expected);
    expect(message.deliveryStatus).toBe('FAILED');
  });

  it('does not send or acknowledge a legacy local document draft and returns an explicit upload action', async () => {
    const draft = { kind: 'document' as const, entityId: 'legacy-draft', deleted: false,
      payload: JSON.stringify({ id: 'legacy-draft', name: 'Unsaved draft', accessLevel: 'PUBLIC_TEAM', currentVersion: 1, versions: [] }) };
    const result = await flushWorkspaceDiffs([draft, rate('r')], actor);
    expect(result.failed).toEqual([{ key: 'document::legacy-draft', reason: 'COMMAND_REQUIRED', message: DOCUMENT_COMMAND_REQUIRED_MESSAGE }]);
    expect(result.acknowledged.map((entry) => entry.key)).toEqual(['rate::r']);
    expect(sdk.set).toHaveBeenCalledOnce();
    expect(sdk.set.mock.calls[0][0].path).toBe('workspace_records/rate__r');
  });

  it('blocks appending, modifying, removing or adding version fields in generic document writes', async () => {
    const previous = storedDocument();
    const { versions: _versions, ...withoutVersions } = previous.payload;
    const { currentVersion: _currentVersion, ...withoutCurrent } = previous.payload;
    const payloads = [
      { ...previous.payload, versions: [version, { ...version, version: 2 }] },
      { ...previous.payload, versions: [{ ...version, fileId: `fil_${'c'.repeat(64)}` }] },
      { ...previous.payload, versions: [] }, withoutVersions, withoutCurrent,
      { ...previous.payload, currentVersion: 2 },
    ];
    for (const payload of payloads) {
      const result = await flushWorkspaceDiffs([{ kind: 'document', entityId: 'doc-a', payload: JSON.stringify(payload), previous, deleted: false }], actor);
      expect(result.failed[0]).toMatchObject({ reason: 'COMMAND_REQUIRED' }); expect(result.acknowledged).toEqual([]);
    }
    const legacy = buildWorkspaceStoredRecord('document', 'doc-a', '{"id":"doc-a","accessLevel":"PUBLIC_TEAM"}', actor);
    expect(requiresDocumentCommand({ kind: 'document', entityId: 'doc-a', payload: JSON.stringify({ ...legacy.payload, currentVersion: 1 }), previous: legacy, deleted: false })).toBe(true);
    expect(requiresDocumentCommand({ kind: 'document', entityId: 'doc-a', payload: JSON.stringify({ ...legacy.payload, versions: [] }), previous: legacy, deleted: false })).toBe(true);
    expect(sdk.commit).not.toHaveBeenCalled();
  });

  it('permits scoped metadata edits without changing version receipts, regardless of map property order', async () => {
    const previous = storedDocument();
    const reorderedVersion = Object.fromEntries(Object.entries(version).reverse());
    const change = { kind: 'document' as const, entityId: 'doc-a', previous, deleted: false,
      payload: JSON.stringify({ ...previous.payload, name: 'Reviewed name', versions: [reorderedVersion] }) };
    expect(requiresDocumentCommand(change)).toBe(false);
    const result = await flushWorkspaceDiffs([change], actor);
    expect(result.written).toBe(1); expect(result.failed).toEqual([]);
    expect(result.acknowledged[0].storage.revision).toBe(2);
    expect(sdk.set.mock.calls[0][1].payload.versions).toEqual([version]);
  });

  it('closes the single-record create/version path while allowing metadata updates', async () => {
    const previous = storedDocument();
    await expect(upsertSingleWorkspaceRecord('document', 'doc-a', previous.payload, actor)).rejects.toThrow('COMMAND_REQUIRED');
    expect(sdk.transactionSet).not.toHaveBeenCalled();
    sdk.transactionGet.mockResolvedValue({ exists: () => true, data: () => previous });
    await expect(upsertSingleWorkspaceRecord('document', 'doc-a', { ...previous.payload, currentVersion: 2 }, actor)).rejects.toThrow('COMMAND_REQUIRED');
    expect(sdk.transactionSet).not.toHaveBeenCalled();
    await upsertSingleWorkspaceRecord('document', 'doc-a', { ...previous.payload, name: 'Reviewed' }, actor);
    expect(sdk.transactionSet).toHaveBeenCalledOnce();
    expect(sdk.transactionSet.mock.calls[0][1].payload).toEqual({ ...previous.payload, name: 'Reviewed' });
  });

  it('sanitizes a direct batch payload before acknowledging it instead of persisting old inline bytes', async () => {
    const payload = JSON.stringify({ id: 'chat-cleanup', channel: 'public', senderId: 'admin', deliveryStatus: 'FAILED',
      attachments: [{ id: 'attachment-a', fileId: version.fileId, localDataBase64: 'YQ==',
        fileName: version.fileName, mimeType: version.mimeType, fileSizeKb: version.fileSizeKb,
        sizeBytes: version.sizeBytes, checksumSha256: version.checksumSha256, uploadedAt: version.uploadedAt,
        category: 'CONTRACT', accessLevel: 'PUBLIC_TEAM', uploadStatus: 'UPLOADED' }] });
    const result = await flushWorkspaceDiffs([{ kind: 'chat_message', entityId: 'chat-cleanup', payload, deleted: false }], actor);
    expect(result.written).toBe(1);
    expect(sdk.set.mock.calls[0][1].payload.attachments[0]).not.toHaveProperty('localDataBase64');
    expect(result.acknowledged[0].payload).not.toContain('YQ==');
    expect(JSON.parse(result.acknowledged[0].payload).deliveryStatus).toBe('SENT');
  });

  it('refuses legacy record rewrites until the remote original has been backed up and migrated', async () => {
    const original = { id: 'legacy-file', channel: 'public', senderId: 'admin', text: 'Original',
      attachments: [{ id: 'old-attachment', localDataBase64: 'YQ==' }] };
    const previous = buildWorkspaceStoredRecord('chat_message', original.id, JSON.stringify(original), actor);
    const payload = serializeWorkspaceItem('chat_message', { ...original, text: 'Pending edit' });
    const result = await flushWorkspaceDiffs([
      { kind: 'chat_message', entityId: original.id, payload, previous, deleted: false }, rate('unrelated'),
    ], actor);
    expect(result.failed).toEqual([{ key: 'chat_message::legacy-file', reason: 'COMMAND_REQUIRED', message: FILE_MIGRATION_REQUIRED_MESSAGE }]);
    expect(result.acknowledged.map((item) => item.key)).toEqual(['rate::unrelated']);
    expect(previous.payload).toEqual(original);
    expect(JSON.stringify(result)).not.toContain('YQ==');
    const tombstone = await flushWorkspaceDiffs([{ kind: 'chat_message', entityId: original.id, payload, previous, deleted: true }], actor);
    expect(tombstone.failed[0].message).toBe(FILE_MIGRATION_REQUIRED_MESSAGE);
    expect(sdk.set).toHaveBeenCalledOnce();
  });

  it('guards nested legacy bytes and the single-record transaction path without mutating its baseline', async () => {
    expect(hasLegacyInlineFileData({ nested: [{ attachments: [{ localDataBase64: '' }] }] })).toBe(true);
    expect(hasLegacyInlineFileData({ nested: [{ attachments: [{ fileId: version.fileId }] }] })).toBe(false);
    const previous = storedDocument();
    previous.payload.versions = [{ ...version, localDataBase64: 'YQ==' }];
    sdk.transactionGet.mockResolvedValue({ exists: () => true, data: () => previous });
    await expect(upsertSingleWorkspaceRecord('document', 'doc-a', { ...previous.payload, name: 'Pending edit' }, actor)).rejects.toThrow('FILE_MIGRATION_REQUIRED');
    expect(sdk.transactionSet).not.toHaveBeenCalled();
    expect(JSON.stringify(previous.payload)).toContain('YQ==');
  });

  it('requires a command for every published attachment replacement, removal, addition or reordering', async () => {
    const attachments = [attachmentReceipt(), { ...attachmentReceipt('attachment-b'), fileId: `fil_${'c'.repeat(64)}` }];
    const previous = buildWorkspaceStoredRecord('chat_message', 'published', JSON.stringify({ id: 'published', senderId: actor.uid,
      channel: 'public', text: 'Original', attachments }), actor);
    const { attachments: _attachments, ...withoutAttachments } = previous.payload;
    for (const payload of [
      { ...previous.payload, attachments: [] }, withoutAttachments,
      { ...previous.payload, attachments: [...attachments].reverse() },
      { ...previous.payload, attachments: [{ ...attachments[0], fileId: `fil_${'d'.repeat(64)}` }, attachments[1]] },
      { ...previous.payload, attachments: [...attachments, attachmentReceipt('attachment-c')] },
      { ...previous.payload, deletedAt: '2026-12-29T11:00:00.000Z', attachments: [] },
    ]) {
      const result = await flushWorkspaceDiffs([{ kind: 'chat_message', entityId: 'published', previous,
        payload: JSON.stringify(payload), deleted: false }], actor);
      expect(result.failed).toEqual([{ key: 'chat_message::published', reason: 'COMMAND_REQUIRED', message: CHAT_ATTACHMENTS_IMMUTABLE_MESSAGE }]);
      expect(result.acknowledged).toEqual([]);
    }
    expect(sdk.commit).not.toHaveBeenCalled();
    const empty = buildWorkspaceStoredRecord('chat_message', 'empty', '{"id":"empty","senderId":"admin","channel":"public"}', actor);
    expect(requiresChatAttachmentCommand({ kind: 'chat_message', entityId: 'empty', previous: empty,
      payload: JSON.stringify({ ...empty.payload, attachments }), deleted: false })).toBe(true);
  });

  it('preserves attachment metadata across text/reaction edits and soft-delete, regardless of map key order', async () => {
    const original = { id: 'kept-files', senderId: actor.uid, channel: 'public', text: 'Original', attachments: [attachmentReceipt()] };
    const previous = buildWorkspaceStoredRecord('chat_message', original.id, JSON.stringify(original), actor);
    const payload = { ...original, text: '', deletedAt: '2026-12-29T11:00:00.000Z', readBy: [actor.uid], pinned: true,
      important: true, reactions: { reviewed: [actor.uid] }, attachments: [Object.fromEntries(Object.entries(attachmentReceipt()).reverse())] };
    const change = { kind: 'chat_message' as const, entityId: original.id, previous, payload: JSON.stringify(payload), deleted: false };
    expect(requiresChatAttachmentCommand(change)).toBe(false);
    const result = await flushWorkspaceDiffs([change], actor);
    expect(result.written).toBe(1); expect(result.failed).toEqual([]);
    expect(result.acknowledged[0].storage.payload.attachments).toEqual(original.attachments);
    sdk.transactionGet.mockResolvedValue({ exists: () => true, data: () => previous });
    await expect(upsertSingleWorkspaceRecord('chat_message', original.id, { ...original, attachments: [] }, actor)).rejects.toThrow('CHAT_ATTACHMENTS_IMMUTABLE');
    expect(sdk.transactionSet).not.toHaveBeenCalled();
    await upsertSingleWorkspaceRecord('chat_message', original.id, payload, actor);
    expect(sdk.transactionSet).toHaveBeenCalledOnce();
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
