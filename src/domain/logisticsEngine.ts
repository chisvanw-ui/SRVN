import type {
  CompanySettings,
  ContainerRecord,
  ContainerType,
  CurrencyCode,
  Customer,
  Invoice,
  Quotation,
  QuotationRouteOption,
  Shipment,
  ShipmentCostLine,
} from './types.ts';
import { workspaceDocId } from './workspaceAccess.ts';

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

/** Record an actual container against the quoted equipment before adding extra capacity. */
export function registerShipmentContainer(containers: ContainerRecord[], container: ContainerRecord): ContainerRecord[] {
  const containerNo = container.containerNo.trim().toUpperCase();
  if (!containerNo || containers.some((existing) => existing.containerNo.trim().toUpperCase() === containerNo)) {
    return containers;
  }
  const incoming = { ...container, containerNo, sealNo: container.sealNo.trim().toUpperCase() };
  const plannedIndex = containers.findIndex((existing) => existing.type === incoming.type && !existing.containerNo.trim());
  if (plannedIndex === -1) return [...containers, incoming];
  return containers.map((existing, index) => index === plannedIndex ? { ...incoming, id: existing.id } : existing);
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
    // Round an invoice line in its original currency before exchanging it, just as
    // the shipment ledger does. Otherwise fractional quantities can change the
    // quoted total by a cent when the quote is converted into a shipment.
    const lineBuyUsd = toUsd(roundCurrency(line.unitBuy * qty, line.currency), line.currency, company.usdToCurrency);
    const lineSellUsd = toUsd(roundCurrency(line.unitSell * qty, line.currency), line.currency, company.usdToCurrency);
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
  overheadUsd: number;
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
  // Historical shipments do not carry an overhead snapshot; preserve their
  // previous zero-overhead calculation rather than deriving it from a live quote.
  const overheadUsd = roundCurrency(Math.max(0, shipment.overheadUsd ?? 0), 'USD');
  const netProfitUsd = roundCurrency(actualGrossProfitUsd - commissionUsd - overheadUsd, 'USD');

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
    overheadUsd,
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
  opsOwnerName: string,
  company: Pick<CompanySettings, 'usdToCurrency' | 'minMarginApprovalPct' | 'maxDiscountNoApprovalPct'>,
): { shipment: Shipment; duplicate: boolean } {
  const idempotencyKey = buildQuotationIdempotencyKey(quotation.id, quotation.version);
  const existing = existingShipments.find(
    (s) => s.idempotencyKey === idempotencyKey || s.sourceQuoteId === quotation.id
  );
  if (existing) {
    return { shipment: existing, duplicate: true };
  }
  if (quotation.convertedShipmentId) {
    throw new Error('This quotation already references a shipment. Review its history before converting again.');
  }

  const selectedOption = quotation.options.find((o) => o.id === quotation.selectedOptionId);
  if (!selectedOption || !selectedOption.pol.trim() || !selectedOption.pod.trim() || !selectedOption.lines.length) {
    throw new Error('Select a priced route before converting the quotation.');
  }
  if (![quotation.discountValue, quotation.commissionRate, quotation.overheadUsd].every(Number.isFinite)
    || selectedOption.lines.some((line) =>
      ![line.quantity, line.unitBuy, line.unitSell, line.unitBuy * line.quantity, line.unitSell * line.quantity].every(Number.isFinite)
      || line.quantity < 0
      || (line.currency !== 'USD' && (!Number.isFinite(company.usdToCurrency[line.currency]) || company.usdToCurrency[line.currency] <= 0)))
    || selectedOption.containers.some((mix) => !Number.isSafeInteger(mix.quantity) || mix.quantity < 0)) {
    throw new Error('Check the quotation amounts, quantities and exchange rates before converting.');
  }

  // Independent clients may not have received each other's snapshots yet. A
  // stable document identity lets the existing revision/create rules reject the
  // competing write instead of persisting two shipments for one quotation.
  const shipmentId = workspaceDocId('shipment', quotation.id);
  const seq = shipmentId.slice('shipment__'.length);
  const today = new Date();
  const fmt = (d: Date) => d.toISOString().slice(0, 10);

  const containers = selectedOption.containers.flatMap((mix, idx) =>
    Array.from({ length: mix.quantity }, (_, i) => ({
      id: `cnt-${seq}-${idx}-${i}`,
      containerNo: '',
      sealNo: '',
      type: mix.type,
      grossWeightKg: 0,
      vgmKg: 0,
      volumeCbm: 0,
    }))
  );

  const teu = calculateTeu(containers);
  const costLines: ShipmentCostLine[] = selectedOption.lines.map((line, i) => ({
    id: `cl-${seq}-${i}`,
    category: line.category || (i === 0 ? 'FREIGHT' : line.code === 'THC' || line.code === 'DOC' ? 'LOCAL' : 'SURCHARGE'),
    description: `${line.code} - ${line.description}`,
    vendorOrCustomer: selectedOption.carrierName,
    currency: line.currency,
    quotedBuy: roundCurrency(line.unitBuy * line.quantity, line.currency),
    actualBuy: roundCurrency(line.unitBuy * line.quantity, line.currency),
    quotedSell: roundCurrency(line.unitSell * line.quantity, line.currency),
    actualSell: roundCurrency(line.unitSell * line.quantity, line.currency),
  }));
  const financials = calculateQuotationOptionFinancials(selectedOption, quotation, company);
  if (financials.discountUsd > 0) {
    // Keep native-currency charge lines intact. A separate USD credit carries
    // the exact agreed discount into reconciliation and the AR invoice amount.
    costLines.push({
      id: `cl-${seq}-discount`, category: 'OTHER',
      description: `DISCOUNT - ${quotation.quoteNo} (${quotation.discountType === 'PERCENT' ? `${quotation.discountValue}%` : 'USD'})`,
      vendorOrCustomer: quotation.customerName, currency: 'USD',
      quotedBuy: 0, actualBuy: 0,
      quotedSell: -financials.discountUsd, actualSell: -financials.discountUsd,
    });
  }

  const shipment: Shipment = {
    id: shipmentId,
    jobNo: `SR-${seq}`,
    bookingNo: '',
    mblOrMawb: '',
    hblOrHawb: '',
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
    carrierName: selectedOption.carrierName,
    vesselOrFlight: '',
    voyageNo: '',
    pol: selectedOption.pol,
    pod: selectedOption.pod,
    etd: '',
    eta: '',
    status: 'BOOKING_REQUESTED',
    containers,
    teu,
    chargeableWeightKg: selectedOption.chargeableWeightKg ?? 0,
    volumeCbm: selectedOption.volumeCbm ?? 0,
    costLines,
    commissionRate: Math.max(0, quotation.commissionRate),
    overheadUsd: financials.overheadUsd,
    profitApproved: false,
    milestones: [
      {
        id: `ms-${seq}-1`,
        stage: 'BOOKING_REQUESTED',
        label: 'Booking Requested',
        plannedDate: fmt(today),
        actualDate: fmt(today),
        location: selectedOption.pol,
        completed: true,
        notes: `Converted from ${quotation.quoteNo} v${quotation.version}`,
      },
      {
        id: `ms-${seq}-2`,
        stage: 'CONFIRMED',
        label: 'Carrier Booking Confirmed',
        plannedDate: '',
        location: selectedOption.pol,
        completed: false,
      },
      {
        id: `ms-${seq}-3`,
        stage: 'GATE_IN',
        label: 'Container Gate-In / VGM Cut-off',
        plannedDate: '',
        location: selectedOption.pol,
        completed: false,
      },
      {
        id: `ms-${seq}-4`,
        stage: 'DEPARTED',
        label: 'Vessel / Flight Departed (ETD)',
        plannedDate: '',
        location: selectedOption.pol,
        completed: false,
      },
      {
        id: `ms-${seq}-5`,
        stage: 'ARRIVED',
        label: 'Arrived Destination Port (ETA)',
        plannedDate: '',
        location: selectedOption.pod,
        completed: false,
      },
      {
        id: `ms-${seq}-6`,
        stage: 'DELIVERED',
        label: 'Final Consignee Delivery',
        plannedDate: '',
        location: selectedOption.pod,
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
