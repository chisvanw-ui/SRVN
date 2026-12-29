import React, { useEffect, useRef, useState } from 'react';
import { ArrowRightLeft, Loader2 } from 'lucide-react';
import type { Customer, Language, UserAccount } from '../../domain/types';
import type { CustomerTaxLookupResult, CustomerTaxMatch, CustomerTransferRequestView, CustomerTransferType } from '../../domain/customerTransfers';
import type { CreateCustomerRequestInput } from '../../lib/crmClient';
import { ModalDialog, PrimaryButton, SecondaryButton } from '../ui/GlassPrimitives';
import { CustomerTaxCheck } from './CustomerTaxCheck';
import { crmErrorText, crmInputClass, useCrmDialogFocus } from './crmUi';

export interface CustomerRequestComposeProps {
  subject: CustomerTaxMatch | null;
  actor: UserAccount;
  ownCustomers: Customer[];
  participants: UserAccount[];
  lang: Language;
  sessionKey: string;
  enabled: boolean;
  lookupTax: (input: { taxCode: string; country: string }, signal?: AbortSignal) => Promise<CustomerTaxLookupResult>;
  getCustomerSummary: (id: string, signal?: AbortSignal) => Promise<CustomerTaxMatch>;
  createRequest: (input: CreateCustomerRequestInput) => Promise<CustomerTransferRequestView>;
  onClose: () => void;
  onCreated?: (request: CustomerTransferRequestView) => void;
}

