import type { User } from 'firebase/auth';
import { buildWorkspaceStoredRecord, workspaceDocId, type WorkspaceRecordKind, type WorkspaceStoredRecord } from '../../src/domain/workspaceAccess';
// The resolver only substitutes cloudStore imports originating in src/, so
// this pure validation export remains the production implementation.
export { validateCompanySettingsPatch } from '../../src/lib/cloudStore';

// Only the isolated private-files-store Vite server resolves Firebase imports
// here. The provider, serializer, diff collector and projection are unchanged.
export const actor = { uid: 'file-store-admin', name: 'File Store Admin', email: 'file-store@example.test',
  role: 'super_admin' as const, departmentId: 'dept-exec', title: 'Isolated file regression', photoUrl: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg"/>' };
const directoryUsers = [{ ...actor, displayName: actor.name, status: 'ACTIVE' }, {
  uid: 'file-store-staff', displayName: 'Cloud Directory Staff', email: 'file-staff@example.test',
  role: 'sales_executive', departmentId: 'dept-sales', title: 'Sales Staff', status: 'ACTIVE',
}, { uid: 'usr-se', displayName: 'Existing Cloud Account', email: 'cloud-account@example.test',
  role: 'sales_executive', departmentId: 'dept-sales', title: 'Existing directory record', status: 'ACTIVE' },
{ uid: 'file-store-manager', displayName: 'Cloud Sales Manager', email: 'file-manager@example.test',
  role: 'sales_manager', departmentId: 'dept-sales', title: 'Sales Manager', status: 'ACTIVE' }];
const directoryListeners = new Set<(users: unknown[]) => void>();
const authListeners = new Set<(user: User | null) => void>();
const newUser = () => ({ uid: actor.uid, getIdToken: async () => 'isolated-file-store-token' }) as unknown as User;
export const auth = { currentUser: newUser() as User | null, authStateReady: async () => undefined };
export function onAuthStateChanged(_auth: unknown, callback: (user: User | null) => void) {
  authListeners.add(callback); queueMicrotask(() => { if (authListeners.has(callback)) callback(auth.currentUser); });
  return () => { authListeners.delete(callback); };
}
export function replaceSession(signedIn: boolean) { auth.currentUser = signedIn ? newUser() : null; for (const callback of authListeners) callback(auth.currentUser); }
export const db = { isolated: true };
export const BOOTSTRAPPED_ADMIN_EMAIL = actor.email;
export const OperationType = { CREATE: 'create', UPDATE: 'update', DELETE: 'delete', LIST: 'list', GET: 'get', WRITE: 'write' };
export function handleFirestoreError(error: unknown) { throw error; }

type Reference = { path: string; constraints?: Constraint[] };
type Constraint = { field: string; operator: string; value: unknown };
type Stored = WorkspaceStoredRecord & Record<string, unknown>;
const rows = new Map<string, Stored>();
const listeners = new Set<{ reference: Reference; callback: (snapshot: unknown) => void }>();
const pending: Array<{ writes: Array<{ reference: Reference; data: Stored }>; resolve: () => void; reject: (error: Error) => void }> = [];
const batches: Array<Array<{ reference: Reference; data: Stored }>> = [];
let commitMode: 'auto' | 'hold' | 'ack-only' | 'snapshot-before-ack' | 'reject-once' = 'auto';
export const collection = (_db: unknown, path: string): Reference => ({ path });
export const doc = (_db: unknown, collectionName: string, id: string): Reference => ({ path: `${collectionName}/${id}` });
export const where = (field: string, operator: string, value: unknown): Constraint => ({ field, operator, value });
export const limit = (value: number): Constraint => ({ field: '$limit', operator: 'limit', value });
export const query = (reference: Reference, ...constraints: Constraint[]): Reference => ({ ...reference, constraints });
export const serverTimestamp = () => '2026-12-29T16:00:00.000Z';
const clone = <T,>(value: T): T => structuredClone(value);
function matches(data: Stored, constraints: Constraint[] = []) {
  return constraints.every(({ field, operator, value }) => {
    const actual = data[field];
    if (operator === '==') return actual === value;
    if (operator === 'in') return (value as unknown[]).includes(actual);
    if (operator === 'array-contains') return Array.isArray(actual) && actual.includes(value);
    if (operator === 'array-contains-any') return Array.isArray(actual) && actual.some((item) => (value as unknown[]).includes(item));
    if (operator === 'limit') return true;
    throw new Error(`Unexpected fixture query: ${field} ${operator}`);
  });
}
function snapshot(reference: Reference) {
  if (reference.path !== 'workspace_records') throw new Error(`Unexpected fixture collection: ${reference.path}`);
  const documents = [...rows].filter(([, data]) => matches(data, reference.constraints)).map(([id, data]) => ({ id, data: () => clone(data) }));
  return { metadata: { fromCache: false, hasPendingWrites: false }, forEach: (callback: (document: unknown) => void) => documents.forEach(callback) };
}
export function emit() { for (const listener of [...listeners]) if (listeners.has(listener)) listener.callback(snapshot(listener.reference)); }
export function onSnapshot(reference: Reference, _options: unknown, callback: (snapshot: unknown) => void) {
  const listener = { reference, callback }; listeners.add(listener);
  queueMicrotask(() => { if (listeners.has(listener)) callback(snapshot(reference)); });
  return () => { listeners.delete(listener); };
}
export async function getDoc(reference: Reference) {
  if (reference.path === 'settings/workspace_sync') return { exists: () => true, data: () => ({ schemaVersion: 2, migrationCompleted: true }) };
  const data = rows.get(reference.path.replace(/^workspace_records\//, ''));
  return { exists: () => !!data, data: () => data && clone(data) };
}
function apply(writes: Array<{ reference: Reference; data: Stored }>) {
  for (const write of writes) {
    if (!write.reference.path.startsWith('workspace_records/')) throw new Error(`Unexpected fixture write: ${write.reference.path}`);
    rows.set(write.reference.path.slice('workspace_records/'.length), clone(write.data));
  }
}
export function writeBatch() {
  const writes: Array<{ reference: Reference; data: Stored }> = [];
  return {
    set(reference: Reference, data: Stored) { writes.push({ reference, data: clone(data) }); },
    async commit() {
      batches.push(clone(writes));
      if (commitMode === 'reject-once') {
        commitMode = 'hold'; throw Object.assign(new Error('Intentional isolated transport refusal'), { code: 'permission-denied' });
      }
      if (commitMode === 'hold' || commitMode === 'snapshot-before-ack') {
        if (commitMode === 'snapshot-before-ack') { apply(writes); emit(); }
        await new Promise<void>((resolve, reject) => pending.push({ writes, resolve, reject })); return;
      }
      apply(writes); if (commitMode === 'auto') emit();
    },
  };
}
export function runTransaction() { throw new Error('No fixture transaction is expected in this lifecycle test.'); }
export function setDoc() { throw new Error('No direct fixture setDoc is expected.'); }
export function deleteDoc() { throw new Error('No direct fixture deleteDoc is expected.'); }

let companySettings: Record<string, unknown> | null = null;
const companyListeners = new Set<(settings: Record<string, unknown> | null) => void>();
const settingsCalls: Array<Record<string, unknown>> = [];
const pendingSettings: Array<{ input: Record<string, unknown>; resolve: () => void; reject: (error: Error) => void }> = [];
export async function loadCompanySettingsFromCloud() { return clone(companySettings); }
export function subscribeCompanySettings(onData: (settings: Record<string, unknown> | null) => void) {
  companyListeners.add(onData);
  queueMicrotask(() => { if (companyListeners.has(onData)) onData(clone(companySettings)); });
  return () => { companyListeners.delete(onData); };
}
export async function saveCompanySettingsToCloud(input: Record<string, unknown>) {
  settingsCalls.push(clone(input));
  await new Promise<void>((resolve, reject) => pendingSettings.push({ input: clone(input), resolve, reject }));
}
const managerCalls: Array<{ targetUid: string; managerId?: string }> = [];
const pendingManagers: Array<{ input: { targetUid: string; managerId?: string }; resolve: () => void; reject: (error: Error) => void }> = [];
export async function assignUserManagerInCloud(input: { targetUid: string; managerId?: string }) {
  managerCalls.push(clone(input));
  await new Promise<void>((resolve, reject) => pendingManagers.push({ input: clone(input), resolve, reject }));
}
const unexpectedCloudCommand = () => { throw new Error('No cloud account command is authorized by this fixture.'); };
export { unexpectedCloudCommand as adminUpdateCloudUser, unexpectedCloudCommand as createAdminInvite,
  unexpectedCloudCommand as revokeAdminInvite, unexpectedCloudCommand as renewAdminInvite,
  unexpectedCloudCommand as clearCloudBusinessData, unexpectedCloudCommand as writeCloudAuditLog };
export async function listWorkspaceUsers() { return clone(directoryUsers); }
export async function getCloudCollectionCounts() { return { users: directoryUsers.length, rates: 0, customers: 0, quotations: 0, auditLogs: 0 }; }
export async function listAdminInvites() { return []; }
export async function listCloudAuditLogs() { return []; }
export async function fetchUserProfile(uid: string) { return clone(directoryUsers.find((user) => user.uid === uid)); }
export const isInviteExpired = () => false;
export function useFirebaseAuth() { return { firebaseUser: auth.currentUser, profile: directoryUsers[0],
  authStatus: auth.currentUser ? 'ACTIVE' : 'SIGNED_OUT', isCloudAdmin: !!auth.currentUser,
  signInWithGoogle: unexpectedCloudCommand, sendPasswordReset: unexpectedCloudCommand }; }
export function subscribeWorkspaceUsers(_includePrivate: boolean, callback: (users: unknown[]) => void) {
  let active = true;
  directoryListeners.add(callback);
  queueMicrotask(() => { if (active) callback(clone(directoryUsers)); });
  return () => { active = false; directoryListeners.delete(callback); };
}
export function put(kind: WorkspaceRecordKind, value: { id: string }, notify = true) {
  const id = workspaceDocId(kind, value.id);
  const previous = rows.get(id);
  const data = buildWorkspaceStoredRecord(kind, value.id, JSON.stringify(value), actor, false, previous) as Stored;
  rows.set(id, data); if (notify) emit(); return clone(data);
}
export const fixtureTransport = {
  put, emit, replaceSession,
  get directory() { return clone(directoryUsers); },
  emitDirectory() { for (const callback of directoryListeners) callback(clone(directoryUsers)); },
  get managerCalls() { return clone(managerCalls); },
  get pendingManagerCount() { return pendingManagers.length; },
  get settingsCalls() { return clone(settingsCalls); },
  get pendingSettingsCount() { return pendingSettings.length; },
  get companySettings() { return clone(companySettings); },
  emitCompanySettings(settings: Record<string, unknown> | null) {
    companySettings = clone(settings); for (const callback of companyListeners) callback(clone(companySettings));
  },
  acknowledgeSettings(notify = true) {
    const next = pendingSettings.shift(); if (!next) throw new Error('No pending company settings request');
    companySettings = { ...companySettings, ...clone(next.input) };
    if (notify) for (const callback of companyListeners) callback(clone(companySettings));
    next.resolve();
  },
  rejectSettings() { const next = pendingSettings.shift(); if (!next) throw new Error('No pending company settings request'); next.reject(Object.assign(new Error('Intentional company settings refusal'), { code: 'permission-denied' })); },
  rejectManager() { const next = pendingManagers.shift(); if (!next) throw new Error('No pending manager request'); next.reject(Object.assign(new Error('Intentional manager command refusal'), { code: 'permission-denied' })); },
  acknowledgeManager(notify = true) {
    const next = pendingManagers.shift(); if (!next) throw new Error('No pending manager request');
    const user = directoryUsers.find((entry) => entry.uid === next.input.targetUid);
    if (!user) throw new Error('Missing fixture target');
    Object.assign(user, { managerId: next.input.managerId });
    if (notify) for (const callback of directoryListeners) callback(clone(directoryUsers));
    next.resolve();
  },
  get rows() { return [...rows.values()].map(clone); },
  get batches() { return clone(batches); },
  get pendingCount() { return pending.length; },
  get listenerCount() { return listeners.size; },
  setCommitMode(mode: typeof commitMode) { commitMode = mode; },
  releaseBatch(notify = true) { const next = pending.shift(); if (!next) throw new Error('No pending batch'); apply(next.writes); if (notify) emit(); next.resolve(); },
};
