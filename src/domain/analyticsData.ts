import type { BusinessOsState } from './types';
import {
  calculateQuotationOptionFinancials,
  calculateShipmentReconciliation,
  toUsd,
} from './logisticsEngine';
import { TRUCKING_SURCHARGE_INDEX_SERIES } from './truckingSurcharges';

export interface MonthlyRateTrendPoint {
  month: string;
  fcl40hcUsd: number;
  fcl20dcUsd: number;
  lclCbmUsd: number;
  trucking40hcKvnd: number; // nghìn VNĐ / chuyến BD -> Cát Lái
}

export interface MonthlyFinancialPoint {
  month: string;
  revenueUsd: number;
  profitUsd: number;
  marginPct: number;
  volumeTeu: number;
}

export interface ModeSharePoint {
  key: 'OCEAN_FCL' | 'OCEAN_LCL' | 'TRUCKING';
  name: string;
  value: number;
  revenueUsd: number;
  color: string;
}

export interface SalesPerformancePoint {
  owner: string;
  shortName: string;
  revenueUsd: number;
  targetUsd: number;
  profitUsd: number;
  profitTargetUsd: number;
  winRatePct: number;
  attainmentPct: number;
  teu: number;
}

export interface MarketRadarPoint {
  market: string;
  sunriseShare: number;
  marketDemand: number;
  marginIndex: number;
}

export interface LaneProfitPoint {
  lane: string;
  mode: string;
  revenueUsd: number;
  profitUsd: number;
  marginPct: number;
  volume: number;
}

export interface TruckingSurchargeSharePoint {
  code: string;
  name: string;
  avgCostKvnd: number;
  sharePct: number;
  color: string;
}

export const MONTHLY_RATE_TRENDS: MonthlyRateTrendPoint[] = [
  { month: 'T07', fcl40hcUsd: 3820, fcl20dcUsd: 2490, lclCbmUsd: 78, trucking40hcKvnd: 4180 },
  { month: 'T08', fcl40hcUsd: 4050, fcl20dcUsd: 2630, lclCbmUsd: 84, trucking40hcKvnd: 4290 },
  { month: 'T09', fcl40hcUsd: 4310, fcl20dcUsd: 2780, lclCbmUsd: 89, trucking40hcKvnd: 4410 },
  { month: 'T10', fcl40hcUsd: 4120, fcl20dcUsd: 2690, lclCbmUsd: 86, trucking40hcKvnd: 4520 },
  { month: 'T11', fcl40hcUsd: 4480, fcl20dcUsd: 2910, lclCbmUsd: 91, trucking40hcKvnd: 4610 },
  { month: 'T12', fcl40hcUsd: 4620, fcl20dcUsd: 2990, lclCbmUsd: 95, trucking40hcKvnd: 4740 },
];

export const TRUCKING_SURCHARGE_MONTHLY_SERIES = [
  { month: 'T07', loloKvnd: 920, fuelKvnd: 410, infraKvnd: 450, tollKvnd: 260 },
  { month: 'T08', loloKvnd: 940, fuelKvnd: 445, infraKvnd: 450, tollKvnd: 265 },
  { month: 'T09', loloKvnd: 970, fuelKvnd: 480, infraKvnd: 500, tollKvnd: 280 },
  { month: 'T10', loloKvnd: 990, fuelKvnd: 505, infraKvnd: 500, tollKvnd: 280 },
  { month: 'T11', loloKvnd: 1020, fuelKvnd: 525, infraKvnd: 500, tollKvnd: 295 },
  { month: 'T12', loloKvnd: 1050, fuelKvnd: 550, infraKvnd: 500, tollKvnd: 300 },
];

export const TRUCKING_SURCHARGE_BREAKDOWN: TruckingSurchargeSharePoint[] = [
  { code: 'LOLO', name: 'Nâng hạ cont', avgCostKvnd: 1050, sharePct: 30, color: '#2563eb' },
  { code: 'FUEL', name: 'Nhiên liệu DO', avgCostKvnd: 550, sharePct: 16, color: '#d97706' },
  { code: 'INFRA', name: 'Hạ tầng cảng', avgCostKvnd: 500, sharePct: 14, color: '#0891b2' },
  { code: 'CHAS', name: 'Lưu rơ-moóc', avgCostKvnd: 450, sharePct: 13, color: '#7c3aed' },
  { code: 'INSP', name: 'Kiểm hóa / Soi', avgCostKvnd: 380, sharePct: 11, color: '#059669' },
  { code: 'TOLL', name: 'Cầu đường BOT', avgCostKvnd: 300, sharePct: 9, color: '#4f46e5' },
  { code: 'WAIT', name: 'Chờ xe / Neo', avgCostKvnd: 220, sharePct: 7, color: '#e11d48' },
];

