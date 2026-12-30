import { describe, expect, it } from 'vitest';
import { applyInvoicePayment, buildInvoiceFromShipment, computeInvoiceCashFlow } from '../financeLedger';
import { createInitialSeedState } from '../seedData';
import type { Invoice, PaymentRecord } from '../types';

const invoice = (overrides: Partial<Invoice> = {}): Invoice => ({
  id: 'invoice-a', invoiceNo: 'AR-existing-001', type: 'AR', shipmentId: 'shipment-a', shipmentJobNo: 'SR-a',
  counterpartyName: 'Customer', currency: 'USD', amountOriginal: 100, amountUsd: 100, paidUsd: 0,
  issueDate: '2026-12-01', dueDate: '2026-12-31', status: 'ISSUED', payments: [], ...overrides,
});
const payment = (amountUsd: number, id = 'payment-a', overrides: Partial<PaymentRecord> = {}): PaymentRecord => ({
  id, date: '2026-12-29', amountUsd, method: 'WIRE_TRANSFER', referenceNo: '', recordedBy: 'Finance', ...overrides,
});

describe('invoice payment ledger', () => {
  it('posts identical minor units to balance and ledger while leaving a missing bank reference empty', () => {
    const original = invoice();
    const posted = applyInvoicePayment(original, payment(30));
    expect(posted.ok).toBe(true);
    if (!posted.ok) return;
    expect(posted.invoice.paidUsd).toBe(30);
    expect(posted.invoice.payments[0]).toMatchObject({ amountUsd: 30, referenceNo: '' });
    expect(posted.invoice.status).toBe('PARTIAL');
    expect(original.paidUsd).toBe(0);
    expect(original.payments).toEqual([]);
  });

  it('rejects overpayment without clipping the invoice total or appending an inconsistent ledger row', () => {
    const original = invoice({ paidUsd: 80, payments: [payment(80, 'previous')] });
    expect(applyInvoicePayment(original, payment(21))).toEqual({ ok: false, error: 'OVERPAYMENT' });
    expect(original.paidUsd).toBe(80);
    expect(original.payments).toHaveLength(1);
  });

  it('keeps a final one-cent balance PARTIAL until that cent is paid', () => {
    const partial = applyInvoicePayment(invoice(), payment(99.99));
    expect(partial.ok).toBe(true);
    if (!partial.ok) return;
    expect(partial.invoice.status).toBe('PARTIAL');
    const complete = applyInvoicePayment(partial.invoice, payment(0.01, 'last-cent'));
    expect(complete.ok).toBe(true);
    if (!complete.ok) return;
    expect(complete.invoice).toMatchObject({ paidUsd: 100, status: 'PAID' });
    expect(complete.invoice.payments.map((entry) => entry.amountUsd)).toEqual([99.99, 0.01]);
  });

  it('treats a retry with the same payment ID as idempotent and rejects changed content', () => {
    const first = applyInvoicePayment(invoice(), payment(100));
    if (!first.ok) throw new Error('Fixture payment failed');
    const retried = applyInvoicePayment(first.invoice, payment(100));
    expect(retried).toMatchObject({ ok: true, duplicate: true });
    if (retried.ok) expect(retried.invoice).toBe(first.invoice);
    expect(applyInvoicePayment(first.invoice, payment(99))).toEqual({ ok: false, error: 'KEY_CONFLICT' });
    expect(first.invoice.payments).toHaveLength(1);
  });

  it('revalidates the next distinct command against the committed balance', () => {
    const first = applyInvoicePayment(invoice(), payment(60, 'command-1'));
    if (!first.ok) throw new Error('Fixture payment failed');
    expect(applyInvoicePayment(first.invoice, payment(60, 'command-2'))).toEqual({ ok: false, error: 'OVERPAYMENT' });
    const rest = applyInvoicePayment(first.invoice, payment(40, 'command-3'));
    expect(rest).toMatchObject({ ok: true, invoice: { paidUsd: 100, status: 'PAID' } });
  });

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY, 0.005, 12.345])('rejects invalid USD amount %s', (amount) => {
    expect(applyInvoicePayment(invoice(), payment(amount))).toEqual({ ok: false, error: 'INVALID_AMOUNT' });
  });

  it('accepts ordinary floating point representation error without inventing a cent', () => {
    expect(applyInvoicePayment(invoice(), payment(0.1 + 0.2))).toMatchObject({ ok: true, invoice: { paidUsd: 0.3, payments: [{ amountUsd: 0.3 }] } });
    expect(applyInvoicePayment(invoice({ paidUsd: 0.005 }), payment(1))).toEqual({ ok: false, error: 'INVALID_INVOICE' });
  });

  it('uses recorded USD balances for a foreign-currency invoice without converting them twice', () => {
    const result = applyInvoicePayment(invoice({ currency: 'VND', amountOriginal: 2545000, paidUsd: 20, payments: [payment(20, 'old')] }), payment(30));
    expect(result).toMatchObject({ ok: true, invoice: { amountOriginal: 2545000, amountUsd: 100, paidUsd: 50, currency: 'VND' } });
  });

  it('preserves imported opening balances but refuses a ledger exceeding its paid balance', () => {
    expect(applyInvoicePayment(invoice({ paidUsd: 50 }), payment(20))).toMatchObject({ ok: true, invoice: { paidUsd: 70, payments: [{ amountUsd: 20 }] } });
    const inconsistent = invoice({ payments: [payment(80, 'old')] });
    expect(applyInvoicePayment(inconsistent, payment(30))).toEqual({ ok: false, error: 'INVALID_INVOICE' });
    expect(inconsistent.paidUsd).toBe(0);
    const duplicateLedger = invoice({ paidUsd: 80, payments: [payment(40, 'old'), payment(40, 'old')] });
    expect(applyInvoicePayment(duplicateLedger, payment(10))).toEqual({ ok: false, error: 'INVALID_INVOICE' });
  });

  it('fails closed for malformed imported ledger and payment metadata without throwing', () => {
    for (const payments of [undefined, null, [null]]) {
      expect(applyInvoicePayment(invoice({ payments: payments as unknown as PaymentRecord[] }), payment(10))).toEqual({ ok: false, error: 'INVALID_INVOICE' });
    }
    for (const field of ['id', 'date', 'recordedBy', 'referenceNo'] as const) {
      expect(applyInvoicePayment(invoice(), payment(10, 'new', { [field]: null } as unknown as Partial<PaymentRecord>))).toEqual({ ok: false, error: 'INVALID_PAYMENT' });
    }
    expect(applyInvoicePayment(invoice(), payment(10, 'new', { date: '2026-02-30' }))).toEqual({ ok: false, error: 'INVALID_PAYMENT' });
  });
});

