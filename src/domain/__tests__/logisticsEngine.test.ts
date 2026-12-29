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
  registerShipmentContainer,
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

    const first = buildShipmentFromQuotation(sentWatchQuote, seed.shipments, 'Trần Thảo Linh', seed.company);
    expect(first.duplicate).toBe(false);
    expect(first.shipment.idempotencyKey).toBe(expectedKey);

    const second = buildShipmentFromQuotation(
      sentWatchQuote,
      [first.shipment, ...seed.shipments],
      'Trần Thảo Linh',
      seed.company,
    );
    expect(second.duplicate).toBe(true);
    expect(second.shipment.id).toBe(first.shipment.id);
  });

  const conversionQuote = () => {
    const quote = structuredClone(seed.quotations.find((q) => q.quoteNo === 'QT-2026-0412')!);
    quote.options = [{
      ...quote.options[0],
      containers: [{ type: '45HC', quantity: 2 }, { type: '20DC', quantity: 1 }],
      chargeableWeightKg: 650,
      volumeCbm: 8.4,
      lines: [
        { id: 'usd', code: 'OFT', description: 'Freight', basis: 'FLAT', quantity: 1, currency: 'USD', unitBuy: 500, unitSell: 1000, category: 'FREIGHT' },
        { id: 'vnd', code: 'THC', description: 'Local charge', basis: 'FLAT', quantity: 1, currency: 'VND', unitBuy: 2545000, unitSell: 5090000, category: 'LOCAL' },
        { id: 'eur', code: 'DOC', description: 'Documents', basis: 'FLAT', quantity: 2, currency: 'EUR', unitBuy: 46, unitSell: 69, category: 'LOCAL' },
      ],
    }];
    quote.selectedOptionId = quote.options[0].id;
    quote.commissionRate = 0.1;
    quote.overheadUsd = 50;
    return quote;
  };

  it.each([
    ['PERCENT', 10, 1215, 515, 51.5, 413.5],
    ['FIXED_USD', 100, 1250, 550, 55, 445],
  ] as const)('carries %s discounts into shipment AR, GP and net profit without adding overhead to supplier AP', (discountType, discountValue, sell, gp, commission, net) => {
    const quote = { ...conversionQuote(), discountType, discountValue };
    const quoted = calculateQuotationOptionFinancials(quote.options[0], quote, seed.company);
    const { shipment } = buildShipmentFromQuotation(quote, [], 'Ops', seed.company);
    const actual = calculateShipmentReconciliation(shipment, fx);

    expect(quoted.netSellUsd).toBe(sell);
    // createInvoiceForShipment uses these exact AR/AP inputs.
    expect(actual.actualSellUsd).toBe(sell);
    expect(actual.actualBuyUsd).toBe(700);
    expect(actual.quotedSellUsd).toBe(sell);
    expect(actual.actualGrossProfitUsd).toBe(gp);
    expect(actual.commissionUsd).toBe(commission);
    expect(actual.overheadUsd).toBe(50);
    expect(actual.netProfitUsd).toBe(net);
    expect(actual.varianceUsd).toBe(0);
    expect(actual.netProfitUsd).toBe(quoted.netProfitUsd);
    expect(shipment.costLines.find((line) => line.id.endsWith('-discount'))).toMatchObject({
      currency: 'USD', quotedBuy: 0, actualBuy: 0,
      quotedSell: -(1350 - sell), actualSell: -(1350 - sell),
    });
    expect(shipment.costLines.find((line) => line.currency === 'VND')).toMatchObject({
      quotedBuy: 2545000, quotedSell: 5090000, category: 'LOCAL',
    });
  });

  it.each([['PERCENT', 150], ['FIXED_USD', 2000]] as const)('caps %s discounts at gross revenue without creating a negative invoice or commission', (discountType, discountValue) => {
    const quote = { ...conversionQuote(), discountType, discountValue };
    const { shipment } = buildShipmentFromQuotation(quote, [], 'Ops', seed.company);
    const actual = calculateShipmentReconciliation(shipment, fx);
    expect(actual.actualSellUsd).toBe(0);
    expect(actual.actualGrossProfitUsd).toBe(-700);
    expect(actual.commissionUsd).toBe(0);
    expect(actual.netProfitUsd).toBe(-750);
  });

  it('uses native-currency line rounding consistently for fractional quantities before FX conversion', () => {
    const quote = { ...conversionQuote(), discountValue: 0, overheadUsd: 0 };
    quote.options[0].lines = [
      { id: 'jpy', code: 'OFT', description: 'Freight', basis: 'PER_CBM', quantity: 3, currency: 'JPY', unitBuy: 100.2, unitSell: 150.2 },
      { id: 'usd', code: 'DOC', description: 'Documents', basis: 'FLAT', quantity: 3, currency: 'USD', unitBuy: 0.333, unitSell: 0.556 },
    ];
    const company = { ...seed.company, usdToCurrency: { ...fx, JPY: 150 } };
    const quoted = calculateQuotationOptionFinancials(quote.options[0], quote, company);
    const { shipment } = buildShipmentFromQuotation(quote, [], 'Ops', company);
    const actual = calculateShipmentReconciliation(shipment, company.usdToCurrency);
    expect(quoted.totalBuyUsd).toBe(3.01);
    expect(quoted.netSellUsd).toBe(4.68);
    expect(actual.actualBuyUsd).toBe(3.01);
    expect(actual.actualSellUsd).toBe(4.68);
    expect(actual.netProfitUsd).toBe(quoted.netProfitUsd);
    expect(shipment.costLines).toHaveLength(2);
  });

  it('preserves known route, quantities and dimensions while leaving unconfirmed operational data empty', () => {
    const quote = conversionQuote();
    const { shipment } = buildShipmentFromQuotation(quote, [], 'Ops', seed.company);
    expect(shipment).toMatchObject({
      bookingNo: '', mblOrMawb: '', hblOrHawb: '', vesselOrFlight: '', voyageNo: '', etd: '', eta: '',
      carrierName: quote.options[0].carrierName, pol: quote.options[0].pol, pod: quote.options[0].pod,
      chargeableWeightKg: 650, volumeCbm: 8.4, teu: 5.5,
    });
    expect(shipment.containers).toHaveLength(3);
    for (const container of shipment.containers) {
      expect(container).toMatchObject({ containerNo: '', sealNo: '', grossWeightKg: 0, vgmKg: 0, volumeCbm: 0 });
    }
    expect(shipment.milestones[0].completed).toBe(true);
    for (const milestone of shipment.milestones.slice(1)) {
      expect(milestone.plannedDate).toBe('');
      expect(milestone.actualDate).toBeUndefined();
      expect(milestone.completed).toBe(false);
    }
    const trucking = buildShipmentFromQuotation({ ...quote, mode: 'TRUCKING' }, [], 'Ops', seed.company).shipment;
    expect(trucking.vesselOrFlight).toBe('');
    expect(trucking.mblOrMawb).toBe('');
  });

  it.each([['40HC', 2], ['45HC', 2.25]] as const)('assigns an actual %s container into its planned slot without increasing quoted equipment or TEU', (type, teuPerContainer) => {
    const planned = { id: 'planned-1', type, containerNo: '', sealNo: '', grossWeightKg: 0, vgmKg: 0, volumeCbm: 0 };
    const equipment = [planned, { ...planned, id: 'planned-2' }];
    const actual = { ...planned, id: 'new-entry', containerNo: ' mscu4829104 ', vgmKg: 24700 };
    const registered = registerShipmentContainer(equipment, actual);
    expect(registered).toHaveLength(2);
    expect(calculateTeu(registered)).toBe(teuPerContainer * 2);
    expect(registered[0]).toMatchObject({ id: 'planned-1', containerNo: 'MSCU4829104', sealNo: '', grossWeightKg: 0, vgmKg: 24700, volumeCbm: 0 });
    expect(registered[1]).toBe(equipment[1]);
    expect(registered.filter((row) => !row.containerNo)).toHaveLength(1);
    expect(equipment[0].containerNo).toBe('');
    expect(registerShipmentContainer(registered, { ...actual, containerNo: 'MSCU4829104' })).toBe(registered);

    const extra = registerShipmentContainer(registered, { ...actual, id: 'extra', type: '20DC', containerNo: 'MAEU1234567' });
    expect(extra).toHaveLength(3);
    expect(calculateTeu(extra)).toBe(teuPerContainer * 2 + 1);
    expect(extra[1]).toBe(equipment[1]);
  });

  it('derives one bounded shipment identity from the quote even with stale or differently scoped snapshots', () => {
    const quote = { ...conversionQuote(), id: 'q'.repeat(128) };
    const first = buildShipmentFromQuotation(quote, [], 'Ops A', seed.company).shipment;
    const competing = buildShipmentFromQuotation(quote, seed.shipments, 'Ops B', seed.company).shipment;
    expect(competing.id).toBe(first.id);
    expect(competing.jobNo).toBe(first.jobNo);
    expect(first.id.length).toBeLessThanOrEqual(128);
    const oldShipment = { ...first, id: 'legacy-shipment-id', jobNo: 'SR-2026-0123' };
    const retried = buildShipmentFromQuotation({ ...quote, version: quote.version + 1 }, [oldShipment], 'Ops', seed.company);
    expect(retried.duplicate).toBe(true);
    expect(retried.shipment).toBe(oldShipment);
  });

  it('rejects missing selections, invalid quantities and missing FX rather than creating a different route or treating currencies as USD', () => {
    const quote = conversionQuote();
    expect(() => buildShipmentFromQuotation({ ...quote, convertedShipmentId: 'archived-shipment' }, [], 'Ops', seed.company)).toThrow(/already references a shipment/);
    expect(() => buildShipmentFromQuotation({ ...quote, selectedOptionId: 'removed' }, [], 'Ops', seed.company)).toThrow(/Select a priced route/);
    expect(() => buildShipmentFromQuotation({ ...quote, options: [] }, [], 'Ops', seed.company)).toThrow(/Select a priced route/);
    expect(() => buildShipmentFromQuotation(quote, [], 'Ops', { ...seed.company, usdToCurrency: { ...fx, EUR: 0 } })).toThrow(/exchange rates/);
    quote.options[0].lines[0].quantity = Number.NaN;
    expect(() => buildShipmentFromQuotation(quote, [], 'Ops', seed.company)).toThrow(/quantities/);
  });

  it('keeps historical shipments without overhead compatible and subtracts a new snapshot only after commission', () => {
    const legacy = structuredClone(seed.shipments[0]);
    delete legacy.overheadUsd;
    const previous = calculateShipmentReconciliation(legacy, fx);
    const withOverhead = calculateShipmentReconciliation({ ...legacy, overheadUsd: 50 }, fx);
    expect(previous.overheadUsd).toBe(0);
    expect(withOverhead.actualBuyUsd).toBe(previous.actualBuyUsd);
    expect(withOverhead.actualGrossProfitUsd).toBe(previous.actualGrossProfitUsd);
    expect(withOverhead.commissionUsd).toBe(previous.commissionUsd);
    expect(withOverhead.netProfitUsd).toBe(previous.netProfitUsd - 50);
    expect(legacy).not.toHaveProperty('overheadUsd');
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
