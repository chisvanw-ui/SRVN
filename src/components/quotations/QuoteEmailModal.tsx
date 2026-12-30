import { authenticatedFetch, getStoredDeliveryAttempt, clearStoredDeliveryAttempt, isCompleteEmailDelivery, type EmailDeliveryReceipt } from '../../lib/apiClient';
import { auth } from '../../lib/firebase';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  FileDown,
  History,
  Mail,
  Send,
} from 'lucide-react';
import { buildPdfFileName } from '../../domain/pdfTemplateEngine';
import {
  createQuotePdfAttachment,
  isCurrentQuoteAttachment,
  quoteAttachmentRevision,
  QuotePdfAttachmentError,
  validateQuotePdfFile,
  type QuotePdfAttachment,
} from '../../domain/quoteAttachment';
import { calculateQuotationOptionFinancials } from '../../domain/logisticsEngine';
import type { CompanySettings, Language, Quotation } from '../../domain/types';
import { ModalDialog, PrimaryButton, SecondaryButton } from '../ui/GlassPrimitives';
import { useOs } from '../../store/OsContext';
import { subscribeWorkspaceKind, upsertSingleWorkspaceRecord } from '../../lib/workspaceCloudSync';

type EmailLang = 'vi' | 'en' | 'bilingual';

export interface QuoteEmailLogEntry {
  id: string;
  quoteId: string;
  to: string;
  cc?: string;
  bcc?: string;
  subject: string;
  sentAt: string;
  lang: EmailLang;
  ownerId?: string;
  deliveryMode?: 'SMTP' | 'MANUAL';
  messageId?: string;
}

const EMAIL_LOG_STORAGE_KEY = 'sunrise_os_quote_emails_v1';

