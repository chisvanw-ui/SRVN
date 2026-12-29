import { calculateQuotationOptionFinancials } from './logisticsEngine';
import { groupQuoteLines } from './pdfTemplateEngine';
import type { CompanySettings, Quotation, QuotationRouteOption } from './types';

/** Customer-facing amounts only; all monetary calculations stay in the shared engine. */
export function getClassicQuoteSellingSummary(
  option: QuotationRouteOption,
  quote: Quotation,
  company: CompanySettings,
  splitLocal: boolean,
) {
  const { grossSellUsd, discountUsd, netSellUsd } = calculateQuotationOptionFinancials(option, quote, company);
  const { freightLines, localLines } = groupQuoteLines(option.lines, splitLocal);
  const freightOnly = splitLocal && freightLines.length > 0 && localLines.length > 0;
  return {
    grossSellUsd,
    discountUsd,
    netSellUsd,
    // A separate freight table is a gross subtotal. Apply the quotation-wide
    // discount once in the final summary, including when it is a fixed USD amount.
    routePriceUsd: freightOnly
      ? calculateQuotationOptionFinancials({ ...option, lines: freightLines }, quote, company).grossSellUsd
      : netSellUsd,
    routePriceKind: freightOnly ? 'FREIGHT_BEFORE_DISCOUNT' as const : 'NET_TOTAL' as const,
  };
}
