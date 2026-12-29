import React, { useEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import {
  ArrowUpRight,
  Anchor,
  FileCheck2,
  Clock3,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Sparkles,
} from 'lucide-react';
import type {
  ActivityItem,
  BlDocumentTask,
  NavTabId,
  ScheduleEvent,
  Shipment,
  WeeklyTeuPoint,
} from '../../types/freight';

interface OverviewViewProps {
  shipments: Shipment[];
  blTasks: BlDocumentTask[];
  schedules: ScheduleEvent[];
  weeklyTeu: WeeklyTeuPoint[];
  activities: ActivityItem[];
  onNavigateTab: (tab: NavTabId) => void;
  onToggleBlTask: (taskId: string) => void;
  activeQueueLabel: string | null;
}

export const OverviewView: React.FC<OverviewViewProps> = ({
  shipments,
  blTasks,
  schedules,
  weeklyTeu,
  activities,
  onNavigateTab,
  onToggleBlTask,
  activeQueueLabel,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [hoveredBarIdx, setHoveredBarIdx] = useState<number | null>(weeklyTeu.length - 1);

  // Subtle staggered entrance using GSAP context with cleanup
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ctx = gsap.context(() => {
      gsap.from('.sorrel-ov-card', {
        y: 14,
        opacity: 0,
        duration: 0.42,
        ease: 'power2.out',
        stagger: 0.045,
        clearProps: 'transform',
      });
    }, containerRef);
    return () => ctx.revert();
  }, [activeQueueLabel]);

  // Live KPIs computed strictly from filtered shipments & blTasks
  const metrics = useMemo(() => {
    const totalTeu = shipments.reduce((sum, s) => sum + s.teu, 0);
    const openBlCount = blTasks.filter((t) => !t.completed).length;
    const totalBlCount = blTasks.length;
    const switchPendingCount = shipments.filter(
      (s) => s.status === 'SWITCH_PENDING' || (s.crossTrade?.enabled && s.status !== 'RELEASED' && s.status !== 'ARRIVED')
    ).length;
    const avgReadiness =
      shipments.length > 0
        ? Math.round(shipments.reduce((sum, s) => sum + s.readinessPct, 0) / shipments.length)
        : 0;
    const customsHoldCount = shipments.filter(
      (s) => s.status === 'CUSTOMS_HOLD' || s.customsStage === 'RED_LANE'
    ).length;
    return { totalTeu, openBlCount, totalBlCount, switchPendingCount, avgReadiness, customsHoldCount };
  }, [shipments, blTasks]);

  // SVG Weekly TEU Bar Chart sizing
  const maxTeu = useMemo(() => {
    const m = Math.max(...weeklyTeu.map((p) => Math.max(p.teu, p.target)), 60);
    return Math.ceil(m / 10) * 10;
  }, [weeklyTeu]);

  // Readiness Ring SVG metrics
  const ringSize = 152;
  const strokeWidth = 12;
  const radius = (ringSize - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (Math.min(100, Math.max(0, metrics.avgReadiness)) / 100) * circumference;

  // Next cutoffs & switch B/L focus items
  const upcomingCutoffs = useMemo(() => {
    return [...schedules]
      .filter((e) => e.type !== 'SAILING')
      .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`))
      .slice(0, 4);
  }, [schedules]);

  const urgentBlTasks = useMemo(() => {
    return [...blTasks]
      .filter((t) => !t.completed)
      .sort((a, b) => (a.priority === b.priority ? a.dueAt.localeCompare(b.dueAt) : a.priority === 'HIGH' ? -1 : 1))
      .slice(0, 3);
  }, [blTasks]);

  const cardSurface =
    'bg-white dark:bg-[#1A1D22] border border-[#E5E7EB] dark:border-white/[0.08] rounded-[16px] shadow-[0_1px_2px_rgba(17,19,21,0.03)]';

  return (
    <div ref={containerRef} className="space-y-5">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 sorrel-ov-card">
        <div>
          <h1 className="text-[22px] sm:text-[24px] font-semibold tracking-tight text-[#111315] dark:text-white leading-tight">
            {activeQueueLabel ? `${activeQueueLabel}` : 'Operations Overview'}
          </h1>
          <p className="text-[13px] text-[#6B7280] dark:text-zinc-400 mt-1">
            Live export readiness, cross-trade B/L handoffs, and weekly TEU velocity.
          </p>
        </div>
        <div className="flex items-center gap-2 text-[12px] text-[#6B7280] dark:text-zinc-400 tabular-nums">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[#E5E7EB] dark:border-white/[0.08] bg-white dark:bg-[#1A1D22]">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
            W51 · Dec 23, 2026
          </span>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3.5 sm:gap-4">
        <div className={`${cardSurface} p-4 sm:p-5 sorrel-ov-card flex flex-col justify-between`}>
          <div className="flex items-center justify-between text-[#6B7280] dark:text-zinc-400">
            <span className="text-[12px] font-medium">Active Volume</span>
            <Anchor className="w-4 h-4 opacity-70" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-[28px] font-semibold tracking-tight text-[#111315] dark:text-white tabular-nums leading-none">
              {metrics.totalTeu}
            </span>
            <span className="text-[12px] font-medium text-[#6B7280] dark:text-zinc-400">TEU</span>
          </div>
          <div className="mt-2.5 text-[11.5px] text-emerald-600 dark:text-emerald-400 tabular-nums">
            +12.4% vs W50 · {shipments.length} bookings
          </div>
        </div>

        <button
          type="button"
          onClick={() => onNavigateTab('bl_trade')}
          className={`${cardSurface} p-4 sm:p-5 sorrel-ov-card text-left flex flex-col justify-between hover:border-[#C45D3E]/50 transition-colors group`}
        >
          <div className="flex items-center justify-between text-[#6B7280] dark:text-zinc-400">
            <span className="text-[12px] font-medium">Open B/L Tasks</span>
            <FileCheck2 className="w-4 h-4 text-[#C45D3E]" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-[28px] font-semibold tracking-tight text-[#111315] dark:text-white tabular-nums leading-none">
              {metrics.openBlCount}
            </span>
            <span className="text-[12px] text-[#6B7280] dark:text-zinc-400 tabular-nums">
              / {metrics.totalBlCount} total
            </span>
          </div>
          <div className="mt-2.5 flex items-center gap-1 text-[11.5px] font-medium text-[#C45D3E]">
            <span>Open checklist</span>
            <ArrowUpRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
          </div>
        </button>

        <div className={`${cardSurface} p-4 sm:p-5 sorrel-ov-card flex flex-col justify-between`}>
          <div className="flex items-center justify-between text-[#6B7280] dark:text-zinc-400">
            <span className="text-[12px] font-medium">Switch B/L Active</span>
            <Clock3 className="w-4 h-4 text-[#0EA5E9]" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-[28px] font-semibold tracking-tight text-[#111315] dark:text-white tabular-nums leading-none">
              {metrics.switchPendingCount}
            </span>
            <span className="text-[12px] text-[#6B7280] dark:text-zinc-400">ID → MZ sets</span>
          </div>
          <div className="mt-2.5 text-[11.5px] text-[#6B7280] dark:text-zinc-400">
            Surabaya &amp; Jakarta desks
          </div>
        </div>

        <button
          type="button"
          onClick={() => onNavigateTab('customs')}
          className={`${cardSurface} p-4 sm:p-5 sorrel-ov-card text-left flex flex-col justify-between hover:border-amber-500/50 transition-colors`}
        >
          <div className="flex items-center justify-between text-[#6B7280] dark:text-zinc-400">
            <span className="text-[12px] font-medium">Customs Attention</span>
            <AlertTriangle className="w-4 h-4 text-amber-500" />
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="text-[28px] font-semibold tracking-tight text-[#111315] dark:text-white tabular-nums leading-none">
              {metrics.customsHoldCount}
            </span>
            <span className="text-[12px] text-[#6B7280] dark:text-zinc-400">
              {metrics.customsHoldCount === 1 ? 'hold' : 'holds'}
            </span>
          </div>
          <div className="mt-2.5 text-[11.5px] text-amber-600 dark:text-amber-400">
            {metrics.customsHoldCount > 0 ? 'HS check required' : 'All lanes clear'}
          </div>
        </button>
      </div>

      {/* Main Analytics Grid: Weekly TEU Chart + Readiness Ring */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* SVG Weekly TEU Bar Chart */}
        <section className={`${cardSurface} lg:col-span-8 p-5 sorrel-ov-card flex flex-col`}>
          <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
            <div>
              <h2 className="text-[15px] font-semibold text-[#111315] dark:text-white">
                Weekly TEU Velocity
              </h2>
              <p className="text-[12px] text-[#6B7280] dark:text-zinc-400 mt-0.5">
                Combined export volume vs weekly allocation target
              </p>
            </div>
            <div className="flex items-center gap-4 text-[11.5px] text-[#6B7280] dark:text-zinc-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-[3px] bg-[#0EA5E9]" />
                Direct / Feeder
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-[3px] bg-[#111315] dark:bg-zinc-200" />
                Cross-trade
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-[#C45D3E]" />
                Target
              </span>
            </div>
          </div>

          <div className="relative flex-1 min-h-[230px] pt-8">
            {/* Obsidian Hover Tooltip */}
            {hoveredBarIdx !== null && weeklyTeu[hoveredBarIdx] && (
              <div
                className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 px-3 py-1.5 rounded-[10px] bg-[#111315] text-white border border-white/10 shadow-[0_10px_28px_rgba(0,0,0,0.32)] transition-all duration-150 whitespace-nowrap"
                style={{
                  left: `${((hoveredBarIdx + 0.5) / weeklyTeu.length) * 100}%`,
                }}
              >
                <div className="text-[11px] font-semibold tabular-nums flex items-center gap-2">
                  <span>{weeklyTeu[hoveredBarIdx].week}</span>
                  <span className="text-[#38BDF8]">{weeklyTeu[hoveredBarIdx].teu} TEU</span>
                </div>
                <div className="text-[10px] text-zinc-400 tabular-nums">
                  X-Trade {weeklyTeu[hoveredBarIdx].crossTradeTeu} · Target {weeklyTeu[hoveredBarIdx].target}
                </div>
              </div>
            )}

            <svg
              viewBox="0 0 640 210"
              className="w-full h-[200px] sm:h-[220px] overflow-visible"
              role="img"
              aria-label="Weekly TEU bar chart"
            >
              {/* Horizontal grid lines */}
              {[0, 0.25, 0.5, 0.75, 1].map((step) => {
                const y = 175 - step * 155;
                const val = Math.round(step * maxTeu);
                return (
                  <g key={step}>
                    <line
                      x1="34"
                      x2="630"
                      y1={y}
                      y2={y}
                      className="stroke-[#E5E7EB] dark:stroke-white/[0.08]"
                      strokeDasharray={step === 0 ? undefined : '3 4'}
                    />
                    <text
                      x="26"
                      y={y + 4}
                      textAnchor="end"
                      className="fill-[#9CA3AF] dark:fill-zinc-500 text-[10px] tabular-nums"
                    >
                      {val}
                    </text>
                  </g>
                );
              })}

              {/* Bars */}
              {weeklyTeu.map((pt, idx) => {
                const slotWidth = (630 - 44) / weeklyTeu.length;
                const barWidth = Math.min(44, slotWidth * 0.54);
                const x = 44 + idx * slotWidth + (slotWidth - barWidth) / 2;
                const totalHeight = (pt.teu / maxTeu) * 155;
                const crossHeight = (pt.crossTradeTeu / maxTeu) * 155;
                const baseHeight = Math.max(0, totalHeight - crossHeight);
                const isHovered = hoveredBarIdx === idx;
                const targetY = 175 - (pt.target / maxTeu) * 155;

                return (
                  <g
                    key={pt.week}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredBarIdx(idx)}
                    onFocus={() => setHoveredBarIdx(idx)}
                  >
                    {/* Hit area */}
                    <rect
                      x={44 + idx * slotWidth}
                      y={10}
                      width={slotWidth}
                      height={185}
                      fill="transparent"
                    />
                    {/* Direct / Feeder lower bar */}
                    <rect
                      x={x}
                      y={175 - baseHeight}
                      width={barWidth}
                      height={baseHeight}
                      rx={4}
                      className={[
                        'transition-all duration-200',
                        isHovered ? 'fill-[#0284C7]' : 'fill-[#0EA5E9]',
                      ].join(' ')}
                    />
                    {/* Cross-trade upper segment */}
                    <rect
                      x={x}
                      y={175 - totalHeight}
                      width={barWidth}
                      height={Math.max(0, crossHeight - 2)}
                      rx={4}
                      className={[
                        'transition-all duration-200',
                        isHovered
                          ? 'fill-[#C45D3E]'
                          : 'fill-[#111315] dark:fill-zinc-200',
                      ].join(' ')}
                    />
                    {/* Target dash marker */}
                    <line
                      x1={x - 4}
                      x2={x + barWidth + 4}
                      y1={targetY}
                      y2={targetY}
                      stroke="#C45D3E"
                      strokeWidth="2"
                      strokeLinecap="round"
                    />
                    <text
                      x={x + barWidth / 2}
                      y={196}
                      textAnchor="middle"
                      className={[
                        'text-[11px] font-medium tabular-nums transition-colors',
                        isHovered
                          ? 'fill-[#111315] dark:fill-white font-semibold'
                          : 'fill-[#6B7280] dark:fill-zinc-400',
                      ].join(' ')}
                    >
                      {pt.week}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </section>

        {/* SVG Readiness Score Ring */}
        <section className={`${cardSurface} lg:col-span-4 p-5 sorrel-ov-card flex flex-col justify-between`}>
          <div className="flex items-start justify-between">
            <div>
              <h2 className="text-[15px] font-semibold text-[#111315] dark:text-white">
                Readiness Score
              </h2>
              <p className="text-[12px] text-[#6B7280] dark:text-zinc-400 mt-0.5">
                Docs, SI &amp; customs alignment
              </p>
            </div>
            <Sparkles className="w-4 h-4 text-[#C45D3E]" />
          </div>

          <div className="my-4 flex items-center justify-center">
            <div className="relative" style={{ width: ringSize, height: ringSize }}>
              <svg width={ringSize} height={ringSize} className="-rotate-90">
                <circle
                  cx={ringSize / 2}
                  cy={ringSize / 2}
                  r={radius}
                  fill="none"
                  strokeWidth={strokeWidth}
                  className="stroke-[#EEF0F4] dark:stroke-white/[0.08]"
                />
                <circle
                  cx={ringSize / 2}
                  cy={ringSize / 2}
                  r={radius}
                  fill="none"
                  strokeWidth={strokeWidth}
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={dashOffset}
                  className="stroke-[#0EA5E9] transition-all duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-[40px] font-semibold tracking-tight text-[#111315] dark:text-white tabular-nums leading-none">
                  {metrics.avgReadiness}
                </span>
                <span className="text-[11px] font-medium text-[#6B7280] dark:text-zinc-400 mt-1">
                  / 100 avg
                </span>
              </div>
            </div>
          </div>

          <div className="space-y-2 pt-3 border-t border-[#E5E7EB] dark:border-white/[0.07] text-[12px]">
            <div className="flex items-center justify-between">
              <span className="text-[#6B7280] dark:text-zinc-400">Docs completed</span>
              <span className="font-semibold text-[#111315] dark:text-white tabular-nums">
                {metrics.totalBlCount - metrics.openBlCount} / {metrics.totalBlCount}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#6B7280] dark:text-zinc-400">Ready to sail</span>
              <span className="font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                {shipments.filter((s) => s.readinessPct >= 90).length} / {shipments.length}
              </span>
            </div>
          </div>
        </section>
      </div>

      {/* Bottom Row: Obsidian Focus Card + Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Obsidian "Next cutoffs & switch B/L" card */}
        <section className="lg:col-span-7 rounded-[16px] bg-[#111315] text-white border border-white/[0.08] p-5 sorrel-ov-card shadow-[0_14px_38px_rgba(17,19,21,0.18)] flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="text-[15px] font-semibold tracking-tight">
                Next cutoffs &amp; switch B/L
              </h2>
              <p className="text-[12px] text-zinc-400 mt-0.5">
                Time-sensitive deadlines across active bookings
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('schedules')}
              className="inline-flex items-center gap-1 text-[12px] font-medium text-[#38BDF8] hover:text-[#7DD3FC] transition-colors whitespace-nowrap"
            >
              Full calendar
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="divide-y divide-white/[0.08]">
            {upcomingCutoffs.map((ev) => (
              <div
                key={ev.id}
                className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className={[
                        'w-2 h-2 rounded-full shrink-0',
                        ev.type === 'SWITCH_BL_DEADLINE'
                          ? 'bg-[#C45D3E]'
                          : ev.type === 'SI_CUTOFF'
                          ? 'bg-[#38BDF8]'
                          : 'bg-amber-400',
                      ].join(' ')}
                    />
                    <span className="text-[13px] font-medium truncate">{ev.title}</span>
                  </div>
                  <div className="text-[11.5px] text-zinc-400 mt-0.5 pl-4 tabular-nums">
                    {ev.bookingNo} · {ev.port} · {ev.carrier}
                  </div>
                </div>
                <div className="text-right shrink-0 tabular-nums">
                  <div className="text-[12.5px] font-semibold text-white">{ev.date.slice(5)}</div>
                  <div className="text-[11px] text-zinc-400">{ev.time} ICT</div>
                </div>
              </div>
            ))}
          </div>

          {urgentBlTasks.length > 0 && (
            <div className="mt-4 pt-3.5 border-t border-white/[0.1]">
              <div className="text-[10.5px] uppercase tracking-[0.08em] text-zinc-500 font-semibold mb-2">
                Quick-tick B/L actions
              </div>
              <div className="space-y-1.5">
                {urgentBlTasks.map((task) => (
                  <button
                    key={task.id}
                    type="button"
                    onClick={() => onToggleBlTask(task.id)}
                    className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-[10px] bg-white/[0.04] hover:bg-white/[0.09] transition-colors text-left"
                  >
                    <CheckCircle2 className="w-4 h-4 text-zinc-500 shrink-0" />
                    <span className="text-[12px] text-zinc-200 flex-1 truncate">{task.title}</span>
                    <span className="text-[10.5px] text-[#F09B7F] tabular-nums shrink-0">
                      {task.bookingNo}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Recent Activity */}
        <section className={`${cardSurface} lg:col-span-5 p-5 sorrel-ov-card`}>
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-[15px] font-semibold text-[#111315] dark:text-white">
              Recent Activity
            </h2>
            <button
              type="button"
              onClick={() => onNavigateTab('ops_team')}
              className="text-[12px] font-medium text-[#C45D3E] hover:underline"
            >
              Ops Desk
            </button>
          </div>

          <div className="space-y-3.5">
            {activities.length === 0 ? (
              <p className="text-[12.5px] text-[#6B7280] dark:text-zinc-400 py-6 text-center">
                No recent events in this queue.
              </p>
            ) : (
              activities.map((item) => {
                const dotColor =
                  item.tone === 'success'
                    ? 'bg-emerald-500'
                    : item.tone === 'warning'
                    ? 'bg-amber-500'
                    : item.tone === 'info'
                    ? 'bg-[#0EA5E9]'
                    : 'bg-zinc-400';

                return (
                  <div key={item.id} className="flex items-start gap-3">
                    <span className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${dotColor}`} />
                    <div className="min-w-0 flex-1">
                      <p className="text-[12.5px] text-[#374151] dark:text-zinc-300 leading-snug">
                        <strong className="font-semibold text-[#111315] dark:text-white">
                          {item.actor}
                        </strong>{' '}
                        {item.action}{' '}
                        <span className="font-medium text-[#111315] dark:text-white tabular-nums">
                          {item.target}
                        </span>
                      </p>
                      <span className="text-[11px] text-[#9CA3AF] dark:text-zinc-500 tabular-nums">
                        {item.timestamp}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
