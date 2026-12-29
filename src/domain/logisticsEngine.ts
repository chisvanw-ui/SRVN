import type {
  CompanySettings,
  ContainerType,
  CurrencyCode,
  Customer,
  Invoice,
  Quotation,
  QuotationRouteOption,
  Shipment,
} from './types.ts';

export const CONTAINER_TEU_MAP: Record<ContainerType, number> = {
  '20DC': 1,
  '20RF': 1,
  '40DC': 2,
  '40HC': 2,
  '40RF': 2,
  '45HC': 2.25,
};

export function roundCurrency(amount: number, currency: CurrencyCode): number {
  if (!Number.isFinite(amount)) return 0;
  if (currency === 'VND' || currency === 'JPY') {
    return Math.round(amount);
  }
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}

/**
 * Converts an amount from source currency to USD using company exchange rates.
 */
export function toUsd(
  amount: number,
  currency: CurrencyCode,
  usdToCurrency: Record<CurrencyCode, number>
): number {
  if (!Number.isFinite(amount)) return 0;
  if (currency === 'USD') return roundCurrency(amount, 'USD');
  const rate = usdToCurrency[currency];
  if (!rate || rate <= 0) return roundCurrency(amount, 'USD');
  return roundCurrency(amount / rate, 'USD');
}

/**
 * Converts an amount from USD to a target currency.
 */
export function fromUsd(
  amountUsd: number,
  targetCurrency: CurrencyCode,
  usdToCurrency: Record<CurrencyCode, number>
): number {
  if (!Number.isFinite(amountUsd)) return 0;
  if (targetCurrency === 'USD') return roundCurrency(amountUsd, 'USD');
  const rate = usdToCurrency[targetCurrency] || 1;
  return roundCurrency(amountUsd * rate, targetCurrency);
}

/**
 * Formats USD amount into either USD or VND (or another configured display currency).
 */
export function formatDisplayMoney(
  amountUsd: number,
  displayCurrency: CurrencyCode,
  usdToCurrency: Record<CurrencyCode, number>,
  compact = false
): string {
  const converted = fromUsd(amountUsd, displayCurrency, usdToCurrency);
  if (displayCurrency === 'VND') {
    if (compact && Math.abs(converted) >= 1_000_000_000) {
      return `${(converted / 1_000_000_000).toFixed(2)} tỷ ₫`;
    }
    if (compact && Math.abs(converted) >= 1_000_000) {
      return `${(converted / 1_000_000).toFixed(1)} tr ₫`;
    }
    return `${new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 }).format(converted)} ₫`;
  }
  if (compact && Math.abs(converted) >= 1_000_000) {
    return `${getCurrencySymbol(displayCurrency)}${(converted / 1_000_000).toFixed(2)}M`;
  }
  if (compact && Math.abs(converted) >= 10_000) {
    return `${getCurrencySymbol(displayCurrency)}${(converted / 1_000).toFixed(1)}K`;
  }
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: displayCurrency,
    maximumFractionDigits: displayCurrency === 'JPY' ? 0 : 2,
  }).format(converted);
}

export function getCurrencySymbol(currency: CurrencyCode): string {
  switch (currency) {
    case 'USD':
      return '$';
    case 'VND':
      return '₫';
    case 'EUR':
      return '€';
    case 'CNY':
      return '¥';
    case 'SGD':
      return 'S$';
    case 'JPY':
      return '¥';
  }
}

export function calculateTeu(containers: { type: ContainerType; quantity?: number }[]): number {
  return roundCurrency(
    containers.reduce((sum, c) => sum + (CONTAINER_TEU_MAP[c.type] || 1) * (c.quantity ?? 1), 0),
    'USD'
  );
}

/**
 * ISO 6346 basic container code check (4 uppercase letters ending with U/J/Z + 7 digits).
 */
export function validateContainerNumber(containerNo: string): boolean {
  const normalized = containerNo.trim().toUpperCase();
  return /^[A-Z]{3}[UJZ]\d{7}$/.test(normalized);
}

/**
 * Air freight chargeable weight: max(actualWeightKg, volumeCbm * 166.67).
 */
