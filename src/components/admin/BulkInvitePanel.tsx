import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Copy, Loader2, RefreshCw, Users } from 'lucide-react';
import type { Language, RoleId } from '../../domain/types';
import { ROLE_LABELS, isValidManagerRole } from '../../domain/rbac';
import { buildCompanyInviteLink, invitationExpired, inviteExpiryMillis, INVITE_ROLES } from '../../domain/invitationPolicy';
import {
  MAX_BULK_INVITATIONS, MAX_BULK_INVITE_INPUT_LENGTH,
  bulkInviteFailureMessage, bulkInviteIssueMessage, createBulkInviteRunner,
  parseBulkInvitations, prepareBulkInviteResults,
  type BulkInviteResult, type BulkInviteRow, type BulkInviteSettings,
} from '../../domain/bulkInvitations';
import type { CloudUserInvite } from '../../lib/cloudStore';
import { PrimaryButton, SecondaryButton, StatusText } from '../ui/GlassPrimitives';

export interface BulkInviteDirectoryEntry {
  uid: string;
  email?: string;
  displayName: string;
  role: RoleId;
  status: string;
}

export interface BulkInvitePanelProps {
  lang: Language;
  actorId: string;
  canManage: boolean;
  disabled?: boolean;
  settings: BulkInviteSettings;
  departmentName: string;
  directory: readonly BulkInviteDirectoryEntry[];
  existingInvites: readonly CloudUserInvite[];
  /** Must check the live authentication session, not just props from an older render. */
  isSessionCurrent: () => boolean;
  /** The production adapter uses createAdminInvite with rejectExisting: true. */
  createInvite: (row: BulkInviteRow, settings: BulkInviteSettings) => Promise<CloudUserInvite>;
  onCreated?: (invite: CloudUserInvite) => void;
  onBusyChange?: (busy: boolean) => void;
}

