import React, { useEffect, useRef, useState } from 'react';
import { Loader2, RefreshCw, X } from 'lucide-react';
import type { ChatAttachment, DocumentRecord } from '../../domain/types';
import { useOs } from '../../store/OsContext';
import {
  MAX_CHAT_ATTACHMENTS, PrivateFileError, privateFileErrorMessage, validatePrivateFile,
  type AttachmentClassification, type AttachmentContext, type DocumentUploadInput,
} from '../../lib/privateFilesApi';
import { ModalDialog, PrimaryButton, SecondaryButton } from '../ui/GlassPrimitives';

export interface PrivateChatDraft {
  id: string;
  operationId: string;
  file: File;
  classification: AttachmentClassification;
  status: 'QUEUED' | 'UPLOADING' | 'UPLOADED' | 'FAILED';
  attachment?: ChatAttachment;
  error?: string;
}

export function LegacyFileCacheWarning() {
  const { legacyFileCachePresent, lang } = useOs();
  if (!legacyFileCachePresent) return null;
  return <p role="status" className="m-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200 dark:border-amber-800">
    {lang === 'vi'
      ? 'Phát hiện bản lưu cũ trong trình duyệt có dữ liệu tệp. Bản lưu đó được giữ nguyên. Bản xuất JSON workspace không chứa byte tệp cũ, và ứng dụng hiện chưa có công cụ xuất cache tệp này. Không xóa dữ liệu trình duyệt; quản trị viên cần sao lưu và kiểm tra khôi phục riêng trước.'
      : 'An older browser cache contains file data and has been preserved. Workspace JSON export excludes those file bytes, and the app does not yet export this legacy file cache. Do not clear browser data; an administrator must separately back up and verify recovery first.'}
  </p>;
}