/** Compose only from a scoped account or an exact-tax lookup, never from a global customer list. */
export const CustomerRequestComposeModal: React.FC<CustomerRequestComposeProps> = ({ subject, actor, ownCustomers, participants, lang, sessionKey, enabled, lookupTax, getCustomerSummary, createRequest, onClose, onCreated }) => {
  const [type, setType] = useState<CustomerTransferType>('TRANSFER');
  const [targetId, setTargetId] = useState('');
  const [reason, setReason] = useState('');
  const [counterTax, setCounterTax] = useState('');
  const [counterCountry, setCounterCountry] = useState('VN');
  const [counter, setCounter] = useState<CustomerTaxMatch | null>(null);
  const [counterId, setCounterId] = useState('');
  const [counterLoading, setCounterLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);
  const generation = useRef(0);
  const currentKey = `${sessionKey}:${subject?.customerId || ''}:${subject?.revision || 0}`;
  const keyRef = useRef(currentKey);
  keyRef.current = currentKey;
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; ++generation.current; }; }, []);
  useEffect(() => {
    ++generation.current;
    busyRef.current = false;
    setType('TRANSFER'); setTargetId(''); setReason(''); setCounterTax(''); setCounterCountry('VN');
    setCounter(null); setCounterId(''); setCounterLoading(false); setBusy(false); setError(null);
  }, [currentKey]);
  const close = () => { if (!busyRef.current) onClose(); };
  const focusRef = useCrmDialogFocus(Boolean(subject), close);
  const managedProposal = Boolean(subject?.canOpen && ['super_admin', 'executive_director', 'sales_manager'].includes(actor.role));
  const incoming = Boolean(subject && subject.ownerId !== actor.id && !managedProposal);
  const receiverId = incoming ? actor.id : targetId;
  const receivers = participants.filter((user) => user.id !== subject?.ownerId && user.status === 'ACTIVE');
  const receiverName = incoming ? actor.name : receivers.find((user) => user.id === targetId)?.name || '';
  const outgoingOwn = ownCustomers.filter((customer) => customer.ownerId === actor.id && customer.id !== subject?.customerId);
  const counterValid = Boolean(counter && subject && counter.customerId !== subject.customerId &&
    counter.ownerId === (incoming ? actor.id : receiverId));
  const canSend = enabled && Boolean(subject && receiverId && receiverId !== subject.ownerId && reason.trim().length >= 3 &&
    (type === 'TRANSFER' || counterValid)) && !busy && !counterLoading;

  useEffect(() => {
    if (!incoming || type !== 'SWAP' || !counterId) return;
    const controller = new AbortController();
    const key = currentKey;
    let cancelled = false;
    setCounter(null); setCounterLoading(true); setError(null);
    void getCustomerSummary(counterId, controller.signal).then((result) => {
      if (cancelled || !mounted.current || keyRef.current !== key) return;
      if (result.ownerId !== actor.id) throw new Error(lang === 'vi' ? 'Khách hàng này không còn thuộc quyền phụ trách của bạn.' : 'You no longer own this account.');
      setCounter(result);
    }).catch((caught) => {
      if (!cancelled && mounted.current && keyRef.current === key) setError(crmErrorText(caught, lang));
    }).finally(() => {
      if (!cancelled && mounted.current && keyRef.current === key) setCounterLoading(false);
    });
    return () => { cancelled = true; controller.abort(); };
  }, [incoming, type, counterId, currentKey, getCustomerSummary, actor.id, lang]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!subject || !canSend || busyRef.current) return;
    const key = currentKey;
    const run = ++generation.current;
    busyRef.current = true; setBusy(true); setError(null);
    try {
      const request = await createRequest({
        type, customerId: subject.customerId, targetOwnerId: receiverId, expectedRevision: subject.revision,
        reason: reason.trim(), lookupTaxCode: subject.taxCode, lookupCountry: subject.country,
        ...(type === 'SWAP' && counter ? {
          swapCustomerId: counter.customerId, swapExpectedRevision: counter.revision,
          swapLookupTaxCode: counter.taxCode, swapLookupCountry: counter.country,
        } : {}),
      });
      if (mounted.current && keyRef.current === key && run === generation.current) { onCreated?.(request); onClose(); }
    } catch (caught) {
      if (mounted.current && keyRef.current === key && run === generation.current) setError(crmErrorText(caught, lang));
    } finally {
      if (mounted.current && keyRef.current === key && run === generation.current) { busyRef.current = false; setBusy(false); }
    }
  };

  return <ModalDialog open={Boolean(subject)} onClose={close} title={lang === 'vi' ? 'Yêu cầu chuyển / đổi khách hàng' : 'Request an account transfer / swap'} subtitle={lang === 'vi' ? 'Sales liên quan xác nhận, sau đó quản lý duyệt.' : 'The affected Sales consent, then an authorized manager approves.'} maxWidthClass="max-w-2xl">
    <div ref={focusRef} data-testid="crm-request-compose">
      {subject && <form onSubmit={submit} className="space-y-4">
        <fieldset disabled={busy} className="min-w-0 space-y-4">
          <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-3 text-xs dark:border-blue-900 dark:bg-blue-950/30">
            <p className="font-semibold break-words">{subject.canOpen && subject.companyName ? subject.companyName : lang === 'vi' ? 'Khách hàng theo MST đã tra cứu' : 'Account from your exact tax lookup'}</p>
            <p className="mt-1 break-all font-mono">{subject.country} · {subject.taxCode || (lang === 'vi' ? 'Chưa có MST' : 'No tax ID')}</p>
            <p className="mt-1 break-words">{lang === 'vi' ? 'Đang phụ trách: ' : 'Current owner: '}{subject.ownerName}</p>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block space-y-1 text-xs font-medium">{lang === 'vi' ? 'Loại yêu cầu' : 'Request type'}
              <select className={crmInputClass} value={type} data-testid="crm-transfer-type" onChange={(event) => { setType(event.target.value as CustomerTransferType); setCounter(null); setCounterId(''); setCounterLoading(false); }}>
                <option value="TRANSFER">{lang === 'vi' ? 'Chuyển một khách hàng' : 'Transfer one account'}</option>
                <option value="SWAP">{lang === 'vi' ? 'Hoán đổi hai khách hàng' : 'Swap two accounts'}</option>
              </select>
            </label>
            <label className="block space-y-1 text-xs font-medium">{lang === 'vi' ? 'Sales nhận khách' : 'Receiving Sales'}
              {incoming ? <div className={`${crmInputClass} break-words`}>{actor.name}</div> : <select required className={crmInputClass} value={targetId} data-testid="crm-transfer-target" onChange={(event) => { setTargetId(event.target.value); setCounter(null); setCounterTax(''); }}>
                <option value="">{lang === 'vi' ? 'Chọn Sales…' : 'Select Sales…'}</option>
                {receivers.map((user) => <option key={user.id} value={user.id}>{user.name}</option>)}
              </select>}
            </label>
          </div>
          {!incoming && !receivers.length && <p className="text-xs text-amber-700 dark:text-amber-300">{lang === 'vi' ? 'Chưa có thành viên phù hợp trong nhóm. Bạn có thể yêu cầu nhận khách qua tra cứu MST chính xác.' : 'No eligible team colleague is available. You can request an account through an exact tax lookup.'}</p>}
          {type === 'SWAP' && <section className="min-w-0 space-y-3 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
            <h3 className="flex items-center gap-2 text-xs font-semibold"><ArrowRightLeft className="h-4 w-4" />{lang === 'vi' ? 'Khách hàng hoán đổi ngược lại' : 'Account to transfer in return'}</h3>
            {incoming ? <label className="block space-y-1 text-xs">{lang === 'vi' ? 'Chọn khách hàng bạn đang phụ trách' : 'Choose an account you currently own'}
              <select className={crmInputClass} value={counterId} data-testid="crm-swap-own-customer" onChange={(event) => { setCounter(null); setCounterId(event.target.value); }}>
                <option value="">{lang === 'vi' ? 'Chọn khách hàng…' : 'Select an account…'}</option>
                {outgoingOwn.map((customer) => <option key={customer.id} value={customer.id}>{customer.companyName} · {customer.taxCode || customer.code}</option>)}
              </select>
            </label> : <>
              <p className="text-[11px] text-slate-500">{lang === 'vi' ? 'Nhập chính xác MST khách của Sales nhận khách. Hệ thống chỉ trả thông tin tối thiểu trong phạm vi được phép.' : 'Enter the exact tax ID of an account owned by the receiving Sales. Only permitted summary details are shown.'}</p>
              <div className="grid grid-cols-[minmax(0,1fr)_5.5rem] gap-2">
                <label className="space-y-1 text-xs">{lang === 'vi' ? 'Mã số thuế' : 'Tax ID'}<input className={crmInputClass} value={counterTax} maxLength={64} data-testid="crm-swap-tax" onChange={(event) => { setCounterTax(event.target.value); setCounter(null); }} /></label>
                <label className="space-y-1 text-xs">{lang === 'vi' ? 'Quốc gia' : 'Country'}<input className={crmInputClass} value={counterCountry} maxLength={32} onChange={(event) => { setCounterCountry(event.target.value); setCounter(null); }} /></label>
              </div>
              <CustomerTaxCheck taxCode={counterTax} country={counterCountry} enabled={enabled && Boolean(targetId)} sessionKey={sessionKey} lang={lang} lookup={lookupTax} purpose="selection" selectOwnerId={targetId || '__none__'} onSelectMatch={setCounter} />
            </>}
            {counterLoading && <p role="status" className="flex items-center gap-2 text-xs text-slate-500"><Loader2 className="h-3.5 w-3.5 animate-spin" />{lang === 'vi' ? 'Đang kiểm tra khách hàng…' : 'Checking account…'}</p>}
            {counter && <div className="rounded-lg bg-slate-100 p-2 text-xs dark:bg-slate-800" data-testid="crm-swap-preview">
              <p className="font-semibold break-words">{counter.canOpen && counter.companyName ? counter.companyName : counter.taxCode}</p>
              <p className="mt-1 break-words">{counter.ownerName} → {subject.ownerName}</p>
            </div>}
          </section>}
          <label className="block space-y-1 text-xs font-medium">{lang === 'vi' ? 'Lý do yêu cầu' : 'Reason for the request'}<textarea required minLength={3} maxLength={1000} rows={3} className={crmInputClass} value={reason} data-testid="crm-transfer-reason" onChange={(event) => setReason(event.target.value)} /></label>
          {receiverName && <p className="break-words text-xs text-slate-600 dark:text-slate-300">{subject.ownerName} → {receiverName}{type === 'SWAP' && counterValid ? ` · ${lang === 'vi' ? 'Hai hồ sơ sẽ được đổi cùng một lần duyệt.' : 'Both accounts change ownership in one approval.'}` : ''}</p>}
          <p className="text-[11px] text-slate-500">{lang === 'vi' ? 'Gửi yêu cầu chưa đổi người phụ trách. Sau khi đủ xác nhận của Sales, quản lý có quyền trên toàn bộ khách hàng sẽ duyệt; người duyệt không được là người tạo yêu cầu hoặc bên giao/nhận. Báo giá và lô hàng giữ người phụ trách hiện tại.' : 'Submitting does not change ownership. After Sales consent, a manager with access to all affected accounts approves; the reviewer must not be the requester or a transferring/receiving owner. Quotations and shipments retain their current owners.'}</p>
        </fieldset>
        {error && <p role="alert" className="break-words text-xs text-rose-700 dark:text-rose-300">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <SecondaryButton type="button" onClick={close} disabled={busy}>{lang === 'vi' ? 'Đóng' : 'Close'}</SecondaryButton>
          <PrimaryButton type="submit" disabled={!canSend} data-testid="crm-submit-request">{busy && <Loader2 className="h-4 w-4 animate-spin" />}{lang === 'vi' ? 'Gửi yêu cầu' : 'Send request'}</PrimaryButton>
        </div>
      </form>}
    </div>
  </ModalDialog>;
};
