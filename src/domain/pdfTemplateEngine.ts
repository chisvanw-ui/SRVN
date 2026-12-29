import type { Quotation, QuotationChargeLine } from './types';

export type PaperSize = 'A4' | 'LETTER';
export type PdfLangMode = 'bilingual' | 'vi' | 'en';
export type DensityMode = 'auto' | 'spacious' | 'normal' | 'compact';

export interface DetectedPalette {
  primary: string;   // Main brand color (cyan / blue / accent)
  secondary: string; // Deep heading / table header color
  accent: string;    // Highlight / tagline accent (amber / orange)
}

export interface TemplateLayoutProfile {
  id: string;
  name: string;
  imageUrl: string | null; // null = clean corporate blank template
  imageWidth: number;
  imageHeight: number;
  aspectRatio: number;
  recommendedPaper: PaperSize;
  safeTopMm: number;
  safeBottomMm: number;
  safeSideMm: number;
  /** Fraction (0..0.45) of the template image height occupied by top header artwork */
  headerBandRatio: number;
  /** Fraction (0..0.45) of the template image height occupied by bottom footer artwork */
  footerBandRatio: number;
  /** True when the footer artwork rises noticeably on the right side (e.g. wave curve) */
  footerRightWaveMm: number;
  palette: DetectedPalette;
  autoDetected: boolean;
  isBuiltIn?: boolean;
}

export const PAPER_DIMENSIONS_MM: Record<PaperSize, { width: number; height: number; label: string }> = {
  A4: { width: 210, height: 297, label: 'A4 (210 × 297 mm)' },
  LETTER: { width: 215.9, height: 279.4, label: 'US Letter (215.9 × 279.4 mm)' },
};

export const SUNRISE_OFFICIAL_TEMPLATE_URL =
  '/assets/aistudio/07102026_KC_HA_TINH_HP-_ONAHAMA.pdf_48d5a785.png';

/**
 * Pre-measured accurate layout profile for the official Vietnam Sunrise letterhead
 * (4830 × 6250 px, ratio 0.7728). Split-band rendering keeps the circular logo
 * and sweeping footer wave undistorted on both A4 and US Letter.
 */
export const SUNRISE_OFFICIAL_TEMPLATE: TemplateLayoutProfile = {
  id: 'sunrise-official',
  name: 'Sunrise Việt Nam (Chính thức)',
  imageUrl: SUNRISE_OFFICIAL_TEMPLATE_URL,
  imageWidth: 4830,
  imageHeight: 6250,
  aspectRatio: 4830 / 6250,
  recommendedPaper: 'A4',
  safeTopMm: 34,
  safeBottomMm: 32,
  safeSideMm: 12,
  headerBandRatio: 0.125,
  footerBandRatio: 0.165,
  footerRightWaveMm: 12,
  palette: {
    primary: '#0b6fa4',
    secondary: '#0077a8',
    accent: '#e88c2c',
  },
  autoDetected: true,
  isBuiltIn: true,
};

export const BLANK_CLEAN_TEMPLATE: TemplateLayoutProfile = {
  id: 'blank-clean',
  name: 'Mẫu tối giản (Không nền ảnh)',
  imageUrl: null,
  imageWidth: 210,
  imageHeight: 297,
  aspectRatio: 210 / 297,
  recommendedPaper: 'A4',
  safeTopMm: 14,
  safeBottomMm: 14,
  safeSideMm: 14,
  headerBandRatio: 0,
  footerBandRatio: 0,
  footerRightWaveMm: 0,
  palette: {
    primary: '#0284c7',
    secondary: '#0f172a',
    accent: '#f59e0b',
  },
  autoDetected: false,
  isBuiltIn: true,
};

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
  );
}

function getColorSaturation(r: number, g: number, b: number): number {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max === 0) return 0;
  return (max - min) / max;
}

function getLuminance(r: number, g: number, b: number): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function getHue(r: number, g: number, b: number): number {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d === 0) return 0;
  let h = 0;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

/**
 * Loads a letterhead image onto an offscreen canvas and automatically detects:
 *  - Header bottom boundary -> safeTopMm
 *  - Footer top boundary -> safeBottomMm
 *  - Right-side wave / graphic overhang -> footerRightWaveMm
 *  - Dominant brand colors (primary, secondary, accent)
 *  - Recommended paper format (A4 vs US Letter)
 */
