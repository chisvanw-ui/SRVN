import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ auth: { currentUser: null as any }, transport: vi.fn() }));
vi.mock('../firebase', () => ({ auth: mocks.auth }));
vi.mock('../apiClient', () => ({ authenticatedFetch: mocks.transport }));
import { captureCrmSession, CrmApiError, crmClient, type CreateCustomerInput } from '../crmClient';
import type { CustomerTransferRequestView } from '../../domain/customerTransfers';

const customer = { companyName: 'Isolated CRM fixture', taxCode: '0001234567', country: 'VN', ownerId: 'sales-a' } as CreateCustomerInput;
const confirmedCustomer = { ...customer, id: 'c1', code: 'CUS-TEST' };
const confirmedResult = { customer: confirmedCustomer, storage: { schemaVersion: 2, kind: 'customer', entityId: 'c1',
  ownerId: 'sales-a', deleted: false, revision: 1, updatedBy: 'fixture', payload: confirmedCustomer } };
const requestFixture: CustomerTransferRequestView = { id: 'request-fixture', type: 'TRANSFER', requesterId: 'sales-a',
  participantIds: ['sales-a', 'sales-b'], consentIds: ['sales-a'], status: 'WAITING_CONSENT', revision: 7,
  reason: 'Isolated fixture request', createdAt: '2026-12-29T10:00:00.000Z', updatedAt: '2026-12-29T10:00:00.000Z', allowedActions: ['ACCEPT'],
  legs: [{ customerId: 'c1', customerCode: 'CUS-TEST', companyName: 'Fixture', taxCode: '0001234567', country: 'VN',
    fromOwnerId: 'sales-a', fromOwnerName: 'Sale A', toOwnerId: 'sales-b', toOwnerName: 'Sale B', expectedRevision: 1 }] };
let storage: Map<string, string>;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
beforeEach(() => {
  vi.clearAllMocks();
  storage = new Map();
  vi.stubGlobal('sessionStorage', { getItem: (key: string) => storage.get(key) || null,
    setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key) });
  mocks.auth.currentUser = { uid: `fixture-${crypto.randomUUID()}`, getIdToken: vi.fn() };
  mocks.transport.mockImplementation(async () => json(confirmedResult));
});
afterEach(() => vi.unstubAllGlobals());

