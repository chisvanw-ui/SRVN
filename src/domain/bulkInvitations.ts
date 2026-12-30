import type { Language } from './types';
import { inviteDocumentId, isValidInviteEmail, normalizeInviteEmail, type InviteRole } from './invitationPolicy';

export const MAX_BULK_INVITATIONS = 30;
export const MAX_BULK_INVITE_INPUT_LENGTH = 20_000;

export type BulkInviteValidation = 'VALID' | 'DUPLICATE' | 'INVALID';
export type BulkInviteIssue = 'FORMAT' | 'EMAIL' | 'NAME' | 'DUPLICATE_EMAIL' | 'EXISTING_INVITE' | 'EXISTING_ACCOUNT' | 'ID_COLLISION';

export interface BulkInviteRow {
  lineNumber: number;
  raw: string;
  email: string;
  displayName: string;
  validation: BulkInviteValidation;
  issue?: BulkInviteIssue;
  duplicateOf?: number;
}

export interface BulkInviteSettings {
  role: InviteRole;
  departmentId: string;
  managerId?: string;
  expiresInDays: number;
  note?: string;
}

export interface BulkInvitePreview {
  rows: BulkInviteRow[];
  validCount: number;
  duplicateCount: number;
  invalidCount: number;
  overLimit: boolean;
  inputTooLong: boolean;
}

function splitContact(line: string): { email: string; displayName: string } | null {
  if (line.includes('\t')) {
    const columns = line.split('\t').map((value) => value.trim());
    if (columns.length !== 2) return null;
    return { displayName: columns[0], email: columns[1] };
  }
  if (/[<>]/.test(line)) {
    const match = /^(.*?)\s*<([^<>]+)>$/.exec(line);
    if (!match) return null;
    let displayName = match[1].trim();
    if (displayName.startsWith('"') && displayName.endsWith('"')) displayName = displayName.slice(1, -1).trim();
    return { displayName, email: match[2].trim() };
  }
  return { displayName: '', email: line };
}

