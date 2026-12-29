import { describe, expect, it } from 'vitest';
import {
  buildQuotationIdempotencyKey,
  buildShipmentFromQuotation,
  calculateAirChargeableWeight,
  calculateLclWm,
  calculateQuotationOptionFinancials,
  calculateShipmentReconciliation,
  calculateTeu,
  computeExecutiveMetrics,
  fromUsd,
  toUsd,
  validateContainerNumber,
} from '../logisticsEngine';
import { createInitialSeedState } from '../seedData';

describe('Sunrise Logistics Calculation Engine', () => {
  const seed = createInitialSeedState();
  const fx = seed.company.usdToCurrency;

  it('converts multi-currency amounts accurately between USD, VND, and EUR', () => {
    expect(toUsd(25450000, 'VND', fx)).toBe(1000);
    expect(fromUsd(100, 'VND', fx)).toBe(2545000);
    expect(toUsd(92, 'EUR', fx)).toBe(100);
  });

  it('calculates TEU and validates ISO 6346 container numbers', () => {
    expect(calculateTeu([{ type: '20DC', quantity: 2 }, { type: '40HC', quantity: 3 }])).toBe(8);
    expect(validateContainerNumber('MSCU4829104')).toBe(true);
    expect(validateContainerNumber('MAEU1234567')).toBe(true);
    expect(validateContainerNumber('INVALID123')).toBe(false);
    expect(validateContainerNumber('MSCA1234567')).toBe(false);
  });

  it('calculates Air chargeable weight and Ocean LCL W/M accurately', () => {
    expect(calculateAirChargeableWeight(500, 4)).toBe(667); // 4 * 166.67 = 666.68 -> 667
    expect(calculateAirChargeableWeight(900, 4)).toBe(900);
    expect(calculateLclWm(400, 0.5)).toBe(1); // minimum 1 W/M
    expect(calculateLclWm(3500, 2.2)).toBe(3.5);
  });

  it('computes multi-currency quotation profit, commission, and advisory margin watch thresholds', () => {
    const quoteLowMargin = seed.quotations.find((q) => q.quoteNo === 'QT-2026-0412')!;
    const opt = quoteLowMargin.options[0];
    const fin = calculateQuotationOptionFinancials(opt, quoteLowMargin, seed.company);

    expect(fin.discountUsd).toBeGreaterThan(0);
    expect(fin.grossProfitUsd).toBeGreaterThan(0);
    expect(fin.commissionUsd).toBeCloseTo(fin.grossProfitUsd * quoteLowMargin.commissionRate, 1);
    expect(fin.netProfitUsd).toBeCloseTo(fin.grossProfitUsd - fin.commissionUsd - quoteLowMargin.overheadUsd, 1);
    // 6% discount exceeds 5% threshold -> flagged for continuous manager Margin Watch, yet quote can be SENT without blocking approval
    expect(fin.marginWatchFlagged).toBe(true);
    expect(fin.requiresApproval).toBe(true);
    expect(fin.approvalReasons.length).toBeGreaterThan(0);
    expect(quoteLowMargin.status).toBe('SENT');
  });

  it('enforces idempotency when converting a Quotation to Shipment twice without mandatory approval lock', () => {
    const sentWatchQuote = seed.quotations.find((q) => q.quoteNo === 'QT-2026-0412')!;
    const expectedKey = buildQuotationIdempotencyKey(sentWatchQuote.id, sentWatchQuote.version);

    const first = buildShipmentFromQuotation(sentWatchQuote, seed.shipments, 'Trần Thảo Linh');
    expect(first.duplicate).toBe(false);
    expect(first.shipment.idempotencyKey).toBe(expectedKey);

    const second = buildShipmentFromQuotation(
      sentWatchQuote,
      [first.shipment, ...seed.shipments],
      'Trần Thảo Linh'
    );
    expect(second.duplicate).toBe(true);
    expect(second.shipment.id).toBe(first.shipment.id);
  });

  it('detects shipment cost reconciliation variance and aggregates executive KPIs', () => {
    const shp2 = seed.shipments.find((s) => s.jobNo === 'SR-2026-0102')!;
    const rec = calculateShipmentReconciliation(shp2, fx);
    // CMA CGM actual buy increased by $300 over quoted buy -> variance = -$300
    expect(rec.varianceUsd).toBe(-300);

    const metrics = computeExecutiveMetrics(seed.shipments, seed.quotations, seed.invoices, fx);
    expect(metrics.shipmentCount).toBe(4);
    expect(metrics.totalTeu).toBe(22);
    expect(metrics.totalRevenueUsd).toBeGreaterThan(metrics.totalCostUsd);
    expect(metrics.grossProfitUsd).toBeCloseTo(metrics.totalRevenueUsd - metrics.totalCostUsd, 1);
  });
});
