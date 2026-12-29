import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BellRing,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Info,
  Megaphone,
  Plus,
  Sparkles,
  X,
} from 'lucide-react';
import { useOs } from '../../store/OsContext';
import { calculateQuotationOptionFinancials, formatDisplayMoney } from '../../domain/logisticsEngine';
import type { Language, ModuleId, RoleId } from '../../domain/types';
import { ModalDialog, PrimaryButton, SecondaryButton, SegmentedTabs } from '../ui/GlassPrimitives';
import { subscribeWorkspaceKind, upsertSingleWorkspaceRecord } from '../../lib/workspaceCloudSync';

export type NoticeSeverity = 'URGENT' | 'UPDATE' | 'INFO';

export interface ImportantNotice {
  id: string;
  title: string;
  body: string;
  severity: NoticeSeverity;
  targetModule?: ModuleId;
  actionLabel?: string;
  createdAt: string;
  author?: string;
  isLiveAlert?: boolean;
}

interface NoticeStorageState {
  acknowledged: Record<string, string>; // noticeId -> ISO timestamp
  snoozedDate: string | null; // YYYY-MM-DD
  customNotices: ImportantNotice[];
}

const STORAGE_KEY = 'sunrise_os_notices_v1';

const PUBLISHER_ROLES = new Set<RoleId>([
  'super_admin',
  'executive_director',
  'sales_manager',
  'pricing_ops',
  'finance_controller',
]);

function getTodayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

function loadNoticeStorage(): NoticeStorageState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<NoticeStorageState>;
      return {
        acknowledged: parsed.acknowledged || {},
        snoozedDate: parsed.snoozedDate || null,
        customNotices: Array.isArray(parsed.customNotices) ? parsed.customNotices : [],
      };
    }
  } catch {
    // ignore storage errors
  }
  return { acknowledged: {}, snoozedDate: null, customNotices: [] };
}

function saveNoticeStorage(data: NoticeStorageState) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // ignore
  }
}

