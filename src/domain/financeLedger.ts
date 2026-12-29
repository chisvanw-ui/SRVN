import type { CurrencyCode, Invoice, InvoiceType, PaymentRecord, Shipment } from './types.ts';
import { calculateShipmentReconciliation, roundCurrency } from './logisticsEngine.ts';
import { workspaceDocId } from './workspaceAccess.ts';

export type InvoicePaymentError = 'INVALID_AMOUNT' | 'OVERPAYMENT' | 'INVALID_INVOICE' | 'INVALID_PAYMENT' | 'KEY_CONFLICT';
export type InvoicePaymentResult =
  | { ok: true; invoice: Invoice; payment: PaymentRecord; duplicate: boolean }
  | { ok: false; error: InvoicePaymentError };

function usdCents(amount: number): number | null {
  if (!Number.isFinite(amount)) return null;
  const cents = Math.round((amount + Number.EPSILON) * 100);
  return Number.isSafeInteger(cents) ? cents : null;
}

function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Post the same USD minor units to the payment ledger and invoice balance. */
export function applyInvoicePayment(invoice: Invoice, incoming: PaymentRecord): InvoicePaymentResult {
  if (!incoming || typeof incoming !== 'object') return { ok: false, error: 'INVALID_PAYMENT' };
  const cents = usdCents(incoming.amountUsd);
  if (cents === null || cents <= 0 || Math.abs(incoming.amountUsd * 100 - cents) > 0.000001) {
    return { ok: false, error: 'INVALID_AMOUNT' };
  }
  if (typeof incoming.id !== 'string' || !incoming.id.trim()
    || typeof incoming.recordedBy !== 'string' || !incoming.recordedBy.trim()
    || typeof incoming.referenceNo !== 'string' || typeof incoming.date !== 'string' || !isCalendarDate(incoming.date)
    || !['WIRE_TRANSFER', 'LC', 'CHECK', 'CASH'].includes(incoming.method)) {
    return { ok: false, error: 'INVALID_PAYMENT' };
  }
  if (!invoice || !Array.isArray(invoice.payments)) return { ok: false, error: 'INVALID_INVOICE' };
  const payment = { ...incoming, amountUsd: cents / 100, referenceNo: incoming.referenceNo.trim() };
  const existing = invoice.payments.find((entry) => entry?.id === payment.id);
  if (existing) {
    const same = ['amountUsd', 'date', 'method', 'referenceNo', 'recordedBy'].every(
      (field) => existing[field as keyof PaymentRecord] === payment[field as keyof PaymentRecord],
    );
    return same ? { ok: true, invoice, payment: existing, duplicate: true } : { ok: false, error: 'KEY_CONFLICT' };
  }
  const amount = usdCents(invoice.amountUsd);
  const paid = usdCents(invoice.paidUsd);
  if (amount === null || amount < 0 || paid === null || paid < 0 || paid > amount
    || Math.abs(invoice.amountUsd * 100 - amount) > 0.000001 || Math.abs(invoice.paidUsd * 100 - paid) > 0.000001) {
    return { ok: false, error: 'INVALID_INVOICE' };
  }
  let recordedCents = 0;
  const recordedIds = new Set<string>();
  for (const entry of invoice.payments) {
    if (!entry || typeof entry !== 'object') return { ok: false, error: 'INVALID_INVOICE' };
    const entryCents = usdCents(entry.amountUsd);
    if (entryCents === null || entryCents <= 0 || Math.abs(entry.amountUsd * 100 - entryCents) > 0.000001
      || typeof entry.id !== 'string' || !entry.id.trim() || recordedIds.has(entry.id)) {
      return { ok: false, error: 'INVALID_INVOICE' };
    }
    recordedIds.add(entry.id);
    recordedCents += entryCents;
    if (!Number.isSafeInteger(recordedCents) || recordedCents > paid) return { ok: false, error: 'INVALID_INVOICE' };
  }
  // Imported opening balances may legitimately predate the detailed ledger.
  // Never repair inconsistent historical totals by clipping a new payment.
  if (cents > amount - paid) return { ok: false, error: 'OVERPAYMENT' };
  const paidCents = paid + cents;
  return {
    ok: true, payment, duplicate: false,
    invoice: {
      ...invoice, paidUsd: paidCents / 100,
      status: paidCents === amount ? 'PAID' : 'PARTIAL',
      payments: [...invoice.payments, payment],
    },
  };
}