describe('full shipment invoice creation', () => {
  const seed = createInitialSeedState();
  const shipment = {
    ...seed.shipments[0], id: 'confirmed-shipment', overheadUsd: 50,
    costLines: [
      { id: 'usd', category: 'FREIGHT' as const, description: 'Freight', vendorOrCustomer: 'Carrier', currency: 'USD' as const, quotedBuy: 500, actualBuy: 500, quotedSell: 1000, actualSell: 1000 },
      { id: 'vnd', category: 'LOCAL' as const, description: 'Local', vendorOrCustomer: 'Carrier', currency: 'VND' as const, quotedBuy: 2545000, actualBuy: 2545000, quotedSell: 5090000, actualSell: 5090000 },
      { id: 'eur', category: 'LOCAL' as const, description: 'Local', vendorOrCustomer: 'Carrier', currency: 'EUR' as const, quotedBuy: 92, actualBuy: 92, quotedSell: 138, actualSell: 138 },
      { id: 'discount', category: 'OTHER' as const, description: 'Discount', vendorOrCustomer: 'Customer', currency: 'USD' as const, quotedBuy: 0, actualBuy: 0, quotedSell: -135, actualSell: -135 },
    ],
  };
  const now = new Date('2027-01-15T00:00:00Z');

  it('issues actual discounted AR and vendor AP in USD, leaving overhead out of payable', () => {
    const ar = buildInvoiceFromShipment(shipment, 'AR', [], seed.company.usdToCurrency, now).invoice;
    const ap = buildInvoiceFromShipment(shipment, 'AP', [], seed.company.usdToCurrency, now).invoice;
    expect(ar).toMatchObject({ currency: 'USD', amountOriginal: 1215, amountUsd: 1215, issueDate: '2027-01-15', dueDate: '2027-02-14' });
    expect(ap).toMatchObject({ amountUsd: 700, counterpartyName: shipment.carrierName });
    expect(ar.id).not.toBe(ap.id);
  });

  it('reuses existing invoice history and derives the same ID for independent empty snapshots', () => {
    const first = buildInvoiceFromShipment(shipment, 'AR', [], seed.company.usdToCurrency, now).invoice;
    const competing = buildInvoiceFromShipment(shipment, 'AR', [], seed.company.usdToCurrency, new Date('2027-01-16T00:00:00Z')).invoice;
    expect(competing.id).toBe(first.id);
    expect(competing.invoiceNo).toBe(first.invoiceNo);
    const original = { ...first, id: 'legacy-id', invoiceNo: 'AR-2026-0500', paidUsd: 1215, status: 'PAID' as const, payments: [payment(1215)] };
    expect(buildInvoiceFromShipment(shipment, 'AR', [original], seed.company.usdToCurrency, now)).toEqual({ invoice: original, duplicate: true });
    expect(buildInvoiceFromShipment(shipment, 'AP', [original], seed.company.usdToCurrency, now).duplicate).toBe(false);
    expect(buildInvoiceFromShipment({ ...shipment, id: 'x'.repeat(128) }, 'AR', [], seed.company.usdToCurrency, now).invoice.id.length).toBeLessThanOrEqual(128);
  });

  it('rejects invalid FX and zero-value invoices instead of assuming one-to-one currency', () => {
    expect(() => buildInvoiceFromShipment(shipment, 'AR', [], { ...seed.company.usdToCurrency, EUR: 0 }, now)).toThrow(/exchange rates/);
    expect(() => buildInvoiceFromShipment({ ...shipment, costLines: [] }, 'AR', [], seed.company.usdToCurrency, now)).toThrow(/positive amount/);
  });
});