describe('CRM commands and session boundaries', () => {
  it('retains the same operation after lost response, stores no customer data, and clears only a confirmed attempt', async () => {
    mocks.transport.mockRejectedValueOnce(new TypeError('response lost'));
    await expect(crmClient.createCustomer(customer)).rejects.toThrow('response lost');
    const first = JSON.parse(mocks.transport.mock.calls[0][1].body);
    expect([...storage.values()].join('')).not.toContain(customer.companyName);
    expect([...storage.keys()].join('')).not.toContain(customer.taxCode);
    expect(storage.size).toBe(1);
    await crmClient.createCustomer(customer);
    const retry = JSON.parse(mocks.transport.mock.calls[1][1].body);
    expect(retry.idempotencyKey).toBe(first.idempotencyKey);
    expect(storage.size).toBe(0);
  });
  it('coalesces simultaneous double-submit into one server command', async () => {
    let resolve!: (value: Response) => void;
    mocks.transport.mockImplementationOnce(() => new Promise<Response>((done) => { resolve = done; }));
    const a = crmClient.createCustomer(customer);
    const b = crmClient.createCustomer(customer);
    await vi.waitFor(() => expect(mocks.transport).toHaveBeenCalledOnce());
    resolve(json(confirmedResult));
    expect(await a).toEqual(await b);
    expect(mocks.transport).toHaveBeenCalledOnce();
  });
  it.each(['identity', 'reassign'] as const)('replays the original %s revision after a committed snapshot overtakes a lost response', async (operation) => {
    const send = (expectedRevision: number) => operation === 'identity'
      ? crmClient.updateIdentity('c1', { taxCode: '0001234567', country: 'VN', expectedRevision })
      : crmClient.reassign('c1', { newOwnerId: 'sales-b', reason: 'Customer handover', expectedRevision });
    mocks.transport.mockRejectedValueOnce(new TypeError('response lost after commit'));
    await expect(send(5)).rejects.toThrow('response lost after commit');
    const first = JSON.parse(mocks.transport.mock.calls[0][1].body);
    const retained = [...storage.values()].join('');
    expect(retained).not.toContain('0001234567'); expect(retained).not.toContain('sales-b');
    expect(retained).not.toContain('Customer handover');
    // Firestore has delivered revision 6 while the form still has an uncertain command.
    await send(6);
    expect(JSON.parse(mocks.transport.mock.calls[1][1].body)).toEqual(first);
    expect(storage.size).toBe(0);
    // A later confirmed intent must use its current revision and a fresh operation ID.
    await send(7);
    const next = JSON.parse(mocks.transport.mock.calls[2][1].body);
    expect(next.expectedRevision).toBe(7); expect(next.idempotencyKey).not.toBe(first.idempotencyKey);
  });
  it('coalesces the same identity intent even when a concurrent render has a newer cloud revision', async () => {
    let resolve!: (value: Response) => void;
    mocks.transport.mockImplementationOnce(() => new Promise<Response>((done) => { resolve = done; }));
    const first = crmClient.updateIdentity('c1', { taxCode: '0001234567', country: 'VN', expectedRevision: 5 });
    await vi.waitFor(() => expect(mocks.transport).toHaveBeenCalledOnce());
    const second = crmClient.updateIdentity('c1', { taxCode: '0001234567', country: 'VN', expectedRevision: 6 });
    resolve(json(confirmedResult));
    expect(await first).toEqual(await second);
    expect(mocks.transport).toHaveBeenCalledOnce();
  });
  it('keeps the pinned revision across a client reload without persisting customer fields', async () => {
    mocks.transport.mockRejectedValueOnce(new TypeError('offline'));
    const input = { newOwnerId: 'sales-b', reason: 'Customer handover', expectedRevision: 5 };
    await expect(crmClient.reassign('c1', input)).rejects.toThrow('offline');
    const first = JSON.parse(mocks.transport.mock.calls[0][1].body);
    vi.resetModules();
    const reloaded = (await import('../crmClient')).crmClient;
    await reloaded.reassign('c1', { ...input, expectedRevision: 6 });
    expect(JSON.parse(mocks.transport.mock.calls[1][1].body)).toEqual(first);
  });
  it('allows a fresh revision only after a definitive customer revision rejection', async () => {
    mocks.transport.mockResolvedValueOnce(json({ code: 'CUSTOMER_REVISION_CONFLICT', error: 'Changed before commit' }, 409));
    const input = { taxCode: '0001234567', country: 'VN', expectedRevision: 5 };
    await expect(crmClient.updateIdentity('c1', input)).rejects.toMatchObject({ code: 'CUSTOMER_REVISION_CONFLICT' });
    const first = JSON.parse(mocks.transport.mock.calls[0][1].body);
    expect(storage.size).toBe(0);
    await crmClient.updateIdentity('c1', { ...input, expectedRevision: 6 });
    const next = JSON.parse(mocks.transport.mock.calls[1][1].body);
    expect(next.expectedRevision).toBe(6); expect(next.idempotencyKey).not.toBe(first.idempotencyKey);
  });
  it('does not discard an uncertain receipt when its customer temporarily leaves the actor scope', async () => {
    const input = { newOwnerId: 'sales-b', reason: 'Customer handover', expectedRevision: 5 };
    mocks.transport.mockRejectedValueOnce(new TypeError('response lost'))
      .mockResolvedValueOnce(json({ code: 'CUSTOMER_SCOPE_FORBIDDEN', error: 'Scope changed' }, 403));
    await expect(crmClient.reassign('c1', input)).rejects.toThrow('response lost');
    await expect(crmClient.reassign('c1', { ...input, expectedRevision: 6 })).rejects.toMatchObject({ code: 'CUSTOMER_SCOPE_FORBIDDEN' });
    await crmClient.reassign('c1', { ...input, expectedRevision: 7 });
    const bodies = mocks.transport.mock.calls.map((call) => JSON.parse(call[1].body));
    expect(bodies[1]).toEqual(bodies[0]); expect(bodies[2]).toEqual(bodies[0]);
  });
  it('keeps changed owner/reason or another customer as separate business intents', async () => {
    mocks.transport.mockRejectedValue(new TypeError('offline'));
    const input = { newOwnerId: 'sales-b', reason: 'Customer handover', expectedRevision: 5 };
    await expect(crmClient.reassign('c1', input)).rejects.toThrow();
    await expect(crmClient.reassign('c1', { ...input, newOwnerId: 'sales-c', expectedRevision: 6 })).rejects.toThrow();
    await expect(crmClient.reassign('c2', { ...input, expectedRevision: 6 })).rejects.toThrow();
    await expect(crmClient.reassign('c1', { ...input, reason: 'Different handover', expectedRevision: 6 })).rejects.toThrow();
    await expect(crmClient.reassign('c1', { ...input, expectedRevision: 7 })).rejects.toThrow();
    const bodies = mocks.transport.mock.calls.map((call) => JSON.parse(call[1].body));
    expect(new Set(bodies.slice(0, 4).map((body) => body.idempotencyKey)).size).toBe(4);
    expect(bodies[4]).toEqual(bodies[0]);
  });
  it('does not forget an uncertain A after submitting another payload B', async () => {
    mocks.transport.mockRejectedValue(new TypeError('offline'));
    await expect(crmClient.createCustomer(customer)).rejects.toThrow();
    await expect(crmClient.createCustomer({ ...customer, companyName: 'Second isolated fixture' })).rejects.toThrow();
    await expect(crmClient.createCustomer(customer)).rejects.toThrow();
    const keys = mocks.transport.mock.calls.map((call) => JSON.parse(call[1].body).idempotencyKey);
    expect(keys[0]).toBe(keys[2]); expect(keys[0]).not.toBe(keys[1]);
  });
  it('uses the same attempt for semantically identical fields in a different property order', async () => {
    mocks.transport.mockRejectedValueOnce(new TypeError('lost confirmation'));
    await expect(crmClient.createCustomer(customer)).rejects.toThrow();
    await crmClient.createCustomer(Object.fromEntries(Object.entries(customer).reverse()) as CreateCustomerInput);
    expect(JSON.parse(mocks.transport.mock.calls[0][1].body).idempotencyKey)
      .toBe(JSON.parse(mocks.transport.mock.calls[1][1].body).idempotencyKey);
  });
  it('retains an attempt when a successful HTTP response lacks its actual confirmation', async () => {
    mocks.transport.mockResolvedValueOnce(json({ customer: confirmedCustomer }));
    await expect(crmClient.createCustomer(customer)).rejects.toMatchObject({ code: 'SERVICE_UNAVAILABLE' });
    expect(storage.size).toBe(1);
    await crmClient.createCustomer(customer);
    expect(JSON.parse(mocks.transport.mock.calls[0][1].body).idempotencyKey)
      .toBe(JSON.parse(mocks.transport.mock.calls[1][1].body).idempotencyKey);
    expect(storage.size).toBe(0);
  });
  it('rejects a confirmation whose workspace payload belongs to a different customer', async () => {
    mocks.transport.mockResolvedValueOnce(json({ ...confirmedResult, storage: { ...confirmedResult.storage, entityId: 'different' } }));
    await expect(crmClient.createCustomer(customer)).rejects.toMatchObject({ code: 'SERVICE_UNAVAILABLE' });
    expect(storage.size).toBe(1);
  });
  it('rejects same-UID reauthentication and does not expose old response payloads', async () => {
    const captured = captureCrmSession();
    mocks.transport.mockImplementationOnce(async () => {
      mocks.auth.currentUser = { ...mocks.auth.currentUser };
      return json({ status: 'DUPLICATE', matches: [{ ownerId: 'private-old-session' }] });
    });
    await expect(crmClient.lookupTax({ taxCode: '0001234567', country: 'VN' })).rejects.toMatchObject({ code: 'AUTH_SESSION_CHANGED' });
    expect(() => captured.assertCurrent()).toThrow(CrmApiError);
    expect(mocks.transport.mock.calls[0][2]).toBe(captured.user);
  });
  it('rejects a response if the identity changes during JSON decoding', async () => {
    const response = { ok: true, status: 200, json: async () => {
      mocks.auth.currentUser = null;
      return { customer: { id: 'private-old-session' } };
    } } as Response;
    mocks.transport.mockResolvedValueOnce(response);
    await expect(crmClient.createCustomer(customer)).rejects.toMatchObject({ code: 'AUTH_SESSION_CHANGED' });
    expect(storage.size).toBe(1);
  });
  it('preserves typed duplicate details for the collision request popup', async () => {
    const collision = { customerId: 'c-other', taxCode: '0001234567', country: 'VN', ownerId: 'sales-b', ownerName: 'Sale B', revision: 3, canOpen: false, canRequest: true };
    mocks.transport.mockResolvedValueOnce(json({ code: 'DUPLICATE_TAX_CODE', error: 'Duplicate', collision }, 409));
    await expect(crmClient.createCustomer(customer)).rejects.toMatchObject({ code: 'DUPLICATE_TAX_CODE', status: 409, details: { collision } });
  });
  it('routes consent, approval and cancellation with the reviewed request revision', async () => {
    const request = { ...requestFixture, id: 'request/fixture' };
    mocks.transport.mockImplementation(async () => json({ request }));
    await crmClient.action(request, 'ACCEPT', 'Consent');
    expect(mocks.transport.mock.calls[0][0]).toBe('/api/crm/requests/request%2Ffixture/respond');
    expect(JSON.parse(mocks.transport.mock.calls[0][1].body)).toMatchObject({ decision: 'ACCEPT', expectedRevision: 7, reason: 'Consent' });
    await crmClient.action({ ...request, status: 'PENDING_APPROVAL' }, 'REJECT', 'Needs review');
    expect(mocks.transport.mock.calls[1][0]).toBe('/api/crm/requests/request%2Ffixture/approve');
    await crmClient.action(request, 'CANCEL');
    expect(mocks.transport.mock.calls[2][0]).toBe('/api/crm/requests/request%2Ffixture/respond');
  });
  it('passes exact tax knowledge and both revisions for foreign-customer swaps', async () => {
    const input = { type: 'SWAP' as const, customerId: 'other', targetOwnerId: 'me', swapCustomerId: 'mine',
      expectedRevision: 4, swapExpectedRevision: 8, reason: 'Territory change', lookupTaxCode: '0001234567', lookupCountry: 'VN' };
    mocks.transport.mockResolvedValueOnce(json({ request: requestFixture }));
    await crmClient.createRequest(input);
    expect(JSON.parse(mocks.transport.mock.calls[0][1].body)).toMatchObject(input);
  });
  it('keeps notification polling scoped to pending requests and forwards the page cursor', async () => {
    mocks.transport.mockResolvedValueOnce(json({ requests: [requestFixture], nextCursor: null }));
    await crmClient.listRequests('cursor-value', undefined, true);
    expect(mocks.transport.mock.calls[0][0]).toBe('/api/crm/requests?cursor=cursor-value&pendingOnly=true');
  });
  it('fails before networking when signed out', () => {
    mocks.auth.currentUser = null;
    expect(() => crmClient.listRequests()).toThrow(CrmApiError);
    expect(mocks.transport).not.toHaveBeenCalled();
  });
});
