import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SHARED_APP_URL, getDefaultInstallerPreset, getDefaultInstallerUrl,
  buildWindowsInstallerBat, buildWindowsUrlShortcut, buildMacOsLauncherCommand, buildMacWeblocShortcut,
} from '../installerGenerator';

afterEach(() => vi.unstubAllGlobals());
describe('installer origin selection', () => {
  it('defaults every launcher to the current public HTTPS origin without a hardcoded deployment hostname', () => {
    const origin = 'https://business.example.test';
    vi.stubGlobal('window', { location: { origin } });
    expect(getDefaultInstallerPreset()).toBe('current');
    expect(getDefaultInstallerUrl()).toBe(origin);
    for (const generate of [buildWindowsInstallerBat, buildWindowsUrlShortcut, buildMacOsLauncherCommand, buildMacWeblocShortcut]) {
      const content = generate(getDefaultInstallerUrl());
      expect(content).toContain(origin);
      expect(content).not.toContain(SHARED_APP_URL);
    }
  });
  it.each(['http://localhost:3000', 'http://127.0.0.1:8080', 'https://localhost:3000', 'http://[::1]:3000', 'https://ais-dev-example.run.app', ''])(
    'keeps the shared fallback for a local/development origin: %s', (origin) => {
      vi.stubGlobal('window', { location: { origin } });
      expect(getDefaultInstallerPreset()).toBe('shared');
      expect(getDefaultInstallerUrl()).toBe(SHARED_APP_URL);
    },
  );
  it('keeps Shared and Custom URL generation available explicitly', () => {
    expect(buildWindowsUrlShortcut(SHARED_APP_URL)).toContain(SHARED_APP_URL);
    expect(buildWindowsUrlShortcut('https://custom.example.test/app')).toContain('https://custom.example.test/app');
  });
});
