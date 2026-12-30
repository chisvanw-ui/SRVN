import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import { Timestamp } from 'firebase-admin/firestore';
import type { Request, Response } from 'express';
import { isValidManagerRole, ROLE_LABELS } from '../src/domain/rbac.ts';
import type { RoleId } from '../src/domain/types.ts';
import type { ApiIdentity } from './firebaseAuth.ts';
import { getServerDb } from './firebaseAdmin.ts';
import { ApiError, sendApiError } from './requestControl.ts';

export type DeliveryStatus = 'PENDING' | 'SENT' | 'FAILED' | 'UNKNOWN';
export type DeliveryKind = 'WORKSPACE' | 'INVITE';
export interface MailAttachment { filename: string; contentBase64: string; contentType: 'application/pdf'; }
export interface MailEnvelope { to: string[]; cc: string[]; bcc?: string[]; replyTo: string; subject: string; text: string; attachments?: MailAttachment[]; }
export interface MailReceipt { messageId: string; accepted: string[]; rejected: string[]; }
export interface DeliveryRecord {
  ownerId: string;
  kind: DeliveryKind;
  fingerprint: string;
  status: DeliveryStatus;
  createdAt: unknown;
  updatedAt: unknown;
  attempts: number;
  messageId?: string;
  accepted?: string[];
  rejected?: string[];
  errorCode?: string;
}

export interface DeliveryLedger {
  reserve(ownerId: string, key: string, fingerprint: string, kind: DeliveryKind): Promise<MailReceipt | null>;
  finish(ownerId: string, key: string, status: DeliveryStatus, receipt?: MailReceipt): Promise<void>;
  get(ownerId: string, key: string): Promise<DeliveryRecord | null>;
}

const EMAIL_RE = /^[^\s@<>(),;:"']+@[^\s@<>(),;:"']+\.[^\s@<>(),;:"']+$/;

export function validatePdfAttachments(input: unknown): MailAttachment[] {
  if (input === undefined || input === null) return [];
  if (!Array.isArray(input) || input.length > 5) throw new ApiError(400, 'INVALID_ATTACHMENT', 'Tối đa 5 tệp PDF đính kèm.');
  let total = 0;
  return input.map((value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ApiError(400, 'INVALID_ATTACHMENT', 'Tệp đính kèm không hợp lệ.');
    const att = value as Record<string, unknown>;
    if (Object.keys(att).some((key) => !['filename', 'contentBase64', 'contentType'].includes(key))) {
      throw new ApiError(400, 'INVALID_ATTACHMENT', 'Tệp đính kèm chỉ được truyền trực tiếp, không được dùng URL hoặc đường dẫn.');
    }
    const filename = typeof att.filename === 'string' ? att.filename.trim() : '';
    const content = typeof att.contentBase64 === 'string' ? att.contentBase64 : '';
    if (!filename || filename.length > 128 || /[\\/\x00-\x1f\x7f]/.test(filename) || !/\.pdf$/i.test(filename)
      || att.contentType !== 'application/pdf' || content.length > 11_184_812 || content.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(content)) {
      throw new ApiError(400, 'INVALID_ATTACHMENT', 'Tên, định dạng hoặc dữ liệu PDF không hợp lệ.');
    }
    const bytes = Buffer.from(content, 'base64');
    total += bytes.length;
    if (bytes.length < 8 || bytes.subarray(0, 5).toString('ascii') !== '%PDF-' || bytes.toString('base64') !== content || total > 8 * 1024 * 1024) {
      throw new ApiError(400, 'INVALID_ATTACHMENT', 'Chỉ hỗ trợ tệp PDF, tổng dung lượng tối đa 8 MiB.');
    }
    return { filename, contentBase64: content, contentType: 'application/pdf' as const };
  });
}

function recipients(input: unknown, required: boolean): string[] {
  const raw = Array.isArray(input) ? input : typeof input === 'string' ? input.split(/[,;\s]+/).filter(Boolean) : [];
  if (raw.some((value) => typeof value !== 'string' || !EMAIL_RE.test(value.trim()) || value.length > 254)) {
    throw new ApiError(400, 'INVALID_RECIPIENT', 'Có địa chỉ email không hợp lệ. Vui lòng kiểm tra toàn bộ danh sách người nhận.');
  }
  const values = [...new Set((raw as string[]).map((value) => value.trim().toLowerCase()))];
  if ((required && !values.length) || values.length > 20) throw new ApiError(400, 'INVALID_RECIPIENT', 'Cần từ 1 đến 20 địa chỉ nhận hợp lệ.');
  return values;
}

