import { authenticatedFetch } from '../../lib/apiClient';
import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  Check,
  Clock,
  FileSpreadsheet,
  FileText,
  FileUp,
  Image as ImageIcon,
  Loader2,
  MessageSquareText,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { useOs } from '../../store/OsContext';
import { normalizePortCode } from '../../domain/portNormalizer';
import type {
  ContainerType,
  CurrencyCode,
  FreightRate,
  SurchargeItem,
  TransportMode,
} from '../../domain/types';
import { PrimaryButton, SecondaryButton } from '../ui/GlassPrimitives';

export interface ParsedRateDraft {
  mode: TransportMode;
  carrierName: string;
  pol: string;
  pod: string;
  polRaw?: string;
  podRaw?: string;
  polLabel?: string;
  podLabel?: string;
  polMatched?: boolean;
  podMatched?: boolean;
  swappedApplied?: boolean;
  laneWarning?: string;
  containerType?: ContainerType;
  transitDays: number;
  frequency: string;
  currency: CurrencyCode;
  baseBuyRate: number;
  surcharges: SurchargeItem[];
  localCharges: SurchargeItem[];
  validFrom: string;
  validTo: string;
  freeTimeDemDet: string;
  notes?: string;
}

export interface ParsedRfqDraft {
  customerName: string;
  mode: TransportMode;
  pol: string;
  pod: string;
  polRaw?: string;
  podRaw?: string;
  polLabel?: string;
  podLabel?: string;
  polMatched?: boolean;
  podMatched?: boolean;
  swappedApplied?: boolean;
  laneWarning?: string;
  volumeSummary: string;
  targetPriceUsd: number;
  deadline: string;
  notes?: string;
}

interface RawChargeItem {
  code: string;
  name: string;
  basis: string;
  currency: string;
  buyAmount: number;
}

interface RawRateEntry {
  mode: string;
  carrierName: string;
  pol: string;
  pod: string;
  polRaw?: string;
  podRaw?: string;
  polLabel?: string;
  podLabel?: string;
  polMatched?: boolean;
  podMatched?: boolean;
  swappedApplied?: boolean;
  laneWarning?: string;
  containerType: string;
  transitDays: number;
  frequency: string;
  currency: string;
  baseBuyRate: number;
  surcharges: RawChargeItem[];
  localCharges: RawChargeItem[];
  validFrom: string;
  validTo: string;
  freeTimeDemDet: string;
  notes: string;
}

interface RawRfqEntry {
  customerName: string;
  mode: string;
  pol: string;
  pod: string;
  polRaw?: string;
  podRaw?: string;
  polLabel?: string;
  podLabel?: string;
  polMatched?: boolean;
  podMatched?: boolean;
  swappedApplied?: boolean;
  laneWarning?: string;
  volumeSummary: string;
  targetPriceUsd: number;
  deadline: string;
  notes: string;
}

interface ParsedApiResponse {
  ok: boolean;
  detectedType: 'RATE' | 'RFQ';
  summary: string;
  confidenceNote: string;
  rates?: RawRateEntry[];
  rfqs?: RawRfqEntry[];
  rate?: RawRateEntry | null;
  rfq?: RawRfqEntry | null;
  elapsedMs?: number;
  inputChars?: number;
  compactedChars?: number;
  error?: string;
}

interface QuoteFileApiResponse {
  ok: boolean;
  documentSummary?: string;
  sourceCustomer?: string;
  commodity?: string;
  quoteDate?: string;
  validUntil?: string;
  priceTypeDetected?: 'BUY_COST' | 'SELL_HISTORICAL' | 'UNKNOWN' | string;
  warningNote?: string;
  rates?: RawRateEntry[];
  elapsedMs?: number;
  error?: string;
}

interface AiPricingParserPanelProps {
  target?: 'AUTO' | 'RATE' | 'RFQ';
  defaultInputMode?: 'text' | 'file';
  onApplyRate?: (draft: ParsedRateDraft, saveImmediately: boolean) => void;
  onApplyRatesBatch?: (drafts: ParsedRateDraft[]) => void;
  onApplyRfq?: (draft: ParsedRfqDraft, saveImmediately: boolean) => void;
  compact?: boolean;
}

const MAX_MESSAGE_CHARS = 30000;
const VALID_MODES: TransportMode[] = ['OCEAN_FCL', 'OCEAN_LCL', 'TRUCKING', 'INLAND'];
const VALID_CURRENCIES: CurrencyCode[] = ['USD', 'VND', 'EUR', 'CNY', 'SGD', 'JPY'];
const VALID_CONTAINERS: ContainerType[] = ['20DC', '40DC', '40HC', '40RF', '45HC'];
const VALID_BASIS: SurchargeItem['basis'][] = ['PER_CONTAINER', 'PER_BL', 'PER_CBM', 'PER_KG', 'FLAT'];

function normMode(raw: string): TransportMode {
  const up = (raw || '').toUpperCase();
  if (up.includes('LCL')) return 'OCEAN_LCL';
  if (up.includes('TRUCK') || up.includes('INLAND') || up.includes('KEO') || up.includes('CONT')) return 'TRUCKING';
  if (VALID_MODES.includes(up as TransportMode)) return up as TransportMode;
  return 'OCEAN_FCL';
}

function normCurrency(raw: string): CurrencyCode {
  const up = (raw || '').toUpperCase();
  return VALID_CURRENCIES.includes(up as CurrencyCode) ? (up as CurrencyCode) : 'USD';
}

function normBasis(raw: string): SurchargeItem['basis'] {
  const up = (raw || '').toUpperCase();
  return VALID_BASIS.includes(up as SurchargeItem['basis']) ? (up as SurchargeItem['basis']) : 'PER_CONTAINER';
}

function normContainer(raw: string): ContainerType | undefined {
  const up = (raw || '').toUpperCase();
  return VALID_CONTAINERS.includes(up as ContainerType) ? (up as ContainerType) : undefined;
}

function sanitizeCharges(items: RawChargeItem[] | undefined): SurchargeItem[] {
  if (!Array.isArray(items)) return [];
  return items
    .filter((i) => i && (i.code || i.name))
    .map((i) => ({
      code: (i.code || 'SUR').toUpperCase().slice(0, 10),
      name: i.name || i.code || 'Charge',
      basis: normBasis(i.basis),
      currency: normCurrency(i.currency),
      buyAmount: Math.max(0, Number(i.buyAmount) || 0),
    }));
}

function swapLane<T extends {
  pol: string;
  pod: string;
  polRaw?: string;
  podRaw?: string;
  polLabel?: string;
  podLabel?: string;
  polMatched?: boolean;
  podMatched?: boolean;
  laneWarning?: string;
}>(entry: T): T {
  return {
    ...entry,
    pol: entry.pod,
    pod: entry.pol,
    polRaw: entry.podRaw,
    podRaw: entry.polRaw,
    polLabel: entry.podLabel,
    podLabel: entry.polLabel,
    polMatched: entry.podMatched,
    podMatched: entry.polMatched,
    laneWarning: '',
  };
}

