import { describe, expect, it } from 'vitest';
import { buildWorkspaceReadPlans, buildWorkspaceStoredRecord, planWorkspaceMigration, WORKSPACE_KINDS, payloadByteLength } from '../workspaceAccess';
import { prepareCloudSession, reconcileWorkspaceItems, type ProjectionRecord } from '../workspaceProjection';
import type { BusinessOsState, UserAccount } from '../types';

const user = (id: string, role: UserAccount['role'], managerId?: string): UserAccount => ({
  id, name: id, email: `${id}@example.test`, role, managerId, departmentId: 'sales', title: role,
  phone: '', status: 'ACTIVE', commissionRate: 0.08, lastLoginAt: '', mfaEnabled: false,
});
const users = [user('admin', 'super_admin'), user('manager', 'sales_manager'), user('sales', 'sales_executive', 'manager'), user('other', 'sales_executive', 'other-manager')];
const actor = { uid: 'admin', name: 'Admin', role: 'super_admin' as const, departmentId: 'sales' };

describe('workspace v2 storage and offline migration', () => {
  it('round-trips all 18 business kinds and preserves every original legacy export', () => {
    const originals = WORKSPACE_KINDS.map((kind) => {
      const data: Record<string, unknown> = { id: `test-${kind}`, nested: { text: 'Tiếng Việt', rows: [1, 2] } };
      if (kind === 'port') data.code = data.id;
      if (kind === 'customer') data.ownerId = 'sales';
      if (kind === 'quotation' || kind === 'shipment') data.salesOwnerId = 'sales';
      if (kind === 'chat_thread') Object.assign(data, { type: 'CHANNEL', createdBy: 'admin', participantIds: ['admin'], adminIds: ['admin'] });
      if (kind === 'chat_message') Object.assign(data, { senderId: 'admin', channel: 'test-chat_thread' });
      if (kind === 'document') data.accessLevel = 'PUBLIC_TEAM';
      if (kind === 'email') data.fromEmail = 'admin@example.test';
      return { docId: `${kind}__test-${kind}`, kind, entityId: String(data.id), payload: JSON.stringify(data), deleted: false, updatedBy: 'admin', updatedAt: '2026-12-29T00:00:00Z' };
    });
    const source = JSON.stringify(originals);
    const plan = planWorkspaceMigration(originals, users);
    expect(plan.converted).toHaveLength(18);
    expect(plan.quarantined).toEqual([]);
    expect(plan.readyForReview).toBe(true);
    for (const row of plan.converted) {
      expect(row.data.payload).toEqual(JSON.parse(String(row.original.payload)));
      expect(row.data.updatedAt).toBe(row.original.updatedAt);
      expect(row.data.revision).toBe(1);
    }
    expect(JSON.stringify(originals)).toBe(source);
  });
  it('quarantines malformed/ambiguous data without deleting or guessing ownership', () => {
    const original = { docId: 'customer__bad', kind: 'customer', entityId: 'bad', payload: '{"id":"bad"}', updatedBy: 'admin' };
    const plan = planWorkspaceMigration([original], users);
    expect(plan.converted).toEqual([]);
    expect(plan.quarantined[0].original).toEqual(original);
    expect(plan.readyForReview).toBe(false);
  });
  it('does not silently recreate a missing original payload from a deleted legacy tombstone', () => {
    const plan = planWorkspaceMigration([{ docId: 'customer__gone', kind: 'customer', entityId: 'gone', payload: '{}', deleted: true, updatedBy: 'admin' }], users);
    expect(plan.quarantined[0].reason).toContain('tombstone');
  });
  it('checks UTF-8 bytes and identities instead of character counts or ID sanitization', () => {
    expect(payloadByteLength('Việt')).toBeGreaterThan('Việt'.length);
    expect(() => buildWorkspaceStoredRecord('customer', 'a', JSON.stringify({ id: 'b', ownerId: 'sales' }), actor)).toThrow('ID');
    expect(() => buildWorkspaceStoredRecord('customer', 'a', JSON.stringify({ id: 'a', ownerId: 'sales', text: 'ệ'.repeat(40000) }), actor)).toThrow('118 KB');
    expect(() => buildWorkspaceStoredRecord('customer', 'a', '{"id":"a","ownerId":"invalid/owner"}', actor)).toThrow('owner');
  });
  it('retains canonical owner and full original data in revisioned tombstones', () => {
    const previous = buildWorkspaceStoredRecord('customer', 'a', '{"id":"a","ownerId":"sales","companyName":"Keep me"}', actor);
    const tombstone = buildWorkspaceStoredRecord('customer', 'a', JSON.stringify(previous.payload), actor, true, previous);
    expect(tombstone.payload).toEqual(previous.payload);
    expect(tombstone.ownerId).toBe('sales');
    expect(tombstone.revision).toBe(2);
    expect(tombstone.deleted).toBe(true);
  });
});

