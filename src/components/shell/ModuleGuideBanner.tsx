import React, { useEffect, useState } from 'react';
import { BookOpen, CheckCircle2, ChevronDown, ChevronUp, Circle, HelpCircle, Lightbulb } from 'lucide-react';
import { getModuleGuide } from '../../domain/guideContent';
import type { Language, ModuleId } from '../../domain/types';

interface ModuleGuideBannerProps {
  moduleId: ModuleId;
  lang: Language;
  completedStepIds: string[];
  onToggleStep: (stepId: string) => void;
  onOpenFullGuide: () => void;
  compact?: boolean;
}

const BANNER_EXPANDED_KEY = 'sunrise_os_guide_banner_expanded_v1';

export const ModuleGuideBanner: React.FC<ModuleGuideBannerProps> = ({
  moduleId,
  lang,
  completedStepIds,
  onToggleStep,
  onOpenFullGuide,
  compact = false,
}) => {
  const guide = getModuleGuide(moduleId, lang);
  const [expanded, setExpanded] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(BANNER_EXPANDED_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Record<string, boolean>;
        if (typeof parsed[moduleId] === 'boolean') return parsed[moduleId];
      }
    } catch {
      // ignore storage errors
    }
    return false;
  });

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(BANNER_EXPANDED_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Record<string, boolean>;
        if (typeof parsed[moduleId] === 'boolean') {
          setExpanded(parsed[moduleId]);
          return;
        }
      }
    } catch {
      // ignore
    }
    setExpanded(false);
  }, [moduleId]);

  const toggleExpanded = () => {
    setExpanded((prev) => {
      const next = !prev;
      try {
        const saved = window.localStorage.getItem(BANNER_EXPANDED_KEY);
        const parsed = saved ? (JSON.parse(saved) as Record<string, boolean>) : {};
        parsed[moduleId] = next;
        window.localStorage.setItem(BANNER_EXPANDED_KEY, JSON.stringify(parsed));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const doneCount = guide.steps.filter((s) => completedStepIds.includes(s.id)).length;
  const totalCount = guide.steps.length;
  const progressPct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

  return (
    <section
      aria-label={lang === 'vi' ? 'Hướng dẫn sử dụng trang này' : 'Page guide'}
      className={`${
        compact ? 'mb-2.5' : 'mb-3 sm:mb-5'
      } rounded-2xl border border-slate-900/[0.06] dark:border-white/[0.08] bg-white dark:bg-[#131418] overflow-hidden transition-colors`}
    >
      <div className="px-3 sm:px-4 py-2 sm:py-2.5 flex items-center justify-between gap-2 sm:gap-3">
        <button
          type="button"
          onClick={toggleExpanded}
          className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer group min-h-[38px]"
          aria-expanded={expanded}
        >
          <span className="w-7 h-7 rounded-xl bg-[#2563EB]/10 dark:bg-[#60A5FA]/15 text-[#2563EB] dark:text-[#60A5FA] flex items-center justify-center shrink-0">
            <BookOpen className="w-3.5 h-3.5" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                {guide.quickLabel}
              </span>
              <span className="hidden sm:inline text-slate-300 dark:text-slate-700">·</span>
              <span className="hidden sm:inline text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                {doneCount}/{totalCount} {lang === 'vi' ? 'bước' : 'steps'}
              </span>
            </div>
            {!compact && (
              <p className="hidden sm:block text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                {guide.purpose}
              </p>
            )}
          </div>
          <span className="text-slate-400 group-hover:text-slate-700 dark:group-hover:text-slate-200 shrink-0">
            {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </span>
        </button>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenFullGuide}
            className="inline-flex items-center gap-1.5 min-h-[34px] px-2.5 rounded-xl text-xs font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/50 transition cursor-pointer whitespace-nowrap touch-manipulation"
          >
            <HelpCircle className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">
              {lang === 'vi' ? 'Hướng dẫn từng bước' : 'Step-by-step guide'}
            </span>
            <span className="sm:hidden">{lang === 'vi' ? 'Hướng dẫn' : 'Guide'}</span>
          </button>
        </div>
      </div>

      {/* Slim progress hairline */}
      <div className="h-[2px] w-full bg-slate-100 dark:bg-slate-800">
        <div
          className="h-full bg-gradient-to-r from-blue-600 to-indigo-500 transition-all duration-300"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {expanded && (
        <div className="px-3.5 sm:px-4 py-3.5 bg-slate-50/70 dark:bg-slate-950/40 border-t border-slate-200/70 dark:border-slate-800/80">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3 text-[11px] text-slate-500 dark:text-slate-400">
            <span>
              <strong className="font-semibold text-slate-700 dark:text-slate-200">
                {lang === 'vi' ? 'Dành cho: ' : 'Best for: '}
              </strong>
              {guide.audience}
            </span>
            <span className="font-mono tabular-nums">
              {doneCount}/{totalCount} {lang === 'vi' ? 'đã hoàn tất' : 'completed'} ({progressPct}%)
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
            {guide.steps.map((step, idx) => {
              const checked = completedStepIds.includes(step.id);
              return (
                <button
                  key={step.id}
                  type="button"
                  onClick={() => onToggleStep(step.id)}
                  className={`text-left p-3 rounded-xl border transition cursor-pointer flex items-start gap-2.5 ${
                    checked
                      ? 'bg-emerald-50/60 dark:bg-emerald-950/25 border-emerald-200/80 dark:border-emerald-900/60'
                      : 'bg-white dark:bg-slate-900/90 border-slate-200/80 dark:border-slate-800 hover:border-blue-300 dark:hover:border-blue-800'
                  }`}
                >
                  <span className="mt-0.5 shrink-0">
                    {checked ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <Circle className="w-4 h-4 text-slate-300 dark:text-slate-600" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <p
                      className={`text-xs font-semibold leading-snug ${
                        checked
                          ? 'text-emerald-800 dark:text-emerald-300 line-through decoration-emerald-400/70'
                          : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      <span className="font-mono text-[11px] text-slate-400 mr-1.5">
                        {String(idx + 1).padStart(2, '0')}.
                      </span>
                      {step.title}
                    </p>
                    <p className="mt-1 text-[11.5px] leading-relaxed text-slate-600 dark:text-slate-400">
                      {step.detail}
                    </p>
                    {step.tip && (
                      <p className="mt-1.5 inline-flex items-start gap-1 text-[11px] text-amber-700 dark:text-amber-400">
                        <Lightbulb className="w-3 h-3 mt-0.5 shrink-0" />
                        <span>{step.tip}</span>
                      </p>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
};
