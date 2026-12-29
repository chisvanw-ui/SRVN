import React, { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { OsProvider, useOs } from '../../src/store/OsContext';
import { createCleanWorkspaceState } from '../../src/domain/seedData';
import { readShipmentOperations, ShipmentOperationsError } from '../../src/domain/shipmentOperations';
import type { Invoice, PaymentRecord, Shipment, UserAccount } from '../../src/domain/types';
import '../../src/index.css';

// This isolated Vite fixture is not a production build entry. Only this page seeds
// local storage, before the real provider mounts. No app code or provider methods
// are replaced; Playwright supplies the loopback QA login/Connect responses.
if (!['127.0.0.1', 'localhost'].includes(location.hostname) || location.pathname !== '/tests/browser/store.html') {
  throw new Error('Store regression fixture must run on its isolated loopback page.');
}
const actor: UserAccount = {
  id: 'store-fixture-admin', name: 'Store Fixture Admin', email: 'store-admin@example.test',
  role: 'super_admin', departmentId: 'dept-exec', title: 'Isolated regression', phone: '', status: 'ACTIVE',
  commissionRate: 0, lastLoginAt: '', mfaEnabled: false,
};
const shipment = (id: string, sell: number): Shipment => ({
  id, jobNo: `JOB-${id}`, bookingNo: '', mblOrMawb: '', hblOrHawb: '', vesselOrFlight: '', voyageNo: '', etd: '', eta: '',
  idempotencyKey: `FIXTURE-${id}`, customerId: 'store-fixture-customer', customerName: 'Isolated Store Customer',
  salesOwnerId: actor.id, salesOwnerName: actor.name, opsOwnerName: actor.name, mode: 'OCEAN_FCL', incoterm: 'FOB',
  carrierName: 'Isolated Store Carrier', pol: 'VNSGN', pod: 'SGSIN', status: 'BOOKING_REQUESTED', containers: [],
  teu: 0, chargeableWeightKg: 0, volumeCbm: 0, commissionRate: 0, profitApproved: true, createdAt: '2026-12-29',
  costLines: [{ id: `cost-${id}`, category: 'FREIGHT', description: 'Isolated freight charge', vendorOrCustomer: 'Isolated Store Carrier',
    currency: 'USD', quotedBuy: 40, actualBuy: 40, quotedSell: sell, actualSell: sell }],
  milestones: [
    { id: `departure-${id}`, stage: 'DEPARTED', label: 'Departure', plannedDate: '', location: 'VNSGN', completed: false },
    { id: `arrival-${id}`, stage: 'ARRIVED', label: 'Arrival', plannedDate: '', location: 'SGSIN', completed: false },
  ],
});
const paymentShipment = shipment('store-payment-shipment', 100);
const creationShipment = shipment('store-new-shipment', 240);
const initialInvoice: Invoice = {
  id: 'store-payment-invoice', invoiceNo: 'STORE-PAYMENT-100', type: 'AR', shipmentId: paymentShipment.id,
  shipmentJobNo: paymentShipment.jobNo, counterpartyName: 'Isolated Store Customer', currency: 'USD',
  amountOriginal: 100, amountUsd: 100, paidUsd: 0, issueDate: '2026-12-29', dueDate: '2027-01-28', status: 'ISSUED', payments: [],
};
const seed = createCleanWorkspaceState();
seed.users = [actor]; seed.currentUserId = actor.id; seed.isAuthenticated = false; seed.sessionToken = null;
seed.company = { ...seed.company, companyName: 'Isolated Store Fixture', legalName: 'Isolated Store Fixture', taxCode: '', headquarters: '' };
seed.shipments = [paymentShipment, creationShipment]; seed.invoices = [initialInvoice];
localStorage.setItem('sunrise_business_os_state_v19_clean', JSON.stringify(seed));
localStorage.setItem('sunrise_business_os_ui_prefs', JSON.stringify({ lang: 'en', theme: 'light', season: 'default', highContrast: false, reducedMotion: true }));
sessionStorage.removeItem('sunrise_session_token_v1');

type StoreApi = ReturnType<typeof useOs>;
type PaymentOutcome = ReturnType<StoreApi['recordInvoicePayment']>;
type InvoiceOutcome = { id?: string; duplicate?: boolean; error?: string };
type OperationOutcome = { ok: boolean; code?: string };
interface Results {
  signIn?: { ok: boolean; error?: string };
  payments?: PaymentOutcome[];
  replay?: PaymentOutcome[];
  invoices?: InvoiceOutcome[];
  operations?: OperationOutcome[];
}
interface StoreObservation {
  realProvider: true;
  strictMode: true;
  authenticated: boolean;
  cloudAuthActive: boolean;
  crmEnabled: boolean;
  actorId: string;
  invoice: Invoice | undefined;
  createdInvoices: Invoice[];
  shipment: Shipment | undefined;
  auditCounts: { payments: number; invoices: number; operations: number };
  results: Results;
}
declare global { interface Window { __storeTest?: StoreObservation } }

const payment: Omit<PaymentRecord, 'id' | 'recordedBy'> = {
  amountUsd: 60, date: '2026-12-29', method: 'WIRE_TRANSFER', referenceNo: 'STORE-FIXTURE-REFERENCE',
};
const buttonClass = 'rounded-xl bg-slate-900 px-4 py-2 text-sm text-white disabled:opacity-40';

function StoreHarness() {
  const os = useOs();
  const [results, setResults] = useState<Results>({});
  const currentInvoice = os.state.invoices.find((invoice) => invoice.id === initialInvoice.id);
  const currentShipment = os.state.shipments.find((item) => item.id === creationShipment.id);
  const createdInvoices = os.state.invoices.filter((invoice) => invoice.shipmentId === creationShipment.id && invoice.type === 'AR');
  const auditCounts = {
    payments: os.state.auditLogs.filter((entry) => entry.action === 'PAYMENT_RECORDED').length,
    invoices: os.state.auditLogs.filter((entry) => entry.action === 'INVOICE_ISSUED').length,
    operations: os.state.auditLogs.filter((entry) => entry.action === 'OPERATIONS_UPDATED').length,
  };
  window.__storeTest = { realProvider: true, strictMode: true, authenticated: os.state.isAuthenticated,
    cloudAuthActive: os.cloudAuthActive, crmEnabled: os.crm.enabled, actorId: os.currentUser.id,
    invoice: currentInvoice, createdInvoices, shipment: currentShipment, auditCounts, results };

  const doublePayment = () => {
    // Deliberately no await, timers or manual rerender between these calls.
    const first = os.recordInvoicePayment(initialInvoice.id, payment, 'store-payment-first');
    const second = os.recordInvoicePayment(initialInvoice.id, payment, 'store-payment-second');
    setResults((previous) => ({ ...previous, payments: [first, second] }));
  };
  const replayPayment = () => {
    const first = os.recordInvoicePayment(initialInvoice.id, payment, 'store-payment-first');
    const second = os.recordInvoicePayment(initialInvoice.id, payment, 'store-payment-first');
    setResults((previous) => ({ ...previous, replay: [first, second] }));
  };
  const doubleInvoice = () => {
    const first = os.createInvoiceForShipment(creationShipment.id, 'AR');
    const second = os.createInvoiceForShipment(creationShipment.id, 'AR');
    const summarize = (value: typeof first): InvoiceOutcome => ({ id: value.invoice?.id, duplicate: value.duplicate, error: value.error });
    setResults((previous) => ({ ...previous, invoices: [summarize(first), summarize(second)] }));
  };
  const doubleOperations = () => {
    const expected = readShipmentOperations(currentShipment);
    const call = (bookingNo: string): OperationOutcome => {
      try {
        os.updateShipmentOperations(creationShipment.id, { ...expected, bookingNo, vesselOrFlight: 'STORE FIXTURE VESSEL',
          voyageNo: 'FX01', etd: '2027-01-03', eta: '2027-01-07' }, expected);
        return { ok: true };
      } catch (error) { return { ok: false, code: error instanceof ShipmentOperationsError ? error.code : 'UNEXPECTED_ERROR' }; }
    };
    const first = call('STORE-FIRST-BOOKING');
    const second = call('STORE-SECOND-BOOKING');
    setResults((previous) => ({ ...previous, operations: [first, second] }));
  };

  return <main className="min-h-screen bg-slate-100 p-4 text-slate-900 sm:p-8">
    <div className="mx-auto max-w-5xl space-y-5">
      <h1 className="text-2xl font-bold">Real OsProvider · batched action regression</h1>
      <p className="text-sm text-slate-600">React StrictMode, actual store actions, isolated local fixture. Each pair runs inside one click handler.</p>
      <section className="rounded-2xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center gap-4">
          <button type="button" data-testid="store-sign-in" className={buttonClass} disabled={os.state.isAuthenticated}
            onClick={async () => { const signIn = await os.signInWithCredentials(actor.email, 'fixture-only-password'); setResults((previous) => ({ ...previous, signIn })); }}>Sign in to local fixture</button>
          <p data-testid="store-auth" data-authenticated={os.state.isAuthenticated} className="text-sm">
            {os.state.isAuthenticated ? 'SIGNED IN' : 'SIGNED OUT'} · Cloud: {String(os.cloudAuthActive)} · CRM network: {String(os.crm.enabled)}
          </p>
        </div>
      </section>
      <div className="grid gap-4 sm:grid-cols-2">
        <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
          <h2 className="font-semibold">Two different payments: 60 + 60 on a 100 invoice</h2>
          <button type="button" data-testid="store-double-payment" className={buttonClass} disabled={!os.state.isAuthenticated || !!results.payments} onClick={doublePayment}>Post both payments in one handler</button>
          <p data-testid="store-payment-balance">Paid: {currentInvoice?.paidUsd} · Ledger: {currentInvoice?.payments.length} · Audit: {auditCounts.payments}</p>
          <pre className="whitespace-pre-wrap break-words text-xs" data-testid="store-payment-result">{JSON.stringify(results.payments ?? [], null, 2)}</pre>
        </section>
        <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
          <h2 className="font-semibold">Replay the same payment ID twice</h2>
          <button type="button" data-testid="store-replay-payment" className={buttonClass} disabled={!results.payments || !!results.replay} onClick={replayPayment}>Replay both calls in one handler</button>
          <pre className="whitespace-pre-wrap break-words text-xs" data-testid="store-replay-result">{JSON.stringify(results.replay ?? [], null, 2)}</pre>
        </section>
        <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
          <h2 className="font-semibold">Create the same shipment invoice twice</h2>
          <button type="button" data-testid="store-double-invoice" className={buttonClass} disabled={!os.state.isAuthenticated || !!results.invoices} onClick={doubleInvoice}>Create both invoices in one handler</button>
          <p data-testid="store-invoice-count">Invoices: {createdInvoices.length} · Audit: {auditCounts.invoices}</p>
          <pre className="whitespace-pre-wrap break-words text-xs" data-testid="store-invoice-result">{JSON.stringify(results.invoices ?? [], null, 2)}</pre>
        </section>
        <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
          <h2 className="font-semibold">Two operations edits from the same baseline</h2>
          <button type="button" data-testid="store-double-operations" className={buttonClass} disabled={!os.state.isAuthenticated || !!results.operations} onClick={doubleOperations}>Apply both edits in one handler</button>
          <p className="break-words" data-testid="store-booking">Booking: {currentShipment?.bookingNo || 'empty'} · Audit: {auditCounts.operations}</p>
          <pre className="whitespace-pre-wrap break-words text-xs" data-testid="store-operations-result">{JSON.stringify(results.operations ?? [], null, 2)}</pre>
        </section>
      </div>
    </div>
  </main>;
}

createRoot(document.getElementById('root')!).render(<StrictMode><OsProvider><StoreHarness /></OsProvider></StrictMode>);
