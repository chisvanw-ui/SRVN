import type { FreightRate, TransportMode } from './types';
import { GLOBAL_SEAPORTS } from './globalCatalog';

export interface PortDirectoryEntry {
  code: string;
  label: string;
  country: string;
  countryCode?: string;
  region?: string;
  type?: 'SEA' | 'TRUCKING';
  aliases: string[];
}

export const COMMON_PORTS: PortDirectoryEntry[] = GLOBAL_SEAPORTS.map((p) => ({
  code: p.code,
  label: p.label,
  country: p.countryCode,
  countryCode: p.countryCode,
  region: p.region,
  type: p.type,
  aliases: p.aliases,
}));

export function normalizePortText(input: string): string {
  return (input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

export function getPortEntry(codeOrAlias: string): PortDirectoryEntry | undefined {
  const norm = normalizePortText(codeOrAlias);
  if (!norm) return undefined;
  return COMMON_PORTS.find(
    (p) =>
      p.code.toLowerCase() === norm ||
      normalizePortText(p.label).includes(norm) ||
      p.aliases.some((a) => a === norm)
  );
}

export function formatPortLabel(code: string): string {
  const entry = COMMON_PORTS.find((p) => p.code.toUpperCase() === code.toUpperCase());
  return entry ? `${entry.code} · ${entry.label}` : code.toUpperCase();
}

export function matchesPortQuery(ratePort: string, rawQuery: string, extraText?: string): boolean {
  const q = normalizePortText(rawQuery);
  if (!q) return true;

  const portUpper = (ratePort || '').toUpperCase().trim();
  const portNorm = normalizePortText(ratePort);
  if (portNorm.includes(q)) return true;

  // Match against directory aliases for the rate's UN/LOCODE
  const rateEntry = COMMON_PORTS.find((p) => p.code === portUpper);
  if (rateEntry) {
    if (normalizePortText(rateEntry.label).includes(q)) return true;
    if (rateEntry.aliases.some((a) => a.includes(q) || q.includes(a))) return true;
  }

  // Also resolve if user typed a city/alias whose code matches the rate's port
  const matchedCodes = COMMON_PORTS.filter(
    (p) =>
      p.code.toLowerCase().includes(q) ||
      normalizePortText(p.label).includes(q) ||
      p.aliases.some((a) => a.includes(q) || q.includes(a))
  ).map((p) => p.code);

  if (matchedCodes.includes(portUpper)) return true;

  // Fallback check against original port names kept in rate notes
  if (extraText && normalizePortText(extraText).includes(q)) return true;

  return false;
}

export function filterRatesByPorts(
  rates: FreightRate[],
  polQuery: string,
  podQuery: string,
  modeFilter?: TransportMode
): FreightRate[] {
  const cleanPol = polQuery.trim();
  const cleanPod = podQuery.trim();

  const matches = rates.filter((r) => {
    const polOk = matchesPortQuery(r.pol, cleanPol, r.notes);
    const podOk = matchesPortQuery(r.pod, cleanPod, r.notes);
    return polOk && podOk;
  });

  // Sort: matching transport mode first, then newest validTo first, then lowest base buy rate
  return [...matches].sort((a, b) => {
    if (modeFilter) {
      const aMode = a.mode === modeFilter ? 0 : 1;
      const bMode = b.mode === modeFilter ? 0 : 1;
      if (aMode !== bMode) return aMode - bMode;
    }
    const aBuy = a.baseBuyRate || 0;
    const bBuy = b.baseBuyRate || 0;
    return aBuy - bBuy;
  });
}
