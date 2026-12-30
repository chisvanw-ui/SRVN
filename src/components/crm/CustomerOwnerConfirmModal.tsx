import React, { useEffect, useRef, useState } from 'react';
import type { Customer, Language, UserAccount } from '../../domain/types';
import { ModalDialog, PrimaryButton, SecondaryButton } from '../ui/GlassPrimitives';
import { crmErrorText, crmInputClass, useCrmDialogFocus } from './crmUi';

export const CustomerOwnerConfirmModal: React.FC<{
  customer: Customer | null; owners: UserAccount[]; lang: Language; sessionKey: string;
  onConfirm: (customerId: string, ownerId: string, reason: string) => Promise<void>;
  onClose: () => void;
}> = ({ customer, owners, lang, sessionKey, onConfirm, onClose }) => {
  const [ownerId, setOwnerId] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const key = `${sessionKey}:${customer?.id || ''}:${customer?.ownerId || ''}`;
  const keyRef = useRef(key); keyRef.current = key;
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { lock.current = false; setOwnerId(''); setReason(''); setError(null); setBusy(false); }, [key]);
  const close = () => { if (!lock.current) onClose(); };
  const focusRef = useCrmDialogFocus(Boolean(customer), close);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!customer || !ownerId || ownerId === customer.ownerId || reason.trim().length < 3 || lock.current) return;
    lock.current = true; setBusy(true); setError(null);
    try { await onConfirm(customer.id, ownerId, reason.trim()); if (mounted.current && keyRef.current === key) onClose(); }
    catch (caught) { if (mounted.current && keyRef.current === key) setError(crmErrorText(caught, lang)); }
    finally { if (mounted.current && keyRef.current === key) { lock.current = false; setBusy(false); } }
  };
  return <ModalDialog open={Boolean(customer)} title={lang === 'vi' ? 'Xác nhận chuyển phụ trách' : 'Confirm account reassignment'} subtitle={lang === 'vi' ? 'Thao tác quản lý trong phạm vi phân quyền hiện tại.' : 'A management action within your current access scope.'} onClose={close} maxWidthClass="max-w-lg">
    <div ref={focusRef} data-testid="crm-owner-confirm">{customer && <form className="space-y-4" onSubmit={submit}>
      <p className="break-words text-sm font-semibold">{customer.companyName}</p>
      <p className="text-xs text-slate-500">{lang === 'vi' ? 'Đang phụ trách: ' : 'Current owner: '}{customer.ownerName}</p>
      <label className="block space-y-1 text-xs">{lang === 'vi' ? 'Người phụ trách mới' : 'New owner'}<select required disabled={busy} className={crmInputClass} value={ownerId} onChange={(event) => setOwnerId(event.target.value)} data-testid="crm-owner-target"><option value="">{lang === 'vi' ? 'Chọn Sales…' : 'Select Sales…'}</option>{owners.filter((owner) => owner.id !== customer.ownerId).map((owner) => <option key={owner.id} value={owner.id}>{owner.name}</option>)}</select></label>
      <label className="block space-y-1 text-xs">{lang === 'vi' ? 'Lý do chuyển phụ trách' : 'Reason for reassignment'}<textarea required minLength={3} maxLength={1000} disabled={busy} rows={3} className={crmInputClass} value={reason} onChange={(event) => setReason(event.target.value)} /></label>
      <p className="text-[11px] text-slate-500">{lang === 'vi' ? 'Sau khi xác nhận, máy chủ kiểm tra lại quyền và chuyển hồ sơ khách hàng. Báo giá và lô hàng giữ nguyên người phụ trách.' : 'On confirmation, the server rechecks permissions and reassigns this customer. Quotations and shipments keep their existing owners.'}</p>
      {error && <p role="alert" className="break-words text-xs text-rose-700 dark:text-rose-300">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2"><SecondaryButton type="button" disabled={busy} onClick={close}>{lang === 'vi' ? 'Đóng' : 'Close'}</SecondaryButton><PrimaryButton type="submit" disabled={busy || !ownerId || reason.trim().length < 3} data-testid="crm-confirm-owner">{busy ? lang === 'vi' ? 'Đang lưu…' : 'Saving…' : lang === 'vi' ? 'Xác nhận chuyển' : 'Confirm transfer'}</PrimaryButton></div>
    </form>}</div>
  </ModalDialog>;
};
