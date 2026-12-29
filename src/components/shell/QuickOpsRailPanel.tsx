import React, { useMemo, useState } from 'react';
import { Bell, Calendar as CalendarIcon, CheckCircle2, Clock, Eye, Navigation, PackageSearch, PanelRightClose } from 'lucide-react';
import { useOs } from '../../store/OsContext';
import { calculateQuotationOptionFinancials, formatDisplayMoney } from '../../domain/logisticsEngine';
import type { ModuleId } from '../../domain/types';

interface QuickOpsRailPanelProps {
  onNavigateModule: (module: ModuleId) => void;
  onCollapseRail: () => void;
  onOpenScheduleChecker?: () => void;
  onOpenTracking?: (mode: 'vessel' | 'cargo') => void;
}

export const QuickOpsRailPanel: React.FC<QuickOpsRailPanelProps> = ({
  onNavigateModule,
  onCollapseRail,
  onOpenScheduleChecker,
  onOpenTracking,
}) => {
  const {
    state,
    lang,
    can,
    reviewQuotation,
    approveShipmentProfit,
    markAllNotificationsRead,
  } = useOs();

  const [tab, setTab] = useState<'quotes' | 'approvals' | 'alerts' | 'schedule'>('quotes');

  const liveQuotes = useMemo(() => {
    return [...state.quotations]
      .map((q) => {
        const opt = q.options.find((o) => o.id === q.selectedOptionId) || q.options[0];
        const fin = calculateQuotationOptionFinancials(opt, q, state.company);
        return { quote: q, opt, fin };
      })
      .sort((a, b) => {
        if (a.fin.marginWatchFlagged !== b.fin.marginWatchFlagged) {
          return a.fin.marginWatchFlagged ? -1 : 1;
        }
        return b.quote.updatedAt.localeCompare(a.quote.updatedAt);
      });
  }, [state.company, state.quotations]);

  const marginWatchCount = useMemo(
    () => liveQuotes.filter((item) => item.fin.marginWatchFlagged && !['LOST', 'REJECTED'].includes(item.quote.status)).length,
    [liveQuotes]
  );
  const pendingProfits = useMemo(
    () => state.shipments.filter((s) => !s.profitApproved),
    [state.shipments]
  );
  const unreadNotifs = useMemo(
    () => state.notifications.filter((n) => !n.read).length,
    [state.notifications]
  );

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Aligned 56px Top Header */}
      <div className="h-14 px-3.5 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Clock className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
          <h2 className="font-display text-xs font-bold text-slate-900 dark:text-white truncate">
            {lang === 'vi' ? 'Giám sát & Điều hành' : 'Live Monitor & Ops'}
          </h2>
        </div>
        <button
          type="button"
          onClick={onCollapseRail}
          aria-label={lang === 'vi' ? 'Thu gọn cột phải' : 'Collapse right panel'}
          title={lang === 'vi' ? 'Thu gọn cột phải (Ctrl+Shift+M)' : 'Collapse right panel (Ctrl+Shift+M)'}
          className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer shrink-0"
        >
          <PanelRightClose className="w-4 h-4" />
        </button>
      </div>

      {/* Compact Segmented Switch */}
      <div className="px-2.5 py-2 border-b border-slate-200/80 dark:border-slate-800 flex items-center gap-1 bg-slate-50/45 dark:bg-slate-900/35 shrink-0">
        <button
          type="button"
          onClick={() => setTab('quotes')}
          className={`flex-1 px-1.5 py-1 rounded-lg text-[10px] font-medium transition whitespace-nowrap cursor-pointer ${
            tab === 'quotes'
              ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          {lang === 'vi' ? 'Báo giá' : 'Quotes'}{' '}
          <span className={`font-mono tabular-nums ${marginWatchCount > 0 ? 'text-amber-600 dark:text-amber-400' : 'opacity-75'}`}>
            ({liveQuotes.length})
          </span>
        </button>
        <button
          type="button"
          onClick={() => setTab('approvals')}
          className={`flex-1 px-1.5 py-1 rounded-lg text-[10px] font-medium transition whitespace-nowrap cursor-pointer ${
            tab === 'approvals'
              ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          {lang === 'vi' ? 'Duyệt LN' : 'Profit'}{' '}
          <span className="font-mono tabular-nums opacity-75">({pendingProfits.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('alerts')}
          className={`flex-1 px-1.5 py-1 rounded-lg text-[10px] font-medium transition whitespace-nowrap cursor-pointer ${
            tab === 'alerts'
              ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          {lang === 'vi' ? 'Báo' : 'Alerts'}{' '}
          <span className="font-mono tabular-nums opacity-75">({unreadNotifs})</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('schedule')}
          className={`flex-1 px-1.5 py-1 rounded-lg text-[10px] font-medium transition whitespace-nowrap cursor-pointer ${
            tab === 'schedule'
              ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          {lang === 'vi' ? 'Lịch' : 'Cut-off'}
        </button>
      </div>

      {/* Scrollable Feed */}
      <div className="flex-1 overflow-y-auto px-3 py-2.5 space-y-2">
        {tab === 'quotes' && (
          <>
            {liveQuotes.map(({ quote: q, fin }) => {
              const needsReview = !q.managerReviewedAt || q.updatedAt > q.managerReviewedAt;
              return (
                <div
                  key={q.id}
                  className={`p-2.5 rounded-xl border text-xs space-y-1 ${
                    fin.marginWatchFlagged
                      ? 'bg-amber-50/55 dark:bg-amber-950/20 border-amber-300/70 dark:border-amber-700/50'
                      : 'bg-white/65 dark:bg-slate-900/55 border-slate-200/75 dark:border-slate-800'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onNavigateModule('quotations')}
                      className="font-mono text-[11px] font-bold text-slate-900 dark:text-white truncate hover:underline cursor-pointer"
                    >
                      {q.quoteNo}
                    </button>
                    <span className="font-mono text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                      {q.status}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-700 dark:text-slate-300 truncate">
                    {q.customerName}
                  </p>
                  <div className="flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums">
                    <span className="text-slate-600 dark:text-slate-400">
                      {formatDisplayMoney(fin.netSellUsd, state.company.displayCurrency, state.company.usdToCurrency)}
                    </span>
                    <span className={fin.marginWatchFlagged ? 'font-bold text-amber-600 dark:text-amber-400' : 'font-semibold text-emerald-600 dark:text-emerald-400'}>
                      GP {fin.grossMarginPct.toFixed(1)}%
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-0.5 text-[10px]">
                    <span className="text-slate-500 truncate">{q.salesOwnerName}</span>
                    {can('quotation:approve') && needsReview ? (
                      <button
                        type="button"
                        onClick={() => reviewQuotation(q.id)}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md font-semibold bg-blue-600/12 text-blue-700 dark:text-blue-300 hover:bg-blue-600/20 cursor-pointer shrink-0 whitespace-nowrap"
                      >
                        <Eye className="w-2.5 h-2.5" />
                        {lang === 'vi' ? 'Đã xem' : 'Mark Seen'}
                      </button>
                    ) : (
                      <span className="text-emerald-600 dark:text-emerald-400 truncate">
                        {q.managerReviewedBy ? (lang === 'vi' ? 'Đã rà soát' : 'Reviewed') : ''}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </>
        )}

        {tab === 'approvals' && (
          <>
            {pendingProfits.length === 0 ? (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 py-6 text-center">
                {lang === 'vi' ? 'Không có lô hàng chờ duyệt Profit.' : 'All shipment profits are approved.'}
              </p>
            ) : (
              pendingProfits.map((s) => (
                <div
                  key={s.id}
                  className="p-2.5 rounded-xl bg-white/65 dark:bg-slate-900/55 border border-slate-200/75 dark:border-slate-800 flex items-center justify-between gap-2 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => onNavigateModule('finance')}
                    className="min-w-0 text-left cursor-pointer hover:opacity-80"
                  >
                    <p className="font-mono text-[11px] font-bold text-slate-900 dark:text-white truncate">
                      {s.jobNo} · {s.pol} → {s.pod}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      Profit · {s.customerName}
                    </p>
                  </button>
                  <button
                    type="button"
                    disabled={!can('profit:approve')}
                    onClick={() => approveShipmentProfit(s.id)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold bg-emerald-600/12 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-600/20 disabled:opacity-40 shrink-0 cursor-pointer whitespace-nowrap"
                  >
                    <CheckCircle2 className="w-3 h-3" />
                    Profit
                  </button>
                </div>
              ))
            )}
          </>
        )}

        {tab === 'alerts' && (
          <>
            {unreadNotifs > 0 && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={markAllNotificationsRead}
                  className="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  {lang === 'vi' ? 'Đánh dấu đã đọc' : 'Mark all read'}
                </button>
              </div>
            )}
            {state.notifications.map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => onNavigateModule(n.module)}
                className={`w-full text-left p-2.5 rounded-xl border transition cursor-pointer ${
                  !n.read
                    ? 'bg-blue-50/55 dark:bg-blue-950/25 border-blue-200/70 dark:border-blue-800/60'
                    : 'bg-white/60 dark:bg-slate-900/50 border-slate-200/70 dark:border-slate-800'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-slate-900 dark:text-white truncate flex items-center gap-1.5">
                    <Bell className="w-3 h-3 text-slate-400 shrink-0" />
                    <span className="truncate">{n.title}</span>
                  </span>
                  <span className="font-mono tabular-nums text-[10px] text-slate-400 shrink-0">
                    {n.timestamp.slice(11, 16)}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-400 line-clamp-2">
                  {n.message}
                </p>
              </button>
            ))}
          </>
        )}

        {tab === 'schedule' && (
          <>
            <button
              type="button"
              onClick={() => {
                if (onOpenScheduleChecker) {
                  onOpenScheduleChecker();
                } else {
                  onNavigateModule('pricing');
                }
              }}
              className="w-full text-center px-2.5 py-2 rounded-xl bg-blue-600/10 hover:bg-blue-600/15 border border-blue-500/25 text-[11px] font-semibold text-blue-700 dark:text-blue-300 transition cursor-pointer"
            >
              {lang === 'vi' ? 'Check lịch tàu ngay' : 'Check Sailing Schedules'}
            </button>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  if (onOpenTracking) {
                    onOpenTracking('vessel');
                  } else {
                    onNavigateModule('shipments');
                  }
                }}
                className="flex items-center justify-center gap-1 px-2 py-1.5 rounded-xl bg-sky-500/10 hover:bg-sky-500/15 border border-sky-500/25 text-[10.5px] font-semibold text-sky-700 dark:text-sky-300 transition cursor-pointer whitespace-nowrap"
              >
                <Navigation className="w-3 h-3 shrink-0" />
                {lang === 'vi' ? 'Tracking tàu' : 'Vessel'}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (onOpenTracking) {
                    onOpenTracking('cargo');
                  } else {
                    onNavigateModule('shipments');
                  }
                }}
                className="flex items-center justify-center gap-1 px-2 py-1.5 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/15 border border-emerald-500/25 text-[10.5px] font-semibold text-emerald-700 dark:text-emerald-300 transition cursor-pointer whitespace-nowrap"
              >
                <PackageSearch className="w-3 h-3 shrink-0" />
                {lang === 'vi' ? 'Tracking hàng' : 'Cargo'}
              </button>
            </div>
            {state.calendarEvents.map((ev) => (
              <button
                key={ev.id}
                type="button"
                onClick={() => onNavigateModule('team')}
                className="w-full text-left p-2.5 rounded-xl bg-white/60 dark:bg-slate-900/50 border border-slate-200/70 dark:border-slate-800 hover:bg-slate-100/70 dark:hover:bg-slate-800/60 transition cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-slate-500 dark:text-slate-400">
                  <span className="inline-flex items-center gap-1">
                    <CalendarIcon className="w-3 h-3" /> {ev.date} · {ev.time}
                  </span>
                  <span className="truncate">{ev.category}</span>
                </div>
                <p className="mt-1 text-[11px] font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {ev.title}
                </p>
                <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">PIC: {ev.ownerName}</p>
              </button>
            ))}
          </>
        )}
      </div>
    </div>
  );
};

