export const SHARED_APP_URL =
  'https://ais-pre-a3mefkkmza22px25d35ojr-984981930058.asia-northeast1.run.app';

export const APP_DISPLAY_NAME = 'Sunrise Business OS';
export const APP_SHORT_NAME = 'Sunrise OS';

/**
 * Validates and strips dangerous shell/control characters so generated installer scripts
 * (.bat / .command / .url / .webloc) are safe from injection.
 */
export function sanitizeAppUrl(raw: string): string {
  const trimmed = (raw || '').trim();
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return SHARED_APP_URL;
    }
    const clean = parsed.toString().replace(/["'`$&|;<>\\\r\n\t]/g, '');
    return clean.endsWith('/') ? clean.slice(0, -1) : clean;
  } catch {
    return SHARED_APP_URL;
  }
}

export function getDefaultInstallerPreset(origin = typeof window === 'undefined' ? '' : window.location.origin): 'shared' | 'current' {
  try {
    const url = new URL(origin);
    const developmentHost = /^(?:localhost|127(?:\.\d{1,3}){3}|\[::1\])$/i.test(url.hostname) || url.hostname.includes('ais-dev-');
    return url.protocol === 'https:' && !developmentHost ? 'current' : 'shared';
  } catch { return 'shared'; }
}

export function getDefaultInstallerUrl(): string {
  return getDefaultInstallerPreset() === 'current' ? sanitizeAppUrl(window.location.origin) : SHARED_APP_URL;
}

/**
 * Triggers a clean browser file download for a text/script artifact.
 */
