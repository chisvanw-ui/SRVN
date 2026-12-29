import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  Database,
  FileText,
  Layers,
  Package,
  Percent,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  Truck,
  UserCheck,
  Wand2,
} from 'lucide-react';
import { useOs } from '../../store/OsContext';
import type {
  ContainerType,
  CurrencyCode,
  FreightRate,
  Quotation,
  QuotationChargeLine,
  QuotationRouteOption,
  TransportMode,
} from '../../domain/types';

interface ExtraRouteDraft {
  id: string;
  pol: string;
  pod: string;
  carrierName: string;
  transitDays: number;
  containerType: ContainerType;
  containerQty: number;
  unitBuy: number;
  unitSell: number;
  currency: CurrencyCode;
}
import { calculateQuotationOptionFinancials } from '../../domain/logisticsEngine';
import {
  filterRatesByPorts,
  formatPortLabel,
} from '../../domain/portSearch';
import {
  buildCarrierLocalChargeLines,
  VIETNAM_PROVINCE_TRUCKING_RATES,
} from '../../domain/globalCatalog';
import { SmartPortPicker } from './SmartPortPicker';
import {
  ModalDialog,
  PrimaryButton,
  SecondaryButton,
  StatusText,
} from '../ui/GlassPrimitives';

interface QuotationWizardModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: (quote: Quotation) => void;
  initialMode?: TransportMode;
  initialTruckingEnabled?: boolean;
  initialTruckingProvinceIdx?: number | null;
}

type WizardStep = 1 | 2 | 3 | 4;

const CURRENCIES: CurrencyCode[] = ['USD', 'VND', 'EUR', 'CNY', 'SGD', 'JPY'];
const INCOTERMS: Quotation['incoterm'][] = ['FOB', 'CIF', 'EXW', 'DDP', 'CFR', 'FCA'];
const CONTAINER_TYPES: ContainerType[] = ['20DC', '40DC', '40HC', '40RF', '45HC'];
const MODES: { id: TransportMode; labelVi: string; labelEn: string }[] = [
  { id: 'OCEAN_FCL', labelVi: 'Đường biển FCL (Chủ lực)', labelEn: 'Ocean FCL (Core)' },
  { id: 'TRUCKING', labelVi: 'Trucking / Kéo Cont', labelEn: 'Trucking / Haulage' },
  { id: 'OCEAN_LCL', labelVi: 'Đường biển LCL (Phụ)', labelEn: 'Ocean LCL (Secondary)' },
];

const BASIS_OPTIONS: { id: QuotationChargeLine['basis']; label: string }[] = [
  { id: 'PER_CONTAINER', label: '/ Cont' },
  { id: 'PER_BL', label: '/ BL' },
  { id: 'PER_CBM', label: '/ CBM' },
  { id: 'PER_KG', label: '/ KG' },
  { id: 'FLAT', label: 'Flat' },
];

const QUICK_LOCAL_PRESETS: Array<{
  code: string;
  description: string;
  basis: QuotationChargeLine['basis'];
  currency: CurrencyCode;
  unitBuy: number;
  unitSell: number;
}> = [
  { code: 'THC', description: 'Terminal Handling Charge', basis: 'PER_CONTAINER', currency: 'VND', unitBuy: 4650000, unitSell: 5200000 },
  { code: 'DOC', description: 'Bill of Lading / Doc Fee', basis: 'PER_BL', currency: 'VND', unitBuy: 1050000, unitSell: 1350000 },
  { code: 'SEAL', description: 'Container Seal Fee', basis: 'PER_CONTAINER', currency: 'VND', unitBuy: 180000, unitSell: 250000 },
  { code: 'LOLO', description: 'Nâng hạ container (LOLO)', basis: 'PER_CONTAINER', currency: 'VND', unitBuy: 850000, unitSell: 1050000 },
  { code: 'INFRA', description: 'Phí cơ sở hạ tầng cảng biển', basis: 'PER_CONTAINER', currency: 'VND', unitBuy: 500000, unitSell: 500000 },
  { code: 'CHAS', description: 'Phí lưu moóc / Rơ-moóc', basis: 'PER_CONTAINER', currency: 'VND', unitBuy: 350000, unitSell: 450000 },
  { code: 'FUEL', description: 'Phụ phí nhiên liệu (Dầu DO)', basis: 'PER_CONTAINER', currency: 'VND', unitBuy: 420000, unitSell: 550000 },
  { code: 'TOLL', description: 'Phí cầu đường BOT / Cao tốc', basis: 'PER_CONTAINER', currency: 'VND', unitBuy: 240000, unitSell: 300000 },
  { code: 'WAIT', description: 'Phụ phí chờ xe (Detention)', basis: 'PER_CONTAINER', currency: 'VND', unitBuy: 150000, unitSell: 220000 },
  { code: 'CUS', description: 'Customs Clearance', basis: 'PER_BL', currency: 'VND', unitBuy: 1800000, unitSell: 2500000 },
];

function getDefaultLocalChargesForMode(
  mode: TransportMode,
  containerQty: number,
  chargeableQty: number
): QuotationChargeLine[] {
  const contQty = Math.max(1, containerQty);
  if (mode === 'OCEAN_FCL') {
    return [
      { id: 'lc-auto-thc', code: 'THC', description: 'Origin Terminal Handling', basis: 'PER_CONTAINER', quantity: contQty, currency: 'VND', unitBuy: 4650000, unitSell: 5200000, category: 'LOCAL' },
      { id: 'lc-auto-doc', code: 'DOC', description: 'Bill of Lading / Doc Fee', basis: 'PER_BL', quantity: 1, currency: 'VND', unitBuy: 1050000, unitSell: 1350000, category: 'LOCAL' },
      { id: 'lc-auto-seal', code: 'SEAL', description: 'Container Seal Fee', basis: 'PER_CONTAINER', quantity: contQty, currency: 'VND', unitBuy: 180000, unitSell: 250000, category: 'LOCAL' },
    ];
  }
  if (mode === 'OCEAN_LCL') {
    return [
      { id: 'lc-auto-cfs', code: 'CFS', description: 'Origin CFS Handling', basis: 'PER_CBM', quantity: Math.max(1, chargeableQty), currency: 'USD', unitBuy: 18, unitSell: 25, category: 'LOCAL' },
      { id: 'lc-auto-doc', code: 'DOC', description: 'Bill of Lading / Doc Fee', basis: 'PER_BL', quantity: 1, currency: 'VND', unitBuy: 950000, unitSell: 1250000, category: 'LOCAL' },
    ];
  }
  return [
    { id: 'lc-auto-lolo', code: 'LOLO', description: 'Nâng hạ container tại cảng/depot (LOLO)', basis: 'PER_CONTAINER', quantity: contQty, currency: 'VND', unitBuy: 850000, unitSell: 1050000, category: 'LOCAL' },
    { id: 'lc-auto-infra', code: 'INFRA', description: 'Phí cơ sở hạ tầng cảng biển', basis: 'PER_CONTAINER', quantity: contQty, currency: 'VND', unitBuy: 500000, unitSell: 500000, category: 'LOCAL' },
    { id: 'lc-auto-toll', code: 'TOLL', description: 'Phí cầu đường BOT / Cao tốc', basis: 'PER_CONTAINER', quantity: contQty, currency: 'VND', unitBuy: 240000, unitSell: 300000, category: 'LOCAL' },
    { id: 'lc-auto-fuel', code: 'FUEL', description: 'Phụ phí nhiên liệu (Dầu DO)', basis: 'PER_CONTAINER', quantity: contQty, currency: 'VND', unitBuy: 420000, unitSell: 550000, category: 'LOCAL' },
  ];
}

function buildAutoLocalLinesFromRate(
  rate: FreightRate,
  containerQty: number,
  chargeableQty: number
): QuotationChargeLine[] {
  return rate.localCharges.map((lc, idx) => {
    const qty =
      lc.basis === 'PER_CONTAINER'
        ? Math.max(1, containerQty)
        : lc.basis === 'PER_CBM' || lc.basis === 'PER_KG'
        ? Math.max(1, chargeableQty)
        : 1;
    const buy = lc.buyAmount;
    const sell = lc.sellAmount ?? Math.round(buy * 1.15);
    return {
      id: `lc-rate-${rate.id}-${idx}`,
      code: lc.code,
      description: lc.name,
      basis: lc.basis,
      quantity: qty,
      currency: lc.currency,
      unitBuy: buy,
      unitSell: sell,
      category: 'LOCAL',
    };
  });
}

function buildDefaultValidUntil(): string {
  const d = new Date();
  d.setDate(d.getDate() + 14);
  return d.toISOString().slice(0, 10);
}