export function validateMailEnvelope(body: Record<string, unknown>, identity: ApiIdentity): MailEnvelope {
  if (body.confirmed !== true) throw new ApiError(400, 'SEND_CONFIRMATION_REQUIRED', 'Vui lòng xác nhận người nhận và nội dung trước khi gửi.');
  const to = recipients(body.to, true);
  const cc = recipients(body.cc, false).filter((email) => !to.includes(email));
  const bcc = recipients(body.bcc, false).filter((email) => !to.includes(email) && !cc.includes(email));
  if (to.length + cc.length + bcc.length > 20) throw new ApiError(400, 'TOO_MANY_RECIPIENTS', 'Tối đa 20 người nhận cho mỗi email.');
  const subject = typeof body.subject === 'string' ? body.subject.trim() : '';
  const text = typeof body.body === 'string' ? body.body.trim() : '';
  if (!subject || subject.length > 220 || /[\r\n]/.test(subject)) throw new ApiError(400, 'INVALID_SUBJECT', 'Tiêu đề cần từ 1 đến 220 ký tự và không chứa xuống dòng.');
  if (!text || text.length > 40_000) throw new ApiError(400, 'INVALID_BODY', 'Nội dung email cần từ 1 đến 40.000 ký tự.');
  const replyTo = typeof body.replyTo === 'string' && body.replyTo.trim() ? body.replyTo.trim().toLowerCase() : identity.email;
  if (replyTo !== identity.email || !EMAIL_RE.test(replyTo)) throw new ApiError(403, 'INVALID_REPLY_TO', 'Địa chỉ trả lời phải là email của tài khoản đang đăng nhập.');
  const attachments = validatePdfAttachments(body.attachments);
  return { to, cc, bcc, replyTo, subject, text, ...(attachments.length ? { attachments } : {}) };
}

export function idempotencyKey(req: Request): string {
  const key = req.header('Idempotency-Key') || '';
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(key)) throw new ApiError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'Yêu cầu gửi cần mã Idempotency-Key hợp lệ.');
  return key;
}

function ledgerId(ownerId: string, key: string): string {
  return crypto.createHash('sha256').update(`${ownerId}\n${key}`).digest('hex');
}

function timestampMs(value: unknown): number {
  if (value && typeof (value as { toMillis?: unknown }).toMillis === 'function') return (value as { toMillis(): number }).toMillis();
  if (typeof value === 'string') return Date.parse(value);
  return NaN;
}

export function existingDelivery(record: DeliveryRecord, fingerprint: string): MailReceipt | null {
  if (record.fingerprint !== fingerprint) throw new ApiError(409, 'KEY_CONFLICT', 'Mã gửi đã được dùng cho nội dung khác. Vui lòng kiểm tra lại bản nháp.');
  if (record.status === 'SENT') return { messageId: record.messageId || '', accepted: record.accepted || [], rejected: record.rejected || [] };
  if (record.status === 'FAILED') return null; // definite pre-delivery failure may be retried with the same content/key
  if (record.status === 'PENDING' && Date.now() - timestampMs(record.updatedAt) < 120_000) {
    throw new ApiError(409, 'DELIVERY_PENDING', 'Email đang được xử lý. Vui lòng kiểm tra trạng thái trước khi thử lại.', { deliveryState: 'PENDING' });
  }
  throw new ApiError(409, 'DELIVERY_UNKNOWN', 'Chưa xác định được kết quả gửi. Hãy kiểm tra hộp thư/nhật ký SMTP trước khi gửi lại để tránh trùng email.', { deliveryState: 'UNKNOWN' });
}

