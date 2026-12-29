import React, { useEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import { AnimatePresence, motion } from 'framer-motion';
import { CalendarDays, Clock, MapPin, Ship, X } from 'lucide-react';
import type { ScheduleEvent, Shipment } from '../../types/freight';

interface SchedulesViewProps {
  schedules: ScheduleEvent[];
  shipments: Shipment[];
}

const CALENDAR_DAYS = [
  { date: '2026-12-23', day: 'Wed', label: 'Dec 23' },
  { date: '2026-12-24', day: 'Thu', label: 'Dec 24' },
  { date: '2026-12-25', day: 'Fri', label: 'Dec 25' },
  { date: '2026-12-26', day: 'Sat', label: 'Dec 26' },
  { date: '2026-12-27', day: 'Sun', label: 'Dec 27' },
  { date: '2026-12-28', day: 'Mon', label: 'Dec 28' },
  { date: '2026-12-29', day: 'Tue', label: 'Dec 29' },
  { date: '2026-12-30', day: 'Wed', label: 'Dec 30' },
  { date: '2026-12-31', day: 'Thu', label: 'Dec 31' },
  { date: '2027-01-01', day: 'Fri', label: 'Jan 01' },
  { date: '2027-01-02', day: 'Sat', label: 'Jan 02' },
  { date: '2027-01-03', day: 'Sun', label: 'Jan 03' },
];

const EVENT_TONE: Record<ScheduleEvent['type'], { label: string; dot: string; card: string }> = {
  SAILING: {
    label: 'Sailing (ETD)',
    dot: 'bg-[#0EA5E9]',
    card: 'border-sky-200 bg-sky-50/80 text-sky-900 dark:border-sky-500/30 dark:bg-sky-500/12 dark:text-sky-200',
  },
  SI_CUTOFF: {
    label: 'SI Cutoff',
    dot: 'bg-indigo-500',
    card: 'border-indigo-200 bg-indigo-50/80 text-indigo-900 dark:border-indigo-500/30 dark:bg-indigo-500/12 dark:text-indigo-200',
  },
  VGM_CUTOFF: {
    label: 'VGM Cutoff',
    dot: 'bg-amber-500',
    card: 'border-amber-200 bg-amber-50/80 text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/12 dark:text-amber-200',
  },
  CY_CUTOFF: {
    label: 'CY Cutoff',
    dot: 'bg-emerald-500',
    card: 'border-emerald-200 bg-emerald-50/80 text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-500/12 dark:text-emerald-200',
  },
  SWITCH_BL_DEADLINE: {
    label: 'Switch B/L Lock',
    dot: 'bg-[#C45D3E]',
    card: 'border-[#C45D3E]/30 bg-[#C45D3E]/10 text-[#7A321C] dark:border-[#C45D3E]/40 dark:bg-[#C45D3E]/20 dark:text-[#F6B49E]',
  },
};

export const SchedulesView: React.FC<SchedulesViewProps> = ({ schedules, shipments }) => {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [selectedEvent, setSelectedEvent] = useState<ScheduleEvent | null>(null);
  const [typeFilter, setTypeFilter] = useState<ScheduleEvent['type'] | 'ALL'>('ALL');

  const filteredEvents = useMemo(() => {
    if (typeFilter === 'ALL') return schedules;
    return schedules.filter((e) => e.type === typeFilter);
  }, [schedules, typeFilter]);

  const eventsByDate = useMemo(() => {
    const map = new Map<string, ScheduleEvent[]>();
    filteredEvents.forEach((ev) => {
      const list = map.get(ev.date) ?? [];
      list.push(ev);
      map.set(ev.date, list);
    });
    return map;
  }, [filteredEvents]);

  const linkedShipment = useMemo(() => {
    if (!selectedEvent) return null;
    return shipments.find((s) => s.id === selectedEvent.shipmentId) ?? null;
  }, [selectedEvent, shipments]);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const ctx = gsap.context(() => {
      gsap.from('.sorrel-sc-cell', {
        y: 10,
        opacity: 0,
        duration: 0.34,
        ease: 'power2.out',
        stagger: 0.025,
        clearProps: 'transform',
      });
    }, rootRef);
    return () => ctx.revert();
  }, [typeFilter]);

  return (
    <div ref={rootRef} className="space-y-5 relative">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] sm:text-[24px] font-semibold tracking-tight text-[#111315] dark:text-white">
            Sailing &amp; Cutoff Schedules
          </h1>
          <p className="text-[13px] text-[#6B7280] dark:text-zinc-400 mt-1">
            Click any sailing, SI cutoff, or switch B/L deadline to inspect vessel details.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(['ALL', 'SAILING', 'SI_CUTOFF', 'SWITCH_BL_DEADLINE', 'CY_CUTOFF', 'VGM_CUTOFF'] as const).map(
            (key) => (
              <button
                key={key}
                type="button"
                onClick={() => setTypeFilter(key)}
                className={[
                  'h-7 px-2.5 rounded-lg border text-[11.5px] font-medium transition-colors whitespace-nowrap',
                  typeFilter === key
                    ? 'bg-[#111315] text-white border-[#111315] dark:bg-white dark:text-[#111315]'
                    : 'bg-white dark:bg-[#1A1D22] border-[#E5E7EB] dark:border-white/[0.08] text-[#4B5563] dark:text-zinc-400 hover:text-[#111315] dark:hover:text-white',
                ].join(' ')}
              >
                {key === 'ALL' ? 'All Events' : EVENT_TONE[key].label}
              </button>
            )
          )}
        </div>
      </div>

      {/* 12-Day Rolling Calendar Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {CALENDAR_DAYS.map((slot) => {
          const dayEvents = eventsByDate.get(slot.date) ?? [];
          const isToday = slot.date === '2026-12-23';
          return (
            <div
              key={slot.date}
              className={[
                'sorrel-sc-cell rounded-[15px] border p-3.5 min-h-[148px] flex flex-col transition-colors',
                isToday
                  ? 'bg-white dark:bg-[#1A1D22] border-[#C45D3E]/50 ring-1 ring-[#C45D3E]/20'
                  : 'bg-white dark:bg-[#1A1D22] border-[#E5E7EB] dark:border-white/[0.08]',
              ].join(' ')}
            >
              <div className="flex items-center justify-between mb-2.5 pb-2 border-b border-[#E5E7EB]/80 dark:border-white/[0.06]">
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6B7280] dark:text-zinc-400">
                    {slot.day}
                  </span>
                  <span className="text-[13px] font-semibold text-[#111315] dark:text-white tabular-nums">
                    {slot.label}
                  </span>
                </div>
                {isToday && (
                  <span className="text-[10px] font-semibold uppercase tracking-[0.05em] px-1.5 py-0.5 rounded bg-[#C45D3E] text-white">
                    Today
                  </span>
                )}
              </div>

              <div className="space-y-2 flex-1">
                {dayEvents.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-[11.5px] text-[#9CA3AF] dark:text-zinc-600 py-4">
                    No cutoffs
                  </div>
                ) : (
                  dayEvents.map((ev) => {
                    const tone = EVENT_TONE[ev.type];
                    return (
                      <button
                        key={ev.id}
                        type="button"
                        onClick={() => setSelectedEvent(ev)}
                        className={`w-full text-left p-2.5 rounded-[10px] border transition-transform hover:-translate-y-0.5 ${tone.card}`}
                      >
                        <div className="flex items-center justify-between gap-2 text-[10.5px] font-semibold tabular-nums opacity-85">
                          <span className="inline-flex items-center gap-1.5">
                            <span className={`w-1.5 h-1.5 rounded-full ${tone.dot}`} />
                            {ev.time} ICT
                          </span>
                          <span>{ev.port}</span>
                        </div>
                        <div className="text-[12.5px] font-semibold mt-1 leading-snug">
                          {ev.title}
                        </div>
                        <div className="text-[11px] opacity-75 mt-0.5 tabular-nums">
                          {ev.bookingNo} · {ev.carrier}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Click-to-Inspect Slide-Over Drawer */}
      <AnimatePresence>
        {selectedEvent && (
          <div className="fixed inset-0 z-50 flex justify-end">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setSelectedEvent(null)}
              className="fixed inset-0 bg-black/45 backdrop-blur-[2px]"
            />
            <motion.aside
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              className="relative z-10 w-full max-w-md h-full bg-white dark:bg-[#16191D] border-l border-[#E5E7EB] dark:border-white/10 shadow-2xl flex flex-col"
            >
              <div className="px-5 py-4 border-b border-[#E5E7EB] dark:border-white/[0.08] flex items-center justify-between">
                <div>
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#C45D3E]">
                    <span className={`w-2 h-2 rounded-full ${EVENT_TONE[selectedEvent.type].dot}`} />
                    {EVENT_TONE[selectedEvent.type].label}
                  </span>
                  <h2 className="text-[17px] font-semibold text-[#111315] dark:text-white mt-0.5">
                    {selectedEvent.title}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedEvent(null)}
                  aria-label="Close drawer"
                  className="p-1.5 rounded-lg text-[#6B7280] hover:bg-black/[0.05] dark:hover:bg-white/[0.08]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-5 flex-1 overflow-y-auto">
                <div className="grid grid-cols-2 gap-3 text-[12.5px]">
                  <div className="p-3 rounded-[12px] bg-[#F6F7F9] dark:bg-[#111315] border border-[#E5E7EB] dark:border-white/[0.07]">
                    <div className="flex items-center gap-1.5 text-[#6B7280] dark:text-zinc-400 text-[11px]">
                      <CalendarDays className="w-3.5 h-3.5" /> Date
                    </div>
                    <div className="font-semibold text-[#111315] dark:text-white mt-1 tabular-nums">
                      {selectedEvent.date}
                    </div>
                  </div>
                  <div className="p-3 rounded-[12px] bg-[#F6F7F9] dark:bg-[#111315] border border-[#E5E7EB] dark:border-white/[0.07]">
                    <div className="flex items-center gap-1.5 text-[#6B7280] dark:text-zinc-400 text-[11px]">
                      <Clock className="w-3.5 h-3.5" /> Cutoff / ETD
                    </div>
                    <div className="font-semibold text-[#111315] dark:text-white mt-1 tabular-nums">
                      {selectedEvent.time} ICT
                    </div>
                  </div>
                  <div className="p-3 rounded-[12px] bg-[#F6F7F9] dark:bg-[#111315] border border-[#E5E7EB] dark:border-white/[0.07]">
                    <div className="flex items-center gap-1.5 text-[#6B7280] dark:text-zinc-400 text-[11px]">
                      <Ship className="w-3.5 h-3.5" /> Vessel
                    </div>
                    <div className="font-semibold text-[#111315] dark:text-white mt-1">
                      {selectedEvent.vessel}
                    </div>
                  </div>
                  <div className="p-3 rounded-[12px] bg-[#F6F7F9] dark:bg-[#111315] border border-[#E5E7EB] dark:border-white/[0.07]">
                    <div className="flex items-center gap-1.5 text-[#6B7280] dark:text-zinc-400 text-[11px]">
                      <MapPin className="w-3.5 h-3.5" /> Port
                    </div>
                    <div className="font-semibold text-[#111315] dark:text-white mt-1 tabular-nums">
                      {selectedEvent.port} · {selectedEvent.carrier}
                    </div>
                  </div>
                </div>

                <div className="rounded-[13px] bg-[#111315] text-white p-4 border border-white/10">
                  <div className="text-[11px] uppercase tracking-[0.07em] text-zinc-400 font-semibold mb-1.5">
                    Operational Instruction
                  </div>
                  <p className="text-[13px] leading-relaxed text-zinc-200">{selectedEvent.detail}</p>
                </div>

                {linkedShipment && (
                  <div className="rounded-[13px] border border-[#E5E7EB] dark:border-white/[0.08] p-4 space-y-2 text-[12.5px]">
                    <div className="text-[11px] uppercase tracking-[0.07em] text-[#6B7280] dark:text-zinc-400 font-semibold">
                      Linked Booking
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-[#111315] dark:text-white tabular-nums">
                        {linkedShipment.bookingNo}
                      </span>
                      <span className="text-[#0EA5E9] font-semibold tabular-nums">
                        {linkedShipment.teu} TEU
                      </span>
                    </div>
                    <div className="text-[#374151] dark:text-zinc-300">{linkedShipment.commodity}</div>
                    <div className="text-[#6B7280] dark:text-zinc-400 text-[12px] tabular-nums">
                      {linkedShipment.polName} → {linkedShipment.podName}
                    </div>
                    <div className="text-[#6B7280] dark:text-zinc-400 text-[12px]">
                      PIC: {linkedShipment.assignedPic} · {linkedShipment.containerSummary}
                    </div>
                  </div>
                )}
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};