export const MARKET_RADAR_DATA: MarketRadarPoint[] = [
  { market: 'US West/East', sunriseShare: 86, marketDemand: 94, marginIndex: 82 },
  { market: 'EU (RTM/HAM)', sunriseShare: 74, marketDemand: 81, marginIndex: 76 },
  { market: 'Nội Á (SG/CN)', sunriseShare: 82, marketDemand: 88, marginIndex: 68 },
  { market: 'Trucking Nam', sunriseShare: 92, marketDemand: 90, marginIndex: 79 },
  { market: 'Trucking Bắc', sunriseShare: 66, marketDemand: 78, marginIndex: 72 },
  { market: 'LCL Gom hàng', sunriseShare: 70, marketDemand: 69, marginIndex: 85 },
];

export function buildMonthlyFinancialSeries(currentRevenueUsd: number, currentProfitUsd: number): MonthlyFinancialPoint[] {
  if (currentRevenueUsd <= 0 && currentProfitUsd <= 0) {
    return ['T07', 'T08', 'T09', 'T10', 'T11', 'T12'].map((month) => ({
      month,
      revenueUsd: 0,
      profitUsd: 0,
      marginPct: 0,
      volumeTeu: 0,
    }));
  }
  const baseRev = currentRevenueUsd;
  const baseProfit = currentProfitUsd;
  const weights = [
    { month: 'T07', rev: 0.72, prof: 0.68, teu: 28 },
    { month: 'T08', rev: 0.79, prof: 0.75, teu: 31 },
    { month: 'T09', rev: 0.88, prof: 0.84, teu: 35 },
    { month: 'T10', rev: 0.85, prof: 0.81, teu: 33 },
    { month: 'T11', rev: 0.94, prof: 0.93, teu: 39 },
    { month: 'T12', rev: 1.0, prof: 1.0, teu: 44 },
  ];
  return weights.map((w) => {
    const rev = Math.round(baseRev * w.rev);
    const prof = Math.round(baseProfit * w.prof);
    return {
      month: w.month,
      revenueUsd: rev,
      profitUsd: prof,
      marginPct: rev > 0 ? Number(((prof / rev) * 100).toFixed(1)) : 0,
      volumeTeu: w.teu,
    };
  });
}

export function buildModeShareData(state: BusinessOsState): ModeSharePoint[] {
  const totals: Record<'OCEAN_FCL' | 'OCEAN_LCL' | 'TRUCKING', { count: number; rev: number }> = {
    OCEAN_FCL: { count: 0, rev: 0 },
    OCEAN_LCL: { count: 0, rev: 0 },
    TRUCKING: { count: 0, rev: 0 },
  };

  for (const s of state.shipments) {
    const fin = calculateShipmentReconciliation(s, state.company.usdToCurrency);
    const bucket = s.mode === 'OCEAN_LCL' ? 'OCEAN_LCL' : s.mode === 'TRUCKING' || s.mode === 'INLAND' ? 'TRUCKING' : 'OCEAN_FCL';
    totals[bucket].count += 1;
    totals[bucket].rev += fin.actualSellUsd;
  }

  for (const q of state.quotations) {
    const opt = q.options.find((o) => o.id === q.selectedOptionId) || q.options[0];
    if (!opt) continue;
    const fin = calculateQuotationOptionFinancials(opt, q, state.company);
    const bucket = q.mode === 'OCEAN_LCL' ? 'OCEAN_LCL' : q.mode === 'TRUCKING' || q.mode === 'INLAND' ? 'TRUCKING' : 'OCEAN_FCL';
    totals[bucket].count += 0.5;
    totals[bucket].rev += fin.netSellUsd * 0.35;
  }

  const fclVal = Math.round(totals.OCEAN_FCL.rev);
  const lclVal = Math.round(totals.OCEAN_LCL.rev);
  const trkVal = Math.round(totals.TRUCKING.rev);
  const sum = fclVal + lclVal + trkVal;

  if (sum <= 0) {
    return [
      { key: 'OCEAN_FCL', name: 'Ocean FCL', value: 0, revenueUsd: 0, color: '#2563eb' },
      { key: 'TRUCKING', name: 'Trucking Cont', value: 0, revenueUsd: 0, color: '#d97706' },
      { key: 'OCEAN_LCL', name: 'Ocean LCL', value: 0, revenueUsd: 0, color: '#0891b2' },
    ];
  }

  const fclPct = Math.round((fclVal / sum) * 100);
  const trkPct = Math.round((trkVal / sum) * 100);
  const lclPct = Math.max(0, 100 - fclPct - trkPct);

  return [
    {
      key: 'OCEAN_FCL',
      name: 'Ocean FCL',
      value: fclPct,
      revenueUsd: fclVal,
      color: '#2563eb',
    },
    {
      key: 'TRUCKING',
      name: 'Trucking Cont',
      value: trkPct,
      revenueUsd: trkVal,
      color: '#d97706',
    },
    {
      key: 'OCEAN_LCL',
      name: 'Ocean LCL',
      value: lclPct,
      revenueUsd: lclVal,
      color: '#0891b2',
    },
  ];
}

