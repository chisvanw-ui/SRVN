import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, RefreshCw } from 'lucide-react';
import { isCustomerTransferPending, type CustomerTransferAction, type CustomerTransferRequestView } from '../../domain/customerTransfers';
import type { Language } from '../../domain/types';
import { EmptyState, GlassCard, SecondaryButton, StatusText } from '../ui/GlassPrimitives';
import { CustomerRequestReviewModal } from './CustomerRequestReviewModal';
import { customerRequestStatus } from './crmUi';

interface RequestUiProps {
  requests: CustomerTransferRequestView[];
  lang: Language;
  sessionKey: string;
  onAction: (request: CustomerTransferRequestView, action: CustomerTransferAction, reason: string) => Promise<unknown>;
}

export const CustomerRequestInbox: React.FC<RequestUiProps & {
  loading: boolean;
  error: string | null;
  hasMore: boolean;
  showingHistory: boolean;
  onShowHistory: () => Promise<void>;
  onShowPending: () => Promise<void>;
  onRefresh: () => Promise<void>;
  onLoadMore: () => Promise<void>;
}> = ({ requests, lang, sessionKey, onAction, loading, error, hasMore, showingHistory, onShowHistory, onShowPending, onRefresh, onLoadMore }) => {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [ownerSession, setOwnerSession] = useState(sessionKey);
  useEffect(() => { setSelectedId(null); setOwnerSession(sessionKey); }, [sessionKey, showingHistory]);
  const pending = requests.filter((request) => isCustomerTransferPending(request.status));
  const visible = showingHistory ? requests : pending;
  const selected = ownerSession === sessionKey ? requests.find((request) => request.id === selectedId) || null : null;
  return <GlassCard className="min-w-0 space-y-3" data-testid="crm-request-inbox">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="min-w-0"><h2 className="flex items-center gap-2 text-sm font-bold"><ArrowLeftRight className="h-4 w-4 shrink-0 text-blue-600" />{lang === 'vi' ? 'Yêu cầu chuyển / đổi khách' : 'Customer transfer / swap requests'} <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs text-blue-700 dark:bg-blue-950 dark:text-blue-300">{pending.length}</span></h2>
        <p className="mt-1 text-xs text-slate-500">{lang === 'vi' ? 'Sales xác nhận trước, quản lý duyệt sau. Chỉ hiển thị yêu cầu bạn được phép xem.' : 'Sales consent first, then manager approval. Only requests you can access are shown.'}</p></div>
      <div className="flex flex-wrap gap-2">
        <SecondaryButton size="sm" type="button" disabled={loading} onClick={() => void (showingHistory ? onShowPending() : onShowHistory())} data-testid="crm-toggle-history">{showingHistory ? lang === 'vi' ? 'Chỉ chờ xử lý' : 'Pending only' : lang === 'vi' ? 'Xem lịch sử' : 'Show history'}</SecondaryButton>
        <SecondaryButton size="sm" type="button" disabled={loading} onClick={() => void onRefresh()} data-testid="crm-refresh-requests"><RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />{lang === 'vi' ? 'Tải lại' : 'Refresh'}</SecondaryButton>
      </div>
    </div>
    {error && <p role="alert" className="break-words text-xs text-rose-700 dark:text-rose-300">{error}</p>}
    {!visible.length && <EmptyState title={loading ? lang === 'vi' ? 'Đang tải yêu cầu…' : 'Loading requests…' : lang === 'vi' ? 'Chưa có yêu cầu trong danh sách này' : 'No requests in this list'} description={lang === 'vi' ? 'Tạo yêu cầu từ hồ sơ khách hàng hoặc kết quả kiểm tra trùng MST.' : 'Create a request from an account or a matching tax ID result.'} />}
    <div className="grid min-w-0 gap-2 lg:grid-cols-2">
      {visible.map((request) => <button key={request.id} type="button" onClick={() => setSelectedId(request.id)} data-testid={`crm-request-${request.id}`}
        className="min-w-0 rounded-xl border border-slate-200 bg-white/60 p-3 text-left hover:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:border-slate-700 dark:bg-slate-900/40">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs"><span className="font-bold">{request.type === 'SWAP' ? lang === 'vi' ? 'Hoán đổi hai khách' : 'Two-account swap' : lang === 'vi' ? 'Chuyển khách' : 'Transfer account'}</span><StatusText label={customerRequestStatus(request.status, lang)} tone={request.status === 'APPROVED' ? 'success' : isCustomerTransferPending(request.status) ? 'warning' : 'neutral'} /></div>
        <p className="mt-2 break-words text-xs font-medium">{request.legs.map((leg) => leg.companyName || leg.taxCode || leg.customerCode).join(' ↔ ')}</p>
        <p className="mt-1 break-words text-[11px] text-slate-500">{request.legs[0] ? `${request.legs[0].fromOwnerName} → ${request.legs[0].toOwnerName}` : ''}</p>
        {request.decisionReason && <p className="mt-2 line-clamp-2 break-words text-[11px] text-slate-600 dark:text-slate-300">{lang === 'vi' ? 'Lý do xử lý: ' : 'Decision reason: '}{request.decisionReason}</p>}
        {request.allowedActions.some((action) => action !== 'CANCEL') && <p className="mt-2 text-[11px] font-semibold text-blue-700 dark:text-blue-300">{lang === 'vi' ? 'Cần bạn xử lý — mở yêu cầu' : 'Your action is needed — open request'}</p>}
      </button>)}
    </div>
    {hasMore && <SecondaryButton type="button" disabled={loading} onClick={() => void onLoadMore()}>{lang === 'vi' ? 'Tải thêm yêu cầu' : 'Load more requests'}</SecondaryButton>}
    <CustomerRequestReviewModal key={sessionKey} request={selected} lang={lang} sessionKey={sessionKey} onClose={() => setSelectedId(null)} onAction={onAction} />
  </GlassCard>;
};

