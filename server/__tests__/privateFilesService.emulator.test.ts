import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readdir, rm, unlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Firestore } from 'firebase-admin/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { ApiIdentity } from '../firebaseAuth.ts';
import { PrivateFilesService } from '../privateFilesService.ts';
import { DiskFileStore, sha256, type PrivateFileStore } from '../privateFileStore.ts';
import { buildWorkspaceStoredRecord, workspaceDocId } from '../../src/domain/workspaceAccess.ts';
import type { ChatAttachment, RoleId } from '../../src/domain/types.ts';

// These tests cannot reach the live project, credentials or application database.
const emulator = process.env.FIRESTORE_EMULATOR_HOST || '';
const localEmulator = /^(localhost|127\.0\.0\.1|\[::1\]):\d+$/.test(emulator);
const projectId = 'demo-srvn-private-files';
const people: Array<{ uid: string; role: RoleId; departmentId: string }> = [
  { uid: 'sale_a', role: 'sales_executive', departmentId: 'sales' },
  { uid: 'sale_b', role: 'sales_executive', departmentId: 'sales' },
  { uid: 'sale_c', role: 'sales_executive', departmentId: 'operations' },
  { uid: 'manager', role: 'sales_manager', departmentId: 'sales' },
  { uid: 'finance', role: 'finance_controller', departmentId: 'finance' },
  { uid: 'director', role: 'executive_director', departmentId: 'leadership' },
  { uid: 'admin', role: 'super_admin', departmentId: 'leadership' },
];
function actor(uid = 'sale_a'): ApiIdentity {
  return { ...people.find((item) => item.uid === uid)!, email: uid + '@example.test', displayName: uid, title: 'Staff',
    isAdmin: uid === 'admin', tokenExpiresAt: Date.now() + 3600_000 };
}
const bytes = Buffer.from('Original file bytes\nLô hàng Sunrise Việt Nam\n');
function documentMeta(accessLevel = 'PUBLIC_TEAM') {
  return { operationId: randomUUID(), fileName: 'Chứng từ.txt', mimeType: 'text/plain', notes: 'Original\nFirst version',
    document: { name: 'Chứng từ gốc', category: 'CONTRACT', linkedType: 'INTERNAL', linkedRef: '', accessLevel } };
}
function chatMeta(threadId = 'general', accessLevel = 'PUBLIC_TEAM') {
  return { operationId: randomUUID(), threadId, attachmentId: 'att-' + randomUUID(), fileName: 'Attachment.txt', mimeType: 'text/plain', category: 'CONTRACT', accessLevel };
}
let db: Firestore;
let service: PrivateFilesService;
let temporary: string;
let files: string;
const docRef = (kind: 'document' | 'chat_thread' | 'chat_message', id: string) => db.doc('workspace_records/' + workspaceDocId(kind, id));
async function thread(id = 'general', participants: string[] = [], type = 'CHANNEL', visibility = 'PUBLIC', departmentId = '') {
  const payload = { id, name: id, type, visibility, participantIds: participants, adminIds: [], createdBy: 'sale_a', departmentId, companyId: 'sunrise-vn' };
  await docRef('chat_thread', id).set(buildWorkspaceStoredRecord('chat_thread', id, JSON.stringify(payload), { uid: 'sale_a', name: 'A', role: 'sales_executive', departmentId: 'sales' }));
}
async function message(threadId: string, attachment: ChatAttachment, sender = 'sale_a') {
  const messageId = 'msg-' + randomUUID();
  const payload = { id: messageId, channel: threadId, senderId: sender, senderName: sender, text: '', attachments: [attachment] };
  await docRef('chat_message', messageId).set(buildWorkspaceStoredRecord('chat_message', messageId, JSON.stringify(payload), { uid: sender, name: sender, role: 'sales_executive', departmentId: 'sales' }));
  return { threadId, messageId, attachmentId: attachment.id };
}

/** Hold verified original bytes at the I/O boundary while real emulator records
 * change. The caller must not receive a result authorized only before that wait. */