export class FirestoreDeliveryLedger implements DeliveryLedger {
  async reserve(ownerId: string, key: string, fingerprint: string, kind: DeliveryKind): Promise<MailReceipt | null> {
    const db = getServerDb();
    const ref = db.doc(`email_deliveries/${ledgerId(ownerId, key)}`);
    return db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(ref);
      const old = snapshot.exists ? snapshot.data() as DeliveryRecord : null;
      if (old) {
        const receipt = existingDelivery(old, fingerprint);
        if (receipt) return receipt;
      }
      const now = Timestamp.now();
      transaction.set(ref, {
        ownerId, kind, fingerprint, status: 'PENDING',
        createdAt: old?.createdAt || now, updatedAt: now, attempts: (old?.attempts || 0) + 1,
      });
      return null;
    });
  }

  async finish(ownerId: string, key: string, status: DeliveryStatus, receipt?: MailReceipt): Promise<void> {
    await getServerDb().doc(`email_deliveries/${ledgerId(ownerId, key)}`).update({
      status, updatedAt: Timestamp.now(), ...(receipt || {}),
      ...(status === 'UNKNOWN' ? { errorCode: 'DELIVERY_UNKNOWN' } : {}),
    });
  }

  async get(ownerId: string, key: string): Promise<DeliveryRecord | null> {
    const snapshot = await getServerDb().doc(`email_deliveries/${ledgerId(ownerId, key)}`).get();
    if (!snapshot.exists) return null;
    const value = snapshot.data() as DeliveryRecord;
    return value.ownerId === ownerId ? value : null;
  }
}

export function smtpConfigured(): boolean {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS && (process.env.SMTP_FROM || process.env.SMTP_USER));
}

async function deliverSmtp(envelope: MailEnvelope): Promise<MailReceipt> {
  const port = Number(process.env.SMTP_PORT || 587);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new ApiError(503, 'SMTP_CONFIG_INVALID', 'Cấu hình cổng SMTP không hợp lệ.');
  const secure = process.env.SMTP_SECURE === 'true' || port === 465;
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST, port, secure,
    requireTLS: !secure && (process.env.NODE_ENV === 'production' || process.env.SMTP_REQUIRE_TLS !== 'false'),
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000,
  });
  try {
    const from = String(process.env.SMTP_FROM || process.env.SMTP_USER || '').replace(/[\r\n]/g, '').trim();
    const { attachments, ...message } = envelope;
    const info = await transporter.sendMail({
      from, ...message,
      attachments: attachments?.map((att) => ({ filename: att.filename, content: Buffer.from(att.contentBase64, 'base64'), contentType: 'application/pdf' })),
      disableFileAccess: true, disableUrlAccess: true,
    });
    const accepted = (info.accepted || []).map(String);
    const rejected = (info.rejected || []).map(String);
    if (!accepted.length) throw new ApiError(502, 'SMTP_REJECTED', 'Máy chủ SMTP từ chối toàn bộ người nhận.', { deliveryState: 'FAILED' });
    return { messageId: String(info.messageId || ''), accepted, rejected };
  } finally {
    transporter.close();
  }
}

export interface MailDependencies {
  ledger: DeliveryLedger;
  configured(): boolean;
  deliver(envelope: MailEnvelope): Promise<MailReceipt>;
}
const defaultDependencies: MailDependencies = { ledger: new FirestoreDeliveryLedger(), configured: smtpConfigured, deliver: deliverSmtp };

