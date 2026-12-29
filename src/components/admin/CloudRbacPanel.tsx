import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { MOTION_EASE, MOTION_SPRING } from '../ui/MotionPrimitives';
import {
  CheckCircle2,
  Cloud,
  Copy,
  Database,
  ExternalLink,
  KeyRound,
  Loader2,
  Mail,
  Pencil,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UploadCloud,
  UserPlus,
  X,
} from 'lucide-react';
import { useOs } from '../../store/OsContext';
import { useFirebaseAuth } from '../../store/FirebaseAuthContext';
import {
  buildGmailUrl,
  buildMailtoUrl,
  buildOutlookUrl,
  loadPersonalEmailPrefs,
} from '../../domain/emailPrefs';
import {
  adminUpdateCloudUser,
  createAdminInvite,
  getCloudCollectionCounts,
  isInviteExpired,
  listAdminInvites,
  listCloudAuditLogs,
  listWorkspaceUsers,
  revokeAdminInvite,
  saveCloudRateSummary,
  saveCompanySettingsToCloud,
  writeCloudAuditLog,
  type CloudAccountStatus,
  type CloudAuditLog,
  type CloudUserCombined,
  type CloudUserInvite,
} from '../../lib/cloudStore';
import { CORE_5_ROLES, ROLE_LABELS } from '../../domain/rbac';
import type { RoleId } from '../../domain/types';
import {
  GlassCard,
  PrimaryButton,
  SecondaryButton,
  StatusText,
} from '../ui/GlassPrimitives';

