import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { User } from 'firebase/auth';

const fixture = vi.hoisted(() => ({
  records: new Map<string, Record<string, unknown>>(),
  writes: [] as { path: string; value: Record<string, unknown>; merge: boolean }[],
  listeners: [] as ((snapshot: unknown) => void)[],
  timestamp: { serverTimestamp: true },
}));

vi.mock('../../lib/firebase', () => ({
  db: {}, BOOTSTRAPPED_ADMIN_EMAIL: 'admin@example.com',
  handleFirestoreError: (error: unknown) => { throw error; },
  OperationType: { GET: 'get', WRITE: 'write', UPDATE: 'update', CREATE: 'create', LIST: 'list' },
}));

vi.mock('firebase/firestore', async (importOriginal) => {
  const original = await importOriginal<typeof import('firebase/firestore')>();
  return {
    ...original,
    doc: (_db: unknown, ...parts: string[]) => parts.join('/'),
    serverTimestamp: () => fixture.timestamp,
    getDocFromServer: async (path: string) => ({ exists: () => fixture.records.has(path), data: () => fixture.records.get(path) }),
    onSnapshot: (_ref: unknown, _options: unknown, callback: (snapshot: unknown) => void) => {
      fixture.listeners.push(callback);
      return () => {};
    },
    runTransaction: async (_db: unknown, execute: (transaction: unknown) => Promise<unknown>) => {
      const staged: typeof fixture.writes = [];
      const result = await execute({
        get: async (path: string) => ({ exists: () => fixture.records.has(path), data: () => fixture.records.get(path) }),
        set: (path: string, value: Record<string, unknown>, options?: { merge?: boolean }) => staged.push({ path, value, merge: !!options?.merge }),
        update: (path: string, value: Record<string, unknown>) => staged.push({ path, value, merge: true }),
      });
      for (const write of staged) {
        fixture.records.set(write.path, write.merge ? { ...fixture.records.get(write.path), ...write.value } : write.value);
      }
      fixture.writes.push(...staged);
      return result;
    },
  };
});

import { acceptInviteAndCreateProfile, createAdminInvite, fetchUserProfile, renewAdminInvite, revokeAdminInvite, subscribeUserProfile, type CloudUserInvite } from '../../lib/cloudStore';

const user = { uid: 'new-staff', email: 'sale@company.vn', emailVerified: true, displayName: 'Sale', photoURL: null } as User;
const currentInvite: CloudUserInvite = {
  inviteId: 'inv_sale_company_vn', inviteCode: 'SR-ABCDEFGH23', email: user.email!,
  role: 'sales_executive', departmentId: 'dept-sales', managerId: 'manager-1',
  status: 'PENDING', invitedBy: 'admin-1', expiresAt: '2099-12-30T10:00:00Z',
};
const acceptance = { user, invite: currentInvite, inviteCodeInput: currentInvite.inviteCode, displayName: 'New Sale', phone: '0900000000' };

beforeEach(() => {
  fixture.records.clear();
  fixture.writes.length = 0;
  fixture.listeners.length = 0;
  fixture.records.set(`invites/${currentInvite.inviteId}`, { ...currentInvite });
  fixture.records.set('users/manager-1', { role: 'sales_manager', status: 'ACTIVE' });
});

