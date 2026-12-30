import { authenticatedFetch, getStoredDeliveryAttempt, clearStoredDeliveryAttempt, isCompleteEmailDelivery, type EmailDeliveryReceipt } from '../lib/apiClient';
import { auth } from '../lib/firebase';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileText,
  Inbox,
  Mail,
  MailOpen,
  PenSquare,
  Reply,
  Save,
  Search,
  Send,
  Settings2,
  Star,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { useOs } from '../store/OsContext';
import type { EmailFolder, Quotation, WorkspaceEmailMessage } from '../domain/types';
import { calculateQuotationOptionFinancials, formatDisplayMoney } from '../domain/logisticsEngine';
import {
  appendSignature,
  buildGmailUrl,
  buildMailtoUrl,
  buildOutlookUrl,
  loadPersonalEmailPrefs,
  savePersonalEmailPrefs,
  type PersonalEmailPrefs,
  type PreferredMailClient,
} from '../domain/emailPrefs';
import { GlassCard, PrimaryButton, SecondaryButton, SectionHeader } from '../components/ui/GlassPrimitives';

interface SmtpStatus {
  configured: boolean;
  fromAddress: string;
  hostLabel?: string;
}

const FOLDER_META: Array<{ id: EmailFolder | 'STARRED'; labelVi: string; labelEn: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'INBOX', labelVi: 'Hộp thư đến', labelEn: 'Inbox', icon: Inbox },
  { id: 'STARRED', labelVi: 'Gắn sao', labelEn: 'Starred', icon: Star },
  { id: 'SENT', labelVi: 'Đã gửi', labelEn: 'Sent', icon: Send },
  { id: 'DRAFT', labelVi: 'Thư nháp', labelEn: 'Drafts', icon: FileText },
  { id: 'ARCHIVED', labelVi: 'Lưu trữ', labelEn: 'Archive', icon: Archive },
];

const CATEGORY_LABELS: Record<WorkspaceEmailMessage['category'], { vi: string; en: string }> = {
  QUOTATION: { vi: 'Báo giá', en: 'Quotation' },
  PRICING: { vi: 'Giá & Phụ phí', en: 'Pricing' },
  OPERATIONS: { vi: 'Vận hành', en: 'Operations' },
  CUSTOMER: { vi: 'Khách hàng', en: 'Customer' },
  INTERNAL: { vi: 'Nội bộ', en: 'Internal' },
};

function buildQuoteEmailText(quote: Quotation, lang: 'vi' | 'en', senderName: string, company: { displayCurrency: any; usdToCurrency: any; minMarginApprovalPct: number; maxDiscountNoApprovalPct: number; enforceMakerCheckerProfit: boolean; exchangeRatesToUsd: any; baseCurrency: any; companyName: string; legalName: string; taxCode: string; headquarters: string }) {
  const opt = quote.options.find((o) => o.id === quote.selectedOptionId) || quote.options[0];
  if (!opt) return '';
  const fin = calculateQuotationOptionFinancials(opt, quote, company);
  const totalFormatted = formatDisplayMoney(fin.netSellUsd, company.displayCurrency, company.usdToCurrency);
  const modeLabel = quote.mode === 'TRUCKING' || quote.mode === 'INLAND' ? 'Trucking kéo container' : quote.mode;
  const lineSummary = opt.lines
    .map((l) => `- ${l.code}: ${l.description} — ${l.unitSell.toLocaleString('en-US')} ${l.currency} x ${l.quantity}`)
    .join('\n');

  if (lang === 'vi') {
    return [
      `Kính gửi Quý khách hàng ${quote.customerName},`,
      '',
      `Sunrise Logistics trân trọng gửi bảng báo giá ${quote.quoteNo} (${modeLabel}) tuyến ${opt.pol} → ${opt.pod}:`,
      `- Phương thức: ${modeLabel} (${quote.incoterm})`,
      `- Hãng tàu / Vận chuyển: ${opt.carrierName}`,
      `- Thời gian vận chuyển dự kiến: ${opt.transitDays} ngày`,
      `- Hiệu lực đến: ${quote.validUntil}`,
      '',
      'Chi tiết cước & phụ phí chính:',
      lineSummary,
      '',
      `Tổng dự kiến (chưa gồm VAT nếu có): ${totalFormatted}`,
      '',
      'Quý khách cần điều chỉnh lịch xe / lịch tàu hoặc bổ sung phụ phí (LOLO, hạ tầng, chờ xe...), vui lòng phản hồi trực tiếp email này.',
      '',
      'Trân trọng,',
      senderName,
      company.companyName,
    ].join('\n');
  }

  return [
    `Dear ${quote.customerName},`,
    '',
    `Please find quotation ${quote.quoteNo} (${modeLabel}) for ${opt.pol} → ${opt.pod}:`,
    `- Mode: ${modeLabel} (${quote.incoterm})`,
    `- Carrier: ${opt.carrierName}`,
    `- Transit Time: ${opt.transitDays} days`,
    `- Valid Until: ${quote.validUntil}`,
    '',
    'Key Freight & Surcharge Breakdown:',
    lineSummary,
    '',
    `Estimated Total: ${totalFormatted}`,
    '',
    'Best regards,',
    senderName,
    company.companyName,
  ].join('\n');
}

const PREFERRED_CLIENT_LABELS: Record<PreferredMailClient, string> = {
  GMAIL: 'Gmail Web',
  OUTLOOK: 'Outlook Web',
  MAILTO: 'Mail app',
};

