import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus,
  CheckCircle2,
  XCircle,
  Ship,
  Download,
  Mail,
  Printer,
  History,
  AlertTriangle,
  Eye,
  Send,
  Truck,
  Search,
  Users,
} from 'lucide-react';
import { useOs } from '../store/OsContext';
import type { ContainerType, Quotation, TransportMode } from '../domain/types';
import {
  calculateQuotationOptionFinancials,
  formatDisplayMoney,
} from '../domain/logisticsEngine';
import {
  canAccessSalesScopedRecord,
  getManagedSalesTeamIds,
  getSalesScopeLabel,
} from '../domain/rbac';
import { VIETNAM_PROVINCE_TRUCKING_RATES } from '../domain/globalCatalog';
import { downloadExcelWorkbook } from '../domain/excelUtils';
import {
  GlassCard,
  PrimaryButton,
  SecondaryButton,
  SectionHeader,
  SegmentedTabs,
  StatusText,
} from '../components/ui/GlassPrimitives';
import { QuotationWizardModal } from '../components/quotations/QuotationWizardModal';
import { QuotePdfTemplateModal } from '../components/quotations/QuotePdfTemplateModal';
import { QuoteEmailModal } from '../components/quotations/QuoteEmailModal';
import { isCurrentQuoteAttachment, quoteAttachmentRevision, type QuotePdfAttachment } from '../domain/quoteAttachment';

