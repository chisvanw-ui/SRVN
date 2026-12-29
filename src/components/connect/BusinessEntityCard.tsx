import React from 'react';
import { ArrowUpRight, Lock } from 'lucide-react';
import { useOs } from '../../store/OsContext';
import { buildBusinessCardSnapshot } from '../../domain/connectEngine';
import type { ChatLinkedRef, ModuleId } from '../../domain/types';

interface BusinessEntityCardProps {
  linkedRef: ChatLinkedRef;
  compact?: boolean;
  onNavigateModule?: (module: ModuleId) => void;
}

export const BusinessEntityCard: React.FC<BusinessEntityCardProps> = ({
  linkedRef,
  compact = false,
  onNavigateModule,
}) => {
  const { state, currentUser, lang, setActiveModule } = useOs();
  const snap = buildBusinessCardSnapshot(linkedRef, state, currentUser, lang);

  const handleOpen = () => {
    if (snap.restricted) return;
    if (onNavigateModule) onNavigateModule(snap.module);
    else setActiveModule(snap.module);
  };

  if (snap.restricted) {
    return (
      <div className="mt-1.5 rounded-lg border border-rose-200/80 dark:border-rose-900/60 bg-rose-50/40 dark:bg-rose-950/20 px-2.5 py-1.5 text-[11px] flex items-center gap-2 text-rose-700 dark:text-rose-300">
        <Lock className="w-3.5 h-3.5 shrink-0" />
        <span className="font-mono font-semibold">{snap.code}</span>
        <span>·</span>
        <span className="truncate">{snap.title}</span>
      </div>
    );
  }

  if (compact) {
    return (
      <button
        type="button"
        onClick={handleOpen}
        className="mt-1.5 w-full text-left flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-slate-100/80 dark:bg-slate-800/70 hover:bg-blue-50/80 dark:hover:bg-blue-950/35 text-[11px] transition cursor-pointer"
      >
        <span className="truncate font-mono text-slate-800 dark:text-slate-200">
          <span className="font-semibold text-blue-700 dark:text-blue-400">{snap.code}</span>
          <span className="text-slate-400 mx-1">·</span>
          <span>{snap.customerName}</span>
          <span className="text-slate-400 mx-1">·</span>
          <span className="text-slate-500 dark:text-slate-400">{snap.status}</span>
        </span>
        <ArrowUpRight className="w-3 h-3 text-blue-600 dark:text-blue-400 shrink-0" />
      </button>
    );
  }

  return (
    <div className="mt-2 rounded-xl border border-slate-200/85 dark:border-slate-800 bg-white/70 dark:bg-slate-900/60 px-3.5 py-2.5 text-xs space-y-1.5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-mono font-bold text-slate-900 dark:text-white shrink-0">{snap.code}</span>
          <span className="text-slate-300 dark:text-slate-700">·</span>
          <span className="font-medium text-slate-700 dark:text-slate-200 truncate">{snap.customerName}</span>
          <span className="text-slate-300 dark:text-slate-700 hidden sm:inline">·</span>
          <span className="text-[11px] font-semibold text-blue-700 dark:text-blue-400 shrink-0">{snap.status}</span>
        </div>

        <button
          type="button"
          onClick={handleOpen}
          className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline shrink-0 cursor-pointer whitespace-nowrap"
        >
          <span>{lang === 'vi' ? 'Mở' : 'Open'}</span>
          <ArrowUpRight className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
        <span className="truncate">{snap.title}</span>
        <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300 shrink-0">
          {snap.metricSummary} · {snap.progressPct}%
        </span>
      </div>

      <div className="h-1 w-full rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
        <div
          className="h-full bg-blue-600 dark:bg-blue-500 transition-all duration-300"
          style={{ width: `${Math.min(100, Math.max(0, snap.progressPct))}%` }}
        />
      </div>
    </div>
  );
};