describe('scoped query plans for a 15-person workspace', () => {
  it('gives Sales only own commercial records and excludes invoice/KPI scans', () => {
    const plans = buildWorkspaceReadPlans({ ...actor, uid: 'sales', role: 'sales_executive' }, users);
    expect(plans.find((p) => p.key.startsWith('commercial:'))?.ownerIds).toEqual(['sales']);
    expect(plans.some((p) => p.kinds.includes('invoice') || p.kinds.includes('kpi_target'))).toBe(false);
    expect(plans.find((p) => p.key === 'personal')?.ownerIds).toEqual(['sales']);
  });
  it('splits manager scopes at five owners and never includes the other manager team', () => {
    const directory = [...users, ...Array.from({ length: 12 }, (_, i) => user(`report-${i}`, 'sales_executive', 'manager'))];
    const plans = buildWorkspaceReadPlans({ ...actor, uid: 'manager', role: 'sales_manager' }, directory);
    const owners = plans.filter((p) => p.key.startsWith('commercial:'));
    expect(owners.every((plan) => plan.ownerIds!.length <= 5)).toBe(true);
    expect(owners.flatMap((plan) => plan.ownerIds!)).toHaveLength(14);
    expect(owners.flatMap((plan) => plan.ownerIds!)).not.toContain('other');
  });
  it('does not give an administrator a broad DM query', () => {
    const plans = buildWorkspaceReadPlans(actor, users).filter((p) => p.kinds.includes('chat_thread'));
    expect(plans.every((plan) => plan.readerId || plan.visibility?.every((visibility) => visibility !== 'DM'))).toBe(true);
  });
});

const row = (id: string, name: string, deleted = false): ProjectionRecord => ({ id, value: { id, name }, signature: JSON.stringify({ id, name }), deleted });
const identify = (value: unknown) => (value as { id: string }).id;
const serialize = (value: unknown) => JSON.stringify(value);

describe('cloud projection reconciliation', () => {
  it('clears a revoked record from previous-user/local cache before the first empty-baseline reconciliation', () => {
    const cached = {
      currentUserId: 'old-admin', users: [user('old-admin', 'super_admin')], sessionToken: 'must-not-survive',
      customers: [{ id: 'old-team', ownerId: 'other' }], quotations: [{ id: 'private-quote' }],
      chatMessages: [{ id: 'private-message' }], emails: [{ id: 'private-email' }],
      sessions: [{ id: 'private-session' }], auditLogs: [{ id: 'private-audit' }],
    } as unknown as BusinessOsState;
    const session = prepareCloudSession(cached, user('sales', 'sales_executive'));
    expect(session.customers).toEqual([]); expect(session.chatMessages).toEqual([]);
    expect(session.emails).toEqual([]); expect(session.sessions).toEqual([]);
    expect(session.users.map((account) => account.id)).toEqual(['sales']); expect(session.sessionToken).toBeNull();
    expect(reconcileWorkspaceItems(session.customers, [], new Map(), identify, serialize).items).toEqual([]);
    expect(cached.customers).toHaveLength(1); // Original cache can be preserved for reviewed recovery, never auto-uploaded.
  });
  it('prunes records removed from an authorized snapshot instead of keeping another team cache', () => {
    const old = row('a', 'old');
    expect(reconcileWorkspaceItems([old.value], [], new Map([['a', old]]), identify, serialize).items).toEqual([]);
  });
  it('preserves a legitimate pending edit while its remote baseline is unchanged', () => {
    const old = row('a', 'old'); const draft = row('a', 'draft');
    const result = reconcileWorkspaceItems([draft.value], [old], new Map([['a', old]]), identify, serialize);
    expect(result.items).toEqual([draft.value]); expect(result.conflicts).toEqual([]);
  });
  it('archives concurrent edits and shows the acknowledged remote revision', () => {
    const old = row('a', 'old'); const remote = row('a', 'other user'); const draft = row('a', 'my draft');
    const result = reconcileWorkspaceItems([draft.value], [remote], new Map([['a', old]]), identify, serialize);
    expect(result.items).toEqual([remote.value]); expect(result.conflicts[0].local).toEqual(draft.value);
  });
  it('does not convert a scope removal into a remote delete and keeps a recovery draft', () => {
    const old = row('a', 'old'); const draft = row('a', 'my draft');
    const result = reconcileWorkspaceItems([draft.value], [], new Map([['a', old]]), identify, serialize);
    expect(result.items).toEqual([]); expect(result.conflicts[0].reason).toBe('ACCESS_REMOVED_OR_DELETED');
  });
  it('keeps new local drafts but refuses to resurrect acknowledged remote tombstones', () => {
    const draft = row('new', 'draft'); const deleted = row('old', 'deleted', true);
    expect(reconcileWorkspaceItems([draft.value, deleted.value], [deleted], new Map(), identify, serialize).items).toEqual([draft.value]);
  });
  it('handles more than the former 800-record global limit without losing records', () => {
    const rows = Array.from({ length: 1200 }, (_, i) => row(String(i), `record ${i}`));
    expect(reconcileWorkspaceItems([], rows, new Map(), identify, serialize).items).toHaveLength(1200);
  });
});
