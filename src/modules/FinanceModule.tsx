import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import { CheckCircle2, CreditCard, ShieldCheck, AlertTriangle } from 'lucide-react';
import { useOs } from '../store/OsContext';
import {
  calculateAgingDays,
  calculateShipmentReconciliation,
  formatDisplayMoney,
} from '../domain/logisticsEngine';
import { canApproveShipmentProfit, ROLE_LABELS } from '../domain/rbac';
import { getDict } from '../domain/i18n';
import type { Invoice } from '../domain/types';
import {
  GlassCard,
  ModalDialog,
  PermissionDeniedView,
  PrimaryButton,
  SecondaryButton,
  SectionHeader,
  SegmentedTabs,
  StatusText,
} from '../components/ui/GlassPrimitives';

export const FinanceModule: React.FC = () => {
  const {
    state,
    currentUser,
    lang,
    can,
    setActiveModule,
    approveShipmentProfit,
    recordInvoicePayment,
  } = useOs();
  const dict = getDict(lang);
  const [tab, setTab] = useState<'invoices' | 'profit' | 'commissions' | 'cashflow'>('invoices');
  const [invFilter, setInvFilter] = useState<'ALL' | 'AR' | 'AP'>('ALL');
  const [payModalInv, setPayModalInv] = useState<Invoice | null>(null);
  const [payAmount, setPayAmount] = useState(0);
  const [payRef, setPayRef] = useState('');

  if (!can('finance:view')) {
    return (
      <PermissionDeniedView
        title={dict.noPermissionTitle}
        description={dict.noPermissionDesc}
        roleLabel={ROLE_LABELS[currentUser.role][lang]}
        backLabel={dict.goDashboard}
        onBack={() => setActiveModule('dashboard')}
      />
    );
  }

  const { displayCurrency, usdToCurrency } = state.company;

  const financeSummary = useMemo(() => {
    let arTotal = 0;
    let arPaid = 0;
    let apTotal = 0;
    let apPaid = 0;
    for (const inv of state.invoices) {
      if (inv.type === 'AR') {
        arTotal += inv.amountUsd;
        arPaid += inv.paidUsd;
      } else {
        apTotal += inv.amountUsd;
        apPaid += inv.paidUsd;
      }
    }
    return {
      arOutstanding: Math.max(0, arTotal - arPaid),
      apOutstanding: Math.max(0, apTotal - apPaid),
      cashCollected: arPaid,
      cashDisbursed: apPaid,
      netCashFlow: arPaid - apPaid,
    };
  }, [state.invoices]);

  const filteredInvoices = useMemo(
    () => state.invoices.filter((i) => invFilter === 'ALL' || i.type === invFilter),
    [invFilter, state.invoices]
  );

  const commissionLedger = useMemo(() => {
    const byOwner = new Map<
      string,
      { ownerName: string; approvedJobs: number; pendingJobs: number; approvedGp: number; payableCommissionUsd: number; pendingCommissionUsd: number }
    >();
    for (const s of state.shipments) {
      const fin = calculateShipmentReconciliation(s, usdToCurrency);
      const curr = byOwner.get(s.salesOwnerName) || {
        ownerName: s.salesOwnerName,
        approvedJobs: 0,
        pendingJobs: 0,
        approvedGp: 0,
        payableCommissionUsd: 0,
        pendingCommissionUsd: 0,
      };
      if (s.profitApproved) {
        curr.approvedJobs += 1;
        curr.approvedGp += fin.actualGrossProfitUsd;
        curr.payableCommissionUsd += fin.commissionUsd;
      } else {
        curr.pendingJobs += 1;
        curr.pendingCommissionUsd += fin.commissionUsd;
      }
      byOwner.set(s.salesOwnerName, curr);
    }
    return Array.from(byOwner.values());
  }, [state.shipments, usdToCurrency]);

  const cashFlowChartData = [
    { month: 'Sep', cashIn: 148000, cashOut: 118500 },
    { month: 'Oct', cashIn: 176200, cashOut: 141000 },
    { month: 'Nov', cashIn: 198400, cashOut: 155200 },
    {
      month: 'Dec',
      cashIn: Math.round(145000 + financeSummary.cashCollected),
      cashOut: Math.round(112000 + financeSummary.cashDisbursed),
    },
  ];

  const handleRecordPayment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!payModalInv || payAmount <= 0) return;
    recordInvoicePayment(payModalInv.id, {
      date: new Date().toISOString().slice(0, 10),
      amountUsd: payAmount,
      method: 'WIRE_TRANSFER',
      referenceNo: payRef.trim() || `TX-${Date.now().toString().slice(-6)}`,
    });
    setPayModalInv(null);
    setPayRef('');
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title={lang === 'vi' ? 'Tài Chính, Công Nợ & Duyệt Lợi Nhuận' : 'Finance, Invoices & Profit Approval'}
        subtitle={
          lang === 'vi'
            ? 'Theo dõi hóa đơn phải thu (AR), phải trả (AP), ghi nhận thanh toán và phê duyệt lợi nhuận cho từng lô hàng.'
            : 'Track AR/AP invoices, record payments, review shipment profit (Maker-Checker), and manage commissions.'
        }
      />

      {/* Financial Summary KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <GlassCard padding="sm">
          <p className="text-xs text-slate-500">{lang === 'vi' ? 'Phải thu AR còn lại' : 'AR Outstanding'}</p>
          <p className="mt-2 font-mono text-2xl font-bold text-blue-700 dark:text-blue-400">
            {formatDisplayMoney(financeSummary.arOutstanding, displayCurrency, usdToCurrency)}
          </p>
        </GlassCard>
        <GlassCard padding="sm">
          <p className="text-xs text-slate-500">{lang === 'vi' ? 'Phải trả AP hãng tàu' : 'AP Outstanding'}</p>
          <p className="mt-2 font-mono text-2xl font-bold text-amber-700 dark:text-amber-400">
            {formatDisplayMoney(financeSummary.apOutstanding, displayCurrency, usdToCurrency)}
          </p>
        </GlassCard>
        <GlassCard padding="sm">
          <p className="text-xs text-slate-500">{lang === 'vi' ? 'Dòng tiền ròng kỳ này' : 'Net Period Cash Flow'}</p>
          <p className="mt-2 font-mono text-2xl font-bold text-emerald-700 dark:text-emerald-400">
            {formatDisplayMoney(financeSummary.netCashFlow, displayCurrency, usdToCurrency)}
          </p>
        </GlassCard>
        <GlassCard padding="sm">
          <p className="text-xs text-slate-500">{lang === 'vi' ? 'Lô hàng chờ duyệt Profit' : 'Pending Profit Approval'}</p>
          <p className="mt-2 font-mono text-2xl font-bold text-violet-700 dark:text-violet-400">
            {state.shipments.filter((s) => !s.profitApproved).length} / {state.shipments.length}
          </p>
        </GlassCard>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedTabs
          tabs={[
            { id: 'invoices', label: lang === 'vi' ? 'Hóa đơn AR / AP' : 'AR / AP Invoices', count: state.invoices.length },
            { id: 'profit', label: lang === 'vi' ? 'Duyệt Lợi Nhuận' : 'Profit Approval', count: state.shipments.filter((s) => !s.profitApproved).length },
            { id: 'commissions', label: lang === 'vi' ? 'Hoa hồng Sales' : 'Commissions' },
            { id: 'cashflow', label: lang === 'vi' ? 'Dòng tiền & P&L' : 'Cash Flow' },
          ]}
          activeId={tab}
          onChange={(id) => setTab(id as any)}
        />
        {tab === 'invoices' && (
          <SegmentedTabs
            tabs={[
              { id: 'ALL', label: lang === 'vi' ? 'Tất cả' : 'All' },
              { id: 'AR', label: 'AR (Receivable)' },
              { id: 'AP', label: 'AP (Payable)' },
            ]}
            activeId={invFilter}
            onChange={(id) => setInvFilter(id as any)}
          />
        )}
      </div>

      {tab === 'invoices' && (
        <GlassCard padding="none" className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200/80 dark:border-slate-800 text-[11px] text-slate-500">
                  <th className="py-3 px-4">{lang === 'vi' ? 'Số hóa đơn / Loại' : 'Invoice / Type'}</th>
                  <th className="py-3 px-4">{lang === 'vi' ? 'Đối tác & Lô hàng' : 'Counterparty & Job'}</th>
                  <th className="py-3 px-4 text-right">{lang === 'vi' ? 'Tổng tiền' : 'Total'}</th>
                  <th className="py-3 px-4 text-right">{lang === 'vi' ? 'Còn lại' : 'Balance'}</th>
                  <th className="py-3 px-4">{lang === 'vi' ? 'Hạn TT / Trạng thái' : 'Due / Status'}</th>
                  <th className="py-3 px-4 text-right">{lang === 'vi' ? 'Thao tác' : 'Action'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/65 dark:divide-slate-800/70">
                {filteredInvoices.map((inv) => {
                  const balance = Math.max(0, inv.amountUsd - inv.paidUsd);
                  const aging = calculateAgingDays(inv.dueDate);
                  return (
                    <tr key={inv.id} className="hover:bg-slate-100/50 dark:hover:bg-slate-800/40">
                      <td className="py-3.5 px-4 font-mono">
                        <p className="font-bold text-slate-900 dark:text-white">{inv.invoiceNo}</p>
                        <StatusText label={inv.type} tone={inv.type === 'AR' ? 'info' : 'accent'} />
                      </td>
                      <td className="py-3.5 px-4">
                        <p className="font-semibold text-slate-900 dark:text-slate-100">{inv.counterpartyName}</p>
                        <p className="text-[11px] font-mono text-slate-500">Job: {inv.shipmentJobNo}</p>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono font-semibold">
                        {formatDisplayMoney(inv.amountUsd, displayCurrency, usdToCurrency)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono font-bold text-slate-900 dark:text-white">
                        {formatDisplayMoney(balance, displayCurrency, usdToCurrency)}
                      </td>
                      <td className="py-3.5 px-4">
                        <p className="font-mono text-slate-600 dark:text-slate-400">
                          {inv.dueDate} {aging > 0 && balance > 0 ? `(+${aging}d)` : ''}
                        </p>
                        <StatusText
                          label={inv.status}
                          tone={inv.status === 'PAID' ? 'success' : inv.status === 'OVERDUE' ? 'danger' : 'warning'}
                        />
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        {balance > 0.01 && can('finance:write') ? (
                          <SecondaryButton
                            size="sm"
                            onClick={() => {
                              setPayModalInv(inv);
                              setPayAmount(Number(balance.toFixed(2)));
                            }}
                          >
                            <CreditCard className="w-3.5 h-3.5" />
                            {lang === 'vi' ? 'Ghi nhận TT' : 'Record Pay'}
                          </SecondaryButton>
                        ) : (
                          <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                            {lang === 'vi' ? 'Hoàn tất' : 'Settled'}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </GlassCard>
      )}

      {tab === 'profit' && (
        <GlassCard padding="lg" className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-blue-600" />
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                {lang === 'vi' ? 'Hàng đợi Phê duyệt Lợi nhuận Lô hàng (Maker-Checker)' : 'Shipment Profit Approval Queue (Maker-Checker)'}
              </h2>
            </div>
            <span className="text-xs font-mono text-slate-500">
              Policy: {state.company.enforceMakerCheckerProfit ? 'ENFORCED' : 'RELAXED'}
            </span>
          </div>

          <div className="divide-y divide-slate-200/70 dark:divide-slate-800">
            {state.shipments.map((s) => {
              const fin = calculateShipmentReconciliation(s, usdToCurrency);
              const check = canApproveShipmentProfit(currentUser, s.salesOwnerId, state.company.enforceMakerCheckerProfit);
              return (
                <div key={s.id} className="py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs">
                  <div>
                    <div className="flex items-center gap-2 font-mono">
                      <span className="font-bold text-slate-900 dark:text-white">{s.jobNo}</span>
                      <span className="text-slate-400">·</span>
                      <span>{s.pol} → {s.pod}</span>
                      <span className="text-slate-400">·</span>
                      <StatusText
                        label={s.profitApproved ? (lang === 'vi' ? 'Đã duyệt Profit' : 'Profit Approved') : (lang === 'vi' ? 'Chờ duyệt' : 'Pending Approval')}
                        tone={s.profitApproved ? 'success' : 'warning'}
                      />
                    </div>
                    <p className="mt-1 font-semibold text-slate-800 dark:text-slate-200">
                      {s.customerName} · Sales: {s.salesOwnerName}
                    </p>
                    <p className="mt-1 font-mono text-slate-500">
                      Actual Sell: {formatDisplayMoney(fin.actualSellUsd, displayCurrency, usdToCurrency)} · Actual Buy:{' '}
                      {formatDisplayMoney(fin.actualBuyUsd, displayCurrency, usdToCurrency)} · GP:{' '}
                      <strong className="text-emerald-700 dark:text-emerald-400">
                        {formatDisplayMoney(fin.actualGrossProfitUsd, displayCurrency, usdToCurrency)} ({fin.grossMarginPct.toFixed(1)}%)
                      </strong>{' '}
                      · Comm: {formatDisplayMoney(fin.commissionUsd, displayCurrency, usdToCurrency)}
                    </p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    {s.profitApproved ? (
                      <span className="text-[11px] font-mono text-slate-500">
                        Approved by {s.profitApprovedBy}
                      </span>
                    ) : check.allowed ? (
                      <PrimaryButton size="sm" onClick={() => approveShipmentProfit(s.id)}>
                        <CheckCircle2 className="w-4 h-4" />
                        {lang === 'vi' ? 'Phê duyệt Profit' : 'Approve Profit'}
                      </PrimaryButton>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-[11px] text-amber-700 dark:text-amber-400">
                        <AlertTriangle className="w-3.5 h-3.5" /> {check.reason}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </GlassCard>
      )}

      {tab === 'commissions' && (
        <GlassCard padding="none" className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200/80 dark:border-slate-800 text-[11px] text-slate-500">
                  <th className="py-3 px-4">{lang === 'vi' ? 'Chuyên viên Kinh doanh' : 'Sales Owner'}</th>
                  <th className="py-3 px-4 text-right">{lang === 'vi' ? 'Lô đã duyệt' : 'Approved Jobs'}</th>
                  <th className="py-3 px-4 text-right">{lang === 'vi' ? 'Lợi nhuận gộp đã duyệt' : 'Approved GP'}</th>
                  <th className="py-3 px-4 text-right">{lang === 'vi' ? 'Hoa hồng đủ điều kiện chi' : 'Payable Commission'}</th>
                  <th className="py-3 px-4 text-right">{lang === 'vi' ? 'Hoa hồng đang treo (Chờ duyệt)' : 'Pending Commission'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/65 dark:divide-slate-800/70 font-mono">
                {commissionLedger.map((row) => (
                  <tr key={row.ownerName}>
                    <td className="py-3.5 px-4 font-sans font-semibold text-slate-900 dark:text-white">{row.ownerName}</td>
                    <td className="py-3.5 px-4 text-right">{row.approvedJobs} ({row.pendingJobs} pending)</td>
                    <td className="py-3.5 px-4 text-right">{formatDisplayMoney(row.approvedGp, displayCurrency, usdToCurrency)}</td>
                    <td className="py-3.5 px-4 text-right font-bold text-emerald-700 dark:text-emerald-400">
                      {formatDisplayMoney(row.payableCommissionUsd, displayCurrency, usdToCurrency)}
                    </td>
                    <td className="py-3.5 px-4 text-right text-amber-700 dark:text-amber-400">
                      {formatDisplayMoney(row.pendingCommissionUsd, displayCurrency, usdToCurrency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </GlassCard>
      )}

      {tab === 'cashflow' && (
        <GlassCard padding="lg" className="space-y-4">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            {lang === 'vi' ? 'Biểu đồ Dòng tiền Thu - Chi hàng tháng (USD)' : 'Monthly Cash Inflow vs Outflow (USD)'}
          </h2>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={cashFlowChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.22)" />
                <XAxis dataKey="month" tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: 'rgba(15, 23, 42, 0.92)',
                    border: 'none',
                    borderRadius: 10,
                    color: '#fff',
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="cashIn" name="Cash In (AR)" fill="#2563eb" radius={[6, 6, 0, 0]} />
                <Bar dataKey="cashOut" name="Cash Out (AP)" fill="#ec4899" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </GlassCard>
      )}

      {/* Record Payment Modal */}
      <ModalDialog
        open={!!payModalInv}
        onClose={() => setPayModalInv(null)}
        title={lang === 'vi' ? `Ghi nhận thanh toán — ${payModalInv?.invoiceNo}` : `Record Payment — ${payModalInv?.invoiceNo}`}
      >
        {payModalInv && (
          <form onSubmit={handleRecordPayment} className="space-y-4 text-xs">
            <p className="text-slate-600 dark:text-slate-400">
              {payModalInv.counterpartyName} · {lang === 'vi' ? 'Còn lại' : 'Balance'}:{' '}
              <strong className="font-mono text-slate-900 dark:text-white">
                ${(payModalInv.amountUsd - payModalInv.paidUsd).toFixed(2)} USD
              </strong>
            </p>
            <div>
              <label className="block font-semibold mb-1">{lang === 'vi' ? 'Số tiền thanh toán (USD)' : 'Payment Amount (USD)'}</label>
              <input
                type="number"
                step="0.01"
                required
                value={payAmount}
                onChange={(e) => setPayAmount(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">{lang === 'vi' ? 'Số bút toán / Ủy nhiệm chi' : 'Bank Transfer Ref'}</label>
              <input
                placeholder="VCB-261217-1029"
                value={payRef}
                onChange={(e) => setPayRef(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono"
              />
            </div>
            <div className="flex justify-end gap-2">
              <SecondaryButton type="button" onClick={() => setPayModalInv(null)}>{lang === 'vi' ? 'Hủy' : 'Cancel'}</SecondaryButton>
              <PrimaryButton type="submit">{lang === 'vi' ? 'Xác nhận hạch toán' : 'Post Payment'}</PrimaryButton>
            </div>
          </form>
        )}
      </ModalDialog>
    </div>
  );
};