export function useImportantNotices() {
  const { state, lang, currentUser, cloudAuthActive } = useOs();
  const [store, setStore] = useState<NoticeStorageState>(() =>
    typeof window !== 'undefined' ? loadNoticeStorage() : { acknowledged: {}, snoozedDate: null, customNotices: [] }
  );
  const { displayCurrency, usdToCurrency } = state.company;
  const migratedNoticesRef = useRef(false);

  const updateStore = (updater: (prev: NoticeStorageState) => NoticeStorageState) => {
    setStore((prev) => {
      const next = updater(prev);
      saveNoticeStorage(next);
      return next;
    });
  };

  // Sync shared company notices via Firestore (acknowledged & snoozedDate remain local per user/device)
  useEffect(() => {
    if (!cloudAuthActive || !currentUser?.id) return;
    const unsubscribe = subscribeWorkspaceKind<ImportantNotice>(
      'notice',
      (cloudNotices) => {
        if (cloudNotices.length === 0 && !migratedNoticesRef.current) {
          migratedNoticesRef.current = true;
          const localSeed = loadNoticeStorage().customNotices;
          localSeed.forEach((n) => {
            void upsertSingleWorkspaceRecord('notice', n.id, n, {
              uid: currentUser.id,
              name: currentUser.name,
            }).catch(() => {});
          });
          return;
        }
        migratedNoticesRef.current = true;
        const sorted = [...cloudNotices].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
        setStore((prev) => {
          const next = { ...prev, customNotices: sorted };
          saveNoticeStorage(next);
          return next;
        });
      },
      100
    );
    return () => unsubscribe();
  }, [cloudAuthActive, currentUser?.id, currentUser?.name]);

  const notices = useMemo<ImportantNotice[]>(() => {
    const list: ImportantNotice[] = [...store.customNotices];

    // Live operational urgent alerts derived from real workspace records
    const overdueAr = state.invoices.filter((i) => i.type === 'AR' && i.status === 'OVERDUE');
    if (overdueAr.length > 0) {
      const totalOverdue = overdueAr.reduce((sum, inv) => sum + (inv.amountUsd - inv.paidUsd), 0);
      list.push({
        id: `live-overdue-ar-${overdueAr.length}`,
        title:
          lang === 'vi'
            ? `Cần thu hồi ${overdueAr.length} hóa đơn AR quá hạn`
            : `${overdueAr.length} overdue AR invoice(s) need follow-up`,
        body:
          lang === 'vi'
            ? `Tổng dư nợ quá hạn hiện là ${formatDisplayMoney(totalOverdue, displayCurrency, usdToCurrency)} (ví dụ: ${overdueAr[0].invoiceNo} · ${overdueAr[0].counterpartyName}). Vui lòng mở phân hệ Tài chính để đối soát và nhắc thanh toán.`
            : `Total overdue balance is ${formatDisplayMoney(totalOverdue, displayCurrency, usdToCurrency)} (e.g., ${overdueAr[0].invoiceNo} · ${overdueAr[0].counterpartyName}). Open Finance to reconcile and follow up.`,
        severity: 'URGENT',
        targetModule: 'finance',
        actionLabel: lang === 'vi' ? 'Mở Tài chính' : 'Open Finance',
        createdAt: getTodayStr(),
        isLiveAlert: true,
      });
    }

    const watchQuotes = state.quotations.filter((q) => {
      if (['LOST', 'REJECTED'].includes(q.status)) return false;
      const opt = q.options.find((o) => o.id === q.selectedOptionId) || q.options[0];
      return calculateQuotationOptionFinancials(opt, q, state.company).marginWatchFlagged;
    });
    if (watchQuotes.length > 0) {
      list.push({
        id: `live-margin-watch-${watchQuotes.length}`,
        title:
          lang === 'vi'
            ? `${watchQuotes.length} báo giá cần rà soát biên lợi nhuận`
            : `${watchQuotes.length} quotation(s) flagged for margin review`,
        body:
          lang === 'vi'
            ? `Hồ sơ nổi bật: ${watchQuotes[0].quoteNo} (${watchQuotes[0].customerName}) đang dưới ngưỡng biên lợi nhuận mục tiêu. Vui lòng kiểm tra trước khi gửi khách.`
            : `Highlighted quote: ${watchQuotes[0].quoteNo} (${watchQuotes[0].customerName}) is below target margin. Please review before releasing to the client.`,
        severity: 'URGENT',
        targetModule: 'quotations',
        actionLabel: lang === 'vi' ? 'Kiểm tra Báo giá' : 'Review Quotes',
        createdAt: getTodayStr(),
        isLiveAlert: true,
      });
    }

    const unapprovedProfits = state.shipments.filter((s) => !s.profitApproved);
    if (unapprovedProfits.length > 0) {
      list.push({
        id: `live-profit-approval-${unapprovedProfits.length}`,
        title:
          lang === 'vi'
            ? `${unapprovedProfits.length} lô hàng đang chờ duyệt Profit`
            : `${unapprovedProfits.length} shipment(s) pending profit approval`,
        body:
          lang === 'vi'
            ? `Các lô hàng chờ đối soát Maker-Checker: ${unapprovedProfits.slice(0, 4).map((s) => s.jobNo).join(', ')}.`
            : `Jobs waiting for Maker-Checker profit review: ${unapprovedProfits.slice(0, 4).map((s) => s.jobNo).join(', ')}.`,
        severity: 'INFO',
        targetModule: 'finance',
        actionLabel: lang === 'vi' ? 'Duyệt Profit' : 'Approve Profit',
        createdAt: getTodayStr(),
        isLiveAlert: true,
      });
    }

    const expiringRates = state.rates.filter((r) => r.validTo <= '2026-12-31');
    if (expiringRates.length > 0) {
      list.push({
        id: `live-expiring-rates-${expiringRates.length}`,
        title:
          lang === 'vi'
            ? `${expiringRates.length} biểu giá hãng tàu sắp hết hạn`
            : `${expiringRates.length} carrier rate card(s) expiring soon`,
        body:
          lang === 'vi'
            ? `Biểu giá ${expiringRates[0].code} (${expiringRates[0].carrierName}) sẽ hết hạn vào ${expiringRates[0].validTo}. Nhân viên Pricing có thể cập nhật nhanh bằng AI hoặc nhập thủ công.`
            : `Tariff ${expiringRates[0].code} (${expiringRates[0].carrierName}) expires on ${expiringRates[0].validTo}. Pricing staff can refresh rates via AI parsing or manual entry.`,
        severity: 'INFO',
        targetModule: 'pricing',
        actionLabel: lang === 'vi' ? 'Cập nhật Kho giá' : 'Update Rates',
        createdAt: getTodayStr(),
        isLiveAlert: true,
      });
    }

    // Authentic product update announcements
    list.push(
      {
        id: 'update-guided-ux-2026',
        title:
          lang === 'vi'
            ? 'Cập nhật mới: Hướng dẫn từng bước cho người mới sử dụng'
            : 'New Update: Step-by-step guided onboarding',
        body:
          lang === 'vi'
            ? 'Mỗi phân hệ nay đều có thanh hướng dẫn ngắn gọn và nút "?" trên thanh đầu trang để mở hướng dẫn chi tiết, lộ trình 5 bước và từ điển thuật ngữ Logistics.'
            : 'Every module now includes a compact inline guide and the top-bar "?" button opens full walkthroughs, a 5-step quick start path, and a logistics glossary.',
        severity: 'UPDATE',
        targetModule: 'dashboard',
        actionLabel: lang === 'vi' ? 'Xem Tổng quan' : 'Go to Home',
        createdAt: '2026-12-20',
        author: 'Sunrise OS Team',
      },
      {
        id: 'update-quote-wizard-ai-2026',
        title:
          lang === 'vi'
            ? 'Báo giá 4 bước tự tính % Profit & AI phân tích tin nhắn giá cước'
            : '4-step Quotation Wizard & AI Pricing Message Parser',
        body:
          lang === 'vi'
            ? 'Sales có thể lập báo giá nhanh theo 4 bước (Khách hàng & HS Code → Giá & % Profit tự động → Local Charge tự động/thủ công → Ghi chú hiệu lực). Bộ phận Pricing có thể dán tin nhắn hãng tàu để AI tự bóc tách vào Kho giá trực quan.'
            : 'Sales can build quotes in 4 guided steps with live % Profit and Auto/Manual Local Charges. Pricing staff can paste carrier messages for AI extraction into the visual Rate Repository.',
        severity: 'UPDATE',
        targetModule: 'quotations',
        actionLabel: lang === 'vi' ? 'Thử Báo giá 4 bước' : 'Try 4-step Quote',
        createdAt: '2026-12-19',
        author: 'Sunrise OS Team',
      }
    );

    const priority: Record<NoticeSeverity, number> = { URGENT: 0, UPDATE: 1, INFO: 2 };
    return list.sort((a, b) => priority[a.severity] - priority[b.severity]);
  }, [
    displayCurrency,
    lang,
    state.company,
    state.invoices,
    state.quotations,
    state.rates,
    state.shipments,
    store.customNotices,
    usdToCurrency,
  ]);

  const unacknowledgedNotices = useMemo(
    () => notices.filter((n) => !store.acknowledged[n.id]),
    [notices, store.acknowledged]
  );

  const isSnoozedToday = store.snoozedDate === getTodayStr();
  const canPublish = PUBLISHER_ROLES.has(currentUser.role);

  const acknowledge = (id: string) => {
    updateStore((prev) => ({
      ...prev,
      acknowledged: {
        ...prev.acknowledged,
        [id]: new Date().toISOString(),
      },
    }));
  };

  const acknowledgeAll = () => {
    const now = new Date().toISOString();
    updateStore((prev) => {
      const nextAck = { ...prev.acknowledged };
      notices.forEach((n) => {
        nextAck[n.id] = now;
      });
      return { ...prev, acknowledged: nextAck };
    });
  };

  const snoozeToday = () => {
    updateStore((prev) => ({ ...prev, snoozedDate: getTodayStr() }));
  };

  const publishNotice = (payload: {
    title: string;
    body: string;
    severity: NoticeSeverity;
    targetModule?: ModuleId;
  }) => {
    const newNotice: ImportantNotice = {
      id: `custom-${Date.now()}`,
      title: payload.title.trim(),
      body: payload.body.trim(),
      severity: payload.severity,
      targetModule: payload.targetModule,
      actionLabel: payload.targetModule ? (lang === 'vi' ? 'Đi tới phân hệ' : 'Open module') : undefined,
      createdAt: getTodayStr(),
      author: currentUser.name,
    };
    updateStore((prev) => ({
      ...prev,
      snoozedDate: null,
      customNotices: [newNotice, ...prev.customNotices],
    }));
    if (cloudAuthActive && currentUser?.id) {
      void upsertSingleWorkspaceRecord('notice', newNotice.id, newNotice, {
        uid: currentUser.id,
        name: currentUser.name,
      }).catch((err) => console.error('Failed to publish notice to cloud:', err));
    }
  };

  return {
    notices,
    unacknowledgedNotices,
    acknowledgedMap: store.acknowledged,
    isSnoozedToday,
    canPublish,
    acknowledge,
    acknowledgeAll,
    snoozeToday,
    publishNotice,
  };
}

