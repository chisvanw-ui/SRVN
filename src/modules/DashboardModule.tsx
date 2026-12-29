import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowRight,
  Cloud,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSun,
  Container,
  Droplets,
  Eye,
  EyeOff,
  FileText,
  Flower2,
  Mail,
  Monitor,
  MoonStar,
  RefreshCw,
  Snowflake,
  Sparkles,
  Sun,
  TrendingUp,
  Users,
  Wallet,
  Wind,
} from 'lucide-react';
import { useOs } from '../store/OsContext';
import {
  getConditionLabel,
  useWeather,
  type WeatherCondition,
  type WeatherFxOverride,
} from '../store/WeatherContext';
import { SEASON_VISUALS } from '../domain/seasonVisuals';
import type { ResolvedSeason } from '../domain/types';
import {
  calculateQuotationOptionFinancials,
  calculateShipmentReconciliation,
  formatDisplayMoney,
} from '../domain/logisticsEngine';
import { canAccessModule } from '../domain/rbac';
import { WORKSPACE_HUBS } from '../domain/navigationHubs';
import {
  buildModeShareData,
  buildMonthlyFinancialSeries,
} from '../domain/analyticsData';
import { GlassCard } from '../components/ui/GlassPrimitives';
import {
  MOTION_EASE,
  MOTION_SNAPPY,
  MOTION_SPRING,
  MOTION_TACTILE,
  StaggerGrid,
  StaggerItem,
  useTilt,
} from '../components/ui/MotionPrimitives';

const TiltKpiCard: React.FC<{
  label: string;
  value: string;
  sub: string;
  Icon: React.FC<{ className?: string }>;
  iconTone: string;
}> = ({ label, value, sub, Icon, iconTone }) => {
  const { bind, glare } = useTilt(2);
  return (
    <StaggerItem>
      <motion.div
        {...bind}
        whileHover={{ y: -2 }}
        transition={MOTION_SNAPPY}
        className="group glass-panel sr-spot relative h-full overflow-hidden rounded-[20px] p-3.5 sm:p-5 flex flex-col justify-between gap-2.5 sm:gap-3 transition-shadow duration-200 hover:shadow-[0_12px_26px_-16px_rgba(37,99,235,0.28)]"
      >
        <motion.span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-2xl opacity-0 group-hover:opacity-100 transition-opacity duration-300"
          style={{ background: glare }}
        />
        <div className="relative z-10 flex items-start justify-between gap-1.5 sm:gap-2">
          <p className="text-[11px] sm:text-xs font-medium text-slate-600 dark:text-slate-400 leading-snug line-clamp-2">{label}</p>
          <span
            className={`w-7 h-7 sm:w-9 sm:h-9 rounded-lg sm:rounded-xl flex items-center justify-center shrink-0 transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-3 ${iconTone}`}
          >
            <Icon className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </span>
        </div>
        <div className="relative z-10">
          <p className="text-lg sm:text-2xl font-bold text-slate-900 dark:text-white tabular-nums tracking-tight leading-tight truncate">
            {value}
          </p>
          <p className="mt-0.5 sm:mt-1 text-[10.5px] sm:text-xs text-slate-500 dark:text-slate-400 tabular-nums line-clamp-1 sm:line-clamp-none">{sub}</p>
        </div>
      </motion.div>
    </StaggerItem>
  );
};

const WEATHER_ICONS: Record<WeatherCondition, React.FC<{ className?: string }>> = {
  clear_day: Sun,
  clear_night: MoonStar,
  partly_cloudy: CloudSun,
  overcast: Cloud,
  fog: CloudFog,
  drizzle: CloudRain,
  rain: CloudRain,
  storm: CloudLightning,
  snow: Snowflake,
};

const HERO_SEASONS: { id: ResolvedSeason; vi: string; en: string; Icon: React.FC<{ className?: string }> }[] = [
  { id: 'default', vi: 'Mặc định', en: 'Clean', Icon: Monitor },
  { id: 'spring', vi: 'Xuân', en: 'Spring', Icon: Flower2 },
  { id: 'summer', vi: 'Hè', en: 'Summer', Icon: Sun },
  { id: 'autumn', vi: 'Thu', en: 'Autumn', Icon: CloudRain },
  { id: 'winter', vi: 'Đông', en: 'Winter', Icon: Snowflake },
];

const HERO_WEATHER_FX: { id: WeatherFxOverride; vi: string; en: string; Icon: React.FC<{ className?: string }> }[] = [
  { id: 'live', vi: 'Thực tế', en: 'Live', Icon: Sparkles },
  { id: 'clear_day', vi: 'Nắng', en: 'Sun', Icon: Sun },
  { id: 'rain', vi: 'Mưa', en: 'Rain', Icon: CloudRain },
  { id: 'storm', vi: 'Dông', en: 'Storm', Icon: CloudLightning },
  { id: 'fog', vi: 'Sương', en: 'Fog', Icon: CloudFog },
  { id: 'snow', vi: 'Tuyết', en: 'Snow', Icon: Snowflake },
  { id: 'clear_night', vi: 'Đêm sao', en: 'Night', Icon: MoonStar },
];

