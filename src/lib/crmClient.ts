import type { User as FirebaseUser } from 'firebase/auth';
import type { Customer, Language } from '../domain/types';
import type { WorkspaceStoredRecord } from '../domain/workspaceAccess';
import type {
  CustomerTaxLookupResult, CustomerTaxMatch, CustomerTransferAction,
  CustomerTransferRequestView, CustomerTransferType,
} from '../domain/customerTransfers';
import { authenticatedFetch } from './apiClient';
import { auth } from './firebase';

export type CreateCustomerInput = Omit<Customer, 'id' | 'code' | 'createdAt' | 'activities' | 'contracts'>;
export interface CustomerCommandResult { customer: Customer; storage: WorkspaceStoredRecord }
export interface CustomerTaxInput { taxCode: string; country: string; excludeCustomerId?: string }
export interface CreateCustomerRequestInput {
  type: CustomerTransferType;
  customerId: string;
  targetOwnerId: string;
  swapCustomerId?: string;
  expectedRevision: number;
  swapExpectedRevision?: number;
  reason: string;
  lookupTaxCode?: string;
  lookupCountry?: string;
  swapLookupTaxCode?: string;
  swapLookupCountry?: string;
}
export interface CustomerRequestPage { requests: CustomerTransferRequestView[]; nextCursor: string | null }

function object(value: unknown): value is Record<string, any> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}
function nonempty(value: unknown): value is string { return typeof value === 'string' && value.length > 0; }
function strings(value: unknown): value is string[] { return Array.isArray(value) && value.every(nonempty); }
function validTaxMatch(value: unknown): boolean {
  return object(value) && ['customerId', 'ownerId', 'ownerName'].every((field) => nonempty(value[field]))
    && typeof value.taxCode === 'string' && typeof value.country === 'string'
    && Number.isInteger(value.revision) && value.revision > 0
    && typeof value.canOpen === 'boolean' && typeof value.canRequest === 'boolean';
}
function validRequest(value: unknown): boolean {
  return object(value) && nonempty(value.id) && ['TRANSFER', 'SWAP'].includes(value.type)
    && nonempty(value.requesterId) && strings(value.participantIds) && new Set(value.participantIds).size === 2
    && strings(value.consentIds) && value.consentIds.every((uid: string) => value.participantIds.includes(uid))
    && ['WAITING_CONSENT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'CANCELLED', 'STALE'].includes(value.status)
    && Number.isInteger(value.revision) && value.revision > 0
    && typeof value.reason === 'string' && nonempty(value.createdAt) && nonempty(value.updatedAt)
    && Array.isArray(value.allowedActions) && value.allowedActions.every((action: unknown) => ['ACCEPT', 'REJECT', 'CANCEL', 'APPROVE'].includes(String(action)))
    && Array.isArray(value.legs) && value.legs.length === (value.type === 'SWAP' ? 2 : 1)
    && value.legs.every((leg: unknown) => object(leg) && ['customerId', 'fromOwnerId', 'toOwnerId', 'fromOwnerName', 'toOwnerName'].every((field) => nonempty(leg[field]))
      && ['customerCode', 'companyName', 'taxCode', 'country'].every((field) => typeof leg[field] === 'string')
      && Number.isInteger(leg.expectedRevision) && leg.expectedRevision > 0);
}
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (object(value)) return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, canonical(item)]));
  return value;
}
function validCustomerResult(value: Record<string, unknown>): boolean {
  const customer = value.customer; const storage = value.storage;
  return object(customer) && ['id', 'code', 'companyName', 'ownerId'].every((field) => nonempty(customer[field]))
    && object(storage) && storage.schemaVersion === 2 && storage.kind === 'customer'
    && storage.entityId === customer.id && storage.ownerId === customer.ownerId && storage.deleted === false
    && Number.isInteger(storage.revision) && storage.revision > 0 && nonempty(storage.updatedBy)
    && object(storage.payload) && JSON.stringify(canonical(storage.payload)) === JSON.stringify(canonical(customer));
}
function validRequestResult(value: Record<string, unknown>): boolean {
  return validRequest(value.request) && (value.changedCustomerIds === undefined || strings(value.changedCustomerIds));
}

