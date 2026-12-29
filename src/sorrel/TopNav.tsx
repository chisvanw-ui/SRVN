import React from 'react';
import { motion } from 'framer-motion';
import type { NavTabId } from '../types/freight';
import { NAV_ITEMS } from '../data/mockFreightData';

interface TopNavProps {
  activeTab: NavTabId;
  onSelectTab: (tab: NavTabId) => void;
  filteredCount: number;
  totalTeu: number;
}

export const TopNav: React.FC<TopNavProps> = ({
  activeTab,
  onSelectTab,
  filteredCount,
  totalTeu,
}) => {
  return (
    <div className="border-b border-[#E5E7EB] dark:border-white/[0.07] bg-white/55 dark:bg-[#121519]/55 backdrop-blur-md px-4 sm:px-6 lg:px-7 py-2.5 flex items-center justify-between gap-4 shrink-0 overflow-x-auto no-scrollbar">
      {/* Sliding Pill Navigation */}
      <nav
        aria-label="Workspace Tabs"
        className="inline-flex items-center gap-1 p-1 rounded-[12px] bg-black/[0.04] dark:bg-white/[0.05] shrink-0"
      >
        {NAV_ITEMS.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={[
                'relative h-8 px-3 rounded-[9px] text-[12.5px] font-medium transition-colors duration-200 whitespace-nowrap',
                isActive
                  ? 'text-white dark:text-[#111315]'
                  : 'text-[#4B5563] dark:text-zinc-400 hover:text-[#111315] dark:hover:text-zinc-100',
              ].join(' ')}
            >
              {isActive && (
                <motion.span
                  layoutId="sorrel-topnav-pill"
                  transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                  className="absolute inset-0 rounded-[9px] bg-[#111315] dark:bg-white shadow-sm"
                />
              )}
              <span className="relative z-10">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Right compact readout */}
      <div className="hidden xl:flex items-center gap-4 text-[12px] text-[#6B7280] dark:text-zinc-400 shrink-0 tabular-nums whitespace-nowrap">
        <span>
          <strong className="font-semibold text-[#111315] dark:text-white">{filteredCount}</strong> active bookings
        </span>
        <span className="h-3.5 w-px bg-[#E5E7EB] dark:bg-white/10" />
        <span>
          <strong className="font-semibold text-[#111315] dark:text-white">{totalTeu}</strong> TEU in view
        </span>
      </div>
    </div>
  );
};
