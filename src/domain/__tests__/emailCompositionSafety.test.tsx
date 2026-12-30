import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  hooks: [] as any[], index: 0, dirty: false, stateWrites: 0, pending: [] as (() => void)[],
  os: {} as any, auth: { currentUser: null as any },
  fetch: vi.fn(), clearAttempt: vi.fn(), save: vi.fn(), toast: vi.fn(),
  capturePdf: vi.fn(),
  readers: [] as any[], storageWrites: vi.fn(),
  authContext: {} as any, invites: [] as any[], managerLookup: vi.fn(),
}));

// A controlled hook/element harness runs the real event handlers while delayed
// transport/file promises can be completed after a session switch or unmount.
vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>();
  const changed = (before: unknown[] | undefined, next: unknown[] | undefined) => !before || !next || before.length !== next.length || before.some((value, i) => !Object.is(value, next[i]));
  return {
    ...actual,
    useState(initial: any) {
      const index = h.index++;
      if (!h.hooks[index]) h.hooks[index] = { value: typeof initial === 'function' ? initial() : initial };
      return [h.hooks[index].value, (next: any) => {
        const value = typeof next === 'function' ? next(h.hooks[index].value) : next;
        if (!Object.is(value, h.hooks[index].value)) { h.hooks[index].value = value; h.dirty = true; h.stateWrites += 1; }
      }];
    },
    useRef(initial: any) {
      const index = h.index++;
      if (!h.hooks[index]) h.hooks[index] = { current: initial };
      return h.hooks[index];
    },
    useMemo(factory: () => unknown, dependencies: unknown[]) {
      const index = h.index++;
      if (!h.hooks[index] || changed(h.hooks[index].dependencies, dependencies)) h.hooks[index] = { value: factory(), dependencies };
      return h.hooks[index].value;
    },
    useCallback(callback: unknown, dependencies: unknown[]) {
      const index = h.index++;
      if (!h.hooks[index] || changed(h.hooks[index].dependencies, dependencies)) h.hooks[index] = { value: callback, dependencies };
      return h.hooks[index].value;
    },
    useEffect(effect: () => unknown, dependencies?: unknown[]) {
      const index = h.index++;
      if (!h.hooks[index] || changed(h.hooks[index].dependencies, dependencies)) {
        const previous = h.hooks[index];
        const hook = { dependencies, effect, cleanup: undefined as unknown };
        h.hooks[index] = hook;
        h.pending.push(() => {
          if (typeof previous?.cleanup === 'function') previous.cleanup();
          hook.cleanup = effect();
        });
      }
    },
  };
});
vi.mock('../../store/OsContext', () => ({ useOs: () => h.os }));
vi.mock('../../store/FirebaseAuthContext', () => ({ useFirebaseAuth: () => h.authContext }));
vi.mock('../../lib/firebase', () => ({ auth: h.auth }));
vi.mock('../../lib/cloudStore', () => ({
  adminUpdateCloudUser: vi.fn(), createAdminInvite: vi.fn(), fetchUserProfile: h.managerLookup,
  getCloudCollectionCounts: async () => null,
  isInviteExpired: (invite: any) => Date.parse(invite.expiresAt) <= Date.now(),
  listAdminInvites: async () => h.invites, listCloudAuditLogs: async () => [],
  listWorkspaceUsers: async () => [{ uid: 'manager', displayName: 'Manager', role: 'sales_manager', status: 'ACTIVE', departmentId: 'sales' }],
  revokeAdminInvite: vi.fn(), renewAdminInvite: vi.fn(), saveCompanySettingsToCloud: vi.fn(), writeCloudAuditLog: vi.fn(),
}));
vi.mock('../../lib/apiClient', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../lib/apiClient')>(),
  authenticatedFetch: h.fetch, clearStoredDeliveryAttempt: h.clearAttempt,
}));
vi.mock('../../lib/workspaceCloudSync', () => ({
  subscribeWorkspaceKind: () => () => {}, upsertSingleWorkspaceRecord: vi.fn(),
  subscribeQuoteTemplates: () => () => {}, saveCloudQuoteTemplate: vi.fn(), deleteCloudQuoteTemplate: vi.fn(),
}));
vi.mock('../../lib/quotePdfExport', () => ({ captureQuotePdf: h.capturePdf }));
vi.mock('../pdfTemplateEngine', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../pdfTemplateEngine')>();
  return { ...actual, analyzeTemplateImage: async () => actual.SUNRISE_OFFICIAL_TEMPLATE };
});
vi.mock('../../components/ui/GlassPrimitives', () => ({ ModalDialog: 'div', PrimaryButton: 'button', SecondaryButton: 'button', GlassCard: 'section', SectionHeader: 'header', StatusText: 'span' }));

