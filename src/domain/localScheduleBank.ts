import { normalizePortCode } from './portNormalizer.ts';

export interface LocalScheduleEntry {
  id: string;
  carrier: string;
  service: string;
  vesselVoyage: string;
  pol: string;
  pod: string;
  etd: string;
  eta: string;
  transitDays: number | null;
  isDirect: boolean;
  tsHub: string;
  cyCutoff: string;
  siCutoff: string;
  notes: string;
  updatedAt: string;
}

export const LOCAL_SCHEDULE_STORAGE_KEY = 'sunrise_local_schedules_v1';

export interface CarrierPortalLink {
  id: string;
  name: string;
  shortName: string;
  scheduleUrl: string;
}

export const CARRIER_PORTAL_LINKS: CarrierPortalLink[] = [
  { id: 'maersk', name: 'Maersk', shortName: 'MAERSK', scheduleUrl: 'https://www.maersk.com/schedules/' },
  { id: 'msc', name: 'MSC', shortName: 'MSC', scheduleUrl: 'https://www.msc.com/en/search-a-schedule' },
  { id: 'cmacgm', name: 'CMA CGM', shortName: 'CMA CGM', scheduleUrl: 'https://www.cma-cgm.com/ebusiness/schedules' },
  { id: 'one', name: 'ONE (Ocean Network Express)', shortName: 'ONE', scheduleUrl: 'https://ecomm.one-line.com/one-ecom/schedule/point-to-point-schedule' },
  { id: 'pil', name: 'PIL (Pacific International Lines)', shortName: 'PIL', scheduleUrl: 'https://www.pilship.com/en--/120.html' },
  { id: 'evergreen', name: 'Evergreen', shortName: 'EMC', scheduleUrl: 'https://ss.shipmentlink.com/tvs2/jsp/TVS2_InteractiveSchedule.jsp' },
  { id: 'hapag', name: 'Hapag-Lloyd', shortName: 'HPL', scheduleUrl: 'https://www.hapag-lloyd.com/en/online-business/schedule/interactive-schedule.html' },
  { id: 'cosco', name: 'COSCO Shipping', shortName: 'COSCO', scheduleUrl: 'https://elines.coscoshipping.com/ebusiness/sailingSchedule/searchByCity' },
  { id: 'yangming', name: 'Yang Ming', shortName: 'YML', scheduleUrl: 'https://www.yangming.com/e-service/schedule/PointToPoint.aspx' },
  { id: 'wanhai', name: 'Wan Hai Lines', shortName: 'WHL', scheduleUrl: 'https://www.wanhai.com/views/skd/SkdByPort.xhtml' },
  { id: 'sitc', name: 'SITC', shortName: 'SITC', scheduleUrl: 'https://www.sitc.com/' },
  { id: 'kmtc', name: 'KMTC', shortName: 'KMTC', scheduleUrl: 'https://www.ekmtc.com/index.html#/schedule/search' },
];

export function loadLocalSchedules(): LocalScheduleEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_SCHEDULE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is LocalScheduleEntry =>
        Boolean(item) &&
        typeof item.id === 'string' &&
        typeof item.carrier === 'string' &&
        typeof item.pol === 'string' &&
        typeof item.pod === 'string'
    );
  } catch {
    return [];
  }
}

