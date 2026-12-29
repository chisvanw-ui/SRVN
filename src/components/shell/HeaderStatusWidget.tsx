import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { MOTION_EASE, POPOVER_VARIANTS } from '../ui/MotionPrimitives';
import {
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudMoon,
  CloudRain,
  CloudSun,
  Eye,
  EyeOff,
  Loader2,
  LocateFixed,
  MapPin,
  Moon,
  RefreshCw,
  Snowflake,
  Sun,
} from 'lucide-react';
import { useOs } from '../../store/OsContext';
import {
  CITY_PRESETS,
  getConditionLabel,
  useWeather,
  type WeatherCondition,
  type WeatherFxOverride,
} from '../../store/WeatherContext';

function conditionIcon(condition: WeatherCondition): {
  Icon: React.FC<{ className?: string }>;
  tone: string;
} {
  switch (condition) {
    case 'clear_day':
      return { Icon: Sun, tone: 'text-amber-500 dark:text-amber-400' };
    case 'clear_night':
      return { Icon: Moon, tone: 'text-indigo-400 dark:text-indigo-300' };
    case 'partly_cloudy':
      return { Icon: CloudSun, tone: 'text-amber-500 dark:text-amber-300' };
    case 'overcast':
      return { Icon: Cloud, tone: 'text-slate-500 dark:text-slate-400' };
    case 'fog':
      return { Icon: CloudFog, tone: 'text-slate-400 dark:text-slate-300' };
    case 'drizzle':
      return { Icon: CloudDrizzle, tone: 'text-sky-500 dark:text-sky-400' };
    case 'rain':
      return { Icon: CloudRain, tone: 'text-sky-600 dark:text-sky-400' };
    case 'snow':
      return { Icon: Snowflake, tone: 'text-cyan-500 dark:text-cyan-300' };
    case 'storm':
      return { Icon: CloudLightning, tone: 'text-violet-500 dark:text-violet-400' };
    default:
      return { Icon: CloudMoon, tone: 'text-slate-500 dark:text-slate-400' };
  }
}

const FX_PRESETS: { id: WeatherFxOverride; vi: string; en: string }[] = [
  { id: 'live', vi: 'Thực tế', en: 'Live' },
  { id: 'clear_day', vi: 'Nắng', en: 'Sun' },
  { id: 'rain', vi: 'Mưa', en: 'Rain' },
  { id: 'storm', vi: 'Dông', en: 'Storm' },
  { id: 'fog', vi: 'Sương', en: 'Fog' },
  { id: 'snow', vi: 'Tuyết', en: 'Snow' },
  { id: 'clear_night', vi: 'Đêm sao', en: 'Night' },
];

