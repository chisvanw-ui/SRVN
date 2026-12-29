import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Monitor, Flower2, Sun, CloudRain, Snowflake, Sparkles, Check } from 'lucide-react';
import { MOTION_EASE, POPOVER_VARIANTS } from '../ui/MotionPrimitives';
import { useOs } from '../../store/OsContext';
import { getDict } from '../../domain/i18n';
import { SEASON_VISUALS } from '../../domain/seasonVisuals';
import type { ResolvedSeason, SeasonMode } from '../../domain/types';

const SEASON_ICONS: Record<SeasonMode, React.ComponentType<{ className?: string }>> = {
  default: Monitor,
  auto: Sparkles,
  spring: Flower2,
  summer: Sun,
  autumn: CloudRain,
  winter: Snowflake,
};

const SEASON_ACCENTS: Record<ResolvedSeason, string> = {
  default: 'text-slate-600 dark:text-slate-300',
  spring: 'text-rose-600 dark:text-rose-400',
  summer: 'text-amber-500 dark:text-amber-400',
  autumn: 'text-amber-700 dark:text-amber-400',
  winter: 'text-sky-600 dark:text-sky-300',
};

const SEASON_MODES: SeasonMode[] = ['default', 'auto', 'spring', 'summer', 'autumn', 'winter'];

interface SeasonSwitcherProps {
  compact?: boolean;
}

export const SeasonSwitcher: React.FC<SeasonSwitcherProps> = ({ compact = false }) => {
  const { lang, season, resolvedSeason, setSeason } = useOs();
  const dict = getDict(lang);
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const ActiveIcon = SEASON_ICONS[resolvedSeason];
  const activeLabel = dict.seasons[resolvedSeason].label;

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={dict.seasonTheme}
        title={`${dict.seasonTheme}: ${dict.seasons[season].label}`}
        className="inline-flex items-center justify-center gap-1.5 min-w-[36px] min-h-[36px] px-2 py-1.5 rounded-xl text-xs font-semibold text-[#374151] dark:text-zinc-200 hover:bg-black/[0.045] dark:hover:bg-white/[0.08] transition cursor-pointer whitespace-nowrap touch-manipulation"
      >
        <ActiveIcon className={`w-4 h-4 shrink-0 ${SEASON_ACCENTS[resolvedSeason]}`} />
        {!compact && <span className="hidden sm:inline">{activeLabel}</span>}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            key="season-popover"
            variants={POPOVER_VARIANTS}
            initial="initial"
            animate="animate"
            exit="exit"
            transition={{ duration: 0.16, ease: MOTION_EASE }}
            className="fixed inset-x-3 top-14 sm:absolute sm:inset-x-auto sm:top-auto sm:right-0 sm:mt-2 sm:w-80 bg-white/95 dark:bg-[#16191D]/95 backdrop-blur-2xl rounded-2xl shadow-2xl border border-[#E5E7EB] dark:border-white/10 overflow-hidden z-50"
          >
            <div className="px-3.5 py-2.5 border-b border-[#E5E7EB] dark:border-white/[0.08]">
              <p className="text-xs font-semibold text-[#111315] dark:text-white">{dict.seasonTheme}</p>
              <p className="text-[11px] text-[#6B7280] dark:text-zinc-400">
                {lang === 'vi' ? 'Chọn cảnh sắc 4 mùa & hiệu ứng thời tiết' : 'Choose seasonal atmosphere & photography'}
              </p>
            </div>
            <div className="p-2 grid grid-cols-2 gap-1.5 max-h-[68dvh] overflow-y-auto">
              {SEASON_MODES.map((mode) => {
                const Icon = SEASON_ICONS[mode];
                const isSelected = season === mode;
                const resolvedForThumb: ResolvedSeason = mode === 'auto' ? resolvedSeason : mode;
                const visual = SEASON_VISUALS[resolvedForThumb];
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => {
                      setSeason(mode);
                      setOpen(false);
                    }}
                    className={`group relative overflow-hidden rounded-xl border text-left transition-all cursor-pointer h-20 ${
                      isSelected
                        ? 'border-[#2563EB] dark:border-[#60A5FA] ring-2 ring-[#2563EB]/30 dark:ring-[#60A5FA]/35'
                        : 'border-[#E5E7EB] dark:border-white/10 hover:border-[#2563EB]/55 dark:hover:border-[#60A5FA]/55'
                    }`}
                  >
                    <img
                      src={visual.imageUrl}
                      alt={dict.seasons[mode].label}
                      referrerPolicy="no-referrer"
                      className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover:scale-110"
                    />
                    <div className={`absolute inset-0 bg-gradient-to-t ${visual.scrimGradient}`} />
                    <div className="relative z-10 h-full p-2.5 flex flex-col justify-between text-white">
                      <div className="flex items-center justify-between">
                        <Icon className="w-3.5 h-3.5 opacity-95" />
                        {isSelected && (
                          <span className="w-4 h-4 rounded-full bg-white text-[#111315] flex items-center justify-center">
                            <Check className="w-2.5 h-2.5 stroke-[3]" />
                          </span>
                        )}
                      </div>
                      <div>
                        <p className="text-[11.5px] font-semibold leading-tight drop-shadow-sm">
                          {dict.seasons[mode].label}
                        </p>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