export class CrmApiError extends Error {
  constructor(readonly code: string, message: string, readonly status = 0,
    readonly details: Record<string, unknown> = {}) {
    super(message);
    this.name = 'CrmApiError';
  }
}

export function crmErrorMessage(error: unknown, lang: Language = 'vi'): string {
  const code = error instanceof CrmApiError ? error.code : '';
  const messages: Record<string, [string, string]> = {
    AUTH_SESSION_CHANGED: ['Phiên đăng nhập đã thay đổi. Hãy mở lại yêu cầu.', 'Your session changed. Reopen the request.'],
    AUTH_REQUIRED: ['Vui lòng đăng nhập tài khoản công ty.', 'Sign in with your company account.'],
    CUSTOMER_IDENTITY_MIGRATION_REQUIRED: ['Danh mục mã số thuế chưa được đối soát. Quản trị viên cần hoàn tất bước chuyển đổi dữ liệu trước khi dùng chức năng này.', 'The tax identity registry needs a reviewed data migration before this feature can be used.'],
    WORKSPACE_MIGRATION_REQUIRED: ['Dữ liệu đám mây chưa hoàn tất chuyển đổi. Vui lòng liên hệ quản trị viên.', 'The cloud workspace migration is incomplete. Contact your administrator.'],
    DUPLICATE_TAX_CODE: ['Mã số thuế đã có khách hàng phụ trách. Hãy kiểm tra kết quả trùng và gửi yêu cầu chuyển hoặc hoán đổi.', 'This tax code already has a customer owner. Review the match and request a transfer or swap.'],
    LOCAL_CHANGES_PENDING: ['Khách hàng còn thay đổi chưa đồng bộ. Hãy chờ lưu xong rồi thử lại.', 'This customer has unsaved changes. Wait for synchronization and try again.'],
    CLOUD_NOT_READY: ['Đang chờ dữ liệu có phân quyền từ máy chủ. Vui lòng thử lại khi đồng bộ xong.', 'Waiting for the authorized server snapshot. Try again after synchronization.'],
    INVALID_COUNTRY: ['Chọn mã quốc gia gồm hai chữ cái, ví dụ VN hoặc SG.', 'Use a two-letter country code, such as VN or SG.'],
    INVALID_TAX_CODE: ['Mã số thuế cần có 4–32 chữ hoặc số sau khi bỏ ký tự định dạng.', 'A tax code must contain 4–32 letters or digits after formatting is removed.'],
    FORBIDDEN: ['Bạn không có quyền thực hiện thao tác này trong phạm vi hiện tại.', 'This action is outside your current access scope.'],
    SERVICE_UNAVAILABLE: ['Dịch vụ CRM tạm chưa sẵn sàng. Hãy thử lại; mã yêu cầu được giữ để tránh thực hiện hai lần.', 'CRM is temporarily unavailable. Retry with the retained operation ID.'],
    REVISION_CONFLICT: ['Dữ liệu đã thay đổi. Tải lại khách hàng hoặc yêu cầu trước khi tiếp tục.', 'The record changed. Refresh the customer or request before continuing.'],
    REQUEST_STALE: ['Khách hàng hoặc phân quyền đã thay đổi. Hãy tạo yêu cầu mới sau khi kiểm tra lại.', 'Customer ownership or access changed. Review the data and create a new request.'],
  };
  if (messages[code]) return messages[code][lang === 'vi' ? 0 : 1];
  if (error instanceof Error && error.name === 'AbortError') return lang === 'vi' ? 'Đã dừng yêu cầu.' : 'Request cancelled.';
  if (error instanceof Error && error.message) return error.message;
  return lang === 'vi' ? 'Không thể hoàn tất yêu cầu CRM.' : 'Unable to complete the CRM request.';
}

export interface CrmSession {
  user: FirebaseUser;
  uid: string;
  assertCurrent: () => void;
}

