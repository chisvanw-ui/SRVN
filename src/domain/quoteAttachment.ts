import type { PdfLangMode } from './pdfTemplateEngine';
import type { CompanySettings, Language, Quotation } from './types';

export const MAX_QUOTE_PDF_BYTES = 8 * 1024 * 1024;
export class QuotePdfAttachmentError extends Error {}

export interface QuoteAttachmentContext {
  actorId: string;
  quoteId: string;
  contentRevision: string;
}

/** Ephemeral UI data only. Never store the PDF or its revision in workspace_records. */
export interface QuotePdfAttachment extends QuoteAttachmentContext {
  filename: string;
  contentBase64: string;
  contentType: 'application/pdf';
  byteLength: number;
  source: 'generated' | 'uploaded';
  language?: PdfLangMode;
}

/**
 * Exact comparison of the customer-facing content, including same-version edits.
 * This is a local revision key, not a security hash or an SMTP payload. The allowlist
 * deliberately excludes purchase prices, internal margins and approval notes.
 */
export function quoteAttachmentRevision(quote: Quotation, company: CompanySettings): string {
  return JSON.stringify({
    id: quote.id, quoteNo: quote.quoteNo, version: quote.version, updatedAt: quote.updatedAt,
    customerId: quote.customerId, customerName: quote.customerName,
    customerContactName: quote.customerContactName, customerEmail: quote.customerEmail,
    customerPhone: quote.customerPhone, mode: quote.mode, incoterm: quote.incoterm,
    commodity: quote.commodity, hsCode: quote.hsCode,
    salesOwnerId: quote.salesOwnerId, salesOwnerName: quote.salesOwnerName,
    salesOwnerEmail: quote.salesOwnerEmail, salesOwnerPhone: quote.salesOwnerPhone,
    discountType: quote.discountType, discountValue: quote.discountValue,
    validUntil: quote.validUntil, validityNote: quote.validityNote,
    paymentTerms: quote.paymentTerms, notes: quote.notes,
    selectedOptionId: quote.selectedOptionId,
    options: quote.options.map((option) => ({
      id: option.id, label: option.label, carrierName: option.carrierName,
      pol: option.pol, pod: option.pod, transitDays: option.transitDays, freeTime: option.freeTime,
      containers: option.containers.map(({ type, quantity }) => ({ type, quantity })),
      chargeableWeightKg: option.chargeableWeightKg, volumeCbm: option.volumeCbm,
      lines: option.lines.map(({ id, code, description, basis, quantity, currency, unitSell, category }) =>
        ({ id, code, description, basis, quantity, currency, unitSell, category })),
    })),
    company: {
      companyName: company.companyName, taxCode: company.taxCode, headquarters: company.headquarters,
      // Stable order prevents a Firestore map key reordering from discarding an unchanged PDF.
      usdToCurrency: Object.entries(company.usdToCurrency).sort(([left], [right]) => left.localeCompare(right)),
    },
  });
}

export function isCurrentQuoteAttachment(
  attachment: QuotePdfAttachment | null | undefined,
  context: QuoteAttachmentContext,
): attachment is QuotePdfAttachment {
  return Boolean(attachment && attachment.actorId === context.actorId &&
    attachment.quoteId === context.quoteId && attachment.contentRevision === context.contentRevision);
}

export function validateQuotePdfFile(file: { name: string; size: number }, lang: Language): void {
  if (!file.name.toLowerCase().endsWith('.pdf') || file.size <= 0 || file.size > MAX_QUOTE_PDF_BYTES) {
    throw new QuotePdfAttachmentError(lang === 'vi' ? 'Chọn file PDF tối đa 8 MiB.' : 'Choose a PDF up to 8 MiB.');
  }
}

export function createQuotePdfAttachment(
  bytes: Uint8Array,
  filename: string,
  context: QuoteAttachmentContext,
  options: { source: QuotePdfAttachment['source']; language?: PdfLangMode; uiLanguage: Language },
): QuotePdfAttachment {
  validateQuotePdfFile({ name: filename, size: bytes.byteLength }, options.uiLanguage);
  if (String.fromCharCode(...bytes.subarray(0, 5)) !== '%PDF-') {
    throw new QuotePdfAttachmentError(options.uiLanguage === 'vi' ? 'Tệp không có định dạng PDF hợp lệ.' : 'This file is not a valid PDF.');
  }
  // Chunking avoids the browser argument-size limit for a valid multi-page PDF.
  const chunks: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += 32768) {
    chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + 32768)));
  }
  return {
    ...context, filename, contentBase64: btoa(chunks.join('')), contentType: 'application/pdf',
    byteLength: bytes.byteLength, source: options.source,
    ...(options.language ? { language: options.language } : {}),
  };
}
