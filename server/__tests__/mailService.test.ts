import { describe, expect, it, vi } from 'vitest';
import type { Request, Response } from 'express';
import { existingDelivery, handleInviteEmail, inviteEnvelope, sendMailOnce, validateInviteManager, validateMailEnvelope, validatePdfAttachments } from '../mailService.ts';
import type { DeliveryLedger, DeliveryRecord, DeliveryKind, DeliveryStatus, MailEnvelope, MailReceipt } from '../mailService.ts';
import type { ApiIdentity } from '../firebaseAuth.ts';
import * as firebaseAdmin from '../firebaseAdmin.ts';

const identity: ApiIdentity = { uid: 'admin', email: 'admin@example.com', displayName: 'Admin', title: 'Admin', role: 'super_admin', departmentId: 'executive', tokenExpiresAt: Date.now() + 3_600_000, isAdmin: true };
const envelope: MailEnvelope = { to: ['recipient@example.com'], cc: [], replyTo: identity.email, subject: 'Quote', text: 'Approved content' };
const receipt: MailReceipt = { messageId: '<message@example.com>', accepted: envelope.to, rejected: [] };

class TestLedger implements DeliveryLedger {
  readonly rows = new Map<string, DeliveryRecord>();
  async reserve(ownerId: string, key: string, fingerprint: string, kind: DeliveryKind) {
    const id = `${ownerId}:${key}`;
    const old = this.rows.get(id);
    if (old) { const sent = existingDelivery(old, fingerprint); if (sent) return sent; }
    this.rows.set(id, { ownerId, kind, fingerprint, status: 'PENDING', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), attempts: (old?.attempts || 0) + 1 });
    return null;
  }
  async finish(ownerId: string, key: string, status: DeliveryStatus, sent?: MailReceipt) {
    Object.assign(this.rows.get(`${ownerId}:${key}`)!, { status, ...(sent || {}), updatedAt: new Date().toISOString() });
  }
  async get(ownerId: string, key: string) { return this.rows.get(`${ownerId}:${key}`) || null; }
}