export async function sendMailOnce(
  input: { ownerId: string; key: string; kind: DeliveryKind; envelope: MailEnvelope },
  deps: MailDependencies = defaultDependencies,
): Promise<MailReceipt & { duplicate: boolean; deliveryState: 'SENT'; configured: true; ok: true }> {
  if (!deps.configured()) throw new ApiError(503, 'SMTP_NOT_CONFIGURED', 'Máy chủ SMTP chưa được cấu hình. Email chưa được gửi.', { configured: false });
  const fingerprint = crypto.createHash('sha256').update(JSON.stringify({ kind: input.kind, ...input.envelope })).digest('hex');
  const existing = await deps.ledger.reserve(input.ownerId, input.key, fingerprint, input.kind);
  if (existing) return { ok: true, configured: true, ...existing, duplicate: true, deliveryState: 'SENT' };
  let receipt: MailReceipt;
  try {
    receipt = await deps.deliver(input.envelope);
  } catch (error) {
    const code = String((error as { code?: unknown })?.code || '');
    // Only errors known to occur before SMTP acceptance are safe to retry.
    const failed = error instanceof ApiError && ['SMTP_CONFIG_INVALID', 'SMTP_REJECTED'].includes(error.code) || code === 'EAUTH' || code === 'EENVELOPE';
    try { await deps.ledger.finish(input.ownerId, input.key, failed ? 'FAILED' : 'UNKNOWN'); } catch { /* reservation remains fail-closed */ }
    throw new ApiError(failed ? 502 : 409, failed ? 'SMTP_REJECTED' : 'DELIVERY_UNKNOWN', failed
      ? 'Email chưa được máy chủ SMTP chấp nhận. Kiểm tra cấu hình/người nhận rồi thử lại.'
      : 'Chưa xác định được kết quả gửi. Kiểm tra nhật ký SMTP trước khi gửi lại để tránh trùng email.',
    { configured: true, deliveryState: failed ? 'FAILED' : 'UNKNOWN' });
  }
  try { await deps.ledger.finish(input.ownerId, input.key, 'SENT', receipt); }
  catch {
    throw new ApiError(409, 'DELIVERY_UNKNOWN', 'SMTP đã chấp nhận email nhưng chưa lưu được xác nhận. Không gửi lại trước khi kiểm tra nhật ký SMTP.', { configured: true, deliveryState: 'UNKNOWN' });
  }
  return { ok: true, configured: true, ...receipt, duplicate: false, deliveryState: 'SENT' };
}

export function inviteEnvelope(invite: Record<string, unknown>, identity: ApiIdentity, lang: 'vi' | 'en', appUrl = process.env.APP_URL): MailEnvelope {
  const email = String(invite.email || '').trim().toLowerCase();
  const expiresMs = timestampMs(invite.expiresAt);
  const role = invite.role as RoleId;
  if (invite.status !== 'PENDING' || !Number.isFinite(expiresMs) || expiresMs <= Date.now() || role === 'super_admin'
    || !Object.prototype.hasOwnProperty.call(ROLE_LABELS, role) || !EMAIL_RE.test(email)) {
    throw new ApiError(409, 'INVITE_INVALID', 'Lời mời đã hết hạn, đã sử dụng, bị thu hồi hoặc không hợp lệ.');
  }
  const code = String(invite.inviteCode || '');
  if (!/^SR-[A-Z0-9]{6,64}$/.test(code)) throw new ApiError(409, 'INVITE_INVALID', 'Mã lời mời không hợp lệ.');
  let url: URL;
  try {
    url = new URL(appUrl || '');
    if (url.username || url.password || (url.protocol !== 'https:' && !(process.env.NODE_ENV !== 'production' && url.protocol === 'http:'))) throw new Error('Invalid URL');
  } catch { throw new ApiError(503, 'APP_URL_INVALID', 'Cần cấu hình APP_URL hợp lệ trước khi gửi lời mời.'); }
  url.search = '';
  url.hash = '';
  url.searchParams.set('invite', code);
  const roleLabel = ROLE_LABELS[role][lang];
  const expiry = new Date(expiresMs).toISOString();
  const name = String(invite.displayName || email).replace(/[\r\n]/g, ' ').slice(0, 120);
  const text = lang === 'vi'
    ? `Chào ${name},\n\n${identity.displayName} mời bạn tham gia Sunrise Business OS.\nVai trò: ${roleLabel}\nBộ phận: ${String(invite.departmentId || '')}\n\nMở đường dẫn: ${url.toString()}\nĐăng nhập bằng Google hoặc Email/Mật khẩu đã xác minh, với đúng email: ${email}\nMã lời mời: ${code}\nHết hạn: ${expiry}\n\nLời mời chỉ có hiệu lực với email trên sau khi email được xác minh. Không chuyển tiếp mã mời.\n\nSunrise Business OS`
    : `Hello ${name},\n\n${identity.displayName} invited you to Sunrise Business OS.\nRole: ${roleLabel}\nDepartment: ${String(invite.departmentId || '')}\n\nOpen: ${url.toString()}\nSign in with Google or verified Email/Password using: ${email}\nInvitation code: ${code}\nExpires: ${expiry}\n\nThis invitation is bound to the verified email above. Please do not forward it.\n\nSunrise Business OS`;
  return { to: [email], cc: [], replyTo: identity.email, subject: lang === 'vi' ? 'Lời mời tham gia Sunrise Business OS' : 'Invitation to Sunrise Business OS', text };
}

