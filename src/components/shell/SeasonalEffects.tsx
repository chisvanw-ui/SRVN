import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CloudRain, Flower2, Snowflake, SunMedium } from 'lucide-react';
import { useOs } from '../../store/OsContext';
import { useWeather } from '../../store/WeatherContext';
import { SEASON_VISUALS } from '../../domain/seasonVisuals';
import type { ResolvedSeason } from '../../domain/types';
import { WeatherCanvas } from './WeatherCanvas';

/** Subtle atmospheric hairline accent strip inside the sticky top header bar */
export const SeasonalHeaderTrim: React.FC = () => {
  const { resolvedSeason, theme, reducedMotion, highContrast } = useOs();
  if (highContrast || resolvedSeason === 'default') return null;

  const isDark = theme === 'dark';

  const hairlineClass: Record<Exclude<ResolvedSeason, 'default'>, string> = {
    spring: isDark
      ? 'from-rose-500/20 via-amber-300/70 to-rose-400/20'
      : 'from-rose-400/25 via-rose-500/60 to-amber-400/30',
    summer: isDark
      ? 'from-cyan-400/20 via-amber-300/65 to-sky-400/20'
      : 'from-cyan-500/25 via-sky-500/55 to-amber-400/35',
    autumn: isDark
      ? 'from-amber-500/20 via-sky-400/55 to-orange-400/25'
      : 'from-amber-500/25 via-orange-400/50 to-slate-400/30',
    winter: isDark
      ? 'from-sky-400/20 via-slate-100/60 to-amber-200/25'
      : 'from-sky-500/25 via-blue-400/50 to-cyan-300/30',
  };

  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 h-[2px] overflow-visible z-10" aria-hidden="true">
      <div className={`w-full h-[2px] bg-gradient-to-r ${hairlineClass[resolvedSeason]}`} />
      {resolvedSeason === 'winter' && !reducedMotion && (
        <div className="hidden sm:flex items-center justify-around px-16 -mt-[2px]">
          {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => (
            <span
              key={idx}
              className="sunrise-twinkle w-1.5 h-1.5 rounded-full"
              style={{
                backgroundColor: idx % 2 === 0 ? (isDark ? '#fef3c7' : '#bae6fd') : isDark ? '#e0f2fe' : '#fde68a',
                boxShadow:
                  idx % 2 === 0
                    ? isDark
                      ? '0 0 10px 2px rgba(254, 243, 199, 0.7)'
                      : '0 0 8px 2px rgba(56, 189, 248, 0.65)'
                    : isDark
                    ? '0 0 10px 2px rgba(186, 230, 253, 0.6)'
                    : '0 0 8px 2px rgba(251, 191, 36, 0.6)',
                ['--twinkle-duration' as string]: `${2.4 + (idx % 3) * 0.8}s`,
                ['--twinkle-delay' as string]: `-${idx * 0.55}s`,
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
};

/** Refined minimalist badge shown on AuthScreen */
export const SeasonalSidebarBadge: React.FC<{ collapsed?: boolean }> = ({ collapsed = false }) => {
  const { resolvedSeason, lang } = useOs();
  if (resolvedSeason === 'default') return null;

  const meta: Record<
    Exclude<ResolvedSeason, 'default'>,
    { vi: string; en: string; Icon: React.FC<{ className?: string }>; tone: string }
  > = {
    spring: {
      vi: 'Xuân · Tết An Khang',
      en: 'Spring · Tet',
      Icon: Flower2,
      tone: 'text-rose-600 dark:text-rose-300',
    },
    summer: {
      vi: 'Hè · Nắng Biển',
      en: 'Summer · Coastal',
      Icon: SunMedium,
      tone: 'text-amber-600 dark:text-amber-300',
    },
    autumn: {
      vi: 'Thu · Mưa Dịu',
      en: 'Autumn · Rain',
      Icon: CloudRain,
      tone: 'text-amber-700 dark:text-amber-300',
    },
    winter: {
      vi: 'Đông · Giáng Sinh',
      en: 'Winter · Noel',
      Icon: Snowflake,
      tone: 'text-blue-600 dark:text-sky-200',
    },
  };

  const info = meta[resolvedSeason];
  const Icon = info.Icon;

  if (collapsed) {
    return (
      <span
        className={`inline-flex items-center justify-center w-6 h-6 ${info.tone}`}
        title={lang === 'vi' ? info.vi : info.en}
      >
        <Icon className="w-3.5 h-3.5" />
      </span>
    );
  }

  return (
    <span className={`inline-flex items-center gap-1.5 text-[11px] font-medium whitespace-nowrap ${info.tone}`}>
      <Icon className="w-3.5 h-3.5 shrink-0" />
      <span>{lang === 'vi' ? info.vi : info.en}</span>
    </span>
  );
};

/**
 * Full-viewport atmospheric seasonal photography + real-time high-DPI weather canvas.
 * Clearly shows the active season and real weather while preserving crisp WCAG readability
 * across every working Sunrise Business OS module.
 */
export const SeasonalEffects: React.FC = () => {
  const { resolvedSeason, theme, reducedMotion, highContrast } = useOs();
  const { activeCondition, weather, fxEnabled } = useWeather();

  if (highContrast) return null;

  const isDark = theme === 'dark';
  const visual = SEASON_VISUALS[resolvedSeason];
  const showWeatherCanvas = fxEnabled && !reducedMotion;

  return (
    <>
      {/* Background Photographic Atmospheric Backdrop (visible around and through frosted glass) */}
      <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden" aria-hidden="true">
        <AnimatePresence mode="sync">
          <motion.img
            key={visual.id}
            src={visual.imageUrl}
            alt=""
            referrerPolicy="no-referrer"
            initial={{ opacity: 0 }}
            animate={{
              opacity: resolvedSeason === 'default' ? (isDark ? 0.16 : 0.06) : isDark ? 0.42 : 0.28,
            }}
            exit={{ opacity: 0 }}
            transition={{
              opacity: { duration: 0.45, ease: [0.22, 1, 0.36, 1] },
            }}
            className="absolute inset-0 w-full h-full object-cover object-center"
          />
        </AnimatePresence>

        {/* Balanced atmospheric color veil for legibility & seasonal identity */}
        <div
          className="absolute inset-0 transition-colors duration-700"
          style={{
            background:
              resolvedSeason === 'spring'
                ? isDark
                  ? 'radial-gradient(circle at 85% 15%, rgba(225,29,72,0.22), transparent 50%), linear-gradient(160deg, rgba(19,10,14,0.82), rgba(14,16,19,0.72))'
                  : 'radial-gradient(circle at 85% 12%, rgba(251,113,133,0.22), transparent 50%), linear-gradient(160deg, rgba(255,244,246,0.76), rgba(246,247,249,0.72))'
                : resolvedSeason === 'summer'
                ? isDark
                  ? 'radial-gradient(circle at 80% 10%, rgba(14,165,233,0.24), transparent 52%), linear-gradient(160deg, rgba(6,18,26,0.78), rgba(14,16,19,0.74))'
                  : 'radial-gradient(circle at 82% 8%, rgba(250,204,21,0.18), transparent 48%), linear-gradient(160deg, rgba(235,248,255,0.72), rgba(246,247,249,0.68))'
                : resolvedSeason === 'autumn'
                ? isDark
                  ? 'radial-gradient(circle at 18% 85%, rgba(217,119,6,0.24), transparent 50%), linear-gradient(160deg, rgba(11,16,24,0.82), rgba(14,16,19,0.74))'
                  : 'radial-gradient(circle at 18% 85%, rgba(245,158,11,0.16), transparent 48%), linear-gradient(160deg, rgba(237,241,246,0.74), rgba(246,247,249,0.72))'
                : resolvedSeason === 'winter'
                ? isDark
                  ? 'radial-gradient(circle at 50% 8%, rgba(56,189,248,0.22), transparent 54%), linear-gradient(160deg, rgba(8,15,26,0.82), rgba(14,16,19,0.72))'
                  : 'radial-gradient(circle at 50% 8%, rgba(125,211,252,0.22), transparent 54%), linear-gradient(160deg, rgba(235,244,255,0.74), rgba(246,247,249,0.7))'
                : isDark
                ? 'linear-gradient(160deg, rgba(10,12,15,0.88), rgba(14,16,19,0.84))'
                : 'linear-gradient(160deg, rgba(244,246,249,0.86), rgba(236,238,242,0.84))',
          }}
        />

        {/* Delicate frosted edge vignette during winter or snow */}
        {(resolvedSeason === 'winter' || activeCondition === 'snow') && (
          <div
            className="absolute inset-0"
            style={{
              boxShadow: isDark
                ? 'inset 0 0 120px rgba(186, 230, 253, 0.16)'
                : 'inset 0 0 120px rgba(147, 197, 253, 0.3)',
            }}
          />
        )}

        {/* Wet overcast mood tint during rain/storm */}
        {(activeCondition === 'rain' || activeCondition === 'storm') && (
          <div
            className="absolute inset-0 transition-opacity duration-500"
            style={{
              background:
                activeCondition === 'storm'
                  ? isDark
                    ? 'rgba(10, 18, 32, 0.32)'
                    : 'rgba(51, 65, 85, 0.14)'
                  : isDark
                  ? 'rgba(15, 23, 42, 0.2)'
                  : 'rgba(71, 85, 105, 0.08)',
            }}
          />
        )}
      </div>

      {/* Live Real-Time Weather & Seasonal Signature Canvas (clearly visible above glass background) */}
      <WeatherCanvas
        condition={activeCondition}
        season={resolvedSeason}
        isDark={isDark}
        windKmh={weather?.windKmh ?? 12}
        enabled={showWeatherCanvas}
      />
    </>
  );
};
