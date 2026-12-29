import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ hooks: [] as any[], index: 0, dirty: false, effects: [] as (() => void)[], os: undefined as any }));
vi.mock('react', async (original) => {
  const actual = await original<typeof import('react')>();
  const changed = (a?: unknown[], b?: unknown[]) => !a || !b || a.length !== b.length || a.some((value, index) => !Object.is(value, b[index]));
  return { ...actual,
    useState(initial: any) {
      const index = h.index++;
      if (!h.hooks[index]) h.hooks[index] = { value: typeof initial === 'function' ? initial() : initial };
      return [h.hooks[index].value, (next: any) => { const value = typeof next === 'function' ? next(h.hooks[index].value) : next; if (!Object.is(value, h.hooks[index].value)) { h.hooks[index].value = value; h.dirty = true; } }];
    },
    useRef(initial: any) { const index = h.index++; if (!h.hooks[index]) h.hooks[index] = { current: initial }; return h.hooks[index]; },
    useMemo(factory: () => unknown, dependencies: unknown[]) { const index = h.index++; if (!h.hooks[index] || changed(h.hooks[index].dependencies, dependencies)) h.hooks[index] = { value: factory(), dependencies }; return h.hooks[index].value; },
    useEffect(effect: () => unknown, dependencies?: unknown[]) {
      const index = h.index++;
      if (!h.hooks[index] || changed(h.hooks[index].dependencies, dependencies)) {
        const previous = h.hooks[index]; const cell = { dependencies, cleanup: undefined as unknown }; h.hooks[index] = cell;
        h.effects.push(() => { if (typeof previous?.cleanup === 'function') previous.cleanup(); cell.cleanup = effect(); });
      }
    },
  };
});
vi.mock('../../components/ui/GlassPrimitives', () => ({ ModalDialog: 'section', PrimaryButton: 'button', SecondaryButton: 'button', StatusText: 'span', EmptyState: 'div', GlassCard: 'section', SectionHeader: 'header', SegmentedTabs: 'nav', PermissionDeniedView: 'aside' }));
vi.mock('../../components/crm/crmUi', () => ({ crmInputClass: 'input', useCrmDialogFocus: () => ({ current: null }) }));
vi.mock('../../store/OsContext', () => ({ useOs: () => h.os }));
vi.mock('recharts', () => Object.fromEntries(['ResponsiveContainer', 'BarChart', 'Bar', 'XAxis', 'YAxis', 'CartesianGrid', 'Tooltip'].map((name) => [name, name])));

import { ShipmentOperationsModal, type ShipmentOperationsModalProps } from '../../components/shipments/ShipmentOperationsModal';
import { FinanceModule } from '../../modules/FinanceModule';
import { createInitialSeedState } from '../seedData';

