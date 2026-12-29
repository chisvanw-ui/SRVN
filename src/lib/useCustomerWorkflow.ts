import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import type { Language, UserAccount } from '../domain/types';
import { getManagedSalesTeamIds } from '../domain/rbac';
import type { CustomerTaxLookupResult, CustomerTaxMatch, CustomerTransferAction, CustomerTransferRequestView } from '../domain/customerTransfers';
import { auth } from './firebase';
import {
  captureCrmSession, CrmApiError, crmClient, crmErrorMessage,
  type CreateCustomerRequestInput, type CustomerTaxInput,
} from './crmClient';

export interface CustomerWorkflowState {
  enabled: boolean;
  ready: boolean;
  loading: boolean;
  error: string | null;
  sessionKey: string;
  participants: UserAccount[];
  requests: CustomerTransferRequestView[];
  incomingRequests: CustomerTransferRequestView[];
  nextCursor: string | null;
  showingHistory: boolean;
  showHistory: () => Promise<void>;
  showPending: () => Promise<void>;
  refresh: () => Promise<void>;
  loadMore: () => Promise<void>;
  lookupTax: (input: CustomerTaxInput, signal?: AbortSignal) => Promise<CustomerTaxLookupResult>;
  getCustomerSummary: (id: string, signal?: AbortSignal) => Promise<CustomerTaxMatch>;
  createRequest: (input: CreateCustomerRequestInput) => Promise<CustomerTransferRequestView>;
  action: (request: CustomerTransferRequestView, action: CustomerTransferAction, reason?: string) => Promise<CustomerTransferRequestView>;
}

const OWNER_ROLES = ['super_admin', 'executive_director', 'sales_manager', 'sales_executive'];

export function customerRequestParticipants(actor: UserAccount | undefined, users: UserAccount[]): UserAccount[] {
  if (!actor || actor.status !== 'ACTIVE' || !OWNER_ROLES.includes(actor.role)) return [];
  const active = users.filter((user) => user.status === 'ACTIVE' && OWNER_ROLES.includes(user.role));
  if (actor.role === 'super_admin' || actor.role === 'executive_director') return active;
  if (actor.role === 'sales_manager') {
    const ids = new Set(getManagedSalesTeamIds(actor, users));
    return active.filter((user) => ids.has(user.id));
  }
  // Sales sees team colleagues as choices; an exact MST match can request another owner.
  return active.filter((user) => user.id === actor.id || Boolean(actor.managerId &&
    (user.id === actor.managerId || (user.role === 'sales_executive' && user.managerId === actor.managerId))));
}

interface InboxState {
  sessionKey: string;
  pendingRequests: CustomerTransferRequestView[];
  pendingCursor: string | null;
  historyRequests: CustomerTransferRequestView[];
  historyCursor: string | null;
  loading: boolean;
  ready: boolean;
  error: string | null;
}