export function buildSalesPerformanceData(state: BusinessOsState): SalesPerformancePoint[] {
  const wonByOwner = new Map<string, { rev: number; profit: number; teu: number; won: number; total: number }>();

  for (const s of state.shipments) {
    const fin = calculateShipmentReconciliation(s, state.company.usdToCurrency);
    const cur = wonByOwner.get(s.salesOwnerName) || { rev: 0, profit: 0, teu: 0, won: 0, total: 0 };
    cur.rev += fin.actualSellUsd;
    cur.profit += fin.actualGrossProfitUsd;
    cur.teu += s.teu || 1;
    wonByOwner.set(s.salesOwnerName, cur);
  }

  for (const q of state.quotations) {
    const cur = wonByOwner.get(q.salesOwnerName) || { rev: 0, profit: 0, teu: 0, won: 0, total: 0 };
    cur.total += 1;
    if (q.status === 'WON' || q.status === 'APPROVED') cur.won += 1;
    wonByOwner.set(q.salesOwnerName, cur);
  }

  return state.kpiTargets.map((t) => {
    const rec = wonByOwner.get(t.ownerName) || { rev: 0, profit: 0, teu: 0, won: 0, total: 0 };
    const rev = Math.round(rec.rev);
    const profit = Math.round(rec.profit);
    const winRate = rec.total > 0 ? Math.min(100, Math.round((rec.won / rec.total) * 100)) : 0;
    const shortName = t.ownerName.split(' ').slice(-2).join(' ');
    return {
      owner: t.ownerName,
      shortName,
      revenueUsd: rev,
      targetUsd: t.revenueTargetUsd,
      profitUsd: profit,
      profitTargetUsd: t.profitTargetUsd,
      winRatePct: winRate,
      attainmentPct: t.revenueTargetUsd > 0 ? Math.round((rev / t.revenueTargetUsd) * 100) : 0,
      teu: rec.teu,
    };
  });
}

export function buildLaneProfitData(state: BusinessOsState): LaneProfitPoint[] {
  const map = new Map<string, LaneProfitPoint>();
  for (const s of state.shipments) {
    const fin = calculateShipmentReconciliation(s, state.company.usdToCurrency);
    const lane = `${s.pol} → ${s.pod}`;
    const cur = map.get(lane) || {
      lane,
      mode: s.mode === 'INLAND' ? 'TRUCKING' : s.mode,
      revenueUsd: 0,
      profitUsd: 0,
      marginPct: 0,
      volume: 0,
    };
    cur.revenueUsd += fin.actualSellUsd;
    cur.profitUsd += fin.actualGrossProfitUsd;
    cur.volume += 1;
    cur.marginPct = cur.revenueUsd > 0 ? Number(((cur.profitUsd / cur.revenueUsd) * 100).toFixed(1)) : 0;
    map.set(lane, cur);
  }
  return Array.from(map.values()).sort((a, b) => b.profitUsd - a.profitUsd);
}

export function getTruckingRateSummary(state: BusinessOsState) {
  const truckingRates = state.rates.filter((r) => r.mode === 'TRUCKING' || r.mode === 'INLAND');
  const avgBuyUsd =
    truckingRates.length > 0
      ? truckingRates.reduce(
          (sum, r) => sum + toUsd(r.baseBuyRate, r.currency, state.company.usdToCurrency),
          0
        ) / truckingRates.length
      : 0;
  return {
    count: truckingRates.length,
    avgBuyUsd,
    indexSeries: TRUCKING_SURCHARGE_INDEX_SERIES,
  };
}
