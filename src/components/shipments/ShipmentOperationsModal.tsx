import React, { useEffect, useRef, useState } from 'react';
import type { Language, Shipment } from '../../domain/types';
import {
  readShipmentOperations, sameShipmentOperations, SHIPMENT_OPERATION_LIMITS,
  ShipmentOperationsError, validateShipmentOperations, type ShipmentOperations,
} from '../../domain/shipmentOperations';
import { ModalDialog, PrimaryButton, SecondaryButton } from '../ui/GlassPrimitives';
import { crmInputClass as inputClass, useCrmDialogFocus as useDialogFocus } from '../crm/crmUi';

export interface ShipmentOperationsModalProps {
  shipment: Shipment | null;
  lang: Language;
  sessionKey: string;
  enabled: boolean;
  onSave: (id: string, values: ShipmentOperations, expected: ShipmentOperations) => void | Promise<void>;
  onClose: () => void;
}

function errorMessage(error: unknown, lang: Language): string {
  const messages = {
    INVALID_FIELD: ['Thông tin quá dài hoặc chứa ký tự không hợp lệ.', 'A field is too long or contains invalid characters.'],
    INVALID_DATE: ['Nhập ngày lịch hợp lệ hoặc để trống khi chưa biết.', 'Enter a valid calendar date, or leave it blank if unknown.'],
    INVALID_DATE_ORDER: ['ETA không được sớm hơn ETD.', 'ETA must not be earlier than ETD.'],
    SHIPMENT_CHANGED: ['Thông tin vận hành đã thay đổi. Tải lại dữ liệu rồi kiểm tra trước khi lưu.', 'Operational details changed. Reload and review them before saving.'],
    FORBIDDEN: ['Bạn không có quyền cập nhật lô hàng trong phạm vi này.', 'You cannot update this shipment in the current scope.'],
    CLOUD_NOT_READY: ['Chờ dữ liệu đám mây đồng bộ trước khi cập nhật.', 'Wait for the cloud workspace to synchronize before editing.'],
  };
  if (error instanceof ShipmentOperationsError) return messages[error.code][lang === 'vi' ? 0 : 1];
  return lang === 'vi' ? 'Không thể cập nhật lô hàng. Vui lòng thử lại.' : 'Unable to update the shipment. Please try again.';
}

