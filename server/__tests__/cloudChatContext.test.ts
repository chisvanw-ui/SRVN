import { describe, expect, it } from 'vitest';
import { canReadLinkedRecord, validCloudRecord } from '../cloudChatContext.ts';
import type { ApiIdentity } from '../firebaseAuth.ts';
import type { WorkspaceStoredRecord } from '../../src/domain/workspaceAccess.ts';
import type { UserAccount } from '../../src/domain/types.ts';

const actor: ApiIdentity = { uid: 'sale-a', email: 'sale@example.com', displayName: 'Sale', title: 'Sales', role: 'sales_executive', departmentId: 'sales', tokenExpiresAt: Date.now() + 10000, isAdmin: false };
const quote: WorkspaceStoredRecord = { schemaVersion: 2, kind: 'quotation', entityId: 'q-1', payload: { id: 'q-1', salesOwnerId: 'sale-a' }, deleted: false, revision: 1, updatedBy: 'sale-a', ownerId: 'sale-a', departmentId: '', readerIds: [], channelId: '', visibility: 'COMMERCIAL', financeOnly: false };

describe('server-side AI linked-record scoping', () => {
  it('rejects legacy opaque JSON and envelope/payload mismatches', () => {
    expect(validCloudRecord({ ...quote, schemaVersion: 1, payload: JSON.stringify(quote.payload) }, 'quotation', 'q-1')).toBe(false);
    expect(validCloudRecord({ ...quote, payload: { id: 'q-other' } }, 'quotation', 'q-1')).toBe(false);
    expect(validCloudRecord({ ...quote, deleted: true }, 'quotation', 'q-1')).toBe(false);
    expect(validCloudRecord(quote, 'quotation', 'q-1')).toBe(true);
  });

  it('denies another sales representative’s linked quote', () => {
    expect(canReadLinkedRecord(actor, quote)).toBe(true);
    expect(canReadLinkedRecord({ ...actor, uid: 'sale-b' }, quote)).toBe(false);
    expect(canReadLinkedRecord(actor, { ...quote, ownerId: 'sale-b' })).toBe(false);
  });

  it('allows a sales manager only their own direct sales reports', () => {
    const manager = { ...actor, uid: 'manager-a', role: 'sales_manager' as const };
    const report = { id: 'sale-a', role: 'sales_executive', managerId: 'manager-a', status: 'ACTIVE' } as UserAccount;
    expect(canReadLinkedRecord(manager, quote, [report])).toBe(true);
    expect(canReadLinkedRecord(manager, quote, [{ ...report, managerId: 'manager-b' }])).toBe(false);
  });

  it('enforces finance and document department restrictions independently of thread access', () => {
    expect(canReadLinkedRecord(actor, { ...quote, kind: 'invoice' })).toBe(false);
    expect(canReadLinkedRecord({ ...actor, role: 'finance_controller' }, { ...quote, kind: 'invoice' })).toBe(true);
    const doc = { ...quote, kind: 'document' as const, departmentId: 'finance', visibility: 'DEPARTMENT', payload: { id: 'q-1', accessLevel: 'DEPARTMENT' } };
    expect(canReadLinkedRecord(actor, doc)).toBe(false);
    expect(canReadLinkedRecord({ ...actor, departmentId: 'finance' }, doc)).toBe(true);
  });
});
