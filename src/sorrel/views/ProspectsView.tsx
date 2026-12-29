import React, { useEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import { Search, MapPin, Mail, Phone } from 'lucide-react';
import type { Prospect, ProspectCategory, ProspectStage } from '../../types/freight';

interface ProspectsViewProps {
  prospects: Prospect[];
}

const CATEGORY_META: Record<ProspectCategory, { label: string; dot: string }> = {
  seafood: { label: 'Seafood', dot: '#0EA5E9' },
  rice: { label: 'Rice', dot: '#F59E0B' },
  packaging: { label: 'Packaging', dot: '#C45D3E' },
  wood_craft: { label: 'Wood & Craft', dot: '#10B981' },
};

const STAGE_STYLE: Record<ProspectStage, { label: string; className: string }> = {
  IDENTIFIED: {
    label: 'Identified',
    className: 'bg-zinc-100 text-zinc-700 border-zinc-200 dark:bg-white/[0.06] dark:text-zinc-300 dark:border-white/10',
  },
  CONTACTED: {
    label: 'Contacted',
    className: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30',
  },
  QUOTED: {
    label: 'Quoted',
    className: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/30',
  },
  TRIAL_BOOKING: {
    label: 'Trial Booking',
    className: 'bg-[#C45D3E]/10 text-[#A8472A] border-[#C45D3E]/25 dark:bg-[#C45D3E]/20 dark:text-[#F4A68E] dark:border-[#C45D3E]/35',
  },
  ACTIVE: {
    label: 'Active Account',
    className: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30',
  },
};

export const ProspectsView: React.FC<ProspectsViewProps> = ({ prospects }) => {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<ProspectCategory | 'ALL'>('ALL');
  const [stage, setStage] = useState<ProspectStage | 'ALL'>('ALL');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return prospects.filter((p) => {
      if (category !== 'ALL' && p.category !== category) return false;
      if (stage !== 'ALL' && p.stage !== stage) return false;
      if (!q) return true;
      return (
        p.companyName.toLowerCase().includes(q) ||
        p.province.toLowerCase().includes(q) ||
        p.primaryLane.toLowerCase().includes(q) ||
        p.contactName.toLowerCase().includes(q)
      );
    });
  }, [prospects, search, category, stage]);

  const totalPotentialTeu = useMemo(
    () => filtered.reduce((sum, p) => sum + p.estimatedTeuMonth, 0),
    [filtered]
  );

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const ctx = gsap.context(() => {
      gsap.from('.sorrel-pr-card', {
        y: 12,
        opacity: 0,
        duration: 0.34,
        ease: 'power2.out',
        stagger: 0.04,
        clearProps: 'transform',
      });
    }, rootRef);
    return () => ctx.revert();
  }, [category, stage]);

  return (
    <div ref={rootRef} className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] sm:text-[24px] font-semibold tracking-tight text-[#111315] dark:text-white">
            ĐBSCL Non-Fruit Exporters
          </h1>
          <p className="text-[13px] text-[#6B7280] dark:text-zinc-400 mt-1">
            Mekong Delta pipeline across seafood, rice, packaging, and wood &amp; craft.
          </p>
        </div>
        <div className="text-right tabular-nums">
          <div className="text-[11px] uppercase tracking-[0.07em] text-[#6B7280] dark:text-zinc-400 font-semibold">
            Pipeline Volume
          </div>
          <div className="text-[22px] font-semibold text-[#111315] dark:text-white leading-tight">
            {totalPotentialTeu}{' '}
            <span className="text-[12px] font-normal text-[#6B7280] dark:text-zinc-400">
              TEU / mo
            </span>
          </div>
        </div>
      </div>

      {/* Controls Bar */}
      <div className="bg-white dark:bg-[#1A1D22] border border-[#E5E7EB] dark:border-white/[0.08] rounded-[14px] p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="w-4 h-4 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search exporter, province, lane..."
            className="w-full h-9 pl-9 pr-3 rounded-[9px] border border-[#E5E7EB] dark:border-white/10 bg-[#F9FAFB] dark:bg-[#111315] text-[13px] text-[#111315] dark:text-white placeholder:text-[#9CA3AF] focus:outline-none focus:ring-2 focus:ring-[#C45D3E]/40"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-[10px] bg-black/[0.04] dark:bg-white/[0.05]">
            <button
              type="button"
              onClick={() => setCategory('ALL')}
              className={[
                'h-7 px-2.5 rounded-[7px] text-[11.5px] font-medium transition-colors',
                category === 'ALL'
                  ? 'bg-[#111315] text-white dark:bg-white dark:text-[#111315]'
                  : 'text-[#6B7280] dark:text-zinc-400 hover:text-[#111315] dark:hover:text-white',
              ].join(' ')}
            >
              All Sectors
            </button>
            {(['seafood', 'rice', 'packaging', 'wood_craft'] as ProspectCategory[]).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={[
                  'h-7 px-2.5 rounded-[7px] text-[11.5px] font-medium inline-flex items-center gap-1.5 transition-colors',
                  category === cat
                    ? 'bg-[#111315] text-white dark:bg-white dark:text-[#111315]'
                    : 'text-[#6B7280] dark:text-zinc-400 hover:text-[#111315] dark:hover:text-white',
                ].join(' ')}
              >
                <span
                  className="w-1.5 h-1.5 rounded-full"
                  style={{ backgroundColor: CATEGORY_META[cat].dot }}
                />
                {CATEGORY_META[cat].label}
              </button>
            ))}
          </div>

          <select
            aria-label="Filter by pipeline stage"
            value={stage}
            onChange={(e) => setStage(e.target.value as ProspectStage | 'ALL')}
            className="h-9 px-2.5 rounded-[9px] border border-[#E5E7EB] dark:border-white/10 bg-[#F9FAFB] dark:bg-[#111315] text-[12px] font-medium text-[#111315] dark:text-white"
          >
            <option value="ALL">All Stages</option>
            <option value="IDENTIFIED">Identified</option>
            <option value="CONTACTED">Contacted</option>
            <option value="QUOTED">Quoted</option>
            <option value="TRIAL_BOOKING">Trial Booking</option>
            <option value="ACTIVE">Active Account</option>
          </select>
        </div>
      </div>

      {/* Prospect Grid */}
      {filtered.length === 0 ? (
        <div className="bg-white dark:bg-[#1A1D22] border border-[#E5E7EB] dark:border-white/[0.08] rounded-[16px] py-12 text-center text-[13px] text-[#6B7280] dark:text-zinc-400">
          No ĐBSCL exporters match your search or filters.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((p) => {
            const cat = CATEGORY_META[p.category];
            const st = STAGE_STYLE[p.stage];
            return (
              <article
                key={p.id}
                className="sorrel-pr-card bg-white dark:bg-[#1A1D22] border border-[#E5E7EB] dark:border-white/[0.08] rounded-[16px] p-4.5 flex flex-col justify-between hover:border-[#C45D3E]/40 transition-colors"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#6B7280] dark:text-zinc-400">
                      <span
                        className="w-2 h-2 rounded-full"
                        style={{ backgroundColor: cat.dot }}
                      />
                      {cat.label}
                    </span>
                    <span className={`px-2 py-0.5 rounded-md border text-[10.5px] font-semibold ${st.className}`}>
                      {st.label}
                    </span>
                  </div>

                  <h3 className="text-[14.5px] font-semibold text-[#111315] dark:text-white mt-2 leading-snug">
                    {p.companyName}
                  </h3>

                  <div className="flex items-center gap-1.5 text-[12px] text-[#6B7280] dark:text-zinc-400 mt-1">
                    <MapPin className="w-3.5 h-3.5 shrink-0" />
                    <span>{p.province}</span>
                    <span>·</span>
                    <span className="tabular-nums font-medium text-[#374151] dark:text-zinc-300">
                      {p.primaryLane}
                    </span>
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-[#E5E7EB] dark:border-white/[0.07] space-y-2">
                  <div className="flex items-center justify-between text-[12px]">
                    <span className="text-[#6B7280] dark:text-zinc-400">Est. Monthly Vol</span>
                    <span className="font-semibold text-[#111315] dark:text-white tabular-nums">
                      {p.estimatedTeuMonth} TEU/mo
                    </span>
                  </div>
                  <div className="text-[12px] text-[#374151] dark:text-zinc-300 bg-[#F6F7F9] dark:bg-[#111315] rounded-[9px] px-2.5 py-2">
                    Next: <span className="font-medium">{p.nextStep}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[11px] text-[#6B7280] dark:text-zinc-400 pt-0.5">
                    <span className="inline-flex items-center gap-1 truncate">
                      <Mail className="w-3 h-3 shrink-0" />
                      {p.contactName}
                    </span>
                    <span className="inline-flex items-center gap-1 tabular-nums shrink-0">
                      <Phone className="w-3 h-3" />
                      {p.lastTouch}
                    </span>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