export function calculateAirChargeableWeight(actualWeightKg: number, volumeCbm: number): number {
  const volumetricWeight = volumeCbm * 166.67;
  return Math.ceil(Math.max(actualWeightKg, volumetricWeight));
}

/**
 * Ocean LCL Weight/Measure (W/M): max(actualWeightKg / 1000, volumeCbm), minimum 1 W/M.
 */
export function calculateLclWm(actualWeightKg: number, volumeCbm: number): number {
  const weightTons = actualWeightKg / 1000;
  return roundCurrency(Math.max(1, weightTons, volumeCbm), 'USD');
}

export interface QuotationFinancialBreakdown {
  totalBuyUsd: number;
  grossSellUsd: number;
  discountUsd: number;
  netSellUsd: number;
  grossProfitUsd: number;
  grossMarginPct: number;
  commissionUsd: number;
  overheadUsd: number;
  netProfitUsd: number;
  netMarginPct: number;
  totalTeu: number;
  /** Advisory flag for continuous manager monitoring when margin/discount thresholds are breached (does not block issuance). */
  marginWatchFlagged: boolean;
  requiresApproval: boolean;
  approvalReasons: string[];
}

export function calculateQuotationOptionFinancials(
  option: QuotationRouteOption,
  quotation: Pick<Quotation, 'discountType' | 'discountValue' | 'commissionRate' | 'overheadUsd'>,
  company: Pick<CompanySettings, 'usdToCurrency' | 'minMarginApprovalPct' | 'maxDiscountNoApprovalPct'>
): QuotationFinancialBreakdown {
  let totalBuyUsd = 0;
  let grossSellUsd = 0;

  for (const line of option.lines) {
    const qty = Math.max(0, line.quantity);
    const lineBuyUsd = toUsd(line.unitBuy * qty, line.currency, company.usdToCurrency);
    const lineSellUsd = toUsd(line.unitSell * qty, line.currency, company.usdToCurrency);
    totalBuyUsd += lineBuyUsd;
    grossSellUsd += lineSellUsd;
  }

  totalBuyUsd = roundCurrency(totalBuyUsd, 'USD');
  grossSellUsd = roundCurrency(grossSellUsd, 'USD');

  let discountUsd = 0;
  let effectiveDiscountPct = 0;
  if (quotation.discountType === 'PERCENT') {
    const clampedPct = Math.max(0, Math.min(100, quotation.discountValue));
    effectiveDiscountPct = clampedPct;
    discountUsd = roundCurrency((grossSellUsd * clampedPct) / 100, 'USD');
  } else {
    discountUsd = roundCurrency(Math.max(0, Math.min(grossSellUsd, quotation.discountValue)), 'USD');
    effectiveDiscountPct = grossSellUsd > 0 ? (discountUsd / grossSellUsd) * 100 : 0;
  }

  const netSellUsd = roundCurrency(Math.max(0, grossSellUsd - discountUsd), 'USD');
  const grossProfitUsd = roundCurrency(netSellUsd - totalBuyUsd, 'USD');
  const grossMarginPct =
    netSellUsd > 0 ? roundCurrency((grossProfitUsd / netSellUsd) * 100, 'USD') : 0;

  // Commission applies strictly to positive Gross Profit
  const commissionUsd =
    grossProfitUsd > 0
      ? roundCurrency(grossProfitUsd * Math.max(0, quotation.commissionRate), 'USD')
      : 0;

  const overheadUsd = roundCurrency(Math.max(0, quotation.overheadUsd), 'USD');
  const netProfitUsd = roundCurrency(grossProfitUsd - commissionUsd - overheadUsd, 'USD');
  const netMarginPct =
    netSellUsd > 0 ? roundCurrency((netProfitUsd / netSellUsd) * 100, 'USD') : 0;

  const totalTeu = calculateTeu(option.containers);

  const approvalReasons: string[] = [];
  if (grossMarginPct < company.minMarginApprovalPct) {
    approvalReasons.push(
      `Gross margin ${grossMarginPct.toFixed(1)}% below watch threshold (${company.minMarginApprovalPct}%)`
    );
  }
  if (effectiveDiscountPct > company.maxDiscountNoApprovalPct) {
    approvalReasons.push(
      `Discount ${effectiveDiscountPct.toFixed(1)}% exceeds watch threshold (${company.maxDiscountNoApprovalPct}%)`
    );
  }
  if (netProfitUsd <= 0) {
    approvalReasons.push('Net profit is zero or negative');
  }

  const marginWatchFlagged = approvalReasons.length > 0;

  return {
    totalBuyUsd,
    grossSellUsd,
    discountUsd,
    netSellUsd,
    grossProfitUsd,
    grossMarginPct,
    commissionUsd,
    overheadUsd,
    netProfitUsd,
    netMarginPct,
    totalTeu,
    marginWatchFlagged,
    requiresApproval: marginWatchFlagged,
    approvalReasons,
  };
}

