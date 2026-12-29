import { authenticatedFetch } from '../lib/apiClient';
import React, { useMemo, useState } from 'react';
import { Sparkles, Send, ShieldAlert, Loader2, RefreshCw } from 'lucide-react';
import { useOs } from '../store/OsContext';
import {
  calculateQuotationOptionFinancials,
  calculateShipmentReconciliation,
  computeExecutiveMetrics,
} from '../domain/logisticsEngine';
import {
  GlassCard,
  PrimaryButton,
  SecondaryButton,
  SectionHeader,
} from '../components/ui/GlassPrimitives';

interface AiChatEntry {
  id: string;
  role: 'user' | 'assistant' | 'error';
  content: string;
  timestamp: string;
}

export const AiAssistantModule: React.FC = () => {
  const { state, currentUser, lang, logAudit } = useOs();
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<AiChatEntry[]>([
    {
      id: 'welcome',
      role: 'assistant',
      timestamp: new Date().toISOString(),
      content:
        lang === 'vi'
          ? 'Xin chào! Tôi là Trợ lý Gemini AI của Sunrise Business OS. Tôi chỉ phân tích dựa trên dữ liệu thực tế hiện có trong phiên làm việc (CRM, Giá cước, Báo giá, Lô hàng, Tài chính) và KHÔNG bao giờ bịa đặt số liệu hay tự ý phê duyệt giao dịch. Bạn muốn kiểm tra nội dung nào?'
          : 'Hello! I am the Sunrise Business OS Gemini AI Assistant. I analyze exclusively the verified records in your current workspace (CRM, Rates, Quotations, Shipments, Finance) and never fabricate data or approve transactions autonomously. How can I assist?',
    },
  ]);

  // Grounded read-only workspace snapshot sent to server-side Gemini endpoint
  const groundedContext = useMemo(() => {
    const metrics = computeExecutiveMetrics(
      state.shipments,
      state.quotations,
      state.invoices,
      state.company.usdToCurrency
    );
    return {
      company: state.company.companyName,
      userRole: currentUser.role,
      userName: currentUser.name,
      language: lang,
      executiveMetricsUsd: metrics,
      rates: state.rates.map((r) => ({
        code: r.code,
        mode: r.mode,
        carrier: r.carrierName,
        lane: `${r.pol}->${r.pod}`,
        equipment: r.containerType,
        currency: r.currency,
        cost: r.baseBuyRate,
        transitDays: r.transitDays,
        validTo: r.validTo,
      })),
      quotations: state.quotations.map((q) => {
        const opt = q.options.find((o) => o.id === q.selectedOptionId) || q.options[0];
        const fin = calculateQuotationOptionFinancials(opt, q, state.company);
        return {
          quoteNo: q.quoteNo,
          customer: q.customerName,
          status: q.status,
          lane: `${opt.pol}->${opt.pod}`,
          carrier: opt.carrierName,
          netSellUsd: fin.netSellUsd,
          grossProfitUsd: fin.grossProfitUsd,
          grossMarginPct: fin.grossMarginPct,
          netProfitUsd: fin.netProfitUsd,
          marginWatchFlagged: fin.marginWatchFlagged,
          managerReviewedBy: q.managerReviewedBy || null,
        };
      }),
      shipments: state.shipments.map((s) => {
        const fin = calculateShipmentReconciliation(s, state.company.usdToCurrency);
        return {
          jobNo: s.jobNo,
          customer: s.customerName,
          lane: `${s.pol}->${s.pod}`,
          carrier: s.carrierName,
          status: s.status,
          etd: s.etd,
          eta: s.eta,
          teu: s.teu,
          actualSellUsd: fin.actualSellUsd,
          actualBuyUsd: fin.actualBuyUsd,
          actualGpUsd: fin.actualGrossProfitUsd,
          varianceUsd: fin.varianceUsd,
          profitApproved: s.profitApproved,
        };
      }),
      invoices: state.invoices.map((i) => ({
        invoiceNo: i.invoiceNo,
        type: i.type,
        counterparty: i.counterpartyName,
        amountUsd: i.amountUsd,
        paidUsd: i.paidUsd,
        status: i.status,
        dueDate: i.dueDate,
      })),
    };
  }, [currentUser.name, currentUser.role, lang, state.company, state.invoices, state.quotations, state.rates, state.shipments]);

  const quickPrompts =
    lang === 'vi'
      ? [
          'Phân tích rủi ro biên lợi nhuận của báo giá QT-2026-0412 và đề xuất phương án đàm phán.',
          'So sánh giá cước Maersk và MSC trên tuyến VNSGN → USLAX hiện có trong hệ thống.',
          'Kiểm tra các lô hàng có chênh lệch chi phí thực tế (variance) hoặc chưa duyệt Profit.',
          'Soạn email nhắc thanh toán chuyên nghiệp cho hóa đơn quá hạn AR-2026-0892 (Mekong Organic Foods).',
          'Đánh giá sức khỏe công nợ AR/AP và đề xuất cải thiện dòng tiền tháng 12.',
        ]
      : [
          'Audit gross margin risk on quotation QT-2026-0412 and suggest negotiation options.',
          'Compare Maersk vs MSC rates on VNSGN → USLAX from the live tariff database.',
          'Identify shipments with negative cost variance or pending profit approval.',
          'Draft a polite overdue payment reminder email for AR-2026-0892 (Mekong Organic Foods).',
          'Summarize current AR/AP cash flow health and actionable priorities.',
        ];

  const sendPrompt = async (promptText: string) => {
    const clean = promptText.trim();
    if (!clean || loading) return;

    const userMsg: AiChatEntry = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: clean,
      timestamp: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setLoading(true);

    try {
      const res = await authenticatedFetch('/api/ai/assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: clean, context: groundedContext }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMessages((prev) => [
          ...prev,
          {
            id: `err-${Date.now()}`,
            role: 'error',
            content: data.error || 'Gemini AI request failed. Please verify server GEMINI_API_KEY configuration.',
            timestamp: new Date().toISOString(),
          },
        ]);
      } else {
        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            content: data.text || 'No response returned.',
            timestamp: new Date().toISOString(),
          },
        ]);
        logAudit('ai', 'AI_ADVISORY_QUERY', `Truy vấn Gemini AI: ${clean.slice(0, 80)}`);
      }
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'error',
          content:
            lang === 'vi'
              ? 'Không thể kết nối tới máy chủ Gemini API (/api/ai/assist).'
              : 'Unable to reach server Gemini AI endpoint (/api/ai/assist).',
          timestamp: new Date().toISOString(),
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title={lang === 'vi' ? 'Trợ Lý AI Hỗ Trợ Logistics' : 'AI Logistics Assistant'}
        subtitle={
          lang === 'vi'
            ? 'Hỏi đáp nhanh, tóm tắt báo giá, lô hàng, công nợ và gợi ý soạn email dựa trên dữ liệu thực trong hệ thống.'
            : 'Ask questions, summarize quotes, shipments, or overdue invoices, and draft emails using live workspace records.'
        }
        actions={
          <SecondaryButton
            size="sm"
            onClick={() =>
              setMessages((prev) => prev.slice(0, 1))
            }
          >
            <RefreshCw className="w-3.5 h-3.5" />
            {lang === 'vi' ? 'Làm mới hội thoại' : 'Reset Chat'}
          </SecondaryButton>
        }
      />

      {/* Governance Guardrail Notice */}
      <div className="glass-panel rounded-xl px-4 py-3 flex items-start gap-3 text-xs text-slate-700 dark:text-slate-300">
        <ShieldAlert className="w-4 h-4 text-violet-600 dark:text-violet-400 shrink-0 mt-0.5" />
        <p>
          <strong>{lang === 'vi' ? 'Nguyên tắc an toàn AI (Read-Only Advisory):' : 'AI Governance Guardrail (Read-Only Advisory):'}</strong>{' '}
          {lang === 'vi'
            ? 'Trợ lý Gemini AI chỉ phân tích trên sổ dữ liệu thực hiện tại, không được tự bịa số liệu và không có quyền tự phê duyệt báo giá, thanh toán hoặc lợi nhuận.'
            : 'Gemini AI strictly reads live workspace records, cannot fabricate financial figures, and is prohibited from approving quotations, payments, or profit records autonomously.'}
        </p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Quick Advisory Prompts */}
        <GlassCard className="xl:col-span-4 space-y-3" padding="md">
          <h2 className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-violet-600 dark:text-violet-400" />
            {lang === 'vi' ? 'Tác vụ phân tích nhanh' : 'Quick Advisory Prompts'}
          </h2>
          <div className="space-y-2">
            {quickPrompts.map((qp) => (
              <button
                key={qp}
                type="button"
                disabled={loading}
                onClick={() => sendPrompt(qp)}
                className="w-full text-left p-3 rounded-xl text-xs text-slate-700 dark:text-slate-200 bg-white/70 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 hover:border-violet-500/60 hover:bg-violet-50/40 dark:hover:bg-violet-950/30 transition cursor-pointer disabled:opacity-50"
              >
                {qp}
              </button>
            ))}
          </div>
        </GlassCard>

        {/* Chat Thread */}
        <GlassCard className="xl:col-span-8 flex flex-col h-[540px]" padding="md">
          <div className="flex-1 overflow-y-auto space-y-4 pr-1">
            {messages.map((m) => (
              <div
                key={m.id}
                className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-3 text-xs leading-relaxed whitespace-pre-wrap ${
                    m.role === 'user'
                      ? 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white'
                      : m.role === 'error'
                      ? 'bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                      : 'bg-white/85 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800 text-slate-800 dark:text-slate-200'
                  }`}
                >
                  {m.content}
                </div>
              </div>
            ))}
            {loading && (
              <div className="flex items-center gap-2 text-xs text-slate-500 px-2">
                <Loader2 className="w-4 h-4 animate-spin text-violet-600" />
                {lang === 'vi' ? 'Gemini đang phân tích dữ liệu Sunrise OS...' : 'Gemini is analyzing live Sunrise OS records...'}
              </div>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendPrompt(input);
            }}
            className="pt-3 mt-3 border-t border-slate-200/80 dark:border-slate-800 flex gap-2"
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={loading}
              placeholder={
                lang === 'vi'
                  ? 'Hỏi về báo giá, so sánh cước, công nợ, hoặc yêu cầu soạn email khách hàng...'
                  : 'Ask about quotes, carrier rates, AR/AP risk, or draft a client email...'
              }
              className="flex-1 px-4 py-2.5 rounded-xl text-xs bg-white/85 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-violet-500"
            />
            <PrimaryButton type="submit" disabled={loading || !input.trim()}>
              <Send className="w-4 h-4" />
              {lang === 'vi' ? 'Gửi' : 'Ask'}
            </PrimaryButton>
          </form>
        </GlassCard>
      </div>
    </div>
  );
};