export async function analyzeTemplateImage(
  imageUrl: string,
  meta: { id: string; name: string }
): Promise<TemplateLayoutProfile> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const naturalW = img.naturalWidth || 2100;
        const naturalH = img.naturalHeight || 2970;
        const aspectRatio = naturalW / Math.max(1, naturalH);
        const recommendedPaper: PaperSize =
          Math.abs(aspectRatio - 215.9 / 279.4) < Math.abs(aspectRatio - 210 / 297)
            ? 'LETTER'
            : 'A4';

        const sampleW = 320;
        const sampleH = Math.max(120, Math.round(sampleW / aspectRatio));
        const canvas = document.createElement('canvas');
        canvas.width = sampleW;
        canvas.height = sampleH;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });

        if (!ctx) {
          resolve({
            ...SUNRISE_OFFICIAL_TEMPLATE,
            id: meta.id,
            name: meta.name,
            imageUrl,
            imageWidth: naturalW,
            imageHeight: naturalH,
            aspectRatio,
            recommendedPaper,
            autoDetected: false,
            isBuiltIn: false,
          });
          return;
        }

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, sampleW, sampleH);
        ctx.drawImage(img, 0, 0, sampleW, sampleH);
        const { data } = ctx.getImageData(0, 0, sampleW, sampleH);

        const isInk = (x: number, y: number) => {
          const i = (y * sampleW + x) * 4;
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          return getLuminance(r, g, b) < 242 || getColorSaturation(r, g, b) > 0.08;
        };

        // Row density scanner
        const rowDensity = new Float32Array(sampleH);
        const rowRightInk = new Float32Array(sampleH);
        for (let y = 0; y < sampleH; y++) {
          let count = 0;
          let rightCount = 0;
          for (let x = 0; x < sampleW; x++) {
            if (isInk(x, y)) {
              count++;
              if (x >= sampleW * 0.65) rightCount++;
            }
          }
          rowDensity[y] = count / sampleW;
          rowRightInk[y] = rightCount / (sampleW * 0.35);
        }

        // Find end of top header band (within top 38% of page)
        const maxHeaderScan = Math.floor(sampleH * 0.38);
        let headerEndRow = Math.floor(sampleH * 0.09);
        let blankStreak = 0;
        let sawHeaderInk = false;
        for (let y = 0; y < maxHeaderScan; y++) {
          if (rowDensity[y] > 0.012) {
            sawHeaderInk = true;
            headerEndRow = y;
            blankStreak = 0;
          } else if (sawHeaderInk) {
            blankStreak++;
            // Stop once we hit a sustained blank zone (approx 4% of page)
            if (blankStreak >= Math.max(8, Math.floor(sampleH * 0.045))) {
              break;
            }
          }
        }

        // Find start of bottom footer band (within bottom 35% of page)
        const minFooterScan = Math.floor(sampleH * 0.65);
        let footerStartRow = sampleH - Math.floor(sampleH * 0.1);
        let sawFooterInk = false;
        blankStreak = 0;
        for (let y = sampleH - 1; y >= minFooterScan; y--) {
          if (rowDensity[y] > 0.025) {
            sawFooterInk = true;
            footerStartRow = y;
            blankStreak = 0;
          } else if (sawFooterInk) {
            blankStreak++;
            if (blankStreak >= Math.max(8, Math.floor(sampleH * 0.045))) {
              break;
            }
          }
        }

        // Check if bottom-right artwork rises higher than main footer bar
        let rightWaveStartRow = footerStartRow;
        for (let y = footerStartRow - 1; y >= Math.floor(sampleH * 0.68); y--) {
          if (rowRightInk[y] > 0.06) {
            rightWaveStartRow = y;
          } else if (y < rightWaveStartRow - 6) {
            break;
          }
        }

        const paperDims = PAPER_DIMENSIONS_MM[recommendedPaper];
        const renderedHeightMm = paperDims.width / aspectRatio;
        const headerBandRatio = Math.min(0.32, Math.max(0.06, (headerEndRow + 4) / sampleH));
        const footerBandRatio = Math.min(0.32, Math.max(0.06, (sampleH - footerStartRow + 4) / sampleH));

        const safeTopMm = Math.round(Math.min(72, Math.max(18, headerBandRatio * renderedHeightMm + 4)));
        const safeBottomMm = Math.round(Math.min(68, Math.max(18, footerBandRatio * renderedHeightMm + 3)));
        const footerRightWaveMm = Math.round(
          Math.max(0, ((footerStartRow - rightWaveStartRow) / sampleH) * renderedHeightMm)
        );

        // Extract dominant brand colors from top & bottom bands
        const coolBuckets = new Map<string, { r: number; g: number; b: number; w: number }>();
        const darkBuckets = new Map<string, { r: number; g: number; b: number; w: number }>();
        const warmBuckets = new Map<string, { r: number; g: number; b: number; w: number }>();

        const sampleColorPixel = (x: number, y: number) => {
          const i = (y * sampleW + x) * 4;
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const lum = getLuminance(r, g, b);
          const sat = getColorSaturation(r, g, b);
          if (lum > 235 || sat < 0.25) return;

          const key = `${Math.round(r / 24) * 24},${Math.round(g / 24) * 24},${Math.round(b / 24) * 24}`;
          const hue = getHue(r, g, b);

          if (hue >= 15 && hue <= 55 && lum > 100) {
            const cur = warmBuckets.get(key) || { r: 0, g: 0, b: 0, w: 0 };
            cur.r += r; cur.g += g; cur.b += b; cur.w += 1;
            warmBuckets.set(key, cur);
          } else if (lum < 105) {
            const cur = darkBuckets.get(key) || { r: 0, g: 0, b: 0, w: 0 };
            cur.r += r; cur.g += g; cur.b += b; cur.w += 1;
            darkBuckets.set(key, cur);
          } else {
            const cur = coolBuckets.get(key) || { r: 0, g: 0, b: 0, w: 0 };
            cur.r += r; cur.g += g; cur.b += b; cur.w += 1;
            coolBuckets.set(key, cur);
          }
        };

        for (let y = 0; y <= Math.min(sampleH - 1, headerEndRow + 2); y += 2) {
          for (let x = 0; x < sampleW; x += 2) sampleColorPixel(x, y);
        }
        for (let y = Math.max(0, footerStartRow - 2); y < sampleH; y += 2) {
          for (let x = 0; x < sampleW; x += 2) sampleColorPixel(x, y);
        }

        const pickTop = (
          map: Map<string, { r: number; g: number; b: number; w: number }>,
          fallback: string
        ) => {
          let best: { r: number; g: number; b: number; w: number } | null = null;
          for (const val of map.values()) {
            if (!best || val.w > best.w) best = val;
          }
          return best ? rgbToHex(best.r / best.w, best.g / best.w, best.b / best.w) : fallback;
        };

        const palette: DetectedPalette = {
          primary: pickTop(coolBuckets, '#0284c7'),
          secondary: pickTop(darkBuckets, '#0b3d70'),
          accent: pickTop(warmBuckets, '#e88c2c'),
        };

        resolve({
          id: meta.id,
          name: meta.name,
          imageUrl,
          imageWidth: naturalW,
          imageHeight: naturalH,
          aspectRatio,
          recommendedPaper,
          safeTopMm,
          safeBottomMm,
          safeSideMm: 13,
          headerBandRatio,
          footerBandRatio,
          footerRightWaveMm,
          palette,
          autoDetected: true,
          isBuiltIn: false,
        });
      } catch {
        resolve({
          ...SUNRISE_OFFICIAL_TEMPLATE,
          id: meta.id,
          name: meta.name,
          imageUrl,
          autoDetected: false,
          isBuiltIn: false,
        });
      }
    };
    img.onerror = () => {
      resolve({
        ...BLANK_CLEAN_TEMPLATE,
        id: meta.id,
        name: meta.name,
        imageUrl: null,
        autoDetected: false,
        isBuiltIn: false,
      });
    };
    img.src = imageUrl;
  });
}

