import type { Request, Response, RequestHandler } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { ROLE_PERMISSIONS, hasPermission } from '../src/domain/rbac.ts';
import type { Permission, RoleId, UserAccount } from '../src/domain/types.ts';
import { getServerAuth, getServerDb } from './firebaseAdmin.ts';
import { ApiError, sendApiError, withAbortableTimeout } from './requestControl.ts';

export interface ApiIdentity {
  uid: string;
  email: string;
  displayName: string;
  title: string;
  role: RoleId;
  departmentId: string;
  managerId?: string;
  photoUrl?: string;
  tokenExpiresAt: number;
  isAdmin: boolean;
}

declare global {
  namespace Express {
    interface Request { apiIdentity?: ApiIdentity; }
  }
}

export interface IdentityDependencies {
  verifyToken(token: string): Promise<DecodedIdToken>;
  loadProfile(uid: string): Promise<Record<string, unknown> | null>;
  hasAdminMarker(uid: string): Promise<boolean>;
}

const defaultDependencies: IdentityDependencies = {
  verifyToken: (token) => getServerAuth().verifyIdToken(token, true),
  async loadProfile(uid) {
    const snap = await getServerDb().doc(`users/${uid}`).get();
    return snap.exists ? snap.data() || null : null;
  },
  async hasAdminMarker(uid) {
    const snap = await getServerDb().doc(`admins/${uid}`).get();
    return snap.exists && snap.get('uid') === uid;
  },
};

export function bearerToken(req: Request): string {
  const match = /^Bearer ([^\s]+)$/i.exec(req.headers.authorization || '');
  if (!match || match[1].length > 8192) throw new ApiError(401, 'AUTH_REQUIRED', 'Vui lòng đăng nhập bằng tài khoản đã được cấp quyền.');
  return match[1];
}

export async function authenticateFirebaseToken(token: string, deps: IdentityDependencies = defaultDependencies): Promise<ApiIdentity> {
  let decoded: DecodedIdToken;
  try {
    decoded = await withAbortableTimeout(() => deps.verifyToken(token), 8000, 'identity verification');
  } catch (error) {
    const code = String((error as { code?: unknown })?.code || '');
    if (/^auth\/(argument-error|invalid-id-token|id-token-expired|id-token-revoked|user-disabled|user-not-found|invalid-argument)$/.test(code)) {
      throw new ApiError(401, 'AUTH_INVALID', 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.');
    }
    throw new ApiError(503, 'AUTH_UNAVAILABLE', 'Không thể xác minh phiên đăng nhập. Vui lòng thử lại sau.');
  }
  if (!decoded.uid || decoded.uid.includes('/') || !decoded.email || decoded.email_verified !== true) {
    throw new ApiError(403, 'EMAIL_UNVERIFIED', 'Tài khoản cần có email đã xác minh.');
  }
  if (!Number.isFinite(decoded.exp) || decoded.exp * 1000 <= Date.now()) {
    throw new ApiError(401, 'AUTH_INVALID', 'Phiên đăng nhập đã hết hạn.');
  }
  let profile: Record<string, unknown> | null;
  try {
    profile = await withAbortableTimeout(() => deps.loadProfile(decoded.uid), 8000, 'membership verification');
  } catch {
    throw new ApiError(503, 'MEMBERSHIP_UNAVAILABLE', 'Không thể xác minh quyền thành viên.');
  }
  if (!profile || profile.uid !== decoded.uid || profile.status !== 'ACTIVE') {
    throw new ApiError(403, 'MEMBERSHIP_INACTIVE', 'Tài khoản chưa được kích hoạt hoặc đã bị tạm khóa.');
  }
  const role = profile.role as RoleId;
  if (typeof role !== 'string' || !Object.prototype.hasOwnProperty.call(ROLE_PERMISSIONS, role)) {
    throw new ApiError(403, 'ROLE_INVALID', 'Vai trò tài khoản không hợp lệ.');
  }
  let isAdmin = false;
  if (role === 'super_admin') {
    try {
      isAdmin = await withAbortableTimeout(() => deps.hasAdminMarker(decoded.uid), 8000, 'admin verification');
    } catch {
      throw new ApiError(503, 'MEMBERSHIP_UNAVAILABLE', 'Không thể xác minh quyền quản trị.');
    }
    if (!isAdmin) throw new ApiError(403, 'ADMIN_UNVERIFIED', 'Quyền Admin chưa được xác minh.');
  }
  return {
    uid: decoded.uid,
    email: decoded.email.toLowerCase(),
    displayName: typeof profile.displayName === 'string' ? profile.displayName : decoded.email,
    title: typeof profile.title === 'string' ? profile.title : role,
    role,
    departmentId: typeof profile.departmentId === 'string' ? profile.departmentId : '',
    managerId: typeof profile.managerId === 'string' ? profile.managerId : undefined,
    photoUrl: typeof profile.photoUrl === 'string' ? profile.photoUrl : undefined,
    tokenExpiresAt: decoded.exp * 1000,
    isAdmin,
  };
}

export function createFirebaseAuthMiddleware(deps: IdentityDependencies = defaultDependencies): RequestHandler {
  return (req, res, next) => {
    let token: string;
    try { token = bearerToken(req); } catch (error) { sendApiError(res, error); return; }
    void authenticateFirebaseToken(token, deps).then((identity) => {
      if (res.destroyed || res.writableEnded) return;
      req.apiIdentity = identity;
      next();
    }).catch((error) => sendApiError(res, error));
  };
}

export const requireFirebaseAuth = createFirebaseAuthMiddleware();

export function requireAnyPermission(...permissions: Permission[]): RequestHandler {
  return (req, res, next) => {
    const identity = req.apiIdentity;
    if (!identity) { sendApiError(res, new ApiError(401, 'AUTH_REQUIRED', 'Vui lòng đăng nhập.')); return; }
    if (!permissions.some((permission) => hasPermission(identity.role, permission))) {
      sendApiError(res, new ApiError(403, 'FORBIDDEN', 'Vai trò hiện tại không có quyền thực hiện thao tác này.'));
      return;
    }
    next();
  };
}

export function requireAdmin(req: Request, res: Response, next: () => void): void {
  if (req.apiIdentity?.role !== 'super_admin' || !req.apiIdentity.isAdmin) {
    sendApiError(res, new ApiError(403, 'ADMIN_REQUIRED', 'Chỉ Admin được gửi lời mời thành viên.'));
    return;
  }
  next();
}

export function identityToUser(identity: ApiIdentity): UserAccount {
  return {
    id: identity.uid, name: identity.displayName, email: identity.email,
    role: identity.role, departmentId: identity.departmentId, managerId: identity.managerId,
    title: identity.title, avatarUrl: identity.photoUrl, phone: '', status: 'ACTIVE',
    commissionRate: 0, lastLoginAt: '', mfaEnabled: false,
  };
}
