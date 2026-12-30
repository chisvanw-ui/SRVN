import React, { useEffect, useMemo, useRef, useState } from 'react';
import { captureQuotePdf } from '../../lib/quotePdfExport';
import { auth } from '../../lib/firebase';
import { createQuotePdfAttachment, QuotePdfAttachmentError, quoteAttachmentRevision, type QuotePdfAttachment } from '../../domain/quoteAttachment';
import {
  CheckCircle2,
  Download,
  Eye,
  FileImage,
  Loader2,
  Mail,
  Printer,
  RefreshCw,
  ScanLine,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  analyzeTemplateImage,
  BLANK_CLEAN_TEMPLATE,
  buildPdfFileName,
  classifyLocalChargeGroup,
  computeSmartDensity,
  extractContTypeLabel,
  formatPdfAmount,
  formatPdfCurrencyTotals,
  formatShortDateDdMmYyyy,
  groupQuoteLines,
  PAPER_DIMENSIONS_MM,
  SUNRISE_OFFICIAL_TEMPLATE,
  type DensityMode,
  type PaperSize,
  type PdfLangMode,
  type TemplateLayoutProfile,
} from '../../domain/pdfTemplateEngine';
import type { CompanySettings, Language, Quotation, QuotationChargeLine } from '../../domain/types';
import { calculateQuotationOptionFinancials } from '../../domain/logisticsEngine';
import { getClassicQuoteSellingSummary } from '../../domain/pdfQuoteFinancials';
import { ModalDialog, PrimaryButton, SecondaryButton } from '../ui/GlassPrimitives';
import { useOs } from '../../store/OsContext';
import {
  deleteCloudQuoteTemplate,
  saveCloudQuoteTemplate,
  subscribeQuoteTemplates,
} from '../../lib/workspaceCloudSync';

const CUSTOM_TEMPLATES_STORAGE_KEY = 'sunrise_os_quote_pdf_templates_v1';
const MM_TO_PX = 3.7795275591; // 96 CSS dpi exact

interface QuotePdfTemplateModalProps {
  open: boolean;
  onClose: () => void;
  quote: Quotation;
  company: CompanySettings;
  lang: Language;
  onNotify?: (title: string, tone?: 'success' | 'info' | 'warning' | 'error') => void;
  onOpenEmail?: (attachment: QuotePdfAttachment) => void;
}

