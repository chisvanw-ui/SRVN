import React from 'react';
import { Menu, Moon, Sun, X, RotateCcw } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import type { GlassTheme, QueueFilterId } from '../types/freight';
import { QUEUE_FILTERS } from '../data/mockFreightData';

interface WindowFrameProps {
  theme: GlassTheme;
  onToggleTheme: () => void;
  activeQueue: QueueFilterId | null;
  onClearQueue: () => void;
  onOpenMobileSidebar: () => void;
  onResetDemoData?: () => void;
  sidebar: React.ReactNode;
  topNav: React.ReactNode;
  children: React.ReactNode;
  subtitle?: string;
}

export const WindowFrame: React.FC<WindowFrameProps> = ({
  theme,
  onToggleTheme,
  activeQueue,
  onClearQueue,
  onOpenMobileSidebar,
  onResetDemoData,
  sidebar,
  topNav,
  children,
  subtitle = 'Cross-Trade · ĐBSCL · Hai Phong Ops',
}) => {
  const isDark = theme === 'dark';
  const activeQueueMeta = activeQueue
    ? QUEUE_FILTERS.find((q) => q.id === activeQueue)
    : null;

  return (
    <div
      className={[
        'min-h-screen w-full transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
        isDark
          ? 'bg-gradient-to-br from-[#0A0C0E] via-[#0E1013] to-[#14171B] text-[#F3F4F6]'
          : 'bg-[#ECEEF2] text-[#111315]',
        'p-0 sm:p-3 lg:p-5 flex items-stretch justify-center',
      ].join(' ')}
    >
      {/* Ambient subtle glow for glass refraction */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden"
      >
        <div
          className={[
            'absolute -top-24 -left-24 w-[420px] h-[420px] rounded-full blur-3xl opacity-40 transition-colors duration-500',
            isDark ? 'bg-[#C45D3E]/15' : 'bg-[#0EA5E9]/10',
          ].join(' ')}
        />
        <div
          className={[
            'absolute bottom-0 right-0 w-[460px] h-[460px] rounded-full blur-3xl opacity-35 transition-colors duration-500',
            isDark ? 'bg-[#0EA5E9]/10' : 'bg-[#C45D3E]/8',
          ].join(' ')}
        />
      </div>

      {/* macOS Window Frame */}
      <div
        className={[
          'relative z-10 w-full max-w-[1480px] min-h-screen sm:min-h-[calc(100vh-1.5rem)] lg:min-h-[calc(100vh-2.5rem)]',
          'flex flex-col overflow-hidden sm:rounded-[22px] border transition-colors duration-300',
          isDark
            ? 'bg-gradient-to-b from-[#0E1013] to-[#15181C] border-white/[0.08] shadow-[0_28px_80px_rgba(0,0,0,0.62)]'
            : 'bg-[#F6F7F9] border-[#E5E7EB] shadow-[0_24px_70px_rgba(17,19,21,0.09)]',
        ].join(' ')}
      >
        {/* Frosted Window Header */}
        <header
          className={[
            'sticky top-0 z-30 h-14 px-4 sm:px-5 flex items-center justify-between gap-3 border-b backdrop-blur-xl transition-colors duration-300 shrink-0',
            isDark
              ? 'bg-[#121519]/80 border-white/[0.07]'
              : 'bg-white/75 border-[#E5E7EB]',
          ].join(' ')}
        >
          <div className="flex items-center gap-3 min-w-0">
            {/* Mobile menu button */}
            <button
              type="button"
              onClick={onOpenMobileSidebar}
              aria-label="Open navigation menu"
              className={[
                'lg:hidden p-1.5 -ml-1 rounded-lg border transition-colors',
                isDark
                  ? 'border-white/10 text-zinc-200 hover:bg-white/10'
                  : 'border-[#E5E7EB] text-[#111315] hover:bg-black/[0.04]',
              ].join(' ')}
            >
              <Menu className="w-4 h-4" />
            </button>

            {/* macOS traffic lights */}
            <div className="hidden sm:flex items-center gap-2 shrink-0" aria-hidden="true">
              <span className="w-3 h-3 rounded-full bg-[#FF5F57] shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.18)]" />
              <span className="w-3 h-3 rounded-full bg-[#FEBC2E] shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.18)]" />
              <span className="w-3 h-3 rounded-full bg-[#28C840] shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.18)]" />
            </div>

            <div className="hidden sm:block h-4 w-px bg-current opacity-15 mx-1" />

            <div className="flex items-center gap-2.5 min-w-0">
              <span className="font-semibold text-[13px] tracking-tight whitespace-nowrap">
                SORREL Freight
              </span>
              <span
                className={[
                  'hidden md:inline-block text-[12px] truncate',
                  isDark ? 'text-zinc-400' : 'text-[#6B7280]',
                ].join(' ')}
              >
                {subtitle}
              </span>
            </div>
          </div>

          {/* Right controls: active queue pill, reset, theme toggle */}
          <div className="flex items-center gap-2 shrink-0">
            <AnimatePresence initial={false}>
              {activeQueueMeta && (
                <motion.button
                  key={activeQueueMeta.id}
                  type="button"
                  onClick={onClearQueue}
                  initial={{ opacity: 0, scale: 0.94, x: 8 }}
                  animate={{ opacity: 1, scale: 1, x: 0 }}
                  exit={{ opacity: 0, scale: 0.94, x: 8 }}
                  transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                  className={[
                    'inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full text-[11px] font-medium border transition-colors whitespace-nowrap',
                    isDark
                      ? 'bg-[#1A1D22] border-white/15 text-zinc-100 hover:bg-white/10'
                      : 'bg-[#111315] border-[#111315] text-white hover:bg-[#23272C]',
                  ].join(' ')}
                  title="Clear active queue filter"
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: activeQueueMeta.accent }}
                  />
                  <span>Queue: {activeQueueMeta.shortLabel}</span>
                  <X className="w-3 h-3 opacity-80" />
                </motion.button>
              )}
            </AnimatePresence>

            {onResetDemoData && (
              <button
                type="button"
                onClick={onResetDemoData}
                title="Reset mock dataset to defaults"
                className={[
                  'hidden sm:inline-flex items-center justify-center w-8 h-8 rounded-lg border transition-colors',
                  isDark
                    ? 'border-white/[0.08] bg-white/[0.03] text-zinc-400 hover:text-white hover:bg-white/[0.08]'
                    : 'border-[#E5E7EB] bg-white text-[#6B7280] hover:text-[#111315] hover:bg-[#F3F4F6]',
                ].join(' ')}
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}

            {/* Light / Dark Glass Toggle */}
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={`Switch to ${isDark ? 'Light' : 'Dark'} Glass`}
              className={[
                'inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border text-[12px] font-medium transition-colors whitespace-nowrap',
                isDark
                  ? 'border-white/10 bg-[#1A1D22] text-zinc-100 hover:bg-[#22262C]'
                  : 'border-[#E5E7EB] bg-white text-[#111315] hover:bg-[#F3F4F6]',
              ].join(' ')}
            >
              {isDark ? (
                <>
                  <Sun className="w-3.5 h-3.5 text-amber-400" />
                  <span className="hidden sm:inline">Light Glass</span>
                </>
              ) : (
                <>
                  <Moon className="w-3.5 h-3.5 text-[#374151]" />
                  <span className="hidden sm:inline">Dark Glass</span>
                </>
              )}
            </button>
          </div>
        </header>

        {/* Body: Sidebar + Main Column */}
        <div className="flex flex-1 min-h-0">
          {sidebar}

          <div className="flex-1 min-w-0 flex flex-col">
            {topNav}
            <main className="flex-1 min-w-0 px-4 py-5 sm:px-6 lg:px-7 lg:py-6 overflow-y-auto">
              {children}
            </main>
          </div>
        </div>
      </div>
    </div>
  );
};
