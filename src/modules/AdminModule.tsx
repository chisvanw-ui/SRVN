import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { MOTION_EASE, MOTION_SPRING, AnimatedTabPanel } from '../components/ui/MotionPrimitives';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Download,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { isDemoTestUser, useOs, type CompanySettingsUpdate } from '../store/OsContext';
import { useFirebaseAuth } from '../store/FirebaseAuthContext';
import { clearCloudBusinessData, writeCloudAuditLog } from '../lib/cloudStore';
import type { CurrencyCode, RoleId } from '../domain/types';
import {
  ACCESS_LEVEL_LABELS,
  CORE_5_ROLES,
  GOVERNANCE_MATRIX_ROWS,
  ROLE_LABELS,
  ROLE_PERMISSIONS,
  canAssignManager,
  getSalesManagers,
} from '../domain/rbac';
import { getDict } from '../domain/i18n';
import {
  DangerButton,
  GlassCard,
  PermissionDeniedView,
  PrimaryButton,
  SecondaryButton,
  SectionHeader,
  SegmentedTabs,
  StatusText,
} from '../components/ui/GlassPrimitives';
import { CloudRbacPanel } from '../components/admin/CloudRbacPanel';
import { OrgStructureCard } from '../components/admin/OrgStructureCard';

export const AdminModule: React.FC = () => {
  const {
    state,
    currentUser,
    cloudAuthActive,
    lang,
    can,
    setActiveModule,
    updateUserRole,
    updateUserManager,
    updateUserProfile,
    addLocalStaffMember,
    removeLocalStaffMember,
    purgeDemoTestUsers,
    updateDepartment,
    addDepartment,
    updateCompanySettings,
    exportBackupJson,
    clearAllBusinessData,
    resetDemoWorkspace,
    pushToast,
  } = useOs();
  const { firebaseUser, profile, isCloudAdmin } = useFirebaseAuth();
  const cloudAccountMode = cloudAuthActive || Boolean(firebaseUser);
  const openCloudAccounts = () => document.getElementById('cloud-account-management')?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  const dict = getDict(lang);
  const [tab, setTab] = useState<'users' | 'company' | 'master' | 'audit' | 'diagnostics'>('users');
  const [diagResult, setDiagResult] = useState<string | null>(null);
  const [clearModalOpen, setClearModalOpen] = useState(false);
  const [clearCloud, setClearCloud] = useState(true);
  const [clearInvites, setClearInvites] = useState(false);
  const [clearingData, setClearingData] = useState(false);
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [confirmDeleteUserId, setConfirmDeleteUserId] = useState<string | null>(null);
  const [confirmPurgeDemo, setConfirmPurgeDemo] = useState(false);
  const [userDraft, setUserDraft] = useState({ name: '', title: '', departmentId: '' });
  const [userSearch, setUserSearch] = useState('');
  const [userDeptFilter, setUserDeptFilter] = useState('ALL');
  const [addingStaff, setAddingStaff] = useState(false);
  const [newStaff, setNewStaff] = useState({
    name: '',
    email: '',
    title: '',
    departmentId: state.departments[0]?.id || 'dept-sales',
    role: 'sales_executive' as RoleId,
    managerId: '',
    phone: '',
  });
  const [editingDeptId, setEditingDeptId] = useState<string | null>(null);
  const [deptDraft, setDeptDraft] = useState({ name: '', code: '', monthlyTargetUsd: 0 });
  const [addingDept, setAddingDept] = useState(false);
  const [newDept, setNewDept] = useState({ code: '', name: '', monthlyTargetUsd: 0 });
  const [ratesDraft, setRatesDraft] = useState(state.company.usdToCurrency);
  const [minMargin, setMinMargin] = useState(state.company.minMarginApprovalPct);
  const [maxDisc, setMaxDisc] = useState(state.company.maxDiscountNoApprovalPct);
  const [makerChecker, setMakerChecker] = useState(state.company.enforceMakerCheckerProfit);
  const [companyDraftBase, setCompanyDraftBase] = useState(state.company);
  const [savingCompany, setSavingCompany] = useState(false);
  const [savedCompanyPatch, setSavedCompanyPatch] = useState<CompanySettingsUpdate | null>(null);
  const companyEditorGenerationRef = useRef(0);
  const companyDirty = minMargin !== companyDraftBase.minMarginApprovalPct || maxDisc !== companyDraftBase.maxDiscountNoApprovalPct
    || makerChecker !== companyDraftBase.enforceMakerCheckerProfit
    || (['VND', 'EUR', 'CNY', 'SGD', 'JPY'] as const).some((currency) => ratesDraft[currency] !== companyDraftBase.usdToCurrency[currency]);
  const resetCompanyDraft = () => {
    setCompanyDraftBase(state.company); setRatesDraft(state.company.usdToCurrency);
    setMinMargin(state.company.minMarginApprovalPct); setMaxDisc(state.company.maxDiscountNoApprovalPct);
    setMakerChecker(state.company.enforceMakerCheckerProfit); setSavedCompanyPatch(null);
  };
  useEffect(() => {
    companyEditorGenerationRef.current += 1;
    resetCompanyDraft(); setSavingCompany(false);
    return () => { companyEditorGenerationRef.current += 1; };
  }, [currentUser.id, firebaseUser]);
  useEffect(() => {
    const confirmedSaved = savedCompanyPatch &&
      (['minMarginApprovalPct', 'maxDiscountNoApprovalPct', 'enforceMakerCheckerProfit'] as const).every((field) =>
        !Object.hasOwn(savedCompanyPatch, field) || savedCompanyPatch[field] === state.company[field]) &&
      Object.entries(savedCompanyPatch.usdToCurrency || {}).every(([currency, value]) => state.company.usdToCurrency[currency as CurrencyCode] === value);
    if (!companyDirty || confirmedSaved) resetCompanyDraft();
  }, [state.company, companyDirty, savedCompanyPatch]);

  const handleConfirmClearAll = async () => {
    setClearingData(true);
    try {
      clearAllBusinessData();
      if (isCloudAdmin && firebaseUser && clearCloud) {
        const res = await clearCloudBusinessData({ includeInvites: clearInvites });
        await writeCloudAuditLog({
          actorUid: firebaseUser.uid,
          actorName: profile?.displayName || firebaseUser.email || 'Admin',
          actorRole: profile?.role || 'super_admin',
          module: 'admin',
          action: 'CLOUD_TEST_DATA_CLEARED',
          summary: `Deleted customers=${res.customers}, rates=${res.rates}, quotations=${res.quotations}, invites=${res.invites}.`,
          severity: 'WARNING',
        });
        pushToast({
          title:
            lang === 'vi'
              ? `Đã xóa cả dữ liệu Cloud Firestore (${res.customers} KH, ${res.rates} giá, ${res.quotations} báo giá)`
              : `Cleared Cloud Firestore (${res.customers} customers, ${res.rates} rates, ${res.quotations} quotes)`,
          tone: 'success',
        });
      }
      setClearModalOpen(false);
    } catch (err) {
      pushToast({
        title: lang === 'vi' ? 'Xóa dữ liệu Cloud thất bại' : 'Cloud clear failed',
        description: err instanceof Error ? err.message : undefined,
        tone: 'error',
      });
    } finally {
      setClearingData(false);
    }
  };

  if (!can('admin:manage') && !can('audit:view')) {
    return (
      <PermissionDeniedView
        title={dict.noPermissionTitle}
        description={dict.noPermissionDesc}
        roleLabel={ROLE_LABELS[currentUser.role][lang]}
        backLabel={dict.goDashboard}
        onBack={() => setActiveModule('dashboard')}
      />
    );
  }

  const handleSaveCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingCompany) return;
    const fields = ['minMarginApprovalPct', 'maxDiscountNoApprovalPct', 'enforceMakerCheckerProfit'] as const;
    const currencies = ['VND', 'EUR', 'CNY', 'SGD', 'JPY'] as const;
    if (companyDirty && (fields.some((field) => state.company[field] !== companyDraftBase[field])
      || currencies.some((currency) => state.company.usdToCurrency[currency] !== companyDraftBase.usdToCurrency[currency]))) {
      pushToast({ title: lang === 'vi' ? 'Cấu hình đã thay đổi trên máy khác' : 'Settings changed on another device',
        description: lang === 'vi' ? 'Tải cấu hình hiện tại và kiểm tra lại bản nháp trước khi lưu.' : 'Reload the current settings and review your draft before saving.', tone: 'warning' });
      return;
    }
    const patch: CompanySettingsUpdate = {};
    if (minMargin !== companyDraftBase.minMarginApprovalPct) patch.minMarginApprovalPct = minMargin;
    if (maxDisc !== companyDraftBase.maxDiscountNoApprovalPct) patch.maxDiscountNoApprovalPct = maxDisc;
    if (makerChecker !== companyDraftBase.enforceMakerCheckerProfit) patch.enforceMakerCheckerProfit = makerChecker;
    for (const currency of currencies) if (ratesDraft[currency] !== companyDraftBase.usdToCurrency[currency]) {
      (patch.usdToCurrency ||= {})[currency] = ratesDraft[currency];
    }
    setSavingCompany(true);
    const generation = companyEditorGenerationRef.current;
    try {
      const saved = await updateCompanySettings(patch);
      if (saved && generation === companyEditorGenerationRef.current) setSavedCompanyPatch(patch);
    } finally { if (generation === companyEditorGenerationRef.current) setSavingCompany(false); }
  };

  const handleDownloadBackup = () => {
    const json = exportBackupJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sunrise-business-os-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast({ title: lang === 'vi' ? 'Đã xuất JSON dữ liệu và metadata.' : 'Exported workspace data and metadata JSON.',
      description: lang === 'vi' ? 'Tệp này không chứa tệp gốc hoặc cache tệp cũ của trình duyệt. Chưa được xóa cache cũ chỉ dựa vào bản xuất này.' : 'This export contains no original files or legacy browser file cache. Do not clear legacy cache based on this export.', tone: 'success' });
  };

  const runDiagnostics = async () => {
    try {
      const res = await fetch('/api/health');
      const data = await res.json();
      setDiagResult(
        JSON.stringify(
          {
            serverHealth: data,
            records: {
              users: state.users.length,
              customers: state.customers.length,
              rates: state.rates.length,
              quotations: state.quotations.length,
              shipments: state.shipments.length,
              invoices: state.invoices.length,
              auditLogs: state.auditLogs.length,
            },
            policies: {
              makerCheckerProfit: state.company.enforceMakerCheckerProfit,
              minMarginApprovalPct: state.company.minMarginApprovalPct,
            },
          },
          null,
          2
        )
      );
    } catch {
      setDiagResult('Unable to reach /api/health endpoint.');
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title={lang === 'vi' ? 'Cài Đặt Hệ Thống & Phân Quyền' : 'System Settings & Access'}
        subtitle={
          lang === 'vi'
            ? 'Quản lý tài khoản nhân viên, phân quyền vai trò, tỷ giá quy đổi, ngưỡng lợi nhuận và nhật ký thay đổi.'
            : 'Manage user roles, FX rates, margin rules, master data, audit logs, and backups.'
        }
      />

      <SegmentedTabs
        tabs={[
          { id: 'users', label: lang === 'vi' ? 'Người dùng & RBAC' : 'Users & RBAC' },
          { id: 'company', label: lang === 'vi' ? 'Cấu hình & Tỷ giá' : 'Company & FX' },
          { id: 'master', label: lang === 'vi' ? 'Dữ liệu danh mục' : 'Master Data' },
          { id: 'audit', label: lang === 'vi' ? 'Nhật ký kiểm toán' : 'Audit Logs', count: state.auditLogs.length },
          { id: 'diagnostics', label: lang === 'vi' ? 'Sao lưu & Chẩn đoán' : 'Backup & Diagnostics' },
        ]}
        activeId={tab}
        onChange={(id) => setTab(id as any)}
      />

      <AnimatePresence mode="wait" initial={false}>
      <AnimatedTabPanel key={tab} tabKey={tab}>
      {tab === 'users' && (
        <div className="space-y-5">
          {/* Cloud Firestore Registration Approvals & 5-Tier RBAC */}
          <section id="cloud-account-management" className="scroll-mt-4"><CloudRbacPanel onOpenCompanySettings={() => setTab('company')} /></section>

          {/* 4-Tier Management Hierarchy & Sales Team Assignment */}
          <OrgStructureCard />

          {/* 5-Tier Hierarchy Overview Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3">
            {CORE_5_ROLES.map((roleId) => {
              const meta = ROLE_LABELS[roleId];
              const count = state.users.filter((u) => u.role === roleId).length;
              return (
                <GlassCard key={roleId} padding="sm" className="flex flex-col justify-between gap-2.5">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10.5px] font-bold ${meta.badgeColor}`}>
                        {lang === 'vi' ? `Cấp ${meta.tier}` : `Tier ${meta.tier}`}
                      </span>
                      <span className="font-mono tabular-nums text-[11px] text-slate-400">
                        {count} {lang === 'vi' ? 'nhân sự' : 'user(s)'}
                      </span>
                    </div>
                    <h3 className="mt-2 text-sm font-bold text-slate-900 dark:text-white leading-snug">
                      {meta.shortLabel}
                    </h3>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                      {lang === 'vi' ? meta.descVi : meta.descEn}
                    </p>
                  </div>
                  <p className="text-[10.5px] font-mono tabular-nums text-slate-400 pt-2 border-t border-slate-200/70 dark:border-slate-800">
                    {ROLE_PERMISSIONS[roleId].length} {lang === 'vi' ? 'quyền hệ thống' : 'permissions'}
                  </p>
                </GlassCard>
              );
            })}
          </div>

          {/* User Accounts & Role Assignment Table */}
          <GlassCard padding="none" className="overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200/80 dark:border-slate-800 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    {lang === 'vi' ? 'Danh sách tài khoản & Quản lý nhân sự' : 'Staff Directory & Role Assignment'}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {can('admin:manage')
                      ? lang === 'vi'
                        ? 'Tìm kiếm, lọc theo phòng ban, thêm nhân sự mới hoặc sửa chức vụ trực tiếp.'
                        : 'Search, filter by department, add staff, or edit titles inline.'
                      : lang === 'vi'
                      ? 'Chế độ chỉ xem: Chỉ Admin (Cấp 5) mới có quyền thay đổi vai trò nhân sự.'
                      : 'Read-only: Only Admin (Tier 5) can reassign user roles.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono tabular-nums text-xs text-slate-500">
                    {state.users.length} {lang === 'vi' ? 'nhân sự' : 'staff'}
                  </span>
                  {!cloudAccountMode && can('admin:manage') &&
                    (() => {
                      const demoCount = state.users.filter((u) => isDemoTestUser(u) && u.id !== currentUser.id).length;
                      if (demoCount === 0) return null;
                      return confirmPurgeDemo ? (
                        <div className="inline-flex items-center gap-1.5">
                          <DangerButton
                            size="sm"
                            type="button"
                            onClick={() => {
                              purgeDemoTestUsers();
                              setConfirmPurgeDemo(false);
                            }}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            {lang === 'vi' ? `Xác nhận xóa ${demoCount} TK test` : `Confirm delete ${demoCount}`}
                          </DangerButton>
                          <SecondaryButton size="sm" type="button" onClick={() => setConfirmPurgeDemo(false)}>
                            {lang === 'vi' ? 'Hủy' : 'Cancel'}
                          </SecondaryButton>
                        </div>
                      ) : (
                        <DangerButton size="sm" type="button" onClick={() => setConfirmPurgeDemo(true)}>
                          <Trash2 className="w-3.5 h-3.5" />
                          {lang === 'vi' ? `Xóa ${demoCount} TK test` : `Delete ${demoCount} test`}
                        </DangerButton>
                      );
                    })()}
                  {!cloudAccountMode && can('admin:manage') && (
                    <PrimaryButton size="sm" type="button" onClick={() => setAddingStaff((v) => !v)}>
                      <Plus className="w-3.5 h-3.5" />
                      {lang === 'vi' ? 'Thêm nhân sự' : 'Add Staff'}
                    </PrimaryButton>
                  )}
                </div>
              </div>

              {cloudAccountMode && <div role="status" className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-200">
                <p>{lang === 'vi'
                  ? 'Danh bạ này hiển thị tài khoản đã đồng bộ. Dùng phần quản lý Cloud phía trên để mời nhân sự, sửa hồ sơ, đổi quyền hoặc tạm khóa tài khoản.'
                  : 'This directory shows synchronized accounts. Use Cloud account management above to invite staff, edit profiles, change roles or suspend an account.'}</p>
                <button type="button" className="mt-2 font-semibold underline underline-offset-2" onClick={openCloudAccounts}>
                  {lang === 'vi' ? 'Mở quản lý tài khoản Cloud' : 'Open Cloud account management'}
                </button>
              </div>}

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder={lang === 'vi' ? 'Tìm theo tên, chức vụ, email...' : 'Search name, title, email...'}
                    className="w-full pl-9 pr-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                  />
                </div>
                <select
                  value={userDeptFilter}
                  onChange={(e) => setUserDeptFilter(e.target.value)}
                  className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                >
                  <option value="ALL">{lang === 'vi' ? 'Tất cả phòng ban' : 'All Departments'}</option>
                  {state.departments.map((d) => (
                    <option key={d.id} value={d.id}>{d.name}</option>
                  ))}
                </select>
              </div>

              {!cloudAccountMode && addingStaff && can('admin:manage') && (
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2 text-xs">
                  <input
                    value={newStaff.name}
                    onChange={(e) => setNewStaff({ ...newStaff, name: e.target.value })}
                    placeholder={lang === 'vi' ? 'Họ và tên *' : 'Full name *'}
                    className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                  />
                  <input
                    type="email"
                    value={newStaff.email}
                    onChange={(e) => setNewStaff({ ...newStaff, email: e.target.value })}
                    placeholder="Email *"
                    className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                  />
                  <input
                    value={newStaff.title}
                    onChange={(e) => setNewStaff({ ...newStaff, title: e.target.value })}
                    placeholder={lang === 'vi' ? 'Chức vụ' : 'Job title'}
                    className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                  />
                  <select
                    value={newStaff.departmentId}
                    onChange={(e) => setNewStaff({ ...newStaff, departmentId: e.target.value })}
                    className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                  >
                    {state.departments.map((d) => (
                      <option key={d.id} value={d.id}>{d.name}</option>
                    ))}
                  </select>
                  <select
                    value={newStaff.role}
                    onChange={(e) => setNewStaff({ ...newStaff, role: e.target.value as RoleId })}
                    className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                  >
                    {CORE_5_ROLES.map((r) => (
                      <option key={r} value={r}>{`C${ROLE_LABELS[r].tier} · ${ROLE_LABELS[r][lang]}`}</option>
                    ))}
                  </select>
                  {newStaff.role === 'sales_executive' && (
                    <select
                      value={newStaff.managerId}
                      onChange={(e) => setNewStaff({ ...newStaff, managerId: e.target.value })}
                      className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800"
                    >
                      <option value="">{lang === 'vi' ? '— Chọn Sale Manager —' : '— Select Manager —'}</option>
                      {getSalesManagers(state.users).map((m) => (
                        <option key={m.id} value={m.id}>{m.name}</option>
                      ))}
                    </select>
                  )}
                  <div className="flex gap-1.5">
                    <PrimaryButton
                      size="sm"
                      type="button"
                      className="flex-1"
                      onClick={() => {
                        if (!newStaff.name.trim() || !newStaff.email.trim()) return;
                        addLocalStaffMember({
                          ...newStaff,
                          managerId: newStaff.role === 'sales_executive' ? newStaff.managerId || undefined : undefined,
                        });
                        setNewStaff({
                          name: '',
                          email: '',
                          title: '',
                          departmentId: state.departments[0]?.id || 'dept-sales',
                          role: 'sales_executive',
                          managerId: '',
                          phone: '',
                        });
                        setAddingStaff(false);
                      }}
                    >
                      <Save className="w-3.5 h-3.5" />
                      {lang === 'vi' ? 'Lưu' : 'Save'}
                    </PrimaryButton>
                    <SecondaryButton size="sm" type="button" onClick={() => setAddingStaff(false)}>
                      <X className="w-3.5 h-3.5" />
                    </SecondaryButton>
                  </div>
                </div>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200/80 dark:border-slate-800 text-[11px] text-slate-500">
                    <th className="py-3 px-4">{lang === 'vi' ? 'Người dùng & Chức vụ' : 'User & Title'}</th>
                    <th className="py-3 px-4">{lang === 'vi' ? 'Phòng ban' : 'Department'}</th>
                    <th className="py-3 px-4">{lang === 'vi' ? 'Cấp bậc' : 'Tier'}</th>
                    <th className="py-3 px-4">{lang === 'vi' ? 'Vai trò RBAC' : 'RBAC Role'}</th>
                    <th className="py-3 px-4">{lang === 'vi' ? 'Quản lý trực tiếp' : 'Direct Manager'}</th>
                    <th className="py-3 px-4 text-right">{lang === 'vi' ? 'Thao tác' : 'Actions'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/65 dark:divide-slate-800/70">
                  {state.users
                    .filter((u) => {
                      if (userDeptFilter !== 'ALL' && u.departmentId !== userDeptFilter) return false;
                      const q = userSearch.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        u.name.toLowerCase().includes(q) ||
                        u.email.toLowerCase().includes(q) ||
                        u.title.toLowerCase().includes(q)
                      );
                    })
                    .map((u) => {
                    const dept = state.departments.find((d) => d.id === u.departmentId);
                    const meta = ROLE_LABELS[u.role];
                    const isEditing = !cloudAccountMode && editingUserId === u.id;
                    return (
                      <tr key={u.id}>
                        <td className="py-3.5 px-4">
                          {isEditing ? (
                            <div className="space-y-1.5 min-w-[200px]">
                              <input
                                value={userDraft.name}
                                onChange={(e) => setUserDraft({ ...userDraft, name: e.target.value })}
                                placeholder={lang === 'vi' ? 'Họ tên' : 'Full name'}
                                className="w-full px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
                              />
                              <input
                                value={userDraft.title}
                                onChange={(e) => setUserDraft({ ...userDraft, title: e.target.value })}
                                placeholder={lang === 'vi' ? 'Tên chức vụ' : 'Job title'}
                                className="w-full px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
                              />
                            </div>
                          ) : (
                            <>
                              <p className="font-semibold text-slate-900 dark:text-white">{u.name}</p>
                              <p className="text-[11px] text-slate-600 dark:text-slate-300">{u.title}</p>
                              <p className="text-[11px] font-mono text-slate-400">{u.email}</p>
                            </>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-slate-600 dark:text-slate-400">
                          {isEditing ? (
                            <select
                              value={userDraft.departmentId}
                              onChange={(e) => setUserDraft({ ...userDraft, departmentId: e.target.value })}
                              className="px-2 py-1.5 rounded-lg text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                            >
                              {state.departments.map((d) => (
                                <option key={d.id} value={d.id}>{d.name}</option>
                              ))}
                            </select>
                          ) : (
                            dept?.name
                          )}
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10.5px] font-semibold ${meta.badgeColor}`}>
                            {lang === 'vi' ? `Cấp ${meta.tier}` : `Tier ${meta.tier}`}
                          </span>
                        </td>
                        <td className="py-3.5 px-4">
                          <select
                            disabled={cloudAccountMode || !can('admin:manage')}
                            value={u.role}
                            onChange={(e) => updateUserRole(u.id, e.target.value as RoleId)}
                            className="px-2.5 py-1.5 rounded-lg text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 disabled:opacity-60"
                          >
                            <optgroup label={lang === 'vi' ? 'Phân hệ 5 cấp chính' : 'Core 5-Tier Roles'}>
                              {CORE_5_ROLES.map((r) => (
                                <option key={r} value={r}>
                                  {`C${ROLE_LABELS[r].tier} · ${ROLE_LABELS[r][lang]}`}
                                </option>
                              ))}
                            </optgroup>
                            <optgroup label={lang === 'vi' ? 'Vai trò bổ trợ' : 'Supplemental Role'}>
                              <option value="finance_controller">
                                {`C${ROLE_LABELS.finance_controller.tier} · ${ROLE_LABELS.finance_controller[lang]}`}
                              </option>
                            </optgroup>
                          </select>
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          {u.role === 'sales_executive' ? (
                            <select
                              disabled={cloudAccountMode || !canAssignManager(currentUser)}
                              value={u.managerId || ''}
                              onChange={(e) => updateUserManager(u.id, e.target.value || undefined)}
                              className="px-2 py-1.5 rounded-lg text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 disabled:opacity-60"
                            >
                              <option value="">{lang === 'vi' ? '— Chưa phân team —' : '— Unassigned —'}</option>
                              {getSalesManagers(state.users).map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.name}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="text-[11px] text-slate-400">
                              {u.role === 'sales_manager'
                                ? lang === 'vi'
                                  ? 'Quản lý team'
                                  : 'Team Lead'
                                : '—'}
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          {cloudAccountMode ? (
                            <button type="button" onClick={openCloudAccounts} className="text-xs font-semibold text-blue-700 underline underline-offset-2 dark:text-blue-300">
                              {lang === 'vi' ? 'Quản lý trên Cloud' : 'Manage in Cloud'}
                            </button>
                          ) : can('admin:manage') ? (
                            isEditing ? (
                              <div className="inline-flex items-center gap-1.5">
                                <PrimaryButton
                                  size="sm"
                                  type="button"
                                  onClick={() => {
                                    updateUserProfile(u.id, userDraft);
                                    setEditingUserId(null);
                                  }}
                                >
                                  <Save className="w-3.5 h-3.5" />
                                  {lang === 'vi' ? 'Lưu' : 'Save'}
                                </PrimaryButton>
                                <SecondaryButton size="sm" type="button" onClick={() => setEditingUserId(null)}>
                                  <X className="w-3.5 h-3.5" />
                                </SecondaryButton>
                              </div>
                            ) : confirmDeleteUserId === u.id ? (
                              <div className="inline-flex items-center gap-1.5">
                                <DangerButton
                                  size="sm"
                                  type="button"
                                  onClick={() => {
                                    removeLocalStaffMember(u.id);
                                    setConfirmDeleteUserId(null);
                                  }}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  {lang === 'vi' ? 'Xác nhận' : 'Confirm'}
                                </DangerButton>
                                <SecondaryButton size="sm" type="button" onClick={() => setConfirmDeleteUserId(null)}>
                                  {lang === 'vi' ? 'Hủy' : 'Cancel'}
                                </SecondaryButton>
                              </div>
                            ) : (
                              <div className="inline-flex items-center gap-1.5">
                                <SecondaryButton
                                  size="sm"
                                  type="button"
                                  onClick={() => {
                                    setConfirmDeleteUserId(null);
                                    setEditingUserId(u.id);
                                    setUserDraft({
                                      name: u.name,
                                      title: u.title,
                                      departmentId: u.departmentId,
                                    });
                                  }}
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                  {lang === 'vi' ? 'Sửa chức vụ' : 'Edit Title'}
                                </SecondaryButton>
                                {u.id !== currentUser.id && state.users.length > 1 ? (
                                  <button
                                    type="button"
                                    aria-label={lang === 'vi' ? `Xóa ${u.name}` : `Delete ${u.name}`}
                                    title={lang === 'vi' ? 'Xóa tài khoản này' : 'Delete account'}
                                    onClick={() => setConfirmDeleteUserId(u.id)}
                                    className="inline-flex items-center justify-center min-h-[32px] px-2.5 rounded-lg border border-rose-200 dark:border-rose-900/70 bg-rose-50/70 dark:bg-rose-950/35 text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-950/65 text-xs font-semibold gap-1 transition cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    <span className="hidden sm:inline">{lang === 'vi' ? 'Xóa' : 'Delete'}</span>
                                  </button>
                                ) : (
                                  <span className="text-[11px] font-medium text-slate-400 px-2">
                                    {lang === 'vi' ? 'Đang dùng' : 'You'}
                                  </span>
                                )}
                              </div>
                            )
                          ) : (
                            <StatusText label={u.mfaEnabled ? 'ENABLED' : 'OFF'} tone={u.mfaEnabled ? 'success' : 'warning'} />
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </GlassCard>

          {/* 5-Tier Governance Matrix Table */}
          <GlassCard padding="none" className="overflow-hidden">
            <div className="px-4 py-3.5 border-b border-slate-200/80 dark:border-slate-800">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                {lang === 'vi'
                  ? 'Ma trận Phân quyền 5 Cấp (Quy định tiếp cận & quản trị)'
                  : '5-Tier Governance & Access Matrix'}
              </h3>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                {lang === 'vi'
                  ? 'So sánh rõ phạm vi tiếp cận từng phân hệ giữa Admin, CEO, Sale Manager, Pricing và Sale Executive.'
                  : 'Module-by-module access levels across Admin, CEO, Sale Manager, Pricing, and Sale Executive.'}
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse min-w-[780px]">
                <thead>
                  <tr className="border-b border-slate-200/80 dark:border-slate-800 text-[11px] text-slate-500 bg-slate-50/70 dark:bg-slate-900/50">
                    <th className="py-3 px-4 w-[240px]">{lang === 'vi' ? 'Phân hệ / Nghiệp vụ' : 'Module / Function'}</th>
                    {CORE_5_ROLES.map((roleId) => (
                      <th key={roleId} className="py-3 px-3 text-center">
                        <div className="font-bold text-slate-900 dark:text-white">
                          {ROLE_LABELS[roleId].shortLabel}
                        </div>
                        <div className="text-[10px] font-mono text-slate-400">
                          {lang === 'vi' ? `Cấp ${ROLE_LABELS[roleId].tier}` : `Tier ${ROLE_LABELS[roleId].tier}`}
                        </div>
                      </th>
                    ))}
                    <th className="py-3 px-4">{lang === 'vi' ? 'Nguyên tắc quản trị' : 'Governance Note'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/65 dark:divide-slate-800/70">
                  {GOVERNANCE_MATRIX_ROWS.map((row) => (
                    <tr key={row.moduleId} className="hover:bg-slate-50/60 dark:hover:bg-slate-900/35">
                      <td className="py-3 px-4 font-semibold text-slate-900 dark:text-slate-100">
                        {lang === 'vi' ? row.labelVi : row.labelEn}
                      </td>
                      {CORE_5_ROLES.map((roleId) => {
                        const lvl = row.levels[roleId];
                        const lbl = ACCESS_LEVEL_LABELS[lvl];
                        return (
                          <td key={roleId} className="py-3 px-3 text-center">
                            <span className={`inline-flex items-center justify-center px-2 py-0.5 rounded-md text-[10.5px] font-semibold whitespace-nowrap ${lbl.className}`}>
                              {lang === 'vi' ? lbl.vi : lbl.en}
                            </span>
                          </td>
                        );
                      })}
                      <td className="py-3 px-4 text-[11px] text-slate-500 dark:text-slate-400">
                        {row.noteVi}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </GlassCard>
        </div>
      )}

      {tab === 'company' && (
        <GlassCard padding="lg">
          <form onSubmit={handleSaveCompany} className="space-y-6 text-xs max-w-3xl">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-semibold mb-1">{lang === 'vi' ? 'Ngưỡng biên LN cảnh báo Manager theo dõi (%)' : 'Advisory Margin Watch Threshold (%)'}</label>
                <input type="number" disabled={savingCompany || !can('admin:manage')} value={minMargin} onChange={(e) => setMinMargin(Number(e.target.value))} className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono" />
              </div>
              <div>
                <label className="block font-semibold mb-1">{lang === 'vi' ? 'Ngưỡng chiết khấu cảnh báo Manager theo dõi (%)' : 'Advisory Discount Watch Threshold (%)'}</label>
                <input type="number" disabled={savingCompany || !can('admin:manage')} value={maxDisc} onChange={(e) => setMaxDisc(Number(e.target.value))} className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono" />
              </div>
            </div>

            <label className="flex items-center gap-3 p-3.5 rounded-xl bg-blue-500/8 border border-blue-500/20 cursor-pointer">
              <input
                type="checkbox"
                disabled={savingCompany || !can('admin:manage')}
                checked={makerChecker}
                onChange={(e) => setMakerChecker(e.target.checked)}
                className="accent-blue-600 w-4 h-4"
              />
              <div>
                <p className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-blue-600" />
                  {lang === 'vi' ? 'Bật chính sách kiểm soát kép (Maker-Checker) khi duyệt Profit' : 'Enforce Maker-Checker Shipment Profit Approval'}
                </p>
                <p className="text-[11px] text-slate-500">
                  {lang === 'vi' ? 'Ngăn nhân viên kinh doanh tự phê duyệt lợi nhuận cho lô hàng do chính mình phụ trách.' : 'Prevents sales owners from self-approving profit on their own shipments.'}
                </p>
              </div>
            </label>

            <div>
              <h3 className="font-bold text-slate-900 dark:text-white mb-3">
                {lang === 'vi' ? 'Bảng Tỷ giá Quy đổi chuẩn (1 USD = ...)' : 'Corporate Exchange Rates (1 USD = ...)'}
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {(['VND', 'EUR', 'CNY', 'SGD', 'JPY'] as CurrencyCode[]).map((ccy) => (
                  <div key={ccy}>
                    <label className="block font-mono font-semibold mb-1">USD → {ccy}</label>
                    <input
                      type="number"
                      step="0.01"
                      disabled={savingCompany || !can('admin:manage')}
                      value={ratesDraft[ccy]}
                      onChange={(e) => setRatesDraft({ ...ratesDraft, [ccy]: Number(e.target.value) })}
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono"
                    />
                  </div>
                ))}
              </div>
            </div>

            {can('admin:manage') && (
              <div className="flex flex-wrap gap-2">
                <PrimaryButton type="submit" disabled={savingCompany}>{savingCompany
                  ? (lang === 'vi' ? 'Đang chờ xác nhận…' : 'Waiting for confirmation…')
                  : (lang === 'vi' ? 'Lưu cấu hình hệ thống' : 'Save System Policies')}</PrimaryButton>
                <SecondaryButton type="button" disabled={savingCompany} onClick={resetCompanyDraft}>{lang === 'vi' ? 'Tải cấu hình hiện tại' : 'Reload current settings'}</SecondaryButton>
              </div>
            )}
          </form>
        </GlassCard>
      )}

      {tab === 'master' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <GlassCard padding="lg" className="space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {lang === 'vi' ? 'Danh mục Cảng biển & Sân bay (UN/LOCODE)' : 'Ports & Airports Master Data'}
            </h3>
            <div className="divide-y divide-slate-200/70 dark:divide-slate-800 text-xs max-h-80 overflow-y-auto">
              {state.ports.map((p) => (
                <div key={p.code} className="py-2.5 flex items-center justify-between">
                  <div>
                    <span className="font-mono font-bold text-slate-900 dark:text-white">{p.code}</span>
                    <span className="mx-2 text-slate-400">·</span>
                    <span className="text-slate-700 dark:text-slate-300">{p.name}</span>
                  </div>
                  <span className="text-slate-500">{p.country} ({p.type})</span>
                </div>
              ))}
            </div>
          </GlassCard>

          <GlassCard padding="lg" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {lang === 'vi' ? 'Cơ cấu Phòng ban Doanh nghiệp' : 'Corporate Departments'}
              </h3>
              {!cloudAccountMode && can('admin:manage') && (
                <SecondaryButton size="sm" type="button" onClick={() => setAddingDept((v) => !v)}>
                  <Plus className="w-3.5 h-3.5" />
                  {lang === 'vi' ? 'Thêm phòng ban' : 'Add Department'}
                </SecondaryButton>
              )}
            </div>

            {cloudAccountMode && <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
              {lang === 'vi'
                ? 'Danh mục phòng ban đang chỉ đọc. Chưa có luồng lưu danh mục dùng chung; giữ các mã phòng ban đã cấu hình cho tới khi đối soát và triển khai danh mục chung.'
                : 'The department catalog is read-only. Shared catalog editing is not available yet; keep the configured department IDs until the shared catalog has been reviewed and deployed.'}
            </p>}

            {!cloudAccountMode && addingDept && can('admin:manage') && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  addDepartment(newDept);
                  setNewDept({ code: '', name: '', monthlyTargetUsd: 0 });
                  setAddingDept(false);
                }}
                className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs"
              >
                <input
                  required
                  value={newDept.code}
                  onChange={(e) => setNewDept({ ...newDept, code: e.target.value.toUpperCase() })}
                  placeholder="Mã (VD: CS)"
                  className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                />
                <input
                  required
                  value={newDept.name}
                  onChange={(e) => setNewDept({ ...newDept, name: e.target.value })}
                  placeholder={lang === 'vi' ? 'Tên phòng ban' : 'Department name'}
                  className="sm:col-span-2 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                />
                <div className="flex gap-1.5">
                  <PrimaryButton size="sm" type="submit" className="flex-1">
                    {lang === 'vi' ? 'Lưu' : 'Save'}
                  </PrimaryButton>
                  <SecondaryButton size="sm" type="button" onClick={() => setAddingDept(false)}>
                    <X className="w-3.5 h-3.5" />
                  </SecondaryButton>
                </div>
              </form>
            )}

            <div className="divide-y divide-slate-200/70 dark:divide-slate-800 text-xs">
              {state.departments.map((d) => {
                const isEditing = !cloudAccountMode && editingDeptId === d.id;
                return (
                  <div key={d.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                    {isEditing ? (
                      <div className="w-full grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                        <input
                          value={deptDraft.code}
                          onChange={(e) => setDeptDraft({ ...deptDraft, code: e.target.value.toUpperCase() })}
                          placeholder="Mã"
                          className="sm:col-span-2 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono"
                        />
                        <input
                          value={deptDraft.name}
                          onChange={(e) => setDeptDraft({ ...deptDraft, name: e.target.value })}
                          placeholder={lang === 'vi' ? 'Tên phòng ban' : 'Department name'}
                          className="sm:col-span-5 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                        />
                        <input
                          type="number"
                          value={deptDraft.monthlyTargetUsd}
                          onChange={(e) => setDeptDraft({ ...deptDraft, monthlyTargetUsd: Number(e.target.value) })}
                          placeholder="Target USD"
                          className="sm:col-span-3 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 tabular-nums"
                        />
                        <div className="sm:col-span-2 flex justify-end gap-1">
                          <PrimaryButton
                            size="sm"
                            type="button"
                            onClick={() => {
                              updateDepartment(d.id, deptDraft);
                              setEditingDeptId(null);
                            }}
                          >
                            <Save className="w-3.5 h-3.5" />
                          </PrimaryButton>
                          <SecondaryButton size="sm" type="button" onClick={() => setEditingDeptId(null)}>
                            <X className="w-3.5 h-3.5" />
                          </SecondaryButton>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div>
                          <p className="font-semibold text-slate-900 dark:text-white">{d.name}</p>
                          <p className="font-mono text-[11px] text-slate-500">{d.code} · {d.memberCount} members</p>
                        </div>
                        <div className="flex items-center gap-2.5">
                          <span className="font-mono font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                            Target ${d.monthlyTargetUsd.toLocaleString()}/mo
                          </span>
                          {!cloudAccountMode && can('admin:manage') && (
                            <SecondaryButton
                              size="sm"
                              type="button"
                              onClick={() => {
                                setEditingDeptId(d.id);
                                setDeptDraft({
                                  name: d.name,
                                  code: d.code,
                                  monthlyTargetUsd: d.monthlyTargetUsd,
                                });
                              }}
                            >
                              <Pencil className="w-3.5 h-3.5" />
                              {lang === 'vi' ? 'Sửa' : 'Edit'}
                            </SecondaryButton>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </GlassCard>
        </div>
      )}

      {tab === 'audit' && (
        <GlassCard padding="none" className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200/80 dark:border-slate-800 text-[11px] text-slate-500">
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-4">{lang === 'vi' ? 'Nhân sự / Vai trò' : 'Actor / Role'}</th>
                  <th className="py-3 px-4">{lang === 'vi' ? 'Hành động' : 'Action'}</th>
                  <th className="py-3 px-4">{lang === 'vi' ? 'Chi tiết kiểm toán' : 'Audit Summary'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/65 dark:divide-slate-800/70">
                {state.auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                      {log.timestamp.replace('T', ' ').slice(0, 19)}
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-semibold text-slate-900 dark:text-white">{log.userName}</p>
                      <p className="font-mono text-[10px] text-slate-500">{log.role} · {log.ipAddress}</p>
                    </td>
                    <td className="py-3 px-4 font-mono">
                      <StatusText
                        label={log.action}
                        tone={log.severity === 'CRITICAL' ? 'danger' : log.severity === 'WARNING' ? 'warning' : 'info'}
                      />
                    </td>
                    <td className="py-3 px-4 text-slate-700 dark:text-slate-300">{log.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </GlassCard>
      )}

      {tab === 'diagnostics' && (
        <GlassCard padding="lg" className="space-y-5 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <PrimaryButton size="sm" onClick={runDiagnostics}>
              <Activity className="w-4 h-4" />
              {lang === 'vi' ? 'Chạy kiểm tra chẩn đoán hệ thống' : 'Run System Diagnostics'}
            </PrimaryButton>
            <SecondaryButton size="sm" onClick={handleDownloadBackup}>
              <Download className="w-4 h-4" />
              {lang === 'vi' ? 'Xuất JSON dữ liệu / metadata' : 'Export Data / Metadata JSON'}
            </SecondaryButton>
            {can('admin:manage') && (
              <>
                <DangerButton size="sm" onClick={() => setClearModalOpen(true)}>
                  <Trash2 className="w-4 h-4" />
                  {lang === 'vi' ? 'Xóa toàn bộ dữ liệu thử nghiệm' : 'Clear All Test Data'}
                </DangerButton>
                <SecondaryButton size="sm" onClick={resetDemoWorkspace}>
                  <RotateCcw className="w-4 h-4" />
                  {lang === 'vi' ? 'Nạp lại dữ liệu mẫu QA' : 'Load QA Sample Data'}
                </SecondaryButton>
              </>
            )}
          </div>

          <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
            {lang === 'vi'
              ? 'JSON chỉ sao lưu dữ liệu và metadata đang có quyền xem, không chứa tệp gốc trên máy chủ hoặc byte tệp trong cache trình duyệt cũ. Công cụ hiện tại chưa xuất cache tệp cũ. Giữ nguyên cache đó; cần sao lưu tệp gốc và kiểm tra khôi phục riêng trước khi xóa dữ liệu trình duyệt.'
              : 'JSON backs up authorized workspace data and metadata, without server originals or file bytes in the legacy browser cache. This tool does not export legacy file cache. Preserve that cache; original-file backup and a separate restore check are required before clearing browser data.'}
          </p>

          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 space-y-1 text-[11.5px] text-slate-600 dark:text-slate-300">
            <p className="font-semibold text-slate-900 dark:text-white">
              {lang === 'vi' ? 'Tóm tắt dữ liệu hiện tại:' : 'Current record counts:'}
            </p>
            <p className="tabular-nums">
              {lang === 'vi'
                ? `${state.customers.length} khách hàng · ${state.rates.length} biểu giá · ${state.quotations.length} báo giá · ${state.shipments.length} lô hàng · ${state.invoices.length} hóa đơn · ${(state.emails || []).length} email · ${state.tasks.length} công việc · ${state.documents.length} tài liệu`
                : `${state.customers.length} customers · ${state.rates.length} rates · ${state.quotations.length} quotes · ${state.shipments.length} shipments · ${state.invoices.length} invoices · ${(state.emails || []).length} emails · ${state.tasks.length} tasks · ${state.documents.length} docs`}
            </p>
          </div>

          {diagResult && (
            <div className="space-y-2">
              <p className="font-semibold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" />
                {lang === 'vi' ? 'Kết quả chẩn đoán Runtime' : 'Runtime Diagnostics Report'}
              </p>
              <pre className="p-4 rounded-xl bg-slate-950 text-slate-200 font-mono text-[11px] overflow-x-auto">
                {diagResult}
              </pre>
            </div>
          )}
        </GlassCard>
      )}
      </AnimatedTabPanel>
      </AnimatePresence>

      <AnimatePresence>
      {clearModalOpen && (
        <motion.div
          key="clear-modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16, ease: MOTION_EASE }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4"
        >
          <motion.div
            key="clear-modal-card"
            initial={{ opacity: 0, scale: 0.94, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 10 }}
            transition={MOTION_SPRING}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-5 space-y-4 text-xs"
          >
            <div className="flex items-start gap-3">
              <span className="w-10 h-10 rounded-xl bg-rose-500/12 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </span>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {lang === 'vi' ? 'Xác nhận xóa toàn bộ dữ liệu thử nghiệm?' : 'Clear all test data?'}
                </h3>
                <p className="mt-1 text-[11.5px] text-slate-600 dark:text-slate-400 leading-relaxed">
                  {lang === 'vi'
                    ? 'Xóa sạch khách hàng CRM, biểu giá, RFQ, báo giá, lô hàng, hóa đơn, email, công việc, tài liệu, KPI, lịch và tin nhắn chat để bắt đầu nhập dữ liệu thật.'
                    : 'Clears CRM customers, rates, RFQs, quotes, shipments, invoices, emails, tasks, documents, KPIs, calendar, and chat messages.'}
                </p>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-emerald-500/8 border border-emerald-500/20 text-[11px] text-emerald-800 dark:text-emerald-300">
              {lang === 'vi'
                ? 'Vẫn giữ nguyên an toàn: tài khoản nhân sự, phân quyền Admin, cấu hình công ty, tỷ giá, phòng ban, danh mục cảng và hãng tàu.'
                : 'Kept safe: user accounts, Admin RBAC, company settings, FX rates, departments, ports, and carriers.'}
            </div>

            {isCloudAdmin && (
              <div className="space-y-2 pt-1">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={clearCloud}
                    onChange={(e) => setClearCloud(e.target.checked)}
                    className="mt-0.5 accent-rose-600 w-4 h-4"
                  />
                  <span className="text-slate-700 dark:text-slate-200 leading-relaxed">
                    {lang === 'vi'
                      ? 'Xóa luôn dữ liệu thử nghiệm trên Cloud Firestore (customers, rates, quotations)'
                      : 'Also delete test data from Cloud Firestore (customers, rates, quotations)'}
                  </span>
                </label>
                {clearCloud && (
                  <label className="flex items-start gap-2.5 pl-6 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={clearInvites}
                      onChange={(e) => setClearInvites(e.target.checked)}
                      className="mt-0.5 accent-rose-600 w-4 h-4"
                    />
                    <span className="text-slate-500 dark:text-slate-400">
                      {lang === 'vi'
                        ? 'Xóa luôn danh sách lời mời (invites) đang có'
                        : 'Also delete existing invite records'}
                    </span>
                  </label>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <SecondaryButton
                type="button"
                size="sm"
                disabled={clearingData}
                onClick={() => setClearModalOpen(false)}
              >
                {lang === 'vi' ? 'Hủy' : 'Cancel'}
              </SecondaryButton>
              <DangerButton
                type="button"
                size="sm"
                disabled={clearingData}
                onClick={() => void handleConfirmClearAll()}
              >
                {clearingData ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                {clearingData
                  ? lang === 'vi'
                    ? 'Đang xóa...'
                    : 'Clearing...'
                  : lang === 'vi'
                  ? 'Xóa sạch ngay'
                  : 'Clear Now'}
              </DangerButton>
            </div>
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>
    </div>
  );
};
