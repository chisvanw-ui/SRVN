import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertSucceeds, assertFails, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, doc, getDoc, getDocs, query, where, setDoc, deleteDoc, writeBatch, runTransaction, serverTimestamp, Timestamp } from 'firebase/firestore';
import { buildWorkspaceStoredRecord, workspaceDocId, type WorkspaceStoredRecord } from '../src/domain/workspaceAccess';
import { buildShipmentFromQuotation } from '../src/domain/logisticsEngine';
import { buildInvoiceFromShipment } from '../src/domain/financeLedger';
import { createInitialSeedState } from '../src/domain/seedData';
import type { RoleId } from '../src/domain/types';

const run = process.env.FIRESTORE_EMULATOR_HOST ? describe : describe.skip;
run('Firestore v2 emulator: actual authorization and query contracts', () => {
  let env: RulesTestEnvironment;
  const accounts: Array<[string, RoleId, string?]> = [
    ['admin', 'super_admin'], ['director', 'executive_director'], ['manager-a', 'sales_manager'],
    ['manager-b', 'sales_manager'], ['sales-a', 'sales_executive', 'manager-a'],
    ['sales-a2', 'sales_executive', 'manager-a'], ['sales-b', 'sales_executive', 'manager-b'],
    ['pricing', 'pricing_ops'], ['finance', 'finance_controller'], ['suspended', 'sales_executive'],
    ...Array.from({ length: 5 }, (_, index) => [`team-${index}`, 'sales_executive', 'manager-a'] as [string, RoleId, string]),
  ];
  const dbFor = (uid: string, verified = true) => env.authenticatedContext(uid, { email: `${uid}@example.test`, email_verified: verified }).firestore();
  const profile = (uid: string, role: RoleId, managerId?: string, status = 'ACTIVE') => ({
    uid, role, status, displayName: uid, departmentId: uid === 'sales-b' ? 'dept-b' : 'dept-a',
    ...(managerId ? { managerId } : {}), createdAt: Timestamp.now(), updatedAt: Timestamp.now(),
  });
  const record = (kind: WorkspaceStoredRecord['kind'], id: string, payload: Record<string, unknown>, owner = 'admin') => ({
    ...buildWorkspaceStoredRecord(kind, id, JSON.stringify({ id, ...payload }), { uid: owner, name: owner, role: 'super_admin', departmentId: 'dept-a' }),
    updatedAt: Timestamp.now(),
  });
  const refs = (db: ReturnType<typeof dbFor>, kind: WorkspaceStoredRecord['kind'], id: string) => doc(db, 'workspace_records', workspaceDocId(kind, id));
  const legacyCustomer = (ownerId: string) => ({
    code: 'LEGACY-REVIEW', companyName: 'Historical account', taxCode: '0312345678', ownerId,
    stage: 'LEAD', tier: 'STANDARD', currency: 'USD', paymentTermDays: 30, creditLimitUsd: 0,
    createdBy: 'admin', createdAt: Timestamp.now(), updatedAt: Timestamp.now(),
  });
  const update = async (uid: string, kind: WorkspaceStoredRecord['kind'], id: string, change: (old: WorkspaceStoredRecord) => WorkspaceStoredRecord) => {
    const db = dbFor(uid);
    const ref = refs(db, kind, id);
    const old = (await getDoc(ref)).data() as WorkspaceStoredRecord;
    return setDoc(ref, { ...change(old), revision: old.revision + 1, updatedBy: uid, updatedByName: uid, updatedAt: serverTimestamp() });
  };
  beforeAll(async () => {
    env = await initializeTestEnvironment({ projectId: 'demo-srvn-rbac', firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      const batch = writeBatch(db);
      for (const [uid, role, managerId] of accounts) batch.set(doc(db, 'users', uid), profile(uid, role, managerId, uid === 'suspended' ? 'SUSPENDED' : 'ACTIVE'));
      batch.set(doc(db, 'admins', 'admin'), { uid: 'admin', grantedBy: 'admin', createdAt: Timestamp.now() });
      batch.set(doc(db, 'settings', 'workspace_sync'), { schemaVersion: 2, migrationCompleted: true, updatedBy: 'admin', updatedAt: Timestamp.now() });
      batch.set(doc(db, 'settings', 'customer_identity'), { schemaVersion: 1, migrationCompleted: true });
      batch.set(doc(db, 'settings', 'company'), { enforceMakerCheckerProfit: true });
      for (const owner of ['sales-a', 'sales-a2', 'sales-b', 'manager-a', 'director', ...Array.from({ length: 5 }, (_, index) => `team-${index}`)]) {
        for (const kind of ['customer', 'quotation', 'shipment'] as const) {
          const payload = kind === 'customer' ? { ownerId: owner, ownerName: owner, companyName: owner, taxCode: `TAX-${owner}`, country: 'VN' } : kind === 'quotation'
            ? { salesOwnerId: owner, status: 'DRAFT' } : { salesOwnerId: owner, profitApproved: false, costLines: [], commissionRate: 0.08 };
          batch.set(refs(db, kind, `${kind}-${owner}`), record(kind, `${kind}-${owner}`, payload));
        }
      }
      batch.set(refs(db, 'invoice', 'invoice-a'), record('invoice', 'invoice-a', { amountUsd: 100 }));
      batch.set(refs(db, 'email', 'email-a'), record('email', 'email-a', { fromEmail: 'sales-a@example.test' }, 'sales-a'));
      batch.set(refs(db, 'chat_thread', 'dm-a-b'), record('chat_thread', 'dm-a-b', { type: 'DM', participantIds: ['sales-a', 'sales-b'], createdBy: 'sales-a', adminIds: [] }, 'sales-a'));
      batch.set(refs(db, 'chat_thread', 'public'), record('chat_thread', 'public', { type: 'CHANNEL', visibility: 'PUBLIC', participantIds: ['sales-a'], createdBy: 'sales-a', adminIds: ['sales-a'] }, 'sales-a'));
      batch.set(refs(db, 'chat_thread', 'finance-room'), record('chat_thread', 'finance-room', { type: 'CHANNEL', visibility: 'PUBLIC', channelKind: 'PROFIT_APPROVAL', participantIds: ['finance'], createdBy: 'finance', adminIds: ['finance'] }, 'finance'));
      batch.set(refs(db, 'chat_message', 'private-message'), record('chat_message', 'private-message', { senderId: 'sales-a', channel: 'dm-a-b', text: 'Private' }, 'sales-a'));
      batch.set(refs(db, 'chat_message', 'public-message'), record('chat_message', 'public-message', { senderId: 'sales-a', channel: 'public', text: 'Public' }, 'sales-a'));
      batch.set(refs(db, 'document', 'finance-doc'), record('document', 'finance-doc', { accessLevel: 'FINANCE_ONLY' }, 'finance'));
      batch.set(refs(db, 'document', 'department-doc'), record('document', 'department-doc', { accessLevel: 'DEPARTMENT' }, 'sales-a'));
      batch.set(doc(db, 'workspace_records', 'legacy-string'), { kind: 'customer', entityId: 'legacy', payload: JSON.stringify({ id: 'legacy', ownerId: 'sales-a' }), deleted: false, updatedBy: 'admin', updatedAt: Timestamp.now() });
      batch.set(doc(db, 'customers', 'legacy-customer-b'), legacyCustomer('sales-b'));
      batch.set(doc(db, 'customers', 'legacy-customer-a'), legacyCustomer('sales-a'));
      batch.set(refs(db, 'customer', 'deleted-customer'), { ...record('customer', 'deleted-customer', { ownerId: 'sales-a', taxCode: '0987654321', country: 'VN' }), deleted: true });
      for (const name of ['customer_tax_identities', 'customer_transfer_requests', 'customer_commands']) {
        batch.set(doc(db, name, 'server-owned'), { schemaVersion: 1, ownerId: 'sales-a' });
      }
      await batch.commit();
    });
  }, 30000);
  afterAll(async () => { await env?.cleanup(); });

  it('denies anonymous, unverified, pending/unknown and suspended accounts', async () => {
    await assertFails(getDoc(refs(env.unauthenticatedContext().firestore(), 'customer', 'customer-sales-a')));
    for (const [uid, verified] of [['sales-a', false], ['unknown', true], ['suspended', true]] as const) {
      await assertFails(getDoc(refs(dbFor(uid, verified), 'customer', 'customer-sales-a')));
    }
  });
  it('enforces owner/team scope for all three commercial kinds', async () => {
    for (const kind of ['customer', 'quotation', 'shipment'] as const) {
      await assertSucceeds(getDoc(refs(dbFor('sales-a'), kind, `${kind}-sales-a`)));
      await assertFails(getDoc(refs(dbFor('sales-a'), kind, `${kind}-sales-b`)));
      await assertSucceeds(getDoc(refs(dbFor('manager-a'), kind, `${kind}-sales-a`)));
      await assertFails(getDoc(refs(dbFor('manager-a'), kind, `${kind}-sales-b`)));
      await assertSucceeds(getDoc(refs(dbFor('director'), kind, `${kind}-sales-b`)));
    }
  });
  it('requires scoped queries, including five-owner manager queries without a global record cap', async () => {
    const db = dbFor('manager-a');
    await assertFails(getDocs(collection(db, 'workspace_records')));
    const q = query(collection(db, 'workspace_records'), where('schemaVersion', '==', 2), where('kind', 'in', ['customer', 'quotation', 'shipment']), where('ownerId', 'in', Array.from({ length: 5 }, (_, index) => `team-${index}`)));
    const snapshot = await assertSucceeds(getDocs(q));
    expect(snapshot.size).toBe(15);
  });
  it('closes the legacy unscoped collection and v1 string payload paths', async () => {
    await assertFails(getDoc(doc(dbFor('sales-a'), 'customers', 'legacy-customer-b')));
    await assertFails(getDoc(doc(dbFor('sales-a'), 'workspace_records', 'legacy-string')));
    await assertFails(getDoc(doc(dbFor('admin'), 'workspace_records', 'legacy-string')));
  });
  it('rejects forged envelope ownership and cross-team writes', async () => {
    await assertFails(update('sales-a', 'customer', 'customer-sales-a', (old) => ({ ...old, ownerId: 'sales-b' })));
    const db = dbFor('sales-a');
    const cross = record('customer', 'new-cross', { ownerId: 'sales-b' }, 'sales-a');
    await assertFails(setDoc(refs(db, 'customer', 'new-cross'), { ...cross, updatedAt: serverTimestamp() }));
  });
  it('reserves owner changes for the backend even within one manager team', async () => {
    await assertFails(update('sales-a', 'customer', 'customer-sales-a', (old) => ({ ...old, ownerId: 'sales-a2', payload: { ...old.payload, ownerId: 'sales-a2' } })));
    await assertFails(update('manager-a', 'customer', 'customer-sales-a', (old) => ({ ...old, ownerId: 'sales-b', payload: { ...old.payload, ownerId: 'sales-b' } })));
    await assertFails(update('manager-a', 'customer', 'customer-sales-a2', (old) => ({ ...old, ownerId: 'sales-a', payload: { ...old.payload, ownerId: 'sales-a' } })));
    for (const uid of ['director', 'admin']) {
      await assertFails(update(uid, 'customer', 'customer-sales-a', (old) => ({ ...old, ownerId: 'sales-a2', payload: { ...old.payload, ownerId: 'sales-a2' } })));
    }
  });
  it('denies direct creation, identity changes, owner-name forgery and lifecycle bypasses for customers', async () => {
    for (const uid of ['sales-a', 'manager-a', 'director', 'admin']) {
      const db = dbFor(uid);
      await assertFails(setDoc(refs(db, 'customer', `direct-${uid}`), {
        ...record('customer', `direct-${uid}`, { ownerId: 'sales-a', taxCode: '0312345678', country: 'VN' }, uid), updatedAt: serverTimestamp(),
      }));
      for (const change of [{ taxCode: '0987654321' }, { country: 'SG' }, { ownerName: 'Forged owner' }, { taxIdentityKey: 'VN__0987654321' }]) {
        await assertFails(update(uid, 'customer', 'customer-sales-a', (old) => ({ ...old, payload: { ...old.payload, ...change } })));
      }
      await assertFails(update(uid, 'customer', 'customer-sales-a', (old) => {
        const { taxCode: _taxCode, ...payload } = old.payload; return { ...old, payload };
      }));
      await assertFails(update(uid, 'customer', 'customer-sales-a', (old) => ({ ...old, deleted: true })));
      await assertFails(update(uid, 'customer', 'deleted-customer', (old) => ({ ...old, deleted: false })));
      await assertFails(deleteDoc(refs(db, 'customer', 'customer-sales-a')));
    }
  });
  it('keeps normal customer updates revisioned and scoped to owner or manager team', async () => {
    await assertSucceeds(update('sales-a', 'customer', 'customer-sales-a', (old) => ({ ...old, payload: { ...old.payload, stage: 'QUALIFIED' } })));
    await assertSucceeds(update('manager-a', 'customer', 'customer-sales-a2', (old) => ({ ...old, payload: { ...old.payload, activities: [{ text: 'Reviewed' }] } })));
    await assertSucceeds(update('director', 'customer', 'customer-sales-b', (old) => ({ ...old, payload: { ...old.payload, stage: 'PROPOSAL' } })));
    const db = dbFor('manager-b');
    const original = (await getDoc(refs(dbFor('sales-a'), 'customer', 'customer-sales-a'))).data()!;
    await assertFails(setDoc(refs(db, 'customer', 'customer-sales-a'), { ...original, revision: original.revision + 1,
      payload: { ...original.payload, stage: 'WON' }, updatedBy: 'manager-b', updatedAt: serverTimestamp() }));
  });
  it('keeps legacy customers scoped and read-only, including for administrators', async () => {
    await assertSucceeds(getDoc(doc(dbFor('sales-a'), 'customers', 'legacy-customer-a')));
    await assertSucceeds(getDoc(doc(dbFor('manager-a'), 'customers', 'legacy-customer-a')));
    for (const uid of ['sales-a', 'manager-a', 'director', 'admin']) {
      const db = dbFor(uid);
      await assertFails(setDoc(doc(db, 'customers', `new-legacy-${uid}`), { ...legacyCustomer('sales-a'), createdBy: uid, createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
      const old = (await getDoc(doc(db, 'customers', 'legacy-customer-a'))).data()!;
      await assertFails(setDoc(doc(db, 'customers', 'legacy-customer-a'), { ...old, notes: 'Client edit', updatedAt: serverTimestamp() }));
      await assertFails(deleteDoc(doc(db, 'customers', 'legacy-customer-a')));
    }
  });
  it('prevents client access to registry, transfer ledger and receipts, and prevents client readiness changes', async () => {
    for (const uid of ['sales-a', 'manager-a', 'director', 'admin']) {
      const db = dbFor(uid);
      for (const name of ['customer_tax_identities', 'customer_transfer_requests', 'customer_commands']) {
        await assertFails(getDoc(doc(db, name, 'server-owned')));
        await assertFails(getDocs(collection(db, name)));
        await assertFails(setDoc(doc(db, name, 'client-owned'), { schemaVersion: 1, ownerId: uid }));
        await assertFails(setDoc(doc(db, name, 'server-owned'), { schemaVersion: 1, ownerId: uid }));
        await assertFails(deleteDoc(doc(db, name, 'server-owned')));
      }
      await assertSucceeds(getDoc(doc(db, 'settings', 'customer_identity')));
      await assertFails(setDoc(doc(db, 'settings', 'customer_identity'), { schemaVersion: 1, migrationCompleted: true, updatedBy: uid, updatedAt: serverTimestamp() }));
      await assertFails(deleteDoc(doc(db, 'settings', 'customer_identity')));
    }
  });
  it('rejects stale revisions without overwriting the acknowledged record', async () => {
    const db = dbFor('sales-a');
    const ref = refs(db, 'quotation', 'quotation-sales-a');
    const previous = (await getDoc(ref)).data()!;
    await assertSucceeds(update('sales-a', 'quotation', 'quotation-sales-a', (old) => ({ ...old, payload: { ...old.payload, status: 'SENT' } })));
    await assertFails(setDoc(ref, { ...previous, revision: 2, payload: { ...previous.payload, status: 'WON' }, updatedBy: 'sales-a', updatedAt: serverTimestamp() }));
    expect((await getDoc(ref)).data()?.payload.status).toBe('SENT');
  });
  it('enforces quotation approval and finance read boundaries', async () => {
    await assertFails(update('sales-a', 'quotation', 'quotation-sales-a', (old) => ({ ...old, payload: { ...old.payload, status: 'APPROVED' } })));
    await assertSucceeds(update('manager-a', 'quotation', 'quotation-sales-a', (old) => ({ ...old, payload: { ...old.payload, status: 'APPROVED' } })));
    await assertFails(getDoc(refs(dbFor('sales-a'), 'invoice', 'invoice-a')));
    await assertSucceeds(getDoc(refs(dbFor('finance'), 'invoice', 'invoice-a')));
    await assertFails(getDoc(refs(dbFor('sales-b'), 'email', 'email-a')));
  });
  it('enforces Maker-Checker, finance-only approval changes and reopening after a cost change', async () => {
    const approve = (old: WorkspaceStoredRecord) => ({ ...old, payload: { ...old.payload, profitApproved: true, profitApprovedBy: 'Director', profitApprovedAt: '2026-12-29' } });
    await assertFails(update('director', 'shipment', 'shipment-director', approve));
    await assertFails(update('sales-a', 'shipment', 'shipment-sales-a', approve));
    await assertSucceeds(update('director', 'shipment', 'shipment-sales-a', approve));
    await assertFails(update('finance', 'shipment', 'shipment-sales-a', (old) => ({ ...old, payload: { ...old.payload, costLines: [{ actualBuy: 9 }] } })));
    await assertFails(update('pricing', 'shipment', 'shipment-sales-a', (old) => ({ ...old, payload: { ...old.payload, costLines: [{ actualBuy: 10 }] } })));
    await assertSucceeds(update('pricing', 'shipment', 'shipment-sales-a', (old) => ({ ...old, payload: { ...old.payload, costLines: [{ actualBuy: 10 }], profitApproved: false } })));
  });
  it('reopens profit approval when a new overhead snapshot is added, changed or removed', async () => {
    const approve = (old: WorkspaceStoredRecord) => ({ ...old, payload: { ...old.payload, profitApproved: true, profitApprovedBy: 'Director', profitApprovedAt: '2026-12-29' } });
    const overhead = (old: WorkspaceStoredRecord) => ({ ...old, payload: { ...old.payload, overheadUsd: 50 } });
    await assertSucceeds(update('director', 'shipment', 'shipment-sales-a2', approve));
    await assertFails(update('pricing', 'shipment', 'shipment-sales-a2', overhead));
    await assertFails(update('finance', 'shipment', 'shipment-sales-a2', (old) => ({ ...overhead(old), payload: { ...overhead(old).payload, profitApproved: false } })));
    await assertSucceeds(update('pricing', 'shipment', 'shipment-sales-a2', (old) => ({ ...overhead(old), payload: { ...overhead(old).payload, profitApproved: false } })));
    await assertSucceeds(update('director', 'shipment', 'shipment-sales-a2', approve));
    await assertFails(update('pricing', 'shipment', 'shipment-sales-a2', (old) => ({ ...old, payload: { ...old.payload, overheadUsd: 75 } })));
    const removeOverhead = (old: WorkspaceStoredRecord) => {
      const { overheadUsd: _overhead, ...payload } = old.payload;
      return { ...old, payload };
    };
    await assertFails(update('pricing', 'shipment', 'shipment-sales-a2', removeOverhead));
    await assertSucceeds(update('pricing', 'shipment', 'shipment-sales-a2', (old) => {
      const removed = removeOverhead(old);
      return { ...removed, payload: { ...removed.payload, profitApproved: false } };
    }));
  });
  it('rejects invalid shipment overhead while preserving historical shipments without the field', async () => {
    for (const overheadUsd of [-1, '50', [50], null, Number.NaN]) {
      await assertFails(update('pricing', 'shipment', 'shipment-sales-a2', (old) => ({
        ...old, payload: { ...old.payload, overheadUsd, profitApproved: false },
      })));
    }
    await assertSucceeds(update('pricing', 'shipment', 'shipment-sales-a2', (old) => ({
      ...old, payload: { ...old.payload, overheadUsd: 0, profitApproved: false },
    })));
  });
  it('rejects a competing shipment create from the same quote when both clients started with an empty snapshot', async () => {
    const seed = createInitialSeedState();
    const quotation = { ...seed.quotations[0], id: 'concurrent-conversion', convertedShipmentId: undefined, salesOwnerId: 'sales-a', salesOwnerName: 'Sales A' };
    const first = buildShipmentFromQuotation(quotation, [], 'Operations A', seed.company).shipment;
    const competing = buildShipmentFromQuotation(quotation, [], 'Operations B', seed.company).shipment;
    expect(competing.id).toBe(first.id);
    const db = dbFor('sales-a');
    const ref = refs(db, 'shipment', first.id);
    await assertSucceeds(setDoc(ref, { ...record('shipment', first.id, { ...first }, 'sales-a'), updatedAt: serverTimestamp() }));
    await assertFails(setDoc(ref, { ...record('shipment', competing.id, { ...competing }, 'sales-a'), updatedAt: serverTimestamp() }));
    expect((await getDoc(ref)).data()?.payload.opsOwnerName).toBe('Operations A');
  });
  it('rejects a competing full invoice create for the same shipment and type', async () => {
    const seed = createInitialSeedState();
    const shipment = { ...seed.shipments[0], id: 'invoice-create-race' };
    const first = buildInvoiceFromShipment(shipment, 'AR', [], seed.company.usdToCurrency).invoice;
    const competing = buildInvoiceFromShipment(shipment, 'AR', [], seed.company.usdToCurrency).invoice;
    expect(competing.id).toBe(first.id);
    const finance = dbFor('finance');
    const admin = dbFor('admin');
    await assertSucceeds(setDoc(refs(finance, 'invoice', first.id), { ...record('invoice', first.id, { ...first }, 'finance'), updatedAt: serverTimestamp() }));
    await assertFails(setDoc(refs(admin, 'invoice', competing.id), { ...record('invoice', competing.id, { ...competing }, 'admin'), updatedAt: serverTimestamp() }));
    expect((await getDoc(refs(finance, 'invoice', first.id))).data()?.payload.amountUsd).toBe(first.amountUsd);
  });
  it('keeps DM privacy even from nonparticipant administrators and denies private document readers', async () => {
    for (const uid of ['manager-a', 'admin']) await assertFails(getDoc(refs(dbFor(uid), 'chat_thread', 'dm-a-b')));
    await assertSucceeds(getDoc(refs(dbFor('sales-a'), 'chat_message', 'private-message')));
    await assertFails(getDoc(refs(dbFor('pricing'), 'chat_message', 'private-message')));
    await assertSucceeds(getDoc(refs(dbFor('pricing'), 'chat_message', 'public-message')));
    await assertFails(getDoc(refs(dbFor('sales-a'), 'chat_thread', 'finance-room')));
    await assertFails(getDoc(refs(dbFor('sales-a'), 'document', 'finance-doc')));
    await assertFails(getDoc(refs(dbFor('sales-b'), 'document', 'department-doc')));
    await assertSucceeds(getDoc(refs(dbFor('finance'), 'document', 'finance-doc')));
  });
  it('supports the public/private thread query plans and parent-scoped message queries', async () => {
    const db = dbFor('sales-a');
    const threads = collection(db, 'workspace_records');
    await assertSucceeds(getDocs(query(threads, where('schemaVersion', '==', 2), where('kind', '==', 'chat_thread'), where('deleted', '==', false), where('visibility', '==', 'COMPANY'), where('financeOnly', '==', false))));
    await assertSucceeds(getDocs(query(threads, where('schemaVersion', '==', 2), where('kind', '==', 'chat_thread'), where('deleted', '==', false), where('visibility', 'in', ['DM', 'PRIVATE']), where('readerIds', 'array-contains', 'sales-a'), where('financeOnly', '==', false))));
    await assertSucceeds(getDocs(query(threads, where('schemaVersion', '==', 2), where('kind', '==', 'chat_message'), where('channelId', 'in', [workspaceDocId('chat_thread', 'public'), workspaceDocId('chat_thread', 'dm-a-b')]))));
  });
  it('blocks client SMTP ledger reads and writes', async () => {
    await assertFails(getDoc(doc(dbFor('admin'), 'email_deliveries', 'delivery-a')));
    await assertFails(setDoc(doc(dbFor('admin'), 'email_deliveries', 'delivery-a'), { ownerId: 'admin' }));
  });
  it('supports transactional creation of a new private email log without granting existing private record access', async () => {
    const db = dbFor('sales-a');
    const ref = refs(db, 'email_log', 'new-log');
    await assertSucceeds(runTransaction(db, async (tx) => {
      const previous = await tx.get(ref);
      expect(previous.exists()).toBe(false);
      tx.set(ref, { ...record('email_log', 'new-log', { deliveryMode: 'MANUAL' }, 'sales-a'), updatedAt: serverTimestamp() });
    }));
    await assertFails(getDoc(refs(dbFor('sales-b'), 'email_log', 'new-log')));
  });
  it('accepts five scoped writes in one atomic batch within Rules access/expression budgets', async () => {
    const db = dbFor('manager-a'); const batch = writeBatch(db);
    for (let index = 0; index < 5; index += 1) {
      const id = `batch-${index}`;
      batch.set(refs(db, 'quotation', id), { ...record('quotation', id, { salesOwnerId: `team-${index}`, status: 'DRAFT' }, 'manager-a'), updatedAt: serverTimestamp() });
    }
    await assertSucceeds(batch.commit());
  });
  it('requires a revised quotation to clear stale approval when its prices change', async () => {
    await assertFails(update('sales-a', 'quotation', 'quotation-sales-a', (old) => ({ ...old, payload: { ...old.payload, options: [{ unitSell: 500 }] } })));
    await assertSucceeds(update('sales-a', 'quotation', 'quotation-sales-a', (old) => ({ ...old, payload: { ...old.payload, options: [{ unitSell: 500 }], status: 'DRAFT' } })));
  });
  const seedInvite = async (uid: string, options: { expired?: boolean; pendingProfile?: boolean; managerId?: string } = {}) => {
    const inviteId = `invite-${uid}`;
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'invites', inviteId), {
        inviteId, inviteCode: 'SR-ABCDEFGHJK', email: `${uid}@example.test`, role: 'sales_executive',
        departmentId: 'dept-a', ...(options.managerId ? { managerId: options.managerId } : {}),
        status: 'PENDING', invitedBy: 'admin', expiresAt: Timestamp.fromMillis(Date.now() + (options.expired ? -60000 : 60000)),
        createdAt: Timestamp.now(), updatedAt: Timestamp.now(),
      });
      if (options.pendingProfile) await setDoc(doc(ctx.firestore(), 'users', uid), profile(uid, 'sales_executive', 'manager-b', 'PENDING'));
    });
    return inviteId;
  };
  const accept = async (uid: string, inviteId: string, options: { pendingProfile?: boolean; managerId?: string; omitInvite?: boolean; omitProfile?: boolean } = {}) => {
    const db = dbFor(uid); const batch = writeBatch(db);
    const previous = options.pendingProfile ? (await getDoc(doc(db, 'users', uid))).data() : undefined;
    if (!options.omitProfile) {
      batch.set(doc(db, 'users', uid), {
        uid, displayName: uid, title: 'Staff', departmentId: 'dept-a', role: 'sales_executive', status: 'ACTIVE',
        inviteId, ...(options.managerId ? { managerId: options.managerId } : {}),
        createdAt: previous?.createdAt || serverTimestamp(), updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'users', uid, 'private', 'info'), {
        uid, email: `${uid}@example.test`, phone: '', requestedRole: 'sales_executive', note: 'Accepted company invitation', updatedAt: serverTimestamp(),
      });
    }
    if (!options.omitInvite) batch.update(doc(db, 'invites', inviteId), { status: 'ACCEPTED', acceptedByUid: uid, acceptedAt: serverTimestamp(), updatedAt: serverTimestamp() });
    return batch.commit();
  };
  it('accepts an email-locked invite atomically and prevents split acceptance or replay', async () => {
    const id = await seedInvite('invited', { managerId: 'manager-a' });
    await assertFails(accept('invited', id, { managerId: 'manager-a', omitInvite: true }));
    await assertFails(accept('invited', id, { managerId: 'manager-a', omitProfile: true }));
    await assertSucceeds(accept('invited', id, { managerId: 'manager-a' }));
    await assertFails(accept('invited', id, { managerId: 'manager-a' }));
    await assertFails(setDoc(doc(dbFor('admin'), 'invites', id), { status: 'PENDING' }, { merge: true }));
  });
  it('upgrades PENDING accounts while clearing an old manager when no manager is on the invitation', async () => {
    const id = await seedInvite('pending-invited', { pendingProfile: true });
    await assertSucceeds(accept('pending-invited', id, { pendingProfile: true }));
    expect((await getDoc(doc(dbFor('pending-invited'), 'users', 'pending-invited'))).data()?.managerId).toBeUndefined();
  });
  it('rejects expired, wrong-email and invalid-team invitation acceptance', async () => {
    const expired = await seedInvite('expired-invited', { expired: true });
    await assertFails(accept('expired-invited', expired));
    const wrong = await seedInvite('correct-email');
    await assertFails(accept('wrong-email', wrong));
    const badManager = await seedInvite('bad-team', { managerId: 'suspended' });
    await assertFails(accept('bad-team', badManager, { managerId: 'suspended' }));
  });
  it('keeps all workspace access closed without explicit migration readiness', async () => {
    await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'settings', 'workspace_sync'), { schemaVersion: 2, migrationCompleted: false }));
    await assertFails(getDoc(refs(dbFor('admin'), 'customer', 'customer-sales-b')));
    await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), 'settings', 'workspace_sync'), { schemaVersion: 2, migrationCompleted: true }));
  });
});
