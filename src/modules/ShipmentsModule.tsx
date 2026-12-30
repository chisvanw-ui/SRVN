import React, { useEffect, useMemo, useState } from 'react';
import {
  Ship,
  Truck,
  CheckCircle2,
  Circle,
  Plus,
  Search,
  Container,
  FileCheck2,
  KeyRound,
  Printer,
  CalendarClock,
  Navigation,
  PackageSearch,
  Pencil,
} from 'lucide-react';
import { useOs } from '../store/OsContext';
import { SailingSchedulePanel } from '../components/pricing/SailingSchedulePanel';
import { TrackingHubPanel, type TrackingMode } from '../components/tracking/TrackingHubPanel';
import { ShipmentOperationsModal } from '../components/shipments/ShipmentOperationsModal';
import { isShipmentBookingConfirmed } from '../domain/shipmentOperations';
import type { ContainerType, Shipment } from '../domain/types';
import {
  calculateShipmentReconciliation,
  formatDisplayMoney,
  validateContainerNumber,
} from '../domain/logisticsEngine';
import { canAccessSalesScopedRecord, getSalesScopeLabel } from '../domain/rbac';
import {
  GlassCard,
  ModalDialog,
  PrimaryButton,
  SecondaryButton,
  SectionHeader,
  SegmentedTabs,
  StatusText,
} from '../components/ui/GlassPrimitives';

