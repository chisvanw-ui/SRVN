import { describe, expect, it, vi } from 'vitest';
import type { DecodedIdToken } from 'firebase-admin/auth';
import type { Request } from 'express';
import { authenticateFirebaseToken, bearerToken } from '../firebaseAuth.ts';
import type { IdentityDependencies } from '../firebaseAuth.ts';

const claims = () => ({ uid: 'staff-1', email: 'staff@example.com', email_verified: true, exp: Math.floor(Date.now() / 1000) + 3600, role: 'super_admin' } as unknown as DecodedIdToken);
const profile = { uid: 'staff-1', status: 'ACTIVE', role: 'sales_executive', displayName: 'Staff', departmentId: 'sales' };
const dependencies = (overrides: Partial<IdentityDependencies> = {}): IdentityDependencies => ({
  verifyToken: vi.fn().mockResolvedValue(claims()), loadProfile: vi.fn().mockResolvedValue(profile), hasAdminMarker: vi.fn().mockResolvedValue(false), ...overrides,
});

describe('Firebase API identity', () => {
  it('uses the current Firestore role instead of a role supplied in token claims', async () => {
    const result = await authenticateFirebaseToken('id-token', dependencies());
    expect(result.role).toBe('sales_executive');
    expect(result.isAdmin).toBe(false);
  });

  it.each(['PENDING', 'SUSPENDED'])('denies %s membership', async (status) => {
    await expect(authenticateFirebaseToken('id-token', dependencies({ loadProfile: async () => ({ ...profile, status }) }))).rejects.toMatchObject({ status: 403, code: 'MEMBERSHIP_INACTIVE' });
  });

  it('checks membership again on the next request after suspension', async () => {
    const loadProfile = vi.fn().mockResolvedValueOnce(profile).mockResolvedValueOnce({ ...profile, status: 'SUSPENDED' });
    const deps = dependencies({ loadProfile });
    await authenticateFirebaseToken('same-token', deps);
    await expect(authenticateFirebaseToken('same-token', deps)).rejects.toMatchObject({ code: 'MEMBERSHIP_INACTIVE' });
    expect(loadProfile).toHaveBeenCalledTimes(2);
  });

  it('denies unverified email and expired tokens', async () => {
    await expect(authenticateFirebaseToken('token', dependencies({ verifyToken: async () => ({ ...claims(), email_verified: false }) }))).rejects.toMatchObject({ code: 'EMAIL_UNVERIFIED' });
    await expect(authenticateFirebaseToken('token', dependencies({ verifyToken: async () => ({ ...claims(), exp: 1 }) }))).rejects.toMatchObject({ status: 401 });
  });

  it('requires the admin marker as well as an ACTIVE Admin profile', async () => {
    const deps = dependencies({ loadProfile: async () => ({ ...profile, role: 'super_admin' }) });
    await expect(authenticateFirebaseToken('token', deps)).rejects.toMatchObject({ code: 'ADMIN_UNVERIFIED' });
    deps.hasAdminMarker = async () => true;
    expect((await authenticateFirebaseToken('token', deps)).isAdmin).toBe(true);
  });

  it('fails closed on revoked tokens and provider outages without leaking details', async () => {
    await expect(authenticateFirebaseToken('token', dependencies({ verifyToken: async () => { throw { code: 'auth/id-token-revoked' }; } }))).rejects.toMatchObject({ status: 401 });
    await expect(authenticateFirebaseToken('token', dependencies({ verifyToken: async () => { throw new Error('private provider details'); } }))).rejects.toMatchObject({ status: 503, code: 'AUTH_UNAVAILABLE' });
  });

  it('rejects missing, oversized and ambiguous authorization headers', () => {
    for (const authorization of ['', 'Basic token', 'Bearer one two', `Bearer ${'a'.repeat(8193)}`]) {
      expect(() => bearerToken({ headers: { authorization } } as Request)).toThrow();
    }
    expect(bearerToken({ headers: { authorization: 'Bearer valid-token' } } as Request)).toBe('valid-token');
  });
});