function formatClock(now: Date): string {
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function formatCompactDate(now: Date, lang: 'vi' | 'en'): string {
  if (lang === 'vi') {
    const weekday = ['CN', 'Th 2', 'Th 3', 'Th 4', 'Th 5', 'Th 6', 'Th 7'][now.getDay()];
    const dd = String(now.getDate()).padStart(2, '0');
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    return `${weekday}, ${dd}/${mm}`;
  }
  return now.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

export const HeaderStatusWidget: React.FC = () => {
  const { lang } = useOs();
  const {
    selectedCityId,
    selectCity,
    weather,
    loading,
    refreshWeather,
    activeCondition,
    fxOverride,
    setFxOverride,
    fxEnabled,
    setFxEnabled,
    cityLabel,
  } = useWeather();

  const [now, setNow] = useState<Date>(() => new Date());
  const [popoverOpen, setPopoverOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!popoverOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setPopoverOpen(false);
      }
    };
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPopoverOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [popoverOpen]);

  const { Icon: WeatherIcon, tone } = conditionIcon(activeCondition);
  const activeCity = cityLabel(lang);
  const conditionText = getConditionLabel(activeCondition, lang);

  return (
    <div
      ref={containerRef}
      className="relative hidden md:flex items-center gap-2.5 text-[11.5px] leading-none text-[#4B5563] dark:text-zinc-300 whitespace-nowrap shrink-0 select-none"
    >
      {/* Time & Date */}
      <div className="flex items-center gap-1.5 tabular-nums">
        <span className="font-mono font-semibold text-[#111315] dark:text-white">{formatClock(now)}</span>
        <span className="hidden lg:inline text-[#D1D5DB] dark:text-zinc-600" aria-hidden="true">
          ·
        </span>
        <span className="hidden lg:inline text-[#6B7280] dark:text-zinc-400 font-medium">
          {formatCompactDate(now, lang)}
        </span>
      </div>

      <span className="h-3.5 w-px bg-[#E5E7EB] dark:bg-white/10 shrink-0" aria-hidden="true" />

      {/* Live Weather Trigger */}
      <button
        type="button"
        onClick={() => setPopoverOpen((v) => !v)}
        aria-label={lang === 'vi' ? 'Thời tiết & hiệu ứng' : 'Weather & effects'}
        title={`${activeCity} · ${conditionText}`}
        className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 hover:bg-black/[0.045] dark:hover:bg-white/[0.08] transition-colors duration-150 cursor-pointer tabular-nums"
      >
        {loading && !weather ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-400" />
        ) : (
          <WeatherIcon className={`w-3.5 h-3.5 shrink-0 ${tone}`} />
        )}
        <span className="font-mono font-semibold text-[#111315] dark:text-white">
          {weather ? `${weather.temp}°` : '--°'}
        </span>
        <span className="hidden 2xl:inline text-[#6B7280] dark:text-zinc-400 font-medium max-w-[88px] truncate">
          {activeCity}
        </span>
      </button>

      {/* Rich Weather & FX Preview Popover */}
      <AnimatePresence>
        {popoverOpen && (
          <motion.div
            key="weather-popover"
            variants={POPOVER_VARIANTS}
            initial="initial"
            animate="animate"
            exit="exit"
            transition={{ duration: 0.16, ease: MOTION_EASE }}
            className="absolute right-0 top-full mt-2 w-72 bg-white/95 dark:bg-[#16191D]/95 backdrop-blur-2xl rounded-2xl shadow-2xl p-3 z-50 border border-[#E5E7EB] dark:border-white/10"
          >
            {/* Header Summary */}
            <div className="flex items-start justify-between gap-2 pb-2.5 mb-2.5 border-b border-[#E5E7EB] dark:border-white/[0.08]">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#111315] dark:text-white">
                  <WeatherIcon className={`w-4 h-4 shrink-0 ${tone}`} />
                  <span className="truncate">{activeCity}</span>
                  {fxOverride !== 'live' && (
                    <span className="text-[10px] font-medium text-[#2563EB] dark:text-[#60A5FA]">
                      ({lang === 'vi' ? 'Xem thử' : 'Preview'})
                    </span>
                  )}
                </div>
                <p className="mt-1 text-[11px] text-[#6B7280] dark:text-zinc-400 tabular-nums">
                  {weather
                    ? `${weather.temp}°C · ${conditionText}${weather.humidity != null ? ` · ${weather.humidity}%` : ''}`
                    : conditionText}
                </p>
                {weather?.windKmh != null && (
                  <p className="mt-0.5 text-[10.5px] text-[#9CA3AF] dark:text-zinc-500 tabular-nums">
                    {lang === 'vi' ? `Gió ${weather.windKmh} km/h` : `Wind ${weather.windKmh} km/h`}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setFxEnabled(!fxEnabled)}
                  title={fxEnabled ? (lang === 'vi' ? 'Tắt hiệu ứng thời tiết' : 'Hide weather FX') : (lang === 'vi' ? 'Bật hiệu ứng thời tiết' : 'Show weather FX')}
                  className="p-1.5 rounded-lg text-[#6B7280] hover:text-[#111315] dark:text-zinc-400 dark:hover:text-white hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
                >
                  {fxEnabled ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={refreshWeather}
                  disabled={loading}
                  aria-label={lang === 'vi' ? 'Cập nhật thời tiết' : 'Refresh weather'}
                  className="p-1.5 rounded-lg text-[#6B7280] hover:text-[#111315] dark:text-zinc-400 dark:hover:text-white hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>

            {/* Weather Effect Preview Chips */}
            <div className="pb-2.5 mb-2.5 border-b border-[#E5E7EB] dark:border-white/[0.08]">
              <p className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[#9CA3AF] dark:text-zinc-500 mb-1.5">
                {lang === 'vi' ? 'Hiệu ứng thời tiết trực quan' : 'Weather animation'}
              </p>
              <div className="flex flex-wrap gap-1">
                {FX_PRESETS.map((preset) => {
                  const selected = fxOverride === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        setFxOverride(preset.id);
                        if (!fxEnabled) setFxEnabled(true);
                      }}
                      className={`px-2 py-1 rounded-lg text-[11px] font-medium transition-colors cursor-pointer ${
                        selected
                          ? 'bg-[#111315] text-white dark:bg-white dark:text-[#111315]'
                          : 'bg-black/[0.04] dark:bg-white/[0.06] text-[#4B5563] dark:text-zinc-300 hover:bg-black/[0.08] dark:hover:bg-white/[0.12]'
                      }`}
                    >
                      {lang === 'vi' ? preset.vi : preset.en}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* City Selector */}
            <div className="space-y-0.5">
              {CITY_PRESETS.map((city) => {
                const active = selectedCityId === city.id;
                return (
                  <button
                    key={city.id}
                    type="button"
                    onClick={() => {
                      selectCity(city.id);
                      setPopoverOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-2 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#111315] text-white dark:bg-white dark:text-[#111315] font-semibold'
                        : 'text-[#374151] dark:text-zinc-300 hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <MapPin className="w-3 h-3 opacity-70" />
                      {lang === 'vi' ? city.labelVi : city.labelEn}
                    </span>
                    {active && weather && <span className="font-mono tabular-nums text-[11px]">{weather.temp}°C</span>}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => {
                  selectCity('geo');
                  setPopoverOpen(false);
                }}
                className={`w-full flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-xs transition-colors cursor-pointer ${
                  selectedCityId === 'geo'
                    ? 'bg-[#111315] text-white dark:bg-white dark:text-[#111315] font-semibold'
                    : 'text-[#6B7280] dark:text-zinc-400 hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
                }`}
              >
                <LocateFixed className="w-3 h-3 opacity-80" />
                <span>{lang === 'vi' ? 'Vị trí hiện tại (GPS)' : 'Use current location'}</span>
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