/** File objects and pending upload identities are deliberately isolated from business state. */
export function usePrivateChatFiles(threadId: string) {
  const { state, currentUser, lang, uploadChatAttachment, pushToast } = useOs();
  const scope = `${state.isAuthenticated}:${currentUser.id}:${currentUser.status}:${currentUser.role}:${currentUser.departmentId}:${threadId}`;
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const entriesRef = useRef<PrivateChatDraft[]>([]);
  const [entries, setEntries] = useState<PrivateChatDraft[]>([]);
  const [entriesScope, setEntriesScope] = useState(scope);
  const controllers = useRef(new Map<string, AbortController>());
  const mounted = useRef(true);
  const update = (next: PrivateChatDraft[]) => { entriesRef.current = next; if (mounted.current) setEntries(next); };
  const clear = () => {
    for (const controller of controllers.current.values()) controller.abort();
    controllers.current.clear();
    update([]);
  };
  useEffect(() => {
    mounted.current = true;
    clear();
    setEntriesScope(scope);
    return () => { mounted.current = false; for (const controller of controllers.current.values()) controller.abort(); controllers.current.clear(); entriesRef.current = []; };
  }, [scope]);

  const stageFiles = (files: Iterable<File>, classification: AttachmentClassification | ((file: File) => AttachmentClassification)) => {
    if (entriesScope !== scope || !state.isAuthenticated) return;
    if (controllers.current.size) {
      pushToast({ title: lang === 'vi' ? 'Hãy chờ lượt tải hiện tại hoàn tất trước khi thêm tệp.' : 'Wait for the current upload before adding files.', tone: 'info' });
      return;
    }
    const next = [...entriesRef.current];
    for (const file of files) {
      if (next.length >= MAX_CHAT_ATTACHMENTS) {
        pushToast({ title: lang === 'vi' ? 'Tối đa 4 tệp trong một tin nhắn.' : 'Up to 4 files per message.', tone: 'warning' });
        break;
      }
      try { validatePrivateFile(file); }
      catch (error) { pushToast({ title: privateFileErrorMessage(error, lang), tone: 'error' }); continue; }
      next.push({ id: `att-${crypto.randomUUID()}`, operationId: crypto.randomUUID(), file,
        classification: typeof classification === 'function' ? classification(file) : { ...classification }, status: 'QUEUED' });
    }
    update(next);
  };

  const uploadOne = async (id: string, classification?: AttachmentClassification): Promise<ChatAttachment> => {
    const entry = entriesRef.current.find((item) => item.id === id);
    if (!entry) throw new PrivateFileError('ABORTED', 'The file draft was removed.');
    if (entry.attachment && entry.status === 'UPLOADED') return entry.attachment;
    if (controllers.current.has(id)) throw new PrivateFileError('UPLOAD_IN_PROGRESS', 'This file is already uploading.');
    const requestScope = scopeRef.current;
    const controller = new AbortController();
    controllers.current.set(id, controller);
    const pinnedClassification = entry.status === 'QUEUED' && classification ? { ...classification } : entry.classification;
    update(entriesRef.current.map((item) => item.id === id ? { ...item, classification: pinnedClassification, status: 'UPLOADING', error: undefined } : item));
    try {
      const attachment = await uploadChatAttachment(threadId, entry.id, entry.file, pinnedClassification, entry.operationId, controller.signal);
      if (!mounted.current || requestScope !== scopeRef.current || controller.signal.aborted || !entriesRef.current.some((item) => item.id === id)) {
        throw new PrivateFileError('ABORTED', 'The file composer changed.');
      }
      update(entriesRef.current.map((item) => item.id === id ? { ...item, status: 'UPLOADED', attachment, error: undefined } : item));
      return attachment;
    } catch (error) {
      if (mounted.current && requestScope === scopeRef.current && !controller.signal.aborted) {
        update(entriesRef.current.map((item) => item.id === id ? { ...item, status: 'FAILED', error: privateFileErrorMessage(error, lang) } : item));
      }
      throw error;
    } finally { if (controllers.current.get(id) === controller) controllers.current.delete(id); }
  };

  const uploadAll = async (classification?: AttachmentClassification) => {
    const requestScope = scopeRef.current;
    const ids = entriesRef.current.map((item) => item.id);
    const attachments: ChatAttachment[] = [];
    for (const id of ids) attachments.push(await uploadOne(id, classification));
    if (!mounted.current || requestScope !== scopeRef.current || ids.length !== entriesRef.current.length
      || ids.some((id, index) => entriesRef.current[index]?.id !== id)) {
      throw new PrivateFileError('ABORTED', 'The conversation or selected files changed.');
    }
    return attachments;
  };

  return {
    drafts: entriesScope === scope ? entries : [],
    uploading: entriesScope === scope && entries.some((item) => item.status === 'UPLOADING'),
    classificationLocked: entriesScope === scope && entries.some((item) => item.status !== 'QUEUED'),
    stageFiles, uploadAll, clear,
    remove(id: string) { controllers.current.get(id)?.abort(); controllers.current.delete(id); update(entriesRef.current.filter((item) => item.id !== id)); },
    retry(id: string) { void uploadOne(id).catch(() => undefined); },
  };
}