import { QuoteEmailModal } from '../../components/quotations/QuoteEmailModal';
import { QuotePdfTemplateModal } from '../../components/quotations/QuotePdfTemplateModal';
import { EmailModule } from '../../modules/EmailModule';
import { CloudRbacPanel } from '../../components/admin/CloudRbacPanel';
import { createInitialSeedState } from '../seedData';
import { beginInviteDeliveryAttempt, inviteDeliveryStorageKey, saveInviteDeliveryAttempt } from '../../lib/inviteDelivery';
import { createQuotePdfAttachment, quoteAttachmentRevision } from '../quoteAttachment';
import type { CompanySettings, Quotation, QuotationChargeLine } from '../types';

function render(factory: () => unknown): ReactElement {
  let element: unknown;
  let passes = 0;
  do {
    h.index = 0;
    h.dirty = false;
    element = factory();
    h.pending.splice(0).forEach((effect) => effect());
    if (++passes > 12) throw new Error('Hook harness did not settle');
  } while (h.dirty);
  return element as ReactElement;
}
function unmount() { h.hooks.forEach((hook) => { if (typeof hook.cleanup === 'function') hook.cleanup(); }); }
function replayEffects() {
  unmount();
  h.hooks.forEach((hook) => { if (typeof hook.effect === 'function') hook.cleanup = hook.effect(); });
}
function elements(node: any): any[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!node || typeof node !== 'object' || !node.props) return [];
  return [node, ...elements(node.props.children), ...elements(node.props.actions)];
}
function textOf(node: any): string {
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  return node?.props ? textOf(node.props.children) : '';
}
const smtpButton = (tree: unknown) => elements(tree).find((node) => node.type === 'button' && /Gửi qua SMTP|Đang gửi|Đang đọc PDF/.test(textOf(node)));
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const flush = () => new Promise((resolve) => setImmediate(resolve));

beforeEach(() => {
  h.hooks.length = 0; h.pending.length = 0; h.readers.length = 0; h.stateWrites = 0;
  h.fetch.mockReset(); h.clearAttempt.mockReset(); h.save.mockReset(); h.toast.mockReset(); h.storageWrites.mockReset();
  h.capturePdf.mockReset();
  h.managerLookup.mockReset(); h.invites.length = 0;
  const state = createInitialSeedState();
  state.emails = [];
  const currentUser = { ...state.users[0], id: `mail-test-${crypto.randomUUID()}`, email: 'verified@example.com' };
  h.auth.currentUser = { uid: currentUser.id };
  h.authContext = { firebaseUser: h.auth.currentUser, profile: { uid: currentUser.id, displayName: 'Admin', role: 'super_admin' }, authStatus: 'ACTIVE', isCloudAdmin: true };
  h.os = {
    state, currentUser, lang: 'vi', cloudAuthActive: false,
    pendingEmailDraft: { to: 'customer@example.com', cc: '', subject: 'A private draft', body: 'Do not leak', category: 'CUSTOMER' },
    clearPendingEmailDraft: () => {}, saveWorkspaceEmail: h.save,
    updateWorkspaceEmail: () => {}, deleteWorkspaceEmail: () => {}, pushToast: h.toast,
    beginSync: () => () => {}, openEmailComposer: () => {},
  };
  h.save.mockImplementation((payload) => {
    const saved = { ...payload, id: payload.id || 'saved-email', fromName: currentUser.name, fromEmail: currentUser.email, createdAt: '2026-01-01' };
    state.emails = [saved, ...(state.emails || []).filter((item) => item.id !== saved.id)];
    return saved;
  });
  h.fetch.mockResolvedValue(new Response(JSON.stringify({ configured: true, fromAddress: 'company@example.com' })));
  const storage = new Map<string, string>();
  const storageApi = { getItem: (key: string) => storage.get(key) || null, setItem: (key: string, value: string) => { h.storageWrites(key, value); storage.set(key, value); }, removeItem: (key: string) => storage.delete(key) };
  vi.stubGlobal('window', { localStorage: storageApi, setTimeout, clearTimeout, addEventListener: vi.fn(), removeEventListener: vi.fn() });
  vi.stubGlobal('sessionStorage', storageApi);
  vi.stubGlobal('FileReader', class {
    result = ''; onload: (() => void) | null = null; onerror: (() => void) | null = null;
    constructor() { h.readers.push(this); }
    readAsDataURL() {}
    finish() { this.result = 'data:application/pdf;base64,JVBERi0xLjQ='; this.onload?.(); }
  });
});
afterEach(() => { unmount(); vi.unstubAllGlobals(); });

