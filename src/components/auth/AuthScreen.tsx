import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Ban,
  CheckCircle2,
  Clock,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  MailCheck,
  RefreshCw,
  ShieldCheck,
  User,
  UserPlus,
} from 'lucide-react';
import { useOs } from '../../store/OsContext';
import { useFirebaseAuth } from '../../store/FirebaseAuthContext';
import { getDict } from '../../domain/i18n';
import { CORE_5_ROLES, ROLE_LABELS } from '../../domain/rbac';
import { ASSET_HERO_PORT } from '../../domain/seedData';
import type { ResolvedSeason, RoleId } from '../../domain/types';
import { inviteExpiryMillis, invitationExpired } from '../../domain/invitationPolicy';
import { PrimaryButton, SecondaryButton } from '../ui/GlassPrimitives';
import { SunriseLogo } from '../ui/SunriseLogo';
import { SeasonalEffects, SeasonalHeaderTrim, SeasonalSidebarBadge } from '../shell/SeasonalEffects';
import { SeasonSwitcher } from '../shell/SeasonSwitcher';
import heroSpringImg from '../../assets/images/auth_tet_spring_1797663041351.jpg';
import heroSummerImg from '../../assets/images/auth_beach_summer_1797663039023.jpg';
import heroAutumnImg from '../../assets/images/auth_rain_autumn_1797663042228.jpg';
import heroWinterImg from '../../assets/images/auth_noel_winter_1797663042115.jpg';

const SEASONAL_HERO_MEDIA: Record<
  ResolvedSeason,
  {
    src: string;
    scrimClass: string;
    accentTextClass: string;
    kicker: { vi: string; en: string };
    alt: string;
  }
> = {
  default: {
    src: ASSET_HERO_PORT,
    scrimClass: 'from-slate-950/90 via-slate-950/45 to-slate-950/25',
    accentTextClass: 'text-blue-300',
    kicker: {
      vi: 'Nền tảng Quản trị Logistics Forwarding Toàn diện',
      en: 'Enterprise Logistics Forwarding Operating System',
    },
    alt: 'Cảng container quốc tế Sunrise Việt Nam',
  },
  spring: {
    src: heroSpringImg,
    scrimClass: 'from-slate-950/92 via-red-950/42 to-amber-950/15',
    accentTextClass: 'text-amber-200',
    kicker: {
      vi: 'Tết Nguyên Đán · Chúc Mừng Năm Mới An Khang Thịnh Vượng',
      en: 'Lunar New Year · Prosperity & New Beginnings Across Ports',
    },
    alt: 'Cảng biển Sunrise Vietnam rực rỡ đèn lồng, hoa đào và hoa mai ngày Tết Nguyên Đán',
  },
  summer: {
    src: heroSummerImg,
    scrimClass: 'from-slate-950/88 via-cyan-950/32 to-amber-500/10',
    accentTextClass: 'text-amber-200',
    kicker: {
      vi: 'Hè Bãi Biển Nắng Vàng · Kết Nối Đại Dương & Thương Mại',
      en: 'Golden Beach Summer · Vibrant Coastal & Ocean Trade',
    },
    alt: 'Bãi biển nắng vàng Việt Nam với hàng dừa và tàu container Sunrise Vietnam',
  },
  autumn: {
    src: heroAutumnImg,
    scrimClass: 'from-slate-950/92 via-slate-900/48 to-sky-950/25',
    accentTextClass: 'text-sky-200',
    kicker: {
      vi: 'Mưa Thu Dịu Mát · Phố Cảng Lung Linh Ánh Đèn Vàng',
      en: 'Autumn Rain · Quiet Harbor Reflections & Steady Operations',
    },
    alt: 'Cảng logistics Sunrise Vietnam dưới cơn mưa thu dịu nhẹ với ánh đèn phản chiếu',
  },
  winter: {
    src: heroWinterImg,
    scrimClass: 'from-slate-950/92 via-blue-950/42 to-emerald-950/15',
    accentTextClass: 'text-amber-200',
    kicker: {
      vi: 'Giáng Sinh An Lành · Mùa Noel Lung Linh & Kết Nối 24/7',
      en: 'Merry Christmas · Festive Lights & Global Freight Care',
    },
    alt: 'Cảng biển Sunrise Vietnam lung linh đèn vàng Noel và tuyết rơi nhẹ đêm Giáng Sinh',
  },
};

