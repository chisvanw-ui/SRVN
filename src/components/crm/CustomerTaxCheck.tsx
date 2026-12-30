import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2 } from 'lucide-react';
import { normalizeCustomerTaxIdentity } from '../../domain/customerIdentity';
import type { CustomerTaxLookupResult, CustomerTaxMatch } from '../../domain/customerTransfers';
import type { Language } from '../../domain/types';
import { SecondaryButton } from '../ui/GlassPrimitives';
import { crmErrorText } from './crmUi';

export interface CustomerTaxCheckState {
  inputKey: string;
  status: 'EMPTY' | 'CHECKING' | 'CLEAR' | 'DUPLICATE' | 'ERROR';
  result?: CustomerTaxLookupResult;
  error?: string;
}

export interface CustomerTaxCheckProps {
  taxCode: string;
  country: string;
  excludeCustomerId?: string;
  enabled: boolean;
  sessionKey: string;
  lang: Language;
  lookup: (input: { taxCode: string; country: string; excludeCustomerId?: string }, signal?: AbortSignal) => Promise<CustomerTaxLookupResult>;
  onStateChange?: (state: CustomerTaxCheckState) => void;
  onOpenMatch?: (match: CustomerTaxMatch) => void;
  onRequestMatch?: (match: CustomerTaxMatch) => void;
  purpose?: 'duplicate' | 'selection';
  selectOwnerId?: string;
  onSelectMatch?: (match: CustomerTaxMatch) => void;
  refreshToken?: number;
}

