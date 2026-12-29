import React, { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import {
  LayoutGrid,
  Ship,
  FileSpreadsheet,
  ShieldCheck,
  CalendarDays,
  Building2,
  MessageSquareText,
  Plus,
  PanelLeftClose,
  PanelLeftOpen,
  ChevronDown,
  Bookmark,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import type { NavTabId, QueueFilterId } from '../types/freight';
import { EXTRA_SAVED_VIEWS, NAV_ITEMS, QUEUE_FILTERS } from '../data/mockFreightData';

interface GlassSidebarProps {
  activeTab: NavTabId;
  onSelectTab: (tab: NavTabId) => void;
  activeQueue: QueueFilterId | null;
  onSelectQueue: (queue: QueueFilterId | null) => void;
  queueCounts: Record<QueueFilterId, number>;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onOpenQuickCreate: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  openTaskCount: number;
}

const NAV_ICON_MAP: Record<NavTabId, React.ComponentType<{ className?: string }>> = {
  overview: LayoutGrid,
  shipments: Ship,
  bl_trade: FileSpreadsheet,
  customs: ShieldCheck,
  schedules: CalendarDays,
  prospects: Building2,
  ops_team: MessageSquareText,
};

export const GlassSidebar: React.FC<GlassSidebarProps> = ({
  activeTab,
  onSelectTab,
  activeQueue,
  onSelectQueue,
  queueCounts,
  collapsed,
  onToggleCollapse,
  onOpenQuickCreate,
  mobileOpen,
  onCloseMobile,
  openTaskCount,
}) => {
  const sidebarRef = useRef<HTMLElement | null>(null);
  const [showMore, setShowMore] = useState(false);
  const isFirstRender = useRef(true);

  useEffect(() => {
    const el = sidebarRef.current;
    if (!el) return;

    const ctx = gsap.context(() => {
      const targetWidth = collapsed ? 68 : 244;
      const labels = el.querySelectorAll('.sorrel-sb-label');

      if (isFirstRender.current) {
        gsap.set(el, { width: targetWidth });
        gsap.set(labels, {
          opacity: collapsed ? 0 : 1,
          x: collapsed ? -6 : 0,
        });
        isFirstRender.current = false;
        return;
      }

      gsap.to(el, {
        width: targetWidth,
        duration: 0.34,
        ease: 'power2.out',
      });

      gsap.to(labels, {
        opacity: collapsed ? 0 : 1,
        x: collapsed ? -8 : 0,
        duration: collapsed ? 0.16 : 0.24,
        delay: collapsed ? 0 : 0.08,
        ease: 'power2.out',
        stagger: collapsed ? 0 : 0.015,
      });
    }, sidebarRef);

    return () => ctx.revert();
  }, [collapsed]);

  const renderNavContent = (isCompact: boolean, isMobile = false) => (
    <div className="flex flex-col h-full select-none">
      {/* Brand Header */}
      <div
        className={[
          'h-[60px] flex items-center shrink-0 border-b border-[#E5E7EB]/80 dark:border-white/[0.06]',
          isCompact ? 'justify-center px-2' : 'justify-between px-4',
        ].join(' ')}
      >
        <button
          type="button"
          onClick={() => {
            onSelectTab('overview');
            if (isMobile) onCloseMobile();
          }}
          className="flex items-center gap-2.5 min-w-0 group"
          title={isCompact ? 'SORREL Freight' : undefined}
        >
          <span className="w-8 h-8 rounded-[9px] bg-[#C45D3E] text-white font-semibold text-[12px] tracking-tight flex items-center justify-center shrink-0 shadow-[0_6px_16px_rgba(196,93,62,0.32)]">
            SF
          </span>
          {!isCompact && (
            <span className="sorrel-sb-label text-left whitespace-nowrap overflow-hidden">
              <span className="block text-[13.5px] font-semibold leading-tight tracking-tight text-[#111315] dark:text-white">
                SORREL Freight
              </span>
              <span className="block text-[10.5px] text-[#6B7280] dark:text-zinc-400 leading-tight mt-0.5">
                Maritime Workspace
              </span>
            </span>
          )}
        </button>

        {isMobile && (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="p-1.5 rounded-lg text-[#6B7280] hover:text-[#111315] dark:text-zinc-400 dark:hover:text-white hover:bg-black/[0.05] dark:hover:bg-white/[0.08]"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Main Navigation */}
      <div className="flex-1 overflow-y-auto overflow-x-visible py-3.5 px-2.5 space-y-5 no-scrollbar">
        <div>
          {!isCompact && (
            <div className="sorrel-sb-label px-2.5 mb-2 text-[10px] font-semibold uppercase tracking-[0.09em] text-[#9CA3AF] dark:text-zinc-500 whitespace-nowrap overflow-hidden">
              Operations
            </div>
          )}
          <nav className="space-y-0.5" aria-label="Main Navigation">
            {NAV_ITEMS.map((item) => {
              const Icon = NAV_ICON_MAP[item.id];
              const isActive = activeTab === item.id;
              const badge = item.id === 'bl_trade' && openTaskCount > 0 ? openTaskCount : null;

              return (
                <div key={item.id} className="relative group">
                  <button
                    type="button"
                    onClick={() => {
                      onSelectTab(item.id);
                      if (isMobile) onCloseMobile();
                    }}
                    className={[
                      'w-full flex items-center h-9 rounded-[10px] transition-colors duration-200 relative',
                      isCompact ? 'justify-center px-0' : 'gap-2.5 px-2.5',
                      isActive
                        ? 'bg-[#111315] text-white dark:bg-white dark:text-[#111315] shadow-sm'
                        : 'text-[#374151] dark:text-zinc-300 hover:bg-black/[0.045] dark:hover:bg-white/[0.07]',
                    ].join(' ')}
                  >
                    <Icon className="w-[16px] h-[16px] shrink-0" />
                    {!isCompact && (
                      <span className="sorrel-sb-label flex-1 text-left text-[13px] font-medium whitespace-nowrap overflow-hidden">
                        {item.label}
                      </span>
                    )}
                    {!isCompact && badge !== null && (
                      <span
                        className={[
                          'sorrel-sb-label tabular-nums text-[10.5px] font-semibold px-1.5 py-0.5 rounded-md whitespace-nowrap',
                          isActive
                            ? 'bg-white/20 text-white dark:bg-[#111315]/15 dark:text-[#111315]'
                            : 'bg-[#C45D3E]/12 text-[#C45D3E] dark:bg-[#C45D3E]/25 dark:text-[#F09B7F]',
                        ].join(' ')}
                      >
                        {badge}
                      </span>
                    )}
                  </button>

                  {/* Obsidian Tooltip when collapsed */}
                  {isCompact && !isMobile && (
                    <span className="pointer-events-none opacity-0 group-hover:opacity-100 translate-x-1 group-hover:translate-x-0 transition-all duration-150 absolute left-[calc(100%+12px)] top-1/2 -translate-y-1/2 z-50 px-2.5 py-1.5 rounded-lg bg-[#111315] text-white text-[12px] font-medium whitespace-nowrap shadow-[0_8px_24px_rgba(0,0,0,0.35)] border border-white/10">
                      {item.label}
                      {badge !== null ? ` (${badge})` : ''}
                    </span>
                  )}
                </div>
              );
            })}
          </nav>
        </div>

        {/* Queue Filter Section */}
        <div>
          {!isCompact && (
            <div className="sorrel-sb-label px-2.5 mb-2 flex items-center justify-between whitespace-nowrap overflow-hidden">
              <span className="text-[10px] font-semibold uppercase tracking-[0.09em] text-[#9CA3AF] dark:text-zinc-500">
                Active Queues
              </span>
              {activeQueue && (
                <button
                  type="button"
                  onClick={() => onSelectQueue(null)}
                  className="text-[10.5px] font-medium text-[#C45D3E] hover:underline"
                >
                  All
                </button>
              )}
            </div>
          )}

          <div className="space-y-0.5">
            {QUEUE_FILTERS.map((queue) => {
              const isSelected = activeQueue === queue.id;
              return (
                <div key={queue.id} className="relative group">
                  <button
                    type="button"
                    onClick={() => {
                      onSelectQueue(isSelected ? null : queue.id);
                      if (isMobile) onCloseMobile();
                    }}
                    className={[
                      'w-full flex items-center h-8 rounded-[9px] transition-colors duration-200',
                      isCompact ? 'justify-center px-0' : 'gap-2.5 px-2.5',
                      isSelected
                        ? 'bg-[#C45D3E]/12 text-[#111315] dark:bg-[#C45D3E]/20 dark:text-white ring-1 ring-[#C45D3E]/30'
                        : 'text-[#4B5563] dark:text-zinc-400 hover:bg-black/[0.04] dark:hover:bg-white/[0.06] hover:text-[#111315] dark:hover:text-zinc-100',
                    ].join(' ')}
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: queue.accent }}
                    />
                    {!isCompact && (
                      <>
                        <span className="sorrel-sb-label flex-1 text-left text-[12.5px] font-medium whitespace-nowrap overflow-hidden truncate">
                          {queue.label}
                        </span>
                        <span className="sorrel-sb-label tabular-nums text-[11px] text-[#6B7280] dark:text-zinc-500">
                          {queueCounts[queue.id]}
                        </span>
                      </>
                    )}
                  </button>

                  {isCompact && !isMobile && (
                    <span className="pointer-events-none opacity-0 group-hover:opacity-100 translate-x-1 group-hover:translate-x-0 transition-all duration-150 absolute left-[calc(100%+12px)] top-1/2 -translate-y-1/2 z-50 px-2.5 py-1.5 rounded-lg bg-[#111315] text-white text-[12px] font-medium whitespace-nowrap shadow-[0_8px_24px_rgba(0,0,0,0.35)] border border-white/10">
                      {queue.label} · {queueCounts[queue.id]}
                    </span>
                  )}
                </div>
              );
            })}

            {/* Show more saved views */}
            {!isCompact && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => setShowMore((prev) => !prev)}
                  className="w-full flex items-center gap-2 px-2.5 h-7 rounded-lg text-[12px] text-[#6B7280] dark:text-zinc-400 hover:text-[#111315] dark:hover:text-zinc-200 hover:bg-black/[0.03] dark:hover:bg-white/[0.05] transition-colors whitespace-nowrap overflow-hidden"
                >
                  <ChevronDown
                    className={[
                      'w-3.5 h-3.5 transition-transform duration-200 shrink-0',
                      showMore ? 'rotate-180' : '',
                    ].join(' ')}
                  />
                  <span className="sorrel-sb-label">
                    {showMore ? 'Show less' : 'Show more'}
                  </span>
                </button>
                <AnimatePresence initial={false}>
                  {showMore && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                      className="overflow-hidden"
                    >
                      <div className="pt-1 space-y-0.5 pl-1">
                        {EXTRA_SAVED_VIEWS.map((view) => (
                          <button
                            key={view.id}
                            type="button"
                            onClick={() => {
                              onSelectTab(view.id === 'co_form_d' ? 'bl_trade' : 'shipments');
                              if (isMobile) onCloseMobile();
                            }}
                            className="w-full flex items-center gap-2 px-2.5 h-7 rounded-lg text-[12px] text-[#6B7280] dark:text-zinc-400 hover:bg-black/[0.04] dark:hover:bg-white/[0.06] hover:text-[#111315] dark:hover:text-zinc-100 whitespace-nowrap"
                          >
                            <Bookmark className="w-3 h-3 shrink-0 opacity-70" />
                            <span className="flex-1 text-left truncate">{view.label}</span>
                            <span className="tabular-nums text-[10.5px] opacity-70">{view.count}</span>
                          </button>
                        ))}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Footer: Quick Create + Collapse Toggle + Profile */}
      <div className="p-2.5 border-t border-[#E5E7EB]/80 dark:border-white/[0.06] space-y-2 shrink-0">
        <div className="flex items-center gap-1.5">
          <div className="relative group flex-1">
            <button
              type="button"
              onClick={() => {
                onOpenQuickCreate();
                if (isMobile) onCloseMobile();
              }}
              aria-label="New booking or prospect"
              className={[
                'w-full h-9 rounded-[10px] bg-[#C45D3E] hover:bg-[#B25033] text-white flex items-center justify-center transition-colors shadow-[0_6px_16px_rgba(196,93,62,0.28)]',
                isCompact ? 'px-0' : 'gap-1.5 px-3',
              ].join(' ')}
            >
              <Plus className="w-4 h-4 shrink-0" />
              {!isCompact && (
                <span className="sorrel-sb-label text-[12.5px] font-medium whitespace-nowrap overflow-hidden">
                  New Booking
                </span>
              )}
            </button>
            {isCompact && !isMobile && (
              <span className="pointer-events-none opacity-0 group-hover:opacity-100 translate-x-1 group-hover:translate-x-0 transition-all duration-150 absolute left-[calc(100%+12px)] top-1/2 -translate-y-1/2 z-50 px-2.5 py-1.5 rounded-lg bg-[#111315] text-white text-[12px] font-medium whitespace-nowrap shadow-xl border border-white/10">
                New Booking / Prospect
              </span>
            )}
          </div>

          {!isMobile && (
            <button
              type="button"
              onClick={onToggleCollapse}
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className={[
                'h-9 w-9 rounded-[10px] border border-[#E5E7EB] dark:border-white/10 bg-white/60 dark:bg-white/[0.04] hover:bg-white dark:hover:bg-white/[0.1] text-[#374151] dark:text-zinc-300 flex items-center justify-center transition-colors shrink-0',
                isCompact ? 'hidden' : 'inline-flex',
              ].join(' ')}
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* When collapsed, render dedicated expand button centered */}
        {isCompact && !isMobile && (
          <div className="relative group flex justify-center">
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label="Expand sidebar"
              className="h-8 w-8 rounded-[9px] border border-[#E5E7EB] dark:border-white/10 bg-white/60 dark:bg-white/[0.04] hover:bg-white dark:hover:bg-white/[0.1] text-[#374151] dark:text-zinc-300 flex items-center justify-center transition-colors"
            >
              <PanelLeftOpen className="w-3.5 h-3.5" />
            </button>
            <span className="pointer-events-none opacity-0 group-hover:opacity-100 translate-x-1 group-hover:translate-x-0 transition-all duration-150 absolute left-[calc(100%+12px)] top-1/2 -translate-y-1/2 z-50 px-2.5 py-1.5 rounded-lg bg-[#111315] text-white text-[12px] font-medium whitespace-nowrap shadow-xl border border-white/10">
              Expand sidebar
            </span>
          </div>
        )}

        {/* User Profile */}
        <div
          className={[
            'flex items-center rounded-[10px] p-1.5 transition-colors hover:bg-black/[0.03] dark:hover:bg-white/[0.05]',
            isCompact ? 'justify-center' : 'gap-2.5',
          ].join(' ')}
          title={isCompact ? 'Minh Anh · Lead Ops' : undefined}
        >
          <div className="w-8 h-8 rounded-full bg-[#111315] dark:bg-white text-white dark:text-[#111315] text-[11px] font-semibold flex items-center justify-center shrink-0">
            MA
          </div>
          {!isCompact && (
            <div className="sorrel-sb-label min-w-0 flex-1 whitespace-nowrap overflow-hidden">
              <div className="text-[12.5px] font-medium text-[#111315] dark:text-white leading-tight truncate">
                Minh Anh
              </div>
              <div className="text-[11px] text-[#6B7280] dark:text-zinc-400 leading-tight truncate">
                Lead Ops · HCM Desk
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Glass Sidebar (GSAP animated 244px <-> 68px) */}
      <aside
        ref={sidebarRef}
        className="hidden lg:flex flex-col shrink-0 relative z-20 border-r border-[#E5E7EB] dark:border-white/[0.07] bg-white/75 dark:bg-[#16191D]/70 backdrop-blur-xl transition-colors duration-300"
        style={{ width: collapsed ? 68 : 244 }}
      >
        {renderNavContent(collapsed, false)}
      </aside>

      {/* Mobile Drawer Overlay */}
      <AnimatePresence>
        {mobileOpen && (
          <div className="lg:hidden fixed inset-0 z-50 flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              onClick={onCloseMobile}
              className="fixed inset-0 bg-black/45 backdrop-blur-[2px]"
            />
            <motion.aside
              initial={{ x: -272 }}
              animate={{ x: 0 }}
              exit={{ x: -272 }}
              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              className="relative z-10 w-[264px] max-w-[82vw] h-full bg-white/95 dark:bg-[#16191D]/95 backdrop-blur-xl border-r border-[#E5E7EB] dark:border-white/10 shadow-2xl"
            >
              {renderNavContent(false, true)}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </>
  );
};
