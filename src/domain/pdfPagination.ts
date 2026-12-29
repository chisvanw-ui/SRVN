export interface PdfProtectedRange { top: number; bottom: number }
export interface PdfPageSlice { start: number; height: number }

/** Cover all content without gaps, moving normal table rows and text lines off page edges. */
export function planPdfPages(contentHeight: number, pageHeight: number, ranges: PdfProtectedRange[] = []): PdfPageSlice[] {
  if (!Number.isFinite(contentHeight) || !Number.isFinite(pageHeight) || contentHeight < 0 || pageHeight <= 0) {
    throw new RangeError('Invalid PDF page dimensions');
  }
  if (contentHeight === 0) return [{ start: 0, height: 0 }];
  const protectedRanges = ranges.filter((r) => Number.isFinite(r.top) && Number.isFinite(r.bottom) && r.bottom > r.top && r.bottom - r.top <= pageHeight);
  const pages: PdfPageSlice[] = [];
  let start = 0;
  while (start < contentHeight) {
    let end = Math.min(contentHeight, start + pageHeight);
    if (end < contentHeight) {
      // A move can intersect another column's row or line. Continue until every
      // protected range fits; each pass strictly reduces the boundary above start.
      while (true) {
        const crossing = protectedRanges.filter((r) => r.top > start + 0.5 && r.top < end && r.bottom > end);
        if (!crossing.length) break;
        end = Math.min(...crossing.map((r) => r.top));
      }
    }
    pages.push({ start, height: end - start });
    start = end;
    if (pages.length > 100) throw new RangeError('Quotation exceeds 100 PDF pages');
  }
  return pages;
}