export const CustomerTaxCheck: React.FC<CustomerTaxCheckProps> = ({ taxCode, country, excludeCustomerId, enabled, sessionKey, lang, lookup, onStateChange, onOpenMatch, onRequestMatch, purpose = 'duplicate', selectOwnerId, onSelectMatch, refreshToken = 0 }) => {
  const inputKey = `${sessionKey}:${country}:${taxCode}:${excludeCustomerId || ''}`;
  const [state, setState] = useState<CustomerTaxCheckState>({ inputKey, status: 'EMPTY' });
  const [retry, setRetry] = useState(0);
  const resultRef = useRef(onStateChange);
  resultRef.current = onStateChange;
  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    const publish = (next: CustomerTaxCheckState) => {
      if (!cancelled) { setState(next); resultRef.current?.(next); }
    };
    let normalized;
    try { normalized = normalizeCustomerTaxIdentity(taxCode, country); }
    catch (error) { publish({ inputKey, status: 'ERROR', error: crmErrorText(error, lang) }); return; }
    if (!normalized) { publish({ inputKey, status: 'EMPTY' }); return; }
    if (!enabled) {
      publish({ inputKey, status: 'ERROR', error: lang === 'vi' ? 'Đăng nhập cloud để kiểm tra MST trên toàn CRM.' : 'Sign in to the cloud workspace to check this tax ID across CRM.' });
      return;
    }
    publish({ inputKey, status: 'CHECKING' });
    const timer = window.setTimeout(() => {
      void lookup({ taxCode, country, excludeCustomerId }, controller.signal).then((result) => {
        publish({ inputKey, status: result.status === 'DUPLICATE' ? 'DUPLICATE' : result.status === 'UNIDENTIFIED' ? 'EMPTY' : 'CLEAR', result });
      }).catch((error) => {
        if (!controller.signal.aborted) publish({ inputKey, status: 'ERROR', error: crmErrorText(error, lang) });
      });
    }, 400);
    return () => { cancelled = true; window.clearTimeout(timer); controller.abort(); };
  }, [taxCode, country, excludeCustomerId, enabled, sessionKey, lang, lookup, inputKey, retry, refreshToken]);

  const shown = state.inputKey === inputKey ? state : { inputKey, status: taxCode.trim() ? 'CHECKING' as const : 'EMPTY' as const };
  if (shown.status === 'EMPTY') return <p className="text-[11px] text-slate-500" data-testid="crm-tax-status">{lang === 'vi' ? 'Chưa có MST: hồ sơ được ghi rõ là chưa định danh thuế, không tự điền MST mẫu.' : 'No tax ID: this account remains unidentified; no sample tax ID is inserted.'}</p>;
  if (shown.status === 'CHECKING') return <p role="status" className="flex items-center gap-2 text-xs text-slate-500" data-testid="crm-tax-status"><Loader2 className="h-3.5 w-3.5 animate-spin" />{lang === 'vi' ? 'Đang kiểm tra trùng MST…' : 'Checking for a duplicate tax ID…'}</p>;
  if (shown.status === 'CLEAR') return <p role="status" className="flex items-start gap-2 text-xs text-emerald-700 dark:text-emerald-300" data-testid="crm-tax-status"><CheckCircle2 className="h-4 w-4 shrink-0" />{purpose === 'selection' ? lang === 'vi' ? 'Không tìm thấy khách hàng có MST này.' : 'No account matches this tax ID.' : lang === 'vi' ? 'Chưa có hồ sơ trùng MST trong CRM. Hệ thống kiểm tra lại khi lưu.' : 'No matching tax ID found in CRM. It will be checked again when saving.'}</p>;
  if (shown.status === 'ERROR') return <div role="alert" className="space-y-2 text-xs text-rose-700 dark:text-rose-300" data-testid="crm-tax-status"><p className="break-words">{shown.error}</p><SecondaryButton size="sm" type="button" disabled={!enabled} onClick={() => setRetry((value) => value + 1)}>{lang === 'vi' ? 'Kiểm tra lại' : 'Check again'}</SecondaryButton></div>;
  return <div role="alert" className="min-w-0 space-y-2 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs dark:border-amber-800 dark:bg-amber-950/20" data-testid="crm-tax-duplicate">
    <p className="flex items-start gap-2 font-semibold text-amber-900 dark:text-amber-200"><AlertTriangle className="h-4 w-4 shrink-0" />{purpose === 'selection' ? lang === 'vi' ? 'Kết quả tra cứu khách hàng theo MST' : 'Accounts matching this tax ID' : lang === 'vi' ? 'MST đã có trong CRM — tránh tạo khách hàng trùng.' : 'This tax ID already exists in CRM — avoid creating a duplicate.'}</p>
    {shown.result?.matches.filter((match) => !selectOwnerId || match.ownerId === selectOwnerId).map((match) => <div key={match.customerId} className="min-w-0 space-y-1 border-t border-amber-200/70 pt-2 dark:border-amber-800">
      <p className="font-semibold break-words">{match.canOpen && match.companyName ? match.companyName : lang === 'vi' ? 'Khách hàng thuộc phạm vi Sales khác' : 'Account assigned outside your scope'}</p>
      <p className="break-all font-mono text-[11px]">{match.country} · {match.taxCode}</p>
      <p className="break-words">{lang === 'vi' ? 'Phụ trách: ' : 'Owner: '}{match.ownerName}</p>
      <div className="flex flex-wrap gap-2 pt-1">
        {match.canOpen && onOpenMatch && <SecondaryButton size="sm" type="button" onClick={() => onOpenMatch(match)}>{lang === 'vi' ? 'Mở hồ sơ' : 'Open account'}</SecondaryButton>}
        {match.canRequest && onRequestMatch && <SecondaryButton size="sm" type="button" onClick={() => onRequestMatch(match)} data-testid="crm-request-duplicate">{lang === 'vi' ? 'Yêu cầu chuyển / đổi khách' : 'Request transfer / swap'}</SecondaryButton>}
        {onSelectMatch && (match.canOpen || match.canRequest) && <SecondaryButton size="sm" type="button" onClick={() => onSelectMatch(match)} data-testid="crm-select-swap-match">{lang === 'vi' ? 'Chọn khách để hoán đổi' : 'Select account for swap'}</SecondaryButton>}
      </div>
    </div>)}
    {selectOwnerId && !shown.result?.matches.some((match) => match.ownerId === selectOwnerId) && <p>{lang === 'vi' ? 'Khách này không thuộc Sales nhận khách đã chọn. Vui lòng kiểm tra lại MST.' : 'This account does not belong to the selected receiving Sales. Check the tax ID.'}</p>}
    <p className="text-[11px] text-amber-800 dark:text-amber-300">{lang === 'vi' ? 'Kết quả này chỉ đối chiếu dữ liệu CRM, không xác minh tình trạng đăng ký thuế.' : 'This compares CRM records only; it does not verify tax registration status.'}</p>
  </div>;
};