export const ShipmentsModule: React.FC = () => {
  const {
    state,
    currentUser,
    lang,
    can,
    crm,
    isShipmentCloudConfirmed,
    updateShipmentOperations,
    advanceShipmentMilestone,
    updateShipmentActualCost,
    addContainerToShipment,
    createInvoiceForShipment,
    pushToast,
  } = useOs();

  const [selectedId, setSelectedId] = useState<string>('');
  const [search, setSearch] = useState('');
  const [detailTab, setDetailTab] = useState<'timeline' | 'containers' | 'reconcile' | 'docs'>('timeline');
  const [addCntOpen, setAddCntOpen] = useState(false);
  const [bookingModalOpen, setBookingModalOpen] = useState(false);
  const [operationsEditId, setOperationsEditId] = useState<string | null>(null);
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [trackingModalMode, setTrackingModalMode] = useState<TrackingMode | null>(null);

  const [cntForm, setCntForm] = useState({
    containerNo: '',
    sealNo: '',
    type: '40HC' as ContainerType,
    grossWeightKg: '',
    vgmKg: '',
    volumeCbm: '',
  });
  const pendingText = lang === 'vi' ? 'Chờ cập nhật' : 'Pending confirmation';

  const scopedShipments = useMemo(
    () => state.shipments.filter((s) => canAccessSalesScopedRecord(currentUser, s.salesOwnerId, state.users)),
    [currentUser, state.shipments, state.users]
  );

  const scopeLabel = useMemo(
    () => getSalesScopeLabel(currentUser, state.users, lang),
    [currentUser, lang, state.users]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedShipments.filter(
      (s) =>
        !q ||
        s.jobNo.toLowerCase().includes(q) ||
        s.bookingNo.toLowerCase().includes(q) ||
        s.customerName.toLowerCase().includes(q) ||
        s.mblOrMawb.toLowerCase().includes(q)
    );
  }, [scopedShipments, search]);

  const selected: Shipment | undefined = useMemo(
    () => scopedShipments.find((s) => s.id === selectedId) || filtered[0],
    [filtered, scopedShipments, selectedId]
  );
  useEffect(() => { setOperationsEditId(null); setBookingModalOpen(false); }, [selected?.id, crm.sessionKey]);
  const operationShipment = scopedShipments.find((shipment) => shipment.id === operationsEditId) || null;
  const bookingConfirmed = Boolean(selected && isShipmentBookingConfirmed(selected) && isShipmentCloudConfirmed(selected.id));

  const reconciliation = useMemo(
    () => (selected ? calculateShipmentReconciliation(selected, state.company.usdToCurrency) : null),
    [selected, state.company.usdToCurrency]
  );

  const linkedDocs = useMemo(
    () => (selected ? state.documents.filter((d) => d.linkedRef === selected.jobNo) : []),
    [selected, state.documents]
  );

  const handleAddContainer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    const normalized = cntForm.containerNo.trim().toUpperCase();
    if (!validateContainerNumber(normalized)) {
      pushToast({
        title: lang === 'vi' ? 'Số container không đúng chuẩn ISO 6346 (VD: MSCU4829104)' : 'Invalid ISO 6346 container number (e.g. MSCU4829104)',
        tone: 'error',
      });
      return;
    }
    if (selected.containers.some((container) => container.containerNo.trim().toUpperCase() === normalized)) {
      pushToast({ title: lang === 'vi' ? 'Số container này đã có trong lô hàng.' : 'This container is already registered on the shipment.', tone: 'error' });
      return;
    }
    if ([cntForm.grossWeightKg, cntForm.vgmKg, cntForm.volumeCbm].some((value) => !Number.isFinite(Number(value)) || Number(value) < 0)) {
      pushToast({ title: lang === 'vi' ? 'Trọng lượng và thể tích phải là số không âm.' : 'Weight and volume must be non-negative numbers.', tone: 'error' });
      return;
    }
    addContainerToShipment(selected.id, {
      id: `cnt-${Date.now()}`,
      containerNo: normalized,
      sealNo: cntForm.sealNo.trim().toUpperCase(),
      type: cntForm.type,
      grossWeightKg: Number(cntForm.grossWeightKg),
      vgmKg: Number(cntForm.vgmKg),
      volumeCbm: Number(cntForm.volumeCbm),
    });
    setAddCntOpen(false);
    setCntForm({ ...cntForm, containerNo: '', sealNo: '', grossWeightKg: '', vgmKg: '', volumeCbm: '' });
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title={lang === 'vi' ? 'Theo Dõi Lô Hàng & Booking' : 'Shipments, Bookings & Operations'}
        subtitle={
          lang === 'vi'
            ? `Theo dõi hành trình từ lúc đặt chỗ đến khi giao hàng, số container và chi phí thực tế · ${scopeLabel}.`
            : `Track booking confirmations, containers, ETD/ETA milestones, and actual shipment costs · ${scopeLabel}.`
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <SecondaryButton size="sm" onClick={() => setScheduleModalOpen(true)}>
              <CalendarClock className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              {lang === 'vi' ? 'Check lịch tàu' : 'Schedules'}
            </SecondaryButton>
            <SecondaryButton size="sm" onClick={() => setTrackingModalMode('vessel')}>
              <Navigation className="w-4 h-4 text-sky-600 dark:text-sky-400" />
              {lang === 'vi' ? 'Tracking tàu' : 'Vessel Track'}
            </SecondaryButton>
            <SecondaryButton size="sm" onClick={() => setTrackingModalMode('cargo')}>
              <PackageSearch className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              {lang === 'vi' ? 'Tracking hàng' : 'Cargo Track'}
            </SecondaryButton>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={lang === 'vi' ? 'Tìm Job No, B/L, Booking...' : 'Search Job No, B/L, Booking...'}
                className="pl-9 pr-4 py-2 rounded-xl text-xs glass-panel focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>
        }
      />

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Shipment List */}
        <GlassCard className="xl:col-span-4 overflow-hidden" padding="none">
          <div className="divide-y divide-slate-200/70 dark:divide-slate-800/80">
            {filtered.map((s) => {
              const fin = calculateShipmentReconciliation(s, state.company.usdToCurrency);
              const active = selected?.id === s.id;
              const Icon = s.mode === 'TRUCKING' || s.mode === 'INLAND' ? Truck : Ship;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSelectedId(s.id)}
                  className={`w-full text-left p-4 transition cursor-pointer ${
                    active ? 'bg-blue-50/75 dark:bg-blue-950/35' : 'hover:bg-slate-100/50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="tabular-nums break-all text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <Icon className="w-3.5 h-3.5 text-blue-600" /> {s.jobNo}
                    </span>
                    <StatusText
                      label={s.status}
                      tone={s.status === 'DELIVERED' || s.status === 'CLOSED' ? 'success' : 'info'}
                    />
                  </div>
                  <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {s.customerName}
                  </p>
                  <p className="mt-0.5 text-xs tabular-nums text-slate-500">
                    {s.pol} → {s.pod} · {s.carrierName}
                  </p>
                  <div className="mt-2 flex items-center justify-between text-[11px] tabular-nums">
                    <span className="text-slate-500">ETD {s.etd || '—'} · ETA {s.eta || '—'}</span>
                    <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                      GP {formatDisplayMoney(fin.actualGrossProfitUsd, state.company.displayCurrency, state.company.usdToCurrency)}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </GlassCard>

        {/* Shipment Operational Detail */}
        {selected && reconciliation && (
          <GlassCard className="xl:col-span-8 space-y-5" padding="lg">
            <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200/80 dark:border-slate-800">
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums text-slate-500">
                  <span className="break-all font-bold text-slate-900 dark:text-white">{selected.jobNo}</span>
                  <span>· BKG: {selected.bookingNo || pendingText}</span>
                  <span>· {selected.mode === 'TRUCKING' || selected.mode === 'INLAND' ? 'Phiếu xe' : 'MBL'}: {selected.mblOrMawb || pendingText}</span>
                </div>
                <h2 className="mt-1 text-lg font-bold text-slate-900 dark:text-white">
                  {selected.customerName}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {selected.carrierName} · {selected.vesselOrFlight || pendingText}{selected.voyageNo ? ` (${selected.voyageNo})` : ''} · {selected.pol} → {selected.pod} · {selected.incoterm}
                </p>
                <p className="mt-1 text-[11px] font-mono text-slate-400 flex items-center gap-1">
                  <KeyRound className="w-3 h-3" /> Idempotency Key: {selected.idempotencyKey}
                  {selected.sourceQuoteNo ? ` · Source: ${selected.sourceQuoteNo}` : ''}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {can('shipment:write') && <SecondaryButton size="sm" onClick={() => setOperationsEditId(selected.id)} data-testid="shipment-edit-operations">
                  <Pencil className="h-3.5 w-3.5" />{lang === 'vi' ? 'Thông tin vận hành' : 'Operational details'}
                </SecondaryButton>}
                <SecondaryButton size="sm" onClick={() => setBookingModalOpen(true)}>
                  <Printer className="w-3.5 h-3.5" />
                  {bookingConfirmed ? lang === 'vi' ? 'Xác nhận booking' : 'Booking confirmation' : lang === 'vi' ? 'Bản nháp booking' : 'Booking draft'}
                </SecondaryButton>
                {can('finance:write') && (
                  <SecondaryButton size="sm" onClick={() => createInvoiceForShipment(selected.id, 'AR')}>
                    {lang === 'vi' ? 'Xuất hóa đơn AR' : 'Issue AR Invoice'}
                  </SecondaryButton>
                )}
              </div>
            </div>

            {/* Summary Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div>
                <p className="text-slate-500">ETD / ETA</p>
                <p className="mt-1 font-mono font-bold text-slate-900 dark:text-white">
                  {selected.etd || pendingText} → {selected.eta || pendingText}
                </p>
              </div>
              <div>
                <p className="text-slate-500">{lang === 'vi' ? 'Sản lượng' : 'Volume'}</p>
                <p className="mt-1 font-mono font-bold text-slate-900 dark:text-white">
                  {selected.teu > 0 ? `${selected.teu} TEU (${selected.containers.length} cnt)` : `${selected.chargeableWeightKg.toLocaleString()} kg`}
                </p>
              </div>
              <div>
                <p className="text-slate-500">{lang === 'vi' ? 'Lợi nhuận thực tế' : 'Actual GP'}</p>
                <p className="mt-1 font-mono font-bold text-emerald-700 dark:text-emerald-400">
                  {formatDisplayMoney(reconciliation.actualGrossProfitUsd, state.company.displayCurrency, state.company.usdToCurrency)} ({reconciliation.grossMarginPct.toFixed(1)}%)
                </p>
              </div>
              <div>
                <p className="text-slate-500">{lang === 'vi' ? 'Chênh lệch dự toán' : 'Variance vs Quote'}</p>
                <p className={`mt-1 font-mono font-bold ${reconciliation.varianceUsd < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                  {reconciliation.varianceUsd >= 0 ? '+' : ''}
                  {formatDisplayMoney(reconciliation.varianceUsd, state.company.displayCurrency, state.company.usdToCurrency)}
                </p>
              </div>
            </div>

            <SegmentedTabs
              tabs={[
                { id: 'timeline', label: lang === 'vi' ? 'Tiến độ & Milestones' : 'Milestones' },
                { id: 'containers', label: `Containers (${selected.containers.length})` },
                { id: 'reconcile', label: lang === 'vi' ? 'Đối soát Buy/Sell' : 'Cost Reconciliation' },
                { id: 'docs', label: lang === 'vi' ? `Chứng từ (${linkedDocs.length})` : `Documents (${linkedDocs.length})` },
              ]}
              activeId={detailTab}
              onChange={(id) => setDetailTab(id as any)}
            />

            {detailTab === 'timeline' && (
              <div className="space-y-3">
                {selected.milestones.map((ms) => (
                  <div
                    key={ms.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3 border-b border-slate-200/70 dark:border-slate-800/80 last:border-0 text-xs"
                  >
                    <div className="flex items-start gap-3">
                      {ms.completed ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                      ) : (
                        <Circle className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                      )}
                      <div>
                        <p className="font-semibold text-slate-900 dark:text-white">{ms.label}</p>
                        <p className="text-[11px] text-slate-500 font-mono">
                          {ms.location} · Planned: {ms.plannedDate || pendingText}
                          {ms.actualDate ? ` · Actual: ${ms.actualDate}` : ''}
                        </p>
                        {ms.notes && <p className="text-[11px] text-amber-700 dark:text-amber-400 mt-0.5">{ms.notes}</p>}
                      </div>
                    </div>
                    {!ms.completed && can('shipment:write') && (
                      <SecondaryButton size="sm" onClick={() => advanceShipmentMilestone(selected.id, ms.id, ms.stage)}>
                        {lang === 'vi' ? 'Xác nhận hoàn tất' : 'Mark Complete'}
                      </SecondaryButton>
                    )}
                  </div>
                ))}
              </div>
            )}

            {detailTab === 'containers' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                    <Container className="w-4 h-4" />
                    {lang === 'vi' ? 'Danh sách Container & VGM (ISO 6346)' : 'Container & VGM Register'}
                  </p>
                  {can('shipment:write') && (
                    <PrimaryButton size="sm" onClick={() => {
                      setCntForm((prev) => ({ ...prev, type: selected.containers.find((container) => !container.containerNo.trim())?.type || prev.type }));
                      setAddCntOpen(true);
                    }}>
                      <Plus className="w-3.5 h-3.5" /> {lang === 'vi' ? 'Thêm Container' : 'Add Container'}
                    </PrimaryButton>
                  )}
                </div>
                {selected.containers.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4">
                    {lang === 'vi' ? 'Lô hàng LCL / hàng lẻ chưa gắn số container.' : 'LCL shipment does not have FCL containers.'}
                  </p>
                ) : (
                  <>
                    <div className="md:hidden space-y-2">
                      {selected.containers.map((c) => (
                        <div
                          key={`mc-${c.id}`}
                          className="p-3 rounded-xl bg-slate-50/80 dark:bg-white/[0.04] border border-slate-200/70 dark:border-white/[0.08] space-y-2 font-mono text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-slate-900 dark:text-white">{c.containerNo || pendingText}</span>
                            <span className="text-[11px] font-semibold text-[#2563EB] dark:text-[#60A5FA]">{c.type}</span>
                          </div>
                          <div className="grid grid-cols-3 gap-2 pt-1.5 border-t border-slate-200/60 dark:border-white/[0.07] text-[11px]">
                            <div>
                              <span className="block font-sans text-[10px] text-slate-400">Seal</span>
                              <span className="text-slate-700 dark:text-zinc-300">{c.sealNo || '—'}</span>
                            </div>
                            <div>
                              <span className="block font-sans text-[10px] text-slate-400">Gross / VGM</span>
                              <span className="text-slate-700 dark:text-zinc-300">{c.grossWeightKg ? c.grossWeightKg.toLocaleString() : '—'} / {c.vgmKg ? c.vgmKg.toLocaleString() : '—'}</span>
                            </div>
                            <div className="text-right">
                              <span className="block font-sans text-[10px] text-slate-400">CBM</span>
                              <span className="text-slate-900 dark:text-white font-semibold">{c.volumeCbm || '—'}</span>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-left text-xs border-collapse font-mono">
                        <thead>
                          <tr className="border-b border-slate-200/80 dark:border-slate-800 text-[11px] font-sans text-slate-500">
                            <th className="py-2">Container No</th>
                            <th className="py-2">Seal No</th>
                            <th className="py-2">Type</th>
                            <th className="py-2 text-right">Gross (kg)</th>
                            <th className="py-2 text-right">VGM (kg)</th>
                            <th className="py-2 text-right">CBM</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800/70">
                          {selected.containers.map((c) => (
                            <tr key={c.id}>
                              <td className="py-2.5 font-bold text-slate-900 dark:text-white">{c.containerNo || pendingText}</td>
                              <td className="py-2.5 text-slate-600 dark:text-slate-400">{c.sealNo || '—'}</td>
                              <td className="py-2.5">{c.type}</td>
                              <td className="py-2.5 text-right">{c.grossWeightKg ? c.grossWeightKg.toLocaleString() : '—'}</td>
                              <td className="py-2.5 text-right">{c.vgmKg ? c.vgmKg.toLocaleString() : '—'}</td>
                              <td className="py-2.5 text-right">{c.volumeCbm || '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>
            )}

            {detailTab === 'reconcile' && (
              <div className="space-y-3">
                <p className="text-xs text-slate-500">
                  {lang === 'vi'
                    ? 'Chỉnh sửa trực tiếp chi phí thực tế (Actual Buy/Sell). Mọi thay đổi sẽ tự động đặt lại trạng thái phê duyệt Profit để Kế toán kiểm soát.'
                    : 'Edit actual Buy/Sell costs inline. Any reconciliation change automatically re-opens Profit Approval for Finance audit.'}
                </p>
                <div className="md:hidden space-y-2.5">
                  {selected.costLines.map((cl) => (
                    <div
                      key={`mcl-${cl.id}`}
                      className="p-3 rounded-xl bg-slate-50/80 dark:bg-white/[0.04] border border-slate-200/70 dark:border-white/[0.08] space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900 dark:text-white">{cl.description}</p>
                          <p className="text-[11px] text-slate-500 dark:text-zinc-400">{cl.category} · {cl.vendorOrCustomer}</p>
                        </div>
                        <span className="font-mono text-[11px] font-semibold text-slate-500 shrink-0">
                          {cl.currency} · Q: {cl.quotedBuy.toLocaleString()}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <label className="space-y-1 text-[10.5px] font-medium text-slate-500">
                          <span>Actual Buy</span>
                          <input
                            type="number"
                            disabled={!can('shipment:write')}
                            defaultValue={cl.actualBuy}
                            onBlur={(e) => {
                              const val = Number(e.target.value);
                              if (val !== cl.actualBuy) {
                                updateShipmentActualCost(selected.id, cl.id, val, cl.actualSell);
                              }
                            }}
                            className="w-full min-h-[40px] px-2.5 rounded-xl font-mono text-sm bg-white dark:bg-[#131418] border border-slate-200 dark:border-white/[0.12] text-right text-slate-900 dark:text-white"
                          />
                        </label>
                        <label className="space-y-1 text-[10.5px] font-medium text-slate-500">
                          <span>Actual Sell</span>
                          <input
                            type="number"
                            disabled={!can('shipment:write')}
                            defaultValue={cl.actualSell}
                            onBlur={(e) => {
                              const val = Number(e.target.value);
                              if (val !== cl.actualSell) {
                                updateShipmentActualCost(selected.id, cl.id, cl.actualBuy, val);
                              }
                            }}
                            className="w-full min-h-[40px] px-2.5 rounded-xl font-mono text-sm font-semibold bg-white dark:bg-[#131418] border border-slate-200 dark:border-white/[0.12] text-right text-slate-900 dark:text-white"
                          />
                        </label>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200/80 dark:border-slate-800 text-[11px] text-slate-500">
                        <th className="py-2">{lang === 'vi' ? 'Hạng mục' : 'Cost Line'}</th>
                        <th className="py-2">CCY</th>
                        <th className="py-2 text-right">Quoted Buy</th>
                        <th className="py-2 text-right">Actual Buy</th>
                        <th className="py-2 text-right">Actual Sell</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800/70 font-mono">
                      {selected.costLines.map((cl) => (
                        <tr key={cl.id}>
                          <td className="py-2.5 font-sans">
                            <p className="font-semibold text-slate-900 dark:text-white">{cl.description}</p>
                            <p className="text-[11px] text-slate-500">{cl.category} · {cl.vendorOrCustomer}</p>
                          </td>
                          <td className="py-2.5">{cl.currency}</td>
                          <td className="py-2.5 text-right text-slate-500">{cl.quotedBuy.toLocaleString()}</td>
                          <td className="py-2.5 text-right">
                            <input
                              type="number"
                              disabled={!can('shipment:write')}
                              defaultValue={cl.actualBuy}
                              onBlur={(e) => {
                                const val = Number(e.target.value);
                                if (val !== cl.actualBuy) {
                                  updateShipmentActualCost(selected.id, cl.id, val, cl.actualSell);
                                }
                              }}
                              className="w-28 px-2 py-1 rounded-lg bg-white/80 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-right"
                            />
                          </td>
                          <td className="py-2.5 text-right">
                            <input
                              type="number"
                              disabled={!can('shipment:write')}
                              defaultValue={cl.actualSell}
                              onBlur={(e) => {
                                const val = Number(e.target.value);
                                if (val !== cl.actualSell) {
                                  updateShipmentActualCost(selected.id, cl.id, cl.actualBuy, val);
                                }
                              }}
                              className="w-28 px-2 py-1 rounded-lg bg-white/80 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-right font-semibold"
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {detailTab === 'docs' && (
              <div className="space-y-2 text-xs">
                {linkedDocs.length === 0 ? (
                  <p className="text-slate-500 py-4">{lang === 'vi' ? 'Chưa có chứng từ gắn với lô hàng này.' : 'No documents attached to this job yet.'}</p>
                ) : (
                  linkedDocs.map((d) => (
                    <div key={d.id} className="flex items-center justify-between py-2.5 border-b border-slate-200/70 dark:border-slate-800">
                      <div className="flex items-center gap-2">
                        <FileCheck2 className="w-4 h-4 text-blue-600" />
                        <div>
                          <p className="font-semibold text-slate-900 dark:text-white">{d.name}</p>
                          <p className="text-[11px] text-slate-500">{d.category} · v{d.currentVersion} · {d.accessLevel}</p>
                        </div>
                      </div>
                      <span className="font-mono text-slate-500">{d.createdAt}</span>
                    </div>
                  ))
                )}
              </div>
            )}
          </GlassCard>
        )}
      </div>

      {/* Add Container Modal */}
      <ModalDialog open={addCntOpen} onClose={() => setAddCntOpen(false)} title={lang === 'vi' ? 'Thêm Container (ISO 6346)' : 'Add Container (ISO 6346)'}>
        <form onSubmit={handleAddContainer} className="grid grid-cols-2 gap-4 text-xs">
          <p className="col-span-2 text-slate-500">{lang === 'vi' ? 'Số container sẽ được gắn vào vị trí cùng loại đang chờ từ báo giá. Chỉ nhập seal, trọng lượng và thể tích đã xác nhận; để trống nếu chưa có.' : 'The container fills pending equipment of the same type from the quotation. Enter confirmed seal, weight and volume only; leave unknown values blank.'}</p>
          <div>
            <label className="block font-semibold mb-1">Container No *</label>
            <input required placeholder="MSCU4829104" value={cntForm.containerNo} onChange={(e) => setCntForm({ ...cntForm, containerNo: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono uppercase" />
          </div>
          <div>
            <label className="block font-semibold mb-1">Seal No</label>
            <input placeholder="VN88402" value={cntForm.sealNo} onChange={(e) => setCntForm({ ...cntForm, sealNo: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono uppercase" />
          </div>
          <div>
            <label className="block font-semibold mb-1">Type</label>
            <select value={cntForm.type} onChange={(e) => setCntForm({ ...cntForm, type: e.target.value as ContainerType })} className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono">
              {['20DC', '20RF', '40DC', '40HC', '40RF', '45HC'].map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
          <div>
            <label className="block font-semibold mb-1">VGM (kg)</label>
            <input type="number" min="0" step="any" value={cntForm.vgmKg} onChange={(e) => setCntForm({ ...cntForm, vgmKg: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono" />
          </div>
          <div>
            <label className="block font-semibold mb-1">Gross (kg)</label>
            <input type="number" min="0" step="any" value={cntForm.grossWeightKg} onChange={(e) => setCntForm({ ...cntForm, grossWeightKg: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono" />
          </div>
          <div>
            <label className="block font-semibold mb-1">CBM</label>
            <input type="number" min="0" step="any" value={cntForm.volumeCbm} onChange={(e) => setCntForm({ ...cntForm, volumeCbm: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono" />
          </div>
          <div className="col-span-2 flex justify-end gap-2">
            <SecondaryButton type="button" onClick={() => setAddCntOpen(false)}>{lang === 'vi' ? 'Hủy' : 'Cancel'}</SecondaryButton>
            <PrimaryButton type="submit">{lang === 'vi' ? 'Lưu Container' : 'Add Container'}</PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      <ShipmentOperationsModal key={`${crm.sessionKey}:${operationShipment?.id || ''}`} shipment={operationShipment} lang={lang} sessionKey={crm.sessionKey} enabled={state.isAuthenticated && can('shipment:write')}
        onSave={updateShipmentOperations} onClose={() => setOperationsEditId(null)} />

      {/* Incomplete details and unconfirmed carrier milestones remain visibly a draft when printed. */}
      <ModalDialog open={bookingModalOpen && !!selected} onClose={() => setBookingModalOpen(false)} title={`${bookingConfirmed ? 'Booking Confirmation' : 'DRAFT — Booking Details'} — ${selected?.bookingNo || pendingText}`}>
        {selected && (
          <div className="space-y-4 text-xs" data-testid="shipment-booking-print">
            <div className="p-5 rounded-xl bg-white text-slate-900 border border-slate-200 space-y-3">
              {!bookingConfirmed && <p className="border-2 border-amber-600 p-3 text-sm font-bold text-amber-800" data-testid="shipment-booking-draft">{lang === 'vi' ? 'BẢN NHÁP — CHƯA XÁC NHẬN BOOKING' : 'DRAFT — BOOKING NOT CONFIRMED'}</p>}
              <div className="flex justify-between border-b border-slate-200 pb-3">
                <div>
                  <p className="font-bold text-base">{state.company.companyName}</p>
                  <p className="text-slate-500">{bookingConfirmed ? 'BOOKING CONFIRMATION' : 'DRAFT BOOKING DETAILS'}</p>
                </div>
                <div className="text-right font-mono">
                  <p className="break-all font-bold">{selected.bookingNo || pendingText}</p>
                  <p className="break-all">Job: {selected.jobNo}</p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <p><strong>Shipper:</strong> {selected.customerName}</p>
                <p><strong>Carrier:</strong> {selected.carrierName}</p>
                <p><strong>Vessel/Flight:</strong> {selected.vesselOrFlight || pendingText} / {selected.voyageNo || pendingText}</p>
                <p><strong>Route:</strong> {selected.pol} → {selected.pod}</p>
                <p><strong>ETD:</strong> {selected.etd || pendingText}</p>
                <p><strong>ETA:</strong> {selected.eta || pendingText}</p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <SecondaryButton onClick={() => setBookingModalOpen(false)}>{lang === 'vi' ? 'Đóng' : 'Close'}</SecondaryButton>
              <PrimaryButton onClick={() => window.print()}>
                <Printer className="w-4 h-4" /> {bookingConfirmed ? lang === 'vi' ? 'In xác nhận' : 'Print confirmation' : lang === 'vi' ? 'In bản nháp' : 'Print draft'}
              </PrimaryButton>
            </div>
          </div>
        )}
      </ModalDialog>

      <ModalDialog
        open={scheduleModalOpen}
        onClose={() => setScheduleModalOpen(false)}
        title={lang === 'vi' ? 'Tra cứu lịch tàu trực tuyến' : 'Ocean Sailing Schedule Checker'}
        maxWidthClass="max-w-5xl"
      >
        <SailingSchedulePanel
          initialPol={selected?.mode === 'OCEAN_FCL' || selected?.mode === 'OCEAN_LCL' ? selected.pol : 'VNSGN'}
          initialPod={selected?.mode === 'OCEAN_FCL' || selected?.mode === 'OCEAN_LCL' ? selected.pod : 'USLAX'}
          initialCarrier={selected?.mode === 'OCEAN_FCL' || selected?.mode === 'OCEAN_LCL' ? selected.carrierName : 'ALL'}
          compact
        />
      </ModalDialog>

      <ModalDialog
        open={trackingModalMode !== null}
        onClose={() => setTrackingModalMode(null)}
        title={
          trackingModalMode === 'cargo'
            ? lang === 'vi'
              ? 'Tracking Hàng & Container trực tuyến'
              : 'Cargo & Container Tracking'
            : lang === 'vi'
            ? 'Tracking Tàu trực tuyến (Vessel AIS)'
            : 'Vessel Tracking (AIS)'
        }
        maxWidthClass="max-w-5xl"
      >
        <TrackingHubPanel
          initialMode={trackingModalMode || 'vessel'}
          initialVesselQuery={
            selected && (selected.mode === 'OCEAN_FCL' || selected.mode === 'OCEAN_LCL')
              ? selected.vesselOrFlight
              : ''
          }
          initialCargoRef={
            selected?.containers[0]?.containerNo ||
            selected?.mblOrMawb ||
            selected?.bookingNo ||
            ''
          }
          initialCarrier={
            selected && (selected.mode === 'OCEAN_FCL' || selected.mode === 'OCEAN_LCL')
              ? selected.carrierName
              : ''
          }
          compact
        />
      </ModalDialog>
    </div>
  );
};