/** Object identity also detects A → sign out → A while an old response is in flight. */
export function captureCrmSession(expectedUid?: string): CrmSession {
  const user = auth.currentUser;
  if (!user || (expectedUid && user.uid !== expectedUid)) throw new CrmApiError('AUTH_REQUIRED', 'Vui lòng đăng nhập lại / Please sign in again.');
  return {
    user, uid: user.uid,
    assertCurrent() {
      if (auth.currentUser !== user) throw new CrmApiError('AUTH_SESSION_CHANGED', 'Phiên đăng nhập đã thay đổi / Your session changed.');
    },
  };
}

async function request<T>(path: string, init: RequestInit, session: CrmSession, validate: (body: Record<string, unknown>) => boolean): Promise<T> {
  session.assertCurrent();
  const timeout = AbortSignal.timeout(30_000);
  const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
  const response = await authenticatedFetch(path, { ...init, signal }, session.user);
  session.assertCurrent();
  let body: Record<string, unknown>;
  try { body = await response.json(); }
  catch { throw new CrmApiError('SERVICE_UNAVAILABLE', 'CRM returned an incomplete response.', response.status); }
  session.assertCurrent();
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new CrmApiError('SERVICE_UNAVAILABLE', 'CRM returned an invalid response.', response.status);
  if (!response.ok) throw new CrmApiError(typeof body.code === 'string' ? body.code : 'SERVICE_UNAVAILABLE',
    typeof body.error === 'string' ? body.error : 'CRM request failed.', response.status, body);
  if (!validate(body)) throw new CrmApiError('SERVICE_UNAVAILABLE', 'CRM returned an incomplete confirmation. Retry with the retained operation ID.', response.status);
  return body as T;
}

interface CommandAttempt { fingerprint: string; key: string; expectedRevision?: number }
const attempts = new Map<string, CommandAttempt>();
const pending = new Map<string, { user: FirebaseUser; promise: Promise<unknown> }>();

/** Persist only digests, operation IDs and revision numbers, never customer/contact data. */
function command<T>(path: string, method: 'POST' | 'PATCH', payload: object, session: CrmSession,
  validate: (body: Record<string, unknown>) => boolean, retainRevision = false): Promise<T> {
  // A cloud snapshot can advance while the HTTP confirmation is lost. Retrying the same
  // business intent must replay its first revision, not create a new command at that snapshot.
  const { expectedRevision, ...intent } = payload as Record<string, unknown>;
  const digestPayload = retainRevision ? intent : payload;
  const encodedIntent = JSON.stringify(canonical({ path, method, payload: digestPayload }));
  // Reserve synchronously before hashing, so a second call cannot miss an in-flight
  // command whose confirmation arrives while that second call is still hashing.
  // This key is memory-only and is removed when the in-flight promise settles.
  const pendingKey = `${session.uid}:${encodedIntent}`;
  const existing = pending.get(pendingKey);
  if (existing?.user === session.user) return existing.promise as Promise<T>;
  const promise = (async () => {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(encodedIntent));
    session.assertCurrent();
    const fingerprint = Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, '0')).join('');
    const storageKey = `sunrise_crm_command_v1:${session.uid}:${fingerprint}`;
    let attempt = attempts.get(storageKey);
    try {
      const raw = sessionStorage.getItem(storageKey);
      if (raw) {
        const stored = JSON.parse(raw) as CommandAttempt;
        if (stored.fingerprint === fingerprint && /^[a-f0-9-]{36}$/i.test(stored.key)
          && (!retainRevision || Number.isInteger(stored.expectedRevision) && Number(stored.expectedRevision) > 0)) attempt = stored;
      }
    } catch { /* Storage is optional; retain the operation ID in memory. */ }
    attempt ??= { fingerprint, key: crypto.randomUUID(), ...(retainRevision ? { expectedRevision: Number(expectedRevision) } : {}) };
    attempts.set(storageKey, attempt);
    try { sessionStorage.setItem(storageKey, JSON.stringify(attempt)); } catch { /* Memory fallback. */ }
    const forgetAttempt = () => {
      session.assertCurrent();
      attempts.delete(storageKey);
      try { sessionStorage.removeItem(storageKey); } catch { /* Storage can be disabled. */ }
    };
    try {
      const result = await request<T>(path, {
        method, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, ...(retainRevision ? { expectedRevision: attempt.expectedRevision } : {}), idempotencyKey: attempt.key }),
      }, session, validate);
      forgetAttempt();
      return result;
    } catch (error) {
      // These responses occur only after receipt lookup and before any write for identity /
      // reassignment. A refreshed revision is a new attempt after a definitive rejection.
      // Keep permission/auth failures: a previous commit may exist outside the current scope.
      if (retainRevision && error instanceof CrmApiError &&
        (error.status === 409 && ['CUSTOMER_REVISION_CONFLICT', 'DUPLICATE_TAX_CODE'].includes(error.code)
          || error.status === 400 && error.code === 'OWNER_UNCHANGED')) forgetAttempt();
      throw error;
    }
  })().finally(() => {
    if (pending.get(pendingKey)?.promise === promise) pending.delete(pendingKey);
  });
  pending.set(pendingKey, { user: session.user, promise });
  return promise;
}

