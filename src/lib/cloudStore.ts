import type { User } from 'firebase/auth';
import {
  and,
  collection,
  deleteField,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getCountFromServer,
  limit,
  onSnapshot,
  or,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  handleFirestoreError,
  OperationType,
} from './firebase';
import type { CurrencyCode, RoleId, TransportMode } from '../domain/types';
import { isValidManagerRole } from '../domain/rbac';
import {
  INVITE_ROLES,
  createInviteCode,
  invitationExpired,
  inviteAcceptanceMessage,
  inviteDocumentId,
  isValidInviteEmail,
  normalizeInviteEmail,
  validateInviteAcceptance,
} from '../domain/invitationPolicy';

export type CloudAccountStatus = 'PENDING' | 'ACTIVE' | 'SUSPENDED';

export interface CloudUserProfile {
  uid: string;
  displayName: string;
  title?: string;
  departmentId: string;
  managerId?: string;
  role: RoleId;
  status: CloudAccountStatus;
  photoUrl?: string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export interface CloudUserPrivateInfo {
  uid: string;
  email: string;
  phone?: string;
  requestedRole: RoleId;
  note?: string;
  updatedAt?: Timestamp | string;
}

export interface CloudUserCombined extends CloudUserProfile {
  email?: string;
  phone?: string;
  requestedRole?: RoleId;
  note?: string;
}

export interface CloudCompanySettings {
  companyName: string;
  minMarginApprovalPct: number;
  maxDiscountNoApprovalPct: number;
  enforceMakerCheckerProfit: boolean;
  usdToVnd: number;
  usdToEur?: number;
  usdToCny?: number;
  usdToSgd?: number;
  usdToJpy?: number;
  updatedBy: string;
  updatedAt?: Timestamp | string;
}

export type CloudCompanySettingsPatch = Partial<Omit<CloudCompanySettings, 'updatedAt' | 'updatedBy'>> & {
  updatedBy: string;
};

export interface CloudAuditLog {
  id: string;
  actorUid: string;
  actorName: string;
  actorRole: string;
  module: string;
  action: string;
  summary: string;
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
  createdAt?: Timestamp | string;
}

function clampStr(val: string | undefined, max: number, fallback = ''): string {
  const clean = (val ?? fallback).trim();
  return clean.slice(0, max);
}

function safeId(val: string, fallback = 'id_default'): string {
  const cleaned = val.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  return cleaned || fallback;
}

export function isBootstrappedAdminUser(user: User | null): boolean {
  return Boolean(
    user &&
      user.emailVerified &&
      user.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()
  );
}

export async function fetchUserProfile(uid: string): Promise<CloudUserProfile | null> {
  const path = `users/${uid}`;
  try {
    const snap = await getDocFromServer(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    return snap.data() as CloudUserProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export function subscribeUserProfile(
  uid: string,
  onData: (profile: CloudUserProfile | null) => void,
  onError?: (error: unknown) => void
): Unsubscribe {
  return onSnapshot(doc(db, 'users', uid), { includeMetadataChanges: true }, (snap) => {
    if (snap.metadata.hasPendingWrites) return;
    onData(snap.exists() ? (snap.data() as CloudUserProfile) : null);
  }, onError);
}

/** Public directory only. Managers retain suspended direct reports for customer handoff. */
export function subscribeWorkspaceUsers(
  includePrivateForAdmin: boolean,
  onData: (users: CloudUserProfile[]) => void,
  onError?: (error: unknown) => void,
  managerUid?: string,
): Unsubscribe {
  const profiles = collection(db, 'users');
  const active = where('status', '==', 'ACTIVE');
  // A single snapshot keeps an owner's records visible during ACTIVE → SUSPENDED.
  const directory = includePrivateForAdmin
    ? query(profiles, limit(100))
    : managerUid
      ? query(profiles, or(active, and(
        where('managerId', '==', managerUid),
        where('role', '==', 'sales_executive'),
        where('status', '==', 'SUSPENDED'),
      )), limit(100))
      : query(profiles, active, limit(100));
  return onSnapshot(directory, { includeMetadataChanges: true }, (snap) => {
    if (snap.metadata.hasPendingWrites) return;
    onData(snap.docs.map((item) => item.data() as CloudUserProfile));
  }, onError);
}

export async function fetchUserPrivateInfo(uid: string): Promise<CloudUserPrivateInfo | null> {
  const path = `users/${uid}/private/info`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'private', 'info'));
    if (!snap.exists()) return null;
    return snap.data() as CloudUserPrivateInfo;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function provisionBootstrappedAdmin(user: User): Promise<CloudUserProfile> {
  const uid = safeId(user.uid);
  const path = `users/${uid}`;
  const isAdminEmail = isBootstrappedAdminUser(user);
  if (!isAdminEmail) {
    throw new Error('Only the verified bootstrapped admin email can self-provision Tier-5 Admin.');
  }

  try {
    const batch = writeBatch(db);
    const userRef = doc(db, 'users', uid);
    const privateRef = doc(db, 'users', uid, 'private', 'info');
    const adminRef = doc(db, 'admins', uid);

    const profilePayload = {
      uid,
      displayName: clampStr(user.displayName || user.email?.split('@')[0], 120, 'Admin Sunrise'),
      title: 'System Administrator',
      departmentId: 'dept-exec',
      role: 'super_admin' as RoleId,
      status: 'ACTIVE' as CloudAccountStatus,
      ...(user.photoURL ? { photoUrl: clampStr(user.photoURL, 500) } : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    batch.set(userRef, profilePayload);
    batch.set(privateRef, {
      uid,
      email: clampStr(user.email || '', 200),
      phone: '',
      requestedRole: 'super_admin' as RoleId,
      note: 'Bootstrapped Admin',
      updatedAt: serverTimestamp(),
    });
    batch.set(adminRef, {
      uid,
      grantedBy: uid,
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    const nowIso = new Date().toISOString();
    return {
      ...profilePayload,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  } catch (error) {
    // Handle concurrent creation (e.g. double tab or simultaneous auth callback)
    try {
      const existing = await getDoc(doc(db, 'users', uid));
      if (existing.exists()) {
        return existing.data() as CloudUserProfile;
      }
    } catch {
      // Fall through to original error handler
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function ensureBootstrappedAdminActive(
  user: User,
  existing: CloudUserProfile
): Promise<CloudUserProfile> {
  if (!isBootstrappedAdminUser(user)) return existing;
  if (existing.role === 'super_admin' && existing.status === 'ACTIVE') return existing;

  const uid = safeId(user.uid);
  const path = `users/${uid}`;
  try {
    const adminRef = doc(db, 'admins', uid);
    const adminSnap = await getDoc(adminRef);
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', uid), {
      role: 'super_admin' as RoleId,
      status: 'ACTIVE' as CloudAccountStatus,
      updatedAt: serverTimestamp(),
    });
    if (!adminSnap.exists()) {
      batch.set(adminRef, {
        uid,
        grantedBy: uid,
        createdAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return {
      ...existing,
      role: 'super_admin',
      status: 'ACTIVE',
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function registerPendingUser(input: {
  user: User;
  displayName: string;
  phone: string;
  departmentId: string;
  requestedRole: RoleId;
  note: string;
}): Promise<CloudUserProfile> {
  const uid = safeId(input.user.uid);
  const path = `users/${uid}`;
  try {
    const batch = writeBatch(db);
    const profilePayload = {
      uid,
      displayName: clampStr(input.displayName, 120, 'Sunrise Staff'),
      title: 'Pending Verification',
      departmentId: safeId(input.departmentId, 'dept-sales').slice(0, 64),
      // Security rule strictly forces PENDING + sales_executive on self-signup
      role: 'sales_executive' as RoleId,
      status: 'PENDING' as CloudAccountStatus,
      ...(input.user.photoURL ? { photoUrl: clampStr(input.user.photoURL, 500) } : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    batch.set(doc(db, 'users', uid), profilePayload);
    batch.set(doc(db, 'users', uid, 'private', 'info'), {
      uid,
      email: clampStr(input.user.email || '', 200),
      phone: clampStr(input.phone, 40),
      requestedRole: input.requestedRole,
      note: clampStr(input.note, 500),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
    const nowIso = new Date().toISOString();
    return {
      ...profilePayload,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function listWorkspaceUsers(includePrivateForAdmin: boolean): Promise<CloudUserCombined[]> {
  const path = 'users';
  try {
    const q = includePrivateForAdmin
      ? query(collection(db, 'users'), limit(100))
      : query(collection(db, 'users'), where('status', '==', 'ACTIVE'), limit(100));

    const snap = await getDocs(q);
    const rows = snap.docs.map((d) => d.data() as CloudUserProfile);

    if (!includePrivateForAdmin) return rows;

    // Fetch isolated PII only when caller is verified Admin
    const enriched = await Promise.all(
      rows.map(async (u) => {
        try {
          const p = await fetchUserPrivateInfo(u.uid);
          return {
            ...u,
            email: p?.email,
            phone: p?.phone,
            requestedRole: p?.requestedRole,
            note: p?.note,
          };
        } catch {
          return u;
        }
      })
    );
    return enriched;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function adminUpdateCloudUser(input: {
  adminUid: string;
  targetUid: string;
  role: RoleId;
  status: CloudAccountStatus;
  departmentId: string;
  managerId?: string;
  displayName?: string;
  title?: string;
}): Promise<void> {
  const targetUid = safeId(input.targetUid);
  const path = `users/${targetUid}`;
  try {
    const userRef = doc(db, 'users', targetUid);
    const managerPatch =
      input.managerId === undefined
        ? {}
        : input.managerId.trim()
        ? { managerId: safeId(input.managerId) }
        : { managerId: deleteField() };
    const patch = {
      role: input.role,
      status: input.status,
      departmentId: safeId(input.departmentId, 'dept-sales').slice(0, 64),
      ...managerPatch,
      ...(input.displayName !== undefined && input.displayName.trim()
        ? { displayName: clampStr(input.displayName, 120) }
        : {}),
      ...(input.title !== undefined ? { title: clampStr(input.title, 120) } : {}),
      updatedAt: serverTimestamp(),
    };
    const adminRef = doc(db, 'admins', targetUid);
    await runTransaction(db, async (transaction) => {
      const marker = await transaction.get(adminRef);
      transaction.update(userRef, patch);
      if (input.role === 'super_admin' && input.status === 'ACTIVE') {
        // Existing grants keep their original provenance and immutable creation time.
        if (!marker.exists()) transaction.set(adminRef, {
          uid: targetUid,
          grantedBy: safeId(input.adminUid),
          createdAt: serverTimestamp(),
        });
      } else if (targetUid !== input.adminUid && marker.exists()) {
        transaction.delete(adminRef);
      }
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function assignUserManagerInCloud(input: {
  targetUid: string;
  managerId?: string;
}): Promise<void> {
  const targetUid = safeId(input.targetUid);
  const path = `users/${targetUid}`;
  try {
    const cleanManagerId = input.managerId?.trim() || '';
    await updateDoc(doc(db, 'users', targetUid), {
      managerId: cleanManagerId ? safeId(cleanManagerId) : deleteField(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function loadCompanySettingsFromCloud(): Promise<CloudCompanySettings | null> {
  const path = 'settings/company';
  try {
    const snap = await getDoc(doc(db, 'settings', 'company'));
    return snap.exists() ? (snap.data() as CloudCompanySettings) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

/** Confirmed snapshots only: cached or locally pending settings never become company policy. */
export function subscribeCompanySettings(
  onData: (settings: CloudCompanySettings | null) => void,
  onError?: (error: unknown) => void,
): Unsubscribe {
  return onSnapshot(doc(db, 'settings', 'company'), { includeMetadataChanges: true }, (snap) => {
    if (snap.metadata.hasPendingWrites || snap.metadata.fromCache) return;
    onData(snap.exists() ? (snap.data() as CloudCompanySettings) : null);
  }, onError);
}

/** Reject invalid inputs rather than coercing them or substituting sample exchange rates. */
export function validateCompanySettingsPatch(payload: CloudCompanySettingsPatch): CloudCompanySettingsPatch {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('Company settings must be an object.');
  }
  const allowed = new Set([
    'companyName', 'minMarginApprovalPct', 'maxDiscountNoApprovalPct', 'enforceMakerCheckerProfit',
    'usdToVnd', 'usdToEur', 'usdToCny', 'usdToSgd', 'usdToJpy', 'updatedBy',
  ]);
  for (const key of Object.keys(payload)) {
    if (!allowed.has(key)) throw new Error(`Unsupported company setting: ${key}.`);
  }
  if (typeof payload.updatedBy !== 'string' || payload.updatedBy.length < 1 || payload.updatedBy.length > 128) {
    throw new Error('updatedBy must contain the current account UID (1–128 characters).');
  }
  const validated: CloudCompanySettingsPatch = { ...payload };
  if ('companyName' in payload) {
    if (typeof payload.companyName !== 'string' || !payload.companyName.trim() || payload.companyName.trim().length > 160) {
      throw new Error('companyName must contain 1–160 characters.');
    }
    validated.companyName = payload.companyName.trim();
  }
  for (const field of ['minMarginApprovalPct', 'maxDiscountNoApprovalPct'] as const) {
    if (field in payload) {
      const value = payload[field];
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100) {
        throw new Error(`${field} must be a finite number from 0 to 100.`);
      }
    }
  }
  if ('enforceMakerCheckerProfit' in payload && typeof payload.enforceMakerCheckerProfit !== 'boolean') {
    throw new Error('enforceMakerCheckerProfit must be a boolean.');
  }
  const ceilings = { usdToVnd: 1_000_000, usdToEur: 1_000, usdToCny: 1_000, usdToSgd: 1_000, usdToJpy: 100_000 } as const;
  for (const field of Object.keys(ceilings) as Array<keyof typeof ceilings>) {
    if (field in payload) {
      const value = payload[field];
      if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > ceilings[field]) {
        throw new Error(`${field} must be a finite number greater than 0 and at most ${ceilings[field]}.`);
      }
    }
  }
  return validated;
}

export async function saveCompanySettingsToCloud(
  payload: CloudCompanySettingsPatch,
): Promise<void> {
  const path = 'settings/company';
  const validated = validateCompanySettingsPatch(payload);
  try {
    await setDoc(doc(db, 'settings', 'company'), {
      ...validated,
      updatedAt: serverTimestamp(),
    }, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function writeCloudAuditLog(input: {
  actorUid: string;
  actorName: string;
  actorRole: string;
  module: string;
  action: string;
  summary: string;
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
}): Promise<void> {
  const id = `aud_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const path = `audit_logs/${id}`;
  try {
    await setDoc(doc(db, 'audit_logs', id), {
      actorUid: safeId(input.actorUid),
      actorName: clampStr(input.actorName, 120, 'User'),
      actorRole: clampStr(input.actorRole, 40, 'sales_executive'),
      module: clampStr(input.module, 40, 'admin'),
      action: clampStr(input.action, 80, 'EVENT'),
      summary: clampStr(input.summary, 600, 'Action logged'),
      severity: input.severity,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function listCloudAuditLogs(): Promise<CloudAuditLog[]> {
  const path = 'audit_logs';
  try {
    const q = query(collection(db, 'audit_logs'), orderBy('createdAt', 'desc'), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<CloudAuditLog, 'id'>),
    }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveCloudRateSummary(input: {
  id: string;
  code: string;
  mode: TransportMode;
  carrierId?: string;
  carrierName: string;
  pol: string;
  pod: string;
  containerType?: string;
  transitDays: number;
  frequency?: string;
  currency: CurrencyCode;
  baseBuyRate: number;
  validFrom: string;
  validTo: string;
  freeTimeDemDet?: string;
  localChargeCount?: number;
  notes?: string;
  createdBy: string;
}): Promise<void> {
  const id = safeId(input.id);
  const path = `rates/${id}`;
  try {
    await setDoc(doc(db, 'rates', id), {
      code: clampStr(input.code, 40, 'RATE'),
      mode: input.mode,
      ...(input.carrierId ? { carrierId: safeId(input.carrierId).slice(0, 64) } : {}),
      carrierName: clampStr(input.carrierName, 120, 'Carrier'),
      pol: clampStr(input.pol, 40, 'VNSGN'),
      pod: clampStr(input.pod, 40, 'USLAX'),
      ...(input.containerType ? { containerType: clampStr(input.containerType, 20) } : {}),
      transitDays: Math.min(365, Math.max(0, Number(input.transitDays) || 14)),
      ...(input.frequency ? { frequency: clampStr(input.frequency, 60) } : {}),
      currency: input.currency,
      baseBuyRate: Math.max(0, Number(input.baseBuyRate) || 0),
      validFrom: clampStr(input.validFrom, 20, new Date().toISOString().slice(0, 10)),
      validTo: clampStr(input.validTo, 20, '2027-01-31'),
      ...(input.freeTimeDemDet ? { freeTimeDemDet: clampStr(input.freeTimeDemDet, 80) } : {}),
      ...(typeof input.localChargeCount === 'number'
        ? { localChargeCount: Math.min(100, Math.max(0, input.localChargeCount)) }
        : {}),
      ...(input.notes ? { notes: clampStr(input.notes, 1000) } : {}),
      createdBy: safeId(input.createdBy),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function getCloudCollectionCounts(): Promise<{
  users: number;
  rates: number;
  customers: number;
  quotations: number;
  auditLogs: number;
}> {
  const recordsOfKind = (kind: 'rate' | 'customer' | 'quotation') => query(
    collection(db, 'workspace_records'), where('schemaVersion', '==', 2), where('kind', '==', kind), where('deleted', '==', false)
  );
  const [uSnap, rSnap, cSnap, qSnap, aSnap] = await Promise.all([
    getCountFromServer(collection(db, 'users')),
    getCountFromServer(recordsOfKind('rate')),
    getCountFromServer(recordsOfKind('customer')),
    getCountFromServer(recordsOfKind('quotation')),
    getCountFromServer(collection(db, 'audit_logs')),
  ]);
  return {
    users: uSnap.data().count,
    rates: rSnap.data().count,
    customers: cSnap.data().count,
    quotations: qSnap.data().count,
    auditLogs: aSnap.data().count,
  };
}

export type CloudInviteStatus = 'PENDING' | 'ACCEPTED' | 'REVOKED';

export interface CloudUserInvite {
  inviteId: string;
  inviteCode: string;
  email: string;
  displayName?: string;
  departmentId: string;
  managerId?: string;
  role: Exclude<RoleId, 'super_admin'>;
  status: CloudInviteStatus;
  invitedBy: string;
  invitedByName?: string;
  note?: string;
  acceptedByUid?: string;
  acceptedAt?: Timestamp | string;
  expiresAt?: Timestamp | string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export function inviteDocIdFromEmail(email: string): string {
  return inviteDocumentId(email);
}

export function generateInviteCode(): string {
  return createInviteCode();
}

export function isInviteExpired(invite: CloudUserInvite): boolean {
  return invitationExpired(invite);
}

export async function createAdminInvite(input: {
  adminUid: string;
  adminName: string;
  email: string;
  displayName: string;
  departmentId: string;
  managerId?: string;
  role: Exclude<RoleId, 'super_admin'>;
  expiresInDays: number;
  note?: string;
  /** Bulk entry must never renew or overwrite any invitation, including revoked/expired ones. */
  rejectExisting?: boolean;
}): Promise<CloudUserInvite> {
  const cleanEmail = normalizeInviteEmail(input.email);
  if (!isValidInviteEmail(cleanEmail)) throw new Error('Vui lòng nhập email công ty hợp lệ (tối đa 200 ký tự).');
  if (!INVITE_ROLES.includes(input.role)) throw new Error('Lời mời không được cấp quyền Admin.');
  if (!Number.isInteger(input.expiresInDays) || input.expiresInDays < 1 || input.expiresInDays > 30) {
    throw new Error('Hiệu lực lời mời phải từ 1 đến 30 ngày.');
  }
  if (!/^[a-zA-Z0-9_\-]{1,64}$/.test(input.departmentId)) throw new Error('Phòng ban không hợp lệ.');

  const inviteId = inviteDocIdFromEmail(cleanEmail);
  const inviteCode = generateInviteCode();
  const expiresAtDate = new Date(Date.now() + input.expiresInDays * 86400000);
  const cleanManagerId = ['sales_executive', 'sales_manager'].includes(input.role) ? input.managerId?.trim() || '' : '';
  if (cleanManagerId && !/^[a-zA-Z0-9_\-]{1,128}$/.test(cleanManagerId)) throw new Error('Mã quản lý không hợp lệ.');

  return runTransaction(db, async (transaction) => {
    const ref = doc(db, 'invites', inviteId);
    const existingSnap = await transaction.get(ref);
    const existing = existingSnap.exists() ? existingSnap.data() as CloudUserInvite : null;
    if (existing && input.rejectExisting) {
      throw Object.assign(new Error('Lời mời đã tồn tại. Mời theo danh sách không thay đổi hoặc cấp lại lời mời cũ.'), { code: 'invite/already-exists' });
    }
    if (existing && normalizeInviteEmail(existing.email) !== cleanEmail) {
      throw new Error('Email trùng mã định danh với một lời mời cũ. Vui lòng liên hệ quản trị hệ thống; lời mời cũ chưa bị thay đổi.');
    }
    if (existing?.status === 'ACCEPTED') {
      throw new Error('Email này đã nhận lời mời. Hãy quản lý quyền trên tài khoản hiện có.');
    }
    if (existing?.status === 'PENDING' && !isInviteExpired(existing)) {
      throw new Error('Email này đã có lời mời còn hạn. Hãy sao chép hoặc gửi lại từ danh sách bên dưới.');
    }
    if (cleanManagerId) {
      const manager = await transaction.get(doc(db, 'users', cleanManagerId));
      if (!manager.exists() || manager.data().status !== 'ACTIVE' ||
        !isValidManagerRole(input.role, manager.data().role as RoleId)) {
        throw new Error(input.role === 'sales_executive'
          ? 'Quản lý được chọn phải là Sale Manager đang hoạt động.'
          : 'Sale Manager cần được phân công cho Giám đốc hoặc Admin đang hoạt động.');
      }
    }
    const nowIso = new Date().toISOString();
    const payload = {
      inviteId,
      inviteCode,
      email: cleanEmail,
      displayName: clampStr(input.displayName, 120),
      departmentId: input.departmentId,
      ...(cleanManagerId ? { managerId: cleanManagerId } : {}),
      role: input.role,
      status: 'PENDING' as const,
      invitedBy: existing?.invitedBy || input.adminUid,
      invitedByName: existing?.invitedByName || clampStr(input.adminName, 120, 'Admin'),
      note: clampStr(input.note, 400),
      expiresAt: Timestamp.fromDate(expiresAtDate),
      createdAt: existing?.createdAt || serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    transaction.set(ref, payload);
    return { ...payload, createdAt: existing?.createdAt || nowIso, updatedAt: nowIso, expiresAt: expiresAtDate.toISOString() };
  });
}

/** Renew from the current cloud record, never from stale role/team values in a browser row. */
export async function renewAdminInvite(inviteId: string, expiresInDays = 7): Promise<CloudUserInvite> {
  if (!Number.isInteger(expiresInDays) || expiresInDays < 1 || expiresInDays > 30) throw new Error('Hiệu lực lời mời phải từ 1 đến 30 ngày.');
  const inviteCode = generateInviteCode();
  const expiresAt = Timestamp.fromMillis(Date.now() + expiresInDays * 86400000);
  return runTransaction(db, async (transaction) => {
    const ref = doc(db, 'invites', safeId(inviteId));
    const snap = await transaction.get(ref);
    if (!snap.exists()) throw new Error('Không tìm thấy lời mời.');
    const existing = snap.data() as CloudUserInvite;
    if (!['PENDING', 'REVOKED'].includes(existing.status)) throw new Error('Không thể cấp lại lời mời đã được sử dụng hoặc không hợp lệ.');
    if (!INVITE_ROLES.includes(existing.role)) throw new Error('Vai trò trong lời mời không hợp lệ.');
    if (existing.managerId) {
      const manager = await transaction.get(doc(db, 'users', existing.managerId));
      if (!manager.exists() || manager.data().status !== 'ACTIVE' ||
        !isValidManagerRole(existing.role, manager.data().role as RoleId)) {
        throw new Error('Quản lý cũ không còn phù hợp. Hãy tạo lại lời mời với quản lý đang hoạt động đúng cấp.');
      }
    }
    const next = { ...existing, inviteCode, status: 'PENDING' as const, expiresAt, updatedAt: serverTimestamp() };
    delete next.acceptedByUid;
    delete next.acceptedAt;
    transaction.set(ref, next);
    return { ...next, updatedAt: new Date().toISOString() };
  });
}

export async function listAdminInvites(): Promise<CloudUserInvite[]> {
  const path = 'invites';
  try {
    const q = query(collection(db, 'invites'), orderBy('updatedAt', 'desc'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as CloudUserInvite);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function revokeAdminInvite(inviteId: string): Promise<void> {
  await runTransaction(db, async (transaction) => {
    const ref = doc(db, 'invites', safeId(inviteId));
    const snap = await transaction.get(ref);
    if (!snap.exists()) throw new Error('Không tìm thấy lời mời.');
    const existing = snap.data() as CloudUserInvite;
    if (!['PENDING', 'REVOKED'].includes(existing.status)) throw new Error('Lời mời đã được sử dụng hoặc không hợp lệ. Hãy quản lý tài khoản hiện có.');
    if (existing.status === 'REVOKED') return;
    transaction.update(ref, { status: 'REVOKED', updatedAt: serverTimestamp() });
  });
}

export async function fetchInviteForEmail(email: string): Promise<CloudUserInvite | null> {
  if (!email) return null;
  const inviteId = inviteDocIdFromEmail(email);
  try {
    const snap = await getDoc(doc(db, 'invites', inviteId));
    if (!snap.exists()) return null;
    return snap.data() as CloudUserInvite;
  } catch {
    // Missing or unauthorized invite doc resolves safely to null (no enumeration)
    return null;
  }
}

export async function acceptInviteAndCreateProfile(input: {
  user: User;
  invite: CloudUserInvite;
  inviteCodeInput: string;
  displayName: string;
  phone: string;
}): Promise<CloudUserProfile> {
  const uid = input.user.uid;
  const email = normalizeInviteEmail(input.user.email || '');
  if (!input.user.emailVerified) throw new Error(inviteAcceptanceMessage('EMAIL_UNVERIFIED'));
  if (!isValidInviteEmail(email) || input.invite.inviteId !== inviteDocIdFromEmail(email)) {
    throw new Error(inviteAcceptanceMessage('EMAIL_MISMATCH'));
  }

  return runTransaction(db, async (transaction) => {
    const inviteRef = doc(db, 'invites', input.invite.inviteId);
    const userRef = doc(db, 'users', uid);
    const inviteSnap = await transaction.get(inviteRef);
    const existingSnap = await transaction.get(userRef);
    if (!inviteSnap.exists()) throw new Error(inviteAcceptanceMessage('INVITE_UNAVAILABLE'));
    const currentInvite = inviteSnap.data() as CloudUserInvite;
    if (currentInvite.inviteId !== input.invite.inviteId) throw new Error(inviteAcceptanceMessage('INVITE_UNAVAILABLE'));
    const existing = existingSnap.exists() ? existingSnap.data() as CloudUserProfile : null;
    const eligibility = validateInviteAcceptance({
      invite: currentInvite,
      email,
      emailVerified: input.user.emailVerified,
      inviteCode: input.inviteCodeInput,
      existingAccountStatus: existing?.status,
    });
    if (eligibility.ok === false) throw new Error(inviteAcceptanceMessage(eligibility.code));

    const nowIso = new Date().toISOString();
    const profilePayload = {
      uid,
      displayName: clampStr(input.displayName || currentInvite.displayName || input.user.displayName || undefined, 120, 'Sunrise Staff'),
      title: existing?.title && existing.title !== 'Pending Verification' ? existing.title : 'Staff',
      departmentId: currentInvite.departmentId,
      ...(currentInvite.managerId ? { managerId: currentInvite.managerId } : {}),
      role: currentInvite.role,
      status: 'ACTIVE' as const,
      inviteId: currentInvite.inviteId,
      ...(input.user.photoURL ? { photoUrl: clampStr(input.user.photoURL, 500) } : {}),
      createdAt: existing?.createdAt || serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    transaction.set(userRef, profilePayload);
    transaction.set(doc(db, 'users', uid, 'private', 'info'), {
      uid,
      email,
      phone: clampStr(input.phone, 40),
      requestedRole: currentInvite.role,
      note: 'Accepted company invitation',
      updatedAt: serverTimestamp(),
    }, { merge: true });
    transaction.update(inviteRef, {
      status: 'ACCEPTED',
      acceptedByUid: uid,
      acceptedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { ...profilePayload, createdAt: existing?.createdAt || nowIso, updatedAt: nowIso };
  });
}

export async function clearCloudBusinessData(options?: {
  includeInvites?: boolean;
}): Promise<{ customers: number; rates: number; quotations: number; invites: number }> {
  const deleteCollection = async (colName: string): Promise<number> => {
    let deleted = 0;
    try {
      while (true) {
        const snap = await getDocs(query(collection(db, colName), limit(200)));
        if (snap.empty) break;
        const batch = writeBatch(db);
        snap.docs.forEach((d) => batch.delete(d.ref));
        await batch.commit();
        deleted += snap.size;
        if (snap.size < 200) break;
      }
      return deleted;
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, colName);
    }
  };

  const [customers, rates, quotations] = await Promise.all([
    deleteCollection('customers'),
    deleteCollection('rates'),
    deleteCollection('quotations'),
  ]);
  const invites = options?.includeInvites ? await deleteCollection('invites') : 0;

  return { customers, rates, quotations, invites };
}

