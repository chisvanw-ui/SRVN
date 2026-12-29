import React, { useEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import {
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  Lock,
  ShieldAlert,
  Ship,
  FileText,
} from 'lucide-react';
import type { BlDocumentTask, Shipment } from '../../types/freight';

interface ShipmentsBlViewProps {
  mode: 'shipments' | 'bl_trade';
  shipments: Shipment[];
  blTasks: BlDocumentTask[];
  onToggleBlTask: (taskId: string) => void;
}

const STATUS_STYLE: Record<Shipment['status'], { label: string; className: string }> = {
  BOOKED: {
    label: 'Booked',
    className: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30',
  },
  GATE_IN: {
    label: 'Gate In',
    className: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/30',
  },
  ON_WATER: {
    label: 'On Water',
    className: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30',
  },
  SWITCH_PENDING: {
    label: 'Switch Pending',
    className: 'bg-[#C45D3E]/10 text-[#A8472A] border-[#C45D3E]/25 dark:bg-[#C45D3E]/20 dark:text-[#F4A68E] dark:border-[#C45D3E]/35',
  },
  CUSTOMS_HOLD: {
    label: 'Customs Hold',
    className: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30',
  },
  RELEASED: {
    label: 'Released',
    className: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30',
  },
  ARRIVED: {
    label: 'Arrived',
    className: 'bg-zinc-100 text-zinc-700 border-zinc-200 dark:bg-zinc-500/15 dark:text-zinc-300 dark:border-zinc-500/30',
  },
};

export const ShipmentsBlView: React.FC<ShipmentsBlViewProps> = ({
  mode,
  shipments,
  blTasks,
  onToggleBlTask,
}) => {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [maskParties, setMaskParties] = useState(true);
  const [selectedCrossTradeId, setSelectedCrossTradeId] = useState<string | null>(null);
  const [taskFilter, setTaskFilter] = useState<'ALL' | 'OPEN' | 'DONE'>('ALL');

  const crossTradeShipments = useMemo(
    () => shipments.filter((s) => s.crossTrade?.enabled),
    [shipments]
  );

  const activeCrossTrade = useMemo(() => {
    if (crossTradeShipments.length === 0) return null;
    return (
      crossTradeShipments.find((s) => s.id === selectedCrossTradeId) ??
      crossTradeShipments[0]
    );
  }, [crossTradeShipments, selectedCrossTradeId]);

  // Aggregate segmented sky-blue container allocation across filtered shipments
  const allocationSegments = useMemo(() => {
    const totals = new Map<string, { type: string; count: number; teu: number; color: string }>();
    const colorMap: Record<string, string> = {
      '40HC': '#0284C7',
      '40RF': '#0EA5E9',
      '20GP': '#38BDF8',
      LCL: '#7DD3FC',
    };
    shipments.forEach((s) => {
      s.allocations.forEach((seg) => {
        const current = totals.get(seg.type) ?? {
          type: seg.type,
          count: 0,
          teu: 0,
          color: colorMap[seg.type] ?? seg.color,
        };
        current.count += seg.count;
        current.teu += seg.teu;
        totals.set(seg.type, current);
      });
    });
    const list = Array.from(totals.values()).sort((a, b) => b.teu - a.teu);
    const totalTeu = list.reduce((sum, item) => sum + item.teu, 0);
    return { list, totalTeu };
  }, [shipments]);

  const filteredTasks = useMemo(() => {
    if (taskFilter === 'OPEN') return blTasks.filter((t) => !t.completed);
    if (taskFilter === 'DONE') return blTasks.filter((t) => t.completed);
    return blTasks;
  }, [blTasks, taskFilter]);

  const completedTasksCount = blTasks.filter((t) => t.completed).length;
  const openTasksCount = blTasks.length - completedTasksCount;

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const ctx = gsap.context(() => {
      gsap.from('.sorrel-sb-card', {
        y: 12,
        opacity: 0,
        duration: 0.38,
        ease: 'power2.out',
        stagger: 0.045,
        clearProps: 'transform',
      });
    }, rootRef);
    return () => ctx.revert();
  }, [mode]);

  const cardSurface =
    'bg-white dark:bg-[#1A1D22] border border-[#E5E7EB] dark:border-white/[0.08] rounded-[16px] shadow-[0_1px_2px_rgba(17,19,21,0.03)]';

  const crossTradeSection = activeCrossTrade?.crossTrade ? (
    <section className={`${cardSurface} p-5 sorrel-sb-card`}>
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-[15px] font-semibold text-[#111315] dark:text-white">
              3-Party Cross-Trade Routing
            </h2>
            <span className="text-[10.5px] font-semibold uppercase tracking-[0.06em] px-2 py-0.5 rounded-md bg-[#C45D3E]/12 text-[#C45D3E]">
              Blind Switch B/L
            </span>
          </div>
          <p className="text-[12px] text-[#6B7280] dark:text-zinc-400 mt-0.5 tabular-nums">
            {activeCrossTrade.bookingNo} · Switch Desk: {activeCrossTrade.crossTrade.switchBlAtPort}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {crossTradeShipments.length > 1 && (
            <select
              value={activeCrossTrade.id}
              onChange={(e) => setSelectedCrossTradeId(e.target.value)}
              className="h-8 px-2.5 rounded-lg border border-[#E5E7EB] dark:border-white/10 bg-[#F9FAFB] dark:bg-[#111315] text-[12px] text-[#111315] dark:text-white tabular-nums"
            >
              {crossTradeShipments.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.bookingNo} ({s.switchBlNo ?? s.pod})
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={() => setMaskParties((prev) => !prev)}
            className={[
              'inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border text-[12px] font-medium transition-colors whitespace-nowrap',
              maskParties
                ? 'bg-[#111315] text-white border-[#111315] dark:bg-white dark:text-[#111315]'
                : 'bg-white text-[#111315] border-[#E5E7EB] dark:bg-[#111315] dark:text-zinc-200 dark:border-white/10',
            ].join(' ')}
          >
            {maskParties ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            {maskParties ? 'Parties Masked' : 'Revealed'}
          </button>
        </div>
      </div>

      {/* 3-Node Routing Flow */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 relative">
        {activeCrossTrade.crossTrade.parties.map((party, idx) => {
          const isIntermediate = idx === 1;
          const portCode =
            idx === 0
              ? activeCrossTrade.crossTrade!.originPort
              : idx === 1
              ? activeCrossTrade.crossTrade!.intermediatePort
              : activeCrossTrade.crossTrade!.finalPort;
          const portName =
            idx === 0
              ? activeCrossTrade.crossTrade!.originPortName
              : idx === 1
              ? activeCrossTrade.crossTrade!.intermediatePortName
              : activeCrossTrade.crossTrade!.finalPortName;

          return (
            <div
              key={party.label}
              className={[
                'relative rounded-[14px] p-4 border transition-colors',
                isIntermediate
                  ? 'bg-[#111315] text-white border-white/10'
                  : 'bg-[#F6F7F9] dark:bg-[#121519] text-[#111315] dark:text-white border-[#E5E7EB] dark:border-white/[0.07]',
              ].join(' ')}
            >
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <span
                  className={[
                    'text-[10.5px] font-semibold uppercase tracking-[0.07em]',
                    isIntermediate ? 'text-[#F09B7F]' : 'text-[#6B7280] dark:text-zinc-400',
                  ].join(' ')}
                >
                  {party.label}
                </span>
                {maskParties && !isIntermediate ? (
                  <Lock className="w-3.5 h-3.5 opacity-60" />
                ) : (
                  <span
                    className={[
                      'text-[11px] font-semibold tabular-nums',
                      isIntermediate ? 'text-[#38BDF8]' : 'text-[#0284C7] dark:text-[#38BDF8]',
                    ].join(' ')}
                  >
                    {portCode}
                  </span>
                )}
              </div>

              <div className="text-[13.5px] font-semibold leading-snug">
                {maskParties && !isIntermediate ? party.maskedName : party.companyName}
              </div>
              <div
                className={[
                  'text-[12px] mt-1',
                  isIntermediate ? 'text-zinc-400' : 'text-[#6B7280] dark:text-zinc-400',
                ].join(' ')}
              >
                {portName} · {party.country}
              </div>

              {idx < 2 && (
                <div className="hidden md:flex items-center justify-center absolute -right-2.5 top-1/2 -translate-y-1/2 z-10 w-5 h-5 rounded-full bg-[#C45D3E] text-white shadow">
                  <ArrowRight className="w-3 h-3" />
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Blind B/L Instruction Strip */}
      <div className="mt-3.5 flex items-start gap-2.5 rounded-[11px] px-3.5 py-2.5 bg-amber-50/80 dark:bg-amber-500/10 border border-amber-200/80 dark:border-amber-500/25 text-[12px] text-amber-900 dark:text-amber-200">
        <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
        <span>{activeCrossTrade.crossTrade.blindBlInstructions}</span>
      </div>
    </section>
  ) : null;

  const blChecklistSection = (
    <section className={`${cardSurface} p-5 sorrel-sb-card`}>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h2 className="text-[15px] font-semibold text-[#111315] dark:text-white flex items-center gap-2">
            <FileText className="w-4 h-4 text-[#C45D3E]" />
            B/L &amp; Document Tasks
          </h2>
          <p className="text-[12px] text-[#6B7280] dark:text-zinc-400 mt-0.5 tabular-nums">
            {openTasksCount} open · {completedTasksCount} completed (updates Overview KPI live)
          </p>
        </div>

        <div className="inline-flex items-center gap-1 p-1 rounded-[10px] bg-black/[0.04] dark:bg-white/[0.05]">
          {(['ALL', 'OPEN', 'DONE'] as const).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setTaskFilter(key)}
              className={[
                'h-7 px-2.5 rounded-[7px] text-[11.5px] font-medium transition-colors',
                taskFilter === key
                  ? 'bg-[#111315] text-white dark:bg-white dark:text-[#111315]'
                  : 'text-[#6B7280] dark:text-zinc-400 hover:text-[#111315] dark:hover:text-white',
              ].join(' ')}
            >
              {key === 'ALL' ? 'All' : key === 'OPEN' ? 'Open' : 'Done'}
            </button>
          ))}
        </div>
      </div>

      <div className="divide-y divide-[#E5E7EB] dark:divide-white/[0.07]">
        {filteredTasks.length === 0 ? (
          <p className="py-6 text-center text-[12.5px] text-[#6B7280] dark:text-zinc-400">
            No document tasks match this filter.
          </p>
        ) : (
          filteredTasks.map((task) => (
            <button
              key={task.id}
              type="button"
              onClick={() => onToggleBlTask(task.id)}
              className="w-full py-3 flex items-start sm:items-center gap-3 text-left group hover:bg-black/[0.015] dark:hover:bg-white/[0.025] -mx-2 px-2 rounded-lg transition-colors"
            >
              <span
                className={[
                  'mt-0.5 sm:mt-0 w-5 h-5 rounded-[6px] border flex items-center justify-center shrink-0 transition-all duration-200',
                  task.completed
                    ? 'bg-[#111315] border-[#111315] text-white dark:bg-[#0EA5E9] dark:border-[#0EA5E9]'
                    : 'border-[#D1D5DB] dark:border-white/20 bg-white dark:bg-transparent group-hover:border-[#C45D3E]',
                ].join(' ')}
              >
                {task.completed && <Check className="w-3.5 h-3.5 stroke-[2.5]" />}
              </span>
              <div className="min-w-0 flex-1">
                <div
                  className={[
                    'text-[13px] font-medium leading-snug transition-colors',
                    task.completed
                      ? 'line-through text-[#9CA3AF] dark:text-zinc-500'
                      : 'text-[#111315] dark:text-white',
                  ].join(' ')}
                >
                  {task.title}
                </div>
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11.5px] text-[#6B7280] dark:text-zinc-400 mt-0.5 tabular-nums">
                  <span className="font-medium text-[#374151] dark:text-zinc-300">{task.bookingNo}</span>
                  <span>·</span>
                  <span>{task.owner}</span>
                  <span>·</span>
                  <span>Due {task.dueAt}</span>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span
                  className={[
                    'text-[10.5px] font-semibold uppercase tracking-[0.04em] px-2 py-0.5 rounded-md border',
                    task.priority === 'HIGH' && !task.completed
                      ? 'bg-[#C45D3E]/10 text-[#C45D3E] border-[#C45D3E]/25'
                      : 'bg-[#F3F4F6] dark:bg-white/[0.06] text-[#6B7280] dark:text-zinc-400 border-transparent',
                  ].join(' ')}
                >
                  {task.category.replace('_', ' ')}
                </span>
              </div>
            </button>
          ))
        )}
      </div>
    </section>
  );

  const containerAllocationSection = (
    <section className={`${cardSurface} p-5 sorrel-sb-card`}>
      <div className="flex flex-wrap items-end justify-between gap-2 mb-3.5">
        <div>
          <h2 className="text-[15px] font-semibold text-[#111315] dark:text-white">
            Container Allocation
          </h2>
          <p className="text-[12px] text-[#6B7280] dark:text-zinc-400 mt-0.5">
            Segmented sky-blue equipment mix across visible bookings
          </p>
        </div>
        <span className="text-[20px] font-semibold text-[#111315] dark:text-white tabular-nums">
          {allocationSegments.totalTeu}{' '}
          <span className="text-[12px] font-medium text-[#6B7280] dark:text-zinc-400">TEU</span>
        </span>
      </div>

      {/* Segmented Sky-Blue Bar */}
      <div className="h-4 w-full rounded-full bg-[#EEF2F6] dark:bg-white/[0.07] overflow-hidden flex gap-0.5 p-0.5">
        {allocationSegments.list.map((seg) => {
          const pct = allocationSegments.totalTeu > 0 ? (seg.teu / allocationSegments.totalTeu) * 100 : 0;
          return (
            <div
              key={seg.type}
              className="h-full first:rounded-l-full last:rounded-r-full transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
              style={{ width: `${pct}%`, backgroundColor: seg.color }}
              title={`${seg.type}: ${seg.count} units (${seg.teu} TEU)`}
            />
          );
        })}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4">
        {allocationSegments.list.map((seg) => (
          <div
            key={seg.type}
            className="rounded-[11px] border border-[#E5E7EB] dark:border-white/[0.07] bg-[#F9FAFB] dark:bg-[#121519] p-3"
          >
            <div className="flex items-center gap-2 text-[11.5px] font-medium text-[#6B7280] dark:text-zinc-400">
              <span className="w-2.5 h-2.5 rounded-[3px]" style={{ backgroundColor: seg.color }} />
              {seg.type}
            </div>
            <div className="mt-1.5 flex items-baseline justify-between tabular-nums">
              <span className="text-[18px] font-semibold text-[#111315] dark:text-white">
                {seg.teu}
                <span className="text-[11px] font-normal text-[#6B7280] dark:text-zinc-400 ml-1">
                  TEU
                </span>
              </span>
              <span className="text-[11px] text-[#6B7280] dark:text-zinc-400">{seg.count} units</span>
            </div>
          </div>
        ))}
      </div>
    </section>
  );

  const shipmentTableSection = (
    <section className={`${cardSurface} overflow-hidden sorrel-sb-card`}>
      <div className="px-5 py-4 border-b border-[#E5E7EB] dark:border-white/[0.07] flex items-center justify-between">
        <div>
          <h2 className="text-[15px] font-semibold text-[#111315] dark:text-white flex items-center gap-2">
            <Ship className="w-4 h-4 text-[#0EA5E9]" />
            Active Shipments
          </h2>
          <p className="text-[12px] text-[#6B7280] dark:text-zinc-400 mt-0.5 tabular-nums">
            {shipments.length} records in active view
          </p>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse min-w-[780px]">
          <thead>
            <tr className="border-b border-[#E5E7EB] dark:border-white/[0.07] text-[11px] uppercase tracking-[0.06em] text-[#6B7280] dark:text-zinc-400 bg-[#F9FAFB] dark:bg-[#14171B]">
              <th className="py-2.5 px-5 font-semibold">Booking / B/L</th>
              <th className="py-2.5 px-4 font-semibold">Vessel &amp; Lane</th>
              <th className="py-2.5 px-4 font-semibold">Commodity</th>
              <th className="py-2.5 px-4 font-semibold">Equipment</th>
              <th className="py-2.5 px-4 font-semibold">ETD</th>
              <th className="py-2.5 px-4 font-semibold">Status</th>
              <th className="py-2.5 px-5 font-semibold text-right">Readiness</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E5E7EB] dark:divide-white/[0.06] text-[12.5px]">
            {shipments.map((s) => {
              const st = STATUS_STYLE[s.status];
              return (
                <tr key={s.id} className="hover:bg-black/[0.018] dark:hover:bg-white/[0.03] transition-colors">
                  <td className="py-3 px-5">
                    <div className="font-semibold text-[#111315] dark:text-white tabular-nums">
                      {s.bookingNo}
                    </div>
                    <div className="text-[11px] text-[#6B7280] dark:text-zinc-400 tabular-nums mt-0.5">
                      {s.blNo}
                    </div>
                  </td>
                  <td className="py-3 px-4">
                    <div className="font-medium text-[#111315] dark:text-white">
                      {s.vessel} <span className="text-[#6B7280] dark:text-zinc-400 text-[11px]">{s.voyage}</span>
                    </div>
                    <div className="text-[11px] text-[#6B7280] dark:text-zinc-400 mt-0.5 tabular-nums">
                      {s.pol} → {s.pod} · {s.carrier}
                    </div>
                  </td>
                  <td className="py-3 px-4 max-w-[200px]">
                    <div className="truncate text-[#374151] dark:text-zinc-200">{s.commodity}</div>
                    <div className="text-[11px] text-[#6B7280] dark:text-zinc-400 mt-0.5">
                      {s.incoterms} · {s.assignedPic}
                    </div>
                  </td>
                  <td className="py-3 px-4 tabular-nums">
                    <div className="font-semibold text-[#111315] dark:text-white">{s.teu} TEU</div>
                    <div className="text-[11px] text-[#6B7280] dark:text-zinc-400">{s.containerSummary}</div>
                  </td>
                  <td className="py-3 px-4 tabular-nums font-medium text-[#111315] dark:text-white whitespace-nowrap">
                    {s.etd}
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    <span className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-medium ${st.className}`}>
                      {st.label}
                    </span>
                  </td>
                  <td className="py-3 px-5 text-right tabular-nums">
                    <div className="inline-flex items-center gap-2">
                      <div className="w-14 h-1.5 rounded-full bg-[#EEF0F4] dark:bg-white/[0.08] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#0EA5E9]"
                          style={{ width: `${s.readinessPct}%` }}
                        />
                      </div>
                      <span className="font-semibold text-[#111315] dark:text-white w-8 text-right">
                        {s.readinessPct}%
                      </span>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );

  return (
    <div ref={rootRef} className="space-y-5">
      <div className="sorrel-sb-card">
        <h1 className="text-[22px] sm:text-[24px] font-semibold tracking-tight text-[#111315] dark:text-white">
          {mode === 'bl_trade' ? 'B/L & Cross-Trade Desk' : 'Shipments & Container Allocation'}
        </h1>
        <p className="text-[13px] text-[#6B7280] dark:text-zinc-400 mt-1">
          {mode === 'bl_trade'
            ? 'Manage masked 3-party Indonesia → Mozambique switch sets and live B/L document checklists.'
            : 'Track vessel bookings, container mix, and live B/L readiness across active queues.'}
        </p>
      </div>

      {mode === 'bl_trade' ? (
        <>
          {crossTradeSection}
          {blChecklistSection}
          {containerAllocationSection}
          {shipmentTableSection}
        </>
      ) : (
        <>
          {containerAllocationSection}
          {shipmentTableSection}
          {crossTradeSection}
          {blChecklistSection}
        </>
      )}
    </div>
  );
};