export interface ShipmentFinancialSummary {
  quotedBuyUsd: number;
  actualBuyUsd: number;
  quotedSellUsd: number;
  actualSellUsd: number;
  quotedProfitUsd: number;
  actualGrossProfitUsd: number;
  varianceUsd: number;
  grossMarginPct: number;
  commissionUsd: number;
  netProfitUsd: number;
}

export function calculateShipmentReconciliation(
  shipment: Shipment,
  usdToCurrency: Record<CurrencyCode, number>
): ShipmentFinancialSummary {
  let quotedBuyUsd = 0;
  let actualBuyUsd = 0;
  let quotedSellUsd = 0;
  let actualSellUsd = 0;

  for (const line of shipment.costLines) {
    quotedBuyUsd += toUsd(line.quotedBuy, line.currency, usdToCurrency);
    actualBuyUsd += toUsd(line.actualBuy, line.currency, usdToCurrency);
    quotedSellUsd += toUsd(line.quotedSell, line.currency, usdToCurrency);
    actualSellUsd += toUsd(line.actualSell, line.currency, usdToCurrency);
  }

  quotedBuyUsd = roundCurrency(quotedBuyUsd, 'USD');
  actualBuyUsd = roundCurrency(actualBuyUsd, 'USD');
  quotedSellUsd = roundCurrency(quotedSellUsd, 'USD');
  actualSellUsd = roundCurrency(actualSellUsd, 'USD');

  const quotedProfitUsd = roundCurrency(quotedSellUsd - quotedBuyUsd, 'USD');
  const actualGrossProfitUsd = roundCurrency(actualSellUsd - actualBuyUsd, 'USD');
  const varianceUsd = roundCurrency(actualGrossProfitUsd - quotedProfitUsd, 'USD');
  const grossMarginPct =
    actualSellUsd > 0 ? roundCurrency((actualGrossProfitUsd / actualSellUsd) * 100, 'USD') : 0;
  const commissionUsd =
    actualGrossProfitUsd > 0
      ? roundCurrency(actualGrossProfitUsd * shipment.commissionRate, 'USD')
      : 0;
  const netProfitUsd = roundCurrency(actualGrossProfitUsd - commissionUsd, 'USD');

  return {
    quotedBuyUsd,
    actualBuyUsd,
    quotedSellUsd,
    actualSellUsd,
    quotedProfitUsd,
    actualGrossProfitUsd,
    varianceUsd,
    grossMarginPct,
    commissionUsd,
    netProfitUsd,
  };
}

/**
 * Deterministic idempotency key preventing duplicate Shipment creation from the same Quotation + version.
 */
export function buildQuotationIdempotencyKey(quoteId: string, version: number): string {
  return `Q2S-${quoteId}-V${version}`;
}