export function groupQuoteLines(lines: QuotationChargeLine[], splitLocal: boolean) {
  if (!splitLocal) {
    return { freightLines: lines, localLines: [] as QuotationChargeLine[] };
  }
  const freightLines = lines.filter((l) => l.category !== 'LOCAL');
  const localLines = lines.filter((l) => l.category === 'LOCAL');
  // If every line is marked local, keep them together cleanly
  if (freightLines.length === 0) {
    return { freightLines: lines, localLines: [] as QuotationChargeLine[] };
  }
  return { freightLines, localLines };
}

export function computeSmartDensity(
  lineCount: number,
  optionsCount: number,
  hasNotes: boolean,
  requested: DensityMode
): 'spacious' | 'normal' | 'compact' {
  if (requested !== 'auto') return requested;
  const weight = lineCount + (optionsCount > 1 ? 3 : 0) + (hasNotes ? 2 : 0);
  if (weight <= 6) return 'spacious';
  if (weight <= 11) return 'normal';
  return 'compact';
}

export function formatPdfCurrencyTotals(lines: QuotationChargeLine[]): { currency: string; total: number }[] {
  const map = new Map<string, number>();
  for (const l of lines) {
    const val = (Number(l.unitSell) || 0) * (Number(l.quantity) || 0);
    map.set(l.currency, (map.get(l.currency) || 0) + val);
  }
  return Array.from(map.entries()).map(([currency, total]) => ({ currency, total }));
}