export async function validateInviteManager(
  invite: Record<string, unknown>,
  loadManager: (uid: string) => Promise<Record<string, unknown> | null> = async (uid) => {
    const snapshot = await getServerDb().doc(`users/${uid}`).get();
    return snapshot.exists ? snapshot.data() || null : null;
  },
): Promise<void> {
  const role = invite.role as RoleId;
  if (typeof role !== 'string' || role === 'super_admin' || !Object.prototype.hasOwnProperty.call(ROLE_LABELS, role)) {
    throw new ApiError(409, 'INVITE_INVALID', 'Vai trò trong lời mời không hợp lệ.');
  }
  if (invite.managerId === undefined || invite.managerId === '') return;
  const invalid = () => new ApiError(409, 'INVITE_MANAGER_INVALID', 'Quản lý trong lời mời không còn hợp lệ. Hãy tạo lại lời mời với quản lý đang hoạt động đúng cấp.');
  if (typeof invite.managerId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(invite.managerId)) throw invalid();
  let manager: Record<string, unknown> | null;
  try { manager = await loadManager(invite.managerId); }
  catch { throw new ApiError(503, 'INVITE_MANAGER_UNAVAILABLE', 'Chưa xác minh được quản lý hiện tại; email chưa được gửi. Vui lòng thử lại.'); }
  if (!manager || manager.uid !== invite.managerId || manager.status !== 'ACTIVE' || !isValidManagerRole(role, manager.role as RoleId)) {
    throw invalid();
  }
}

export async function handleWorkspaceEmail(req: Request, res: Response): Promise<void> {
  try {
    const identity = req.apiIdentity!;
    const envelope = validateMailEnvelope(req.body || {}, identity);
    res.json(await sendMailOnce({ ownerId: identity.uid, key: idempotencyKey(req), kind: 'WORKSPACE', envelope }));
  } catch (error) { sendApiError(res, error); }
}

export async function handleInviteEmail(req: Request, res: Response): Promise<void> {
  try {
    const inviteId = String(req.params.inviteId || '');
    if (!/^[A-Za-z0-9_.@+-]{1,128}$/.test(inviteId)) throw new ApiError(400, 'INVITE_INVALID', 'Mã lời mời không hợp lệ.');
    const key = idempotencyKey(req);
    const snap = await getServerDb().doc(`invites/${inviteId}`).get();
    if (!snap.exists) throw new ApiError(404, 'INVITE_NOT_FOUND', 'Không tìm thấy lời mời.');
    const invite = snap.data()!;
    const envelope = inviteEnvelope(invite, req.apiIdentity!, req.body?.lang === 'en' ? 'en' : 'vi');
    await validateInviteManager(invite);
    res.json(await sendMailOnce({ ownerId: req.apiIdentity!.uid, key, kind: 'INVITE', envelope }));
  } catch (error) { sendApiError(res, error); }
}

export async function handleDeliveryStatus(req: Request, res: Response): Promise<void> {
  try {
    const key = String(req.params.key || '');
    if (!/^[A-Za-z0-9_-]{16,128}$/.test(key)) throw new ApiError(400, 'INVALID_KEY', 'Mã gửi không hợp lệ.');
    const value = await defaultDependencies.ledger.get(req.apiIdentity!.uid, key);
    if (!value) throw new ApiError(404, 'DELIVERY_NOT_FOUND', 'Chưa có yêu cầu gửi với mã này.');
    const status = value.status === 'PENDING' && Date.now() - timestampMs(value.updatedAt) >= 120_000 ? 'UNKNOWN' : value.status;
    res.json({ ok: true, deliveryState: status, messageId: value.messageId || '', accepted: value.accepted || [], rejected: value.rejected || [] });
  } catch (error) { sendApiError(res, error); }
}