interface ImportantNoticePopupProps {
  modalOpen: boolean;
  onCloseModal: () => void;
  onOpenModal: () => void;
  onNavigateModule: (moduleId: ModuleId) => void;
  lang: Language;
  notices: ImportantNotice[];
  unacknowledgedNotices: ImportantNotice[];
  acknowledgedMap: Record<string, string>;
  isSnoozedToday: boolean;
  canPublish: boolean;
  onAcknowledge: (id: string) => void;
  onAcknowledgeAll: () => void;
  onSnoozeToday: () => void;
  onPublishNotice: (payload: {
    title: string;
    body: string;
    severity: NoticeSeverity;
    targetModule?: ModuleId;
  }) => void;
}

export const ImportantNoticePopup: React.FC<ImportantNoticePopupProps> = ({
  modalOpen,
  onCloseModal,
  onOpenModal,
  onNavigateModule,
  lang,
  notices,
  unacknowledgedNotices,
  acknowledgedMap,
  isSnoozedToday,
  canPublish,
  onAcknowledge,
  onAcknowledgeAll,
  onSnoozeToday,
  onPublishNotice,
}) => {
  const [popupIndex, setPopupIndex] = useState(0);
  const [filterTab, setFilterTab] = useState<'ALL' | 'URGENT' | 'UPDATE'>('ALL');
  const [composerOpen, setComposerOpen] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftBody, setDraftBody] = useState('');
  const [draftSeverity, setDraftSeverity] = useState<NoticeSeverity>('UPDATE');
  const [draftModule, setDraftModule] = useState<ModuleId | ''>('dashboard');

  const safeIdx = Math.min(popupIndex, Math.max(0, unacknowledgedNotices.length - 1));
  const activePopup = unacknowledgedNotices[safeIdx];

  const showFloatingCard = !modalOpen && !isSnoozedToday && Boolean(activePopup);

  const filteredNotices = useMemo(() => {
    if (filterTab === 'URGENT') return notices.filter((n) => n.severity === 'URGENT');
    if (filterTab === 'UPDATE') return notices.filter((n) => n.severity === 'UPDATE' || n.severity === 'INFO');
    return notices;
  }, [filterTab, notices]);

  const getSeverityMeta = (sev: NoticeSeverity) => {
    if (sev === 'URGENT') {
      return {
        label: lang === 'vi' ? 'Quan trọng / Khẩn' : 'Urgent',
        textClass: 'text-rose-700 dark:text-rose-400',
        iconBg: 'bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400',
        Icon: AlertTriangle,
      };
    }
    if (sev === 'UPDATE') {
      return {
        label: lang === 'vi' ? 'Cập nhật mới' : 'Product Update',
        textClass: 'text-blue-700 dark:text-blue-400',
        iconBg: 'bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400',
        Icon: Sparkles,
      };
    }
    return {
      label: lang === 'vi' ? 'Thông tin vận hành' : 'Operational Info',
      textClass: 'text-amber-700 dark:text-amber-400',
      iconBg: 'bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400',
      Icon: Info,
    };
  };

  const handlePublishSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftTitle.trim() || !draftBody.trim()) return;
    onPublishNotice({
      title: draftTitle,
      body: draftBody,
      severity: draftSeverity,
      targetModule: draftModule || undefined,
    });
    setDraftTitle('');
    setDraftBody('');
    setDraftSeverity('UPDATE');
    setComposerOpen(false);
  };

  const moduleOptions: { id: ModuleId; label: string }[] = [
    { id: 'dashboard', label: lang === 'vi' ? 'Tổng quan' : 'Dashboard' },
    { id: 'crm', label: 'CRM' },
    { id: 'pricing', label: lang === 'vi' ? 'Giá cước & RFQ' : 'Pricing & RFQ' },
    { id: 'quotations', label: lang === 'vi' ? 'Báo giá' : 'Quotations' },
    { id: 'shipments', label: lang === 'vi' ? 'Lô hàng' : 'Shipments' },
    { id: 'finance', label: lang === 'vi' ? 'Tài chính' : 'Finance' },
  ];

  return (
    <>
      {/* Non-blocking Floating Popup Card for Unacknowledged Important Updates */}
      {showFloatingCard && activePopup && (() => {
        const meta = getSeverityMeta(activePopup.severity);
        const SevIcon = meta.Icon;
        return (
          <aside
            role="status"
            aria-live="polite"
            className="fixed bottom-20 md:bottom-5 left-3 right-3 sm:right-auto sm:w-[360px] z-40 rounded-2xl border border-slate-200 dark:border-slate-700/80 glass-panel-solid shadow-2xl overflow-hidden"
          >
            <div className="p-3.5 sm:p-4">
              <div className="flex items-start justify-between gap-2.5">
                <div className="flex items-center gap-2 min-w-0">
                  <span className={`w-7 h-7 rounded-xl flex items-center justify-center shrink-0 ${meta.iconBg}`}>
                    <SevIcon className="w-3.5 h-3.5" />
                  </span>
                  <div className="min-w-0">
                    <p className={`text-[11px] font-semibold leading-none ${meta.textClass}`}>
                      {meta.label}
                    </p>
                    <p className="text-[10.5px] font-mono tabular-nums text-slate-400 mt-1">
                      {safeIdx + 1}/{unacknowledgedNotices.length} · {activePopup.createdAt}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onSnoozeToday}
                  aria-label={lang === 'vi' ? 'Ẩn thông báo hôm nay' : 'Snooze today'}
                  title={lang === 'vi' ? 'Ẩn thông báo hôm nay' : 'Snooze today'}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <h4 className="mt-2.5 text-sm font-bold text-slate-900 dark:text-white leading-snug">
                {activePopup.title}
              </h4>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 leading-relaxed line-clamp-3">
                {activePopup.body}
              </p>

              <div className="mt-3.5 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1">
                  {unacknowledgedNotices.length > 1 && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          setPopupIndex((i) => (i - 1 + unacknowledgedNotices.length) % unacknowledgedNotices.length)
                        }
                        aria-label="Previous notice"
                        className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setPopupIndex((i) => (i + 1) % unacknowledgedNotices.length)}
                        aria-label="Next notice"
                        className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={onSnoozeToday}
                    className="px-2 py-1 text-[11px] font-medium text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer whitespace-nowrap"
                  >
                    {lang === 'vi' ? 'Ẩn hôm nay' : 'Hide today'}
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <SecondaryButton size="sm" onClick={onOpenModal}>
                    {lang === 'vi' ? 'Xem tất cả' : 'View all'}
                  </SecondaryButton>
                  <PrimaryButton size="sm" onClick={() => onAcknowledge(activePopup.id)}>
                    <Check className="w-3.5 h-3.5" />
                    {lang === 'vi' ? 'Đã hiểu' : 'Got it'}
                  </PrimaryButton>
                </div>
              </div>
            </div>
          </aside>
        );
      })()}

      {/* Full Important Information & Updates Modal */}
      <ModalDialog
        open={modalOpen}
        onClose={onCloseModal}
        maxWidthClass="max-w-2xl"
        title={lang === 'vi' ? 'Thông báo & Cập nhật Quan trọng' : 'Important Information & Updates'}
        subtitle={
          lang === 'vi'
            ? 'Tổng hợp cảnh báo vận hành theo thời gian thực và thông báo tính năng mới từ ban quản lý.'
            : 'Real-time operational alerts and key workspace announcements in one place.'
        }
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <SegmentedTabs
              activeId={filterTab}
              onChange={(id) => setFilterTab(id as 'ALL' | 'URGENT' | 'UPDATE')}
              tabs={[
                { id: 'ALL', label: lang === 'vi' ? 'Tất cả' : 'All', count: notices.length },
                {
                  id: 'URGENT',
                  label: lang === 'vi' ? 'Khẩn / Quan trọng' : 'Urgent',
                  count: notices.filter((n) => n.severity === 'URGENT').length,
                },
                {
                  id: 'UPDATE',
                  label: lang === 'vi' ? 'Cập nhật & Tin tức' : 'Updates',
                  count: notices.filter((n) => n.severity !== 'URGENT').length,
                },
              ]}
            />

            <div className="flex items-center gap-2">
              {unacknowledgedNotices.length > 0 && (
                <SecondaryButton size="sm" onClick={onAcknowledgeAll}>
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {lang === 'vi' ? 'Xác nhận tất cả' : 'Acknowledge all'}
                </SecondaryButton>
              )}
              {canPublish && (
                <PrimaryButton size="sm" onClick={() => setComposerOpen((v) => !v)}>
                  <Plus className="w-3.5 h-3.5" />
                  {lang === 'vi' ? 'Phát thông báo' : 'New notice'}
                </PrimaryButton>
              )}
            </div>
          </div>

          {/* Broadcast Form for Manager / Admin Roles */}
          {canPublish && composerOpen && (
            <form
              onSubmit={handlePublishSubmit}
              className="rounded-2xl border border-blue-200 dark:border-blue-900/70 bg-blue-50/50 dark:bg-blue-950/25 p-4 space-y-3"
            >
              <div className="flex items-center gap-2 text-xs font-bold text-blue-800 dark:text-blue-300">
                <Megaphone className="w-4 h-4" />
                <span>
                  {lang === 'vi'
                    ? 'Tạo thông báo pop-up gửi tới người dùng'
                    : 'Publish a popup announcement'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block text-xs">
                  <span className="font-medium text-slate-700 dark:text-slate-300">
                    {lang === 'vi' ? 'Mức độ ưu tiên' : 'Priority'}
                  </span>
                  <select
                    value={draftSeverity}
                    onChange={(e) => setDraftSeverity(e.target.value as NoticeSeverity)}
                    className="mt-1 w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                  >
                    <option value="URGENT">{lang === 'vi' ? 'Khẩn / Quan trọng' : 'Urgent'}</option>
                    <option value="UPDATE">{lang === 'vi' ? 'Cập nhật mới' : 'Product Update'}</option>
                    <option value="INFO">{lang === 'vi' ? 'Thông tin chung' : 'General Info'}</option>
                  </select>
                </label>

                <label className="block text-xs">
                  <span className="font-medium text-slate-700 dark:text-slate-300">
                    {lang === 'vi' ? 'Phân hệ liên quan' : 'Target module'}
                  </span>
                  <select
                    value={draftModule}
                    onChange={(e) => setDraftModule(e.target.value as ModuleId | '')}
                    className="mt-1 w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                  >
                    <option value="">{lang === 'vi' ? 'Không gắn phân hệ' : 'None'}</option>
                    {moduleOptions.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="block text-xs">
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  {lang === 'vi' ? 'Tiêu đề thông báo' : 'Headline'}
                </span>
                <input
                  type="text"
                  required
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  placeholder={
                    lang === 'vi'
                      ? 'VD: Lịch cắt máng tàu tuyến USLAX đổi sang thứ 5'
                      : 'e.g., Updated cut-off schedule for USLAX lane'
                  }
                  className="mt-1 w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                />
              </label>

              <label className="block text-xs">
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  {lang === 'vi' ? 'Nội dung chi tiết' : 'Message'}
                </span>
                <textarea
                  required
                  rows={3}
                  value={draftBody}
                  onChange={(e) => setDraftBody(e.target.value)}
                  placeholder={
                    lang === 'vi'
                      ? 'Nhập thông tin cần lưu ý, thời hạn áp dụng và người liên hệ...'
                      : 'Share key details, effective dates, and next steps...'
                  }
                  className="mt-1 w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                />
              </label>

              <div className="flex justify-end gap-2">
                <SecondaryButton size="sm" type="button" onClick={() => setComposerOpen(false)}>
                  {lang === 'vi' ? 'Hủy' : 'Cancel'}
                </SecondaryButton>
                <PrimaryButton size="sm" type="submit">
                  <BellRing className="w-3.5 h-3.5" />
                  {lang === 'vi' ? 'Đăng thông báo pop-up' : 'Publish notice'}
                </PrimaryButton>
              </div>
            </form>
          )}

          {/* Notice Feed */}
          <div className="space-y-2.5">
            {filteredNotices.map((notice) => {
              const meta = getSeverityMeta(notice.severity);
              const SevIcon = meta.Icon;
              const ackedAt = acknowledgedMap[notice.id];
              return (
                <article
                  key={notice.id}
                  className={`p-4 rounded-2xl border transition ${
                    ackedAt
                      ? 'border-slate-200/70 dark:border-slate-800/70 bg-slate-50/60 dark:bg-slate-900/40'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <span className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${meta.iconBg}`}>
                      <SevIcon className="w-4 h-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-[11px]">
                          <span className={`font-semibold ${meta.textClass}`}>{meta.label}</span>
                          <span className="text-slate-300 dark:text-slate-700">·</span>
                          <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            {notice.createdAt}
                          </span>
                          {notice.author && (
                            <>
                              <span className="text-slate-300 dark:text-slate-700">·</span>
                              <span className="text-slate-500 dark:text-slate-400">{notice.author}</span>
                            </>
                          )}
                        </div>
                        {ackedAt && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            {lang === 'vi' ? 'Đã xác nhận' : 'Acknowledged'} · {ackedAt.slice(11, 16)}
                          </span>
                        )}
                      </div>

                      <h4 className="mt-1 text-sm font-bold text-slate-900 dark:text-white leading-snug">
                        {notice.title}
                      </h4>
                      <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        {notice.body}
                      </p>

                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        {notice.targetModule && (
                          <SecondaryButton
                            size="sm"
                            onClick={() => {
                              onNavigateModule(notice.targetModule!);
                              onCloseModal();
                            }}
                          >
                            {notice.actionLabel || (lang === 'vi' ? 'Mở phân hệ' : 'Open module')}
                            <ArrowRight className="w-3.5 h-3.5" />
                          </SecondaryButton>
                        )}
                        {!ackedAt && (
                          <PrimaryButton size="sm" onClick={() => onAcknowledge(notice.id)}>
                            <Check className="w-3.5 h-3.5" />
                            {lang === 'vi' ? 'Đánh dấu đã đọc' : 'Acknowledge'}
                          </PrimaryButton>
                        )}
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </ModalDialog>
    </>
  );
};
