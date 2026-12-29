import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, Loader2 } from 'lucide-react';
import type { CustomerTransferAction, CustomerTransferRequestView } from '../../domain/customerTransfers';
import type { Language } from '../../domain/types';
import { ModalDialog, PrimaryButton, SecondaryButton, StatusText } from '../ui/GlassPrimitives';
import { crmErrorText, crmInputClass, customerRequestAction, customerRequestStatus, useCrmDialogFocus } from './crmUi';

export interface CustomerRequestReviewModalProps {
  request: CustomerTransferRequestView | null;
  lang: Language;
  sessionKey: string;
  onClose: () => void;
  onAction: (request: CustomerTransferRequestView, action: CustomerTransferAction, reason: string) => Promise<unknown>;
}

export const CustomerRequestReviewModal: React.FC<CustomerRequestReviewModalProps> = ({ request, lang, sessionKey, onClose, onAction }) => {
  const [chosen, setChosen] = useState<CustomerTransferAction | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const operationRef = useRef({ sessionKey, requestId: request?.id, revision: request?.revision, generation: 0, mounted: true, busy: false });
  const current = operationRef.current;
  if (current.sessionKey !== sessionKey || current.requestId !== request?.id || current.revision !== request?.revision) {
    current.sessionKey = sessionKey; current.requestId = request?.id; current.revision = request?.revision; current.generation += 1;
  }
  useEffect(() => {
    current.mounted = true;
    return () => { current.mounted = false; current.generation += 1; };
  }, [current]);
  useEffect(() => {
    setChosen(null); setReason(''); setError(''); setBusy(false); current.busy = false;
  }, [request?.id, request?.revision, sessionKey, current]);
  const close = () => { if (!current.busy) onClose(); };
  const contentRef = useCrmDialogFocus(Boolean(request), close);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!request || !chosen || current.busy || !request.allowedActions.includes(chosen)) return;
    if ((chosen === 'REJECT' || chosen === 'CANCEL') && reason.trim().length < 3) return;
    const generation = current.generation;
    current.busy = true; setBusy(true); setError('');
    try {
      await onAction(request, chosen, reason.trim());
      if (current.mounted && current.generation === generation) onClose();
    } catch (cause) {
      if (current.mounted && current.generation === generation) setError(crmErrorText(cause, lang));
    } finally {
      if (current.mounted && current.generation === generation) { current.busy = false; setBusy(false); }
    }
  };
  return <ModalDialog open={Boolean(request)} onClose={close}
    title={lang === 'vi' ? 'Yêu cầu chuyển / hoán đổi khách hàng' : 'Customer transfer / swap request'}
    subtitle={lang === 'vi' ? 'Sales liên quan xác nhận, sau đó quản lý có thẩm quyền duyệt.' : 'The involved Sales consent, then an authorized manager approves.'}>
    {request && <div ref={contentRef} className="min-w-0 space-y-4 text-xs" data-testid="crm-request-review">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <StatusText label={customerRequestStatus(request.status, lang)} tone={request.status === 'APPROVED' ? 'success' : request.status === 'REJECTED' || request.status === 'STALE' ? 'danger' : 'info'} />
        <span className="text-slate-500">{request.type === 'SWAP' ? lang === 'vi' ? 'Hoán đổi hai khách' : 'Two-account swap' : lang === 'vi' ? 'Chuyển một khách' : 'One-account transfer'}</span>
      </div>
      <div className="space-y-2">
        {request.legs.map((leg, index) => <div key={leg.customerId} className="min-w-0 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-700 dark:bg-slate-900/50">
          <p className="font-semibold break-words text-slate-900 dark:text-slate-100">{index + 1}. {leg.companyName || (lang === 'vi' ? 'Khách hàng theo MST' : 'Account identified by tax ID')}</p>
          <p className="mt-1 break-all text-slate-500">{leg.customerCode && `${leg.customerCode} · `}{leg.country} · {lang === 'vi' ? 'MST' : 'Tax ID'}: {leg.taxCode || '—'}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2 font-medium"><span className="break-words">{leg.fromOwnerName}</span><ArrowRight className="h-4 w-4 shrink-0 text-blue-600" /><span className="break-words">{leg.toOwnerName}</span></div>
        </div>)}
      </div>
      <div className="rounded-xl border border-blue-100 bg-blue-50/50 p-3 dark:border-blue-900 dark:bg-blue-950/20">
        <p className="font-semibold">{lang === 'vi' ? 'Lý do yêu cầu' : 'Request reason'}</p>
        <p className="mt-1 whitespace-pre-wrap break-words text-slate-600 dark:text-slate-300">{request.reason}</p>
        <p className="mt-2 text-[11px] text-slate-500">{lang === 'vi' ? `Đã xác nhận: ${request.consentIds.length}/${request.participantIds.length} Sales liên quan.` : `Consented: ${request.consentIds.length}/${request.participantIds.length} involved Sales.`}</p>
      </div>
      {request.decisionReason && <div className="rounded-xl border border-slate-200 p-3 dark:border-slate-700" data-testid="crm-decision-reason">
        <p className="font-semibold">{lang === 'vi' ? 'Ghi chú / lý do xử lý' : 'Decision note / reason'}</p>
        <p className="mt-1 whitespace-pre-wrap break-words text-slate-600 dark:text-slate-300">{request.decisionReason}</p>
      </div>}
      <p className="text-[11px] text-slate-500">{lang === 'vi' ? 'Chỉ chuyển quyền phụ trách hồ sơ khách hàng. Báo giá và lô hàng hiện có giữ người phụ trách riêng.' : 'This changes ownership of the customer profile. Existing quotations and shipments retain their own owners.'}</p>
      {request.allowedActions.length === 0 && <p role="status" className="text-slate-500">{lang === 'vi' ? 'Không có thao tác cần bạn xử lý ở trạng thái hiện tại.' : 'No action is required from you at the current stage.'}</p>}
      {!chosen && <div className="flex flex-wrap justify-end gap-2">
        <SecondaryButton type="button" onClick={close}>{lang === 'vi' ? 'Đóng' : 'Close'}</SecondaryButton>
        {request.allowedActions.map((action) => action === 'ACCEPT' || action === 'APPROVE'
          ? <PrimaryButton key={action} type="button" data-testid={`crm-action-${action.toLowerCase()}`} onClick={() => setChosen(action)}><Check className="h-4 w-4" />{customerRequestAction(action, lang)}</PrimaryButton>
          : <SecondaryButton key={action} type="button" data-testid={`crm-action-${action.toLowerCase()}`} onClick={() => setChosen(action)}>{customerRequestAction(action, lang)}</SecondaryButton>)}
      </div>}
      {chosen && <form onSubmit={submit} className="space-y-3 border-t border-slate-200 pt-3 dark:border-slate-700">
        <p className="font-semibold">{customerRequestAction(chosen, lang)}</p>
        {chosen === 'ACCEPT' && <p className="text-slate-500">{lang === 'vi' ? 'Xác nhận này chưa đổi người phụ trách. Yêu cầu sẽ chờ quản lý duyệt khi đủ đồng ý.' : 'Consent does not change ownership yet. The request proceeds to manager approval when everyone agrees.'}</p>}
        {chosen === 'APPROVE' && <p className="text-slate-500">{lang === 'vi' ? 'Xác nhận để thực hiện toàn bộ thay đổi trong yêu cầu. Hệ thống kiểm tra lại chủ sở hữu và phạm vi team trước khi ghi.' : 'Confirm to apply all changes in this request. Ownership and team scope are checked again before saving.'}</p>}
        <label className="block font-medium">{lang === 'vi' ? 'Ghi chú / lý do' : 'Note / reason'}{(chosen === 'REJECT' || chosen === 'CANCEL') && ' *'}
          <textarea className={`${crmInputClass} mt-1 resize-y`} rows={3} maxLength={1000} value={reason} disabled={busy}
            onChange={(event) => setReason(event.target.value)} required={chosen === 'REJECT' || chosen === 'CANCEL'} minLength={chosen === 'REJECT' || chosen === 'CANCEL' ? 3 : undefined} data-testid="crm-action-reason" />
        </label>
        {error && <p role="alert" className="break-words text-rose-700 dark:text-rose-300">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <SecondaryButton type="button" disabled={busy} onClick={() => { setChosen(null); setError(''); }}>{lang === 'vi' ? 'Quay lại' : 'Back'}</SecondaryButton>
          <PrimaryButton type="submit" disabled={busy || !request.allowedActions.includes(chosen) || ((chosen === 'REJECT' || chosen === 'CANCEL') && reason.trim().length < 3)} data-testid="crm-confirm-action">
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}{busy ? lang === 'vi' ? 'Đang xử lý…' : 'Processing…' : lang === 'vi' ? 'Xác nhận' : 'Confirm'}
          </PrimaryButton>
        </div>
      </form>}
    </div>}
  </ModalDialog>;
};
