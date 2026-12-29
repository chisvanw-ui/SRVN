import React from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, Home, Lock } from 'lucide-react';
import { findHubByModule } from '../../domain/navigationHubs';
import { MOTION_EASE, MOTION_SPRING } from '../ui/MotionPrimitives';
import type { Language, ModuleId } from '../../domain/types';

interface HubSubNavProps {
  activeModule: ModuleId;
  lang: Language;
  badges?: Partial<Record<ModuleId, number>>;
  canAccess?: (moduleId: ModuleId) => boolean;
  onNavigate: (moduleId: ModuleId) => void;
}

/**
 * Calm contextual navigation bar inside <main> that shows the active Hub
 * and lets users jump smoothly between sibling modules in 1 click.
 */
export const HubSubNav: React.FC<HubSubNavProps> = ({
  activeModule,
  lang,
  badges = {},
  canAccess,
  onNavigate,
}) => {
  const hub = findHubByModule(activeModule);
  if (!hub) return null;

  const HubIcon = hub.icon;

  return (
    <nav
      aria-label={hub.title[lang]}
      className="mb-2.5 sm:mb-4 rounded-2xl border border-slate-900/[0.06] dark:border-white/[0.08] bg-white dark:bg-[#131418] px-1.5 py-1.5 sm:px-3.5 sm:py-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 sm:gap-2 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
    >
      {/* Breadcrumb Home -> Hub (Desktop & Tablet) */}
      <div className="hidden sm:flex items-center gap-2 min-w-0">
        <button
          type="button"
          onClick={() => onNavigate('dashboard')}
          className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 dark:text-zinc-400 hover:text-[#2563EB] dark:hover:text-[#60A5FA] transition cursor-pointer shrink-0 whitespace-nowrap"
          title={lang === 'vi' ? 'Về Trang chủ' : 'Back to Home'}
        >
          <Home className="w-3.5 h-3.5" />
          <span className="hidden md:inline">{lang === 'vi' ? 'Trang chủ' : 'Home'}</span>
        </button>
        <span className="text-slate-300 dark:text-zinc-700 text-xs">/</span>
        <div className="flex items-center gap-1.5 min-w-0">
          <span className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${hub.accentBg} ${hub.accentText}`}>
            <HubIcon className="w-3.5 h-3.5" />
          </span>
          <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
            {hub.title[lang]}
          </span>
        </div>
      </div>

      {/* Sibling Module Switcher (Horizontal scroll with clean peek fade hint on mobile) */}
      <div className="relative w-full sm:w-auto min-w-0">
        <div className="flex items-center gap-1 overflow-x-auto touch-scroll no-scrollbar p-0.5 rounded-xl bg-slate-100/90 dark:bg-white/[0.055] pr-4 sm:pr-0.5">
          {hub.modules.map((mod, idx) => {
            const Icon = mod.icon;
            const active = mod.id === activeModule;
            const badge = badges[mod.id];
            const allowed = canAccess ? canAccess(mod.id) : true;
            return (
              <React.Fragment key={mod.id}>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.95 }}
                  transition={{ duration: 0.12, ease: MOTION_EASE }}
                  onClick={() => onNavigate(mod.id)}
                  title={!allowed ? (lang === 'vi' ? 'Bị giới hạn theo vai trò hiện tại' : 'Restricted for current role') : undefined}
                  className={`group relative inline-flex items-center justify-center gap-1.5 min-h-[38px] sm:min-h-[30px] px-3 rounded-[10px] text-[12px] sm:text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer touch-manipulation ${
                    active
                      ? 'text-white font-semibold'
                      : allowed
                      ? 'text-slate-600 dark:text-zinc-300 hover:bg-black/[0.04] dark:hover:bg-white/[0.07] hover:text-slate-900 dark:hover:text-white'
                      : 'text-slate-400 dark:text-zinc-600 opacity-65'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId={`hubsubnav-active-${hub.id}`}
                      transition={MOTION_SPRING}
                      className="absolute inset-0 rounded-[10px] bg-[#2563EB] dark:bg-[#2563EB] shadow-xs"
                      aria-hidden="true"
                    />
                  )}
                  <span className="relative z-10 inline-flex items-center gap-1.5">
                    {hub.isSequentialFlow && (
                      <span
                        className={`hidden sm:inline font-mono text-[10px] ${
                          active ? 'text-white/75' : 'text-slate-400'
                        }`}
                      >
                        {idx + 1}.
                      </span>
                    )}
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span className="sm:hidden">{mod.shortLabel[lang]}</span>
                    <span className="hidden sm:inline">{mod.label[lang]}</span>
                    {!allowed && <Lock className="w-3 h-3 shrink-0 opacity-75" />}
                    {allowed && typeof badge === 'number' && badge > 0 && (
                      <span
                        className={`font-mono tabular-nums text-[10px] px-1.5 py-0.2 rounded-md ${
                          active
                            ? 'bg-white/22 text-white'
                            : 'bg-[#2563EB]/12 dark:bg-[#60A5FA]/18 text-[#2563EB] dark:text-[#93C5FD]'
                        }`}
                      >
                        {badge}
                      </span>
                    )}
                  </span>
                </motion.button>
                {hub.isSequentialFlow && idx < hub.modules.length - 1 && (
                  <ArrowRight className="hidden sm:block w-3 h-3 text-slate-300 dark:text-slate-600 shrink-0 mx-0.5" aria-hidden="true" />
                )}
              </React.Fragment>
            );
          })}
        </div>
        <div
          className="pointer-events-none sm:hidden absolute inset-y-0 right-0 w-5 rounded-r-xl bg-gradient-to-l from-slate-100 dark:from-[#1C1E24] to-transparent"
          aria-hidden="true"
        />
      </div>
    </nav>
  );
};
