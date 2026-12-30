import type { Language, RoleId } from './types';

export type InviteRole = Exclude<RoleId, 'super_admin'>;
export type InviteStatus = 'PENDING' | 'ACCEPTED' | 'REVOKED';
export const INVITE_ROLES: readonly InviteRole[] = [
  'executive_director', 'sales_manager', 'sales_executive', 'pricing_ops', 'finance_controller',
];

export function normalizeInviteEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidInviteEmail(email: string): boolean {
  const normalized = normalizeInviteEmail(email);
  return normalized.length <= 200 && /^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(normalized);
}

/** Keep existing document IDs compatible. Creation rejects collisions instead of overwriting another email. */
export function inviteDocumentId(email: string): string {
  return `inv_${normalizeInviteEmail(email).replace(/[^a-z0-9]/g, '_')}`.slice(0, 128);
}

export function inviteExpiryMillis(value: unknown): number | null {
  try {
    let milliseconds: number;
    if (typeof value === 'string') {
      milliseconds = Date.parse(value);
    } else if (value && typeof value === 'object' && 'toMillis' in value && typeof value.toMillis === 'function') {
      milliseconds = value.toMillis();
    } else {
      return null;
    }
    return Number.isFinite(milliseconds) ? milliseconds : null;
  } catch {
    return null;
  }
}

/** Missing or malformed expiry must never create an unlimited invitation. */
export function invitationExpired(invite: { expiresAt?: unknown }, now = Date.now()): boolean {
  const expiresAt = inviteExpiryMillis(invite.expiresAt);
  return expiresAt === null || expiresAt <= now;
}

export type InviteAcceptanceError =
  | 'EMAIL_UNVERIFIED'
  | 'EMAIL_MISMATCH'
  | 'INVITE_UNAVAILABLE'
  | 'INVITE_EXPIRED'
  | 'CODE_MISMATCH'
  | 'ROLE_INVALID'
  | 'ACCOUNT_EXISTS';

export interface AcceptableInvite {
  email: string;
  inviteCode: string;
  status: string;
  role: string;
  expiresAt?: unknown;
}

export function validateInviteAcceptance(input: {
  invite: AcceptableInvite;
  email: string | null;
  emailVerified: boolean;
  inviteCode: string;
  existingAccountStatus?: string | null;
  now?: number;
}): { ok: true } | { ok: false; code: InviteAcceptanceError } {
  if (!input.emailVerified) return { ok: false, code: 'EMAIL_UNVERIFIED' };
  if (!input.email || !isValidInviteEmail(input.email) || normalizeInviteEmail(input.email) !== normalizeInviteEmail(input.invite.email)) {
    return { ok: false, code: 'EMAIL_MISMATCH' };
  }
  if (input.invite.status !== 'PENDING') return { ok: false, code: 'INVITE_UNAVAILABLE' };
  if (invitationExpired(input.invite, input.now)) return { ok: false, code: 'INVITE_EXPIRED' };
  if (!input.inviteCode.trim() || input.inviteCode.trim().toUpperCase() !== input.invite.inviteCode.toUpperCase()) {
    return { ok: false, code: 'CODE_MISMATCH' };
  }
  if (!INVITE_ROLES.includes(input.invite.role as InviteRole)) return { ok: false, code: 'ROLE_INVALID' };
  if (input.existingAccountStatus && input.existingAccountStatus !== 'PENDING') {
    return { ok: false, code: 'ACCOUNT_EXISTS' };
  }
  return { ok: true };
}

export function inviteAcceptanceMessage(code: InviteAcceptanceError, lang: Language = 'vi'): string {
  const messages: Record<InviteAcceptanceError, Record<Language, string>> = {
    EMAIL_UNVERIFIED: { vi: 'Vui lòng xác minh email trước khi nhận lời mời.', en: 'Verify your email before accepting this invitation.' },
    EMAIL_MISMATCH: { vi: 'Hãy đăng nhập đúng email công ty được mời.', en: 'Sign in with the company email this invitation was issued to.' },
    INVITE_UNAVAILABLE: { vi: 'Lời mời đã được sử dụng hoặc thu hồi. Vui lòng liên hệ Admin.', en: 'This invitation has been used or revoked. Contact your Admin.' },
    INVITE_EXPIRED: { vi: 'Lời mời đã hết hạn hoặc không có hạn dùng hợp lệ. Vui lòng nhờ Admin cấp lại.', en: 'This invitation has expired or has no valid expiry. Ask your Admin to renew it.' },
    CODE_MISMATCH: { vi: 'Mã lời mời không khớp. Hãy dùng đường dẫn hoặc mã mới nhất từ Admin.', en: 'The invitation code does not match. Use the latest link or code from your Admin.' },
    ROLE_INVALID: { vi: 'Vai trò trong lời mời không hợp lệ. Vui lòng liên hệ Admin.', en: 'The invitation role is invalid. Contact your Admin.' },
    ACCOUNT_EXISTS: { vi: 'Tài khoản đã được cấp quyền hoặc bị khóa. Admin cần quản lý quyền trên hồ sơ hiện có.', en: 'This account is already active or suspended. An Admin must manage its existing profile.' },
  };
  return messages[code][lang];
}

export function createInviteCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(10);
  globalThis.crypto.getRandomValues(bytes);
  return `SR-${Array.from(bytes, (byte) => alphabet[byte & 31]).join('')}`;
}

export function buildCompanyInviteLink(origin: string, inviteCode: string): string {
  const url = new URL('/', origin);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) {
    throw new Error('Đường dẫn mời cần HTTPS hoặc localhost.');
  }
  url.searchParams.set('invite', inviteCode);
  return url.toString();
}
