import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  RadialBar,
  RadialBarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Anchor, ArrowDownWideNarrow, MapPin, Ship, Target, Truck, TrendingUp, Users } from 'lucide-react';
import { useOs } from '../store/OsContext';
import { calculateShipmentReconciliation, formatDisplayMoney } from '../domain/logisticsEngine';
import {
  buildLaneProfitData,
  buildModeShareData,
  buildSalesPerformanceData,
  MARKET_RADAR_DATA,
  MONTHLY_RATE_TRENDS,
  TRUCKING_SURCHARGE_MONTHLY_SERIES,
} from '../domain/analyticsData';
import {
  CARRIER_LOCAL_CHARGE_MATRIX,
  computeCarrierLocalTotal,
  VIETNAM_PROVINCE_TRUCKING_RATES,
} from '../domain/globalCatalog';
import { TRUCKING_SURCHARGE_TEMPLATES } from '../domain/truckingSurcharges';
import { GlassCard, SectionHeader } from '../components/ui/GlassPrimitives';

type BiTab = 'PRICING' | 'TRUCKING' | 'LOCAL_CHARGE' | 'SALES' | 'MARKET';

const FCL_PORT_CORRIDORS = [
  { lane: 'SGN/CLI → USLAX', fcl20: 2950, fcl40: 4620, region: 'US West' },
  { lane: 'SGN/CLI → USNYC', fcl20: 3680, fcl40: 5450, region: 'US East' },
  { lane: 'SGN/CLI → NLRTM', fcl20: 2480, fcl40: 3890, region: 'EU' },
  { lane: 'SGN/CLI → DEHAM', fcl20: 2540, fcl40: 3980, region: 'EU' },
  { lane: 'HPH → KRPUS', fcl20: 380, fcl40: 680, region: 'Intra-Asia' },
  { lane: 'HPH → JPTYO', fcl20: 520, fcl40: 940, region: 'Intra-Asia' },
  { lane: 'SGN → SGSIN', fcl20: 290, fcl40: 520, region: 'SEA' },
  { lane: 'SGN → INNSA', fcl20: 840, fcl40: 1380, region: 'South Asia' },
];