export const QuotationsModule: React.FC = () => {
  const {
    state,
    currentUser,
    lang,
    can,
    reviewQuotation,
    markQuotationStatus,
    convertQuotationToShipment,
    setActiveModule,
    openEmailComposer,
    pushToast,
  } = useOs();

  const [mainSection, setMainSection] = useState<'quotes' | 'trucking'>('quotes');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [ownerFilter, setOwnerFilter] = useState<string>('ALL');
  const [selectedId, setSelectedId] = useState<string>(state.quotations[0]?.id || '');
  const [watchNoteDraft, setWatchNoteDraft] = useState('');
  const [builderOpen, setBuilderOpen] = useState(false);
  const [wizardInitialMode, setWizardInitialMode] = useState<TransportMode | undefined>(undefined);
  const [wizardTruckingOn, setWizardTruckingOn] = useState<boolean>(false);
  const [wizardProvinceIdx, setWizardProvinceIdx] = useState<number | null>(null);
  const [emailModalOpen, setEmailModalOpen] = useState(false);
  const [printPreviewOpen, setPrintPreviewOpen] = useState(false);
  const [preparedPdfAttachment, setPreparedPdfAttachment] = useState<QuotePdfAttachment | null>(null);

  // Trucking tab filters
  const [truckRegion, setTruckRegion] = useState<'ALL' | 'SOUTH' | 'NORTH' | 'CENTRAL'>('ALL');
  const [truckSearch, setTruckSearch] = useState('');
  const [truckCont, setTruckCont] = useState<ContainerType>('40HC');

  const scopedQuotes = useMemo(
    () => state.quotations.filter((q) => canAccessSalesScopedRecord(currentUser, q.salesOwnerId, state.users)),
    [currentUser, state.quotations, state.users]
  );

  const scopeLabel = useMemo(
    () => getSalesScopeLabel(currentUser, state.users, lang),
    [currentUser, lang, state.users]
  );

  const teamFilterOptions = useMemo(() => {
    const scope = getManagedSalesTeamIds(currentUser, state.users);
    if (scope === 'ALL') return state.users.filter((u) => u.status !== 'LOCKED');
    return state.users.filter((u) => scope.includes(u.id));
  }, [currentUser, state.users]);

  const canFilterByOwner =
    currentUser.role === 'super_admin' ||
    currentUser.role === 'executive_director' ||
    currentUser.role === 'sales_manager';

  const ownerScopedQuotes = useMemo(() => {
    if (ownerFilter === 'ALL') return scopedQuotes;
    return scopedQuotes.filter((q) => q.salesOwnerId === ownerFilter);
  }, [ownerFilter, scopedQuotes]);

  const openWizardPreset = (opts?: { mode?: TransportMode; trucking?: boolean; provinceIdx?: number | null }) => {
    setWizardInitialMode(opts?.mode);
    setWizardTruckingOn(Boolean(opts?.trucking));
    setWizardProvinceIdx(opts?.provinceIdx ?? null);
    setBuilderOpen(true);
  };

  const quoteMetrics = useMemo(() => {
    let marginWatchCount = 0;
    let unreviewedCount = 0;
    let wonCount = 0;
    for (const q of ownerScopedQuotes) {
      const opt = q.options.find((o) => o.id === q.selectedOptionId) || q.options[0];
      const fin = calculateQuotationOptionFinancials(opt, q, state.company);
      if (fin.marginWatchFlagged && !['LOST', 'REJECTED'].includes(q.status)) marginWatchCount++;
      if (!q.managerReviewedAt || q.updatedAt > q.managerReviewedAt) unreviewedCount++;
      if (q.status === 'WON') wonCount++;
    }
    return {
      total: ownerScopedQuotes.length,
      marginWatchCount,
      unreviewedCount,
      wonCount,
    };
  }, [ownerScopedQuotes, state.company]);

  const filteredQuotes = useMemo(() => {
    if (statusFilter === 'ALL') return ownerScopedQuotes;
    if (statusFilter === 'MARGIN_WATCH') {
      return ownerScopedQuotes.filter((q) => {
        const opt = q.options.find((o) => o.id === q.selectedOptionId) || q.options[0];
        return calculateQuotationOptionFinancials(opt, q, state.company).marginWatchFlagged;
      });
    }
    if (statusFilter === 'UNREVIEWED') {
      return ownerScopedQuotes.filter((q) => !q.managerReviewedAt || q.updatedAt > q.managerReviewedAt);
    }
    return ownerScopedQuotes.filter((q) => q.status === statusFilter);
  }, [ownerScopedQuotes, state.company, statusFilter]);

  const selectedQuote = useMemo(
    () => ownerScopedQuotes.find((q) => q.id === selectedId) || filteredQuotes[0],
    [filteredQuotes, ownerScopedQuotes, selectedId]
  );
  const attachmentContext = useMemo(() => selectedQuote ? {
    actorId: currentUser.id,
    quoteId: selectedQuote.id,
    contentRevision: quoteAttachmentRevision(selectedQuote, state.company),
  } : null, [currentUser.id, selectedQuote, state.company]);
  const attachmentContextRef = useRef(attachmentContext);
  attachmentContextRef.current = attachmentContext;
  useEffect(() => {
    setPreparedPdfAttachment((previous) => attachmentContext && isCurrentQuoteAttachment(previous, attachmentContext) ? previous : null);
  }, [attachmentContext]);
  useEffect(() => {
    setEmailModalOpen(false);
    setPrintPreviewOpen(false);
    setPreparedPdfAttachment(null);
  }, [currentUser.id, selectedQuote?.id]);

  const openEmailWithPdf = (attachment: QuotePdfAttachment) => {
    const context = attachmentContextRef.current;
    if (!context || !isCurrentQuoteAttachment(attachment, context)) return;
    setPreparedPdfAttachment(attachment);
    setPrintPreviewOpen(false);
    setEmailModalOpen(true);
  };

  const savedTruckingRates = useMemo(
    () => state.rates.filter((r) => r.mode === 'TRUCKING' || r.mode === 'INLAND'),
    [state.rates]
  );

  const filteredTruckRows = useMemo(() => {
    const q = truckSearch.trim().toLowerCase();
    return VIETNAM_PROVINCE_TRUCKING_RATES.map((row, idx) => ({ row, idx })).filter(({ row }) => {
      if (truckRegion !== 'ALL' && row.region !== truckRegion) return false;
      if (!q) return true;
      return row.province.toLowerCase().includes(q) || row.hub.toLowerCase().includes(q);
    });
  }, [truckRegion, truckSearch]);

  const handleExportQuoteExcel = (quote: Quotation) => {
    const opt = quote.options.find((o) => o.id === quote.selectedOptionId) || quote.options[0];
    const fin = calculateQuotationOptionFinancials(opt, quote, state.company);
    const rows = opt.lines.map((l) => ({
      Code: l.code,
      Description: l.description,
      Basis: l.basis,
      Qty: l.quantity,
      Currency: l.currency,
      UnitBuy: l.unitBuy,
      UnitSell: l.unitSell,
      LineSell: l.unitSell * l.quantity,
    }));
    rows.push({
      Code: 'SUMMARY',
      Description: `Net Sell: $${fin.netSellUsd} | GP: $${fin.grossProfitUsd} (${fin.grossMarginPct}%) | Net Profit: $${fin.netProfitUsd}`,
      Basis: 'FLAT',
      Qty: 1,
      Currency: 'USD',
      UnitBuy: fin.totalBuyUsd,
      UnitSell: fin.netSellUsd,
      LineSell: fin.netSellUsd,
    });
    downloadExcelWorkbook(`${quote.quoteNo}_v${quote.version}.xls`, [{ name: quote.quoteNo, rows }]);
    pushToast({ title: lang === 'vi' ? `Đã xuất ${quote.quoteNo} ra Excel` : `Exported ${quote.quoteNo} to Excel`, tone: 'success' });
  };

  const handleConvert = (quoteId: string) => {
    const res = convertQuotationToShipment(quoteId);
    if (res.shipment && !res.duplicate) {
      setActiveModule('shipments');
    }
  };

  const statusTone = (s: Quotation['status']) => {
    if (s === 'WON' || s === 'APPROVED') return 'success';
    if (s === 'PENDING_APPROVAL') return 'warning';
    if (s === 'REJECTED' || s === 'LOST') return 'danger';
    return 'info';
  };

  const [selectedOptionOverrideId, setSelectedOptionOverrideId] = useState<string>('');

  const activeOpt = selectedQuote
    ? selectedQuote.options.find((o) => o.id === selectedOptionOverrideId) ||
      selectedQuote.options.find((o) => o.id === selectedQuote.selectedOptionId) ||
      selectedQuote.options[0]
    : undefined;
  const activeFin =
    selectedQuote && activeOpt
      ? calculateQuotationOptionFinancials(activeOpt, selectedQuote, state.company)
      : undefined;

  return (
    <div className="space-y-6">
      <SectionHeader
        title={lang === 'vi' ? 'Quản Lý Báo Giá' : 'Quotations'}
        subtitle={
          lang === 'vi'
            ? `Tạo báo giá nhanh 4 bước (có công tắc bật/tắt Trucking nội địa) & tra cứu bảng giá Trucking · ${scopeLabel}.`
            : `Build 4-step quotes with toggleable inland Trucking & integrated Trucking rate lookup · ${scopeLabel}.`
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <SecondaryButton
              size="sm"
              onClick={() => setMainSection((v) => (v === 'trucking' ? 'quotes' : 'trucking'))}
              className={
                mainSection === 'trucking'
                  ? 'border-amber-500/70 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                  : ''
              }
            >
              <Truck className="w-4 h-4" />
              {mainSection === 'trucking'
                ? lang === 'vi'
                  ? 'Ẩn Bảng giá Trucking'
                  : 'Hide Trucking Rates'
                : lang === 'vi'
                ? 'Bảng giá Trucking'
                : 'Trucking Rates'}
            </SecondaryButton>
            {can('quotation:write') && (
              <PrimaryButton size="sm" onClick={() => openWizardPreset({ mode: 'OCEAN_FCL', trucking: false })}>
                <Plus className="w-4 h-4" />
                {lang === 'vi' ? 'Lập báo giá mới' : 'New Quotation'}
              </PrimaryButton>
            )}
          </div>
        }
      />

      {/* Integrated Quotes vs Trucking Rates Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedTabs
          tabs={[
            { id: 'quotes', label: lang === 'vi' ? 'Danh sách báo giá' : 'Quotations', count: ownerScopedQuotes.length },
            { id: 'trucking', label: lang === 'vi' ? 'Giá & Báo giá Trucking' : 'Trucking Rates & Quote', count: VIETNAM_PROVINCE_TRUCKING_RATES.length },
          ]}
          activeId={mainSection}
          onChange={(id) => setMainSection(id as 'quotes' | 'trucking')}
        />
        {mainSection === 'quotes' && canFilterByOwner && teamFilterOptions.length > 1 && (
          <div className="flex items-center gap-2 text-xs">
            <Users className="w-3.5 h-3.5 text-slate-400" />
            <select
              value={ownerFilter}
              onChange={(e) => setOwnerFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
            >
              <option value="ALL">
                {lang === 'vi' ? `Tất cả nhân sự (${scopedQuotes.length})` : `All reps (${scopedQuotes.length})`}
              </option>
              {teamFilterOptions.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {mainSection === 'trucking' ? (
        <div className="space-y-4">
          <GlassCard padding="md" className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Truck className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                  {lang === 'vi' ? 'Bảng giá Trucking & Báo giá nhanh theo tỉnh' : 'Trucking Rates & Quick Quote'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {lang === 'vi'
                    ? 'Tích hợp ngay trong menu Báo giá — chọn tuyến tỉnh → cảng để lập báo giá Trucking ngay hoặc bật Trucking trong báo giá FCL/LCL.'
                    : 'Integrated inside Quotations — select any province-to-port lane to launch a Trucking quote immediately.'}
                </p>
              </div>
              {can('quotation:write') && (
                <PrimaryButton size="sm" onClick={() => openWizardPreset({ mode: 'TRUCKING', trucking: true })}>
                  <Truck className="w-4 h-4" />
                  {lang === 'vi' ? 'Tạo báo giá Trucking' : 'New Trucking Quote'}
                </PrimaryButton>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={truckSearch}
                  onChange={(e) => setTruckSearch(e.target.value)}
                  placeholder={lang === 'vi' ? 'Tìm tỉnh/KCN hoặc cảng (VD: Bình Dương, Cát Lái)...' : 'Search province or port...'}
                  className="w-full pl-9 pr-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                />
              </div>
              <select
                value={truckRegion}
                onChange={(e) => setTruckRegion(e.target.value as any)}
                className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
              >
                <option value="ALL">{lang === 'vi' ? 'Tất cả miền' : 'All Regions'}</option>
                <option value="SOUTH">{lang === 'vi' ? 'Miền Nam' : 'South'}</option>
                <option value="NORTH">{lang === 'vi' ? 'Miền Bắc' : 'North'}</option>
                <option value="CENTRAL">{lang === 'vi' ? 'Miền Trung' : 'Central'}</option>
              </select>
              <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
                {(['20DC', '40HC'] as ContainerType[]).map((ct) => (
                  <button
                    key={ct}
                    type="button"
                    onClick={() => setTruckCont(ct)}
                    className={`px-3 py-1.5 text-xs font-mono font-semibold cursor-pointer ${
                      truckCont === ct
                        ? 'bg-amber-500 text-white'
                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {ct}
                  </button>
                ))}
              </div>
            </div>

            {savedTruckingRates.length > 0 && (
              <div className="p-3 rounded-xl bg-blue-50/60 dark:bg-blue-950/25 border border-blue-200/70 dark:border-blue-900/50 space-y-1.5 text-xs">
                <p className="font-semibold text-blue-800 dark:text-blue-300">
                  {lang === 'vi'
                    ? `Bảng giá Trucking nội bộ đã lưu (${savedTruckingRates.length})`
                    : `Saved Internal Trucking Rate Cards (${savedTruckingRates.length})`}
                </p>
                <div className="flex flex-wrap gap-2">
                  {savedTruckingRates.map((r) => (
                    <span
                      key={r.id}
                      className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-blue-200/70 dark:border-blue-800 font-mono text-[11px]"
                    >
                      {r.pol} → {r.pod} · {r.carrierName} ({r.baseBuyRate.toLocaleString()} {r.currency})
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse min-w-[700px]">
                <thead>
                  <tr className="border-b border-slate-200/80 dark:border-slate-800 text-[11px] text-slate-500">
                    <th className="py-2.5 px-3">{lang === 'vi' ? 'Tỉnh / KCN → Cảng' : 'Province → Port'}</th>
                    <th className="py-2.5 px-2 text-right">{lang === 'vi' ? 'Khoảng cách' : 'Dist.'}</th>
                    <th className="py-2.5 px-2 text-right">{lang === 'vi' ? `Cước ${truckCont}` : `Rate ${truckCont}`}</th>
                    <th className="py-2.5 px-2 text-right">LOLO</th>
                    <th className="py-2.5 px-2 text-right">BOT</th>
                    <th className="py-2.5 px-2 text-right">{lang === 'vi' ? 'Hạ tầng' : 'Infra'}</th>
                    <th className="py-2.5 px-2 text-right">{lang === 'vi' ? 'Ước tính Sell (+12%)' : 'Est. Sell'}</th>
                    <th className="py-2.5 px-3 text-right">{lang === 'vi' ? 'Thao tác' : 'Action'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/65 dark:divide-slate-800/70">
                  {filteredTruckRows.map(({ row, idx }) => {
                    const is20 = truckCont === '20DC';
                    const baseVnd = (is20 ? row.rate20dcKvnd : row.rate40hcKvnd) * 1000;
                    const loloVnd = row.loloAvgKvnd * 1000;
                    const botVnd = row.tollAvgKvnd * 1000;
                    const infraVnd = (is20 ? Math.round(row.infraAvgKvnd / 2) : row.infraAvgKvnd) * 1000;
                    const estTotalSell = Math.round((baseVnd * 1.12 + loloVnd * 1.1 + botVnd * 1.08 + infraVnd) / 1000) * 1000;
                    return (
                      <tr key={`${row.province}-${row.hub}`} className="hover:bg-slate-50/70 dark:hover:bg-slate-900/40">
                        <td className="py-2.5 px-3">
                          <p className="font-semibold text-slate-900 dark:text-white">{row.province}</p>
                          <p className="text-[11px] text-slate-500">→ {row.hub}</p>
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {row.distanceKm} km
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                          {baseVnd.toLocaleString()}đ
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {loloVnd.toLocaleString()}đ
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {botVnd.toLocaleString()}đ
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {infraVnd.toLocaleString()}đ
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums font-bold text-amber-700 dark:text-amber-400">
                          {estTotalSell.toLocaleString()}đ
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          {can('quotation:write') && (
                            <SecondaryButton
                              size="sm"
                              onClick={() => openWizardPreset({ mode: 'TRUCKING', trucking: true, provinceIdx: idx })}
                            >
                              <Plus className="w-3.5 h-3.5" />
                              {lang === 'vi' ? 'Báo giá' : 'Quote'}
                            </SecondaryButton>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </GlassCard>
        </div>
      ) : (
        <>
      {/* Continuous Manager Quotation Monitor Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <GlassCard padding="sm">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            {lang === 'vi' ? 'Tổng báo giá đang theo dõi' : 'Tracked Quotations'}
          </p>
          <p className="mt-1 font-mono tabular-nums text-xl font-bold text-slate-900 dark:text-white">
            {quoteMetrics.total}
          </p>
        </GlassCard>
        <GlassCard padding="sm">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            {lang === 'vi' ? 'Cảnh báo biên LN (Watch)' : 'Margin Watch Flagged'}
          </p>
          <p className="mt-1 font-mono tabular-nums text-xl font-bold text-amber-600 dark:text-amber-400">
            {quoteMetrics.marginWatchCount}
          </p>
        </GlassCard>
        <GlassCard padding="sm">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            {lang === 'vi' ? 'Manager chưa rà soát' : 'Unreviewed Updates'}
          </p>
          <p className="mt-1 font-mono tabular-nums text-xl font-bold text-blue-600 dark:text-blue-400">
            {quoteMetrics.unreviewedCount}
          </p>
        </GlassCard>
        <GlassCard padding="sm">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            {lang === 'vi' ? 'Báo giá đã chốt (Won)' : 'Won Quotations'}
          </p>
          <p className="mt-1 font-mono tabular-nums text-xl font-bold text-emerald-600 dark:text-emerald-400">
            {quoteMetrics.wonCount}
          </p>
        </GlassCard>
      </div>

      <SegmentedTabs
        tabs={[
          { id: 'ALL', label: lang === 'vi' ? 'Tất cả' : 'All', count: ownerScopedQuotes.length },
          { id: 'MARGIN_WATCH', label: lang === 'vi' ? 'Theo dõi biên LN' : 'Margin Watch', count: quoteMetrics.marginWatchCount || undefined },
          { id: 'UNREVIEWED', label: lang === 'vi' ? 'Chưa rà soát' : 'Unreviewed', count: quoteMetrics.unreviewedCount || undefined },
          { id: 'SENT', label: lang === 'vi' ? 'Đã gửi khách' : 'Sent' },
          { id: 'WON', label: 'Won' },
          { id: 'DRAFT', label: lang === 'vi' ? 'Nháp' : 'Draft' },
        ]}
        activeId={statusFilter}
        onChange={setStatusFilter}
      />

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Quotation Register List */}
        <GlassCard className="xl:col-span-5 overflow-hidden" padding="none">
          <div className="divide-y divide-slate-200/70 dark:divide-slate-800/80">
            {filteredQuotes.map((qt) => {
              const opt = qt.options.find((o) => o.id === qt.selectedOptionId) || qt.options[0];
              const fin = calculateQuotationOptionFinancials(opt, qt, state.company);
              const isSel = selectedQuote?.id === qt.id;
              return (
                <button
                  key={qt.id}
                  type="button"
                  onClick={() => setSelectedId(qt.id)}
                  className={`w-full text-left p-4 transition cursor-pointer ${
                    isSel ? 'bg-blue-50/75 dark:bg-blue-950/35' : 'hover:bg-slate-100/50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-slate-900 dark:text-white">
                      {qt.quoteNo} <span className="text-slate-400 font-normal">v{qt.version}</span>
                    </span>
                    <StatusText label={qt.status} tone={statusTone(qt.status)} />
                  </div>
                  <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {qt.customerName}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    <span className="font-mono">{opt.pol} → {opt.pod}</span>
                    {qt.options.length > 1 && (
                      <span className="ml-1.5 font-semibold text-blue-600 dark:text-blue-400">
                        (+{qt.options.length - 1} {lang === 'vi' ? 'tuyến' : 'lanes'})
                      </span>
                    )}{' '}
                    · {opt.carrierName} · {qt.salesOwnerName}
                  </p>
                  <div className="mt-2.5 flex items-center justify-between gap-2 text-xs font-mono">
                    <span className="text-slate-800 dark:text-slate-200 font-semibold tabular-nums">
                      Sell: {formatDisplayMoney(fin.netSellUsd, state.company.displayCurrency, state.company.usdToCurrency)}
                    </span>
                    <div className="flex items-center gap-2.5">
                      {fin.marginWatchFlagged && (
                        <span className="text-[11px] font-sans font-semibold text-amber-600 dark:text-amber-400">
                          Watch
                        </span>
                      )}
                      <span className={fin.grossMarginPct >= state.company.minMarginApprovalPct ? 'text-emerald-700 dark:text-emerald-400 font-semibold tabular-nums' : 'text-amber-700 dark:text-amber-400 font-semibold tabular-nums'}>
                        GP: {fin.grossMarginPct.toFixed(1)}%
                      </span>
                    </div>
                  </div>
                  <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <Eye className="w-3 h-3 shrink-0" />
                    {qt.managerReviewedBy
                      ? lang === 'vi'
                        ? `Manager đã rà soát: ${qt.managerReviewedBy} (${qt.managerReviewedAt})`
                        : `Reviewed by ${qt.managerReviewedBy} (${qt.managerReviewedAt})`
                      : lang === 'vi'
                      ? 'Đang mở theo dõi liên tục — Chưa ghi nhận rà soát'
                      : 'Open for continuous monitoring — Unreviewed'}
                  </p>
                </button>
              );
            })}
            {filteredQuotes.length === 0 && (
              <p className="p-6 text-center text-xs text-slate-500">
                {lang === 'vi' ? 'Không có báo giá phù hợp bộ lọc.' : 'No quotations match this filter.'}
              </p>
            )}
          </div>
        </GlassCard>

        {/* Quotation Detail & Actions */}
        {selectedQuote && activeOpt && activeFin && (
          <GlassCard className="xl:col-span-7 space-y-5" padding="lg">
            <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200/80 dark:border-slate-800">
              <div>
                <div className="flex items-center gap-2 text-xs font-mono text-slate-500">
                  <span className="font-bold text-slate-900 dark:text-white">{selectedQuote.quoteNo}</span>
                  <span>· v{selectedQuote.version}</span>
                  <span>· {selectedQuote.mode}</span>
                  <span>· {selectedQuote.incoterm}</span>
                </div>
                <h2 className="mt-1 text-lg font-bold text-slate-900 dark:text-white">
                  {selectedQuote.customerName}
                </h2>
                <p className="text-xs text-slate-500">
                  {selectedQuote.commodity}
                  {selectedQuote.hsCode ? ` · HS: ${selectedQuote.hsCode}` : ''}
                  {` · ${lang === 'vi' ? 'Người báo giá' : 'Sales'}: ${selectedQuote.salesOwnerName}`}
                  {` · Valid: `}<span className="font-mono">{selectedQuote.validUntil}</span>
                </p>
                {(selectedQuote.customerContactName || selectedQuote.customerEmail || selectedQuote.salesOwnerPhone) && (
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {selectedQuote.customerContactName && `${lang === 'vi' ? 'PIC KH' : 'Client PIC'}: ${selectedQuote.customerContactName}`}
                    {selectedQuote.customerEmail ? ` (${selectedQuote.customerEmail})` : ''}
                    {selectedQuote.salesOwnerPhone ? ` · ${lang === 'vi' ? 'SĐT Sales' : 'Sales Tel'}: ${selectedQuote.salesOwnerPhone}` : ''}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <SecondaryButton size="sm" onClick={() => handleExportQuoteExcel(selectedQuote)}>
                  <Download className="w-3.5 h-3.5" /> Excel
                </SecondaryButton>
                <SecondaryButton size="sm" onClick={() => setPrintPreviewOpen(true)}>
                  <Printer className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" /> {lang === 'vi' ? 'Xuất PDF' : 'Export PDF'}
                </SecondaryButton>
                <SecondaryButton size="sm" onClick={() => setEmailModalOpen(true)}>
                  <Mail className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" /> {lang === 'vi' ? 'Mẫu Email' : 'Mail Preview'}
                </SecondaryButton>
                <SecondaryButton
                  size="sm"
                  onClick={() =>
                    openEmailComposer({
                      to: selectedQuote.customerEmail || '',
                      subject: `Báo giá ${selectedQuote.quoteNo}: ${activeOpt.pol} → ${activeOpt.pod} (${selectedQuote.customerName})`,
                      category: 'QUOTATION',
                      linkedQuoteId: selectedQuote.id,
                      linkedCustomerId: selectedQuote.customerId,
                      body: [
                        `Kính gửi Quý khách hàng ${selectedQuote.customerName},`,
                        '',
                        `Sunrise Logistics xin gửi báo giá ${selectedQuote.quoteNo} (${selectedQuote.mode}) tuyến ${activeOpt.pol} → ${activeOpt.pod}.`,
                        `Hiệu lực đến: ${selectedQuote.validUntil}.`,
                        `Hãng tàu / Vận chuyển: ${activeOpt.carrierName} (${activeOpt.transitDays} ngày).`,
                        '',
                        'Vui lòng phản hồi email này nếu cần điều chỉnh lịch xe / lịch tàu hoặc phụ phí Trucking (LOLO, hạ tầng, dầu DO, chờ xe...).',
                        '',
                        'Trân trọng,',
                        selectedQuote.salesOwnerName,
                      ].join('\n'),
                    })
                  }
                >
                  <Mail className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" /> {lang === 'vi' ? 'Gửi Email' : 'Send Mail'}
                </SecondaryButton>
              </div>
            </div>

            {/* Financial Summary Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div>
                <p className="text-slate-500">{lang === 'vi' ? 'Tổng giá vốn (Buy)' : 'Total Cost'}</p>
                <p className="mt-1 font-mono text-base font-bold text-slate-900 dark:text-white">
                  {formatDisplayMoney(activeFin.totalBuyUsd, state.company.displayCurrency, state.company.usdToCurrency)}
                </p>
              </div>
              <div>
                <p className="text-slate-500">{lang === 'vi' ? 'Giá bán sau CK' : 'Net Selling'}</p>
                <p className="mt-1 font-mono text-base font-bold text-blue-700 dark:text-blue-400">
                  {formatDisplayMoney(activeFin.netSellUsd, state.company.displayCurrency, state.company.usdToCurrency)}
                </p>
              </div>
              <div>
                <p className="text-slate-500">{lang === 'vi' ? 'Lợi nhuận gộp (GP)' : 'Gross Profit'}</p>
                <p className="mt-1 font-mono text-base font-bold text-emerald-700 dark:text-emerald-400">
                  {formatDisplayMoney(activeFin.grossProfitUsd, state.company.displayCurrency, state.company.usdToCurrency)}{' '}
                  <span className="text-xs">({activeFin.grossMarginPct.toFixed(1)}%)</span>
                </p>
              </div>
              <div>
                <p className="text-slate-500">{lang === 'vi' ? 'Lợi nhuận ròng (Net)' : 'Net Profit'}</p>
                <p className="mt-1 font-mono text-base font-bold text-violet-700 dark:text-violet-400">
                  {formatDisplayMoney(activeFin.netProfitUsd, state.company.displayCurrency, state.company.usdToCurrency)}
                </p>
                <p className="text-[11px] font-mono text-slate-500">
                  Comm: ${activeFin.commissionUsd} · Disc: ${activeFin.discountUsd}
                </p>
              </div>
            </div>

            {/* Advisory Margin & Discount Watch (Non-blocking continuous monitoring) */}
            {activeFin.marginWatchFlagged && (
              <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">
                    {lang === 'vi'
                      ? 'Cảnh báo theo dõi biên lợi nhuận (Không chặn gửi khách / chốt đơn)'
                      : 'Advisory Margin Watch (Issuance Not Blocked)'}
                  </p>
                  <p className="mt-0.5">{activeFin.approvalReasons.join(' · ')}</p>
                </div>
              </div>
            )}

            {/* Multi-Carrier Options Comparison */}
            {selectedQuote.options.length > 1 && (
              <div className="space-y-2">
                <p className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  {lang === 'vi' ? 'Phương án tuyến / hãng vận tải' : 'Carrier Route Options'}
                </p>
                <div className="grid sm:grid-cols-2 gap-3">
                  {selectedQuote.options.map((opt) => {
                    const f = calculateQuotationOptionFinancials(opt, selectedQuote, state.company);
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setSelectedOptionOverrideId(opt.id)}
                        className={`text-left p-3 rounded-xl border text-xs transition cursor-pointer ${
                          opt.id === activeOpt.id
                            ? 'border-blue-500 bg-blue-50/40 dark:bg-blue-950/30 ring-1 ring-blue-500/30'
                            : 'border-slate-200 dark:border-slate-800 hover:border-blue-300'
                        }`}
                      >
                        <p className="font-bold text-slate-900 dark:text-white">{opt.label}</p>
                        <p className="text-[11px] text-slate-500 font-mono mt-0.5">
                          {opt.pol} → {opt.pod} · {opt.transitDays}d · {opt.freeTime}
                        </p>
                        <p className="mt-1.5 font-mono font-semibold text-blue-700 dark:text-blue-400 tabular-nums">
                          Sell ${f.netSellUsd.toLocaleString()} · GP {f.grossMarginPct.toFixed(1)}%
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Charge Lines (Stacked cards on mobile, table on sm+) */}
            <div className="sm:hidden space-y-2">
              {activeOpt.lines.map((l) => (
                <div
                  key={`m-${l.id}`}
                  className="p-3 rounded-xl bg-slate-50/80 dark:bg-white/[0.04] border border-slate-200/70 dark:border-white/[0.08] space-y-1.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 dark:text-white">
                        <span className="font-mono text-[#2563EB] dark:text-[#60A5FA]">{l.code}</span>{' '}
                        {l.category === 'LOCAL' && (
                          <span className="text-[10px] font-mono text-amber-700 dark:text-amber-400">[Local]</span>
                        )}
                      </p>
                      <p className="text-[11.5px] text-slate-600 dark:text-zinc-400 truncate">{l.description}</p>
                    </div>
                    <span className="font-mono text-xs font-semibold text-slate-500 dark:text-zinc-400 shrink-0">
                      ×{l.quantity} {l.currency}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 pt-1.5 border-t border-slate-200/60 dark:border-white/[0.07] font-mono text-[11.5px]">
                    <div>
                      <span className="block text-[10px] font-sans text-slate-400">Buy</span>
                      <span className="text-slate-600 dark:text-zinc-300">{l.unitBuy.toLocaleString()}</span>
                    </div>
                    <div className="text-right">
                      <span className="block text-[10px] font-sans text-slate-400">Sell</span>
                      <span className="font-bold text-slate-900 dark:text-white">{l.unitSell.toLocaleString()}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200/80 dark:border-slate-800 text-[11px] text-slate-500">
                    <th className="py-2 pr-3">{lang === 'vi' ? 'Khoản mục' : 'Charge Item'}</th>
                    <th className="py-2 px-2 text-right">Qty</th>
                    <th className="py-2 px-2 text-right">CCY</th>
                    <th className="py-2 px-2 text-right">Unit Buy</th>
                    <th className="py-2 pl-2 text-right">Unit Sell</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800/70 font-mono">
                  {activeOpt.lines.map((l) => (
                    <tr key={l.id}>
                      <td className="py-2.5 pr-3 font-sans">
                        <span className="font-mono font-semibold text-slate-900 dark:text-white">{l.code}</span>{' '}
                        <span className="text-slate-600 dark:text-slate-300">{l.description}</span>
                        {l.category === 'LOCAL' && (
                          <span className="ml-1.5 text-[10px] font-mono text-amber-700 dark:text-amber-400">
                            [Local]
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-2 text-right">{l.quantity}</td>
                      <td className="py-2.5 px-2 text-right">{l.currency}</td>
                      <td className="py-2.5 px-2 text-right text-slate-600 dark:text-slate-400">{l.unitBuy.toLocaleString()}</td>
                      <td className="py-2.5 pl-2 text-right font-semibold text-slate-900 dark:text-white">{l.unitSell.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Validity, Payment Terms & Notes */}
            {(selectedQuote.validityNote || selectedQuote.paymentTerms || selectedQuote.notes) && (
              <div className="p-3.5 rounded-xl bg-slate-50/70 dark:bg-slate-900/50 border border-slate-200/70 dark:border-slate-800 space-y-2 text-xs">
                {selectedQuote.localChargeMode && (
                  <p className="text-[11px] font-mono text-slate-500">
                    Local Charge Mode: <strong className="text-slate-700 dark:text-slate-300">{selectedQuote.localChargeMode}</strong>
                  </p>
                )}
                {selectedQuote.validityNote && (
                  <p className="text-slate-700 dark:text-slate-300">
                    <strong className="text-slate-900 dark:text-white">{lang === 'vi' ? 'Hiệu lực:' : 'Validity:'}</strong>{' '}
                    {selectedQuote.validityNote}
                  </p>
                )}
                {selectedQuote.paymentTerms && (
                  <p className="text-slate-700 dark:text-slate-300">
                    <strong className="text-slate-900 dark:text-white">{lang === 'vi' ? 'Thanh toán:' : 'Payment Terms:'}</strong>{' '}
                    {selectedQuote.paymentTerms}
                  </p>
                )}
                {selectedQuote.notes && (
                  <p className="text-slate-600 dark:text-slate-400 whitespace-pre-line">
                    <strong className="text-slate-900 dark:text-white">{lang === 'vi' ? 'Ghi chú:' : 'Notes:'}</strong>{'\n'}
                    {selectedQuote.notes}
                  </p>
                )}
              </div>
            )}

            {/* Sales Direct Workflow Actions (No mandatory manager approval lock) */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-200/80 dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-2">
                {['DRAFT', 'APPROVED', 'PENDING_APPROVAL'].includes(selectedQuote.status) && (
                  <SecondaryButton
                    size="sm"
                    disabled={!can('quotation:write')}
                    onClick={() => markQuotationStatus(selectedQuote.id, 'SENT')}
                  >
                    <Send className="w-3.5 h-3.5" />
                    {lang === 'vi' ? 'Đánh dấu Đã gửi khách' : 'Mark Sent'}
                  </SecondaryButton>
                )}
                {['DRAFT', 'SENT', 'APPROVED', 'PENDING_APPROVAL'].includes(selectedQuote.status) && (
                  <>
                    <SecondaryButton
                      size="sm"
                      disabled={!can('quotation:write')}
                      onClick={() => markQuotationStatus(selectedQuote.id, 'WON')}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                      {lang === 'vi' ? 'Chốt Won' : 'Mark Won'}
                    </SecondaryButton>
                    <SecondaryButton
                      size="sm"
                      disabled={!can('quotation:write')}
                      onClick={() => markQuotationStatus(selectedQuote.id, 'LOST')}
                    >
                      <XCircle className="w-3.5 h-3.5 text-rose-500" />
                      {lang === 'vi' ? 'Đánh dấu Lost' : 'Mark Lost'}
                    </SecondaryButton>
                  </>
                )}
              </div>

              {['DRAFT', 'APPROVED', 'SENT', 'WON'].includes(selectedQuote.status) && (
                <PrimaryButton size="sm" onClick={() => handleConvert(selectedQuote.id)}>
                  <Ship className="w-4 h-4" />
                  {selectedQuote.convertedShipmentId
                    ? lang === 'vi' ? 'Đã chuyển Lô hàng (Kiểm tra trùng)' : 'Converted (Idempotency Check)'
                    : lang === 'vi' ? 'Chuyển thành Lô hàng (Booking)' : 'Convert → Shipment'}
                </PrimaryButton>
              )}
            </div>

            {/* Continuous Manager Tracking & Review Note Panel (Non-blocking) */}
            <div className="p-3.5 rounded-xl bg-slate-100/75 dark:bg-slate-900/65 border border-slate-200/80 dark:border-slate-800 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                  <Eye className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  {lang === 'vi' ? 'Theo dõi liên tục của Manager (Không chặn quy trình)' : 'Continuous Manager Monitoring'}
                </span>
                {selectedQuote.managerReviewedBy ? (
                  <span className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400">
                    {selectedQuote.managerReviewedBy} · {selectedQuote.managerReviewedAt}
                  </span>
                ) : (
                  <span className="text-[11px] text-slate-500">
                    {lang === 'vi' ? 'Chưa có ghi chú rà soát' : 'No review note yet'}
                  </span>
                )}
              </div>
              {selectedQuote.managerWatchNote && (
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  “{selectedQuote.managerWatchNote}”
                </p>
              )}
              {can('quotation:approve') && (
                <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 pt-1">
                  <input
                    value={watchNoteDraft}
                    onChange={(e) => setWatchNoteDraft(e.target.value)}
                    placeholder={
                      lang === 'vi'
                        ? 'Ghi chú theo dõi biên LN / lưu ý thương mại cho Sales...'
                        : 'Log continuous margin watch note for Sales...'
                    }
                    className="flex-1 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
                  />
                  <SecondaryButton
                    size="sm"
                    onClick={() => {
                      reviewQuotation(selectedQuote.id, watchNoteDraft);
                      setWatchNoteDraft('');
                    }}
                  >
                    <Eye className="w-3.5 h-3.5" />
                    {lang === 'vi' ? 'Ghi nhận theo dõi' : 'Log Review'}
                  </SecondaryButton>
                </div>
              )}
            </div>

            {/* Version History */}
            <div className="pt-3 border-t border-slate-200/70 dark:border-slate-800">
              <p className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5 mb-2">
                <History className="w-3.5 h-3.5" />
                {lang === 'vi' ? 'Lịch sử phiên bản báo giá' : 'Quotation Version History'}
              </p>
              <div className="space-y-1.5 text-xs">
                {selectedQuote.versions.map((v) => (
                  <div key={v.version} className="flex flex-wrap items-center justify-between gap-2 text-slate-600 dark:text-slate-400">
                    <span>
                      <strong className="font-mono text-slate-900 dark:text-white">v{v.version}</strong> · {v.savedAt} · {v.savedBy} — {v.changeNote}
                    </span>
                    <span className="font-mono">Sell ${v.totalSellUsd.toLocaleString()} · GP ${v.grossProfitUsd.toLocaleString()}</span>
                  </div>
                ))}
              </div>
            </div>
          </GlassCard>
        )}
      </div>
      </>
      )}

      {/* Step-by-Step Quotation Builder Wizard */}
      <QuotationWizardModal
        open={builderOpen}
        onClose={() => {
          setBuilderOpen(false);
          setWizardProvinceIdx(null);
        }}
        onCreated={(created) => {
          setSelectedId(created.id);
          setMainSection('quotes');
        }}
        initialMode={wizardInitialMode}
        initialTruckingEnabled={wizardTruckingOn}
        initialTruckingProvinceIdx={wizardProvinceIdx}
      />

      {/* Enhanced Quotation E-mail Composer */}
      {selectedQuote && (
        <QuoteEmailModal
          open={emailModalOpen}
          onClose={() => { setEmailModalOpen(false); setPreparedPdfAttachment(null); }}
          quote={selectedQuote}
          company={state.company}
          lang={lang}
          preparedAttachment={preparedPdfAttachment}
          onOpenPdfExport={() => { setPreparedPdfAttachment(null); setPrintPreviewOpen(true); }}
          onMarkSent={() => markQuotationStatus(selectedQuote.id, 'SENT')}
          onNotify={(title, tone = 'success') => pushToast({ title, tone })}
        />
      )}

      {/* Smart Template PDF Proposal Studio */}
      {selectedQuote && (
        <QuotePdfTemplateModal
          open={printPreviewOpen}
          onClose={() => setPrintPreviewOpen(false)}
          quote={selectedQuote}
          company={state.company}
          lang={lang}
          onNotify={(title, tone = 'success') => pushToast({ title, tone })}
          onOpenEmail={openEmailWithPdf}
        />
      )}
    </div>
  );
};