function loadEmailLog(userId: string): QuoteEmailLogEntry[] {
  try {
    const raw = window.localStorage.getItem(`${EMAIL_LOG_STORAGE_KEY}:${userId}`);
    if (raw) {
      const parsed = JSON.parse(raw) as QuoteEmailLogEntry[];
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return [];
}

function saveEmailLog(entries: QuoteEmailLogEntry[], userId: string) {
  try {
    window.localStorage.setItem(`${EMAIL_LOG_STORAGE_KEY}:${userId}`, JSON.stringify(entries.slice(0, 100)));
  } catch {
    // ignore quota errors
  }
}

function buildEmailDraft(
  quote: Quotation,
  company: CompanySettings,
  emailLang: EmailLang
): { subject: string; body: string } {
  const opt = quote.options.find((o) => o.id === quote.selectedOptionId) || quote.options[0];
  const fin = calculateQuotationOptionFinancials(opt, quote, company);
  const recipient = quote.customerContactName || quote.customerName;
  const pdfFile = buildPdfFileName(quote);

  const chargeLinesText = opt.lines
    .map(
      (l) =>
        `- ${l.code}: ${l.description} | ${l.quantity} ${l.basis} | ${l.unitSell.toLocaleString()} ${l.currency} (Total: ${(
          l.unitSell * l.quantity
        ).toLocaleString()} ${l.currency})`
    )
    .join('\n');

  const sigLines = [
    quote.salesOwnerName,
    quote.salesOwnerPhone ? `Tel: ${quote.salesOwnerPhone}` : '',
    quote.salesOwnerEmail ? `Email: ${quote.salesOwnerEmail}` : '',
    company.companyName,
  ]
    .filter(Boolean)
    .join('\n');

  if (emailLang === 'vi') {
    return {
      subject: `[${company.companyName || 'Sunrise Logistics'}] Báo giá cước vận chuyển ${quote.quoteNo} (${opt.pol} → ${opt.pod})`,
      body: `Kính gửi ${recipient},

${company.companyName} trân trọng gửi đến Quý khách báo giá dịch vụ vận chuyển số ${quote.quoteNo} (phiên bản v${quote.version}) cho mặt hàng ${quote.commodity}${quote.hsCode ? ` (HS Code: ${quote.hsCode})` : ''}.

• Tuyến vận chuyển: ${opt.pol} → ${opt.pod} (${quote.mode} · ${quote.incoterm})
• Hãng tàu / Hãng bay: ${opt.carrierName} (${opt.transitDays} ngày)
• Free time: ${opt.freeTime}
• Chi tiết cước và phụ phí:
${chargeLinesText}

• Tổng giá trị (Net Selling): $${fin.netSellUsd.toLocaleString()} USD
• Hiệu lực báo giá: ${quote.validUntil}${quote.validityNote ? `\n• Lưu ý hiệu lực: ${quote.validityNote}` : ''}${quote.paymentTerms ? `\n• Điều khoản thanh toán: ${quote.paymentTerms}` : ''}${quote.notes ? `\n\nGhi chú thêm:\n${quote.notes}` : ''}

(PDF báo giá: ${pdfFile})

Trân trọng,
${sigLines}`,
    };
  }

  if (emailLang === 'en') {
    return {
      subject: `[${company.companyName || 'Sunrise Logistics'}] Freight Quotation ${quote.quoteNo} (${opt.pol} → ${opt.pod})`,
      body: `Dear ${recipient},

We are pleased to submit our commercial freight quotation ${quote.quoteNo} (v${quote.version}) for ${quote.commodity}${quote.hsCode ? ` (HS Code: ${quote.hsCode})` : ''}.

• Route: ${opt.pol} → ${opt.pod} (${quote.mode} · ${quote.incoterm})
• Carrier: ${opt.carrierName} (${opt.transitDays} days transit)
• Free Time: ${opt.freeTime}
• Selling Charges:
${chargeLinesText}

• Total Net Selling: $${fin.netSellUsd.toLocaleString()} USD
• Valid Until: ${quote.validUntil}${quote.validityNote ? `\n• Validity Note: ${quote.validityNote}` : ''}${quote.paymentTerms ? `\n• Payment Terms: ${quote.paymentTerms}` : ''}${quote.notes ? `\n\nNotes:\n${quote.notes}` : ''}

(Quotation PDF: ${pdfFile})

Best regards,
${sigLines}`,
    };
  }

  return {
    subject: `[${company.companyName || 'Sunrise Logistics'}] Báo giá / Freight Quotation ${quote.quoteNo} (${opt.pol} → ${opt.pod})`,
    body: `Kính gửi / Dear ${recipient},

${company.companyName} trân trọng gửi báo giá / We are pleased to submit quotation ${quote.quoteNo} (v${quote.version}) for ${quote.commodity}${quote.hsCode ? ` (HS Code: ${quote.hsCode})` : ''}.

• Route / Tuyến: ${opt.pol} → ${opt.pod} (${quote.mode} · ${quote.incoterm})
• Carrier / Hãng vận tải: ${opt.carrierName} (${opt.transitDays} days)
• Free Time: ${opt.freeTime}
• Charges / Chi tiết giá bán:
${chargeLinesText}

• Total Net Selling / Tổng giá bán: $${fin.netSellUsd.toLocaleString()} USD
• Valid Until / Hiệu lực: ${quote.validUntil}${quote.validityNote ? `\n• Validity Note: ${quote.validityNote}` : ''}${quote.paymentTerms ? `\n• Payment Terms / Thanh toán: ${quote.paymentTerms}` : ''}${quote.notes ? `\n\nNotes / Ghi chú:\n${quote.notes}` : ''}

(Quotation PDF / PDF báo giá: ${pdfFile})

Trân trọng / Best regards,
${sigLines}`,
  };
}

interface QuoteEmailModalProps {
  open: boolean;
  onClose: () => void;
  quote: Quotation;
  company: CompanySettings;
  lang: Language;
  preparedAttachment?: QuotePdfAttachment | null;
  onOpenPdfExport: () => void;
  onMarkSent: () => void;
  onNotify: (title: string, tone?: 'success' | 'info' | 'warning' | 'error') => void;
}

export const QuoteEmailModal: React.FC<QuoteEmailModalProps> = ({
  open,
  onClose,
  quote,
  company,
  lang,
  preparedAttachment,
  onOpenPdfExport,
  onMarkSent,
  onNotify,
}) => {
  const { currentUser, cloudAuthActive } = useOs();
  const [emailLang, setEmailLang] = useState<EmailLang>(lang === 'vi' ? 'vi' : 'en');
  const [toEmail, setToEmail] = useState(quote.customerEmail || '');
  const [ccEmail, setCcEmail] = useState(quote.salesOwnerEmail || '');
  const [bccEmail, setBccEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [copied, setCopied] = useState(false);
  const [attachment, setAttachment] = useState<QuotePdfAttachment | null>(null);
  const [attachmentChanged, setAttachmentChanged] = useState(false);
  const contentRevision = useMemo(() => quoteAttachmentRevision(quote, company), [quote, company]);
  const attachmentContext = useMemo(() => ({ actorId: currentUser.id, quoteId: quote.id, contentRevision }),
    [currentUser.id, quote.id, contentRevision]);
  const operationScope = useMemo(() => ({}), [
    open, currentUser.id, currentUser.role, currentUser.status, cloudAuthActive, contentRevision,
  ]);
  const operationScopeRef = useRef(operationScope);
  operationScopeRef.current = operationScope;
  const [sendingScope, setSendingScope] = useState<object | null>(null);
  const [attachmentLoadingScope, setAttachmentLoadingScope] = useState<object | null>(null);
  const attachmentLoadingRef = useRef<object | null>(null);
  const sendingRef = useRef<object | null>(null);
  const receivedAttachmentsRef = useRef(new WeakSet<QuotePdfAttachment>());
  const receivingAttachment = Boolean(open && isCurrentQuoteAttachment(preparedAttachment, attachmentContext) &&
    !receivedAttachmentsRef.current.has(preparedAttachment));
  const attachmentLoading = attachmentLoadingScope === operationScope || receivingAttachment;
  const sending = sendingScope === operationScope;
  const currentAttachment = isCurrentQuoteAttachment(attachment, attachmentContext) ? attachment : null;
  const mountedRef = useRef(false);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);
  const attachmentGenerationRef = useRef(0);
  const clearedScopeRef = useRef<object | null>(null);
  useEffect(() => {
    // StrictMode may replay effects; clear once per committed quote/session scope.
    if (clearedScopeRef.current === operationScope) return;
    clearedScopeRef.current = operationScope;
    attachmentGenerationRef.current += 1;
    attachmentLoadingRef.current = null;
    setAttachmentLoadingScope(null);
    setAttachmentChanged(Boolean(open && attachment?.actorId === attachmentContext.actorId &&
      attachment.quoteId === attachmentContext.quoteId && attachment.contentRevision !== contentRevision));
    setAttachment(null);
    setBccEmail('');
  }, [operationScope]);
  useEffect(() => {
    if (!open || !preparedAttachment || receivedAttachmentsRef.current.has(preparedAttachment)) return;
    receivedAttachmentsRef.current.add(preparedAttachment);
    if (!isCurrentQuoteAttachment(preparedAttachment, attachmentContext)) return;
    attachmentGenerationRef.current += 1;
    attachmentLoadingRef.current = null;
    setAttachmentLoadingScope(null);
    setAttachment(preparedAttachment);
    setAttachmentChanged(false);
    if (preparedAttachment.language) setEmailLang(preparedAttachment.language);
  }, [open, preparedAttachment, attachmentContext, operationScope]);
  useEffect(() => () => { attachmentGenerationRef.current += 1; }, []);
  const [logEntries, setLogEntries] = useState<QuoteEmailLogEntry[]>(() =>
    !cloudAuthActive && typeof window !== 'undefined' ? loadEmailLog(currentUser.id) : []
  );
  useEffect(() => { setLogEntries(cloudAuthActive ? [] : loadEmailLog(currentUser.id)); }, [cloudAuthActive, currentUser.id]);

  // Sync quote email logs across all 15 staff devices via Firestore
  const migratedLogsRef = useRef(false);
  useEffect(() => {
    if (!cloudAuthActive || !currentUser?.id) return;
    const unsubscribe = subscribeWorkspaceKind<QuoteEmailLogEntry>(
      'email_log',
      (cloudLogs) => {
        migratedLogsRef.current = true;
        const sorted = [...cloudLogs].sort((a, b) => (b.sentAt || '').localeCompare(a.sentAt || ''));
        setLogEntries(sorted);
        saveEmailLog(sorted, currentUser.id);
      },
      150,
      { uid: currentUser.id, name: currentUser.name, role: currentUser.role, departmentId: currentUser.departmentId }
    );
    return () => unsubscribe();
  }, [cloudAuthActive, currentUser?.id, currentUser?.name, currentUser?.role, currentUser?.departmentId]);

  // Re-initialize draft when opening modal or changing selected quote / language
  useEffect(() => {
    if (!open) return;
    const draft = buildEmailDraft(quote, company, emailLang);
    setToEmail(quote.customerEmail || '');
    setCcEmail(quote.salesOwnerEmail || '');
    setSubject(draft.subject);
    setBody(draft.body);
  }, [company, emailLang, open, quote, currentUser.id]);

  const quoteLogs = useMemo(
    () => logEntries.filter((e) => e.quoteId === quote.id),
    [logEntries, quote.id]
  );

  const mailtoHref = useMemo(() => {
    const params = new URLSearchParams();
    if (ccEmail.trim()) params.set('cc', ccEmail.trim());
    if (bccEmail.trim()) params.set('bcc', bccEmail.trim());
    params.set('subject', subject);
    params.set('body', body);
    const queryStr = params.toString().replace(/\+/g, '%20');
    return `mailto:${encodeURIComponent(toEmail.trim())}?${queryStr}`;
  }, [bccEmail, body, ccEmail, subject, toEmail]);

  const recordLog = (deliveryMode: 'SMTP' | 'MANUAL' = 'MANUAL', messageId?: string) => {
    const entry: QuoteEmailLogEntry = {
      id: `mail-${crypto.randomUUID()}`,
      ownerId: currentUser.id,
      deliveryMode,
      ...(messageId ? { messageId } : {}),
      quoteId: quote.id,
      to: toEmail.trim() || quote.customerName,
      cc: ccEmail.trim() || undefined,
      bcc: bccEmail.trim() || undefined,
      subject: subject.trim(),
      sentAt: new Date().toISOString(),
      lang: emailLang,
    };
    const next = [entry, ...logEntries].slice(0, 100);
    setLogEntries(next);
    saveEmailLog(next, currentUser.id);
    if (cloudAuthActive && currentUser?.id) {
      void upsertSingleWorkspaceRecord('email_log', entry.id, entry, {
        uid: currentUser.id,
        name: currentUser.name,
        role: currentUser.role,
        departmentId: currentUser.departmentId,
      }).catch((err) => console.error('Failed to sync quote email log:', err));
    }
  };

  const handleCopy = async () => {
    const fullText = `To: ${toEmail}\n${ccEmail ? `CC: ${ccEmail}\n` : ''}Subject: ${subject}\n\n${body}`;
    try {
      await navigator.clipboard.writeText(fullText);
      setCopied(true);
      onNotify(lang === 'vi' ? 'Đã sao chép nội dung email' : 'Email draft copied', 'success');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      onNotify(lang === 'vi' ? 'Không thể sao chép tự động — hãy chọn văn bản và Ctrl+C' : 'Copy unavailable — please select text manually', 'warning');
    }
  };

  const handleAttachment = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !open || sendingRef.current === operationScope) return;
    const generation = ++attachmentGenerationRef.current;
    const sessionUser = auth.currentUser;
    const isActiveAttachmentTask = () => mountedRef.current && attachmentGenerationRef.current === generation &&
      operationScopeRef.current === operationScope;
    const isCurrentAttachment = () => isActiveAttachmentTask() && (!cloudAuthActive ||
        (sessionUser !== null && auth.currentUser === sessionUser && sessionUser.uid === currentUser.id));
    attachmentLoadingRef.current = operationScope;
    setAttachmentLoadingScope(operationScope);
    setAttachment(null);
    setAttachmentChanged(false);
    try {
      validateQuotePdfFile(file, lang);
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (!isCurrentAttachment()) return;
      setAttachment(createQuotePdfAttachment(bytes, file.name, attachmentContext, { source: 'uploaded', uiLanguage: lang }));
    } catch (error) {
      if (isCurrentAttachment()) onNotify(error instanceof QuotePdfAttachmentError ? error.message :
        (lang === 'vi' ? 'Không đọc được file PDF.' : 'Unable to read the PDF.'), 'error');
    } finally {
      if (isActiveAttachmentTask()) {
        attachmentLoadingRef.current = null;
        setAttachmentLoadingScope(null);
      }
    }
  };

  const handleSendSmtp = async () => {
    if (!open || sendingRef.current === operationScope || attachmentLoadingRef.current === operationScope || receivingAttachment) return;
    if (attachment && !isCurrentQuoteAttachment(attachment, attachmentContext)) {
      onNotify(lang === 'vi' ? 'Báo giá đã thay đổi. Vui lòng tạo hoặc chọn lại PDF.' : 'The quotation changed. Generate or select the PDF again.', 'warning');
      return;
    }
    if (!toEmail.trim() || !subject.trim() || !body.trim()) {
      onNotify(lang === 'vi' ? 'Nhập người nhận, tiêu đề và nội dung trước khi gửi.' : 'Complete recipients, subject and message first.', 'warning');
      return;
    }
    const sessionUser = auth.currentUser;
    const actorId = currentUser.id;
    const sourceQuoteId = quote.id;
    const isCurrentRequest = () => mountedRef.current && operationScopeRef.current === operationScope &&
      sessionUser !== null && auth.currentUser === sessionUser && sessionUser.uid === actorId;
    if (!isCurrentRequest()) return;
    const attached = currentAttachment;
    const payload = {
      to: toEmail.split(/[,;\s]+/).filter(Boolean), cc: ccEmail.split(/[,;\s]+/).filter(Boolean),
      bcc: bccEmail.split(/[,;\s]+/).filter(Boolean), replyTo: currentUser.email,
      subject: subject.trim(), body: body.trim(), confirmed: true,
      attachments: attached ? [{ filename: attached.filename, contentBase64: attached.contentBase64, contentType: attached.contentType }] : [],
    };
    const deliveryStorageKey = `sunrise_quote_delivery:${actorId}:${sourceQuoteId}`;
    sendingRef.current = operationScope;
    setSendingScope(operationScope);
    try {
      const attempt = await getStoredDeliveryAttempt(deliveryStorageKey, payload);
      if (!isCurrentRequest()) return;
      const response = await authenticatedFetch('/api/email/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': attempt.key },
        body: JSON.stringify(payload),
      });
      const result = await response.json() as EmailDeliveryReceipt;
      if (!isCurrentRequest()) return;
      if (!response.ok || !result.ok) throw new Error(result.error || 'SMTP has not confirmed delivery.');
      if (!result.messageId || !logEntries.some((entry) => entry.messageId === result.messageId)) recordLog('SMTP', result.messageId);
      const rejected = result.rejected || [];
      const complete = isCompleteEmailDelivery(result, [...payload.to, ...payload.cc, ...payload.bcc]);
      if (complete) {
        onMarkSent();
        clearStoredDeliveryAttempt(deliveryStorageKey, attempt);
        onNotify(lang === 'vi' ? 'Máy chủ SMTP đã nhận email báo giá.' : 'SMTP server accepted the quotation email.', 'success');
        onClose();
      } else {
        // Keep the key: repeating this unchanged form reads the same receipt.
        onNotify(lang === 'vi'
          ? `SMTP chưa chấp nhận đầy đủ người nhận${rejected.length ? `: ${rejected.join(', ')}` : ''}. Chỉ sửa người nhận để gửi mới tới các địa chỉ chưa nhận.`
          : `SMTP did not accept every recipient${rejected.length ? `: ${rejected.join(', ')}` : ''}. Change recipients to send a new message only to those not accepted.`, 'warning');
      }
    } catch (error) {
      if (!isCurrentRequest()) return;
      onNotify(lang === 'vi'
        ? `Chưa xác nhận gửi. Nội dung được giữ lại; thử lại tại đây để kiểm tra cùng yêu cầu. ${error instanceof Error ? error.message : ''}`
        : `Delivery unconfirmed. Keep this draft and retry here with the same request. ${error instanceof Error ? error.message : ''}`, 'warning');
    } finally {
      if (sendingRef.current === operationScope) {
        sendingRef.current = null;
        if (mountedRef.current) setSendingScope(null);
      }
    }
  };

  const handleConfirmSent = () => {
    if (!toEmail.trim()) {
      onNotify(
        lang === 'vi' ? 'Vui lòng nhập địa chỉ e-mail người nhận (To)' : 'Please enter recipient email (To)',
        'warning'
      );
      return;
    }
    recordLog();
    onMarkSent();
    onNotify(
      lang === 'vi'
        ? `Đã ghi nhận gửi e-mail báo giá ${quote.quoteNo} tới ${toEmail.trim()}`
        : `Logged quotation ${quote.quoteNo} email to ${toEmail.trim()}`,
      'success'
    );
    onClose();
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      maxWidthClass="max-w-3xl min-w-0"
      title={lang === 'vi' ? `Soạn & Gửi E-mail Báo Giá — ${quote.quoteNo}` : `Compose Quotation E-mail — ${quote.quoteNo}`}
      subtitle={
        lang === 'vi'
          ? 'Tự điền tuyến hàng và giá bán. Đính kèm PDF theo mẫu hoặc chọn tệp có sẵn trước khi gửi.'
          : 'Auto-filled route and selling charges. Attach a template PDF or choose an existing file before sending.'
      }
    >
      <div className="w-full min-w-0 max-w-full space-y-4 text-xs">
        {/* Email language selector + PDF attach shortcut */}
        <div className="flex w-full min-w-0 flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200/80 dark:border-slate-800">
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 p-1">
            {(
              [
                { id: 'vi', label: 'Tiếng Việt' },
                { id: 'en', label: 'English' },
                { id: 'bilingual', label: lang === 'vi' ? 'Song ngữ' : 'Bilingual' },
              ] as { id: EmailLang; label: string }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setEmailLang(opt.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                  emailLang === opt.id
                    ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <SecondaryButton
            size="sm"
            className="w-full min-w-0 max-w-full whitespace-normal! sm:w-auto [&>span]:min-w-0 [&>span]:max-w-full [&_svg]:shrink-0"
            onClick={() => {
              onClose();
              onOpenPdfExport();
            }}
          >
            <FileDown className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
            {lang === 'vi' ? 'Chọn mẫu & đính kèm PDF' : 'Choose template & attach PDF'}
          </SecondaryButton>
        </div>

        {/* Recipients & Subject */}
        <div className="grid w-full min-w-0 grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block min-w-0">
            <span className="font-semibold text-slate-700 dark:text-slate-300">
              {lang === 'vi' ? 'Người nhận (To) *' : 'To *'}
            </span>
            <input
              type="email"
              value={toEmail}
              onChange={(e) => setToEmail(e.target.value)}
              placeholder="client@company.com"
              className="mt-1 w-full min-w-0 max-w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
            />
          </label>
          <label className="block min-w-0">
            <span className="font-semibold text-slate-700 dark:text-slate-300">CC</span>
            <input
              type="text"
              value={ccEmail}
              onChange={(e) => setCcEmail(e.target.value)}
              placeholder="sales@sunrisevnlogistics.com"
              className="mt-1 w-full min-w-0 max-w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
            />
          </label>
        </div>

        <div className="grid w-full min-w-0 grid-cols-1 sm:grid-cols-3 gap-3">
          <label className="block min-w-0 sm:col-span-2">
            <span className="font-semibold text-slate-700 dark:text-slate-300">
              {lang === 'vi' ? 'Tiêu đề (Subject)' : 'Subject'}
            </span>
            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="mt-1 w-full min-w-0 max-w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
            />
          </label>
          <label className="block min-w-0">
            <span className="font-semibold text-slate-700 dark:text-slate-300">BCC</span>
            <input
              type="text"
              value={bccEmail}
              onChange={(e) => setBccEmail(e.target.value)}
              placeholder="manager@company.com"
              className="mt-1 w-full min-w-0 max-w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
            />
          </label>
        </div>

        {/* Body */}
        <div className="w-full min-w-0">
          <div className="mb-1 flex min-w-0 flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
            <span className="font-semibold text-slate-700 dark:text-slate-300">
              {lang === 'vi' ? 'Nội dung e-mail' : 'Message body'}
            </span>
            <span className="min-w-0 max-w-full truncate font-mono text-[10.5px] text-slate-500 sm:max-w-[60%]">
              PDF: {buildPdfFileName(quote)}
            </span>
          </div>
          <textarea
            rows={10}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            className="w-full min-w-0 max-w-full resize-y p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-sans text-xs leading-relaxed text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
          />
        </div>

        {/* Note about real attachment */}
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          {lang === 'vi'
            ? 'PDF hiển thị bên dưới sẽ đi cùng email khi bạn bấm "Gửi qua SMTP". Nếu dùng ứng dụng Mail bên ngoài, hãy tải PDF và tự đính kèm trong ứng dụng đó.'
            : 'The PDF shown below is included when you click "Send via SMTP". For an external Mail app, download the PDF and attach it in that app.'}
        </p>

        {/* Actions */}
        <div className="flex w-full min-w-0 flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200/80 dark:border-slate-800">
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
            <SecondaryButton size="sm" onClick={() => void handleCopy()}>
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? (lang === 'vi' ? 'Đã chép' : 'Copied') : lang === 'vi' ? 'Sao chép' : 'Copy'}
            </SecondaryButton>
            <a
              href={mailtoHref}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              {lang === 'vi' ? 'Mở ứng dụng Mail' : 'Open Mail App'}
            </a>
          </div>
          <div className="flex w-full min-w-0 max-w-full flex-col items-stretch gap-2 sm:w-auto sm:flex-row sm:items-center">
            <SecondaryButton size="sm" onClick={onClose}>
              {lang === 'vi' ? 'Đóng' : 'Close'}
            </SecondaryButton>
            <PrimaryButton size="sm" className="min-w-0 max-w-full whitespace-normal! [&>span]:min-w-0 [&_svg]:shrink-0" onClick={handleConfirmSent}>
              <Send className="w-3.5 h-3.5" />
              {lang === 'vi' ? 'Xác nhận đã gửi bằng Mail' : 'Confirm sent in Mail app'}
            </PrimaryButton>
          </div>
        </div>

        <div className="flex w-full min-w-0 max-w-full flex-col items-stretch gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700 sm:flex-row sm:flex-wrap sm:items-center">
          <label className="block w-full min-w-0 max-w-full cursor-pointer text-xs font-semibold">
            {lang === 'vi' ? 'Chọn PDF có sẵn (tối đa 8 MiB)' : 'Choose an existing PDF (up to 8 MiB)'}
            <input type="file" accept="application/pdf,.pdf" onChange={handleAttachment} disabled={sending || attachmentLoading} className="mt-1 block w-full min-w-0 max-w-full" />
          </label>
          {currentAttachment && (
            <div role="status" aria-label={lang === 'vi' ? 'PDF đính kèm' : 'Attached PDF'} className="flex w-full min-w-0 max-w-full items-start gap-2 text-xs text-emerald-700 dark:text-emerald-400">
              <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <div className="min-w-0 flex-1 space-y-1">
                <span className="block max-w-full break-all">{currentAttachment.filename}</span>
                <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                  <span>{(currentAttachment.byteLength / (1024 * 1024)).toFixed(2)} MiB</span>
                  <span className="min-w-0 break-words">{currentAttachment.source === 'generated'
                    ? (lang === 'vi' ? 'Đã tạo theo mẫu đã chọn' : 'Created from the selected template')
                    : (lang === 'vi' ? 'Tệp đã chọn' : 'Selected file')}</span>
                  <button type="button" disabled={sending} aria-label={lang === 'vi' ? 'Gỡ PDF đính kèm' : 'Remove PDF attachment'} onClick={() => { attachmentGenerationRef.current += 1; setAttachment(null); }} className="shrink-0 text-rose-600">
                    {lang === 'vi' ? 'Gỡ tệp' : 'Remove'}
                  </button>
                </div>
              </div>
            </div>
          )}
          {attachmentChanged && <p role="status" className="w-full text-xs text-amber-700 dark:text-amber-400">
            {lang === 'vi' ? 'Nội dung báo giá đã thay đổi; PDF cũ đã được gỡ. Vui lòng tạo hoặc chọn lại PDF.' : 'The quotation content changed; the previous PDF was removed. Generate or select it again.'}
          </p>}
          <PrimaryButton size="sm" className="w-full min-w-0 max-w-full sm:w-auto" disabled={sending || attachmentLoading} onClick={handleSendSmtp}>
            <Send className="w-3.5 h-3.5" />
            {attachmentLoading ? (lang === 'vi' ? 'Đang đọc PDF…' : 'Reading PDF…') : sending ? (lang === 'vi' ? 'Đang gửi…' : 'Sending…') : (lang === 'vi' ? 'Gửi qua SMTP' : 'Send via SMTP')}
          </PrimaryButton>
          <span className="min-w-0 max-w-full break-words text-xs text-slate-500">{currentAttachment
            ? (lang === 'vi' ? 'PDF đã sẵn sàng. Email chỉ gửi khi bạn bấm gửi.' : 'PDF ready. The email is sent only when you click Send.')
            : (lang === 'vi' ? 'Chưa có PDF đính kèm.' : 'No PDF attached.')}</span>
        </div>

        {/* Per-quotation email history */}
        {quoteLogs.length > 0 && (
          <div className="w-full min-w-0 pt-3 border-t border-slate-200/70 dark:border-slate-800 space-y-1.5">
            <p className="text-[11px] font-bold text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
              <History className="w-3.5 h-3.5" />
              {lang === 'vi' ? 'Lịch sử e-mail của báo giá này' : 'Sent email log for this quote'}
            </p>
            <div className="space-y-1 max-h-28 overflow-y-auto">
              {quoteLogs.map((entry) => (
                <div
                  key={entry.id}
                  className="flex w-full min-w-0 flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400 py-1 px-2 rounded-lg bg-slate-50 dark:bg-slate-900/60"
                >
                  <span className="flex min-w-0 flex-1 items-center gap-1.5 truncate">
                    <Mail className="w-3 h-3 shrink-0 text-blue-600 dark:text-blue-400" />
                    <strong className="min-w-0 max-w-[50%] truncate text-slate-800 dark:text-slate-200">{entry.to}</strong>
                    <span className="min-w-0 truncate">· {entry.subject}</span>
                  </span>
                  <span className="font-mono shrink-0 text-[10px]">
                    {entry.deliveryMode === 'SMTP' ? 'SMTP · ' : (lang === 'vi' ? 'Thủ công · ' : 'Manual · ')}{entry.sentAt.slice(0, 16).replace('T', ' ')}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </ModalDialog>
  );
};