export function buildPdfFileName(quote: Quotation): string {
  const clean = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 28);
  return `${clean(quote.quoteNo)}_v${quote.version}_${clean(quote.customerName)}_Sunrise.pdf`;
}

export type LocalChargeGroup = 'ORIGIN' | 'TRUCKING_CUSTOMS';

/**
 * Classifies a local charge line into the two authentic Sunrise PDF sub-groups:
 * - "Trucking, Customs" (haulage, trucking, lift on/off, infrastructure, chassis, customs, C/O)
 * - "Local charges at Origin" (B/L, seal, THC, telex release, doc fee, etc.)
 */
export function classifyLocalChargeGroup(line: QuotationChargeLine): LocalChargeGroup {
  const haystack = `${line.code} ${line.description}`.toLowerCase();
  const truckingKeywords = [
    'truck',
    'haul',
    'custom',
    'thông quan',
    'thong quan',
    'hải quan',
    'hai quan',
    'lift on',
    'lift off',
    'nâng hạ',
    'nang ha',
    'infra',
    'cơ sở hạ tầng',
    'co so ha tang',
    'chassis',
    'rơ mooc',
    'mooc',
    'kéo cont',
    'keo cont',
    'fumig',
    'hun trùng',
    'c/o',
    'vận tải nội địa',
  ];
  return truckingKeywords.some((kw) => haystack.includes(kw)) ? 'TRUCKING_CUSTOMS' : 'ORIGIN';
}

export function extractContTypeLabel(mode: string, lines: QuotationChargeLine[]): string {
  const basisCounts = new Map<string, number>();
  for (const l of lines) {
    if (l.category !== 'LOCAL' && l.basis) {
      const normalized = l.basis.toUpperCase();
      basisCounts.set(normalized, (basisCounts.get(normalized) || 0) + 1);
    }
  }
  const primaryBasis = Array.from(basisCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0];
  if (primaryBasis) {
    if (primaryBasis === '20GP' || primaryBasis === '20DC' || primaryBasis === '20FT') return '20DC';
    if (primaryBasis === '40GP' || primaryBasis === '40DC') return '40DC';
    if (primaryBasis === '40HC' || primaryBasis === '40HQ') return '40HC';
    if (primaryBasis === '40RF' || primaryBasis === '40HR') return '40RF';
    if (primaryBasis !== 'SET' && primaryBasis !== 'BL' && primaryBasis !== 'BILL' && primaryBasis !== 'FLAT' && primaryBasis !== 'CONT') {
      return primaryBasis;
    }
  }
  if (mode.includes('LCL')) return 'LCL';
  if (mode.includes('TRUCK') || mode.includes('INLAND')) return 'TRUCK';
  return 'FCL';
}

export function formatShortDateDdMmYyyy(isoOrDate?: string): string {
  if (!isoOrDate) return '';
  const match = isoOrDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) return `${match[3]}/${match[2]}/${match[1]}`;
  return isoOrDate;
}

export function formatPdfAmount(value: number, currency: string): string {
  const num = Number(value) || 0;
  if (currency.toUpperCase() === 'VND') {
    return Math.round(num).toLocaleString('de-DE');
  }
  return Number.isInteger(num)
    ? num.toLocaleString('en-US')
    : num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

