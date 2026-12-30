import { authenticatedFetch } from '../../lib/apiClient';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Anchor,
  ArrowLeftRight,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Database,
  ExternalLink,
  FileText,
  Globe,
  LayoutGrid,
  List,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  Search,
  Ship,
  Sparkles,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { useOs } from '../../store/OsContext';
import { normalizePortCode } from '../../domain/portNormalizer';
import { matchesCarrierName, type StructuredScheduleItem } from '../../domain/sailingScheduleReference';
import {
  CARRIER_PORTAL_LINKS,
  loadLocalSchedules,
  saveLocalSchedules,
  type LocalScheduleEntry,
} from '../../domain/localScheduleBank';
import { SmartPortPicker } from '../quotations/SmartPortPicker';
import { LocalScheduleBankModal } from './LocalScheduleBankModal';
import { GlassCard, PrimaryButton, SecondaryButton, StatusText } from '../ui/GlassPrimitives';
import {
  deleteCloudSailingSchedule,
  subscribeSailingSchedules,
  upsertSailingSchedules,
} from '../../lib/workspaceCloudSync';

interface SailingSchedulePanelProps {
  initialPol?: string;
  initialPod?: string;
  initialCarrier?: string;
  compact?: boolean;
  onSelectRateToCompare?: (laneLabel: string) => void;
}

interface ScheduleSearchSource {
  url: string;
  title: string;
}

interface ScheduleSearchResponse {
  ok: boolean;
  pol?: { code: string; label: string; countryCode: string; matched: boolean };
  pod?: { code: string; label: string; countryCode: string; matched: boolean };
  carrier?: string;
  serviceType?: string;
  sourceMode?: 'LIVE_SEARCH' | 'CACHE' | 'CARRIER_REF';
  fastMode?: boolean;
  inCooldown?: boolean;
  quotaCooldownUntil?: number;
  fallbackReason?: string;
  modelUsed?: string;
  schedules?: StructuredScheduleItem[];
  summaryText?: string;
  sources?: ScheduleSearchSource[];
  elapsedMs?: number;
  searchedAt?: string;
  error?: string;
}

interface ParsedSailingRow {
  id: string;
  carrier: string;
  service: string;
  vesselVoyage: string;
  etd: string;
  eta: string;
  transitRaw: string;
  transitDays: number | null;
  routing: string;
  isDirect: boolean;
  tsHub: string;
  notes: string;
  isLocal?: boolean;
  localEntry?: LocalScheduleEntry;
}