function loadCustomTemplates(): TemplateLayoutProfile[] {
  try {
    const raw = window.localStorage.getItem(CUSTOM_TEMPLATES_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as TemplateLayoutProfile[];
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return [];
}

function saveCustomTemplates(list: TemplateLayoutProfile[]) {
  try {
    window.localStorage.setItem(CUSTOM_TEMPLATES_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore quota errors
  }
}

export const QuotePdfTemplateModal: React.FC<QuotePdfTemplateModalProps> = ({
  open,
  onClose,
  quote,
  company,
  lang,
  onNotify,
  onOpenEmail,
}) => {
  const { currentUser, cloudAuthActive } = useOs();
  const [customTemplates, setCustomTemplates] = useState<TemplateLayoutProfile[]>(() =>
    typeof window !== 'undefined' ? loadCustomTemplates() : []
  );
  const migratedTplRef = useRef(false);
  useEffect(() => {
    if (!cloudAuthActive || !currentUser?.id) return;
    const unsubscribe = subscribeQuoteTemplates((cloudList) => {
      migratedTplRef.current = true;
      setCustomTemplates(cloudList);
      saveCustomTemplates(cloudList);
    });
    return () => unsubscribe();
  }, [cloudAuthActive, currentUser?.id, currentUser?.name]);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(SUNRISE_OFFICIAL_TEMPLATE.id);
  const [layoutStyle, setLayoutStyle] = useState<'sunrise-classic' | 'modern'>('sunrise-classic');
  const [paperSize, setPaperSize] = useState<PaperSize>('A4');
  const [pdfLang, setPdfLang] = useState<PdfLangMode>('bilingual');
  const [densityMode, setDensityMode] = useState<DensityMode>('auto');
  const [splitLocal, setSplitLocal] = useState(true);
  const [showCompareOptions, setShowCompareOptions] = useState(true);
  const [showTerms, setShowTerms] = useState(true);
  const [showSignatures, setShowSignatures] = useState(false);
  const [showSafeGuides, setShowSafeGuides] = useState(false);

  // Fine-tunable margin overrides (auto-populated whenever template changes)
  const [topMarginMm, setTopMarginMm] = useState<number>(SUNRISE_OFFICIAL_TEMPLATE.safeTopMm);
  const [bottomMarginMm, setBottomMarginMm] = useState<number>(SUNRISE_OFFICIAL_TEMPLATE.safeBottomMm);
  const [sideMarginMm, setSideMarginMm] = useState<number>(SUNRISE_OFFICIAL_TEMPLATE.safeSideMm);

  const [analyzing, setAnalyzing] = useState(false);
  const [exportTask, setExportTask] = useState<{ scope: object; action: 'download' | 'email' } | null>(null);
  const exportTaskRef = useRef<typeof exportTask>(null);
  const mountedRef = useRef(false);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; exportTaskRef.current = null; };
  }, []);
  const [autoDetectMsg, setAutoDetectMsg] = useState<string>('');
  const [previewScale, setPreviewScale] = useState<number>(0.68);

  const sheetRef = useRef<HTMLDivElement | null>(null);
  const previewContainerRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const allTemplates = useMemo(
    () => [SUNRISE_OFFICIAL_TEMPLATE, BLANK_CLEAN_TEMPLATE, ...customTemplates],
    [customTemplates]
  );

  const activeTemplate = useMemo(
    () => allTemplates.find((t) => t.id === selectedTemplateId) || SUNRISE_OFFICIAL_TEMPLATE,
    [allTemplates, selectedTemplateId]
  );

  const activeOpt = useMemo(
    () => quote.options.find((o) => o.id === quote.selectedOptionId) || quote.options[0],
    [quote.options, quote.selectedOptionId]
  );

  const activeFin = useMemo(
    () => calculateQuotationOptionFinancials(activeOpt, quote, company),
    [activeOpt, quote, company]
  );
  const classicSellingSummary = useMemo(
    () => getClassicQuoteSellingSummary(activeOpt, quote, company, splitLocal),
    [activeOpt, quote, company, splitLocal]
  );

  const { freightLines, localLines } = useMemo(
    () => groupQuoteLines(activeOpt.lines, splitLocal),
    [activeOpt.lines, splitLocal]
  );

  const currencyTotals = useMemo(
    () => formatPdfCurrencyTotals(activeOpt.lines),
    [activeOpt.lines]
  );

  const hasNotes = Boolean(quote.validityNote || quote.paymentTerms || quote.notes);
  const effectiveDensity = useMemo(
    () => computeSmartDensity(activeOpt.lines.length, quote.options.length, hasNotes, densityMode),
    [activeOpt.lines.length, quote.options.length, hasNotes, densityMode]
  );

  const paperDims = PAPER_DIMENSIONS_MM[paperSize];
  const sheetWidthPx = Math.round(paperDims.width * MM_TO_PX);
  const sheetHeightPx = Math.round(paperDims.height * MM_TO_PX);
  const contentRevision = useMemo(() => quoteAttachmentRevision(quote, company), [quote, company]);
  // A new scope object also invalidates A -> B -> A changes during an asynchronous capture.
  const exportScope = useMemo(() => ({}), [
    open, currentUser.id, currentUser.role, currentUser.status, cloudAuthActive, contentRevision,
    activeTemplate, layoutStyle, paperSize, pdfLang, densityMode, splitLocal, showCompareOptions,
    showTerms, showSignatures, topMarginMm, bottomMarginMm, sideMarginMm,
  ]);
  const exportScopeRef = useRef(exportScope);
  exportScopeRef.current = exportScope;
  const exportingPdf = exportTask?.scope === exportScope;

  // Sync margins when user switches template
  useEffect(() => {
    setTopMarginMm(activeTemplate.safeTopMm);
    setBottomMarginMm(activeTemplate.safeBottomMm);
    setSideMarginMm(activeTemplate.safeSideMm);
  }, [activeTemplate]);

  // Responsive preview scaling to fit inside modal viewport cleanly
  useEffect(() => {
    if (!open) return;
    const recalcScale = () => {
      const containerW = previewContainerRef.current?.clientWidth || 620;
      const availableW = Math.max(260, containerW - 24);
      const scale = Math.min(0.86, availableW / sheetWidthPx);
      setPreviewScale(scale);
    };
    recalcScale();
    const timer = window.setTimeout(recalcScale, 60);
    window.addEventListener('resize', recalcScale);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('resize', recalcScale);
    };
  }, [open, sheetWidthPx]);

  // Automatically analyze Sunrise official template once on open so margins reflect real image pixels
  const runAutoDetect = async (tpl: TemplateLayoutProfile, showToast = false) => {
    if (!tpl.imageUrl) {
      setTopMarginMm(BLANK_CLEAN_TEMPLATE.safeTopMm);
      setBottomMarginMm(BLANK_CLEAN_TEMPLATE.safeBottomMm);
      setSideMarginMm(BLANK_CLEAN_TEMPLATE.safeSideMm);
      setAutoDetectMsg(
        lang === 'vi' ? 'Mẫu tối giản không có nền ảnh — đã căn lề chuẩn A4.' : 'Clean blank template — standard margins applied.'
      );
      return;
    }
    setAnalyzing(true);
    const analyzed = await analyzeTemplateImage(tpl.imageUrl, { id: tpl.id, name: tpl.name });
    setAnalyzing(false);

    if (tpl.id === SUNRISE_OFFICIAL_TEMPLATE.id) {
      // Keep clean minimum clearance for the official Sunrise letterhead
      const safeTop = Math.max(33, Math.min(40, analyzed.safeTopMm));
      const safeBottom = Math.max(31, Math.min(40, analyzed.safeBottomMm));
      setTopMarginMm(safeTop);
      setBottomMarginMm(safeBottom);
      setSideMarginMm(13);
      setAutoDetectMsg(
        lang === 'vi'
          ? `Đã tự nhận diện template Sunrise: lề đầu ${safeTop}mm · lề chân ${safeBottom}mm · giữ nguyên tỷ lệ logo & sóng đáy.`
          : `Detected Sunrise letterhead: top ${safeTop}mm · bottom ${safeBottom}mm · aspect-locked logo & wave.`
      );
    } else {
      setTopMarginMm(analyzed.safeTopMm);
      setBottomMarginMm(analyzed.safeBottomMm);
      setSideMarginMm(analyzed.safeSideMm);
      setPaperSize(analyzed.recommendedPaper);
      const updatedTpl = { ...analyzed, isBuiltIn: false };
      setCustomTemplates((prev) => {
        const next = prev.map((item) => (item.id === tpl.id ? updatedTpl : item));
        saveCustomTemplates(next);
        return next;
      });
      if (cloudAuthActive && currentUser?.id) {
        void saveCloudQuoteTemplate(updatedTpl, { uid: currentUser.id, name: currentUser.name }).catch(() => {});
      }
      setAutoDetectMsg(
        lang === 'vi'
          ? `Đã tự nhận diện: lề đầu ${analyzed.safeTopMm}mm · lề chân ${analyzed.safeBottomMm}mm · đề xuất ${analyzed.recommendedPaper}.`
          : `Detected: top ${analyzed.safeTopMm}mm · bottom ${analyzed.safeBottomMm}mm · suggested ${analyzed.recommendedPaper}.`
      );
    }

    if (showToast && onNotify) {
      onNotify(
        lang === 'vi' ? 'Đã tự động căn chỉnh bố cục theo template' : 'Auto-fitted layout to template',
        'success'
      );
    }
  };

  useEffect(() => {
    if (open && activeTemplate.id === SUNRISE_OFFICIAL_TEMPLATE.id && !autoDetectMsg) {
      void runAutoDetect(SUNRISE_OFFICIAL_TEMPLATE, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const handleUploadTemplate = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onNotify?.(
        lang === 'vi' ? 'Vui lòng chọn file ảnh PNG hoặc JPG làm template.' : 'Please upload a PNG or JPG letterhead image.',
        'error'
      );
      return;
    }

    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = String(reader.result || '');
      if (!dataUrl) return;
      setAnalyzing(true);
      const id = `tpl-${Date.now()}`;
      const cleanName = file.name.replace(/\.[^.]+$/, '').slice(0, 32) || 'Custom Template';
      const analyzed = await analyzeTemplateImage(dataUrl, { id, name: cleanName });
      setAnalyzing(false);

      const nextList = [analyzed, ...customTemplates].slice(0, 4);
      setCustomTemplates(nextList);
      saveCustomTemplates(nextList);
      if (cloudAuthActive && currentUser?.id) {
        try {
          const res = await saveCloudQuoteTemplate(analyzed, { uid: currentUser.id, name: currentUser.name });
          if (!res.savedToCloud && res.reason) {
            onNotify?.(res.reason, 'warning');
          }
        } catch (err) {
          console.error('Failed to save quote template to cloud:', err);
        }
      }
      setSelectedTemplateId(analyzed.id);
      setPaperSize(analyzed.recommendedPaper);
      setTopMarginMm(analyzed.safeTopMm);
      setBottomMarginMm(analyzed.safeBottomMm);
      setSideMarginMm(analyzed.safeSideMm);
      setAutoDetectMsg(
        lang === 'vi'
          ? `Tải lên "${cleanName}" thành công — tự nhận diện lề ${analyzed.safeTopMm}mm / ${analyzed.safeBottomMm}mm & màu thương hiệu.`
          : `Uploaded "${cleanName}" — auto-detected ${analyzed.safeTopMm}mm / ${analyzed.safeBottomMm}mm margins & palette.`
      );
      onNotify?.(
        lang === 'vi' ? `Đã nhận diện template "${cleanName}"` : `Detected template "${cleanName}"`,
        'success'
      );
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleDeleteCustomTemplate = (id: string) => {
    const next = customTemplates.filter((t) => t.id !== id);
    setCustomTemplates(next);
    saveCustomTemplates(next);
    if (cloudAuthActive && currentUser?.id) {
      void deleteCloudQuoteTemplate(id).catch((err) =>
        console.error('Failed to delete cloud quote template:', err)
      );
    }
    if (selectedTemplateId === id) setSelectedTemplateId(SUNRISE_OFFICIAL_TEMPLATE.id);
  };

  const handleGeneratePdf = async (action: 'download' | 'email') => {
    if (!open || !sheetRef.current || analyzing || exportTaskRef.current?.scope === exportScope) return;
    const task = { scope: exportScope, action };
    const sessionUser = auth.currentUser;
    if (cloudAuthActive && (!sessionUser || sessionUser.uid !== currentUser.id)) return;
    const isCurrentExport = () => mountedRef.current && exportScopeRef.current === task.scope &&
      exportTaskRef.current === task && (!cloudAuthActive ||
        (sessionUser !== null && auth.currentUser === sessionUser && sessionUser.uid === currentUser.id));
    exportTaskRef.current = task;
    setExportTask(task);
    try {
      // Capture a snapshot of the selected layout. The exporter removes safe guides itself.
      const sheet = sheetRef.current.cloneNode(true) as HTMLDivElement;
      const fileName = buildPdfFileName(quote);
      const doc = await captureQuotePdf(sheet, {
        widthPx: sheetWidthPx, heightPx: sheetHeightPx,
        widthMm: paperDims.width, heightMm: paperDims.height,
        topPx: topMarginMm * MM_TO_PX, bottomPx: bottomMarginMm * MM_TO_PX,
        paper: paperSize, title: fileName,
      });
      if (!isCurrentExport()) return;
      if (action === 'email') {
        const attachment = createQuotePdfAttachment(new Uint8Array(doc.output('arraybuffer')), fileName, {
          actorId: currentUser.id, quoteId: quote.id, contentRevision,
        }, { source: 'generated', language: pdfLang, uiLanguage: lang });
        onOpenEmail?.(attachment);
        onClose();
      } else {
        await doc.save(fileName, { returnPromise: true });
        if (isCurrentExport()) onNotify?.(
          lang === 'vi' ? `Đã tải file PDF: ${fileName}` : `Downloaded PDF: ${fileName}`, 'success',
        );
      }
    } catch (error) {
      if (!isCurrentExport()) return;
      onNotify?.(
        error instanceof QuotePdfAttachmentError ? error.message : (lang === 'vi'
          ? 'Không thể tạo PDF trực tiếp trên trình duyệt này — vui lòng dùng nút "In / Lưu PDF (Vector)".'
          : 'Direct PDF export failed — please use "Print / Save PDF (Vector)".'),
        'error'
      );
    } finally {
      if (exportTaskRef.current === task) {
        exportTaskRef.current = null;
        if (mountedRef.current) setExportTask(null);
      }
    }
  };

  const handleVectorPrint = () => {
    if (!sheetRef.current) return;
    const prevGuides = showSafeGuides;
    setShowSafeGuides(false);

    window.setTimeout(() => {
      const node = sheetRef.current;
      if (!node) return;
      const htmlContent = node.outerHTML;
      const iframe = document.createElement('iframe');
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      document.body.appendChild(iframe);

      const doc = iframe.contentDocument || iframe.contentWindow?.document;
      if (doc) {
        const titleName = buildPdfFileName(quote).replace(/\.pdf$/i, '');
        doc.open();
        doc.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${titleName}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700;800&family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
  <style>
    @page { size: ${paperSize === 'A4' ? '210mm 297mm' : '8.5in 11in'}; margin: 0; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    html, body { margin: 0; padding: 0; background: #fff; font-family: 'Be Vietnam Pro', 'Segoe UI', Arial, sans-serif; }
    .print-sheet-wrapper { width: ${paperDims.width}mm; overflow: visible; }
    .print-sheet-wrapper > div { height: auto !important; min-height: ${paperDims.height}mm; transform: none !important; overflow: visible !important; }
    [data-pdf-content] { height: auto !important; }
    [data-pdf-guide] { display: none !important; }
    tr { break-inside: avoid; }
    thead { display: table-header-group; }
  </style>
</head>
<body>
  <div class="print-sheet-wrapper">${htmlContent}</div>
  <script>
    window.onload = function() {
      setTimeout(function() {
        window.focus();
        window.print();
      }, 250);
    };
  </script>
</body>
</html>`);
        doc.close();
      }

      window.setTimeout(() => {
        setShowSafeGuides(prevGuides);
      }, 400);
      window.setTimeout(() => {
        iframe.remove();
      }, 60_000);
    }, 60);
  };

  // Typography tokens scaled by smart density
  const densityStyles = {
    spacious: { bodyFont: 10.5, smallFont: 9.2, cellPadY: 6.5, sectionGap: 14, titleFont: 17 },
    normal: { bodyFont: 9.8, smallFont: 8.6, cellPadY: 5, sectionGap: 11, titleFont: 15.5 },
    compact: { bodyFont: 8.9, smallFont: 7.9, cellPadY: 3.6, sectionGap: 8, titleFont: 14 },
  }[effectiveDensity];

  const palette = activeTemplate.palette;
  const paperRatio = paperDims.width / paperDims.height;
  const useSplitBands =
    Boolean(activeTemplate.imageUrl) && Math.abs(activeTemplate.aspectRatio - paperRatio) > 0.025;

  const naturalRenderedH = Math.round(sheetWidthPx / Math.max(0.2, activeTemplate.aspectRatio));
  const headerBandHeightPx = Math.round(naturalRenderedH * activeTemplate.headerBandRatio);
  const footerBandHeightPx = Math.round(naturalRenderedH * activeTemplate.footerBandRatio);

  const label = (viText: string, enText: string) => {
    if (pdfLang === 'vi') return viText;
    if (pdfLang === 'en') return enText;
    return `${viText} / ${enText}`;
  };

  const renderLineRows = (lines: QuotationChargeLine[], startIndex = 1) =>
    lines.map((line, idx) => {
      const unitSell = Number(line.unitSell) || 0;
      const qty = Number(line.quantity) || 0;
      const total = unitSell * qty;
      const rowBg = idx % 2 === 1 ? '#f8fafc' : '#ffffff';
      return (
        <tr key={line.id} style={{ backgroundColor: rowBg, borderBottom: '1px solid #e2e8f0' }}>
          <td
            style={{
              padding: `${densityStyles.cellPadY}px 6px`,
              textAlign: 'center',
              color: '#64748b',
              fontFamily: "'Inter', 'Be Vietnam Pro', Arial, sans-serif", fontVariantNumeric: 'tabular-nums lining-nums',
              fontSize: densityStyles.smallFont,
            }}
          >
            {String(startIndex + idx).padStart(2, '0')}
          </td>
          <td
            style={{
              padding: `${densityStyles.cellPadY}px 6px`,
              fontFamily: "'Inter', 'Be Vietnam Pro', Arial, sans-serif", fontVariantNumeric: 'tabular-nums lining-nums',
              fontWeight: 700,
              color: palette.secondary,
              fontSize: densityStyles.smallFont,
            }}
          >
            {line.code}
          </td>
          <td
            style={{
              padding: `${densityStyles.cellPadY}px 8px`,
              color: '#0f172a',
              fontSize: densityStyles.bodyFont,
              lineHeight: 1.35,
            }}
          >
            {line.description}
          </td>
          <td
            style={{
              padding: `${densityStyles.cellPadY}px 6px`,
              textAlign: 'center',
              color: '#475569',
              fontSize: densityStyles.smallFont,
            }}
          >
            {line.basis}
          </td>
          <td
            style={{
              padding: `${densityStyles.cellPadY}px 6px`,
              textAlign: 'right',
              fontFamily: "'Inter', 'Be Vietnam Pro', Arial, sans-serif", fontVariantNumeric: 'tabular-nums lining-nums',
              color: '#0f172a',
              fontSize: densityStyles.smallFont,
            }}
          >
            {qty.toLocaleString()}
          </td>
          <td
            style={{
              padding: `${densityStyles.cellPadY}px 6px`,
              textAlign: 'right',
              fontFamily: "'Inter', 'Be Vietnam Pro', Arial, sans-serif", fontVariantNumeric: 'tabular-nums lining-nums',
              color: '#334155',
              fontSize: densityStyles.smallFont,
              whiteSpace: 'nowrap',
            }}
          >
            {unitSell.toLocaleString()} <span style={{ color: '#64748b', fontSize: densityStyles.smallFont - 0.8 }}>{line.currency}</span>
          </td>
          <td
            style={{
              padding: `${densityStyles.cellPadY}px 8px`,
              textAlign: 'right',
              fontFamily: "'Inter', 'Be Vietnam Pro', Arial, sans-serif", fontVariantNumeric: 'tabular-nums lining-nums',
              fontWeight: 700,
              color: palette.secondary,
              fontSize: densityStyles.smallFont,
              whiteSpace: 'nowrap',
            }}
          >
            {total.toLocaleString()} <span style={{ color: '#64748b', fontWeight: 500, fontSize: densityStyles.smallFont - 0.8 }}>{line.currency}</span>
          </td>
        </tr>
      );
    });

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      maxWidthClass="max-w-6xl"
      title={
        lang === 'vi'
          ? `Xuất PDF Báo Giá theo Template — ${quote.quoteNo}`
          : `Template PDF Export — ${quote.quoteNo}`
      }
      subtitle={
        lang === 'vi'
          ? 'Tự động nhận diện vùng đầu trang, chân trang và màu thương hiệu để căn chỉnh báo giá vừa vặn, không bị che chữ.'
          : 'Auto-detects letterhead margins and brand colors to lay out the quotation cleanly without overlapping artwork.'
      }
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT: Template & Auto-Layout Controls */}
        <div className="lg:col-span-4 space-y-4 text-xs">
          {/* Template Picker */}
          <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <FileImage className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                {lang === 'vi' ? 'Chọn template tiêu đề' : 'Letterhead Template'}
              </span>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleUploadTemplate}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-sky-700 dark:text-sky-300 hover:border-sky-400 cursor-pointer"
              >
                <Upload className="w-3 h-3" />
                {lang === 'vi' ? 'Tải mẫu riêng' : 'Upload'}
              </button>
            </div>

            <div className="space-y-1.5">
              {allTemplates.map((tpl) => {
                const isSelected = tpl.id === activeTemplate.id;
                return (
                  <div
                    key={tpl.id}
                    className={`flex items-center justify-between gap-2 p-2 rounded-xl border transition ${
                      isSelected
                        ? 'border-sky-500 bg-sky-50/70 dark:bg-sky-950/40'
                        : 'border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900/70 hover:border-slate-300'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTemplateId(tpl.id);
                        setPaperSize(tpl.recommendedPaper);
                        setAutoDetectMsg('');
                      }}
                      className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <span
                        className="w-7 h-9 rounded-md border border-slate-200 dark:border-slate-700 bg-white overflow-hidden shrink-0 flex items-center justify-center"
                        style={
                          tpl.imageUrl
                            ? {
                                backgroundImage: `url(${tpl.imageUrl})`,
                                backgroundSize: 'cover',
                                backgroundPosition: 'center',
                              }
                            : undefined
                        }
                      >
                        {!tpl.imageUrl && (
                          <span className="text-[8px] font-mono text-slate-400">A4</span>
                        )}
                      </span>
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 dark:text-white truncate text-[11.5px]">
                          {tpl.name}
                        </p>
                        <p className="text-[10.5px] font-mono text-slate-500 dark:text-slate-400">
                          {tpl.safeTopMm}/{tpl.safeBottomMm}mm · {tpl.recommendedPaper}
                        </p>
                      </div>
                    </button>
                    {!tpl.isBuiltIn && (
                      <button
                        type="button"
                        onClick={() => handleDeleteCustomTemplate(tpl.id)}
                        className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                        title={lang === 'vi' ? 'Xóa template này' : 'Delete template'}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Auto-Detection Status & Brand Swatches */}
          <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <ScanLine className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                {lang === 'vi' ? 'Nhận diện bố cục tự động' : 'Auto-Detected Layout'}
              </span>
              <button
                type="button"
                disabled={analyzing}
                onClick={() => void runAutoDetect(activeTemplate, true)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-600 dark:text-sky-400 hover:underline cursor-pointer disabled:opacity-50"
              >
                {analyzing ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                {lang === 'vi' ? 'Quét lại' : 'Re-scan'}
              </button>
            </div>

            {autoDetectMsg && (
              <p className="text-[11px] leading-relaxed text-emerald-700 dark:text-emerald-400 flex items-start gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                <span>{autoDetectMsg}</span>
              </p>
            )}

            <div className="flex items-center justify-between pt-1 text-[11px] text-slate-500 dark:text-slate-400">
              <span>{lang === 'vi' ? 'Màu thương hiệu:' : 'Brand palette:'}</span>
              <div className="flex items-center gap-1.5">
                {[palette.secondary, palette.primary, palette.accent].map((hex) => (
                  <span
                    key={hex}
                    title={hex}
                    className="w-5 h-5 rounded-md border border-slate-200 dark:border-slate-700 inline-block"
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
            </div>

            {/* Sliders */}
            <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <label className="block">
                <div className="flex justify-between text-[11px] mb-0.5">
                  <span className="text-slate-600 dark:text-slate-400">{lang === 'vi' ? 'Lề đầu trang (tránh logo)' : 'Top margin'}</span>
                  <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">{topMarginMm} mm</span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={68}
                  value={topMarginMm}
                  onChange={(e) => setTopMarginMm(Number(e.target.value))}
                  className="w-full accent-sky-600"
                />
              </label>

              <label className="block">
                <div className="flex justify-between text-[11px] mb-0.5">
                  <span className="text-slate-600 dark:text-slate-400">{lang === 'vi' ? 'Lề chân trang (tránh sóng/địa chỉ)' : 'Bottom margin'}</span>
                  <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">{bottomMarginMm} mm</span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={64}
                  value={bottomMarginMm}
                  onChange={(e) => setBottomMarginMm(Number(e.target.value))}
                  className="w-full accent-sky-600"
                />
              </label>

              <label className="block">
                <div className="flex justify-between text-[11px] mb-0.5">
                  <span className="text-slate-600 dark:text-slate-400">{lang === 'vi' ? 'Lề hai bên' : 'Side margins'}</span>
                  <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">{sideMarginMm} mm</span>
                </div>
                <input
                  type="range"
                  min={8}
                  max={24}
                  value={sideMarginMm}
                  onChange={(e) => setSideMarginMm(Number(e.target.value))}
                  className="w-full accent-sky-600"
                />
              </label>
            </div>
          </div>

          {/* Formatting & Content Options */}
          <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  {lang === 'vi' ? 'Khổ giấy' : 'Paper'}
                </span>
                <select
                  value={paperSize}
                  onChange={(e) => setPaperSize(e.target.value as PaperSize)}
                  className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-[11.5px]"
                >
                  <option value="A4">A4 (210×297)</option>
                  <option value="LETTER">Letter (8.5×11)</option>
                </select>
              </label>
              <label className="block">
                <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  {lang === 'vi' ? 'Ngôn ngữ bản in' : 'Language'}
                </span>
                <select
                  value={pdfLang}
                  onChange={(e) => setPdfLang(e.target.value as PdfLangMode)}
                  className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-[11.5px]"
                >
                  <option value="bilingual">{lang === 'vi' ? 'Song ngữ VI/EN' : 'Bilingual VI/EN'}</option>
                  <option value="vi">Tiếng Việt</option>
                  <option value="en">English</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  {lang === 'vi' ? 'Bố cục bảng' : 'Table Layout'}
                </span>
                <select
                  value={layoutStyle}
                  onChange={(e) => setLayoutStyle(e.target.value as 'sunrise-classic' | 'modern')}
                  className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-[11.5px]"
                >
                  <option value="sunrise-classic">
                    {lang === 'vi' ? 'Chuẩn Sunrise (PDF mẫu)' : 'Sunrise Classic'}
                  </option>
                  <option value="modern">
                    {lang === 'vi' ? 'Hiện đại (Thẻ mềm)' : 'Modern Cards'}
                  </option>
                </select>
              </label>

              <label className="block">
                <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  {lang === 'vi' ? 'Mật độ bố cục' : 'Density'} ({effectiveDensity})
                </span>
                <select
                  value={densityMode}
                  onChange={(e) => setDensityMode(e.target.value as DensityMode)}
                  className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-[11.5px]"
                >
                  <option value="auto">{lang === 'vi' ? 'Tự động vừa trang' : 'Auto fit'}</option>
                  <option value="spacious">{lang === 'vi' ? 'Thoáng rộng' : 'Spacious'}</option>
                  <option value="normal">{lang === 'vi' ? 'Tiêu chuẩn' : 'Balanced'}</option>
                  <option value="compact">{lang === 'vi' ? 'Gọn' : 'Compact'}</option>
                </select>
              </label>
            </div>

            <div className="space-y-1.5 pt-1">
              {[
                {
                  checked: splitLocal,
                  onChange: setSplitLocal,
                  label: lang === 'vi' ? 'Tách riêng bảng Local Charges' : 'Separate Local Charges table',
                },
                {
                  checked: showCompareOptions,
                  onChange: setShowCompareOptions,
                  label: lang === 'vi' ? 'Hiện phương án so sánh hãng tàu' : 'Show carrier comparison options',
                },
                {
                  checked: showTerms,
                  onChange: setShowTerms,
                  label: lang === 'vi' ? 'Hiện hiệu lực, thanh toán & ghi chú' : 'Show validity, payment & notes',
                },
                {
                  checked: showSignatures,
                  onChange: setShowSignatures,
                  label: lang === 'vi' ? 'Hiện khung ký xác nhận 2 bên' : 'Show signature blocks',
                },
                {
                  checked: showSafeGuides,
                  onChange: setShowSafeGuides,
                  label: lang === 'vi' ? 'Xem khung căn lề an toàn' : 'Preview safe margin guides',
                },
              ].map((opt) => (
                <label key={opt.label} className="flex items-center gap-2 cursor-pointer text-[11.5px] text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={opt.checked}
                    onChange={(e) => opt.onChange(e.target.checked)}
                    className="accent-sky-600"
                  />
                  <span>{opt.label}</span>
                </label>
              ))}
            </div>

            <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-start gap-1.5">
              <Eye className="w-3.5 h-3.5 mt-0.5 shrink-0 text-slate-400" />
              <span>
                {lang === 'vi'
                  ? 'Bản PDF chỉ hiển thị giá bán (Sell) cho khách — tự động ẩn hoàn toàn giá vốn (Buy) và % Profit.'
                  : 'Client PDF displays selling rates only — cost rates and internal margins are always hidden.'}
              </span>
            </p>
          </div>

          {/* Primary Export Buttons */}
          <div className="space-y-2">
            <PrimaryButton
              className="w-full"
              disabled={exportingPdf || analyzing}
              onClick={() => void handleGeneratePdf('download')}
            >
              {exportingPdf ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
              {exportingPdf
                ? lang === 'vi' ? 'Đang xuất file PDF...' : 'Generating PDF...'
                : lang === 'vi' ? 'Tải file PDF (.pdf)' : 'Download PDF (.pdf)'}
            </PrimaryButton>
            <SecondaryButton className="w-full" disabled={exportingPdf} onClick={handleVectorPrint}>
              <Printer className="w-4 h-4" />
              {lang === 'vi' ? 'In / Lưu PDF sắc nét (Vector)' : 'Print / Save Vector PDF'}
            </SecondaryButton>
            {onOpenEmail && (
              <SecondaryButton
                className="w-full"
                disabled={exportingPdf || analyzing}
                onClick={() => void handleGeneratePdf('email')}
              >
                {exportingPdf && exportTask.action === 'email'
                  ? <Loader2 className="w-4 h-4 animate-spin" />
                  : <Mail className="w-4 h-4 text-blue-600 dark:text-blue-400" />}
                {exportingPdf && exportTask.action === 'email'
                  ? (lang === 'vi' ? 'Đang tạo PDF đính kèm…' : 'Preparing PDF attachment…')
                  : (lang === 'vi' ? 'Đính kèm vào email' : 'Attach to email')}
              </SecondaryButton>
            )}
          </div>
        </div>

        {/* RIGHT: Live True-Proportion Paper Preview */}
        <div
          ref={previewContainerRef}
          className="lg:col-span-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-200/75 dark:bg-slate-950/75 p-3 sm:p-4 overflow-x-auto flex flex-col items-center"
        >
          <div className="w-full flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400 mb-2.5 px-1">
            <span className="font-mono">
              {PAPER_DIMENSIONS_MM[paperSize].label} · {Math.round(previewScale * 100)}%
            </span>
            <span className="truncate max-w-[60%] font-mono">{buildPdfFileName(quote)}</span>
          </div>

          {/* Scaled Container Box */}
          <div
            style={{
              width: Math.round(sheetWidthPx * previewScale),
              height: Math.round(sheetHeightPx * previewScale),
              position: 'relative',
              boxShadow: '0 20px 45px rgba(15, 23, 42, 0.22)',
              borderRadius: 4,
              overflow: 'hidden',
              backgroundColor: '#ffffff',
            }}
          >
            {/* Actual Exact-Dimension Sheet (Captured cleanly for PDF export) */}
            <div
              ref={sheetRef}
              style={{
                width: sheetWidthPx,
                height: sheetHeightPx,
                position: 'relative',
                backgroundColor: '#ffffff',
                color: '#0f172a',
                fontFamily: "'Be Vietnam Pro', 'Plus Jakarta Sans', 'Segoe UI', Arial, sans-serif",
                transform: `scale(${previewScale})`,
                transformOrigin: 'top left',
                overflow: 'hidden',
                boxSizing: 'border-box',
              }}
            >
              {/* TEMPLATE ARTWORK LAYER (Aspect-Preserving Split Bands or Full-Bleed) */}
              {activeTemplate.imageUrl && !useSplitBands && (
                <img
                  src={activeTemplate.imageUrl}
                  alt=""
                  crossOrigin="anonymous"
                  style={{
                    position: 'absolute',
                    inset: 0,
                    width: '100%',
                    height: '100%',
                    objectFit: 'cover',
                    pointerEvents: 'none',
                    zIndex: 0,
                  }}
                />
              )}

              {activeTemplate.imageUrl && useSplitBands && (
                <>
                  {/* Top Header Band — Undistorted circular logo & horizontal rule */}
                  <div
                    aria-hidden="true"
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: sheetWidthPx,
                      height: headerBandHeightPx,
                      backgroundImage: `url(${activeTemplate.imageUrl})`,
                      backgroundRepeat: 'no-repeat',
                      backgroundSize: `${sheetWidthPx}px auto`,
                      backgroundPosition: 'top center',
                      pointerEvents: 'none',
                      zIndex: 0,
                    }}
                  />
                  {/* Bottom Footer Band — Undistorted tagline, address & sweeping wave */}
                  <div
                    aria-hidden="true"
                    style={{
                      position: 'absolute',
                      bottom: 0,
                      left: 0,
                      width: sheetWidthPx,
                      height: footerBandHeightPx,
                      backgroundImage: `url(${activeTemplate.imageUrl})`,
                      backgroundRepeat: 'no-repeat',
                      backgroundSize: `${sheetWidthPx}px auto`,
                      backgroundPosition: 'bottom center',
                      pointerEvents: 'none',
                      zIndex: 0,
                    }}
                  />
                </>
              )}

              {/* Optional Safe Margin Guide Overlay (Hidden on Export) */}
              {showSafeGuides && (
                <div
                  data-pdf-guide="true"
                  style={{
                    position: 'absolute',
                    top: `${topMarginMm * MM_TO_PX}px`,
                    bottom: `${bottomMarginMm * MM_TO_PX}px`,
                    left: `${sideMarginMm * MM_TO_PX}px`,
                    right: `${sideMarginMm * MM_TO_PX}px`,
                    border: '1.5px dashed rgba(2, 132, 199, 0.75)',
                    backgroundColor: 'rgba(2, 132, 199, 0.04)',
                    pointerEvents: 'none',
                    zIndex: 5,
                  }}
                />
              )}

              {/* QUOTATION CONTENT INSIDE DETECTED SAFE AREA */}
              <div
                data-pdf-content="true"
                style={{
                  position: 'relative',
                  zIndex: 2,
                  height: '100%',
                  display: 'flex',
                  flexDirection: 'column',
                  paddingTop: `${topMarginMm * MM_TO_PX}px`,
                  paddingBottom: `${bottomMarginMm * MM_TO_PX}px`,
                  paddingLeft: `${sideMarginMm * MM_TO_PX}px`,
                  paddingRight: `${sideMarginMm * MM_TO_PX}px`,
                  boxSizing: 'border-box',
                }}
              >
                {/* Clean Corporate Fallback Header (only when Blank Template has no image) */}
                {!activeTemplate.imageUrl && (
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      borderBottom: `2px solid ${palette.primary}`,
                      paddingBottom: 10,
                      marginBottom: densityStyles.sectionGap,
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 15, fontWeight: 800, color: palette.secondary }}>
                        {company.companyName}
                      </div>
                      <div style={{ fontSize: 9, color: '#64748b', marginTop: 2 }}>
                        {company.headquarters}
                      </div>
                    </div>
                    <div style={{ textAlign: 'right', fontSize: 9, color: '#64748b' }}>
                      <div>MST: {company.taxCode}</div>
                      <div>{quote.salesOwnerEmail || 'www.sunrisevnlogistics.com'}</div>
                    </div>
                  </div>
                )}

                {/* Document Title Banner + Content (Sunrise Classic exact match to real PDFs vs Modern) */}
                {layoutStyle === 'sunrise-classic' ? (() => {
                  const ribbonBlue = '#0b6fa4';
                  const titleBlue = '#0077a8';
                  const subHeaderBg = '#e6f2fa';
                  const gridBorder = '1px solid #1e293b';
                  const cellPadY = effectiveDensity === 'compact' ? 4 : effectiveDensity === 'normal' ? 5.5 : 7;
                  const bodyPx = effectiveDensity === 'compact' ? 8.8 : effectiveDensity === 'normal' ? 9.5 : 10.2;
                  const smallPx = bodyPx - 0.8;

                  const freightSectionTitle =
                    quote.mode.includes('TRUCK') || quote.mode.includes('INLAND')
                      ? pdfLang === 'vi'
                        ? 'TRUCKING FREIGHT CHARGES (Cước kéo container)'
                        : 'TRUCKING FREIGHT CHARGES'
                      : quote.mode.includes('SEA') || quote.mode.includes('FCL') || quote.mode.includes('LCL')
                      ? pdfLang === 'vi'
                        ? 'OCEAN FREIGHT CHARGES (Cước biển)'
                        : 'OCEAN FREIGHT CHARGES'
                      : 'FREIGHT CHARGES';

                  const originLocalLines = localLines.filter((l) => classifyLocalChargeGroup(l) === 'ORIGIN');
                  const truckingLocalLines = localLines.filter((l) => classifyLocalChargeGroup(l) === 'TRUCKING_CUSTOMS');
                  const freightDisplayOptions =
                    showCompareOptions && quote.options.length > 0 ? quote.options : [activeOpt];

                  // Group freight options if they share Origin, Destination, and Cont Type (vertical rowSpan like Ha Tinh PDF)
                  const freightRowsMeta = freightDisplayOptions.map((opt) => {
                    const selling = getClassicQuoteSellingSummary(opt, quote, company, splitLocal);
                    const contType = extractContTypeLabel(quote.mode, opt.lines);
                    return {
                      opt,
                      contType,
                      priceUsd: selling.routePriceUsd,
                      priceKind: selling.routePriceKind,
                      priceDisplay: formatPdfAmount(selling.routePriceUsd, 'USD'),
                    };
                  });
                  const onlyFreightPrices = freightRowsMeta.every((row) => row.priceKind === 'FREIGHT_BEFORE_DISCOUNT');
                  const onlyNetPrices = freightRowsMeta.every((row) => row.priceKind === 'NET_TOTAL');

                  const canMergeRoute =
                    freightRowsMeta.length > 1 &&
                    freightRowsMeta.every(
                      (r) =>
                        r.opt.pol === freightRowsMeta[0].opt.pol &&
                        r.opt.pod === freightRowsMeta[0].opt.pod &&
                        r.contType === freightRowsMeta[0].contType
                    );

                  const localCurrencyTotals = formatPdfCurrencyTotals(localLines);
                  const allCurrencyTotals = formatPdfCurrencyTotals(activeOpt.lines);
                  const localTableLines =
                    localLines.length > 0
                      ? [
                          ...(originLocalLines.length > 0
                            ? [{ kind: 'header' as const, label: pdfLang === 'vi' ? 'Phụ phí tại cảng đi (Origin)' : 'Local charges at Origin' }, ...originLocalLines.map((line) => ({ kind: 'line' as const, line }))]
                            : []),
                          ...(truckingLocalLines.length > 0
                            ? [{ kind: 'header' as const, label: pdfLang === 'vi' ? 'Vận tải nội địa & Hải quan' : 'Trucking, Customs' }, ...truckingLocalLines.map((line) => ({ kind: 'line' as const, line }))]
                            : []),
                        ]
                      : [];

                  const classicFont = "'Times New Roman', 'Liberation Serif', Georgia, serif";
                  const numFont = "'Inter', 'Be Vietnam Pro', Arial, sans-serif";
                  const numStyle: React.CSSProperties = {
                    fontFamily: numFont,
                    fontVariantNumeric: 'tabular-nums lining-nums',
                    letterSpacing: '-0.01em',
                  };
                  const tabRibbonStyle: React.CSSProperties = {
                    display: 'inline-block',
                    backgroundColor: ribbonBlue,
                    color: '#ffffff',
                    fontFamily: classicFont,
                    fontSize: smallPx + 0.2,
                    fontWeight: 700,
                    letterSpacing: '0.02em',
                    padding: '4px 16px',
                    lineHeight: 1.2,
                    borderTop: gridBorder,
                    borderLeft: gridBorder,
                    borderRight: gridBorder,
                    whiteSpace: 'nowrap',
                  };

                  const classicThStyle: React.CSSProperties = {
                    border: gridBorder,
                    backgroundColor: subHeaderBg,
                    color: '#0f172a',
                    fontFamily: classicFont,
                    fontWeight: 700,
                    fontSize: bodyPx,
                    padding: `${cellPadY}px 6px`,
                    textAlign: 'center',
                    whiteSpace: 'nowrap',
                  };

                  const classicTdStyle: React.CSSProperties = {
                    border: gridBorder,
                    color: '#0f172a',
                    fontFamily: classicFont,
                    fontSize: bodyPx,
                    padding: `${cellPadY}px 7px`,
                    lineHeight: 1.32,
                  };
                  const summaryLabelStyle: React.CSSProperties = {
                    ...classicTdStyle, fontWeight: 700, textAlign: 'left', paddingLeft: 8, borderRight: 'none',
                  };
                  const summaryAmountStyle: React.CSSProperties = {
                    ...classicTdStyle, ...numStyle, fontWeight: 700, textAlign: 'right', borderLeft: 'none',
                  };
                  // Shared by the split and combined tables. Original-currency sums
                  // are gross subtotals; the engine's quotation-wide discount is applied once.
                  const renderSellingSummary = () => <>
                    {allCurrencyTotals.some((total) => total.currency !== 'USD') && (
                      <tr>
                        <td colSpan={3} style={summaryLabelStyle}>
                          {label('Tạm tính theo nguyên tệ (trước chiết khấu)', 'ORIGINAL CURRENCY SUBTOTALS (BEFORE DISCOUNT)')}
                        </td>
                        <td colSpan={2} style={summaryAmountStyle}>
                          {allCurrencyTotals.map((total) => `${total.currency} ${formatPdfAmount(total.total, total.currency)}`).join(' + ')}
                        </td>
                      </tr>
                    )}
                    <tr style={{ backgroundColor: '#f8fafc' }}>
                      <td colSpan={3} style={summaryLabelStyle}>
                        {label('Tạm tính trước chiết khấu (quy đổi USD)', 'SUBTOTAL BEFORE DISCOUNT (USD EQUIVALENT)')}
                      </td>
                      <td colSpan={2} style={summaryAmountStyle} data-pdf-subtotal-usd={classicSellingSummary.grossSellUsd.toFixed(2)}>
                        USD {formatPdfAmount(classicSellingSummary.grossSellUsd, 'USD')}
                      </td>
                    </tr>
                    {classicSellingSummary.discountUsd > 0 && (
                      <tr>
                        <td colSpan={3} style={summaryLabelStyle}>{label('Chiết khấu', 'DISCOUNT')}</td>
                        <td colSpan={2} style={summaryAmountStyle} data-pdf-discount-usd={classicSellingSummary.discountUsd.toFixed(2)}>
                          − USD {formatPdfAmount(classicSellingSummary.discountUsd, 'USD')}
                        </td>
                      </tr>
                    )}
                    <tr>
                      <td colSpan={3} style={summaryLabelStyle}>TOTAL ALL IN (SUBJECT TO VAT)</td>
                      <td colSpan={2} style={{ ...summaryAmountStyle, color: '#dc2626', fontSize: bodyPx + 1.2 }} data-pdf-net-total-usd={classicSellingSummary.netSellUsd.toFixed(2)}>
                        USD {formatPdfAmount(classicSellingSummary.netSellUsd, 'USD')}
                      </td>
                    </tr>
                  </>;

                  return (
                    <div
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        flex: 1,
                        fontFamily: classicFont,
                      }}
                    >
                      {/* Centered Signature QUOTATION Title */}
                      <div
                        style={{
                          textAlign: 'center',
                          marginTop: effectiveDensity === 'compact' ? 2 : 6,
                          marginBottom: effectiveDensity === 'compact' ? 10 : 16,
                        }}
                      >
                        <div
                          style={{
                            fontSize: effectiveDensity === 'compact' ? 22 : effectiveDensity === 'normal' ? 25 : 28,
                            fontWeight: 700,
                            color: titleBlue,
                            letterSpacing: '0.06em',
                            lineHeight: 1.1,
                            fontFamily: classicFont,
                          }}
                        >
                          QUOTATION
                        </div>
                        {pdfLang !== 'en' && (
                          <div
                            style={{
                              fontSize: smallPx + 0.3,
                              color: '#475569',
                              marginTop: 2,
                              fontFamily: "'Be Vietnam Pro', Arial, sans-serif",
                              fontWeight: 600,
                            }}
                          >
                            BẢNG BÁO GIÁ DỊCH VỤ VẬN TẢI · {quote.quoteNo} (v{quote.version})
                          </div>
                        )}
                      </div>

                      {/* 2-Column Clean Metadata Block (Matches real Ha Tinh & VNPromise PDFs) */}
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'flex-start',
                          gap: 16,
                          marginBottom: effectiveDensity === 'compact' ? 10 : 14,
                          fontSize: bodyPx + 0.2,
                          lineHeight: 1.48,
                          color: '#0f172a',
                        }}
                      >
                        <div style={{ flex: '1 1 56%', minWidth: 0 }}>
                          <div>
                            <strong>Customer:</strong>{' '}
                            <span style={{ fontWeight: 700 }}>{quote.customerName}</span>
                          </div>
                          {quote.customerContactName && (
                            <div>
                              <strong>PIC:</strong> {quote.customerContactName}
                            </div>
                          )}
                          {quote.customerEmail && (
                            <div>
                              <strong>Email:</strong> {quote.customerEmail}
                            </div>
                          )}
                        </div>
                        <div style={{ flex: '0 0 auto', minWidth: 205 }}>
                          <div>
                            <strong>Date:</strong>{' '}
                            {formatShortDateDdMmYyyy(quote.updatedAt || new Date().toISOString().slice(0, 10))}
                          </div>
                          <div>
                            <strong>Quote By:</strong> {quote.salesOwnerName}
                          </div>
                          <div>
                            <strong>Job Title:</strong> Sales Department
                          </div>
                          {quote.salesOwnerPhone && (
                            <div>
                              <strong>Mobile:</strong> {quote.salesOwnerPhone}
                            </div>
                          )}
                          {quote.salesOwnerEmail && (
                            <div>
                              <strong>Email:</strong> {quote.salesOwnerEmail}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Section 1: CARGO DETAILS */}
                      <div style={{ marginBottom: effectiveDensity === 'compact' ? 10 : 14 }}>
                        <div style={tabRibbonStyle}>CARGO DETAILS</div>
                        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                          <thead>
                            <tr>
                              <th
                                style={{
                                  ...classicThStyle,
                                  backgroundColor: '#f1f5f9',
                                }}
                              >
                                Commodity
                              </th>
                              {quote.hsCode && (
                                <th style={{ ...classicThStyle, backgroundColor: '#f1f5f9', width: 115 }}>
                                  HS Code
                                </th>
                              )}
                              <th style={{ ...classicThStyle, backgroundColor: '#f1f5f9', width: 105 }}>
                                Term / Mode
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            <tr>
                              <td
                                style={{
                                  ...classicTdStyle,
                                  textAlign: 'center',
                                  fontWeight: 700,
                                  textTransform: 'uppercase',
                                }}
                              >
                                {quote.commodity}
                              </td>
                              {quote.hsCode && (
                                <td style={{ ...classicTdStyle, textAlign: 'center' }}>{quote.hsCode}</td>
                              )}
                              <td style={{ ...classicTdStyle, textAlign: 'center' }}>
                                {quote.incoterm} · {quote.mode}
                              </td>
                            </tr>
                          </tbody>
                        </table>
                      </div>

                      {/* Section 2: OCEAN FREIGHT CHARGES (with vertical route/cont merging) */}
                      <div style={{ marginBottom: effectiveDensity === 'compact' ? 10 : 14 }}>
                        <div style={tabRibbonStyle}>{freightSectionTitle}</div>
                        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                          <thead>
                            <tr>
                              <th style={classicThStyle}>Origin</th>
                              <th style={classicThStyle}>Destination</th>
                              <th style={classicThStyle}>Cont type</th>
                              <th style={{ ...classicThStyle, whiteSpace: 'normal', width: 110 }}>
                                {onlyFreightPrices
                                  ? label('Cước trước chiết khấu (USD)', 'Freight before discount (USD)')
                                  : onlyNetPrices ? label('Giá sau chiết khấu (USD)', 'Net total (USD)') : 'Price (USD)'}
                              </th>
                              <th style={classicThStyle}>Line</th>
                              <th style={classicThStyle}>TT</th>
                              <th style={classicThStyle}>Valid</th>
                            </tr>
                          </thead>
                          <tbody>
                            {freightRowsMeta.map((row, idx) => {
                              const isFirst = idx === 0;
                              return (
                                <tr key={row.opt.id}>
                                  {(!canMergeRoute || isFirst) && (
                                    <td
                                      rowSpan={canMergeRoute ? freightRowsMeta.length : undefined}
                                      style={{ ...classicTdStyle, textAlign: 'center', fontWeight: 600 }}
                                    >
                                      {row.opt.pol}
                                    </td>
                                  )}
                                  {(!canMergeRoute || isFirst) && (
                                    <td
                                      rowSpan={canMergeRoute ? freightRowsMeta.length : undefined}
                                      style={{ ...classicTdStyle, textAlign: 'center', fontWeight: 600 }}
                                    >
                                      {row.opt.pod}
                                    </td>
                                  )}
                                  {(!canMergeRoute || isFirst) && (
                                    <td
                                      rowSpan={canMergeRoute ? freightRowsMeta.length : undefined}
                                      style={{ ...classicTdStyle, textAlign: 'center', fontWeight: 600 }}
                                    >
                                      {row.contType}
                                    </td>
                                  )}
                                  <td style={{ ...classicTdStyle, ...numStyle, textAlign: 'center', fontWeight: 700 }} data-pdf-route-price-usd={row.priceUsd.toFixed(2)} data-pdf-route-price-kind={row.priceKind}>
                                    {row.priceDisplay}
                                    {!onlyFreightPrices && !onlyNetPrices && (
                                      <div style={{ fontSize: smallPx, fontWeight: 400, marginTop: 2 }}>
                                        {row.priceKind === 'FREIGHT_BEFORE_DISCOUNT'
                                          ? label('Cước trước chiết khấu', 'Freight before discount')
                                          : label('Giá sau chiết khấu', 'Net total')}
                                      </div>
                                    )}
                                  </td>
                                  <td style={{ ...classicTdStyle, textAlign: 'center' }}>
                                    {row.opt.carrierName}
                                  </td>
                                  <td style={{ ...classicTdStyle, ...numStyle, textAlign: 'center' }}>
                                    {row.opt.transitDays} days
                                  </td>
                                  <td style={{ ...classicTdStyle, ...numStyle, textAlign: 'center' }}>
                                    {formatShortDateDdMmYyyy(quote.validUntil)}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                        {activeOpt.freeTime && (
                          <div style={{ fontSize: smallPx - 0.3, color: '#334155', marginTop: 3 }}>
                            <strong>Free Time:</strong> {activeOpt.freeTime}
                          </div>
                        )}
                      </div>

                      {/* Section 3: LOCAL CHARGES (subjected to VAT) */}
                      {localTableLines.length > 0 && (
                        <div style={{ marginBottom: effectiveDensity === 'compact' ? 8 : 12 }}>
                          <div style={tabRibbonStyle}>LOCAL CHARGES (subjected to VAT)</div>
                          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                            <thead>
                              <tr>
                                <th style={{ ...classicThStyle, textAlign: 'left', paddingLeft: 8 }}>
                                  Description
                                </th>
                                <th style={{ ...classicThStyle, width: 92 }}>Amount</th>
                                <th style={{ ...classicThStyle, width: 72 }}>Currency</th>
                                <th style={{ ...classicThStyle, width: 90 }}>Unit Measure</th>
                                <th style={{ ...classicThStyle, width: 96 }}>Total</th>
                              </tr>
                            </thead>
                            <tbody>
                              {localTableLines.map((entry, idx) => {
                                if (entry.kind === 'header') {
                                  return (
                                    <tr key={`hdr-${idx}`} style={{ backgroundColor: '#f8fafc' }}>
                                      <td
                                        colSpan={5}
                                        style={{
                                          ...classicTdStyle,
                                          fontWeight: 700,
                                          textAlign: 'left',
                                          paddingLeft: 8,
                                        }}
                                      >
                                        {entry.label}
                                      </td>
                                    </tr>
                                  );
                                }
                                const l = entry.line;
                                const lineTotal = (Number(l.unitSell) || 0) * (Number(l.quantity) || 0);
                                return (
                                  <tr key={l.id}>
                                    <td style={{ ...classicTdStyle, textAlign: 'left', paddingLeft: 10 }}>
                                      {l.description || l.code}
                                    </td>
                                    <td style={{ ...classicTdStyle, ...numStyle, textAlign: 'right' }}>
                                      {formatPdfAmount(l.unitSell, l.currency)}
                                    </td>
                                    <td style={{ ...classicTdStyle, textAlign: 'center' }}>{l.currency}</td>
                                    <td style={{ ...classicTdStyle, textAlign: 'center' }}>
                                      {l.basis}
                                      {l.quantity !== 1 ? ` ×${l.quantity}` : ''}
                                    </td>
                                    <td style={{ ...classicTdStyle, ...numStyle, textAlign: 'right', fontWeight: 600 }}>
                                      {formatPdfAmount(lineTotal, l.currency)}
                                    </td>
                                  </tr>
                                );
                              })}

                              {/* Estimated Local Charges Summary Row */}
                              <tr style={{ backgroundColor: '#f8fafc' }}>
                                <td
                                  colSpan={4}
                                  style={{ ...classicTdStyle, fontWeight: 700, textAlign: 'left', paddingLeft: 8 }}
                                >
                                  ESTIMATED LOCAL CHARGES* (BEFORE DISCOUNT, SUBJECT TO VAT)
                                </td>
                                <td style={{ ...classicTdStyle, ...numStyle, textAlign: 'right', fontWeight: 700 }}>
                                  {localCurrencyTotals
                                    .map((ct) => `${ct.currency} ${formatPdfAmount(ct.total, ct.currency)}`)
                                    .join(' + ')}
                                </td>
                              </tr>

                              {renderSellingSummary()}
                            </tbody>
                          </table>
                        </div>
                      )}

                      {/* If splitLocal is off, show simple unified table */}
                      {localTableLines.length === 0 && freightLines.length > 0 && (
                        <div style={{ marginBottom: effectiveDensity === 'compact' ? 8 : 12 }}>
                          <div style={tabRibbonStyle}>CHARGES</div>
                          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                            <thead>
                              <tr>
                                <th style={{ ...classicThStyle, textAlign: 'left', paddingLeft: 8 }}>Description</th>
                                <th style={{ ...classicThStyle, width: 92 }}>Amount</th>
                                <th style={{ ...classicThStyle, width: 72 }}>Currency</th>
                                <th style={{ ...classicThStyle, width: 90 }}>Unit Measure</th>
                                <th style={{ ...classicThStyle, width: 96 }}>Total</th>
                              </tr>
                            </thead>
                            <tbody>
                              {freightLines.map((l) => {
                                const lineTotal = (Number(l.unitSell) || 0) * (Number(l.quantity) || 0);
                                return (
                                  <tr key={l.id}>
                                    <td style={{ ...classicTdStyle, paddingLeft: 10 }}>
                                      {l.description || l.code}
                                    </td>
                                    <td style={{ ...classicTdStyle, ...numStyle, textAlign: 'right' }}>
                                      {formatPdfAmount(l.unitSell, l.currency)}
                                    </td>
                                    <td style={{ ...classicTdStyle, textAlign: 'center' }}>{l.currency}</td>
                                    <td style={{ ...classicTdStyle, textAlign: 'center' }}>{l.basis}</td>
                                    <td style={{ ...classicTdStyle, ...numStyle, textAlign: 'right', fontWeight: 600 }}>
                                      {formatPdfAmount(lineTotal, l.currency)}
                                    </td>
                                  </tr>
                                );
                              })}
                              {renderSellingSummary()}
                            </tbody>
                          </table>
                        </div>
                      )}

                      {/* Compact Validity, Payment Terms & Remarks (if enabled) */}
                      {showTerms && (quote.validityNote || quote.paymentTerms || quote.notes) && (
                        <div
                          style={{
                            fontSize: smallPx,
                            lineHeight: 1.45,
                            color: '#1e293b',
                            marginTop: 4,
                            marginBottom: 8,
                            paddingTop: 6,
                            borderTop: '1px solid #cbd5e1',
                          }}
                        >
                          <div style={{ fontWeight: 700, color: ribbonBlue, marginBottom: 2 }}>
                            {label('Ghi chú & Điều khoản:', 'Remarks & Terms:')}
                          </div>
                          {quote.validityNote && (
                            <div>
                              • <strong>{label('Hiệu lực', 'Validity')}:</strong> {quote.validityNote}
                            </div>
                          )}
                          {quote.paymentTerms && (
                            <div>
                              • <strong>{label('Thanh toán', 'Payment Terms')}:</strong> {quote.paymentTerms}
                            </div>
                          )}
                          {quote.notes && (
                            <div style={{ whiteSpace: 'pre-line' }}>• {quote.notes}</div>
                          )}
                        </div>
                      )}

                      {/* Optional Signatures */}
                      {showSignatures && (
                        <div
                          style={{
                            marginTop: 'auto',
                            paddingRight:
                              activeTemplate.footerRightWaveMm > 0
                                ? `${Math.round(activeTemplate.footerRightWaveMm * MM_TO_PX * 0.45)}px`
                                : 0,
                            display: 'grid',
                            gridTemplateColumns: '1fr 1fr',
                            gap: 24,
                            fontSize: smallPx,
                            textAlign: 'center',
                          }}
                        >
                          <div>
                            <div style={{ fontWeight: 700, color: ribbonBlue }}>
                              {label('XÁC NHẬN CỦA KHÁCH HÀNG', 'CLIENT ACCEPTANCE')}
                            </div>
                            <div style={{ height: 34 }} />
                            <div style={{ borderTop: '1px dotted #94a3b8', paddingTop: 3 }}>
                              {quote.customerContactName || quote.customerName}
                            </div>
                          </div>
                          <div>
                            <div style={{ fontWeight: 700, color: ribbonBlue }}>
                              {label('ĐẠI DIỆN SUNRISE VIỆT NAM', 'FOR VIETNAM SUNRISE')}
                            </div>
                            <div style={{ height: 34 }} />
                            <div style={{ borderTop: '1px dotted #94a3b8', paddingTop: 3, fontWeight: 700 }}>
                              {quote.salesOwnerName}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })() : (
                <>
                {/* Document Title Banner (Modern Card Layout) */}
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'flex-end',
                    borderBottom: `2px solid ${palette.primary}`,
                    paddingBottom: 8,
                    marginBottom: densityStyles.sectionGap,
                    gap: 12,
                  }}
                >
                  <div>
                    <div
                      style={{
                        fontSize: densityStyles.titleFont,
                        fontWeight: 800,
                        color: palette.secondary,
                        letterSpacing: '0.02em',
                        lineHeight: 1.2,
                      }}
                    >
                      {label('BẢNG BÁO GIÁ CƯỚC VẬN TẢI', 'FREIGHT QUOTATION')}
                    </div>
                    <div
                      style={{
                        fontSize: densityStyles.smallFont,
                        color: palette.accent,
                        fontWeight: 600,
                        marginTop: 2,
                      }}
                    >
                      {quote.mode} · {quote.incoterm} · {activeOpt.pol} → {activeOpt.pod}
                    </div>
                  </div>

                  <div style={{ textAlign: 'right', fontFamily: "'Inter', 'Be Vietnam Pro', Arial, sans-serif", fontVariantNumeric: 'tabular-nums lining-nums', fontSize: densityStyles.smallFont }}>
                    <div style={{ fontWeight: 700, fontSize: densityStyles.bodyFont + 1, color: palette.secondary }}>
                      {quote.quoteNo} <span style={{ color: '#64748b', fontWeight: 500 }}>v{quote.version}</span>
                    </div>
                    <div style={{ color: '#475569', marginTop: 2 }}>
                      {label('Ngày lập', 'Date')}: {quote.updatedAt || new Date().toISOString().slice(0, 10)}
                    </div>
                    <div style={{ color: '#b45309', fontWeight: 700 }}>
                      {label('Hiệu lực đến', 'Valid until')}: {quote.validUntil}
                    </div>
                  </div>
                </div>

                {/* 2-Column Customer & Shipment Details */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '1fr 1fr',
                    gap: 12,
                    marginBottom: densityStyles.sectionGap,
                    padding: '10px 12px',
                    borderRadius: 6,
                    backgroundColor: '#f8fafc',
                    border: '1px solid #e2e8f0',
                    fontSize: densityStyles.smallFont,
                    lineHeight: 1.48,
                  }}
                >
                  <div>
                    <div
                      style={{
                        fontSize: densityStyles.smallFont - 0.5,
                        fontWeight: 700,
                        color: palette.primary,
                        textTransform: 'uppercase',
                        letterSpacing: '0.04em',
                        marginBottom: 4,
                      }}
                    >
                      {label('Thông tin khách hàng', 'Customer Details')}
                    </div>
                    <div style={{ fontWeight: 700, fontSize: densityStyles.bodyFont + 0.3, color: '#0f172a' }}>
                      {quote.customerName}
                    </div>
                    {quote.customerContactName && (
                      <div style={{ color: '#334155' }}>
                        <strong>Attn:</strong> {quote.customerContactName}
                      </div>
                    )}
                    {quote.customerEmail && (
                      <div style={{ color: '#475569' }}>
                        <strong>Email:</strong> {quote.customerEmail}
                      </div>
                    )}
                    <div style={{ color: '#334155', marginTop: 2 }}>
                      <strong>{label('Hàng hóa', 'Commodity')}:</strong> {quote.commodity}
                      {quote.hsCode ? ` (HS: ${quote.hsCode})` : ''}
                    </div>
                  </div>

                  <div>
                    <div
                      style={{
                        fontSize: densityStyles.smallFont - 0.5,
                        fontWeight: 700,
                        color: palette.primary,
                        textTransform: 'uppercase',
                        letterSpacing: '0.04em',
                        marginBottom: 4,
                      }}
                    >
                      {label('Thông tin vận chuyển', 'Routing & Service')}
                    </div>
                    <div style={{ color: '#0f172a' }}>
                      <strong>{label('Tuyến', 'POL → POD')}:</strong>{' '}
                      <span style={{ fontFamily: "'Inter', 'Be Vietnam Pro', Arial, sans-serif", fontVariantNumeric: 'tabular-nums lining-nums', fontWeight: 700 }}>
                        {activeOpt.pol} → {activeOpt.pod}
                      </span>
                    </div>
                    <div style={{ color: '#334155' }}>
                      <strong>{label('Hãng vận tải', 'Carrier')}:</strong> {activeOpt.carrierName}
                    </div>
                    <div style={{ color: '#334155' }}>
                      <strong>{label('Thời gian VC', 'Transit')}:</strong> {activeOpt.transitDays}{' '}
                      {label('ngày', 'days')} · <strong>Free time:</strong> {activeOpt.freeTime}
                    </div>
                    <div style={{ color: '#475569' }}>
                      <strong>{label('Người báo giá', 'Quoted by')}:</strong> {quote.salesOwnerName}
                      {quote.salesOwnerPhone ? ` · ${quote.salesOwnerPhone}` : ''}
                    </div>
                  </div>
                </div>

                {/* Section 1: Freight Charges Table */}
                <div style={{ marginBottom: densityStyles.sectionGap }}>
                  <div
                    style={{
                      fontSize: densityStyles.smallFont,
                      fontWeight: 700,
                      color: palette.secondary,
                      marginBottom: 4,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                    }}
                  >
                    <span
                      style={{
                        width: 4,
                        height: 11,
                        backgroundColor: palette.primary,
                        borderRadius: 2,
                        display: 'inline-block',
                      }}
                    />
                    {localLines.length > 0
                      ? label('I. Cước vận tải & Phụ phí chính', 'I. Freight & Main Charges')
                      : label('Chi tiết giá cước & Phụ phí', 'Freight & Charge Breakdown')}
                  </div>

                  <table style={{ width: '100%', borderCollapse: 'collapse', border: '1px solid #cbd5e1' }}>
                    <thead>
                      <tr style={{ backgroundColor: palette.secondary, color: '#ffffff', fontSize: densityStyles.smallFont - 0.3 }}>
                        <th style={{ padding: `${densityStyles.cellPadY + 0.5}px 6px`, textAlign: 'center', width: 32 }}>#</th>
                        <th style={{ padding: `${densityStyles.cellPadY + 0.5}px 6px`, textAlign: 'left', width: 64 }}>{label('Mã', 'Code')}</th>
                        <th style={{ padding: `${densityStyles.cellPadY + 0.5}px 8px`, textAlign: 'left' }}>{label('Diễn giải khoản phí', 'Description')}</th>
                        <th style={{ padding: `${densityStyles.cellPadY + 0.5}px 6px`, textAlign: 'center', width: 66 }}>{label('Đơn vị', 'Basis')}</th>
                        <th style={{ padding: `${densityStyles.cellPadY + 0.5}px 6px`, textAlign: 'right', width: 42 }}>{label('SL', 'Qty')}</th>
                        <th style={{ padding: `${densityStyles.cellPadY + 0.5}px 6px`, textAlign: 'right', width: 92 }}>{label('Đơn giá', 'Unit Rate')}</th>
                        <th style={{ padding: `${densityStyles.cellPadY + 0.5}px 8px`, textAlign: 'right', width: 98 }}>{label('Thành tiền', 'Amount')}</th>
                      </tr>
                    </thead>
                    <tbody>{renderLineRows(freightLines, 1)}</tbody>
                  </table>
                </div>

                {/* Section 2: Local Charges Sub-table */}
                {localLines.length > 0 && (
                  <div style={{ marginBottom: densityStyles.sectionGap }}>
                    <div
                      style={{
                        fontSize: densityStyles.smallFont,
                        fontWeight: 700,
                        color: palette.secondary,
                        marginBottom: 4,
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                      }}
                    >
                      <span
                        style={{
                          width: 4,
                          height: 11,
                          backgroundColor: palette.accent,
                          borderRadius: 2,
                          display: 'inline-block',
                        }}
                      />
                      {label('II. Phụ phí địa phương (Local Charges)', 'II. Local Charges')}
                    </div>

                    <table style={{ width: '100%', borderCollapse: 'collapse', border: '1px solid #cbd5e1' }}>
                      <thead>
                        <tr style={{ backgroundColor: '#334155', color: '#ffffff', fontSize: densityStyles.smallFont - 0.3 }}>
                          <th style={{ padding: `${densityStyles.cellPadY + 0.5}px 6px`, textAlign: 'center', width: 32 }}>#</th>
                          <th style={{ padding: `${densityStyles.cellPadY + 0.5}px 6px`, textAlign: 'left', width: 64 }}>{label('Mã', 'Code')}</th>
                          <th style={{ padding: `${densityStyles.cellPadY + 0.5}px 8px`, textAlign: 'left' }}>{label('Diễn giải khoản phí', 'Description')}</th>
                          <th style={{ padding: `${densityStyles.cellPadY + 0.5}px 6px`, textAlign: 'center', width: 66 }}>{label('Đơn vị', 'Basis')}</th>
                          <th style={{ padding: `${densityStyles.cellPadY + 0.5}px 6px`, textAlign: 'right', width: 42 }}>{label('SL', 'Qty')}</th>
                          <th style={{ padding: `${densityStyles.cellPadY + 0.5}px 6px`, textAlign: 'right', width: 92 }}>{label('Đơn giá', 'Unit Rate')}</th>
                          <th style={{ padding: `${densityStyles.cellPadY + 0.5}px 8px`, textAlign: 'right', width: 98 }}>{label('Thành tiền', 'Amount')}</th>
                        </tr>
                      </thead>
                      <tbody>{renderLineRows(localLines, freightLines.length + 1)}</tbody>
                    </table>
                  </div>
                )}

                {/* Total Summary Box */}
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'flex-end',
                    marginBottom: densityStyles.sectionGap,
                  }}
                >
                  <div
                    style={{
                      minWidth: 270,
                      borderRadius: 6,
                      border: `1.5px solid ${palette.primary}`,
                      overflow: 'hidden',
                      fontSize: densityStyles.smallFont,
                    }}
                  >
                    {currencyTotals.length > 1 && (
                      <div style={{ padding: '5px 10px', backgroundColor: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
                        {currencyTotals.map((ct) => (
                          <div
                            key={ct.currency}
                            style={{ display: 'flex', justifyContent: 'space-between', color: '#475569', padding: '1px 0' }}
                          >
                            <span>{label('Tổng nguyên tệ', 'Subtotal')} ({ct.currency})</span>
                            <span style={{ fontFamily: "'Inter', 'Be Vietnam Pro', Arial, sans-serif", fontVariantNumeric: 'tabular-nums lining-nums', fontWeight: 600 }}>
                              {ct.total.toLocaleString()} {ct.currency}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                    <div
                      style={{
                        padding: '8px 12px',
                        backgroundColor: palette.secondary,
                        color: '#ffffff',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 16,
                      }}
                    >
                      <span style={{ fontWeight: 700, fontSize: densityStyles.smallFont }}>
                        {label('TỔNG CỘNG (USD)', 'TOTAL (USD EQ.)')}
                      </span>
                      <span
                        style={{
                          fontFamily: "'Inter', 'Be Vietnam Pro', Arial, sans-serif", fontVariantNumeric: 'tabular-nums lining-nums',
                          fontWeight: 800,
                          fontSize: densityStyles.bodyFont + 3,
                        }}
                      >
                        ${activeFin.netSellUsd.toLocaleString()}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Optional Alternative Carrier Options */}
                {showCompareOptions && quote.options.length > 1 && (
                  <div style={{ marginBottom: densityStyles.sectionGap }}>
                    <div
                      style={{
                        fontSize: densityStyles.smallFont,
                        fontWeight: 700,
                        color: palette.secondary,
                        marginBottom: 4,
                      }}
                    >
                      {label('Phương án hãng vận tải khác', 'Alternative Carrier Options')}
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(3, quote.options.length)}, 1fr)`, gap: 8 }}>
                      {quote.options.map((opt) => {
                        const f = calculateQuotationOptionFinancials(opt, quote, company);
                        const selected = opt.id === activeOpt.id;
                        return (
                          <div
                            key={opt.id}
                            style={{
                              padding: '6px 8px',
                              borderRadius: 6,
                              border: selected ? `1.5px solid ${palette.primary}` : '1px solid #cbd5e1',
                              backgroundColor: selected ? '#f0f9ff' : '#ffffff',
                              fontSize: densityStyles.smallFont - 0.3,
                              lineHeight: 1.35,
                            }}
                          >
                            <div style={{ fontWeight: 700, color: palette.secondary }}>
                              {opt.carrierName} {selected ? '★' : ''}
                            </div>
                            <div style={{ color: '#64748b', fontFamily: "'Inter', 'Be Vietnam Pro', Arial, sans-serif", fontVariantNumeric: 'tabular-nums lining-nums' }}>
                              {opt.transitDays}d · {opt.freeTime}
                            </div>
                            <div style={{ fontWeight: 700, color: palette.primary, fontFamily: "'Inter', 'Be Vietnam Pro', Arial, sans-serif", fontVariantNumeric: 'tabular-nums lining-nums', marginTop: 2 }}>
                              ${f.netSellUsd.toLocaleString()} USD
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Terms, Validity & Notes */}
                {showTerms && (
                  <div
                    style={{
                      padding: '8px 11px',
                      borderRadius: 6,
                      backgroundColor: '#f8fafc',
                      border: '1px solid #e2e8f0',
                      fontSize: densityStyles.smallFont - 0.2,
                      lineHeight: 1.5,
                      color: '#334155',
                      marginBottom: densityStyles.sectionGap,
                    }}
                  >
                    <div
                      style={{
                        fontWeight: 700,
                        color: palette.secondary,
                        marginBottom: 3,
                        fontSize: densityStyles.smallFont,
                      }}
                    >
                      {label('Điều khoản & Ghi chú', 'Terms, Validity & Remarks')}
                    </div>
                    <div>
                      <strong>{label('Hiệu lực báo giá', 'Validity')}:</strong>{' '}
                      {quote.validityNote || `${label('Áp dụng đến hết ngày', 'Valid until')} ${quote.validUntil}.`}
                    </div>
                    {quote.paymentTerms && (
                      <div>
                        <strong>{label('Điều kiện thanh toán', 'Payment Terms')}:</strong> {quote.paymentTerms}
                      </div>
                    )}
                    {quote.notes && (
                      <div style={{ whiteSpace: 'pre-line', marginTop: 2 }}>{quote.notes}</div>
                    )}
                    <div style={{ color: '#64748b', fontSize: densityStyles.smallFont - 0.6, marginTop: 3 }}>
                      • {label('Giá trên chưa bao gồm thuế VAT (nếu áp dụng) và bảo hiểm hàng hóa.', 'Rates exclude VAT (if applicable) and cargo insurance.')}
                    </div>
                  </div>
                )}

                {/* Bottom Signature Row — pushed down safely above footer wave */}
                {showSignatures && (
                  <div
                    style={{
                      marginTop: 'auto',
                      paddingRight: activeTemplate.footerRightWaveMm > 0 ? `${Math.round(activeTemplate.footerRightWaveMm * MM_TO_PX * 0.45)}px` : 0,
                      display: 'grid',
                      gridTemplateColumns: '1fr 1fr',
                      gap: 24,
                      fontSize: densityStyles.smallFont,
                      textAlign: 'center',
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 700, color: palette.secondary }}>
                        {label('XÁC NHẬN CỦA KHÁCH HÀNG', 'CLIENT ACCEPTANCE')}
                      </div>
                      <div style={{ fontSize: densityStyles.smallFont - 0.8, color: '#64748b', marginTop: 1 }}>
                        {label('(Ký, ghi rõ họ tên & đóng dấu)', '(Signature, Name & Stamp)')}
                      </div>
                      <div style={{ height: effectiveDensity === 'compact' ? 32 : 46 }} />
                      <div style={{ borderTop: '1px dotted #94a3b8', paddingTop: 4, fontWeight: 600, color: '#334155' }}>
                        {quote.customerContactName || quote.customerName}
                      </div>
                    </div>

                    <div>
                      <div style={{ fontWeight: 700, color: palette.secondary }}>
                        {label('ĐẠI DIỆN SUNRISE VIỆT NAM', 'FOR VIETNAM SUNRISE')}
                      </div>
                      <div style={{ fontSize: densityStyles.smallFont - 0.8, color: '#64748b', marginTop: 1 }}>
                        {label('(Người lập báo giá)', '(Prepared by)')}
                      </div>
                      <div style={{ height: effectiveDensity === 'compact' ? 32 : 46 }} />
                      <div style={{ borderTop: '1px dotted #94a3b8', paddingTop: 4, fontWeight: 700, color: palette.secondary }}>
                        {quote.salesOwnerName}
                      </div>
                      {quote.salesOwnerEmail && (
                        <div style={{ fontSize: densityStyles.smallFont - 1, color: '#64748b' }}>
                          {quote.salesOwnerEmail}
                        </div>
                      )}
                    </div>
                  </div>
                )}
                </>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </ModalDialog>
  );
};
