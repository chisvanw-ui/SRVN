import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  CalendarClock,
  Copy,
  Download,
  LayoutGrid,
  List,
  Plus,
  Scale,
  Search,
  Ship,
  Sparkles,
  Trash2,
  Truck,
  Upload,
} from 'lucide-react';
import { TRUCKING_SURCHARGE_TEMPLATES } from '../domain/truckingSurcharges';
import { useOs } from '../store/OsContext';
import type {
  ContainerType,
  CurrencyCode,
  FreightRate,
  SurchargeItem,
  TransportMode,
} from '../domain/types';
import { toUsd } from '../domain/logisticsEngine';
import { downloadExcelWorkbook, parseTabularImport } from '../domain/excelUtils';
import {
  GlassCard,
  ModalDialog,
  PrimaryButton,
  SecondaryButton,
  SectionHeader,
  SegmentedTabs,
  StatusText,
} from '../components/ui/GlassPrimitives';
import {
  AiPricingParserPanel,
  mapParsedRateToPayload,
  type ParsedRateDraft,
  type ParsedRfqDraft,
} from '../components/pricing/AiPricingParserPanel';

function daysUntilDate(dateStr: string): number {
  const target = new Date(dateStr).getTime();
  if (Number.isNaN(target)) return 999;
  const now = new Date().setHours(0, 0, 0, 0);
  return Math.ceil((target - now) / 86400000);
}