function quoteProps() {
  const quote: Quotation = { ...h.os.state.quotations[0], id: 'quote-a', customerEmail: 'customer@example.com', salesOwnerEmail: 'copy@example.com' };
  return { open: true, quote, company: h.os.state.company as CompanySettings, lang: 'vi' as const, onClose: vi.fn(), onOpenPdfExport: vi.fn(), onMarkSent: vi.fn(), onNotify: vi.fn() };
}

describe('email composition session and attachment safety', () => {
  it('keeps the same key and does not mark a partial quote delivery fully sent', async () => {
    const props = quoteProps();
    const response = () => new Response(JSON.stringify({ ok: true, messageId: 'smtp-partial', accepted: ['customer@example.com'], rejected: ['copy@example.com'] }));
    h.fetch.mockImplementation(async () => response());
    await smtpButton(render(() => QuoteEmailModal(props))).props.onClick();
    await smtpButton(render(() => QuoteEmailModal(props))).props.onClick();
    const keys = h.fetch.mock.calls.map((call) => new Headers(call[1].headers).get('Idempotency-Key'));
    expect(keys[1]).toBe(keys[0]);
    expect(h.clearAttempt).not.toHaveBeenCalled();
    expect(props.onMarkSent).not.toHaveBeenCalled();
    expect(props.onClose).not.toHaveBeenCalled();
    expect(props.onNotify.mock.calls.every((call) => call[1] === 'warning')).toBe(true);
  });

  it('blocks SMTP while reading a PDF and drops its late result after selecting another quote', async () => {
    const props = quoteProps();
    let tree = render(() => QuoteEmailModal(props));
    elements(tree).find((node) => node.props.placeholder === 'manager@company.com').props.onChange({ target: { value: 'private-bcc@example.com' } });
    tree = render(() => QuoteEmailModal(props));
    const fileRead = deferred<ArrayBuffer>();
    const file = { name: 'private-a.pdf', size: 8, arrayBuffer: () => fileRead.promise };
    const reading = elements(tree).find((node) => node.type === 'input' && node.props.type === 'file').props.onChange({ target: { files: [file], value: 'file' } });
    tree = render(() => QuoteEmailModal(props));
    expect(smtpButton(tree).props.disabled).toBe(true);
    await smtpButton(tree).props.onClick();
    expect(h.fetch).not.toHaveBeenCalled();
    await flush();
    props.quote = { ...props.quote, id: 'quote-b', customerEmail: 'customer-b@example.com' };
    tree = render(() => QuoteEmailModal(props));
    fileRead.resolve(new TextEncoder().encode('%PDF-1.4').buffer);
    await reading;
    tree = render(() => QuoteEmailModal(props));
    h.fetch.mockResolvedValueOnce(new Response(JSON.stringify({ ok: true, messageId: 'smtp-b', accepted: ['customer-b@example.com', 'copy@example.com'], rejected: [] })));
    await smtpButton(tree).props.onClick();
    const payload = JSON.parse(h.fetch.mock.calls[0][1].body);
    expect(payload.attachments).toEqual([]);
    expect(payload.bcc).toEqual([]);
    expect(payload.to).toEqual(['customer-b@example.com']);
  });

  it('accepts the generated PDF without sending, then sends only the explicit attachment fields on click', async () => {
    const props = quoteProps();
    const preparedAttachment = createQuotePdfAttachment(new TextEncoder().encode('%PDF-1.4\n%%EOF'), 'selected-layout.pdf', {
      actorId: h.os.currentUser.id, quoteId: props.quote.id, contentRevision: quoteAttachmentRevision(props.quote, props.company),
    }, { source: 'generated', language: 'en', uiLanguage: 'vi' });
    let tree = render(() => QuoteEmailModal({ ...props, preparedAttachment }));
    replayEffects(); // The production entry wraps the app in React StrictMode.
    tree = render(() => QuoteEmailModal({ ...props, preparedAttachment }));
    expect(textOf(tree)).toContain('selected-layout.pdf');
    expect(elements(tree).find((node) => node.type === 'textarea').props.value).toContain('Dear ');
    expect(h.fetch).not.toHaveBeenCalled();
    expect(props.onMarkSent).not.toHaveBeenCalled();
    h.fetch.mockResolvedValueOnce(new Response(JSON.stringify({ ok: true, messageId: 'smtp-generated', accepted: ['customer@example.com', 'copy@example.com'], rejected: [] })));
    await smtpButton(tree).props.onClick();
    const payload = JSON.parse(h.fetch.mock.calls[0][1].body);
    expect(payload.attachments).toEqual([{ filename: preparedAttachment.filename, contentBase64: preparedAttachment.contentBase64, contentType: 'application/pdf' }]);
    expect(JSON.stringify(payload)).not.toContain('contentRevision');
    expect(JSON.stringify(payload)).not.toContain(h.os.currentUser.id);
    expect(props.onMarkSent).toHaveBeenCalledOnce();
  });

  it('removes a generated PDF after a same-version price edit and does not revive it when that edit is undone', () => {
    const props = quoteProps();
    const original = props.quote;
    const preparedAttachment = createQuotePdfAttachment(new TextEncoder().encode('%PDF-1.4'), 'old-price.pdf', {
      actorId: h.os.currentUser.id, quoteId: props.quote.id, contentRevision: quoteAttachmentRevision(props.quote, props.company),
    }, { source: 'generated', uiLanguage: 'vi' });
    expect(textOf(render(() => QuoteEmailModal({ ...props, preparedAttachment })))).toContain('old-price.pdf');
    props.quote = { ...original, options: original.options.map((option) => ({ ...option, lines: option.lines.map((line) => ({ ...line, unitSell: line.unitSell + 1 })) })) };
    let tree = render(() => QuoteEmailModal({ ...props, preparedAttachment }));
    expect(textOf(tree)).not.toContain('old-price.pdf');
    expect(textOf(tree)).toContain('PDF cũ đã được gỡ');
    props.quote = original;
    tree = render(() => QuoteEmailModal({ ...props, preparedAttachment }));
    expect(textOf(tree)).not.toContain('old-price.pdf');
    expect(h.fetch).not.toHaveBeenCalled();
  });

  it('does not mark a newly edited quotation sent when an earlier SMTP response arrives', async () => {
    const props = quoteProps();
    const pending = deferred<Response>();
    h.fetch.mockReturnValue(pending.promise);
    const sending = smtpButton(render(() => QuoteEmailModal(props))).props.onClick();
    await vi.waitFor(() => expect(h.fetch).toHaveBeenCalledOnce());
    props.quote = { ...props.quote, notes: 'This edit was not in the sent PDF' };
    render(() => QuoteEmailModal(props));
    pending.resolve(new Response(JSON.stringify({ ok: true, messageId: 'old-quote-delivery', accepted: ['customer@example.com', 'copy@example.com'], rejected: [] })));
    await sending;
    expect(props.onMarkSent).not.toHaveBeenCalled();
    expect(props.onClose).not.toHaveBeenCalled();
    expect(props.onNotify).not.toHaveBeenCalled();
    expect(h.clearAttempt).not.toHaveBeenCalled();
  });

  it.each(['account', 'unmount'] as const)('drops a manual upload completed after %s changes', async (change) => {
    const props = quoteProps();
    const fileRead = deferred<ArrayBuffer>();
    let tree = render(() => QuoteEmailModal(props));
    const reading = elements(tree).find((node) => node.type === 'input' && node.props.type === 'file').props.onChange({
      target: { files: [{ name: 'private.pdf', size: 8, arrayBuffer: () => fileRead.promise }], value: 'file' },
    });
    if (change === 'account') {
      h.os.currentUser = { ...h.os.currentUser, id: 'another-account' };
      h.auth.currentUser = { uid: 'another-account' };
      tree = render(() => QuoteEmailModal(props));
    } else unmount();
    const writes = h.stateWrites;
    fileRead.resolve(new TextEncoder().encode('%PDF-1.4').buffer);
    await reading;
    expect(h.stateWrites).toBe(writes);
    if (change === 'account') expect(textOf(render(() => QuoteEmailModal(props)))).not.toContain('private.pdf');
    expect(h.fetch).not.toHaveBeenCalled();
  });

  it('does not save a failed send as a draft after switching accounts', async () => {
    const pending = deferred<Response>();
    h.fetch.mockImplementation((path) => path === '/api/email/send' ? pending.promise : Promise.resolve(new Response(JSON.stringify({ configured: true, fromAddress: 'company@example.com' }))));
    const tree = render(() => EmailModule({}));
    const sending = elements(tree).find((node) => node.type === 'form' && node.props.onSubmit).props.onSubmit({ preventDefault() {} });
    await vi.waitFor(() => expect(h.fetch.mock.calls.some((call) => call[0] === '/api/email/send')).toBe(true));
    h.auth.currentUser = { uid: 'another-account' };
    pending.reject(new Error('Network failed after session changed'));
    await sending;
    expect(h.save).not.toHaveBeenCalled();
    expect(h.toast).not.toHaveBeenCalled();
  });

  it('does not save or notify when a successful send finishes after module unmount', async () => {
    const pending = deferred<Response>();
    h.fetch.mockImplementation((path) => path === '/api/email/send' ? pending.promise : Promise.resolve(new Response(JSON.stringify({ configured: true, fromAddress: 'company@example.com' }))));
    const tree = render(() => EmailModule({}));
    const sending = elements(tree).find((node) => node.type === 'form' && node.props.onSubmit).props.onSubmit({ preventDefault() {} });
    await vi.waitFor(() => expect(h.fetch.mock.calls.some((call) => call[0] === '/api/email/send')).toBe(true));
    unmount();
    pending.resolve(new Response(JSON.stringify({ ok: true, messageId: 'late', accepted: ['customer@example.com'], rejected: [] })));
    await sending;
    expect(h.save).not.toHaveBeenCalled();
    expect(h.toast).not.toHaveBeenCalled();
  });

  it.each([
    { role: 'sales_manager', status: 'SUSPENDED' },
    { role: 'sales_executive', status: 'ACTIVE' },
  ])('rechecks a saved invitation manager before SMTP: $role / $status', async (manager) => {
    h.invites.push({ inviteId: 'pending-invite', inviteCode: 'SR-ABCDEFGHIJ', email: 'new-staff@example.com', displayName: 'New staff', role: 'sales_executive', managerId: 'manager', departmentId: 'sales', status: 'PENDING', expiresAt: new Date(Date.now() + 86400000).toISOString() });
    h.managerLookup.mockResolvedValue({ uid: 'manager', ...manager });
    render(() => CloudRbacPanel({}));
    await flush();
    const tree = render(() => CloudRbacPanel({}));
    const send = elements(tree).find((node) => node.type === 'button' && /Gửi email/.test(textOf(node)));
    expect(send).toBeDefined();
    await send.props.onClick();
    await flush();
    expect(h.managerLookup).toHaveBeenCalledWith('manager');
    expect(h.fetch).not.toHaveBeenCalled();
    expect(h.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Chưa gửi: quản lý được gán không còn hợp lệ.', tone: 'warning' }));
  });

  it.each(['send', 'check'] as const)('drops a late invitation %s body after switching auth accounts', async (action) => {
    const invite = { inviteId: 'late-invite', inviteCode: 'SR-ABCDEFGHIJ', email: 'private-invite@example.com', role: 'sales_executive', departmentId: 'sales', status: 'PENDING', expiresAt: new Date(Date.now() + 86400000).toISOString() };
    h.invites.push(invite);
    if (action === 'check') {
      const key = inviteDeliveryStorageKey(h.auth.currentUser.uid, invite.inviteId, invite.inviteCode);
      saveInviteDeliveryAttempt(key, { ...beginInviteDeliveryAttempt(key), state: 'UNKNOWN' });
    }
    const body = deferred<unknown>();
    const bodyStarted = vi.fn(() => body.promise);
    h.fetch.mockResolvedValue({ ok: true, status: 200, json: bodyStarted });
    render(() => CloudRbacPanel({}));
    await flush();
    const tree = render(() => CloudRbacPanel({}));
    const button = elements(tree).find((node) => node.type === 'button' && /Gửi email|Kiểm tra lần gửi/.test(textOf(node)));
    expect(button).toBeDefined();
    button.props.onClick();
    await vi.waitFor(() => expect(bodyStarted).toHaveBeenCalledOnce());
    const stateWrites = h.stateWrites;
    const storageWrites = h.storageWrites.mock.calls.length;
    h.auth.currentUser = { uid: 'next-admin' };
    body.resolve({ ok: true, deliveryState: 'SENT' });
    await flush();
    expect(h.toast).not.toHaveBeenCalled();
    expect(h.stateWrites).toBe(stateWrites);
    expect(h.storageWrites).toHaveBeenCalledTimes(storageWrites);
  });
});

function pdfProps() {
  const props = quoteProps();
  return { open: props.open, quote: props.quote, company: props.company, lang: props.lang,
    onClose: vi.fn(), onNotify: vi.fn(), onOpenEmail: vi.fn() };
}
async function renderPdf(props: ReturnType<typeof pdfProps>) {
  render(() => QuotePdfTemplateModal(props));
  await flush(); // Finish the local template analysis; no image or network is loaded in this harness.
  const tree = render(() => QuotePdfTemplateModal(props));
  const sheet = elements(tree).find((node) => node.props.ref && node.props.style?.transform?.startsWith('scale('));
  sheet.props.ref.current = { cloneNode: () => ({ snapshot: 'selected-template-sheet' }) };
  return tree;
}
const attachButton = (tree: unknown) => elements(tree).find((node) => node.type === 'button' && textOf(node) === 'Đính kèm vào email');

describe('PDF generation to email handoff', () => {
  it('captures the selected paper and layout, hands off its PDF/language, and never downloads or sends automatically', async () => {
    const props = pdfProps();
    const bytes = new TextEncoder().encode('%PDF-1.4\n%%EOF');
    const pdf = { output: vi.fn(() => bytes.buffer), save: vi.fn() };
    h.capturePdf.mockResolvedValue(pdf);
    let tree = await renderPdf(props);
    elements(tree).find((node) => node.type === 'select' && node.props.value === 'A4').props.onChange({ target: { value: 'LETTER' } });
    elements(tree).find((node) => node.type === 'select' && node.props.value === 'bilingual').props.onChange({ target: { value: 'en' } });
    elements(tree).find((node) => node.type === 'select' && node.props.value === 'sunrise-classic').props.onChange({ target: { value: 'modern' } });
    tree = render(() => QuotePdfTemplateModal(props));
    attachButton(tree).props.onClick();
    await flush();
    expect(h.capturePdf).toHaveBeenCalledWith({ snapshot: 'selected-template-sheet' }, expect.objectContaining({ paper: 'LETTER', widthMm: 215.9, heightMm: 279.4 }));
    expect(pdf.output).toHaveBeenCalledWith('arraybuffer');
    expect(props.onOpenEmail).toHaveBeenCalledWith(expect.objectContaining({
      quoteId: props.quote.id, actorId: h.os.currentUser.id, contentBase64: btoa('%PDF-1.4\n%%EOF'),
      source: 'generated', language: 'en', contentType: 'application/pdf',
    }));
    expect(props.onClose).toHaveBeenCalledOnce();
    expect(pdf.save).not.toHaveBeenCalled();
    expect(h.fetch).not.toHaveBeenCalled();
  });

  it.each(['quote', 'content', 'company', 'layout', 'account', 'auth-session', 'close', 'unmount', 'quote-away-and-back'] as const)(
    'discards a capture that finishes after a %s change', async (change) => {
      h.os.cloudAuthActive = true;
      const props = pdfProps();
      const pending = deferred<unknown>();
      h.capturePdf.mockReturnValue(pending.promise);
      let tree = await renderPdf(props);
      attachButton(tree).props.onClick();
      expect(h.capturePdf).toHaveBeenCalledOnce();
      if (change === 'quote') props.quote = { ...props.quote, id: 'quote-b' };
      if (change === 'content') props.quote = { ...props.quote, notes: 'Changed without bumping version' };
      if (change === 'company') props.company = { ...props.company, companyName: 'New legal sender' };
      if (change === 'layout') elements(tree).find((node) => node.type === 'select' && node.props.value === 'bilingual').props.onChange({ target: { value: 'en' } });
      if (change === 'account') h.os.currentUser = { ...h.os.currentUser, id: 'another-account' };
      if (change === 'auth-session') h.auth.currentUser = { uid: h.os.currentUser.id };
      if (change === 'close') props.open = false;
      if (change === 'quote-away-and-back') {
        const original = props.quote;
        props.quote = { ...original, id: 'quote-b' };
        render(() => QuotePdfTemplateModal(props));
        props.quote = original;
      }
      if (change === 'unmount') unmount();
      else tree = render(() => QuotePdfTemplateModal(props));
      const pdf = { output: vi.fn(), save: vi.fn() };
      pending.resolve(pdf);
      await flush();
      expect(props.onOpenEmail).not.toHaveBeenCalled();
      expect(props.onClose).not.toHaveBeenCalled();
      expect(props.onNotify).not.toHaveBeenCalled();
      expect(pdf.output).not.toHaveBeenCalled();
      expect(pdf.save).not.toHaveBeenCalled();
      expect(h.fetch).not.toHaveBeenCalled();
    },
  );
});

describe('Classic PDF rendered discount totals', () => {
  it.each([
    { split: true, discountType: 'PERCENT' as const, value: 2, discount: '13.00', net: '637.00' },
    { split: false, discountType: 'PERCENT' as const, value: 2, discount: '13.00', net: '637.00' },
    { split: true, discountType: 'FIXED_USD' as const, value: 25, discount: '25.00', net: '625.00' },
    { split: false, discountType: 'FIXED_USD' as const, value: 25, discount: '25.00', net: '625.00' },
  ])('renders canonical USD gross/discount/net for $discountType with mixed currencies (split=$split)', async ({ split, discountType, value, discount, net }) => {
    const props = pdfProps();
    props.company = { ...props.company, usdToCurrency: { ...props.company.usdToCurrency, VND: 25000, EUR: 0.8 } };
    const line = (id: string, currency: QuotationChargeLine['currency'], unitSell: number, category: 'FREIGHT' | 'LOCAL', quantity = 1): QuotationChargeLine => ({
      id, code: id, description: id, basis: 'FLAT', currency, unitSell, category, quantity, unitBuy: 987654321,
    });
    const option = { ...props.quote.options[0], lines: [
      line('freight-usd', 'USD', 300, 'FREIGHT'), line('freight-eur', 'EUR', 80, 'FREIGHT', 2),
      line('local-vnd', 'VND', 2500000, 'LOCAL'), line('local-usd', 'USD', 50, 'LOCAL'),
    ] };
    props.quote = { ...props.quote, discountType, discountValue: value, options: [option], selectedOptionId: option.id };
    let tree = await renderPdf(props);
    if (!split) {
      const control = elements(tree).find((node) => node.type === 'label' && textOf(node).includes('Tách riêng bảng Local Charges'));
      elements(control).find((node) => node.type === 'input').props.onChange({ target: { checked: false } });
      tree = render(() => QuotePdfTemplateModal(props));
    }
    for (const [attribute, amount] of [['data-pdf-subtotal-usd', '650.00'], ['data-pdf-discount-usd', discount], ['data-pdf-net-total-usd', net]]) {
      const nodes = elements(tree).filter((node) => node.props[attribute] !== undefined);
      expect(nodes).toHaveLength(1);
      expect(nodes[0].props[attribute]).toBe(amount);
      expect(textOf(nodes[0])).toContain(`USD ${Number(amount).toLocaleString('en-US')}`);
    }
    const route = elements(tree).find((node) => node.props['data-pdf-route-price-usd'] !== undefined);
    expect(route.props['data-pdf-route-price-usd']).toBe(split ? '500.00' : net);
    expect(route.props['data-pdf-route-price-kind']).toBe(split ? 'FREIGHT_BEFORE_DISCOUNT' : 'NET_TOTAL');
    expect(textOf(tree)).toContain('ORIGINAL CURRENCY SUBTOTALS (BEFORE DISCOUNT)');
    expect(textOf(tree)).not.toContain('987654321');
  });
});
