import { describe, expect, it } from 'vitest';
import { planPdfPages } from '../pdfPagination';

describe('quotation PDF page coverage', () => {
  it('keeps a short quotation on one page', () => expect(planPdfPages(500, 800)).toEqual([{ start: 0, height: 500 }]));
  it('moves a charge row that would otherwise be clipped', () => {
    expect(planPdfPages(1700, 800, [{ top: 750, bottom: 850 }])).toEqual([
      { start: 0, height: 750 }, { start: 750, height: 800 }, { start: 1550, height: 150 },
    ]);
  });
  it('covers long quotations exactly once, including the final note', () => {
    const rows = Array.from({ length: 101 }, (_, i) => ({ top: i * 32.5, bottom: (i + 1) * 32.5 }));
    const pages = planPdfPages(3400, 800, rows);
    expect(pages.reduce((sum, page) => sum + page.height, 0)).toBe(3400);
    pages.forEach((page, index) => {
      expect(page.height).toBeGreaterThan(0);
      expect(page.height).toBeLessThanOrEqual(800);
      if (index) expect(page.start).toBe(pages[index - 1].start + pages[index - 1].height);
    });
  });
  it('can continue an oversized row using its individual text lines', () => {
    const pages = planPdfPages(2000, 800, [{ top: 0, bottom: 2000 }, { top: 790, bottom: 810 }]);
    expect(pages[0].height).toBe(790);
    expect(pages.at(-1)!.start + pages.at(-1)!.height).toBe(2000);
  });
  it('rechecks overlapping columns after moving the page boundary', () => {
    const ranges = [{ top: 90, bottom: 110 }, { top: 80, bottom: 95 }];
    const pages = planPdfPages(200, 100, ranges);
    expect(pages[0]).toEqual({ start: 0, height: 80 });
    for (const page of pages.slice(0, -1)) {
      const boundary = page.start + page.height;
      expect(ranges.some((range) => range.top < boundary && range.bottom > boundary)).toBe(false);
    }
    expect(pages.reduce((total, page) => total + page.height, 0)).toBe(200);
  });
  it('rejects invalid dimensions instead of silently losing charges', () => {
    for (const size of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) expect(() => planPdfPages(100, size)).toThrow(RangeError);
  });
});