export const QuotationWizardModal: React.FC<QuotationWizardModalProps> = ({
  open,
  onClose,
  onCreated,
  initialMode,
  initialTruckingEnabled,
  initialTruckingProvinceIdx,
}) => {
  const { state, currentUser, lang, createQuotation } = useOs();

  const initialCustomer = state.customers[0];
  const initialContact = initialCustomer?.contacts?.find((c) => c.primary) || initialCustomer?.contacts?.[0];

  const [step, setStep] = useState<WizardStep>(1);
  const [stepError, setStepError] = useState<string>('');
  const [markupPct, setMarkupPct] = useState<number>(15);

  // Step 1: Customer / Quoter / Commodity / HS Code / Route
  const [customerId, setCustomerId] = useState(initialCustomer?.id || '');
  const [customerContactName, setCustomerContactName] = useState(initialContact?.name || '');
  const [customerEmail, setCustomerEmail] = useState(initialContact?.email || '');
  const [customerPhone, setCustomerPhone] = useState(initialContact?.phone || '');
  const [quoterId, setQuoterId] = useState(currentUser.id);
  const [quoterName, setQuoterName] = useState(currentUser.name);
  const [quoterEmail, setQuoterEmail] = useState(currentUser.email);
  const [quoterPhone, setQuoterPhone] = useState(currentUser.phone || '');
  const [commodity, setCommodity] = useState('');
  const [hsCode, setHsCode] = useState('');
  const [mode, setMode] = useState<TransportMode>('OCEAN_FCL');
  const [incoterm, setIncoterm] = useState<Quotation['incoterm']>('FOB');
  const [carrierName, setCarrierName] = useState(
    state.carriers.find((c) => c.type === 'OCEAN')?.name || 'Maersk Line'
  );
  const [pol, setPol] = useState('VNSGN');
  const [pod, setPod] = useState('USLAX');
  const [transitDays, setTransitDays] = useState(19);
  const [containerType, setContainerType] = useState<ContainerType>('40HC');
  const [containerQty, setContainerQty] = useState(1);
  const [volumeCbm, setVolumeCbm] = useState(5);
  const [chargeableWeightKg, setChargeableWeightKg] = useState(250);
  const [extraRoutes, setExtraRoutes] = useState<ExtraRouteDraft[]>([]);

  // Step 2: Freight & Surcharge pricing + discounts
  const [selectedRateId, setSelectedRateId] = useState<string>('');
  const [freightLines, setFreightLines] = useState<QuotationChargeLine[]>([
    {
      id: 'fr-1',
      code: 'OFR',
      description: 'Ocean Freight 40HC',
      basis: 'PER_CONTAINER',
      quantity: 1,
      currency: 'USD',
      unitBuy: 2850,
      unitSell: 3350,
      category: 'FREIGHT',
    },
    {
      id: 'fr-2',
      code: 'PSS',
      description: 'Peak Season Surcharge',
      basis: 'PER_CONTAINER',
      quantity: 1,
      currency: 'USD',
      unitBuy: 250,
      unitSell: 300,
      category: 'FREIGHT',
    },
  ]);
  const [discountType, setDiscountType] = useState<'PERCENT' | 'FIXED_USD'>('PERCENT');
  const [discountValue, setDiscountValue] = useState<number>(0);
  const [overheadUsd, setOverheadUsd] = useState<number>(80);

  // Step 3: Local Charges (Extract from Pricing DB or Manual entry by Sales)
  const [localChargeMode, setLocalChargeMode] = useState<'AUTO' | 'MANUAL'>('AUTO');
  const [pricingLocalSourceRateId, setPricingLocalSourceRateId] = useState<string>('');
  const [manualLocalLines, setManualLocalLines] = useState<QuotationChargeLine[]>(() =>
    getDefaultLocalChargesForMode('OCEAN_FCL', 1, 5)
  );

  // Step 4: Validity, Payment Terms & Notes
  const [validUntil, setValidUntil] = useState<string>(buildDefaultValidUntil);
  const [validityNote, setValidityNote] = useState<string>(
    lang === 'vi'
      ? 'Hiệu lực theo ngày ETD tàu, tùy thuộc chỗ (space) và vỏ rỗng (equipment) tại thời điểm đặt booking.'
      : 'Subject to vessel space & equipment availability at time of booking (based on ETD).'
  );
  const [paymentTerms, setPaymentTerms] = useState<string>(
    initialCustomer?.paymentTermDays
      ? lang === 'vi'
        ? `Thanh toán trong vòng ${initialCustomer.paymentTermDays} ngày kể từ ngày phát hành hóa đơn (Net ${initialCustomer.paymentTermDays}).`
        : `Net ${initialCustomer.paymentTermDays} days from invoice date.`
      : lang === 'vi'
      ? 'Thanh toán trước khi phát hành B/L hoặc lệnh giao hàng (D/O).'
      : 'Payment due prior to B/L or D/O release.'
  );
  const [freeTime, setFreeTime] = useState<string>('14 Days Combined');
  const [notes, setNotes] = useState<string>(
    lang === 'vi'
      ? '• Chưa bao gồm VAT và bảo hiểm hàng hóa.\n• Chưa bao gồm phí kiểm hóa / phát sinh tại cảng đích (nếu có).'
      : '• Excludes VAT and cargo insurance.\n• Excludes customs inspection or destination demurrage/detention if incurred.'
  );
  const [initialStatus, setInitialStatus] = useState<'DRAFT' | 'SENT'>('DRAFT');
  const [truckingEnabled, setTruckingEnabled] = useState<boolean>(false);

  const isTruckingAutoLine = (l: QuotationChargeLine) =>
    l.id.startsWith('trk-') ||
    l.id.startsWith('lolo-') ||
    l.id.startsWith('bot-') ||
    l.id.startsWith('inf-') ||
    l.id.startsWith('trkopt-');

  const appendProvinceTruckingLines = (idx: number, cType: ContainerType, qty: number) => {
    const row = VIETNAM_PROVINCE_TRUCKING_RATES[idx];
    if (!row) return;
    const is20 = cType === '20DC';
    const baseVnd = (is20 ? row.rate20dcKvnd : row.rate40hcKvnd) * 1000;
    const loloVnd = row.loloAvgKvnd * 1000;
    const botVnd = row.tollAvgKvnd * 1000;
    const infraVnd = (is20 ? Math.round(row.infraAvgKvnd / 2) : row.infraAvgKvnd) * 1000;
    const stamp = Date.now();
    const q = Math.max(1, qty);
    setFreightLines((prev) => [
      ...prev.filter((l) => !isTruckingAutoLine(l)),
      {
        id: `trk-${stamp}`,
        code: 'TRK',
        description: `Trucking ${cType} ${row.province} → ${row.hub}`,
        basis: 'PER_CONTAINER',
        quantity: q,
        currency: 'VND',
        unitBuy: baseVnd,
        unitSell: Math.round(baseVnd * 1.12),
        category: 'FREIGHT',
      },
      {
        id: `lolo-${stamp}`,
        code: 'LOLO',
        description: `Nâng hạ LOLO (${row.hub})`,
        basis: 'PER_CONTAINER',
        quantity: q,
        currency: 'VND',
        unitBuy: loloVnd,
        unitSell: Math.round(loloVnd * 1.1),
        category: 'FREIGHT',
      },
      {
        id: `bot-${stamp}`,
        code: 'TOLL',
        description: `Cầu đường BOT (${row.distanceKm}km)`,
        basis: 'PER_CONTAINER',
        quantity: q,
        currency: 'VND',
        unitBuy: botVnd,
        unitSell: Math.round(botVnd * 1.08),
        category: 'FREIGHT',
      },
      {
        id: `inf-${stamp}`,
        code: 'INFRA',
        description: `Cơ sở hạ tầng cảng (${row.hub})`,
        basis: 'PER_CONTAINER',
        quantity: q,
        currency: 'VND',
        unitBuy: infraVnd,
        unitSell: infraVnd,
        category: 'FREIGHT',
      },
    ]);
  };

  const handleToggleTrucking = (enabled: boolean) => {
    setTruckingEnabled(enabled);
    if (!enabled) {
      setFreightLines((prev) => prev.filter((l) => !isTruckingAutoLine(l)));
    }
  };

  // Reset error & apply optional initial Trucking / Mode preset when modal reopens
  useEffect(() => {
    if (open) {
      setStep(1);
      setStepError('');
      if (initialMode) {
        setMode(initialMode);
      }
      const nextTruck =
        initialTruckingEnabled ?? (initialMode === 'TRUCKING' || initialMode === 'INLAND');
      setTruckingEnabled(Boolean(nextTruck));
      if (typeof initialTruckingProvinceIdx === 'number' && initialTruckingProvinceIdx >= 0) {
        const row = VIETNAM_PROVINCE_TRUCKING_RATES[initialTruckingProvinceIdx];
        if (row) {
          setTruckingEnabled(true);
          setPol(row.province);
          setPod(row.hub);
          appendProvinceTruckingLines(initialTruckingProvinceIdx, containerType, containerQty);
        }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialMode, initialTruckingEnabled, initialTruckingProvinceIdx]);

  // Match best rates from DB using port codes, Vietnamese names, aliases, or notes
  const portLookupRates = useMemo(() => {
    if (!pol.trim() && !pod.trim()) return [];
    return filterRatesByPorts(state.rates, pol, pod, mode);
  }, [mode, pod, pol, state.rates]);

  const matchedRates = useMemo(() => {
    return portLookupRates.filter((r) => r.mode === mode);
  }, [mode, portLookupRates]);

  const pricingLocalSourceRates = useMemo(
    () => state.rates.filter((r) => r.localCharges.length > 0),
    [state.rates]
  );

  const activeAutoRate = useMemo(() => {
    if (pricingLocalSourceRateId) {
      const manualPicked = state.rates.find((r) => r.id === pricingLocalSourceRateId);
      if (manualPicked && manualPicked.localCharges.length > 0) return manualPicked;
    }
    if (selectedRateId) {
      const picked = state.rates.find((r) => r.id === selectedRateId);
      if (picked && picked.localCharges.length > 0) return picked;
    }
    const carrierMatch = matchedRates.find(
      (r) => r.carrierName.toLowerCase() === carrierName.toLowerCase() && r.localCharges.length > 0
    );
    if (carrierMatch) return carrierMatch;
    const anyRouteMatch = matchedRates.find((r) => r.localCharges.length > 0);
    if (anyRouteMatch) return anyRouteMatch;
    const anyModeMatch = state.rates.find((r) => r.mode === mode && r.localCharges.length > 0);
    return anyModeMatch;
  }, [carrierName, matchedRates, mode, pricingLocalSourceRateId, selectedRateId, state.rates]);

  const chargeableQty = mode === 'OCEAN_LCL' ? volumeCbm : containerQty;

  const autoLocalLines = useMemo(() => {
    if (activeAutoRate && activeAutoRate.localCharges.length > 0) {
      return buildAutoLocalLinesFromRate(activeAutoRate, containerQty, chargeableQty);
    }
    return getDefaultLocalChargesForMode(mode, containerQty, chargeableQty);
  }, [activeAutoRate, chargeableQty, containerQty, mode]);

  const effectiveLocalLines = localChargeMode === 'AUTO' ? autoLocalLines : manualLocalLines;
  const allLines = useMemo(
    () => [...freightLines, ...effectiveLocalLines],
    [effectiveLocalLines, freightLines]
  );

  const selectedQuoter = useMemo(
    () => state.users.find((u) => u.id === quoterId) || currentUser,
    [currentUser, quoterId, state.users]
  );

  const previewFinancials = useMemo(() => {
    return calculateQuotationOptionFinancials(
      {
        id: 'preview',
        label: carrierName,
        carrierName,
        pol,
        pod,
        transitDays,
        freeTime,
        containers: mode === 'OCEAN_FCL' || mode === 'TRUCKING' || mode === 'INLAND' ? [{ type: containerType, quantity: containerQty }] : [],
        volumeCbm: mode === 'OCEAN_LCL' ? volumeCbm : undefined,
        chargeableWeightKg: undefined,
        lines: allLines,
      },
      {
        discountType,
        discountValue,
        commissionRate: selectedQuoter.commissionRate || 0.08,
        overheadUsd,
      },
      state.company
    );
  }, [
    allLines,
    carrierName,
    chargeableWeightKg,
    containerQty,
    containerType,
    discountType,
    discountValue,
    freeTime,
    mode,
    overheadUsd,
    pod,
    pol,
    selectedQuoter.commissionRate,
    state.company,
    transitDays,
    volumeCbm,
  ]);

  const freightOnlyFinancials = useMemo(() => {
    return calculateQuotationOptionFinancials(
      {
        id: 'preview-fr',
        label: carrierName,
        carrierName,
        pol,
        pod,
        transitDays,
        freeTime,
        containers: mode === 'OCEAN_FCL' ? [{ type: containerType, quantity: containerQty }] : [],
        lines: freightLines,
      },
      {
        discountType,
        discountValue,
        commissionRate: selectedQuoter.commissionRate || 0.08,
        overheadUsd,
      },
      state.company
    );
  }, [
    carrierName,
    containerQty,
    containerType,
    discountType,
    discountValue,
    freeTime,
    freightLines,
    mode,
    overheadUsd,
    pod,
    pol,
    selectedQuoter.commissionRate,
    state.company,
    transitDays,
  ]);

  const handleCustomerChange = (nextId: string) => {
    setCustomerId(nextId);
    const cust = state.customers.find((c) => c.id === nextId);
    if (!cust) return;
    const primary = cust.contacts?.find((c) => c.primary) || cust.contacts?.[0];
    setCustomerContactName(primary?.name || '');
    setCustomerEmail(primary?.email || '');
    setCustomerPhone(primary?.phone || '');
    if (cust.paymentTermDays > 0) {
      setPaymentTerms(
        lang === 'vi'
          ? `Thanh toán trong vòng ${cust.paymentTermDays} ngày kể từ ngày phát hành hóa đơn (Net ${cust.paymentTermDays}).`
          : `Net ${cust.paymentTermDays} days from invoice date.`
      );
    } else {
      setPaymentTerms(
        lang === 'vi'
          ? 'Thanh toán trước khi phát hành B/L hoặc lệnh giao hàng (D/O).'
          : 'Payment due prior to B/L or D/O release.'
      );
    }
  };

  const handleQuoterChange = (nextUserId: string) => {
    setQuoterId(nextUserId);
    const user = state.users.find((u) => u.id === nextUserId);
    if (!user) return;
    setQuoterName(user.name);
    setQuoterEmail(user.email);
    setQuoterPhone(user.phone || '');
  };

  const applyRateCard = (rate: FreightRate) => {
    setSelectedRateId(rate.id);
    setMode(rate.mode);
    setCarrierName(rate.carrierName);
    setPol(rate.pol);
    setPod(rate.pod);
    setTransitDays(rate.transitDays);
    if (rate.containerType) setContainerType(rate.containerType);
    if (rate.freeTimeDemDet) setFreeTime(rate.freeTimeDemDet);
    if (rate.validTo) setValidUntil(rate.validTo);

    const qty =
      rate.mode === 'OCEAN_FCL' || rate.mode === 'TRUCKING' || rate.mode === 'INLAND'
        ? Math.max(1, containerQty)
        : Math.max(1, volumeCbm);

    const baseBasis: QuotationChargeLine['basis'] =
      rate.mode === 'OCEAN_FCL' || rate.mode === 'TRUCKING' || rate.mode === 'INLAND'
        ? 'PER_CONTAINER'
        : 'PER_CBM';

    const nextFreight: QuotationChargeLine[] = [
      {
        id: `fr-base-${Date.now()}`,
        code: rate.mode === 'TRUCKING' || rate.mode === 'INLAND' ? 'TRK' : 'OFR',
        description: `${rate.carrierName} ${rate.pol}→${rate.pod}${rate.containerType ? ` ${rate.containerType}` : ''}`,
        basis: baseBasis,
        quantity: qty,
        currency: rate.currency,
        unitBuy: rate.baseBuyRate,
        unitSell: rate.baseSellRate ?? Math.round(rate.baseBuyRate * (1 + markupPct / 100)),
        category: 'FREIGHT',
      },
      ...rate.surcharges.map((s, idx) => ({
        id: `fr-sur-${Date.now()}-${idx}`,
        code: s.code,
        description: s.name,
        basis: s.basis,
        quantity: s.basis === 'PER_CONTAINER' ? Math.max(1, containerQty) : s.basis === 'PER_CBM' || s.basis === 'PER_KG' ? qty : 1,
        currency: s.currency,
        unitBuy: s.buyAmount,
        unitSell: s.sellAmount ?? Math.round(s.buyAmount * (1 + markupPct / 100)),
        category: 'FREIGHT' as const,
      })),
    ];
    setFreightLines(nextFreight);

    if (localChargeMode === 'MANUAL' && rate.localCharges.length > 0) {
      setManualLocalLines(buildAutoLocalLinesFromRate(rate, containerQty, chargeableQty));
    }
  };

  const applyMarkupToFreightLines = (pct: number) => {
    setMarkupPct(pct);
    setFreightLines((prev) =>
      prev.map((l) => ({
        ...l,
        unitSell: Math.round(l.unitBuy * (1 + pct / 100) * 100) / 100,
      }))
    );
  };

  const validateStep = (targetStep: WizardStep): boolean => {
    if (step === 1 && targetStep > 1) {
      if (!customerId) {
        setStepError(lang === 'vi' ? 'Vui lòng chọn khách hàng.' : 'Please select a customer.');
        return false;
      }
      if (!quoterName.trim()) {
        setStepError(lang === 'vi' ? 'Vui lòng nhập tên người báo giá.' : 'Please enter the quoter name.');
        return false;
      }
      if (!commodity.trim()) {
        setStepError(lang === 'vi' ? 'Vui lòng nhập tên hàng hóa.' : 'Please enter the commodity description.');
        return false;
      }
      if (!pol.trim() || !pod.trim()) {
        setStepError(lang === 'vi' ? 'Vui lòng nhập cảng đi (POL) và cảng đến (POD).' : 'Please enter POL and POD.');
        return false;
      }
    }
    if (step === 2 && targetStep > 2 && freightLines.length === 0) {
      setStepError(lang === 'vi' ? 'Vui lòng thêm ít nhất 1 dòng giá cước.' : 'Please add at least one freight charge line.');
      return false;
    }
    setStepError('');
    return true;
  };

  const goToStep = (next: WizardStep) => {
    if (next <= step || validateStep(next)) {
      setStep(next);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (step < 4) {
      goToStep((step + 1) as WizardStep);
      return;
    }
    if (!validateStep(4)) return;

    const cust = state.customers.find((c) => c.id === customerId);
    const oceanBase = freightLines.map((l) => ({
      ...l,
      quantity: Math.max(1, Number(l.quantity) || 1),
      unitBuy: Math.max(0, Number(l.unitBuy) || 0),
      unitSell: Math.max(0, Number(l.unitSell) || 0),
    }));
    const localBase = effectiveLocalLines.map((l) => ({
      ...l,
      quantity: Math.max(1, Number(l.quantity) || 1),
      unitBuy: Math.max(0, Number(l.unitBuy) || 0),
      unitSell: Math.max(0, Number(l.unitSell) || 0),
    }));

    const primaryOption: QuotationRouteOption = {
      id: 'opt-new-1',
      label: `${pol.trim().toUpperCase()} → ${pod.trim().toUpperCase()} (${carrierName})`,
      carrierName,
      pol: pol.trim().toUpperCase(),
      pod: pod.trim().toUpperCase(),
      transitDays: Math.max(1, transitDays),
      freeTime: freeTime.trim() || '14 Days Combined',
      containers: mode === 'OCEAN_FCL' || mode === 'TRUCKING' || mode === 'INLAND' ? [{ type: containerType, quantity: Math.max(1, containerQty) }] : [],
      volumeCbm: mode === 'OCEAN_LCL' ? volumeCbm : undefined,
      chargeableWeightKg: undefined,
      lines: [...oceanBase, ...localBase],
      selected: true,
    };

    const validExtraOptions: QuotationRouteOption[] = extraRoutes
      .filter((er) => er.pol.trim() && er.pod.trim())
      .map((er, idx) => {
        const erPol = er.pol.trim().toUpperCase();
        const erPod = er.pod.trim().toUpperCase();
        const erQty = Math.max(1, Number(er.containerQty) || 1);
        const erLine: QuotationChargeLine = {
          id: `fr-ext-${idx + 2}-${Date.now()}`,
          code: mode === 'TRUCKING' || mode === 'INLAND' ? 'TRK' : 'OFR',
          description: `${er.carrierName} ${erPol}→${erPod}${mode === 'OCEAN_LCL' ? '' : ` ${er.containerType}`}`,
          basis: mode === 'OCEAN_LCL' ? 'PER_CBM' : 'PER_CONTAINER',
          quantity: mode === 'OCEAN_LCL' ? Math.max(1, volumeCbm) : erQty,
          currency: er.currency,
          unitBuy: Math.max(0, Number(er.unitBuy) || 0),
          unitSell: Math.max(0, Number(er.unitSell) || 0),
          category: 'FREIGHT',
        };
        const syncedLocals = localBase.map((l, lIdx) => ({
          ...l,
          id: `lc-ext-${idx + 2}-${lIdx}-${Date.now()}`,
          quantity: l.basis === 'PER_CONTAINER' ? erQty : l.quantity,
        }));
        return {
          id: `opt-new-${idx + 2}`,
          label: `${erPol} → ${erPod} (${er.carrierName})`,
          carrierName: er.carrierName,
          pol: erPol,
          pod: erPod,
          transitDays: Math.max(1, Number(er.transitDays) || 1),
          freeTime: freeTime.trim() || '14 Days Combined',
          containers: mode === 'OCEAN_FCL' || mode === 'TRUCKING' || mode === 'INLAND' ? [{ type: er.containerType, quantity: erQty }] : [],
          volumeCbm: mode === 'OCEAN_LCL' ? volumeCbm : undefined,
          chargeableWeightKg: undefined,
          lines: [erLine, ...syncedLocals],
          selected: false,
        };
      });

    const created = createQuotation({
      customerId,
      customerName: cust?.companyName || 'Customer',
      customerContactName: customerContactName.trim() || undefined,
      customerEmail: customerEmail.trim() || undefined,
      customerPhone: customerPhone.trim() || undefined,
      mode,
      incoterm,
      commodity: commodity.trim(),
      hsCode: hsCode.trim() || undefined,
      salesOwnerId: quoterId || currentUser.id,
      salesOwnerName: quoterName.trim() || currentUser.name,
      salesOwnerEmail: quoterEmail.trim() || undefined,
      salesOwnerPhone: quoterPhone.trim() || undefined,
      commissionRate: selectedQuoter.commissionRate || 0.08,
      discountType,
      discountValue,
      overheadUsd,
      localChargeMode,
      validUntil,
      validityNote: validityNote.trim() || undefined,
      paymentTerms: paymentTerms.trim() || undefined,
      notes: notes.trim() || undefined,
      status: initialStatus,
      selectedOptionId: primaryOption.id,
      options: [primaryOption, ...validExtraOptions],
    });
    setExtraRoutes([]);
    setPricingLocalSourceRateId('');
    onCreated(created);
    onClose();
  };

  const stepDefs: Array<{ id: WizardStep; icon: React.ComponentType<{ className?: string }>; labelVi: string; labelEn: string }> = [
    { id: 1, icon: Package, labelVi: 'Khách & Hàng hóa', labelEn: 'Client & Cargo' },
    { id: 2, icon: Percent, labelVi: 'Giá & % Profit', labelEn: 'Pricing & Profit' },
    { id: 3, icon: Layers, labelVi: 'Local Charge', labelEn: 'Local Charges' },
    { id: 4, icon: FileText, labelVi: 'Hiệu lực & Ghi chú', labelEn: 'Terms & Notes' },
  ];

  const profitTone =
    previewFinancials.netProfitUsd <= 0
      ? 'text-rose-600 dark:text-rose-400'
      : previewFinancials.grossMarginPct < state.company.minMarginApprovalPct
      ? 'text-amber-600 dark:text-amber-400'
      : 'text-emerald-600 dark:text-emerald-400';

  const renderLineEditor = (
    lines: QuotationChargeLine[],
    setLines: React.Dispatch<React.SetStateAction<QuotationChargeLine[]>>,
    category: 'FREIGHT' | 'LOCAL',
    readOnly = false
  ) => {
    const updateLine = (idx: number, patch: Partial<QuotationChargeLine>) => {
      setLines((prev) => prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)));
    };

    const lineMarginPct = (l: QuotationChargeLine) => {
      if (l.unitSell <= 0) return 0;
      return ((l.unitSell - l.unitBuy) / l.unitSell) * 100;
    };

    return (
      <div className="space-y-2.5">
        {/* Header row on md+ */}
        <div className="hidden md:grid grid-cols-12 gap-2 px-2 text-[10.5px] font-semibold text-slate-500 uppercase tracking-wide">
          <div className="col-span-1">{lang === 'vi' ? 'Mã' : 'Code'}</div>
          <div className="col-span-3">{lang === 'vi' ? 'Diễn giải' : 'Description'}</div>
          <div className="col-span-1">{lang === 'vi' ? 'ĐVT' : 'Basis'}</div>
          <div className="col-span-1 text-right">SL</div>
          <div className="col-span-1">CCY</div>
          <div className="col-span-2 text-right">Buy (Cost)</div>
          <div className="col-span-2 text-right">Sell</div>
          <div className="col-span-1 text-right">{readOnly ? '%' : ''}</div>
        </div>

        {lines.map((line, idx) => {
          const lp = lineMarginPct(line);
          return (
            <div
              key={line.id}
              className="p-2.5 md:p-2 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white/70 dark:bg-slate-900/60 grid grid-cols-2 md:grid-cols-12 gap-2 items-center"
            >
              <div className="col-span-1 md:col-span-1">
                <label className="md:hidden block text-[10px] text-slate-500 mb-0.5">{lang === 'vi' ? 'Mã' : 'Code'}</label>
                <input
                  value={line.code}
                  disabled={readOnly}
                  onChange={(e) => updateLine(idx, { code: e.target.value.toUpperCase() })}
                  className="w-full px-2 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-xs disabled:opacity-75"
                />
              </div>

              <div className="col-span-1 md:col-span-3">
                <label className="md:hidden block text-[10px] text-slate-500 mb-0.5">{lang === 'vi' ? 'Diễn giải' : 'Description'}</label>
                <input
                  value={line.description}
                  disabled={readOnly}
                  onChange={(e) => updateLine(idx, { description: e.target.value })}
                  className="w-full px-2 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs disabled:opacity-75"
                />
              </div>

              <div className="col-span-1 md:col-span-1">
                <label className="md:hidden block text-[10px] text-slate-500 mb-0.5">{lang === 'vi' ? 'ĐVT' : 'Basis'}</label>
                <select
                  value={line.basis}
                  disabled={readOnly}
                  onChange={(e) => updateLine(idx, { basis: e.target.value as QuotationChargeLine['basis'] })}
                  className="w-full px-1 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] disabled:opacity-75"
                >
                  {BASIS_OPTIONS.map((b) => (
                    <option key={b.id} value={b.id}>{b.label}</option>
                  ))}
                </select>
              </div>

              <div className="col-span-1 md:col-span-1">
                <label className="md:hidden block text-[10px] text-slate-500 mb-0.5">{lang === 'vi' ? 'Số lượng' : 'Qty'}</label>
                <input
                  type="number"
                  min={1}
                  value={line.quantity}
                  disabled={readOnly}
                  onChange={(e) => updateLine(idx, { quantity: Number(e.target.value) })}
                  className="w-full px-2 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-xs text-right disabled:opacity-75"
                />
              </div>

              <div className="col-span-2 md:col-span-1">
                <label className="md:hidden block text-[10px] text-slate-500 mb-0.5">{lang === 'vi' ? 'Tiền tệ' : 'Currency'}</label>
                <select
                  value={line.currency}
                  disabled={readOnly}
                  onChange={(e) => updateLine(idx, { currency: e.target.value as CurrencyCode })}
                  className="w-full px-1.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[11px] disabled:opacity-75"
                >
                  {CURRENCIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>

              <div className="col-span-1 md:col-span-2">
                <label className="md:hidden block text-[10px] text-slate-500 mb-0.5">Buy (Cost)</label>
                <input
                  type="number"
                  step="any"
                  min={0}
                  value={line.unitBuy}
                  disabled={readOnly}
                  onChange={(e) => updateLine(idx, { unitBuy: Number(e.target.value) })}
                  className="w-full px-2 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-xs text-right disabled:opacity-75"
                />
              </div>

              <div className="col-span-1 md:col-span-2">
                <label className="md:hidden block text-[10px] text-slate-500 mb-0.5">Sell</label>
                <input
                  type="number"
                  step="any"
                  min={0}
                  value={line.unitSell}
                  disabled={readOnly}
                  onChange={(e) => updateLine(idx, { unitSell: Number(e.target.value) })}
                  className="w-full px-2 py-1.5 rounded-lg bg-blue-50/40 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/70 font-mono text-xs font-semibold text-right text-blue-700 dark:text-blue-300 disabled:opacity-75"
                />
              </div>

              <div className="col-span-2 md:col-span-1 flex items-center justify-between md:justify-end gap-1.5">
                <span
                  className={`font-mono text-[10.5px] font-semibold tabular-nums ${
                    lp < 0 ? 'text-rose-600' : lp < state.company.minMarginApprovalPct ? 'text-amber-600' : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                  title={lang === 'vi' ? '% Lợi nhuận dòng này' : 'Line margin %'}
                >
                  {lp.toFixed(1)}%
                </span>
                {!readOnly && (
                  <button
                    type="button"
                    onClick={() => setLines((prev) => prev.filter((l) => l.id !== line.id))}
                    className="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-lg cursor-pointer touch-manipulation"
                    aria-label="Remove line"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          );
        })}

        {!readOnly && (
          <div className="flex justify-start">
            <SecondaryButton
              type="button"
              size="sm"
              onClick={() =>
                setLines((prev) => [
                  ...prev,
                  {
                    id: `${category.toLowerCase()}-${Date.now()}`,
                    code: category === 'LOCAL' ? 'LC' : 'SUR',
                    description: category === 'LOCAL' ? 'Local Charge Item' : 'Additional Surcharge',
                    basis: category === 'LOCAL' ? 'PER_BL' : 'PER_CONTAINER',
                    quantity: 1,
                    currency: category === 'LOCAL' ? 'VND' : 'USD',
                    unitBuy: category === 'LOCAL' ? 500000 : 100,
                    unitSell: category === 'LOCAL' ? 650000 : 130,
                    category,
                  },
                ])
              }
            >
              <Plus className="w-3.5 h-3.5" />
              {category === 'LOCAL'
                ? lang === 'vi' ? 'Thêm dòng Local Charge' : 'Add Local Charge Line'
                : lang === 'vi' ? 'Thêm dòng giá cước / phụ phí' : 'Add Freight / Surcharge Line'}
            </SecondaryButton>
          </div>
        )}
      </div>
    );
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title={lang === 'vi' ? 'Lập Báo Giá Theo Từng Bước' : 'Step-by-Step Quotation Builder'}
      maxWidthClass="max-w-5xl"
    >
      <form onSubmit={handleSubmit} className="space-y-5 text-xs">
        {/* Stepper Bar */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {stepDefs.map((s) => {
            const Icon = s.icon;
            const active = step === s.id;
            const completed = step > s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => goToStep(s.id)}
                className={`flex items-center gap-2 p-2.5 rounded-xl border text-left transition cursor-pointer touch-manipulation ${
                  active
                    ? 'border-blue-500 bg-blue-600/10 text-blue-700 dark:text-blue-300'
                    : completed
                    ? 'border-emerald-500/40 bg-emerald-500/8 text-emerald-700 dark:text-emerald-300'
                    : 'border-slate-200 dark:border-slate-800 text-slate-500 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <span
                  className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 font-mono text-[11px] font-bold ${
                    active
                      ? 'bg-blue-600 text-white'
                      : completed
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {completed ? <Check className="w-3.5 h-3.5" /> : s.id}
                </span>
                <span className="min-w-0">
                  <span className="hidden sm:flex items-center gap-1 font-semibold truncate">
                    <Icon className="w-3 h-3 shrink-0" />
                    <span className="truncate">{lang === 'vi' ? s.labelVi : s.labelEn}</span>
                  </span>
                  <span className="sm:hidden font-semibold truncate block">
                    {lang === 'vi' ? s.labelVi : s.labelEn}
                  </span>
                </span>
              </button>
            );
          })}
        </div>

        {stepError && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{stepError}</span>
          </div>
        )}

        {/* STEP 1: Customer, Quoter, Commodity, HS Code, Route */}
        {step === 1 && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Customer card */}
              <div className="p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 space-y-3">
                <p className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Package className="w-3.5 h-3.5 text-blue-600" />
                  {lang === 'vi' ? '1. Thông tin khách hàng' : '1. Customer Information'}
                </p>
                <div>
                  <label className="block font-semibold mb-1">{lang === 'vi' ? 'Khách hàng *' : 'Customer *'}</label>
                  <select
                    value={customerId}
                    onChange={(e) => handleCustomerChange(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                  >
                    {state.customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.companyName} ({c.code})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">{lang === 'vi' ? 'Người liên hệ (PIC)' : 'Contact Person'}</label>
                    <input
                      value={customerContactName}
                      onChange={(e) => setCustomerContactName(e.target.value)}
                      placeholder={lang === 'vi' ? 'Tên người nhận báo giá' : 'PIC name'}
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">{lang === 'vi' ? 'Điện thoại khách' : 'Customer Phone'}</label>
                    <input
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="+84 ..."
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Email</label>
                  <input
                    type="email"
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                    placeholder="contact@company.com"
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                  />
                </div>
              </div>

              {/* Quoter card */}
              <div className="p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 space-y-3">
                <p className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <UserCheck className="w-3.5 h-3.5 text-emerald-600" />
                  {lang === 'vi' ? '2. Thông tin người báo giá' : '2. Quoter / Sales Representative'}
                </p>
                <div>
                  <label className="block font-semibold mb-1">{lang === 'vi' ? 'Chọn nhân viên báo giá' : 'Select Staff'}</label>
                  <select
                    value={quoterId}
                    onChange={(e) => handleQuoterChange(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                  >
                    {state.users.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name} — {u.title}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">{lang === 'vi' ? 'Tên hiển thị *' : 'Display Name *'}</label>
                    <input
                      value={quoterName}
                      onChange={(e) => setQuoterName(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">{lang === 'vi' ? 'SĐT / Zalo' : 'Phone'}</label>
                    <input
                      value={quoterPhone}
                      onChange={(e) => setQuoterPhone(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">Email</label>
                  <input
                    type="email"
                    value={quoterEmail}
                    onChange={(e) => setQuoterEmail(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                  />
                </div>
              </div>
            </div>

            {/* Commodity & HS Code + Route */}
            <div className="p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 space-y-3">
              <p className="font-bold text-slate-900 dark:text-white">
                {lang === 'vi' ? '3. Hàng hóa, mã HS & Tuyến vận chuyển' : '3. Commodity, HS Code & Routing'}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-semibold mb-1">{lang === 'vi' ? 'Tên hàng hóa *' : 'Commodity / Goods Description *'}</label>
                  <input
                    value={commodity}
                    onChange={(e) => setCommodity(e.target.value)}
                    placeholder={lang === 'vi' ? 'VD: Đồ gỗ nội thất xuất khẩu, linh kiện điện tử...' : 'e.g. Wooden furniture, electronic components...'}
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">{lang === 'vi' ? 'Mã HS (HS Code)' : 'HS Code'}</label>
                  <input
                    value={hsCode}
                    onChange={(e) => setHsCode(e.target.value)}
                    placeholder="VD: 9403.60.90"
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block font-semibold mb-1">{lang === 'vi' ? 'Phương thức' : 'Mode'}</label>
                  <select
                    value={mode}
                    onChange={(e) => setMode(e.target.value as TransportMode)}
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                  >
                    {MODES.map((m) => (
                      <option key={m.id} value={m.id}>{lang === 'vi' ? m.labelVi : m.labelEn}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">Incoterm</label>
                  <select
                    value={incoterm}
                    onChange={(e) => setIncoterm(e.target.value as Quotation['incoterm'])}
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono"
                  >
                    {INCOTERMS.map((inc) => (
                      <option key={inc} value={inc}>{inc}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">
                    {lang === 'vi' ? 'POL — Cảng đi *' : 'POL *'}
                  </label>
                  <SmartPortPicker
                    value={pol}
                    onChange={setPol}
                    modeFilter={mode === 'TRUCKING' ? 'ALL' : 'SEA'}
                    placeholder={lang === 'vi' ? 'VD: VNSGN, Cát Lái, Hải Phòng...' : 'e.g. VNSGN, Hai Phong...'}
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">
                    {lang === 'vi' ? 'POD — Cảng đến *' : 'POD *'}
                  </label>
                  <SmartPortPicker
                    value={pod}
                    onChange={setPod}
                    modeFilter={mode === 'TRUCKING' ? 'ALL' : 'SEA'}
                    placeholder={lang === 'vi' ? 'VD: USLAX, Rotterdam, Busan...' : 'e.g. USLAX, Rotterdam...'}
                  />
                </div>
              </div>

              {(pol.trim() || pod.trim()) && (
                <div className="p-3 rounded-xl bg-blue-50/65 dark:bg-blue-950/25 border border-blue-200/80 dark:border-blue-900/50 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                      <p className="font-bold text-slate-900 dark:text-white text-[11.5px]">
                        {lang === 'vi'
                          ? `Kho giá khớp tên cảng (${portLookupRates.length})`
                          : `Matching Rate Bank Entries (${portLookupRates.length})`}
                      </p>
                    </div>
                    <span className="text-[10.5px] text-slate-500">
                      {lang === 'vi'
                        ? 'Hỗ trợ gõ tiếng Việt, tên viết tắt hoặc mã cảng'
                        : 'Search by port name, alias, or UN/LOCODE'}
                    </span>
                  </div>

                  {portLookupRates.length === 0 ? (
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 py-1">
                      {lang === 'vi'
                        ? 'Chưa có biểu giá khớp tuyến này trong Kho giá. Nhờ Pricing tải file báo giá cũ (PDF/Ảnh/CSV) vào mục Kho giá & AI để bóc tách tự động.'
                        : 'No saved rates match these ports yet. Pricing can upload an old quote file via AI inside Rate Bank to populate it.'}
                    </p>
                  ) : (
                    <div className="space-y-1.5 max-h-56 overflow-y-auto pr-0.5">
                      {portLookupRates.slice(0, 6).map((rate) => {
                        const isPicked = selectedRateId === rate.id;
                        const todayIso = new Date().toISOString().slice(0, 10);
                        const isExpired = Boolean(rate.validTo && rate.validTo < todayIso);
                        return (
                          <div
                            key={rate.id}
                            className={`flex flex-wrap items-center justify-between gap-2 p-2 rounded-lg border transition ${
                              isPicked
                                ? 'bg-blue-100/80 dark:bg-blue-900/40 border-blue-400 dark:border-blue-600'
                                : 'bg-white/90 dark:bg-slate-950/75 border-slate-200/80 dark:border-slate-800 hover:border-blue-300'
                            }`}
                          >
                            <div className="min-w-[180px] flex-1">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                <span className="font-bold text-slate-900 dark:text-white">{rate.carrierName}</span>
                                <span className="text-[11px] font-semibold text-blue-700 dark:text-blue-400 tabular-nums">
                                  {formatPortLabel(rate.pol)} → {formatPortLabel(rate.pod)}
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10.5px] text-slate-500 tabular-nums">
                                <span>
                                  {rate.mode}{rate.containerType ? ` · ${rate.containerType}` : ''}
                                </span>
                                <span>TT {rate.transitDays}d</span>
                                {rate.localCharges.length > 0 && (
                                  <span>{rate.localCharges.length} local charge</span>
                                )}
                                <span className={isExpired ? 'text-amber-700 dark:text-amber-400 font-semibold' : ''}>
                                  {lang === 'vi' ? 'Hiệu lực' : 'Valid'}: {rate.validTo}
                                  {isExpired ? (lang === 'vi' ? ' (hết hạn)' : ' (expired)') : ''}
                                </span>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                                {rate.baseBuyRate.toLocaleString()} {rate.currency}
                              </span>
                              <button
                                type="button"
                                onClick={() => applyRateCard(rate)}
                                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                                  isPicked
                                    ? 'bg-emerald-600 text-white'
                                    : 'bg-blue-600 hover:bg-blue-700 text-white'
                                }`}
                              >
                                {isPicked ? <Check className="w-3 h-3" /> : <Wand2 className="w-3 h-3" />}
                                {isPicked
                                  ? lang === 'vi' ? 'Đã áp dụng' : 'Applied'
                                  : lang === 'vi' ? 'Trích xuất giá' : 'Extract Rate'}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold mb-1">
                    {lang === 'vi' ? 'Hãng tàu' : 'Ocean Carrier'}
                  </label>
                  <select
                    value={carrierName}
                    onChange={(e) => setCarrierName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                  >
                    {state.carriers
                      .filter((c) => c.type === 'OCEAN')
                      .map((c) => (
                        <option key={c.id} value={c.name}>
                          {c.code} · {c.name}
                        </option>
                      ))}
                  </select>
                </div>

                {mode === 'OCEAN_FCL' || mode === 'TRUCKING' || mode === 'INLAND' ? (
                  <div>
                    <label className="block font-semibold mb-1">{lang === 'vi' ? 'Loại & Số lượng Cont' : 'Container Mix'}</label>
                    <div className="flex gap-2">
                      <select
                        value={containerType}
                        onChange={(e) => setContainerType(e.target.value as ContainerType)}
                        className="flex-1 px-2.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono"
                      >
                        {CONTAINER_TYPES.map((t) => (
                          <option key={t} value={t}>{t}</option>
                        ))}
                      </select>
                      <input
                        type="number"
                        min={1}
                        value={containerQty}
                        onChange={(e) => setContainerQty(Math.max(1, Number(e.target.value) || 1))}
                        className="w-20 px-2.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-right"
                      />
                    </div>
                  </div>
                ) : mode === 'OCEAN_LCL' ? (
                  <div>
                    <label className="block font-semibold mb-1">{lang === 'vi' ? 'Thể tích (CBM)' : 'Volume (CBM)'}</label>
                    <input
                      type="number"
                      min={1}
                      step="0.5"
                      value={volumeCbm}
                      onChange={(e) => setVolumeCbm(Math.max(1, Number(e.target.value) || 1))}
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-right"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block font-semibold mb-1">{lang === 'vi' ? 'Trọng lượng tính cước (KG)' : 'Chargeable Weight (KG)'}</label>
                    <input
                      type="number"
                      min={1}
                      value={chargeableWeightKg}
                      onChange={(e) => setChargeableWeightKg(Math.max(1, Number(e.target.value) || 1))}
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-right"
                    />
                  </div>
                )}

                <div>
                  <label className="block font-semibold mb-1">{lang === 'vi' ? 'Thời gian vận chuyển (ngày)' : 'Transit Time (days)'}</label>
                  <input
                    type="number"
                    min={1}
                    value={transitDays}
                    onChange={(e) => setTransitDays(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-right"
                  />
                </div>
              </div>

              {/* Multi-POL / Multi-POD Additional Routes */}
              <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-bold text-slate-900 dark:text-white text-[12px]">
                      {lang === 'vi'
                        ? `Báo giá nhiều POL / POD trong cùng báo giá (${1 + extraRoutes.length} tuyến)`
                        : `Multi-POL / Multi-POD Lanes (${1 + extraRoutes.length} routes)`}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {lang === 'vi'
                        ? `${new Set([pol.trim().toUpperCase(), ...extraRoutes.map((r) => r.pol.trim().toUpperCase())].filter(Boolean)).size} POL · ${new Set([pod.trim().toUpperCase(), ...extraRoutes.map((r) => r.pod.trim().toUpperCase())].filter(Boolean)).size} POD`
                        : `${new Set([pol.trim().toUpperCase(), ...extraRoutes.map((r) => r.pol.trim().toUpperCase())].filter(Boolean)).size} POL · ${new Set([pod.trim().toUpperCase(), ...extraRoutes.map((r) => r.pod.trim().toUpperCase())].filter(Boolean)).size} POD`}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const baseBuy = freightLines[0]?.unitBuy ?? 2500;
                      const baseSell = freightLines[0]?.unitSell ?? Math.round(baseBuy * (1 + markupPct / 100));
                      setExtraRoutes((prev) => [
                        ...prev,
                        {
                          id: `er-${Date.now()}-${prev.length}`,
                          pol: pol || 'VNHPH',
                          pod: pod || 'USLGB',
                          carrierName,
                          transitDays,
                          containerType,
                          containerQty,
                          unitBuy: baseBuy,
                          unitSell: baseSell,
                          currency: freightLines[0]?.currency || 'USD',
                        },
                      ]);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold cursor-pointer transition"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {lang === 'vi' ? 'Thêm tuyến POL / POD' : 'Add POL / POD Lane'}
                  </button>
                </div>

                {extraRoutes.map((er, idx) => {
                  const updateEr = (patch: Partial<ExtraRouteDraft>) =>
                    setExtraRoutes((prev) => prev.map((item) => (item.id === er.id ? { ...item, ...patch } : item)));
                  const matchBest = () => {
                    const hits = filterRatesByPorts(state.rates, er.pol, er.pod, mode);
                    const hit = hits[0];
                    if (hit) {
                      updateEr({
                        carrierName: hit.carrierName,
                        transitDays: hit.transitDays || er.transitDays,
                        unitBuy: hit.baseBuyRate,
                        unitSell: hit.baseSellRate ?? Math.round(hit.baseBuyRate * (1 + markupPct / 100)),
                        currency: hit.currency,
                      });
                    }
                  };
                  return (
                    <div
                      key={er.id}
                      className="p-3 rounded-xl bg-white/85 dark:bg-slate-950/65 border border-slate-200/85 dark:border-slate-800 space-y-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-bold text-blue-700 dark:text-blue-400">
                          {lang === 'vi' ? `Tuyến #${idx + 2}` : `Lane #${idx + 2}`}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={matchBest}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 text-[10.5px] font-semibold cursor-pointer hover:bg-blue-100"
                            title={lang === 'vi' ? 'Tìm và trích xuất giá từ kho Pricing' : 'Extract rate from Pricing'}
                          >
                            <Wand2 className="w-3 h-3" />
                            {lang === 'vi' ? 'Lấy giá Pricing' : 'Pull Rate'}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setExtraRoutes((prev) => [
                                ...prev,
                                { ...er, id: `er-${Date.now()}-${prev.length}` },
                              ])
                            }
                            className="p-1 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            title={lang === 'vi' ? 'Nhân bản tuyến' : 'Duplicate lane'}
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setExtraRoutes((prev) => prev.filter((item) => item.id !== er.id))}
                            className="p-1 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                            title={lang === 'vi' ? 'Xóa tuyến' : 'Remove lane'}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                        <div>
                          <label className="block text-[10px] text-slate-500 mb-0.5">POL *</label>
                          <SmartPortPicker
                            value={er.pol}
                            onChange={(v) => updateEr({ pol: v })}
                            modeFilter={mode === 'TRUCKING' ? 'ALL' : 'SEA'}
                            placeholder="VNHPH"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-slate-500 mb-0.5">POD *</label>
                          <SmartPortPicker
                            value={er.pod}
                            onChange={(v) => updateEr({ pod: v })}
                            modeFilter={mode === 'TRUCKING' ? 'ALL' : 'SEA'}
                            placeholder="USLGB"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-slate-500 mb-0.5">{lang === 'vi' ? 'Hãng tàu' : 'Carrier'}</label>
                          <select
                            value={er.carrierName}
                            onChange={(e) => updateEr({ carrierName: e.target.value })}
                            className="w-full px-2 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px]"
                          >
                            {state.carriers
                              .filter((c) => c.type === 'OCEAN')
                              .map((c) => (
                                <option key={c.id} value={c.name}>
                                  {c.code} · {c.name}
                                </option>
                              ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-[10px] text-slate-500 mb-0.5">{lang === 'vi' ? 'Cont / SL' : 'Cont / Qty'}</label>
                          <div className="flex gap-1">
                            <select
                              value={er.containerType}
                              onChange={(e) => updateEr({ containerType: e.target.value as ContainerType })}
                              className="flex-1 min-w-0 px-1.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-mono"
                            >
                              {CONTAINER_TYPES.map((t) => (
                                <option key={t} value={t}>{t}</option>
                              ))}
                            </select>
                            <input
                              type="number"
                              min={1}
                              value={er.containerQty}
                              onChange={(e) => updateEr({ containerQty: Math.max(1, Number(e.target.value) || 1) })}
                              className="w-12 px-1.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-mono text-right tabular-nums"
                            />
                          </div>
                        </div>
                        <div>
                          <label className="block text-[10px] text-slate-500 mb-0.5">Buy ({er.currency})</label>
                          <input
                            type="number"
                            min={0}
                            value={er.unitBuy}
                            onChange={(e) => updateEr({ unitBuy: Math.max(0, Number(e.target.value) || 0) })}
                            className="w-full px-2 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-mono text-right tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-slate-500 mb-0.5">Sell ({er.currency})</label>
                          <input
                            type="number"
                            min={0}
                            value={er.unitSell}
                            onChange={(e) => updateEr({ unitSell: Math.max(0, Number(e.target.value) || 0) })}
                            className="w-full px-2 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-mono font-bold text-blue-700 dark:text-blue-400 text-right tabular-nums"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* STEP 2: Pricing & Auto % Profit */}
        {step === 2 && (
          <div className="space-y-4">
            {/* Quick Rate Card Picker + Markup helper */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 p-3 rounded-xl bg-slate-50/70 dark:bg-slate-900/50 border border-slate-200/80 dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className="font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1 shrink-0">
                  <Sparkles className="w-3.5 h-3.5 text-blue-600" />
                  {lang === 'vi' ? 'Lấy giá từ hệ thống:' : 'Load Rate Card:'}
                </span>
                {matchedRates.length > 0 ? (
                  matchedRates.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => applyRateCard(r)}
                      className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-mono transition cursor-pointer ${
                        selectedRateId === r.id
                          ? 'border-blue-500 bg-blue-600/12 text-blue-700 dark:text-blue-300 font-semibold'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-blue-400'
                      }`}
                    >
                      {r.code} · {r.carrierName} (${r.baseBuyRate})
                    </button>
                  ))
                ) : (
                  <span className="text-[11px] text-slate-500">
                    {lang === 'vi' ? `Không có biểu giá sẵn cho ${pol}→${pod}, bạn có thể nhập trực tiếp bên dưới.` : `No rate card for ${pol}→${pod}; enter lines directly below.`}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <span className="text-[11px] text-slate-500">{lang === 'vi' ? 'Áp nhanh % Sell:' : 'Quick markup:'}</span>
                {[10, 15, 20].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => applyMarkupToFreightLines(pct)}
                    className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[11px] hover:border-blue-500 hover:text-blue-600 cursor-pointer"
                  >
                    +{pct}%
                  </button>
                ))}
              </div>
            </div>

            {/* Toggleable Trucking (Inland Haulage) Section */}
            <div
              className={`rounded-xl border transition-colors ${
                truckingEnabled
                  ? 'bg-amber-50/70 dark:bg-amber-950/25 border-amber-300/80 dark:border-amber-800/70'
                  : 'bg-slate-50/60 dark:bg-slate-900/40 border-slate-200/80 dark:border-slate-800'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2.5 p-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                      truckingEnabled
                        ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                        : 'bg-slate-200/70 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    <Truck className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
                      <span>{lang === 'vi' ? 'Phần Trucking (Kéo container nội địa)' : 'Trucking (Inland Haulage)'}</span>
                      {truckingEnabled && (
                        <span className="font-mono text-[10.5px] font-semibold text-amber-700 dark:text-amber-300">
                          {freightLines.filter(isTruckingAutoLine).length}{' '}
                          {lang === 'vi' ? 'dòng' : 'line(s)'}
                        </span>
                      )}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {truckingEnabled
                        ? lang === 'vi'
                          ? 'Đang bật — Chọn tỉnh/cảng để tự tính cước kéo, LOLO, BOT và hạ tầng.'
                          : 'Enabled — Pick province/hub to auto-add haulage, LOLO, toll, and infra.'
                        : lang === 'vi'
                        ? 'Đang tắt — Bật khi cần gộp thêm cước kéo container / xe tải vào báo giá.'
                        : 'Off — Enable to include inland trucking charges in this quotation.'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={truckingEnabled}
                  onClick={() => handleToggleTrucking(!truckingEnabled)}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                    truckingEnabled ? 'bg-amber-500' : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                >
                  <span className="sr-only">
                    {lang === 'vi' ? 'Bật hoặc tắt phần Trucking' : 'Toggle Trucking section'}
                  </span>
                  <span
                    className={`inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow transition-transform ${
                      truckingEnabled ? 'translate-x-5.5' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              {truckingEnabled && (
                <div className="px-3 pb-3 pt-2 border-t border-amber-200/70 dark:border-amber-900/40 space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-amber-800 dark:text-amber-300 shrink-0">
                      {lang === 'vi' ? 'Chọn tuyến Trucking theo tỉnh → Cảng:' : 'Select province → Port route:'}
                    </span>
                    <select
                      defaultValue=""
                      onChange={(e) => {
                        const idx = Number(e.target.value);
                        if (e.target.value === '' || Number.isNaN(idx)) return;
                        appendProvinceTruckingLines(idx, containerType, containerQty);
                        e.target.value = '';
                      }}
                      className="sm:max-w-xs w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-amber-300/80 dark:border-amber-800 text-[11px]"
                    >
                      <option value="">{lang === 'vi' ? '— Chọn tỉnh → Cảng —' : '— Select province → Port —'}</option>
                      {VIETNAM_PROVINCE_TRUCKING_RATES.map((row, idx) => (
                        <option key={`${row.province}-${row.hub}`} value={idx}>
                          {row.province} → {row.hub} ({containerType === '20DC' ? `${row.rate20dcKvnd.toLocaleString()}k` : `${row.rate40hcKvnd.toLocaleString()}k`})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[10.5px] text-amber-800/80 dark:text-amber-300/80">
                      {lang === 'vi' ? 'Phụ phí Trucking nhanh:' : 'Quick trucking fees:'}
                    </span>
                    {[
                      { code: 'FUEL', desc: 'Phụ phí nhiên liệu (Dầu DO)', buy: 420000, sell: 550000 },
                      { code: 'WAIT', desc: 'Phụ phí chờ xe (Detention)', buy: 150000, sell: 220000 },
                      { code: 'CHAS', desc: 'Phí lưu moóc / Rơ-moóc', buy: 350000, sell: 450000 },
                      { code: 'LOLO', desc: 'Nâng hạ container (LOLO)', buy: 850000, sell: 1050000 },
                      { code: 'INFRA', desc: 'Phí cơ sở hạ tầng cảng biển', buy: 500000, sell: 500000 },
                    ].map((fee) => (
                      <button
                        key={fee.code}
                        type="button"
                        onClick={() =>
                          setFreightLines((prev) => [
                            ...prev,
                            {
                              id: `trkopt-${fee.code.toLowerCase()}-${Date.now()}`,
                              code: fee.code,
                              description: fee.desc,
                              basis: 'PER_CONTAINER',
                              quantity: Math.max(1, containerQty),
                              currency: 'VND',
                              unitBuy: fee.buy,
                              unitSell: fee.sell,
                              category: 'FREIGHT',
                            },
                          ])
                        }
                        className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-amber-300/70 dark:border-amber-800/70 text-[10.5px] font-semibold text-amber-900 dark:text-amber-200 hover:bg-amber-100/70 dark:hover:bg-amber-900/40 cursor-pointer"
                      >
                        + {fee.code}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {renderLineEditor(freightLines, setFreightLines, 'FREIGHT')}

            {/* Discount & Overhead + Dedicated Auto % Profit Box */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
              <div className="lg:col-span-5 p-3 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">{lang === 'vi' ? 'Chiết khấu' : 'Discount'}</label>
                  <div className="flex gap-1.5">
                    <select
                      value={discountType}
                      onChange={(e) => setDiscountType(e.target.value as 'PERCENT' | 'FIXED_USD')}
                      className="px-1.5 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[11px]"
                    >
                      <option value="PERCENT">%</option>
                      <option value="FIXED_USD">$</option>
                    </select>
                    <input
                      type="number"
                      min={0}
                      step="0.5"
                      value={discountValue}
                      onChange={(e) => setDiscountValue(Math.max(0, Number(e.target.value) || 0))}
                      className="w-full px-2.5 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-right"
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-semibold mb-1">{lang === 'vi' ? 'Chi phí QL (USD)' : 'Overhead (USD)'}</label>
                  <input
                    type="number"
                    min={0}
                    value={overheadUsd}
                    onChange={(e) => setOverheadUsd(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full px-2.5 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-right"
                  />
                </div>
              </div>

              {/* Prominent Auto % Profit Display Box */}
              <div className="lg:col-span-7 p-3.5 rounded-xl border border-blue-200 dark:border-blue-900/60 bg-gradient-to-r from-blue-50/80 via-white to-emerald-50/60 dark:from-blue-950/35 dark:via-slate-900 dark:to-emerald-950/25 grid grid-cols-2 sm:grid-cols-4 gap-3 items-center">
                <div>
                  <p className="text-[10.5px] text-slate-500">{lang === 'vi' ? 'Cước Buy (USD)' : 'Freight Buy'}</p>
                  <p className="font-mono font-bold text-slate-900 dark:text-white text-sm tabular-nums">
                    ${freightOnlyFinancials.totalBuyUsd.toLocaleString()}
                  </p>
                </div>
                <div>
                  <p className="text-[10.5px] text-slate-500">{lang === 'vi' ? 'Cước Sell (USD)' : 'Freight Sell'}</p>
                  <p className="font-mono font-bold text-blue-700 dark:text-blue-400 text-sm tabular-nums">
                    ${freightOnlyFinancials.netSellUsd.toLocaleString()}
                  </p>
                </div>
                <div className="px-2.5 py-1.5 rounded-lg bg-white/85 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800">
                  <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-wide">
                    {lang === 'vi' ? '% Profit (GP)' : 'Auto % Profit'}
                  </p>
                  <p className={`font-mono font-bold text-lg leading-tight tabular-nums ${profitTone}`}>
                    {previewFinancials.grossMarginPct.toFixed(1)}%
                  </p>
                  <p className="text-[10px] font-mono text-slate-500">
                    GP ${previewFinancials.grossProfitUsd.toLocaleString()}
                  </p>
                </div>
                <div className="px-2.5 py-1.5 rounded-lg bg-white/85 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800">
                  <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-wide">
                    {lang === 'vi' ? '% Net Profit' : 'Net % Profit'}
                  </p>
                  <p className={`font-mono font-bold text-lg leading-tight tabular-nums ${profitTone}`}>
                    {previewFinancials.netMarginPct.toFixed(1)}%
                  </p>
                  <p className="text-[10px] font-mono text-slate-500">
                    Net ${previewFinancials.netProfitUsd.toLocaleString()}
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* STEP 3: Local Charges (Extract from Pricing DB OR Manual Entry by Sales) */}
        {step === 3 && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40">
              <div className="space-y-1">
                <p className="font-bold text-slate-900 dark:text-white">
                  {lang === 'vi' ? 'Nguồn dữ liệu Local Charge' : 'Local Charge Source'}
                </p>
                <p className="text-[11px] text-slate-500">
                  {localChargeMode === 'AUTO'
                    ? activeAutoRate
                      ? lang === 'vi'
                        ? `Đang trích xuất từ kho Pricing: ${activeAutoRate.code} (${activeAutoRate.carrierName} · ${activeAutoRate.pol} → ${activeAutoRate.pod}).`
                        : `Extracted from Pricing rate card ${activeAutoRate.code} (${activeAutoRate.carrierName}).`
                      : lang === 'vi'
                      ? `Đang áp dụng bộ Local Charge tiêu chuẩn cho phương thức ${mode}.`
                      : `Using standard preset local charges for ${mode}.`
                    : lang === 'vi'
                    ? 'Nhân viên Sale có thể nhập thủ công từng dòng hoặc trích xuất từ kho Pricing rồi chỉnh sửa.'
                    : 'Sales can enter charges manually or import from Pricing DB and customize.'}
                </p>
              </div>

              <div className="inline-flex p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800 gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setLocalChargeMode('AUTO')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold transition cursor-pointer touch-manipulation ${
                    localChargeMode === 'AUTO'
                      ? 'bg-white dark:bg-slate-950 text-blue-700 dark:text-blue-400 shadow-sm'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Database className="w-3.5 h-3.5" />
                  {lang === 'vi' ? 'Kho Pricing' : 'Pricing DB'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (localChargeMode === 'AUTO') {
                      setManualLocalLines(autoLocalLines.map((l, idx) => ({ ...l, id: `lc-m-${Date.now()}-${idx}` })));
                    }
                    setLocalChargeMode('MANUAL');
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold transition cursor-pointer touch-manipulation ${
                    localChargeMode === 'MANUAL'
                      ? 'bg-white dark:bg-slate-950 text-blue-700 dark:text-blue-400 shadow-sm'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  {lang === 'vi' ? 'Nhập thủ công' : 'Manual Entry'}
                </button>
              </div>
            </div>

            {localChargeMode === 'AUTO' ? (
              <div className="space-y-3">
                {/* Explicit Pricing Database Extractor */}
                {pricingLocalSourceRates.length > 0 && (
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2 p-2.5 rounded-xl bg-blue-50/70 dark:bg-blue-950/25 border border-blue-200/80 dark:border-blue-900/50">
                    <span className="text-[11px] font-semibold text-blue-800 dark:text-blue-300 flex items-center gap-1.5 shrink-0">
                      <Database className="w-3.5 h-3.5" />
                      {lang === 'vi' ? 'Trích xuất từ kho Pricing:' : 'Extract from Pricing DB:'}
                    </span>
                    <select
                      value={pricingLocalSourceRateId}
                      onChange={(e) => setPricingLocalSourceRateId(e.target.value)}
                      className="flex-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800 text-[11px]"
                    >
                      <option value="">
                        {lang === 'vi' ? '— Tự chọn biểu giá khớp nhất —' : '— Auto-match best rate card —'}
                      </option>
                      {pricingLocalSourceRates.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.code} · {r.carrierName} · {r.pol} → {r.pod} ({r.localCharges.length} phí)
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {renderLineEditor(autoLocalLines, () => {}, 'LOCAL', true)}
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                  <button
                    type="button"
                    onClick={() => {
                      const sizeKey: '20DC' | '40HC' = containerType === '20DC' ? '20DC' : '40HC';
                      const lines = buildCarrierLocalChargeLines(carrierName, sizeKey).map((l, idx) => ({
                        ...l,
                        id: `lc-car-${Date.now()}-${idx}`,
                        quantity: l.basis === 'PER_CONTAINER' ? Math.max(1, containerQty) : 1,
                        category: 'LOCAL' as const,
                      }));
                      setManualLocalLines(lines);
                      setLocalChargeMode('MANUAL');
                    }}
                    className="inline-flex items-center gap-1.5 font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    {lang === 'vi'
                      ? `Nạp Local Charge chuẩn của ${carrierName}`
                      : `Load benchmark Local Charges for ${carrierName}`}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setManualLocalLines(autoLocalLines.map((l, idx) => ({ ...l, id: `lc-m-${Date.now()}-${idx}` })));
                      setLocalChargeMode('MANUAL');
                    }}
                    className="font-semibold text-slate-700 dark:text-slate-300 hover:underline cursor-pointer"
                  >
                    {lang === 'vi' ? 'Chuyển sang Nhập thủ công để chỉnh sửa →' : 'Copy to Manual mode to edit →'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-slate-500 mr-1">{lang === 'vi' ? 'Thêm nhanh:' : 'Quick add:'}</span>
                    {QUICK_LOCAL_PRESETS.map((p) => (
                      <button
                        key={p.code}
                        type="button"
                        onClick={() =>
                          setManualLocalLines((prev) => [
                            ...prev,
                            {
                              id: `lc-q-${Date.now()}-${p.code}`,
                              code: p.code,
                              description: p.description,
                              basis: p.basis,
                              quantity: p.basis === 'PER_CONTAINER' ? Math.max(1, containerQty) : 1,
                              currency: p.currency,
                              unitBuy: p.unitBuy,
                              unitSell: p.unitSell,
                              category: 'LOCAL',
                            },
                          ])
                        }
                        className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[11px] hover:border-blue-500 hover:text-blue-600 cursor-pointer"
                      >
                        + {p.code}
                      </button>
                    ))}
                  </div>

                  {pricingLocalSourceRates.length > 0 && (
                    <select
                      defaultValue=""
                      onChange={(e) => {
                        const found = pricingLocalSourceRates.find((r) => r.id === e.target.value);
                        if (found) {
                          setManualLocalLines(
                            buildAutoLocalLinesFromRate(found, containerQty, chargeableQty).map((l, idx) => ({
                              ...l,
                              id: `lc-imp-${Date.now()}-${idx}`,
                            }))
                          );
                        }
                        e.target.value = '';
                      }}
                      className="sm:max-w-xs w-full px-2.5 py-1.5 rounded-lg bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 text-[11px] font-medium text-blue-800 dark:text-blue-200"
                    >
                      <option value="">
                        {lang === 'vi' ? '↓ Nạp từ kho Pricing để sửa...' : '↓ Import from Pricing DB...'}
                      </option>
                      {pricingLocalSourceRates.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.code} · {r.carrierName} ({r.localCharges.length} phí)
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                {renderLineEditor(manualLocalLines, setManualLocalLines, 'LOCAL')}
              </div>
            )}
          </div>
        )}

        {/* STEP 4: Validity, Payment Terms, Notes & Final Review */}
        {step === 4 && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-3 p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40">
                <div>
                  <label className="block font-semibold mb-1">{lang === 'vi' ? 'Hiệu lực báo giá đến ngày *' : 'Valid Until *'}</label>
                  <input
                    type="date"
                    value={validUntil}
                    onChange={(e) => setValidUntil(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">{lang === 'vi' ? 'Ghi chú hiệu lực (Validity note)' : 'Validity Note'}</label>
                  <textarea
                    rows={2}
                    value={validityNote}
                    onChange={(e) => setValidityNote(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 resize-none"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">{lang === 'vi' ? 'Miễn lưu bãi / vỏ (Free time)' : 'Free Time (DEM/DET)'}</label>
                  <input
                    value={freeTime}
                    onChange={(e) => setFreeTime(e.target.value)}
                    placeholder="14 Days Combined"
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                  />
                </div>
              </div>

              <div className="space-y-3 p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40">
                <div>
                  <label className="block font-semibold mb-1">{lang === 'vi' ? 'Quy định thanh toán' : 'Payment Terms'}</label>
                  <textarea
                    rows={2}
                    value={paymentTerms}
                    onChange={(e) => setPaymentTerms(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 resize-none"
                  />
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {[
                      lang === 'vi' ? 'Trước khi lấy D/O & B/L' : 'Before B/L & D/O release',
                      lang === 'vi' ? 'Net 15 ngày' : 'Net 15 days',
                      lang === 'vi' ? 'Net 30 ngày' : 'Net 30 days',
                      lang === 'vi' ? '50% cọc / 50% trước giao hàng' : '50% deposit / 50% pre-delivery',
                    ].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setPaymentTerms(preset)}
                        className="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10.5px] text-slate-600 dark:text-slate-300 hover:border-blue-500 hover:text-blue-600 cursor-pointer"
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="block font-semibold mb-1">{lang === 'vi' ? 'Trạng thái khởi tạo' : 'Initial Status'}</label>
                  <select
                    value={initialStatus}
                    onChange={(e) => setInitialStatus(e.target.value as 'DRAFT' | 'SENT')}
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                  >
                    <option value="DRAFT">{lang === 'vi' ? 'Lưu bản nháp (Draft)' : 'Save as Draft'}</option>
                    <option value="SENT">{lang === 'vi' ? 'Gửi khách ngay (Sent)' : 'Mark as Sent Immediately'}</option>
                  </select>
                </div>
              </div>
            </div>

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                <label className="font-semibold">{lang === 'vi' ? 'Ghi chú & điều khoản loại trừ' : 'Additional Notes & Exclusions'}</label>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    lang === 'vi' ? 'Chưa bao gồm VAT' : 'Excludes VAT',
                    lang === 'vi' ? 'Chưa bao gồm bảo hiểm' : 'Excludes cargo insurance',
                    lang === 'vi' ? 'Chưa bao gồm phí kiểm hóa' : 'Excludes customs inspection',
                    lang === 'vi' ? 'Phụ phí thay đổi theo hãng tàu' : 'Subject to carrier surcharge changes',
                  ].map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() =>
                        setNotes((prev) =>
                          prev.includes(chip) ? prev : `${prev.trim() ? `${prev.trim()}\n` : ''}• ${chip}.`
                        )
                      }
                      className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-[10.5px] text-slate-600 dark:text-slate-300 hover:bg-blue-500/15 hover:text-blue-600 cursor-pointer"
                    >
                      + {chip}
                    </button>
                  ))}
                </div>
              </div>
              <textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
              />
            </div>

            {/* Final Summary Card */}
            <div className="p-3.5 rounded-xl bg-slate-100/80 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-[11.5px]">
              <div>
                <p className="text-slate-500">{lang === 'vi' ? 'Khách hàng' : 'Customer'}</p>
                <p className="font-bold text-slate-900 dark:text-white truncate">
                  {state.customers.find((c) => c.id === customerId)?.companyName || '-'}
                </p>
                {customerContactName && <p className="text-slate-500 truncate">{customerContactName}</p>}
              </div>
              <div>
                <p className="text-slate-500">{lang === 'vi' ? 'Người báo giá' : 'Quoter'}</p>
                <p className="font-bold text-slate-900 dark:text-white truncate">{quoterName}</p>
                <p className="text-slate-500 truncate font-mono">{quoterEmail}</p>
              </div>
              <div>
                <p className="text-slate-500">{lang === 'vi' ? 'Hàng hóa & HS Code' : 'Cargo & HS Code'}</p>
                <p className="font-bold text-slate-900 dark:text-white truncate">{commodity || '-'}</p>
                <p className="text-slate-500 font-mono">
                  {hsCode ? `HS: ${hsCode}` : lang === 'vi' ? 'Chưa nhập HS' : 'No HS Code'} · {pol} → {pod}
                </p>
              </div>
              <div>
                <p className="text-slate-500">{lang === 'vi' ? 'Cơ cấu dòng phí' : 'Charge Lines'}</p>
                <p className="font-semibold text-slate-900 dark:text-white">
                  {freightLines.length} Freight · {effectiveLocalLines.length} Local ({localChargeMode})
                </p>
                <p className="text-slate-500 font-mono">Valid: {validUntil}</p>
              </div>
            </div>
          </div>
        )}

        {/* Always-Visible Combined Profit Summary Bar */}
        <div className="p-3 sm:p-3.5 rounded-xl bg-slate-100/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-5 gap-3 font-mono">
          <div>
            <p className="text-[10.5px] font-sans text-slate-500">{lang === 'vi' ? 'Tổng Buy (USD)' : 'Total Buy (USD)'}</p>
            <p className="font-bold text-slate-900 dark:text-white tabular-nums">
              ${previewFinancials.totalBuyUsd.toLocaleString()}
            </p>
          </div>
          <div>
            <p className="text-[10.5px] font-sans text-slate-500">{lang === 'vi' ? 'Tổng Sell (USD)' : 'Net Sell (USD)'}</p>
            <p className="font-bold text-blue-700 dark:text-blue-400 tabular-nums">
              ${previewFinancials.netSellUsd.toLocaleString()}
            </p>
          </div>
          <div>
            <p className="text-[10.5px] font-sans text-slate-500">{lang === 'vi' ? '% Profit (GP)' : 'Gross Profit %'}</p>
            <p className={`font-bold text-sm tabular-nums ${profitTone}`}>
              {previewFinancials.grossMarginPct.toFixed(1)}%{' '}
              <span className="text-[11px] font-normal text-slate-500">
                (${previewFinancials.grossProfitUsd.toLocaleString()})
              </span>
            </p>
          </div>
          <div>
            <p className="text-[10.5px] font-sans text-slate-500">{lang === 'vi' ? 'Net Profit' : 'Net Profit'}</p>
            <p className="font-bold text-violet-700 dark:text-violet-400 tabular-nums">
              ${previewFinancials.netProfitUsd.toLocaleString()}{' '}
              <span className="text-[11px] font-normal">({previewFinancials.netMarginPct.toFixed(1)}%)</span>
            </p>
          </div>
          <div className="col-span-2 sm:col-span-1 flex items-center sm:items-start sm:flex-col justify-between gap-1">
            <p className="text-[10.5px] font-sans text-slate-500">{lang === 'vi' ? 'Đánh giá LN' : 'Margin Status'}</p>
            <StatusText
              label={
                previewFinancials.marginWatchFlagged
                  ? lang === 'vi' ? 'Cần lưu ý' : 'Margin Watch'
                  : lang === 'vi' ? 'Đạt mục tiêu' : 'On Target'
              }
              tone={previewFinancials.marginWatchFlagged ? 'warning' : 'success'}
            />
          </div>
        </div>

        {/* Navigation Footer */}
        <div className="flex items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-2">
            {step > 1 ? (
              <SecondaryButton type="button" onClick={() => goToStep((step - 1) as WizardStep)}>
                <ArrowLeft className="w-3.5 h-3.5" />
                {lang === 'vi' ? 'Quay lại' : 'Back'}
              </SecondaryButton>
            ) : (
              <SecondaryButton type="button" onClick={onClose}>
                {lang === 'vi' ? 'Hủy' : 'Cancel'}
              </SecondaryButton>
            )}
          </div>

          <div className="flex items-center gap-2">
            <span className="hidden sm:inline text-[11px] text-slate-500 font-mono">
              {lang === 'vi' ? `Bước ${step}/4` : `Step ${step}/4`}
            </span>
            {step < 4 ? (
              <PrimaryButton type="submit">
                {lang === 'vi' ? 'Tiếp theo' : 'Next'}
                <ArrowRight className="w-3.5 h-3.5" />
              </PrimaryButton>
            ) : (
              <PrimaryButton type="submit">
                <Check className="w-3.5 h-3.5" />
                {lang === 'vi' ? 'Hoàn tất & Lưu báo giá' : 'Save Quotation'}
              </PrimaryButton>
            )}
          </div>
        </div>
      </form>
    </ModalDialog>
  );
};
