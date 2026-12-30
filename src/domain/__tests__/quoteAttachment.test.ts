import { describe, expect, it } from 'vitest';
import { createInitialSeedState } from '../seedData';
import {
  createQuotePdfAttachment, isCurrentQuoteAttachment, MAX_QUOTE_PDF_BYTES,
  quoteAttachmentRevision, validateQuotePdfFile,
} from '../quoteAttachment';

const seed = createInitialSeedState();
const quote = seed.quotations[0];
const company = seed.company;
const context = { actorId: 'test-owner', quoteId: quote.id, contentRevision: quoteAttachmentRevision(quote, company) };
const bytes = new TextEncoder().encode('%PDF-1.4\nfixture\n%%EOF');

describe('ephemeral quotation PDF attachment', () => {
  it('uses the same bounded PDF validation for generated documents and manual uploads', () => {
    for (const source of ['generated', 'uploaded'] as const) {
      const attachment = createQuotePdfAttachment(bytes, 'Báo-giá.pdf', context, { source, uiLanguage: 'vi' });
      expect(atob(attachment.contentBase64)).toBe('%PDF-1.4\nfixture\n%%EOF');
      expect(attachment.byteLength).toBe(bytes.byteLength);
      expect(attachment.contentType).toBe('application/pdf');
      expect(isCurrentQuoteAttachment(attachment, context)).toBe(true);
      expect(() => createQuotePdfAttachment(new TextEncoder().encode('<html>'), 'fake.pdf', context, { source, uiLanguage: 'vi' })).toThrow('PDF hợp lệ');
    }
    expect(() => validateQuotePdfFile({ name: 'max.PDF', size: MAX_QUOTE_PDF_BYTES }, 'en')).not.toThrow();
    expect(() => validateQuotePdfFile({ name: 'large.pdf', size: MAX_QUOTE_PDF_BYTES + 1 }, 'en')).toThrow('8 MiB');
    expect(() => validateQuotePdfFile({ name: 'empty.pdf', size: 0 }, 'en')).toThrow();
    expect(() => validateQuotePdfFile({ name: 'text.txt', size: 10 }, 'en')).toThrow();
    expect(() => createQuotePdfAttachment(new Uint8Array(MAX_QUOTE_PDF_BYTES + 1), 'oversize.pdf', context, { source: 'generated', uiLanguage: 'en' })).toThrow('8 MiB');
  });

  it('rejects another actor, quotation, or revised customer-facing content', () => {
    const attachment = createQuotePdfAttachment(bytes, 'quote.pdf', context, { source: 'generated', uiLanguage: 'en' });
    expect(isCurrentQuoteAttachment(attachment, { ...context, actorId: 'next-user' })).toBe(false);
    expect(isCurrentQuoteAttachment(attachment, { ...context, quoteId: 'next-quote' })).toBe(false);
    const edited = { ...quote, options: quote.options.map((option) => ({ ...option, lines: option.lines.map((line) => ({ ...line, unitSell: line.unitSell + 7 })) })) };
    expect(isCurrentQuoteAttachment(attachment, { ...context, contentRevision: quoteAttachmentRevision(edited, company) })).toBe(false);
    expect(isCurrentQuoteAttachment(attachment, { ...context, contentRevision: quoteAttachmentRevision(quote, { ...company, headquarters: 'New letterhead address' }) })).toBe(false);
    expect(quoteAttachmentRevision(quote, { ...company, usdToCurrency: { ...company.usdToCurrency, VND: company.usdToCurrency.VND + 1 } })).not.toBe(context.contentRevision);
    expect(quoteAttachmentRevision({ ...quote, selectedOptionId: 'another-route' }, company)).not.toBe(context.contentRevision);
  });

  it('keeps purchase prices, internal profits and private review notes out of the revision metadata', () => {
    const internal = {
      ...quote, overheadUsd: 987654321, commissionRate: 0.912345,
      managerWatchNote: 'PRIVATE_REVIEW_NOTE', approvalNote: 'PRIVATE_APPROVAL',
      versions: [{ version: 1, savedAt: '', savedBy: 'private-user', changeNote: 'PRIVATE_HISTORY', totalSellUsd: 1, grossProfitUsd: 777777, netProfitUsd: 666666 }],
      options: quote.options.map((option) => ({ ...option, lines: option.lines.map((line) => ({ ...line, unitBuy: 987654321 })) })),
    };
    const revision = quoteAttachmentRevision(internal, company);
    expect(revision).toBe(context.contentRevision);
    for (const value of ['unitBuy', '987654321', 'commissionRate', 'PRIVATE_', 'grossProfit', 'netProfit']) expect(revision).not.toContain(value);
    const reordered = { ...company, usdToCurrency: Object.fromEntries(Object.entries(company.usdToCurrency).reverse()) as typeof company.usdToCurrency };
    expect(quoteAttachmentRevision(quote, reordered)).toBe(context.contentRevision);
  });
});
