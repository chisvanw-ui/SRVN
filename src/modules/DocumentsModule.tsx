import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Upload, Download, FileText, Shield, History, Plus, Loader2 } from 'lucide-react';
import { useOs } from '../store/OsContext';
import type { DocumentCategory, DocumentRecord } from '../domain/types';
import {
  PRIVATE_FILE_ACCEPT, PrivateFileError, downloadBlobUrl, privateFileErrorMessage, validatePrivateFile,
  type DocumentUploadInput,
} from '../lib/privateFilesApi';
import { GlassCard, ModalDialog, PrimaryButton, SecondaryButton, SectionHeader, SegmentedTabs, StatusText } from '../components/ui/GlassPrimitives';
import { LegacyFileCacheWarning } from '../components/connect/PrivateFileControls';

const CATEGORIES: DocumentCategory[] = ['BILL_OF_LADING', 'AIR_WAYBILL', 'COMMERCIAL_INVOICE', 'PACKING_LIST', 'CERT_OF_ORIGIN', 'CUSTOMS_DECLARATION', 'CONTRACT', 'QUOTATION_PDF'];
const fieldClass = 'w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700';

export const DocumentsModule: React.FC = () => {
  const { state, currentUser, lang, can, uploadDocument, addDocumentVersion, downloadDocumentVersion, pushToast } = useOs();
  const [catFilter, setCatFilter] = useState<'ALL' | DocumentCategory>('ALL');
  const [selectedId, setSelectedId] = useState('');
  const [uploadOpen, setUploadOpen] = useState(false);
  const [versionDocument, setVersionDocument] = useState<DocumentRecord | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<DocumentUploadInput>({
    name: '', category: 'BILL_OF_LADING', linkedType: 'INTERNAL', linkedRef: '', accessLevel: 'DEPARTMENT',
  });
  const operationId = useRef(crypto.randomUUID());
  const uploadController = useRef<AbortController | null>(null);
  const downloadController = useRef<AbortController | null>(null);
  const mounted = useRef(true);
  const closeUpload = () => {
    uploadController.current?.abort(); uploadController.current = null;
    setUploadOpen(false); setVersionDocument(null); setFile(null); setNotes('');
    setBusy(false); setAttempted(false); setError(null);
  };
  useEffect(() => {
    mounted.current = true;
    closeUpload();
    return () => { mounted.current = false; uploadController.current?.abort(); downloadController.current?.abort(); };
  }, [state.isAuthenticated, currentUser.id, currentUser.status, currentUser.role, currentUser.departmentId]);

  const filtered = useMemo(() => state.documents.filter((doc) => catFilter === 'ALL' || doc.category === catFilter), [catFilter, state.documents]);
  const selected = filtered.find((doc) => doc.id === selectedId) || filtered[0];
  const finance = ['super_admin', 'executive_director', 'finance_controller'].includes(currentUser.role);
  const beginUpload = (document?: DocumentRecord) => {
    closeUpload();
    operationId.current = crypto.randomUUID();
    setVersionDocument(document || null);
    if (!document) setForm({ name: '', category: 'BILL_OF_LADING', linkedType: 'INTERNAL', linkedRef: '', accessLevel: 'DEPARTMENT' });
    setUploadOpen(true);
  };
  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const candidate = event.target.files?.[0];
    if (!candidate) return;
    try {
      validatePrivateFile(candidate);
      setFile(candidate); setError(null); operationId.current = crypto.randomUUID();
      if (!versionDocument) setForm((previous) => ({ ...previous, name: candidate.name.slice(0, 180) }));
    } catch (failure) { event.target.value = ''; setFile(null); setError(privateFileErrorMessage(failure, lang)); }
  };
  const handleUpload = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!file || uploadController.current || (!versionDocument && !form.name.trim())) return;
    const controller = new AbortController();
    uploadController.current = controller;
    setBusy(true); setAttempted(true); setError(null);
    try {
      const result = versionDocument
        ? await addDocumentVersion(versionDocument.id, file, notes, operationId.current, controller.signal)
        : await uploadDocument({ ...form, name: form.name.trim(), linkedRef: form.linkedRef.trim() }, file, notes, operationId.current, controller.signal);
      if (!mounted.current || controller.signal.aborted || uploadController.current !== controller) return;
      setSelectedId(result.id);
      pushToast({ title: lang === 'vi' ? 'Máy chủ đã lưu tệp gốc. Danh sách sẽ cập nhật theo đồng bộ.' : 'The server stored the original file. The list updates through synchronization.', tone: 'success' });
      closeUpload();
    } catch (failure) {
      if (!mounted.current || controller.signal.aborted || uploadController.current !== controller) return;
      setError(privateFileErrorMessage(failure, lang));
      if (failure instanceof PrivateFileError && [400, 403, 404, 409, 413, 415, 422].includes(failure.status)) {
        operationId.current = crypto.randomUUID(); setAttempted(false);
      }
    } finally {
      if (mounted.current && uploadController.current === controller) { uploadController.current = null; setBusy(false); }
    }
  };
  const handleDownload = async (document: DocumentRecord, versionNumber = document.currentVersion) => {
    downloadController.current?.abort();
    const controller = new AbortController(); downloadController.current = controller;
    const result = await downloadDocumentVersion(document, versionNumber, controller.signal);
    if (!mounted.current || controller.signal.aborted) { if (result.blobUrl) URL.revokeObjectURL(result.blobUrl); return; }
    if (!result.ok || !result.blobUrl) { pushToast({ title: result.error || (lang === 'vi' ? 'Chưa có tệp gốc.' : 'Original file unavailable.'), tone: 'error' }); return; }
    const version = document.versions.find((item) => item.version === versionNumber);
    downloadBlobUrl(result.blobUrl, version?.fileName || document.name);
  };

  return <div className="space-y-6">
    <LegacyFileCacheWarning />
    <SectionHeader title={lang === 'vi' ? 'Kho Chứng Từ' : 'Document Vault'}
      subtitle={lang === 'vi' ? 'Lưu tệp gốc theo hồ sơ, kiểm soát quyền xem và tải lại từng phiên bản.' : 'Store original files by business record, control access, and download every version.'}
      actions={can('documents:write') && <PrimaryButton size="sm" onClick={() => beginUpload()}><Upload className="w-4 h-4" />{lang === 'vi' ? 'Tải lên chứng từ' : 'Upload Document'}</PrimaryButton>} />
    <SegmentedTabs tabs={[
      { id: 'ALL', label: lang === 'vi' ? 'Tất cả' : 'All', count: state.documents.length },
      { id: 'BILL_OF_LADING', label: 'B/L' }, { id: 'CUSTOMS_DECLARATION', label: 'Trucking / EIR' },
      { id: 'CONTRACT', label: lang === 'vi' ? 'Hợp đồng' : 'Contracts' }, { id: 'QUOTATION_PDF', label: lang === 'vi' ? 'Báo giá' : 'Quotations' },
    ]} activeId={catFilter} onChange={(id) => setCatFilter(id as 'ALL' | DocumentCategory)} />
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
      <GlassCard className="xl:col-span-7 overflow-hidden" padding="none">
        <div className="divide-y divide-slate-200/70 dark:divide-slate-800/80">
          {!filtered.length && <p className="p-6 text-sm text-slate-500">{lang === 'vi' ? 'Chưa có chứng từ trong phạm vi này.' : 'No documents in this scope yet.'}</p>}
          {filtered.map((document) => <button key={document.id} type="button" onClick={() => setSelectedId(document.id)}
            className={`w-full text-left p-4 flex items-center justify-between gap-3 ${selected?.id === document.id ? 'bg-blue-50/75 dark:bg-blue-950/35' : 'hover:bg-slate-100/50 dark:hover:bg-slate-800/40'}`}>
            <div className="flex items-start gap-3 min-w-0"><FileText className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" /><div className="min-w-0">
              <p className="text-xs font-bold text-slate-900 dark:text-white truncate">{document.name}</p>
              <p className="text-[11px] text-slate-500 mt-0.5 font-mono">{document.category} · {document.linkedType}: {document.linkedRef} · v{document.currentVersion}</p>
            </div></div>
            <div className="text-right shrink-0"><StatusText label={document.accessLevel} tone={document.accessLevel === 'CONFIDENTIAL' ? 'danger' : document.accessLevel === 'FINANCE_ONLY' ? 'warning' : 'info'} /><p className="text-[11px] text-slate-400 mt-0.5">{document.createdAt}</p></div>
          </button>)}
        </div>
      </GlassCard>
      {selected && <GlassCard className="xl:col-span-5 space-y-5" padding="lg">
        <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div className="min-w-0"><p className="text-xs text-slate-500">{selected.linkedType} · {selected.linkedRef}</p><h2 className="mt-1 text-base font-bold break-all">{selected.name}</h2><p className="mt-1 text-xs text-slate-500 flex gap-1.5"><Shield className="w-3.5 h-3.5" />{selected.accessLevel}</p></div>
          <SecondaryButton size="sm" disabled={!selected.versions.some((version) => version.version === selected.currentVersion && version.fileId)} onClick={() => void handleDownload(selected)}><Download className="w-3.5 h-3.5" />{lang === 'vi' ? 'Tải tệp gốc' : 'Download original'}</SecondaryButton>
        </div>
        {selected.contentPreview && <p className="p-4 rounded-xl bg-slate-100/80 dark:bg-slate-900/70 text-xs whitespace-pre-wrap">{selected.contentPreview}</p>}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2"><p className="text-xs font-bold flex items-center gap-1.5"><History className="w-3.5 h-3.5" />{lang === 'vi' ? 'Lịch sử phiên bản' : 'Version History'}</p>
            {can('documents:write') && <SecondaryButton size="sm" onClick={() => beginUpload(selected)}><Plus className="w-3.5 h-3.5" />{lang === 'vi' ? 'Tải phiên bản mới' : 'Upload new version'}</SecondaryButton>}
          </div>
          {selected.versions.map((version) => <div key={version.version} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 text-xs space-y-1">
            <div className="flex items-center justify-between gap-2"><span className="font-bold">v{version.version} · {version.fileSizeKb} KB</span><span className="text-slate-400">{version.uploadedAt.slice(0, 10)}</span></div>
            <p className="text-slate-600 dark:text-slate-400">{version.notes} — {version.uploadedBy}</p>
            {version.fileId ? <><p className="font-mono text-[10px] text-slate-400 break-all">SHA-256: {version.checksumSha256}</p><button type="button" className="text-blue-600 inline-flex items-center gap-1" onClick={() => void handleDownload(selected, version.version)}><Download className="w-3 h-3" />{version.fileName || selected.name}</button></>
              : <p className="text-amber-700 dark:text-amber-300">{lang === 'vi' ? 'Chưa có tệp gốc — cần tải lại bằng phiên bản mới.' : 'Original file unavailable — upload a new version.'}</p>}
          </div>)}
        </div>
      </GlassCard>}
    </div>
    <ModalDialog open={uploadOpen} onClose={closeUpload} title={versionDocument ? (lang === 'vi' ? 'Tải phiên bản chứng từ mới' : 'Upload new document version') : (lang === 'vi' ? 'Tải lên chứng từ' : 'Upload Document')}>
      <form onSubmit={handleUpload} className="space-y-4 text-xs">
        {versionDocument && <p className="font-semibold break-all">{versionDocument.name}</p>}
        <fieldset disabled={busy || attempted} className="space-y-4 disabled:opacity-70">
          <div><label htmlFor="vault-original-file" className="block font-semibold mb-1">{lang === 'vi' ? 'Chọn tệp gốc *' : 'Select original file *'}</label><input id="vault-original-file" key={`${uploadOpen}:${versionDocument?.id || 'new'}`} required type="file" accept={PRIVATE_FILE_ACCEPT} onChange={handleFileChange} className="w-full text-xs" /><p className="mt-1 text-slate-500">PDF, PNG/JPEG/WebP, XLS/XLSX, DOC/DOCX, TXT/CSV · 10 MiB/{lang === 'vi' ? 'tệp' : 'file'}</p>{file && <p className="mt-1">{file.name} · {Math.ceil(file.size / 1024)} KB</p>}</div>
          {!versionDocument && <>
            <div><label className="block font-semibold mb-1">{lang === 'vi' ? 'Tên chứng từ *' : 'Document name *'}</label><input required maxLength={180} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} className={fieldClass} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="block font-semibold mb-1">{lang === 'vi' ? 'Loại chứng từ' : 'Category'}</label><select value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value as DocumentCategory })} className={fieldClass}>{CATEGORIES.map((category) => <option key={category}>{category}</option>)}</select></div>
              <div><label className="block font-semibold mb-1">{lang === 'vi' ? 'Phạm vi xem' : 'Access scope'}</label><select value={form.accessLevel} onChange={(event) => setForm({ ...form, accessLevel: event.target.value as DocumentRecord['accessLevel'] })} className={fieldClass}>
                <option value="PUBLIC_TEAM">PUBLIC_TEAM</option><option value="DEPARTMENT">DEPARTMENT</option>{finance && <option value="FINANCE_ONLY">FINANCE_ONLY</option>}{(finance || currentUser.role === 'sales_manager') && <option value="CONFIDENTIAL">CONFIDENTIAL</option>}
              </select></div>
              <div><label className="block font-semibold mb-1">{lang === 'vi' ? 'Loại hồ sơ liên kết' : 'Linked record type'}</label><select value={form.linkedType} onChange={(event) => setForm({ ...form, linkedType: event.target.value as DocumentRecord['linkedType'] })} className={fieldClass}><option>INTERNAL</option><option>SHIPMENT</option><option>QUOTATION</option><option>CUSTOMER</option></select></div>
              <div><label className="block font-semibold mb-1">{lang === 'vi' ? 'Mã hồ sơ liên kết' : 'Linked reference'}</label><input required={form.linkedType !== 'INTERNAL'} maxLength={128} value={form.linkedRef} onChange={(event) => setForm({ ...form, linkedRef: event.target.value })} className={fieldClass} /></div>
            </div>
          </>}
          <div><label className="block font-semibold mb-1">{lang === 'vi' ? 'Ghi chú phiên bản' : 'Version notes'}</label><textarea maxLength={1000} rows={2} value={notes} onChange={(event) => setNotes(event.target.value)} className={fieldClass} /></div>
        </fieldset>
        {error && <p role="alert" className="text-red-600">{error}</p>}
        {attempted && !busy && <p className="text-slate-500">{lang === 'vi' ? 'Thử lại giữ nguyên tệp và mã yêu cầu để tránh lưu trùng. Hủy để bắt đầu yêu cầu khác.' : 'Retry keeps the same file and request ID to avoid duplicates. Cancel to start a different request.'}</p>}
        <div className="flex justify-end gap-2"><SecondaryButton type="button" onClick={closeUpload}>{lang === 'vi' ? 'Hủy' : 'Cancel'}</SecondaryButton><PrimaryButton type="submit" disabled={busy || !file}>{busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}{busy ? (lang === 'vi' ? 'Đang tải tệp…' : 'Uploading…') : attempted ? (lang === 'vi' ? 'Thử lại' : 'Retry') : (lang === 'vi' ? 'Lưu tệp gốc' : 'Store original file')}</PrimaryButton></div>
      </form>
    </ModalDialog>
  </div>;
};