/** One shared inbox per cloud session. Request summaries never enter shared workspace records. */
export function useCustomerWorkflow(options: {
  enabled: boolean; actor: UserAccount | undefined; users: UserAccount[]; scopeKey: string; lang: Language;
}): CustomerWorkflowState {
  const { actor, users, lang } = options;
  const [firebaseUser, setFirebaseUser] = useState(auth.currentUser);
  useEffect(() => onAuthStateChanged(auth, setFirebaseUser), []);
  const directoryScope = JSON.stringify(users.map(({ id, role, status, managerId }) => ({ id, role, status, managerId })).sort((a, b) => a.id.localeCompare(b.id)));
  const enabled = Boolean(options.enabled && actor?.status === 'ACTIVE' && OWNER_ROLES.includes(actor.role) && firebaseUser?.uid === actor.id);
  const session = useMemo(() => ({ key: crypto.randomUUID(), enabled, user: firebaseUser, uid: actor?.id }),
    [enabled, firebaseUser, actor?.id, options.scopeKey, directoryScope]);
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const sequence = useRef(0);
  const controllers = useRef(new Set<AbortController>());
  const emptyInbox = (sessionKey: string): InboxState => ({ sessionKey, pendingRequests: [], pendingCursor: null,
    historyRequests: [], historyCursor: null, loading: false, ready: false, error: null });
  const [inbox, setInbox] = useState<InboxState>(() => emptyInbox(''));
  const [mode, setMode] = useState({ sessionKey: '', history: false });
  const showingHistory = mode.sessionKey === session.key && mode.history;
  const modeRef = useRef(showingHistory);
  modeRef.current = showingHistory;
  const inboxRef = useRef(inbox);
  inboxRef.current = inbox;
  const assertSession = useCallback(() => {
    if (!session.enabled || sessionRef.current !== session || auth.currentUser !== session.user) {
      throw new CrmApiError('AUTH_SESSION_CHANGED', crmErrorMessage(new CrmApiError('AUTH_SESSION_CHANGED', ''), lang));
    }
    captureCrmSession(session.uid).assertCurrent();
  }, [session, lang]);

  const refreshFeeds = useCallback(async (includeHistory: boolean) => {
    if (!session.enabled || sessionRef.current !== session) return;
    const currentSequence = ++sequence.current;
    for (const controller of controllers.current) controller.abort();
    controllers.current.clear();
    const controller = new AbortController();
    controllers.current.add(controller);
    setInbox((previous) => previous.sessionKey === session.key ? { ...previous, loading: true } :
      { ...emptyInbox(session.key), loading: true });
    try {
      assertSession();
      const [pending, history] = await Promise.all([
        crmClient.listRequests(undefined, controller.signal, true),
        includeHistory ? crmClient.listRequests(undefined, controller.signal) : Promise.resolve(null),
      ]);
      assertSession();
      if (currentSequence !== sequence.current) return;
      setInbox((previous) => ({ ...(previous.sessionKey === session.key ? previous : emptyInbox(session.key)),
        pendingRequests: pending.requests, pendingCursor: pending.nextCursor,
        ...(history ? { historyRequests: history.requests, historyCursor: history.nextCursor } : {}),
        ready: true, loading: false, error: null }));
    } catch (error) {
      if (sessionRef.current !== session || currentSequence !== sequence.current || controller.signal.aborted) return;
      setInbox({ ...emptyInbox(session.key), error: crmErrorMessage(error, lang) });
    } finally { controllers.current.delete(controller); }
  }, [session, assertSession, lang]);

  const refresh = useCallback(() => refreshFeeds(modeRef.current), [refreshFeeds]);
  const showHistory = useCallback(async () => {
    assertSession(); setMode({ sessionKey: session.key, history: true }); await refreshFeeds(true);
  }, [session, assertSession, refreshFeeds]);
  const showPending = useCallback(async () => {
    assertSession(); setMode({ sessionKey: session.key, history: false }); await refreshFeeds(false);
  }, [session, assertSession, refreshFeeds]);

  useEffect(() => {
    if (!session.enabled) return;
    void refreshFeeds(false);
    const whenVisible = () => { if (document.visibilityState === 'visible') void refreshFeeds(false); };
    // Fifteen staff share one bounded poll each. Hidden tabs perform no periodic reads.
    const timer = window.setInterval(whenVisible, 60_000);
    window.addEventListener('focus', whenVisible);
    document.addEventListener('visibilitychange', whenVisible);
    return () => {
      ++sequence.current;
      for (const controller of controllers.current) controller.abort();
      controllers.current.clear();
      window.clearInterval(timer);
      window.removeEventListener('focus', whenVisible);
      document.removeEventListener('visibilitychange', whenVisible);
    };
  }, [session, refreshFeeds]);

  const loadMore = useCallback(async () => {
    assertSession();
    const current = inboxRef.current;
    const history = modeRef.current;
    const cursor = history ? current.historyCursor : current.pendingCursor;
    if (current.sessionKey !== session.key || current.loading || !cursor) return;
    const currentSequence = ++sequence.current;
    const controller = new AbortController();
    controllers.current.add(controller);
    setInbox((previous) => ({ ...previous, loading: true }));
    try {
      const result = await crmClient.listRequests(cursor, controller.signal, !history);
      assertSession();
      if (currentSequence !== sequence.current) return;
      setInbox((previous) => {
        if (previous.sessionKey !== session.key) return previous;
        const unique = new Map((history ? previous.historyRequests : previous.pendingRequests).map((request) => [request.id, request]));
        for (const request of result.requests) if ((unique.get(request.id)?.revision || 0) <= request.revision) unique.set(request.id, request);
        return { ...previous, ...(history ? { historyRequests: [...unique.values()], historyCursor: result.nextCursor }
          : { pendingRequests: [...unique.values()], pendingCursor: result.nextCursor }), loading: false, error: null };
      });
    } catch (error) {
      if (sessionRef.current !== session || currentSequence !== sequence.current || controller.signal.aborted) return;
      setInbox({ ...emptyInbox(session.key), error: crmErrorMessage(error, lang) });
    } finally { controllers.current.delete(controller); }
  }, [session, assertSession, lang]);

  const lookupTax = useCallback(async (input: CustomerTaxInput, signal?: AbortSignal) => {
    assertSession();
    const result = await crmClient.lookupTax(input, signal);
    assertSession();
    return result;
  }, [assertSession]);
  const getCustomerSummary = useCallback(async (id: string, signal?: AbortSignal) => {
    assertSession();
    const result = await crmClient.getCustomerSummary(id, signal);
    assertSession();
    return result;
  }, [assertSession]);
  const createRequest = useCallback(async (input: CreateCustomerRequestInput) => {
    assertSession();
    const result = await crmClient.createRequest(input);
    assertSession();
    await refresh();
    assertSession();
    return result.request;
  }, [assertSession, refresh]);
  const action = useCallback(async (request: CustomerTransferRequestView, action: CustomerTransferAction, reason?: string) => {
    assertSession();
    if (!request.allowedActions.includes(action)) throw new CrmApiError('FORBIDDEN', crmErrorMessage(new CrmApiError('FORBIDDEN', ''), lang));
    try {
      const result = await crmClient.action(request, action, reason);
      assertSession();
      await refresh();
      assertSession();
      return result.request;
    } catch (error) {
      // A stale command can commit a STALE request without changing either customer.
      // Reload the inbox even on a rejected command; do not leave actionable old revisions.
      await refresh();
      throw error;
    }
  }, [assertSession, refresh, lang]);
  const visible = session.enabled && inbox.sessionKey === session.key;
  return {
    enabled: session.enabled, ready: visible && inbox.ready, loading: visible && inbox.loading,
    error: visible ? inbox.error : null, sessionKey: session.key,
    participants: session.enabled ? customerRequestParticipants(actor, users) : [],
    requests: visible ? showingHistory ? inbox.historyRequests : inbox.pendingRequests : [],
    incomingRequests: visible ? inbox.pendingRequests : [],
    nextCursor: visible ? showingHistory ? inbox.historyCursor : inbox.pendingCursor : null,
    showingHistory, showHistory, showPending, refresh, loadMore, lookupTax, getCustomerSummary, createRequest, action,
  };
}