export const BiModule: React.FC = () => {
  const { state, lang, can, updateKpiTarget } = useOs();
  const [activeTab, setActiveTab] = useState<BiTab>('PRICING');

  // Trucking by province filters
  const [truckRegion, setTruckRegion] = useState<'ALL' | 'SOUTH' | 'NORTH' | 'CENTRAL'>('ALL');
  const [truckHub, setTruckHub] = useState<'ALL' | 'Cát Lái' | 'Cái Mép' | 'Hải Phòng' | 'Đà Nẵng'>('ALL');
  const [truckSize, setTruckSize] = useState<'20DC' | '40HC'>('40HC');

  // Local charge carrier comparison filters
  const [lcSize, setLcSize] = useState<'20DC' | '40HC'>('40HC');
  const [lcAlliance, setLcAlliance] = useState<string>('ALL');
  const [selectedCarrierCodes, setSelectedCarrierCodes] = useState<string[]>([
    'MAERSK',
    'MSC',
    'CMA',
    'COSCO',
    'ONE',
    'EMC',
  ]);

  const fmtMoney = (usd: number) =>
    formatDisplayMoney(usd, state.company.displayCurrency, state.company.usdToCurrency);

  const laneData = useMemo(() => buildLaneProfitData(state), [state]);
  const modeShareData = useMemo(() => buildModeShareData(state), [state]);
  const salesPerfData = useMemo(() => buildSalesPerformanceData(state), [state]);

  const radialAttainmentData = useMemo(() => {
    const palette = ['#2563eb', '#059669', '#d97706', '#7c3aed'];
    return salesPerfData.map((s, idx) => ({
      name: s.shortName,
      attainment: Math.min(120, s.attainmentPct),
      fill: palette[idx % palette.length],
    }));
  }, [salesPerfData]);

  const customerSummary = useMemo(() => {
    const map = new Map<string, { name: string; revenueUsd: number; profitUsd: number; jobs: number }>();
    for (const s of state.shipments) {
      const fin = calculateShipmentReconciliation(s, state.company.usdToCurrency);
      const cur = map.get(s.customerId) || { name: s.customerName, revenueUsd: 0, profitUsd: 0, jobs: 0 };
      cur.revenueUsd += fin.actualSellUsd;
      cur.profitUsd += fin.actualGrossProfitUsd;
      cur.jobs += 1;
      map.set(s.customerId, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.profitUsd - a.profitUsd);
  }, [state.company.usdToCurrency, state.shipments]);

  const filteredTrucking = useMemo(() => {
    return VIETNAM_PROVINCE_TRUCKING_RATES.filter((item) => {
      if (truckRegion !== 'ALL' && item.region !== truckRegion) return false;
      if (truckHub !== 'ALL' && item.hub !== truckHub) return false;
      return true;
    }).map((item) => {
      const baseRate = truckSize === '20DC' ? item.rate20dcKvnd : item.rate40hcKvnd;
      const infra = truckSize === '20DC' ? Math.round(item.infraAvgKvnd / 2) : item.infraAvgKvnd;
      const shortName = item.province.split('(')[0].trim();
      return {
        ...item,
        shortName,
        baseRate,
        infra,
        totalAllIn: baseRate + item.loloAvgKvnd + item.tollAvgKvnd + infra,
      };
    });
  }, [truckHub, truckRegion, truckSize]);

  const filteredLocalChargeRows = useMemo(() => {
    return CARRIER_LOCAL_CHARGE_MATRIX.filter((c) => lcAlliance === 'ALL' || c.alliance === lcAlliance)
      .map((c) => {
        const thc = lcSize === '20DC' ? c.thc20Usd : c.thc40Usd;
        const total = computeCarrierLocalTotal(c, lcSize);
        return { ...c, thc, total };
      })
      .sort((a, b) => a.total - b.total);
  }, [lcAlliance, lcSize]);

  const chartLocalChargeRows = useMemo(() => {
    const picked = filteredLocalChargeRows.filter((c) => selectedCarrierCodes.includes(c.carrierCode));
    return picked.length > 0 ? picked : filteredLocalChargeRows.slice(0, 6);
  }, [filteredLocalChargeRows, selectedCarrierCodes]);

  const lowestLocalCharge = filteredLocalChargeRows[0];
  const highestLocalCharge = filteredLocalChargeRows[filteredLocalChargeRows.length - 1];

  const toggleCarrierCompare = (code: string) => {
    setSelectedCarrierCodes((prev) =>
      prev.includes(code)
        ? prev.length > 1
          ? prev.filter((c) => c !== code)
          : prev
        : [...prev, code]
    );
  };

  const avgFcl40 = MONTHLY_RATE_TRENDS[MONTHLY_RATE_TRENDS.length - 1]?.fcl40hcUsd || 0;
  const avgTruckingKvnd = MONTHLY_RATE_TRENDS[MONTHLY_RATE_TRENDS.length - 1]?.trucking40hcKvnd || 0;
  const avgLcl = MONTHLY_RATE_TRENDS[MONTHLY_RATE_TRENDS.length - 1]?.lclCbmUsd || 0;

  const alliances = ['ALL', 'Ocean Alliance', 'Premier Alliance', 'Gemini', 'Independent', 'Intra-Asia'];

  const tabs: Array<{ id: BiTab; label: string }> = [
    { id: 'PRICING', label: lang === 'vi' ? 'Cước biển FCL & LCL' : 'FCL & LCL Rates' },
    { id: 'TRUCKING', label: lang === 'vi' ? 'Trucking theo tỉnh' : 'Trucking by Province' },
    { id: 'LOCAL_CHARGE', label: lang === 'vi' ? 'So sánh Local Charge' : 'Local Charges' },
    { id: 'SALES', label: lang === 'vi' ? 'Hiệu suất Sale' : 'Sales Performance' },
    { id: 'MARKET', label: lang === 'vi' ? 'Thị trường & Tuyến' : 'Market & Lanes' },
  ];

  // Live local charges collected from user's own uploaded rate cards
  const liveRateLocalSummary = useMemo(() => {
    return state.rates
      .filter((r) => r.localCharges.length > 0)
      .slice(0, 8)
      .map((r) => ({
        id: r.id,
        carrier: r.carrierName,
        lane: `${r.pol} → ${r.pod}`,
        count: r.localCharges.length,
        items: r.localCharges.map((l) => `${l.code}: ${l.buyAmount} ${l.currency}`).join(' · '),
      }));
  }, [state.rates]);

  return (
    <div className="space-y-5">
      <SectionHeader
        title={lang === 'vi' ? 'Phân Tích Giá, Trucking & Thị Trường' : 'Pricing, Trucking & Market Analytics'}
        subtitle={
          lang === 'vi'
            ? 'Trọng tâm cước biển FCL, Trucking theo tỉnh và so sánh Local Charge giữa các hãng tàu; hàng lẻ LCL là phần tham khảo phụ.'
            : 'Focused on Ocean FCL, Vietnam provincial Trucking, and carrier Local Charge comparisons with LCL as a secondary index.'
        }
      />

      {/* Scrollable single-line tabs optimized for both mobile & desktop */}
      <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100/90 dark:bg-slate-900/75 border border-slate-200/80 dark:border-slate-800 overflow-x-auto no-scrollbar">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveTab(t.id)}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition cursor-pointer touch-manipulation ${
              activeTab === t.id
                ? 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: OCEAN FCL (PRIMARY) + LCL (SECONDARY) */}
      {activeTab === 'PRICING' && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <GlassCard padding="md">
              <p className="text-[11px] sm:text-xs text-slate-500 flex items-center gap-1.5">
                <TrendingUp className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                <span className="truncate">{lang === 'vi' ? 'FCL 40HC chuẩn' : 'FCL 40HC Index'}</span>
              </p>
              <p className="mt-1.5 text-xl sm:text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                ${avgFcl40.toLocaleString('en-US')}
              </p>
              <p className="text-[11px] text-emerald-600 dark:text-emerald-400 mt-0.5 tabular-nums">
                +20.9% vs T07 · Chính
              </p>
            </GlassCard>

            <GlassCard padding="md">
              <p className="text-[11px] sm:text-xs text-slate-500 flex items-center gap-1.5">
                <Truck className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                <span className="truncate">{lang === 'vi' ? 'Trucking 40HC BD' : 'Trucking 40HC'}</span>
              </p>
              <p className="mt-1.5 text-xl sm:text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                {avgTruckingKvnd.toLocaleString('vi-VN')}k ₫
              </p>
              <p className="text-[11px] text-amber-600 dark:text-amber-400 mt-0.5 tabular-nums">
                {VIETNAM_PROVINCE_TRUCKING_RATES.length} tuyến theo tỉnh
              </p>
            </GlassCard>

            <GlassCard padding="md">
              <p className="text-[11px] sm:text-xs text-slate-500 flex items-center gap-1.5">
                <Anchor className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                <span className="truncate">{lang === 'vi' ? 'Cảng & Hãng tàu' : 'Ports & Lines'}</span>
              </p>
              <p className="mt-1.5 text-xl sm:text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                {state.ports.length} · {state.carriers.filter((c) => c.type === 'OCEAN').length}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                {state.rates.length} biểu giá nội bộ
              </p>
            </GlassCard>

            <GlassCard padding="md" className="opacity-90">
              <p className="text-[11px] sm:text-xs text-slate-500 flex items-center gap-1.5">
                <Target className="w-3.5 h-3.5 text-cyan-600 shrink-0" />
                <span className="truncate">{lang === 'vi' ? 'LCL (Phần phụ)' : 'LCL (Secondary)'}</span>
              </p>
              <p className="mt-1.5 text-xl sm:text-2xl font-bold tabular-nums text-slate-700 dark:text-slate-200">
                ${avgLcl}/CBM
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                Hàng lẻ gom cont
              </p>
            </GlassCard>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
            <GlassCard className="xl:col-span-7" padding="lg">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-1">
                {lang === 'vi' ? 'Biến động cước biển FCL (Chủ lực) & Trucking 40HC' : 'Core Ocean FCL & Trucking Curves'}
              </h3>
              <p className="text-xs text-slate-500 mb-4">
                {lang === 'vi' ? 'Biểu đồ 2 trục: USD cho cước biển FCL 20DC/40HC, nghìn VNĐ cho Trucking' : 'Dual-axis USD (FCL) vs k VND (Trucking)'}
              </p>
              <div className="h-[280px] sm:h-[310px]">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={MONTHLY_RATE_TRENDS}>
                    <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.18} />
                    <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                    <YAxis yAxisId="left" tick={{ fontSize: 11 }} tickFormatter={(v) => `$${v}`} />
                    <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 11 }} tickFormatter={(v) => `${v}k`} />
                    <Tooltip contentStyle={{ borderRadius: 12, fontSize: 12 }} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Line yAxisId="left" type="monotone" dataKey="fcl40hcUsd" name="FCL 40HC ($)" stroke="#2563eb" strokeWidth={2.5} dot={{ r: 3.5 }} />
                    <Line yAxisId="left" type="monotone" dataKey="fcl20dcUsd" name="FCL 20DC ($)" stroke="#0891b2" strokeWidth={2} dot={{ r: 3 }} />
                    <Line yAxisId="right" type="monotone" dataKey="trucking40hcKvnd" name="Trucking 40HC (k₫)" stroke="#d97706" strokeWidth={2.2} strokeDasharray="5 3" dot={{ r: 3 }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </GlassCard>

            <GlassCard className="xl:col-span-5" padding="lg">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-1">
                {lang === 'vi' ? 'So sánh cước FCL theo cặp cảng chính' : 'FCL Benchmark by Port Pair'}
              </h3>
              <p className="text-xs text-slate-500 mb-4">
                {lang === 'vi' ? 'Mặt bằng giá 20DC vs 40HC (USD) các tuyến xuất khẩu Việt Nam' : '20DC vs 40HC USD reference rates'}
              </p>
              <div className="h-[280px] sm:h-[310px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={FCL_PORT_CORRIDORS} layout="vertical" margin={{ left: 10, right: 12 }}>
                    <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.18} />
                    <XAxis type="number" tick={{ fontSize: 10.5 }} tickFormatter={(v) => `$${v}`} />
                    <YAxis type="category" dataKey="lane" width={112} tick={{ fontSize: 10.5 }} />
                    <Tooltip formatter={(val: any) => [`$${Number(val).toLocaleString('en-US')}`, '']} contentStyle={{ borderRadius: 12, fontSize: 12 }} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="fcl20" name="20DC ($)" fill="#60a5fa" radius={[0, 4, 4, 0]} barSize={10} />
                    <Bar dataKey="fcl40" name="40HC ($)" fill="#2563eb" radius={[0, 4, 4, 0]} barSize={10} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </GlassCard>
          </div>

          {/* Secondary compact LCL reference section */}
          <GlassCard padding="md">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div>
                <h3 className="text-xs font-bold text-slate-700 dark:text-slate-200">
                  {lang === 'vi' ? 'Tham khảo phụ: Xu hướng hàng lẻ LCL (USD/CBM)' : 'Secondary Reference: Ocean LCL Trend (USD/CBM)'}
                </h3>
                <p className="text-[11px] text-slate-500">
                  {lang === 'vi' ? 'Chỉ dùng đối chiếu nhanh khi khách hàng cần báo giá hàng lẻ gom cont' : 'Secondary reference for consolidation quotes'}
                </p>
              </div>
              <span className="text-xs font-mono tabular-nums font-semibold text-cyan-700 dark:text-cyan-400">
                T12: ${avgLcl}/CBM
              </span>
            </div>
            <div className="h-[150px]">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={MONTHLY_RATE_TRENDS}>
                  <defs>
                    <linearGradient id="lclGradSecondary" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#0891b2" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#0891b2" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.14} />
                  <XAxis dataKey="month" tick={{ fontSize: 10.5 }} />
                  <YAxis tick={{ fontSize: 10.5 }} tickFormatter={(v) => `$${v}`} width={44} />
                  <Tooltip contentStyle={{ borderRadius: 12, fontSize: 12 }} />
                  <Area type="monotone" dataKey="lclCbmUsd" name="LCL $/CBM" stroke="#0891b2" strokeWidth={2} fill="url(#lclGradSecondary)" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </GlassCard>
        </div>
      )}

      {/* TAB 2: TRUCKING BY PROVINCE & INDUSTRIAL REGION */}
      {activeTab === 'TRUCKING' && (
        <div className="space-y-5">
          {/* Interactive Region / Hub / Container Filters */}
          <GlassCard padding="md" className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <MapPin className="w-4 h-4 text-amber-600 shrink-0" />
              <select
                value={truckRegion}
                onChange={(e) => setTruckRegion(e.target.value as any)}
                className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-medium"
              >
                <option value="ALL">{lang === 'vi' ? 'Toàn quốc (Bắc / Trung / Nam)' : 'All Regions'}</option>
                <option value="SOUTH">{lang === 'vi' ? 'Miền Nam' : 'South Vietnam'}</option>
                <option value="NORTH">{lang === 'vi' ? 'Miền Bắc' : 'North Vietnam'}</option>
                <option value="CENTRAL">{lang === 'vi' ? 'Miền Trung' : 'Central Vietnam'}</option>
              </select>
              <select
                value={truckHub}
                onChange={(e) => setTruckHub(e.target.value as any)}
                className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-medium"
              >
                <option value="ALL">{lang === 'vi' ? 'Tất cả cảng đích' : 'All Port Hubs'}</option>
                <option value="Cát Lái">Cát Lái (HCM)</option>
                <option value="Cái Mép">Cái Mép (BR-VT)</option>
                <option value="Hải Phòng">Hải Phòng</option>
                <option value="Đà Nẵng">Đà Nẵng</option>
              </select>
            </div>

            <div className="inline-flex p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold">
              {(['20DC', '40HC'] as const).map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => setTruckSize(sz)}
                  className={`px-3 py-1 rounded-md transition cursor-pointer ${
                    truckSize === sz
                      ? 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-sm'
                      : 'text-slate-500'
                  }`}
                >
                  {sz}
                </button>
              ))}
            </div>
          </GlassCard>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
            <GlassCard className="xl:col-span-8" padding="lg">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-1">
                {lang === 'vi'
                  ? `So sánh cước Trucking ${truckSize} + phụ phí theo tỉnh (nghìn VNĐ)`
                  : `Provincial Trucking ${truckSize} All-in Cost (k VND)`}
              </h3>
              <p className="text-xs text-slate-500 mb-4">
                {lang === 'vi'
                  ? 'Cột chồng gồm: Cước kéo cont + Nâng hạ LOLO + Hạ tầng cảng + Cầu đường BOT'
                  : 'Stacked haulage, LOLO, infrastructure & BOT toll'}
              </p>
              <div className="h-[340px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={filteredTrucking} margin={{ bottom: 48 }}>
                    <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.18} />
                    <XAxis
                      dataKey="shortName"
                      tick={{ fontSize: 10 }}
                      angle={-28}
                      textAnchor="end"
                      interval={0}
                    />
                    <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => `${v}k`} />
                    <Tooltip
                      formatter={(val: any) => [`${Number(val).toLocaleString('vi-VN')}k ₫`, '']}
                      contentStyle={{ borderRadius: 12, fontSize: 12 }}
                    />
                    <Legend wrapperStyle={{ fontSize: 11, paddingTop: 18 }} />
                    <Bar dataKey="baseRate" stackId="a" name={lang === 'vi' ? 'Cước kéo cont' : 'Haulage'} fill="#2563eb" />
                    <Bar dataKey="loloAvgKvnd" stackId="a" name="LOLO" fill="#0891b2" />
                    <Bar dataKey="infra" stackId="a" name={lang === 'vi' ? 'Hạ tầng' : 'Infra'} fill="#7c3aed" />
                    <Bar dataKey="tollAvgKvnd" stackId="a" name="BOT" fill="#d97706" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </GlassCard>

            <GlassCard className="xl:col-span-4" padding="lg">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-1">
                {lang === 'vi' ? 'Xu hướng phụ phí theo tháng' : 'Monthly Surcharge Trend'}
              </h3>
              <p className="text-xs text-slate-500 mb-4">
                {lang === 'vi' ? 'LOLO, Dầu DO, Hạ tầng & BOT (nghìn VNĐ)' : 'Monthly index (k VND/cont)'}
              </p>
              <div className="h-[340px]">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={TRUCKING_SURCHARGE_MONTHLY_SERIES}>
                    <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.18} />
                    <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => `${v}k`} width={44} />
                    <Tooltip contentStyle={{ borderRadius: 12, fontSize: 12 }} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Area type="monotone" dataKey="loloKvnd" stackId="1" name="LOLO" stroke="#2563eb" fill="#2563eb" fillOpacity={0.35} />
                    <Area type="monotone" dataKey="fuelKvnd" stackId="1" name="Dầu DO" stroke="#d97706" fill="#d97706" fillOpacity={0.35} />
                    <Area type="monotone" dataKey="infraKvnd" stackId="1" name="Hạ tầng" stroke="#0891b2" fill="#0891b2" fillOpacity={0.35} />
                    <Area type="monotone" dataKey="tollKvnd" stackId="1" name="BOT" stroke="#7c3aed" fill="#7c3aed" fillOpacity={0.35} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </GlassCard>
          </div>

          <GlassCard padding="lg">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3">
              {lang === 'vi'
                ? `Bảng giá Trucking tham khảo theo tỉnh (${filteredTrucking.length} tuyến)`
                : `Vietnam Provincial Trucking Schedule (${filteredTrucking.length} lanes)`}
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <tr>
                    <th className="py-2 text-left">{lang === 'vi' ? 'Tỉnh / Khu vực' : 'Province'}</th>
                    <th className="py-2 text-left">{lang === 'vi' ? 'Cảng đích' : 'Port Hub'}</th>
                    <th className="py-2 text-right">Km</th>
                    <th className="py-2 text-right">{lang === 'vi' ? `Cước ${truckSize}` : truckSize}</th>
                    <th className="py-2 text-right">LOLO</th>
                    <th className="py-2 text-right">BOT</th>
                    <th className="py-2 text-right">{lang === 'vi' ? 'Hạ tầng' : 'Infra'}</th>
                    <th className="py-2 text-right">{lang === 'vi' ? 'Tổng ước tính' : 'Est. All-in'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/80 tabular-nums">
                  {filteredTrucking.map((row) => (
                    <tr key={`${row.province}-${row.hub}`}>
                      <td className="py-2.5 font-semibold text-slate-900 dark:text-white">{row.province}</td>
                      <td className="py-2.5 text-slate-600 dark:text-slate-300">{row.hub}</td>
                      <td className="py-2.5 text-right text-slate-500">{row.distanceKm}</td>
                      <td className="py-2.5 text-right font-medium">{row.baseRate.toLocaleString('vi-VN')}k</td>
                      <td className="py-2.5 text-right text-slate-500">{row.loloAvgKvnd.toLocaleString('vi-VN')}k</td>
                      <td className="py-2.5 text-right text-slate-500">{row.tollAvgKvnd.toLocaleString('vi-VN')}k</td>
                      <td className="py-2.5 text-right text-slate-500">{row.infra.toLocaleString('vi-VN')}k</td>
                      <td className="py-2.5 text-right font-bold text-blue-700 dark:text-blue-400">
                        {row.totalAllIn.toLocaleString('vi-VN')}k ₫
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </GlassCard>

          <GlassCard padding="lg">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3">
              {lang === 'vi' ? 'Danh mục chuẩn phụ phí Trucking container Việt Nam' : 'Standard Vietnam Trucking Surcharge Schedule'}
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <tr>
                    <th className="py-2 text-left">Mã</th>
                    <th className="py-2 text-left">{lang === 'vi' ? 'Tên phụ phí' : 'Description'}</th>
                    <th className="py-2 text-right">{lang === 'vi' ? 'Giá vốn chuẩn' : 'Std Cost'}</th>
                    <th className="py-2 text-right">{lang === 'vi' ? 'Giá bán chuẩn' : 'Std Sell'}</th>
                    <th className="py-2 text-left pl-4">{lang === 'vi' ? 'Ghi chú' : 'Notes'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/80 tabular-nums">
                  {TRUCKING_SURCHARGE_TEMPLATES.map((tpl) => (
                    <tr key={tpl.code}>
                      <td className="py-2.5 font-bold text-slate-900 dark:text-white">{tpl.code}</td>
                      <td className="py-2.5 text-slate-700 dark:text-slate-200">{lang === 'vi' ? tpl.nameVi : tpl.nameEn}</td>
                      <td className="py-2.5 text-right">{tpl.defaultBuy.toLocaleString('vi-VN')} ₫</td>
                      <td className="py-2.5 text-right font-semibold text-emerald-700 dark:text-emerald-400">
                        {tpl.defaultSell.toLocaleString('vi-VN')} ₫
                      </td>
                      <td className="py-2.5 pl-4 text-slate-500">{tpl.noteVi}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </GlassCard>
        </div>
      )}

      {/* TAB 3: CARRIER LOCAL CHARGE COMPARISON */}
      {activeTab === 'LOCAL_CHARGE' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
            <GlassCard padding="md">
              <p className="text-xs text-slate-500 flex items-center gap-1.5">
                <ArrowDownWideNarrow className="w-3.5 h-3.5 text-emerald-600" />
                {lang === 'vi' ? `Local Charge thấp nhất (${lcSize})` : `Lowest Total (${lcSize})`}
              </p>
              <p className="mt-1.5 text-xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                ${lowestLocalCharge?.total || 0}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">{lowestLocalCharge?.carrierName}</p>
            </GlassCard>

            <GlassCard padding="md">
              <p className="text-xs text-slate-500 flex items-center gap-1.5">
                <Ship className="w-3.5 h-3.5 text-blue-600" />
                {lang === 'vi' ? `Chênh lệch cao / thấp (${lcSize})` : `High–Low Spread (${lcSize})`}
              </p>
              <p className="mt-1.5 text-xl font-bold tabular-nums text-slate-900 dark:text-white">
                ${(highestLocalCharge?.total || 0) - (lowestLocalCharge?.total || 0)}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {highestLocalCharge?.carrierCode} vs {lowestLocalCharge?.carrierCode}
              </p>
            </GlassCard>

            <GlassCard padding="md">
              <p className="text-xs text-slate-500 flex items-center gap-1.5">
                <Anchor className="w-3.5 h-3.5 text-indigo-600" />
                {lang === 'vi' ? 'Số hãng tàu đang so sánh' : 'Shipping Lines Compared'}
              </p>
              <p className="mt-1.5 text-xl font-bold tabular-nums text-slate-900 dark:text-white">
                {chartLocalChargeRows.length} / {CARRIER_LOCAL_CHARGE_MATRIX.length}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">THC · DOC · SEAL · TELEX · LSS · CIC</p>
            </GlassCard>
          </div>

          <GlassCard padding="md" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-semibold text-slate-600 dark:text-slate-300">
                  {lang === 'vi' ? 'Liên minh:' : 'Alliance:'}
                </span>
                <select
                  value={lcAlliance}
                  onChange={(e) => setLcAlliance(e.target.value)}
                  className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                >
                  {alliances.map((a) => (
                    <option key={a} value={a}>{a === 'ALL' ? (lang === 'vi' ? 'Tất cả liên minh' : 'All Alliances') : a}</option>
                  ))}
                </select>
              </div>
              <div className="inline-flex p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold">
                {(['20DC', '40HC'] as const).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => setLcSize(sz)}
                    className={`px-3 py-1 rounded-md transition cursor-pointer ${
                      lcSize === sz
                        ? 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-sm'
                        : 'text-slate-500'
                    }`}
                  >
                    {sz}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {CARRIER_LOCAL_CHARGE_MATRIX.map((c) => {
                const active = selectedCarrierCodes.includes(c.carrierCode);
                return (
                  <button
                    key={c.carrierCode}
                    type="button"
                    onClick={() => toggleCarrierCompare(c.carrierCode)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition cursor-pointer ${
                      active
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-blue-400'
                    }`}
                  >
                    {c.carrierCode}
                  </button>
                );
              })}
            </div>
          </GlassCard>

          <GlassCard padding="lg">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-1">
              {lang === 'vi' ? `So sánh cơ cấu Local Charge ${lcSize} giữa các hãng tàu (USD)` : `Carrier Local Charge Breakdown (${lcSize}, USD)`}
            </h3>
            <p className="text-xs text-slate-500 mb-4">
              {lang === 'vi' ? 'Bấm chọn các mã hãng tàu phía trên để so sánh trực quan từng khoản phí' : 'Toggle shipping line buttons above to customize the chart'}
            </p>
            <div className="h-[320px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartLocalChargeRows}>
                  <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.18} />
                  <XAxis dataKey="carrierCode" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => `$${v}`} />
                  <Tooltip formatter={(val: any) => [`$${val}`, '']} contentStyle={{ borderRadius: 12, fontSize: 12 }} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="thc" stackId="lc" name="THC" fill="#2563eb" />
                  <Bar dataKey="docBlUsd" stackId="lc" name="DOC / B/L" fill="#0891b2" />
                  <Bar dataKey="lssUsd" stackId="lc" name="LSS / EBS" fill="#d97706" />
                  <Bar dataKey="telexUsd" stackId="lc" name="Telex" fill="#7c3aed" />
                  <Bar dataKey="sealUsd" stackId="lc" name="Seal" fill="#059669" />
                  <Bar dataKey="cicUsd" stackId="lc" name="CIC" fill="#e11d48" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </GlassCard>

          <GlassCard padding="lg">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3">
              {lang === 'vi' ? `Bảng đối chiếu chi tiết Local Charge (${lcSize}, USD — hàng xuất VN)` : `Detailed Carrier Local Charges (${lcSize}, USD)`}
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <tr>
                    <th className="py-2 text-left">{lang === 'vi' ? 'Hãng tàu' : 'Carrier'}</th>
                    <th className="py-2 text-left">{lang === 'vi' ? 'Liên minh' : 'Alliance'}</th>
                    <th className="py-2 text-right">THC</th>
                    <th className="py-2 text-right">DOC/BL</th>
                    <th className="py-2 text-right">SEAL</th>
                    <th className="py-2 text-right">Telex</th>
                    <th className="py-2 text-right">LSS/EBS</th>
                    <th className="py-2 text-right">CIC</th>
                    <th className="py-2 text-right">{lang === 'vi' ? 'Tổng USD' : 'Total'}</th>
                    <th className="py-2 text-right">DEM/DET</th>
                    <th className="py-2 text-left pl-3">{lang === 'vi' ? 'Nhận xét' : 'Notes'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/80 tabular-nums">
                  {filteredLocalChargeRows.map((row, idx) => (
                    <tr key={row.carrierCode}>
                      <td className="py-2.5 font-bold text-slate-900 dark:text-white whitespace-nowrap">
                        {row.carrierName}
                        {idx === 0 && (
                          <span className="ml-2 text-[10.5px] font-semibold text-emerald-600 dark:text-emerald-400">
                            · {lang === 'vi' ? 'Thấp nhất' : 'Lowest'}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 text-slate-500 whitespace-nowrap">{row.alliance}</td>
                      <td className="py-2.5 text-right">${row.thc}</td>
                      <td className="py-2.5 text-right">${row.docBlUsd}</td>
                      <td className="py-2.5 text-right">${row.sealUsd}</td>
                      <td className="py-2.5 text-right">${row.telexUsd}</td>
                      <td className="py-2.5 text-right">${row.lssUsd}</td>
                      <td className="py-2.5 text-right">{row.cicUsd > 0 ? `$${row.cicUsd}` : '—'}</td>
                      <td className="py-2.5 text-right font-bold text-blue-700 dark:text-blue-400">${row.total}</td>
                      <td className="py-2.5 text-right text-slate-500">{row.freeDemDetDays}d</td>
                      <td className="py-2.5 pl-3 text-slate-500 min-w-[180px]">{row.noteVi}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </GlassCard>

          {liveRateLocalSummary.length > 0 && (
            <GlassCard padding="lg">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-2">
                {lang === 'vi' ? 'Local Charge thực tế từ Kho giá công ty' : 'Live Local Charges from Company Rate Bank'}
              </h3>
              <div className="divide-y divide-slate-200/70 dark:divide-slate-800 text-xs">
                {liveRateLocalSummary.map((item) => (
                  <div key={item.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900 dark:text-white">
                      {item.carrier} · <span className="font-mono text-blue-600 dark:text-blue-400">{item.lane}</span>
                    </span>
                    <span className="text-slate-500 tabular-nums">{item.items}</span>
                  </div>
                ))}
              </div>
            </GlassCard>
          )}
        </div>
      )}

      {/* TAB 4: SALES PERFORMANCE */}
      {activeTab === 'SALES' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
            <GlassCard className="xl:col-span-7" padding="lg">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-1 flex items-center gap-2">
                <Users className="w-4 h-4 text-blue-600" />
                {lang === 'vi' ? 'Hiệu suất Sale: Doanh thu vs Chỉ tiêu & Win rate' : 'Sales Attainment vs Quota & Win Rate'}
              </h3>
              <p className="text-xs text-slate-500 mb-4">
                {lang === 'vi' ? 'Biểu đồ Composed kết hợp cột doanh thu và đường tỷ lệ chốt' : 'Composed bar + line chart'}
              </p>
              <div className="h-[300px]">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={salesPerfData}>
                    <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.18} />
                    <XAxis dataKey="shortName" tick={{ fontSize: 11 }} />
                    <YAxis yAxisId="left" tick={{ fontSize: 11 }} tickFormatter={(v) => `$${Math.round(v / 1000)}k`} />
                    <YAxis yAxisId="right" orientation="right" domain={[0, 100]} tick={{ fontSize: 11 }} tickFormatter={(v) => `${v}%`} />
                    <Tooltip contentStyle={{ borderRadius: 12, fontSize: 12 }} />
                    <Legend />
                    <Bar yAxisId="left" dataKey="revenueUsd" name={lang === 'vi' ? 'Doanh thu đạt' : 'Actual'} fill="#2563eb" radius={[6, 6, 0, 0]} maxBarSize={30} />
                    <Bar yAxisId="left" dataKey="targetUsd" name={lang === 'vi' ? 'Chỉ tiêu quý' : 'Target'} fill="#cbd5e1" radius={[6, 6, 0, 0]} maxBarSize={30} />
                    <Line yAxisId="right" type="monotone" dataKey="winRatePct" name="Win rate (%)" stroke="#059669" strokeWidth={2.5} dot={{ r: 4 }} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </GlassCard>

            <GlassCard className="xl:col-span-5" padding="lg">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-1">
                {lang === 'vi' ? 'Mức độ hoàn thành chỉ tiêu KPI (%)' : 'KPI Quota Attainment (%)'}
              </h3>
              <p className="text-xs text-slate-500 mb-4">
                {lang === 'vi' ? 'Biểu đồ vòng RadialBar theo từng nhân sự' : 'Radial progress by owner'}
              </p>
              <div className="h-[260px]">
                <ResponsiveContainer width="100%" height="100%">
                  <RadialBarChart innerRadius="28%" outerRadius="92%" data={radialAttainmentData} startAngle={180} endAngle={-90}>
                    <RadialBar background dataKey="attainment" cornerRadius={8} />
                    <Legend iconSize={10} layout="horizontal" verticalAlign="bottom" />
                    <Tooltip formatter={(val: any) => [`${val}%`, lang === 'vi' ? 'Hoàn thành' : 'Attainment']} />
                  </RadialBarChart>
                </ResponsiveContainer>
              </div>
            </GlassCard>
          </div>

          <GlassCard padding="lg">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3">
              {lang === 'vi' ? 'Quản lý chỉ tiêu KPI đội kinh doanh' : 'Editable Sales KPI Targets'}
            </h3>
            {state.kpiTargets.length === 0 ? (
              <p className="text-xs text-slate-500 py-4">
                {lang === 'vi' ? 'Chưa có chỉ tiêu KPI nào. Bắt đầu tạo báo giá và lô hàng để theo dõi hiệu suất.' : 'No KPI targets yet.'}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <tr>
                      <th className="py-2 text-left">{lang === 'vi' ? 'Nhân sự' : 'Owner'}</th>
                      <th className="py-2 text-left">{lang === 'vi' ? 'Phòng ban' : 'Department'}</th>
                      <th className="py-2 text-right">{lang === 'vi' ? 'Mục tiêu DT (USD)' : 'Revenue Target'}</th>
                      <th className="py-2 text-right">{lang === 'vi' ? 'Mục tiêu LN (USD)' : 'Profit Target'}</th>
                      <th className="py-2 text-right">TEU Target</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/80 tabular-nums">
                    {state.kpiTargets.map((t) => (
                      <tr key={t.id}>
                        <td className="py-2.5 font-semibold text-slate-900 dark:text-white">{t.ownerName}</td>
                        <td className="py-2.5 text-slate-500">{t.departmentName}</td>
                        <td className="py-2.5 text-right">
                          {can('admin:manage') ? (
                            <input
                              type="number"
                              value={t.revenueTargetUsd}
                              onChange={(e) =>
                                updateKpiTarget({ ...t, revenueTargetUsd: Math.max(0, Number(e.target.value) || 0) })
                              }
                              className="w-28 px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-right tabular-nums"
                            />
                          ) : (
                            fmtMoney(t.revenueTargetUsd)
                          )}
                        </td>
                        <td className="py-2.5 text-right">{fmtMoney(t.profitTargetUsd)}</td>
                        <td className="py-2.5 text-right">{t.teuTarget}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </GlassCard>
        </div>
      )}

      {/* TAB 5: MARKET & LANES */}
      {activeTab === 'MARKET' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
            <GlassCard className="xl:col-span-5" padding="lg">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-1">
                {lang === 'vi' ? 'Thị phần doanh thu theo phương thức' : 'Revenue Share by Transport Mode'}
              </h3>
              <p className="text-xs text-slate-500 mb-3">
                {lang === 'vi' ? 'Ocean FCL & Trucking Cont (chính) · LCL (phụ)' : 'Donut chart across active modes'}
              </p>
              <div className="h-[250px]">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={modeShareData} dataKey="revenueUsd" nameKey="name" innerRadius={60} outerRadius={92} paddingAngle={3}>
                      {modeShareData.map((entry) => (
                        <Cell key={entry.key} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(val: any) => [`$${Number(val).toLocaleString('en-US')}`, lang === 'vi' ? 'Giá trị' : 'Value']} />
                    <Legend />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </GlassCard>

            <GlassCard className="xl:col-span-7" padding="lg">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-1">
                {lang === 'vi' ? 'Phân tích Radar độ phủ thị trường & biên lãi' : 'Market Coverage & Margin Radar'}
              </h3>
              <p className="text-xs text-slate-500 mb-3">
                {lang === 'vi' ? 'So sánh thị phần Sunrise, nhu cầu thị trường và sức khỏe biên LN' : 'Sunrise share vs demand vs margin index'}
              </p>
              <div className="h-[250px]">
                <ResponsiveContainer width="100%" height="100%">
                  <RadarChart data={MARKET_RADAR_DATA}>
                    <PolarGrid strokeOpacity={0.25} />
                    <PolarAngleAxis dataKey="market" tick={{ fontSize: 11 }} />
                    <PolarRadiusAxis angle={30} domain={[0, 100]} tick={{ fontSize: 9.5 }} />
                    <Radar name={lang === 'vi' ? 'Thị phần Sunrise' : 'Sunrise Share'} dataKey="sunriseShare" stroke="#2563eb" fill="#2563eb" fillOpacity={0.25} />
                    <Radar name={lang === 'vi' ? 'Nhu cầu thị trường' : 'Market Demand'} dataKey="marketDemand" stroke="#d97706" fill="#d97706" fillOpacity={0.14} />
                    <Radar name={lang === 'vi' ? 'Chỉ số biên LN' : 'Margin Index'} dataKey="marginIndex" stroke="#059669" fill="#059669" fillOpacity={0.14} />
                    <Legend />
                    <Tooltip />
                  </RadarChart>
                </ResponsiveContainer>
              </div>
            </GlassCard>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
            <GlassCard className="xl:col-span-6" padding="lg">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3">
                {lang === 'vi' ? 'Lợi nhuận gộp theo tuyến vận tải' : 'Gross Profit by Trade Lane'}
              </h3>
              <div className="h-[260px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={laneData} layout="vertical" margin={{ left: 20 }}>
                    <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.18} />
                    <XAxis type="number" tick={{ fontSize: 11 }} tickFormatter={(v) => `$${Math.round(v / 1000)}k`} />
                    <YAxis type="category" dataKey="lane" width={115} tick={{ fontSize: 11 }} />
                    <Tooltip formatter={(val: any) => [`$${Number(val).toLocaleString('en-US')}`, 'GP']} />
                    <Bar dataKey="profitUsd" name="Gross Profit" fill="#2563eb" radius={[0, 6, 6, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </GlassCard>

            <GlassCard className="xl:col-span-6" padding="lg">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3">
                {lang === 'vi' ? 'Đóng góp lợi nhuận theo khách hàng' : 'Profitability by Customer'}
              </h3>
              {customerSummary.length === 0 ? (
                <p className="text-xs text-slate-500 py-6">
                  {lang === 'vi' ? 'Chưa có lô hàng nào để tổng hợp lợi nhuận theo khách hàng.' : 'No shipment data yet.'}
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                      <tr>
                        <th className="py-2 text-left">{lang === 'vi' ? 'Khách hàng' : 'Customer'}</th>
                        <th className="py-2 text-right">{lang === 'vi' ? 'Lô' : 'Jobs'}</th>
                        <th className="py-2 text-right">{lang === 'vi' ? 'Doanh thu' : 'Revenue'}</th>
                        <th className="py-2 text-right">{lang === 'vi' ? 'Lợi nhuận' : 'GP'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/80 tabular-nums">
                      {customerSummary.map((c) => (
                        <tr key={c.name}>
                          <td className="py-2.5 font-medium text-slate-900 dark:text-white">{c.name}</td>
                          <td className="py-2.5 text-right">{c.jobs}</td>
                          <td className="py-2.5 text-right">{fmtMoney(c.revenueUsd)}</td>
                          <td className="py-2.5 text-right font-semibold text-emerald-700 dark:text-emerald-400">
                            {fmtMoney(c.profitUsd)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </GlassCard>
          </div>
        </div>
      )}
    </div>
  );
};