export const EmailModule: React.FC = () => {
  const {
    state,
    currentUser,
    lang,
    pendingEmailDraft,
    clearPendingEmailDraft,
    saveWorkspaceEmail,
    updateWorkspaceEmail,
    deleteWorkspaceEmail,
    pushToast,
  } = useOs();

  const emails = useMemo(() => state.emails || [], [state.emails]);
  const [folder, setFolder] = useState<EmailFolder | 'STARRED'>('INBOX');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | WorkspaceEmailMessage['category']>('ALL');
  const [selectedId, setSelectedId] = useState<string>(emails[0]?.id || '');
  const [composing, setComposing] = useState(false);
  const [editingDraftId, setEditingDraftId] = useState<string | undefined>(undefined);
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);
  const mountedRef = useRef(false);
  const actorIdentityRef = useRef(currentUser.id);
  actorIdentityRef.current = currentUser.id;
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);
  const [smtpStatus, setSmtpStatus] = useState<SmtpStatus | null>(null);
  const [lastFallback, setLastFallback] = useState<{ to: string; cc: string; subject: string; body: string } | null>(null);
  const [personalPrefs, setPersonalPrefs] = useState<PersonalEmailPrefs>(() =>
    loadPersonalEmailPrefs(currentUser.id, currentUser)
  );
  const [prefsDraft, setPrefsDraft] = useState<PersonalEmailPrefs>(() =>
    loadPersonalEmailPrefs(currentUser.id, currentUser)
  );
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    const loaded = loadPersonalEmailPrefs(currentUser.id, currentUser);
    setPersonalPrefs(loaded);
    setPrefsDraft(loaded);
  }, [currentUser]);

  const handleSavePrefs = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned: PersonalEmailPrefs = {
      senderName: prefsDraft.senderName.trim() || currentUser.name,
      senderEmail: prefsDraft.senderEmail.trim() || currentUser.email,
      ccDefault: prefsDraft.ccDefault.trim(),
      preferredClient: prefsDraft.preferredClient,
      signature: prefsDraft.signature,
    };
    setPersonalPrefs(cleaned);
    setPrefsDraft(cleaned);
    savePersonalEmailPrefs(currentUser.id, cleaned);
    setSettingsOpen(false);
    pushToast({
      title: lang === 'vi' ? 'Đã lưu thiết lập email cá nhân' : 'Personal email preferences saved',
      tone: 'success',
    });
  };

  const [form, setForm] = useState({
    to: '',
    cc: '',
    subject: '',
    body: '',
    category: 'CUSTOMER' as WorkspaceEmailMessage['category'],
    linkedQuoteId: '',
    linkedCustomerId: '',
  });

  useEffect(() => {
    let active = true;
    authenticatedFetch('/api/email/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data) setSmtpStatus(data as SmtpStatus);
      })
      .catch(() => {
        if (active) setSmtpStatus({ configured: false, fromAddress: '', hostLabel: '' });
      });
    return () => {
      active = false;
    };
  }, []);

  // Receive compose seed from Quotations or Dashboard shortcuts
  useEffect(() => {
    if (!pendingEmailDraft) return;
    const baseBody = pendingEmailDraft.body || '';
    setForm({
      to: pendingEmailDraft.to || '',
      cc: pendingEmailDraft.cc || personalPrefs.ccDefault || '',
      subject: pendingEmailDraft.subject || '',
      body: appendSignature(baseBody, personalPrefs.signature),
      category: pendingEmailDraft.category || 'QUOTATION',
      linkedQuoteId: pendingEmailDraft.linkedQuoteId || '',
      linkedCustomerId: pendingEmailDraft.linkedCustomerId || '',
    });
    setEditingDraftId(undefined);
    setLastFallback(null);
    setComposing(true);
    clearPendingEmailDraft();
  }, [clearPendingEmailDraft, pendingEmailDraft, personalPrefs.ccDefault, personalPrefs.signature]);

  const counts = useMemo(() => {
    return {
      INBOX: emails.filter((e) => e.folder === 'INBOX' && !e.isRead).length,
      STARRED: emails.filter((e) => e.isStarred).length,
      SENT: emails.filter((e) => e.folder === 'SENT').length,
      DRAFT: emails.filter((e) => e.folder === 'DRAFT').length,
      ARCHIVED: emails.filter((e) => e.folder === 'ARCHIVED').length,
    };
  }, [emails]);

  const filteredEmails = useMemo(() => {
    const q = search.trim().toLowerCase();
    return emails
      .filter((e) => {
        if (folder === 'STARRED') return e.isStarred;
        return e.folder === folder;
      })
      .filter((e) => categoryFilter === 'ALL' || e.category === categoryFilter)
      .filter(
        (e) =>
          !q ||
          e.subject.toLowerCase().includes(q) ||
          e.fromName.toLowerCase().includes(q) ||
          e.fromEmail.toLowerCase().includes(q) ||
          e.to.some((t) => t.toLowerCase().includes(q)) ||
          e.body.toLowerCase().includes(q)
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [categoryFilter, emails, folder, search]);

  const selectedEmail = useMemo(
    () => filteredEmails.find((e) => e.id === selectedId) || filteredEmails[0] || null,
    [filteredEmails, selectedId]
  );

  const openNewCompose = () => {
    setForm({
      to: '',
      cc: personalPrefs.ccDefault || '',
      subject: '',
      body: appendSignature('', personalPrefs.signature),
      category: 'CUSTOMER',
      linkedQuoteId: '',
      linkedCustomerId: '',
    });
    setEditingDraftId(undefined);
    setLastFallback(null);
    setComposing(true);
  };

  const handleSelectEmail = (email: WorkspaceEmailMessage) => {
    setComposing(false);
    setSelectedId(email.id);
    if (!email.isRead) {
      updateWorkspaceEmail(email.id, { isRead: true });
    }
  };

  const handleReply = (email: WorkspaceEmailMessage) => {
    const sigBlock = personalPrefs.signature.trim() ? `\n\n--\n${personalPrefs.signature.trim()}` : '';
    setForm({
      to: email.folder === 'SENT' ? email.to.join(', ') : email.fromEmail,
      cc: (email.cc || []).join(', ') || personalPrefs.ccDefault || '',
      subject: email.subject.startsWith('Re:') ? email.subject : `Re: ${email.subject}`,
      body: `${sigBlock}\n\n---\n${email.fromName} <${email.fromEmail}>:\n${email.body}`,
      category: email.category,
      linkedQuoteId: email.linkedQuoteId || '',
      linkedCustomerId: email.linkedCustomerId || '',
    });
    setEditingDraftId(undefined);
    setLastFallback(null);
    setComposing(true);
  };

  const handleApplyQuote = (quoteId: string) => {
    const q = state.quotations.find((x) => x.id === quoteId);
    if (!q) return;
    const customer = state.customers.find((c) => c.id === q.customerId);
    const body = appendSignature(
      buildQuoteEmailText(q, lang, personalPrefs.senderName || currentUser.name, state.company),
      personalPrefs.signature
    );
    const opt = q.options.find((o) => o.id === q.selectedOptionId) || q.options[0];
    const customerEmail = q.customerEmail || customer?.contacts[0]?.email || '';
    setForm((prev) => ({
      ...prev,
      to: customerEmail || prev.to,
      cc: prev.cc || personalPrefs.ccDefault || '',
      subject: `Báo giá ${q.quoteNo}: ${opt ? `${opt.pol} → ${opt.pod}` : q.mode} (${q.customerName})`,
      body,
      category: 'QUOTATION',
      linkedQuoteId: q.id,
      linkedCustomerId: q.customerId,
    }));
  };

  const handleApplyTemplate = (tpl: 'TRUCKING_QUOTE' | 'FOLLOW_UP' | 'SURCHARGE_UPDATE') => {
    const sender = personalPrefs.senderName || currentUser.name;
    if (tpl === 'TRUCKING_QUOTE') {
      const body = [
        'Kính gửi Quý khách hàng,',
        '',
        'Sunrise Logistics xin gửi bảng giá kéo container (Trucking) dự kiến như sau:',
        '- Cước kéo cont 40HC (Bình Dương ↔ Cát Lái): 4.650.000 VNĐ/chuyến',
        '- Phí nâng hạ container (LOLO): 1.050.000 VNĐ/cont',
        '- Phí cơ sở hạ tầng cảng TP.HCM: 500.000 VNĐ/cont',
        '- Phụ phí nhiên liệu (dầu DO): 550.000 VNĐ/cont',
        '- Phí cầu đường BOT: 300.000 VNĐ/cont',
        '- Miễn phí chờ xe tại kho: 4 giờ (phát sinh: 220.000 VNĐ/giờ)',
        '',
        'Giá trên chưa bao gồm VAT. Vui lòng phản hồi để chúng tôi giữ xe sớm nhất.',
        '',
        `Trân trọng,\n${sender}`,
      ].join('\n');
      setForm((prev) => ({
        ...prev,
        subject: prev.subject || 'Báo giá cước Trucking kéo container & phụ phí liên quan',
        category: 'QUOTATION',
        body: appendSignature(body, personalPrefs.signature),
      }));
    } else if (tpl === 'FOLLOW_UP') {
      const body = [
        'Chào Anh/Chị,',
        '',
        'Mình xin phép hỏi thăm kế hoạch xuất/nhập hàng tuần này của bên mình ạ.',
        'Nếu cần cập nhật lại cước biển hoặc phụ phí Trucking (LOLO, lưu moóc, dầu DO...), Anh/Chị báo lại để bên mình giữ chỗ và tối ưu chi phí tốt nhất nhé.',
        '',
        `Trân trọng,\n${sender}`,
      ].join('\n');
      setForm((prev) => ({
        ...prev,
        subject: prev.subject || 'Theo dõi phản hồi báo giá vận chuyển từ Sunrise Logistics',
        category: 'CUSTOMER',
        body: appendSignature(body, personalPrefs.signature),
      }));
    } else {
      const body = [
        'Kính gửi Quý đối tác,',
        '',
        'Sunrise Logistics xin cập nhật bảng phụ phí Trucking áp dụng cho các chuyến kéo container nội địa mới nhất:',
        '- Phụ phí dầu DO (FUEL): điều chỉnh theo chu kỳ giá nhiên liệu thực tế',
        '- Phí nâng hạ LOLO / Hạ tầng cảng: theo biểu phí cảng hiện hành',
        '- Phí chờ xe / lưu rơ-moóc: tính theo hóa đơn phát sinh thực tế',
        '',
        `Trân trọng,\n${sender}`,
      ].join('\n');
      setForm((prev) => ({
        ...prev,
        subject: prev.subject || 'Thông báo cập nhật phụ phí Trucking & nhiên liệu mới nhất',
        category: 'PRICING',
        body: appendSignature(body, personalPrefs.signature),
      }));
    }
  };

  const handleSaveDraft = () => {
    const recipients = form.to.split(/[,;\s]+/).map((s) => s.trim()).filter(Boolean);
    const saved = saveWorkspaceEmail({
      id: editingDraftId,
      folder: 'DRAFT',
      subject: form.subject.trim() || (lang === 'vi' ? '(Không tiêu đề)' : '(No subject)'),
      to: recipients,
      cc: form.cc.split(/[,;\s]+/).map((s) => s.trim()).filter(Boolean),
      body: form.body,
      isRead: true,
      isStarred: false,
      category: form.category,
      linkedQuoteId: form.linkedQuoteId || undefined,
      linkedCustomerId: form.linkedCustomerId || undefined,
      deliveryMode: 'DRAFT',
    });
    setEditingDraftId(saved.id);
    setFolder('DRAFT');
    setSelectedId(saved.id);
    pushToast({ title: lang === 'vi' ? 'Đã lưu thư nháp' : 'Draft saved', tone: 'info' });
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sendingRef.current) return;
    const toList = form.to.split(/[,;\s]+/).map((s) => s.trim()).filter(Boolean);
    const ccList = form.cc.split(/[,;\s]+/).map((s) => s.trim()).filter(Boolean);
    if (toList.length === 0 || !form.subject.trim() || !form.body.trim()) {
      pushToast({
        title: lang === 'vi' ? 'Vui lòng nhập người nhận, tiêu đề và nội dung email' : 'Please complete recipient, subject, and body',
        tone: 'error',
      });
      return;
    }
    const sessionUser = auth.currentUser;
    const actorId = currentUser.id;
    const isCurrentRequest = () => mountedRef.current && actorIdentityRef.current === actorId &&
      sessionUser !== null && auth.currentUser === sessionUser && sessionUser.uid === actorId;
    if (!isCurrentRequest()) return;
    const payload = {
      to: toList,
      cc: ccList,
      replyTo: currentUser.email,
      subject: form.subject.trim(),
      body: form.body.trim(),
      confirmed: true,
    };
    const deliveryStorageKey = `sunrise_email_delivery:${actorId}`;
    sendingRef.current = true;
    setSending(true);
    try {
      const attempt = await getStoredDeliveryAttempt(deliveryStorageKey, payload);
      if (!isCurrentRequest()) return;
      const resp = await authenticatedFetch('/api/email/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': attempt.key },
        body: JSON.stringify(payload),
      });
      const result = (await resp.json()) as EmailDeliveryReceipt;
      if (!isCurrentRequest()) return;
      if (!resp.ok || !result.ok) {
        throw new Error(result.error || (lang === 'vi' ? 'SMTP chưa xác nhận gửi email.' : 'SMTP has not confirmed this email.'));
      }
      const accepted = new Set((result.accepted || []).map((email) => email.toLowerCase()));
      const complete = isCompleteEmailDelivery(result, [...toList, ...ccList]);
      const existing = result.messageId ? emails.find((email) => email.smtpMessageId === result.messageId) : undefined;
      const sent = existing || saveWorkspaceEmail({
        id: editingDraftId || `smtp-${attempt.key}`,
        folder: 'SENT',
        subject: form.subject.trim(),
        to: toList.filter((email) => accepted.has(email.toLowerCase())),
        cc: ccList.filter((email) => accepted.has(email.toLowerCase())),
        body: form.body.trim(),
        isRead: true,
        isStarred: false,
        category: form.category,
        linkedQuoteId: form.linkedQuoteId || undefined,
        linkedCustomerId: form.linkedCustomerId || undefined,
        deliveryMode: 'SMTP',
        smtpMessageId: result.messageId,
      });
      setFolder('SENT');
      setSelectedId(sent.id);
      setLastFallback(null);
      if (complete) {
        setComposing(false);
        clearStoredDeliveryAttempt(deliveryStorageKey, attempt);
        pushToast({ title: lang === 'vi' ? 'Máy chủ SMTP đã nhận email' : 'SMTP server accepted the email', tone: 'success' });
      } else {
        // Keep both the form and key. Unchanged retries replay the partial receipt;
        // changing recipients is an explicit new delivery operation.
        setEditingDraftId(undefined);
        const rejected = result.rejected || [];
        pushToast({
          title: lang === 'vi'
            ? `SMTP chưa chấp nhận đầy đủ người nhận${rejected.length ? `: ${rejected.join(', ')}` : ''}. Chỉ sửa người nhận để gửi mới tới các địa chỉ chưa nhận.`
            : `SMTP did not accept every recipient${rejected.length ? `: ${rejected.join(', ')}` : ''}. Change recipients to send a new message only to those not accepted.`,
          tone: 'warning',
        });
      }
    } catch (error) {
      // A late response must not insert another user's message into the current workspace.
      if (!isCurrentRequest()) return;
      const savedDraft = saveWorkspaceEmail({
        id: editingDraftId,
        folder: 'DRAFT',
        subject: form.subject.trim(),
        to: toList,
        cc: ccList,
        body: form.body.trim(),
        isRead: true,
        isStarred: false,
        category: form.category,
        linkedQuoteId: form.linkedQuoteId || undefined,
        linkedCustomerId: form.linkedCustomerId || undefined,
        deliveryMode: 'DRAFT',
      });
      setEditingDraftId(savedDraft.id);
      setSelectedId(savedDraft.id);
      setFolder('DRAFT');
      setLastFallback(null);
      pushToast({
        title: lang === 'vi'
          ? `Đã giữ thư nháp. ${error instanceof Error ? error.message : 'Chưa xác nhận được việc gửi.'} Thử lại tại đây để kiểm tra cùng yêu cầu gửi.`
          : `Draft preserved. ${error instanceof Error ? error.message : 'Delivery is unconfirmed.'} Retry here to check the same delivery request.`,
        tone: 'warning',
      });
    } finally {
      sendingRef.current = false;
      if (mountedRef.current) setSending(false);
    }
  };

  const handleCopyBody = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      pushToast({ title: lang === 'vi' ? 'Đã sao chép nội dung email' : 'Copied email content', tone: 'success' });
    } catch {
      pushToast({ title: lang === 'vi' ? 'Không thể sao chép tự động' : 'Copy failed', tone: 'error' });
    }
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        title={lang === 'vi' ? 'Email Công Việc & Gửi Báo Giá' : 'Workspace Email & Quote Mailer'}
        subtitle={
          lang === 'vi'
            ? 'Soạn, quản lý hộp thư khách hàng, chèn nhanh báo giá & phụ phí Trucking ngay trong phần mềm.'
            : 'Manage client correspondence, insert quotations & Trucking surcharges, and send right inside the app.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {smtpStatus?.configured
                ? (lang === 'vi' ? `SMTP sẵn sàng (${smtpStatus.fromAddress})` : `SMTP ready (${smtpStatus.fromAddress})`)
                : lang === 'vi'
                ? `Mặc định: ${PREFERRED_CLIENT_LABELS[personalPrefs.preferredClient]}`
                : `Default: ${PREFERRED_CLIENT_LABELS[personalPrefs.preferredClient]}`}
            </span>
            <SecondaryButton
              size="sm"
              onClick={() => {
                setPrefsDraft(personalPrefs);
                setSettingsOpen((prev) => !prev);
              }}
            >
              <Settings2 className="w-4 h-4" />
              {lang === 'vi' ? 'Thiết lập cá nhân' : 'Personal Setup'}
            </SecondaryButton>
            <PrimaryButton size="sm" onClick={openNewCompose}>
              <PenSquare className="w-4 h-4" />
              {lang === 'vi' ? 'Soạn Email' : 'Compose'}
            </PrimaryButton>
          </div>
        }
      />

      {settingsOpen && (
        <GlassCard padding="lg" className="space-y-4 text-xs">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Settings2 className="w-4 h-4 text-blue-600" />
                {lang === 'vi' ? 'Thiết lập Email cá nhân' : 'Personal Email Setup'}
              </h3>
              <p className="mt-1 text-[11.5px] text-slate-500 dark:text-slate-400">
                {lang === 'vi'
                  ? 'Chỉ cần vài giây cho mỗi tài khoản, không cần mật khẩu hay API key — tự động điền tên, CC và chữ ký khi soạn mail.'
                  : 'Quick per-user setup with no password or API key required — auto-fills your name, default CC, and signature.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Close email settings"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleSavePrefs} className="space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div>
                <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'vi' ? 'Tên hiển thị' : 'Sender name'}
                </label>
                <input
                  value={prefsDraft.senderName}
                  onChange={(e) => setPrefsDraft({ ...prefsDraft, senderName: e.target.value })}
                  placeholder={currentUser.name}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'vi' ? 'Email công việc (Reply-To)' : 'Work email (Reply-To)'}
                </label>
                <input
                  type="email"
                  value={prefsDraft.senderEmail}
                  onChange={(e) => setPrefsDraft({ ...prefsDraft, senderEmail: e.target.value })}
                  placeholder={currentUser.email}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'vi' ? 'CC mặc định' : 'Default CC'}
                </label>
                <input
                  value={prefsDraft.ccDefault}
                  onChange={(e) => setPrefsDraft({ ...prefsDraft, ccDefault: e.target.value })}
                  placeholder="pricing@company.com"
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'vi' ? 'Ứng dụng mail ưa thích' : 'Preferred mail app'}
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['GMAIL', 'OUTLOOK', 'MAILTO'] as PreferredMailClient[]).map((client) => {
                    const active = prefsDraft.preferredClient === client;
                    return (
                      <button
                        key={client}
                        type="button"
                        onClick={() => setPrefsDraft({ ...prefsDraft, preferredClient: client })}
                        className={`min-h-[34px] px-1.5 py-1.5 rounded-xl border text-[11px] font-semibold transition cursor-pointer ${
                          active
                            ? 'border-blue-600 bg-blue-600 text-white'
                            : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100/70 dark:hover:bg-slate-800/70'
                        }`}
                      >
                        {client === 'GMAIL' ? 'Gmail' : client === 'OUTLOOK' ? 'Outlook' : 'Mail'}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div>
              <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                {lang === 'vi' ? 'Chữ ký tự động' : 'Email signature'}
              </label>
              <textarea
                rows={2}
                value={prefsDraft.signature}
                onChange={(e) => setPrefsDraft({ ...prefsDraft, signature: e.target.value })}
                placeholder={lang === 'vi' ? 'Tên · Chức vụ · Số điện thoại' : 'Name · Title · Phone'}
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none leading-relaxed"
              />
            </div>

            <div className="flex justify-end gap-2">
              <SecondaryButton type="button" size="sm" onClick={() => setSettingsOpen(false)}>
                {lang === 'vi' ? 'Đóng' : 'Cancel'}
              </SecondaryButton>
              <PrimaryButton type="submit" size="sm">
                <Save className="w-3.5 h-3.5" />
                {lang === 'vi' ? 'Lưu thiết lập' : 'Save Settings'}
              </PrimaryButton>
            </div>
          </form>
        </GlassCard>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-[600px]">
        {/* Left Folder Sidebar */}
        <GlassCard className="lg:col-span-2 flex flex-col gap-1" padding="sm">
          {FOLDER_META.map((f) => {
            const Icon = f.icon;
            const active = folder === f.id;
            const count = counts[f.id];
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  setFolder(f.id);
                  setComposing(false);
                }}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-[13px] font-medium transition cursor-pointer ${
                  active
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{lang === 'vi' ? f.labelVi : f.labelEn}</span>
                </span>
                {count > 0 && (
                  <span
                    className={`text-[11px] font-semibold tabular-nums ${
                      active ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}

          <div className="mt-4 pt-3 border-t border-slate-200/80 dark:border-slate-800 space-y-1.5">
            <p className="px-2 text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
              {lang === 'vi' ? 'Lọc chủ đề' : 'Categories'}
            </p>
            <button
              type="button"
              onClick={() => setCategoryFilter('ALL')}
              className={`w-full text-left px-3 py-1.5 rounded-lg text-xs cursor-pointer ${
                categoryFilter === 'ALL'
                  ? 'bg-slate-200/80 dark:bg-slate-800 font-semibold text-slate-900 dark:text-white'
                  : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800/50'
              }`}
            >
              {lang === 'vi' ? 'Tất cả chủ đề' : 'All categories'}
            </button>
            {(Object.keys(CATEGORY_LABELS) as WorkspaceEmailMessage['category'][]).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`w-full text-left px-3 py-1.5 rounded-lg text-xs cursor-pointer ${
                  categoryFilter === cat
                    ? 'bg-slate-200/80 dark:bg-slate-800 font-semibold text-slate-900 dark:text-white'
                    : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800/50'
                }`}
              >
                {CATEGORY_LABELS[cat][lang]}
              </button>
            ))}
          </div>
        </GlassCard>

        {/* Middle Message List */}
        <GlassCard className="lg:col-span-4 flex flex-col overflow-hidden" padding="none">
          <div className="p-3 border-b border-slate-200/80 dark:border-slate-800">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={lang === 'vi' ? 'Tìm tiêu đề, người gửi, nội dung...' : 'Search subject, sender...'}
                className="w-full pl-9 pr-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>

          <div className="divide-y divide-slate-200/70 dark:divide-slate-800/80 overflow-y-auto max-h-[620px]">
            {filteredEmails.length === 0 ? (
              <div className="py-12 px-4 text-center text-xs text-slate-500">
                <MailOpen className="w-7 h-7 mx-auto mb-2 text-slate-300 dark:text-slate-600" />
                {lang === 'vi' ? 'Không có email nào trong mục này.' : 'No messages in this folder.'}
              </div>
            ) : (
              filteredEmails.map((em) => {
                const active = !composing && selectedEmail?.id === em.id;
                const dateLabel = em.createdAt.slice(5, 10).split('-').reverse().join('/');
                return (
                  <button
                    key={em.id}
                    type="button"
                    onClick={() => handleSelectEmail(em)}
                    className={`w-full text-left px-4 py-3.5 transition cursor-pointer ${
                      active
                        ? 'bg-blue-50/80 dark:bg-blue-950/35'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className={`text-xs truncate ${!em.isRead ? 'font-bold text-slate-900 dark:text-white' : 'font-medium text-slate-700 dark:text-slate-300'}`}>
                        {em.folder === 'SENT' ? `${lang === 'vi' ? 'Tới' : 'To'}: ${em.to[0] || ''}` : em.fromName}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-[11px] tabular-nums text-slate-400">{dateLabel}</span>
                        <Star
                          className={`w-3.5 h-3.5 ${
                            em.isStarred ? 'fill-amber-400 text-amber-400' : 'text-slate-300 dark:text-slate-600'
                          }`}
                        />
                      </div>
                    </div>
                    <p className={`mt-1 text-[13px] truncate ${!em.isRead ? 'font-semibold text-slate-900 dark:text-white' : 'text-slate-700 dark:text-slate-300'}`}>
                      {em.subject}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 line-clamp-1">
                      {em.body.replace(/\s+/g, ' ')}
                    </p>
                    <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-400">
                      <span>{CATEGORY_LABELS[em.category][lang]}</span>
                      {em.deliveryMode === 'SMTP' && <span className="text-emerald-600 dark:text-emerald-400 font-medium">SMTP</span>}
                      {em.deliveryMode === 'MAILTO_FALLBACK' && <span className="text-amber-600 dark:text-amber-400 font-medium">Chờ gửi ngoài</span>}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </GlassCard>

        {/* Right Reading or Compose Pane */}
        <GlassCard className="lg:col-span-6 flex flex-col" padding="lg">
          {composing ? (
            <form onSubmit={handleSend} className="space-y-3.5 flex-1 flex flex-col">
              <div className="flex items-center justify-between pb-3 border-b border-slate-200/80 dark:border-slate-800">
                <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Mail className="w-4 h-4 text-blue-600" />
                  {lang === 'vi' ? 'Soạn Email Mới' : 'Compose New Email'}
                </h3>
                <button
                  type="button"
                  onClick={() => setComposing(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  aria-label="Close composer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Quick Insert Tools */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                <select
                  value={form.linkedQuoteId}
                  onChange={(e) => handleApplyQuote(e.target.value)}
                  className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                >
                  <option value="">{lang === 'vi' ? '— Chèn nhanh từ Báo giá —' : '— Insert from Quotation —'}</option>
                  {state.quotations.map((q) => (
                    <option key={q.id} value={q.id}>
                      {q.quoteNo} · {q.customerName}
                    </option>
                  ))}
                </select>
                <div className="flex flex-wrap gap-1.5 items-center">
                  <button
                    type="button"
                    onClick={() => handleApplyTemplate('TRUCKING_QUOTE')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium border border-amber-300/70 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 hover:bg-amber-100 cursor-pointer"
                  >
                    <Truck className="w-3 h-3" /> {lang === 'vi' ? 'Mẫu Trucking' : 'Trucking'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApplyTemplate('FOLLOW_UP')}
                    className="px-2.5 py-1.5 rounded-lg text-[11px] font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 cursor-pointer"
                  >
                    {lang === 'vi' ? 'Hỏi thăm' : 'Follow-up'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleApplyTemplate('SURCHARGE_UPDATE')}
                    className="px-2.5 py-1.5 rounded-lg text-[11px] font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 cursor-pointer"
                  >
                    {lang === 'vi' ? 'Phụ phí mới' : 'Surcharges'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    {lang === 'vi' ? 'Người nhận (To)' : 'To'}
                  </label>
                  <input
                    value={form.to}
                    onChange={(e) => setForm({ ...form, to: e.target.value })}
                    placeholder="client@company.com"
                    list="crm-email-suggestions"
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <datalist id="crm-email-suggestions">
                    {state.customers
                      .filter((c) => c.contacts[0]?.email)
                      .map((c) => (
                        <option key={c.id} value={c.contacts[0].email}>{c.companyName}</option>
                      ))}
                  </datalist>
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">CC</label>
                  <input
                    value={form.cc}
                    onChange={(e) => setForm({ ...form, cc: e.target.value })}
                    placeholder="pricing@sunriselogistics.vn"
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    {lang === 'vi' ? 'Tiêu đề' : 'Subject'}
                  </label>
                  <input
                    value={form.subject}
                    onChange={(e) => setForm({ ...form, subject: e.target.value })}
                    placeholder={lang === 'vi' ? 'VD: Báo giá cước Trucking Bình Dương → Cát Lái' : 'Subject line'}
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    {lang === 'vi' ? 'Phân loại' : 'Category'}
                  </label>
                  <select
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value as WorkspaceEmailMessage['category'] })}
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                  >
                    {(Object.keys(CATEGORY_LABELS) as WorkspaceEmailMessage['category'][]).map((cat) => (
                      <option key={cat} value={cat}>{CATEGORY_LABELS[cat][lang]}</option>
                    ))}
                  </select>
                </div>
              </div>

              <textarea
                value={form.body}
                onChange={(e) => setForm({ ...form, body: e.target.value })}
                rows={10}
                placeholder={lang === 'vi' ? 'Nhập nội dung email...' : 'Write your message...'}
                className="flex-1 w-full px-3.5 py-2.5 rounded-xl text-[13px] leading-relaxed bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
              />

              {lastFallback && (
                <div className="rounded-xl border border-blue-200 dark:border-blue-800/70 bg-blue-50/70 dark:bg-blue-950/30 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="flex items-center gap-2 text-blue-900 dark:text-blue-200">
                    <Mail className="w-4 h-4 shrink-0" />
                    {lang === 'vi'
                      ? 'Đã lưu vào lịch sử — chọn ứng dụng mail ưa thích để gửi ngay:'
                      : 'Saved to history — choose your preferred mail app to send:'}
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={buildGmailUrl(lastFallback.to, lastFallback.cc, lastFallback.subject, lastFallback.body)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border font-semibold transition ${
                        personalPrefs.preferredClient === 'GMAIL'
                          ? 'bg-blue-600 border-blue-600 text-white'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      Gmail Web <ExternalLink className="w-3 h-3" />
                    </a>
                    <a
                      href={buildOutlookUrl(lastFallback.to, lastFallback.cc, lastFallback.subject, lastFallback.body)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border font-semibold transition ${
                        personalPrefs.preferredClient === 'OUTLOOK'
                          ? 'bg-blue-600 border-blue-600 text-white'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      Outlook Web <ExternalLink className="w-3 h-3" />
                    </a>
                    <a
                      href={buildMailtoUrl(lastFallback.to, lastFallback.cc, lastFallback.subject, lastFallback.body)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border font-semibold transition ${
                        personalPrefs.preferredClient === 'MAILTO'
                          ? 'bg-blue-600 border-blue-600 text-white'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      Mail app <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <div className="flex items-center gap-2">
                  <SecondaryButton type="button" size="sm" onClick={handleSaveDraft}>
                    {lang === 'vi' ? 'Lưu nháp' : 'Save Draft'}
                  </SecondaryButton>
                  <SecondaryButton type="button" size="sm" onClick={() => handleCopyBody(form.body)}>
                    <Copy className="w-3.5 h-3.5" /> {lang === 'vi' ? 'Sao chép' : 'Copy'}
                  </SecondaryButton>
                </div>
                <PrimaryButton type="submit" size="sm" disabled={sending}>
                  <Send className="w-3.5 h-3.5" />
                  {sending ? (lang === 'vi' ? 'Đang gửi...' : 'Sending...') : lang === 'vi' ? 'Gửi Email' : 'Send Email'}
                </PrimaryButton>
              </div>
            </form>
          ) : selectedEmail ? (
            <div className="space-y-4 flex-1 flex flex-col">
              <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-200/80 dark:border-slate-800">
                <div className="space-y-1 min-w-0">
                  <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white leading-snug">
                    {selectedEmail.subject}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    <span className="font-semibold">{selectedEmail.fromName}</span>{' '}
                    <span className="text-slate-400">&lt;{selectedEmail.fromEmail}&gt;</span>
                  </p>
                  <p className="text-xs text-slate-500">
                    {lang === 'vi' ? 'Tới' : 'To'}: {selectedEmail.to.join(', ')}
                    {selectedEmail.cc && selectedEmail.cc.length > 0 ? ` · CC: ${selectedEmail.cc.join(', ')}` : ''}
                  </p>
                  <p className="text-[11px] tabular-nums text-slate-400">
                    {new Date(selectedEmail.createdAt).toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-US')}
                    {' · '}
                    {CATEGORY_LABELS[selectedEmail.category][lang]}
                    {selectedEmail.deliveryMode === 'SMTP' ? ' · Đã gửi qua SMTP' : ''}
                  </p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => updateWorkspaceEmail(selectedEmail.id, { isStarred: !selectedEmail.isStarred })}
                    className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    title={lang === 'vi' ? 'Gắn sao' : 'Star'}
                  >
                    <Star className={`w-4 h-4 ${selectedEmail.isStarred ? 'fill-amber-400 text-amber-400' : 'text-slate-400'}`} />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      updateWorkspaceEmail(selectedEmail.id, { folder: 'ARCHIVED' });
                      pushToast({ title: lang === 'vi' ? 'Đã lưu trữ email' : 'Archived', tone: 'info' });
                    }}
                    className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    title={lang === 'vi' ? 'Lưu trữ' : 'Archive'}
                  >
                    <Archive className="w-4 h-4 text-slate-500" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      deleteWorkspaceEmail(selectedEmail.id);
                      pushToast({ title: lang === 'vi' ? 'Đã xóa email' : 'Deleted', tone: 'info' });
                    }}
                    className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                    title={lang === 'vi' ? 'Xóa' : 'Delete'}
                  >
                    <Trash2 className="w-4 h-4 text-rose-500" />
                  </button>
                </div>
              </div>

              <div className="flex-1 text-[13.5px] leading-relaxed text-slate-700 dark:text-slate-200 whitespace-pre-line">
                {selectedEmail.body}
              </div>

              <div className="pt-4 border-t border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <PrimaryButton size="sm" onClick={() => handleReply(selectedEmail)}>
                    <Reply className="w-3.5 h-3.5" /> {lang === 'vi' ? 'Trả lời' : 'Reply'}
                  </PrimaryButton>
                  <SecondaryButton size="sm" onClick={() => handleCopyBody(selectedEmail.body)}>
                    <Copy className="w-3.5 h-3.5" /> {lang === 'vi' ? 'Sao chép' : 'Copy'}
                  </SecondaryButton>
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <a
                    href={buildGmailUrl(
                      selectedEmail.folder === 'SENT' ? selectedEmail.to.join(', ') : selectedEmail.fromEmail,
                      '',
                      selectedEmail.subject,
                      selectedEmail.body
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`inline-flex items-center gap-1 hover:underline ${
                      personalPrefs.preferredClient === 'GMAIL'
                        ? 'text-blue-600 dark:text-blue-400 font-semibold'
                        : 'text-slate-600 dark:text-slate-300 font-medium'
                    }`}
                  >
                    Gmail <ExternalLink className="w-3 h-3" />
                  </a>
                  <span className="text-slate-300">·</span>
                  <a
                    href={buildOutlookUrl(
                      selectedEmail.folder === 'SENT' ? selectedEmail.to.join(', ') : selectedEmail.fromEmail,
                      '',
                      selectedEmail.subject,
                      selectedEmail.body
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`inline-flex items-center gap-1 hover:underline ${
                      personalPrefs.preferredClient === 'OUTLOOK'
                        ? 'text-blue-600 dark:text-blue-400 font-semibold'
                        : 'text-slate-600 dark:text-slate-300 font-medium'
                    }`}
                  >
                    Outlook <ExternalLink className="w-3 h-3" />
                  </a>
                  <span className="text-slate-300">·</span>
                  <a
                    href={buildMailtoUrl(
                      selectedEmail.folder === 'SENT' ? selectedEmail.to.join(', ') : selectedEmail.fromEmail,
                      '',
                      selectedEmail.subject,
                      selectedEmail.body
                    )}
                    className={`inline-flex items-center gap-1 hover:underline ${
                      personalPrefs.preferredClient === 'MAILTO'
                        ? 'text-blue-600 dark:text-blue-400 font-semibold'
                        : 'text-slate-600 dark:text-slate-300 font-medium'
                    }`}
                  >
                    Mail app <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>
              {selectedEmail.deliveryMode === 'SMTP' && (
                <p className="text-[11px] text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {lang === 'vi' ? 'Email đã ghi nhận gửi thành công và lưu lịch sử chăm sóc khách hàng.' : 'Sent and logged in customer activity history.'}
                </p>
              )}
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-16 text-slate-500">
              <Mail className="w-10 h-10 text-slate-300 dark:text-slate-700 mb-3" />
              <p className="text-sm font-medium">{lang === 'vi' ? 'Chọn một email để đọc hoặc bấm Soạn Email mới.' : 'Select an email to read or compose a new message.'}</p>
            </div>
          )}
        </GlassCard>
      </div>
    </div>
  );
};
