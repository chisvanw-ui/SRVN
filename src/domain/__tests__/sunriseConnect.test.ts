import { describe, expect, it } from 'vitest';
import { createInitialSeedState } from '../seedData';
import {
  buildBusinessCardSnapshot,
  canCompleteTaskWithBusinessGuard,
  canUserAccessAttachment,
  canUserAccessThread,
  computeThreadWorkflowProgress,
  extractMentionsFromText,
  sanitizeChatText,
  validateAttachmentUpload,
} from '../connectEngine';
import { SunriseConnectStore } from '../../../server/connectStore';
import type { ChatAttachment, ChatThreadMeta, TeamTask, UserAccount } from '../types';

describe('Sunrise Connect — RBAC, Security, Deduplication & Workflow Guards', () => {
  const seed = createInitialSeedState();
  const ceo = seed.users.find((u) => u.id === 'usr-ceo')!;
  const ops = seed.users.find((u) => u.id === 'usr-ops')!;
  const fin = seed.users.find((u) => u.id === 'usr-fin')!;
  const salesExec = seed.users.find((u) => u.id === 'usr-se')!;

  it('enforces RBAC access on private Finance/Profit channels, 1-on-1 DMs, and multi-tenant isolation', () => {
    const financeThread = seed.chatThreads!.find((t) => t.id === 'finance-approvals')!;
    expect(canUserAccessThread(fin, financeThread)).toBe(true);
    expect(canUserAccessThread(ceo, financeThread)).toBe(true);
    expect(canUserAccessThread(salesExec, financeThread)).toBe(false);

    const dmCeoOps: ChatThreadMeta = {
      id: 'dm:usr-ceo:usr-ops',
      type: 'DM',
      name: 'CEO & Ops',
      participantIds: ['usr-ceo', 'usr-ops'],
    };
    expect(canUserAccessThread(ceo, dmCeoOps)).toBe(true);
    expect(canUserAccessThread(ops, dmCeoOps)).toBe(true);
    expect(canUserAccessThread(salesExec, dmCeoOps)).toBe(false);

    const foreignTenantThread: ChatThreadMeta = {
      id: 'foreign-corp',
      type: 'CHANNEL',
      name: 'foreign',
      companyId: 'competitor-corp',
      visibility: 'PUBLIC',
    };
    expect(canUserAccessThread(ceo, foreignTenantThread)).toBe(false);
  });

  it('sanitizes dangerous URIs & control characters and validates attachment allowlist + size', () => {
    const cleaned = sanitizeChatText('Hello javascript:alert(1) and data:text/html,<script>evil()</script>');
    expect(cleaned).not.toContain('javascript:');
    expect(cleaned).not.toContain('data:text/html');

    expect(validateAttachmentUpload('invoice_01.pdf', 'application/pdf', 250_000).valid).toBe(true);
    expect(validateAttachmentUpload('payload.exe', 'application/octet-stream', 1000).valid).toBe(false);
    expect(validateAttachmentUpload('vector_xss.svg', 'image/svg+xml', 1024).valid).toBe(false);
    expect(validateAttachmentUpload('oversized.pdf', 'application/pdf', 15 * 1024 * 1024).valid).toBe(false);
  });

  it('restricts confidential/finance attachments and redacted business cards based on caller RBAC', () => {
    const financeOnlyAtt: ChatAttachment = {
      id: 'att-fin',
      fileName: 'DebitNote_Profit.pdf',
      mimeType: 'application/pdf',
      fileSizeKb: 120,
      category: 'COMMERCIAL_INVOICE',
      accessLevel: 'FINANCE_ONLY',
      uploadStatus: 'UPLOADED',
    };
    expect(canUserAccessAttachment(fin, financeOnlyAtt)).toBe(true);
    expect(canUserAccessAttachment(salesExec, financeOnlyAtt)).toBe(false);

    const opsWithoutFinance: UserAccount = { ...ops, role: 'pricing_ops' };
    const profitCard = buildBusinessCardSnapshot(
      { type: 'PROFIT_APPROVAL', entityId: 'shp-2', label: 'SR-2026-0102 · Profit', module: 'finance' },
      seed,
      opsWithoutFinance,
      'vi'
    );
    expect(profitCard.restricted).toBe(true);

    const liveQuoteCard = buildBusinessCardSnapshot(
      { type: 'QUOTATION', entityId: 'qt-2', label: 'QT-2026-0412 · Saigon Woodcraft', module: 'quotations' },
      seed,
      salesExec,
      'vi'
    );
    expect(liveQuoteCard.restricted).toBe(false);
    expect(liveQuoteCard.code).toBe('QT-2026-0412');
    expect(liveQuoteCard.customerName).toContain('Saigon Woodcraft');
  });

  it('extracts @mentions accurately across full names and email prefixes', () => {
    const mentioned = extractMentionsFromText(
      'Nhờ @Trần Thảo Linh và @nam.le kiểm tra giúp chứng từ lô SR-2026-0102.',
      seed.users
    );
    expect(mentioned).toContain('usr-ops');
    expect(mentioned).toContain('usr-fin');
  });

  it('enforces server-side idempotency deduplication, policy delete, edit history, private attachment RBAC, and rate limiting', () => {
    const store = new SunriseConnectStore({ qaSeed: true });

    // Unauthorized post to private #finance-approvals must return 403
    const deniedPost = store.sendMessage(salesExec, {
      channel: 'finance-approvals',
      text: 'Trying to access private channel',
    });
    expect(deniedPost.ok).toBe(false);
    if (!deniedPost.ok) expect(deniedPost.status).toBe(403);

    // Retry deduplication via clientMessageId
    const first = store.sendMessage(ops, {
      channel: 'ops-desk',
      text: 'Check VGM seal #12345',
      clientMessageId: 'dedupe-key-991',
    });
    const retry = store.sendMessage(ops, {
      channel: 'ops-desk',
      text: 'Check VGM seal #12345',
      clientMessageId: 'dedupe-key-991',
    });
    expect(first.ok).toBe(true);
    expect(retry.ok).toBe(true);
    if (first.ok && retry.ok) {
      expect(first.duplicate).toBe(false);
      expect(retry.duplicate).toBe(true);
      expect(retry.message.id).toBe(first.message.id);

      // Edit history preservation
      const edited = store.editMessage(ops, first.message.id, 'Check VGM seal #12345 — updated');
      expect(edited.ok).toBe(true);
      if (edited.ok) {
        expect(edited.message.editHistory?.length).toBe(1);
        expect(edited.message.editHistory?.[0].previousText).toBe('Check VGM seal #12345');
      }

      // Policy denies deleting someone else's message by non-admin
      const unauthorizedDel = store.deleteMessage(salesExec, first.message.id);
      expect(unauthorizedDel.ok).toBe(false);
      if (!unauthorizedDel.ok) expect(unauthorizedDel.status).toBe(403);
    }

    // Private FINANCE_ONLY attachment access control
    const finAttSend = store.sendMessage(fin, {
      channel: 'finance-approvals',
      text: 'Attached confidential reconciliation sheet',
      attachments: [
        {
          id: 'att-secret-99',
          fileName: 'Reconciliation_Q4.txt',
          mimeType: 'text/plain',
          fileSizeKb: 1,
          category: 'COMMERCIAL_INVOICE',
          accessLevel: 'FINANCE_ONLY',
          localDataBase64: Buffer.from('Private QA reconciliation original').toString('base64'),
        },
      ],
    });
    expect(finAttSend.ok).toBe(true);
    expect(store.getPrivateAttachment(fin, 'att-secret-99').ok).toBe(true);
    const stolen = store.getPrivateAttachment(salesExec, 'att-secret-99');
    expect(stolen.ok).toBe(false);
    if (!stolen.ok) expect(stolen.status).toBe(403);

    // Rate limiting: >25 messages inside 10s window returns 429
    let rateLimitedStatus: number | null = null;
    for (let i = 0; i < 30; i++) {
      const res = store.sendMessage(salesExec, {
        channel: 'general',
        text: `Burst test ${i}`,
      });
      if (!res.ok && res.status === 429) {
        rateLimitedStatus = 429;
        break;
      }
    }
    expect(rateLimitedStatus).toBe(429);
  });

  it('prevents completing tasks or thread workflows when real business prerequisites are unmet', () => {
    const shp2Thread = seed.chatThreads!.find((t) => t.id === 'shp-sr-2026-0102')!;
    const progressBefore = computeThreadWorkflowProgress(shp2Thread, seed.chatMessages, seed);
    expect(progressBefore.overallPct).toBeLessThan(100);
    expect(progressBefore.blockerReason).toContain('SR-2026-0102');

    const profitTask: TeamTask = {
      id: 'tsk-guard-1',
      title: 'Approve SR-2026-0102 profit',
      description: 'Need Maker-Checker sign-off',
      assigneeId: 'usr-fin',
      assigneeName: 'Lê Hoàng Nam',
      departmentId: 'dept-fin',
      linkedEntity: 'SR-2026-0102',
      taskType: 'APPROVAL_REQUEST',
      priority: 'HIGH',
      status: 'REVIEW',
      dueDate: '2026-12-20',
    };
    const blocked = canCompleteTaskWithBusinessGuard(profitTask, seed, 'vi');
    expect(blocked.allowed).toBe(false);
    expect(blocked.reason).toContain('Maker-Checker');

    // Once SR-2026-0102 has profitApproved = true, task guard allows completion
    const updatedState = {
      ...seed,
      shipments: seed.shipments.map((s) => (s.jobNo === 'SR-2026-0102' ? { ...s, profitApproved: true } : s)),
    };
    expect(canCompleteTaskWithBusinessGuard(profitTask, updatedState, 'vi').allowed).toBe(true);
  });
});