export function triggerTextDownload(filename: string, content: string, mimeType = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Generates a real Windows 10/11 batch installer script that creates standalone app shortcuts
 * on both Desktop and Start Menu (using Edge or Chrome --app mode with zero browser toolbar).
 * Uses pure ASCII messages so cmd.exe never garbles Vietnamese text across codepages.
 */
export function buildWindowsInstallerBat(rawUrl: string): string {
  const url = sanitizeAppUrl(rawUrl);
  const psUrl = url.replace(/'/g, "''");

  return [
    '@echo off',
    'setlocal EnableExtensions',
    `title Cai dat ${APP_DISPLAY_NAME}`,
    'echo ======================================================',
    `echo   ${APP_DISPLAY_NAME} - Bo cai dat Windows`,
    'echo ======================================================',
    'echo.',
    `set "APP_URL=${url}"`,
    `set "APP_NAME=${APP_DISPLAY_NAME}"`,
    'set "BROWSER_EXE="',
    '',
    'if exist "%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe" set "BROWSER_EXE=%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe"',
    'if not defined BROWSER_EXE if exist "%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe" set "BROWSER_EXE=%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe"',
    'if not defined BROWSER_EXE if exist "%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe" set "BROWSER_EXE=%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe"',
    'if not defined BROWSER_EXE if exist "%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe" set "BROWSER_EXE=%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe"',
    'if not defined BROWSER_EXE if exist "%LOCALAPPDATA%\\Google\\Chrome\\Application\\chrome.exe" set "BROWSER_EXE=%LOCALAPPDATA%\\Google\\Chrome\\Application\\chrome.exe"',
    '',
    'if defined BROWSER_EXE (',
    '  echo [1/2] Dang tao bieu tuong tren Desktop va Start Menu...',
    `  powershell -NoProfile -ExecutionPolicy Bypass -Command "$ws = New-Object -ComObject WScript.Shell; $targets = @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs')); foreach ($dir in $targets) { if ($dir) { $lnk = $ws.CreateShortcut((Join-Path $dir '${APP_DISPLAY_NAME}.lnk')); $lnk.TargetPath = $env:BROWSER_EXE; $lnk.Arguments = '--app=${psUrl}'; $lnk.WorkingDirectory = Split-Path $env:BROWSER_EXE; $lnk.Description = '${APP_DISPLAY_NAME}'; $lnk.Save() } }"`,
    '  if errorlevel 1 (',
    '    echo [!] Khong the tao shortcut bang PowerShell. Dang tao shortcut .url du phong...',
    '    goto CREATE_URL_FALLBACK',
    '  )',
    '  echo [2/2] Da cai dat xong! Dang mo Sunrise Business OS...',
    '  start "" "%BROWSER_EXE%" --app="%APP_URL%"',
    '  goto DONE',
    ')',
    '',
    ':CREATE_URL_FALLBACK',
    'echo [InternetShortcut]> "%USERPROFILE%\\Desktop\\Sunrise Business OS.url"',
    `echo URL=${url}>> "%USERPROFILE%\\Desktop\\Sunrise Business OS.url"`,
    'echo [2/2] Da tao bieu tuong Sunrise Business OS.url tren Desktop.',
    'start "" "%APP_URL%"',
    '',
    ':DONE',
    'echo.',
    'echo Hoan tat! Lan sau ban chi can mo bieu tuong "Sunrise Business OS" tren Desktop.',
    'echo Ban cung co the bam bieu tuong Install tren thanh dia chi Edge/Chrome de ghim Taskbar.',
    'echo.',
    'timeout /t 5 >nul 2>&1',
    'endlocal',
    '',
  ].join('\r\n');
}

/**
 * Generates a macOS launcher command file that opens the app in standalone window mode
 * via Chrome, Edge, or Brave (falling back to Safari).
 */
export function buildMacOsLauncherCommand(rawUrl: string): string {
  const url = sanitizeAppUrl(rawUrl);
  return [
    '#!/usr/bin/env bash',
    'set -e',
    `APP_URL="${url}"`,
    `APP_NAME="${APP_DISPLAY_NAME}"`,
    '',
    'echo "======================================================"',
    'echo "  $APP_NAME - Bo khoi dong macOS"',
    'echo "======================================================"',
    '',
    'if [ -d "/Applications/Google Chrome.app" ]; then',
    '  open -na "Google Chrome" --args --app="$APP_URL"',
    'elif [ -d "/Applications/Microsoft Edge.app" ]; then',
    '  open -na "Microsoft Edge" --args --app="$APP_URL"',
    'elif [ -d "/Applications/Brave Browser.app" ]; then',
    '  open -na "Brave Browser" --args --app="$APP_URL"',
    'else',
    '  echo "Mo bang trinh duyet mac dinh. Tren Safari: File -> Add to Dock de dung nhu app rieng."',
    '  open "$APP_URL"',
    'fi',
    '',
  ].join('\n');
}

/**
 * Generates a universal Windows Internet Shortcut (.url) file.
 */
export function buildWindowsUrlShortcut(rawUrl: string): string {
  const url = sanitizeAppUrl(rawUrl);
  return ['[InternetShortcut]', `URL=${url}`, ''].join('\r\n');
}

/**
 * Generates a native macOS Internet Location (.webloc) plist file.
 */
export function buildMacWeblocShortcut(rawUrl: string): string {
  const url = sanitizeAppUrl(rawUrl)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    '<dict>',
    '  <key>URL</key>',
    `  <string>${url}</string>`,
    '</dict>',
    '</plist>',
    '',
  ].join('\n');
}

/**
 * Generates a Vietnamese rollout message / guide ready to copy or download for 15 staff.
 */
export function buildStaffRolloutGuide(rawUrl: string): string {
  const url = sanitizeAppUrl(rawUrl);
  return [
    `HƯỚNG DẪN CÀI ĐẶT ${APP_DISPLAY_NAME.toUpperCase()} (DÀNH CHO 15 NHÂN SỰ)`,
    `Đường dẫn chính thức: ${url}`,
    '',
    '1. MÁY TÍNH WINDOWS 10 / 11 (Khuyên dùng)',
    '   - Cách 1 (Nhanh nhất): Mở đường dẫn trên bằng Microsoft Edge hoặc Google Chrome,',
    '     bấm biểu tượng "Cài đặt ứng dụng" (Install App) ở góc phải thanh địa chỉ → chọn Cài đặt.',
    '   - Cách 2 (File cài đặt): Tải file "Sunrise-Business-OS-Windows-Installer.bat",',
    '     nhấp đúp để tự động tạo biểu tượng Sunrise Business OS ngoài Desktop & Start Menu.',
    '     (Nếu Windows SmartScreen hiện cảnh báo, chọn "More info" → "Run anyway").',
    '',
    '2. MÁY TÍNH MAC (macOS)',
    '   - Safari: Mở đường dẫn trên → menu "File" → chọn "Add to Dock" (Thêm vào Dock).',
    '   - Chrome / Edge: Bấm biểu tượng Cài đặt trên thanh địa chỉ → "Install".',
    '   - Hoặc dùng file "Sunrise-Business-OS.webloc" kéo ra màn hình Desktop.',
    '',
    '3. ĐIỆN THOẠI ANDROID',
    '   - Mở đường dẫn trên bằng Google Chrome → bấm nút menu (⋮) → "Cài đặt ứng dụng" / "Thêm vào màn hình chính".',
    '',
    '4. ĐIỆN THOẠI IPHONE / IPAD (iOS)',
    '   - Mở đường dẫn trên bằng Safari → bấm nút Chia sẻ (Share) → chọn "Thêm vào Màn hình chính".',
    '',
    '5. ĐĂNG NHẬP & ĐỒNG BỘ DỮ LIỆU',
    '   - Đăng nhập bằng tài khoản Google / Email công ty đã được Admin cấp mã mời.',
    '   - Toàn bộ khách hàng, giá cước, báo giá, lô hàng, chứng từ, lịch tàu nội bộ và chat',
    '     sẽ tự động đồng bộ thời gian thực giữa tất cả 15 máy qua hệ thống đám mây.',
    '   - Khi cập nhật phiên bản mới, chỉ cần mở lại ứng dụng — phần mềm tự động cập nhật.',
    '',
  ].join('\n');
}