/** Parse one person per line. Existing records are preview-only exclusions; the write transaction rechecks them. */
export function parseBulkInvitations(
  input: string,
  known: { inviteEmails?: readonly string[]; accountEmails?: readonly string[] } = {},
): BulkInvitePreview {
  const inviteEmails = new Set((known.inviteEmails || []).map(normalizeInviteEmail));
  const accountEmails = new Set((known.accountEmails || []).map(normalizeInviteEmail));
  const knownIds = new Map([...inviteEmails].map((email) => [inviteDocumentId(email), email]));
  const seenEmails = new Map<string, number>();
  const seenIds = new Map<string, string>();
  const rows: BulkInviteRow[] = [];

  input.split(/\r\n|\n|\r/).forEach((source, index) => {
    const raw = source.trim();
    if (!raw) return;
    const contact = splitContact(raw);
    const row: BulkInviteRow = {
      lineNumber: index + 1, raw,
      email: normalizeInviteEmail(contact?.email || ''), displayName: contact?.displayName || '',
      validation: 'VALID',
    };
    if (!contact) {
      row.validation = 'INVALID'; row.issue = 'FORMAT';
    } else if (!isValidInviteEmail(row.email) || /[<>,;"\u0000-\u001f\u007f]/.test(row.email)) {
      row.validation = 'INVALID'; row.issue = 'EMAIL';
    } else if (row.displayName.length > 120 || /[<>\u0000-\u001f\u007f]/.test(row.displayName)) {
      row.validation = 'INVALID'; row.issue = 'NAME';
    } else {
      const id = inviteDocumentId(row.email);
      const otherEmail = seenIds.get(id) || knownIds.get(id);
      if (seenEmails.has(row.email)) {
        row.validation = 'DUPLICATE'; row.issue = 'DUPLICATE_EMAIL'; row.duplicateOf = seenEmails.get(row.email);
      } else if (accountEmails.has(row.email)) {
        row.validation = 'DUPLICATE'; row.issue = 'EXISTING_ACCOUNT';
      } else if (inviteEmails.has(row.email)) {
        row.validation = 'DUPLICATE'; row.issue = 'EXISTING_INVITE';
      } else if (otherEmail && otherEmail !== row.email) {
        row.validation = 'INVALID'; row.issue = 'ID_COLLISION';
      }
      seenEmails.set(row.email, seenEmails.get(row.email) || row.lineNumber);
      if (!seenIds.has(id)) seenIds.set(id, row.email);
    }
    rows.push(row);
  });

  return {
    rows,
    validCount: rows.filter((row) => row.validation === 'VALID').length,
    duplicateCount: rows.filter((row) => row.validation === 'DUPLICATE').length,
    invalidCount: rows.filter((row) => row.validation === 'INVALID').length,
    overLimit: rows.length > MAX_BULK_INVITATIONS,
    inputTooLong: input.length > MAX_BULK_INVITE_INPUT_LENGTH,
  };
}

export function bulkInviteIssueMessage(row: BulkInviteRow, lang: Language): string {
  const messages: Record<BulkInviteIssue, Record<Language, string>> = {
    FORMAT: { vi: 'Mỗi dòng một email, Tên <email> hoặc hai cột Tên và Email từ Excel.', en: 'Use one email, Name <email>, or two Excel columns: Name and Email.' },
    EMAIL: { vi: 'Email không hợp lệ; mỗi dòng chỉ có một người nhận.', en: 'Invalid email; enter only one recipient per line.' },
    NAME: { vi: 'Tên tối đa 120 ký tự, không chứa ký tự điều khiển hoặc dấu < >.', en: 'Names may contain up to 120 characters, without control characters or < >.' },
    DUPLICATE_EMAIL: { vi: `Trùng email với dòng ${row.duplicateOf}.`, en: `Same email as line ${row.duplicateOf}.` },
    EXISTING_INVITE: { vi: 'Đã có lời mời. Quản lý bản hiện có trong danh sách bên dưới.', en: 'An invitation already exists. Manage it in the list below.' },
    EXISTING_ACCOUNT: { vi: 'Đã có tài khoản hoạt động/bị khóa. Quản lý hồ sơ hiện có.', en: 'An active or suspended account already exists. Manage its existing profile.' },
    ID_COLLISION: { vi: 'Email trùng mã lưu trữ với email khác. Liên hệ quản trị; không ghi đè bản cũ.', en: 'This email conflicts with another stored email ID. Contact your administrator; the existing record is preserved.' },
  };
  return row.issue ? messages[row.issue][lang] : lang === 'vi' ? 'Sẵn sàng tạo lời mời.' : 'Ready to create an invitation.';
}

export type BulkInviteResultStatus = 'READY' | 'SKIPPED' | 'CREATING' | 'CREATED' | 'FAILED';
export interface BulkInviteFailure { code: string; detail: string }
export interface BulkInviteResult<T> {
  row: BulkInviteRow;
  status: BulkInviteResultStatus;
  attempts: number;
  invite?: T;
  failure?: BulkInviteFailure;
}

export function prepareBulkInviteResults<T>(rows: readonly BulkInviteRow[]): BulkInviteResult<T>[] {
  return rows.map((row) => ({ row, status: row.validation === 'VALID' ? 'READY' : 'SKIPPED', attempts: 0 }));
}

function inviteFailure(error: unknown): BulkInviteFailure {
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : 'unknown';
  return { code, detail: (error instanceof Error ? error.message : String(error)).slice(0, 500) };
}

export function bulkInviteFailureMessage(failure: BulkInviteFailure | undefined, lang: Language): string {
  if (failure?.code === 'invite/already-exists') return lang === 'vi'
    ? 'Lời mời đã tồn tại trên cloud; bản cũ được giữ nguyên. Xem danh sách lời mời.'
    : 'An invitation already exists in the cloud; its original code was preserved. Check the invitation list.';
  if (/permission-denied|unauthenticated/.test(failure?.code || '')) return lang === 'vi'
    ? 'Không đủ quyền hoặc phiên đăng nhập hết hạn. Xác minh lại quyền Admin trước khi thử lại.'
    : 'Access was denied or the session expired. Recheck Admin access before retrying.';
  if (/unavailable|deadline-exceeded|network/.test(failure?.code || '')) return lang === 'vi'
    ? 'Chưa xác nhận được việc tạo trên cloud. Kiểm tra kết nối; lần thử lại không ghi đè lời mời đã có.'
    : 'Cloud creation is unconfirmed. Check the connection; retrying preserves any invitation already created.';
  return lang === 'vi'
    ? 'Chưa tạo được lời mời. Kiểm tra phân công/quyền và chi tiết lỗi trước khi thử lại.'
    : 'The invitation was not created. Check the assignment, access and error details before retrying.';
}

export interface BulkInviteRunOptions<T> {
  results: readonly BulkInviteResult<T>[];
  retryFailed: boolean;
  create: (row: BulkInviteRow) => Promise<T>;
  isCurrent: () => boolean;
  onProgress?: (results: BulkInviteResult<T>[], changed: BulkInviteResult<T>) => void;
}

/** Sequential writes preserve individual results, stop at session boundaries and never retry successes. */
export function createBulkInviteRunner<T>() {
  let running = false;
  return {
    get running() { return running; },
    async run(options: BulkInviteRunOptions<T>): Promise<{ started: boolean; interrupted: boolean; results: BulkInviteResult<T>[] }> {
      const results = options.results.map((result) => ({ ...result }));
      if (running) return { started: false, interrupted: false, results };
      if (results.length > MAX_BULK_INVITATIONS) throw new RangeError('A batch supports at most 30 rows.');
      running = true;
      try {
        for (let index = 0; index < results.length; index += 1) {
          if (!options.isCurrent()) return { started: true, interrupted: true, results };
          const current = results[index];
          const eligible = current.row.validation === 'VALID' && current.status === (options.retryFailed ? 'FAILED' : 'READY');
          if (!eligible) continue;
          const working: BulkInviteResult<T> = { row: current.row, status: 'CREATING', attempts: current.attempts + 1 };
          results[index] = working;
          options.onProgress?.([...results], working);
          if (!options.isCurrent()) return { started: true, interrupted: true, results };
          let completed: BulkInviteResult<T>;
          try {
            const invite = await options.create(current.row);
            completed = { ...working, status: 'CREATED', invite };
          } catch (error) {
            completed = { ...working, status: 'FAILED', failure: inviteFailure(error) };
          }
          results[index] = completed;
          if (!options.isCurrent()) return { started: true, interrupted: true, results };
          options.onProgress?.([...results], completed);
        }
        return { started: true, interrupted: false, results };
      } finally {
        running = false;
      }
    },
  };
}
