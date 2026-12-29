import { toPng } from 'html-to-image';
import { jsPDF } from 'jspdf';
import { planPdfPages, type PdfProtectedRange } from '../domain/pdfPagination';

interface QuotePdfOptions {
  widthPx: number;
  heightPx: number;
  widthMm: number;
  heightMm: number;
  topPx: number;
  bottomPx: number;
  paper: 'A4' | 'LETTER';
  title: string;
}

/** Capture only the public quotation sheet, repeating its artwork on every complete page. */
export async function captureQuotePdf(sheet: HTMLElement, options: QuotePdfOptions): Promise<jsPDF> {
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText = `position:fixed;left:-20000px;top:0;width:${options.widthPx}px;pointer-events:none;`;
  document.body.append(host);
  try {
    const measurementSheet = sheet.cloneNode(true) as HTMLElement;
    measurementSheet.style.transform = 'none';
    measurementSheet.style.overflow = 'visible';
    measurementSheet.style.height = 'auto';
    measurementSheet.querySelectorAll('[data-pdf-guide]').forEach((node) => node.remove());
    const content = measurementSheet.querySelector<HTMLElement>('[data-pdf-content]');
    if (!content) throw new Error('Quotation content is missing');
    content.style.height = 'auto';
    content.style.minHeight = '0';
    content.style.paddingTop = '0';
    content.style.paddingBottom = '0';
    content.style.width = `${options.widthPx}px`;
    host.append(measurementSheet);
    if (document.fonts) await document.fonts.ready;
    await Promise.all(Array.from(measurementSheet.querySelectorAll('img')).map(async (img) => {
      if (!img.complete) await img.decode();
      if (img.src && !img.naturalWidth) throw new Error('Quotation image could not be loaded');
    }));
    const bounds = content.getBoundingClientRect();
    const ranges: PdfProtectedRange[] = Array.from(content.querySelectorAll('tr')).map((row) => {
      const rect = row.getBoundingClientRect();
      return { top: rect.top - bounds.top, bottom: rect.bottom - bounds.top };
    });
    // Individual text-line rectangles keep long notes legible when a row exceeds a page.
    const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
    let text: Node | null;
    while ((text = walker.nextNode())) {
      if (!text.textContent?.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(text);
      for (const rect of Array.from(range.getClientRects())) {
        ranges.push({ top: rect.top - bounds.top, bottom: rect.bottom - bounds.top });
      }
      range.detach();
    }
    const available = options.heightPx - options.topPx - options.bottomPx;
    const pages = planPdfPages(Math.ceil(Math.max(bounds.height, content.scrollHeight)), available, ranges);
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: options.paper === 'A4' ? 'a4' : 'letter', compress: true });
    pdf.setProperties({ title: options.title, creator: 'Sunrise Business OS' });
    for (let index = 0; index < pages.length; index += 1) {
      const slice = pages[index];
      const page = sheet.cloneNode(true) as HTMLElement;
      page.style.transform = 'none';
      page.style.width = `${options.widthPx}px`;
      page.style.height = `${options.heightPx}px`;
      page.style.overflow = 'hidden';
      page.querySelectorAll('[data-pdf-guide], [data-pdf-content]').forEach((node) => node.remove());
      const viewport = document.createElement('div');
      viewport.style.cssText = `position:absolute;left:0;top:${options.topPx}px;width:${options.widthPx}px;height:${slice.height}px;overflow:hidden;z-index:2;`;
      const pageContent = content.cloneNode(true) as HTMLElement;
      pageContent.style.transform = `translateY(-${slice.start}px)`;
      pageContent.style.transformOrigin = 'top left';
      viewport.append(pageContent);
      page.append(viewport);
      if (pages.length > 1) {
        const pageNumber = document.createElement('span');
        pageNumber.textContent = `${index + 1} / ${pages.length}`;
        pageNumber.style.cssText = 'position:absolute;right:18px;bottom:8px;z-index:3;font:10px Arial;color:#475569;background:white;padding:2px 4px;';
        page.append(pageNumber);
      }
      host.append(page);
      const image = await toPng(page, { pixelRatio: 2, backgroundColor: '#ffffff', width: options.widthPx, height: options.heightPx, cacheBust: false });
      if (index > 0) pdf.addPage();
      pdf.addImage(image, 'PNG', 0, 0, options.widthMm, options.heightMm, undefined, 'FAST');
      page.remove();
    }
    return pdf;
  } finally {
    host.remove();
  }
}
