import React, { useMemo, useState } from 'react';
import { Upload, Download, FileText, Shield, History, Plus } from 'lucide-react';
import { useOs } from '../store/OsContext';
import type { DocumentCategory, DocumentRecord } from '../domain/types';
import {
  GlassCard,
  ModalDialog,
  PrimaryButton,
  SecondaryButton,
  SectionHeader,
  SegmentedTabs,
  StatusText,
} from '../components/ui/GlassPrimitives';

export const DocumentsModule: React.FC = () => {
  const { state, lang, can, uploadDocument, addDocumentVersion, pushToast } = useOs();
  const [catFilter, setCatFilter] = useState<'ALL' | DocumentCategory>('ALL');
  const [selectedId, setSelectedId] = useState<string>(state.documents[0]?.id || '');
  const [uploadOpen, setUploadOpen] = useState(false);

  const [form, setForm] = useState({
    name: '',
    category: 'BILL_OF_LADING' as DocumentCategory,
    linkedType: 'SHIPMENT' as DocumentRecord['linkedType'],
    linkedRef: state.shipments[0]?.jobNo || 'SR-2026-0101',
    accessLevel: 'PUBLIC_TEAM' as DocumentRecord['accessLevel'],
    fileSizeKb: 320,
    notes: '',
    contentPreview: '',
  });

  const filtered = useMemo(
    () => state.documents.filter((d) => catFilter === 'ALL' || d.category === catFilter),
    [catFilter, state.documents]
  );

  const selected = useMemo(
    () => state.documents.find((d) => d.id === selectedId) || filtered[0],
    [filtered, selectedId, state.documents]
  );

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setForm((prev) => ({
      ...prev,
      name: file.name,
      fileSizeKb: Math.max(1, Math.round(file.size / 1024)),
      contentPreview: `Uploaded file: ${file.name} (${file.type || 'application/octet-stream'}, ${Math.round(file.size / 1024)} KB)`,
    }));
  };

  const handleUpload = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    uploadDocument(
      {
        name: form.name.trim(),
        category: form.category,
        linkedType: form.linkedType,
        linkedRef: form.linkedRef,
        accessLevel: form.accessLevel,
        mimeType: form.name.endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream',
        contentPreview: form.contentPreview || `Secure document ${form.name} linked to ${form.linkedRef}`,
      },
      form.fileSizeKb,
      form.notes || 'Uploaded via Sunrise Vault'
    );
    setUploadOpen(false);
    setForm({ ...form, name: '', notes: '', contentPreview: '' });
  };

  const handleDownload = (doc: DocumentRecord) => {
    const blob = new Blob(
      [
        `SUNRISE BUSINESS OS — SECURE DOCUMENT EXPORT\nDocument: ${doc.name}\nCategory: ${doc.category}\nLinked Ref: ${doc.linkedRef}\nVersion: v${doc.currentVersion}\nAccess: ${doc.accessLevel}\n\nSummary:\n${doc.contentPreview || ''}\n`,
      ],
      { type: 'text/plain;charset=utf-8' }
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${doc.name}.txt`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast({ title: lang === 'vi' ? `Đã tải xuống ${doc.name}` : `Downloaded ${doc.name}`, tone: 'info' });
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title={lang === 'vi' ? 'Kho Chứng Từ' : 'Document Vault'}
        subtitle={
          lang === 'vi'
            ? 'Lưu trữ B/L, Phiếu Trucking/EIR, Hóa đơn, Hợp đồng gắn với từng lô hàng và kiểm soát lịch sử phiên bản theo quyền xem.'
            : 'Keep B/Ls, Trucking/EIR slips, invoices, and contracts linked to shipments with version history and access control.'
        }
        actions={
          can('documents:write') && (
            <PrimaryButton size="sm" onClick={() => setUploadOpen(true)}>
              <Upload className="w-4 h-4" />
              {lang === 'vi' ? 'Tải lên chứng từ' : 'Upload Document'}
            </PrimaryButton>
          )
        }
      />

      <SegmentedTabs
        tabs={[
          { id: 'ALL', label: lang === 'vi' ? 'Tất cả' : 'All', count: state.documents.length },
          { id: 'BILL_OF_LADING', label: 'B/L' },
          { id: 'CUSTOMS_DECLARATION', label: lang === 'vi' ? 'Trucking / EIR' : 'Trucking / EIR' },
          { id: 'CONTRACT', label: lang === 'vi' ? 'Hợp đồng' : 'Contracts' },
          { id: 'QUOTATION_PDF', label: lang === 'vi' ? 'Báo giá' : 'Quotations' },
        ]}
        activeId={catFilter}
        onChange={(id) => setCatFilter(id as any)}
      />

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <GlassCard className="xl:col-span-7 overflow-hidden" padding="none">
          <div className="divide-y divide-slate-200/70 dark:divide-slate-800/80">
            {filtered.map((doc) => {
              const active = selected?.id === doc.id;
              return (
                <button
                  key={doc.id}
                  type="button"
                  onClick={() => setSelectedId(doc.id)}
                  className={`w-full text-left p-4 flex items-center justify-between gap-3 transition cursor-pointer ${
                    active ? 'bg-blue-50/75 dark:bg-blue-950/35' : 'hover:bg-slate-100/50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <FileText className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 dark:text-white truncate">{doc.name}</p>
                      <p className="text-[11px] text-slate-500 mt-0.5 font-mono">
                        {doc.category} · {doc.linkedType}: {doc.linkedRef} · v{doc.currentVersion}
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <StatusText
                      label={doc.accessLevel}
                      tone={doc.accessLevel === 'CONFIDENTIAL' ? 'danger' : doc.accessLevel === 'FINANCE_ONLY' ? 'warning' : 'info'}
                    />
                    <p className="text-[11px] font-mono text-slate-400 mt-0.5">{doc.createdAt}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </GlassCard>

        {selected && (
          <GlassCard className="xl:col-span-5 space-y-5" padding="lg">
            <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-200/80 dark:border-slate-800">
              <div className="min-w-0">
                <p className="text-xs font-mono text-slate-500">{selected.linkedType} · {selected.linkedRef}</p>
                <h2 className="mt-1 text-base font-bold text-slate-900 dark:text-white break-all">{selected.name}</h2>
                <p className="mt-1 text-xs text-slate-500 flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5 text-blue-600" /> {selected.accessLevel}
                </p>
              </div>
              <SecondaryButton size="sm" onClick={() => handleDownload(selected)}>
                <Download className="w-3.5 h-3.5" /> {lang === 'vi' ? 'Tải về' : 'Download'}
              </SecondaryButton>
            </div>

            <div className="p-4 rounded-xl bg-slate-100/80 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 text-xs leading-relaxed text-slate-700 dark:text-slate-300 font-mono">
              {selected.contentPreview}
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5" /> {lang === 'vi' ? 'Lịch sử phiên bản' : 'Version History'}
                </p>
                {can('documents:write') && (
                  <SecondaryButton
                    size="sm"
                    onClick={() =>
                      addDocumentVersion(
                        selected.id,
                        (selected.versions[selected.versions.length - 1]?.fileSizeKb || 300) + 18,
                        lang === 'vi' ? 'Cập nhật bản đối soát mới nhất' : 'Updated reconciled revision'
                      )
                    }
                  >
                    <Plus className="w-3.5 h-3.5" /> {lang === 'vi' ? 'Thêm v' : 'Add v'}{selected.currentVersion + 1}
                  </SecondaryButton>
                )}
              </div>
              <div className="space-y-2 text-xs">
                {selected.versions.map((v) => (
                  <div key={v.version} className="p-3 rounded-xl border border-slate-200/75 dark:border-slate-800">
                    <div className="flex items-center justify-between font-mono">
                      <span className="font-bold text-slate-900 dark:text-white">v{v.version} · {v.fileSizeKb} KB</span>
                      <span className="text-[11px] text-slate-400">{v.uploadedAt.slice(0, 10)}</span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-400 mt-1">{v.notes} — {v.uploadedBy}</p>
                    <p className="font-mono text-[10px] text-slate-400 mt-1">SHA-256: {v.checksumSha256}</p>
                  </div>
                ))}
              </div>
            </div>
          </GlassCard>
        )}
      </div>

      <ModalDialog open={uploadOpen} onClose={() => setUploadOpen(false)} title={lang === 'vi' ? 'Tải Lên Chứng Từ Bảo Mật' : 'Upload Secure Document'}>
        <form onSubmit={handleUpload} className="space-y-4 text-xs">
          <div>
            <label className="block font-semibold mb-1">{lang === 'vi' ? 'Chọn tệp từ máy tính (tùy chọn)' : 'Select Local File (optional)'}</label>
            <input type="file" onChange={handleFileChange} className="w-full text-xs" />
          </div>
          <div>
            <label className="block font-semibold mb-1">{lang === 'vi' ? 'Tên chứng từ *' : 'Document Name *'}</label>
            <input required placeholder="SR-2026-0102_Commercial_Invoice.pdf" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold mb-1">{lang === 'vi' ? 'Loại chứng từ' : 'Category'}</label>
              <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value as DocumentCategory })} className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                <option value="BILL_OF_LADING">BILL_OF_LADING</option>
                <option value="AIR_WAYBILL">AIR_WAYBILL</option>
                <option value="COMMERCIAL_INVOICE">COMMERCIAL_INVOICE</option>
                <option value="PACKING_LIST">PACKING_LIST</option>
                <option value="CERT_OF_ORIGIN">CERT_OF_ORIGIN</option>
                <option value="CUSTOMS_DECLARATION">CUSTOMS_DECLARATION</option>
                <option value="CONTRACT">CONTRACT</option>
                <option value="QUOTATION_PDF">QUOTATION_PDF</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">{lang === 'vi' ? 'Phân quyền truy cập' : 'Access Control'}</label>
              <select value={form.accessLevel} onChange={(e) => setForm({ ...form, accessLevel: e.target.value as any })} className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                <option value="PUBLIC_TEAM">PUBLIC_TEAM</option>
                <option value="DEPARTMENT">DEPARTMENT</option>
                <option value="FINANCE_ONLY">FINANCE_ONLY</option>
                <option value="CONFIDENTIAL">CONFIDENTIAL</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">{lang === 'vi' ? 'Mã hồ sơ liên kết' : 'Linked Ref'}</label>
              <input value={form.linkedRef} onChange={(e) => setForm({ ...form, linkedRef: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono" />
            </div>
            <div>
              <label className="block font-semibold mb-1">{lang === 'vi' ? 'Ghi chú phiên bản' : 'Version Notes'}</label>
              <input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700" />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <SecondaryButton type="button" onClick={() => setUploadOpen(false)}>{lang === 'vi' ? 'Hủy' : 'Cancel'}</SecondaryButton>
            <PrimaryButton type="submit">{lang === 'vi' ? 'Lưu vào kho' : 'Save to Vault'}</PrimaryButton>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
};
