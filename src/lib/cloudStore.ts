import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  Timestamp,
} from 'firebase/firestore';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  handleFirestoreError,
  OperationType,
} from './firebase';
import type { CurrencyCode, RoleId, TransportMode } from '../domain/types';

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
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    return snap.data() as CloudUserProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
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
    await updateDoc(userRef, {
      role: input.role,
      status: input.status,
      departmentId: safeId(input.departmentId, 'dept-sales').slice(0, 64),
      ...managerPatch,
      ...(input.displayName !== undefined && input.displayName.trim()
        ? { displayName: clampStr(input.displayName, 120) }
        : {}),
      ...(input.title !== undefined ? { title: clampStr(input.title, 120) } : {}),
      updatedAt: serverTimestamp(),
    });

    const adminRef = doc(db, 'admins', targetUid);
    if (input.role === 'super_admin' && input.status === 'ACTIVE') {
      await setDoc(adminRef, {
        uid: targetUid,
        grantedBy: safeId(input.adminUid),
        createdAt: serverTimestamp(),
      });
    } else if (targetUid !== input.adminUid) {
      await deleteDoc(adminRef);
    }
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

export async function saveCompanySettingsToCloud(
  payload: Omit<CloudCompanySettings, 'updatedAt'>
): Promise<void> {
  const path = 'settings/company';
  try {
    await setDoc(doc(db, 'settings', 'company'), {
      companyName: clampStr(payload.companyName, 160, 'Sunrise Logistics'),
      minMarginApprovalPct: Math.min(100, Math.max(0, Number(payload.minMarginApprovalPct) || 0)),
      maxDiscountNoApprovalPct: Math.min(100, Math.max(0, Number(payload.maxDiscountNoApprovalPct) || 0)),
      enforceMakerCheckerProfit: Boolean(payload.enforceMakerCheckerProfit),
      usdToVnd: Math.max(1, Number(payload.usdToVnd) || 25450),
      usdToEur: Math.max(0.01, Number(payload.usdToEur) || 0.92),
      usdToCny: Math.max(0.01, Number(payload.usdToCny) || 7.25),
      usdToSgd: Math.max(0.01, Number(payload.usdToSgd) || 1.34),
      usdToJpy: Math.max(1, Number(payload.usdToJpy) || 152),
      updatedBy: safeId(payload.updatedBy),
      updatedAt: serverTimestamp(),
    });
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
  const [uSnap, rSnap, cSnap, qSnap, aSnap] = await Promise.all([
    getDocs(query(collection(db, 'users'), limit(100))),
    getDocs(query(collection(db, 'rates'), limit(100))),
    getDocs(query(collection(db, 'customers'), limit(100))),
    getDocs(query(collection(db, 'quotations'), limit(100))),
    getDocs(query(collection(db, 'audit_logs'), limit(100))),
  ]);
  return {
    users: uSnap.size,
    rates: rSnap.size,
    customers: cSnap.size,
    quotations: qSnap.size,
    auditLogs: aSnap.size,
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
  expiresAt?: Timestamp | string;
  createdAt?: Timestamp | string;
  updatedAt?: Timestamp | string;
}

export function inviteDocIdFromEmail(email: string): string {
  const norm = (email || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '_');
  return `inv_${norm}`.slice(0, 128);
}

export function generateInviteCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = 'SR-';
  for (let i = 0; i < 6; i += 1) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return out;
}

export function isInviteExpired(invite: CloudUserInvite): boolean {
  if (!invite.expiresAt) return false;
  const ms =
    typeof invite.expiresAt === 'string'
      ? Date.parse(invite.expiresAt)
      : typeof invite.expiresAt.toMillis === 'function'
      ? invite.expiresAt.toMillis()
      : Date.now() + 1000;
  return Number.isFinite(ms) && ms <= Date.now();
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
}): Promise<CloudUserInvite> {
  const cleanEmail = input.email.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('Vui lòng nhập email công ty hợp lệ.');
  }

  const inviteId = inviteDocIdFromEmail(cleanEmail);
  const inviteCode = generateInviteCode();
  const expiresAtDate = new Date(Date.now() + Math.max(1, Math.min(30, input.expiresInDays)) * 86400000);
  const path = `invites/${inviteId}`;
  const cleanManagerId =
    input.role === 'sales_executive' && input.managerId?.trim()
      ? safeId(input.managerId)
      : '';

  try {
    const ref = doc(db, 'invites', inviteId);
    const existingSnap = await getDoc(ref);
    const payloadBase = {
      inviteCode,
      displayName: clampStr(input.displayName, 120),
      departmentId: safeId(input.departmentId, 'dept-sales').slice(0, 64),
      role: input.role,
      status: 'PENDING' as CloudInviteStatus,
      note: clampStr(input.note, 400),
      expiresAt: Timestamp.fromDate(expiresAtDate),
      updatedAt: serverTimestamp(),
    };

    if (existingSnap.exists()) {
      await updateDoc(ref, {
        ...payloadBase,
        managerId: cleanManagerId ? cleanManagerId : deleteField(),
      });
    } else {
      await setDoc(ref, {
        inviteId,
        email: cleanEmail,
        invitedBy: safeId(input.adminUid),
        invitedByName: clampStr(input.adminName, 120, 'Admin'),
        ...payloadBase,
        ...(cleanManagerId ? { managerId: cleanManagerId } : {}),
        createdAt: serverTimestamp(),
      });
    }

    const nowIso = new Date().toISOString();
    return {
      inviteId,
      inviteCode,
      email: cleanEmail,
      displayName: payloadBase.displayName,
      departmentId: payloadBase.departmentId,
      ...(cleanManagerId ? { managerId: cleanManagerId } : {}),
      role: input.role,
      status: 'PENDING',
      invitedBy: safeId(input.adminUid),
      invitedByName: clampStr(input.adminName, 120, 'Admin'),
      note: payloadBase.note,
      expiresAt: expiresAtDate.toISOString(),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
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
  const id = safeId(inviteId);
  const path = `invites/${id}`;
  try {
    await updateDoc(doc(db, 'invites', id), {
      status: 'REVOKED',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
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
  const cleanCode = input.inviteCodeInput.trim().toUpperCase();
  if (cleanCode !== input.invite.inviteCode.toUpperCase()) {
    throw new Error('Mã lời mời không khớp. Vui lòng kiểm tra lại email/tin nhắn từ Admin.');
  }
  if (input.invite.status !== 'PENDING') {
    throw new Error('Lời mời này đã được sử dụng hoặc đã bị thu hồi.');
  }
  if (isInviteExpired(input.invite)) {
    throw new Error('Lời mời đã hết hạn. Vui lòng nhờ Admin cấp lại mã mời mới.');
  }

  const uid = safeId(input.user.uid);
  const inviteId = safeId(input.invite.inviteId);
  const path = `users/${uid}`;

  try {
    const batch = writeBatch(db);
    const profilePayload = {
      uid,
      displayName: clampStr(input.displayName || input.invite.displayName || input.user.displayName || undefined, 120, 'Sunrise Staff'),
      title: 'Staff',
      departmentId: safeId(input.invite.departmentId, 'dept-sales').slice(0, 64),
      ...(input.invite.managerId ? { managerId: safeId(input.invite.managerId) } : {}),
      role: input.invite.role,
      status: 'ACTIVE' as CloudAccountStatus,
      inviteId,
      ...(input.user.photoURL ? { photoUrl: clampStr(input.user.photoURL, 500) } : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    batch.set(doc(db, 'users', uid), profilePayload);
    batch.set(doc(db, 'users', uid, 'private', 'info'), {
      uid,
      email: clampStr(input.user.email || '', 200),
      phone: clampStr(input.phone, 40),
      requestedRole: input.invite.role,
      note: `Accepted invite ${input.invite.inviteCode}`,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'invites', inviteId), {
      status: 'ACCEPTED',
      acceptedByUid: uid,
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

