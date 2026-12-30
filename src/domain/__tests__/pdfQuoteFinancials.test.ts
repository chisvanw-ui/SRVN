import { describe, expect, it } from 'vitest';
import { calculateQuotationOptionFinancials } from '../logisticsEngine';
import { getClassicQuoteSellingSummary } from '../pdfQuoteFinancials';
import { createInitialSeedState } from '../seedData';
import type { QuotationChargeLine } from '../types';

const seed = createInitialSeedState();
const company = { ...seed.company, usdToCurrency: { ...seed.company.usdToCurrency, VND: 25000, EUR: 0.8 } };
const line = (id: string, currency: QuotationChargeLine['currency'], unitSell: number, category: 'LOCAL' | 'FREIGHT', quantity = 1): QuotationChargeLine => ({
  id, code: id, description: id, basis: 'FLAT', currency, unitSell, category, quantity, unitBuy: 987654321,
});
const option = {
  ...seed.quotations[0].options[0],
  lines: [line('freight-usd', 'USD', 300, 'FREIGHT'), line('freight-eur', 'EUR', 80, 'FREIGHT', 2),
    line('local-vnd', 'VND', 2500000, 'LOCAL'), line('local-usd', 'USD', 50, 'LOCAL')],
};

describe('Classic PDF customer-facing totals', () => {
  it.each([true, false])('shows one consistent 2%% discounted total for the 70-line regression (split=%s)', (splitLocal) => {
    const quote = { ...seed.quotations[0], discountType: 'PERCENT' as const, discountValue: 2 };
    const longOption = { ...option, lines: Array.from({ length: 70 }, (_, index) => line(`CHARGE-${index + 1}`, 'USD', 123.45 + index, 'LOCAL')) };
    const totals = getClassicQuoteSellingSummary(longOption, quote, company, splitLocal);
    expect(totals).toEqual({ grossSellUsd: 11056.5, discountUsd: 221.13, netSellUsd: 10835.37, routePriceUsd: 10835.37, routePriceKind: 'NET_TOTAL' });
    expect(totals.netSellUsd).toBe(calculateQuotationOptionFinancials(longOption, quote, company).netSellUsd);
  });

  it.each([
    { discountType: 'PERCENT' as const, discountValue: 2, discountUsd: 13, netSellUsd: 637 },
    { discountType: 'FIXED_USD' as const, discountValue: 25, discountUsd: 25, netSellUsd: 625 },
  ])('applies $discountType once to USD/EUR/VND charges, preserving a converted gross freight subtotal', ({ discountType, discountValue, discountUsd, netSellUsd }) => {
    const quote = { ...seed.quotations[0], discountType, discountValue };
    const split = getClassicQuoteSellingSummary(option, quote, company, true);
    expect(split).toEqual({ grossSellUsd: 650, discountUsd, netSellUsd, routePriceUsd: 500, routePriceKind: 'FREIGHT_BEFORE_DISCOUNT' });
    const combined = getClassicQuoteSellingSummary(option, quote, company, false);
    expect(combined).toEqual({ ...split, routePriceUsd: netSellUsd, routePriceKind: 'NET_TOTAL' });
    const canonical = calculateQuotationOptionFinancials(option, quote, company);
    expect(split.netSellUsd).toBe(canonical.netSellUsd);
    expect(split.discountUsd).toBe(canonical.discountUsd);
  });

  it('uses the engine discount cap without subtracting a fixed discount again from the freight-only row', () => {
    const quote = { ...seed.quotations[0], discountType: 'FIXED_USD' as const, discountValue: 999 };
    expect(getClassicQuoteSellingSummary(option, quote, company, true)).toEqual({
      grossSellUsd: 650, discountUsd: 650, netSellUsd: 0, routePriceUsd: 500, routePriceKind: 'FREIGHT_BEFORE_DISCOUNT',
    });
  });

  it('uses the net total when there is no separate local table, including non-USD freight', () => {
    const quote = { ...seed.quotations[0], discountType: 'PERCENT' as const, discountValue: 2 };
    const freightOnly = { ...option, lines: [line('eur-only', 'EUR', 80, 'FREIGHT', 2)] };
    expect(getClassicQuoteSellingSummary(freightOnly, quote, company, true)).toEqual({
      grossSellUsd: 200, discountUsd: 4, netSellUsd: 196, routePriceUsd: 196, routePriceKind: 'NET_TOTAL',
    });
  });

  it('exports selling amounts only, without internal buy prices, margins or commission', () => {
    const totals = getClassicQuoteSellingSummary(option, seed.quotations[0], company, true);
    expect(Object.keys(totals).sort()).toEqual(['discountUsd', 'grossSellUsd', 'netSellUsd', 'routePriceKind', 'routePriceUsd']);
    expect(JSON.stringify(totals)).not.toContain('987654321');
  });
});