function render<P>(component: (props: P) => unknown, props: P): ReactElement {
  let tree: unknown; let passes = 0;
  do { h.index = 0; h.dirty = false; tree = component(props); h.effects.splice(0).forEach((effect) => effect()); if (++passes > 20) throw new Error('UI did not settle'); } while (h.dirty);
  return tree as ReactElement;
}
function elements(node: any): any[] { if (Array.isArray(node)) return node.flatMap(elements); if (!node || typeof node !== 'object' || !node.props) return []; return [node, ...elements(node.props.children), ...elements(node.props.actions)]; }
function textOf(node: any): string { if (Array.isArray(node)) return node.map(textOf).join(''); if (typeof node === 'string' || typeof node === 'number') return String(node); return node?.props ? `${node.props.label || ''}${textOf(node.props.children)}` : ''; }
const byId = (tree: unknown, id: string) => elements(tree).find((node) => node.props['data-testid'] === id);
const event = { preventDefault() {} };
const seed = createInitialSeedState();
const shipment = { ...seed.shipments[0], bookingNo: '', mblOrMawb: '', hblOrHawb: '', vesselOrFlight: '', voyageNo: '', etd: '', eta: '' };
const modalProps = (): ShipmentOperationsModalProps => ({ shipment, lang: 'vi', enabled: true, sessionKey: 'ops-session', onClose: vi.fn(), onSave: vi.fn() });
function deferred() { let resolve!: () => void; const promise = new Promise<void>((done) => { resolve = done; }); return { promise, resolve }; }
beforeEach(() => { h.hooks.length = 0; h.effects.length = 0; h.os = undefined; vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-29T10:00:00Z')); });
afterEach(() => { h.hooks.forEach((hook) => { if (typeof hook.cleanup === 'function') hook.cleanup(); }); vi.useRealTimers(); });

describe('Operational editor', () => {
  it('keeps an input event captured during a rapid reopen attached to the new draft key', () => {
    const props = modalProps(); render(ShipmentOperationsModal, { ...props, shipment: null });
    // Capture the event handler from the opening render before its reset effect commits.
    h.index = 0; h.dirty = false;
    const openingTree = ShipmentOperationsModal(props);
    const queuedInput = byId(openingTree, 'shipment-operation-bookingNo').props.onChange;
    render(ShipmentOperationsModal, props);
    queuedInput({ target: { value: 'REOPENED-BOOKING' } });
    const tree = render(ShipmentOperationsModal, props);
    expect(byId(tree, 'shipment-operation-bookingNo').props.value).toBe('REOPENED-BOOKING');
    expect(byId(tree, 'shipment-operations-save').props.disabled).toBe(false);
  });
  it('blocks invalid dates and sends the unchanged baseline with only entered values', async () => {
    const props = modalProps(); let tree = render(ShipmentOperationsModal, props);
    byId(tree, 'shipment-operation-etd').props.onChange({ target: { value: '2027-01-10' } }); tree = render(ShipmentOperationsModal, props);
    byId(tree, 'shipment-operation-eta').props.onChange({ target: { value: '2027-01-09' } }); tree = render(ShipmentOperationsModal, props);
    await byId(tree, 'shipment-operations-form').props.onSubmit(event); tree = render(ShipmentOperationsModal, props);
    expect(props.onSave).not.toHaveBeenCalled(); expect(textOf(tree)).toContain('ETA không được sớm hơn ETD');
    byId(tree, 'shipment-operation-eta').props.onChange({ target: { value: '2027-01-20' } }); tree = render(ShipmentOperationsModal, props);
    await byId(tree, 'shipment-operations-form').props.onSubmit(event);
    expect(props.onSave).toHaveBeenCalledWith(shipment.id, expect.objectContaining({ etd: '2027-01-10', eta: '2027-01-20', bookingNo: '', mblOrMawb: '' }), expect.objectContaining({ etd: '', eta: '' }));
    expect(props.onClose).toHaveBeenCalledOnce();
  });
  it('requires an explicit reload after a changed operational snapshot', async () => {
    const props = modalProps(); let tree = render(ShipmentOperationsModal, props);
    byId(tree, 'shipment-operation-bookingNo').props.onChange({ target: { value: 'MY-DRAFT' } }); tree = render(ShipmentOperationsModal, props);
    const changed = { ...props, shipment: { ...shipment, bookingNo: 'SERVER-BOOKING' } };
    tree = render(ShipmentOperationsModal, changed);
    expect(byId(tree, 'shipment-operations-save').props.disabled).toBe(true);
    await byId(tree, 'shipment-operations-form').props.onSubmit(event); expect(props.onSave).not.toHaveBeenCalled();
    byId(tree, 'shipment-operations-reload').props.onClick(); tree = render(ShipmentOperationsModal, changed);
    expect(byId(tree, 'shipment-operation-bookingNo').props.value).toBe('SERVER-BOOKING');
    expect(byId(tree, 'shipment-operations-save').props.disabled).toBe(false);
  });
  it.each(['shipment', 'session', 'close-reopen'] as const)('drops drafts and ignores an old save completion across %s changes', async (change) => {
    const pending = deferred(); const props = modalProps(); props.onSave = vi.fn(() => pending.promise);
    let tree = render(ShipmentOperationsModal, props);
    byId(tree, 'shipment-operation-bookingNo').props.onChange({ target: { value: 'OLD-DRAFT' } }); tree = render(ShipmentOperationsModal, props);
    const first = byId(tree, 'shipment-operations-form').props.onSubmit(event);
    byId(tree, 'shipment-operations-form').props.onSubmit(event);
    expect(props.onSave).toHaveBeenCalledOnce();
    if (change === 'close-reopen') render(ShipmentOperationsModal, { ...props, shipment: null });
    const next = change === 'shipment' ? { ...props, shipment: { ...shipment, id: 'next-shipment' } } : change === 'session' ? { ...props, sessionKey: 'next-session' } : props;
    tree = render(ShipmentOperationsModal, next); expect(byId(tree, 'shipment-operation-bookingNo').props.value).toBe('');
    pending.resolve(); await first; expect(props.onClose).not.toHaveBeenCalled();
  });
});

function setupFinance() {
  const invoice = { ...seed.invoices[0], id: 'invoice-cent', amountUsd: 100, paidUsd: 99.99, payments: [] };
  h.os = { state: { ...seed, invoices: [invoice], shipments: [{ ...shipment, overheadUsd: 50000 }] }, lang: 'vi', can: () => true,
    currentUser: seed.users.find((user) => user.role === 'finance_controller'), crm: { sessionKey: 'finance-session' },
    setActiveModule: vi.fn(), approveShipmentProfit: vi.fn(), recordInvoicePayment: vi.fn(() => ({ ok: true })) };
  return invoice;
}

describe('Finance payment and cash flow UI', () => {
  it('permits the last cent, rejects overpayment and preserves an empty bank reference with a stable retry ID', () => {
    const invoice = setupFinance(); h.os.recordInvoicePayment.mockReturnValueOnce({ ok: false, error: 'Retry required' });
    let tree = render(FinanceModule, {}); byId(tree, `finance-pay-${invoice.id}`).props.onClick(); tree = render(FinanceModule, {});
    expect(byId(tree, 'finance-payment-amount').props.max).toBe(0.01);
    byId(tree, 'finance-payment-amount').props.onChange({ target: { value: '0.02' } }); tree = render(FinanceModule, {});
    byId(tree, 'finance-payment-form').props.onSubmit(event); tree = render(FinanceModule, {});
    expect(h.os.recordInvoicePayment).not.toHaveBeenCalled(); expect(textOf(tree)).toContain('không vượt quá số dư');
    byId(tree, 'finance-payment-amount').props.onChange({ target: { value: '0.01' } }); tree = render(FinanceModule, {});
    byId(tree, 'finance-payment-form').props.onSubmit(event); tree = render(FinanceModule, {});
    expect(textOf(tree)).toContain('Retry required');
    byId(tree, 'finance-payment-form').props.onSubmit(event);
    const calls = h.os.recordInvoicePayment.mock.calls;
    expect(calls[0][1]).toMatchObject({ amountUsd: 0.01, referenceNo: '' });
    expect(calls[0][2]).toMatch(/^pay-[a-f0-9-]{36}$/i); expect(calls[1]).toEqual(calls[0]);
    expect(byId(render(FinanceModule, {}), 'finance-payment-form')).toBeUndefined();
  });
  it('renders zero cash history without payments and keeps hooks stable when finance permission is revoked', () => {
    setupFinance(); let tree = render(FinanceModule, {});
    elements(tree).find((node) => node.type === 'nav' && node.props.tabs.some((tab: any) => tab.id === 'cashflow')).props.onChange('cashflow');
    tree = render(FinanceModule, {});
    const chart = elements(tree).find((node) => node.type === 'BarChart');
    expect(chart.props.data).toHaveLength(6); expect(chart.props.data.every((row: any) => row.cashIn === 0 && row.cashOut === 0)).toBe(true);
    const hookCount = h.index; h.os.can = () => false; tree = render(FinanceModule, {});
    expect(h.index).toBe(hookCount); expect(tree.type).toBe('aside');
  });
  it('shows overhead and negative net profit before approval and clears a payment draft after session change', () => {
    const invoice = setupFinance(); let tree = render(FinanceModule, {});
    byId(tree, `finance-pay-${invoice.id}`).props.onClick(); tree = render(FinanceModule, {});
    const previousSubmit = byId(tree, 'finance-payment-form').props.onSubmit;
    h.os.crm = { sessionKey: 'next-finance-session' }; tree = render(FinanceModule, {});
    expect(byId(tree, 'finance-payment-form')).toBeUndefined(); previousSubmit(event); expect(h.os.recordInvoicePayment).not.toHaveBeenCalled();
    elements(tree).find((node) => node.type === 'nav' && node.props.tabs.some((tab: any) => tab.id === 'profit')).props.onChange('profit'); tree = render(FinanceModule, {});
    expect(textOf(tree)).toContain('Chi phí quản lý'); expect(textOf(tree)).toContain('Lợi nhuận ròng');
    expect(elements(tree).some((node) => node.type === 'strong' && node.props.className.includes('text-rose'))).toBe(true);
  });
});