async function duringRead<T>(run: (reader: PrivateFilesService) => Promise<T>, change: () => Promise<unknown>): Promise<PromiseSettledResult<T>> {
  const disk = new DiskFileStore(files);
  let signalStarted!: () => void;
  let release!: () => void;
  const started = new Promise<void>((resolve) => { signalStarted = resolve; });
  const resumed = new Promise<void>((resolve) => { release = resolve; });
  const delayed: PrivateFileStore = {
    put: (identity, data) => disk.put(identity, data),
    read: async (identity) => {
      const original = await disk.read(identity);
      signalStarted();
      await resumed;
      return original;
    },
  };
  const completed: Promise<PromiseSettledResult<T>> = run(new PrivateFilesService(() => db, delayed)).then(
    (value) => ({ status: 'fulfilled', value }),
    (reason) => ({ status: 'rejected', reason }),
  );
  try {
    await Promise.race([started, completed.then(() => { throw new Error('Download must reach the deferred byte read.'); })]);
    await change();
  } finally {
    release();
    await completed;
  }
  return completed;
}

describe.skipIf(!localEmulator)('Original files with Firestore transactions (loopback emulator only)', () => {
  beforeAll(async () => {
    db = new Firestore({ projectId, host: emulator, ssl: false });
    temporary = await mkdtemp(path.join(os.tmpdir(), 'srvn-files-emulator-'));
    files = path.join(temporary, 'files');
  });
  beforeEach(async () => {
    const reset = await fetch('http://' + emulator + '/emulator/v1/projects/' + projectId + '/databases/(default)/documents', { method: 'DELETE' });
    if (!reset.ok) throw new Error('Could not reset isolated file emulator project.');
    await rm(files, { recursive: true, force: true }); await mkdir(files);
    service = new PrivateFilesService(() => db, new DiskFileStore(files));
    const batch = db.batch();
    for (const person of people) batch.set(db.doc('users/' + person.uid), { ...person, displayName: person.uid, status: 'ACTIVE' });
    batch.set(db.doc('admins/admin'), { uid: 'admin' });
    batch.set(db.doc('settings/workspace_sync'), { schemaVersion: 2, migrationCompleted: true });
    await batch.commit(); await thread();
  });
  afterAll(async () => { if (db) await db.terminate(); if (temporary) await rm(temporary, { recursive: true, force: true }); });

  it('commits real SHA-256, metadata and audit only after bytes, and reloads original after restart', async () => {
    const saved = await service.uploadDocument(actor(), documentMeta(), bytes);
    expect(saved.file.checksumSha256).toBe(sha256(bytes));
    expect(saved.document.versions[0]).toMatchObject({ fileId: saved.file.fileId, sizeBytes: bytes.length, checksumSha256: sha256(bytes), version: 1 });
    const restarted = new PrivateFilesService(() => db, new DiskFileStore(files));
    expect((await restarted.downloadDocument(actor('sale_b'), saved.document.id, 1)).bytes).toEqual(bytes);
    const metadata = await db.collection('private_files').get();
    expect(metadata.size).toBe(1);
    expect(JSON.stringify(metadata.docs[0].data())).not.toContain(bytes.toString('base64'));
    expect((await db.collection('audit_logs').get()).size).toBe(1);
  });

  it('retries concurrent requests and lost responses without duplicate files, versions or audits', async () => {
    const input = documentMeta();
    const results = await Promise.all(Array.from({ length: 4 }, () => service.uploadDocument(actor(), input, bytes)));
    expect(new Set(results.map((item) => item.file.fileId)).size).toBe(1);
    const first = results[0];
    const nextMetadata = { operationId: randomUUID(), documentId: first.document.id, expectedRevision: 1,
      fileName: 'version2.txt', mimeType: 'text/plain', notes: 'Corrected' };
    const next = await service.uploadDocument(actor(), nextMetadata, Buffer.from('Second version'));
    expect((await service.uploadDocument(actor(), { ...nextMetadata, expectedRevision: 2 }, Buffer.from('Second version'))).file).toEqual(next.file);
    const retried = await service.uploadDocument(actor(), input, bytes);
    expect(retried.file).toEqual(first.file);
    expect(retried.document.currentVersion).toBe(2);
    expect((await db.collection('private_files').get()).size).toBe(2);
    expect((await db.collection('audit_logs').get()).size).toBe(2);
    expect((await service.downloadDocument(actor(), next.document.id, 1)).bytes).toEqual(bytes);
  });

  it('rejects stale parallel versions and reusing an operation ID with changed content or metadata', async () => {
    const input = documentMeta(); const created = await service.uploadDocument(actor(), input, bytes);
    await expect(service.uploadDocument(actor(), { ...input, notes: 'Different operation' }, bytes)).rejects.toMatchObject({ code: 'OPERATION_CONFLICT' });
    await expect(service.uploadDocument(actor(), input, Buffer.from('Changed content'))).rejects.toMatchObject({ code: 'OPERATION_CONFLICT' });
    const attempts = await Promise.allSettled([1, 2].map((value) => service.uploadDocument(actor(), {
      operationId: randomUUID(), documentId: created.document.id, expectedRevision: 1, fileName: 'v' + value + '.txt', mimeType: 'text/plain', notes: '',
    }, Buffer.from('Revision ' + value))));
    expect(attempts.filter((item) => item.status === 'fulfilled')).toHaveLength(1);
    const rejected = attempts.find((item) => item.status === 'rejected') as PromiseRejectedResult;
    expect(rejected.reason).toMatchObject({ status: 409, code: 'REVISION_CONFLICT' });
    expect((await docRef('document', created.document.id).get()).get('payload.currentVersion')).toBe(2);
    expect((await db.collection('private_files').get()).size).toBe(2);
  });

  it('rechecks current role, department, active membership and the verified admin marker', async () => {
    const saved = await service.uploadDocument(actor(), documentMeta('DEPARTMENT'), bytes);
    expect((await service.downloadDocument(actor('sale_b'), saved.document.id, 1)).bytes).toEqual(bytes);
    await expect(service.downloadDocument(actor('sale_c'), saved.document.id, 1)).rejects.toMatchObject({ code: 'DOCUMENT_FORBIDDEN' });
    expect((await service.downloadDocument(actor('director'), saved.document.id, 1)).bytes).toEqual(bytes);
    await db.doc('users/sale_b').update({ departmentId: 'operations' });
    await expect(service.downloadDocument(actor('sale_b'), saved.document.id, 1)).rejects.toMatchObject({ code: 'DOCUMENT_FORBIDDEN' });
    await db.doc('users/sale_a').update({ status: 'SUSPENDED' });
    await expect(service.downloadDocument(actor(), saved.document.id, 1)).rejects.toMatchObject({ code: 'MEMBERSHIP_INACTIVE' });
    await db.doc('admins/admin').delete();
    await expect(service.downloadDocument(actor('admin'), saved.document.id, 1)).rejects.toMatchObject({ code: 'ADMIN_UNVERIFIED' });
  });

  it.each([
    ['suspended membership', 'MEMBERSHIP_INACTIVE'],
    ['changed department', 'DOCUMENT_FORBIDDEN'],
    ['document tombstone', 'RECORD_NOT_READY'],
    ['changed file binding', 'FILE_FORBIDDEN'],
    ['invalid current version', 'DOCUMENT_HISTORY_INVALID'],
    ['duplicate version reference', 'DOCUMENT_HISTORY_INVALID'],
    ['changed file receipt', 'SOURCE_CHANGED'],
  ] as const)('withholds document bytes after %s during storage I/O', async (change, code) => {
    const saved = await service.uploadDocument(actor(), documentMeta('DEPARTMENT'), bytes);
    const result = await duringRead((reader) => reader.downloadDocument(actor('sale_b'), saved.document.id, 1), async () => {
      switch (change) {
        case 'suspended membership': return db.doc('users/sale_b').update({ status: 'SUSPENDED' });
        case 'changed department': return db.doc('users/sale_b').update({ departmentId: 'operations' });
        case 'document tombstone': return docRef('document', saved.document.id).update({ deleted: true });
        case 'changed file binding': return db.doc('private_files/' + saved.file.fileId).update({ 'binding.documentId': 'another-document' });
        case 'invalid current version': return docRef('document', saved.document.id).update({ 'payload.currentVersion': 0 });
        case 'duplicate version reference': return docRef('document', saved.document.id).update({ 'payload.versions': [saved.document.versions[0], saved.document.versions[0]] });
        case 'changed file receipt': return db.doc('private_files/' + saved.file.fileId).update({ fileName: 'Changed-after-read.txt' });
      }
    });
    expect(result).toMatchObject({ status: 'rejected', reason: { code } });
  });

  it('keeps an authorized historical version downloadable when a newer version is appended during storage I/O', async () => {
    const saved = await service.uploadDocument(actor(), documentMeta(), bytes);
    const result = await duringRead((reader) => reader.downloadDocument(actor('sale_b'), saved.document.id, 1), () => service.uploadDocument(actor(), {
      operationId: randomUUID(), documentId: saved.document.id, expectedRevision: 1, fileName: 'new-version.txt', mimeType: 'text/plain',
    }, Buffer.from('New document version')));
    expect(result).toEqual({ status: 'fulfilled', value: { file: saved.file, bytes } });
    expect((await docRef('document', saved.document.id).get()).get('payload.currentVersion')).toBe(2);
  });

  it('enforces finance/confidential classification even if attachment metadata claims PUBLIC_TEAM', async () => {
    const finance = await service.uploadChat(actor('finance'), chatMeta('general', 'FINANCE_ONLY'), bytes);
    const source = await message('general', { ...finance.attachment, accessLevel: 'PUBLIC_TEAM' }, 'finance');
    await expect(service.downloadChat(actor(), source)).rejects.toMatchObject({ code: 'FILE_FORBIDDEN' });
    expect((await service.downloadChat(actor('director'), source)).bytes).toEqual(bytes);
    await expect(service.uploadChat(actor(), chatMeta('general', 'CONFIDENTIAL'), bytes)).rejects.toMatchObject({ code: 'FILE_WRITE_FORBIDDEN' });
    const confidential = await service.uploadDocument(actor('manager'), documentMeta('CONFIDENTIAL'), bytes);
    await expect(service.downloadDocument(actor(), confidential.document.id, 1)).rejects.toMatchObject({ code: 'DOCUMENT_FORBIDDEN' });
    expect((await service.downloadDocument(actor('finance'), confidential.document.id, 1)).bytes).toEqual(bytes);
  });

  it('preserves DM privacy, requires the actual message and rejects another sender using the file ID', async () => {
    const threadId = 'dm:sale_a:sale_b'; await thread(threadId, ['sale_a', 'sale_b'], 'DM', 'PRIVATE');
    const uploaded = await service.uploadChat(actor(), chatMeta(threadId), bytes);
    const source = await message(threadId, uploaded.attachment);
    expect((await new PrivateFilesService(() => db, new DiskFileStore(files)).downloadChat(actor('sale_b'), source)).bytes).toEqual(bytes);
    await expect(service.downloadChat(actor('admin'), source)).rejects.toMatchObject({ code: 'THREAD_FORBIDDEN' });
    const forged = await message(threadId, uploaded.attachment, 'sale_b');
    await expect(service.downloadChat(actor('sale_b'), forged)).rejects.toMatchObject({ code: 'FILE_FORBIDDEN' });
    await docRef('chat_message', source.messageId).update({ 'payload.deletedAt': new Date().toISOString() });
    await expect(service.downloadChat(actor('sale_b'), source)).rejects.toMatchObject({ code: 'FILE_FORBIDDEN' });
  });

  it.each([
    ['thread membership removed', 'THREAD_FORBIDDEN'],
    ['thread tombstone', 'RECORD_NOT_READY'],
    ['message tombstone', 'RECORD_NOT_READY'],
    ['message soft deletion', 'FILE_FORBIDDEN'],
  ] as const)('withholds chat bytes after %s during storage I/O', async (change, code) => {
    const threadId = 'dm:sale_a:sale_b'; await thread(threadId, ['sale_a', 'sale_b'], 'DM', 'PRIVATE');
    const uploaded = await service.uploadChat(actor(), chatMeta(threadId), bytes);
    const source = await message(threadId, uploaded.attachment);
    const result = await duringRead((reader) => reader.downloadChat(actor('sale_b'), source), async () => {
      switch (change) {
        case 'thread membership removed': return docRef('chat_thread', threadId).update({ readerIds: ['sale_a', 'sale_c'], 'payload.participantIds': ['sale_a', 'sale_c'] });
        case 'thread tombstone': return docRef('chat_thread', threadId).update({ deleted: true });
        case 'message tombstone': return docRef('chat_message', source.messageId).update({ deleted: true });
        case 'message soft deletion': return docRef('chat_message', source.messageId).update({ 'payload.deletedAt': new Date().toISOString() });
      }
    });
    expect(result).toMatchObject({ status: 'rejected', reason: { code } });
  });

  it('does not return previously read bytes when the message changes to another valid file receipt', async () => {
    const metadata = chatMeta();
    const uploaded = await service.uploadChat(actor(), metadata, bytes);
    const replacementBytes = Buffer.from('Replacement original');
    const replacement = await service.uploadChat(actor(), { ...metadata, operationId: randomUUID() }, replacementBytes);
    const source = await message('general', uploaded.attachment);
    const result = await duringRead((reader) => reader.downloadChat(actor('sale_b'), source), () => docRef('chat_message', source.messageId).update({
      'payload.attachments': [replacement.attachment],
    }));
    expect(result).toMatchObject({ status: 'rejected', reason: { code: 'SOURCE_CHANGED' } });
    expect((await service.downloadChat(actor('sale_b'), source)).bytes).toEqual(replacementBytes);
  });

  it('copies a private chat file to the Vault only after explicit sharing confirmation', async () => {
    const threadId = 'dm:sale_a:sale_b'; await thread(threadId, ['sale_a', 'sale_b'], 'DM', 'PRIVATE');
    const uploaded = await service.uploadChat(actor(), chatMeta(threadId), bytes);
    const source = await message(threadId, uploaded.attachment);
    const input = { ...documentMeta(), ...source };
    await expect(service.copyToVault(actor('sale_b'), input)).rejects.toMatchObject({ code: 'SHARE_CONFIRMATION_REQUIRED' });
    await expect(service.copyToVault(actor('admin'), { ...input, confirmShare: true })).rejects.toMatchObject({ code: 'THREAD_FORBIDDEN' });
    const copied = await service.copyToVault(actor('sale_b'), { ...input, confirmShare: true });
    expect(copied.file.fileId).not.toBe(uploaded.file.fileId);
    expect((await service.downloadDocument(actor('sale_c'), copied.document.id, 1)).bytes).toEqual(bytes);
    expect((await db.doc('private_files/' + copied.file.fileId).get()).get('source')).toEqual(source);
    expect((await service.copyToVault(actor('sale_b'), { ...input, confirmShare: true })).file).toEqual(copied.file);
  });

  it('refuses forged document pointers and reports missing/corrupt disk files without a false download', async () => {
    const doc = await service.uploadDocument(actor(), documentMeta(), bytes);
    const chat = await service.uploadChat(actor(), chatMeta(), bytes);
    const row = (await docRef('document', doc.document.id).get()).data()!;
    const forged = { ...row.payload.versions[0], ...chat.file };
    await docRef('document', doc.document.id).update({ 'payload.versions': [forged] });
    await expect(service.downloadDocument(actor(), doc.document.id, 1)).rejects.toMatchObject({ code: 'FILE_FORBIDDEN' });
    await docRef('document', doc.document.id).update({ 'payload.versions': row.payload.versions });
    const filename = path.join(files, doc.file.fileId + '.blob');
    const corrupted = Buffer.from(bytes); corrupted[0] = 88;
    await writeFile(filename, corrupted);
    await expect(service.downloadDocument(actor(), doc.document.id, 1)).rejects.toMatchObject({ code: 'FILE_INTEGRITY_ERROR' });
    await unlink(filename);
    await expect(service.downloadDocument(actor(), doc.document.id, 1)).rejects.toMatchObject({ code: 'ORIGINAL_FILE_MISSING' });
  });

  it('keeps legacy metadata readable but requires a real upload for a downloadable version', async () => {
    const legacy = { id: 'legacy-doc', name: 'Old metadata', category: 'CONTRACT', linkedType: 'INTERNAL', linkedRef: '', accessLevel: 'PUBLIC_TEAM',
      mimeType: 'text/plain', currentVersion: 1, createdAt: '2025-01-01', versions: [{ version: 1, uploadedAt: '2025-01-01', uploadedBy: 'A', fileSizeKb: 12, checksumSha256: 'old...fake', notes: '' }] };
    await docRef('document', legacy.id).set(buildWorkspaceStoredRecord('document', legacy.id, JSON.stringify(legacy), { uid: 'sale_a', name: 'A', role: 'sales_executive', departmentId: 'sales' }));
    await expect(service.downloadDocument(actor(), legacy.id, 1)).rejects.toMatchObject({ code: 'ORIGINAL_UNAVAILABLE' });
    const added = await service.uploadDocument(actor(), { operationId: randomUUID(), documentId: legacy.id, expectedRevision: 1, fileName: 'restored.txt', mimeType: 'text/plain' }, bytes);
    expect(added.document.versions[0].checksumSha256).toBe('old...fake');
    expect((await service.downloadDocument(actor(), legacy.id, 2)).bytes).toEqual(bytes);
  });

  it('recovers an exact legacy chat original, preserves other inline originals and retries without duplicates', async () => {
    const threadId = 'dm:sale_a:sale_b'; await thread(threadId, ['sale_a', 'sale_b'], 'DM', 'PRIVATE');
    const legacy: ChatAttachment = { id: 'legacy-attachment', fileName: 'legacy.txt', mimeType: 'text/plain', category: 'CONTRACT',
      accessLevel: 'PUBLIC_TEAM', fileSizeKb: Math.ceil(bytes.length / 1024), uploadStatus: 'UPLOADED', localDataBase64: bytes.toString('base64') };
    const source = await message(threadId, legacy);
    await docRef('chat_message', source.messageId).update({ 'payload.attachments': [legacy, { ...legacy, id: 'second-original' }] });
    await expect(service.importLegacyChat(actor('admin'), source)).rejects.toMatchObject({ code: 'THREAD_FORBIDDEN' });
    const results = await Promise.all([service.importLegacyChat(actor(), source), service.importLegacyChat(actor('sale_b'), source)]);
    expect(results[0].file).toEqual(results[1].file);
    const uploaded = (await db.doc('private_files/' + results[0].file.fileId).get()).data()!;
    expect(uploaded.uploadedBy).toBe('sale_a');
    expect((await service.downloadChat(actor('sale_b'), source)).bytes).toEqual(bytes);
    const attachments = (await docRef('chat_message', source.messageId).get()).get('payload.attachments') as ChatAttachment[];
    expect(attachments[0].localDataBase64).toBeUndefined();
    expect(attachments[0].fileId).toBe(results[0].file.fileId);
    expect(attachments[1].localDataBase64).toBe(bytes.toString('base64'));
    expect((await service.importLegacyChat(actor(), source)).file).toEqual(results[0].file);
    expect((await db.collection('private_files').get()).size).toBe(1);
    expect((await db.collection('audit_logs').get()).size).toBe(1);
  });

  it('does not discard legacy originals when disk writes fail and never reconstructs previews', async () => {
    const legacy: ChatAttachment = { id: 'legacy-attachment', fileName: 'legacy.txt', mimeType: 'text/plain', category: 'CONTRACT',
      accessLevel: 'PUBLIC_TEAM', fileSizeKb: 1, uploadStatus: 'UPLOADED', localDataBase64: bytes.toString('base64') };
    const source = await message('general', legacy);
    const unavailable = new PrivateFilesService(() => db, new DiskFileStore(''));
    await expect(unavailable.importLegacyChat(actor(), source)).rejects.toMatchObject({ code: 'FILE_STORAGE_UNAVAILABLE' });
    expect((await docRef('chat_message', source.messageId).get()).get('payload.attachments')[0].localDataBase64).toBe(bytes.toString('base64'));
    expect((await db.collection('private_files').get()).empty).toBe(true);
    const { localDataBase64: _bytes, ...metadataOnly } = legacy;
    await docRef('chat_message', source.messageId).update({ 'payload.attachments': [{ ...metadataOnly, previewSnippet: 'Only a summary' }] });
    await expect(service.importLegacyChat(actor(), source)).rejects.toMatchObject({ code: 'ORIGINAL_UNAVAILABLE' });
    expect((await readdir(files)).length).toBe(0);
  });

  it('preserves both legacy originals when attachment IDs are ambiguous', async () => {
    const first: ChatAttachment = { id: 'duplicate', fileName: 'first.txt', mimeType: 'text/plain', category: 'CONTRACT',
      accessLevel: 'PUBLIC_TEAM', fileSizeKb: 1, uploadStatus: 'UPLOADED', localDataBase64: bytes.toString('base64') };
    const second = { ...first, fileName: 'second.txt', localDataBase64: Buffer.from('Different original').toString('base64') };
    const source = await message('general', first);
    await docRef('chat_message', source.messageId).update({ 'payload.attachments': [first, second] });
    await expect(service.importLegacyChat(actor(), source)).rejects.toMatchObject({ code: 'ATTACHMENT_REFERENCE_AMBIGUOUS' });
    await expect(service.downloadChat(actor(), source)).rejects.toMatchObject({ code: 'ATTACHMENT_REFERENCE_AMBIGUOUS' });
    expect((await docRef('chat_message', source.messageId).get()).get('payload.attachments')).toEqual([first, second]);
    expect((await readdir(files)).length).toBe(0);
    expect((await db.collection('private_files').get()).empty).toBe(true);
  });

  it('rechecks membership after disk flush and leaves no receipt on failed authorization or disk failure', async () => {
    class SuspendAfterWrite extends DiskFileStore {
      override async put(identity: Parameters<DiskFileStore['put']>[0], data: Buffer) {
        await super.put(identity, data);
        await db.doc('users/sale_a').update({ status: 'SUSPENDED' });
      }
    }
    const duringLogout = new PrivateFilesService(() => db, new SuspendAfterWrite(files));
    await expect(duringLogout.uploadDocument(actor(), documentMeta(), bytes)).rejects.toMatchObject({ code: 'MEMBERSHIP_INACTIVE' });
    expect((await db.collection('private_files').get()).empty).toBe(true);
    expect((await db.collection('audit_logs').get()).empty).toBe(true);
    expect((await readdir(files)).filter((name) => name.endsWith('.blob'))).toHaveLength(1); // Private orphan, no false receipt.
    await db.doc('users/sale_a').update({ status: 'ACTIVE' });
    const fullDisk = new PrivateFilesService(() => db, new DiskFileStore(files, { reserveBytes: Math.floor(Number.MAX_SAFE_INTEGER / 2) }));
    await expect(fullDisk.uploadDocument(actor(), documentMeta(), bytes)).rejects.toMatchObject({ code: 'FILE_STORAGE_FULL' });
    expect((await db.collection('private_files').get()).empty).toBe(true);
  });
});