describe('cash flow from actual payment history', () => {
  it('sums only recorded payments in their own months, including foreign-currency invoice payments already in USD', () => {
    const result = computeInvoiceCashFlow([
      invoice({ paidUsd: 999, currency: 'VND', amountOriginal: 2545000, payments: [payment(20, 'dec', { date: '2026-12-05' }), payment(30, 'jan', { date: '2027-01-01' }), payment(10, 'old', { date: '2026-07-01' }), payment(99, 'future', { date: '2027-02-01' })] }),
      invoice({ id: 'ap', type: 'AP', payments: [payment(7.25, 'cost', { date: '2026-12-20' })] }),
      invoice({ id: 'opening-only', paidUsd: 500, payments: [] }),
    ], new Date('2026-12-31T18:00:00Z'));
    // 01:00 on 1 January in Vietnam, even if the host is still in December.
    expect(result.map((row) => row.month)).toEqual(['2026-08', '2026-09', '2026-10', '2026-11', '2026-12', '2027-01']);
    expect(result[4]).toEqual({ month: '2026-12', cashIn: 20, cashOut: 7.25 });
    expect(result[5]).toEqual({ month: '2027-01', cashIn: 30, cashOut: 0 });
    expect(result[0]).toEqual({ month: '2026-08', cashIn: 0, cashOut: 0 });
  });

  it('keeps missing or malformed history out of the chart without inventing opening-balance dates', () => {
    const bad = invoice({ payments: [null, payment(20, 'invalid-date', { date: '2026-02-30' })] as unknown as PaymentRecord[] });
    const rows = computeInvoiceCashFlow([invoice({ payments: null as unknown as PaymentRecord[] }), bad], new Date('2026-12-29T00:00:00Z'), 1);
    expect(rows).toEqual([{ month: '2026-12', cashIn: 0, cashOut: 0 }]);
  });
});