describe('cloud invitation transactions (isolated client adapter)', () => {
  it('loads the access profile from the server and ignores uncommitted profile snapshots', async () => {
    const active = { uid: user.uid, role: 'sales_executive', status: 'ACTIVE' };
    fixture.records.set(`users/${user.uid}`, active);
    expect(await fetchUserProfile(user.uid)).toEqual(active);
    const onData = vi.fn();
    subscribeUserProfile(user.uid, onData);
    const emit = fixture.listeners[0];
    emit({ exists: () => true, data: () => ({ ...active, role: 'super_admin' }), metadata: { hasPendingWrites: true } });
    expect(onData).not.toHaveBeenCalled();
    emit({ exists: () => true, data: () => active, metadata: { hasPendingWrites: false } });
    expect(onData).toHaveBeenCalledExactlyOnceWith(active);
  });

  it('takes role and team from the current cloud invitation, not a tampered or stale browser object', async () => {
    const profile = await acceptInviteAndCreateProfile({
      ...acceptance, invite: { ...currentInvite, role: 'executive_director', managerId: 'other-manager' },
    });
    expect(profile.role).toBe('sales_executive');
    expect(profile.managerId).toBe('manager-1');
    expect(fixture.writes).toHaveLength(3);
    expect(fixture.records.get(`invites/${currentInvite.inviteId}`)).toMatchObject({ status: 'ACCEPTED', acceptedByUid: user.uid, acceptedAt: fixture.timestamp });
    expect(fixture.records.get(`users/${user.uid}/private/info`)).toMatchObject({ email: user.email, requestedRole: 'sales_executive' });
  });

  it.each(['REVOKED', 'ACCEPTED'])('does not write a profile if the latest invite became %s', async (status) => {
    fixture.records.set(`invites/${currentInvite.inviteId}`, { ...currentInvite, status });
    await expect(acceptInviteAndCreateProfile(acceptance)).rejects.toThrow();
    expect(fixture.writes).toHaveLength(0);
  });

  it('allows a pending account to accept but does not carry a stale manager assignment', async () => {
    fixture.records.set(`users/${user.uid}`, { uid: user.uid, role: 'sales_executive', status: 'PENDING', managerId: 'old-manager', createdAt: '2026-12-01T00:00:00Z' });
    const withoutManager = { ...currentInvite };
    delete withoutManager.managerId;
    fixture.records.set(`invites/${currentInvite.inviteId}`, withoutManager);
    const result = await acceptInviteAndCreateProfile(acceptance);
    expect(result.status).toBe('ACTIVE');
    expect(result.createdAt).toBe('2026-12-01T00:00:00Z');
    expect(fixture.records.get(`users/${user.uid}`)).not.toHaveProperty('managerId');
  });

  it('refuses a second acceptance and does not replace an active profile', async () => {
    await acceptInviteAndCreateProfile(acceptance);
    const firstProfile = fixture.records.get(`users/${user.uid}`);
    const writeCount = fixture.writes.length;
    await expect(acceptInviteAndCreateProfile(acceptance)).rejects.toThrow();
    expect(fixture.records.get(`users/${user.uid}`)).toBe(firstProfile);
    expect(fixture.writes).toHaveLength(writeCount);
  });

  it('keeps an accepted invitation immutable for both renewal and revocation', async () => {
    fixture.records.set(`invites/${currentInvite.inviteId}`, { ...currentInvite, status: 'ACCEPTED' });
    await expect(renewAdminInvite(currentInvite.inviteId)).rejects.toThrow();
    await expect(revokeAdminInvite(currentInvite.inviteId)).rejects.toThrow();
    expect(fixture.writes).toHaveLength(0);
  });

  it('rejects normalized document ID collisions instead of overwriting a different email', async () => {
    fixture.records.set('invites/inv_a_b_company_vn', { ...currentInvite, inviteId: 'inv_a_b_company_vn', email: 'a.b@company.vn', status: 'REVOKED' });
    await expect(createAdminInvite({
      adminUid: 'admin-1', adminName: 'Admin', email: 'a+b@company.vn', displayName: 'New', role: 'sales_executive', departmentId: 'dept-sales', expiresInDays: 7,
    })).rejects.toThrow('trùng mã định danh');
    expect(fixture.writes).toHaveLength(0);
  });

  it('renews a revoked invitation without changing the cloud-approved role or team', async () => {
    fixture.records.set(`invites/${currentInvite.inviteId}`, { ...currentInvite, status: 'REVOKED' });
    const renewed = await renewAdminInvite(currentInvite.inviteId, 7);
    expect(renewed.inviteCode).not.toBe(currentInvite.inviteCode);
    expect(renewed).toMatchObject({ status: 'PENDING', role: currentInvite.role, managerId: currentInvite.managerId });
  });

  it.each([
    { status: 'PENDING', expiresAt: '2099-12-30T10:00:00Z' },
    { status: 'PENDING', expiresAt: '2000-01-01T00:00:00Z' },
    { status: 'REVOKED', expiresAt: '2000-01-01T00:00:00Z' },
    { status: 'ACCEPTED', expiresAt: '2099-12-30T10:00:00Z' },
  ])('bulk creation preserves an existing $status invitation, even if the preview did not know it existed', async (lifecycle) => {
    // Another action can create/revoke an invitation after the browser preview.
    // The current record is checked inside the existing transaction.
    const original = { ...currentInvite, ...lifecycle };
    fixture.records.set(`invites/${currentInvite.inviteId}`, original);
    await expect(createAdminInvite({
      adminUid: 'admin-1', adminName: 'Admin', email: currentInvite.email, displayName: 'New preview name',
      role: 'sales_manager', departmentId: 'other-department', expiresInDays: 7, rejectExisting: true,
    })).rejects.toMatchObject({ code: 'invite/already-exists' });
    expect(fixture.records.get(`invites/${currentInvite.inviteId}`)).toBe(original);
    expect(fixture.writes).toHaveLength(0);
  });

  it('preserves the existing single-invite replacement behavior when rejectExisting is omitted', async () => {
    fixture.records.set(`invites/${currentInvite.inviteId}`, { ...currentInvite, status: 'REVOKED' });
    const result = await createAdminInvite({
      adminUid: 'admin-1', adminName: 'Admin', email: currentInvite.email, displayName: 'Updated invitation',
      role: 'sales_executive', departmentId: 'dept-sales', managerId: 'manager-1', expiresInDays: 7,
    });
    expect(result.status).toBe('PENDING');
    expect(result.inviteCode).not.toBe(currentInvite.inviteCode);
    expect(fixture.writes).toHaveLength(1);
  });

  it.each(['executive_director', 'super_admin'] as const)('assigns an invited Sale Manager to an active %s', async (role) => {
    fixture.records.set('users/supervisor', { role, status: 'ACTIVE' });
    const result = await createAdminInvite({
      adminUid: 'admin-1', adminName: 'Admin', email: 'manager@company.vn', displayName: 'Manager',
      role: 'sales_manager', departmentId: 'dept-sales', managerId: 'supervisor', expiresInDays: 7,
    });
    expect(result).toMatchObject({ role: 'sales_manager', managerId: 'supervisor' });
  });

  it('rejects a peer Sale Manager as supervisor and rejects inactive managers', async () => {
    const draft = {
      adminUid: 'admin-1', adminName: 'Admin', email: 'manager@company.vn', displayName: 'Manager',
      role: 'sales_manager' as const, departmentId: 'dept-sales', managerId: 'manager-1', expiresInDays: 7,
    };
    await expect(createAdminInvite(draft)).rejects.toThrow();
    fixture.records.set('users/manager-1', { role: 'executive_director', status: 'SUSPENDED' });
    await expect(createAdminInvite(draft)).rejects.toThrow();
    expect(fixture.writes).toHaveLength(0);
  });
});
