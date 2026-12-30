import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ hooks: [] as any[], index: 0, dirty: false, writes: 0, effects: [] as (() => void)[], os: undefined as any }));
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>();
  const changed = (a: unknown[] | undefined, b: unknown[] | undefined) => !a || !b || a.length !== b.length || a.some((value, index) => !Object.is(value, b[index]));
  return { ...actual,
    useState(initial: any) {
      const index = h.index++;
      if (!h.hooks[index]) h.hooks[index] = { value: typeof initial === 'function' ? initial() : initial };
      return [h.hooks[index].value, (next: any) => {
        const value = typeof next === 'function' ? next(h.hooks[index].value) : next;
        if (!Object.is(value, h.hooks[index].value)) { h.hooks[index].value = value; h.dirty = true; h.writes += 1; }
      }];
    },
    useRef(initial: any) { const index = h.index++; if (!h.hooks[index]) h.hooks[index] = { current: initial }; return h.hooks[index]; },
    useMemo(factory: () => unknown, dependencies: unknown[]) {
      const index = h.index++;
      if (!h.hooks[index] || changed(h.hooks[index].dependencies, dependencies)) h.hooks[index] = { value: factory(), dependencies };
      return h.hooks[index].value;
    },
    useEffect(effect: () => unknown, dependencies?: unknown[]) {
      const index = h.index++;
      if (!h.hooks[index] || changed(h.hooks[index].dependencies, dependencies)) {
        const previous = h.hooks[index]; const cell = { dependencies, cleanup: undefined as unknown }; h.hooks[index] = cell;
        h.effects.push(() => { if (typeof previous?.cleanup === 'function') previous.cleanup(); cell.cleanup = effect(); });
      }
    },
  };
});
vi.mock('../../components/ui/GlassPrimitives', () => ({ ModalDialog: 'section', PrimaryButton: 'button', SecondaryButton: 'button', StatusText: 'span', EmptyState: 'div', GlassCard: 'section', SectionHeader: 'header', SegmentedTabs: 'nav' }));
vi.mock('../../components/crm/crmUi', async (importOriginal) => ({ ...await importOriginal<typeof import('../../components/crm/crmUi')>(), useCrmDialogFocus: () => ({ current: null }) }));
vi.mock('../../store/OsContext', () => ({ useOs: () => h.os }));

import { CustomerRequestComposeModal, type CustomerRequestComposeProps } from '../../components/crm/CustomerRequestComposeModal';
import { CustomerRequestReviewModal, type CustomerRequestReviewModalProps } from '../../components/crm/CustomerRequestReviewModal';
import { CustomerTaxCheck, type CustomerTaxCheckProps } from '../../components/crm/CustomerTaxCheck';
import { CrmModule } from '../../modules/CrmModule';
import type { Customer, UserAccount } from '../types';
import type { CustomerTaxLookupResult, CustomerTaxMatch, CustomerTransferRequestView } from '../customerTransfers';