function cleanMdCell(raw: string): string {
  return (raw || '')
    .replace(/\*\*/g, '')
    .replace(/`/g, '')
    .trim();
}

function extractTransitNumber(raw: string): number | null {
  const nums = (raw || '').match(/\d+/g);
  if (!nums || nums.length === 0) return null;
  const parsed = nums.map((n) => Number(n)).filter((n) => Number.isFinite(n) && n > 0 && n < 200);
  if (parsed.length === 0) return null;
  return parsed[0];
}

function parseSailingTableFromMarkdown(content: string): ParsedSailingRow[] {
  if (!content) return [];
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const rows: ParsedSailingRow[] = [];

  for (let i = 0; i < lines.length - 1; i += 1) {
    const line = lines[i].trim();
    const sep = lines[i + 1].trim();
    if (!line.startsWith('|') || !/^\|[\s:|-]+\|/.test(sep)) continue;

    const headerCells = line
      .split('|')
      .slice(1, -1)
      .map((c) => cleanMdCell(c).toLowerCase());

    // Identify schedule table (at least 4 columns mentioning carrier/transit/etd/service)
    const isScheduleTable =
      headerCells.length >= 4 &&
      headerCells.some((h) => h.includes('hãng') || h.includes('carrier') || h.includes('line')) &&
      headerCells.some((h) => h.includes('transit') || h.includes('tuyến') || h.includes('service') || h.includes('etd'));

    if (!isScheduleTable) continue;

    const findIdx = (patterns: string[]) => headerCells.findIndex((h) => patterns.some((p) => h.includes(p)));
    const carrierIdx = findIdx(['hãng', 'carrier', 'line']);
    const serviceIdx = findIdx(['tuyến', 'service', 'loop']);
    const vesselIdx = findIdx(['tàu', 'vessel', 'voyage', 'chuyến']);
    const etdIdx = findIdx(['etd']);
    const etaIdx = findIdx(['eta']);
    const transitIdx = findIdx(['transit', 'ngày', 'tt', 'day']);
    const routingIdx = findIdx(['loại', 'direct', 'routing', 't/s', 'transship']);
    const noteIdx = findIdx(['ghi chú', 'cut-off', 'cutoff', 'note']);

    let j = i + 2;
    while (j < lines.length && lines[j].trim().startsWith('|')) {
      const cells = lines[j]
        .trim()
        .split('|')
        .slice(1, -1)
        .map((c) => cleanMdCell(c));

      const carrier = (carrierIdx >= 0 ? cells[carrierIdx] : cells[0]) || '';
      if (carrier && !/^-+$/.test(carrier)) {
        const service = serviceIdx >= 0 ? cells[serviceIdx] || '—' : '—';
        const vesselVoyage = vesselIdx >= 0 ? cells[vesselIdx] || 'Theo lịch tuần' : 'Theo lịch tuần';
        const etd = etdIdx >= 0 ? cells[etdIdx] || 'Theo lịch tuần' : 'Theo lịch tuần';
        const eta = etaIdx >= 0 ? cells[etaIdx] || 'Xác nhận khi booking' : 'Xác nhận khi booking';
        const transitRaw = transitIdx >= 0 ? cells[transitIdx] || '—' : '—';
        const routing = routingIdx >= 0 ? cells[routingIdx] || '—' : '—';
        const notes = noteIdx >= 0 ? cells[noteIdx] || '' : '';

        const routingLower = `${routing} ${notes}`.toLowerCase();
        const isDirect =
          (routingLower.includes('direct') || routingLower.includes('thẳng')) &&
          !routingLower.includes('t/s') &&
          !routingLower.includes('chuyển tải') &&
          !routingLower.includes('transship');

        const viaMatch = `${routing} ${notes}`.match(/(?:via|t\/s|qua)\s+([A-Z]{5}|[A-Za-z][A-Za-z\s]{2,18})/i);
        const tsHub = !isDirect && viaMatch ? viaMatch[1].trim() : '';

        rows.push({
          id: `sr-${rows.length}-${carrier}`,
          carrier,
          service,
          vesselVoyage,
          etd,
          eta,
          transitRaw,
          transitDays: extractTransitNumber(transitRaw),
          routing: routing === '—' ? (isDirect ? 'Direct' : 'T/S') : routing,
          isDirect,
          tsHub,
          notes,
        });
      }
      j += 1;
    }

    i = j - 1;
  }

  return rows;
}

function renderInlineBold(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-slate-900 dark:text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className="px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-[11px] text-blue-700 dark:text-blue-300"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

// Safe pure-React Markdown renderer (no dangerouslySetInnerHTML)
const SafeScheduleMarkdown: React.FC<{ content: string }> = ({ content }) => {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const trimmed = lines[i].trim();
    if (!trimmed) {
      i += 1;
      continue;
    }

    if (trimmed.startsWith('|') && i + 1 < lines.length && /^\|[\s:|-]+\|/.test(lines[i + 1].trim())) {
      const headerCells = trimmed
        .split('|')
        .slice(1, -1)
        .map((c) => c.trim());
      i += 2;
      const bodyRows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        bodyRows.push(
          lines[i]
            .trim()
            .split('|')
            .slice(1, -1)
            .map((c) => c.trim())
        );
        i += 1;
      }
      blocks.push(
        <div key={`tbl-${i}`} className="overflow-x-auto rounded-xl border border-slate-200/80 dark:border-slate-800 my-2">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-slate-100/80 dark:bg-slate-900/80">
              <tr>
                {headerCells.map((h, hi) => (
                  <th
                    key={hi}
                    className="px-3 py-2 font-semibold text-slate-700 dark:text-slate-200 border-b border-slate-200/80 dark:border-slate-800 whitespace-nowrap"
                  >
                    {renderInlineBold(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800/70">
              {bodyRows.map((row, ri) => (
                <tr key={ri} className="hover:bg-slate-50/70 dark:hover:bg-slate-900/40">
                  {row.map((cell, ci) => (
                    <td key={ci} className="px-3 py-2 text-slate-700 dark:text-slate-300 tabular-nums align-top">
                      {renderInlineBold(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    if (trimmed.startsWith('### ')) {
      blocks.push(
        <h4 key={`h4-${i}`} className="text-xs font-bold text-slate-900 dark:text-white pt-2">
          {renderInlineBold(trimmed.slice(4))}
        </h4>
      );
      i += 1;
      continue;
    }
    if (trimmed.startsWith('## ')) {
      blocks.push(
        <h3
          key={`h3-${i}`}
          className="text-sm font-bold text-blue-700 dark:text-blue-400 pt-3 pb-1 border-b border-slate-200/60 dark:border-slate-800"
        >
          {renderInlineBold(trimmed.slice(3))}
        </h3>
      );
      i += 1;
      continue;
    }

    if (/^[-*•]\s+/.test(trimmed) || /^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length) {
        const cur = lines[i].trim();
        if (/^[-*•]\s+/.test(cur)) {
          items.push(cur.replace(/^[-*•]\s+/, ''));
          i += 1;
        } else if (/^\d+\.\s+/.test(cur)) {
          items.push(cur.replace(/^\d+\.\s+/, ''));
          i += 1;
        } else {
          break;
        }
      }
      blocks.push(
        <ul key={`ul-${i}`} className="space-y-1 pl-4 list-disc text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
          {items.map((item, idx) => (
            <li key={idx}>{renderInlineBold(item)}</li>
          ))}
        </ul>
      );
      continue;
    }

    blocks.push(
      <p key={`p-${i}`} className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
        {renderInlineBold(trimmed)}
      </p>
    );
    i += 1;
  }

  return <div className="space-y-2">{blocks}</div>;
};

function daysUntil(dateStr: string): number {
  const target = new Date(dateStr).getTime();
  if (Number.isNaN(target)) return 999;
  const now = new Date().setHours(0, 0, 0, 0);
  return Math.ceil((target - now) / 86400000);
}

export const SailingSchedulePanel: React.FC<SailingSchedulePanelProps> = ({
  initialPol = 'VNSGN',
  initialPod = 'USLAX',
  initialCarrier = 'ALL',
  compact = false,
  onSelectRateToCompare,
}) => {
  const { state, lang, currentUser, cloudAuthActive } = useOs();
  const today = new Date().toISOString().slice(0, 10);
  const twoWeeksLater = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);

  const [pol, setPol] = useState(initialPol);
  const [pod, setPod] = useState(initialPod);
  const [carrier, setCarrier] = useState(initialCarrier || 'ALL');
  const [dateFrom, setDateFrom] = useState(today);
  const [dateTo, setDateTo] = useState(twoWeeksLater);
  const [serviceType, setServiceType] = useState<'ALL' | 'DIRECT' | 'TS'>('ALL');
  const [viewTab, setViewTab] = useState<'cards' | 'table' | 'internal' | 'summary'>('cards');
  const [routingFilter, setRoutingFilter] = useState<'ALL' | 'DIRECT' | 'TS'>('ALL');
  const [carrierChipFilter, setCarrierChipFilter] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<'transit' | 'carrier'>('transit');
  const [expandedRowId, setExpandedRowId] = useState<string | null>(null);
  const [showSources, setShowSources] = useState(false);

  const [loading, setLoading] = useState(false);
  const [elapsedLiveMs, setElapsedLiveMs] = useState(0);
  const [error, setError] = useState('');
  const [result, setResult] = useState<ScheduleSearchResponse | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Zero-quota operational modes & local schedule bank
  const [searchMode, setSearchMode] = useState<'FAST' | 'LIVE'>('FAST');
  const [quotaInCooldown, setQuotaInCooldown] = useState(false);
  const [geminiConfigured, setGeminiConfigured] = useState(true);
  const [localSchedules, setLocalSchedules] = useState<LocalScheduleEntry[]>(() => loadLocalSchedules());
  const [bankModalOpen, setBankModalOpen] = useState(false);
  const [editingLocalEntry, setEditingLocalEntry] = useState<LocalScheduleEntry | null>(null);
  const [showBackupPortals, setShowBackupPortals] = useState(false);
  const [copiedLane, setCopiedLane] = useState(false);

  useEffect(() => {
    saveLocalSchedules(localSchedules);
  }, [localSchedules]);

  // Real-time centralized sync with Firestore /sailing_schedules when logged into Firebase Cloud
  const migratedSchedulesRef = useRef(false);
  useEffect(() => {
    if (!cloudAuthActive || !currentUser?.id) return;
    const unsubscribe = subscribeSailingSchedules((cloudEntries) => {
      migratedSchedulesRef.current = true;
      setLocalSchedules(cloudEntries);
    });
    return () => unsubscribe();
  }, [cloudAuthActive, currentUser?.id, currentUser?.name]);

  useEffect(() => {
    let active = true;
    authenticatedFetch('/api/schedules/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { geminiConfigured?: boolean; inCooldown?: boolean } | null) => {
        if (!active || !data) return;
        setGeminiConfigured(Boolean(data.geminiConfigured));
        setQuotaInCooldown(Boolean(data.inCooldown));
        if (data.geminiConfigured && !data.inCooldown) {
          setSearchMode('LIVE');
        } else {
          setSearchMode('FAST');
        }
      })
      .catch(() => {
        // Keep FAST mode gracefully if status check fails
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (initialPol) setPol(initialPol);
    if (initialPod) setPod(initialPod);
    if (initialCarrier) setCarrier(initialCarrier);
  }, [initialPol, initialPod, initialCarrier]);

  useEffect(() => {
    if (!loading) {
      setElapsedLiveMs(0);
      return;
    }
    const start = Date.now();
    const id = window.setInterval(() => setElapsedLiveMs(Date.now() - start), 100);
    return () => window.clearInterval(id);
  }, [loading]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const oceanCarriers = useMemo(
    () => state.carriers.filter((c) => c.type === 'OCEAN'),
    [state.carriers]
  );

  const normalizedPol = useMemo(() => normalizePortCode(pol), [pol]);
  const normalizedPod = useMemo(() => normalizePortCode(pod), [pod]);

  const quickLanes = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{ pol: string; pod: string }> = [];
    const push = (p1: string, p2: string) => {
      const c1 = normalizePortCode(p1).code;
      const c2 = normalizePortCode(p2).code;
      if (!c1 || !c2 || c1 === c2) return;
      const key = `${c1}->${c2}`;
      if (!seen.has(key)) {
        seen.add(key);
        list.push({ pol: c1, pod: c2 });
      }
    };
    state.shipments.filter((s) => s.mode === 'OCEAN_FCL' || s.mode === 'OCEAN_LCL').forEach((s) => push(s.pol, s.pod));
    state.rates.filter((r) => r.mode === 'OCEAN_FCL' || r.mode === 'OCEAN_LCL').forEach((r) => push(r.pol, r.pod));
    return list.slice(0, 6);
  }, [state.rates, state.shipments]);

  const matchingShipments = useMemo(() => {
    return state.shipments.filter((s) => {
      if (s.mode === 'TRUCKING' || s.mode === 'INLAND') return false;
      const sPol = normalizePortCode(s.pol).code;
      const sPod = normalizePortCode(s.pod).code;
      const polOk = !normalizedPol.code || sPol === normalizedPol.code || s.pol.toUpperCase().includes(normalizedPol.code);
      const podOk = !normalizedPod.code || sPod === normalizedPod.code || s.pod.toUpperCase().includes(normalizedPod.code);
      const carrierOk = matchesCarrierName(s.carrierName, carrier);
      return polOk && podOk && carrierOk;
    });
  }, [carrier, normalizedPod.code, normalizedPol.code, state.shipments]);

  const matchingRates = useMemo(() => {
    return state.rates
      .filter((r) => {
        if (r.mode === 'TRUCKING' || r.mode === 'INLAND') return false;
        const rPol = normalizePortCode(r.pol).code;
        const rPod = normalizePortCode(r.pod).code;
        const polOk = !normalizedPol.code || rPol === normalizedPol.code || r.pol.toUpperCase().includes(normalizedPol.code);
        const podOk = !normalizedPod.code || rPod === normalizedPod.code || r.pod.toUpperCase().includes(normalizedPod.code);
        const carrierOk = matchesCarrierName(r.carrierName, carrier);
        return polOk && podOk && carrierOk;
      })
      .sort((a, b) => a.transitDays - b.transitDays);
  }, [carrier, normalizedPod.code, normalizedPol.code, state.rates]);

  const matchingLocalEntries = useMemo(() => {
    return localSchedules.filter((entry) => {
      const polOk =
        !normalizedPol.code ||
        entry.pol === normalizedPol.code ||
        entry.pol.includes(normalizedPol.code);
      const podOk =
        !normalizedPod.code ||
        entry.pod === normalizedPod.code ||
        entry.pod.includes(normalizedPod.code);
      const carrierOk = matchesCarrierName(entry.carrier, carrier);
      return polOk && podOk && carrierOk;
    });
  }, [carrier, localSchedules, normalizedPod.code, normalizedPol.code]);

  const parsedRows = useMemo<ParsedSailingRow[]>(() => {
    const localRows: ParsedSailingRow[] = matchingLocalEntries.map((entry) => {
      const cutoffParts = [
        entry.cyCutoff ? `CY: ${entry.cyCutoff}` : '',
        entry.siCutoff ? `SI: ${entry.siCutoff}` : '',
        entry.notes || '',
      ].filter(Boolean);
      return {
        id: entry.id,
        carrier: entry.carrier,
        service: entry.service,
        vesselVoyage: entry.vesselVoyage,
        etd: entry.etd,
        eta: entry.eta,
        transitRaw: entry.transitDays ? `${entry.transitDays}d` : '—',
        transitDays: entry.transitDays,
        routing: entry.isDirect ? 'Direct' : entry.tsHub ? `T/S via ${entry.tsHub}` : 'T/S',
        isDirect: entry.isDirect,
        tsHub: entry.tsHub,
        notes: cutoffParts.join(' · '),
        isLocal: true,
        localEntry: entry,
      };
    });

    const remoteRows: ParsedSailingRow[] =
      Array.isArray(result?.schedules) && result.schedules.length > 0
        ? result.schedules.map((s) => ({
            id: s.id,
            carrier: s.carrier,
            service: s.service,
            vesselVoyage: s.vesselVoyage,
            etd: s.etd,
            eta: s.eta,
            transitRaw: s.transitRaw,
            transitDays: s.transitDays,
            routing: s.routing,
            isDirect: s.isDirect,
            tsHub: s.tsHub,
            notes: s.notes,
          }))
        : parseSailingTableFromMarkdown(result?.summaryText || '');

    return [...localRows, ...remoteRows];
  }, [matchingLocalEntries, result?.schedules, result?.summaryText]);

  const uniqueResultCarriers = useMemo(() => {
    const set = new Set<string>();
    parsedRows.forEach((r) => set.add(r.carrier));
    return Array.from(set);
  }, [parsedRows]);

  const filteredRows = useMemo(() => {
    return parsedRows
      .filter((r) => {
        if (routingFilter === 'DIRECT' && !r.isDirect) return false;
        if (routingFilter === 'TS' && r.isDirect) return false;
        if (carrierChipFilter !== 'ALL' && r.carrier !== carrierChipFilter) return false;
        return true;
      })
      .sort((a, b) => {
        // Always prioritize user's verified local schedule entries
        if (Boolean(a.isLocal) !== Boolean(b.isLocal)) return a.isLocal ? -1 : 1;
        if (sortBy === 'carrier') return a.carrier.localeCompare(b.carrier);
        const ta = a.transitDays ?? 999;
        const tb = b.transitDays ?? 999;
        return ta - tb;
      });
  }, [carrierChipFilter, parsedRows, routingFilter, sortBy]);

  const fastestTransit = useMemo(() => {
    const valid = parsedRows.map((r) => r.transitDays).filter((n): n is number => n !== null);
    if (valid.length > 0) return Math.min(...valid);
    if (matchingRates.length > 0) return matchingRates[0].transitDays;
    return null;
  }, [matchingRates, parsedRows]);

  const directCount = useMemo(() => parsedRows.filter((r) => r.isDirect).length, [parsedRows]);
  const internalCount = matchingShipments.length + matchingRates.length + matchingLocalEntries.length;

  const handleSaveLocalEntry = (entry: LocalScheduleEntry) => {
    setLocalSchedules((prev) => {
      const idx = prev.findIndex((x) => x.id === entry.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = entry;
        return next;
      }
      return [entry, ...prev];
    });
    if (cloudAuthActive && currentUser?.id) {
      void upsertSailingSchedules([entry], { uid: currentUser.id, name: currentUser.name }).catch((err) =>
        console.error('Failed to sync sailing schedule:', err)
      );
    }
    setViewTab('cards');
  };

  const handleImportLocalBatch = (entries: LocalScheduleEntry[]) => {
    setLocalSchedules((prev) => [...entries, ...prev]);
    if (cloudAuthActive && currentUser?.id && entries.length > 0) {
      void upsertSailingSchedules(entries, { uid: currentUser.id, name: currentUser.name }).catch((err) =>
        console.error('Failed to batch sync sailing schedules:', err)
      );
    }
    setViewTab('cards');
  };

  const handleDeleteLocalEntry = (id: string) => {
    setLocalSchedules((prev) => prev.filter((x) => x.id !== id));
    if (cloudAuthActive && currentUser?.id) {
      void deleteCloudSailingSchedule(id).catch((err) =>
        console.error('Failed to delete cloud sailing schedule:', err)
      );
    }
  };

  const handleCopyLane = () => {
    const txt = `${normalizedPol.code || pol} -> ${normalizedPod.code || pod}${carrier !== 'ALL' ? ` (${carrier})` : ''}`;
    navigator.clipboard?.writeText(txt).catch(() => {});
    setCopiedLane(true);
    window.setTimeout(() => setCopiedLane(false), 1800);
  };

  const findMatchingRateForCarrier = (carrierName: string) => {
    return matchingRates.find((r) => matchesCarrierName(r.carrierName, carrierName) || matchesCarrierName(carrierName, r.carrierName));
  };

  const handleSwapLane = () => {
    setPol(pod);
    setPod(pol);
  };

  const handleSearch = async (
    e?: React.FormEvent,
    forceRefresh = false,
    modeOverride?: 'FAST' | 'LIVE'
  ) => {
    if (e) e.preventDefault();
    if (!pol.trim() || !pod.trim()) {
      setError(
        lang === 'vi'
          ? 'Vui lòng nhập đầy đủ cảng đi (POL) và cảng đến (POD).'
          : 'Please enter both POL and POD.'
      );
      return;
    }

    if (normalizedPol.code && normalizedPod.code && normalizedPol.code === normalizedPod.code) {
      setError(
        lang === 'vi'
          ? `Cảng đi và cảng đến đang trùng nhau (${normalizedPol.code}).`
          : `POL and POD cannot be identical (${normalizedPol.code}).`
      );
      return;
    }

    let effectiveFrom = dateFrom;
    let effectiveTo = dateTo;
    if (effectiveFrom && effectiveTo && effectiveFrom > effectiveTo) {
      effectiveFrom = dateTo;
      effectiveTo = dateFrom;
      setDateFrom(effectiveFrom);
      setDateTo(effectiveTo);
    }

    const effectiveMode = modeOverride ?? (forceRefresh ? 'LIVE' : searchMode);
    if (forceRefresh) setSearchMode('LIVE');

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const deadline = window.setTimeout(() => controller.abort(new DOMException('Schedule request timed out', 'TimeoutError')), 35_000);

    setLoading(true);
    setError('');
    setExpandedRowId(null);
    setCarrierChipFilter('ALL');
    setRoutingFilter(serviceType);
    setShowSources(false);
    setViewTab('cards');

    try {
      const res = await authenticatedFetch('/api/schedules/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          pol: normalizedPol.code || pol,
          pod: normalizedPod.code || pod,
          carrier,
          dateFrom: effectiveFrom,
          dateTo: effectiveTo,
          serviceType,
          forceRefresh,
          mode: effectiveMode,
          lang,
        }),
      });
      const data = (await res.json()) as ScheduleSearchResponse;
      if (abortRef.current !== controller || controller.signal.aborted) return;
      if (!res.ok || !data.ok) {
        setError(
          data.error ||
            (lang === 'vi'
              ? 'Không thể tra cứu lịch tàu trực tuyến lúc này.'
              : 'Unable to fetch live sailing schedules right now.')
        );
        if (internalCount > 0) setViewTab('internal');
        return;
      }
      setResult(data);
      if (typeof data.inCooldown === 'boolean') {
        setQuotaInCooldown(data.inCooldown);
        if (data.inCooldown && effectiveMode === 'LIVE') {
          setSearchMode('FAST');
        }
      }
      const hasStructured = Array.isArray(data.schedules) && data.schedules.length > 0;
      const extracted = hasStructured ? data.schedules! : parseSailingTableFromMarkdown(data.summaryText || '');
      if (extracted.length === 0 && matchingLocalEntries.length === 0) {
        setViewTab('summary');
      }
    } catch (err: unknown) {
      if (abortRef.current !== controller) return;
      if (controller.signal.aborted && controller.signal.reason?.name !== 'TimeoutError') return;
      setError(
        lang === 'vi'
          ? (controller.signal.reason?.name === 'TimeoutError' ? 'Tra cứu quá thời gian. Vui lòng thử lại hoặc dùng lịch tàu đã lưu.' : 'Không thể kết nối tới máy chủ tra cứu lịch tàu.')
          : (controller.signal.reason?.name === 'TimeoutError' ? 'Search timed out. Retry or use the saved schedule bank.' : 'Unable to reach sailing schedule endpoint.')
      );
      if (internalCount > 0) setViewTab('internal');
    } finally {
      window.clearTimeout(deadline);
      if (abortRef.current === controller) {
        abortRef.current = null;
        setLoading(false);
      }
    }
  };

  const renderJourneyDrawer = (row: ParsedSailingRow) => {
    const matchedRate = findMatchingRateForCarrier(row.carrier);
    const activePol = row.localEntry?.pol || result?.pol?.code || normalizedPol.code || pol;
    const activePod = row.localEntry?.pod || result?.pod?.code || normalizedPod.code || pod;
    return (
      <div className="mt-3 pt-3 border-t border-slate-200/70 dark:border-slate-800 space-y-3">
        {/* Horizontal Timeline inside UI */}
        <div className="p-3 rounded-xl bg-slate-50/90 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-800">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2">
              <MapPin className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-[10.5px] font-semibold uppercase text-slate-500 dark:text-slate-400">POL — {lang === 'vi' ? 'Cảng đi' : 'Origin'}</p>
                <p className="font-mono font-bold text-slate-900 dark:text-white">{activePol}</p>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">ETD: {row.etd}</p>
              </div>
            </div>

            <div className="hidden sm:flex flex-1 flex-col items-center px-3">
              <span className="text-[11px] font-semibold text-blue-700 dark:text-blue-400 tabular-nums mb-1.5">
                {row.transitDays ? `${row.transitDays} ${lang === 'vi' ? 'ngày' : 'days'}` : row.transitRaw}
                {' · '}
                {row.isDirect
                  ? lang === 'vi' ? 'Đi thẳng' : 'Direct'
                  : row.tsHub
                  ? `T/S ${row.tsHub}`
                  : 'T/S'}
              </span>
              <div className="w-full flex items-center gap-1.5">
                <div className="flex-1 h-[1.5px] bg-blue-300 dark:bg-blue-700 rounded-full" />
                <span className="w-6 h-6 rounded-full bg-white dark:bg-slate-800 border border-blue-200 dark:border-blue-700 flex items-center justify-center shrink-0">
                  <Ship className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                </span>
                <div className="flex-1 h-[1.5px] bg-blue-300 dark:bg-blue-700 rounded-full" />
              </div>
            </div>

            <div className="flex items-start gap-2 sm:text-right sm:flex-row-reverse">
              <Anchor className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-[10.5px] font-semibold uppercase text-slate-500 dark:text-slate-400">POD — {lang === 'vi' ? 'Cảng đến' : 'Destination'}</p>
                <p className="font-mono font-bold text-slate-900 dark:text-white">{activePod}</p>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">ETA: {row.eta}</p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mt-3 pt-2.5 border-t border-slate-200/70 dark:border-slate-800 text-[11px]">
            <div>
              <span className="text-slate-500 dark:text-slate-400 block text-[10.5px] font-medium">{lang === 'vi' ? 'Tuyến / Service' : 'Service Loop'}</span>
              <span className="font-semibold text-slate-900 dark:text-slate-100">{row.service}</span>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400 block text-[10.5px] font-medium">{lang === 'vi' ? 'Tàu / Chuyến' : 'Vessel / Voy'}</span>
              <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">{row.vesselVoyage}</span>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400 block text-[10.5px] font-medium">{lang === 'vi' ? 'Loại hành trình' : 'Routing'}</span>
              <span className="font-semibold text-slate-900 dark:text-slate-100">{row.routing}</span>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400 block text-[10.5px] font-medium">{lang === 'vi' ? 'Ghi chú / Cut-off' : 'Cut-off / Notes'}</span>
              <span className="text-slate-700 dark:text-slate-300">{row.notes || '—'}</span>
            </div>
          </div>
        </div>

        {/* Matched Internal Cost Rate inside the exact same view */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-blue-50/60 dark:bg-blue-950/25 border border-blue-200/70 dark:border-blue-900/50 text-[11px]">
          {matchedRate ? (
            <>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                <span className="font-semibold text-blue-700 dark:text-blue-400">
                  {lang === 'vi' ? 'Giá Cost nội bộ khớp hãng:' : 'Matched Rate Bank Cost:'}
                </span>
                <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                  {matchedRate.baseBuyRate.toLocaleString()} {matchedRate.currency} ({matchedRate.containerType || matchedRate.mode})
                </span>
                <span className="text-slate-500 tabular-nums">
                  FT: {matchedRate.freeTimeDemDet} · {lang === 'vi' ? 'Hiệu lực' : 'Valid'}: {matchedRate.validTo}
                </span>
              </div>
              {onSelectRateToCompare && (
                <SecondaryButton
                  size="sm"
                  type="button"
                  onClick={() => onSelectRateToCompare(`${activePol} → ${activePod}`)}
                >
                  {lang === 'vi' ? 'So sánh giá tuyến này' : 'Compare Lane Rates'}
                </SecondaryButton>
              )}
            </>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 w-full">
              <span className="text-slate-600 dark:text-slate-300">
                {lang === 'vi'
                  ? 'Chưa có giá Cost của hãng này trong Kho giá cho tuyến hiện tại.'
                  : 'No matching carrier cost rate in the Rate Bank for this lane yet.'}
              </span>
              {onSelectRateToCompare && matchingRates.length > 0 && (
                <SecondaryButton
                  size="sm"
                  type="button"
                  onClick={() => onSelectRateToCompare(`${activePol} → ${activePod}`)}
                >
                  {lang === 'vi' ? 'Xem giá hãng khác cùng tuyến' : 'Compare Other Carriers'}
                </SecondaryButton>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4 text-xs">
      {/* Search Filter Form */}
      <GlassCard padding={compact ? 'sm' : 'md'} className="space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-blue-600/10 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
              <Ship className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {lang === 'vi' ? 'Tra cứu lịch tàu trực tiếp' : 'In-App Sailing Schedule Checker'}
              </h3>
              {!compact && (
                <p className="text-[11px] text-slate-500">
                  {lang === 'vi'
                    ? 'Xem đầy đủ lịch tàu, Transit Time, Direct/T/S, hành trình từng tuyến và đối chiếu giá Cost ngay tại đây — không cần mở tab mới.'
                    : 'View sailing schedules, transit times, routing legs, and internal cost rates directly in this panel.'}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Search Mode Switcher: Zero-Quota Fast vs Live AI */}
            <div className="inline-flex p-0.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700">
              <button
                type="button"
                onClick={() => setSearchMode('FAST')}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                  searchMode === 'FAST'
                    ? 'bg-white dark:bg-slate-950 text-emerald-700 dark:text-emerald-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
                title={lang === 'vi' ? 'Không tốn quota AI — tra cứu tức thì Lịch nội bộ, Kho giá & Tuyến chuẩn' : 'Zero AI quota — instant local & reference lookup'}
              >
                <Zap className="w-3 h-3" />
                {lang === 'vi' ? 'Nhanh (Nội bộ)' : 'Fast'}
              </button>
              <button
                type="button"
                onClick={() => setSearchMode('LIVE')}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                  searchMode === 'LIVE'
                    ? 'bg-white dark:bg-slate-950 text-blue-700 dark:text-blue-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
                title={lang === 'vi' ? 'Tìm trực tuyến qua Google Search (cần quota AI)' : 'Live web search (requires AI quota)'}
              >
                <Globe className="w-3 h-3" />
                {lang === 'vi' ? 'Trực tuyến (AI)' : 'Live AI'}
              </button>
            </div>

            <SecondaryButton
              size="sm"
              type="button"
              onClick={() => {
                setEditingLocalEntry(null);
                setBankModalOpen(true);
              }}
            >
              <Plus className="w-3.5 h-3.5" />
              {lang === 'vi' ? 'Nhập lịch / Excel' : 'Add / Import'}
              {localSchedules.length > 0 && (
                <span className="font-mono tabular-nums text-[10.5px] text-blue-700 dark:text-blue-400">
                  ({localSchedules.length})
                </span>
              )}
            </SecondaryButton>
          </div>
        </div>

        {quickLanes.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {lang === 'vi' ? 'Tuyến nhanh:' : 'Quick:'}
            </span>
            {quickLanes.map((lane) => (
              <button
                key={`${lane.pol}-${lane.pod}`}
                type="button"
                onClick={() => {
                  setPol(lane.pol);
                  setPod(lane.pod);
                }}
                className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-mono font-semibold text-slate-700 dark:text-slate-200 hover:border-blue-400 hover:text-blue-600 transition cursor-pointer"
              >
                {lane.pol} → {lane.pod}
              </button>
            ))}
          </div>
        )}

        <form onSubmit={handleSearch} className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
            <div className="md:col-span-5">
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                {lang === 'vi' ? 'POL — Cảng đi *' : 'POL — Origin *'}
                {normalizedPol.matched && (
                  <span className="ml-1.5 font-normal text-blue-600 dark:text-blue-400">
                    ({normalizedPol.code})
                  </span>
                )}
              </label>
              <SmartPortPicker
                value={pol}
                onChange={setPol}
                modeFilter="SEA"
                placeholder="VNSGN, Hải Phòng, Cái Mép..."
              />
            </div>

            <div className="md:col-span-2 flex justify-center">
              <button
                type="button"
                onClick={handleSwapLane}
                className="w-full md:w-10 h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:text-blue-600 hover:border-blue-400 flex items-center justify-center gap-1.5 transition cursor-pointer"
                title={lang === 'vi' ? 'Đảo chiều POL ↔ POD' : 'Swap POL ↔ POD'}
              >
                <ArrowLeftRight className="w-4 h-4" />
                <span className="md:hidden text-[11px] font-semibold">
                  {lang === 'vi' ? 'Đảo POL ↔ POD' : 'Swap POL ↔ POD'}
                </span>
              </button>
            </div>

            <div className="md:col-span-5">
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                {lang === 'vi' ? 'POD — Cảng đến *' : 'POD — Destination *'}
                {normalizedPod.matched && (
                  <span className="ml-1.5 font-normal text-blue-600 dark:text-blue-400">
                    ({normalizedPod.code})
                  </span>
                )}
              </label>
              <SmartPortPicker
                value={pod}
                onChange={setPod}
                modeFilter="SEA"
                placeholder="USLAX, Rotterdam, Hamburg, Singapore..."
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 items-end">
            <div className="lg:col-span-3">
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                {lang === 'vi' ? 'Hãng tàu' : 'Carrier'}
              </label>
              <select
                value={carrier}
                onChange={(e) => setCarrier(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="ALL">{lang === 'vi' ? 'Tất cả hãng tàu' : 'All Ocean Carriers'}</option>
                {oceanCarriers.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="lg:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                {lang === 'vi' ? 'Từ ngày' : 'From Date'}
              </label>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="w-full px-2.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div className="lg:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                {lang === 'vi' ? 'Đến ngày' : 'To Date'}
              </label>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="w-full px-2.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div className="lg:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                {lang === 'vi' ? 'Hành trình' : 'Routing'}
              </label>
              <select
                value={serviceType}
                onChange={(e) => setServiceType(e.target.value as typeof serviceType)}
                className="w-full px-2.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="ALL">{lang === 'vi' ? 'Tất cả tuyến' : 'All (Direct & T/S)'}</option>
                <option value="DIRECT">{lang === 'vi' ? 'Đi thẳng (Direct)' : 'Direct Only'}</option>
                <option value="TS">{lang === 'vi' ? 'Chuyển tải (T/S)' : 'Transshipment (T/S)'}</option>
              </select>
            </div>

            <div className="lg:col-span-3 flex items-center justify-end gap-1.5">
              {loading && (
                <SecondaryButton
                  size="sm"
                  type="button"
                  onClick={() => {
                    abortRef.current?.abort();
                    abortRef.current = null;
                    setLoading(false);
                  }}
                >
                  <X className="w-3.5 h-3.5" />
                  {lang === 'vi' ? 'Hủy' : 'Cancel'}
                </SecondaryButton>
              )}
              <PrimaryButton size="sm" type="submit" disabled={loading || !pol.trim() || !pod.trim()} className="w-full lg:w-auto justify-center">
                {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                {loading
                  ? `${lang === 'vi' ? 'Đang tra cứu' : 'Searching'} ${(elapsedLiveMs / 1000).toFixed(1)}s`
                  : lang === 'vi' ? 'Check lịch tàu' : 'Check Schedules'}
              </PrimaryButton>
            </div>
          </div>
        </form>
      </GlassCard>

      {/* KPI Strip (Instant live metrics) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <GlassCard padding="sm" className="space-y-0.5">
          <p className="text-[11px] font-medium text-slate-600 dark:text-slate-300">{lang === 'vi' ? 'Tuyến / Hãng tìm thấy' : 'Sailings Found'}</p>
          <p className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white">{parsedRows.length}</p>
        </GlassCard>
        <GlassCard padding="sm" className="space-y-0.5">
          <p className="text-[11px] font-medium text-slate-600 dark:text-slate-300">{lang === 'vi' ? 'Transit nhanh nhất' : 'Fastest Transit'}</p>
          <p className="text-lg font-bold font-mono tabular-nums text-blue-700 dark:text-blue-400">
            {fastestTransit !== null ? `${fastestTransit}d` : '—'}
          </p>
        </GlassCard>
        <GlassCard padding="sm" className="space-y-0.5">
          <p className="text-[11px] font-medium text-slate-600 dark:text-slate-300">{lang === 'vi' ? 'Tuyến đi thẳng' : 'Direct Loops'}</p>
          <p className="text-lg font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">{directCount}</p>
        </GlassCard>
        <GlassCard padding="sm" className="space-y-0.5">
          <p className="text-[11px] font-medium text-slate-600 dark:text-slate-300">{lang === 'vi' ? 'Nội bộ & Kho giá' : 'Internal Matches'}</p>
          <p className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white">{internalCount}</p>
        </GlassCard>
      </div>

      {/* View Switcher & Timing */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex flex-wrap p-1 rounded-xl bg-slate-200/75 dark:bg-slate-800/85 gap-1">
          <button
            type="button"
            onClick={() => setViewTab('cards')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
              viewTab === 'cards'
                ? 'bg-white dark:bg-slate-950 text-blue-700 dark:text-blue-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            {lang === 'vi' ? 'Thẻ lịch tàu' : 'Cards'}
          </button>
          <button
            type="button"
            onClick={() => setViewTab('table')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
              viewTab === 'table'
                ? 'bg-white dark:bg-slate-950 text-blue-700 dark:text-blue-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <List className="w-3.5 h-3.5" />
            {lang === 'vi' ? 'Bảng' : 'Table'}
          </button>
          <button
            type="button"
            onClick={() => setViewTab('internal')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
              viewTab === 'internal'
                ? 'bg-white dark:bg-slate-950 text-blue-700 dark:text-blue-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <Calendar className="w-3.5 h-3.5" />
            {lang === 'vi' ? 'Nội bộ & Kho giá' : 'Internal'}
            <span className="font-mono tabular-nums text-[10.5px] opacity-80">({internalCount})</span>
          </button>
          {result?.summaryText && (
            <button
              type="button"
              onClick={() => setViewTab('summary')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                viewTab === 'summary'
                  ? 'bg-white dark:bg-slate-950 text-blue-700 dark:text-blue-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              {lang === 'vi' ? 'Chi tiết AI' : 'Summary'}
            </button>
          )}
        </div>

        {result?.elapsedMs !== undefined && (
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium text-slate-600 dark:text-slate-300 tabular-nums">
            <span
              className={`font-semibold ${
                result.sourceMode === 'LIVE_SEARCH'
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : result.sourceMode === 'CACHE'
                  ? 'text-[#2563EB] dark:text-[#60A5FA]'
                  : result.fastMode
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-amber-700 dark:text-amber-400'
              }`}
            >
              {result.sourceMode === 'LIVE_SEARCH'
                ? lang === 'vi' ? 'Trực tuyến (Live)' : 'Live Search'
                : result.sourceMode === 'CACHE'
                ? lang === 'vi' ? 'Bộ nhớ đệm nhanh' : 'Cached'
                : result.fastMode
                ? lang === 'vi' ? 'Chế độ nhanh (0 quota)' : 'Fast Mode (0 quota)'
                : lang === 'vi' ? 'Tuyến chuẩn tham khảo' : 'Lane Reference'}
            </span>
            <span className="inline-flex items-center gap-1 font-mono">
              <Clock className="w-3.5 h-3.5" />
              {(result.elapsedMs / 1000).toFixed(result.elapsedMs < 100 ? 2 : 1)}s
            </span>
          </div>
        )}
      </div>

      {/* Quota Cooldown / Fast Mode Operational Guidance Banner */}
      {(result?.sourceMode === 'CARRIER_REF' || quotaInCooldown || !geminiConfigured) && (
        <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/35 border border-amber-300/80 dark:border-amber-700/60 text-amber-900 dark:text-amber-100 space-y-2.5 text-xs">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex items-start gap-2 min-w-0 flex-1">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <div className="space-y-0.5 leading-snug">
                <p className="font-semibold">
                  {result?.fallbackReason ||
                    (lang === 'vi'
                      ? !geminiConfigured
                        ? 'Chưa cấu hình GEMINI_API_KEY — đang dùng chế độ Nhanh (không tốn quota AI).'
                        : 'Hạn mức tìm kiếm trực tuyến AI (quota) tạm hết — đang dùng chế độ dự phòng nhanh.'
                      : 'Live AI search quota exhausted — fast offline-first mode is active.')}
                </p>
                <p className="text-[11px] text-amber-800 dark:text-amber-200/90">
                  {lang === 'vi'
                    ? 'Cách vận hành thay thế ngay lập tức: (1) Nhập/Dán Excel lịch tàu vào Kho nội bộ, (2) Dùng Kho giá & Lô hàng nội bộ, hoặc (3) Mở nhanh cổng hãng tàu dự phòng bên dưới.'
                    : 'Immediate zero-quota options: (1) Import Excel schedules into your Local Bank, (2) Check internal Rates & Shipments, or (3) Open optional carrier portals below.'}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              <SecondaryButton
                size="sm"
                type="button"
                onClick={() => {
                  setEditingLocalEntry(null);
                  setBankModalOpen(true);
                }}
              >
                <Database className="w-3.5 h-3.5" />
                {lang === 'vi' ? 'Nhập lịch nội bộ' : 'Add Local'}
              </SecondaryButton>
              <SecondaryButton
                size="sm"
                type="button"
                onClick={() => setShowBackupPortals((prev) => !prev)}
              >
                <ExternalLink className="w-3.5 h-3.5" />
                {lang === 'vi' ? 'Cổng hãng tàu' : 'Portals'}
              </SecondaryButton>
              <SecondaryButton
                size="sm"
                type="button"
                disabled={loading}
                onClick={() => void handleSearch(undefined, true, 'LIVE')}
              >
                {lang === 'vi' ? 'Thử lại trực tuyến' : 'Retry Live'}
              </SecondaryButton>
            </div>
          </div>

          {showBackupPortals && (
            <div className="pt-2.5 border-t border-amber-300/70 dark:border-amber-700/50 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-semibold">
                  {lang === 'vi'
                    ? `Cổng kiểm tra cut-off dự phòng cho tuyến ${normalizedPol.code || pol} → ${normalizedPod.code || pod}:`
                    : `Backup carrier portals for ${normalizedPol.code || pol} → ${normalizedPod.code || pod}:`}
                </span>
                <button
                  type="button"
                  onClick={handleCopyLane}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 text-[11px] font-semibold text-slate-800 dark:text-slate-100 cursor-pointer"
                >
                  {copiedLane ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                  {copiedLane ? (lang === 'vi' ? 'Đã chép' : 'Copied') : `${normalizedPol.code || pol} → ${normalizedPod.code || pod}`}
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-1.5">
                {CARRIER_PORTAL_LINKS.map((portal) => (
                  <a
                    key={portal.id}
                    href={portal.scheduleUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-between gap-1 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-amber-200 dark:border-slate-700 text-[11px] font-semibold text-slate-800 dark:text-slate-100 hover:border-blue-500 hover:text-blue-600 transition"
                  >
                    <span className="truncate">{portal.shortName}</span>
                    <ExternalLink className="w-3 h-3 shrink-0 opacity-70" />
                  </a>
                ))}
              </div>
              <p className="text-[10.5px] text-amber-800/90 dark:text-amber-200/80">
                {lang === 'vi'
                  ? 'Để khôi phục tìm kiếm trực tuyến AI: nâng cấp hạn mức billing cho GEMINI_API_KEY hiện tại hoặc thay bằng API key mới trong phần Cài đặt > Secrets.'
                  : 'To restore live AI search: enable billing on your current GEMINI_API_KEY or configure a new key under Settings > Secrets.'}
              </p>
            </div>
          )}
        </div>
      )}

      {error && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* INLINE FILTERS WHEN STRUCTURED ROWS EXIST */}
      {(viewTab === 'cards' || viewTab === 'table') && parsedRows.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {(['ALL', 'DIRECT', 'TS'] as const).map((rt) => (
              <button
                key={rt}
                type="button"
                onClick={() => setRoutingFilter(rt)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition cursor-pointer ${
                  routingFilter === rt
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'bg-white/70 dark:bg-slate-900/70 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-blue-400'
                }`}
              >
                {rt === 'ALL' ? (lang === 'vi' ? 'Tất cả' : 'All') : rt === 'DIRECT' ? (lang === 'vi' ? 'Đi thẳng' : 'Direct') : 'T/S'}
              </button>
            ))}
            {uniqueResultCarriers.length > 1 &&
              uniqueResultCarriers.slice(0, 6).map((name) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => setCarrierChipFilter((prev) => (prev === name ? 'ALL' : name))}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition cursor-pointer ${
                    carrierChipFilter === name
                      ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white'
                      : 'bg-white/70 dark:bg-slate-900/70 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-400'
                  }`}
                >
                  {name}
                </button>
              ))}
          </div>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'transit' | 'carrier')}
            className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-medium focus:outline-none"
          >
            <option value="transit">{lang === 'vi' ? 'Sắp xếp: Transit nhanh nhất' : 'Sort: Fastest Transit'}</option>
            <option value="carrier">{lang === 'vi' ? 'Sắp xếp: Theo hãng tàu' : 'Sort: Carrier A-Z'}</option>
          </select>
        </div>
      )}

      {/* MAIN FULL-WIDTH IN-APP CONTENT */}
      {loading ? (
        <GlassCard padding="md" className="py-12 flex flex-col items-center justify-center gap-2.5 text-slate-500">
          <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
          <p className="font-medium text-slate-700 dark:text-slate-200">
            {lang === 'vi'
              ? `Đang tổng hợp lịch tàu ${normalizedPol.code || pol} → ${normalizedPod.code || pod}...`
              : `Fetching sailing schedules for ${normalizedPol.code || pol} → ${normalizedPod.code || pod}...`}
          </p>
          <p className="text-[11px] tabular-nums">{(elapsedLiveMs / 1000).toFixed(1)}s</p>
        </GlassCard>
      ) : viewTab === 'cards' ? (
        parsedRows.length > 0 ? (
          <div className="space-y-2.5">
            {filteredRows.map((row) => {
              const isOpen = expandedRowId === row.id;
              return (
                <GlassCard key={row.id} padding="sm" className="transition hover:border-blue-400/70">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-1 min-w-[200px] flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-sm text-slate-900 dark:text-white">{row.carrier}</span>
                        <span className="font-mono text-[11px] font-medium text-slate-600 dark:text-slate-300">{row.service}</span>
                        {row.isLocal && (
                          <StatusText
                            label={lang === 'vi' ? 'Lịch nội bộ' : 'Local'}
                            tone="info"
                          />
                        )}
                        <StatusText
                          label={row.isDirect ? (lang === 'vi' ? 'Đi thẳng' : 'Direct') : row.tsHub ? `T/S ${row.tsHub}` : 'T/S'}
                          tone={row.isDirect ? 'success' : 'warning'}
                        />
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5 text-[11.5px] text-slate-700 dark:text-slate-200 tabular-nums">
                        <span className="font-mono font-semibold text-blue-700 dark:text-blue-400">
                          {row.localEntry ? `${row.localEntry.pol} → ${row.localEntry.pod}` : `${result?.pol?.code || normalizedPol.code || pol} → ${result?.pod?.code || normalizedPod.code || pod}`}
                        </span>
                        <span>ETD: <strong className="font-mono text-slate-900 dark:text-white">{row.etd}</strong></span>
                        <span>ETA: <strong className="font-mono text-slate-900 dark:text-white">{row.eta}</strong></span>
                        <span className="font-mono text-slate-600 dark:text-slate-300">{row.vesselVoyage}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-right mr-1">
                        <p className="text-[10.5px] font-medium text-slate-500 dark:text-slate-400 uppercase">{lang === 'vi' ? 'Transit' : 'TT'}</p>
                        <p className="font-mono font-bold text-sm text-slate-900 dark:text-white tabular-nums">
                          {row.transitDays ? `${row.transitDays}d` : row.transitRaw}
                        </p>
                      </div>
                      {row.isLocal && row.localEntry && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingLocalEntry(row.localEntry!);
                              setBankModalOpen(true);
                            }}
                            title={lang === 'vi' ? 'Sửa lịch nội bộ' : 'Edit'}
                            className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-blue-400 text-slate-600 dark:text-slate-300 hover:text-blue-600 flex items-center justify-center cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteLocalEntry(row.id)}
                            title={lang === 'vi' ? 'Xóa lịch nội bộ' : 'Delete'}
                            className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 hover:border-rose-400 text-slate-600 dark:text-slate-300 hover:text-rose-600 flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                      <SecondaryButton
                        size="sm"
                        type="button"
                        onClick={() => setExpandedRowId((prev) => (prev === row.id ? null : row.id))}
                      >
                        {isOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                        {lang === 'vi' ? 'Hành trình' : 'Details'}
                      </SecondaryButton>
                    </div>
                  </div>
                  {isOpen && renderJourneyDrawer(row)}
                </GlassCard>
              );
            })}
            {filteredRows.length === 0 && (
              <GlassCard padding="md" className="text-center text-[11px] text-slate-500 py-8">
                {lang === 'vi'
                  ? 'Không có tuyến nào khớp bộ lọc hiện tại.'
                  : 'No sailings match the active filter.'}
              </GlassCard>
            )}
          </div>
        ) : result?.summaryText ? (
          <GlassCard padding="md">
            <SafeScheduleMarkdown content={result.summaryText} />
          </GlassCard>
        ) : (
          <GlassCard padding="md" className="py-10 flex flex-col items-center justify-center text-center gap-2 text-slate-500">
            <Anchor className="w-7 h-7 text-slate-300 dark:text-slate-600" />
            <p className="font-semibold text-slate-700 dark:text-slate-200">
              {lang === 'vi'
                ? 'Nhập POL / POD rồi nhấn "Check lịch tàu"'
                : 'Enter POL / POD and click "Check Schedules"'}
            </p>
            <p className="text-[11px] max-w-md">
              {lang === 'vi'
                ? 'Lịch tàu, Transit Time, Direct/T/S, hành trình chi tiết và đối chiếu giá Cost sẽ hiển thị trực tiếp ngay trên giao diện này.'
                : 'Sailing schedules, transit times, routing legs, and matched rates appear right here without opening any external tab.'}
            </p>
          </GlassCard>
        )
      ) : viewTab === 'table' ? (
        <GlassCard padding="none" className="overflow-hidden">
          {filteredRows.length === 0 ? (
            <p className="py-8 text-center text-[11px] text-slate-500">
              {lang === 'vi'
                ? 'Chưa có dữ liệu bảng lịch tàu. Nhấn "Check lịch tàu" để tải ngay.'
                : 'No schedule table rows yet. Click "Check Schedules" to load.'}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-100/80 dark:bg-slate-900/80 border-b border-slate-200/80 dark:border-slate-800">
                  <tr>
                    <th className="px-3 py-2.5 font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap">{lang === 'vi' ? 'Hãng tàu' : 'Carrier'}</th>
                    <th className="px-3 py-2.5 font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap">{lang === 'vi' ? 'Tuyến / Service' : 'Service'}</th>
                    <th className="px-3 py-2.5 font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap">{lang === 'vi' ? 'Tàu / Chuyến' : 'Vessel / Voy'}</th>
                    <th className="px-3 py-2.5 font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap">ETD</th>
                    <th className="px-3 py-2.5 font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap">ETA</th>
                    <th className="px-3 py-2.5 font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap text-right">TT</th>
                    <th className="px-3 py-2.5 font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap">{lang === 'vi' ? 'Loại tuyến' : 'Routing'}</th>
                    <th className="px-3 py-2.5 font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800/70">
                  {filteredRows.map((row) => {
                    const isOpen = expandedRowId === row.id;
                    return (
                      <React.Fragment key={row.id}>
                        <tr className="hover:bg-blue-50/40 dark:hover:bg-blue-950/20">
                          <td className="px-3 py-2.5 font-bold text-slate-900 dark:text-white whitespace-nowrap">{row.carrier}</td>
                          <td className="px-3 py-2.5 font-mono text-slate-600 dark:text-slate-300">{row.service}</td>
                          <td className="px-3 py-2.5 font-mono text-slate-700 dark:text-slate-300">{row.vesselVoyage}</td>
                          <td className="px-3 py-2.5 font-mono tabular-nums text-slate-800 dark:text-slate-200 whitespace-nowrap">{row.etd}</td>
                          <td className="px-3 py-2.5 font-mono tabular-nums text-slate-800 dark:text-slate-200 whitespace-nowrap">{row.eta}</td>
                          <td className="px-3 py-2.5 font-mono font-bold text-blue-700 dark:text-blue-400 tabular-nums text-right whitespace-nowrap">
                            {row.transitDays ? `${row.transitDays}d` : row.transitRaw}
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <StatusText
                              label={row.isDirect ? (lang === 'vi' ? 'Direct' : 'Direct') : row.tsHub ? `T/S ${row.tsHub}` : 'T/S'}
                              tone={row.isDirect ? 'success' : 'warning'}
                            />
                          </td>
                          <td className="px-3 py-2.5 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => setExpandedRowId((prev) => (prev === row.id ? null : row.id))}
                              className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                            >
                              {isOpen ? (lang === 'vi' ? 'Ẩn' : 'Hide') : (lang === 'vi' ? 'Chi tiết' : 'Details')}
                            </button>
                          </td>
                        </tr>
                        {isOpen && (
                          <tr className="bg-slate-50/40 dark:bg-slate-900/30">
                            <td colSpan={8} className="px-3 pb-3">
                              {renderJourneyDrawer(row)}
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </GlassCard>
      ) : viewTab === 'internal' ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <GlassCard padding="md" className="space-y-3">
            <h4 className="text-xs font-bold text-slate-900 dark:text-white flex items-center justify-between gap-2">
              <span>{lang === 'vi' ? 'Chuyến tàu / Lô hàng đang chạy' : 'Active Shipments on Lane'}</span>
              <span className="font-mono text-slate-500 tabular-nums">{matchingShipments.length}</span>
            </h4>
            {matchingShipments.length === 0 ? (
              <p className="py-6 text-center text-[11px] text-slate-500">
                {lang === 'vi'
                  ? 'Chưa có lô hàng nội bộ khớp tuyến này.'
                  : 'No active internal shipments match this lane.'}
              </p>
            ) : (
              <div className="divide-y divide-slate-200/70 dark:divide-slate-800">
                {matchingShipments.map((s) => {
                  const etaDays = daysUntil(s.etd);
                  return (
                    <div key={s.id} className="py-3 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-bold text-slate-900 dark:text-white">
                          {s.jobNo} · {s.pol} → {s.pod}
                        </span>
                        <StatusText
                          label={s.status}
                          tone={s.status === 'DELIVERED' || s.status === 'CLOSED' ? 'success' : 'info'}
                        />
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-300">
                        {s.carrierName} · <span className="font-mono font-semibold">{s.vesselOrFlight} / {s.voyageNo}</span>
                      </p>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10.5px] text-slate-500 font-mono tabular-nums">
                        <span>ETD: {s.etd}</span>
                        <span>ETA: {s.eta}</span>
                        {etaDays >= 0 && etaDays <= 30 && (
                          <span className="text-amber-600 dark:text-amber-400 font-semibold">
                            {etaDays === 0 ? (lang === 'vi' ? 'Chạy hôm nay' : 'Sails today') : `${etaDays}d`}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </GlassCard>

          <GlassCard padding="md" className="space-y-3">
            <h4 className="text-xs font-bold text-slate-900 dark:text-white flex items-center justify-between gap-2">
              <span>{lang === 'vi' ? 'Tần suất & Transit Time từ Kho giá' : 'Transit & Frequency from Rate Bank'}</span>
              <span className="font-mono text-slate-500 tabular-nums">{matchingRates.length}</span>
            </h4>
            {matchingRates.length === 0 ? (
              <p className="py-6 text-center text-[11px] text-slate-500">
                {lang === 'vi'
                  ? 'Chưa có biểu giá đường biển khớp tuyến này trong Kho giá.'
                  : 'No ocean cost rates match this lane in the Rate Bank.'}
              </p>
            ) : (
              <div className="divide-y divide-slate-200/70 dark:divide-slate-800">
                {matchingRates.map((r) => {
                  const leftDays = daysUntil(r.validTo);
                  return (
                    <div key={r.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                      <div className="space-y-0.5">
                        <p className="font-bold text-slate-900 dark:text-white">
                          {r.carrierName}{' '}
                          <span className="font-mono font-normal text-[11px] text-slate-500">
                            · {r.containerType || r.mode}
                          </span>
                        </p>
                        <p className="text-[11px] text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                          {r.pol} → {r.pod} · TT {r.transitDays}d · {r.frequency}
                        </p>
                        <p className="text-[10.5px] text-slate-500 tabular-nums">
                          FT: {r.freeTimeDemDet} · {lang === 'vi' ? 'Hiệu lực' : 'Valid'}: {r.validTo}{' '}
                          {leftDays <= 7 && leftDays >= 0 && (
                            <span className="text-amber-600 dark:text-amber-400 font-semibold">
                              ({leftDays}d)
                            </span>
                          )}
                        </p>
                      </div>
                      <span className="font-mono font-bold text-sm text-blue-700 dark:text-blue-400 tabular-nums">
                        {r.baseBuyRate.toLocaleString()} {r.currency}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </GlassCard>
        </div>
      ) : (
        <GlassCard padding="md" className="space-y-3">
          <div className="flex items-center gap-2 pb-2 border-b border-slate-200/70 dark:border-slate-800">
            <Sparkles className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <span className="font-bold text-slate-900 dark:text-white font-mono">
              {result?.pol?.code || pol} → {result?.pod?.code || pod}
            </span>
          </div>
          {result?.summaryText && <SafeScheduleMarkdown content={result.summaryText} />}
        </GlassCard>
      )}

      {/* Subtle collapsible citation footnote (never sends user away as primary workflow) */}
      {result?.sources && result.sources.length > 0 && (
        <div className="px-1">
          <button
            type="button"
            onClick={() => setShowSources((prev) => !prev)}
            className="inline-flex items-center gap-1 text-[10.5px] text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 cursor-pointer"
          >
            {showSources ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            {lang === 'vi'
              ? `Dữ liệu đối chiếu từ ${result.sources.length} nguồn công khai`
              : `Grounded from ${result.sources.length} public source(s)`}
          </button>
          {showSources && (
            <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[10.5px] text-slate-500">
              {result.sources.map((src) => (
                <span key={src.url} className="truncate max-w-[260px]">
                  • {src.title}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      <LocalScheduleBankModal
        open={bankModalOpen}
        onClose={() => {
          setBankModalOpen(false);
          setEditingLocalEntry(null);
        }}
        defaultPol={normalizedPol.code || pol}
        defaultPod={normalizedPod.code || pod}
        defaultCarrier={carrier}
        editingEntry={editingLocalEntry}
        onSaveSingle={handleSaveLocalEntry}
        onImportBatch={handleImportLocalBatch}
        onDelete={handleDeleteLocalEntry}
      />
    </div>
  );
};