export const AiPricingParserPanel: React.FC<AiPricingParserPanelProps> = ({
  target = 'AUTO',
  defaultInputMode = 'text',
  onApplyRate,
  onApplyRatesBatch,
  onApplyRfq,
  compact = false,
}) => {
  const { state, lang } = useOs();
  const showFileTab = target !== 'RFQ';
  const [inputMode, setInputMode] = useState<'text' | 'file'>(
    showFileTab ? defaultInputMode : 'text'
  );
  const [messageText, setMessageText] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [loading, setLoading] = useState(false);
  const [elapsedLiveMs, setElapsedLiveMs] = useState(0);
  const [error, setError] = useState('');

  const [result, setResult] = useState<{
    detectedType: 'RATE' | 'RFQ';
    summary: string;
    confidenceNote: string;
    elapsedMs: number;
    rates: ParsedRateDraft[];
    rfqs: ParsedRfqDraft[];
  } | null>(null);
  const [selectedMsgRateIndexes, setSelectedMsgRateIndexes] = useState<number[]>([]);
  const [selectedMsgRfqIndexes, setSelectedMsgRfqIndexes] = useState<number[]>([]);

  const [fileResult, setFileResult] = useState<{
    documentSummary: string;
    sourceCustomer: string;
    commodity: string;
    quoteDate: string;
    validUntil: string;
    priceTypeDetected: string;
    warningNote: string;
    elapsedMs: number;
    rates: ParsedRateDraft[];
  } | null>(null);
  const [selectedRateIndexes, setSelectedRateIndexes] = useState<number[]>([]);

  useEffect(() => {
    if (!loading) {
      setElapsedLiveMs(0);
      return;
    }
    const start = Date.now();
    const id = window.setInterval(() => {
      setElapsedLiveMs(Date.now() - start);
    }, 100);
    return () => window.clearInterval(id);
  }, [loading]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const sampleRateMsg =
    'Chào anh/chị, Maersk gửi giá spot Cát Lái (HCM) - Los Angeles: OFR 40HC $2,650/cont, PSS $200/cont, AMS $35/BL. Local: THC 4,600,000 VND/cont, DOC 1,050,000 VND/BL. Transit 19 ngày, FT 14 days combined. Valid đến 2027-01-31.';
  const sampleLongMultiLaneMsg = [
    'Dear team Sunrise, cập nhật giá tuần tới (valid 25/12/2026 - 31/01/2027, FT 14 days combined):',
    '1. COSCO — POL: Hải Phòng (HPH) via SGSIN:',
    '   - đi Bintulu (MY): 20DC $520 / 40HC $920 (TT 10 ngày)',
    '   - đi Port Klang (Malaysia): 20DC $410 / 40HC $780 (TT 8 ngày)',
    '2. Yang Ming — Xuất từ Cát Lái (HCM):',
    '   - to Hamburg (DE): 40HC $3,450 (TT 31 ngày)',
    '   - to Rotterdam (NL): 40HC $3,380 (TT 30 ngày)',
    '3. Hàng nhập (Import) về Hải Phòng từ Shanghai (CNSHA) — Wan Hai: 20DC $360 / 40HC $650 (TT 6 ngày)',
    'Local charges chung: THC 4,500,000 VND/cont, DOC 950,000 VND/BL, SEAL 250,000 VND/cont.',
  ].join('\n');
  const sampleRfqMsg =
    'Hi team Pricing, khách Saigon Woodcraft cần hỏi giá gấp 3x40HC đồ gỗ từ VNSGN đi DEHAM (Hamburg), target price khoảng $3,800/cont (tổng $11,400), deadline trả giá trước 2026-12-28.';

  const normalizeRawRate = (raw: RawRateEntry): ParsedRateDraft => {
    const today = new Date().toISOString().slice(0, 10);
    const nextMonth = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
    const mode = normMode(raw.mode);
    const polCheck = normalizePortCode(raw.pol || raw.polRaw || '');
    const podCheck = normalizePortCode(raw.pod || raw.podRaw || '');

    return {
      mode,
      carrierName: raw.carrierName || state.carriers[0]?.name || 'Maersk Line',
      pol: raw.pol ? raw.pol.toUpperCase() : polCheck.code,
      pod: raw.pod ? raw.pod.toUpperCase() : podCheck.code,
      polRaw: raw.polRaw || raw.pol || '',
      podRaw: raw.podRaw || raw.pod || '',
      polLabel: raw.polLabel || polCheck.label,
      podLabel: raw.podLabel || podCheck.label,
      polMatched: typeof raw.polMatched === 'boolean' ? raw.polMatched : polCheck.matched,
      podMatched: typeof raw.podMatched === 'boolean' ? raw.podMatched : podCheck.matched,
      swappedApplied: Boolean(raw.swappedApplied),
      laneWarning: raw.laneWarning || '',
      containerType: normContainer(raw.containerType) || (mode === 'OCEAN_FCL' ? '40HC' : undefined),
      transitDays: Math.max(1, Number(raw.transitDays) || 18),
      frequency: raw.frequency || 'Weekly',
      currency: normCurrency(raw.currency),
      baseBuyRate: Math.max(0, Number(raw.baseBuyRate) || 0),
      surcharges: sanitizeCharges(raw.surcharges),
      localCharges: sanitizeCharges(raw.localCharges),
      validFrom: raw.validFrom || today,
      validTo: raw.validTo || nextMonth,
      freeTimeDemDet: raw.freeTimeDemDet || '14 Days Combined',
      notes: raw.notes || '',
    };
  };

  const normalizeRawRfq = (raw: RawRfqEntry): ParsedRfqDraft => {
    const nextMonth = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
    const polCheck = normalizePortCode(raw.pol || raw.polRaw || '');
    const podCheck = normalizePortCode(raw.pod || raw.podRaw || '');

    return {
      customerName: raw.customerName || '',
      mode: normMode(raw.mode),
      pol: raw.pol ? raw.pol.toUpperCase() : polCheck.code,
      pod: raw.pod ? raw.pod.toUpperCase() : podCheck.code,
      polRaw: raw.polRaw || raw.pol || '',
      podRaw: raw.podRaw || raw.pod || '',
      polLabel: raw.polLabel || polCheck.label,
      podLabel: raw.podLabel || podCheck.label,
      polMatched: typeof raw.polMatched === 'boolean' ? raw.polMatched : polCheck.matched,
      podMatched: typeof raw.podMatched === 'boolean' ? raw.podMatched : podCheck.matched,
      swappedApplied: Boolean(raw.swappedApplied),
      laneWarning: raw.laneWarning || '',
      volumeSummary: raw.volumeSummary || '',
      targetPriceUsd: Math.max(0, Number(raw.targetPriceUsd) || 0),
      deadline: raw.deadline || nextMonth,
      notes: raw.notes || '',
    };
  };

  const acceptPickedFile = (file: File | null) => {
    if (!file) return;
    setError('');
    setFileResult(null);
    setSelectedRateIndexes([]);
    const lower = file.name.toLowerCase();
    const isSupported =
      file.type === 'application/pdf' ||
      file.type === 'image/png' ||
      file.type === 'image/jpeg' ||
      file.type === 'image/jpg' ||
      file.type === 'image/webp' ||
      file.type.startsWith('text/') ||
      lower.endsWith('.pdf') ||
      lower.endsWith('.png') ||
      lower.endsWith('.jpg') ||
      lower.endsWith('.jpeg') ||
      lower.endsWith('.webp') ||
      lower.endsWith('.csv') ||
      lower.endsWith('.txt');

    if (!isSupported) {
      setError(
        lang === 'vi'
          ? 'Định dạng chưa hỗ trợ. Vui lòng chọn PDF, PNG, JPG, WEBP, CSV hoặc TXT.'
          : 'Unsupported file type. Please choose PDF, PNG, JPG, WEBP, CSV, or TXT.'
      );
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      setError(
        lang === 'vi'
          ? 'File vượt quá giới hạn 10MB.'
          : 'File exceeds the 10MB limit.'
      );
      return;
    }

    setSelectedFile(file);
  };

  const readFilePayload = (file: File): Promise<{ mimeType: string; fileDataBase64?: string; textContent?: string }> => {
    return new Promise((resolve, reject) => {
      const lower = file.name.toLowerCase();
      const isText =
        file.type.startsWith('text/') || lower.endsWith('.csv') || lower.endsWith('.txt');
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('File read error'));
      if (isText) {
        reader.onload = () => {
          resolve({
            mimeType: file.type || 'text/plain',
            textContent: typeof reader.result === 'string' ? reader.result : '',
          });
        };
        reader.readAsText(file, 'utf-8');
      } else {
        reader.onload = () => {
          const dataUrl = typeof reader.result === 'string' ? reader.result : '';
          const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
          let mimeType = file.type;
          if (!mimeType) {
            if (lower.endsWith('.pdf')) mimeType = 'application/pdf';
            else if (lower.endsWith('.png')) mimeType = 'image/png';
            else if (lower.endsWith('.webp')) mimeType = 'image/webp';
            else mimeType = 'image/jpeg';
          }
          resolve({ mimeType, fileDataBase64: base64 });
        };
        reader.readAsDataURL(file);
      }
    });
  };

  const handleCancelRequest = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setLoading(false);
  };

  const handleAnalyzeFile = async () => {
    if (!selectedFile) {
      setError(
        lang === 'vi'
          ? 'Vui lòng chọn file báo giá cũ (PDF, Ảnh hoặc CSV/TXT).'
          : 'Please choose an old quotation file (PDF, Image, or CSV/TXT).'
      );
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError('');
    setFileResult(null);
    setSelectedRateIndexes([]);

    const clientStart = Date.now();
    try {
      const payload = await readFilePayload(selectedFile);
      const res = await authenticatedFetch('/api/ai/parse-quote-file', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          fileName: selectedFile.name,
          mimeType: payload.mimeType,
          fileDataBase64: payload.fileDataBase64,
          textContent: payload.textContent,
          lang,
          carriers: state.carriers.map((c) => c.name),
        }),
      });
      const data = (await res.json()) as QuoteFileApiResponse;
      if (!res.ok || !data.ok) {
        setError(
          data.error ||
            (lang === 'vi'
              ? 'Không thể phân tích file báo giá bằng AI.'
              : 'Failed to analyze quotation file with AI.')
        );
        return;
      }

      const extractedRates = Array.isArray(data.rates)
        ? data.rates.map((r) => normalizeRawRate(r))
        : [];

      setFileResult({
        documentSummary: data.documentSummary || '',
        sourceCustomer: data.sourceCustomer || '',
        commodity: data.commodity || '',
        quoteDate: data.quoteDate || '',
        validUntil: data.validUntil || '',
        priceTypeDetected: (data.priceTypeDetected || 'UNKNOWN').toUpperCase(),
        warningNote: data.warningNote || '',
        elapsedMs: data.elapsedMs || Date.now() - clientStart,
        rates: extractedRates,
      });
      setSelectedRateIndexes(extractedRates.map((_, idx) => idx));
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setError(
        lang === 'vi'
          ? 'Không thể kết nối tới máy chủ AI (/api/ai/parse-quote-file).'
          : 'Unable to reach AI file parser endpoint (/api/ai/parse-quote-file).'
      );
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setLoading(false);
    }
  };

  const handleAnalyzeText = async () => {
    const clean = messageText.trim();
    if (!clean) {
      setError(
        lang === 'vi'
          ? 'Vui lòng dán tin nhắn báo giá hãng tàu hoặc yêu cầu RFQ của khách.'
          : 'Please paste a carrier quote or customer RFQ message.'
      );
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError('');
    setResult(null);
    setSelectedMsgRateIndexes([]);
    setSelectedMsgRfqIndexes([]);

    const clientStart = Date.now();
    try {
      const res = await authenticatedFetch('/api/ai/parse-pricing-message', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          messageText: clean,
          target,
          lang,
          carriers: state.carriers.map((c) => c.name),
          customers: state.customers.map((c) => c.companyName),
        }),
      });
      const data = (await res.json()) as ParsedApiResponse;
      if (!res.ok || !data.ok) {
        setError(data.error || (lang === 'vi' ? 'Không thể phân tích tin nhắn bằng AI.' : 'Failed to parse message with AI.'));
        return;
      }

      const rawRates = Array.isArray(data.rates)
        ? data.rates
        : data.rate
        ? [data.rate]
        : [];
      const rawRfqs = Array.isArray(data.rfqs)
        ? data.rfqs
        : data.rfq
        ? [data.rfq]
        : [];

      const rates = rawRates.map((r) => normalizeRawRate(r));
      const rfqs = rawRfqs.map((r) => normalizeRawRfq(r));
      const detectedType =
        target !== 'AUTO'
          ? target
          : data.detectedType === 'RFQ' || (rates.length === 0 && rfqs.length > 0)
          ? 'RFQ'
          : 'RATE';

      setResult({
        detectedType,
        summary: data.summary || '',
        confidenceNote: data.confidenceNote || '',
        elapsedMs: data.elapsedMs || Date.now() - clientStart,
        rates,
        rfqs,
      });
      setSelectedMsgRateIndexes(rates.map((_, idx) => idx));
      setSelectedMsgRfqIndexes(rfqs.map((_, idx) => idx));
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setError(
        lang === 'vi'
          ? 'Không thể kết nối tới máy chủ AI (/api/ai/parse-pricing-message).'
          : 'Unable to reach AI parser endpoint (/api/ai/parse-pricing-message).'
      );
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setLoading(false);
    }
  };

  const toggleRateIndex = (idx: number) => {
    setSelectedRateIndexes((prev) =>
      prev.includes(idx) ? prev.filter((i) => i !== idx) : [...prev, idx].sort((a, b) => a - b)
    );
  };

  const toggleMsgRateIndex = (idx: number) => {
    setSelectedMsgRateIndexes((prev) =>
      prev.includes(idx) ? prev.filter((i) => i !== idx) : [...prev, idx].sort((a, b) => a - b)
    );
  };

  const toggleMsgRfqIndex = (idx: number) => {
    setSelectedMsgRfqIndexes((prev) =>
      prev.includes(idx) ? prev.filter((i) => i !== idx) : [...prev, idx].sort((a, b) => a - b)
    );
  };

  const handleSwapMsgRateLane = (idx: number) => {
    setResult((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        rates: prev.rates.map((item, i) => (i === idx ? swapLane(item) : item)),
      };
    });
  };

  const handleSwapMsgRfqLane = (idx: number) => {
    setResult((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        rfqs: prev.rfqs.map((item, i) => (i === idx ? swapLane(item) : item)),
      };
    });
  };

  const handleSwapFileRateLane = (idx: number) => {
    setFileResult((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        rates: prev.rates.map((item, i) => (i === idx ? swapLane(item) : item)),
      };
    });
  };

  const handleSaveBatch = () => {
    if (!fileResult || selectedRateIndexes.length === 0) return;
    const chosen = selectedRateIndexes
      .map((i) => fileResult.rates[i])
      .filter((r): r is ParsedRateDraft => Boolean(r));
    if (chosen.length === 0) return;

    if (onApplyRatesBatch) {
      onApplyRatesBatch(chosen);
    } else if (onApplyRate) {
      chosen.forEach((d) => onApplyRate(d, true));
    }
    setFileResult(null);
    setSelectedFile(null);
    setSelectedRateIndexes([]);
  };

  const handleSaveMsgRatesBatch = () => {
    if (!result || selectedMsgRateIndexes.length === 0) return;
    const chosen = selectedMsgRateIndexes
      .map((i) => result.rates[i])
      .filter((r): r is ParsedRateDraft => Boolean(r));
    if (chosen.length === 0) return;

    if (onApplyRatesBatch) {
      onApplyRatesBatch(chosen);
    } else if (onApplyRate) {
      chosen.forEach((d) => onApplyRate(d, true));
    }
    setResult(null);
    setSelectedMsgRateIndexes([]);
    setMessageText('');
  };

  const handleSaveMsgRfqsBatch = () => {
    if (!result || !onApplyRfq || selectedMsgRfqIndexes.length === 0) return;
    const chosen = selectedMsgRfqIndexes
      .map((i) => result.rfqs[i])
      .filter((r): r is ParsedRfqDraft => Boolean(r));
    if (chosen.length === 0) return;

    chosen.forEach((rfq) => onApplyRfq(rfq, true));
    setResult(null);
    setSelectedMsgRfqIndexes([]);
    setMessageText('');
  };

  const fileBadgeIcon = () => {
    if (!selectedFile) return <FileUp className="w-5 h-5 text-blue-600 dark:text-blue-400" />;
    const lower = selectedFile.name.toLowerCase();
    if (lower.endsWith('.pdf')) return <FileText className="w-5 h-5 text-rose-600 dark:text-rose-400" />;
    if (lower.endsWith('.csv') || lower.endsWith('.txt')) {
      return <FileSpreadsheet className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />;
    }
    return <ImageIcon className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />;
  };

  const renderLaneDisplay = (
    item: {
      pol: string;
      pod: string;
      polLabel?: string;
      podLabel?: string;
      polMatched?: boolean;
      podMatched?: boolean;
      laneWarning?: string;
      swappedApplied?: boolean;
    },
    onSwap: () => void,
    emphasize = false
  ) => {
    const hasWarn = Boolean(item.laneWarning) || item.pol === item.pod || item.polMatched === false || item.podMatched === false;
    return (
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={`inline-flex items-center gap-1 font-mono tabular-nums ${
              emphasize ? 'font-bold text-slate-900 dark:text-white' : 'font-semibold text-blue-700 dark:text-blue-400'
            }`}
            title={item.polLabel ? `POL: ${item.polLabel}` : 'POL'}
          >
            <span className="text-[9.5px] font-sans font-semibold text-slate-400 uppercase">POL</span>
            <span className={item.polMatched === false ? 'text-amber-600 dark:text-amber-400' : ''}>{item.pol || '—'}</span>
          </span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onSwap();
            }}
            className="inline-flex items-center justify-center p-0.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-500 hover:text-blue-600 hover:border-blue-400 transition cursor-pointer"
            title={lang === 'vi' ? 'Đảo chiều POL ↔ POD' : 'Swap POL ↔ POD'}
          >
            <ArrowLeftRight className="w-3 h-3" />
          </button>
          <span
            className={`inline-flex items-center gap-1 font-mono tabular-nums ${
              emphasize ? 'font-bold text-slate-900 dark:text-white' : 'font-semibold text-blue-700 dark:text-blue-400'
            }`}
            title={item.podLabel ? `POD: ${item.podLabel}` : 'POD'}
          >
            <span className="text-[9.5px] font-sans font-semibold text-slate-400 uppercase">POD</span>
            <span className={item.podMatched === false ? 'text-amber-600 dark:text-amber-400' : ''}>{item.pod || '—'}</span>
          </span>
        </div>
        {(item.polLabel || item.podLabel) && (
          <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate max-w-[300px]">
            {item.polLabel || item.pol} → {item.podLabel || item.pod}
          </p>
        )}
        {hasWarn && item.laneWarning && (
          <p className="text-[10px] text-amber-700 dark:text-amber-400 flex items-center gap-1">
            <AlertTriangle className="w-3 h-3 shrink-0" />
            <span>{item.laneWarning}</span>
          </p>
        )}
      </div>
    );
  };

  const isLongInput = messageText.length > 600;
  const isOverLimit = messageText.length > MAX_MESSAGE_CHARS;

  return (
    <div className={`space-y-3 text-xs ${compact ? '' : 'p-4 rounded-2xl bg-gradient-to-br from-blue-50/75 via-white/80 to-indigo-50/60 dark:from-blue-950/30 dark:via-slate-900/70 dark:to-indigo-950/25 border border-blue-200/70 dark:border-blue-900/50'}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
          <div>
            <p className="font-bold text-slate-900 dark:text-white">
              {target === 'RATE'
                ? lang === 'vi' ? 'AI nhập giá Cost từ tin nhắn / file báo giá cũ' : 'AI Parse Carrier Cost / Old Quote File'
                : target === 'RFQ'
                ? lang === 'vi' ? 'AI phân tích tin nhắn yêu cầu RFQ' : 'AI Parse Customer RFQ Message'
                : lang === 'vi' ? 'AI phân tích file báo giá cũ & tin nhắn' : 'AI Quote File & Message Parser'}
            </p>
            {!compact && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {lang === 'vi'
                  ? 'Hỗ trợ tin nhắn dài nhiều POL/POD, tự tách từng hãng & container, lọc cảng trung chuyển và chuẩn hóa UN/LOCODE.'
                  : 'Handles long multi-POL/POD messages, splits carriers & containers, ignores transshipment ports, and normalizes UN/LOCODEs.'}
              </p>
            )}
          </div>
        </div>

        {showFileTab && (
          <div className="inline-flex p-0.5 rounded-xl bg-slate-200/80 dark:bg-slate-800/90 border border-slate-300/60 dark:border-slate-700/80">
            <button
              type="button"
              onClick={() => {
                setInputMode('text');
                setError('');
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                inputMode === 'text'
                  ? 'bg-white dark:bg-slate-950 text-blue-700 dark:text-blue-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <MessageSquareText className="w-3.5 h-3.5" />
              {lang === 'vi' ? 'Dán tin nhắn' : 'Paste Message'}
            </button>
            <button
              type="button"
              onClick={() => {
                setInputMode('file');
                setError('');
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                inputMode === 'file'
                  ? 'bg-white dark:bg-slate-950 text-blue-700 dark:text-blue-400 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <FileUp className="w-3.5 h-3.5" />
              {lang === 'vi' ? 'Tải file báo giá cũ' : 'Upload Quote File'}
            </button>
          </div>
        )}
      </div>

      {inputMode === 'text' ? (
        <>
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            {target !== 'RFQ' && (
              <>
                <button
                  type="button"
                  onClick={() => setMessageText(sampleRateMsg)}
                  className="px-2 py-1 rounded-lg bg-white/80 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10.5px] text-slate-600 dark:text-slate-300 hover:border-blue-400 hover:text-blue-600 cursor-pointer"
                >
                  {lang === 'vi' ? 'Mẫu 1 tuyến' : 'Single Lane Sample'}
                </button>
                <button
                  type="button"
                  onClick={() => setMessageText(sampleLongMultiLaneMsg)}
                  className="px-2 py-1 rounded-lg bg-white/80 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10.5px] text-slate-600 dark:text-slate-300 hover:border-blue-400 hover:text-blue-600 cursor-pointer"
                >
                  {lang === 'vi' ? 'Mẫu tin dài nhiều POL/POD' : 'Long Multi-Lane Sample'}
                </button>
              </>
            )}
            {target !== 'RATE' && (
              <button
                type="button"
                onClick={() => setMessageText(sampleRfqMsg)}
                className="px-2 py-1 rounded-lg bg-white/80 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10.5px] text-slate-600 dark:text-slate-300 hover:border-blue-400 hover:text-blue-600 cursor-pointer"
              >
                {lang === 'vi' ? 'Mẫu tin RFQ' : 'Sample RFQ'}
              </button>
            )}
          </div>

          <textarea
            rows={compact ? 5 : 4}
            value={messageText}
            onChange={(e) => setMessageText(e.target.value)}
            placeholder={
              target === 'RFQ'
                ? lang === 'vi'
                  ? 'VD: Khách cần báo giá nhiều tuyến: 2x40HC HCM → Rotterdam, 3x20DC Hải Phòng → Tokyo, target...'
                  : 'e.g. Customer asks quote for multiple lanes: 2x40HC VNSGN -> NLRTM, 3x20DC VNHPH -> JPTYO...'
                : lang === 'vi'
                ? 'Dán tin nhắn Zalo/WhatsApp/Email (hỗ trợ tối đa 30.000 ký tự, nhiều hãng, nhiều POL/POD, hàng xuất & hàng nhập)...'
                : 'Paste Zalo/WhatsApp/Email rate sheet (up to 30,000 chars, multiple carriers, multi-POL/POD, export & import)...'
            }
            className="w-full p-3 rounded-xl bg-white dark:bg-slate-950/80 border border-slate-200 dark:border-slate-700 text-xs leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-500"
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-slate-500">
              <span className={`tabular-nums ${isOverLimit ? 'text-rose-600 font-semibold' : ''}`}>
                {messageText.length.toLocaleString('en-US')} / {MAX_MESSAGE_CHARS.toLocaleString('en-US')}
              </span>
              {isLongInput && !isOverLimit && (
                <span className="text-blue-600 dark:text-blue-400 font-medium">
                  {lang === 'vi'
                    ? 'Tin dài — AI sẽ tách từng tuyến POL → POD'
                    : 'Long message — AI will expand every POL → POD lane'}
                </span>
              )}
              {!isLongInput && (
                <span>
                  {lang === 'vi'
                    ? 'Kiểm tra POL/POD trước khi lưu.'
                    : 'Verify POL/POD before saving.'}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {loading && (
                <SecondaryButton size="sm" type="button" onClick={handleCancelRequest}>
                  <X className="w-3.5 h-3.5" />
                  {lang === 'vi' ? 'Hủy' : 'Cancel'}
                </SecondaryButton>
              )}
              <PrimaryButton
                size="sm"
                type="button"
                onClick={handleAnalyzeText}
                disabled={loading || !messageText.trim() || isOverLimit}
              >
                {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5" />}
                {loading
                  ? `${lang === 'vi' ? 'Đang phân tích' : 'Analyzing'} ${(elapsedLiveMs / 1000).toFixed(1)}s`
                  : lang === 'vi' ? 'Phân tích bằng AI' : 'Analyze with AI'}
              </PrimaryButton>
            </div>
          </div>
        </>
      ) : (
        <div className="space-y-3">
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.png,.jpg,.jpeg,.webp,.csv,.txt"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0] || null;
              acceptPickedFile(f);
              e.target.value = '';
            }}
          />

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              const f = e.dataTransfer.files?.[0] || null;
              acceptPickedFile(f);
            }}
            onClick={() => fileInputRef.current?.click()}
            className={`flex flex-col sm:flex-row items-center justify-between gap-3 p-4 rounded-xl border-2 border-dashed transition cursor-pointer ${
              isDragging
                ? 'border-blue-500 bg-blue-50/90 dark:bg-blue-950/50'
                : selectedFile
                ? 'border-emerald-400/80 bg-emerald-50/40 dark:bg-emerald-950/20'
                : 'border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-950/70 hover:border-blue-400'
            }`}
          >
            <div className="flex items-center gap-3 text-left">
              <div className="w-10 h-10 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-center shrink-0">
                {fileBadgeIcon()}
              </div>
              <div>
                {selectedFile ? (
                  <>
                    <p className="font-semibold text-slate-900 dark:text-white break-all">
                      {selectedFile.name}
                    </p>
                    <p className="text-[11px] text-slate-500 tabular-nums">
                      {(selectedFile.size / 1024).toFixed(1)} KB · {lang === 'vi' ? 'Nhấn để đổi file khác' : 'Click to replace file'}
                    </p>
                  </>
                ) : (
                  <>
                    <p className="font-semibold text-slate-900 dark:text-white">
                      {lang === 'vi'
                        ? 'Kéo thả hoặc nhấn chọn file báo giá cũ'
                        : 'Drag & drop or click to upload old quote file'}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {lang === 'vi'
                        ? 'Hỗ trợ PDF, PNG, JPG, WEBP, CSV, TXT (tối đa 10MB). AI sẽ tách từng hãng tàu, local charge & chuẩn hóa POL/POD.'
                        : 'Supports PDF, PNG, JPG, WEBP, CSV, TXT (max 10MB). AI splits carrier rows, local charges & normalizes POL/POD.'}
                    </p>
                  </>
                )}
              </div>
            </div>

            {selectedFile && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setSelectedFile(null);
                  setFileResult(null);
                  setSelectedRateIndexes([]);
                  setError('');
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer shrink-0"
                title={lang === 'vi' ? 'Gỡ file' : 'Remove file'}
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-slate-500">
              {lang === 'vi'
                ? 'AI tự động cảnh báo nếu file là báo giá cũ đã gửi khách (giá bán) để Pricing đối chiếu giá cost.'
                : 'AI warns if the uploaded file is a historical customer quote (sell price) for Pricing review.'}
            </span>
            <div className="flex items-center gap-1.5">
              {loading && (
                <SecondaryButton size="sm" type="button" onClick={handleCancelRequest}>
                  <X className="w-3.5 h-3.5" />
                  {lang === 'vi' ? 'Hủy' : 'Cancel'}
                </SecondaryButton>
              )}
              <PrimaryButton size="sm" type="button" onClick={handleAnalyzeFile} disabled={loading || !selectedFile}>
                {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5" />}
                {loading
                  ? `${lang === 'vi' ? 'Đang đọc file' : 'Reading File'} ${(elapsedLiveMs / 1000).toFixed(1)}s`
                  : lang === 'vi' ? 'Bóc tách file vào Kho giá' : 'Extract Rates from File'}
              </PrimaryButton>
            </div>
          </div>
        </div>
      )}

      {error && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {inputMode === 'file' && fileResult && (
        <div className="p-3.5 rounded-xl bg-white/95 dark:bg-slate-950/90 border border-blue-300/70 dark:border-blue-800/70 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2 pb-2 border-b border-slate-200/70 dark:border-slate-800">
            <div>
              <p className="font-bold text-slate-900 dark:text-white flex flex-wrap items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-emerald-600" />
                <span>
                  {lang === 'vi'
                    ? `AI đã bóc tách ${fileResult.rates.length} dòng giá từ file`
                    : `Extracted ${fileResult.rates.length} rate option(s) from file`}
                </span>
                <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-slate-500 tabular-nums">
                  <Clock className="w-3 h-3" />
                  {(fileResult.elapsedMs / 1000).toFixed(1)}s
                </span>
              </p>
              {fileResult.documentSummary && (
                <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                  {fileResult.documentSummary}
                </p>
              )}
              <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-1 text-[10.5px] text-slate-500 tabular-nums">
                {fileResult.sourceCustomer && <span>{lang === 'vi' ? 'Khách cũ' : 'Customer'}: <strong className="text-slate-700 dark:text-slate-200">{fileResult.sourceCustomer}</strong></span>}
                {fileResult.commodity && <span>{lang === 'vi' ? 'Hàng hóa' : 'Commodity'}: <strong className="text-slate-700 dark:text-slate-200">{fileResult.commodity}</strong></span>}
                {fileResult.quoteDate && <span>{lang === 'vi' ? 'Ngày báo' : 'Date'}: <strong className="text-slate-700 dark:text-slate-200">{fileResult.quoteDate}</strong></span>}
                {fileResult.validUntil && <span>{lang === 'vi' ? 'Hiệu lực' : 'Valid To'}: <strong className="text-slate-700 dark:text-slate-200">{fileResult.validUntil}</strong></span>}
              </div>
            </div>

            {fileResult.rates.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  setSelectedRateIndexes(
                    selectedRateIndexes.length === fileResult.rates.length
                      ? []
                      : fileResult.rates.map((_, i) => i)
                  )
                }
                className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
              >
                {selectedRateIndexes.length === fileResult.rates.length
                  ? lang === 'vi' ? 'Bỏ chọn tất cả' : 'Clear all'
                  : lang === 'vi' ? 'Chọn tất cả' : 'Select all'}
              </button>
            )}
          </div>

          {(fileResult.priceTypeDetected === 'SELL_HISTORICAL' || fileResult.warningNote) && (
            <div className="p-2.5 rounded-xl bg-amber-500/12 border border-amber-500/35 text-amber-800 dark:text-amber-300 flex items-start gap-2 text-[11px]">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <div>
                {fileResult.priceTypeDetected === 'SELL_HISTORICAL' && (
                  <p className="font-bold">
                    {lang === 'vi'
                      ? 'Phát hiện báo giá cũ gửi khách (SELL_HISTORICAL)'
                      : 'Detected historical customer quotation (SELL_HISTORICAL)'}
                  </p>
                )}
                <p>
                  {fileResult.warningNote ||
                    (lang === 'vi'
                      ? 'Đây là giá đã chào khách trước đây. Vui lòng rà soát và điều chỉnh về giá Cost hãng tàu thực tế trước khi lưu vào Kho giá.'
                      : 'These appear to be historical customer sell rates. Please verify actual carrier cost before saving.')}
                </p>
              </div>
            </div>
          )}

          {fileResult.rates.length === 0 ? (
            <p className="text-[11px] text-slate-500 py-2">
              {lang === 'vi'
                ? 'Không tìm thấy dòng biểu giá rõ ràng trong file này.'
                : 'No structured rate rows were detected in this file.'}
            </p>
          ) : (
            <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
              {fileResult.rates.map((r, idx) => {
                const checked = selectedRateIndexes.includes(idx);
                return (
                  <div
                    key={`${r.carrierName}-${r.pol}-${r.pod}-${idx}`}
                    className={`p-2.5 rounded-xl border transition ${
                      checked
                        ? 'border-blue-400/80 bg-blue-50/45 dark:bg-blue-950/25'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <label className="flex items-start gap-2.5 cursor-pointer flex-1 min-w-[200px]">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleRateIndex(idx)}
                          className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                        />
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="font-bold text-slate-900 dark:text-white">{r.carrierName}</span>
                            <span className="text-[10.5px] text-slate-500">
                              {r.mode}{r.containerType ? ` · ${r.containerType}` : ''}
                            </span>
                          </div>
                          {renderLaneDisplay(r, () => handleSwapFileRateLane(idx))}
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10.5px] text-slate-500 tabular-nums">
                            <span>TT: {r.transitDays}d</span>
                            <span>{lang === 'vi' ? 'Hiệu lực' : 'Valid'}: {r.validTo}</span>
                            {r.surcharges.length > 0 && <span>{r.surcharges.length} {lang === 'vi' ? 'phụ phí' : 'surcharges'}</span>}
                            {r.localCharges.length > 0 && <span>{r.localCharges.length} local charge</span>}
                          </div>
                          {r.notes && (
                            <p className="text-[10.5px] text-slate-500 italic line-clamp-1">{r.notes}</p>
                          )}
                        </div>
                      </label>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-bold text-sm text-blue-700 dark:text-blue-400 tabular-nums">
                          {r.baseBuyRate.toLocaleString()} {r.currency}
                        </span>
                        {onApplyRate && (
                          <SecondaryButton
                            size="sm"
                            type="button"
                            onClick={() => onApplyRate(r, false)}
                          >
                            <ArrowRight className="w-3 h-3" />
                            {lang === 'vi' ? 'Sửa' : 'Edit'}
                          </SecondaryButton>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {fileResult.rates.length > 0 && (onApplyRatesBatch || onApplyRate) && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-800">
              <span className="text-[11px] text-slate-500 tabular-nums">
                {lang === 'vi'
                  ? `Đã chọn ${selectedRateIndexes.length}/${fileResult.rates.length} dòng giá.`
                  : `Selected ${selectedRateIndexes.length}/${fileResult.rates.length} rate rows.`}
              </span>
              <PrimaryButton
                size="sm"
                type="button"
                disabled={selectedRateIndexes.length === 0}
                onClick={handleSaveBatch}
              >
                <Check className="w-3.5 h-3.5" />
                {lang === 'vi'
                  ? `Lưu ${selectedRateIndexes.length} biểu giá vào Kho giá`
                  : `Save ${selectedRateIndexes.length} Rates to Bank`}
              </PrimaryButton>
            </div>
          )}
        </div>
      )}

      {inputMode === 'text' && result && (
        <div className="p-3.5 rounded-xl bg-white/95 dark:bg-slate-950/90 border border-blue-300/70 dark:border-blue-800/70 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2 pb-2 border-b border-slate-200/70 dark:border-slate-800">
            <div>
              <p className="font-bold text-slate-900 dark:text-white flex flex-wrap items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-emerald-600" />
                <span>
                  {result.detectedType === 'RATE'
                    ? result.rates.length > 1
                      ? lang === 'vi'
                        ? `Đã bóc tách ${result.rates.length} tuyến giá Cost`
                        : `Extracted ${result.rates.length} Carrier Cost Lanes`
                      : lang === 'vi'
                      ? 'Đã bóc tách Biểu giá Cost'
                      : 'Extracted Carrier Cost Rate'
                    : result.rfqs.length > 1
                    ? lang === 'vi'
                      ? `Đã bóc tách ${result.rfqs.length} tuyến RFQ`
                      : `Extracted ${result.rfqs.length} RFQ Lanes`
                    : lang === 'vi'
                    ? 'Đã bóc tách Yêu cầu RFQ'
                    : 'Extracted Customer RFQ'}
                </span>
                <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-slate-500 tabular-nums">
                  <Clock className="w-3 h-3" />
                  {(result.elapsedMs / 1000).toFixed(1)}s
                </span>
              </p>
              {result.summary && <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">{result.summary}</p>}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {result.confidenceNote && (
                <span className="text-[10.5px] tabular-nums text-amber-700 dark:text-amber-400">
                  {result.confidenceNote}
                </span>
              )}
              {result.detectedType === 'RATE' && result.rates.length > 1 && (
                <button
                  type="button"
                  onClick={() =>
                    setSelectedMsgRateIndexes(
                      selectedMsgRateIndexes.length === result.rates.length
                        ? []
                        : result.rates.map((_, i) => i)
                    )
                  }
                  className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  {selectedMsgRateIndexes.length === result.rates.length
                    ? lang === 'vi' ? 'Bỏ chọn' : 'Clear all'
                    : lang === 'vi' ? 'Chọn tất cả' : 'Select all'}
                </button>
              )}
              {result.detectedType === 'RFQ' && result.rfqs.length > 1 && (
                <button
                  type="button"
                  onClick={() =>
                    setSelectedMsgRfqIndexes(
                      selectedMsgRfqIndexes.length === result.rfqs.length
                        ? []
                        : result.rfqs.map((_, i) => i)
                    )
                  }
                  className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  {selectedMsgRfqIndexes.length === result.rfqs.length
                    ? lang === 'vi' ? 'Bỏ chọn' : 'Clear all'
                    : lang === 'vi' ? 'Chọn tất cả' : 'Select all'}
                </button>
              )}
            </div>
          </div>

          {result.detectedType === 'RATE' ? (
            result.rates.length === 0 ? (
              <p className="text-[11px] text-slate-500 py-2">
                {lang === 'vi'
                  ? 'Không tìm thấy dòng biểu giá rõ ràng trong tin nhắn này.'
                  : 'No structured rate rows were detected in this message.'}
              </p>
            ) : result.rates.length === 1 ? (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                  <div>
                    <p className="text-[10.5px] text-slate-500 mb-0.5">{lang === 'vi' ? 'Tuyến & Phương thức' : 'Lane & Mode'}</p>
                    {renderLaneDisplay(result.rates[0], () => handleSwapMsgRateLane(0), true)}
                    <p className="text-[10.5px] text-slate-500 mt-0.5">
                      {result.rates[0].mode}{result.rates[0].containerType ? ` · ${result.rates[0].containerType}` : ''}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10.5px] text-slate-500">{lang === 'vi' ? 'Hãng vận tải' : 'Carrier'}</p>
                    <p className="font-semibold text-slate-900 dark:text-white">{result.rates[0].carrierName}</p>
                    <p className="text-[10px] text-slate-500 tabular-nums">{result.rates[0].transitDays}d · {result.rates[0].freeTimeDemDet}</p>
                  </div>
                  <div>
                    <p className="text-[10.5px] text-slate-500">{lang === 'vi' ? 'Giá Cost gốc' : 'Base Cost'}</p>
                    <p className="font-bold text-blue-700 dark:text-blue-400 text-sm tabular-nums">
                      {result.rates[0].baseBuyRate.toLocaleString()} {result.rates[0].currency}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10.5px] text-slate-500">{lang === 'vi' ? 'Hiệu lực đến' : 'Valid To'}</p>
                    <p className="font-semibold text-slate-900 dark:text-white tabular-nums">{result.rates[0].validTo}</p>
                  </div>
                </div>

                {(result.rates[0].surcharges.length > 0 || result.rates[0].localCharges.length > 0) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 text-[11px]">
                    {result.rates[0].surcharges.length > 0 && (
                      <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800">
                        <p className="font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          {lang === 'vi' ? 'Phụ phí (Cost)' : 'Surcharges (Cost)'}
                        </p>
                        <div className="space-y-0.5 tabular-nums">
                          {result.rates[0].surcharges.map((s, i) => (
                            <div key={`${s.code}-${i}`} className="flex justify-between gap-2">
                              <span>{s.code} · {s.name}</span>
                              <span className="font-semibold">{s.buyAmount.toLocaleString()} {s.currency}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                    {result.rates[0].localCharges.length > 0 && (
                      <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800">
                        <p className="font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          {lang === 'vi' ? 'Local Charge (Cost)' : 'Local Charges (Cost)'}
                        </p>
                        <div className="space-y-0.5 tabular-nums">
                          {result.rates[0].localCharges.map((l, i) => (
                            <div key={`${l.code}-${i}`} className="flex justify-between gap-2">
                              <span>{l.code} · {l.name}</span>
                              <span className="font-semibold">{l.buyAmount.toLocaleString()} {l.currency}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {onApplyRate && (
                  <div className="flex flex-wrap justify-end gap-2 pt-1">
                    <SecondaryButton size="sm" type="button" onClick={() => onApplyRate(result.rates[0], false)}>
                      <ArrowRight className="w-3.5 h-3.5" />
                      {lang === 'vi' ? 'Đổ sang form nhập tay để sửa' : 'Send to Manual Form'}
                    </SecondaryButton>
                    <PrimaryButton
                      size="sm"
                      type="button"
                      onClick={() => {
                        onApplyRate(result.rates[0], true);
                        setResult(null);
                        setMessageText('');
                      }}
                    >
                      <Check className="w-3.5 h-3.5" />
                      {lang === 'vi' ? 'Lưu ngay vào Kho giá' : 'Save to Rate DB'}
                    </PrimaryButton>
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                  {result.rates.map((r, idx) => {
                    const checked = selectedMsgRateIndexes.includes(idx);
                    return (
                      <div
                        key={`${r.carrierName}-${r.pol}-${r.pod}-${r.containerType || ''}-${idx}`}
                        className={`p-2.5 rounded-xl border transition ${
                          checked
                            ? 'border-blue-400/80 bg-blue-50/45 dark:bg-blue-950/25'
                            : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40'
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <label className="flex items-start gap-2.5 cursor-pointer flex-1 min-w-[200px]">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleMsgRateIndex(idx)}
                              className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                            />
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                <span className="font-bold text-slate-900 dark:text-white">{r.carrierName}</span>
                                <span className="text-[10.5px] text-slate-500">
                                  {r.mode}{r.containerType ? ` · ${r.containerType}` : ''}
                                </span>
                              </div>
                              {renderLaneDisplay(r, () => handleSwapMsgRateLane(idx))}
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10.5px] text-slate-500 tabular-nums">
                                <span>TT: {r.transitDays}d</span>
                                <span>{lang === 'vi' ? 'Hiệu lực' : 'Valid'}: {r.validTo}</span>
                                {r.surcharges.length > 0 && <span>{r.surcharges.length} {lang === 'vi' ? 'phụ phí' : 'surcharges'}</span>}
                                {r.localCharges.length > 0 && <span>{r.localCharges.length} local charge</span>}
                              </div>
                            </div>
                          </label>

                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-bold text-sm text-blue-700 dark:text-blue-400 tabular-nums">
                              {r.baseBuyRate.toLocaleString()} {r.currency}
                            </span>
                            {onApplyRate && (
                              <SecondaryButton
                                size="sm"
                                type="button"
                                onClick={() => onApplyRate(r, false)}
                              >
                                <ArrowRight className="w-3 h-3" />
                                {lang === 'vi' ? 'Sửa' : 'Edit'}
                              </SecondaryButton>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {(onApplyRatesBatch || onApplyRate) && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-800">
                    <span className="text-[11px] text-slate-500 tabular-nums">
                      {lang === 'vi'
                        ? `Đã chọn ${selectedMsgRateIndexes.length}/${result.rates.length} tuyến giá.`
                        : `Selected ${selectedMsgRateIndexes.length}/${result.rates.length} rate lanes.`}
                    </span>
                    <PrimaryButton
                      size="sm"
                      type="button"
                      disabled={selectedMsgRateIndexes.length === 0}
                      onClick={handleSaveMsgRatesBatch}
                    >
                      <Check className="w-3.5 h-3.5" />
                      {lang === 'vi'
                        ? `Lưu ${selectedMsgRateIndexes.length} tuyến vào Kho giá`
                        : `Save ${selectedMsgRateIndexes.length} Lanes to Rate DB`}
                    </PrimaryButton>
                  </div>
                )}
              </>
            )
          ) : result.rfqs.length === 0 ? (
            <p className="text-[11px] text-slate-500 py-2">
              {lang === 'vi'
                ? 'Không tìm thấy yêu cầu RFQ rõ ràng trong tin nhắn.'
                : 'No structured RFQ request was detected in this message.'}
            </p>
          ) : result.rfqs.length === 1 ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                <div>
                  <p className="text-[10.5px] text-slate-500">{lang === 'vi' ? 'Khách hàng' : 'Customer'}</p>
                  <p className="font-bold text-slate-900 dark:text-white">{result.rfqs[0].customerName || '-'}</p>
                </div>
                <div>
                  <p className="text-[10.5px] text-slate-500 mb-0.5">{lang === 'vi' ? 'Tuyến' : 'Lane'}</p>
                  {renderLaneDisplay(result.rfqs[0], () => handleSwapMsgRfqLane(0), true)}
                  <p className="text-[10px] text-slate-500 mt-0.5">{result.rfqs[0].mode}</p>
                </div>
                <div>
                  <p className="text-[10.5px] text-slate-500">{lang === 'vi' ? 'Sản lượng' : 'Volume'}</p>
                  <p className="font-semibold text-slate-800 dark:text-slate-200">{result.rfqs[0].volumeSummary || '-'}</p>
                </div>
                <div>
                  <p className="text-[10.5px] text-slate-500">Target / Deadline</p>
                  <p className="font-semibold text-blue-700 dark:text-blue-400 tabular-nums">
                    ${result.rfqs[0].targetPriceUsd.toLocaleString()} · {result.rfqs[0].deadline}
                  </p>
                </div>
              </div>

              {onApplyRfq && (
                <div className="flex flex-wrap justify-end gap-2 pt-1">
                  <SecondaryButton size="sm" type="button" onClick={() => onApplyRfq(result.rfqs[0], false)}>
                    <ArrowRight className="w-3.5 h-3.5" />
                    {lang === 'vi' ? 'Đổ sang form RFQ để kiểm tra' : 'Send to RFQ Form'}
                  </SecondaryButton>
                  <PrimaryButton
                    size="sm"
                    type="button"
                    onClick={() => {
                      onApplyRfq(result.rfqs[0], true);
                      setResult(null);
                      setMessageText('');
                    }}
                  >
                    <Check className="w-3.5 h-3.5" />
                    {lang === 'vi' ? 'Tạo RFQ ngay' : 'Create RFQ Now'}
                  </PrimaryButton>
                </div>
              )}
            </>
          ) : (
            <>
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {result.rfqs.map((rfq, idx) => {
                  const checked = selectedMsgRfqIndexes.includes(idx);
                  return (
                    <div
                      key={`${rfq.customerName}-${rfq.pol}-${rfq.pod}-${idx}`}
                      className={`p-2.5 rounded-xl border transition ${
                        checked
                          ? 'border-blue-400/80 bg-blue-50/45 dark:bg-blue-950/25'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <label className="flex items-start gap-2.5 cursor-pointer flex-1 min-w-[200px]">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleMsgRfqIndex(idx)}
                            className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                          />
                          <div className="space-y-1">
                            <p className="font-bold text-slate-900 dark:text-white">
                              {rfq.customerName || '-'} <span className="font-normal text-[10.5px] text-slate-500">· {rfq.mode}</span>
                            </p>
                            {renderLaneDisplay(rfq, () => handleSwapMsgRfqLane(idx))}
                            <p className="text-[10.5px] text-slate-500 tabular-nums">
                              {rfq.volumeSummary || '-'} · ${rfq.targetPriceUsd.toLocaleString()} · {rfq.deadline}
                            </p>
                          </div>
                        </label>
                        {onApplyRfq && (
                          <SecondaryButton size="sm" type="button" onClick={() => onApplyRfq(rfq, false)}>
                            <ArrowRight className="w-3 h-3" />
                            {lang === 'vi' ? 'Sửa' : 'Edit'}
                          </SecondaryButton>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
              {onApplyRfq && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-800">
                  <span className="text-[11px] text-slate-500 tabular-nums">
                    {lang === 'vi'
                      ? `Đã chọn ${selectedMsgRfqIndexes.length}/${result.rfqs.length} RFQ.`
                      : `Selected ${selectedMsgRfqIndexes.length}/${result.rfqs.length} RFQ(s).`}
                  </span>
                  <PrimaryButton
                    size="sm"
                    type="button"
                    disabled={selectedMsgRfqIndexes.length === 0}
                    onClick={handleSaveMsgRfqsBatch}
                  >
                    <Check className="w-3.5 h-3.5" />
                    {lang === 'vi'
                      ? `Tạo ${selectedMsgRfqIndexes.length} RFQ ngay`
                      : `Create ${selectedMsgRfqIndexes.length} RFQ(s)`}
                  </PrimaryButton>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};

export function mapParsedRateToPayload(
  draft: ParsedRateDraft,
  carriers: Array<{ id: string; name: string }>
): Omit<FreightRate, 'id' | 'code'> {
  const matchedCarrier =
    carriers.find((c) => c.name.toLowerCase() === draft.carrierName.toLowerCase()) ||
    carriers.find((c) => c.name.toLowerCase().includes(draft.carrierName.toLowerCase())) ||
    carriers[0];

  const aliasBits: string[] = [];
  if (draft.polRaw && draft.polRaw.toUpperCase() !== draft.pol.toUpperCase()) aliasBits.push(`POL: ${draft.polRaw}`);
  if (draft.podRaw && draft.podRaw.toUpperCase() !== draft.pod.toUpperCase()) aliasBits.push(`POD: ${draft.podRaw}`);
  const mergedNotes = [draft.notes, aliasBits.length > 0 ? aliasBits.join(' | ') : '']
    .filter(Boolean)
    .join(' · ');

  return {
    mode: draft.mode,
    carrierId: matchedCarrier?.id || 'car-msk',
    carrierName: matchedCarrier?.name || draft.carrierName || 'Maersk Line',
    pol: draft.pol,
    pod: draft.pod,
    containerType: draft.containerType,
    transitDays: draft.transitDays,
    frequency: draft.frequency,
    currency: draft.currency,
    baseBuyRate: draft.baseBuyRate,
    surcharges: draft.surcharges,
    localCharges: draft.localCharges,
    validFrom: draft.validFrom,
    validTo: draft.validTo,
    freeTimeDemDet: draft.freeTimeDemDet,
    notes: mergedNotes,
  };
}
