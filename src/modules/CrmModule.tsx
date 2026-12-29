import React, { useMemo, useState } from 'react';
import { Plus, Search, Building2, Phone, Mail, Calendar, FileText, ArrowRight } from 'lucide-react';
import { useOs } from '../store/OsContext';
import type { Customer, CustomerSegment, LeadStage } from '../domain/types';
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

export const CrmModule: React.FC = () => {
  const {
    state,
    lang,
    can,
    currentUser,
    addCustomer,
    updateCustomerStage,
    reassignCustomerOwner,
    addCustomerActivity,
    setActiveModule,
  } = useOs();
  const [view, setView] = useState<'directory' | 'pipeline'>('directory');
  const [segmentFilter, setSegmentFilter] = useState<'ALL' | CustomerSegment>('ALL');
  const [search, setSearch] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  // New Customer form state
  const [form, setForm] = useState({
    companyName: '',
    taxCode: '',
    industry: 'Manufacturing & Export',
    city: 'TP. Hồ Chí Minh',
    country: 'Vietnam',
    segment: 'GROWTH' as CustomerSegment,
    stage: 'QUALIFIED' as LeadStage,
    creditLimitUsd: 50000,
    paymentTermDays: 30,
    estimatedAnnualRevenueUsd: 120000,
    contactName: '',
    contactRole: 'Logistics Manager',
    contactEmail: '',
    contactPhone: '',
  });

  // Activity form state
  const [actForm, setActForm] = useState({
    type: 'FOLLOW_UP' as 'CALL' | 'EMAIL' | 'MEETING' | 'FOLLOW_UP' | 'CONTRACT',
    summary: '',
    nextFollowUpDate: '',
  });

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

  const handleCreateCustomer = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.companyName.trim()) return;
    addCustomer({
      companyName: form.companyName.trim(),
      taxCode: form.taxCode.trim() || '0319000000',
      industry: form.industry,
      city: form.city,
      country: form.country,
      segment: form.segment,
      stage: form.stage,
      isLead: form.stage !== 'WON',
      ownerId: currentUser.id,
      ownerName: currentUser.name,
      creditLimitUsd: Number(form.creditLimitUsd) || 30000,
      paymentTermDays: Number(form.paymentTermDays) || 30,
      estimatedAnnualRevenueUsd: Number(form.estimatedAnnualRevenueUsd) || 100000,
      contacts: form.contactName
        ? [
            {
              id: `ct-${Date.now()}`,
              name: form.contactName,
              role: form.contactRole,
              email: form.contactEmail || 'contact@company.vn',
              phone: form.contactPhone || '+84 900 000 000',
              primary: true,
            },
          ]
        : [],
    });
    setCreateOpen(false);
    setForm({ ...form, companyName: '', taxCode: '', contactName: '', contactEmail: '', contactPhone: '' });
  };

  const handleLogActivity = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCustomer || !actForm.summary.trim()) return;
    addCustomerActivity(selectedCustomer.id, {
      date: new Date().toISOString().slice(0, 10),
      type: actForm.type,
      summary: actForm.summary.trim(),
      nextFollowUpDate: actForm.nextFollowUpDate || undefined,
    });
    setActForm({ type: 'FOLLOW_UP', summary: '', nextFollowUpDate: '' });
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
                { id: 'directory', label: lang === 'vi' ? 'Danh bạ & 360°' : 'Accounts & 360°', count: scopedCustomers.length },
                { id: 'pipeline', label: lang === 'vi' ? 'Phễu bán hàng' : 'Sales Pipeline' },
              ]}
              activeId={view}
              onChange={(id) => setView(id as 'directory' | 'pipeline')}
            />
            {can('crm:write') && (
              <PrimaryButton size="sm" onClick={() => setCreateOpen(true)}>
                <Plus className="w-4 h-4" />
                {lang === 'vi' ? 'Thêm khách hàng / Lead' : 'Add Account / Lead'}
              </PrimaryButton>
            )}
          </>
        }
      />

      {/* Search & Segment Filter Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative max-w-sm w-full">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={lang === 'vi' ? 'Tìm theo tên công ty, mã KH, ngành hàng...' : 'Search company, code, industry...'}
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
      </div>

      {view === 'pipeline' ? (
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
                              <span className="font-mono">{c.code}</span> · {c.industry} · {c.city}
                            </p>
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
                  <div>
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <Building2 className="w-3.5 h-3.5" />
                      <span className="font-mono">{selectedCustomer.code}</span>
                      <span>·</span>
                      <span>MST: {selectedCustomer.taxCode}</span>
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
                      {canReassignOwner && assignableOwners.length > 0 ? (
                        <select
                          value={selectedCustomer.ownerId}
                          onChange={(e) => reassignCustomerOwner(selectedCustomer.id, e.target.value)}
                          className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-medium"
                        >
                          {assignableOwners.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.name}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                          {selectedCustomer.ownerName}
                        </span>
                      )}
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
                    <form onSubmit={handleLogActivity} className="mb-3 space-y-2">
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
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={lang === 'vi' ? 'Tạo Hồ Sơ Khách Hàng / Lead Mới' : 'Create Customer / Lead'}
      >
        <form onSubmit={handleCreateCustomer} className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div className="sm:col-span-2">
            <label className="block font-semibold mb-1">{lang === 'vi' ? 'Tên doanh nghiệp *' : 'Company Name *'}</label>
            <input
              required
              value={form.companyName}
              onChange={(e) => setForm({ ...form, companyName: e.target.value })}
              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">{lang === 'vi' ? 'Mã số thuế' : 'Tax Code'}</label>
            <input
              value={form.taxCode}
              onChange={(e) => setForm({ ...form, taxCode: e.target.value })}
              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono"
            />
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
              value={form.creditLimitUsd}
              onChange={(e) => setForm({ ...form, creditLimitUsd: Number(e.target.value) })}
              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">{lang === 'vi' ? 'Người liên hệ chính' : 'Primary Contact'}</label>
            <input
              value={form.contactName}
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
          <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setCreateOpen(false)}>
              {lang === 'vi' ? 'Hủy' : 'Cancel'}
            </SecondaryButton>
            <PrimaryButton type="submit">{lang === 'vi' ? 'Lưu khách hàng' : 'Save Account'}</PrimaryButton>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
};
