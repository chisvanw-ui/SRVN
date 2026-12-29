import React, { useEffect, useMemo, useState } from 'react';
import { ClipboardPaste, Plus, Ship, Trash2, Upload, X } from 'lucide-react';
import { useOs } from '../../store/OsContext';
import { normalizePortCode } from '../../domain/portNormalizer';
import {
  computeTransitDays,
  parsePastedSchedules,
  SAMPLE_PASTE_TEMPLATE,
  type LocalScheduleEntry,
} from '../../domain/localScheduleBank';
import { PrimaryButton, SecondaryButton } from '../ui/GlassPrimitives';

interface LocalScheduleBankModalProps {
  open: boolean;
  onClose: () => void;
  defaultPol: string;
  defaultPod: string;
  defaultCarrier: string;
  editingEntry: LocalScheduleEntry | null;
  onSaveSingle: (entry: LocalScheduleEntry) => void;
  onImportBatch: (entries: LocalScheduleEntry[]) => void;
  onDelete?: (id: string) => void;
}

export const LocalScheduleBankModal: React.FC<LocalScheduleBankModalProps> = ({
  open,
  onClose,
  defaultPol,
  defaultPod,
  defaultCarrier,
  editingEntry,
  onSaveSingle,
  onImportBatch,
  onDelete,
}) => {
  const { state, lang } = useOs();
  const [tab, setTab] = useState<'form' | 'paste'>('form');

  const [carrier, setCarrier] = useState('');
  const [service, setService] = useState('');
  const [vesselVoyage, setVesselVoyage] = useState('');
  const [pol, setPol] = useState('');
  const [pod, setPod] = useState('');
  const [etd, setEtd] = useState('');
  const [eta, setEta] = useState('');
  const [transitDays, setTransitDays] = useState('');
  const [isDirect, setIsDirect] = useState(true);
  const [tsHub, setTsHub] = useState('');
  const [cyCutoff, setCyCutoff] = useState('');
  const [siCutoff, setSiCutoff] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState('');

  const [pasteText, setPasteText] = useState('');

  const oceanCarriers = useMemo(
    () => state.carriers.filter((c) => c.type === 'OCEAN'),
    [state.carriers]
  );

  useEffect(() => {
    if (!open) return;
    setFormError('');
    if (editingEntry) {
      setTab('form');
      setCarrier(editingEntry.carrier);
      setService(editingEntry.service === '—' ? '' : editingEntry.service);
      setVesselVoyage(editingEntry.vesselVoyage);
      setPol(editingEntry.pol);
      setPod(editingEntry.pod);
      setEtd(/^\d{4}-\d{2}-\d{2}$/.test(editingEntry.etd) ? editingEntry.etd : '');
      setEta(/^\d{4}-\d{2}-\d{2}$/.test(editingEntry.eta) ? editingEntry.eta : '');
      setTransitDays(editingEntry.transitDays ? String(editingEntry.transitDays) : '');
      setIsDirect(editingEntry.isDirect);
      setTsHub(editingEntry.tsHub);
      setCyCutoff(editingEntry.cyCutoff);
      setSiCutoff(editingEntry.siCutoff);
      setNotes(editingEntry.notes);
    } else {
      setCarrier(defaultCarrier && defaultCarrier !== 'ALL' ? defaultCarrier : oceanCarriers[0]?.name || '');
      setService('');
      setVesselVoyage('');
      setPol(normalizePortCode(defaultPol).code || defaultPol || 'VNSGN');
      setPod(normalizePortCode(defaultPod).code || defaultPod || 'SGSIN');
      setEtd('');
      setEta('');
      setTransitDays('');
      setIsDirect(true);
      setTsHub('');
      setCyCutoff('');
      setSiCutoff('');
      setNotes('');
      setPasteText('');
    }
  }, [defaultCarrier, defaultPod, defaultPol, editingEntry, oceanCarriers, open]);

  const parsedPreview = useMemo(() => {
    if (tab !== 'paste' || !pasteText.trim()) return [];
    return parsePastedSchedules(pasteText, {
      pol: normalizePortCode(defaultPol).code || defaultPol,
      pod: normalizePortCode(defaultPod).code || defaultPod,
      carrier: defaultCarrier !== 'ALL' ? defaultCarrier : undefined,
    });
  }, [defaultCarrier, defaultPod, defaultPol, pasteText, tab]);

  if (!open) return null;

  const handleSubmitForm = (e: React.FormEvent) => {
    e.preventDefault();
    const normPol = normalizePortCode(pol).code || pol.trim().toUpperCase();
    const normPod = normalizePortCode(pod).code || pod.trim().toUpperCase();
    if (!carrier.trim() || !normPol || !normPod) {
      setFormError(
        lang === 'vi'
          ? 'Vui lòng nhập đầy đủ Hãng tàu, POL và POD.'
          : 'Please enter Carrier, POL, and POD.'
      );
      return;
    }
    const parsedTt = transitDays.trim() ? Number(transitDays) : NaN;
    const finalTt =
      Number.isFinite(parsedTt) && parsedTt > 0
        ? Math.round(parsedTt)
        : computeTransitDays(etd, eta);

    const entry: LocalScheduleEntry = {
      id: editingEntry?.id || `loc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      carrier: carrier.trim(),
      service: service.trim() || '—',
      vesselVoyage: vesselVoyage.trim() || 'Xác nhận khi booking',
      pol: normPol,
      pod: normPod,
      etd: etd.trim() || 'Theo lịch tuần',
      eta: eta.trim() || 'Xác nhận khi booking',
      transitDays: finalTt,
      isDirect,
      tsHub: isDirect ? '' : tsHub.trim(),
      cyCutoff: cyCutoff.trim(),
      siCutoff: siCutoff.trim(),
      notes: notes.trim(),
      updatedAt: new Date().toISOString(),
    };
    onSaveSingle(entry);
    onClose();
  };

  const handleConfirmPaste = () => {
    if (parsedPreview.length === 0) return;
    onImportBatch(parsedPreview);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/55 backdrop-blur-xs">
      <div className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-[20px] bg-white dark:bg-[#131418] border border-slate-200 dark:border-white/10 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-slate-200/80 dark:border-white/[0.08]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-blue-600/10 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
              <Ship className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                {editingEntry
                  ? lang === 'vi' ? 'Cập nhật lịch tàu nội bộ' : 'Edit Local Schedule'
                  : lang === 'vi' ? 'Kho lịch tàu nội bộ (Không tốn quota AI)' : 'Local Schedule Bank (Zero Quota)'}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {lang === 'vi'
                  ? 'Lưu trực tiếp trên trình duyệt — hiển thị ưu tiên ngay khi tra cứu POL/POD.'
                  : 'Stored locally — prioritized automatically whenever you search a matching lane.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-9 h-9 rounded-xl hover:bg-slate-100 dark:hover:bg-white/10 flex items-center justify-center text-slate-500 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        {!editingEntry && (
          <div className="px-4 sm:px-5 pt-3 flex items-center gap-2">
            <div className="inline-flex p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 gap-1">
              <button
                type="button"
                onClick={() => setTab('form')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  tab === 'form'
                    ? 'bg-white dark:bg-slate-950 text-blue-700 dark:text-blue-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <Plus className="w-3.5 h-3.5" />
                {lang === 'vi' ? 'Nhập từng chuyến' : 'Single Entry'}
              </button>
              <button
                type="button"
                onClick={() => setTab('paste')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  tab === 'paste'
                    ? 'bg-white dark:bg-slate-950 text-blue-700 dark:text-blue-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <ClipboardPaste className="w-3.5 h-3.5" />
                {lang === 'vi' ? 'Dán từ Excel / CSV' : 'Paste Excel / CSV'}
              </button>
            </div>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 text-xs">
          {tab === 'form' ? (
            <form id="local-schedule-form" onSubmit={handleSubmitForm} className="space-y-3">
              {formError && (
                <p className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-[11.5px]">
                  {formError}
                </p>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    {lang === 'vi' ? 'Hãng tàu *' : 'Carrier *'}
                  </label>
                  <input
                    list="local-schedule-carriers"
                    value={carrier}
                    onChange={(e) => setCarrier(e.target.value)}
                    placeholder="PIL, Maersk, MSC, ONE..."
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <datalist id="local-schedule-carriers">
                    {oceanCarriers.map((c) => (
                      <option key={c.id} value={c.name} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    {lang === 'vi' ? 'Tuyến / Service Loop' : 'Service Loop'}
                  </label>
                  <input
                    value={service}
                    onChange={(e) => setService(e.target.value)}
                    placeholder="SGC, IA1, TP6..."
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    POL *
                  </label>
                  <input
                    value={pol}
                    onChange={(e) => setPol(e.target.value)}
                    placeholder="VNSGN"
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono uppercase text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    POD *
                  </label>
                  <input
                    value={pod}
                    onChange={(e) => setPod(e.target.value)}
                    placeholder="SGSIN"
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono uppercase text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    {lang === 'vi' ? 'Transit (ngày)' : 'Transit (days)'}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={180}
                    value={transitDays}
                    onChange={(e) => setTransitDays(e.target.value)}
                    placeholder={lang === 'vi' ? 'Tự tính nếu có ETD/ETA' : 'Auto from ETD/ETA'}
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    {lang === 'vi' ? 'Tên tàu / Chuyến' : 'Vessel / Voyage'}
                  </label>
                  <input
                    value={vesselVoyage}
                    onChange={(e) => setVesselVoyage(e.target.value)}
                    placeholder="KOTA ANGGUN / 042S"
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    ETD
                  </label>
                  <input
                    type="date"
                    value={etd}
                    onChange={(e) => setEtd(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    ETA
                  </label>
                  <input
                    type="date"
                    value={eta}
                    onChange={(e) => setEta(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    {lang === 'vi' ? 'Loại hành trình' : 'Routing'}
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setIsDirect(true)}
                      className={`flex-1 py-2 rounded-xl border text-xs font-semibold transition cursor-pointer ${
                        isDirect
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {lang === 'vi' ? 'Đi thẳng (Direct)' : 'Direct'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsDirect(false)}
                      className={`flex-1 py-2 rounded-xl border text-xs font-semibold transition cursor-pointer ${
                        !isDirect
                          ? 'bg-amber-600 text-white border-amber-600'
                          : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {lang === 'vi' ? 'Chuyển tải (T/S)' : 'T/S'}
                    </button>
                  </div>
                </div>
                {!isDirect && (
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200 mb-1">
                      {lang === 'vi' ? 'Cảng chuyển tải (Hub)' : 'T/S Hub Port'}
                    </label>
                    <input
                      value={tsHub}
                      onChange={(e) => setTsHub(e.target.value)}
                      placeholder="SGSIN, MYPKG, KRPUS..."
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    CY Cut-off
                  </label>
                  <input
                    value={cyCutoff}
                    onChange={(e) => setCyCutoff(e.target.value)}
                    placeholder="2027-01-04 12:00"
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    SI / VGM Cut-off
                  </label>
                  <input
                    value={siCutoff}
                    onChange={(e) => setSiCutoff(e.target.value)}
                    placeholder="2027-01-03 17:00"
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  {lang === 'vi' ? 'Ghi chú (Terminal, Free time, Space...)' : 'Notes (Terminal, space, free time...)'}
                </label>
                <input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={lang === 'vi' ? 'Cát Lái Terminal, nhận hàng trước 18h...' : 'Cat Lai Terminal...'}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </form>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11.5px] text-slate-600 dark:text-slate-300">
                  {lang === 'vi'
                    ? 'Sao chép trực tiếp các dòng từ Excel / Google Sheets (Tab) hoặc CSV rồi dán vào ô bên dưới.'
                    : 'Copy rows directly from Excel / Google Sheets (TSV) or CSV and paste below.'}
                </p>
                <SecondaryButton
                  size="sm"
                  type="button"
                  onClick={() => setPasteText(SAMPLE_PASTE_TEMPLATE)}
                >
                  {lang === 'vi' ? 'Chèn dữ liệu mẫu' : 'Insert Sample'}
                </SecondaryButton>
              </div>

              <textarea
                rows={6}
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                placeholder={SAMPLE_PASTE_TEMPLATE}
                className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[11px] leading-relaxed text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />

              {parsedPreview.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                    {lang === 'vi'
                      ? `Đã nhận diện ${parsedPreview.length} lịch tàu hợp lệ:`
                      : `Detected ${parsedPreview.length} valid schedule(s):`}
                  </p>
                  <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
                    <table className="w-full text-left text-[11px] border-collapse">
                      <thead className="bg-slate-100 dark:bg-slate-800">
                        <tr>
                          <th className="px-2.5 py-1.5 font-semibold">Carrier</th>
                          <th className="px-2.5 py-1.5 font-semibold">POL→POD</th>
                          <th className="px-2.5 py-1.5 font-semibold">Vessel/Voy</th>
                          <th className="px-2.5 py-1.5 font-semibold">ETD</th>
                          <th className="px-2.5 py-1.5 font-semibold">ETA</th>
                          <th className="px-2.5 py-1.5 font-semibold text-right">TT</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
                        {parsedPreview.slice(0, 8).map((row) => (
                          <tr key={row.id}>
                            <td className="px-2.5 py-1.5 font-semibold">{row.carrier}</td>
                            <td className="px-2.5 py-1.5 font-mono">{row.pol}→{row.pod}</td>
                            <td className="px-2.5 py-1.5 font-mono">{row.vesselVoyage}</td>
                            <td className="px-2.5 py-1.5 font-mono tabular-nums">{row.etd}</td>
                            <td className="px-2.5 py-1.5 font-mono tabular-nums">{row.eta}</td>
                            <td className="px-2.5 py-1.5 font-mono tabular-nums text-right">
                              {row.transitDays ? `${row.transitDays}d` : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-3 border-t border-slate-200/80 dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.02]">
          <div>
            {editingEntry && onDelete && (
              <button
                type="button"
                onClick={() => {
                  onDelete(editingEntry.id);
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {lang === 'vi' ? 'Xóa lịch này' : 'Delete'}
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <SecondaryButton size="sm" type="button" onClick={onClose}>
              {lang === 'vi' ? 'Đóng' : 'Cancel'}
            </SecondaryButton>
            {tab === 'form' ? (
              <PrimaryButton size="sm" type="submit" form="local-schedule-form">
                <Plus className="w-3.5 h-3.5" />
                {editingEntry
                  ? lang === 'vi' ? 'Lưu thay đổi' : 'Save Changes'
                  : lang === 'vi' ? 'Thêm vào kho nội bộ' : 'Add to Bank'}
              </PrimaryButton>
            ) : (
              <PrimaryButton
                size="sm"
                type="button"
                disabled={parsedPreview.length === 0}
                onClick={handleConfirmPaste}
              >
                <Upload className="w-3.5 h-3.5" />
                {lang === 'vi'
                  ? `Nhập ${parsedPreview.length} lịch tàu`
                  : `Import ${parsedPreview.length} Row(s)`}
              </PrimaryButton>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