export const BulkInvitePanel: React.FC<BulkInvitePanelProps> = ({
  lang, actorId, canManage, disabled = false, settings, departmentName,
  directory, existingInvites, isSessionCurrent, createInvite, onCreated, onBusyChange,
}) => {
  const [input, setInput] = useState('');
  const [results, setResults] = useState<BulkInviteResult<CloudUserInvite>[] | null>(null);
  const [running, setRunning] = useState(false);
  const [notice, setNotice] = useState<{ vi: string; en: string; warning?: boolean } | null>(null);
  const [copyFallback, setCopyFallback] = useState('');
  const [draftOwner, setDraftOwner] = useState(actorId);
  const runnerRef = useRef(createBulkInviteRunner<CloudUserInvite>());
  const reportedIdsRef = useRef(new Set<string>());
  const sessionRef = useRef({ mounted: false, actorId, canManage, generation: 0 });
  if (sessionRef.current.actorId !== actorId || sessionRef.current.canManage !== canManage) {
    sessionRef.current.actorId = actorId;
    sessionRef.current.canManage = canManage;
    sessionRef.current.generation += 1;
  }
  useEffect(() => {
    sessionRef.current.mounted = true;
    return () => { sessionRef.current.mounted = false; sessionRef.current.generation += 1; };
  }, []);
  useEffect(() => {
    if (draftOwner === actorId && canManage) return;
    setInput(''); setResults(null); setNotice(null); setCopyFallback(''); setRunning(false);
    reportedIdsRef.current.clear();
    runnerRef.current = createBulkInviteRunner<CloudUserInvite>();
    setDraftOwner(actorId);
  }, [actorId, canManage, draftOwner]);
  useEffect(() => { onBusyChange?.(running); }, [running, onBusyChange]);

  const preview = useMemo(() => parseBulkInvitations(input, {
    inviteEmails: existingInvites.map((invite) => invite.email),
    accountEmails: directory.filter((user) => user.status !== 'PENDING' && user.email).map((user) => user.email!),
  }), [input, existingInvites, directory]);
  const shownResults = results || prepareBulkInviteResults<CloudUserInvite>(preview.rows);
  const createdCount = shownResults.filter((result) => result.status === 'CREATED').length;
  const failedCount = shownResults.filter((result) => result.status === 'FAILED').length;
  const skippedCount = shownResults.filter((result) => result.status === 'SKIPPED').length;
  const manager = settings.managerId ? directory.find((user) => user.uid === settings.managerId) : undefined;
  const settingsValid = INVITE_ROLES.includes(settings.role) && /^[a-zA-Z0-9_\-]{1,64}$/.test(settings.departmentId) &&
    Number.isInteger(settings.expiresInDays) && settings.expiresInDays >= 1 && settings.expiresInDays <= 30 &&
    (!settings.managerId || !!manager && manager.status === 'ACTIVE' && isValidManagerRole(settings.role, manager.role));

  const captureSession = () => {
    const generation = sessionRef.current.generation;
    const currentActor = actorId;
    return () => sessionRef.current.mounted && sessionRef.current.generation === generation &&
      sessionRef.current.actorId === currentActor && sessionRef.current.canManage && isSessionCurrent();
  };

  const handleRun = async (retryFailed: boolean) => {
    if (disabled || !canManage || runnerRef.current.running || !settingsValid) return;
    if (!retryFailed && (preview.overLimit || preview.inputTooLong || !preview.validCount)) return;
    if (retryFailed && (!results || !failedCount)) return;
    const isCurrent = captureSession();
    if (!isCurrent()) return;
    const selection = { ...settings };
    const source = retryFailed ? results! : prepareBulkInviteResults<CloudUserInvite>(preview.rows);
    setResults(source);
    setRunning(true);
    setNotice(null);
    setCopyFallback('');
    try {
      const outcome = await runnerRef.current.run({
        results: source, retryFailed, isCurrent,
        create: (row) => createInvite(row, selection),
        onProgress: (next, changed) => {
          if (!isCurrent()) return;
          setResults(next);
          if (changed.status === 'CREATED' && changed.invite && !reportedIdsRef.current.has(changed.invite.inviteId)) {
            reportedIdsRef.current.add(changed.invite.inviteId);
            try { onCreated?.(changed.invite); } catch { /* A UI observer cannot make a committed invitation retryable. */ }
          }
        },
      });
      if (!isCurrent()) return;
      setResults(outcome.results);
      const created = outcome.results.filter((result) => result.status === 'CREATED').length;
      const failed = outcome.results.filter((result) => result.status === 'FAILED').length;
      setNotice({
        vi: `Đã tạo ${created} lời mời${failed ? `; ${failed} dòng chưa tạo được` : ''}. Chưa gửi email. Sao chép liên kết để chia sẻ, hoặc dùng nút Gửi email ở danh sách lời mời.`,
        en: `Created ${created} invitations${failed ? `; ${failed} rows could not be created` : ''}. No email was sent. Copy the links to share them, or use Send Email in the invitation list.`,
        warning: failed > 0,
      });
    } catch {
      if (isCurrent()) setNotice({
        vi: 'Đợt tạo đã dừng. Những lời mời đã xác nhận vẫn được giữ. Kiểm tra kết quả từng dòng trước khi thử lại.',
        en: 'The batch stopped. Confirmed invitations were preserved. Check each row before retrying.', warning: true,
      });
    } finally {
      if (isCurrent()) setRunning(false);
    }
  };

  const copyableInvite = (result: BulkInviteResult<CloudUserInvite>) => {
    if (result.status !== 'CREATED' || !result.invite) return null;
    const latest = existingInvites.find((invite) => invite.inviteId === result.invite!.inviteId) || result.invite;
    return latest.status === 'PENDING' && latest.inviteCode === result.invite.inviteCode && !invitationExpired(latest) ? latest : null;
  };
  const copyableResults = shownResults.filter((result) => copyableInvite(result));

  const handleCopy = async (selected: BulkInviteResult<CloudUserInvite>[]) => {
    const isCurrent = captureSession();
    if (!isCurrent()) return;
    const invitations = selected.map(copyableInvite).filter((invite): invite is CloudUserInvite => invite !== null);
    if (!invitations.length) return;
    const content = invitations.map((invite) => {
      let link: string;
      try { link = buildCompanyInviteLink(window.location.origin, invite.inviteCode); }
      catch { link = `/?invite=${encodeURIComponent(invite.inviteCode)}`; }
      const expiry = inviteExpiryMillis(invite.expiresAt);
      return [
        `${invite.displayName || invite.email} <${invite.email}>`,
        `${lang === 'vi' ? 'Vai trò' : 'Role'}: ${ROLE_LABELS[invite.role]?.[lang] || invite.role}`,
        `${lang === 'vi' ? 'Liên kết' : 'Link'}: ${link}`,
        `${lang === 'vi' ? 'Mã mời' : 'Invite code'}: ${invite.inviteCode}`,
        `${lang === 'vi' ? 'Hết hạn' : 'Expires'}: ${expiry === null ? '—' : new Date(expiry).toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-GB')}`,
      ].join('\n');
    }).join('\n\n');
    try {
      await navigator.clipboard.writeText(content);
      if (isCurrent()) {
        setCopyFallback('');
        setNotice({ vi: `Đã sao chép ${invitations.length} liên kết mời.`, en: `Copied ${invitations.length} invitation links.` });
      }
    } catch {
      if (isCurrent()) {
        setCopyFallback(content);
        setNotice({ vi: 'Trình duyệt chưa cho phép clipboard. Chọn và sao chép nội dung bên dưới.', en: 'Clipboard access is unavailable. Select and copy the text below.', warning: true });
      }
    }
  };

  const reset = () => {
    if (runnerRef.current.running) return;
    setInput(''); setResults(null); setNotice(null); setCopyFallback(''); reportedIdsRef.current.clear();
  };

  if (!canManage || draftOwner !== actorId) return null;
  return (
    <section aria-label={lang === 'vi' ? 'Mời nhiều thành viên' : 'Invite multiple members'} className="rounded-2xl border border-blue-200/70 bg-blue-50/40 p-3 sm:p-4 dark:border-blue-900 dark:bg-blue-950/15 space-y-3" data-testid="bulk-invite-panel">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h4 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2"><Users className="h-4 w-4 text-blue-600" />{lang === 'vi' ? 'Mời nhiều thành viên từ danh sách' : 'Invite multiple members from a list'}</h4>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">{lang === 'vi' ? `Mỗi dòng một người, tối đa ${MAX_BULK_INVITATIONS} dòng. Xem trước rồi chủ động tạo; không tự gửi email.` : `One person per line, up to ${MAX_BULK_INVITATIONS} rows. Preview and explicitly create invitations; email is not sent automatically.`}</p>
        </div>
        {results && <SecondaryButton size="sm" type="button" disabled={running} onClick={reset}>{lang === 'vi' ? 'Nhập danh sách mới' : 'Start a new list'}</SecondaryButton>}
      </div>

      <div className="text-xs text-slate-700 dark:text-slate-300 space-y-1" data-testid="bulk-invite-settings">
        <p><strong>{lang === 'vi' ? 'Áp dụng cho lượt tạo tiếp theo: ' : 'Applies to the next creation attempt: '}</strong>{ROLE_LABELS[settings.role]?.[lang] || settings.role} · {departmentName || settings.departmentId} · {manager?.displayName || (lang === 'vi' ? 'Chưa phân team' : 'Unassigned')} · {settings.expiresInDays} {lang === 'vi' ? 'ngày' : 'days'}</p>
        <p>{lang === 'vi' ? 'Dùng vai trò, phòng ban, quản lý và hạn dùng đã chọn ở phía trên. Thử lại chỉ xử lý dòng thất bại; lời mời đã có được giữ nguyên.' : 'Uses the role, department, manager and expiry selected above. Retry processes only failed rows; existing invitations are preserved.'}</p>
      </div>
      {!settingsValid && <p role="alert" className="text-xs text-rose-700 dark:text-rose-300">{lang === 'vi' ? 'Chọn vai trò hợp lệ (không phải Admin), phòng ban, hạn dùng và quản lý đang hoạt động đúng cấp trước khi tạo.' : 'Choose a valid non-Admin role, department, expiry and active manager of the correct tier before creating invitations.'}</p>}

      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
        {lang === 'vi' ? 'Danh sách email' : 'Email list'}
        <textarea rows={5} value={input} onChange={(event) => setInput(event.target.value)} readOnly={running || results !== null} disabled={disabled && results === null}
          maxLength={MAX_BULK_INVITE_INPUT_LENGTH} data-testid="bulk-invite-input"
          placeholder={'sale@example.com\nNguyễn An <an@example.com>\nTrần Bình\tbinh@example.com'}
          className="mt-1 block w-full resize-y rounded-xl border border-slate-300 bg-white p-3 font-mono text-xs leading-relaxed dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 read-only:opacity-70" />
      </label>
      <p className="text-[11px] text-slate-500 dark:text-slate-400">{lang === 'vi' ? 'Hỗ trợ email thuần, Tên <email>, hoặc hai cột Tên + Email được dán từ Excel. Dòng trống được bỏ qua.' : 'Accepts plain emails, Name <email>, or Name + Email columns pasted from Excel. Blank lines are ignored.'}</p>
      {!results && (preview.overLimit || preview.inputTooLong) && <p role="alert" className="text-xs font-semibold text-rose-700 dark:text-rose-300">{lang === 'vi' ? `Danh sách vượt giới hạn. Chia thành các đợt tối đa ${MAX_BULK_INVITATIONS} dòng trước khi tạo.` : `The list exceeds the limit. Split it into batches of at most ${MAX_BULK_INVITATIONS} rows before creating invitations.`}</p>}

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs" aria-live="polite" data-testid="bulk-invite-summary">
        <p className="text-slate-600 dark:text-slate-300">{results
          ? lang === 'vi' ? `Đã tạo ${createdCount} · Thất bại ${failedCount} · Bỏ qua ${skippedCount}${running ? ' · Đang xử lý…' : ''}` : `Created ${createdCount} · Failed ${failedCount} · Skipped ${skippedCount}${running ? ' · Processing…' : ''}`
          : lang === 'vi' ? `Hợp lệ ${preview.validCount} · Trùng ${preview.duplicateCount} · Không hợp lệ ${preview.invalidCount} · Tổng ${preview.rows.length}` : `Valid ${preview.validCount} · Duplicate ${preview.duplicateCount} · Invalid ${preview.invalidCount} · Total ${preview.rows.length}`}</p>
        <div className="flex flex-wrap gap-2">
          {!results && <PrimaryButton size="sm" type="button" data-testid="bulk-invite-create" disabled={disabled || running || !settingsValid || preview.overLimit || preview.inputTooLong || !preview.validCount} onClick={() => void handleRun(false)}>
            <Users className="h-3.5 w-3.5" />{lang === 'vi' ? `Tạo ${preview.validCount} lời mời` : `Create ${preview.validCount} invitations`}
          </PrimaryButton>}
          {results && (failedCount > 0 || running) && <PrimaryButton size="sm" type="button" data-testid="bulk-invite-retry" disabled={disabled || running || !settingsValid || !failedCount} onClick={() => void handleRun(true)}>
            {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}{running ? lang === 'vi' ? 'Đang tạo…' : 'Creating…' : lang === 'vi' ? `Thử lại ${failedCount} dòng thất bại` : `Retry ${failedCount} failed rows`}
          </PrimaryButton>}
          {copyableResults.length > 0 && <SecondaryButton size="sm" type="button" data-testid="bulk-invite-copy-all" onClick={() => void handleCopy(copyableResults)}><Copy className="h-3.5 w-3.5" />{lang === 'vi' ? `Sao chép ${copyableResults.length} liên kết` : `Copy ${copyableResults.length} links`}</SecondaryButton>}
        </div>
      </div>

      {shownResults.length > 0 && <ol className="max-h-96 overflow-y-auto rounded-xl border border-slate-200 bg-white divide-y divide-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:divide-slate-800" aria-label={lang === 'vi' ? 'Xem trước và kết quả từng dòng' : 'Preview and results by row'}>
        {shownResults.map((result) => {
          const { row, status } = result;
          const label = status === 'CREATED' ? lang === 'vi' ? 'Đã tạo' : 'Created'
            : status === 'FAILED' ? lang === 'vi' ? 'Thất bại' : 'Failed'
            : status === 'CREATING' ? lang === 'vi' ? 'Đang tạo' : 'Creating'
            : row.validation === 'DUPLICATE' ? lang === 'vi' ? 'Trùng / đã có' : 'Duplicate / existing'
            : row.validation === 'INVALID' ? lang === 'vi' ? 'Không hợp lệ' : 'Invalid'
            : lang === 'vi' ? 'Hợp lệ' : 'Valid';
          const tone = status === 'CREATED' ? 'success' : status === 'FAILED' || row.validation === 'INVALID' ? 'danger' : row.validation === 'DUPLICATE' ? 'warning' : 'info';
          return <li key={row.lineNumber} data-testid={`bulk-invite-row-${row.lineNumber}`} data-result-status={status} className="grid grid-cols-1 gap-2 p-3 sm:grid-cols-[2rem_minmax(0,1fr)_minmax(0,1fr)_auto] text-xs">
            <span className="font-mono text-slate-400">#{row.lineNumber}</span>
            <div className="min-w-0"><p className="font-semibold break-words text-slate-900 dark:text-white">{row.displayName || row.email || row.raw}</p>{row.displayName && <p className="break-all text-slate-500 dark:text-slate-400">{row.email}</p>}</div>
            <div className="min-w-0 space-y-1"><StatusText label={label} tone={tone} />
              {status === 'FAILED' ? <><p className="text-slate-600 dark:text-slate-400">{bulkInviteFailureMessage(result.failure, lang)}</p>{result.failure?.detail && <details className="text-[11px] text-slate-500"><summary className="cursor-pointer">{lang === 'vi' ? 'Chi tiết lỗi' : 'Error details'}</summary><p className="break-words mt-1">{result.failure.detail}</p></details>}</>
                : status === 'SKIPPED' ? <p className="text-slate-600 dark:text-slate-400">{bulkInviteIssueMessage(row, lang)}</p>
                : status === 'CREATED' && result.invite ? <p className="text-[11px] text-slate-500">{ROLE_LABELS[result.invite.role]?.[lang] || result.invite.role}</p> : null}
            </div>
            {copyableInvite(result) && <SecondaryButton size="sm" type="button" aria-label={lang === 'vi' ? `Sao chép lời mời cho ${row.email}` : `Copy invitation for ${row.email}`} onClick={() => void handleCopy([result])}><Copy className="h-3.5 w-3.5" />{lang === 'vi' ? 'Sao chép link' : 'Copy link'}</SecondaryButton>}
          </li>;
        })}
      </ol>}
      {notice && <p role="status" className={`text-xs ${notice.warning ? 'text-amber-800 dark:text-amber-300' : 'text-emerald-800 dark:text-emerald-300'}`} data-testid="bulk-invite-notice">{notice[lang]}</p>}
      {copyFallback && <textarea readOnly value={copyFallback} rows={6} aria-label={lang === 'vi' ? 'Nội dung lời mời để sao chép' : 'Invitation text to copy'} onFocus={(event) => event.target.select()} className="w-full rounded-xl border border-slate-300 p-3 font-mono text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" />}
    </section>
  );
};