export const CloudRbacPanel: React.FC = () => {
  const { state, currentUser, lang, pushToast, openEmailComposer, beginSync } = useOs();
  const { firebaseUser, profile, authStatus, isCloudAdmin, signInWithGoogle, sendPasswordReset } = useFirebaseAuth();
  const mailPrefs = loadPersonalEmailPrefs(currentUser.id, currentUser);

  const [users, setUsers] = useState<CloudUserCombined[]>([]);
  const [invites, setInvites] = useState<CloudUserInvite[]>([]);
  const [auditLogs, setAuditLogs] = useState<CloudAuditLog[]>([]);
  const [counts, setCounts] = useState<{
    users: number;
    rates: number;
    customers: number;
    quotations: number;
    auditLogs: number;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [syncingSamples, setSyncingSamples] = useState(false);

  // Admin invite form state
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteDept, setInviteDept] = useState(state.departments[0]?.id || 'dept-sales');
  const [inviteRole, setInviteRole] = useState<Exclude<RoleId, 'super_admin'>>('sales_executive');
  const [inviteManagerId, setInviteManagerId] = useState('');
  const [inviteDays, setInviteDays] = useState(7);
  const [inviteNote, setInviteNote] = useState('');
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [lastInvite, setLastInvite] = useState<CloudUserInvite | null>(null);
  const [lastInviteAutoSent, setLastInviteAutoSent] = useState<boolean | null>(null);
  const [resettingUid, setResettingUid] = useState<string | null>(null);
  const [editingUid, setEditingUid] = useState<string | null>(null);
  const [editUserDraft, setEditUserDraft] = useState({ displayName: '', title: '', departmentId: '', managerId: '' });

  const cloudManagers = users.filter((u) => u.role === 'sales_manager' && u.status !== 'SUSPENDED');

  const loadCloudData = useCallback(async () => {
    if (authStatus !== 'ACTIVE' || !firebaseUser) return;
    setLoading(true);
    try {
      const [uList, cStats, invList] = await Promise.all([
        listWorkspaceUsers(isCloudAdmin),
        isCloudAdmin ? getCloudCollectionCounts() : Promise.resolve(null),
        isCloudAdmin ? listAdminInvites() : Promise.resolve([]),
      ]);
      setUsers(uList);
      setCounts(cStats);
      setInvites(invList);
      if (isCloudAdmin || profile?.role === 'executive_director' || profile?.role === 'finance_controller') {
        const logs = await listCloudAuditLogs();
        setAuditLogs(logs);
      }
    } catch (err) {
      pushToast({
        title: lang === 'vi' ? 'Không thể tải dữ liệu Cloud Firestore' : 'Failed to load Firestore data',
        description: err instanceof Error ? err.message : undefined,
        tone: 'error',
      });
    } finally {
      setLoading(false);
    }
  }, [authStatus, firebaseUser, isCloudAdmin, lang, profile?.role, pushToast]);

  useEffect(() => {
    void loadCloudData();
  }, [loadCloudData]);

  const handleUpdateUser = async (
    target: CloudUserCombined,
    nextRole: RoleId,
    nextStatus: CloudAccountStatus
  ) => {
    if (!firebaseUser || !isCloudAdmin) return;
    const prevUsers = users;
    const prevCounts = counts;
    const doneSync = beginSync();
    setBusyUid(target.uid);
    // Optimistic update immediately
    setUsers((curr) =>
      curr.map((u) => (u.uid === target.uid ? { ...u, role: nextRole, status: nextStatus } : u))
    );
    try {
      await adminUpdateCloudUser({
        adminUid: firebaseUser.uid,
        targetUid: target.uid,
        role: nextRole,
        status: nextStatus,
        departmentId: target.departmentId,
        managerId: nextRole === 'sales_executive' ? target.managerId || '' : '',
        title: target.title,
      });
      void writeCloudAuditLog({
        actorUid: firebaseUser.uid,
        actorName: profile?.displayName || firebaseUser.email || 'Admin',
        actorRole: profile?.role || 'super_admin',
        module: 'admin',
        action: nextStatus === 'ACTIVE' ? 'USER_APPROVED' : nextStatus === 'SUSPENDED' ? 'USER_SUSPENDED' : 'ROLE_UPDATED',
        summary: `Updated ${target.displayName} (${target.uid}) -> role=${nextRole}, status=${nextStatus}`,
        severity: nextStatus === 'SUSPENDED' ? 'WARNING' : 'INFO',
      }).catch(() => {});
      pushToast({
        title: lang === 'vi' ? `Đã cập nhật phân quyền Cloud cho ${target.displayName}` : `Updated ${target.displayName}`,
        tone: 'success',
      });
    } catch (err) {
      // Roll back optimistic state on failure
      setUsers(prevUsers);
      setCounts(prevCounts);
      pushToast({
        title: lang === 'vi' ? 'Cập nhật phân quyền thất bại — đã hoàn tác' : 'Role update failed — reverted',
        description: err instanceof Error ? err.message : undefined,
        tone: 'error',
      });
    } finally {
      setBusyUid(null);
      doneSync();
    }
  };

  const handleStartEditCloudUser = (u: CloudUserCombined) => {
    setEditingUid(u.uid);
    setEditUserDraft({
      displayName: u.displayName || '',
      title: u.title || '',
      departmentId: u.departmentId || state.departments[0]?.id || 'dept-sales',
      managerId: u.managerId || '',
    });
  };

  const handleSaveCloudUserMeta = async (target: CloudUserCombined) => {
    if (!firebaseUser || !isCloudAdmin) return;
    const prevUsers = users;
    const nextDisplayName = editUserDraft.displayName.trim() || target.displayName;
    const nextTitle = editUserDraft.title.trim();
    const nextDept = editUserDraft.departmentId || target.departmentId;
    const nextManagerId = target.role === 'sales_executive' ? editUserDraft.managerId : '';
    const doneSync = beginSync();
    setBusyUid(target.uid);
    // Optimistic update & close editor immediately
    setEditingUid(null);
    setUsers((curr) =>
      curr.map((u) =>
        u.uid === target.uid
          ? {
              ...u,
              displayName: nextDisplayName,
              title: nextTitle,
              departmentId: nextDept,
              managerId: nextManagerId || undefined,
            }
          : u
      )
    );
    try {
      await adminUpdateCloudUser({
        adminUid: firebaseUser.uid,
        targetUid: target.uid,
        role: target.role,
        status: target.status,
        departmentId: nextDept,
        managerId: nextManagerId,
        displayName: nextDisplayName,
        title: nextTitle,
      });
      void writeCloudAuditLog({
        actorUid: firebaseUser.uid,
        actorName: profile?.displayName || firebaseUser.email || 'Admin',
        actorRole: profile?.role || 'super_admin',
        module: 'admin',
        action: 'USER_TITLE_UPDATED',
        summary: `Updated ${nextDisplayName}: title="${nextTitle}", dept=${nextDept}.`,
        severity: 'INFO',
      }).catch(() => {});
      pushToast({
        title: lang === 'vi' ? 'Đã cập nhật tên chức vụ & phòng ban' : 'Updated title & department',
        tone: 'success',
      });
    } catch (err) {
      // Roll back optimistic state on failure
      setUsers(prevUsers);
      pushToast({
        title: lang === 'vi' ? 'Cập nhật thất bại — đã hoàn tác' : 'Update failed — reverted',
        description: err instanceof Error ? err.message : undefined,
        tone: 'error',
      });
    } finally {
      setBusyUid(null);
      doneSync();
    }
  };

  const handleSyncBaselineToCloud = async () => {
    if (!firebaseUser || !isCloudAdmin) return;
    setSyncingSamples(true);
    try {
      await saveCompanySettingsToCloud({
        companyName: state.company.companyName,
        minMarginApprovalPct: state.company.minMarginApprovalPct,
        maxDiscountNoApprovalPct: state.company.maxDiscountNoApprovalPct,
        enforceMakerCheckerProfit: state.company.enforceMakerCheckerProfit,
        usdToVnd: state.company.usdToCurrency.VND,
        usdToEur: state.company.usdToCurrency.EUR,
        usdToCny: state.company.usdToCurrency.CNY,
        usdToSgd: state.company.usdToCurrency.SGD,
        usdToJpy: state.company.usdToCurrency.JPY,
        updatedBy: firebaseUser.uid,
      });

      const sampleRates = state.rates.slice(0, 6);
      await Promise.all(
        sampleRates.map((r) =>
          saveCloudRateSummary({
            id: r.id,
            code: r.code,
            mode: r.mode,
            carrierId: r.carrierId,
            carrierName: r.carrierName,
            pol: r.pol,
            pod: r.pod,
            containerType: r.containerType,
            transitDays: r.transitDays,
            frequency: r.frequency,
            currency: r.currency,
            baseBuyRate: r.baseBuyRate,
            validFrom: r.validFrom,
            validTo: r.validTo,
            freeTimeDemDet: r.freeTimeDemDet,
            localChargeCount: r.localCharges.length,
            notes: r.notes,
            createdBy: firebaseUser.uid,
          })
        )
      );

      await writeCloudAuditLog({
        actorUid: firebaseUser.uid,
        actorName: profile?.displayName || 'Admin',
        actorRole: 'super_admin',
        module: 'admin',
        action: 'CLOUD_BASELINE_SYNC',
        summary: `Synced company settings and ${sampleRates.length} rate cards to Firestore.`,
        severity: 'INFO',
      });

      pushToast({
        title:
          lang === 'vi'
            ? `Đã đồng bộ cấu hình & ${sampleRates.length} biểu giá lên Cloud Firestore`
            : `Synced settings & ${sampleRates.length} rate cards to Firestore`,
        tone: 'success',
      });
      await loadCloudData();
    } catch (err) {
      pushToast({
        title: lang === 'vi' ? 'Đồng bộ thất bại' : 'Cloud sync failed',
        description: err instanceof Error ? err.message : undefined,
        tone: 'error',
      });
    } finally {
      setSyncingSamples(false);
    }
  };

  const buildInviteLink = (invite: CloudUserInvite) => {
    try {
      return `${window.location.origin}/?invite=${encodeURIComponent(invite.inviteCode)}`;
    } catch {
      return `?invite=${invite.inviteCode}`;
    }
  };

  const buildInviteEmailParts = (invite: CloudUserInvite) => {
    const link = buildInviteLink(invite);
    const roleLabel = ROLE_LABELS[invite.role]?.shortLabel || invite.role;
    const subject = `[Sunrise Business OS] Lời mời kích hoạt tài khoản (${roleLabel})`;
    const body =
      `Xin chào ${invite.displayName || 'Anh/Chị'},\n\n` +
      `Admin đã tạo lời mời tham gia hệ thống Sunrise Business OS cho email công ty ${invite.email}.\n` +
      `• Vai trò được cấp: ${roleLabel}\n` +
      `• Mã lời mời: ${invite.inviteCode}\n` +
      `• Đường dẫn kích hoạt: ${link}\n\n` +
      `Hướng dẫn kích hoạt:\n` +
      `1) Nếu dùng Google / Gmail: Mở đường dẫn trên và bấm "Đăng nhập / Đăng ký bằng Google" với đúng email ${invite.email}.\n` +
      `2) Nếu dùng Email công ty & mật khẩu: Mở đường dẫn trên → chọn tab "Đăng ký email mới" → xác minh email từ noreply@named-howl-6km2h.firebaseapp.com (kiểm tra cả Spam/Junk) → nhập mã lời mời ${invite.inviteCode}.\n\n` +
      `Trân trọng,\n${mailPrefs.senderName || profile?.displayName || 'Sunrise Admin'}`;
    return { subject, body, link };
  };

  const buildInviteMailto = (invite: CloudUserInvite) => {
    const { subject, body } = buildInviteEmailParts(invite);
    return buildMailtoUrl(invite.email, mailPrefs.ccDefault, subject, body);
  };

  const buildInviteGmail = (invite: CloudUserInvite) => {
    const { subject, body } = buildInviteEmailParts(invite);
    return buildGmailUrl(invite.email, mailPrefs.ccDefault, subject, body);
  };

  const buildInviteOutlook = (invite: CloudUserInvite) => {
    const { subject, body } = buildInviteEmailParts(invite);
    return buildOutlookUrl(invite.email, mailPrefs.ccDefault, subject, body);
  };

  const handleOpenInviteInApp = (invite: CloudUserInvite) => {
    const { subject, body } = buildInviteEmailParts(invite);
    openEmailComposer({
      to: invite.email,
      cc: mailPrefs.ccDefault || undefined,
      subject,
      body,
      category: 'INTERNAL',
    });
  };

  const handleAdminResetPassword = async (target: CloudUserCombined) => {
    if (!target.email) {
      pushToast({
        title: lang === 'vi' ? 'Tài khoản chưa có email' : 'User has no email',
        tone: 'warning',
      });
      return;
    }
    setResettingUid(target.uid);
    try {
      const res = await sendPasswordReset(target.email);
      if (res.ok) {
        if (firebaseUser) {
          await writeCloudAuditLog({
            actorUid: firebaseUser.uid,
            actorName: profile?.displayName || firebaseUser.email || 'Admin',
            actorRole: profile?.role || 'super_admin',
            module: 'admin',
            action: 'PASSWORD_RESET_SENT',
            summary: `Triggered Firebase password reset email for ${target.email}.`,
            severity: 'INFO',
          });
        }
        pushToast({
          title:
            lang === 'vi'
              ? `Đã gửi yêu cầu reset mật khẩu cho ${target.email}`
              : `Password reset requested for ${target.email}`,
          description:
            lang === 'vi'
              ? 'Nhắc nhân sự kiểm tra Spam/Junk (noreply@named-howl-6km2h.firebaseapp.com). Lưu ý: tài khoản đăng nhập bằng Google sẽ không nhận mail reset.'
              : 'Ask user to check Spam/Junk. Google-only accounts do not receive password reset emails.',
          tone: 'success',
        });
      } else {
        pushToast({
          title: lang === 'vi' ? 'Không thể gửi email reset' : 'Failed to send reset email',
          description: res.error,
          tone: 'error',
        });
      }
    } finally {
      setResettingUid(null);
    }
  };

  const handleCopyInvite = async (invite: CloudUserInvite) => {
    const link = buildInviteLink(invite);
    const text = `Mã lời mời: ${invite.inviteCode}\nEmail: ${invite.email}\nLink kích hoạt: ${link}`;
    try {
      await navigator.clipboard.writeText(text);
      pushToast({
        title: lang === 'vi' ? `Đã sao chép lời mời (${invite.inviteCode})` : `Copied invite (${invite.inviteCode})`,
        tone: 'success',
      });
    } catch {
      pushToast({
        title: lang === 'vi' ? 'Không thể sao chép tự động' : 'Clipboard copy unavailable',
        description: link,
        tone: 'warning',
      });
    }
  };

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !isCloudAdmin) return;
    const prevInvites = invites;
    const submittedEmail = inviteEmail.trim().toLowerCase();
    const submittedName = inviteName.trim();
    const submittedDept = inviteDept;
    const submittedRole = inviteRole;
    const submittedManagerId = inviteRole === 'sales_executive' ? inviteManagerId : '';
    const submittedDays = inviteDays;
    const submittedNote = inviteNote;
    const tempId = `temp-invite-${Date.now()}`;
    const optimisticInvite: CloudUserInvite = {
      inviteId: tempId,
      inviteCode: 'SR-••••••',
      email: submittedEmail,
      displayName: submittedName || submittedEmail,
      departmentId: submittedDept,
      ...(submittedManagerId ? { managerId: submittedManagerId } : {}),
      role: submittedRole,
      status: 'PENDING',
      expiresAt: new Date(Date.now() + submittedDays * 86_400_000).toISOString(),
      createdAt: new Date().toISOString(),
      invitedBy: firebaseUser.uid,
      invitedByName: profile?.displayName || firebaseUser.email || 'Admin',
      note: submittedNote,
    };
    const doneSync = beginSync();
    setCreatingInvite(true);
    // Optimistically insert invite row & reset inputs right away
    setInvites((curr) => [optimisticInvite, ...curr]);
    setInviteEmail('');
    setInviteName('');
    setInviteManagerId('');
    setInviteNote('');
    try {
      const created = await createAdminInvite({
        adminUid: firebaseUser.uid,
        adminName: profile?.displayName || firebaseUser.email || 'Admin',
        email: submittedEmail,
        displayName: submittedName,
        departmentId: submittedDept,
        managerId: submittedManagerId || undefined,
        role: submittedRole,
        expiresInDays: submittedDays,
        note: submittedNote,
      });
      // Replace temporary row with authoritative server invite
      setInvites((curr) => curr.map((inv) => (inv.inviteId === tempId ? created : inv)));
      setLastInvite(created);
      setLastInviteAutoSent(null);

      void writeCloudAuditLog({
        actorUid: firebaseUser.uid,
        actorName: profile?.displayName || 'Admin',
        actorRole: profile?.role || 'super_admin',
        module: 'admin',
        action: 'INVITE_CREATED',
        summary: `Invited ${created.email} as ${created.role} (code ${created.inviteCode}, ${submittedDays}d).`,
        severity: 'INFO',
      }).catch(() => {});

      // Attempt automatic delivery via server SMTP asynchronously; never block UI
      void (async () => {
        let autoSent = false;
        try {
          const { subject, body } = buildInviteEmailParts(created);
          const resp = await fetch('/api/email/send', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              to: [created.email],
              cc: mailPrefs.ccDefault ? [mailPrefs.ccDefault] : [],
              replyTo: mailPrefs.senderEmail || firebaseUser.email || undefined,
              subject,
              body,
            }),
          });
          if (resp.ok) {
            const result = (await resp.json()) as { ok?: boolean };
            autoSent = Boolean(result.ok);
          }
        } catch {
          autoSent = false;
        }
        setLastInviteAutoSent(autoSent);
        pushToast({
          title: autoSent
            ? lang === 'vi'
              ? `Đã tạo & gửi email mời tự động tới ${created.email}`
              : `Invite created & emailed to ${created.email}`
            : lang === 'vi'
            ? `Đã tạo mã mời ${created.inviteCode} — hãy bấm Gmail / Outlook / Mail để gửi`
            : `Created invite ${created.inviteCode} — click Gmail / Outlook / Mail to send`,
          description: autoSent
            ? undefined
            : lang === 'vi'
            ? 'Hệ thống chưa bật gửi email tự động nên chưa tự gửi tới hộp thư nhân sự.'
            : 'Auto-email is not enabled on the server; send manually using the buttons below.',
          tone: autoSent ? 'success' : 'info',
        });
      })();
    } catch (err) {
      // Roll back optimistic invite & restore draft inputs
      setInvites(prevInvites);
      setInviteEmail(submittedEmail);
      setInviteName(submittedName);
      setInviteNote(submittedNote);
      pushToast({
        title: lang === 'vi' ? 'Không thể tạo lời mời — đã hoàn tác' : 'Failed to create invite — reverted',
        description: err instanceof Error ? err.message : undefined,
        tone: 'error',
      });
    } finally {
      setCreatingInvite(false);
      doneSync();
    }
  };

  const handleRevokeInvite = async (invite: CloudUserInvite) => {
    if (!firebaseUser || !isCloudAdmin) return;
    const prevInvites = invites;
    const doneSync = beginSync();
    setBusyUid(invite.inviteId);
    // Optimistically mark revoked immediately
    setInvites((curr) =>
      curr.map((inv) => (inv.inviteId === invite.inviteId ? { ...inv, status: 'REVOKED' } : inv))
    );
    try {
      await revokeAdminInvite(invite.inviteId);
      void writeCloudAuditLog({
        actorUid: firebaseUser.uid,
        actorName: profile?.displayName || 'Admin',
        actorRole: profile?.role || 'super_admin',
        module: 'admin',
        action: 'INVITE_REVOKED',
        summary: `Revoked invite ${invite.inviteCode} (${invite.email}).`,
        severity: 'WARNING',
      }).catch(() => {});
      pushToast({
        title: lang === 'vi' ? `Đã thu hồi lời mời ${invite.email}` : `Revoked invite for ${invite.email}`,
        tone: 'info',
      });
    } catch (err) {
      // Roll back optimistic revoke on error
      setInvites(prevInvites);
      pushToast({
        title: lang === 'vi' ? 'Thu hồi thất bại — đã hoàn tác' : 'Revoke failed — reverted',
        description: err instanceof Error ? err.message : undefined,
        tone: 'error',
      });
    } finally {
      setBusyUid(null);
      doneSync();
    }
  };

  if (authStatus !== 'ACTIVE' || !firebaseUser) {
    return (
      <GlassCard padding="lg" className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 max-w-xl">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Cloud className="w-4 h-4 text-blue-600" />
            {lang === 'vi'
              ? 'Hệ thống lưu trữ & phân quyền Cloud (Firebase)'
              : 'Cloud Storage & RBAC (Firebase)'}
          </h3>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            {lang === 'vi'
              ? 'Bạn đang xem ở chế độ cục bộ. Đăng nhập Google để quản lý đăng ký nhân sự mới, duyệt phân quyền 5 cấp và lưu trữ dữ liệu trực tuyến trên Firestore.'
              : 'You are viewing local sandbox data. Sign in with Google to approve new staff registrations and manage Firestore-backed 5-tier RBAC.'}
          </p>
        </div>
        <PrimaryButton size="sm" type="button" onClick={() => void signInWithGoogle()}>
          <ShieldCheck className="w-4 h-4" />
          {lang === 'vi' ? 'Đăng nhập Google Cloud' : 'Sign in with Google'}
        </PrimaryButton>
      </GlassCard>
    );
  }

  return (
    <div className="space-y-4">
      <GlassCard padding="md" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Database className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              {lang === 'vi'
                ? 'Tài khoản Cloud & Phê duyệt Đăng ký (Firestore)'
                : 'Cloud Accounts & Registration Approvals (Firestore)'}
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {lang === 'vi'
                ? `Đang đăng nhập: ${firebaseUser.email} · Vai trò: ${ROLE_LABELS[profile?.role || 'sales_executive'].shortLabel}`
                : `Signed in: ${firebaseUser.email} · Role: ${ROLE_LABELS[profile?.role || 'sales_executive'].shortLabel}`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isCloudAdmin && (
              <SecondaryButton size="sm" type="button" disabled={syncingSamples} onClick={handleSyncBaselineToCloud}>
                {syncingSamples ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UploadCloud className="w-3.5 h-3.5" />}
                {lang === 'vi' ? 'Đồng bộ cấu hình & giá mẫu' : 'Sync Settings & Rates'}
              </SecondaryButton>
            )}
            <SecondaryButton size="sm" type="button" disabled={loading} onClick={() => void loadCloudData()}>
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              {lang === 'vi' ? 'Làm mới' : 'Refresh'}
            </SecondaryButton>
          </div>
        </div>

        {counts && (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
            {[
              { label: lang === 'vi' ? 'Tài khoản' : 'Users', val: counts.users },
              { label: lang === 'vi' ? 'Biểu giá Cloud' : 'Rates', val: counts.rates },
              { label: lang === 'vi' ? 'Khách hàng' : 'Customers', val: counts.customers },
              { label: lang === 'vi' ? 'Báo giá' : 'Quotations', val: counts.quotations },
              { label: lang === 'vi' ? 'Audit Log' : 'Audit Logs', val: counts.auditLogs },
            ].map((item) => (
              <div key={item.label} className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-800">
                <p className="text-[10.5px] text-slate-500">{item.label}</p>
                <p className="text-lg font-bold tabular-nums text-slate-900 dark:text-white">{item.val}</p>
              </div>
            ))}
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse min-w-[680px]">
            <thead>
              <tr className="border-b border-slate-200/80 dark:border-slate-800 text-[11px] text-slate-500">
                <th className="py-2.5 px-3">{lang === 'vi' ? 'Nhân sự' : 'User'}</th>
                <th className="py-2.5 px-3">{lang === 'vi' ? 'Trạng thái' : 'Status'}</th>
                <th className="py-2.5 px-3">{lang === 'vi' ? 'Vai trò 5 cấp' : 'RBAC Role'}</th>
                {isCloudAdmin && <th className="py-2.5 px-3 text-right">{lang === 'vi' ? 'Hành động' : 'Action'}</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/65 dark:divide-slate-800/70">
              {users.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-5 text-center text-slate-500">
                    {loading ? 'Đang tải...' : lang === 'vi' ? 'Chưa có tài khoản Cloud.' : 'No cloud users yet.'}
                  </td>
                </tr>
              ) : (
                users.map((u) => {
                  const isSelf = u.uid === firebaseUser.uid;
                  const isEditing = editingUid === u.uid;
                  const deptName = state.departments.find((d) => d.id === u.departmentId)?.name || u.departmentId;
                  return (
                    <tr key={u.uid}>
                      <td className="py-3 px-3">
                        {isEditing ? (
                          <div className="space-y-1.5 min-w-[220px]">
                            <input
                              value={editUserDraft.displayName}
                              onChange={(e) => setEditUserDraft({ ...editUserDraft, displayName: e.target.value })}
                              placeholder={lang === 'vi' ? 'Họ tên' : 'Display name'}
                              className="w-full px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
                            />
                            <input
                              value={editUserDraft.title}
                              onChange={(e) => setEditUserDraft({ ...editUserDraft, title: e.target.value })}
                              placeholder={lang === 'vi' ? 'Tên chức vụ (VD: Trưởng phòng Pricing)' : 'Job title'}
                              className="w-full px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
                            />
                            <select
                              value={editUserDraft.departmentId}
                              onChange={(e) => setEditUserDraft({ ...editUserDraft, departmentId: e.target.value })}
                              className="w-full px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs"
                            >
                              {state.departments.map((d) => (
                                <option key={d.id} value={d.id}>{d.name}</option>
                              ))}
                            </select>
                            {u.role === 'sales_executive' && (
                              <select
                                value={editUserDraft.managerId}
                                onChange={(e) => setEditUserDraft({ ...editUserDraft, managerId: e.target.value })}
                                className="w-full px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800 text-xs"
                              >
                                <option value="">{lang === 'vi' ? '— Chưa gán Sale Manager —' : '— No Sale Manager —'}</option>
                                {cloudManagers.map((m) => (
                                  <option key={m.uid} value={m.uid}>
                                    Manager: {m.displayName}
                                  </option>
                                ))}
                              </select>
                            )}
                          </div>
                        ) : (
                          <>
                            <p className="font-semibold text-slate-900 dark:text-white">{u.displayName}</p>
                            <p className="text-[11px] text-slate-600 dark:text-slate-300">
                              {u.title || (lang === 'vi' ? 'Chưa đặt chức vụ' : 'No title')} · {deptName}
                            </p>
                            {u.role === 'sales_executive' && (
                              <p className="text-[10.5px] text-blue-600 dark:text-blue-400">
                                Manager: {users.find((m) => m.uid === u.managerId)?.displayName || (lang === 'vi' ? 'Chưa phân team' : 'Unassigned')}
                              </p>
                            )}
                            <p className="text-[11px] text-slate-500 tabular-nums">
                              {u.email || u.departmentId}
                              {u.phone ? ` · ${u.phone}` : ''}
                            </p>
                            {u.status === 'PENDING' && u.requestedRole && (
                              <p className="text-[10.5px] text-amber-700 dark:text-amber-400">
                                {lang === 'vi' ? 'Đề xuất' : 'Requested'}: {ROLE_LABELS[u.requestedRole]?.shortLabel || u.requestedRole}
                                {u.note ? ` — ${u.note}` : ''}
                              </p>
                            )}
                          </>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        <StatusText
                          label={u.status}
                          tone={u.status === 'ACTIVE' ? 'success' : u.status === 'PENDING' ? 'warning' : 'danger'}
                        />
                      </td>
                      <td className="py-3 px-3">
                        <select
                          disabled={!isCloudAdmin || busyUid === u.uid}
                          value={u.role}
                          onChange={(e) => void handleUpdateUser(u, e.target.value as RoleId, u.status)}
                          className="px-2.5 py-1.5 rounded-lg text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 disabled:opacity-60"
                        >
                          {CORE_5_ROLES.map((r) => (
                            <option key={r} value={r}>
                              {`C${ROLE_LABELS[r].tier} · ${ROLE_LABELS[r].shortLabel}`}
                            </option>
                          ))}
                          <option value="finance_controller">C3 · Finance</option>
                        </select>
                      </td>
                      {isCloudAdmin && (
                        <td className="py-3 px-3 text-right">
                          <div className="inline-flex flex-wrap justify-end items-center gap-1.5">
                            {isEditing ? (
                              <>
                                <PrimaryButton
                                  size="sm"
                                  type="button"
                                  disabled={busyUid === u.uid}
                                  onClick={() => void handleSaveCloudUserMeta(u)}
                                >
                                  {lang === 'vi' ? 'Lưu' : 'Save'}
                                </PrimaryButton>
                                <SecondaryButton
                                  size="sm"
                                  type="button"
                                  onClick={() => setEditingUid(null)}
                                >
                                  <X className="w-3.5 h-3.5" />
                                </SecondaryButton>
                              </>
                            ) : (
                              <>
                                <SecondaryButton
                                  size="sm"
                                  type="button"
                                  onClick={() => handleStartEditCloudUser(u)}
                                  title={lang === 'vi' ? 'Sửa tên chức vụ & phòng ban' : 'Edit title & department'}
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                  {lang === 'vi' ? 'Sửa chức vụ' : 'Edit'}
                                </SecondaryButton>
                                {u.email && (
                                  <SecondaryButton
                                    size="sm"
                                    type="button"
                                    disabled={resettingUid === u.uid}
                                    onClick={() => void handleAdminResetPassword(u)}
                                    title={
                                      lang === 'vi'
                                        ? 'Gửi email đặt lại mật khẩu (Firebase Auth)'
                                        : 'Send password reset email'
                                    }
                                  >
                                    {resettingUid === u.uid ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    ) : (
                                      <KeyRound className="w-3.5 h-3.5" />
                                    )}
                                    {lang === 'vi' ? 'Reset MK' : 'Reset'}
                                  </SecondaryButton>
                                )}
                                {u.status !== 'ACTIVE' && (
                                  <PrimaryButton
                                    size="sm"
                                    type="button"
                                    disabled={busyUid === u.uid}
                                    onClick={() =>
                                      void handleUpdateUser(
                                        u,
                                        u.requestedRole || u.role,
                                        'ACTIVE'
                                      )
                                    }
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    {lang === 'vi' ? 'Duyệt' : 'Approve'}
                                  </PrimaryButton>
                                )}
                                {u.status === 'ACTIVE' && !isSelf && (
                                  <SecondaryButton
                                    size="sm"
                                    type="button"
                                    disabled={busyUid === u.uid}
                                    onClick={() => void handleUpdateUser(u, u.role, 'SUSPENDED')}
                                  >
                                    {lang === 'vi' ? 'Tạm khóa' : 'Suspend'}
                                  </SecondaryButton>
                                )}
                              </>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </GlassCard>

      {isCloudAdmin && (
        <GlassCard padding="md" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                {lang === 'vi'
                  ? 'Mời tài khoản công ty (Invite-Only)'
                  : 'Invite Company Account (Invite-Only)'}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {lang === 'vi'
                  ? 'Gán sẵn email công ty, phòng ban và vai trò 5 cấp. Nhân sự đăng nhập Google hoặc xác minh Email/Mật khẩu đúng email + mã mời sẽ được kích hoạt ngay.'
                  : 'Bind a company email to a pre-approved department and role. Invited staff activate immediately after Google or verified Email/Password sign-in.'}
              </p>
            </div>
          </div>

          <form onSubmit={handleCreateInvite} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 text-xs items-end">
            <div className="lg:col-span-2">
              <label className="block font-semibold mb-1">{lang === 'vi' ? 'Email công ty *' : 'Company Email *'}</label>
              <input
                type="email"
                required
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="ten.nhanvien@sunriselogistics.vn"
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">{lang === 'vi' ? 'Họ tên gợi ý' : 'Full Name'}</label>
              <input
                value={inviteName}
                onChange={(e) => setInviteName(e.target.value)}
                placeholder="Nguyễn Văn A"
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">{lang === 'vi' ? 'Vai trò cấp sẵn' : 'Role'}</label>
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as Exclude<RoleId, 'super_admin'>)}
                className="w-full px-2.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
              >
                {CORE_5_ROLES.filter((r) => r !== 'super_admin').map((r) => (
                  <option key={r} value={r}>
                    {`C${ROLE_LABELS[r].tier} · ${ROLE_LABELS[r].shortLabel}`}
                  </option>
                ))}
                <option value="finance_controller">C3 · Finance</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">{lang === 'vi' ? 'Phòng ban' : 'Department'}</label>
              <select
                value={inviteDept}
                onChange={(e) => setInviteDept(e.target.value)}
                className="w-full px-2.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
              >
                {state.departments.map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
            </div>
            {inviteRole === 'sales_executive' && (
              <div className="lg:col-span-2">
                <label className="block font-semibold mb-1">{lang === 'vi' ? 'Quản lý trực tiếp (Sale Manager)' : 'Direct Sale Manager'}</label>
                <select
                  value={inviteManagerId}
                  onChange={(e) => setInviteManagerId(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800"
                >
                  <option value="">{lang === 'vi' ? '— Chưa phân team —' : '— Unassigned —'}</option>
                  {cloudManagers.map((m) => (
                    <option key={m.uid} value={m.uid}>
                      {m.displayName}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="flex gap-2">
              <select
                value={inviteDays}
                onChange={(e) => setInviteDays(Number(e.target.value))}
                className="w-20 px-2 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 tabular-nums"
                title={lang === 'vi' ? 'Hiệu lực' : 'Expiry'}
              >
                <option value={3}>3d</option>
                <option value={7}>7d</option>
                <option value={14}>14d</option>
                <option value={30}>30d</option>
              </select>
              <PrimaryButton size="sm" type="submit" disabled={creatingInvite} className="flex-1 whitespace-nowrap">
                {creatingInvite ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserPlus className="w-3.5 h-3.5" />}
                {lang === 'vi' ? 'Tạo lời mời' : 'Invite'}
              </PrimaryButton>
            </div>
          </form>

          <AnimatePresence>
          {lastInvite && (
            <motion.div
              key={lastInvite.inviteId}
              initial={{ opacity: 0, y: -8, scale: 0.985 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.985 }}
              transition={MOTION_SPRING}
              className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-2.5 text-xs"
            >
              <div>
                <p className="font-bold text-emerald-800 dark:text-emerald-300">
                  {lastInviteAutoSent
                    ? lang === 'vi'
                      ? 'Đã tạo & gửi email mời tự động:'
                      : 'Invite created & emailed:'
                    : lang === 'vi'
                    ? 'Đã tạo mã mời — bấm ứng dụng mail để gửi cho nhân sự:'
                    : 'Invite created — click a mail app to send it:'}{' '}
                  <span className="tabular-nums tracking-wide">{lastInvite.inviteCode}</span>
                </p>
                <p className="text-[11px] text-emerald-700/90 dark:text-emerald-400 break-all">
                  {lastInvite.email} · {buildInviteLink(lastInvite)}
                </p>
                {lastInviteAutoSent === false && (
                  <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">
                    {lang === 'vi'
                      ? 'Lưu ý: hệ thống chưa tự động gửi mail mời tới hộp thư nhân sự — hãy gửi qua Gmail Web, Outlook Web, Mail app hoặc copy gửi Zalo/Teams.'
                      : 'Note: auto-email is not enabled — send via Gmail Web, Outlook Web, Mail app, or copy to chat.'}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={buildInviteGmail(lastInvite)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition border ${
                    mailPrefs.preferredClient === 'GMAIL'
                      ? 'bg-blue-600 hover:bg-blue-700 border-blue-600 text-white'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <Mail className="w-3.5 h-3.5" />
                  Gmail Web
                  <ExternalLink className="w-3 h-3" />
                </a>
                <a
                  href={buildInviteOutlook(lastInvite)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition border ${
                    mailPrefs.preferredClient === 'OUTLOOK'
                      ? 'bg-blue-600 hover:bg-blue-700 border-blue-600 text-white'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <Mail className="w-3.5 h-3.5" />
                  Outlook Web
                  <ExternalLink className="w-3 h-3" />
                </a>
                <a
                  href={buildInviteMailto(lastInvite)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition border ${
                    mailPrefs.preferredClient === 'MAILTO'
                      ? 'bg-blue-600 hover:bg-blue-700 border-blue-600 text-white'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <Mail className="w-3.5 h-3.5" />
                  Mail app
                </a>
                <SecondaryButton size="sm" type="button" onClick={() => handleOpenInviteInApp(lastInvite)}>
                  {lang === 'vi' ? 'Mở trong Email OS' : 'Open in Email'}
                </SecondaryButton>
                <SecondaryButton size="sm" type="button" onClick={() => void handleCopyInvite(lastInvite)}>
                  <Copy className="w-3.5 h-3.5" />
                  {lang === 'vi' ? 'Copy link & mã' : 'Copy Invite'}
                </SecondaryButton>
              </div>
            </motion.div>
          )}
          </AnimatePresence>

          {invites.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse min-w-[640px]">
                <thead>
                  <tr className="border-b border-slate-200/80 dark:border-slate-800 text-[11px] text-slate-500">
                    <th className="py-2 px-3">{lang === 'vi' ? 'Email / Họ tên' : 'Email / Name'}</th>
                    <th className="py-2 px-3">{lang === 'vi' ? 'Mã mời' : 'Code'}</th>
                    <th className="py-2 px-3">{lang === 'vi' ? 'Vai trò' : 'Role'}</th>
                    <th className="py-2 px-3">{lang === 'vi' ? 'Trạng thái' : 'Status'}</th>
                    <th className="py-2 px-3 text-right">{lang === 'vi' ? 'Thao tác' : 'Actions'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/65 dark:divide-slate-800/70">
                  {invites.map((inv) => {
                    const expired = inv.status === 'PENDING' && isInviteExpired(inv);
                    const isPendingOptimistic = inv.inviteId.startsWith('temp-invite-');
                    return (
                      <motion.tr
                        key={inv.inviteId}
                        layout
                        initial={{ opacity: 0, y: -6 }}
                        animate={{ opacity: isPendingOptimistic ? 0.72 : 1, y: 0 }}
                        transition={{ duration: 0.18, ease: MOTION_EASE }}
                      >
                        <td className="py-2.5 px-3">
                          <p className="font-semibold text-slate-900 dark:text-white">{inv.email}</p>
                          {inv.displayName && <p className="text-[11px] text-slate-500">{inv.displayName}</p>}
                        </td>
                        <td className="py-2.5 px-3 font-bold tabular-nums text-blue-700 dark:text-blue-400">
                          {inv.inviteCode}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                          <p>{ROLE_LABELS[inv.role]?.shortLabel || inv.role}</p>
                          {inv.role === 'sales_executive' && inv.managerId && (
                            <p className="text-[10.5px] text-blue-600 dark:text-blue-400">
                              Manager: {users.find((m) => m.uid === inv.managerId)?.displayName || inv.managerId}
                            </p>
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          <StatusText
                            label={expired ? 'EXPIRED' : inv.status}
                            tone={inv.status === 'ACCEPTED' ? 'success' : inv.status === 'PENDING' && !expired ? 'warning' : 'danger'}
                          />
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {inv.status === 'PENDING' && !expired && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => void handleCopyInvite(inv)}
                                  className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40 cursor-pointer"
                                  title={lang === 'vi' ? 'Copy link & mã mời' : 'Copy invite link'}
                                >
                                  <Copy className="w-3.5 h-3.5" />
                                </button>
                                <a
                                  href={buildInviteGmail(inv)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="px-2 py-1 rounded-lg text-[11px] font-medium text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40"
                                  title={lang === 'vi' ? 'Mở Gmail Web gửi lời mời' : 'Send via Gmail Web'}
                                >
                                  Gmail
                                </a>
                                <a
                                  href={buildInviteOutlook(inv)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="px-2 py-1 rounded-lg text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                                  title={lang === 'vi' ? 'Mở Outlook Web gửi lời mời' : 'Send via Outlook Web'}
                                >
                                  Outlook
                                </a>
                                <a
                                  href={buildInviteMailto(inv)}
                                  className="p-1.5 rounded-lg text-slate-500 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40"
                                  title={lang === 'vi' ? 'Mở ứng dụng Mail mặc định' : 'Open Mail app'}
                                >
                                  <Mail className="w-3.5 h-3.5" />
                                </a>
                                <button
                                  type="button"
                                  disabled={busyUid === inv.inviteId}
                                  onClick={() => void handleRevokeInvite(inv)}
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                                  title={lang === 'vi' ? 'Thu hồi lời mời' : 'Revoke invite'}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </motion.tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </GlassCard>
      )}

      {auditLogs.length > 0 && (
        <GlassCard padding="md" className="space-y-2">
          <h4 className="text-xs font-bold text-slate-900 dark:text-white">
            {lang === 'vi' ? 'Nhật ký bảo mật Cloud gần nhất' : 'Recent Cloud Audit Logs'}
          </h4>
          <div className="divide-y divide-slate-200/65 dark:divide-slate-800/70 text-[11px] max-h-48 overflow-y-auto">
            {auditLogs.map((l) => (
              <div key={l.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-semibold text-slate-900 dark:text-white">{l.actorName}</span>
                  <span className="mx-1.5 text-slate-400">·</span>
                  <span className="text-blue-700 dark:text-blue-400 font-semibold">{l.action}</span>
                  <span className="ml-2 text-slate-600 dark:text-slate-400">{l.summary}</span>
                </div>
                <StatusText
                  label={l.severity}
                  tone={l.severity === 'CRITICAL' ? 'danger' : l.severity === 'WARNING' ? 'warning' : 'info'}
                />
              </div>
            ))}
          </div>
        </GlassCard>
      )}
    </div>
  );
};
