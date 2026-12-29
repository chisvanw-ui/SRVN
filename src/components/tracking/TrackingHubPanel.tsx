import { authenticatedFetch } from '../../lib/apiClient';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Anchor,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  Clock,
  Compass,
  Container,
  Loader2,
  MapPin,
  Navigation,
  PackageSearch,
  Search,
  Ship,
  X,
} from 'lucide-react';
import { useOs } from '../../store/OsContext';
import { validateContainerNumber } from '../../domain/logisticsEngine';
import type { Shipment } from '../../domain/types';
import { GlassCard, PrimaryButton, SecondaryButton, StatusText } from '../ui/GlassPrimitives';

export type TrackingMode = 'vessel' | 'cargo';

interface TrackingHubPanelProps {
  initialMode?: TrackingMode;
  initialVesselQuery?: string;
  initialCargoRef?: string;
  initialCarrier?: string;
  compact?: boolean;
}

interface GroundedSource {
  url: string;
  title: string;
}

interface VesselApiResponse {
  ok: boolean;
  query?: string;
  summaryText?: string;
  coordinates?: { lat: number; lon: number } | null;
  sources?: GroundedSource[];
  elapsedMs?: number;
  searchedAt?: string;
  error?: string;
}

interface CargoApiResponse {
  ok: boolean;
  refNo?: string;
  refType?: string;
  summaryText?: string;
  sources?: GroundedSource[];
  elapsedMs?: number;
  searchedAt?: string;
  error?: string;
}

interface KvRow {
  key: string;
  value: string;
}

interface EventRow {
  col1: string;
  col2: string;
  col3: string;
  col4?: string;
}

// Common BIC 4-letter container owner prefixes (ISO 6346)
const CONTAINER_PREFIX_CARRIERS: Record<string, string> = {
  MSCU: 'MSC (Mediterranean Shipping Co.)',
  MEDU: 'MSC (Mediterranean Shipping Co.)',
  MSMU: 'MSC (Mediterranean Shipping Co.)',
  MAEU: 'Maersk Line',
  MSKU: 'Maersk Line',
  MRKU: 'Maersk Line',
  SUDU: 'Maersk / Hamburg Süd',
  CMAU: 'CMA CGM',
  CMDU: 'CMA CGM',
  ECMU: 'CMA CGM',
  APHU: 'CMA CGM / APL',
  COSU: 'COSCO Shipping Lines',
  CBHU: 'COSCO Shipping Lines',
  CSNU: 'COSCO Shipping Lines',
  OOLU: 'OOCL',
  HLXU: 'Hapag-Lloyd',
  HLCU: 'Hapag-Lloyd',
  UASU: 'Hapag-Lloyd',
  EGLV: 'Evergreen Line',
  EGHU: 'Evergreen Line',
  EISU: 'Evergreen Line',
  EMCU: 'Evergreen Line',
  ONEU: 'ONE (Ocean Network Express)',
  NYKU: 'ONE (NYK)',
  MOLU: 'ONE (MOL)',
  KKFU: 'ONE (K Line)',
  WHLU: 'Wan Hai Lines',
  WHLC: 'Wan Hai Lines',
  YMLU: 'Yang Ming Marine Transport',
  ZIMU: 'ZIM Integrated Shipping',
  ZCSU: 'ZIM Integrated Shipping',
  HDMU: 'HMM',
  HMMU: 'HMM',
  PCIU: 'PIL (Pacific International Lines)',
  SITU: 'SITC Container Lines',
  KMTU: 'KMTC Line',
  SKLU: 'Sinokor',
  TSLU: 'T.S. Lines',
  HALU: 'Hải An Container Lines',
  HATS: 'Hải An Container Lines',
  REGU: 'RCL',
  TCNU: 'Triton Leasing',
  TRHU: 'Triton Leasing',
  TGHU: 'Textainer Leasing',
  BMOU: 'Beacon Leasing',
};