function render<P>(component: (props: P) => unknown, props: P): ReactElement {
  let tree: unknown; let passes = 0;
  do { h.index = 0; h.dirty = false; tree = component(props); h.effects.splice(0).forEach((effect) => effect()); if (++passes > 15) throw new Error('UI harness failed to settle'); } while (h.dirty);
  return tree as ReactElement;
}
function elements(node: any): any[] { if (Array.isArray(node)) return node.flatMap(elements); if (!node || typeof node !== 'object' || !node.props) return []; return [node, ...elements(node.props.children), ...elements(node.props.actions)]; }
function textOf(node: any): string { if (Array.isArray(node)) return node.map(textOf).join(''); if (typeof node === 'string' || typeof node === 'number') return String(node); return node?.props ? `${node.props.label || ''}${textOf(node.props.children)}` : ''; }
const byId = (tree: unknown, id: string) => elements(tree).find((node) => node.props['data-testid'] === id);
const formOf = (tree: unknown) => elements(tree).find((node) => node.type === 'form');
const event = { preventDefault() {} };
const flush = async () => { for (let index = 0; index < 6; index++) await Promise.resolve(); };
function deferred<T>() { let resolve!: (value: T) => void; let reject!: (cause: unknown) => void; const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
const actor: UserAccount = { id: 'sale-a', name: 'Sales A', email: 'a@example.test', role: 'sales_executive', departmentId: 'sales', managerId: 'manager', title: 'Sales', phone: '', status: 'ACTIVE', commissionRate: 0, lastLoginAt: '', mfaEnabled: false };
const own: Customer = { id: 'account-a', code: 'CUS-A', companyName: 'Account A', taxCode: '0101234567', country: 'VN', city: '', industry: '', segment: 'GROWTH', stage: 'WON', isLead: false, ownerId: 'sale-a', ownerName: 'Sales A', creditLimitUsd: 0, paymentTermDays: 0, estimatedAnnualRevenueUsd: 0, contacts: [], activities: [], contracts: [], createdAt: '' };
const foreign: CustomerTaxMatch = { customerId: 'account-b', code: 'PRIVATE-CODE', companyName: 'PRIVATE-COMPANY', taxCode: '0312345678', country: 'VN', ownerId: 'sale-b', ownerName: 'Sales B', revision: 7, canOpen: false, canRequest: true };
const ownMatch: CustomerTaxMatch = { customerId: own.id, code: own.code, companyName: own.companyName, taxCode: own.taxCode, country: own.country, ownerId: own.ownerId, ownerName: own.ownerName, revision: 3, canOpen: true, canRequest: false };
const request: CustomerTransferRequestView = { id: 'request-1', type: 'TRANSFER', requesterId: 'sale-a', participantIds: ['sale-a', 'sale-b'], consentIds: ['sale-a'], legs: [{ customerId: 'account-b', customerCode: 'CUS-B', companyName: 'Account B', taxCode: '0312345678', country: 'VN', fromOwnerId: 'sale-b', fromOwnerName: 'Sales B', toOwnerId: 'sale-a', toOwnerName: 'Sales A', expectedRevision: 7 }], status: 'WAITING_CONSENT', revision: 1, reason: 'Balance account responsibility', createdAt: '', updatedAt: '', allowedActions: ['ACCEPT', 'REJECT'] };
const available: CustomerTaxLookupResult = { status: 'AVAILABLE', identity: { countryCode: 'VN', normalizedTaxCode: '0109999999', key: 'VN:0109999999' }, matches: [] };
const duplicate: CustomerTaxLookupResult = { status: 'DUPLICATE', identity: { countryCode: 'VN', normalizedTaxCode: foreign.taxCode, key: `VN:${foreign.taxCode}` }, matches: [foreign] };
const composeProps = (): CustomerRequestComposeProps => ({ subject: foreign, actor, ownCustomers: [own], participants: [actor, { ...actor, id: 'sale-b', name: 'Sales B' }], lang: 'vi', sessionKey: 'session-a', enabled: true, lookupTax: vi.fn(async () => duplicate), getCustomerSummary: vi.fn(async () => ownMatch), createRequest: vi.fn(async () => request), onClose: vi.fn(), onCreated: vi.fn() });
const reviewProps = (): CustomerRequestReviewModalProps => ({ request, lang: 'vi', sessionKey: 'session-b', onClose: vi.fn(), onAction: vi.fn(async () => request) });
const taxProps = (): CustomerTaxCheckProps => ({ taxCode: foreign.taxCode, country: 'VN', enabled: true, sessionKey: 'session-a', lang: 'vi', lookup: vi.fn(async () => duplicate), onStateChange: vi.fn(), onRequestMatch: vi.fn() });

beforeEach(() => { h.hooks.length = 0; h.effects.length = 0; h.writes = 0; h.os = undefined; vi.useFakeTimers(); vi.stubGlobal('window', { setTimeout, clearTimeout }); });
afterEach(() => { h.hooks.forEach((hook) => { if (typeof hook.cleanup === 'function') hook.cleanup(); }); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('CRM tax collision UI', () => {
  it('does not reveal a cross-scope company/code even if present in a match and offers a request', async () => {
    const props = taxProps(); render(CustomerTaxCheck, props); await vi.advanceTimersByTimeAsync(400);
    const tree = render(CustomerTaxCheck, props);
    expect(textOf(tree)).toContain('Sales B'); expect(textOf(tree)).toContain(foreign.taxCode);
    expect(textOf(tree)).not.toContain('PRIVATE-COMPANY'); expect(textOf(tree)).not.toContain('PRIVATE-CODE');
    byId(tree, 'crm-request-duplicate').props.onClick(); expect(props.onRequestMatch).toHaveBeenCalledWith(foreign);
  });
  it('aborts a superseded lookup and ignores its late response across input/session changes', async () => {
    const old = deferred<CustomerTaxLookupResult>(); const props = taxProps();
    props.lookup = vi.fn().mockReturnValueOnce(old.promise).mockResolvedValueOnce(available);
    render(CustomerTaxCheck, props); await vi.advanceTimersByTimeAsync(400);
    const oldSignal = vi.mocked(props.lookup).mock.calls[0][1]!;
    const next = { ...props, taxCode: '0109999999', sessionKey: 'session-new' };
    render(CustomerTaxCheck, next); expect(oldSignal.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(400); old.resolve(duplicate); await flush();
    const tree = render(CustomerTaxCheck, next);
    expect(textOf(tree)).toContain('Chưa có hồ sơ trùng'); expect(byId(tree, 'crm-tax-duplicate')).toBeUndefined();
    expect(vi.mocked(props.onStateChange!).mock.calls.at(-1)?.[0].inputKey).toContain('session-new');
  });
  it('allows an explicitly blank tax ID without a lookup or sample value', () => {
    const props = { ...taxProps(), taxCode: '' }; const tree = render(CustomerTaxCheck, props);
    expect(props.lookup).not.toHaveBeenCalled(); expect(textOf(tree)).toContain('Chưa có MST'); expect(textOf(tree)).not.toContain('0319000000');
  });
});

describe('CRM request composition', () => {
  it('submits a swap with both authoritative revisions and exact-tax proofs only once', async () => {
    const pending = deferred<CustomerTransferRequestView>(); const props = composeProps(); props.createRequest = vi.fn(() => pending.promise);
    let tree = render(CustomerRequestComposeModal, props);
    expect(textOf(tree)).not.toContain('PRIVATE-COMPANY');
    byId(tree, 'crm-transfer-type').props.onChange({ target: { value: 'SWAP' } }); tree = render(CustomerRequestComposeModal, props);
    byId(tree, 'crm-swap-own-customer').props.onChange({ target: { value: own.id } }); render(CustomerRequestComposeModal, props); await flush(); tree = render(CustomerRequestComposeModal, props);
    byId(tree, 'crm-transfer-reason').props.onChange({ target: { value: '  Cân đối khách hàng  ' } }); tree = render(CustomerRequestComposeModal, props);
    expect(byId(tree, 'crm-submit-request').props.disabled).toBe(false);
    const first = formOf(tree).props.onSubmit(event); const second = formOf(tree).props.onSubmit(event);
    expect(props.createRequest).toHaveBeenCalledTimes(1);
    expect(props.createRequest).toHaveBeenCalledWith({ type: 'SWAP', customerId: 'account-b', targetOwnerId: 'sale-a', expectedRevision: 7, swapCustomerId: 'account-a', swapExpectedRevision: 3, reason: 'Cân đối khách hàng', lookupTaxCode: '0312345678', lookupCountry: 'VN', swapLookupTaxCode: '0101234567', swapLookupCountry: 'VN' });
    pending.resolve(request); await Promise.all([first, second]);
    expect(props.onClose).toHaveBeenCalledTimes(1); expect(props.onCreated).toHaveBeenCalledWith(request);
  });
  it('lets a manager propose an A-to-B swap without forcing the receiving owner to be the manager', async () => {
    const manager: UserAccount = { ...actor, id: 'manager', name: 'Manager M', role: 'sales_manager' };
    const salesB: UserAccount = { ...actor, id: 'sale-b', name: 'Sales B' };
    const props: CustomerRequestComposeProps = { ...composeProps(), subject: ownMatch, actor: manager, ownCustomers: [], participants: [actor, salesB, manager] };
    let tree = render(CustomerRequestComposeModal, props);
    const target = byId(tree, 'crm-transfer-target');
    expect(target).toBeDefined();
    const options = elements(target).filter((node) => node.type === 'option').map((node) => node.props.value);
    expect(options).toContain('sale-b'); expect(options).toContain('manager'); expect(options).not.toContain('sale-a');
    target.props.onChange({ target: { value: 'sale-b' } }); tree = render(CustomerRequestComposeModal, props);
    byId(tree, 'crm-transfer-type').props.onChange({ target: { value: 'SWAP' } }); tree = render(CustomerRequestComposeModal, props);
    expect(byId(tree, 'crm-swap-own-customer')).toBeUndefined();
    const lookup = elements(tree).find((node) => node.type === CustomerTaxCheck);
    expect(lookup.props.selectOwnerId).toBe('sale-b'); lookup.props.onSelectMatch(foreign); tree = render(CustomerRequestComposeModal, props);
    expect(textOf(byId(tree, 'crm-swap-preview'))).toContain('Sales B → Sales A');
    expect(textOf(byId(tree, 'crm-swap-preview'))).not.toContain('Manager M');
    byId(tree, 'crm-transfer-reason').props.onChange({ target: { value: 'Cân đối khách trong team' } }); tree = render(CustomerRequestComposeModal, props);
    await formOf(tree).props.onSubmit(event);
    expect(props.createRequest).toHaveBeenCalledWith({ type: 'SWAP', customerId: 'account-a', targetOwnerId: 'sale-b', expectedRevision: 3, swapCustomerId: 'account-b', swapExpectedRevision: 7, reason: 'Cân đối khách trong team', lookupTaxCode: '0101234567', lookupCountry: 'VN', swapLookupTaxCode: '0312345678', swapLookupCountry: 'VN' });
  });
  it('keeps the reason and dialog when a request fails, then permits a retry', async () => {
    const props = composeProps(); props.createRequest = vi.fn().mockRejectedValueOnce(new Error('Intentional failure')).mockResolvedValueOnce(request);
    let tree = render(CustomerRequestComposeModal, props); byId(tree, 'crm-transfer-reason').props.onChange({ target: { value: 'Follow up customer' } }); tree = render(CustomerRequestComposeModal, props);
    await formOf(tree).props.onSubmit(event); tree = render(CustomerRequestComposeModal, props);
    expect(textOf(tree)).toContain('Intentional failure'); expect(byId(tree, 'crm-transfer-reason').props.value).toBe('Follow up customer'); expect(props.onClose).not.toHaveBeenCalled();
    await formOf(tree).props.onSubmit(event); expect(props.createRequest).toHaveBeenCalledTimes(2); expect(props.onClose).toHaveBeenCalledTimes(1);
  });
  it('ignores completion after a changed session instead of closing or repopulating its dialog', async () => {
    const pending = deferred<CustomerTransferRequestView>(); const props = composeProps(); props.createRequest = vi.fn(() => pending.promise);
    let tree = render(CustomerRequestComposeModal, props); byId(tree, 'crm-transfer-reason').props.onChange({ target: { value: 'Transfer request' } }); tree = render(CustomerRequestComposeModal, props);
    const saving = formOf(tree).props.onSubmit(event);
    render(CustomerRequestComposeModal, { ...props, sessionKey: 'new-session', subject: null }); const writes = h.writes;
    pending.resolve(request); await saving; expect(h.writes).toBe(writes); expect(props.onCreated).not.toHaveBeenCalled(); expect(props.onClose).not.toHaveBeenCalled();
  });
});

describe('CRM request consent and approval', () => {
  it('needs explicit confirmation, suppresses double submit, and invalidates a stale revision', async () => {
    const pending = deferred<unknown>(); const props = reviewProps(); props.onAction = vi.fn(() => pending.promise);
    let tree = render(CustomerRequestReviewModal, props); expect(byId(tree, 'crm-action-approve')).toBeUndefined();
    byId(tree, 'crm-action-accept').props.onClick(); tree = render(CustomerRequestReviewModal, props); expect(props.onAction).not.toHaveBeenCalled();
    const first = formOf(tree).props.onSubmit(event); const second = formOf(tree).props.onSubmit(event); expect(props.onAction).toHaveBeenCalledTimes(1);
    tree = render(CustomerRequestReviewModal, { ...props, request: { ...request, revision: 2, status: 'STALE', allowedActions: [] } });
    expect(byId(tree, 'crm-action-accept')).toBeUndefined(); expect(byId(tree, 'crm-confirm-action')).toBeUndefined();
    pending.resolve(request); await Promise.all([first, second]); expect(props.onClose).not.toHaveBeenCalled();
  });
  it('requires a reason for rejection and keeps server errors available for retry', async () => {
    const props = reviewProps(); props.onAction = vi.fn().mockRejectedValue(new Error('Retryable review failure'));
    let tree = render(CustomerRequestReviewModal, props); byId(tree, 'crm-action-reject').props.onClick(); tree = render(CustomerRequestReviewModal, props);
    expect(byId(tree, 'crm-confirm-action').props.disabled).toBe(true); await formOf(tree).props.onSubmit(event); expect(props.onAction).not.toHaveBeenCalled();
    byId(tree, 'crm-action-reason').props.onChange({ target: { value: 'Khách đang xử lý lô hàng' } }); tree = render(CustomerRequestReviewModal, props);
    await formOf(tree).props.onSubmit(event); tree = render(CustomerRequestReviewModal, props);
    expect(props.onAction).toHaveBeenCalledWith(request, 'REJECT', 'Khách đang xử lý lô hàng'); expect(textOf(tree)).toContain('Retryable review failure'); expect(props.onClose).not.toHaveBeenCalled();
  });
});

describe('CRM create-account retry payload', () => {
  it('reuses the whole payload after a lost response, and assigns a fresh contact ID only for a new form intent', async () => {
    const addCustomer = vi.fn().mockRejectedValueOnce(new Error('Response lost after commit')).mockResolvedValue({ ...own, taxCode: '' });
    h.os = {
      state: { customers: [], shipments: [], users: [actor], company: { usdToCurrency: 1, displayCurrency: 'USD' } },
      lang: 'vi', currentUser: actor, can: () => true, addCustomer,
      crm: { sessionKey: 'create-session', enabled: true, ready: true, requests: [], incomingRequests: [], participants: [actor], loading: false, error: null, nextCursor: null, showingHistory: false,
        refresh: vi.fn(), loadMore: vi.fn(), showHistory: vi.fn(), showPending: vi.fn(), lookupTax: vi.fn(), getCustomerSummary: vi.fn(), createRequest: vi.fn(), action: vi.fn() },
      updateCustomerIdentity: vi.fn(), updateCustomerStage: vi.fn(), reassignCustomerOwner: vi.fn(), addCustomerActivity: vi.fn(), setActiveModule: vi.fn(),
    };
    const fill = () => {
      let tree = render(CrmModule, {});
      byId(tree, 'crm-add-account').props.onClick(); tree = render(CrmModule, {});
      byId(tree, 'crm-create-company').props.onChange({ target: { value: 'New account without a tax ID' } }); tree = render(CrmModule, {});
      byId(tree, 'crm-create-contact').props.onChange({ target: { value: 'Logistics PIC' } }); return render(CrmModule, {});
    };
    vi.setSystemTime(new Date('2026-12-29T13:00:00Z'));
    let tree = fill(); await byId(tree, 'crm-create-form').props.onSubmit(event); tree = render(CrmModule, {});
    expect(textOf(tree)).toContain('Response lost after commit');
    const originalPayload = addCustomer.mock.calls[0][0];
    expect(originalPayload.taxCode).toBe(''); expect(originalPayload.contacts[0].email).toBe(''); expect(originalPayload.contacts[0].phone).toBe('');
    expect(originalPayload.contacts[0].id).toMatch(/^ct-[a-f0-9-]{36}$/i);
    vi.setSystemTime(new Date('2026-12-29T13:05:00Z'));
    await byId(tree, 'crm-create-form').props.onSubmit(event); render(CrmModule, {});
    expect(addCustomer.mock.calls[1][0]).toEqual(originalPayload);
    tree = fill(); await byId(tree, 'crm-create-form').props.onSubmit(event);
    const newPayload = addCustomer.mock.calls[2][0];
    expect(newPayload.contacts[0].id).not.toBe(originalPayload.contacts[0].id);
    expect(newPayload.contacts[0].name).toBe(originalPayload.contacts[0].name);
  });
});

describe('CRM activity draft ownership', () => {
  const setup = () => {
    const second = { ...own, id: 'account-c', code: 'CUS-C', companyName: 'Account C', taxCode: '0109999999' };
    h.os = {
      state: { customers: [own, second], shipments: [], users: [actor], company: { usdToCurrency: 1, displayCurrency: 'USD' } },
      lang: 'vi', currentUser: actor, can: () => true, addCustomer: vi.fn(),
      crm: { sessionKey: 'activity-session', enabled: true, ready: true, requests: [], incomingRequests: [], participants: [actor], loading: false, error: null, nextCursor: null, showingHistory: false,
        refresh: vi.fn(), loadMore: vi.fn(), showHistory: vi.fn(), showPending: vi.fn(), lookupTax: vi.fn(), getCustomerSummary: vi.fn(), createRequest: vi.fn(), action: vi.fn() },
      updateCustomerIdentity: vi.fn(), updateCustomerStage: vi.fn(), reassignCustomerOwner: vi.fn(), addCustomerActivity: vi.fn(), setActiveModule: vi.fn(),
    };
    return second;
  };
  it.each(['selection', 'scope-removal', 'session'] as const)('does not carry an activity draft or a late handler across %s changes', (change) => {
    const second = setup();
    let tree = render(CrmModule, {});
    byId(tree, 'crm-activity-summary').props.onChange({ target: { value: 'Private follow-up for Account A' } });
    tree = render(CrmModule, {});
    const previousSubmit = byId(tree, 'crm-activity-form').props.onSubmit;
    if (change === 'selection') elements(tree).find((node) => node.type === 'tr' && node.key === second.id).props.onClick();
    if (change === 'scope-removal') h.os.state = { ...h.os.state, customers: [second] };
    if (change === 'session') h.os.crm = { ...h.os.crm, sessionKey: 'next-activity-session' };
    tree = render(CrmModule, {});
    expect(byId(tree, 'crm-activity-summary').props.value).toBe('');
    expect(textOf(tree)).not.toContain('Private follow-up for Account A');
    previousSubmit(event);
    byId(tree, 'crm-activity-form').props.onSubmit(event);
    expect(h.os.addCustomerActivity).not.toHaveBeenCalled();
    byId(tree, 'crm-activity-summary').props.onChange({ target: { value: 'New account follow-up' } });
    tree = render(CrmModule, {}); byId(tree, 'crm-activity-form').props.onSubmit(event);
    expect(h.os.addCustomerActivity).toHaveBeenCalledOnce();
    expect(h.os.addCustomerActivity).toHaveBeenCalledWith(change === 'session' ? own.id : second.id,
      expect.objectContaining({ summary: 'New account follow-up' }));
  });
});
