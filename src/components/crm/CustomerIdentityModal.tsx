import React, { useEffect, useRef, useState } from 'react';
import type { Customer, Language } from '../../domain/types';
import type { CustomerTaxLookupResult } from '../../domain/customerTransfers';
import { normalizeCustomerCountry } from '../../domain/customerIdentity';
import { ModalDialog, PrimaryButton, SecondaryButton } from '../ui/GlassPrimitives';
import { CustomerTaxCheck, type CustomerTaxCheckState } from './CustomerTaxCheck';
import { crmErrorText, crmInputClass, useCrmDialogFocus } from './crmUi';

export const CustomerIdentityModal: React.FC<{
  customer: Customer | null; lang: Language; sessionKey: string; enabled: boolean;
  lookupTax: (input: { taxCode: string; country: string; excludeCustomerId?: string }, signal?: AbortSignal) => Promise<CustomerTaxLookupResult>;
  onSave: (id: string, input: { taxCode: string; country: string }) => Promise<Customer>;
  onClose: () => void;
}> = ({ customer, lang, sessionKey, enabled, lookupTax, onSave, onClose }) => {
  const [taxCode, setTaxCode] = useState('');
  const [country, setCountry] = useState('VN');
  const [check, setCheck] = useState<CustomerTaxCheckState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checkVersion, setCheckVersion] = useState(0);
  const lock = useRef(false);
  const key = `${sessionKey}:${customer?.id || ''}`;
  const keyRef = useRef(key); keyRef.current = key;
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    lock.current = false; setBusy(false); setError(null); setCheck(null); setTaxCode(customer?.taxCode || '');
    try { setCountry(normalizeCustomerCountry(customer?.country || 'VN')); }
    catch { setCountry(customer?.country || 'VN'); }
  }, [key]);
  const close = () => { if (!lock.current) onClose(); };
  const focusRef = useCrmDialogFocus(Boolean(customer), close);
  const inputKey = `${sessionKey}:${country}:${taxCode}:${customer?.id || ''}`;
  const checked = !taxCode.trim() || (check?.inputKey === inputKey && check.status === 'CLEAR');
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!customer || !enabled || !checked || lock.current) return;
    lock.current = true; setBusy(true); setError(null);
    try { await onSave(customer.id, { taxCode: taxCode.trim(), country: normalizeCustomerCountry(country) }); if (mounted.current && keyRef.current === key) onClose(); }
    catch (caught) { if (mounted.current && keyRef.current === key) { setError(crmErrorText(caught, lang)); setCheck(null); setCheckVersion((value) => value + 1); } }
    finally { if (mounted.current && keyRef.current === key) { lock.current = false; setBusy(false); } }
  };
  return <ModalDialog open={Boolean(customer)} title={lang === 'vi' ? 'Cập nhật mã số thuế' : 'Update customer tax identity'} subtitle={customer?.companyName} onClose={close} maxWidthClass="max-w-lg">
    <div ref={focusRef} data-testid="crm-identity-editor">{customer && <form onSubmit={submit} className="space-y-4">
      <fieldset disabled={busy} className="grid min-w-0 grid-cols-[minmax(0,1fr)_6rem] gap-3">
        <label className="space-y-1 text-xs">{lang === 'vi' ? 'Mã số thuế (có thể để trống)' : 'Tax ID (optional)'}<input className={crmInputClass} value={taxCode} maxLength={64} onChange={(event) => setTaxCode(event.target.value)} data-testid="crm-edit-tax" /></label>
        <label className="space-y-1 text-xs">{lang === 'vi' ? 'Quốc gia' : 'Country'}<input required className={crmInputClass} value={country} maxLength={32} onChange={(event) => setCountry(event.target.value)} /></label>
      </fieldset>
      <CustomerTaxCheck taxCode={taxCode} country={country} excludeCustomerId={customer.id} enabled={enabled} sessionKey={sessionKey} lang={lang} lookup={lookupTax} onStateChange={setCheck} refreshToken={checkVersion} />
      {error && <p role="alert" className="break-words text-xs text-rose-700 dark:text-rose-300">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2"><SecondaryButton type="button" disabled={busy} onClick={close}>{lang === 'vi' ? 'Đóng' : 'Close'}</SecondaryButton><PrimaryButton type="submit" disabled={busy || !enabled || !checked}>{busy ? lang === 'vi' ? 'Đang lưu…' : 'Saving…' : lang === 'vi' ? 'Lưu MST' : 'Save tax ID'}</PrimaryButton></div>
    </form>}</div>
  </ModalDialog>;
};
