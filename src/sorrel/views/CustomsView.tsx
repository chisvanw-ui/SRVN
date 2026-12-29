import React, { useEffect, useMemo, useRef } from 'react';
import gsap from 'gsap';
import { ShieldCheck, AlertCircle, Clock, FileCheck } from 'lucide-react';
import type { CustomsClearanceItem, Shipment } from '../../types/freight';

interface CustomsViewProps {
  shipments: Shipment[];
  customsItems: CustomsClearanceItem[];
  onUpdateCustomsStatus: (
    itemId: string,
    status: CustomsClearanceItem['status']
  ) => void;
}

const LANE_BADGE: Record<CustomsClearanceItem['channel'], string> = {
  GREEN: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30',
  YELLOW: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30',
  RED: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30',
};

const STAGE_LABEL: Record<Shipment['customsStage'], string> = {
  DOC_PREP: 'Doc Prep',
  ECUS_FILED: 'ECUS Filed',
  GREEN_LANE: 'Green Lane',
  YELLOW_LANE: 'Yellow Lane',
  RED_LANE: 'Red Lane Hold',
  CLEARED: 'Cleared',
};

export const CustomsView: React.FC<CustomsViewProps> = ({
  shipments,
  customsItems,
  onUpdateCustomsStatus,
}) => {
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const ctx = gsap.context(() => {
      gsap.from('.sorrel-cu-card', {
        y: 12,
        opacity: 0,
        duration: 0.36,
        ease: 'power2.out',
        stagger: 0.045,
        clearProps: 'transform',
      });
    }, rootRef);
    return () => ctx.revert();
  }, []);

  const summary = useMemo(() => {
    const approved = customsItems.filter((c) => c.status === 'APPROVED').length;
    const actionReq = customsItems.filter((c) => c.status === 'ACTION_REQUIRED').length;
    const pending = customsItems.filter(
      (c) => c.status === 'PENDING' || c.status === 'SUBMITTED'
    ).length;
    return { approved, actionReq, pending };
  }, [customsItems]);

  const cardSurface =
    'bg-white dark:bg-[#1A1D22] border border-[#E5E7EB] dark:border-white/[0.08] rounded-[16px] shadow-[0_1px_2px_rgba(17,19,21,0.03)]';

  return (
    <div ref={rootRef} className="space-y-5">
      <div className="sorrel-cu-card">
        <h1 className="text-[22px] sm:text-[24px] font-semibold tracking-tight text-[#111315] dark:text-white">
          Customs Clearance
        </h1>
        <p className="text-[13px] text-[#6B7280] dark:text-zinc-400 mt-1">
          ECUS5 export declarations, lane statuses, and clearance dossier synced with active bookings.
        </p>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className={`${cardSurface} p-4 sorrel-cu-card flex items-center justify-between`}>
          <div>
            <div className="text-[12px] text-[#6B7280] dark:text-zinc-400">Approved</div>
            <div className="text-[26px] font-semibold text-[#111315] dark:text-white tabular-nums mt-1">
              {summary.approved}
            </div>
          </div>
          <span className="w-10 h-10 rounded-[12px] bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
            <ShieldCheck className="w-5 h-5" />
          </span>
        </div>

        <div className={`${cardSurface} p-4 sorrel-cu-card flex items-center justify-between`}>
          <div>
            <div className="text-[12px] text-[#6B7280] dark:text-zinc-400">In Review</div>
            <div className="text-[26px] font-semibold text-[#111315] dark:text-white tabular-nums mt-1">
              {summary.pending}
            </div>
          </div>
          <span className="w-10 h-10 rounded-[12px] bg-sky-50 dark:bg-sky-500/15 text-sky-600 dark:text-sky-400 flex items-center justify-center">
            <Clock className="w-5 h-5" />
          </span>
        </div>

        <div className={`${cardSurface} p-4 sorrel-cu-card flex items-center justify-between`}>
          <div>
            <div className="text-[12px] text-[#6B7280] dark:text-zinc-400">Action Required</div>
            <div className="text-[26px] font-semibold text-[#111315] dark:text-white tabular-nums mt-1">
              {summary.actionReq}
            </div>
          </div>
          <span className="w-10 h-10 rounded-[12px] bg-rose-50 dark:bg-rose-500/15 text-rose-600 dark:text-rose-400 flex items-center justify-center">
            <AlertCircle className="w-5 h-5" />
          </span>
        </div>
      </div>

      {/* Clearance Checklist */}
      <section className={`${cardSurface} overflow-hidden sorrel-cu-card`}>
        <div className="px-5 py-4 border-b border-[#E5E7EB] dark:border-white/[0.07] flex items-center justify-between">
          <h2 className="text-[15px] font-semibold text-[#111315] dark:text-white flex items-center gap-2">
            <FileCheck className="w-4 h-4 text-[#0EA5E9]" />
            Clearance Dossier Checklist
          </h2>
          <span className="text-[12px] text-[#6B7280] dark:text-zinc-400 tabular-nums">
            {customsItems.length} documents
          </span>
        </div>

        <div className="divide-y divide-[#E5E7EB] dark:divide-white/[0.06]">
          {customsItems.map((item) => (
            <div
              key={item.id}
              className="px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-3 hover:bg-black/[0.015] dark:hover:bg-white/[0.025] transition-colors"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13.5px] font-medium text-[#111315] dark:text-white">
                    {item.documentName}
                  </span>
                  <span className={`px-2 py-0.5 rounded-md border text-[10.5px] font-semibold ${LANE_BADGE[item.channel]}`}>
                    {item.channel}
                  </span>
                </div>
                <div className="text-[11.5px] text-[#6B7280] dark:text-zinc-400 mt-1 tabular-nums">
                  <strong className="font-medium text-[#374151] dark:text-zinc-300">{item.bookingNo}</strong>
                  {' · Updated '}
                  {item.updatedAt}
                </div>
                {item.officerNote && (
                  <p className="text-[12px] text-amber-700 dark:text-amber-300 mt-1">
                    Note: {item.officerNote}
                  </p>
                )}
              </div>

              <div className="shrink-0">
                <select
                  aria-label={`Status for ${item.documentName}`}
                  value={item.status}
                  onChange={(e) =>
                    onUpdateCustomsStatus(
                      item.id,
                      e.target.value as CustomsClearanceItem['status']
                    )
                  }
                  className={[
                    'h-8 px-2.5 rounded-lg border text-[12px] font-medium transition-colors cursor-pointer',
                    item.status === 'APPROVED'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-500/15 dark:border-emerald-500/30 dark:text-emerald-300'
                      : item.status === 'ACTION_REQUIRED'
                      ? 'bg-rose-50 border-rose-200 text-rose-800 dark:bg-rose-500/15 dark:border-rose-500/30 dark:text-rose-300'
                      : 'bg-[#F9FAFB] border-[#E5E7EB] text-[#111315] dark:bg-[#111315] dark:border-white/10 dark:text-zinc-200',
                  ].join(' ')}
                >
                  <option value="PENDING">Pending</option>
                  <option value="SUBMITTED">Submitted</option>
                  <option value="ACTION_REQUIRED">Action Required</option>
                  <option value="APPROVED">Approved</option>
                </select>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Synced Shipment Declaration Cards */}
      <section className="sorrel-cu-card">
        <h2 className="text-[14px] font-semibold text-[#111315] dark:text-white mb-3">
          Declarations by Booking
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {shipments.map((s) => {
            const tone =
              s.customsStage === 'CLEARED' || s.customsStage === 'GREEN_LANE'
                ? 'border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-500/12'
                : s.customsStage === 'RED_LANE'
                ? 'border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-500/12'
                : 'border-amber-200 dark:border-amber-500/30 text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-500/12';

            return (
              <div key={s.id} className={`${cardSurface} p-4`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[13px] text-[#111315] dark:text-white tabular-nums">
                    {s.bookingNo}
                  </span>
                  <span className={`px-2 py-0.5 rounded-md border text-[10.5px] font-semibold ${tone}`}>
                    {STAGE_LABEL[s.customsStage]}
                  </span>
                </div>
                <div className="text-[11.5px] text-[#6B7280] dark:text-zinc-400 mt-1.5 tabular-nums">
                  Ref: {s.customsRefNo}
                </div>
                <div className="text-[12px] text-[#374151] dark:text-zinc-300 mt-1 truncate">
                  {s.pol} → {s.pod} · {s.commodity}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
