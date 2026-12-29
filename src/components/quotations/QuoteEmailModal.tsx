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

(File đính kèm gợi ý: ${pdfFile})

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

(Suggested PDF to attach: ${pdfFile})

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

(Suggested PDF / PDF cần chọn đính kèm: ${pdfFile})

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
  const [sending, setSending] = useState(false);
  const [attachment, setAttachment] = useState<{ quoteId: string; filename: string; contentBase64: string; contentType: string } | null>(null);
  const [attachmentLoading, setAttachmentLoading] = useState(false);
  const attachmentLoadingRef = useRef(false);
  const sendingRef = useRef(false);
  const mountedRef = useRef(false);
  const actorIdentityRef = useRef(currentUser.id);
  actorIdentityRef.current = currentUser.id;
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);
  const attachmentGenerationRef = useRef(0);
  const quoteIdentityRef = useRef(quote.id);
  quoteIdentityRef.current = quote.id;
  useEffect(() => {
    attachmentGenerationRef.current += 1;
    attachmentLoadingRef.current = false;
    setAttachmentLoading(false);
    setAttachment(null);
    setBccEmail('');
  }, [quote.id]);
  useEffect(() => () => { attachmentGenerationRef.current += 1; }, []);
  const [logEntries, setLogEntries] = useState<QuoteEmailLogEntry[]>(() =>
    typeof window !== 'undefined' ? loadEmailLog(currentUser.id) : []
  );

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
  }, [cloudAuthActive, currentUser?.id, currentUser?.name]);

  // Re-initialize draft when opening modal or changing selected quote / language
  useEffect(() => {
    if (!open) return;
    const draft = buildEmailDraft(quote, company, emailLang);
    setToEmail(quote.customerEmail || '');
    setCcEmail(quote.salesOwnerEmail || '');
    setSubject(draft.subject);
    setBody(draft.body);
  }, [company, emailLang, open, quote]);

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
    if (!file) return;
    const generation = ++attachmentGenerationRef.current;
    const sourceQuoteId = quote.id;
    const isCurrentAttachment = () => mountedRef.current && attachmentGenerationRef.current === generation && quoteIdentityRef.current === sourceQuoteId;
    attachmentLoadingRef.current = true;
    setAttachmentLoading(true);
    setAttachment(null);
    try {
      if (!file.name.toLowerCase().endsWith('.pdf') || file.size > 8 * 1024 * 1024) {
        throw new Error(lang === 'vi' ? 'Chọn file PDF tối đa 8 MB.' : 'Choose a PDF up to 8 MB.');
      }
      const signature = new TextDecoder().decode(await file.slice(0, 5).arrayBuffer());
      if (!isCurrentAttachment()) return;
      if (!signature.startsWith('%PDF-')) {
        throw new Error(lang === 'vi' ? 'Tệp không có định dạng PDF hợp lệ.' : 'This file is not a valid PDF.');
      }
      const contentBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error(lang === 'vi' ? 'Không đọc được file PDF.' : 'Unable to read the PDF.'));
        reader.onload = () => resolve(String(reader.result).split(',')[1]);
        reader.readAsDataURL(file);
      });
      if (!isCurrentAttachment()) return;
      setAttachment({ quoteId: sourceQuoteId, filename: file.name, contentBase64, contentType: 'application/pdf' });
    } catch (error) {
      if (isCurrentAttachment()) onNotify(error instanceof Error ? error.message : 'Unable to read the PDF.', 'error');
    } finally {
      if (isCurrentAttachment()) {
        attachmentLoadingRef.current = false;
        setAttachmentLoading(false);
      }
    }
  };

  const handleSendSmtp = async () => {
    if (sendingRef.current || attachmentLoadingRef.current) return;
    if (!toEmail.trim() || !subject.trim() || !body.trim()) {
      onNotify(lang === 'vi' ? 'Nhập người nhận, tiêu đề và nội dung trước khi gửi.' : 'Complete recipients, subject and message first.', 'warning');
      return;
    }
    const sessionUser = auth.currentUser;
    const actorId = currentUser.id;
    const sourceQuoteId = quote.id;
    const isCurrentRequest = () => mountedRef.current && actorIdentityRef.current === actorId &&
      quoteIdentityRef.current === sourceQuoteId && sessionUser !== null && auth.currentUser === sessionUser && sessionUser.uid === actorId;
    if (!isCurrentRequest()) return;
    const attached = attachment?.quoteId === sourceQuoteId ? attachment : null;
    const payload = {
      to: toEmail.split(/[,;\s]+/).filter(Boolean), cc: ccEmail.split(/[,;\s]+/).filter(Boolean),
      bcc: bccEmail.split(/[,;\s]+/).filter(Boolean), replyTo: currentUser.email,
      subject: subject.trim(), body: body.trim(), confirmed: true,
      attachments: attached ? [{ filename: attached.filename, contentBase64: attached.contentBase64, contentType: attached.contentType }] : [],
    };
    const deliveryStorageKey = `sunrise_quote_delivery:${actorId}:${sourceQuoteId}`;
    sendingRef.current = true;
    setSending(true);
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
      sendingRef.current = false;
      if (mountedRef.current) setSending(false);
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
      maxWidthClass="max-w-3xl"
      title={lang === 'vi' ? `Soạn & Gửi E-mail Báo Giá — ${quote.quoteNo}` : `Compose Quotation E-mail — ${quote.quoteNo}`}
      subtitle={
        lang === 'vi'
          ? 'Tự điền đầy đủ thông tin tuyến hàng, giá bán (ẩn giá vốn) và gợi ý đính kèm file PDF báo giá.'
          : 'Auto-filled route, selling charges (cost hidden), and suggested PDF attachment.'
      }
    >
      <div className="space-y-4 text-xs">
        {/* Email language selector + PDF attach shortcut */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200/80 dark:border-slate-800">
          <div className="flex items-center gap-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 p-1">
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
            onClick={() => {
              onClose();
              onOpenPdfExport();
            }}
          >
            <FileDown className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
            {lang === 'vi' ? 'Mở / Tải file PDF đính kèm' : 'Open / Download PDF'}
          </SecondaryButton>
        </div>

        {/* Recipients & Subject */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block">
            <span className="font-semibold text-slate-700 dark:text-slate-300">
              {lang === 'vi' ? 'Người nhận (To) *' : 'To *'}
            </span>
            <input
              type="email"
              value={toEmail}
              onChange={(e) => setToEmail(e.target.value)}
              placeholder="client@company.com"
              className="mt-1 w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
            />
          </label>
          <label className="block">
            <span className="font-semibold text-slate-700 dark:text-slate-300">CC</span>
            <input
              type="text"
              value={ccEmail}
              onChange={(e) => setCcEmail(e.target.value)}
              placeholder="sales@sunrisevnlogistics.com"
              className="mt-1 w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <label className="block sm:col-span-2">
            <span className="font-semibold text-slate-700 dark:text-slate-300">
              {lang === 'vi' ? 'Tiêu đề (Subject)' : 'Subject'}
            </span>
            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="mt-1 w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
            />
          </label>
          <label className="block">
            <span className="font-semibold text-slate-700 dark:text-slate-300">BCC</span>
            <input
              type="text"
              value={bccEmail}
              onChange={(e) => setBccEmail(e.target.value)}
              placeholder="manager@company.com"
              className="mt-1 w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
            />
          </label>
        </div>

        {/* Body */}
        <div>
          <div className="flex items-center justify-between mb-1">
            <span className="font-semibold text-slate-700 dark:text-slate-300">
              {lang === 'vi' ? 'Nội dung e-mail' : 'Message body'}
            </span>
            <span className="font-mono text-[10.5px] text-slate-500 truncate max-w-[60%]">
              PDF: {buildPdfFileName(quote)}
            </span>
          </div>
          <textarea
            rows={10}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            className="w-full p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-sans text-xs leading-relaxed text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
          />
        </div>

        {/* Note about real attachment */}
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          {lang === 'vi'
            ? 'Lưu ý: Nhấn "Mở / Tải file PDF đính kèm" để xuất PDF theo template trước, sau đó nhấn "Mở ứng dụng Mail" (Outlook/Gmail/Apple Mail) và đính kèm file PDF vừa tải.'
            : 'Tip: Download the template PDF first, then click "Open Mail App" (Outlook/Gmail/Apple Mail) and attach the downloaded PDF file.'}
        </p>

        {/* Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200/80 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2">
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
          <div className="flex items-center gap-2">
            <SecondaryButton size="sm" onClick={onClose}>
              {lang === 'vi' ? 'Đóng' : 'Close'}
            </SecondaryButton>
            <PrimaryButton size="sm" onClick={handleConfirmSent}>
              <Send className="w-3.5 h-3.5" />
              {lang === 'vi' ? 'Xác nhận đã gửi bằng Mail' : 'Confirm sent in Mail app'}
            </PrimaryButton>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
          <label className="cursor-pointer text-xs font-semibold">
            {lang === 'vi' ? 'Đính kèm PDF (tối đa 8 MB)' : 'Attach PDF (up to 8 MB)'}
            <input type="file" accept="application/pdf,.pdf" onChange={handleAttachment} disabled={sending || attachmentLoading} className="block mt-1 max-w-full" />
          </label>
          {attachment?.quoteId === quote.id && <button type="button" disabled={sending} onClick={() => { attachmentGenerationRef.current += 1; setAttachment(null); }} className="text-xs text-rose-600">{attachment.filename} ×</button>}
          <PrimaryButton size="sm" disabled={sending || attachmentLoading} onClick={handleSendSmtp}>
            <Send className="w-3.5 h-3.5" />
            {attachmentLoading ? (lang === 'vi' ? 'Đang đọc PDF…' : 'Reading PDF…') : sending ? (lang === 'vi' ? 'Đang gửi…' : 'Sending…') : (lang === 'vi' ? 'Gửi qua SMTP' : 'Send via SMTP')}
          </PrimaryButton>
          <span className="text-xs text-slate-500">{lang === 'vi' ? 'PDF chỉ được đính kèm khi đã chọn tệp ở trên.' : 'Only the PDF selected above will be attached.'}</span>
        </div>

        {/* Per-quotation email history */}
        {quoteLogs.length > 0 && (
          <div className="pt-3 border-t border-slate-200/70 dark:border-slate-800 space-y-1.5">
            <p className="text-[11px] font-bold text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
              <History className="w-3.5 h-3.5" />
              {lang === 'vi' ? 'Lịch sử e-mail của báo giá này' : 'Sent email log for this quote'}
            </p>
            <div className="space-y-1 max-h-28 overflow-y-auto">
              {quoteLogs.map((entry) => (
                <div
                  key={entry.id}
                  className="flex items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400 py-1 px-2 rounded-lg bg-slate-50 dark:bg-slate-900/60"
                >
                  <span className="truncate flex items-center gap-1.5">
                    <Mail className="w-3 h-3 shrink-0 text-blue-600 dark:text-blue-400" />
                    <strong className="text-slate-800 dark:text-slate-200">{entry.to}</strong>
                    <span className="truncate">· {entry.subject}</span>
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
