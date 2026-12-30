import React, { useCallback, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { CustomerTaxCheck } from '../../src/components/crm/CustomerTaxCheck';
import { CustomerRequestComposeModal } from '../../src/components/crm/CustomerRequestComposeModal';
import { CustomerRequestInbox, IncomingCustomerRequestPopup } from '../../src/components/crm/CustomerRequestInbox';
import { CustomerOwnerConfirmModal } from '../../src/components/crm/CustomerOwnerConfirmModal';
import { CustomerIdentityModal } from '../../src/components/crm/CustomerIdentityModal';
import { crmInputClass } from '../../src/components/crm/crmUi';
import { normalizeCustomerTaxIdentity } from '../../src/domain/customerIdentity';
import type { CustomerTaxLookupResult, CustomerTaxMatch, CustomerTransferAction, CustomerTransferRequestView } from '../../src/domain/customerTransfers';
import type { Customer, UserAccount } from '../../src/domain/types';
import type { CreateCustomerRequestInput } from '../../src/lib/crmClient';
import '../../src/index.css';

// Isolated fixtures only. This page has no Firebase, SMTP or backend calls and is not a build entry.
const people: UserAccount[] = ['sale-a', 'sale-b', 'manager'].map((id, index) => ({
  id, name: ['Sales An', 'Sales Bình', 'Quản lý Mai'][index], email: `${id}@example.test`, role: id === 'manager' ? 'sales_manager' : 'sales_executive',
  departmentId: 'sales', managerId: id === 'manager' ? undefined : 'manager', title: 'Isolated fixture', phone: '', status: 'ACTIVE', commissionRate: 0, lastLoginAt: '', mfaEnabled: false,
}));
const initialCustomers: Customer[] = ['account-a', 'account-b'].map((id, index) => ({
  id, code: `CUS-${id}`, companyName: index ? 'Công ty B' : 'Công ty A', taxCode: index ? '0312345678' : '0101234567',
  industry: 'Fixture', city: 'Fixture', country: 'VN', segment: 'GROWTH', stage: 'WON', isLead: false,
  ownerId: people[index].id, ownerName: people[index].name, creditLimitUsd: 0, paymentTermDays: 30,
  estimatedAnnualRevenueUsd: 0, contacts: [], activities: [], contracts: [], createdAt: '2026-12-29',
}));
const fixture = {
  created: [] as CreateCustomerRequestInput[], actions: [] as { id: string; action: string; reason: string }[],
  lookupCalls: [] as unknown[], delayMs: 80, failNextRequest: false, failNextAction: false,
  session: '', requests: [] as CustomerTransferRequestView[], owners: {} as Record<string, string>,
};
(window as any).__crmTest = fixture;
const waitFixture = () => new Promise((resolve) => setTimeout(resolve, fixture.delayMs));

function CrmHarness() {
  const [lang, setLang] = useState<'vi' | 'en'>('vi');
  const [actorId, setActorId] = useState('sale-a');
  const [epoch, setEpoch] = useState(0);
  const [customers, setCustomers] = useState(initialCustomers);
  const [requests, setRequests] = useState<CustomerTransferRequestView[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [taxCode, setTaxCode] = useState('');
  const [country, setCountry] = useState('VN');
  const [subject, setSubject] = useState<CustomerTaxMatch | null>(null);
  const [ownerId, setOwnerId] = useState<string | null>(null);
  const [identityId, setIdentityId] = useState<string | null>(null);
  const actor = people.find((user) => user.id === actorId)!;
  const sessionKey = `${actorId}:${epoch}`;
  const sessionRef = useRef(sessionKey); sessionRef.current = sessionKey;
  const customersRef = useRef(customers); customersRef.current = customers;
  const requestsRef = useRef(requests); requestsRef.current = requests;
  fixture.session = sessionKey; fixture.requests = requests;
  fixture.owners = Object.fromEntries(customers.map((customer) => [customer.id, customer.ownerId]));
  const summary = useCallback((customer: Customer): CustomerTaxMatch => ({
    customerId: customer.id, code: customer.ownerId === actorId || actorId === 'manager' ? customer.code : 'PRIVATE-CODE',
    companyName: customer.ownerId === actorId || actorId === 'manager' ? customer.companyName : 'PRIVATE_FOREIGN_COMPANY',
    taxCode: customer.taxCode, country: customer.country, ownerId: customer.ownerId, ownerName: customer.ownerName,
    revision: 1, canOpen: customer.ownerId === actorId || actorId === 'manager', canRequest: customer.ownerId !== actorId,
  }), [actorId]);
  const lookup = useCallback(async (input: { taxCode: string; country: string; excludeCustomerId?: string }): Promise<CustomerTaxLookupResult> => {
    fixture.lookupCalls.push(input);
    await waitFixture();
    const identity = normalizeCustomerTaxIdentity(input.taxCode, input.country);
    const matches = identity ? customersRef.current.filter((customer) => customer.id !== input.excludeCustomerId && normalizeCustomerTaxIdentity(customer.taxCode, customer.country)?.key === identity.key).map(summary) : [];
    return { identity, matches, status: matches.length ? 'DUPLICATE' : identity ? 'AVAILABLE' : 'UNIDENTIFIED' };
  }, [summary]);
  const getCustomerSummary = useCallback(async (id: string) => { await waitFixture(); return summary(customersRef.current.find((customer) => customer.id === id)!); }, [summary]);
  const views = requests.map((request) => {
    const allowedActions: CustomerTransferAction[] = [];
    if (request.status === 'WAITING_CONSENT') {
      if (request.participantIds.includes(actorId) && !request.consentIds.includes(actorId)) allowedActions.push('ACCEPT', 'REJECT');
      if (request.requesterId === actorId) allowedActions.push('CANCEL');
    } else if (request.status === 'PENDING_APPROVAL') {
      if (actorId === 'manager') allowedActions.push('APPROVE', 'REJECT');
      if (request.requesterId === actorId) allowedActions.push('CANCEL');
    }
    return { ...request, allowedActions };
  });
  const pending = views.filter((request) => request.status === 'WAITING_CONSENT' || request.status === 'PENDING_APPROVAL');
  const createRequest = async (input: CreateCustomerRequestInput) => {
    const session = sessionKey;
    fixture.created.push(input);
    await waitFixture();
    if (sessionRef.current !== session) throw new Error('Fixture session changed');
    if (fixture.failNextRequest) { fixture.failNextRequest = false; throw new Error('Intentional request fixture error'); }
    const first = customersRef.current.find((customer) => customer.id === input.customerId)!;
    const second = customersRef.current.find((customer) => customer.id === input.swapCustomerId);
    const legs = [first, ...(second ? [second] : [])].map((customer, index) => {
      const toOwnerId = index ? first.ownerId : input.targetOwnerId;
      return { customerId: customer.id, customerCode: customer.code, companyName: customer.companyName, taxCode: customer.taxCode,
        country: customer.country, fromOwnerId: customer.ownerId, fromOwnerName: customer.ownerName, toOwnerId,
        toOwnerName: people.find((user) => user.id === toOwnerId)!.name, expectedRevision: 1 };
    });
    const request: CustomerTransferRequestView = { id: `request-${requestsRef.current.length + 1}`, type: input.type, requesterId: actorId,
      participantIds: [...new Set(legs.flatMap((leg) => [leg.fromOwnerId, leg.toOwnerId]))], consentIds: [actorId], legs,
      status: 'WAITING_CONSENT', revision: 1, reason: input.reason, createdAt: '2026-12-29T13:00:00Z', updatedAt: '2026-12-29T13:00:00Z', allowedActions: ['CANCEL'] };
    setRequests((previous) => [...previous, request]); return request;
  };
  const action = async (request: CustomerTransferRequestView, decision: CustomerTransferAction, reason = '') => {
    const session = sessionKey;
    fixture.actions.push({ id: request.id, action: decision, reason });
    await waitFixture();
    if (sessionRef.current !== session) throw new Error('Fixture session changed');
    if (fixture.failNextAction) { fixture.failNextAction = false; throw new Error('Intentional action fixture error'); }
    const updated = { ...request, revision: request.revision + 1, allowedActions: [] as CustomerTransferAction[] };
    if (decision === 'ACCEPT') { updated.consentIds = [...request.consentIds, actorId]; updated.status = 'PENDING_APPROVAL'; }
    if (decision === 'APPROVE') {
      updated.status = 'APPROVED';
      setCustomers((previous) => previous.map((customer) => { const leg = request.legs.find((item) => item.customerId === customer.id); return leg ? { ...customer, ownerId: leg.toOwnerId, ownerName: leg.toOwnerName } : customer; }));
    }
    if (decision === 'REJECT') updated.status = 'REJECTED';
    if (decision === 'CANCEL') updated.status = 'CANCELLED';
    setRequests((previous) => previous.map((item) => item.id === request.id ? updated : item)); return updated;
  };
  const changeActor = (next: string) => { sessionRef.current = `${next}:${epoch + 1}`; setActorId(next); setEpoch((value) => value + 1); setSubject(null); setOwnerId(null); setIdentityId(null); setTaxCode(''); setShowHistory(false); };
  return <main className="min-h-screen bg-slate-100 p-3 text-slate-900 dark:bg-slate-950 dark:text-slate-100 sm:p-8">
    <div className="mx-auto max-w-4xl space-y-4">
      <h1 className="text-lg font-bold">CRM — isolated browser fixture</h1>
      <div className="flex flex-wrap gap-3">
        <button type="button" data-testid="fixture-language" onClick={() => setLang((value) => value === 'vi' ? 'en' : 'vi')}>VI / EN</button>
        <label className="text-xs">Actor <select data-testid="fixture-actor" value={actorId} onChange={(event) => changeActor(event.target.value)}>{people.map((user) => <option value={user.id} key={user.id}>{user.name}</option>)}</select></label>
        <button type="button" data-testid="fixture-switch-session" onClick={() => changeActor(actorId)}>Renew session</button>
        <button type="button" data-testid="fixture-request-own" onClick={() => { const own = customers.find((customer) => customer.ownerId === actorId); if (own) setSubject(summary(own)); }}>Request own account</button>
        <button type="button" data-testid="fixture-owner" onClick={() => setOwnerId('account-a')}>Manager reassignment</button>
        <button type="button" data-testid="fixture-identity" onClick={() => setIdentityId('account-a')}>Tax identity</button>
      </div>
      <div className="space-y-3 rounded-xl bg-white p-4 dark:bg-slate-900">
        <div className="grid grid-cols-[minmax(0,1fr)_5rem] gap-2">
          <label className="space-y-1 text-xs">{lang === 'vi' ? 'Mã số thuế' : 'Tax ID'}<input data-testid="fixture-tax" className={crmInputClass} value={taxCode} onChange={(event) => setTaxCode(event.target.value)} /></label>
          <label className="space-y-1 text-xs">{lang === 'vi' ? 'Quốc gia' : 'Country'}<input data-testid="fixture-country" className={crmInputClass} value={country} onChange={(event) => setCountry(event.target.value)} /></label>
        </div>
        <CustomerTaxCheck taxCode={taxCode} country={country} enabled sessionKey={sessionKey} lang={lang} lookup={lookup} onRequestMatch={setSubject} />
      </div>
      <CustomerRequestInbox requests={showHistory ? views : pending} lang={lang} sessionKey={sessionKey} onAction={action} loading={false} error={null} hasMore={false} showingHistory={showHistory} onShowHistory={async () => setShowHistory(true)} onShowPending={async () => setShowHistory(false)} onRefresh={async () => {}} onLoadMore={async () => {}} />
      <IncomingCustomerRequestPopup enabled requests={pending} lang={lang} sessionKey={sessionKey} onAction={action} />
      <CustomerRequestComposeModal key={`compose:${sessionKey}`} subject={subject} actor={actor} ownCustomers={customers.filter((customer) => customer.ownerId === actorId)} participants={people} lang={lang} sessionKey={sessionKey} enabled lookupTax={lookup} getCustomerSummary={getCustomerSummary} createRequest={createRequest} onClose={() => setSubject(null)} />
      <CustomerOwnerConfirmModal key={`owner:${sessionKey}`} customer={customers.find((customer) => customer.id === ownerId) || null} owners={people} lang={lang} sessionKey={sessionKey} onConfirm={async (id, newOwner) => { await waitFixture(); setCustomers((previous) => previous.map((customer) => customer.id === id ? { ...customer, ownerId: newOwner, ownerName: people.find((user) => user.id === newOwner)!.name } : customer)); setOwnerId(null); }} onClose={() => setOwnerId(null)} />
      <CustomerIdentityModal key={`identity:${sessionKey}`} customer={customers.find((customer) => customer.id === identityId) || null} lang={lang} sessionKey={sessionKey} enabled lookupTax={lookup} onSave={async (id, input) => { await waitFixture(); const updated = { ...customers.find((customer) => customer.id === id)!, ...input }; setCustomers((previous) => previous.map((customer) => customer.id === id ? updated : customer)); return updated; }} onClose={() => setIdentityId(null)} />
    </div>
  </main>;
}
createRoot(document.getElementById('root')!).render(<CrmHarness />);