describe('SMTP safeguards and durable delivery decisions', () => {
  it('requires an explicit send confirmation and rejects any malformed recipient', () => {
    const input = { to: envelope.to, subject: 'Subject', body: 'Body' };
    expect(() => validateMailEnvelope(input, identity)).toThrow();
    expect(() => validateMailEnvelope({ ...input, confirmed: true, to: ['valid@example.com', 'broken'] }, identity)).toThrow();
    expect(() => validateMailEnvelope({ ...input, confirmed: true, subject: 'Subject\nBcc: x@example.com' }, identity)).toThrow();
    expect(() => validateMailEnvelope({ ...input, confirmed: true, replyTo: 'someone-else@example.com' }, identity)).toThrow();
    expect(validateMailEnvelope({ ...input, confirmed: true }, identity).replyTo).toBe(identity.email);
  });

  it('accepts only inline PDF data and rejects filesystem/URL injection and false PDF files', () => {
    const pdf = { filename: 'quote.pdf', contentType: 'application/pdf', contentBase64: Buffer.from('%PDF-1.4\n%%EOF\n').toString('base64') };
    expect(validatePdfAttachments([pdf])).toHaveLength(1);
    expect(() => validatePdfAttachments([{ ...pdf, path: '/etc/passwd' }])).toThrow();
    expect(() => validatePdfAttachments([{ ...pdf, filename: '../quote.pdf' }])).toThrow();
    expect(() => validatePdfAttachments([{ ...pdf, contentBase64: Buffer.from('<script>bad</script>').toString('base64') }])).toThrow();
    expect(() => validatePdfAttachments([{ ...pdf, contentBase64: pdf.contentBase64 + '*' }])).toThrow();
  });

  it('does not reserve a delivery or call SMTP when SMTP is not configured', async () => {
    const ledger = new TestLedger(); const deliver = vi.fn();
    await expect(sendMailOnce({ ownerId: identity.uid, key: 'test-key', kind: 'WORKSPACE', envelope }, { ledger, deliver, configured: () => false })).rejects.toMatchObject({ code: 'SMTP_NOT_CONFIGURED' });
    expect(ledger.rows.size).toBe(0);
    expect(deliver).not.toHaveBeenCalled();
  });

  it('blocks an overlapping send and replays a completed send without submitting to SMTP again', async () => {
    const ledger = new TestLedger();
    let finish!: (value: MailReceipt) => void;
    const deliver = vi.fn(() => new Promise<MailReceipt>((resolve) => { finish = resolve; }));
    const deps = { ledger, deliver, configured: () => true };
    const input = { ownerId: identity.uid, key: 'same-draft', kind: 'WORKSPACE' as const, envelope };
    const first = sendMailOnce(input, deps);
    await Promise.resolve();
    await expect(sendMailOnce(input, deps)).rejects.toMatchObject({ code: 'DELIVERY_PENDING' });
    finish(receipt);
    expect((await first).duplicate).toBe(false);
    expect((await sendMailOnce(input, deps)).duplicate).toBe(true);
    expect(deliver).toHaveBeenCalledTimes(1);
  });

  it('rejects idempotency key reuse when body or PDF attachment changes', async () => {
    const ledger = new TestLedger(); const deliver = vi.fn().mockResolvedValue(receipt);
    const deps = { ledger, deliver, configured: () => true };
    const input = { ownerId: identity.uid, key: 'same-draft', kind: 'WORKSPACE' as const, envelope };
    await sendMailOnce(input, deps);
    await expect(sendMailOnce({ ...input, envelope: { ...envelope, text: 'changed' } }, deps)).rejects.toMatchObject({ code: 'KEY_CONFLICT' });
    await expect(sendMailOnce({ ...input, envelope: { ...envelope, attachments: [{ filename: 'quote.pdf', contentBase64: 'changed', contentType: 'application/pdf' }] } }, deps)).rejects.toMatchObject({ code: 'KEY_CONFLICT' });
    expect(deliver).toHaveBeenCalledTimes(1);
  });

  it('never automatically resubmits after an ambiguous transport failure', async () => {
    const ledger = new TestLedger(); const deliver = vi.fn().mockRejectedValue(new Error('SMTP connection lost after DATA'));
    const deps = { ledger, deliver, configured: () => true };
    const input = { ownerId: identity.uid, key: 'uncertain-draft', kind: 'WORKSPACE' as const, envelope };
    await expect(sendMailOnce(input, deps)).rejects.toMatchObject({ code: 'DELIVERY_UNKNOWN' });
    await expect(sendMailOnce(input, deps)).rejects.toMatchObject({ code: 'DELIVERY_UNKNOWN' });
    expect(deliver).toHaveBeenCalledTimes(1);
  });

  it('keeps a fail-closed reservation when SMTP accepted but the database acknowledgement failed', async () => {
    const ledger = new TestLedger(); ledger.finish = vi.fn().mockRejectedValue(new Error('database unavailable'));
    const deliver = vi.fn().mockResolvedValue(receipt);
    const deps = { ledger, deliver, configured: () => true };
    const input = { ownerId: identity.uid, key: 'lost-ack', kind: 'WORKSPACE' as const, envelope };
    await expect(sendMailOnce(input, deps)).rejects.toMatchObject({ code: 'DELIVERY_UNKNOWN' });
    await expect(sendMailOnce(input, deps)).rejects.toMatchObject({ code: 'DELIVERY_PENDING' });
    expect(deliver).toHaveBeenCalledTimes(1);
  });

  it('isolates idempotency keys by user and allows a known pre-delivery failure to retry', async () => {
    const ledger = new TestLedger();
    const authError = Object.assign(new Error('rejected'), { code: 'EAUTH' });
    const deliver = vi.fn().mockRejectedValueOnce(authError).mockResolvedValue(receipt);
    const deps = { ledger, deliver, configured: () => true };
    const input = { ownerId: identity.uid, key: 'same-draft', kind: 'WORKSPACE' as const, envelope };
    await expect(sendMailOnce(input, deps)).rejects.toMatchObject({ details: { deliveryState: 'FAILED' } });
    expect((await sendMailOnce(input, deps)).deliveryState).toBe('SENT');
    expect((await sendMailOnce({ ...input, ownerId: 'another-user' }, deps)).duplicate).toBe(false);
    expect(deliver).toHaveBeenCalledTimes(3);
  });

  it('builds invitation recipients from the stored invite and refuses revoked/expired invitations', () => {
    const invite = { email: 'invited@example.com', displayName: 'Invited user', status: 'PENDING', role: 'sales_executive', departmentId: 'sales', inviteCode: 'SR-ABC234', expiresAt: new Date(Date.now() + 60_000).toISOString() };
    const result = inviteEnvelope(invite, identity, 'vi', 'https://sunrise.example.com/app');
    expect(result.to).toEqual(['invited@example.com']);
    expect(result.text).toContain('https://sunrise.example.com/app?invite=SR-ABC234');
    expect(() => inviteEnvelope({ ...invite, status: 'REVOKED' }, identity, 'vi', 'https://sunrise.example.com')).toThrow();
    expect(() => inviteEnvelope({ ...invite, expiresAt: '2000-01-01' }, identity, 'vi', 'https://sunrise.example.com')).toThrow();
    expect(() => inviteEnvelope({ ...invite, role: 'super_admin' }, identity, 'vi', 'https://sunrise.example.com')).toThrow();
  });

  it('rejects a now-suspended, changed-role or missing manager before reserving an invitation delivery', async () => {
    vi.stubEnv('APP_URL', 'https://sunrise.example.test');
    const invite = { email: 'invited@example.com', status: 'PENDING', role: 'sales_executive', managerId: 'manager', departmentId: 'sales', inviteCode: 'SR-ABC234', expiresAt: new Date(Date.now() + 60_000).toISOString() };
    try {
      for (const manager of [
        { uid: 'manager', role: 'sales_manager', status: 'SUSPENDED' },
        { uid: 'manager', role: 'sales_executive', status: 'ACTIVE' },
        null,
      ]) {
        const doc = vi.fn((path: string) => {
          if (path === 'invites/inv_person') return { get: async () => ({ exists: true, data: () => invite }) };
          if (path === 'users/manager') return { get: async () => ({ exists: Boolean(manager), data: () => manager }) };
          throw new Error('Delivery ledger must not be accessed before manager validation.');
        });
        const dbSpy = vi.spyOn(firebaseAdmin, 'getServerDb').mockReturnValue({ doc } as unknown as ReturnType<typeof firebaseAdmin.getServerDb>);
        try {
          const req = { params: { inviteId: 'inv_person' }, body: { lang: 'vi' }, apiIdentity: identity, header: () => 'invite-attempt-key-123456' } as unknown as Request;
          const res = { destroyed: false, writableEnded: false, status: vi.fn().mockReturnThis(), json: vi.fn() };
          await handleInviteEmail(req, res as unknown as Response);
          expect(res.status).toHaveBeenCalledWith(409);
          expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ code: 'INVITE_MANAGER_INVALID' }));
          expect(doc.mock.calls.map(([path]) => path)).toEqual(['invites/inv_person', 'users/manager']);
        } finally { dbSpy.mockRestore(); }
      }
    } finally { vi.unstubAllEnvs(); }
  });

  it('preserves unassigned invitations, checks the correct management tier and fails closed on a failed lookup', async () => {
    const loadManager = vi.fn().mockResolvedValue({ uid: 'manager', role: 'sales_manager', status: 'ACTIVE' });
    await expect(validateInviteManager({ role: 'sales_executive' }, loadManager)).resolves.toBeUndefined();
    expect(loadManager).not.toHaveBeenCalled();
    await expect(validateInviteManager({ role: 'sales_executive', managerId: 'manager' }, loadManager)).resolves.toBeUndefined();
    await expect(validateInviteManager({ role: 'sales_manager', managerId: 'manager' }, loadManager)).rejects.toMatchObject({ code: 'INVITE_MANAGER_INVALID' });
    loadManager.mockResolvedValue({ uid: 'manager', role: 'executive_director', status: 'ACTIVE' });
    await expect(validateInviteManager({ role: 'sales_manager', managerId: 'manager' }, loadManager)).resolves.toBeUndefined();
    await expect(validateInviteManager({ role: 'super_admin' }, loadManager)).rejects.toMatchObject({ code: 'INVITE_INVALID' });
    loadManager.mockRejectedValue(new Error('Firestore unavailable'));
    await expect(validateInviteManager({ role: 'sales_executive', managerId: 'manager' }, loadManager)).rejects.toMatchObject({ status: 503, code: 'INVITE_MANAGER_UNAVAILABLE' });
  });
});
