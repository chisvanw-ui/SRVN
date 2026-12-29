import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, Search, Building2, Phone, Mail, Calendar, FileText, ArrowRight, ArrowRightLeft } from 'lucide-react';
import { useOs } from '../store/OsContext';
import type { Customer, CustomerSegment, LeadStage } from '../domain/types';
import type { CustomerTaxMatch } from '../domain/customerTransfers';
import { isCustomerTransferPending } from '../domain/customerTransfers';
import { normalizeCustomerCountry } from '../domain/customerIdentity';
import { CustomerTaxCheck, type CustomerTaxCheckState } from '../components/crm/CustomerTaxCheck';
import { CustomerRequestComposeModal } from '../components/crm/CustomerRequestComposeModal';
import { CustomerRequestInbox } from '../components/crm/CustomerRequestInbox';
import { CustomerOwnerConfirmModal } from '../components/crm/CustomerOwnerConfirmModal';
import { CustomerIdentityModal } from '../components/crm/CustomerIdentityModal';
import { crmErrorText, crmInputClass, useCrmDialogFocus } from '../components/crm/crmUi';
import { computeCustomerProfitability, formatDisplayMoney } from '../domain/logisticsEngine';
import {
  canAccessSalesScopedRecord,
  getAssignableOwnerOptions,
  getSalesScopeLabel,
} from '../domain/rbac';
import {
  EmptyState,
  GlassCard,
  ModalDialog,
  PrimaryButton,
  SecondaryButton,
  SectionHeader,
  SegmentedTabs,
  StatusText,
} from '../components/ui/GlassPrimitives';

const STAGES: LeadStage[] = ['NEW', 'QUALIFIED', 'PROPOSAL', 'NEGOTIATION', 'WON'];
const newCustomerForm = () => ({
  companyName: '', taxCode: '', industry: 'Manufacturing & Export', city: 'TP. Hồ Chí Minh', country: 'VN',
  segment: 'GROWTH' as CustomerSegment, stage: 'QUALIFIED' as LeadStage,
  creditLimitUsd: 50000, paymentTermDays: 30, estimatedAnnualRevenueUsd: 120000,
  // Keep the contact ID for this form intent so a lost-response retry has an identical payload.
  contactId: `ct-${crypto.randomUUID()}`,
  contactName: '', contactRole: 'Logistics Manager', contactEmail: '', contactPhone: '',
});
const taxSearchKey = (value: string) => value.normalize('NFKC').toUpperCase().replace(/[\s.\-‐‑‒–—―]/g, '');
const newActivityForm = () => ({
  type: 'FOLLOW_UP' as 'CALL' | 'EMAIL' | 'MEETING' | 'FOLLOW_UP' | 'CONTRACT',
  summary: '', nextFollowUpDate: '',
});