export const AuthScreen: React.FC = () => {
  const { state, lang, setLang, resolvedSeason } = useOs();
  const {
    authStatus,
    firebaseUser,
    profile,
    privateInfo,
    pendingInvite,
    inviteNotice,
    urlInviteCode,
    authError,
    isBusy,
    signInWithGoogle,
    signInWithEmail,
    registerWithEmail,
    sendVerificationEmail,
    checkEmailVerified,
    sendPasswordReset,
    acceptInviteRegistration,
    completeRegistration,
    refreshProfile,
    signOutCloud,
  } = useFirebaseAuth();

  const dict = getDict(lang);
  const heroMedia = SEASONAL_HERO_MEDIA[resolvedSeason];
  const [mode, setMode] = useState<'login' | 'recovery'>('login');
  const [emailTab, setEmailTab] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [regDisplayName, setRegDisplayName] = useState('');
  const [error, setError] = useState('');
  const [verifyMsg, setVerifyMsg] = useState('');
  const [recoverySent, setRecoverySent] = useState(false);
  const [resetError, setResetError] = useState('');

  // Registration form for new verified users without an invite
  const [regName, setRegName] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regDept, setRegDept] = useState(state.departments[0]?.id || 'dept-sales');
  const [regRole, setRegRole] = useState<RoleId>('sales_executive');
  const [regNote, setRegNote] = useState('');
  const [inviteCodeInput, setInviteCodeInput] = useState(urlInviteCode || '');
  const [showRequestFallback, setShowRequestFallback] = useState(false);
  const inviteNoticeText = inviteNotice === 'EXPIRED'
    ? lang === 'vi' ? 'Lời mời đã hết hạn. Hãy nhờ Admin cấp lại link mới.' : 'Your invitation has expired. Ask your Admin for a new link.'
    : inviteNotice === 'REVOKED'
    ? lang === 'vi' ? 'Lời mời đã bị thu hồi. Vui lòng liên hệ Admin.' : 'Your invitation was revoked. Contact your Admin.'
    : inviteNotice === 'ACCEPTED'
    ? lang === 'vi' ? 'Lời mời này đã được sử dụng. Admin cần kiểm tra tài khoản hiện có.' : 'This invitation was already used. Ask your Admin to review the existing account.'
    : '';

  useEffect(() => {
    if (firebaseUser) {
      setRegName(
        pendingInvite?.displayName ||
          firebaseUser.displayName ||
          firebaseUser.email?.split('@')[0] ||
          ''
      );
    }
    if (urlInviteCode) {
      setInviteCodeInput(urlInviteCode);
    }
  }, [firebaseUser, pendingInvite?.displayName, urlInviteCode]);

  const handleEmailSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setVerifyMsg('');
    const res = await signInWithEmail(email, password);
    if (!res.ok && res.error) {
      setError(res.error);
    }
  };

  const handleEmailSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setVerifyMsg('');
    if (password.length < 6) {
      setError(
        lang === 'vi'
          ? 'Mật khẩu cần tối thiểu 6 ký tự.'
          : 'Password must be at least 6 characters.'
      );
      return;
    }
    if (password !== confirmPassword) {
      setError(
        lang === 'vi'
          ? 'Mật khẩu xác nhận không khớp.'
          : 'Confirmation password does not match.'
      );
      return;
    }
    const res = await registerWithEmail(email, password, regDisplayName);
    if (!res.ok) {
      if (res.error) setError(res.error);
      return;
    }
    setVerifyMsg(
      lang === 'vi'
        ? 'Đã gửi email xác minh. Vui lòng kiểm tra hộp thư (kể cả thư mục Spam/Junk).'
        : 'Verification email sent. Please check your inbox (including Spam/Junk).'
    );
  };

  const handleResendVerification = async () => {
    setError('');
    setVerifyMsg('');
    const res = await sendVerificationEmail();
    if (!res.ok) {
      if (res.error) setError(res.error);
      return;
    }
    setVerifyMsg(
      lang === 'vi'
        ? 'Đã gửi lại liên kết xác minh tới hộp thư của bạn.'
        : 'Verification link re-sent to your inbox.'
    );
  };

  const handleCheckVerified = async () => {
    setError('');
    setVerifyMsg('');
    const res = await checkEmailVerified();
    if (!res.verified && res.error) {
      setError(res.error);
    }
  };

  const handleAcceptInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const res = await acceptInviteRegistration({
      inviteCode: inviteCodeInput,
      displayName: regName.trim() || firebaseUser?.displayName || 'Sunrise Staff',
      phone: regPhone.trim(),
    });
    if (!res.ok && res.error) setError(res.error);
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const res = await completeRegistration({
      displayName: regName.trim() || firebaseUser?.displayName || 'Sunrise Staff',
      phone: regPhone.trim(),
      departmentId: regDept,
      requestedRole: regRole,
      note: regNote.trim(),
    });
    if (!res.ok && res.error) setError(res.error);
  };

  const handleRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetError('');
    setRecoverySent(false);
    const res = await sendPasswordReset(email);
    if (!res.ok) {
      setResetError(
        res.error ||
          (lang === 'vi' ? 'Không thể gửi email khôi phục.' : 'Unable to send reset email.')
      );
      return;
    }
    setRecoverySent(true);
  };

  const renderRightCardContent = () => {
    if (authStatus === 'NEEDS_EMAIL_VERIFICATION' && firebaseUser) {
      return (
        <div className="space-y-4">
          <div className="w-11 h-11 rounded-xl bg-blue-600/12 text-blue-600 dark:text-blue-400 flex items-center justify-center">
            <MailCheck className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">
              {lang === 'vi' ? 'Xác minh email công ty' : 'Verify Company Email'}
            </h2>
            <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {lang === 'vi'
                ? 'Chúng tôi đã gửi liên kết xác minh từ noreply@named-howl-6km2h.firebaseapp.com tới hộp thư của bạn. Vui lòng kiểm tra cả thư mục Spam/Junk/Quảng cáo (mail công ty có thể đến chậm 1–3 phút).'
                : 'We sent a verification link from noreply@named-howl-6km2h.firebaseapp.com. Check your Spam/Junk folder (corporate mail servers may delay delivery 1–3 minutes).'}
            </p>
          </div>

          <div className="p-3 rounded-xl bg-slate-100/80 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 text-xs space-y-1">
            <p>
              <span className="text-slate-500">{lang === 'vi' ? 'Email cần xác minh' : 'Pending email'}:</span>{' '}
              <strong className="text-slate-900 dark:text-white break-all">{firebaseUser.email}</strong>
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {lang === 'vi'
                ? 'Mẹo: Nếu email này là Google/Gmail, bạn có thể Đăng xuất và chọn "Đăng nhập bằng Google" để vào ngay mà không cần chờ mail xác minh.'
                : 'Tip: If this is a Google/Gmail address, sign out and choose "Continue with Google" to skip email verification.'}
            </p>
          </div>

          {verifyMsg && (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-800 dark:text-emerald-300 text-xs flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{verifyMsg}</span>
            </div>
          )}

          {(error || authError) && (
            <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{error || authError}</p>
          )}

          <div className="flex flex-col gap-2">
            <PrimaryButton type="button" onClick={handleCheckVerified} disabled={isBusy} className="w-full">
              <RefreshCw className={`w-4 h-4 ${isBusy ? 'animate-spin' : ''}`} />
              {lang === 'vi' ? 'Tôi đã xác minh — Tiếp tục' : "I've Verified — Continue"}
            </PrimaryButton>
            <SecondaryButton type="button" onClick={handleResendVerification} disabled={isBusy} className="w-full">
              <Mail className="w-4 h-4" />
              {lang === 'vi' ? 'Gửi lại email xác minh' : 'Resend Verification Email'}
            </SecondaryButton>
            <SecondaryButton
              type="button"
              onClick={() => {
                setError('');
                setVerifyMsg('');
                void signOutCloud();
              }}
              className="w-full"
            >
              <LogOut className="w-4 h-4" />
              {lang === 'vi' ? 'Đăng xuất / Đổi email khác' : 'Sign Out / Use Another Email'}
            </SecondaryButton>
          </div>
        </div>
      );
    }

    if (authStatus === 'NEEDS_REGISTRATION' && firebaseUser) {
      if (pendingInvite) {
        const invitedDept = state.departments.find((d) => d.id === pendingInvite.departmentId);
        const expiresAt = inviteExpiryMillis(pendingInvite.expiresAt);
        const expired = invitationExpired(pendingInvite);
        return (
          <>
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mb-3">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">
              {lang === 'vi' ? 'Xác nhận lời mời công ty' : 'Accept Company Invitation'}
            </h2>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              {lang === 'vi'
                ? `Admin ${pendingInvite.invitedByName || 'Sunrise'} đã mời tài khoản ${firebaseUser.email} tham gia hệ thống.`
                : `Admin ${pendingInvite.invitedByName || 'Sunrise'} invited ${firebaseUser.email} to join.`}
            </p>

            <div className="mt-3 p-3 rounded-xl bg-emerald-500/8 border border-emerald-500/25 text-xs space-y-1">
              <p>
                <span className="text-slate-500">{lang === 'vi' ? 'Vai trò cấp sẵn' : 'Assigned Role'}:</span>{' '}
                <strong className="text-emerald-700 dark:text-emerald-300">
                  {ROLE_LABELS[pendingInvite.role]?.[lang] || pendingInvite.role}
                </strong>
              </p>
              <p>
                <span className="text-slate-500">{lang === 'vi' ? 'Phòng ban' : 'Department'}:</span>{' '}
                <strong>{invitedDept?.name || pendingInvite.departmentId}</strong>
              </p>
              {pendingInvite.managerId && <p>{lang === 'vi' ? 'Team Sales đã được Admin phân công sẵn.' : 'Your Sales team has been assigned by your Admin.'}</p>}
              <p>
                <span className="text-slate-500">{lang === 'vi' ? 'Hạn xác nhận' : 'Accept before'}:</span>{' '}
                <strong>{expiresAt === null ? '—' : new Date(expiresAt).toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-GB')}</strong>
              </p>
              <p className="pt-1 text-emerald-700 dark:text-emerald-300">{lang === 'vi' ? 'Email đã xác minh · Xác nhận vai trò để vào workspace.' : 'Email verified · Confirm your role to enter the workspace.'}</p>
            </div>

            <form onSubmit={handleAcceptInvite} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">{lang === 'vi' ? 'Mã lời mời từ Admin *' : 'Admin Invite Code *'}</label>
                <input
                  required
                  maxLength={24}
                  autoComplete="one-time-code"
                  autoCapitalize="characters"
                  value={inviteCodeInput}
                  onChange={(e) => setInviteCodeInput(e.target.value.toUpperCase())}
                  placeholder="SR-XXXXXXXXXX"
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-bold tracking-wider uppercase tabular-nums"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">{lang === 'vi' ? 'Họ và tên *' : 'Full Name *'}</label>
                  <input
                    required
                    maxLength={120}
                    value={regName}
                    onChange={(e) => setRegName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">{lang === 'vi' ? 'Số điện thoại' : 'Phone'}</label>
                  <input
                    maxLength={40}
                    value={regPhone}
                    onChange={(e) => setRegPhone(e.target.value)}
                    placeholder="090..."
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                  />
                </div>
              </div>

              {(error || authError) && (
                <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{error || authError}</p>
              )}

              {expired && <p role="alert" className="text-xs font-medium text-amber-700 dark:text-amber-400">{lang === 'vi' ? 'Lời mời đã hết hạn. Hãy kiểm tra lại hoặc nhờ Admin cấp link mới.' : 'This invitation has expired. Refresh it or ask your Admin for a new link.'}</p>}
              <PrimaryButton type="submit" disabled={isBusy || expired || !inviteCodeInput.trim()} className="w-full">
                {isBusy
                  ? lang === 'vi' ? 'Đang kích hoạt...' : 'Activating...'
                  : lang === 'vi' ? 'Kích hoạt tài khoản ngay' : 'Activate Company Account'}
              </PrimaryButton>
              <SecondaryButton type="button" onClick={refreshProfile} disabled={isBusy} className="w-full">
                <RefreshCw className="w-4 h-4" />
                {lang === 'vi' ? 'Kiểm tra lại lời mời' : 'Refresh Invitation'}
              </SecondaryButton>
              <SecondaryButton type="button" onClick={signOutCloud} className="w-full">
                <LogOut className="w-4 h-4" />
                {lang === 'vi' ? 'Đổi tài khoản khác' : 'Use another account'}
              </SecondaryButton>
            </form>
          </>
        );
      }

      if (!showRequestFallback) {
        return (
          <div className="space-y-4">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                {lang === 'vi' ? 'Cần lời mời từ Admin' : 'Admin Invitation Required'}
              </h2>
              <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                {lang === 'vi'
                  ? `Email ${firebaseUser.email} chưa có lời mời còn hiệu lực trong hệ thống. Vui lòng nhờ Admin tạo lời mời cho đúng email công ty của bạn.`
                  : `No active invitation was found for ${firebaseUser.email}. Please ask your Admin to invite this company email.`}
              </p>
              {inviteNoticeText && <p role="status" className="mt-2 text-xs font-semibold text-amber-700 dark:text-amber-400">{inviteNoticeText}</p>}
              {(error || authError) && <p role="alert" className="mt-2 text-xs text-rose-600 dark:text-rose-400">{error || authError}</p>}
            </div>
            <div className="flex flex-col gap-2">
              <PrimaryButton type="button" onClick={refreshProfile} disabled={isBusy} className="w-full">
                <RefreshCw className={`w-4 h-4 ${isBusy ? 'animate-spin' : ''}`} />
                {lang === 'vi' ? 'Kiểm tra lại lời mời' : 'Check Invitation Again'}
              </PrimaryButton>
              <SecondaryButton type="button" onClick={() => setShowRequestFallback(true)} className="w-full">
                <UserPlus className="w-4 h-4" />
                {lang === 'vi' ? 'Gửi yêu cầu xin Admin cấp quyền' : 'Request Access Anyway'}
              </SecondaryButton>
              <SecondaryButton type="button" onClick={signOutCloud} className="w-full">
                <LogOut className="w-4 h-4" />
                {lang === 'vi' ? 'Đổi tài khoản khác' : 'Use another account'}
              </SecondaryButton>
            </div>
          </div>
        );
      }

      return (
        <>
          <div className="w-10 h-10 rounded-xl bg-blue-600/12 text-blue-600 dark:text-blue-400 flex items-center justify-center mb-3">
            <UserPlus className="w-5 h-5" />
          </div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            {lang === 'vi' ? 'Đăng ký tài khoản nhân sự' : 'Complete Staff Registration'}
          </h2>
          <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
            {lang === 'vi'
              ? `Tài khoản ${firebaseUser.email} chưa có lời mời. Gửi yêu cầu để Admin xét duyệt.`
              : `Account ${firebaseUser.email} has no invite. Submit a request for Admin approval.`}
          </p>

          <form onSubmit={handleRegisterSubmit} className="mt-4 space-y-3 text-xs">
            <div>
              <label className="block font-semibold mb-1">{lang === 'vi' ? 'Họ và tên *' : 'Full Name *'}</label>
              <input
                required
                maxLength={120}
                value={regName}
                onChange={(e) => setRegName(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">{lang === 'vi' ? 'Số điện thoại' : 'Phone'}</label>
                <input
                  maxLength={40}
                  value={regPhone}
                  onChange={(e) => setRegPhone(e.target.value)}
                  placeholder="090..."
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">{lang === 'vi' ? 'Phòng ban' : 'Department'}</label>
                <select
                  value={regDept}
                  onChange={(e) => setRegDept(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                >
                  {state.departments.map((d) => (
                    <option key={d.id} value={d.id}>{d.name}</option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block font-semibold mb-1">
                {lang === 'vi' ? 'Vai trò đề xuất (Admin phê duyệt)' : 'Requested Role (Admin approves)'}
              </label>
              <select
                value={regRole}
                onChange={(e) => setRegRole(e.target.value as RoleId)}
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
              >
                {CORE_5_ROLES.filter((r) => r !== 'super_admin').map((r) => (
                  <option key={r} value={r}>
                    {`C${ROLE_LABELS[r].tier} · ${ROLE_LABELS[r][lang]}`}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">{lang === 'vi' ? 'Ghi chú cho Admin' : 'Note for Admin'}</label>
              <textarea
                rows={2}
                maxLength={500}
                value={regNote}
                onChange={(e) => setRegNote(e.target.value)}
                placeholder={lang === 'vi' ? 'Chi nhánh, vị trí công tác...' : 'Branch, position...'}
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
              />
            </div>

            {(error || authError) && (
              <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{error || authError}</p>
            )}

            <PrimaryButton type="submit" disabled={isBusy} className="w-full">
              {isBusy
                ? lang === 'vi' ? 'Đang gửi đăng ký...' : 'Submitting...'
                : lang === 'vi' ? 'Gửi yêu cầu đăng ký' : 'Submit Registration'}
            </PrimaryButton>
            <SecondaryButton type="button" onClick={signOutCloud} className="w-full">
              <LogOut className="w-4 h-4" />
              {lang === 'vi' ? 'Đổi tài khoản khác' : 'Use another account'}
            </SecondaryButton>
          </form>
        </>
      );
    }

    if (authStatus === 'PENDING') {
      return (
        <div className="space-y-4">
          <div className="w-11 h-11 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center">
            <Clock className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">
              {lang === 'vi' ? 'Đang chờ Admin phê duyệt' : 'Pending Admin Approval'}
            </h2>
            <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {lang === 'vi'
                ? 'Hồ sơ đăng ký của bạn đã được lưu an toàn trên hệ thống. Quản trị viên (Admin) sẽ xác nhận và cấp vai trò phù hợp trong phân hệ 5 cấp.'
                : 'Your registration request is saved securely. An Admin will verify and assign your 5-tier role.'}
            </p>
          </div>
          <div className="p-3.5 rounded-xl bg-slate-100/80 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 text-xs space-y-1">
            <p><span className="text-slate-500">{lang === 'vi' ? 'Nhân sự' : 'Name'}:</span> <strong>{profile?.displayName}</strong></p>
            <p><span className="text-slate-500">Email:</span> <strong>{firebaseUser?.email}</strong></p>
            {privateInfo?.requestedRole && (
              <p>
                <span className="text-slate-500">{lang === 'vi' ? 'Vai trò đề xuất' : 'Requested'}:</span>{' '}
                <strong>{ROLE_LABELS[privateInfo.requestedRole]?.shortLabel || privateInfo.requestedRole}</strong>
              </p>
            )}
          </div>
          <div className="flex flex-col gap-2">
            <PrimaryButton type="button" onClick={refreshProfile} disabled={isBusy} className="w-full">
              <RefreshCw className={`w-4 h-4 ${isBusy ? 'animate-spin' : ''}`} />
              {lang === 'vi' ? 'Kiểm tra trạng thái duyệt' : 'Refresh Approval Status'}
            </PrimaryButton>
            <SecondaryButton type="button" onClick={signOutCloud} className="w-full">
              <LogOut className="w-4 h-4" />
              {lang === 'vi' ? 'Đăng xuất' : 'Sign Out'}
            </SecondaryButton>
          </div>
        </div>
      );
    }

    if (authStatus === 'SUSPENDED') {
      return (
        <div className="space-y-4">
          <div className="w-11 h-11 rounded-xl bg-rose-500/15 text-rose-600 dark:text-rose-400 flex items-center justify-center">
            <Ban className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">
              {lang === 'vi' ? 'Tài khoản đã bị tạm khóa' : 'Account Suspended'}
            </h2>
            <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {lang === 'vi'
                ? 'Quyền truy cập của tài khoản này đang tạm ngừng. Vui lòng liên hệ Quản trị viên hệ thống (Admin).'
                : 'This account is currently suspended. Please contact your System Administrator.'}
            </p>
          </div>
          <SecondaryButton type="button" onClick={signOutCloud} className="w-full">
            <LogOut className="w-4 h-4" />
            {lang === 'vi' ? 'Đăng xuất' : 'Sign Out'}
          </SecondaryButton>
        </div>
      );
    }

    if (mode === 'recovery') {
      return (
        <>
          <div className="w-10 h-10 rounded-xl bg-blue-600/12 text-blue-600 dark:text-blue-400 flex items-center justify-center mb-4">
            <KeyRound className="w-5 h-5" />
          </div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            {lang === 'vi' ? 'Khôi phục mật khẩu' : 'Password Recovery'}
          </h2>
          <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400">
            {lang === 'vi'
              ? 'Nhập email công ty đã đăng ký để nhận liên kết đặt lại mật khẩu từ hệ thống xác thực Firebase.'
              : 'Enter your registered company email to receive a password reset link.'}
          </p>

          {recoverySent ? (
            <div className="mt-5 p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-900 dark:text-emerald-200 text-xs space-y-2.5">
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
                <span className="leading-relaxed">
                  {lang === 'vi'
                    ? `Đã gửi yêu cầu đặt lại mật khẩu cho ${email}. Nếu không thấy email trong 2–3 phút, vui lòng kiểm tra:`
                    : `Password reset requested for ${email}. If no email arrives in 2–3 minutes, check:`}
                </span>
              </div>
              <ul className="list-disc pl-5 space-y-1 text-[11.5px] text-slate-700 dark:text-slate-300 leading-relaxed">
                <li>
                  {lang === 'vi'
                    ? 'Hộp thư Spam / Junk / Quảng cáo (tìm người gửi noreply@named-howl-6km2h.firebaseapp.com).'
                    : 'Spam / Junk folder (search for noreply@named-howl-6km2h.firebaseapp.com).'}
                </li>
                <li>
                  {lang === 'vi'
                    ? 'Nếu trước đây bạn đăng nhập bằng Google, hệ thống sẽ không gửi mail reset mật khẩu — hãy quay lại bấm Đăng nhập bằng Google.'
                    : 'Google-only accounts do not receive password reset emails — return and use Continue with Google.'}
                </li>
                <li>
                  {lang === 'vi'
                    ? 'Nếu bạn mới nhận mã mời từ Admin và chưa tạo mật khẩu, hãy sang tab "Đăng ký email mới" để khởi tạo tài khoản trước.'
                    : 'If you only received an Admin invite and have not registered yet, switch to Register Email first.'}
                </li>
              </ul>
              <SecondaryButton
                type="button"
                size="sm"
                disabled={isBusy}
                onClick={handleRecovery}
                className="w-full"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isBusy ? 'animate-spin' : ''}`} />
                {lang === 'vi' ? 'Gửi lại liên kết khôi phục' : 'Resend Reset Link'}
              </SecondaryButton>
            </div>
          ) : (
            <form onSubmit={handleRecovery} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {lang === 'vi' ? 'Email công ty' : 'Company Email'}
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@company.com"
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl text-sm bg-white/80 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>
              {resetError && (
                <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{resetError}</p>
              )}
              <PrimaryButton type="submit" disabled={isBusy} className="w-full">
                {isBusy
                  ? lang === 'vi' ? 'Đang gửi...' : 'Sending...'
                  : lang === 'vi' ? 'Gửi liên kết khôi phục' : 'Send Reset Link'}
              </PrimaryButton>
            </form>
          )}

          <div className="mt-4">
            <SecondaryButton
              type="button"
              className="w-full"
              onClick={() => {
                setResetError('');
                setRecoverySent(false);
                setMode('login');
              }}
            >
              {lang === 'vi' ? 'Quay lại đăng nhập' : 'Back to Sign In'}
            </SecondaryButton>
          </div>
        </>
      );
    }

    return (
      <>
        <h2 className="text-2xl font-bold text-slate-900 dark:text-white">
          {lang === 'vi' ? 'Đăng nhập & Đăng ký' : 'Sign In & Register'}
        </h2>
        <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400">
          {lang === 'vi'
            ? state.company.companyName
            : state.company.legalName || state.company.companyName}{' '}
          ·{' '}
          {lang === 'vi'
            ? 'Xác thực Google / Email công ty & phân quyền 5 cấp'
            : 'Google / Company Email Auth with 5-tier RBAC'}
        </p>

        {/* Primary Cloud Auth (Firebase Google Sign-In) */}
        <div className="mt-5 space-y-2.5">
          {urlInviteCode && (
            <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-800 dark:text-emerald-300 flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                {lang === 'vi'
                  ? `Đã nhận mã mời ${urlInviteCode}. Dùng đúng email được mời: đăng nhập Google, đăng nhập Email nếu đã có tài khoản, hoặc chọn Đăng ký email mới.`
                  : `Invitation ${urlInviteCode} received. Use the invited email: continue with Google, sign in to an existing email account, or choose Register Email.`}
              </span>
            </div>
          )}
          <PrimaryButton
            type="button"
            disabled={isBusy}
            onClick={() => {
              setError('');
              void signInWithGoogle();
            }}
            className="w-full"
          >
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="currentColor"
                d="M21.35 11.1h-9.18v2.92h5.27c-.23 1.24-.92 2.29-1.97 2.99v2.48h3.18c1.86-1.71 2.93-4.24 2.93-7.24 0-.39-.04-.77-.11-1.15z"
              />
              <path
                fill="currentColor"
                d="M12.17 21c2.65 0 4.88-.88 6.51-2.38l-3.18-2.48c-.88.59-2.01.94-3.33.94-2.56 0-4.73-1.73-5.51-4.05H3.38v2.55A9.83 9.83 0 0 0 12.17 21z"
              />
              <path
                fill="currentColor"
                d="M6.66 13.03a5.88 5.88 0 0 1 0-3.77V6.71H3.38a9.83 9.83 0 0 0 0 8.87l3.28-2.55z"
              />
              <path
                fill="currentColor"
                d="M12.17 6.92c1.44 0 2.74.5 3.76 1.47l2.82-2.82C17.05 3.98 14.82 3 12.17 3A9.83 9.83 0 0 0 3.38 6.71l3.28 2.55c.78-2.32 2.95-4.05 5.51-4.05z"
              />
            </svg>
            {isBusy
              ? lang === 'vi' ? 'Đang mở Google...' : 'Opening Google...'
              : lang === 'vi' ? 'Đăng nhập / Đăng ký bằng Google' : 'Continue with Google'}
          </PrimaryButton>
          {(authError || error) && (
            <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs font-medium text-rose-700 dark:text-rose-300 leading-relaxed break-words">
              {authError || error}
            </div>
          )}
        </div>

        <div className="my-5 flex items-center gap-3 text-[11px] text-slate-400">
          <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
          <span>{lang === 'vi' ? 'hoặc email công ty & mật khẩu' : 'or company email & password'}</span>
          <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
        </div>

        {/* Segmented toggle for Firebase Email/Password */}
        <div className="grid grid-cols-2 p-1 rounded-xl bg-slate-100/90 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 mb-4 text-xs font-semibold">
          <button
            type="button"
            onClick={() => {
              setEmailTab('signin');
              setError('');
            }}
            className={`py-2 rounded-lg transition cursor-pointer ${
              emailTab === 'signin'
                ? 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-sm'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            {lang === 'vi' ? 'Đăng nhập' : 'Sign In'}
          </button>
          <button
            type="button"
            onClick={() => {
              setEmailTab('signup');
              setError('');
            }}
            className={`py-2 rounded-lg transition cursor-pointer ${
              emailTab === 'signup'
                ? 'bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 shadow-sm'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            {lang === 'vi' ? 'Đăng ký email mới' : 'Register Email'}
          </button>
        </div>

        {emailTab === 'signin' ? (
          <form onSubmit={handleEmailSignIn} className="space-y-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {lang === 'vi' ? 'Email công ty' : 'Company Email'}
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@company.com"
                  className="w-full pl-10 pr-4 py-2 rounded-xl text-sm bg-white/80 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {lang === 'vi' ? 'Mật khẩu' : 'Password'}
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setResetError('');
                    setRecoverySent(false);
                    setMode('recovery');
                  }}
                  className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  {lang === 'vi' ? 'Quên mật khẩu?' : 'Forgot password?'}
                </button>
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pl-10 pr-4 py-2 rounded-xl text-sm bg-white/80 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>

            {(error || authError) && (
              <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{error || authError}</p>
            )}

            <SecondaryButton type="submit" disabled={isBusy} className="w-full">
              {isBusy
                ? lang === 'vi' ? 'Đang đăng nhập...' : 'Signing in...'
                : lang === 'vi' ? 'Đăng nhập bằng Email' : 'Sign In with Email'}
              <ArrowRight className="w-4 h-4" />
            </SecondaryButton>
          </form>
        ) : (
          <form onSubmit={handleEmailSignUp} className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {lang === 'vi' ? 'Họ và tên *' : 'Full Name *'}
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={regDisplayName}
                  onChange={(e) => setRegDisplayName(e.target.value)}
                  placeholder={lang === 'vi' ? 'Nguyễn Văn A' : 'Full name'}
                  className="w-full pl-10 pr-4 py-2 rounded-xl text-sm bg-white/80 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {lang === 'vi' ? 'Email công ty *' : 'Company Email *'}
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@company.com"
                  className="w-full pl-10 pr-4 py-2 rounded-xl text-sm bg-white/80 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {lang === 'vi' ? 'Mật khẩu *' : 'Password *'}
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    required
                    minLength={6}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={lang === 'vi' ? '≥ 6 ký tự' : '≥ 6 chars'}
                    className="w-full pl-9 pr-3 py-2 rounded-xl text-sm bg-white/80 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {lang === 'vi' ? 'Xác nhận *' : 'Confirm *'}
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    required
                    minLength={6}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder={lang === 'vi' ? 'Nhập lại' : 'Repeat'}
                    className="w-full pl-9 pr-3 py-2 rounded-xl text-sm bg-white/80 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>
            </div>

            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              {lang === 'vi'
                ? 'Sau khi tạo tài khoản, hệ thống sẽ gửi liên kết xác minh tới email công ty (cPanel / Microsoft 365 / Gmail) rồi tự khớp mã lời mời từ Admin.'
                : 'After creating your account, a verification link is sent to your company inbox, then matched against your Admin invite.'}
            </p>

            {(error || authError) && (
              <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{error || authError}</p>
            )}

            <SecondaryButton type="submit" disabled={isBusy} className="w-full">
              {isBusy
                ? lang === 'vi' ? 'Đang tạo tài khoản...' : 'Creating account...'
                : lang === 'vi' ? 'Tạo tài khoản & Gửi xác minh' : 'Create Account & Verify Email'}
              <MailCheck className="w-4 h-4" />
            </SecondaryButton>
          </form>
        )}
      </>
    );
  };

  return (
    <div className="min-h-screen sunrise-ambient-canvas grid lg:grid-cols-12 relative">
      <SeasonalEffects />
      {/* Left Hero Visual Column (Dynamic by Vietnamese 4-Season Theme) */}
      <div className="hidden lg:flex lg:col-span-7 relative overflow-hidden bg-slate-950">
        <img
          src={heroMedia.src}
          alt={heroMedia.alt}
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-85 transition-opacity duration-300"
        />
        <div className={`absolute inset-0 bg-gradient-to-t ${heroMedia.scrimClass}`} />
        <div className="relative z-10 flex flex-col justify-between p-12 text-white w-full">
          <div className="flex items-center justify-between gap-4">
            <SunriseLogo variant="full" size="md" />
            {resolvedSeason !== 'default' && (
              <span className="text-xs font-medium text-white/85">
                {dict.seasons[resolvedSeason].label} · {dict.seasons[resolvedSeason].subtitle}
              </span>
            )}
          </div>

          <div className="max-w-xl">
            <p className={`text-sm font-medium ${heroMedia.accentTextClass}`}>
              {heroMedia.kicker[lang]}
            </p>
            <h1 className="mt-3 text-4xl font-bold leading-tight tracking-tight">
              {lang === 'vi'
                ? 'Hợp nhất CRM, Pricing, Báo giá đa tiền tệ, Vận tải và Tài chính trên một hệ thống duy nhất.'
                : 'Unify CRM, Carrier Tariffs, Multi-Currency Quotations, Shipments, and Financial Control.'}
            </h1>
            <div className="mt-8 grid grid-cols-3 gap-6 pt-6 border-t border-white/15">
              <div>
                <p className="text-2xl font-bold tabular-nums">12</p>
                <p className="text-xs text-slate-300 mt-1">{lang === 'vi' ? 'Chức năng tích hợp' : 'Integrated Modules'}</p>
              </div>
              <div>
                <p className="text-2xl font-bold tabular-nums">5 {lang === 'vi' ? 'cấp' : 'tiers'}</p>
                <p className="text-xs text-slate-300 mt-1">{lang === 'vi' ? 'Phân quyền Cloud RBAC' : 'Cloud RBAC Security'}</p>
              </div>
              <div>
                <p className="text-2xl font-bold tabular-nums">USD/VND</p>
                <p className="text-xs text-slate-300 mt-1">{lang === 'vi' ? 'Quy đổi tiền tệ tự động' : 'Live Currency Conversion'}</p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Right Authentication Form Column */}
      <div className="lg:col-span-5 flex flex-col justify-center p-4 sm:p-8 lg:p-10 xl:p-12 pb-safe pt-safe relative z-10">
        <div className="w-full max-w-md mx-auto">
          <div className="flex items-center justify-between gap-2 mb-4 sm:mb-5">
            <SunriseLogo variant="full" size="sm" className="lg:hidden" />
            <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
              <SeasonSwitcher />
              <button
                type="button"
                onClick={() => setLang(lang === 'vi' ? 'en' : 'vi')}
                className="min-h-[36px] px-2.5 py-1.5 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800 hover:text-blue-600 cursor-pointer touch-manipulation"
              >
                {lang === 'vi' ? 'English' : 'Tiếng Việt'}
              </button>
            </div>
          </div>

          {/* Mobile & Tablet Portrait Hero Strip */}
          <div className="lg:hidden relative h-28 sm:h-36 rounded-2xl overflow-hidden mb-4 border border-slate-200/80 dark:border-slate-800 shadow-sm">
            <img
              src={heroMedia.src}
              alt={heroMedia.alt}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
            <div className={`absolute inset-0 bg-gradient-to-t ${heroMedia.scrimClass}`} />
            <div className="absolute inset-x-3.5 bottom-2.5 text-white">
              <p className={`text-[11px] font-semibold ${heroMedia.accentTextClass}`}>
                {resolvedSeason === 'default'
                  ? heroMedia.kicker[lang]
                  : `${dict.seasons[resolvedSeason].label} · ${dict.seasons[resolvedSeason].subtitle}`}
              </p>
            </div>
          </div>

          {resolvedSeason !== 'default' && (
            <div className="mb-3">
              <SeasonalSidebarBadge />
            </div>
          )}

          <div className="relative overflow-hidden glass-panel-solid rounded-2xl p-5 sm:p-7 shadow-xl">
            <SeasonalHeaderTrim />
            {renderRightCardContent()}
          </div>
        </div>
      </div>
    </div>
  );
};