export function PrivateChatDraftList({ files }: { files: ReturnType<typeof usePrivateChatFiles> }) {
  const { lang } = useOs();
  const labels = lang === 'vi'
    ? { QUEUED: 'Chờ tải khi gửi', UPLOADING: 'Đang tải tệp…', UPLOADED: 'Đã lưu tệp trên máy chủ', FAILED: 'Chưa tải thành công' }
    : { QUEUED: 'Uploads when sent', UPLOADING: 'Uploading…', UPLOADED: 'File stored on server', FAILED: 'Upload unconfirmed' };
  return <div className="space-y-1.5" aria-live="polite">
    {files.drafts.map((draft) => <div key={draft.id} className="rounded-lg border border-slate-200 dark:border-slate-700 p-2 text-xs">
      <div className="flex items-center gap-2">
        {draft.status === 'UPLOADING' && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
        <span className="min-w-0 flex-1 truncate">{draft.file.name} · {Math.ceil(draft.file.size / 1024)} KB</span>
        {draft.status === 'FAILED' && <button type="button" disabled={files.uploading} onClick={() => files.retry(draft.id)} aria-label={lang === 'vi' ? 'Thử tải lại' : 'Retry upload'} className="text-blue-600 p-1 disabled:opacity-40"><RefreshCw className="w-3.5 h-3.5" /></button>}
        <button type="button" onClick={() => files.remove(draft.id)} aria-label={lang === 'vi' ? 'Bỏ tệp' : 'Remove file'} className="p-1 text-slate-500"><X className="w-3.5 h-3.5" /></button>
      </div>
      <p className={draft.status === 'FAILED' ? 'text-red-600 mt-1' : 'text-slate-500 mt-1'}>{draft.error || labels[draft.status]}</p>
    </div>)}
    {files.drafts.length > 0 && <p className="text-[10px] text-slate-500">{lang === 'vi' ? 'Tối đa 4 tệp, 10 MiB/tệp. Bản nháp chưa tải sẽ mất khi đóng trang hoặc đổi cuộc trò chuyện.' : 'Up to 4 files, 10 MiB each. Pending drafts are cleared when you close the page or change conversations.'}</p>}
  </div>;
}

export interface VaultCopyTarget {
  attachment: ChatAttachment;
  context: AttachmentContext;
  document: DocumentUploadInput;
  notes: string;
}

export function VaultCopyDialog({ target, onClose }: { target: VaultCopyTarget; onClose(): void }) {
  const { lang, currentUser, saveAttachmentToVault, pushToast } = useOs();
  const [accessLevel, setAccessLevel] = useState<DocumentRecord['accessLevel']>(target.document.accessLevel);
  const [busy, setBusy] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const operationId = useRef(crypto.randomUUID());
  const controller = useRef<AbortController | null>(null);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; controller.current?.abort(); }; }, []);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setAttempted(true); setError(null);
    controller.current = new AbortController();
    try {
      await saveAttachmentToVault(target.attachment, target.context, { ...target.document, accessLevel }, target.notes, operationId.current, controller.current.signal);
      if (!mounted.current || controller.current.signal.aborted) return;
      pushToast({ title: lang === 'vi' ? 'Máy chủ đã lưu bản sao vào Kho chứng từ.' : 'The server saved a copy to Document Vault.', tone: 'success' });
      onClose();
    } catch (failure) { if (mounted.current) setError(privateFileErrorMessage(failure, lang)); }
    finally { if (mounted.current) setBusy(false); }
  };
  const finance = ['super_admin', 'executive_director', 'finance_controller'].includes(currentUser.role);
  return <ModalDialog open onClose={onClose} title={lang === 'vi' ? 'Chia sẻ bản sao vào Kho chứng từ' : 'Share a copy to Document Vault'}>
    <form onSubmit={submit} className="space-y-4 text-sm">
      <p className="font-semibold break-all">{target.attachment.fileName}</p>
      <p>{lang === 'vi'
        ? 'Bản sao trong Kho có quyền xem riêng. Người thuộc phạm vi bạn chọn dưới đây có thể tải bản sao dù không tham gia cuộc trò chuyện nguồn, kể cả tin nhắn riêng.'
        : 'The Vault copy has independent access. People in the selected scope can download the copy even if they are not in the original conversation, including a private DM.'}</p>
      <label className="block font-semibold">{lang === 'vi' ? 'Ai được xem bản sao?' : 'Who can access the copy?'}
        <select value={accessLevel} disabled={busy || attempted} onChange={(event) => setAccessLevel(event.target.value as DocumentRecord['accessLevel'])} className="block w-full mt-2 p-2 rounded-lg border dark:bg-slate-900 dark:border-slate-700">
          <option value="PUBLIC_TEAM">{lang === 'vi' ? 'Toàn bộ nhân viên đang hoạt động' : 'All active staff'}</option>
          <option value="DEPARTMENT">{lang === 'vi' ? 'Phòng ban của tôi và Ban giám đốc/Admin' : 'My department and directors/admins'}</option>
          {finance && <option value="FINANCE_ONLY">{lang === 'vi' ? 'Tài chính, Ban giám đốc và Admin' : 'Finance, directors and admins'}</option>}
          {(finance || currentUser.role === 'sales_manager') && <option value="CONFIDENTIAL">{lang === 'vi' ? 'Tài chính, quản lý Sales, Ban giám đốc và Admin' : 'Finance, sales managers, directors and admins'}</option>}
        </select>
      </label>
      {error && <p role="alert" className="text-red-600">{error}</p>}
      <div className="flex justify-end gap-2">
        <SecondaryButton type="button" onClick={onClose}>{lang === 'vi' ? 'Hủy' : 'Cancel'}</SecondaryButton>
        <PrimaryButton type="submit" disabled={busy}>{busy ? (lang === 'vi' ? 'Đang lưu…' : 'Saving…') : (lang === 'vi' ? 'Xác nhận chia sẻ bản sao' : 'Confirm and share copy')}</PrimaryButton>
      </div>
    </form>
  </ModalDialog>;
}