export function buildShipmentFromQuotation(
  quotation: Quotation,
  existingShipments: Shipment[],
  opsOwnerName: string
): { shipment: Shipment; duplicate: boolean } {
  const idempotencyKey = buildQuotationIdempotencyKey(quotation.id, quotation.version);
  const existing = existingShipments.find(
    (s) => s.idempotencyKey === idempotencyKey || s.sourceQuoteId === quotation.id
  );
  if (existing) {
    return { shipment: existing, duplicate: true };
  }

  const selectedOption =
    quotation.options.find((o) => o.id === quotation.selectedOptionId) || quotation.options[0];

  const seq = String(existingShipments.length + 101).padStart(4, '0');
  const today = new Date();
  const etdDate = new Date(today.getTime() + 5 * 86400_000);
  const etaDate = new Date(etdDate.getTime() + (selectedOption?.transitDays || 18) * 86400_000);
  const fmt = (d: Date) => d.toISOString().slice(0, 10);

  const containers = (selectedOption?.containers || []).flatMap((mix, idx) =>
    Array.from({ length: mix.quantity }, (_, i) => ({
      id: `cnt-${seq}-${idx}-${i}`,
      containerNo: `SRLU${String(4100000 + existingShipments.length * 10 + idx * 3 + i)}`,
      sealNo: `VN${String(880100 + idx * 10 + i)}`,
      type: mix.type,
      grossWeightKg: mix.type.startsWith('40') ? 21500 : 14200,
      vgmKg: mix.type.startsWith('40') ? 25300 : 16450,
      volumeCbm: mix.type === '40HC' ? 62 : mix.type.startsWith('40') ? 54 : 27,
    }))
  );

  const teu = calculateTeu(containers);
  const costLines = (selectedOption?.lines || []).map((line, i) => ({
    id: `cl-${seq}-${i}`,
    category: (i === 0 ? 'FREIGHT' : line.code === 'THC' || line.code === 'DOC' ? 'LOCAL' : 'SURCHARGE') as
      | 'FREIGHT'
      | 'SURCHARGE'
      | 'LOCAL',
    description: `${line.code} - ${line.description}`,
    vendorOrCustomer: selectedOption.carrierName,
    currency: line.currency,
    quotedBuy: roundCurrency(line.unitBuy * line.quantity, line.currency),
    actualBuy: roundCurrency(line.unitBuy * line.quantity, line.currency),
    quotedSell: roundCurrency(line.unitSell * line.quantity, line.currency),
    actualSell: roundCurrency(line.unitSell * line.quantity, line.currency),
  }));

  const shipment: Shipment = {
    id: `shp-${Date.now().toString(36)}`,
    jobNo: `SR-2026-${seq}`,
    bookingNo: `BKG-${selectedOption?.carrierName.slice(0, 3).toUpperCase() || 'SUN'}-${seq}`,
    mblOrMawb:
      quotation.mode === 'TRUCKING' || quotation.mode === 'INLAND'
        ? `TRK-${seq}`
        : `MBL${seq}VNSGN`,
    hblOrHawb: `SRHBL${seq}`,
    idempotencyKey,
    sourceQuoteId: quotation.id,
    sourceQuoteNo: quotation.quoteNo,
    customerId: quotation.customerId,
    customerName: quotation.customerName,
    salesOwnerId: quotation.salesOwnerId,
    salesOwnerName: quotation.salesOwnerName,
    opsOwnerName,
    mode: quotation.mode,
    incoterm: quotation.incoterm,
    carrierName: selectedOption?.carrierName || (quotation.mode === 'TRUCKING' || quotation.mode === 'INLAND' ? 'Trucking' : 'TBD'),
    vesselOrFlight:
      quotation.mode === 'TRUCKING' || quotation.mode === 'INLAND'
        ? 'Xe đầu kéo 51D-882.41'
        : 'MSC AURORA',
    voyageNo:
      quotation.mode === 'TRUCKING' || quotation.mode === 'INLAND'
        ? 'TRIP-01'
        : '426E',
    pol: selectedOption?.pol || 'VNSGN',
    pod: selectedOption?.pod || 'USLAX',
    etd: fmt(etdDate),
    eta: fmt(etaDate),
    status: 'BOOKING_REQUESTED',
    containers,
    teu,
    chargeableWeightKg: selectedOption?.chargeableWeightKg || containers.reduce((s, c) => s + c.grossWeightKg, 0),
    volumeCbm: selectedOption?.volumeCbm || containers.reduce((s, c) => s + c.volumeCbm, 0),
    costLines,
    commissionRate: quotation.commissionRate,
    profitApproved: false,
    milestones: [
      {
        id: `ms-${seq}-1`,
        stage: 'BOOKING_REQUESTED',
        label: 'Booking Requested',
        plannedDate: fmt(today),
        actualDate: fmt(today),
        location: selectedOption?.pol || 'VNSGN',
        completed: true,
        notes: `Converted from ${quotation.quoteNo} v${quotation.version}`,
      },
      {
        id: `ms-${seq}-2`,
        stage: 'CONFIRMED',
        label: 'Carrier Booking Confirmed',
        plannedDate: fmt(new Date(today.getTime() + 1 * 86400_000)),
        location: selectedOption?.pol || 'VNSGN',
        completed: false,
      },
      {
        id: `ms-${seq}-3`,
        stage: 'GATE_IN',
        label: 'Container Gate-In / VGM Cut-off',
        plannedDate: fmt(new Date(today.getTime() + 3 * 86400_000)),
        location: selectedOption?.pol || 'VNSGN',
        completed: false,
      },
      {
        id: `ms-${seq}-4`,
        stage: 'DEPARTED',
        label: 'Vessel / Flight Departed (ETD)',
        plannedDate: fmt(etdDate),
        location: selectedOption?.pol || 'VNSGN',
        completed: false,
      },
      {
        id: `ms-${seq}-5`,
        stage: 'ARRIVED',
        label: 'Arrived Destination Port (ETA)',
        plannedDate: fmt(etaDate),
        location: selectedOption?.pod || 'USLAX',
        completed: false,
      },
      {
        id: `ms-${seq}-6`,
        stage: 'DELIVERED',
        label: 'Final Consignee Delivery',
        plannedDate: fmt(new Date(etaDate.getTime() + 3 * 86400_000)),
        location: selectedOption?.pod || 'USLAX',
        completed: false,
      },
    ],
    createdAt: today.toISOString(),
  };

  return { shipment, duplicate: false };
}