export function buildInvoiceFromShipment(
  shipment: Shipment,
  type: InvoiceType,
  existingInvoices: Invoice[],
  usdToCurrency: Record<CurrencyCode, number>,
  now = new Date(),
): { invoice: Invoice; duplicate: boolean } {
  const existing = existingInvoices.find((invoice) => invoice.shipmentId === shipment.id && invoice.type === type);
  if (existing) return { invoice: existing, duplicate: true };
  if (!['AR', 'AP'].includes(type) || !Number.isFinite(now.getTime()) || !shipment.id.trim()) {
    throw new Error('Invalid invoice request.');
  }
  if (!Array.isArray(shipment.costLines) || shipment.costLines.some((line) => !line ||
    !Number.isFinite(type === 'AR' ? line.actualSell : line.actualBuy)
    || (line.currency !== 'USD' && (!Number.isFinite(usdToCurrency[line.currency]) || usdToCurrency[line.currency] <= 0)))) {
    throw new Error('Check shipment amounts and exchange rates before issuing the invoice.');
  }
  const totals = calculateShipmentReconciliation(shipment, usdToCurrency);
  const amount = type === 'AR' ? totals.actualSellUsd : totals.actualBuyUsd;
  const cents = usdCents(amount);
  if (cents === null || cents <= 0) throw new Error('An invoice requires a positive amount.');
  // Independent sessions derive one document ID per shipment and invoice type.
  // Existing invoices keep their original identifiers and numbering unchanged.
  const id = workspaceDocId('invoice', `${type}_${shipment.id}`);
  const due = new Date(now.getTime() + 30 * 86400_000);
  return {
    duplicate: false,
    invoice: {
      id, invoiceNo: `${type}-${id.slice(`invoice__${type}_`.length)}`,
      type, shipmentId: shipment.id, shipmentJobNo: shipment.jobNo,
      counterpartyName: type === 'AR' ? shipment.customerName : shipment.carrierName,
      currency: 'USD', amountOriginal: cents / 100, amountUsd: cents / 100, paidUsd: 0,
      issueDate: now.toISOString().slice(0, 10), dueDate: due.toISOString().slice(0, 10),
      status: 'ISSUED', payments: [],
    },
  };
}

export interface InvoiceCashFlowMonth { month: string; cashIn: number; cashOut: number }

/** Aggregate recorded USD payments only; never fabricate history from a paid balance. */
export function computeInvoiceCashFlow(invoices: Invoice[], referenceDate = new Date(), months = 6): InvoiceCashFlowMonth[] {
  if (!Number.isSafeInteger(months) || months < 1 || months > 120 || !Number.isFinite(referenceDate.getTime())) {
    throw new Error('Invalid cash-flow period.');
  }
  const parts = new Intl.DateTimeFormat('en', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit' }).formatToParts(referenceDate);
  const year = Number(parts.find((part) => part.type === 'year')!.value);
  const month = Number(parts.find((part) => part.type === 'month')!.value);
  const end = year * 12 + month - 1;
  const rows: InvoiceCashFlowMonth[] = Array.from({ length: months }, (_, offset) => {
    const index = end - months + 1 + offset;
    return { month: `${Math.floor(index / 12)}-${String(index % 12 + 1).padStart(2, '0')}`, cashIn: 0, cashOut: 0 };
  });
  const byMonth = new Map(rows.map((row) => [row.month, row]));
  for (const invoice of invoices) {
    if (!invoice || !Array.isArray(invoice.payments)) continue;
    for (const payment of invoice.payments) {
      if (!payment || !isCalendarDate(payment.date) || !Number.isFinite(payment.amountUsd) || payment.amountUsd <= 0) continue;
      const row = byMonth.get(payment.date.slice(0, 7));
      if (!row) continue;
      if (invoice.type === 'AR') row.cashIn = roundCurrency(row.cashIn + payment.amountUsd, 'USD');
      if (invoice.type === 'AP') row.cashOut = roundCurrency(row.cashOut + payment.amountUsd, 'USD');
    }
  }
  return rows;
}
