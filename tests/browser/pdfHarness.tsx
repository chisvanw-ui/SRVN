import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { OsProvider, useOs } from '../../src/store/OsContext';
import { QuotePdfTemplateModal } from '../../src/components/quotations/QuotePdfTemplateModal';
import { QuoteEmailModal } from '../../src/components/quotations/QuoteEmailModal';
import { isCurrentQuoteAttachment, quoteAttachmentRevision, type QuotePdfAttachment } from '../../src/domain/quoteAttachment';
import { createInitialSeedState } from '../../src/domain/seedData';
import '../../src/index.css';

// Explicit, isolated browser fixture. This page is never a production Vite entry.
const seed = createInitialSeedState();
const quote = structuredClone(seed.quotations[0]);
quote.options = [quote.options[0]];
quote.selectedOptionId = quote.options[0].id;
quote.customerName = 'Công ty Kiểm thử PDF — Việt Nam';
quote.quoteNo = 'PDF-REGRESSION';
quote.discountType = 'PERCENT';
quote.discountValue = 2;
quote.notes = 'END_OF_QUOTATION — Điều khoản cuối cùng phải xuất hiện đầy đủ trên trang cuối.';
quote.options[0].lines = Array.from({ length: 70 }, (_, index) => ({
  ...quote.options[0].lines[0], id: `pdf-row-${index}`, category: 'LOCAL' as const,
  code: `CHARGE-${index + 1}`, description: `CHARGE-${index + 1} — Dòng phí tiếng Việt, nội dung và số tiền không bị cắt khi sang trang`,
  quantity: 1, unitSell: 123.45 + index, unitBuy: 987654321.98,
}));

function PdfWorkflowHarness() {
  const { currentUser } = useOs();
  const [currentQuote, setCurrentQuote] = useState(quote);
  const [pdfOpen, setPdfOpen] = useState(true);
  const [emailOpen, setEmailOpen] = useState(false);
  const [attachment, setAttachment] = useState<QuotePdfAttachment | null>(null);
  const notify = (message: string, tone?: string) => { (window as any).__pdfNotice = { message, tone }; };
  useEffect(() => { (window as any).__pdfAttachment = attachment; }, [attachment]);
  useEffect(() => {
    const context = { actorId: currentUser.id, quoteId: currentQuote.id, contentRevision: quoteAttachmentRevision(currentQuote, seed.company) };
    setAttachment((previous) => isCurrentQuoteAttachment(previous, context) ? previous : null);
  }, [currentQuote, currentUser.id]);
  useEffect(() => {
    (window as any).__pdfHarness = {
      changeContent: () => setCurrentQuote((previous) => ({ ...previous, notes: `${previous.notes}\nUPDATED_AFTER_PDF` })),
      changeQuote: () => setCurrentQuote((previous) => ({ ...previous, id: 'different-quotation', quoteNo: 'PDF-OTHER-QUOTE' })),
      openPdf: () => { setEmailOpen(false); setAttachment(null); setPdfOpen(true); },
    };
    return () => { delete (window as any).__pdfHarness; };
  }, []);
  return <>
    <QuotePdfTemplateModal open={pdfOpen} onClose={() => setPdfOpen(false)} quote={currentQuote} company={seed.company} lang="vi"
      onNotify={notify} onOpenEmail={(prepared) => {
        setAttachment(prepared); setPdfOpen(false); setEmailOpen(true);
      }} />
    <QuoteEmailModal open={emailOpen} onClose={() => { setEmailOpen(false); setAttachment(null); }} quote={currentQuote} company={seed.company} lang="vi"
      preparedAttachment={attachment} onNotify={notify} onMarkSent={() => { (window as any).__pdfMarkedSent = true; }}
      onOpenPdfExport={() => { setEmailOpen(false); setAttachment(null); setPdfOpen(true); }} />
  </>;
}

createRoot(document.getElementById('root')!).render(<OsProvider><PdfWorkflowHarness /></OsProvider>);