/** Server-filtered notifications stay outside the shared workspace notification records. */
export const IncomingCustomerRequestPopup: React.FC<RequestUiProps & { enabled: boolean }> = ({ enabled, requests, lang, sessionKey, onAction }) => {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const seenRef = useRef({ sessionKey, ids: new Set<string>() });
  if (seenRef.current.sessionKey !== sessionKey) seenRef.current = { sessionKey, ids: new Set() };
  const [selectionSession, setSelectionSession] = useState(sessionKey);
  useEffect(() => { setSelectedId(null); setSelectionSession(sessionKey); }, [sessionKey, enabled]);
  useEffect(() => { if (selectedId && !requests.some((request) => request.id === selectedId)) setSelectedId(null); }, [requests, selectedId]);
  useEffect(() => {
    if (!enabled || selectedId) return;
    const showNext = () => {
      if (document.hidden || document.querySelector('[role="dialog"]')) return;
      const incoming = requests.find((request) => isCustomerTransferPending(request.status) &&
        request.allowedActions.some((action) => action === 'ACCEPT' || action === 'APPROVE') &&
        !seenRef.current.ids.has(`${request.id}:${request.revision}`));
      if (!incoming) return;
      seenRef.current.ids.add(`${incoming.id}:${incoming.revision}`);
      setSelectionSession(sessionKey); setSelectedId(incoming.id);
    };
    showNext();
    const timer = window.setInterval(showNext, 1500);
    return () => window.clearInterval(timer);
  }, [enabled, requests, selectedId, sessionKey]);
  const selected = enabled && selectionSession === sessionKey ? requests.find((request) => request.id === selectedId) || null : null;
  return <CustomerRequestReviewModal key={sessionKey} request={selected} lang={lang} sessionKey={sessionKey} onAction={onAction} onClose={() => setSelectedId(null)} />;
};
