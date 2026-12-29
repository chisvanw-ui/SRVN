import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  CloudRain,
  Contrast,
  Flower2,
  Globe,
  Lock,
  LogOut,
  Mail,
  Monitor,
  Moon,
  Save,
  Shield,
  Sparkles,
  Sun,
  Trees,
} from 'lucide-react';
import { useOs } from '../store/OsContext';
import { useFirebaseAuth } from '../store/FirebaseAuthContext';
import { getDict } from '../domain/i18n';
import { ROLE_LABELS, ROLE_PERMISSIONS } from '../domain/rbac';
import type { SeasonMode } from '../domain/types';
import {
  loadPersonalEmailPrefs,
  savePersonalEmailPrefs,
  type PersonalEmailPrefs,
  type PreferredMailClient,
} from '../domain/emailPrefs';
import {
  DangerButton,
  GlassCard,
  PrimaryButton,
  SecondaryButton,
  SectionHeader,
  StatusText,
  UserAvatar,
} from '../components/ui/GlassPrimitives';

export const ProfileModule: React.FC = () => {
  const {
    state,
    currentUser,
    lang,
    setLang,
    theme,
    setTheme,
    season,
    resolvedSeason,
    setSeason,
    highContrast,
    setHighContrast,
    reducedMotion,
    setReducedMotion,
    revokeSession,
    signOut,
    pushToast,
  } = useOs();
  const { firebaseUser, signOutCloud } = useFirebaseAuth();
  const dict = getDict(lang);

  const dept = state.departments.find((d) => d.id === currentUser.departmentId);
  const [emailPrefs, setEmailPrefs] = useState<PersonalEmailPrefs>(() =>
    loadPersonalEmailPrefs(currentUser.id, currentUser)
  );

  useEffect(() => {
    setEmailPrefs(loadPersonalEmailPrefs(currentUser.id, currentUser));
  }, [currentUser]);

  const handleSaveEmailPrefs = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned: PersonalEmailPrefs = {
      senderName: emailPrefs.senderName.trim() || currentUser.name,
      senderEmail: emailPrefs.senderEmail.trim() || currentUser.email,
      ccDefault: emailPrefs.ccDefault.trim(),
      preferredClient: emailPrefs.preferredClient,
      signature: emailPrefs.signature,
    };
    setEmailPrefs(cleaned);
    savePersonalEmailPrefs(currentUser.id, cleaned);
    pushToast({
      title: lang === 'vi' ? 'Đã lưu cài đặt email cá nhân' : 'Personal email preferences saved',
      tone: 'success',
    });
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title={lang === 'vi' ? 'Tài Khoản & Giao Diện Cá Nhân' : 'Profile & Preferences'}
        subtitle={
          lang === 'vi'
            ? 'Cập nhật thông tin cá nhân, chọn giao diện sáng/tối, chủ đề 4 mùa và kiểm tra các thiết bị đang đăng nhập.'
            : 'Manage your profile, light/dark appearance, seasonal themes, accessibility, and active sessions.'
        }
        actions={
          <DangerButton
            size="sm"
            onClick={() => {
              if (firebaseUser) void signOutCloud();
              signOut();
            }}
          >
            <LogOut className="w-4 h-4" />
            {lang === 'vi' ? 'Đăng xuất / Khóa phiên' : 'Sign Out / Lock'}
          </DangerButton>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <GlassCard className="lg:col-span-5 space-y-5" padding="lg">
          <div className="flex items-center gap-4">
            <UserAvatar name={currentUser.name} avatarUrl={currentUser.avatarUrl} size="lg" />
            <div className="min-w-0">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white truncate">{currentUser.name}</h2>
              <p className="text-xs text-slate-500 truncate">{currentUser.title} · {dept?.name}</p>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10.5px] font-bold ${ROLE_LABELS[currentUser.role].badgeColor}`}>
                  {lang === 'vi' ? `Cấp ${ROLE_LABELS[currentUser.role].tier}` : `Tier ${ROLE_LABELS[currentUser.role].tier}`} · {ROLE_LABELS[currentUser.role].shortLabel}
                </span>
                <span className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  {ROLE_LABELS[currentUser.role][lang]}
                </span>
              </div>
            </div>
          </div>

          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            {lang === 'vi' ? ROLE_LABELS[currentUser.role].descVi : ROLE_LABELS[currentUser.role].descEn}
          </p>

          <div className="grid grid-cols-2 gap-3 text-xs pt-4 border-t border-slate-200/80 dark:border-slate-800">
            <div>
              <p className="text-slate-500">Email</p>
              <p className="font-mono mt-0.5 text-slate-900 dark:text-white break-all">{currentUser.email}</p>
            </div>
            <div>
              <p className="text-slate-500">{lang === 'vi' ? 'Điện thoại' : 'Phone'}</p>
              <p className="font-mono mt-0.5 text-slate-900 dark:text-white">{currentUser.phone}</p>
            </div>
            <div>
              <p className="text-slate-500">{lang === 'vi' ? 'Tỷ lệ hoa hồng' : 'Commission Rate'}</p>
              <p className="font-mono mt-0.5 font-bold text-slate-900 dark:text-white">
                {(currentUser.commissionRate * 100).toFixed(1)}% GP
              </p>
            </div>
            <div>
              <p className="text-slate-500">MFA</p>
              <StatusText label={currentUser.mfaEnabled ? 'ACTIVE (TOTP)' : 'NOT CONFIGURED'} tone={currentUser.mfaEnabled ? 'success' : 'warning'} />
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200/80 dark:border-slate-800 space-y-3 text-xs">
            <div>
              <p className="font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5 mb-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {lang === 'vi' ? 'Quyền được phép' : 'Allowed Capabilities'}
              </p>
              <ul className="space-y-1 text-[11.5px] text-slate-600 dark:text-slate-300">
                {(lang === 'vi'
                  ? ROLE_LABELS[currentUser.role].canDoVi
                  : ROLE_LABELS[currentUser.role].canDoEn
                ).map((item) => (
                  <li key={item} className="flex items-start gap-1.5">
                    <span className="mt-1.5 w-1 h-1 rounded-full bg-emerald-500 shrink-0" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <p className="font-bold text-slate-600 dark:text-slate-400 flex items-center gap-1.5 mb-1.5">
                <Lock className="w-3.5 h-3.5" />
                {lang === 'vi' ? 'Giới hạn bảo mật' : 'Security Restrictions'}
              </p>
              <ul className="space-y-1 text-[11.5px] text-slate-500 dark:text-slate-400">
                {(lang === 'vi'
                  ? ROLE_LABELS[currentUser.role].restrictedVi
                  : ROLE_LABELS[currentUser.role].restrictedEn
                ).map((item) => (
                  <li key={item} className="flex items-start gap-1.5">
                    <span className="mt-1.5 w-1 h-1 rounded-full bg-slate-400 shrink-0" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80">
              <p className="text-[11px] font-bold text-slate-500 flex items-center gap-1.5 mb-1">
                <Shield className="w-3 h-3 text-blue-600" />
                {lang === 'vi' ? 'Mã quyền kỹ thuật' : 'Technical Permissions'} ({ROLE_PERMISSIONS[currentUser.role].length})
              </p>
              <p className="text-[10.5px] font-mono text-slate-400 leading-relaxed">
                {ROLE_PERMISSIONS[currentUser.role].join(' · ')}
              </p>
            </div>
          </div>
        </GlassCard>

        <div className="lg:col-span-7 space-y-5">
          {/* Accessibility & Display Preferences */}
          <GlassCard padding="lg" className="space-y-4 text-xs">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {lang === 'vi' ? 'Giao diện, Ngôn ngữ & Trợ năng (Accessibility)' : 'Appearance, Localization & Accessibility'}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <SecondaryButton onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} className="justify-between">
                <span className="flex items-center gap-2">
                  {theme === 'dark' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
                  {lang === 'vi' ? 'Chế độ hiển thị' : 'Color Theme'}
                </span>
                <span className="font-mono font-bold">{theme.toUpperCase()}</span>
              </SecondaryButton>
              <SecondaryButton onClick={() => setLang(lang === 'vi' ? 'en' : 'vi')} className="justify-between">
                <span className="flex items-center gap-2">
                  <Globe className="w-4 h-4" />
                  {lang === 'vi' ? 'Ngôn ngữ' : 'Language'}
                </span>
                <span className="font-mono font-bold">{lang === 'vi' ? 'Tiếng Việt' : 'English'}</span>
              </SecondaryButton>
              <SecondaryButton onClick={() => setHighContrast(!highContrast)} className="justify-between">
                <span className="flex items-center gap-2">
                  <Contrast className="w-4 h-4" />
                  {lang === 'vi' ? 'Tương phản cao' : 'High Contrast Mode'}
                </span>
                <span className="font-mono font-bold">{highContrast ? 'ON' : 'OFF'}</span>
              </SecondaryButton>
              <SecondaryButton onClick={() => setReducedMotion(!reducedMotion)} className="justify-between">
                <span>{lang === 'vi' ? 'Giảm chuyển động' : 'Reduced Motion'}</span>
                <span className="font-mono font-bold">{reducedMotion ? 'ON' : 'OFF'}</span>
              </SecondaryButton>
            </div>

            <div className="pt-3 border-t border-slate-200/70 dark:border-slate-800 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-700 dark:text-slate-300">{dict.seasonTheme}</span>
                <span className="text-[11px] text-slate-500">
                  {dict.seasons[resolvedSeason].subtitle}
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2">
                {(
                  [
                    { id: 'default', icon: Monitor },
                    { id: 'auto', icon: Sparkles },
                    { id: 'spring', icon: Flower2 },
                    { id: 'summer', icon: Sun },
                    { id: 'autumn', icon: CloudRain },
                    { id: 'winter', icon: Trees },
                  ] as { id: SeasonMode; icon: React.ComponentType<{ className?: string }> }[]
                ).map(({ id, icon: Icon }) => {
                  const selected = season === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setSeason(id)}
                      className={`min-h-[44px] sm:min-h-[38px] flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl border text-xs font-semibold transition cursor-pointer touch-manipulation ${
                        selected
                          ? 'border-blue-500 bg-blue-600/12 text-blue-700 dark:text-blue-300'
                          : 'border-slate-200/80 dark:border-slate-700/80 text-slate-700 dark:text-slate-300 hover:bg-slate-100/70 dark:hover:bg-slate-800/70'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{dict.seasons[id].label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </GlassCard>

          {/* Personal Email Setup */}
          <GlassCard padding="lg" className="space-y-4 text-xs">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Mail className="w-4 h-4 text-blue-600" />
                  {lang === 'vi' ? 'Cài đặt Email cá nhân' : 'Personal Email Setup'}
                </h3>
                <p className="mt-1 text-[11.5px] text-slate-500 dark:text-slate-400">
                  {lang === 'vi'
                    ? 'Không cần mật khẩu hay API key — chọn ứng dụng mail mặc định và chữ ký riêng khi soạn thư hoặc gửi báo giá.'
                    : 'No password or API key required — choose your default mail app and signature for emails and quotes.'}
                </p>
              </div>
            </div>

            <form onSubmit={handleSaveEmailPrefs} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    {lang === 'vi' ? 'Tên hiển thị khi gửi mail' : 'Sender display name'}
                  </label>
                  <input
                    value={emailPrefs.senderName}
                    onChange={(e) => setEmailPrefs({ ...emailPrefs, senderName: e.target.value })}
                    placeholder={currentUser.name}
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    {lang === 'vi' ? 'Email công việc (Reply-To)' : 'Work email (Reply-To)'}
                  </label>
                  <input
                    type="email"
                    value={emailPrefs.senderEmail}
                    onChange={(e) => setEmailPrefs({ ...emailPrefs, senderEmail: e.target.value })}
                    placeholder={currentUser.email}
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    {lang === 'vi' ? 'CC mặc định (tùy chọn)' : 'Default CC (optional)'}
                  </label>
                  <input
                    value={emailPrefs.ccDefault}
                    onChange={(e) => setEmailPrefs({ ...emailPrefs, ccDefault: e.target.value })}
                    placeholder="pricing@company.com"
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    {lang === 'vi' ? 'Ứng dụng mail mặc định' : 'Preferred mail app'}
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'GMAIL', label: 'Gmail Web' },
                        { id: 'OUTLOOK', label: 'Outlook Web' },
                        { id: 'MAILTO', label: 'Mail app' },
                      ] as { id: PreferredMailClient; label: string }[]
                    ).map((opt) => {
                      const active = emailPrefs.preferredClient === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setEmailPrefs({ ...emailPrefs, preferredClient: opt.id })}
                          className={`min-h-[36px] px-2 py-1.5 rounded-xl border text-[11px] font-semibold transition cursor-pointer ${
                            active
                              ? 'border-blue-600 bg-blue-600 text-white'
                              : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100/70 dark:hover:bg-slate-800/70'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'vi' ? 'Chữ ký tự động chèn vào email & báo giá' : 'Auto-inserted email signature'}
                </label>
                <textarea
                  rows={3}
                  value={emailPrefs.signature}
                  onChange={(e) => setEmailPrefs({ ...emailPrefs, signature: e.target.value })}
                  placeholder={lang === 'vi' ? 'Tên · Chức vụ · Số điện thoại' : 'Name · Title · Phone'}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none leading-relaxed"
                />
              </div>

              <div className="flex justify-end">
                <PrimaryButton type="submit" size="sm">
                  <Save className="w-3.5 h-3.5" />
                  {lang === 'vi' ? 'Lưu cài đặt email' : 'Save Email Settings'}
                </PrimaryButton>
              </div>
            </form>
          </GlassCard>

          {/* Active Sessions */}
          <GlassCard padding="lg" className="space-y-4 text-xs">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Monitor className="w-4 h-4 text-blue-600" />
              {lang === 'vi' ? 'Phiên đăng nhập đang hoạt động' : 'Active Device Sessions'}
            </h3>
            <div className="divide-y divide-slate-200/70 dark:divide-slate-800">
              {state.sessions.map((s) => (
                <div key={s.id} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold text-slate-900 dark:text-white">{s.device}</p>
                    <p className="text-[11px] font-mono text-slate-500">
                      {s.ip} · {s.location} · {s.startedAt.slice(0, 16).replace('T', ' ')}
                    </p>
                  </div>
                  {s.current ? (
                    <StatusText label={lang === 'vi' ? 'Phiên hiện tại' : 'Current Session'} tone="success" />
                  ) : (
                    <DangerButton size="sm" onClick={() => revokeSession(s.id)}>
                      {lang === 'vi' ? 'Thu hồi' : 'Revoke'}
                    </DangerButton>
                  )}
                </div>
              ))}
            </div>
          </GlassCard>
        </div>
      </div>
    </div>
  );
};