export function saveLocalSchedules(entries: LocalScheduleEntry[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_SCHEDULE_STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function computeTransitDays(etd: string, eta: string): number | null {
  const start = parseFlexibleDate(etd);
  const end = parseFlexibleDate(eta);
  if (!start || !end) return null;
  const diff = Math.round((end.getTime() - start.getTime()) / 86400000);
  if (!Number.isFinite(diff) || diff <= 0 || diff > 180) return null;
  return diff;
}

function parseFlexibleDate(raw: string): Date | null {
  const s = (raw || '').trim();
  if (!s) return null;
  // ISO yyyy-mm-dd
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const d = new Date(`${s}T00:00:00Z`);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  // dd/mm/yyyy or dd-mm-yyyy
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) {
    const day = dmy[1].padStart(2, '0');
    const month = dmy[2].padStart(2, '0');
    const year = dmy[3];
    const d = new Date(`${year}-${month}-${day}T00:00:00Z`);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

function normalizeDateString(raw: string): string {
  const s = (raw || '').trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }
  return s;
}

function splitDelimitedLine(line: string, delimiter: string): string[] {
  if (delimiter === '\t' || delimiter === '|') {
    return line.split(delimiter).map((c) => c.trim());
  }
  // Simple CSV quote-aware split
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

/**
 * Parses tab-separated (Excel/Sheets copy-paste), CSV, or pipe-separated sailing schedule rows.
 * Expected flexible column order when no header row is present:
 * Carrier | Service | Vessel/Voyage | POL | POD | ETD | ETA | Transit | Routing | CY Cut-off | SI Cut-off | Notes
 */
export function parsePastedSchedules(
  rawText: string,
  defaults?: { pol?: string; pod?: string; carrier?: string }
): LocalScheduleEntry[] {
  const lines = (rawText || '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !/^\|[\s:|-]+\|$/.test(l));

  if (lines.length === 0) return [];

  const first = lines[0];
  const delimiter = first.includes('\t')
    ? '\t'
    : first.includes('|')
    ? '|'
    : first.includes(';')
    ? ';'
    : ',';

  const normalizeRow = (line: string) => {
    const cells = splitDelimitedLine(line, delimiter);
    if (delimiter === '|' && cells[0] === '') cells.shift();
    if (delimiter === '|' && cells[cells.length - 1] === '') cells.pop();
    return cells;
  };

  const firstCells = normalizeRow(first).map((c) => c.toLowerCase());
  const looksLikeHeader =
    firstCells.some((c) => c.includes('carrier') || c.includes('hãng')) &&
    firstCells.some((c) => c.includes('etd') || c.includes('pol') || c.includes('pod') || c.includes('transit') || c.includes('vessel') || c.includes('tàu'));

  const findCol = (patterns: string[], fallback: number) => {
    if (!looksLikeHeader) return fallback;
    const idx = firstCells.findIndex((h) => patterns.some((p) => h.includes(p)));
    return idx >= 0 ? idx : -1;
  };

  const colCarrier = findCol(['carrier', 'hãng', 'line'], 0);
  const colService = findCol(['service', 'tuyến', 'loop'], 1);
  const colVessel = findCol(['vessel', 'voy', 'tàu', 'chuyến'], 2);
  const colPol = findCol(['pol', 'cảng đi', 'origin', 'loading'], 3);
  const colPod = findCol(['pod', 'cảng đến', 'dest', 'discharge'], 4);
  const colEtd = findCol(['etd'], 5);
  const colEta = findCol(['eta'], 6);
  const colTransit = findCol(['transit', 'tt', 'ngày'], 7);
  const colRouting = findCol(['routing', 'direct', 'loại', 't/s'], 8);
  const colCy = findCol(['cy', 'closing', 'gate'], 9);
  const colSi = findCol(['si', 'doc', 'vgm'], 10);
  const colNotes = findCol(['note', 'ghi chú', 'cut-off', 'cutoff'], 11);

  const dataLines = looksLikeHeader ? lines.slice(1) : lines;
  const nowIso = new Date().toISOString();
  const results: LocalScheduleEntry[] = [];

  for (let i = 0; i < dataLines.length; i += 1) {
    const cells = normalizeRow(dataLines[i]);
    if (cells.length < 2) continue;

    const get = (idx: number) => (idx >= 0 && idx < cells.length ? (cells[idx] || '').trim() : '');
    const carrier = get(colCarrier) || defaults?.carrier || '';
    if (!carrier) continue;

    const rawPol = get(colPol) || defaults?.pol || '';
    const rawPod = get(colPod) || defaults?.pod || '';
    const pol = normalizePortCode(rawPol).code || rawPol.toUpperCase();
    const pod = normalizePortCode(rawPod).code || rawPod.toUpperCase();
    if (!pol || !pod) continue;

    const etd = normalizeDateString(get(colEtd));
    const eta = normalizeDateString(get(colEta));
    const transitRaw = get(colTransit);
    const transitParsed = transitRaw ? Number((transitRaw.match(/\d+/) || [''])[0]) : NaN;
    const transitDays =
      Number.isFinite(transitParsed) && transitParsed > 0 && transitParsed < 200
        ? transitParsed
        : computeTransitDays(etd, eta);

    const routingText = get(colRouting);
    const routingLower = routingText.toLowerCase();
    const isTs =
      routingLower.includes('t/s') ||
      routingLower.includes('ts') ||
      routingLower.includes('chuyển tải') ||
      routingLower.includes('transship') ||
      routingLower.includes('via');
    const isDirect = !isTs;
    const viaMatch = routingText.match(/(?:via|t\/s|qua)\s+([A-Z]{5}|[A-Za-z][A-Za-z\s]{2,16})/i);
    const tsHub = !isDirect && viaMatch ? viaMatch[1].trim() : '';

    results.push({
      id: `loc-${Date.now().toString(36)}-${i}-${Math.random().toString(36).slice(2, 6)}`,
      carrier,
      service: get(colService) || '—',
      vesselVoyage: get(colVessel) || 'Xác nhận khi booking',
      pol,
      pod,
      etd: etd || 'Theo lịch tuần',
      eta: eta || 'Xác nhận khi booking',
      transitDays,
      isDirect,
      tsHub,
      cyCutoff: get(colCy),
      siCutoff: get(colSi),
      notes: get(colNotes),
      updatedAt: nowIso,
    });
  }

  return results;
}

export const SAMPLE_PASTE_TEMPLATE = `Carrier\tService\tVessel/Voyage\tPOL\tPOD\tETD\tETA\tTransit\tRouting\tCY Cut-off\tSI Cut-off\tNotes
PIL\tSGC\tKOTA ANGGUN / 042S\tVNSGN\tSGSIN\t2027-01-05\t2027-01-08\t3\tDirect\t2027-01-04 12:00\t2027-01-03 17:00\tCát Lái Terminal
Maersk\tIA1\tMAERSK STRALSUND / 601E\tVNSGN\tSGSIN\t2027-01-07\t2027-01-09\t2\tDirect\t2027-01-06 10:00\t2027-01-05 16:00\tCái Mép CMT`;
