import React, { useCallback, useEffect, useRef, useState } from 'react';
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
  fetchUserProfile,
  getCloudCollectionCounts,
  isInviteExpired,
  listAdminInvites,
  listCloudAuditLogs,
  listWorkspaceUsers,
  revokeAdminInvite,
  renewAdminInvite,
  saveCompanySettingsToCloud,
  writeCloudAuditLog,
  type CloudAccountStatus,
  type CloudAuditLog,
  type CloudUserCombined,
  type CloudUserInvite,
} from '../../lib/cloudStore';
import { CORE_5_ROLES, ROLE_LABELS, isValidManagerRole } from '../../domain/rbac';
import type { RoleId } from '../../domain/types';
import type { BulkInviteRow, BulkInviteSettings } from '../../domain/bulkInvitations';
import { BulkInvitePanel } from './BulkInvitePanel';
import { buildCompanyInviteLink, inviteExpiryMillis, INVITE_ROLES } from '../../domain/invitationPolicy';
import { authenticatedFetch } from '../../lib/apiClient';
import { auth } from '../../lib/firebase';
import {
  beginInviteDeliveryAttempt,
  inviteDeliveryStorageKey,
  readInviteDeliveryAttempt,
  saveInviteDeliveryAttempt,
  type InviteDeliveryState,
} from '../../lib/inviteDelivery';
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
  const deliverySessionRef = useRef({ mounted: false, uid: firebaseUser?.uid ?? null, generation: 0 });
  if (deliverySessionRef.current.uid !== (firebaseUser?.uid ?? null)) {
    deliverySessionRef.current.uid = firebaseUser?.uid ?? null;
    deliverySessionRef.current.generation += 1;
  }
  useEffect(() => {
    deliverySessionRef.current.mounted = true;
    return () => {
      deliverySessionRef.current.mounted = false;
      deliverySessionRef.current.generation += 1;
    };
  }, []);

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
  const [syncingSettings, setSyncingSettings] = useState(false);

  // Admin invite form state
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteDept, setInviteDept] = useState(state.departments[0]?.id || 'dept-sales');
  const [inviteRole, setInviteRole] = useState<Exclude<RoleId, 'super_admin'>>('sales_executive');
  const [inviteManagerId, setInviteManagerId] = useState('');
  const [inviteDays, setInviteDays] = useState(7);
  const [inviteNote, setInviteNote] = useState('');
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [bulkInviting, setBulkInviting] = useState(false);
  const [lastInvite, setLastInvite] = useState<CloudUserInvite | null>(null);
  const [deliveryById, setDeliveryById] = useState<Record<string, InviteDeliveryState>>({});
  const [resettingUid, setResettingUid] = useState<string | null>(null);
  const [editingUid, setEditingUid] = useState<string | null>(null);
  const [editUserDraft, setEditUserDraft] = useState({ displayName: '', title: '', departmentId: '', managerId: '' });

  const managersForRole = (role: RoleId) => users.filter((user) => user.status === 'ACTIVE' && isValidManagerRole(role, user.role));

  const loadCloudData = useCallback(async () => {
    if (authStatus !== 'ACTIVE' || !firebaseUser) return;
    setLoading(true);
    try {
      const [uList, cStats, invList] = await Promise.all([
        listWorkspaceUsers(isCloudAdmin),
        isCloudAdmin ? getCloudCollectionCounts().catch(() => null) : Promise.resolve(null),
        isCloudAdmin ? listAdminInvites() : Promise.resolve([]),
      ]);
      setUsers(uList);
      setCounts(cStats);
      setInvites(invList);
      setLastInvite((current) => current ? invList.find((invite) => invite.inviteId === current.inviteId) || null : null);
      setDeliveryById(Object.fromEntries(invList.flatMap((invite) => {
        const attempt = readInviteDeliveryAttempt(inviteDeliveryStorageKey(firebaseUser.uid, invite.inviteId, invite.inviteCode));
        return attempt ? [[invite.inviteId, attempt.state]] : [];
      })));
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
        managerId: managersForRole(nextRole).some((manager) => manager.uid === target.managerId) ? target.managerId || '' : '',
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
    const nextManagerId = ['sales_executive', 'sales_manager'].includes(target.role) ? editUserDraft.managerId : '';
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

  const handleSaveSettingsToCloud = async () => {
    if (!firebaseUser || !isCloudAdmin) return;
    setSyncingSettings(true);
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

      await writeCloudAuditLog({
        actorUid: firebaseUser.uid,
        actorName: profile?.displayName || 'Admin',
        actorRole: 'super_admin',
        module: 'admin',
        action: 'COMPANY_SETTINGS_SAVED',
        summary: 'Saved company settings and exchange rates to Firestore.',
        severity: 'INFO',
      }).catch(() => {
        pushToast({ title: lang === 'vi' ? 'Cấu hình đã lưu; chưa ghi được nhật ký Cloud.' : 'Settings were saved; the Cloud audit entry could not be recorded.', tone: 'warning' });
      });

      pushToast({
        title:
          lang === 'vi'
            ? 'Đã lưu cấu hình công ty và tỷ giá lên Cloud'
            : 'Saved company settings and exchange rates to Cloud',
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
      setSyncingSettings(false);
    }
  };

  const buildInviteLink = (invite: CloudUserInvite) => {
    try {
      return buildCompanyInviteLink(window.location.origin, invite.inviteCode);
    } catch {
      return `?invite=${invite.inviteCode}`;
    }
  };

  const formatInviteExpiry = (invite: CloudUserInvite) => {
    const expires = inviteExpiryMillis(invite.expiresAt);
    return expires === null
      ? lang === 'vi' ? 'Cần cấp lại hạn dùng' : 'Renewal required'
      : new Date(expires).toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-GB', { dateStyle: 'short', timeStyle: 'short' });
  };

  const buildInviteEmailParts = (invite: CloudUserInvite) => {
    const link = buildInviteLink(invite);
    const roleLabel = ROLE_LABELS[invite.role]?.[lang] || invite.role;
    const sender = mailPrefs.senderName || profile?.displayName || 'Sunrise Admin';
    const subject = lang === 'vi'
      ? `[Sunrise Business OS] Lời mời kích hoạt tài khoản (${roleLabel})`
      : `[Sunrise Business OS] Activate your account (${roleLabel})`;
    const body = lang === 'vi'
      ? `Xin chào ${invite.displayName || 'Anh/Chị'},\n\n` +
        `Bạn được mời tham gia Sunrise Business OS bằng email ${invite.email}.\n` +
        `Vai trò: ${roleLabel}\nMã lời mời: ${invite.inviteCode}\nHạn xác nhận: ${formatInviteExpiry(invite)}\n` +
        `Đường dẫn kích hoạt: ${link}\n\n` +
        `1) Mở link và đăng nhập Google bằng đúng email được mời; hoặc dùng Email/Mật khẩu.\n` +
        `2) Với Email/Mật khẩu: đăng nhập nếu đã có tài khoản; nếu chưa, chọn Đăng ký email mới và xác minh email (kiểm tra cả Spam/Junk).\n` +
        `3) Kiểm tra vai trò rồi xác nhận mã lời mời để vào workspace. Lời mời được sử dụng một lần.\n\nTrân trọng,\n${sender}`
      : `Hello ${invite.displayName || 'there'},\n\n` +
        `You are invited to Sunrise Business OS using ${invite.email}.\n` +
        `Role: ${roleLabel}\nInvitation code: ${invite.inviteCode}\nAccept before: ${formatInviteExpiry(invite)}\n` +
        `Activation link: ${link}\n\n` +
        `1) Open the link and continue with Google using the invited email, or use Email/Password.\n` +
        `2) For Email/Password, sign in to your existing account. If you do not have one, choose Register Email and verify your email (check Spam/Junk).\n` +
        `3) Review your role and confirm the invitation code to enter the workspace. This invitation can be accepted once.\n\nBest regards,\n${sender}`;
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
    if (!firebaseUser || !isCloudAdmin || creatingInvite || bulkInviting) return;
    const normalizedEmail = inviteEmail.trim().toLowerCase();
    const existingAccount = users.find((user) => user.email?.toLowerCase() === normalizedEmail && user.status !== 'PENDING');
    if (existingAccount) {
      pushToast({ title: lang === 'vi' ? 'Email đã có tài khoản. Hãy quản lý quyền trong danh sách nhân sự.' : 'This email already has an account. Manage its access in the staff list.', tone: 'warning' });
      return;
    }
    const doneSync = beginSync();
    setCreatingInvite(true);
    try {
      const created = await createAdminInvite({
        adminUid: firebaseUser.uid,
        adminName: profile?.displayName || firebaseUser.email || 'Admin',
        email: normalizedEmail,
        displayName: inviteName.trim(),
        departmentId: inviteDept,
        managerId: ['sales_executive', 'sales_manager'].includes(inviteRole) ? inviteManagerId || undefined : undefined,
        role: inviteRole,
        expiresInDays: inviteDays,
        note: inviteNote,
      });
      setInvites((current) => [created, ...current.filter((invite) => invite.inviteId !== created.inviteId)]);
      setLastInvite(created);
      setDeliveryById((current) => {
        const next = { ...current };
        delete next[created.inviteId];
        return next;
      });
      setInviteEmail('');
      setInviteName('');
      setInviteManagerId('');
      setInviteNote('');
      void writeCloudAuditLog({
        actorUid: firebaseUser.uid,
        actorName: profile?.displayName || 'Admin',
        actorRole: profile?.role || 'super_admin',
        module: 'admin',
        action: 'INVITE_CREATED',
        summary: `Invited ${created.email} as ${created.role}, valid for ${inviteDays} days.`,
        severity: 'INFO',
      }).catch(() => {});
      pushToast({
        title: lang === 'vi' ? 'Đã lưu lời mời. Chọn Gửi email hoặc Sao chép link để chia sẻ.' : 'Invitation saved. Choose Send Email or Copy Link to share it.',
        tone: 'success',
      });
    } catch (err) {
      pushToast({
        title: lang === 'vi' ? 'Chưa tạo được lời mời' : 'Invitation was not created',
        description: err instanceof Error ? err.message : undefined,
        tone: 'error',
      });
    } finally {
      setCreatingInvite(false);
      doneSync();
    }
  };

  const createBulkInvite = async (row: BulkInviteRow, selection: BulkInviteSettings) => {
    if (!firebaseUser || !isCloudAdmin || profile?.uid !== firebaseUser.uid || profile.status !== 'ACTIVE' || profile.role !== 'super_admin') {
      throw Object.assign(new Error('Admin access is required to create company invitations.'), { code: 'permission-denied' });
    }
    if (users.some((user) => user.email?.trim().toLowerCase() === row.email && user.status !== 'PENDING')) {
      throw Object.assign(new Error('An active or suspended account already exists. Manage its current profile.'), { code: 'invite/already-exists' });
    }
    return createAdminInvite({
      adminUid: firebaseUser.uid,
      adminName: profile.displayName || firebaseUser.email || 'Admin',
      email: row.email,
      displayName: row.displayName,
      role: selection.role,
      departmentId: selection.departmentId,
      managerId: selection.managerId,
      expiresInDays: selection.expiresInDays,
      note: selection.note,
      rejectExisting: true,
    });
  };

  const handleBulkInviteCreated = (created: CloudUserInvite) => {
    setInvites((current) => [created, ...current.filter((invite) => invite.inviteId !== created.inviteId)]);
    if (!firebaseUser) return;
    void writeCloudAuditLog({
      actorUid: firebaseUser.uid,
      actorName: profile?.displayName || 'Admin',
      actorRole: profile?.role || 'super_admin',
      module: 'admin',
      action: 'BULK_INVITE_CREATED',
      summary: `Created invitation for ${created.email} as ${created.role} from a reviewed member list.`,
      severity: 'INFO',
    }).catch(() => {});
  };

  const handleCheckInviteDelivery = async (invite: CloudUserInvite) => {
    if (!firebaseUser || !isCloudAdmin || busyUid === invite.inviteId) return;
    const sessionUser = auth.currentUser;
    const generation = deliverySessionRef.current.generation;
    const isCurrentSession = () => deliverySessionRef.current.mounted && deliverySessionRef.current.generation === generation &&
      sessionUser !== null && sessionUser.uid === firebaseUser.uid && auth.currentUser === sessionUser;
    if (!isCurrentSession()) return;
    const storageKey = inviteDeliveryStorageKey(firebaseUser.uid, invite.inviteId, invite.inviteCode);
    const attempt = readInviteDeliveryAttempt(storageKey);
    if (!attempt) return;
    setBusyUid(invite.inviteId);
    try {
      const response = await authenticatedFetch(`/api/email/deliveries/${encodeURIComponent(attempt.key)}`);
      const result = await response.json().catch(() => ({})) as { ok?: boolean; deliveryState?: InviteDeliveryState; error?: string };
      if (!isCurrentSession()) return;
      const delivery = response.status === 404 ? 'FAILED' : result.deliveryState;
      if ((response.ok && result.ok || response.status === 404) && delivery && ['SENT', 'PENDING', 'UNKNOWN', 'FAILED'].includes(delivery)) {
        saveInviteDeliveryAttempt(storageKey, { ...attempt, state: delivery });
        setDeliveryById((previous) => ({ ...previous, [invite.inviteId]: delivery }));
        pushToast({
          title: delivery === 'SENT'
            ? lang === 'vi' ? 'Máy chủ email đã xác nhận nhận yêu cầu gửi.' : 'The mail server confirmed acceptance.'
            : delivery === 'FAILED'
            ? lang === 'vi' ? 'Chưa gửi thành công. Bạn có thể thử lại cùng yêu cầu.' : 'The send did not complete. You can retry the same request.'
            : lang === 'vi' ? 'Kết quả chưa xác định. Hãy kiểm tra nhật ký SMTP trước khi gửi lại.' : 'Delivery is still unconfirmed. Review the SMTP logs before resending.',
          tone: delivery === 'SENT' ? 'success' : 'warning',
        });
      } else {
        pushToast({ title: lang === 'vi' ? 'Chưa kiểm tra được trạng thái gửi' : 'Unable to check delivery status', description: result.error, tone: 'warning' });
      }
    } catch {
      if (!isCurrentSession()) return;
      pushToast({ title: lang === 'vi' ? 'Chưa kết nối được để kiểm tra. Lần gửi vẫn được giữ nguyên.' : 'Unable to connect. The existing send attempt was preserved.', tone: 'warning' });
    } finally {
      if (isCurrentSession()) setBusyUid(null);
    }
  };

  const handleSendInvite = async (invite: CloudUserInvite) => {
    if (!firebaseUser || !isCloudAdmin || busyUid === invite.inviteId) return;
    const sessionUser = auth.currentUser;
    const generation = deliverySessionRef.current.generation;
    const isCurrentSession = () => deliverySessionRef.current.mounted && deliverySessionRef.current.generation === generation &&
      sessionUser !== null && sessionUser.uid === firebaseUser.uid && auth.currentUser === sessionUser;
    if (!isCurrentSession()) return;
    const storageKey = inviteDeliveryStorageKey(firebaseUser.uid, invite.inviteId, invite.inviteCode);
    const previous = readInviteDeliveryAttempt(storageKey);
    if (previous && ['UNKNOWN', 'PENDING', 'SENDING'].includes(previous.state)) {
      await handleCheckInviteDelivery(invite);
      return;
    }
    if (invite.status !== 'PENDING' || isInviteExpired(invite)) {
      pushToast({ title: lang === 'vi' ? 'Lời mời không còn hiệu lực. Hãy cấp lại trước khi gửi.' : 'Renew this invitation before sending it.', tone: 'warning' });
      return;
    }
    if (!INVITE_ROLES.includes(invite.role)) {
      pushToast({ title: lang === 'vi' ? 'Vai trò trong lời mời không hợp lệ hoặc là Admin. Hãy sửa lời mời trước khi gửi.' : 'The invitation role is invalid or Admin. Correct the invitation before sending it.', tone: 'warning' });
      return;
    }
    setBusyUid(invite.inviteId);
    if (invite.managerId) {
      try {
        // Re-read the manager: the directory displayed in this panel may be stale.
        const manager = await fetchUserProfile(invite.managerId);
        if (!isCurrentSession()) return;
        if (!manager || manager.status !== 'ACTIVE' || !isValidManagerRole(invite.role, manager.role)) {
          pushToast({
            title: lang === 'vi' ? 'Chưa gửi: quản lý được gán không còn hợp lệ.' : 'Not sent: the assigned manager is no longer valid.',
            description: invite.role === 'sales_executive'
              ? lang === 'vi' ? 'Cần Sale Manager đang hoạt động. Thu hồi và tạo lại lời mời với quản lý hợp lệ.' : 'An active Sale Manager is required. Revoke and recreate the invitation with a valid manager.'
              : invite.role === 'sales_manager'
              ? lang === 'vi' ? 'Sale Manager cần Giám đốc hoặc Admin đang hoạt động. Thu hồi và tạo lại lời mời với phân công hợp lệ.' : 'A Sale Manager requires an active Director or Admin. Revoke and recreate the invitation with a valid assignment.'
              : lang === 'vi' ? 'Vai trò này không hỗ trợ phân công quản lý Sales. Thu hồi và tạo lại lời mời với phân công hợp lệ.' : 'This role does not support a Sales manager assignment. Revoke and recreate the invitation with a valid assignment.',
            tone: 'warning',
          });
          setBusyUid(null);
          return;
        }
      } catch {
        if (!isCurrentSession()) return;
        pushToast({ title: lang === 'vi' ? 'Chưa xác minh được quản lý trên Firestore; chưa gửi email. Kiểm tra kết nối rồi thử lại.' : 'Unable to verify the manager in Firestore; no email was sent. Check the connection and retry.', tone: 'warning' });
        setBusyUid(null);
        return;
      }
    }
    if (!isCurrentSession()) return;
    const attempt = beginInviteDeliveryAttempt(storageKey, lang);
    const setDelivery = (deliveryState: InviteDeliveryState) => {
      if (!isCurrentSession()) return;
      saveInviteDeliveryAttempt(storageKey, { ...attempt, state: deliveryState });
      setDeliveryById((previous) => ({ ...previous, [invite.inviteId]: deliveryState }));
    };
    setDelivery('SENDING');
    try {
      const response = await authenticatedFetch(`/api/invites/${encodeURIComponent(invite.inviteId)}/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': attempt.key },
        body: JSON.stringify({ lang: attempt.lang }),
      });
      const result = await response.json().catch(() => ({})) as {
        ok?: boolean; code?: string; error?: string; message?: string; configured?: boolean; deliveryState?: string;
      };
      if (!isCurrentSession()) return;
      if (response.ok && result.ok && result.deliveryState === 'SENT') {
        setDelivery('SENT');
        pushToast({ title: lang === 'vi' ? `Máy chủ email đã nhận lời mời gửi tới ${invite.email}` : `The mail server accepted the invitation for ${invite.email}`, tone: 'success' });
      } else {
        const code = result.code || result.error;
        const uncertain = code === 'DELIVERY_UNKNOWN' || code === 'DELIVERY_PENDING';
        setDelivery(code === 'DELIVERY_PENDING' ? 'PENDING' : uncertain ? 'UNKNOWN' : 'FAILED');
        pushToast({
          title: uncertain
            ? lang === 'vi' ? 'Chưa xác nhận được kết quả gửi. Giữ nguyên lần gửi để kiểm tra lại.' : 'Delivery is not confirmed. Recheck this same send attempt.'
            : lang === 'vi' ? 'Chưa gửi được email mời' : 'Invitation email was not sent',
          description: result.configured === false
            ? lang === 'vi' ? 'SMTP chưa sẵn sàng. Bạn vẫn có thể sao chép link hoặc mở bản nháp email.' : 'SMTP is unavailable. You can still copy the link or open an email draft.'
            : result.message || result.error,
          tone: uncertain ? 'warning' : 'error',
        });
      }
    } catch {
      if (!isCurrentSession()) return;
      setDelivery('UNKNOWN');
      pushToast({
        title: lang === 'vi' ? 'Mất kết nối khi gửi. Kết quả chưa xác định.' : 'The connection was lost. Delivery status is unknown.',
        description: lang === 'vi' ? 'Bấm Kiểm tra lần gửi để truy vấn lại cùng yêu cầu.' : 'Choose Check Delivery to reuse the same request.',
        tone: 'warning',
      });
    } finally {
      if (isCurrentSession()) setBusyUid(null);
    }
  };

  const handleRenewInvite = async (invite: CloudUserInvite) => {
    if (!firebaseUser || !isCloudAdmin || busyUid === invite.inviteId) return;
    setBusyUid(invite.inviteId);
    const endSync = beginSync();
    try {
      const renewed = await renewAdminInvite(invite.inviteId, inviteDays);
      setInvites((current) => current.map((item) => item.inviteId === renewed.inviteId ? renewed : item));
      setLastInvite(renewed);
      setDeliveryById((current) => {
        const next = { ...current };
        delete next[renewed.inviteId];
        return next;
      });
      void writeCloudAuditLog({
        actorUid: firebaseUser.uid, actorName: profile?.displayName || 'Admin', actorRole: profile?.role || 'super_admin',
        module: 'admin', action: 'INVITE_RENEWED', summary: `Renewed invitation for ${renewed.email} for ${inviteDays} days.`, severity: 'INFO',
      }).catch(() => {});
      pushToast({
        title: lang === 'vi' ? `Đã cấp mã mới, hiệu lực ${inviteDays} ngày. Chia sẻ lại link mới cho nhân sự.` : `Issued a new code valid for ${inviteDays} days. Share the new link with your colleague.`,
        tone: 'success',
      });
    } catch (error) {
      pushToast({ title: lang === 'vi' ? 'Không thể cấp lại lời mời' : 'Unable to renew invitation', description: error instanceof Error ? error.message : undefined, tone: 'error' });
    } finally {
      setBusyUid(null);
      endSync();
    }
  };

  const inviteSendLabel = (invite: CloudUserInvite) => {
    const delivery = deliveryById[invite.inviteId];
    if (delivery === 'SENDING' && busyUid === invite.inviteId) return lang === 'vi' ? 'Đang gửi...' : 'Sending...';
    if (delivery === 'UNKNOWN' || delivery === 'PENDING' || delivery === 'SENDING') return lang === 'vi' ? 'Kiểm tra lần gửi' : 'Check Delivery';
    if (delivery === 'SENT') return lang === 'vi' ? 'Gửi lại email' : 'Resend Email';
    return lang === 'vi' ? 'Gửi email' : 'Send Email';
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
      setLastInvite((current) => current?.inviteId === invite.inviteId ? null : current);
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
              <SecondaryButton size="sm" type="button" disabled={syncingSettings} onClick={handleSaveSettingsToCloud}>
                {syncingSettings ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UploadCloud className="w-3.5 h-3.5" />}
                {lang === 'vi' ? 'Lưu cấu hình công ty' : 'Save Company Settings'}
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
                            {['sales_executive', 'sales_manager'].includes(u.role) && (
                              <select
                                value={editUserDraft.managerId}
                                onChange={(e) => setEditUserDraft({ ...editUserDraft, managerId: e.target.value })}
                                className="w-full px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800 text-xs"
                              >
                                <option value="">{lang === 'vi' ? '— Chưa gán quản lý —' : '— No supervisor —'}</option>
                                {managersForRole(u.role).filter((manager) => manager.uid !== u.uid).map((m) => (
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
                            {['sales_executive', 'sales_manager'].includes(u.role) && (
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
                  ? 'Mời thành viên vào công ty'
                  : 'Invite Company Members'}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {lang === 'vi'
                  ? 'Chọn email, vai trò và team. Nhân sự đăng nhập đúng email được mời bằng Google hoặc Email/Mật khẩu đã xác minh, rồi xác nhận lời mời một lần.'
                  : 'Assign an email, role and team. Your colleague signs in with the invited email using Google or verified Email/Password, then accepts this single-use invitation.'}
              </p>
            </div>
          </div>

          <form onSubmit={handleCreateInvite} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 text-xs items-end">
            <fieldset disabled={bulkInviting} className="contents">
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
                onChange={(e) => { setInviteRole(e.target.value as Exclude<RoleId, 'super_admin'>); setInviteManagerId(''); }}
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
            {['sales_executive', 'sales_manager'].includes(inviteRole) && (
              <div className="lg:col-span-2">
                <label className="block font-semibold mb-1">{inviteRole === 'sales_executive' ? lang === 'vi' ? 'Sale Manager trực tiếp' : 'Direct Sale Manager' : lang === 'vi' ? 'Giám đốc / Admin phụ trách' : 'Supervising Director / Admin'}</label>
                <select
                  value={inviteManagerId}
                  onChange={(e) => setInviteManagerId(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800"
                >
                  <option value="">{lang === 'vi' ? '— Chưa phân team —' : '— Unassigned —'}</option>
                  {managersForRole(inviteRole).map((m) => (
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
            </fieldset>
          </form>

          <BulkInvitePanel
            key={firebaseUser?.uid || 'signed-out'}
            lang={lang}
            actorId={firebaseUser?.uid || ''}
            canManage={isCloudAdmin && authStatus === 'ACTIVE' && profile?.status === 'ACTIVE' && profile.role === 'super_admin' && profile.uid === firebaseUser?.uid}
            disabled={creatingInvite || loading}
            settings={{ role: inviteRole, departmentId: inviteDept, managerId: inviteManagerId || undefined, expiresInDays: inviteDays, note: inviteNote }}
            departmentName={state.departments.find((department) => department.id === inviteDept)?.name || inviteDept}
            directory={users}
            existingInvites={invites}
            isSessionCurrent={() => deliverySessionRef.current.mounted && auth.currentUser === firebaseUser}
            createInvite={createBulkInvite}
            onCreated={handleBulkInviteCreated}
            onBusyChange={setBulkInviting}
          />

          <AnimatePresence>
          {lastInvite && lastInvite.status === 'PENDING' && !isInviteExpired(lastInvite) && (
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
                  {lang === 'vi' ? 'Lời mời đã lưu:' : 'Invitation saved:'}{' '}
                  <span className="tabular-nums tracking-wide">{lastInvite.inviteCode}</span>
                </p>
                <p className="text-[11px] text-emerald-700/90 dark:text-emerald-400 break-all">
                  {lastInvite.email} · {buildInviteLink(lastInvite)}
                </p>
                <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">
                  {lang === 'vi' ? 'Hết hạn: ' : 'Expires: '}{formatInviteExpiry(lastInvite)}
                  {' · '}{deliveryById[lastInvite.inviteId] === 'SENT'
                    ? lang === 'vi' ? 'Máy chủ email đã nhận yêu cầu gửi.' : 'The mail server accepted the send request.'
                    : lang === 'vi' ? 'Chọn cách chia sẻ bên dưới.' : 'Choose a sharing method below.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <PrimaryButton size="sm" type="button" disabled={busyUid === lastInvite.inviteId} onClick={() => void handleSendInvite(lastInvite)}>
                  {busyUid === lastInvite.inviteId ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Mail className="w-3.5 h-3.5" />}
                  {inviteSendLabel(lastInvite)}
                </PrimaryButton>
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
                    <th className="py-2 px-3">{lang === 'vi' ? 'Trạng thái / Hạn dùng' : 'Status / Expiry'}</th>
                    <th className="py-2 px-3 text-right">{lang === 'vi' ? 'Thao tác' : 'Actions'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/65 dark:divide-slate-800/70">
                  {invites.map((inv) => {
                    const expired = inv.status === 'PENDING' && isInviteExpired(inv);
                    return (
                      <motion.tr
                        key={inv.inviteId}
                        layout
                        initial={{ opacity: 0, y: -6 }}
                        animate={{ opacity: 1, y: 0 }}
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
                          {inv.managerId && (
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
                          <p className="mt-1 text-[10.5px] text-slate-500">{formatInviteExpiry(inv)}</p>
                          {deliveryById[inv.inviteId] === 'SENT' && <p className="mt-1 text-[10.5px] text-emerald-600 dark:text-emerald-400">{lang === 'vi' ? 'Đã gửi email' : 'Email sent'}</p>}
                          {['UNKNOWN', 'PENDING'].includes(deliveryById[inv.inviteId]) && <p className="mt-1 text-[10.5px] text-amber-600 dark:text-amber-400">{lang === 'vi' ? 'Chưa xác nhận kết quả gửi' : 'Delivery not confirmed'}</p>}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {inv.status === 'PENDING' && !expired && (
                              <>
                                <SecondaryButton size="sm" type="button" disabled={busyUid === inv.inviteId} onClick={() => void handleSendInvite(inv)}>
                                  {busyUid === inv.inviteId ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Mail className="w-3.5 h-3.5" />}
                                  {inviteSendLabel(inv)}
                                </SecondaryButton>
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
                            {(expired || inv.status === 'REVOKED') && (
                              <SecondaryButton size="sm" type="button" disabled={busyUid === inv.inviteId} onClick={() => void handleRenewInvite(inv)}>
                                <RefreshCw className={`w-3.5 h-3.5 ${busyUid === inv.inviteId ? 'animate-spin' : ''}`} />
                                {lang === 'vi' ? `Cấp lại ${inviteDays} ngày` : `Renew ${inviteDays} days`}
                              </SecondaryButton>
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