function cleanCell(raw: string): string {
  return (raw || '').replace(/\*\*/g, '').replace(/`/g, '').trim();
}

function parseMarkdownTables(content: string): {
  kvRows: KvRow[];
  eventRows: EventRow[];
  notes: string[];
} {
  const kvRows: KvRow[] = [];
  const eventRows: EventRow[] = [];
  const notes: string[] = [];

  if (!content) return { kvRows, eventRows, notes };
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  let i = 0;
  let tableCount = 0;

  while (i < lines.length) {
    const line = lines[i].trim();
    if (!line) {
      i += 1;
      continue;
    }

    if (line.startsWith('|') && i + 1 < lines.length && /^\|[\s:|-]+\|/.test(lines[i + 1].trim())) {
      const headers = line
        .split('|')
        .slice(1, -1)
        .map((c) => cleanCell(c));
      i += 2;
      const body: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        body.push(
          lines[i]
            .trim()
            .split('|')
            .slice(1, -1)
            .map((c) => cleanCell(c))
        );
        i += 1;
      }

      if (tableCount === 0 && headers.length === 2) {
        body.forEach((r) => {
          if (r[0]) kvRows.push({ key: r[0], value: r[1] || '—' });
        });
      } else {
        body.forEach((r) => {
          if (r[0] || r[1] || r[2]) {
            eventRows.push({
              col1: r[0] || '—',
              col2: r[1] || '—',
              col3: r[2] || '—',
              col4: r[3],
            });
          }
        });
      }
      tableCount += 1;
      continue;
    }

    if (/^[-*•]\s+/.test(line)) {
      notes.push(cleanCell(line.replace(/^[-*•]\s+/, '')));
    }
    i += 1;
  }

  return { kvRows, eventRows, notes };
}

function detectRefKind(raw: string): {
  kind: 'CONTAINER' | 'BL' | 'BOOKING' | 'JOB' | 'UNKNOWN';
  validIso: boolean;
  ownerCarrier?: string;
} {
  const clean = raw.trim().toUpperCase().replace(/\s+/g, '');
  if (!clean) return { kind: 'UNKNOWN', validIso: false };
  if (/^SR-|^JOB-/i.test(clean)) return { kind: 'JOB', validIso: false };
  if (/^[A-Z]{4}\d{7}$/.test(clean)) {
    const prefix = clean.slice(0, 4);
    return {
      kind: 'CONTAINER',
      validIso: validateContainerNumber(clean),
      ownerCarrier: CONTAINER_PREFIX_CARRIERS[prefix],
    };
  }
  if (/^BKG|^BK|^\d{9,12}$/.test(clean)) return { kind: 'BOOKING', validIso: false };
  if (/^(MBL|HBL|MAEU|MSCU|OOLU|COSU|HLCU|EGLV|ONEY|CMDU|WHLC|YMLU)/.test(clean)) {
    return { kind: 'BL', validIso: false };
  }
  return { kind: 'UNKNOWN', validIso: false };
}

function renderVesselMiniPlot(lat: number, lon: number, label: string) {
  // Simple equirectangular world grid projection inside pure SVG (zero external tiles/tabs)
  const width = 420;
  const height = 160;
  const x = ((lon + 180) / 360) * width;
  const y = ((90 - lat) / 180) * height;
  return (
    <div className="rounded-xl bg-slate-900 text-slate-100 p-3 border border-slate-700/80 space-y-2">
      <div className="flex items-center justify-between text-[11px]">
        <span className="inline-flex items-center gap-1.5 font-semibold text-sky-300">
          <Compass className="w-3.5 h-3.5" />
          AIS Coordinate Plot
        </span>
        <span className="font-mono tabular-nums text-slate-300">
          {lat.toFixed(4)}°, {lon.toFixed(4)}°
        </span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-36 rounded-lg bg-slate-950/90 border border-slate-800"
        role="img"
        aria-label={`Vessel position ${lat}, ${lon}`}
      >
        {/* Latitude / Longitude grid */}
        {[40, 80, 120].map((gy) => (
          <line key={`hy-${gy}`} x1={0} y1={gy} x2={width} y2={gy} stroke="#1e293b" strokeWidth={1} strokeDasharray="3 3" />
        ))}
        {[70, 140, 210, 280, 350].map((gx) => (
          <line key={`vx-${gx}`} x1={gx} y1={0} x2={gx} y2={height} stroke="#1e293b" strokeWidth={1} strokeDasharray="3 3" />
        ))}
        {/* Equator & Prime Meridian */}
        <line x1={0} y1={80} x2={width} y2={80} stroke="#334155" strokeWidth={1} />
        <line x1={210} y1={0} x2={210} y2={height} stroke="#334155" strokeWidth={1} />
        {/* Radar pulse rings */}
        <circle cx={x} cy={y} r={14} fill="rgba(56, 189, 248, 0.14)" stroke="rgba(56, 189, 248, 0.45)" strokeWidth={1} />
        <circle cx={x} cy={y} r={7} fill="rgba(56, 189, 248, 0.28)" />
        <circle cx={x} cy={y} r={3.5} fill="#38bdf8" />
        <text
          x={Math.min(width - 96, Math.max(8, x + 12))}
          y={Math.max(16, y - 6)}
          fill="#e2e8f0"
          fontSize="10"
          fontFamily="monospace"
        >
          {label.slice(0, 18)}
        </text>
      </svg>
    </div>
  );
}

export const TrackingHubPanel: React.FC<TrackingHubPanelProps> = ({
  initialMode = 'vessel',
  initialVesselQuery = '',
  initialCargoRef = '',
  initialCarrier = 'ALL',
  compact = false,
}) => {
  const { state, lang } = useOs();
  const [mode, setMode] = useState<TrackingMode>(initialMode);

  // Vessel state
  const [vesselQuery, setVesselQuery] = useState(initialVesselQuery);
  const [vesselCarrier, setVesselCarrier] = useState(initialCarrier || 'ALL');
  const [vesselLoading, setVesselLoading] = useState(false);
  const [vesselError, setVesselError] = useState('');
  const [vesselResult, setVesselResult] = useState<VesselApiResponse | null>(null);
  const [showVesselSources, setShowVesselSources] = useState(false);

  // Cargo state
  const [cargoRef, setCargoRef] = useState(initialCargoRef);
  const [cargoCarrier, setCargoCarrier] = useState(initialCarrier || 'ALL');
  const [cargoLoading, setCargoLoading] = useState(false);
  const [cargoError, setCargoError] = useState('');
  const [cargoResult, setCargoResult] = useState<CargoApiResponse | null>(null);
  const [showCargoSources, setShowCargoSources] = useState(false);

  const [elapsedLiveMs, setElapsedLiveMs] = useState(0);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);
  useEffect(() => {
    if (initialVesselQuery) setVesselQuery(initialVesselQuery);
  }, [initialVesselQuery]);
  useEffect(() => {
    if (initialCargoRef) setCargoRef(initialCargoRef);
  }, [initialCargoRef]);
  useEffect(() => {
    if (initialCarrier) {
      setVesselCarrier(initialCarrier);
      setCargoCarrier(initialCarrier);
    }
  }, [initialCarrier]);

  const isLoading = vesselLoading || cargoLoading;
  useEffect(() => {
    if (!isLoading) {
      setElapsedLiveMs(0);
      return;
    }
    const start = Date.now();
    const id = window.setInterval(() => setElapsedLiveMs(Date.now() - start), 100);
    return () => window.clearInterval(id);
  }, [isLoading]);

  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  const oceanCarriers = useMemo(
    () => state.carriers.filter((c) => c.type === 'OCEAN'),
    [state.carriers]
  );

  // Quick vessel chips from active ocean shipments
  const quickVessels = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{ name: string; carrier: string }> = [];
    for (const s of state.shipments) {
      if (s.mode === 'TRUCKING' || s.mode === 'INLAND') continue;
      const v = (s.vesselOrFlight || '').trim();
      if (!v || seen.has(v.toUpperCase())) continue;
      seen.add(v.toUpperCase());
      list.push({ name: v, carrier: s.carrierName });
    }
    return list.slice(0, 6);
  }, [state.shipments]);

  // Quick cargo chips from active shipments (container / MBL / job)
  const quickCargoRefs = useMemo(() => {
    const list: Array<{ ref: string; label: string }> = [];
    for (const s of state.shipments.slice(0, 6)) {
      if (s.containers[0]?.containerNo) {
        list.push({ ref: s.containers[0].containerNo, label: s.jobNo });
      } else if (s.mblOrMawb) {
        list.push({ ref: s.mblOrMawb, label: s.jobNo });
      }
    }
    return list;
  }, [state.shipments]);

  // Instant internal shipment matches for VESSEL
  const matchedVesselShipments = useMemo(() => {
    const q = vesselQuery.trim().toLowerCase();
    if (!q) return state.shipments.filter((s) => s.mode === 'OCEAN_FCL' || s.mode === 'OCEAN_LCL').slice(0, 5);
    return state.shipments.filter(
      (s) =>
        (s.mode === 'OCEAN_FCL' || s.mode === 'OCEAN_LCL') &&
        (s.vesselOrFlight.toLowerCase().includes(q) || s.voyageNo.toLowerCase().includes(q))
    );
  }, [state.shipments, vesselQuery]);

  // Instant internal shipment match for CARGO (0ms!)
  const matchedCargoShipments: Shipment[] = useMemo(() => {
    const q = cargoRef.trim().toUpperCase().replace(/\s+/g, '');
    if (!q) return [];
    return state.shipments.filter((s) => {
      if (s.jobNo.toUpperCase().includes(q)) return true;
      if (s.bookingNo.toUpperCase().includes(q)) return true;
      if (s.mblOrMawb.toUpperCase().includes(q)) return true;
      if (s.hblOrHawb.toUpperCase().includes(q)) return true;
      return s.containers.some((c) => c.containerNo.toUpperCase().includes(q));
    });
  }, [cargoRef, state.shipments]);

  const cargoMeta = useMemo(() => detectRefKind(cargoRef), [cargoRef]);
  const parsedVessel = useMemo(
    () => parseMarkdownTables(vesselResult?.summaryText || ''),
    [vesselResult?.summaryText]
  );
  const parsedCargo = useMemo(
    () => parseMarkdownTables(cargoResult?.summaryText || ''),
    [cargoResult?.summaryText]
  );

  const handleTrackVessel = async (e?: React.FormEvent, overrideQuery?: string) => {
    if (e) e.preventDefault();
    const targetQuery = (overrideQuery ?? vesselQuery).trim();
    if (!targetQuery) {
      setVesselError(
        lang === 'vi' ? 'Vui lòng nhập tên tàu, số IMO hoặc MMSI.' : 'Please enter a vessel name, IMO, or MMSI.'
      );
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setVesselLoading(true);
    setVesselError('');
    setShowVesselSources(false);

    try {
      const res = await authenticatedFetch('/api/tracking/vessel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({ query: targetQuery, carrier: vesselCarrier, lang }),
      });
      const data = (await res.json()) as VesselApiResponse;
      if (!res.ok || !data.ok) {
        setVesselError(data.error || (lang === 'vi' ? 'Không thể tracking tàu lúc này.' : 'Vessel tracking failed.'));
        return;
      }
      setVesselResult(data);
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setVesselError(
        lang === 'vi' ? 'Không thể kết nối máy chủ tracking tàu.' : 'Unable to reach vessel tracking endpoint.'
      );
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setVesselLoading(false);
    }
  };

  const handleTrackCargo = async (e?: React.FormEvent, overrideRef?: string) => {
    if (e) e.preventDefault();
    const targetRef = (overrideRef ?? cargoRef).trim().toUpperCase();
    if (!targetRef) {
      setCargoError(
        lang === 'vi' ? 'Vui lòng nhập số Container, B/L hoặc Booking No.' : 'Please enter a Container, B/L, or Booking No.'
      );
      return;
    }

    const internalMatch = matchedCargoShipments[0];
    const detected = detectRefKind(targetRef);

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setCargoLoading(true);
    setCargoError('');
    setShowCargoSources(false);

    try {
      const res = await authenticatedFetch('/api/tracking/cargo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          refNo: targetRef,
          refType: detected.kind === 'CONTAINER' ? 'CONTAINER' : detected.kind === 'BOOKING' ? 'BOOKING' : detected.kind === 'BL' ? 'BL' : 'AUTO',
          carrier: internalMatch?.carrierName || cargoCarrier,
          pol: internalMatch?.pol || '',
          pod: internalMatch?.pod || '',
          lang,
        }),
      });
      const data = (await res.json()) as CargoApiResponse;
      if (!res.ok || !data.ok) {
        setCargoError(data.error || (lang === 'vi' ? 'Không thể tracking hàng trực tuyến lúc này.' : 'Cargo tracking failed.'));
        return;
      }
      setCargoResult(data);
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setCargoError(
        lang === 'vi' ? 'Không thể kết nối máy chủ tracking hàng.' : 'Unable to reach cargo tracking endpoint.'
      );
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setCargoLoading(false);
    }
  };

  const handleCancel = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setVesselLoading(false);
    setCargoLoading(false);
  };

  const jumpToVesselFromShipment = (s: Shipment) => {
    setVesselQuery(s.vesselOrFlight);
    setVesselCarrier(s.carrierName);
    setMode('vessel');
    handleTrackVessel(undefined, s.vesselOrFlight);
  };

  return (
    <div className="space-y-4 text-xs">
      {/* Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex p-1 rounded-xl bg-slate-200/75 dark:bg-slate-800/85 gap-1">
          <button
            type="button"
            onClick={() => setMode('vessel')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
              mode === 'vessel'
                ? 'bg-white dark:bg-slate-950 text-blue-700 dark:text-blue-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <Navigation className="w-3.5 h-3.5" />
            {lang === 'vi' ? 'Tracking Tàu (Vessel)' : 'Vessel Tracking'}
          </button>
          <button
            type="button"
            onClick={() => setMode('cargo')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
              mode === 'cargo'
                ? 'bg-white dark:bg-slate-950 text-blue-700 dark:text-blue-400 shadow-sm'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <PackageSearch className="w-3.5 h-3.5" />
            {lang === 'vi' ? 'Tracking Hàng / Container' : 'Cargo Tracking'}
          </button>
        </div>

        {(mode === 'vessel' ? vesselResult?.elapsedMs : cargoResult?.elapsedMs) && (
          <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 tabular-nums">
            <Clock className="w-3.5 h-3.5" />
            {(((mode === 'vessel' ? vesselResult?.elapsedMs : cargoResult?.elapsedMs) || 0) / 1000).toFixed(1)}s
          </span>
        )}
      </div>

      {/* ================= VESSEL TRACKING ================= */}
      {mode === 'vessel' && (
        <div className="space-y-4">
          <GlassCard padding={compact ? 'sm' : 'md'} className="space-y-3">
            <form onSubmit={handleTrackVessel} className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
              <div className="md:col-span-6">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'vi' ? 'Tên tàu / Số IMO / MMSI *' : 'Vessel Name / IMO / MMSI *'}
                </label>
                <div className="relative">
                  <Ship className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    value={vesselQuery}
                    onChange={(e) => setVesselQuery(e.target.value)}
                    placeholder={lang === 'vi' ? 'VD: MSC AURORA, MAERSK EINDHOVEN, IMO 9811000...' : 'e.g. MSC AURORA, MAERSK EINDHOVEN, IMO 9811000...'}
                    className="w-full pl-9 pr-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>
              <div className="md:col-span-3">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'vi' ? 'Hãng tàu (tùy chọn)' : 'Carrier (optional)'}
                </label>
                <select
                  value={vesselCarrier}
                  onChange={(e) => setVesselCarrier(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="ALL">{lang === 'vi' ? 'Tất cả hãng tàu' : 'All Carriers'}</option>
                  {oceanCarriers.map((c) => (
                    <option key={c.id} value={c.name}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-3 flex items-center justify-end gap-1.5">
                {vesselLoading && (
                  <SecondaryButton size="sm" type="button" onClick={handleCancel}>
                    <X className="w-3.5 h-3.5" />
                    {lang === 'vi' ? 'Hủy' : 'Cancel'}
                  </SecondaryButton>
                )}
                <PrimaryButton size="sm" type="submit" disabled={vesselLoading || !vesselQuery.trim()} className="w-full md:w-auto justify-center">
                  {vesselLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                  {vesselLoading
                    ? `${(elapsedLiveMs / 1000).toFixed(1)}s`
                    : lang === 'vi' ? 'Tracking tàu' : 'Track Vessel'}
                </PrimaryButton>
              </div>
            </form>

            {quickVessels.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10.5px] text-slate-400">
                  {lang === 'vi' ? 'Tàu nội bộ:' : 'Active vessels:'}
                </span>
                {quickVessels.map((v) => (
                  <button
                    key={v.name}
                    type="button"
                    onClick={() => {
                      setVesselQuery(v.name);
                      setVesselCarrier(v.carrier);
                    }}
                    className="px-2 py-1 rounded-lg bg-slate-100/90 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700 text-[10.5px] font-mono font-semibold text-slate-700 dark:text-slate-200 hover:border-blue-400 hover:text-blue-600 transition cursor-pointer"
                  >
                    {v.name}
                  </button>
                ))}
              </div>
            )}
          </GlassCard>

          {vesselError && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{vesselError}</span>
            </div>
          )}

          {vesselLoading ? (
            <GlassCard padding="md" className="py-10 flex flex-col items-center justify-center gap-2 text-slate-500">
              <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
              <p className="font-medium text-slate-700 dark:text-slate-200">
                {lang === 'vi' ? `Đang định vị AIS cho tàu "${vesselQuery}"...` : `Looking up AIS position for "${vesselQuery}"...`}
              </p>
              <p className="text-[11px] tabular-nums">{(elapsedLiveMs / 1000).toFixed(1)}s</p>
            </GlassCard>
          ) : vesselResult && parsedVessel.kvRows.length > 0 ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-7 space-y-3">
                <GlassCard padding="md" className="space-y-3">
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/70 dark:border-slate-800">
                    <h4 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                      <Ship className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                      {vesselResult.query}
                    </h4>
                    <StatusText label={lang === 'vi' ? 'AIS Trực tuyến' : 'AIS Grounded'} tone="info" />
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {parsedVessel.kvRows.map((row, idx) => (
                      <div key={idx} className="p-2 rounded-xl bg-slate-50/80 dark:bg-slate-900/60 border border-slate-200/60 dark:border-slate-800">
                        <p className="text-[10px] text-slate-400 uppercase">{row.key}</p>
                        <p className="mt-0.5 font-semibold text-slate-900 dark:text-white tabular-nums break-words">
                          {row.value}
                        </p>
                      </div>
                    ))}
                  </div>
                  {parsedVessel.notes.length > 0 && (
                    <ul className="space-y-1 pl-4 list-disc text-[11px] text-slate-600 dark:text-slate-300 pt-1">
                      {parsedVessel.notes.map((n, i) => <li key={i}>{n}</li>)}
                    </ul>
                  )}
                </GlassCard>
              </div>

              <div className="lg:col-span-5 space-y-3">
                {vesselResult.coordinates ? (
                  renderVesselMiniPlot(vesselResult.coordinates.lat, vesselResult.coordinates.lon, vesselResult.query || '')
                ) : (
                  <GlassCard padding="sm" className="flex items-center gap-2.5 text-[11px] text-slate-500">
                    <Compass className="w-4 h-4 text-slate-400 shrink-0" />
                    <span>
                      {lang === 'vi'
                        ? 'Tọa độ Lat/Lon chi tiết chưa có trong nguồn công khai cho tàu này.'
                        : 'Live decimal Lat/Lon coordinates were not publicly reported for this vessel.'}
                    </span>
                  </GlassCard>
                )}

                <GlassCard padding="md" className="space-y-2">
                  <h4 className="font-bold text-xs text-slate-900 dark:text-white">
                    {lang === 'vi' ? 'Lịch sử cảng gần đây' : 'Recent Port Calls'}
                  </h4>
                  {parsedVessel.eventRows.length === 0 ? (
                    <p className="text-[11px] text-slate-500">{lang === 'vi' ? 'Chưa có dữ liệu cảng công khai.' : 'No public port calls found.'}</p>
                  ) : (
                    <div className="divide-y divide-slate-200/70 dark:divide-slate-800">
                      {parsedVessel.eventRows.map((ev, idx) => (
                        <div key={idx} className="py-2 flex items-start justify-between gap-2 text-[11px]">
                          <div>
                            <p className="font-semibold text-slate-900 dark:text-white">{ev.col1}</p>
                            <p className="text-slate-500 font-mono tabular-nums">{ev.col2}</p>
                          </div>
                          <span className="text-slate-600 dark:text-slate-300 text-right">{ev.col3}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </GlassCard>
              </div>
            </div>
          ) : !vesselLoading && !vesselError && (
            <GlassCard padding="md" className="py-8 flex flex-col items-center text-center gap-2 text-slate-500">
              <Navigation className="w-6 h-6 text-slate-300 dark:text-slate-600" />
              <p className="font-semibold text-slate-700 dark:text-slate-200">
                {lang === 'vi' ? 'Nhập tên tàu, IMO hoặc MMSI để kiểm tra vị trí trực tiếp' : 'Enter a vessel name, IMO, or MMSI to track'}
              </p>
            </GlassCard>
          )}

          {/* Internal Shipments carrying cargo on this vessel */}
          <GlassCard padding="md" className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h4 className="font-bold text-xs text-slate-900 dark:text-white">
                {lang === 'vi' ? 'Lô hàng nội bộ gắn trên tàu này' : 'Internal Shipments on Vessel'}
              </h4>
              <span className="font-mono text-[11px] text-slate-500 tabular-nums">{matchedVesselShipments.length}</span>
            </div>
            {matchedVesselShipments.length === 0 ? (
              <p className="text-[11px] text-slate-500 py-2">
                {lang === 'vi' ? 'Không có lô hàng nội bộ nào trùng tên tàu đang tìm.' : 'No internal shipments match this vessel.'}
              </p>
            ) : (
              <div className="divide-y divide-slate-200/70 dark:divide-slate-800">
                {matchedVesselShipments.map((s) => (
                  <div key={s.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <p className="font-mono font-bold text-slate-900 dark:text-white">
                        {s.jobNo} · {s.vesselOrFlight} / {s.voyageNo}
                      </p>
                      <p className="text-[11px] text-slate-600 dark:text-slate-300">
                        {s.customerName} · {s.pol} → {s.pod} · {s.carrierName}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                        ETD {s.etd} · ETA {s.eta}
                      </span>
                      <StatusText label={s.status} tone={s.status === 'DELIVERED' || s.status === 'CLOSED' ? 'success' : 'info'} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </GlassCard>

          {vesselResult?.sources && vesselResult.sources.length > 0 && (
            <div className="px-1">
              <button
                type="button"
                onClick={() => setShowVesselSources((p) => !p)}
                className="inline-flex items-center gap-1 text-[10.5px] text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 cursor-pointer"
              >
                {showVesselSources ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                {lang === 'vi' ? `Nguồn AIS tham chiếu (${vesselResult.sources.length})` : `AIS Reference Sources (${vesselResult.sources.length})`}
              </button>
              {showVesselSources && (
                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[10.5px] text-slate-500">
                  {vesselResult.sources.map((src) => (
                    <span key={src.url}>• {src.title}</span>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ================= CARGO / CONTAINER TRACKING ================= */}
      {mode === 'cargo' && (
        <div className="space-y-4">
          <GlassCard padding={compact ? 'sm' : 'md'} className="space-y-3">
            <form onSubmit={handleTrackCargo} className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
              <div className="md:col-span-6">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'vi' ? 'Số Container / B/L / Booking / Job No *' : 'Container / B/L / Booking / Job No *'}
                </label>
                <div className="relative">
                  <Container className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    value={cargoRef}
                    onChange={(e) => setCargoRef(e.target.value.toUpperCase())}
                    placeholder="VD: MSCU4829104, MBL..., SR-2026-..."
                    className="w-full pl-9 pr-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-xs uppercase focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                {cargoRef.trim() && (
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-[10.5px]">
                    <span className="text-slate-500">
                      {lang === 'vi' ? 'Loại:' : 'Detected:'} <strong>{cargoMeta.kind}</strong>
                    </span>
                    {cargoMeta.kind === 'CONTAINER' && (
                      <span className={cargoMeta.validIso ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-amber-600 dark:text-amber-400 font-semibold'}>
                        {cargoMeta.validIso ? 'ISO 6346 ✓' : (lang === 'vi' ? 'Sai số kiểm tra ISO 6346' : 'Invalid ISO 6346 check digit')}
                      </span>
                    )}
                    {cargoMeta.ownerCarrier && (
                      <span className="text-blue-600 dark:text-blue-400 font-medium">
                        {cargoMeta.ownerCarrier}
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div className="md:col-span-3">
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'vi' ? 'Hãng tàu (tùy chọn)' : 'Carrier (optional)'}
                </label>
                <select
                  value={cargoCarrier}
                  onChange={(e) => setCargoCarrier(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="ALL">{lang === 'vi' ? 'Tự nhận diện' : 'Auto-detect'}</option>
                  {oceanCarriers.map((c) => (
                    <option key={c.id} value={c.name}>{c.name}</option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-3 flex items-center justify-end gap-1.5">
                {cargoLoading && (
                  <SecondaryButton size="sm" type="button" onClick={handleCancel}>
                    <X className="w-3.5 h-3.5" />
                    {lang === 'vi' ? 'Hủy' : 'Cancel'}
                  </SecondaryButton>
                )}
                <PrimaryButton size="sm" type="submit" disabled={cargoLoading || !cargoRef.trim()} className="w-full md:w-auto justify-center">
                  {cargoLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                  {cargoLoading
                    ? `${(elapsedLiveMs / 1000).toFixed(1)}s`
                    : lang === 'vi' ? 'Tracking hàng' : 'Track Cargo'}
                </PrimaryButton>
              </div>
            </form>

            {quickCargoRefs.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10.5px] text-slate-400">
                  {lang === 'vi' ? 'Mã nội bộ:' : 'Quick refs:'}
                </span>
                {quickCargoRefs.map((item) => (
                  <button
                    key={`${item.label}-${item.ref}`}
                    type="button"
                    onClick={() => setCargoRef(item.ref)}
                    className="px-2 py-1 rounded-lg bg-slate-100/90 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700 text-[10.5px] font-mono font-semibold text-slate-700 dark:text-slate-200 hover:border-blue-400 hover:text-blue-600 transition cursor-pointer"
                  >
                    {item.ref}
                  </button>
                ))}
              </div>
            )}
          </GlassCard>

          {/* INSTANT INTERNAL MATCH (0ms latency) */}
          {matchedCargoShipments.length > 0 && (
            <div className="space-y-3">
              {matchedCargoShipments.map((s) => {
                const doneCount = s.milestones.filter((m) => m.completed).length;
                const progressPct = s.milestones.length > 0 ? Math.round((doneCount / s.milestones.length) * 100) : 0;
                return (
                  <GlassCard key={s.id} padding="md" className="space-y-3 border-blue-300/70 dark:border-blue-800/70">
                    <div className="flex flex-wrap items-start justify-between gap-2 pb-2 border-b border-slate-200/70 dark:border-slate-800">
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold text-sm text-slate-900 dark:text-white">{s.jobNo}</span>
                          <StatusText label={lang === 'vi' ? 'Khớp nội bộ' : 'Internal Match'} tone="success" />
                          <StatusText label={s.status} tone={s.status === 'DELIVERED' || s.status === 'CLOSED' ? 'success' : 'info'} />
                        </div>
                        <p className="text-[11px] text-slate-600 dark:text-slate-300">
                          {s.customerName} · {s.carrierName} · B/L: <span className="font-mono font-semibold">{s.mblOrMawb}</span> · Booking: <span className="font-mono">{s.bookingNo}</span>
                        </p>
                      </div>
                      {(s.mode === 'OCEAN_FCL' || s.mode === 'OCEAN_LCL') && s.vesselOrFlight && (
                        <SecondaryButton size="sm" type="button" onClick={() => jumpToVesselFromShipment(s)}>
                          <Navigation className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                          {lang === 'vi' ? `Tracking tàu ${s.vesselOrFlight}` : `Track ${s.vesselOrFlight}`}
                        </SecondaryButton>
                      )}
                    </div>

                    {/* Route & Progress Bar */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                        <span className="inline-flex items-center gap-1 font-bold text-slate-900 dark:text-white">
                          <MapPin className="w-3.5 h-3.5 text-blue-600" /> {s.pol} (ETD {s.etd})
                        </span>
                        <span className="text-blue-700 dark:text-blue-400 font-semibold">{progressPct}%</span>
                        <span className="inline-flex items-center gap-1 font-bold text-slate-900 dark:text-white">
                          {s.pod} (ETA {s.eta}) <Anchor className="w-3.5 h-3.5 text-emerald-600" />
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-blue-600 to-emerald-500 transition-all duration-300"
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>
                    </div>

                    {/* Milestones Timeline */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                      {s.milestones.map((m) => (
                        <div
                          key={m.id}
                          className={`p-2 rounded-xl border text-[11px] flex items-start gap-2 ${
                            m.completed
                              ? 'bg-emerald-50/55 dark:bg-emerald-950/20 border-emerald-200/80 dark:border-emerald-900/50'
                              : 'bg-slate-50/60 dark:bg-slate-900/40 border-slate-200/70 dark:border-slate-800'
                          }`}
                        >
                          {m.completed ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                          ) : (
                            <Circle className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                          )}
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900 dark:text-white truncate">{m.label}</p>
                            <p className="text-[10px] text-slate-500 font-mono tabular-nums">
                              {m.actualDate || m.plannedDate} · {m.location}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Containers List */}
                    {s.containers.length > 0 && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {s.containers.map((c) => (
                          <div
                            key={c.id}
                            className="px-2.5 py-1.5 rounded-lg bg-slate-100/90 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[11px] font-mono tabular-nums"
                          >
                            <strong className="text-slate-900 dark:text-white">{c.containerNo}</strong> · {c.type} · Seal: {c.sealNo} · VGM {c.vgmKg.toLocaleString()}kg
                          </div>
                        ))}
                      </div>
                    )}
                  </GlassCard>
                );
              })}
            </div>
          )}

          {cargoError && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{cargoError}</span>
            </div>
          )}

          {cargoLoading ? (
            <GlassCard padding="md" className="py-8 flex flex-col items-center justify-center gap-2 text-slate-500">
              <Loader2 className="w-5 h-5 animate-spin text-blue-600" />
              <p className="font-medium text-slate-700 dark:text-slate-200">
                {lang === 'vi' ? `Đang tra cứu dữ liệu công khai cho mã ${cargoRef}...` : `Checking public tracking data for ${cargoRef}...`}
              </p>
            </GlassCard>
          ) : cargoResult && parsedCargo.kvRows.length > 0 ? (
            <GlassCard padding="md" className="space-y-3">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/70 dark:border-slate-800">
                <h4 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                  <PackageSearch className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  {lang === 'vi' ? `Kết quả tra cứu trực tuyến — ${cargoResult.refNo}` : `Public Lookup — ${cargoResult.refNo}`}
                </h4>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {parsedCargo.kvRows.map((r, i) => (
                  <div key={i} className="p-2 rounded-xl bg-slate-50/80 dark:bg-slate-900/60 border border-slate-200/60 dark:border-slate-800">
                    <p className="text-[10px] text-slate-400 uppercase">{r.key}</p>
                    <p className="mt-0.5 font-semibold text-slate-900 dark:text-white break-words">{r.value}</p>
                  </div>
                ))}
              </div>
              {parsedCargo.eventRows.length > 0 && (
                <div className="overflow-x-auto rounded-xl border border-slate-200/80 dark:border-slate-800">
                  <table className="w-full text-left text-[11px] border-collapse">
                    <thead className="bg-slate-100/80 dark:bg-slate-900/80">
                      <tr>
                        <th className="px-3 py-2 font-semibold">{lang === 'vi' ? 'Thời gian' : 'Time'}</th>
                        <th className="px-3 py-2 font-semibold">{lang === 'vi' ? 'Địa điểm' : 'Location'}</th>
                        <th className="px-3 py-2 font-semibold">{lang === 'vi' ? 'Sự kiện' : 'Event'}</th>
                        <th className="px-3 py-2 font-semibold">{lang === 'vi' ? 'Ghi chú' : 'Notes'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800">
                      {parsedCargo.eventRows.map((ev, idx) => (
                        <tr key={idx}>
                          <td className="px-3 py-2 font-mono tabular-nums">{ev.col1}</td>
                          <td className="px-3 py-2">{ev.col2}</td>
                          <td className="px-3 py-2 font-medium text-slate-900 dark:text-white">{ev.col3}</td>
                          <td className="px-3 py-2 text-slate-500">{ev.col4 || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {parsedCargo.notes.length > 0 && (
                <ul className="space-y-1 pl-4 list-disc text-[11px] text-slate-600 dark:text-slate-300">
                  {parsedCargo.notes.map((n, i) => <li key={i}>{n}</li>)}
                </ul>
              )}
            </GlassCard>
          ) : matchedCargoShipments.length === 0 && !cargoLoading && !cargoError && (
            <GlassCard padding="md" className="py-8 flex flex-col items-center text-center gap-2 text-slate-500">
              <Container className="w-6 h-6 text-slate-300 dark:text-slate-600" />
              <p className="font-semibold text-slate-700 dark:text-slate-200">
                {lang === 'vi'
                  ? 'Nhập số Container, B/L, Booking hoặc Job No để xem hành trình ngay trong phần mềm'
                  : 'Enter a Container, B/L, Booking, or Job No to track right inside the app'}
              </p>
              <p className="text-[11px] max-w-md">
                {lang === 'vi'
                  ? 'Tự động khớp tức thì với lô hàng nội bộ (mốc hành trình, Seal, VGM) và hỗ trợ tra cứu công khai cho mã bên ngoài.'
                  : 'Matches internal shipments instantaneously with milestones, Seal, and VGM, plus live public lookup for external references.'}
              </p>
            </GlassCard>
          )}

          {cargoResult?.sources && cargoResult.sources.length > 0 && (
            <div className="px-1">
              <button
                type="button"
                onClick={() => setShowCargoSources((p) => !p)}
                className="inline-flex items-center gap-1 text-[10.5px] text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 cursor-pointer"
              >
                {showCargoSources ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                {lang === 'vi' ? `Nguồn tham chiếu (${cargoResult.sources.length})` : `Reference Sources (${cargoResult.sources.length})`}
              </button>
              {showCargoSources && (
                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[10.5px] text-slate-500">
                  {cargoResult.sources.map((src) => (
                    <span key={src.url}>• {src.title}</span>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