export const ShipmentOperationsModal: React.FC<ShipmentOperationsModalProps> = ({ shipment, lang, sessionKey, enabled, onSave, onClose }) => {
  const key = `${sessionKey}:${shipment?.id || ''}`;
  const [draft, setDraft] = useState(() => ({ key, values: readShipmentOperations(shipment), expected: readShipmentOperations(shipment) }));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const operation = useRef({ key, enabled, busy: false, mounted: true, generation: 0 });
  if (operation.current.key !== key || operation.current.enabled !== enabled) {
    operation.current.key = key; operation.current.enabled = enabled; operation.current.generation += 1;
  }
  useEffect(() => { operation.current.mounted = true; return () => { operation.current.mounted = false; operation.current.generation += 1; }; }, []);
  const reload = () => { setDraft({ key, values: readShipmentOperations(shipment), expected: readShipmentOperations(shipment) }); setError(''); };
  useEffect(() => { operation.current.busy = false; setBusy(false); reload(); }, [key, enabled]);
  const values = draft.key === key ? draft.values : readShipmentOperations(shipment);
  const stale = draft.key === key && !sameShipmentOperations(draft.expected, readShipmentOperations(shipment));
  const close = () => { if (!operation.current.busy) onClose(); };
  const focusRef = useDialogFocus(Boolean(shipment && enabled), close);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!shipment || !enabled || !operation.current.enabled || operation.current.key !== key || draft.key !== key || stale || operation.current.busy) return;
    const generation = operation.current.generation;
    operation.current.busy = true; setBusy(true); setError('');
    try {
      await onSave(shipment.id, validateShipmentOperations(values), draft.expected);
      if (operation.current.mounted && operation.current.key === key && operation.current.generation === generation && operation.current.enabled) onClose();
    } catch (cause) {
      if (operation.current.mounted && operation.current.key === key && operation.current.generation === generation) { setError(errorMessage(cause, lang)); operation.current.busy = false; setBusy(false); }
    }
  };
  const labels: Record<keyof ShipmentOperations, [string, string]> = {
    bookingNo: ['Số booking', 'Booking number'], mblOrMawb: ['Master B/L / MAWB / Phiếu xe', 'Master B/L / MAWB / Truck reference'],
    hblOrHawb: ['House B/L / HAWB', 'House B/L / HAWB'], vesselOrFlight: ['Tàu / Chuyến bay / Phương tiện', 'Vessel / Flight / Vehicle'],
    voyageNo: ['Số chuyến', 'Voyage / Trip number'], etd: ['ETD — ngày khởi hành dự kiến', 'ETD — planned departure'], eta: ['ETA — ngày đến dự kiến', 'ETA — planned arrival'],
  };
  return <ModalDialog open={Boolean(shipment && enabled)} title={lang === 'vi' ? 'Cập nhật thông tin vận hành' : 'Update operational details'} onClose={close}>
    <div ref={focusRef} data-testid="shipment-operations-editor">
      <form onSubmit={submit} className="space-y-4" data-testid="shipment-operations-form">
        <p className="break-all text-xs font-semibold text-slate-700 dark:text-slate-300">{shipment?.jobNo}</p>
        <p className="text-xs text-slate-500">{lang === 'vi' ? 'Nhập dữ liệu thực tế từ hãng vận chuyển; để trống thông tin chưa biết. Lưu thông tin không tự xác nhận booking. Xác nhận tại tab Tiến độ sau khi hãng chấp thuận.' : 'Enter the carrier’s actual details; leave unknown information blank. Saving does not confirm the booking. Mark the carrier confirmation milestone once accepted.'}</p>
        <fieldset disabled={busy || stale} className="grid min-w-0 gap-3 sm:grid-cols-2">
          {(Object.keys(SHIPMENT_OPERATION_LIMITS) as (keyof ShipmentOperations)[]).map((field) => <label key={field} className="min-w-0 space-y-1 text-xs">
            <span>{labels[field][lang === 'vi' ? 0 : 1]}</span>
            <input type={field === 'etd' || field === 'eta' ? 'date' : 'text'} className={inputClass} maxLength={SHIPMENT_OPERATION_LIMITS[field]}
              value={values[field]} data-testid={`shipment-operation-${field}`} onChange={(event) => setDraft({ key,
                expected: draft.key === key ? draft.expected : readShipmentOperations(shipment), values: { ...values, [field]: event.target.value } })} />
          </label>)}
        </fieldset>
        {stale && <div role="alert" className="space-y-2 text-xs text-amber-800 dark:text-amber-200"><p>{errorMessage(new ShipmentOperationsError('SHIPMENT_CHANGED'), lang)}</p><SecondaryButton type="button" onClick={reload} disabled={busy} data-testid="shipment-operations-reload">{lang === 'vi' ? 'Tải thông tin mới' : 'Reload current details'}</SecondaryButton></div>}
        {error && <p role="alert" className="text-xs text-rose-700 dark:text-rose-300">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2"><SecondaryButton type="button" onClick={close} disabled={busy}>{lang === 'vi' ? 'Đóng' : 'Close'}</SecondaryButton><PrimaryButton type="submit" disabled={busy || stale || !enabled || draft.key !== key} data-testid="shipment-operations-save">{busy ? lang === 'vi' ? 'Đang lưu…' : 'Saving…' : lang === 'vi' ? 'Lưu thông tin' : 'Save details'}</PrimaryButton></div>
      </form>
    </div>
  </ModalDialog>;
};