export const crmClient = {
  lookupTax(input: CustomerTaxInput, signal?: AbortSignal): Promise<CustomerTaxLookupResult> {
    return request('/api/crm/tax-check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input), signal }, captureCrmSession(),
      (body) => {
        const identity = body.identity;
        return ['AVAILABLE', 'DUPLICATE', 'UNIDENTIFIED'].includes(String(body.status)) && Array.isArray(body.matches) && body.matches.every(validTaxMatch)
          && (identity === null || object(identity) && ['key', 'normalizedTaxCode', 'countryCode'].every((field) => nonempty(identity[field])));
      });
  },
  getCustomerSummary(id: string, signal?: AbortSignal): Promise<CustomerTaxMatch> {
    return request(`/api/crm/customers/${encodeURIComponent(id)}/summary`, { signal }, captureCrmSession(), validTaxMatch);
  },
  listRequests(cursor?: string, signal?: AbortSignal, pendingOnly = false): Promise<CustomerRequestPage> {
    const parameters = new URLSearchParams();
    if (cursor) parameters.set('cursor', cursor);
    if (pendingOnly) parameters.set('pendingOnly', 'true');
    return request(`/api/crm/requests${parameters.size ? `?${parameters}` : ''}`, { signal }, captureCrmSession(),
      (body) => Array.isArray(body.requests) && body.requests.every(validRequest) && (body.nextCursor === null || nonempty(body.nextCursor)));
  },
  createCustomer(customer: CreateCustomerInput): Promise<CustomerCommandResult> {
    return command('/api/crm/customers', 'POST', { customer }, captureCrmSession(), validCustomerResult);
  },
  updateIdentity(id: string, input: { taxCode: string; country: string; expectedRevision: number }): Promise<CustomerCommandResult> {
    return command(`/api/crm/customers/${encodeURIComponent(id)}/identity`, 'PATCH', input, captureCrmSession(), validCustomerResult, true);
  },
  reassign(id: string, input: { newOwnerId: string; reason: string; expectedRevision: number }): Promise<CustomerCommandResult> {
    return command(`/api/crm/customers/${encodeURIComponent(id)}/reassign`, 'POST', input, captureCrmSession(), validCustomerResult, true);
  },
  createRequest(input: CreateCustomerRequestInput): Promise<{ request: CustomerTransferRequestView }> {
    return command('/api/crm/requests', 'POST', input, captureCrmSession(), validRequestResult);
  },
  action(view: CustomerTransferRequestView, action: CustomerTransferAction, reason?: string): Promise<{ request: CustomerTransferRequestView; changedCustomerIds?: string[] }> {
    const endpoint = action === 'APPROVE' || (action === 'REJECT' && view.status === 'PENDING_APPROVAL') ? 'approve' : 'respond';
    return command(`/api/crm/requests/${encodeURIComponent(view.id)}/${endpoint}`, 'POST', {
      decision: action, expectedRevision: view.revision, ...(reason ? { reason } : {}),
    }, captureCrmSession(), validRequestResult);
  },
};