export function calculateAgingDays(dueDate: string, referenceDate = new Date()): number {
  const due = new Date(dueDate);
  const diff = referenceDate.getTime() - due.getTime();
  return Math.floor(diff / 86400_000);
}

export interface ExecutiveMetrics {
  totalRevenueUsd: number;
  totalCostUsd: number;
  grossProfitUsd: number;
  netProfitUsd: number;
  grossMarginPct: number;
  shipmentCount: number;
  totalTeu: number;
  conversionRatePct: number;
  arOutstandingUsd: number;
  apOutstandingUsd: number;
  overdueArUsd: number;
  pendingApprovalsCount: number;
}

export function computeExecutiveMetrics(
  shipments: Shipment[],
  quotations: Quotation[],
  invoices: Invoice[],
  usdToCurrency: Record<CurrencyCode, number>
): ExecutiveMetrics {
  let totalRevenueUsd = 0;
  let totalCostUsd = 0;
  let grossProfitUsd = 0;
  let netProfitUsd = 0;
  let totalTeu = 0;

  for (const s of shipments) {
    const fin = calculateShipmentReconciliation(s, usdToCurrency);
    totalRevenueUsd += fin.actualSellUsd;
    totalCostUsd += fin.actualBuyUsd;
    grossProfitUsd += fin.actualGrossProfitUsd;
    netProfitUsd += fin.netProfitUsd;
    totalTeu += s.teu;
  }

  const decidedQuotes = quotations.filter((q) => ['WON', 'LOST', 'SENT', 'APPROVED'].includes(q.status));
  const wonQuotes = quotations.filter((q) => q.status === 'WON');
  const conversionRatePct =
    decidedQuotes.length > 0 ? roundCurrency((wonQuotes.length / decidedQuotes.length) * 100, 'USD') : 0;

  let arOutstandingUsd = 0;
  let apOutstandingUsd = 0;
  let overdueArUsd = 0;
  for (const inv of invoices) {
    const balance = Math.max(0, inv.amountUsd - inv.paidUsd);
    if (inv.type === 'AR') {
      arOutstandingUsd += balance;
      if (inv.status === 'OVERDUE') overdueArUsd += balance;
    } else {
      apOutstandingUsd += balance;
    }
  }

  const pendingApprovalsCount =
    quotations.filter((q) => q.status === 'PENDING_APPROVAL').length +
    shipments.filter((s) => !s.profitApproved).length;

  return {
    totalRevenueUsd: roundCurrency(totalRevenueUsd, 'USD'),
    totalCostUsd: roundCurrency(totalCostUsd, 'USD'),
    grossProfitUsd: roundCurrency(grossProfitUsd, 'USD'),
    netProfitUsd: roundCurrency(netProfitUsd, 'USD'),
    grossMarginPct:
      totalRevenueUsd > 0 ? roundCurrency((grossProfitUsd / totalRevenueUsd) * 100, 'USD') : 0,
    shipmentCount: shipments.length,
    totalTeu: roundCurrency(totalTeu, 'USD'),
    conversionRatePct,
    arOutstandingUsd: roundCurrency(arOutstandingUsd, 'USD'),
    apOutstandingUsd: roundCurrency(apOutstandingUsd, 'USD'),
    overdueArUsd: roundCurrency(overdueArUsd, 'USD'),
    pendingApprovalsCount,
  };
}