export const PricingModule: React.FC = () => {
  const { state, lang, can, addRate, importRatesBatch, addRfq, updateRfqStatus, setActiveModule, pushToast } = useOs();
  const [tab, setTab] = useState<'rates' | 'compare' | 'rfq' | 'carriers'>('rates');
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');
  const [modeFilter, setModeFilter] = useState<'ALL' | TransportMode>('ALL');
  const [laneFilter, setLaneFilter] = useState<string>('ALL');
  const [onlyExpiring, setOnlyExpiring] = useState(false);
  const [sortBy, setSortBy] = useState<'cost_asc' | 'validity' | 'transit'>('cost_asc');
  const [search, setSearch] = useState('');
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);

  const [addRateOpen, setAddRateOpen] = useState(false);
  const [addRateTab, setAddRateTab] = useState<'manual' | 'ai'>('manual');
  const [addRfqOpen, setAddRfqOpen] = useState(false);
  const [addRfqTab, setAddRfqTab] = useState<'manual' | 'ai'>('manual');
  const [rfqFilter, setRfqFilter] = useState<'ALL' | 'OPEN' | 'QUOTED' | 'AWARDED'>('ALL');
  const [compareLane, setCompareLane] = useState(
    state.rates[0] ? `${state.rates[0].pol} → ${state.rates[0].pod}` : 'VNSGN → USLAX'
  );
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [rateForm, setRateForm] = useState<{
    mode: TransportMode;
    carrierId: string;
    pol: string;
    pod: string;
    containerType: ContainerType;
    transitDays: number;
    frequency: string;
    currency: CurrencyCode;
    baseBuyRate: number;
    validFrom: string;
    validTo: string;
    freeTimeDemDet: string;
    notes: string;
    surcharges: SurchargeItem[];
    localCharges: SurchargeItem[];
  }>({
    mode: 'OCEAN_FCL',
    carrierId: state.carriers[0]?.id || 'car-msk',
    pol: 'VNSGN',
    pod: 'USLAX',
    containerType: '40HC',
    transitDays: 20,
    frequency: 'Weekly',
    currency: 'USD',
    baseBuyRate: 2750,
    validFrom: new Date().toISOString().slice(0, 10),
    validTo: '2027-01-31',
    freeTimeDemDet: '14 Days Combined',
    notes: '',
    surcharges: [],
    localCharges: [],
  });

  const [rfqForm, setRfqForm] = useState({
    customerId: state.customers[0]?.id || '',
    mode: 'OCEAN_FCL' as TransportMode,
    pol: 'VNSGN',
    pod: 'DEHAM',
    volumeSummary: '4x40HC General Cargo',
    targetPriceUsd: 13500,
    deadline: '2026-12-22',
  });

  const rateSnapshots = useMemo(() => {
    return state.rates.map((r) => {
      const baseCostUsd = toUsd(r.baseBuyRate, r.currency, state.company.usdToCurrency);
      const surCostUsd = r.surcharges.reduce(
        (s, item) => s + toUsd(item.buyAmount, item.currency, state.company.usdToCurrency),
        0
      );
      const locCostUsd = r.localCharges.reduce(
        (s, item) => s + toUsd(item.buyAmount, item.currency, state.company.usdToCurrency),
        0
      );
      const allInCostUsd = baseCostUsd + surCostUsd + locCostUsd;
      const daysLeft = daysUntilDate(r.validTo);
      return {
        rate: r,
        baseCostUsd,
        surCostUsd,
        locCostUsd,
        allInCostUsd,
        daysLeft,
        expired: daysLeft < 0,
        expiringSoon: daysLeft >= 0 && daysLeft <= 14,
      };
    });
  }, [state.company.usdToCurrency, state.rates]);

  const availableLanes = useMemo(() => {
    return Array.from(new Set(state.rates.map((r) => `${r.pol} → ${r.pod}`)));
  }, [state.rates]);

  const filteredSnapshots = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = rateSnapshots.filter(({ rate: r, expiringSoon, expired }) => {
      if (modeFilter !== 'ALL' && r.mode !== modeFilter) return false;
      if (laneFilter !== 'ALL' && `${r.pol} → ${r.pod}` !== laneFilter) return false;
      if (onlyExpiring && !(expiringSoon || expired)) return false;
      if (!q) return true;
      return (
        r.code.toLowerCase().includes(q) ||
        r.carrierName.toLowerCase().includes(q) ||
        r.pol.toLowerCase().includes(q) ||
        r.pod.toLowerCase().includes(q) ||
        (r.containerType || '').toLowerCase().includes(q) ||
        r.surcharges.some((s) => s.code.toLowerCase().includes(q)) ||
        r.localCharges.some((l) => l.code.toLowerCase().includes(q))
      );
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'validity') return a.daysLeft - b.daysLeft;
      if (sortBy === 'transit') return a.rate.transitDays - b.rate.transitDays;
      return a.allInCostUsd - b.allInCostUsd;
    });
  }, [laneFilter, modeFilter, onlyExpiring, rateSnapshots, search, sortBy]);

  const repoMetrics = useMemo(() => {
    const expiringCount = rateSnapshots.filter((x) => x.expiringSoon || x.expired).length;
    const lowestAllIn =
      filteredSnapshots.length > 0
        ? Math.min(...filteredSnapshots.map((x) => x.allInCostUsd))
        : 0;
    const uniqueLanes = new Set(state.rates.map((r) => `${r.pol} → ${r.pod}`)).size;
    return {
      totalRates: state.rates.length,
      uniqueLanes,
      expiringCount,
      lowestAllIn,
    };
  }, [filteredSnapshots, rateSnapshots, state.rates]);

  const comparedRates = useMemo(() => {
    return rateSnapshots
      .filter((x) => `${x.rate.pol} → ${x.rate.pod}` === compareLane)
      .sort((a, b) => a.allInCostUsd - b.allInCostUsd);
  }, [compareLane, rateSnapshots]);

  const rfqCounts = useMemo(() => {
    return {
      all: state.rfqs.length,
      open: state.rfqs.filter((r) => r.status === 'OPEN').length,
      quoted: state.rfqs.filter((r) => r.status === 'QUOTED').length,
      awarded: state.rfqs.filter((r) => r.status === 'AWARDED').length,
    };
  }, [state.rfqs]);

  const filteredRfqs = useMemo(() => {
    if (rfqFilter === 'ALL') return state.rfqs;
    return state.rfqs.filter((r) => r.status === rfqFilter);
  }, [rfqFilter, state.rfqs]);

  const handleApplyParsedRate = (draft: ParsedRateDraft, saveImmediately: boolean) => {
    const payload = mapParsedRateToPayload(draft, state.carriers);
    if (saveImmediately) {
      addRate(payload);
      setAddRateOpen(false);
      setTab('rates');
      return;
    }
    setRateForm({
      mode: payload.mode,
      carrierId: payload.carrierId,
      pol: payload.pol,
      pod: payload.pod,
      containerType: payload.containerType || '40HC',
      transitDays: payload.transitDays,
      frequency: payload.frequency,
      currency: payload.currency,
      baseBuyRate: payload.baseBuyRate,
      validFrom: payload.validFrom,
      validTo: payload.validTo,
      freeTimeDemDet: payload.freeTimeDemDet,
      notes: payload.notes || '',
      surcharges: payload.surcharges,
      localCharges: payload.localCharges,
    });
    setAddRateTab('manual');
    setAddRateOpen(true);
    pushToast({
      title: lang === 'vi' ? 'Đã đổ dữ liệu AI sang form nhập giá cost để kiểm tra' : 'Loaded AI draft into manual rate form',
      tone: 'info',
    });
  };

  const handleApplyParsedRatesBatch = (drafts: ParsedRateDraft[]) => {
    if (drafts.length === 0) return;
    drafts.forEach((draft) => {
      const payload = mapParsedRateToPayload(draft, state.carriers);
      addRate(payload);
    });
    setAddRateOpen(false);
    setTab('rates');
    pushToast({
      title:
        lang === 'vi'
          ? `Đã lưu ${drafts.length} biểu giá từ file báo giá cũ vào Kho giá`
          : `Saved ${drafts.length} rate(s) from quote file into Rate Repository`,
      tone: 'success',
    });
  };

  const handleApplyParsedRfq = (draft: ParsedRfqDraft, saveImmediately: boolean) => {
    const matchedCust =
      state.customers.find((c) => c.companyName.toLowerCase() === draft.customerName.toLowerCase()) ||
      state.customers.find((c) => c.companyName.toLowerCase().includes(draft.customerName.toLowerCase())) ||
      state.customers[0];

    if (saveImmediately) {
      addRfq({
        customerId: matchedCust?.id || 'cus-1',
        customerName: draft.customerName || matchedCust?.companyName || 'Customer',
        mode: draft.mode,
        pol: draft.pol,
        pod: draft.pod,
        volumeSummary: draft.volumeSummary || 'General Cargo',
        targetPriceUsd: draft.targetPriceUsd,
        deadline: draft.deadline,
        assignedPricingUser: 'Trần Thảo Linh',
      });
      setAddRfqOpen(false);
      setTab('rfq');
      return;
    }

    setRfqForm({
      customerId: matchedCust?.id || state.customers[0]?.id || '',
      mode: draft.mode,
      pol: draft.pol,
      pod: draft.pod,
      volumeSummary: draft.volumeSummary || 'General Cargo',
      targetPriceUsd: draft.targetPriceUsd,
      deadline: draft.deadline,
    });
    setAddRfqTab('manual');
    setAddRfqOpen(true);
    pushToast({
      title: lang === 'vi' ? 'Đã đổ dữ liệu AI sang form RFQ để kiểm tra' : 'Loaded AI draft into RFQ form',
      tone: 'info',
    });
  };

  const handleDuplicateRateToForm = (r: FreightRate) => {
    setRateForm({
      mode: r.mode,
      carrierId: r.carrierId,
      pol: r.pol,
      pod: r.pod,
      containerType: r.containerType || '40HC',
      transitDays: r.transitDays,
      frequency: r.frequency,
      currency: r.currency,
      baseBuyRate: r.baseBuyRate,
      validFrom: new Date().toISOString().slice(0, 10),
      validTo: r.validTo,
      freeTimeDemDet: r.freeTimeDemDet,
      notes: r.notes || '',
      surcharges: r.surcharges.map((s) => ({ ...s })),
      localCharges: r.localCharges.map((l) => ({ ...l })),
    });
    setAddRateTab('manual');
    setAddRateOpen(true);
  };

  const handleExportExcel = () => {
    const rows = state.rates.map((r) => ({
      Code: r.code,
      Mode: r.mode,
      Carrier: r.carrierName,
      POL: r.pol,
      POD: r.pod,
      Equipment: r.containerType || '-',
      Currency: r.currency,
      BaseCost: r.baseBuyRate,
      TransitDays: r.transitDays,
      ValidFrom: r.validFrom,
      ValidTo: r.validTo,
      FreeTime: r.freeTimeDemDet,
    }));
    downloadExcelWorkbook(`Sunrise_Freight_Rates_${new Date().toISOString().slice(0, 10)}.xls`, [
      { name: 'Sunrise_Rates', rows },
    ]);
    pushToast({ title: lang === 'vi' ? 'Đã xuất bảng giá cost ra file Excel' : 'Exported cost rates to Excel', tone: 'success' });
  };

  const handleImportExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const json = parseTabularImport(text);
      const parsed: Omit<FreightRate, 'id' | 'code'>[] = json
        .filter((row) => row.POL && row.POD)
        .map((row) => ({
          mode: (row.Mode as TransportMode) || 'OCEAN_FCL',
          carrierId: 'car-msk',
          carrierName: String(row.Carrier || 'Maersk Line'),
          pol: String(row.POL),
          pod: String(row.POD),
          containerType: (row.Equipment as ContainerType) || '40HC',
          transitDays: Number(row.TransitDays) || 20,
          frequency: 'Weekly',
          currency: (row.Currency as CurrencyCode) || 'USD',
          baseBuyRate: Number(row.BaseCost ?? row.CostRate ?? row.BaseBuy) || 2500,
          surcharges: [],
          localCharges: [],
          validFrom: String(row.ValidFrom || '2026-12-17'),
          validTo: String(row.ValidTo || '2027-02-28'),
          freeTimeDemDet: String(row.FreeTime || '14 Days Combined'),
        }));
      if (parsed.length === 0) {
        pushToast({
          title: lang === 'vi' ? 'File chưa có cột POL/POD hợp lệ (hỗ trợ .xls/.csv)' : 'No valid POL/POD rows (.xls/.csv supported)',
          tone: 'warning',
        });
      } else {
        importRatesBatch(parsed);
      }
    } catch {
      pushToast({ title: lang === 'vi' ? 'Không thể đọc file nhập khẩu' : 'Failed to parse import file', tone: 'error' });
    }
    e.target.value = '';
  };

  const handleSaveRate = (e: React.FormEvent) => {
    e.preventDefault();
    const carrier = state.carriers.find((c) => c.id === rateForm.carrierId);
    addRate({
      mode: rateForm.mode,
      carrierId: rateForm.carrierId,
      carrierName: carrier?.name || 'Maersk Line',
      pol: rateForm.pol.toUpperCase(),
      pod: rateForm.pod.toUpperCase(),
      containerType: rateForm.mode === 'OCEAN_FCL' || rateForm.mode === 'INLAND' ? rateForm.containerType : undefined,
      transitDays: Math.max(1, Number(rateForm.transitDays) || 1),
      frequency: rateForm.frequency || 'Weekly',
      currency: rateForm.currency,
      baseBuyRate: Math.max(0, Number(rateForm.baseBuyRate) || 0),
      validFrom: rateForm.validFrom,
      validTo: rateForm.validTo,
      freeTimeDemDet: rateForm.freeTimeDemDet || '14 Days Combined',
      notes: rateForm.notes.trim() || undefined,
      surcharges: rateForm.surcharges.filter((s) => s.code.trim()),
      localCharges: rateForm.localCharges.filter((l) => l.code.trim()),
    });
    setAddRateOpen(false);
  };

  const handleSaveRfq = (e: React.FormEvent) => {
    e.preventDefault();
    const cust = state.customers.find((c) => c.id === rfqForm.customerId);
    addRfq({
      ...rfqForm,
      pol: rfqForm.pol.toUpperCase(),
      pod: rfqForm.pod.toUpperCase(),
      customerName: cust?.companyName || 'Customer',
      assignedPricingUser: 'Trần Thảo Linh',
    });
    setAddRfqOpen(false);
  };

  const updateChargeItem = (
    listKey: 'surcharges' | 'localCharges',
    idx: number,
    patch: Partial<SurchargeItem>
  ) => {
    setRateForm((prev) => ({
      ...prev,
      [listKey]: prev[listKey].map((item, i) => (i === idx ? { ...item, ...patch } : item)),
    }));
  };

  const getModeVisual = (mode: TransportMode) => {
    if (mode === 'TRUCKING' || mode === 'INLAND') {
      return { icon: Truck, label: 'TRUCKING', accent: 'text-amber-600 dark:text-amber-400 bg-amber-500/12 border-amber-500/25' };
    }
    if (mode === 'OCEAN_LCL') {
      return { icon: Ship, label: 'LCL', accent: 'text-indigo-600 dark:text-indigo-400 bg-indigo-500/12 border-indigo-500/25' };
    }
    return { icon: Ship, label: 'FCL', accent: 'text-blue-600 dark:text-blue-400 bg-blue-500/12 border-blue-500/25' };
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        title={lang === 'vi' ? 'Quản Lý Giá Cước, Kho Giá & RFQ' : 'Pricing, Visual Rate Bank & RFQ Desk'}
        subtitle={
          lang === 'vi'
            ? 'Phân tích tin nhắn báo giá hãng tàu / RFQ bằng AI song song với nhập thủ công (giá Cost — giá Sell do Sales quyết định khi tạo báo giá).'
            : 'Parse carrier rate & RFQ messages with AI alongside manual cost entry (Sales sets sell prices on quotations).'
        }
        actions={
          <>
            <input ref={fileInputRef} type="file" accept=".xlsx,.xls,.csv" onChange={handleImportExcel} className="hidden" />
            <SecondaryButton size="sm" onClick={() => setAiDrawerOpen((v) => !v)}>
              <Sparkles className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              {aiDrawerOpen
                ? lang === 'vi' ? 'Ẩn AI phân tích' : 'Hide AI Parser'
                : lang === 'vi' ? 'AI nhập file / tin nhắn' : 'AI File / Message'}
            </SecondaryButton>
            {can('pricing:write') && (
              <SecondaryButton size="sm" onClick={() => fileInputRef.current?.click()}>
                <Upload className="w-4 h-4" />
                {lang === 'vi' ? 'Nhập Excel' : 'Import Excel'}
              </SecondaryButton>
            )}
            <SecondaryButton size="sm" onClick={handleExportExcel}>
              <Download className="w-4 h-4" />
              {lang === 'vi' ? 'Xuất Excel' : 'Export Excel'}
            </SecondaryButton>
            {can('pricing:write') && (
              <PrimaryButton
                size="sm"
                onClick={() => {
                  setAddRateTab('manual');
                  setAddRateOpen(true);
                }}
              >
                <Plus className="w-4 h-4" />
                {lang === 'vi' ? 'Thêm biểu giá' : 'Add Rate'}
              </PrimaryButton>
            )}
          </>
        }
      />

      {/* Parallel AI File & Message Parser Drawer (always accessible for both Rates & RFQs) */}
      {aiDrawerOpen && (
        <AiPricingParserPanel
          target={tab === 'rfq' ? 'RFQ' : 'AUTO'}
          defaultInputMode={tab === 'rfq' ? 'text' : 'file'}
          onApplyRate={handleApplyParsedRate}
          onApplyRatesBatch={handleApplyParsedRatesBatch}
          onApplyRfq={handleApplyParsedRfq}
        />
      )}

      {/* Primary Module Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedTabs
          tabs={[
            { id: 'rates', label: lang === 'vi' ? 'Kho giá trực quan' : 'Rate Repository', count: state.rates.length },
            { id: 'compare', label: lang === 'vi' ? 'So sánh hãng vận tải' : 'Rate Comparison' },
            { id: 'rfq', label: 'RFQ Desk', count: state.rfqs.length },
            { id: 'carriers', label: lang === 'vi' ? 'Hãng tàu' : 'Ocean Carriers', count: state.carriers.filter((c) => c.type === 'OCEAN').length },
          ]}
          activeId={tab}
          onChange={(id) => setTab(id as typeof tab)}
        />
        <SecondaryButton size="sm" onClick={() => setActiveModule('tracking')}>
          <CalendarClock className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
          {lang === 'vi' ? 'Lịch tàu & Tracking' : 'Schedules & Tracking'}
        </SecondaryButton>

        {tab === 'rates' && (
          <div className="inline-flex p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800/80 gap-1">
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                viewMode === 'cards'
                  ? 'bg-white dark:bg-slate-950 text-blue-700 dark:text-blue-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
              aria-label="Card View"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>{lang === 'vi' ? 'Thẻ trực quan' : 'Cards'}</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                viewMode === 'table'
                  ? 'bg-white dark:bg-slate-950 text-blue-700 dark:text-blue-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
              aria-label="Table View"
            >
              <List className="w-3.5 h-3.5" />
              <span>{lang === 'vi' ? 'Bảng' : 'Table'}</span>
            </button>
          </div>
        )}
      </div>

      {/* ================= VISUAL RATE REPOSITORY ================= */}
      {tab === 'rates' && (
        <div className="space-y-4">
          {/* KPI Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <GlassCard padding="sm">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {lang === 'vi' ? 'Biểu giá đang lưu' : 'Stored Cost Rates'}
              </p>
              <p className="mt-1 font-mono tabular-nums text-xl font-bold text-slate-900 dark:text-white">
                {repoMetrics.totalRates}
              </p>
              <p className="text-[10.5px] text-slate-500">
                {lang === 'vi' ? `Đang hiển thị ${filteredSnapshots.length}` : `Showing ${filteredSnapshots.length}`}
              </p>
            </GlassCard>

            <GlassCard padding="sm">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {lang === 'vi' ? 'Tuyến đang phủ sóng' : 'Active Trade Lanes'}
              </p>
              <p className="mt-1 font-mono tabular-nums text-xl font-bold text-blue-700 dark:text-blue-400">
                {repoMetrics.uniqueLanes}
              </p>
              <p className="text-[10.5px] text-slate-500">FCL · LCL · Air · Inland</p>
            </GlassCard>

            <GlassCard padding="sm">
              <button
                type="button"
                onClick={() => setOnlyExpiring((v) => !v)}
                className="w-full text-left cursor-pointer"
              >
                <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
                  <CalendarClock className="w-3 h-3 text-amber-500" />
                  {lang === 'vi' ? 'Sắp / đã hết hạn (≤14d)' : 'Expiring / Expired (≤14d)'}
                </p>
                <p className={`mt-1 font-mono tabular-nums text-xl font-bold ${repoMetrics.expiringCount > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                  {repoMetrics.expiringCount}
                </p>
                <p className="text-[10.5px] text-blue-600 dark:text-blue-400">
                  {onlyExpiring ? (lang === 'vi' ? 'Đang lọc · Nhấn để bỏ' : 'Filtered · Click to clear') : (lang === 'vi' ? 'Nhấn để lọc nhanh' : 'Click to filter')}
                </p>
              </button>
            </GlassCard>

            <GlassCard padding="sm">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {lang === 'vi' ? 'All-In Cost thấp nhất (bộ lọc)' : 'Lowest All-In Cost (USD)'}
              </p>
              <p className="mt-1 font-mono tabular-nums text-xl font-bold text-emerald-700 dark:text-emerald-400">
                ${repoMetrics.lowestAllIn.toLocaleString(undefined, { maximumFractionDigits: 0 })}
              </p>
              <p className="text-[10.5px] text-slate-500">
                {lang === 'vi' ? 'Quy đổi USD gồm phụ phí & local' : 'USD equiv. incl. local & surcharges'}
              </p>
            </GlassCard>
          </div>

          {/* Filter Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={lang === 'vi' ? 'Tìm POL, POD, hãng, mã phí...' : 'Search lane, carrier, charge...'}
                  className="pl-9 pr-3 py-1.5 w-52 sm:w-60 rounded-xl text-xs glass-panel focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <SegmentedTabs
                tabs={[
                  { id: 'ALL', label: lang === 'vi' ? 'Tất cả' : 'All' },
                  { id: 'OCEAN_FCL', label: 'FCL' },
                  { id: 'OCEAN_LCL', label: 'LCL' },
                  { id: 'TRUCKING', label: 'Trucking' },
                ]}
                activeId={modeFilter}
                onChange={(id) => setModeFilter(id as 'ALL' | TransportMode)}
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                value={laneFilter}
                onChange={(e) => setLaneFilter(e.target.value)}
                aria-label="Filter by lane"
                className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[11.5px]"
              >
                <option value="ALL">{lang === 'vi' ? 'Mọi tuyến' : 'All Lanes'}</option>
                {availableLanes.map((l) => (
                  <option key={l} value={l}>{l}</option>
                ))}
              </select>

              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                aria-label="Sort rates"
                className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11.5px]"
              >
                <option value="cost_asc">{lang === 'vi' ? 'Giá Cost thấp nhất' : 'Lowest Cost'}</option>
                <option value="validity">{lang === 'vi' ? 'Sắp hết hạn trước' : 'Expiring First'}</option>
                <option value="transit">{lang === 'vi' ? 'Transit nhanh nhất' : 'Fastest Transit'}</option>
              </select>
            </div>
          </div>

          {/* CARD GRID VIEW */}
          {viewMode === 'cards' ? (
            filteredSnapshots.length === 0 ? (
              <GlassCard padding="lg" className="text-center text-xs text-slate-500">
                {lang === 'vi' ? 'Không có biểu giá phù hợp bộ lọc hiện tại.' : 'No rates match your current filters.'}
              </GlassCard>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {filteredSnapshots.map(({ rate: r, baseCostUsd, surCostUsd, locCostUsd, allInCostUsd, daysLeft, expired, expiringSoon }) => {
                  const visual = getModeVisual(r.mode);
                  const ModeIcon = visual.icon;
                  const safeTotal = Math.max(allInCostUsd, 1);
                  const basePct = Math.round((baseCostUsd / safeTotal) * 100);
                  const surPct = Math.round((surCostUsd / safeTotal) * 100);
                  const locPct = Math.max(0, 100 - basePct - surPct);
                  const validityColor = expired
                    ? 'bg-rose-500'
                    : expiringSoon
                    ? 'bg-amber-500'
                    : 'bg-emerald-500';
                  const validityText = expired
                    ? lang === 'vi' ? 'Đã hết hạn' : 'Expired'
                    : expiringSoon
                    ? lang === 'vi' ? `Còn ${daysLeft} ngày` : `${daysLeft}d left`
                    : lang === 'vi' ? `Còn hiệu lực (${daysLeft}d)` : `Valid (${daysLeft}d)`;

                  return (
                    <GlassCard key={r.id} padding="md" className="flex flex-col gap-3.5 relative overflow-hidden">
                      {/* Top accent bar reflecting validity health */}
                      <div className={`h-1 w-full absolute top-0 inset-x-0 ${validityColor}`} />

                      {/* Header */}
                      <div className="flex items-start justify-between gap-2 pt-1">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${visual.accent}`}>
                            <ModeIcon className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-slate-900 dark:text-white truncate">{r.carrierName}</p>
                            <p className="text-[11px] font-mono text-slate-500">
                              {r.code} · {visual.label}{r.containerType ? ` · ${r.containerType}` : ''}
                            </p>
                          </div>
                        </div>
                        <StatusText label={validityText} tone={expired ? 'danger' : expiringSoon ? 'warning' : 'success'} />
                      </div>

                      {/* Visual Route Diagram */}
                      <div className="p-3 rounded-xl bg-slate-50/80 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-800">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-bold text-sm text-slate-900 dark:text-white">{r.pol}</span>
                          <div className="flex-1 flex flex-col items-center min-w-0">
                            <span className="text-[10.5px] font-mono text-slate-500">
                              {r.transitDays}d · {r.frequency}
                            </span>
                            <div className="w-full flex items-center gap-1 mt-0.5">
                              <span className="w-1.5 h-1.5 rounded-full bg-blue-500 shrink-0" />
                              <span className="flex-1 h-[1.5px] bg-gradient-to-r from-blue-500 to-emerald-500" />
                              <ArrowRight className="w-3 h-3 text-emerald-500 shrink-0" />
                            </div>
                          </div>
                          <span className="font-mono font-bold text-sm text-slate-900 dark:text-white">{r.pod}</span>
                        </div>
                        <p className="mt-1.5 text-[10.5px] text-slate-500 text-center">
                          Free Time: <span className="font-medium text-slate-700 dark:text-slate-300">{r.freeTimeDemDet}</span> · Valid to <span className="font-mono">{r.validTo}</span>
                        </p>
                      </div>

                      {/* Prominent Cost Summary + Proportional Bar */}
                      <div className="space-y-2">
                        <div className="flex items-baseline justify-between gap-2">
                          <div>
                            <p className="text-[10.5px] text-slate-500">{lang === 'vi' ? 'Tổng All-In Cost (USD quy đổi)' : 'All-In Cost (USD equiv.)'}</p>
                            <p className="font-mono text-xl font-bold text-slate-900 dark:text-white tabular-nums">
                              ${allInCostUsd.toLocaleString(undefined, { maximumFractionDigits: 0 })}
                            </p>
                          </div>
                          <div className="text-right">
                            <p className="text-[10.5px] text-slate-500">{lang === 'vi' ? 'Cước gốc' : 'Base Rate'}</p>
                            <p className="font-mono font-semibold text-sm text-blue-700 dark:text-blue-400 tabular-nums">
                              {r.baseBuyRate.toLocaleString()} {r.currency}
                            </p>
                          </div>
                        </div>

                        {/* Visual Cost Breakdown Bar */}
                        <div className="h-2 w-full rounded-full overflow-hidden flex bg-slate-200 dark:bg-slate-800">
                          <div className="bg-blue-600 h-full" style={{ width: `${basePct}%` }} title={`Base ${basePct}%`} />
                          {surPct > 0 && <div className="bg-amber-500 h-full" style={{ width: `${surPct}%` }} title={`Surcharges ${surPct}%`} />}
                          {locPct > 0 && <div className="bg-emerald-500 h-full" style={{ width: `${locPct}%` }} title={`Local ${locPct}%`} />}
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[10.5px] font-mono text-slate-500">
                          <span className="inline-flex items-center gap-1">
                            <span className="w-2 h-2 rounded-full bg-blue-600" /> Base ${baseCostUsd.toFixed(0)}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <span className="w-2 h-2 rounded-full bg-amber-500" /> Sur ${surCostUsd.toFixed(0)}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <span className="w-2 h-2 rounded-full bg-emerald-500" /> Local ${locCostUsd.toFixed(0)}
                          </span>
                        </div>
                      </div>

                      {/* Surcharge & Local Charge Details */}
                      {(r.surcharges.length > 0 || r.localCharges.length > 0) && (
                        <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800 flex flex-wrap gap-1.5 text-[10.5px] font-mono">
                          {r.surcharges.map((s, i) => (
                            <span
                              key={`s-${s.code}-${i}`}
                              className="px-2 py-0.5 rounded-md bg-amber-500/10 text-amber-800 dark:text-amber-300 border border-amber-500/20"
                            >
                              {s.code}: {s.buyAmount.toLocaleString()} {s.currency}
                            </span>
                          ))}
                          {r.localCharges.map((l, i) => (
                            <span
                              key={`l-${l.code}-${i}`}
                              className="px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 border border-emerald-500/20"
                            >
                              {l.code}: {l.buyAmount.toLocaleString()} {l.currency}
                            </span>
                          ))}
                        </div>
                      )}

                      {/* Footer Actions */}
                      <div className="mt-auto pt-2 border-t border-slate-200/70 dark:border-slate-800 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setCompareLane(`${r.pol} → ${r.pod}`);
                            setTab('compare');
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                        >
                          <Scale className="w-3.5 h-3.5" />
                          {lang === 'vi' ? 'So sánh tuyến' : 'Compare Lane'}
                        </button>
                        {can('pricing:write') && (
                          <button
                            type="button"
                            onClick={() => handleDuplicateRateToForm(r)}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                          >
                            <Copy className="w-3 h-3" />
                            {lang === 'vi' ? 'Nhân bản' : 'Duplicate'}
                          </button>
                        )}
                      </div>
                    </GlassCard>
                  );
                })}
              </div>
            )
          ) : (
            /* UPGRADED TABLE VIEW (Bento stacked cards on mobile, full table on md+) */
            <div className="space-y-2.5">
              <div className="md:hidden space-y-2.5">
                {filteredSnapshots.map(({ rate: r, allInCostUsd, daysLeft, expired, expiringSoon }) => {
                  const visual = getModeVisual(r.mode);
                  const ModeIcon = visual.icon;
                  return (
                    <GlassCard key={`m-${r.id}`} padding="sm" className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-mono text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5 flex-wrap">
                            <span>{r.pol}</span>
                            <ArrowRight className="w-3 h-3 text-[#2563EB] dark:text-[#60A5FA] shrink-0" />
                            <span>{r.pod}</span>
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-zinc-400 flex items-center gap-1 mt-0.5 truncate">
                            <ModeIcon className="w-3 h-3 shrink-0" />
                            <span className="truncate">{r.carrierName} · {r.containerType || visual.label} · {r.transitDays}d</span>
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="font-mono text-base font-bold text-[#2563EB] dark:text-[#60A5FA] tabular-nums leading-tight">
                            ${allInCostUsd.toLocaleString(undefined, { maximumFractionDigits: 0 })}
                          </p>
                          <p className="text-[10px] font-mono text-slate-400">All-In USD</p>
                        </div>
                      </div>

                      {(r.surcharges.length > 0 || r.localCharges.length > 0) && (
                        <div className="pt-2 border-t border-slate-200/70 dark:border-white/[0.07] flex flex-wrap gap-x-3 gap-y-1 text-[11px] font-mono">
                          {r.surcharges.map((s, i) => (
                            <span key={`ms-${s.code}-${i}`} className="text-amber-700 dark:text-amber-400">
                              {s.code}: {s.buyAmount.toLocaleString()} {s.currency}
                            </span>
                          ))}
                          {r.localCharges.map((l, i) => (
                            <span key={`ml-${l.code}-${i}`} className="text-emerald-700 dark:text-emerald-400">
                              {l.code}: {l.buyAmount.toLocaleString()} {l.currency}
                            </span>
                          ))}
                        </div>
                      )}

                      <div className="pt-2 border-t border-slate-200/70 dark:border-white/[0.07] flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-mono text-slate-500 dark:text-zinc-400">
                          {r.code} · {r.baseBuyRate.toLocaleString()} {r.currency}
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-slate-500 dark:text-zinc-400">{r.validTo}</span>
                          <StatusText
                            label={
                              expired
                                ? lang === 'vi' ? 'Hết hạn' : 'Expired'
                                : expiringSoon
                                ? lang === 'vi' ? `Còn ${daysLeft}d` : `${daysLeft}d left`
                                : lang === 'vi' ? 'Hiệu lực' : 'Valid'
                            }
                            tone={expired ? 'danger' : expiringSoon ? 'warning' : 'success'}
                          />
                        </div>
                      </div>
                    </GlassCard>
                  );
                })}
              </div>

              <GlassCard padding="none" className="hidden md:block overflow-hidden">
                <div className="overflow-x-auto touch-scroll">
                  <table className="w-full min-w-[740px] text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200/80 dark:border-slate-800 text-[11px] font-semibold text-slate-500">
                        <th className="py-3 px-4">{lang === 'vi' ? 'Mã / Phương thức' : 'Code / Mode'}</th>
                        <th className="py-3 px-4">{lang === 'vi' ? 'Tuyến & Hãng' : 'Lane & Carrier'}</th>
                        <th className="py-3 px-4">{lang === 'vi' ? 'Phụ phí & Local (Cost)' : 'Surcharges & Local (Cost)'}</th>
                        <th className="py-3 px-4 text-right">{lang === 'vi' ? 'Cước gốc' : 'Base Cost'}</th>
                        <th className="py-3 px-4 text-right">All-In (USD)</th>
                        <th className="py-3 px-4 text-right">{lang === 'vi' ? 'Hiệu lực' : 'Validity'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/65 dark:divide-slate-800/70 text-xs">
                      {filteredSnapshots.map(({ rate: r, allInCostUsd, daysLeft, expired, expiringSoon }) => {
                        const visual = getModeVisual(r.mode);
                        const ModeIcon = visual.icon;
                        return (
                          <tr key={r.id} className="hover:bg-slate-100/50 dark:hover:bg-slate-800/40">
                            <td className="py-3.5 px-4">
                              <p className="font-mono font-semibold text-slate-900 dark:text-white">{r.code}</p>
                              <p className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                                <ModeIcon className="w-3 h-3" /> {visual.label} {r.containerType ? `· ${r.containerType}` : ''}
                              </p>
                            </td>
                            <td className="py-3.5 px-4">
                              <p className="font-mono font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                                <span>{r.pol}</span>
                                <ArrowRight className="w-3 h-3 text-blue-500" />
                                <span>{r.pod}</span>
                              </p>
                              <p className="text-[11px] text-slate-500 mt-0.5">
                                {r.carrierName} · {r.transitDays}d · {r.frequency}
                              </p>
                            </td>
                            <td className="py-3.5 px-4 text-[11px] text-slate-600 dark:text-slate-400">
                              {r.surcharges.length + r.localCharges.length === 0 ? (
                                <span>—</span>
                              ) : (
                                <div className="space-y-0.5 font-mono">
                                  {r.surcharges.map((s, i) => (
                                    <p key={`s-${s.code}-${i}`} className="text-amber-700 dark:text-amber-400">
                                      {s.code}: {s.buyAmount.toLocaleString()} {s.currency}
                                    </p>
                                  ))}
                                  {r.localCharges.map((l, i) => (
                                    <p key={`l-${l.code}-${i}`} className="text-emerald-700 dark:text-emerald-400">
                                      {l.code}: {l.buyAmount.toLocaleString()} {l.currency}
                                    </p>
                                  ))}
                                </div>
                              )}
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono font-semibold text-blue-700 dark:text-blue-400 tabular-nums">
                              {r.baseBuyRate.toLocaleString()} {r.currency}
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                              ${allInCostUsd.toLocaleString(undefined, { maximumFractionDigits: 0 })}
                            </td>
                            <td className="py-3.5 px-4 text-right">
                              <p className="font-mono text-slate-700 dark:text-slate-300">{r.validTo}</p>
                              <StatusText
                                label={
                                  expired
                                    ? lang === 'vi' ? 'Hết hạn' : 'Expired'
                                    : expiringSoon
                                    ? lang === 'vi' ? `Còn ${daysLeft}d` : `${daysLeft}d left`
                                    : lang === 'vi' ? 'Còn hiệu lực' : 'Valid'
                                }
                                tone={expired ? 'danger' : expiringSoon ? 'warning' : 'success'}
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </GlassCard>
            </div>
          )}
        </div>
      )}

      {/* ================= COMPARE TAB ================= */}
      {tab === 'compare' && (
        <GlassCard padding="lg" className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Scale className="w-4 h-4 text-blue-600" />
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                {lang === 'vi' ? 'Ma trận So sánh Giá Cost All-in (USD quy đổi)' : 'All-In Carrier Cost Comparison (USD)'}
              </h2>
            </div>
            <select
              value={compareLane}
              onChange={(e) => setCompareLane(e.target.value)}
              className="px-3.5 py-2 rounded-xl text-xs font-mono font-semibold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
            >
              {availableLanes.map((l) => (
                <option key={l} value={l}>{l}</option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {comparedRates.map((item, idx) => (
              <div
                key={item.rate.id}
                className={`p-5 rounded-2xl border space-y-3 ${
                  idx === 0
                    ? 'bg-emerald-50/60 dark:bg-emerald-950/20 border-emerald-400/60'
                    : 'bg-white/75 dark:bg-slate-900/65 border-slate-200/80 dark:border-slate-800'
                }`}
              >
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-sm font-bold text-slate-900 dark:text-white">{item.rate.carrierName}</p>
                    <p className="text-xs font-mono text-slate-500">{item.rate.code} · {item.rate.containerType || item.rate.mode}</p>
                  </div>
                  {idx === 0 && (
                    <StatusText label={lang === 'vi' ? 'Cost tốt nhất' : 'Lowest Cost'} tone="success" />
                  )}
                </div>
                <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-200/70 dark:border-slate-800 text-xs">
                  <div>
                    <p className="text-slate-500">All-In Cost</p>
                    <p className="font-mono text-base font-bold text-slate-900 dark:text-white tabular-nums">
                      ${item.allInCostUsd.toFixed(0)}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">{lang === 'vi' ? 'Cước gốc' : 'Base Freight'}</p>
                    <p className="font-mono text-base font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
                      ${item.baseCostUsd.toFixed(0)}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">{lang === 'vi' ? 'Phụ phí & Local' : 'Surcharges & Local'}</p>
                    <p className="font-mono font-medium text-slate-700 dark:text-slate-300 tabular-nums">
                      ${(item.surCostUsd + item.locCostUsd).toFixed(0)}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">Transit / Free Time</p>
                    <p className="font-mono text-slate-700 dark:text-slate-300">
                      {item.rate.transitDays}d · {item.rate.freeTimeDemDet}
                    </p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </GlassCard>
      )}

      {/* ================= RFQ DESK ================= */}
      {tab === 'rfq' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { id: 'ALL' as const, label: lang === 'vi' ? 'Tất cả RFQ' : 'All RFQs', count: rfqCounts.all, tone: 'text-slate-900 dark:text-white' },
              { id: 'OPEN' as const, label: lang === 'vi' ? 'Đang chờ giá' : 'Open', count: rfqCounts.open, tone: 'text-amber-600 dark:text-amber-400' },
              { id: 'QUOTED' as const, label: lang === 'vi' ? 'Đã trả giá' : 'Quoted', count: rfqCounts.quoted, tone: 'text-blue-600 dark:text-blue-400' },
              { id: 'AWARDED' as const, label: lang === 'vi' ? 'Đã chốt' : 'Awarded', count: rfqCounts.awarded, tone: 'text-emerald-600 dark:text-emerald-400' },
            ].map((item) => (
              <GlassCard key={item.id} padding="sm">
                <button
                  type="button"
                  onClick={() => setRfqFilter(item.id)}
                  className="w-full text-left cursor-pointer"
                >
                  <p className="text-[11px] text-slate-500">{item.label}</p>
                  <p className={`mt-1 font-mono tabular-nums text-xl font-bold ${item.tone}`}>{item.count}</p>
                  {rfqFilter === item.id && (
                    <p className="text-[10px] font-semibold text-blue-600 dark:text-blue-400 mt-0.5">
                      {lang === 'vi' ? 'Đang lọc' : 'Active filter'}
                    </p>
                  )}
                </button>
              </GlassCard>
            ))}
          </div>

          <GlassCard padding="lg" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                {lang === 'vi' ? 'Danh sách Yêu cầu Hỏi giá (RFQ)' : 'Active RFQ Queue'}
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                <SecondaryButton
                  size="sm"
                  onClick={() => {
                    setAddRfqTab('ai');
                    setAddRfqOpen(true);
                  }}
                >
                  <Sparkles className="w-3.5 h-3.5 text-blue-600" />
                  {lang === 'vi' ? 'AI đọc tin nhắn RFQ' : 'AI Parse RFQ'}
                </SecondaryButton>
                <PrimaryButton
                  size="sm"
                  onClick={() => {
                    setAddRfqTab('manual');
                    setAddRfqOpen(true);
                  }}
                >
                  <Plus className="w-4 h-4" />
                  {lang === 'vi' ? 'Tạo RFQ mới' : 'New RFQ'}
                </PrimaryButton>
              </div>
            </div>
            <div className="divide-y divide-slate-200/70 dark:divide-slate-800">
              {filteredRfqs.map((rfq) => (
                <div key={rfq.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div>
                    <p className="font-mono font-bold text-slate-900 dark:text-white">
                      {rfq.rfqNo} · {rfq.pol} → {rfq.pod} ({rfq.mode})
                    </p>
                    <p className="text-slate-600 dark:text-slate-400 mt-0.5">
                      {rfq.customerName} · {rfq.volumeSummary}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Target: <span className="font-mono">${rfq.targetPriceUsd.toLocaleString()}</span> · Deadline: <span className="font-mono">{rfq.deadline}</span> · PIC: {rfq.assignedPricingUser}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <StatusText
                      label={rfq.status}
                      tone={rfq.status === 'AWARDED' ? 'success' : rfq.status === 'QUOTED' ? 'info' : 'warning'}
                    />
                    {rfq.status === 'OPEN' && (
                      <SecondaryButton size="sm" onClick={() => updateRfqStatus(rfq.id, 'QUOTED')}>
                        {lang === 'vi' ? 'Đánh dấu đã báo giá' : 'Mark Quoted'}
                      </SecondaryButton>
                    )}
                    {rfq.status === 'QUOTED' && (
                      <PrimaryButton size="sm" onClick={() => updateRfqStatus(rfq.id, 'AWARDED')}>
                        {lang === 'vi' ? 'Chốt RFQ' : 'Award'}
                      </PrimaryButton>
                    )}
                  </div>
                </div>
              ))}
              {filteredRfqs.length === 0 && (
                <p className="py-6 text-center text-xs text-slate-500">
                  {lang === 'vi' ? 'Không có RFQ nào trong mục này.' : 'No RFQs match this filter.'}
                </p>
              )}
            </div>
          </GlassCard>
        </div>
      )}

      {/* ================= CARRIERS ================= */}
      {tab === 'carriers' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {state.carriers.filter((c) => c.type === 'OCEAN').map((c) => (
            <GlassCard key={c.id} padding="md" className="space-y-3">
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-sm font-bold text-slate-900 dark:text-white">{c.name}</p>
                  <p className="text-xs font-mono text-slate-500">{c.code} · SCAC: {c.scac} · {c.type}</p>
                </div>
                <StatusText label={`${c.onTimeRate}% OTP`} tone={c.onTimeRate >= 90 ? 'success' : 'warning'} />
              </div>
              <div className="flex items-center justify-between text-xs pt-2 border-t border-slate-200/70 dark:border-slate-800">
                <span className="text-slate-500">{c.contactEmail}</span>
                <span className="font-mono font-semibold text-amber-600 dark:text-amber-400">★ {c.rating.toFixed(1)}</span>
              </div>
            </GlassCard>
          ))}
        </div>
      )}

      {/* ================= ADD RATE MODAL (MANUAL + AI TABS, COST ONLY) ================= */}
      <ModalDialog
        open={addRateOpen}
        onClose={() => setAddRateOpen(false)}
        title={lang === 'vi' ? 'Thêm Biểu Giá Cost Vận Tải' : 'Add Carrier Cost Rate'}
        maxWidthClass="max-w-3xl"
      >
        <div className="space-y-4 text-xs">
          <div className="inline-flex p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800 gap-1">
            <button
              type="button"
              onClick={() => setAddRateTab('manual')}
              className={`px-3 py-1.5 rounded-lg font-semibold transition cursor-pointer ${
                addRateTab === 'manual' ? 'bg-white dark:bg-slate-950 text-blue-700 dark:text-blue-400 shadow-sm' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {lang === 'vi' ? 'Nhập thủ công' : 'Manual Entry'}
            </button>
            <button
              type="button"
              onClick={() => setAddRateTab('ai')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold transition cursor-pointer ${
                addRateTab === 'ai' ? 'bg-white dark:bg-slate-950 text-blue-700 dark:text-blue-400 shadow-sm' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              {lang === 'vi' ? 'AI đọc file / tin nhắn' : 'AI File / Message'}
            </button>
          </div>

          {addRateTab === 'ai' ? (
            <AiPricingParserPanel
              target="RATE"
              defaultInputMode="file"
              compact
              onApplyRate={handleApplyParsedRate}
              onApplyRatesBatch={handleApplyParsedRatesBatch}
            />
          ) : (
            <form onSubmit={handleSaveRate} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Mode</label>
                  <select
                    value={rateForm.mode}
                    onChange={(e) => setRateForm({ ...rateForm, mode: e.target.value as TransportMode })}
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                  >
                    <option value="OCEAN_FCL">OCEAN_FCL</option>
                    <option value="OCEAN_LCL">OCEAN_LCL</option>
                    <option value="TRUCKING">TRUCKING</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">{lang === 'vi' ? 'Hãng vận tải' : 'Carrier'}</label>
                  <select
                    value={rateForm.carrierId}
                    onChange={(e) => setRateForm({ ...rateForm, carrierId: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                  >
                    {state.carriers.filter((c) => c.type === 'OCEAN').map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
                {(rateForm.mode === 'OCEAN_FCL' || rateForm.mode === 'TRUCKING' || rateForm.mode === 'INLAND') && (
                  <div>
                    <label className="block font-semibold mb-1">{lang === 'vi' ? 'Loại Container' : 'Container'}</label>
                    <select
                      value={rateForm.containerType}
                      onChange={(e) => setRateForm({ ...rateForm, containerType: e.target.value as ContainerType })}
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 tabular-nums"
                    >
                      {(['20DC', '40DC', '40HC', '40RF', '45HC'] as ContainerType[]).map((t) => (
                        <option key={t} value={t}>{t}</option>
                      ))}
                    </select>
                  </div>
                )}
                {(rateForm.mode === 'TRUCKING' || rateForm.mode === 'INLAND') && (
                  <div className="sm:col-span-3 rounded-xl border border-amber-200/80 dark:border-amber-900/60 bg-amber-50/50 dark:bg-amber-950/20 p-3">
                    <p className="text-[11px] font-semibold text-amber-800 dark:text-amber-300 mb-2">
                      {lang === 'vi' ? 'Thêm nhanh phụ phí Trucking Việt Nam:' : 'Quick-add Vietnam Trucking Surcharges:'}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {TRUCKING_SURCHARGE_TEMPLATES.map((tpl) => (
                        <button
                          key={tpl.code}
                          type="button"
                          onClick={() => {
                            const listKey = tpl.category === 'PORT_DEPOT' ? 'localCharges' : 'surcharges';
                            setRateForm((prev) => {
                              if (prev[listKey].some((item) => item.code === tpl.code)) return prev;
                              return {
                                ...prev,
                                [listKey]: [
                                  ...prev[listKey],
                                  {
                                    code: tpl.code,
                                    name: lang === 'vi' ? tpl.nameVi : tpl.nameEn,
                                    basis: tpl.basis,
                                    currency: tpl.currency,
                                    buyAmount: tpl.defaultBuy,
                                    sellAmount: tpl.defaultSell,
                                  },
                                ],
                              };
                            });
                          }}
                          className="px-2 py-1 rounded-lg text-[11px] font-medium border border-amber-300/70 dark:border-amber-800/70 bg-white dark:bg-slate-900 text-amber-800 dark:text-amber-300 hover:bg-amber-100/70 dark:hover:bg-amber-900/40 transition cursor-pointer"
                          title={tpl.noteVi}
                        >
                          + {tpl.code} ({tpl.nameVi.split(' ')[0]})
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <div>
                  <label className="block font-semibold mb-1">POL</label>
                  <input value={rateForm.pol} onChange={(e) => setRateForm({ ...rateForm, pol: e.target.value.toUpperCase() })} className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">POD</label>
                  <input value={rateForm.pod} onChange={(e) => setRateForm({ ...rateForm, pod: e.target.value.toUpperCase() })} className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">{lang === 'vi' ? 'Thời gian vận chuyển (ngày)' : 'Transit Days'}</label>
                  <input type="number" min={1} value={rateForm.transitDays} onChange={(e) => setRateForm({ ...rateForm, transitDays: Number(e.target.value) || 1 })} className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">{lang === 'vi' ? 'Giá Cost gốc (Buy)' : 'Base Cost Rate'}</label>
                  <input type="number" step="any" min={0} value={rateForm.baseBuyRate} onChange={(e) => setRateForm({ ...rateForm, baseBuyRate: Number(e.target.value) })} className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">{lang === 'vi' ? 'Tiền tệ' : 'Currency'}</label>
                  <select value={rateForm.currency} onChange={(e) => setRateForm({ ...rateForm, currency: e.target.value as CurrencyCode })} className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono">
                    {(['USD', 'VND', 'EUR', 'CNY', 'SGD', 'JPY'] as CurrencyCode[]).map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">{lang === 'vi' ? 'Hiệu lực đến' : 'Valid To'}</label>
                  <input type="date" value={rateForm.validTo} onChange={(e) => setRateForm({ ...rateForm, validTo: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono" />
                </div>
              </div>

              {/* Manual Surcharges & Local Charges (Cost Only) */}
              {(['surcharges', 'localCharges'] as const).map((listKey) => (
                <div key={listKey} className="p-3 rounded-xl bg-slate-50/70 dark:bg-slate-900/50 border border-slate-200/80 dark:border-slate-800 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-800 dark:text-slate-200">
                      {listKey === 'surcharges'
                        ? lang === 'vi' ? 'Phụ phí hãng tàu (Cost)' : 'Surcharges (Cost)'
                        : lang === 'vi' ? 'Local Charge (Cost)' : 'Local Charges (Cost)'}
                    </span>
                    <SecondaryButton
                      type="button"
                      size="sm"
                      onClick={() =>
                        setRateForm((prev) => ({
                          ...prev,
                          [listKey]: [
                            ...prev[listKey],
                            {
                              code: listKey === 'surcharges' ? 'PSS' : 'THC',
                              name: listKey === 'surcharges' ? 'Peak Season Surcharge' : 'Terminal Handling',
                              basis: 'PER_CONTAINER',
                              currency: listKey === 'surcharges' ? 'USD' : 'VND',
                              buyAmount: listKey === 'surcharges' ? 200 : 4600000,
                            },
                          ],
                        }))
                      }
                    >
                      <Plus className="w-3 h-3" /> {lang === 'vi' ? 'Thêm khoản phí' : 'Add Charge'}
                    </SecondaryButton>
                  </div>
                  {rateForm[listKey].length === 0 ? (
                    <p className="text-[11px] text-slate-500">
                      {lang === 'vi' ? 'Chưa có dòng phí phụ — có thể để trống hoặc bấm Thêm khoản phí.' : 'No charges added yet.'}
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {rateForm[listKey].map((item, idx) => (
                        <div key={`${listKey}-${idx}`} className="grid grid-cols-12 gap-1.5 items-center">
                          <input
                            value={item.code}
                            onChange={(e) => updateChargeItem(listKey, idx, { code: e.target.value.toUpperCase() })}
                            className="col-span-2 px-2 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono"
                            placeholder="CODE"
                          />
                          <input
                            value={item.name}
                            onChange={(e) => updateChargeItem(listKey, idx, { name: e.target.value })}
                            className="col-span-4 px-2 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                            placeholder="Name"
                          />
                          <select
                            value={item.currency}
                            onChange={(e) => updateChargeItem(listKey, idx, { currency: e.target.value as CurrencyCode })}
                            className="col-span-2 px-1.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono"
                          >
                            {(['USD', 'VND', 'EUR', 'CNY', 'SGD', 'JPY'] as CurrencyCode[]).map((c) => (
                              <option key={c} value={c}>{c}</option>
                            ))}
                          </select>
                          <input
                            type="number"
                            step="any"
                            min={0}
                            value={item.buyAmount}
                            onChange={(e) => updateChargeItem(listKey, idx, { buyAmount: Number(e.target.value) })}
                            className="col-span-3 px-2 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-right"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setRateForm((prev) => ({
                                ...prev,
                                [listKey]: prev[listKey].filter((_, i) => i !== idx),
                              }))
                            }
                            className="col-span-1 p-1 text-rose-500 justify-self-center cursor-pointer"
                            aria-label="Remove charge"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}

              <div className="flex justify-end gap-2 pt-2">
                <SecondaryButton type="button" onClick={() => setAddRateOpen(false)}>{lang === 'vi' ? 'Hủy' : 'Cancel'}</SecondaryButton>
                <PrimaryButton type="submit">{lang === 'vi' ? 'Lưu giá cost' : 'Save Cost Rate'}</PrimaryButton>
              </div>
            </form>
          )}
        </div>
      </ModalDialog>

      {/* ================= ADD RFQ MODAL (MANUAL + AI TABS) ================= */}
      <ModalDialog
        open={addRfqOpen}
        onClose={() => setAddRfqOpen(false)}
        title={lang === 'vi' ? 'Tạo Yêu Cầu Hỏi Giá (RFQ)' : 'Create RFQ'}
        maxWidthClass="max-w-2xl"
      >
        <div className="space-y-4 text-xs">
          <div className="inline-flex p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800 gap-1">
            <button
              type="button"
              onClick={() => setAddRfqTab('manual')}
              className={`px-3 py-1.5 rounded-lg font-semibold transition cursor-pointer ${
                addRfqTab === 'manual' ? 'bg-white dark:bg-slate-950 text-blue-700 dark:text-blue-400 shadow-sm' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {lang === 'vi' ? 'Nhập thủ công' : 'Manual Entry'}
            </button>
            <button
              type="button"
              onClick={() => setAddRfqTab('ai')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold transition cursor-pointer ${
                addRfqTab === 'ai' ? 'bg-white dark:bg-slate-950 text-blue-700 dark:text-blue-400 shadow-sm' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              {lang === 'vi' ? 'Phân tích tin nhắn AI' : 'AI Parse Message'}
            </button>
          </div>

          {addRfqTab === 'ai' ? (
            <AiPricingParserPanel
              target="RFQ"
              compact
              onApplyRfq={handleApplyParsedRfq}
            />
          ) : (
            <form onSubmit={handleSaveRfq} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block font-semibold mb-1">{lang === 'vi' ? 'Khách hàng' : 'Customer'}</label>
                <select value={rfqForm.customerId} onChange={(e) => setRfqForm({ ...rfqForm, customerId: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                  {state.customers.map((c) => <option key={c.id} value={c.id}>{c.companyName}</option>)}
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">POL</label>
                <input value={rfqForm.pol} onChange={(e) => setRfqForm({ ...rfqForm, pol: e.target.value.toUpperCase() })} className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono" />
              </div>
              <div>
                <label className="block font-semibold mb-1">POD</label>
                <input value={rfqForm.pod} onChange={(e) => setRfqForm({ ...rfqForm, pod: e.target.value.toUpperCase() })} className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono" />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold mb-1">{lang === 'vi' ? 'Mô tả sản lượng' : 'Volume Summary'}</label>
                <input value={rfqForm.volumeSummary} onChange={(e) => setRfqForm({ ...rfqForm, volumeSummary: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Target Price (USD)</label>
                <input type="number" value={rfqForm.targetPriceUsd} onChange={(e) => setRfqForm({ ...rfqForm, targetPriceUsd: Number(e.target.value) })} className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono" />
              </div>
              <div>
                <label className="block font-semibold mb-1">Deadline</label>
                <input type="date" value={rfqForm.deadline} onChange={(e) => setRfqForm({ ...rfqForm, deadline: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono" />
              </div>
              <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
                <SecondaryButton type="button" onClick={() => setAddRfqOpen(false)}>{lang === 'vi' ? 'Hủy' : 'Cancel'}</SecondaryButton>
                <PrimaryButton type="submit">{lang === 'vi' ? 'Gửi RFQ' : 'Submit RFQ'}</PrimaryButton>
              </div>
            </form>
          )}
        </div>
      </ModalDialog>
    </div>
  );
};
