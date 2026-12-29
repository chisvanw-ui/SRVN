import { describe, expect, it } from 'vitest';
import {
  buildCompanyInviteLink,
  createInviteCode,
  invitationExpired,
  inviteDocumentId,
  isValidInviteEmail,
  normalizeInviteEmail,
  validateInviteAcceptance,
} from '../invitationPolicy';

const now = Date.parse('2026-12-29T10:00:00Z');
const invite = {
  email: 'sale+team@company.vn', inviteCode: 'SR-ABCDEFGH23', status: 'PENDING',
  role: 'sales_executive', expiresAt: '2026-12-30T10:00:00Z',
};
const input = { invite, email: invite.email, emailVerified: true, inviteCode: invite.inviteCode, now };

describe('company invitation lifecycle', () => {
  it('normalizes email case while preserving aliases and keeping legacy document IDs', () => {
    expect(normalizeInviteEmail(' Sale+Team@Company.VN ')).toBe(invite.email);
    expect(inviteDocumentId(' Sale+Team@Company.VN ')).toBe('inv_sale_team_company_vn');
    expect(isValidInviteEmail(invite.email)).toBe(true);
    expect(isValidInviteEmail('person@company')).toBe(false);
    expect(isValidInviteEmail('person /x@company.vn')).toBe(false);
  });

  it('accepts the bound verified email with a current code for a new or pending account', () => {
    expect(validateInviteAcceptance({ ...input, email: ' Sale+Team@Company.VN ', inviteCode: ' sr-abcdefgh23 ' })).toEqual({ ok: true });
    expect(validateInviteAcceptance({ ...input, existingAccountStatus: 'PENDING' })).toEqual({ ok: true });
  });

  it.each(['ACTIVE', 'SUSPENDED'])('does not replace an existing %s account through an invitation', (existingAccountStatus) => {
    expect(validateInviteAcceptance({ ...input, existingAccountStatus })).toEqual({ ok: false, code: 'ACCOUNT_EXISTS' });
  });

  it.each(['ACCEPTED', 'REVOKED'])('rejects a %s invitation even when its code is correct', (status) => {
    expect(validateInviteAcceptance({ ...input, invite: { ...invite, status } })).toEqual({ ok: false, code: 'INVITE_UNAVAILABLE' });
  });

  it('requires the verified invited email and rejects old codes after renewal', () => {
    expect(validateInviteAcceptance({ ...input, emailVerified: false })).toEqual({ ok: false, code: 'EMAIL_UNVERIFIED' });
    expect(validateInviteAcceptance({ ...input, email: 'other@company.vn' })).toEqual({ ok: false, code: 'EMAIL_MISMATCH' });
    expect(validateInviteAcceptance({ ...input, inviteCode: 'SR-OLD-CODE' })).toEqual({ ok: false, code: 'CODE_MISMATCH' });
    expect(validateInviteAcceptance({ ...input, invite: { ...invite, role: 'super_admin' } })).toEqual({ ok: false, code: 'ROLE_INVALID' });
  });

  it('fails closed at the expiry boundary and for missing, malformed, or throwing timestamps', () => {
    for (const expiresAt of [undefined, 'not-a-date', { toMillis: () => NaN }, { toMillis: () => { throw new Error('bad timestamp'); } }, new Date(now).toISOString()]) {
      expect(invitationExpired({ expiresAt }, now)).toBe(true);
      expect(validateInviteAcceptance({ ...input, invite: { ...invite, expiresAt } })).toEqual({ ok: false, code: 'INVITE_EXPIRED' });
    }
    expect(invitationExpired({ expiresAt: { toMillis: () => now + 1 } }, now)).toBe(false);
  });

  it('uses non-ambiguous codes and puts only the code in the activation URL', () => {
    expect(createInviteCode()).toMatch(/^SR-[A-HJ-NP-Z2-9]{10}$/);
    expect(buildCompanyInviteLink('https://sunrise.example/admin?x=1', invite.inviteCode)).toBe('https://sunrise.example/?invite=SR-ABCDEFGH23');
    expect(() => buildCompanyInviteLink('javascript:alert(1)', invite.inviteCode)).toThrow();
  });
});
