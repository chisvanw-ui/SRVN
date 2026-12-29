import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Globe,
  Laptop,
  Monitor,
  Package,
  ShieldCheck,
  Smartphone,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  APP_DISPLAY_NAME,
  SHARED_APP_URL,
  buildMacOsLauncherCommand,
  buildMacWeblocShortcut,
  buildStaffRolloutGuide,
  buildWindowsInstallerBat,
  buildWindowsUrlShortcut,
  getDefaultInstallerPreset,
  getDefaultInstallerUrl,
  sanitizeAppUrl,
  triggerTextDownload,
} from '../../domain/installerGenerator';
import { useOs } from '../../store/OsContext';
import { useFirebaseAuth } from '../../store/FirebaseAuthContext';
import { fetchSourceDownload, SourceDownloadError, triggerSourceDownload, type SourceDownloadFile } from '../../lib/sourceDownloads';
import { useOnlineStatus, usePWAInstall } from '../../hooks/usePWA';
import { ModalDialog, PrimaryButton, SecondaryButton } from '../ui/GlassPrimitives';

interface AppInstallerModalProps {
  open: boolean;
  onClose: () => void;
}

export const AppInstallerModal: React.FC<AppInstallerModalProps> = ({ open, onClose }) => {
  const { lang, pushToast, currentUser, state, cloudAuthActive } = useOs();
  const { firebaseUser, profile, authStatus, isCloudAdmin } = useFirebaseAuth();
  const isOnline = useOnlineStatus();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  const [urlPreset, setUrlPreset] = useState<'shared' | 'current' | 'custom'>(() => getDefaultInstallerPreset());
  const [customUrl, setCustomUrl] = useState<string>(() => getDefaultInstallerUrl());
  const [copiedKey, setCopiedKey] = useState<'url' | 'guide' | 'prompt' | null>(null);
  const [downloadedId, setDownloadedId] = useState<string | null>(null);
  const [sourceDownloading, setSourceDownloading] = useState<SourceDownloadFile | null>(null);
  const sourceController = useRef<AbortController | null>(null);
  const canDownloadCloudSource = Boolean(firebaseUser && profile?.uid === firebaseUser.uid && authStatus === 'ACTIVE'
    && profile.status === 'ACTIVE' && profile.role === 'super_admin' && isCloudAdmin);
  const canDownloadQaSource = Boolean(import.meta.env.DEV && !firebaseUser && !cloudAuthActive
    && currentUser?.status === 'ACTIVE' && currentUser.role === 'super_admin' && state.sessionToken);
  const canDownloadSource = canDownloadCloudSource || canDownloadQaSource;

  useEffect(() => {
    if (!open || !canDownloadSource) setSourceDownloading(null);
    return () => { sourceController.current?.abort(); sourceController.current = null; };
  }, [open, firebaseUser, canDownloadSource, state.sessionToken]);

  const handleSourceDownload = async (filename: SourceDownloadFile) => {
    if (!canDownloadSource) return;
    sourceController.current?.abort();
    const controller = new AbortController();
    sourceController.current = controller;
    setSourceDownloading(filename);
    try {
      const blob = await fetchSourceDownload(filename, {
        expectedUser: firebaseUser || undefined,
        qaToken: canDownloadQaSource ? state.sessionToken || undefined : undefined,
        signal: controller.signal,
      });
      controller.signal.throwIfAborted();
      triggerSourceDownload(filename, blob);
      pushToast({ title: lang === 'vi' ? 'Đã bắt đầu tải tệp mã nguồn' : 'Source file download started', tone: 'success' });
    } catch (error) {
      if (controller.signal.aborted) return;
      const code = error instanceof SourceDownloadError ? error.code : '';
      pushToast({
        title: lang === 'vi' ? 'Không thể tải tệp mã nguồn' : 'Source download failed',
        description: code === 'ADMIN_REQUIRED'
          ? lang === 'vi' ? 'Chỉ tài khoản Admin đang hoạt động và đã xác minh được tải mã nguồn.' : 'An active, verified Admin account is required.'
          : code === 'AUTH_REQUIRED' || code === 'AUTH_SESSION_CHANGED'
            ? lang === 'vi' ? 'Phiên đăng nhập đã thay đổi. Vui lòng đăng nhập lại rồi thử lại.' : 'Your session changed. Sign in again and retry.'
            : code === 'SOURCE_NOT_FOUND'
              ? lang === 'vi' ? 'Bản triển khai này chưa có gói bàn giao được yêu cầu.' : 'This deployment does not contain the requested handoff file.'
              : code === 'SOURCE_DOWNLOAD_TIMEOUT'
                ? lang === 'vi' ? 'Quá thời gian tải tệp. Vui lòng kiểm tra kết nối rồi thử lại.' : 'The download timed out. Check your connection and retry.'
                : lang === 'vi' ? 'Không nhận được tệp hợp lệ. Vui lòng kiểm tra kết nối rồi thử lại.' : 'A valid file was not received. Check your connection and retry.',
        tone: 'warning',
      });
    } finally {
      if (sourceController.current === controller) { sourceController.current = null; setSourceDownloading(null); }
    }
  };

  const chatgptStarterPrompt = useMemo(
    () =>
      [
        'Đây là mã nguồn dự án Sunrise Business OS (React 19, Vite, TypeScript, Tailwind CSS v4, Express server.ts, Firebase Firestore + Auth, Gemini @google/genai).',
        'Hãy đọc file CHATGPT_HANDOFF.md, package.json, firestore.rules, src/domain/types.ts và src/domain/rbac.ts trước để nắm toàn bộ kiến trúc và quy ước.',
        'Lưu ý:',
        '- Giữ nguyên logic RBAC 4 cấp (Admin -> Giám đốc -> Sale Manager -> Sale Executive) và cơ chế đồng bộ Firestore.',
        '- Không hardcode API key/secrets trong mã nguồn.',
        '- Giữ nguyên chức năng bật/tắt Trucking trong menu Báo giá và Wizard 4 bước.',
        '- Luôn phản hồi bằng tiếng Việt ngắn gọn, sửa đúng phạm vi được yêu cầu.',
        '',
        'Yêu cầu tiếp theo của tôi là: [MÔ TẢ TÍNH NĂNG HOẶC LỖI BẠN MUỐN LÀM TIẾP]',
      ].join('\n'),
    []
  );

  const currentOrigin = typeof window !== 'undefined' ? sanitizeAppUrl(window.location.origin) : SHARED_APP_URL;

  const targetUrl = useMemo(() => {
    if (urlPreset === 'shared') return SHARED_APP_URL;
    if (urlPreset === 'current') return currentOrigin;
    return sanitizeAppUrl(customUrl || SHARED_APP_URL);
  }, [currentOrigin, customUrl, urlPreset]);

  const isHttps = targetUrl.startsWith('https://');
  const hasSwSupport = typeof navigator !== 'undefined' && 'serviceWorker' in navigator;

  const handleCopy = async (key: 'url' | 'guide' | 'prompt', text: string, successLabel: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      pushToast({ title: successLabel, tone: 'success' });
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      pushToast({
        title: lang === 'vi' ? 'Không thể sao chép tự động' : 'Clipboard unavailable',
        description: lang === 'vi' ? 'Vui lòng bôi đen và nhấn Ctrl+C.' : 'Please select and press Ctrl+C.',
        tone: 'warning',
      });
    }
  };

  const handleDownload = (
    id: string,
    filename: string,
    content: string,
    toastTitle: string,
    mimeType = 'application/octet-stream'
  ) => {
    triggerTextDownload(filename, content, mimeType);
    setDownloadedId(id);
    pushToast({ title: toastTitle, tone: 'success' });
    window.setTimeout(() => setDownloadedId((prev) => (prev === id ? null : prev)), 2200);
  };

  const handleNativeInstall = async () => {
    const ok = await install();
    if (ok) {
      pushToast({
        title: lang === 'vi' ? 'Đã cài đặt Sunrise Business OS thành công!' : 'Sunrise Business OS installed!',
        tone: 'success',
      });
    }
  };

  const rolloutText = useMemo(() => buildStaffRolloutGuide(targetUrl), [targetUrl]);

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      maxWidthClass="max-w-4xl"
      title={lang === 'vi' ? 'Bộ cài Phần mềm — Sunrise Business OS' : 'Software Installer — Sunrise Business OS'}
      subtitle={
        lang === 'vi'
          ? 'Tạo file cài đặt Desktop (Windows / macOS) và hướng dẫn cài đặt chuẩn cho toàn bộ 15 nhân sự.'
          : 'Download Windows/macOS desktop launchers and share the official install guide for your 15-person team.'
      }
    >
      <div className="space-y-4">
        {/* Readiness & 1-click install bar */}
        <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-900/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-100">
              <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {isInstalled
                  ? lang === 'vi'
                    ? 'Máy này đang chạy bản ứng dụng'
                    : 'Running as installed app'
                  : lang === 'vi'
                  ? 'Sẵn sàng cài đặt (PWA Chuẩn)'
                  : 'Ready to install (PWA)'}
              </span>
              <span className="text-slate-300 dark:text-slate-700">•</span>
              <span className={isHttps ? 'text-blue-700 dark:text-blue-400' : 'text-amber-600'}>
                {isHttps ? 'HTTPS Bảo mật' : 'HTTP'}
              </span>
              <span className="text-slate-300 dark:text-slate-700">•</span>
              <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
                {isOnline ? <Wifi className="w-3.5 h-3.5 text-emerald-500" /> : <WifiOff className="w-3.5 h-3.5 text-amber-500" />}
                {hasSwSupport
                  ? lang === 'vi'
                    ? 'Hỗ trợ bộ nhớ đệm'
                    : 'Offline cache ready'
                  : lang === 'vi'
                  ? 'Chế độ trình duyệt'
                  : 'Browser mode'}
              </span>
            </div>
            <p className="text-[11.5px] text-slate-500 dark:text-slate-400">
              {lang === 'vi'
                ? 'Cài như phần mềm độc lập (không thanh địa chỉ, có biểu tượng riêng trên Desktop / Taskbar / Màn hình chính).'
                : 'Runs in its own standalone window with Desktop / Taskbar / Home Screen icon.'}
            </p>
          </div>

          {!isInstalled && isInstallable && (
            <PrimaryButton onClick={handleNativeInstall} className="shrink-0 gap-2">
              <Download className="w-4 h-4" />
              {lang === 'vi' ? 'Cài đặt ngay' : 'Install Now'}
            </PrimaryButton>
          )}
        </div>

        {/* Target URL config */}
        <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#13171D] p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              {lang === 'vi' ? 'Địa chỉ phần mềm gắn vào bộ cài' : 'Target App URL embedded in installer'}
            </label>
            <div className="flex items-center gap-1 text-[11px]">
              {(
                [
                  { id: 'shared', label: lang === 'vi' ? 'Link chung (15 NV)' : 'Shared URL' },
                  { id: 'current', label: lang === 'vi' ? 'Link hiện tại' : 'Current URL' },
                  { id: 'custom', label: lang === 'vi' ? 'Tên miền riêng' : 'Custom' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setUrlPreset(opt.id)}
                  className={`px-2.5 py-1 rounded-lg font-semibold transition cursor-pointer ${
                    urlPreset === opt.id
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <input
              type="url"
              value={urlPreset === 'custom' ? customUrl : targetUrl}
              readOnly={urlPreset !== 'custom'}
              onChange={(e) => setCustomUrl(e.target.value)}
              placeholder="https://erp.congtyban.vn"
              className={`flex-1 min-w-0 h-9 rounded-xl border px-3 text-xs font-mono outline-none transition ${
                urlPreset === 'custom'
                  ? 'border-blue-400 bg-white dark:bg-slate-900 text-slate-900 dark:text-white'
                  : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 text-slate-700 dark:text-slate-300'
              }`}
            />
            <SecondaryButton
              size="sm"
              onClick={() =>
                void handleCopy(
                  'url',
                  targetUrl,
                  lang === 'vi' ? 'Đã sao chép đường dẫn chính thức' : 'App URL copied'
                )
              }
              className="shrink-0 gap-1.5"
            >
              {copiedKey === 'url' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              {lang === 'vi' ? 'Sao chép' : 'Copy'}
            </SecondaryButton>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {lang === 'vi'
              ? 'Bộ cài mặc định dùng địa chỉ HTTPS đang mở. Kiểm tra đường dẫn trước khi gửi cho 15 nhân sự; vẫn có thể chọn link chung hoặc tên miền khác.'
              : 'Installers default to the HTTPS address currently open. Check the URL before sharing with all 15 staff; Shared and Custom URLs remain available.'}
          </p>
        </div>

        {/* Platform Installer Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {/* Windows */}
          <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#13171D] p-4 flex flex-col justify-between gap-3">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center">
                  <Monitor className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-xs font-bold text-slate-900 dark:text-white">Windows 10 / 11</h4>
                  <p className="text-[10.5px] text-slate-500 dark:text-slate-400">Desktop & Start Menu</p>
                </div>
              </div>
              <p className="text-[11.5px] text-slate-600 dark:text-slate-300 leading-relaxed">
                {lang === 'vi'
                  ? 'Tải file .bat và nhấp đúp để tự tạo biểu tượng mở dạng phần mềm độc lập (Edge / Chrome).'
                  : 'Double-click the .bat installer to add standalone Desktop & Start Menu shortcuts.'}
              </p>
            </div>
            <div className="space-y-1.5">
              <PrimaryButton
                size="sm"
                className="w-full justify-center gap-1.5"
                onClick={() =>
                  handleDownload(
                    'win-bat',
                    'Sunrise-Business-OS-Windows-Installer.bat',
                    buildWindowsInstallerBat(targetUrl),
                    lang === 'vi'
                      ? 'Đã tải bộ cài Windows (.bat)'
                      : 'Downloaded Windows installer (.bat)'
                  )
                }
              >
                {downloadedId === 'win-bat' ? <Check className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
                {lang === 'vi' ? 'Tải bộ cài Windows (.bat)' : 'Download Windows (.bat)'}
              </PrimaryButton>
              <button
                type="button"
                onClick={() =>
                  handleDownload(
                    'win-url',
                    'Sunrise-Business-OS.url',
                    buildWindowsUrlShortcut(targetUrl),
                    lang === 'vi' ? 'Đã tải shortcut Desktop (.url)' : 'Downloaded Desktop shortcut (.url)',
                    'text/plain;charset=utf-8'
                  )
                }
                className="w-full h-8 rounded-xl border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer"
              >
                {downloadedId === 'win-url'
                  ? lang === 'vi'
                    ? 'Đã tải shortcut (.url)'
                    : 'Downloaded (.url)'
                  : lang === 'vi'
                  ? 'Shortcut nhanh (.url)'
                  : 'Quick shortcut (.url)'}
              </button>
            </div>
          </div>

          {/* macOS */}
          <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#13171D] p-4 flex flex-col justify-between gap-3">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center">
                  <Laptop className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-xs font-bold text-slate-900 dark:text-white">macOS (MacBook / iMac)</h4>
                  <p className="text-[10.5px] text-slate-500 dark:text-slate-400">Chrome · Edge · Safari</p>
                </div>
              </div>
              <p className="text-[11.5px] text-slate-600 dark:text-slate-300 leading-relaxed">
                {lang === 'vi'
                  ? 'Safari: File → Thêm vào Dock. Hoặc tải trình khởi động dạng cửa sổ app riêng (.command).'
                  : 'Safari: File → Add to Dock. Or download the standalone launcher (.command).'}
              </p>
            </div>
            <div className="space-y-1.5">
              <SecondaryButton
                size="sm"
                className="w-full justify-center gap-1.5"
                onClick={() =>
                  handleDownload(
                    'mac-cmd',
                    'Sunrise-Business-OS-macOS.command',
                    buildMacOsLauncherCommand(targetUrl),
                    lang === 'vi'
                      ? 'Đã tải bộ khởi động macOS (.command)'
                      : 'Downloaded macOS launcher (.command)'
                  )
                }
              >
                {downloadedId === 'mac-cmd' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Download className="w-3.5 h-3.5" />}
                {lang === 'vi' ? 'Tải macOS (.command)' : 'Download macOS (.command)'}
              </SecondaryButton>
              <button
                type="button"
                onClick={() =>
                  handleDownload(
                    'mac-webloc',
                    'Sunrise-Business-OS.webloc',
                    buildMacWeblocShortcut(targetUrl),
                    lang === 'vi' ? 'Đã tải shortcut Mac (.webloc)' : 'Downloaded Mac shortcut (.webloc)',
                    'application/x-plist'
                  )
                }
                className="w-full h-8 rounded-xl border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer"
              >
                {downloadedId === 'mac-webloc'
                  ? lang === 'vi'
                    ? 'Đã tải (.webloc)'
                    : 'Downloaded (.webloc)'
                  : lang === 'vi'
                  ? 'Shortcut Mac (.webloc)'
                  : 'Mac shortcut (.webloc)'}
              </button>
            </div>
          </div>

          {/* Mobile iOS / Android */}
          <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#13171D] p-4 flex flex-col justify-between gap-3">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                  <Smartphone className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-xs font-bold text-slate-900 dark:text-white">iPhone / iPad / Android</h4>
                  <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
                    {isIOS ? 'iOS Safari detected' : 'Mobile App Icon'}
                  </p>
                </div>
              </div>
              <ol className="text-[11.5px] text-slate-600 dark:text-slate-300 leading-relaxed space-y-1 list-decimal pl-4">
                <li>
                  {lang === 'vi'
                    ? 'iOS (Safari): Bấm Chia sẻ → "Thêm vào Màn hình chính".'
                    : 'iOS (Safari): Tap Share → "Add to Home Screen".'}
                </li>
                <li>
                  {lang === 'vi'
                    ? 'Android (Chrome): Menu (⋮) → "Cài đặt ứng dụng".'
                    : 'Android (Chrome): Menu (⋮) → "Install app".'}
                </li>
              </ol>
            </div>
            <button
              type="button"
              onClick={() =>
                void handleCopy(
                  'url',
                  targetUrl,
                  lang === 'vi' ? 'Đã sao chép link gửi điện thoại' : 'Mobile link copied'
                )
              }
              className="w-full h-9 rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/40 text-[11.5px] font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 flex items-center justify-center gap-1.5 transition cursor-pointer"
            >
              {copiedKey === 'url' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {lang === 'vi' ? 'Chép link cài trên ĐT' : 'Copy mobile link'}
            </button>
          </div>
        </div>

        {/* Team rollout guide */}
        <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <h4 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
              {lang === 'vi' ? 'Triển khai nhanh cho nhóm 15 nhân sự' : 'Rollout kit for 15 staff'}
            </h4>
            <p className="text-[11.5px] text-slate-500 dark:text-slate-400">
              {lang === 'vi'
                ? 'Sao chép hoặc tải hướng dẫn tiếng Việt để gửi qua Zalo / Email / Microsoft Teams. Nếu sau này cần file .exe có chữ ký số, có thể đóng gói từ chính đường dẫn này bằng PWABuilder.'
                : 'Copy or download the guide for Zalo/Email/Teams. You can also wrap this exact URL into a signed .exe/.dmg via PWABuilder later.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <SecondaryButton
              size="sm"
              onClick={() =>
                void handleCopy(
                  'guide',
                  rolloutText,
                  lang === 'vi' ? 'Đã sao chép hướng dẫn gửi nhóm 15 NV' : 'Copied rollout guide'
                )
              }
              className="gap-1.5"
            >
              {copiedKey === 'guide' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              {lang === 'vi' ? 'Chép hướng dẫn' : 'Copy guide'}
            </SecondaryButton>
            <SecondaryButton
              size="sm"
              onClick={() =>
                handleDownload(
                  'guide-txt',
                  'Huong-dan-cai-dat-Sunrise-Business-OS.txt',
                  rolloutText,
                  lang === 'vi' ? 'Đã tải file hướng dẫn (.txt)' : 'Downloaded guide (.txt)',
                  'text/plain;charset=utf-8'
                )
              }
              className="gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              {lang === 'vi' ? 'Tải .txt' : 'Download .txt'}
            </SecondaryButton>
          </div>
        </div>

        {/* Source Code Bundle for ChatGPT / Developer Handoff */}
        {canDownloadSource && <div className="rounded-2xl border border-blue-200/80 dark:border-blue-900/60 bg-blue-50/50 dark:bg-blue-950/20 p-4 space-y-3">
          <div className="space-y-0.5">
            <h4 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <Package className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              {lang === 'vi'
                ? 'Gói mã nguồn bàn giao (ChatGPT / Codex / Dev)'
                : 'Source Code Handoff Bundle (ChatGPT / Dev)'}
            </h4>
            <p className="text-[11.5px] text-slate-600 dark:text-slate-300">
              {lang === 'vi'
                ? 'Đã loại bỏ node_modules, dist, .git, file .env bí mật và media rác. Kèm tài liệu CHATGPT_HANDOFF.md và firestore.rules.'
                : 'Excludes node_modules, dist, .git, secret .env files, and unused media. Includes CHATGPT_HANDOFF.md and firestore.rules.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={Boolean(sourceDownloading)}
              onClick={() => void handleSourceDownload('sunrise-business-os-code-only.zip')}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-[11.5px] font-semibold transition disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              {sourceDownloading === 'sunrise-business-os-code-only.zip' ? lang === 'vi' ? 'Đang tải…' : 'Downloading…'
                : lang === 'vi' ? 'Bản gọn cho ChatGPT' : 'Code-only for ChatGPT'}
            </button>
            <button
              type="button"
              disabled={Boolean(sourceDownloading)}
              onClick={() => void handleSourceDownload('sunrise-business-os-full-source.zip')}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-[11.5px] font-semibold transition disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              {sourceDownloading === 'sunrise-business-os-full-source.zip' ? lang === 'vi' ? 'Đang tải…' : 'Downloading…'
                : lang === 'vi' ? 'Bản đầy đủ chạy local' : 'Full runnable source'}
            </button>
            <button
              type="button"
              disabled={Boolean(sourceDownloading)}
              onClick={() => void handleSourceDownload('CHATGPT_HANDOFF.md')}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11.5px] font-semibold transition disabled:opacity-50"
            >
              <FileText className="w-3.5 h-3.5" />
              {sourceDownloading === 'CHATGPT_HANDOFF.md' ? lang === 'vi' ? 'Đang tải…' : 'Downloading…' : 'CHATGPT_HANDOFF.md'}
            </button>
            <SecondaryButton
              size="sm"
              onClick={() =>
                void handleCopy(
                  'prompt',
                  chatgptStarterPrompt,
                  lang === 'vi' ? 'Đã sao chép prompt mẫu cho ChatGPT' : 'Copied ChatGPT starter prompt'
                )
              }
              className="gap-1.5"
            >
              {copiedKey === 'prompt' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              {lang === 'vi' ? 'Chép prompt ChatGPT' : 'Copy ChatGPT prompt'}
            </SecondaryButton>
          </div>
        </div>}

        {/* Optional PWABuilder tip */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 px-1">
          <span>
            {APP_DISPLAY_NAME} · {lang === 'vi' ? 'Đã kèm bộ biểu tượng chuẩn 192×192, 512×512, maskable & iOS 180×180.' : 'Includes compliant 192×192, 512×512, maskable & iOS 180×180 icons.'}
          </span>
          <a
            href="https://www.pwabuilder.com/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-semibold text-blue-600 dark:text-blue-400 hover:underline"
          >
            {lang === 'vi' ? 'Đóng gói .exe / .apk (PWABuilder)' : 'Package .exe / .apk (PWABuilder)'}
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>

        {/* Footer */}
        <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[11.5px] text-slate-500 dark:text-slate-400">
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>
              {lang === 'vi'
                ? 'Tự động cập nhật khi có phiên bản mới · Không cần gỡ cài lại.'
                : 'Auto-updates on new releases · No manual reinstall required.'}
            </span>
          </div>
          <SecondaryButton onClick={onClose}>
            {lang === 'vi' ? 'Đóng' : 'Close'}
          </SecondaryButton>
        </div>
      </div>
    </ModalDialog>
  );
};