export const CrmModule: React.FC = () => {
  const {
    state,
    lang,
    can,
    currentUser,
    crm,
    addCustomer,
    updateCustomerIdentity,
    updateCustomerStage,
    reassignCustomerOwner,
    addCustomerActivity,
    setActiveModule,
  } = useOs();
  const [view, setView] = useState<'directory' | 'pipeline' | 'requests'>('directory');
  const [segmentFilter, setSegmentFilter] = useState<'ALL' | CustomerSegment>('ALL');
  const [search, setSearch] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState(newCustomerForm);
  const [formSession, setFormSession] = useState(crm.sessionKey);
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createCheck, setCreateCheck] = useState<CustomerTaxCheckState | null>(null);
  const [createCheckVersion, setCreateCheckVersion] = useState(0);
  const [lookupOpen, setLookupOpen] = useState(false);
  const [lookupTax, setLookupTax] = useState('');
  const [lookupCountry, setLookupCountry] = useState('VN');
  const [composeSubject, setComposeSubject] = useState<CustomerTaxMatch | null>(null);
  const [ownerChangeId, setOwnerChangeId] = useState<string | null>(null);
  const [identityEditId, setIdentityEditId] = useState<string | null>(null);
  const [workflowLoading, setWorkflowLoading] = useState(false);
  const [workflowError, setWorkflowError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const actionRun = useRef(0);
  const createLock = useRef(false);
  const mounted = useRef(true);
  const sessionRef = useRef(crm.sessionKey); sessionRef.current = crm.sessionKey;
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; ++actionRun.current; }; }, []);
  useEffect(() => {
    ++actionRun.current; createLock.current = false;
    setFormSession(crm.sessionKey); setForm(newCustomerForm()); setCreateOpen(false); setCreateBusy(false); setCreateError(null); setCreateCheck(null);
    setComposeSubject(null); setOwnerChangeId(null); setIdentityEditId(null); setLookupOpen(false); setLookupTax(''); setLookupCountry('VN');
    setWorkflowLoading(false); setWorkflowError(null); setNotice(null); setSelectedCustomerId(null); setSearch('');
  }, [crm.sessionKey]);
  const closeCreate = () => { if (!createLock.current) { ++actionRun.current; setCreateOpen(false); } };
  const createFocus = useCrmDialogFocus(createOpen && formSession === crm.sessionKey, closeCreate);
  const createInputKey = `${crm.sessionKey}:${form.country}:${form.taxCode}:`;
  const identityChecked = !form.taxCode.trim() || (createCheck?.inputKey === createInputKey && createCheck.status === 'CLEAR');
  const crmReady = crm.enabled && crm.ready;

  const scopedCustomers = useMemo(
    () => state.customers.filter((c) => canAccessSalesScopedRecord(currentUser, c.ownerId, state.users)),
    [currentUser, state.customers, state.users]
  );

  const scopedShipments = useMemo(
    () => state.shipments.filter((s) => canAccessSalesScopedRecord(currentUser, s.salesOwnerId, state.users)),
    [currentUser, state.shipments, state.users]
  );

  const scopeLabel = useMemo(
    () => getSalesScopeLabel(currentUser, state.users, lang),
    [currentUser, lang, state.users]
  );

  const assignableOwners = useMemo(
    () => getAssignableOwnerOptions(currentUser, state.users),
    [currentUser, state.users]
  );

  const canReassignOwner =
    currentUser.role === 'super_admin' ||
    currentUser.role === 'executive_director' ||
    currentUser.role === 'sales_manager';

  const profitabilityMap = useMemo(() => {
    const rows = computeCustomerProfitability(scopedCustomers, scopedShipments, state.company.usdToCurrency);
    return new Map(rows.map((r) => [r.customerId, r]));
  }, [scopedCustomers, scopedShipments, state.company.usdToCurrency]);

  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedCustomers.filter((c) => {
      if (segmentFilter !== 'ALL' && c.segment !== segmentFilter) return false;
      if (!q) return true;
      return (
        c.companyName.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q) ||
        (Boolean(taxSearchKey(q)) && taxSearchKey(c.taxCode || '').includes(taxSearchKey(q))) ||
        c.industry.toLowerCase().includes(q) ||
        c.city.toLowerCase().includes(q)
      );
    });
  }, [scopedCustomers, search, segmentFilter]);

  const selectedCustomer: Customer | undefined = useMemo(
    () => scopedCustomers.find((c) => c.id === selectedCustomerId) || filteredCustomers[0],
    [filteredCustomers, scopedCustomers, selectedCustomerId]
  );

  const selectedProfit = selectedCustomer ? profitabilityMap.get(selectedCustomer.id) : undefined;

  // A note belongs to the account and session where it was started. Never carry a draft
  // into the next selected account (including a fallback after a scoped snapshot removes it).
  const activityKey = `${crm.sessionKey}:${selectedCustomer?.id || ''}`;
  const activityKeyRef = useRef(activityKey); activityKeyRef.current = activityKey;
  const [activityDraft, setActivityDraft] = useState(() => ({ key: activityKey, value: newActivityForm() }));
  const actForm = activityDraft.key === activityKey ? activityDraft.value : newActivityForm();
  const setActForm = (value: ReturnType<typeof newActivityForm>) => setActivityDraft({ key: activityKey, value });
  useEffect(() => { setActivityDraft({ key: activityKey, value: newActivityForm() }); }, [activityKey]);

  const handleCreateCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.companyName.trim() || !crmReady || !identityChecked || createLock.current || formSession !== crm.sessionKey) return;
    const session = crm.sessionKey;
    const run = ++actionRun.current;
    createLock.current = true; setCreateBusy(true); setCreateError(null);
    try {
    const created = await addCustomer({
      companyName: form.companyName.trim(),
      taxCode: form.taxCode.trim(),
      industry: form.industry,
      city: form.city,
      country: normalizeCustomerCountry(form.country),
      segment: form.segment,
      stage: form.stage,
      isLead: form.stage !== 'WON',
      ownerId: currentUser.id,
      ownerName: currentUser.name,
      creditLimitUsd: Number(form.creditLimitUsd),
      paymentTermDays: Number(form.paymentTermDays),
      estimatedAnnualRevenueUsd: Number(form.estimatedAnnualRevenueUsd),
      contacts: form.contactName.trim()
        ? [
            {
              id: form.contactId,
              name: form.contactName.trim(),
              role: form.contactRole,
              email: form.contactEmail.trim(),
              phone: form.contactPhone.trim(),
              primary: true,
            },
          ]
        : [],
    });
    if (mounted.current && sessionRef.current === session && actionRun.current === run) {
      setCreateOpen(false); setForm(newCustomerForm()); setSelectedCustomerId(created.id); setView('directory');
      setNotice(lang === 'vi' ? 'Đã lưu khách hàng trên máy chủ. Danh bạ đang cập nhật từ dữ liệu có phân quyền.' : 'Account saved on the server. The directory updates from the authorized data stream.');
    }
    } catch (error) {
      if (mounted.current && sessionRef.current === session && actionRun.current === run) {
        setCreateError(crmErrorText(error, lang)); setCreateCheck(null); setCreateCheckVersion((value) => value + 1);
      }
    } finally {
      if (mounted.current && sessionRef.current === session && actionRun.current === run) { createLock.current = false; setCreateBusy(false); }
    }
  };

  const requestCustomer = async (customerId: string) => {
    if (workflowLoading || !crmReady) return;
    const session = crm.sessionKey;
    const run = ++actionRun.current;
    setWorkflowLoading(true); setWorkflowError(null);
    try {
      const summary = await crm.getCustomerSummary(customerId);
      if (mounted.current && sessionRef.current === session && actionRun.current === run) setComposeSubject(summary);
    } catch (error) {
      if (mounted.current && sessionRef.current === session && actionRun.current === run) setWorkflowError(crmErrorText(error, lang));
    } finally {
      if (mounted.current && sessionRef.current === session && actionRun.current === run) setWorkflowLoading(false);
    }
  };
  const openMatchedCustomer = (match: CustomerTaxMatch) => {
    if (!match.canOpen) return;
    closeCreate(); setSelectedCustomerId(match.customerId); setView('directory'); setSearch('');
  };
  const requestMatchedCustomer = (match: CustomerTaxMatch) => {
    if (!match.canRequest) return;
    closeCreate(); setComposeSubject(match);
  };

  const handleLogActivity = (e: React.FormEvent) => {
    e.preventDefault();
    if (activityKeyRef.current !== activityKey || !selectedCustomer || !actForm.summary.trim()) return;
    addCustomerActivity(selectedCustomer.id, {
      date: new Date().toISOString().slice(0, 10),
      type: actForm.type,
      summary: actForm.summary.trim(),
      nextFollowUpDate: actForm.nextFollowUpDate || undefined,
    });
    setActForm(newActivityForm());
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title={lang === 'vi' ? 'Quản Lý Khách Hàng (CRM)' : 'CRM & Customers'}
        subtitle={
          lang === 'vi'
            ? `Lưu thông tin công ty, người liên hệ chính (PIC), lịch sử trao đổi và công nợ · ${scopeLabel}.`
            : `Manage customer profiles, primary contacts, follow-ups, pipeline, and profitability · ${scopeLabel}.`
        }
        actions={
          <>
            <SegmentedTabs
              tabs={[
                { id: 'directory', label: lang === 'vi' ? 'Danh bạ' : 'Accounts', count: scopedCustomers.length },
                { id: 'pipeline', label: lang === 'vi' ? 'Phễu Sales' : 'Pipeline' },
                { id: 'requests', label: lang === 'vi' ? 'Yêu cầu' : 'Requests', count: crm.incomingRequests.filter((request) => isCustomerTransferPending(request.status)).length },
              ]}
              activeId={view}
              onChange={(id) => setView(id as 'directory' | 'pipeline' | 'requests')}
            />
            <SecondaryButton size="sm" onClick={() => setLookupOpen((value) => !value)} aria-expanded={lookupOpen} data-testid="crm-toggle-tax-lookup">
              <Search className="h-4 w-4" />{lang === 'vi' ? 'Tra cứu MST' : 'Tax ID lookup'}
            </SecondaryButton>
            {can('crm:write') && (
              <PrimaryButton size="sm" disabled={!crmReady} onClick={() => { setCreateError(null); setCreateCheck(null); setCreateOpen(true); }} data-testid="crm-add-account">
                <Plus className="w-4 h-4" />
                {lang === 'vi' ? 'Thêm khách hàng / Lead' : 'Add Account / Lead'}
              </PrimaryButton>
            )}
          </>
        }
      />

      {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-xs text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200">{notice}</p>}
      {workflowError && <p role="alert" className="break-words text-xs text-rose-700 dark:text-rose-300">{workflowError}</p>}
      {crm.error && view !== 'requests' && <p role="alert" className="break-words rounded-xl bg-amber-50 p-3 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">{crm.error}</p>}
      {lookupOpen && <GlassCard className="min-w-0 space-y-3">
        <h2 className="text-sm font-semibold">{lang === 'vi' ? 'Tra cứu chính xác mã số thuế' : 'Find an account by exact tax ID'}</h2>
        <p className="text-xs text-slate-500">{lang === 'vi' ? 'Khách ngoài phạm vi của bạn chỉ hiện MST vừa nhập và Sales phụ trách. Gửi yêu cầu để nhận hoặc hoán đổi khách.' : 'Accounts outside your scope show only the entered tax ID and owner. Send a request to receive or swap the account.'}</p>
        <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-3">
          <label className="space-y-1 text-xs">{lang === 'vi' ? 'Mã số thuế' : 'Tax ID'}<input className={crmInputClass} value={lookupTax} maxLength={64} onChange={(event) => setLookupTax(event.target.value)} data-testid="crm-lookup-tax" /></label>
          <label className="space-y-1 text-xs">{lang === 'vi' ? 'Quốc gia' : 'Country'}<input className={crmInputClass} value={lookupCountry} maxLength={32} onChange={(event) => setLookupCountry(event.target.value)} data-testid="crm-lookup-country" /></label>
        </div>
        <CustomerTaxCheck taxCode={lookupTax} country={lookupCountry} enabled={crmReady} sessionKey={crm.sessionKey} lang={lang} lookup={crm.lookupTax} onOpenMatch={openMatchedCustomer} onRequestMatch={can('crm:write') ? requestMatchedCustomer : undefined} />
      </GlassCard>}

      {/* Search & Segment Filter Bar */}
      {view !== 'requests' && <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative max-w-sm w-full">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={lang === 'vi' ? 'Tìm công ty, mã KH, mã số thuế…' : 'Search company, account code, tax ID…'}
            data-testid="crm-customer-search"
            className="w-full pl-10 pr-4 py-2 rounded-xl text-sm glass-panel focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
        <SegmentedTabs
          tabs={[
            { id: 'ALL', label: lang === 'vi' ? 'Tất cả' : 'All' },
            { id: 'VIP', label: 'VIP' },
            { id: 'ENTERPRISE', label: 'Enterprise' },
            { id: 'GROWTH', label: 'Growth' },
            { id: 'SMB', label: 'SMB' },
          ]}
          activeId={segmentFilter}
          onChange={(id) => setSegmentFilter(id as 'ALL' | CustomerSegment)}
        />
      </div>}

      {view === 'requests' ? <CustomerRequestInbox requests={crm.requests} lang={lang} sessionKey={crm.sessionKey} onAction={crm.action} loading={crm.loading} error={crm.error} hasMore={Boolean(crm.nextCursor)} showingHistory={crm.showingHistory} onShowHistory={crm.showHistory} onShowPending={crm.showPending} onRefresh={crm.refresh} onLoadMore={crm.loadMore} /> : view === 'pipeline' ? (
        <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-5 gap-4">
          {STAGES.map((stage) => {
            const items = filteredCustomers.filter((c) => c.stage === stage);
            const totalEst = items.reduce((s, c) => s + c.estimatedAnnualRevenueUsd, 0);
            return (
              <GlassCard key={stage} padding="sm" className="flex flex-col min-h-[420px]">
                <div className="flex items-center justify-between pb-3 mb-3 border-b border-slate-200/75 dark:border-slate-800">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-100">{stage}</span>
                  <span className="text-xs font-mono text-slate-500">{items.length}</span>
                </div>
                <p className="text-[11px] font-mono text-slate-500 mb-3">
                  {lang === 'vi' ? 'Ước tính/năm: ' : 'Est. Annual: '}
                  {formatDisplayMoney(totalEst, state.company.displayCurrency, state.company.usdToCurrency, true)}
                </p>
                <div className="space-y-2.5 flex-1">
                  {items.map((c) => {
                    const nextIdx = STAGES.indexOf(stage) + 1;
                    return (
                      <div
                        key={c.id}
                        className="p-3 rounded-xl bg-white/70 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 space-y-2"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedCustomerId(c.id);
                            setView('directory');
                          }}
                          className="text-left text-xs font-bold text-slate-900 dark:text-white hover:text-blue-600 cursor-pointer block"
                        >
                          {c.companyName}
                        </button>
                        <p className="text-[11px] text-slate-500">
                          {c.segment} · {c.ownerName}
                        </p>
                        <div className="flex items-center justify-between pt-1">
                          <span className="text-xs font-mono font-semibold text-blue-700 dark:text-blue-400">
                            {formatDisplayMoney(c.estimatedAnnualRevenueUsd, state.company.displayCurrency, state.company.usdToCurrency, true)}
                          </span>
                          {can('crm:write') && nextIdx < STAGES.length && (
                            <button
                              type="button"
                              onClick={() => updateCustomerStage(c.id, STAGES[nextIdx])}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                            >
                              {STAGES[nextIdx]} <ArrowRight className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </GlassCard>
            );
          })}
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          {/* Customer Table */}
          <GlassCard className="xl:col-span-7 overflow-hidden" padding="none">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200/80 dark:border-slate-800 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    <th className="py-3 px-4">{lang === 'vi' ? 'Khách hàng' : 'Account'}</th>
                    <th className="py-3 px-4">{lang === 'vi' ? 'Phân khúc / Giai đoạn' : 'Segment / Stage'}</th>
                    <th className="py-3 px-4 text-right">{lang === 'vi' ? 'Doanh thu thực tế' : 'Actual Revenue'}</th>
                    <th className="py-3 px-4 text-right">{lang === 'vi' ? 'Lợi nhuận gộp' : 'Gross Profit'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/65 dark:divide-slate-800/70 text-xs">
                  {filteredCustomers.length === 0 ? (
                    <tr>
                      <td colSpan={4}>
                        <EmptyState
                          title={lang === 'vi' ? 'Không tìm thấy khách hàng' : 'No accounts found'}
                          description={lang === 'vi' ? 'Thử thay đổi từ khóa hoặc bộ lọc phân khúc.' : 'Adjust search terms or segment filters.'}
                        />
                      </td>
                    </tr>
                  ) : (
                    filteredCustomers.map((c) => {
                      const prof = profitabilityMap.get(c.id);
                      const isSel = selectedCustomer?.id === c.id;
                      return (
                        <tr
                          key={c.id}
                          onClick={() => setSelectedCustomerId(c.id)}
                          className={`cursor-pointer transition-colors ${
                            isSel
                              ? 'bg-blue-50/70 dark:bg-blue-950/35'
                              : 'hover:bg-slate-100/60 dark:hover:bg-slate-800/40'
                          }`}
                        >
                          <td className="py-3.5 px-4">
                            <p className="font-semibold text-slate-900 dark:text-white">{c.companyName}</p>
                            <p className="text-[11px] text-slate-500 mt-0.5">
                              <span className="break-all font-mono">{c.code}</span> · {c.industry} · {c.city}
                            </p>
                            <p className="mt-0.5 break-all font-mono text-[11px] text-slate-500">{c.taxCode ? `${lang === 'vi' ? 'MST' : 'Tax ID'}: ${c.taxCode}` : lang === 'vi' ? 'Chưa có MST' : 'No tax ID'}</p>
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="flex items-center gap-2">
                              <StatusText
                                label={c.segment}
                                tone={c.segment === 'VIP' ? 'accent' : c.segment === 'ENTERPRISE' ? 'info' : 'neutral'}
                              />
                              <span className="text-slate-300 dark:text-slate-700">/</span>
                              <StatusText label={c.stage} tone={c.stage === 'WON' ? 'success' : 'warning'} />
                            </div>
                            <p className="text-[11px] text-slate-500 mt-0.5">{c.ownerName}</p>
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono font-semibold text-slate-900 dark:text-slate-100">
                            {formatDisplayMoney(prof?.revenueUsd || 0, state.company.displayCurrency, state.company.usdToCurrency)}
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono">
                            <p className="font-semibold text-emerald-700 dark:text-emerald-400">
                              {formatDisplayMoney(prof?.grossProfitUsd || 0, state.company.displayCurrency, state.company.usdToCurrency)}
                            </p>
                            <p className="text-[11px] text-slate-500">{(prof?.marginPct || 0).toFixed(1)}% GP</p>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </GlassCard>

          {/* Customer 360 Detail Panel */}
          <GlassCard className="xl:col-span-5 space-y-5" padding="lg">
            {selectedCustomer ? (
              <>
                <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-200/80 dark:border-slate-800">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <Building2 className="w-3.5 h-3.5" />
                      <span className="break-all font-mono">{selectedCustomer.code}</span>
                      <span>·</span>
                      <span className="break-all">{lang === 'vi' ? 'MST: ' : 'Tax ID: '}{selectedCustomer.taxCode || (lang === 'vi' ? 'Chưa có MST' : 'No tax ID')}</span>
                    </div>
                    <h2 className="mt-1 text-lg font-bold text-slate-900 dark:text-white">
                      {selectedCustomer.companyName}
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {selectedCustomer.industry} · {selectedCustomer.city}, {selectedCustomer.country}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                      <span className="text-[11px] text-slate-500">
                        {lang === 'vi' ? 'Phụ trách:' : 'Owner:'}
                      </span>
                      <span className="text-[11px] font-semibold text-slate-800 dark:text-slate-200">{selectedCustomer.ownerName}</span>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {canReassignOwner && assignableOwners.some((owner) => owner.id !== selectedCustomer.ownerId) && <SecondaryButton size="sm" disabled={!crmReady} onClick={() => setOwnerChangeId(selectedCustomer.id)} data-testid="crm-reassign-owner">{lang === 'vi' ? 'Chuyển phụ trách' : 'Reassign owner'}</SecondaryButton>}
                      {can('crm:write') && <SecondaryButton size="sm" disabled={!crmReady} onClick={() => setIdentityEditId(selectedCustomer.id)} data-testid="crm-edit-identity">{lang === 'vi' ? 'Cập nhật MST' : 'Edit tax ID'}</SecondaryButton>}
                      {can('crm:write') && selectedCustomer.ownerId === currentUser.id && <SecondaryButton size="sm" disabled={!crmReady || workflowLoading} onClick={() => void requestCustomer(selectedCustomer.id)} data-testid="crm-request-own"><ArrowRightLeft className="h-3.5 w-3.5" />{workflowLoading ? lang === 'vi' ? 'Đang tải…' : 'Loading…' : lang === 'vi' ? 'Yêu cầu chuyển / đổi' : 'Request transfer / swap'}</SecondaryButton>}
                    </div>
                  </div>
                  <SecondaryButton size="sm" onClick={() => setActiveModule('quotations')}>
                    {lang === 'vi' ? 'Báo giá' : 'Quote'}
                  </SecondaryButton>
                </div>

                {/* Profitability & Credit Metrics */}
                <div className="grid grid-cols-3 gap-3 text-xs">
                  <div>
                    <p className="text-slate-500">{lang === 'vi' ? 'Lợi nhuận thực tế' : 'Actual GP'}</p>
                    <p className="mt-1 font-mono text-sm font-bold text-emerald-700 dark:text-emerald-400">
                      {formatDisplayMoney(selectedProfit?.grossProfitUsd || 0, state.company.displayCurrency, state.company.usdToCurrency)}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">{lang === 'vi' ? 'Hạn mức tín dụng' : 'Credit Limit'}</p>
                    <p className="mt-1 font-mono text-sm font-bold text-slate-900 dark:text-white">
                      {formatDisplayMoney(selectedCustomer.creditLimitUsd, state.company.displayCurrency, state.company.usdToCurrency, true)}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">{lang === 'vi' ? 'Công nợ / TEU' : 'Terms / TEU'}</p>
                    <p className="mt-1 font-mono text-sm font-bold text-slate-900 dark:text-white">
                      Net {selectedCustomer.paymentTermDays}d · {selectedProfit?.teu || 0} TEU
                    </p>
                  </div>
                </div>

                {/* Contacts */}
                <div>
                  <h3 className="text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">
                    {lang === 'vi' ? 'Đầu mối liên hệ' : 'Key Contacts'}
                  </h3>
                  <div className="space-y-2">
                    {selectedCustomer.contacts.map((ct) => (
                      <div
                        key={ct.id}
                        className="flex flex-wrap items-center justify-between gap-2 py-2 border-b border-slate-200/60 dark:border-slate-800/70 text-xs"
                      >
                        <div>
                          <p className="font-semibold text-slate-900 dark:text-slate-100">{ct.name}</p>
                          <p className="text-[11px] text-slate-500">{ct.role}</p>
                        </div>
                        <div className="text-right text-[11px] text-slate-600 dark:text-slate-400 space-y-0.5">
                          <p className="flex items-center justify-end gap-1"><Mail className="w-3 h-3" /> {ct.email}</p>
                          <p className="flex items-center justify-end gap-1 font-mono"><Phone className="w-3 h-3" /> {ct.phone}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Contracts */}
                {selectedCustomer.contracts.length > 0 && (
                  <div>
                    <h3 className="text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">
                      {lang === 'vi' ? 'Hợp đồng dịch vụ' : 'Service Contracts'}
                    </h3>
                    {selectedCustomer.contracts.map((con) => (
                      <div key={con.id} className="flex items-center justify-between text-xs py-1.5">
                        <span className="flex items-center gap-1.5 font-mono font-semibold text-slate-800 dark:text-slate-200">
                          <FileText className="w-3.5 h-3.5 text-blue-600" /> {con.contractNo}
                        </span>
                        <span className="font-mono text-slate-500">
                          {con.validFrom} → {con.validTo}
                        </span>
                        <StatusText label={con.status} tone={con.status === 'ACTIVE' ? 'success' : 'warning'} />
                      </div>
                    ))}
                  </div>
                )}

                {/* Activity Timeline + Quick Log */}
                <div>
                  <h3 className="text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">
                    {lang === 'vi' ? 'Nhật ký tương tác & Follow-up' : 'Activity Timeline & Follow-ups'}
                  </h3>
                  {can('crm:write') && (
                    <form onSubmit={handleLogActivity} className="mb-3 space-y-2" data-testid="crm-activity-form">
                      <div className="flex gap-2">
                        <select
                          value={actForm.type}
                          onChange={(e) => setActForm({ ...actForm, type: e.target.value as any })}
                          className="px-2.5 py-1.5 rounded-lg text-xs bg-white/80 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                        >
                          <option value="FOLLOW_UP">Follow-up</option>
                          <option value="CALL">Call</option>
                          <option value="EMAIL">Email</option>
                          <option value="MEETING">Meeting</option>
                        </select>
                        <input
                          type="date"
                          value={actForm.nextFollowUpDate}
                          onChange={(e) => setActForm({ ...actForm, nextFollowUpDate: e.target.value })}
                          className="px-2.5 py-1.5 rounded-lg text-xs bg-white/80 dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                        />
                      </div>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={actForm.summary}
                          data-testid="crm-activity-summary"
                          onChange={(e) => setActForm({ ...actForm, summary: e.target.value })}
                          placeholder={lang === 'vi' ? 'Ghi chú cuộc gọi, lịch hẹn, yêu cầu khách...' : 'Log call note, meeting summary...'}
                          className="flex-1 px-3 py-1.5 rounded-lg text-xs bg-white/80 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                        <PrimaryButton size="sm" type="submit">
                          {lang === 'vi' ? 'Lưu' : 'Log'}
                        </PrimaryButton>
                      </div>
                    </form>
                  )}

                  <div className="space-y-2.5 max-h-52 overflow-y-auto pr-1">
                    {selectedCustomer.activities.map((a) => (
                      <div key={a.id} className="text-xs pb-2.5 border-b border-slate-200/60 dark:border-slate-800/70 last:border-0">
                        <div className="flex items-center justify-between text-[11px] text-slate-500">
                          <span className="font-semibold text-blue-700 dark:text-blue-400">{a.type}</span>
                          <span className="font-mono">{a.date} · {a.authorName}</span>
                        </div>
                        <p className="mt-1 text-slate-700 dark:text-slate-300">{a.summary}</p>
                        {a.nextFollowUpDate && (
                          <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-400 flex items-center gap-1">
                            <Calendar className="w-3 h-3" /> Follow-up: {a.nextFollowUpDate}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </>
            ) : (
              <EmptyState
                title={lang === 'vi' ? 'Chọn một khách hàng' : 'Select an account'}
                description={lang === 'vi' ? 'Nhấn vào dòng bất kỳ để xem hồ sơ 360°.' : 'Click a row to inspect Customer 360°.'}
              />
            )}
          </GlassCard>
        </div>
      )}

      {/* Create Customer Modal */}
      <ModalDialog
        open={createOpen && formSession === crm.sessionKey}
        onClose={closeCreate}
        title={lang === 'vi' ? 'Tạo Hồ Sơ Khách Hàng / Lead Mới' : 'Create Customer / Lead'}
      >
        <div ref={createFocus}><form onSubmit={handleCreateCustomer} className="space-y-4 text-xs" data-testid="crm-create-form">
        <fieldset disabled={createBusy} className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="block font-semibold mb-1">{lang === 'vi' ? 'Tên doanh nghiệp *' : 'Company Name *'}</label>
            <input
              required
              value={form.companyName}
              data-testid="crm-create-company"
              onChange={(e) => setForm({ ...form, companyName: e.target.value })}
              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">{lang === 'vi' ? 'Mã số thuế' : 'Tax Code'}</label>
            <input
              value={form.taxCode}
              maxLength={64}
              data-testid="crm-create-tax"
              onChange={(e) => setForm({ ...form, taxCode: e.target.value })}
              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">{lang === 'vi' ? 'Mã quốc gia (VN, SG…)' : 'Country code (VN, SG…)'}
              <input required value={form.country} maxLength={32} onChange={(event) => setForm({ ...form, country: event.target.value })} className={crmInputClass} data-testid="crm-create-country" />
            </label>
          </div>
          <div className="sm:col-span-2">
            <CustomerTaxCheck taxCode={form.taxCode} country={form.country} enabled={crmReady} sessionKey={crm.sessionKey} lang={lang} lookup={crm.lookupTax} onStateChange={setCreateCheck} refreshToken={createCheckVersion} onOpenMatch={openMatchedCustomer} onRequestMatch={requestMatchedCustomer} />
          </div>
          <div>
            <label className="block font-semibold mb-1">{lang === 'vi' ? 'Ngành hàng' : 'Industry'}</label>
            <input
              value={form.industry}
              onChange={(e) => setForm({ ...form, industry: e.target.value })}
              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">{lang === 'vi' ? 'Phân khúc' : 'Segment'}</label>
            <select
              value={form.segment}
              onChange={(e) => setForm({ ...form, segment: e.target.value as CustomerSegment })}
              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
            >
              <option value="VIP">VIP</option>
              <option value="ENTERPRISE">ENTERPRISE</option>
              <option value="GROWTH">GROWTH</option>
              <option value="SMB">SMB</option>
            </select>
          </div>
          <div>
            <label className="block font-semibold mb-1">{lang === 'vi' ? 'Giai đoạn Pipeline' : 'Pipeline Stage'}</label>
            <select
              value={form.stage}
              onChange={(e) => setForm({ ...form, stage: e.target.value as LeadStage })}
              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
            >
              {STAGES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-semibold mb-1">{lang === 'vi' ? 'Hạn mức tín dụng (USD)' : 'Credit Limit (USD)'}</label>
            <input
              type="number"
              min={0}
              value={form.creditLimitUsd}
              onChange={(e) => setForm({ ...form, creditLimitUsd: Number(e.target.value) })}
              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">{lang === 'vi' ? 'Người liên hệ chính' : 'Primary Contact'}</label>
            <input
              value={form.contactName}
              data-testid="crm-create-contact"
              onChange={(e) => setForm({ ...form, contactName: e.target.value })}
              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">Email</label>
            <input
              type="email"
              value={form.contactEmail}
              onChange={(e) => setForm({ ...form, contactEmail: e.target.value })}
              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">{lang === 'vi' ? 'Điện thoại' : 'Phone'}</label>
            <input
              value={form.contactPhone}
              onChange={(e) => setForm({ ...form, contactPhone: e.target.value })}
              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono"
            />
          </div>
          </fieldset>
          {createError && <p role="alert" className="break-words text-xs text-rose-700 dark:text-rose-300">{createError}</p>}
          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <SecondaryButton type="button" disabled={createBusy} onClick={closeCreate}>
              {lang === 'vi' ? 'Hủy' : 'Cancel'}
            </SecondaryButton>
            <PrimaryButton type="submit" disabled={createBusy || !crmReady || !identityChecked || !form.companyName.trim()} data-testid="crm-save-account">{createBusy ? lang === 'vi' ? 'Đang lưu…' : 'Saving…' : lang === 'vi' ? 'Lưu khách hàng' : 'Save Account'}</PrimaryButton>
          </div>
        </form></div>
      </ModalDialog>
      <CustomerRequestComposeModal key={`compose:${crm.sessionKey}`} subject={formSession === crm.sessionKey ? composeSubject : null} actor={currentUser} ownCustomers={scopedCustomers.filter((customer) => customer.ownerId === currentUser.id)} participants={crm.participants} lang={lang} sessionKey={crm.sessionKey} enabled={crmReady} lookupTax={crm.lookupTax} getCustomerSummary={crm.getCustomerSummary} createRequest={crm.createRequest} onClose={() => setComposeSubject(null)} onCreated={() => { setView('requests'); setNotice(lang === 'vi' ? 'Đã gửi yêu cầu. Chờ Sales xác nhận và quản lý duyệt.' : 'Request sent. Awaiting Sales consent and manager approval.'); }} />
      <CustomerOwnerConfirmModal key={`owner:${crm.sessionKey}`} customer={formSession === crm.sessionKey && canReassignOwner ? scopedCustomers.find((customer) => customer.id === ownerChangeId) || null : null} owners={assignableOwners} lang={lang} sessionKey={crm.sessionKey} onConfirm={reassignCustomerOwner} onClose={() => setOwnerChangeId(null)} />
      <CustomerIdentityModal key={`identity:${crm.sessionKey}`} customer={formSession === crm.sessionKey && can('crm:write') ? scopedCustomers.find((customer) => customer.id === identityEditId) || null : null} lang={lang} sessionKey={crm.sessionKey} enabled={crmReady} lookupTax={crm.lookupTax} onSave={updateCustomerIdentity} onClose={() => setIdentityEditId(null)} />
    </div>
  );
};