export interface CustomerProfitabilityRow {
  customerId: string;
  companyName: string;
  segment: string;
  shipmentCount: number;
  teu: number;
  revenueUsd: number;
  grossProfitUsd: number;
  marginPct: number;
}

export function computeCustomerProfitability(
  customers: Customer[],
  shipments: Shipment[],
  usdToCurrency: Record<CurrencyCode, number>
): CustomerProfitabilityRow[] {
  return customers
    .map((c) => {
      const custShipments = shipments.filter((s) => s.customerId === c.id);
      let revenueUsd = 0;
      let grossProfitUsd = 0;
      let teu = 0;
      for (const s of custShipments) {
        const fin = calculateShipmentReconciliation(s, usdToCurrency);
        revenueUsd += fin.actualSellUsd;
        grossProfitUsd += fin.actualGrossProfitUsd;
        teu += s.teu;
      }
      return {
        customerId: c.id,
        companyName: c.companyName,
        segment: c.segment,
        shipmentCount: custShipments.length,
        teu: roundCurrency(teu, 'USD'),
        revenueUsd: roundCurrency(revenueUsd, 'USD'),
        grossProfitUsd: roundCurrency(grossProfitUsd, 'USD'),
        marginPct: revenueUsd > 0 ? roundCurrency((grossProfitUsd / revenueUsd) * 100, 'USD') : 0,
      };
    })
    .sort((a, b) => b.grossProfitUsd - a.grossProfitUsd);
}

export interface TradeLaneMetric {
  lane: string;
  pol: string;
  pod: string;
  shipments: number;
  teu: number;
  revenueUsd: number;
  grossProfitUsd: number;
  avgMarginPct: number;
}

export function computeTradeLaneAnalytics(
  shipments: Shipment[],
  usdToCurrency: Record<CurrencyCode, number>
): TradeLaneMetric[] {
  const map = new Map<string, TradeLaneMetric>();
  for (const s of shipments) {
    const lane = `${s.pol} → ${s.pod}`;
    const fin = calculateShipmentReconciliation(s, usdToCurrency);
    const curr = map.get(lane) || {
      lane,
      pol: s.pol,
      pod: s.pod,
      shipments: 0,
      teu: 0,
      revenueUsd: 0,
      grossProfitUsd: 0,
      avgMarginPct: 0,
    };
    curr.shipments += 1;
    curr.teu = roundCurrency(curr.teu + s.teu, 'USD');
    curr.revenueUsd = roundCurrency(curr.revenueUsd + fin.actualSellUsd, 'USD');
    curr.grossProfitUsd = roundCurrency(curr.grossProfitUsd + fin.actualGrossProfitUsd, 'USD');
    curr.avgMarginPct =
      curr.revenueUsd > 0 ? roundCurrency((curr.grossProfitUsd / curr.revenueUsd) * 100, 'USD') : 0;
    map.set(lane, curr);
  }
  return Array.from(map.values()).sort((a, b) => b.revenueUsd - a.revenueUsd);
}