export const DashboardModule: React.FC = () => {
  const { state, currentUser, lang, resolvedSeason, setSeason, setActiveModule, openEmailComposer } = useOs();
  const {
    weather,
    loading: weatherLoading,
    activeCondition,
    fxOverride,
    setFxOverride,
    fxEnabled,
    setFxEnabled,
    cityLabel,
    refreshWeather,
  } = useWeather();
  const visual = SEASON_VISUALS[resolvedSeason];
  const ActiveWeatherIcon = WEATHER_ICONS[activeCondition];
  const [mobileControlsOpen, setMobileControlsOpen] = useState(false);
  const [mobileChartTab, setMobileChartTab] = useState<'rev' | 'mix'>('rev');
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 1024px)').matches : true
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    setIsDesktop(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const displayCurrency = state.company.displayCurrency;
  const usdToCurrency = state.company.usdToCurrency;
  const fmtMoney = (usd: number) => formatDisplayMoney(usd, displayCurrency, usdToCurrency);

  const metrics = useMemo(() => {
    let totalRevUsd = 0;
    let totalProfitUsd = 0;
    let pendingProfitCount = 0;

    for (const s of state.shipments) {
      const fin = calculateShipmentReconciliation(s, usdToCurrency);
      totalRevUsd += fin.actualSellUsd;
      totalProfitUsd += fin.actualGrossProfitUsd;
      if (!s.profitApproved) pendingProfitCount += 1;
    }

    let pipelineRevUsd = 0;
    for (const q of state.quotations) {
      if (q.status === 'SENT' || q.status === 'DRAFT' || q.status === 'PENDING_APPROVAL') {
        const opt = q.options.find((o) => o.id === q.selectedOptionId) || q.options[0];
        if (opt) {
          pipelineRevUsd += calculateQuotationOptionFinancials(opt, q, state.company).netSellUsd;
        }
      }
    }

    const overdueArUsd = state.invoices
      .filter((inv) => inv.type === 'AR' && inv.status !== 'PAID')
      .reduce((sum, inv) => sum + Math.max(0, inv.amountUsd - inv.paidUsd), 0);

    const openRfqs = state.rfqs.filter((r) => r.status === 'OPEN').length;
    const unreadEmails = (state.emails || []).filter((e) => e.folder === 'INBOX' && !e.isRead).length;

    return {
      totalRevUsd,
      totalProfitUsd,
      marginPct: totalRevUsd > 0 ? (totalProfitUsd / totalRevUsd) * 100 : 0,
      pendingProfitCount,
      pipelineRevUsd,
      overdueArUsd,
      openRfqs,
      unreadEmails,
    };
  }, [state, usdToCurrency]);

  const financialSeries = useMemo(
    () => buildMonthlyFinancialSeries(metrics.totalRevUsd, metrics.totalProfitUsd),
    [metrics.totalProfitUsd, metrics.totalRevUsd]
  );

  const modeShareData = useMemo(() => buildModeShareData(state), [state]);

  const visibleHubs = useMemo(
    () =>
      WORKSPACE_HUBS.map((hub) => ({
        ...hub,
        modules: hub.modules.filter((m) => canAccessModule(currentUser.role, m.id)),
      })).filter((hub) => hub.modules.length > 0),
    [currentUser.role]
  );

  const kpis = [
    {
      label: lang === 'vi' ? 'Doanh thu thực hiện' : 'Realized Revenue',
      value: fmtMoney(metrics.totalRevUsd),
      sub:
        lang === 'vi'
          ? `Pipeline báo giá: ${fmtMoney(metrics.pipelineRevUsd)}`
          : `Quote pipeline: ${fmtMoney(metrics.pipelineRevUsd)}`,
      icon: Wallet,
      iconTone: 'text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/60',
    },
    {
      label: lang === 'vi' ? 'Lợi nhuận gộp' : 'Gross Profit',
      value: fmtMoney(metrics.totalProfitUsd),
      sub: `${lang === 'vi' ? 'Biên LN' : 'Margin'}: ${metrics.marginPct.toFixed(1)}% · ${metrics.pendingProfitCount} ${lang === 'vi' ? 'chờ duyệt' : 'pending'}`,
      icon: TrendingUp,
      iconTone: 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60',
    },
    {
      label: lang === 'vi' ? 'Lô hàng & Vận tải' : 'Shipments & Ops',
      value: `${state.shipments.length}`,
      sub:
        lang === 'vi'
          ? `${state.rates.length} bảng giá · ${state.shipments.filter((s) => s.status !== 'CLOSED').length} đang xử lý`
          : `${state.rates.length} rate cards`,
      icon: Container,
      iconTone: 'text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/60',
    },
    {
      label: lang === 'vi' ? 'Hộp thư & Yêu cầu RFQ' : 'Unread Mail & RFQs',
      value: `${metrics.unreadEmails + metrics.openRfqs}`,
      sub:
        lang === 'vi'
          ? `${metrics.unreadEmails} email chưa đọc · ${metrics.openRfqs} RFQ đang mở`
          : `${metrics.unreadEmails} unread emails · ${metrics.openRfqs} open RFQs`,
      icon: Mail,
      iconTone: 'text-violet-600 dark:text-violet-400 bg-violet-50 dark:bg-violet-950/60',
    },
  ];

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Bento Mobile-First Greeting + 2x2 Quick Action Grid (<sm): zero horizontal scroll, KPIs visible above the fold */}
      <section className="sm:hidden space-y-2.5">
        <div
          className={`relative overflow-hidden rounded-[20px] border border-slate-900/[0.06] dark:border-white/[0.1] bg-gradient-to-br ${visual.fallbackGradient}`}
        >
          <img
            src={visual.imageUrl}
            alt={lang === 'vi' ? visual.titleVi : visual.titleEn}
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover object-center"
          />
          <div className={`absolute inset-0 bg-gradient-to-r ${visual.scrimGradient}`} aria-hidden="true" />
          <div className="absolute inset-0 bg-black/30" aria-hidden="true" />
          <div className="relative z-10 px-3.5 py-3 text-white flex items-center justify-between gap-2.5">
            <div className="min-w-0">
              <p className={`text-[10.5px] font-semibold truncate ${visual.badgeTextClass}`}>
                {lang === 'vi' ? visual.titleVi : visual.titleEn}
              </p>
              <h1 className="font-display text-[17px] font-bold tracking-tight text-white truncate leading-tight">
                {lang === 'vi' ? `Xin chào, ${currentUser.name}` : `Hi, ${currentUser.name}`}
              </h1>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <div className="flex items-center gap-1 h-9 px-2.5 rounded-xl bg-black/35 border border-white/20">
                <ActiveWeatherIcon className="w-3.5 h-3.5 text-white" />
                <span className="font-mono text-xs font-bold tabular-nums">{weather ? `${weather.temp}°` : '--°'}</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileControlsOpen((v) => !v)}
                aria-label={lang === 'vi' ? 'Chọn mùa & hiệu ứng thời tiết' : 'Season & weather effects'}
                className={`inline-flex items-center justify-center min-w-[36px] h-9 px-2 rounded-xl border text-[11px] font-semibold cursor-pointer touch-manipulation ${
                  mobileControlsOpen
                    ? 'bg-[#2563EB] border-[#2563EB] text-white'
                    : 'bg-black/35 border-white/20 text-white'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <AnimatePresence initial={false}>
            {mobileControlsOpen && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.2, ease: MOTION_EASE }}
                className="relative z-10 overflow-hidden px-3.5 pb-3 pt-2 border-t border-white/15 bg-black/25 space-y-2"
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  {HERO_SEASONS.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setSeason(s.id)}
                      className={`px-2.5 min-h-[34px] rounded-xl text-[11.5px] font-semibold whitespace-nowrap cursor-pointer touch-manipulation ${
                        resolvedSeason === s.id ? 'bg-white text-slate-900' : 'bg-black/35 text-white/90'
                      }`}
                    >
                      {lang === 'vi' ? s.vi : s.en}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {HERO_WEATHER_FX.map((fx) => (
                    <button
                      key={fx.id}
                      type="button"
                      onClick={() => {
                        if (!fxEnabled) setFxEnabled(true);
                        setFxOverride(fx.id);
                      }}
                      className={`px-2.5 min-h-[34px] rounded-xl text-[11.5px] font-semibold whitespace-nowrap cursor-pointer touch-manipulation ${
                        fxEnabled && fxOverride === fx.id ? 'bg-[#2563EB] text-white' : 'bg-black/35 text-white/90'
                      }`}
                    >
                      {lang === 'vi' ? fx.vi : fx.en}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setFxEnabled(!fxEnabled)}
                    aria-label="Toggle weather effects"
                    className="w-[34px] h-[34px] rounded-xl bg-black/35 text-white flex items-center justify-center shrink-0 cursor-pointer touch-manipulation"
                  >
                    {fxEnabled ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* 2x2 Bento Quick Actions (no horizontal scrolling needed on phones) */}
        <div className="grid grid-cols-2 gap-2">
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            transition={MOTION_TACTILE}
            onClick={() => setActiveModule('quotations')}
            className="flex items-center gap-2.5 min-h-[50px] px-3 rounded-2xl bg-[#2563EB] text-white text-left shadow-xs cursor-pointer touch-manipulation"
          >
            <span className="w-8 h-8 rounded-xl bg-white/18 flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4" />
            </span>
            <span className="min-w-0">
              <span className="block text-[12px] font-bold leading-tight truncate">
                {lang === 'vi' ? 'Báo giá mới' : 'New Quote'}
              </span>
              <span className="block text-[10px] text-white/75 truncate">
                {lang === 'vi' ? 'Đa POL / POD' : 'Multi-POL/POD'}
              </span>
            </span>
          </motion.button>
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            transition={MOTION_TACTILE}
            onClick={() => setActiveModule('tracking')}
            className="glass-panel flex items-center gap-2.5 min-h-[50px] px-3 rounded-2xl text-slate-900 dark:text-white text-left cursor-pointer touch-manipulation"
          >
            <span className="w-8 h-8 rounded-xl bg-[#2563EB]/10 dark:bg-[#60A5FA]/15 text-[#2563EB] dark:text-[#60A5FA] flex items-center justify-center shrink-0">
              <Container className="w-4 h-4" />
            </span>
            <span className="min-w-0">
              <span className="block text-[12px] font-bold leading-tight truncate">
                {lang === 'vi' ? 'Lịch tàu & Track' : 'Schedule & Track'}
              </span>
              <span className="block text-[10px] text-slate-500 dark:text-zinc-400 truncate">
                {lang === 'vi' ? 'Tàu / Cont / B/L' : 'Vessel & Cargo'}
              </span>
            </span>
          </motion.button>
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            transition={MOTION_TACTILE}
            onClick={() => openEmailComposer({ category: 'QUOTATION' })}
            className="glass-panel flex items-center gap-2.5 min-h-[50px] px-3 rounded-2xl text-slate-900 dark:text-white text-left cursor-pointer touch-manipulation"
          >
            <span className="w-8 h-8 rounded-xl bg-violet-500/10 text-violet-600 dark:text-violet-400 flex items-center justify-center shrink-0">
              <Mail className="w-4 h-4" />
            </span>
            <span className="min-w-0">
              <span className="block text-[12px] font-bold leading-tight truncate">
                {lang === 'vi' ? 'Soạn Email' : 'Compose Mail'}
              </span>
              <span className="block text-[10px] text-slate-500 dark:text-zinc-400 truncate">
                {lang === 'vi' ? `${metrics.unreadEmails} chưa đọc` : `${metrics.unreadEmails} unread`}
              </span>
            </span>
          </motion.button>
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            transition={MOTION_TACTILE}
            onClick={() => setActiveModule('pricing')}
            className="glass-panel flex items-center gap-2.5 min-h-[50px] px-3 rounded-2xl text-slate-900 dark:text-white text-left cursor-pointer touch-manipulation"
          >
            <span className="w-8 h-8 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <TrendingUp className="w-4 h-4" />
            </span>
            <span className="min-w-0">
              <span className="block text-[12px] font-bold leading-tight truncate">
                {lang === 'vi' ? 'Kho giá cước' : 'Rate Cards'}
              </span>
              <span className="block text-[10px] text-slate-500 dark:text-zinc-400 truncate">
                {lang === 'vi' ? 'Phân tích AI nhanh' : 'AI rate parser'}
              </span>
            </span>
          </motion.button>
        </div>
      </section>

      {/* Cinematic Seasonal Editorial Hero Banner (Tablet & Desktop sm+) */}
      <section
        className={`hidden sm:flex relative overflow-hidden rounded-[22px] min-h-[256px] sm:min-h-[278px] flex-col justify-between shadow-[0_18px_50px_rgba(15,23,42,0.16)] border border-white/25 dark:border-white/10 bg-gradient-to-br ${visual.fallbackGradient}`}
      >
        {/* Cross-fading full-bleed seasonal maritime photography */}
        <AnimatePresence mode="sync">
          <motion.img
            key={visual.id}
            src={visual.imageUrl}
            alt={lang === 'vi' ? visual.titleVi : visual.titleEn}
            referrerPolicy="no-referrer"
            initial={{ opacity: 0, scale: 1.07 }}
            animate={{ opacity: 1, scale: 1.02 }}
            exit={{ opacity: 0 }}
            transition={{
              opacity: { duration: 0.65, ease: MOTION_EASE },
              scale: { duration: 14, ease: 'linear' },
            }}
            className="absolute inset-0 w-full h-full object-cover object-center"
          />
        </AnimatePresence>

        {/* Measured contrast scrim for crisp WCAG typography */}
        <div
          className={`absolute inset-0 bg-gradient-to-r ${visual.scrimGradient}`}
          aria-hidden="true"
        />
        <div
          className="absolute inset-0 bg-gradient-to-t from-black/55 via-black/15 to-transparent"
          aria-hidden="true"
        />

        {/* Hero Top Row: Greeting & Actions | Live Weather Glass Card */}
        <div className="relative z-10 p-5 sm:p-7 flex flex-col lg:flex-row lg:items-start lg:justify-between gap-5">
          <motion.div
            key={`hero-copy-${visual.id}`}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.42, ease: MOTION_EASE }}
            className="max-w-2xl text-white space-y-2.5"
          >
            <p className={`text-[12px] font-semibold tracking-wide ${visual.badgeTextClass}`}>
              {lang === 'vi' ? visual.titleVi : visual.titleEn}
              <span className="mx-2 opacity-60">·</span>
              <span className="font-normal text-white/85">
                {lang === 'vi' ? visual.taglineVi : visual.taglineEn}
              </span>
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white drop-shadow-sm">
              {lang === 'vi'
                ? `Xin chào, ${currentUser.name}`
                : `Welcome back, ${currentUser.name}`}
            </h1>
            <p className="text-[13px] sm:text-sm text-white/85 leading-relaxed max-w-xl">
              {lang === 'vi'
                ? 'Tổng quan biến động giá cước biển, hiệu suất đội Sales và thị phần thị trường theo thời gian thực.'
                : 'Live overview of ocean freight rates, sales performance, and market share.'}
            </p>
            <div className="pt-2 flex flex-wrap items-center gap-2.5">
              <motion.button
                type="button"
                whileHover={{ y: -2, scale: 1.02 }}
                whileTap={{ scale: 0.955, y: 0 }}
                transition={MOTION_TACTILE}
                onClick={() => setActiveModule('quotations')}
                className="group sr-btn-sheen inline-flex items-center gap-2 h-9 px-4 rounded-xl bg-white text-[#111315] hover:bg-white/95 text-xs sm:text-[13px] font-semibold shadow-sm hover:shadow-lg cursor-pointer transition-shadow"
              >
                <FileText className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA] transition-transform duration-200 group-hover:-rotate-6 group-hover:scale-110" />
                <span>{lang === 'vi' ? 'Tạo Báo Giá' : 'New Quote'}</span>
              </motion.button>
              <motion.button
                type="button"
                whileHover={{ y: -2, scale: 1.02 }}
                whileTap={{ scale: 0.955, y: 0 }}
                transition={MOTION_TACTILE}
                onClick={() => openEmailComposer({ category: 'QUOTATION' })}
                className="group sr-btn-sheen inline-flex items-center gap-2 h-9 px-3.5 rounded-xl bg-white/15 hover:bg-white/25 text-white border border-white/25 backdrop-blur-md text-xs sm:text-[13px] font-medium cursor-pointer transition-colors"
              >
                <Mail className="w-4 h-4 transition-transform duration-200 group-hover:scale-110 group-hover:-translate-y-0.5" />
                <span>{lang === 'vi' ? 'Soạn Email' : 'Compose Email'}</span>
              </motion.button>
            </div>
          </motion.div>

          {/* Right Live Weather Glass Readout */}
          <div className="lg:min-w-[235px] self-start rounded-2xl bg-black/28 backdrop-blur-xl border border-white/20 p-4 text-white shadow-lg">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-medium text-white/75 flex items-center gap-1.5">
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      fxOverride === 'live' ? 'sr-pulse-dot bg-emerald-400 text-emerald-400' : 'bg-amber-300'
                    }`}
                    aria-hidden="true"
                  />
                  <span>{cityLabel(lang)}</span>
                  <span className="opacity-50">·</span>
                  <span>
                    {fxOverride === 'live'
                      ? lang === 'vi'
                        ? 'Trực tiếp'
                        : 'Live'
                      : lang === 'vi'
                      ? 'Mô phỏng'
                      : 'Preview'}
                  </span>
                </p>
                <p className="mt-0.5 text-3xl font-bold tabular-nums leading-none tracking-tight">
                  {weather ? `${weather.temp}°C` : '--°C'}
                </p>
                <p className="mt-1.5 text-xs font-medium text-white/90">
                  {getConditionLabel(activeCondition, lang)}
                </p>
              </div>
              <div className="flex flex-col items-end gap-2">
                <span className="w-10 h-10 rounded-xl bg-white/15 border border-white/15 flex items-center justify-center">
                  <ActiveWeatherIcon className="w-5 h-5 text-white" />
                </span>
                <button
                  type="button"
                  onClick={refreshWeather}
                  aria-label={lang === 'vi' ? 'Làm mới thời tiết' : 'Refresh weather'}
                  className="text-white/70 hover:text-white transition cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${weatherLoading ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>
            <div className="mt-3 pt-2.5 border-t border-white/15 flex items-center gap-4 text-[11px] text-white/80 tabular-nums">
              <span className="inline-flex items-center gap-1">
                <Wind className="w-3.5 h-3.5 opacity-80" />
                {weather?.windKmh ?? '--'} km/h
              </span>
              <span className="inline-flex items-center gap-1">
                <Droplets className="w-3.5 h-3.5 opacity-80" />
                {weather?.humidity ?? '--'}%
              </span>
            </div>
          </div>
        </div>

        {/* Hero Bottom Frosted Control Bar: 4-Season Gallery Switcher & Real Weather FX Preview */}
        <div className="relative z-10 px-4 py-2.5 sm:px-6 bg-black/32 backdrop-blur-xl border-t border-white/15 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-2.5">
          {/* Season Strip */}
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
            <span className="text-[11px] font-medium text-white/70 mr-1.5 whitespace-nowrap">
              {lang === 'vi' ? 'Mùa' : 'Season'}
            </span>
            {HERO_SEASONS.map((s) => {
              const Icon = s.Icon;
              const active = resolvedSeason === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSeason(s.id)}
                  className={`relative inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[11.5px] font-medium whitespace-nowrap transition cursor-pointer ${
                    active ? 'text-[#111315]' : 'text-white/85 hover:text-white hover:bg-white/12'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="hero-season-pill"
                      transition={MOTION_SPRING}
                      className="absolute inset-0 rounded-lg bg-white shadow-sm"
                      aria-hidden="true"
                    />
                  )}
                  <Icon className="relative z-10 w-3.5 h-3.5" />
                  <span className="relative z-10">{lang === 'vi' ? s.vi : s.en}</span>
                </button>
              );
            })}
          </div>

          {/* Live Weather FX Preview Strip */}
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
            <span className="text-[11px] font-medium text-white/70 mr-1.5 whitespace-nowrap">
              {lang === 'vi' ? 'Thời tiết FX' : 'Weather FX'}
            </span>
            {HERO_WEATHER_FX.map((fx) => {
              const Icon = fx.Icon;
              const active = fxEnabled && fxOverride === fx.id;
              return (
                <button
                  key={fx.id}
                  type="button"
                  onClick={() => {
                    if (!fxEnabled) setFxEnabled(true);
                    setFxOverride(fx.id);
                  }}
                  className={`relative inline-flex items-center gap-1 h-7 px-2.5 rounded-lg text-[11.5px] font-medium whitespace-nowrap transition cursor-pointer ${
                    active ? 'text-white' : 'text-white/80 hover:text-white hover:bg-white/12'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="hero-fx-pill"
                      transition={MOTION_SPRING}
                      className="absolute inset-0 rounded-lg bg-[#2563EB] shadow-sm"
                      aria-hidden="true"
                    />
                  )}
                  <Icon className="relative z-10 w-3 h-3" />
                  <span className="relative z-10">{lang === 'vi' ? fx.vi : fx.en}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setFxEnabled(!fxEnabled)}
              title={
                fxEnabled
                  ? lang === 'vi'
                    ? 'Tắt hiệu ứng thời tiết'
                    : 'Hide weather effects'
                  : lang === 'vi'
                  ? 'Bật hiệu ứng thời tiết'
                  : 'Show weather effects'
              }
              className="ml-1 inline-flex items-center justify-center w-7 h-7 rounded-lg bg-white/12 hover:bg-white/22 text-white/90 transition cursor-pointer shrink-0"
            >
              {fxEnabled ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
      </section>

      {/* 4 Clean KPI Cards (2x2 compact on mobile, 4-col on xl+) */}
      <StaggerGrid className="grid grid-cols-2 xl:grid-cols-4 gap-2.5 sm:gap-4">
        {kpis.map((k) => (
          <TiltKpiCard
            key={k.label}
            label={k.label}
            value={k.value}
            sub={k.sub}
            Icon={k.icon}
            iconTone={k.iconTone}
          />
        ))}
      </StaggerGrid>

      {/* Mobile Compact Tabbed Analytics Switcher (<lg) — only mounted on mobile */}
      {!isDesktop && (
      <section className="space-y-2.5">
        <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-white dark:bg-[#131418] border border-slate-900/[0.06] dark:border-white/[0.08]">
          {([
            { id: 'rev', label: lang === 'vi' ? 'Doanh thu & Lãi' : 'Revenue & Profit' },
            { id: 'mix', label: lang === 'vi' ? 'Cơ cấu vận chuyển' : 'Mode Mix' },
          ] as const).map((tab) => {
            const active = mobileChartTab === tab.id;
            return (
              <motion.button
                key={tab.id}
                type="button"
                whileTap={{ scale: 0.96 }}
                transition={MOTION_TACTILE}
                onClick={() => setMobileChartTab(tab.id)}
                className={`relative px-3 min-h-[40px] rounded-xl text-[12px] font-semibold whitespace-nowrap cursor-pointer touch-manipulation ${
                  active ? 'text-white' : 'text-slate-600 dark:text-zinc-400'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="mobile-dash-chart-tab"
                    transition={{ type: 'spring', stiffness: 580, damping: 42, mass: 0.45 }}
                    className="absolute inset-0 rounded-xl bg-[#2563EB] shadow-xs"
                    aria-hidden="true"
                  />
                )}
                <span className="relative z-10">{tab.label}</span>
              </motion.button>
            );
          })}
        </div>

        <GlassCard padding="sm">
          <motion.div
            key={mobileChartTab}
            initial={{ opacity: 0.01, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.14, ease: MOTION_EASE }}
          >
            {mobileChartTab === 'rev' && (
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-xs font-bold text-slate-900 dark:text-white">
                    {lang === 'vi' ? 'Doanh thu & Lợi nhuận (6T)' : 'Revenue & Profit (6M)'}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setActiveModule('bi')}
                    className="text-[11px] font-semibold text-[#2563EB] dark:text-[#60A5FA] flex items-center gap-0.5 cursor-pointer"
                  >
                    BI <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
                <div className="h-[220px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={financialSeries}>
                      <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.18} />
                      <XAxis dataKey="month" tick={{ fontSize: 10 }} />
                      <YAxis width={38} tick={{ fontSize: 10 }} tickFormatter={(v) => `$${Math.round(v / 1000)}k`} />
                      <Tooltip contentStyle={{ borderRadius: 10, fontSize: 11 }} />
                      <Area isAnimationActive={false} type="monotone" dataKey="revenueUsd" name={lang === 'vi' ? 'Doanh thu' : 'Revenue'} stroke="#2563eb" strokeWidth={2} fill="#2563eb" fillOpacity={0.14} />
                      <Area isAnimationActive={false} type="monotone" dataKey="profitUsd" name={lang === 'vi' ? 'Lợi nhuận' : 'Profit'} stroke="#059669" strokeWidth={2} fill="#059669" fillOpacity={0.16} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}
            {mobileChartTab === 'mix' && (
              <div>
                <h3 className="text-xs font-bold text-slate-900 dark:text-white mb-2">
                  {lang === 'vi' ? 'Cơ cấu theo phương thức' : 'Revenue Mix'}
                </h3>
                <div className="h-[195px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie isAnimationActive={false} data={modeShareData} dataKey="revenueUsd" nameKey="name" cx="50%" cy="50%" innerRadius={48} outerRadius={74} paddingAngle={3}>
                        {modeShareData.map((entry) => (
                          <Cell key={entry.key} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip contentStyle={{ borderRadius: 10, fontSize: 11 }} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="grid grid-cols-3 gap-1.5 pt-2 border-t border-slate-200/70 dark:border-white/10 text-center">
                  {modeShareData.map((item) => (
                    <div key={item.key}>
                      <div className="flex items-center justify-center gap-1 text-[10.5px] text-slate-600 dark:text-slate-300">
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: item.color }} />
                        <span className="truncate">{item.name}</span>
                      </div>
                      <p className="text-xs font-bold text-slate-900 dark:text-white tabular-nums">{item.value}%</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </motion.div>
        </GlassCard>
      </section>
      )}

      {/* Desktop Full Analytics Grid (lg+) — only mounted on desktop */}
      {isDesktop && (
      <div className="space-y-5">
        {/* Row 1: Revenue & Profit AreaChart + Mode Market Share Donut */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          <GlassCard className="xl:col-span-7" padding="lg">
            <div className="flex items-center justify-between gap-2 mb-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {lang === 'vi' ? 'Biến động Doanh thu & Lợi nhuận (6 tháng)' : 'Revenue & Profit Trend (6 Months)'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {lang === 'vi' ? 'Đơn vị: USD quy đổi · Theo dõi xu hướng tăng trưởng' : 'USD equivalent · Growth trajectory'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveModule('bi')}
                className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1 cursor-pointer"
              >
                {lang === 'vi' ? 'Xem sâu BI' : 'Open BI'} <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="h-[260px]">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={financialSeries}>
                  <defs>
                    <linearGradient id="dashRevGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#2563eb" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#2563eb" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="dashProfGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#059669" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="#059669" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.18} />
                  <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => `$${Math.round(v / 1000)}k`} />
                  <Tooltip
                    formatter={(val: any, name: any) => [
                      `$${Number(val).toLocaleString('en-US')}`,
                      name === 'revenueUsd' ? (lang === 'vi' ? 'Doanh thu' : 'Revenue') : lang === 'vi' ? 'Lợi nhuận' : 'Profit',
                    ]}
                    contentStyle={{ borderRadius: 12, border: '1px solid rgba(148,163,184,0.35)', fontSize: 12 }}
                  />
                  <Legend formatter={(v) => (v === 'revenueUsd' ? (lang === 'vi' ? 'Doanh thu' : 'Revenue') : lang === 'vi' ? 'Lợi nhuận gộp' : 'Gross Profit')} />
                  <Area type="monotone" dataKey="revenueUsd" stroke="#2563eb" strokeWidth={2.2} fill="url(#dashRevGrad)" />
                  <Area type="monotone" dataKey="profitUsd" stroke="#059669" strokeWidth={2.2} fill="url(#dashProfGrad)" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </GlassCard>

          <GlassCard className="xl:col-span-5" padding="lg">
            <div className="mb-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {lang === 'vi' ? 'Cơ cấu thị trường theo phương thức' : 'Market Mix by Mode'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {lang === 'vi' ? 'Tỷ trọng doanh thu Ocean FCL, LCL & Trucking container' : 'Revenue mix across Ocean FCL, LCL & Trucking'}
              </p>
            </div>
            <div className="h-[220px]">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={modeShareData}
                    dataKey="revenueUsd"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={58}
                    outerRadius={86}
                    paddingAngle={3}
                  >
                    {modeShareData.map((entry) => (
                      <Cell key={entry.key} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(val: any) => [`$${Number(val).toLocaleString('en-US')}`, lang === 'vi' ? 'Quy mô' : 'Value']}
                    contentStyle={{ borderRadius: 12, border: '1px solid rgba(148,163,184,0.35)', fontSize: 12 }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-800 text-center">
              {modeShareData.map((item) => (
                <div key={item.key}>
                  <div className="flex items-center justify-center gap-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: item.color }} />
                    <span className="truncate">{item.name}</span>
                  </div>
                  <p className="text-sm font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">{item.value}%</p>
                </div>
              ))}
            </div>
          </GlassCard>
        </div>
      </div>
      )}

      {/* Row 2: Daily Action Queue + Quick Workspace Hub Shortcuts */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 sm:gap-5">
        <GlassCard className="xl:col-span-5 flex flex-col justify-between gap-4" padding="lg">
          <div>
            <div className="flex items-center justify-between gap-2 mb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {lang === 'vi' ? 'Cần xử lý ngay hôm nay' : 'Today’s Action Queue'}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {lang === 'vi' ? 'Các đầu việc nóng cần theo dõi tức thì' : 'Priority items requiring attention'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveModule('bi')}
                className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1 cursor-pointer shrink-0"
              >
                {lang === 'vi' ? 'Mở BI sâu' : 'Open BI'} <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="divide-y divide-slate-200/70 dark:divide-slate-800 text-xs">
              <button
                type="button"
                onClick={() => setActiveModule('pricing')}
                className="w-full py-2.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50/70 dark:hover:bg-slate-800/40 px-2 rounded-lg transition cursor-pointer"
              >
                <span className="text-slate-700 dark:text-slate-200">
                  {lang === 'vi' ? 'Yêu cầu hỏi giá (RFQ) đang chờ Pricing' : 'Open RFQs awaiting Pricing'}
                </span>
                <span className="font-mono tabular-nums font-bold text-amber-600 dark:text-amber-400 shrink-0">
                  {metrics.openRfqs}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setActiveModule('finance')}
                className="w-full py-2.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50/70 dark:hover:bg-slate-800/40 px-2 rounded-lg transition cursor-pointer"
              >
                <span className="text-slate-700 dark:text-slate-200">
                  {lang === 'vi' ? 'Lô hàng chờ duyệt lợi nhuận cuối' : 'Shipments pending profit approval'}
                </span>
                <span className="font-mono tabular-nums font-bold text-blue-600 dark:text-blue-400 shrink-0">
                  {metrics.pendingProfitCount}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setActiveModule('tracking')}
                className="w-full py-2.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50/70 dark:hover:bg-slate-800/40 px-2 rounded-lg transition cursor-pointer"
              >
                <span className="text-slate-700 dark:text-slate-200">
                  {lang === 'vi' ? 'Kiểm tra lịch tàu & tracking hàng/tàu' : 'Check sailing schedules & tracking'}
                </span>
                <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              </button>
              <button
                type="button"
                onClick={() => setActiveModule('email')}
                className="w-full py-2.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50/70 dark:hover:bg-slate-800/40 px-2 rounded-lg transition cursor-pointer"
              >
                <span className="text-slate-700 dark:text-slate-200">
                  {lang === 'vi' ? 'Email khách hàng chưa đọc' : 'Unread client emails'}
                </span>
                <span className="font-mono tabular-nums font-bold text-violet-600 dark:text-violet-400 shrink-0">
                  {metrics.unreadEmails}
                </span>
              </button>
            </div>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-200/70 dark:border-slate-800">
            {lang === 'vi'
              ? 'Biểu đồ giá cước, KPI Sales và độ phủ thị trường đã được chuyển gọn sang mục Phân tích & BI.'
              : 'Detailed rate curves, sales KPIs, and market radar now live exclusively in Analytics & BI.'}
          </p>
        </GlassCard>

        <GlassCard className="xl:col-span-7 flex flex-col justify-between gap-4" padding="md">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3">
              {lang === 'vi' ? 'Lối tắt nhanh theo khu vực làm việc' : 'Quick Workspace Shortcuts'}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {visibleHubs.slice(0, 4).map((hub) => {
                const HubIcon = hub.icon;
                return (
                  <div
                    key={hub.id}
                    className="rounded-xl border border-slate-200/80 dark:border-slate-800 p-3.5 bg-slate-50/50 dark:bg-slate-900/35"
                  >
                    <div className="flex items-center gap-2.5 mb-2">
                      <span className={`w-7 h-7 rounded-lg flex items-center justify-center ${hub.accentBg} ${hub.accentText}`}>
                        <HubIcon className="w-4 h-4" />
                      </span>
                      <span className="text-xs font-bold text-slate-900 dark:text-white">{hub.title[lang]}</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {hub.modules.map((m) => (
                        <motion.button
                          key={m.id}
                          type="button"
                          whileHover={{ y: -1.5, scale: 1.03 }}
                          whileTap={{ scale: 0.94 }}
                          transition={MOTION_TACTILE}
                          onClick={() => setActiveModule(m.id)}
                          className="text-[11.5px] font-medium px-3 py-1.5 min-h-[38px] sm:min-h-[30px] rounded-xl bg-white dark:bg-[#191B22] border border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-zinc-200 hover:border-[#2563EB]/60 hover:text-[#2563EB] dark:hover:border-[#60A5FA]/50 dark:hover:text-[#93C5FD] transition-colors cursor-pointer touch-manipulation"
                        >
                          {m.shortLabel[lang]}
                        </motion.button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="pt-3 border-t border-slate-200/70 dark:border-slate-800 divide-y divide-slate-200/60 dark:divide-slate-800/80 text-xs">
            <div className="py-2 flex items-center justify-between gap-3">
              <span className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                {lang === 'vi'
                  ? `Công nợ phải thu (AR) chưa tất toán: ${fmtMoney(metrics.overdueArUsd)}`
                  : `Outstanding AR balance: ${fmtMoney(metrics.overdueArUsd)}`}
              </span>
              <button
                type="button"
                onClick={() => setActiveModule('finance')}
                className="font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer shrink-0"
              >
                {lang === 'vi' ? 'Kiểm tra' : 'Review'}
              </button>
            </div>
            <div className="py-2 flex items-center justify-between gap-3">
              <span className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                <Container className="w-4 h-4 text-emerald-600 shrink-0" />
                {lang === 'vi'
                  ? `${metrics.pendingProfitCount} lô hàng đang chờ duyệt lợi nhuận cuối (Maker-Checker)`
                  : `${metrics.pendingProfitCount} shipments awaiting final profit approval`}
              </span>
              <button
                type="button"
                onClick={() => setActiveModule('shipments')}
                className="font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer shrink-0"
              >
                {lang === 'vi' ? 'Mở vận hành' : 'View Jobs'}
              </button>
            </div>
            <div className="py-2 flex items-center justify-between gap-3">
              <span className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                <Users className="w-4 h-4 text-violet-600 shrink-0" />
                {lang === 'vi'
                  ? `${state.customers.length} khách hàng CRM · ${metrics.unreadEmails} email mới cần phản hồi`
                  : `${state.customers.length} CRM accounts · ${metrics.unreadEmails} unread emails`}
              </span>
              <button
                type="button"
                onClick={() => setActiveModule('email')}
                className="font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer shrink-0"
              >
                {lang === 'vi' ? 'Mở hộp thư' : 'Open Mail'}
              </button>
            </div>
          </div>
        </GlassCard>
      </div>
    </div>
  );
};
