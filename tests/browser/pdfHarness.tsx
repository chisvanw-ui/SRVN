import React from 'react';
import { createRoot } from 'react-dom/client';
import { OsProvider } from '../../src/store/OsContext';
import { QuotePdfTemplateModal } from '../../src/components/quotations/QuotePdfTemplateModal';
import { createInitialSeedState } from '../../src/domain/seedData';
import '../../src/index.css';

// Explicit, isolated browser fixture. This page is never a production Vite entry.
const seed = createInitialSeedState();
const quote = structuredClone(seed.quotations[0]);
quote.options = [quote.options[0]];
quote.selectedOptionId = quote.options[0].id;
quote.customerName = 'Công ty Kiểm thử PDF — Việt Nam';
quote.quoteNo = 'PDF-REGRESSION';
quote.notes = 'END_OF_QUOTATION — Điều khoản cuối cùng phải xuất hiện đầy đủ trên trang cuối.';
quote.options[0].lines = Array.from({ length: 70 }, (_, index) => ({
  ...quote.options[0].lines[0], id: `pdf-row-${index}`, category: 'LOCAL' as const,
  code: `CHARGE-${index + 1}`, description: `CHARGE-${index + 1} — Dòng phí tiếng Việt, nội dung và số tiền không bị cắt khi sang trang`,
  quantity: 1, unitSell: 123.45 + index, unitBuy: 987654321.98,
}));

createRoot(document.getElementById('root')!).render(
  <OsProvider><QuotePdfTemplateModal open onClose={() => {}} quote={quote} company={seed.company} lang="vi"
    onNotify={(message, tone) => { (window as any).__pdfNotice = { message, tone }; }} /></OsProvider>,
);
