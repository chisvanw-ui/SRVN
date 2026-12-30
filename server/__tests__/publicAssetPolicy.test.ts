import { afterEach, describe, expect, it } from 'vitest';
import { cpSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { filterImportedBuildAssets, isAllowedImportedPublicAsset } from '../publicAssetPolicy.ts';
import { SUNRISE_OFFICIAL_TEMPLATE_URL } from '../../src/domain/pdfTemplateEngine.ts';
import { SUNRISE_VIETNAM_LOGO_PATH } from '../../src/components/ui/SunriseLogo.tsx';

const temporary: string[] = [];
afterEach(() => { for (const directory of temporary.splice(0)) rmSync(directory, { recursive: true, force: true }); });
function fixture() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'srvn-public-assets-'));
  temporary.push(root);
  return root;
}

describe('Imported media publication policy', () => {
  it('keeps the exact logo and quotation template referenced by the UI', () => {
    expect(isAllowedImportedPublicAsset(SUNRISE_VIETNAM_LOGO_PATH.slice(1))).toBe(true);
    expect(isAllowedImportedPublicAsset(SUNRISE_OFFICIAL_TEMPLATE_URL.slice(1))).toBe(true);
  });

  it('removes unreviewed output bytes while preserving all source media and other public assets', () => {
    const root = fixture();
    const source = path.join(root, 'public');
    const imported = path.join(source, 'assets/aistudio');
    mkdirSync(imported, { recursive: true });
    const names = [path.basename(SUNRISE_VIETNAM_LOGO_PATH), path.basename(SUNRISE_OFFICIAL_TEMPLATE_URL), 'unused.pdf', 'unused.png', 'unused.mp4'];
    for (const name of names) writeFileSync(path.join(imported, name), `SOURCE-${name}`);
    writeFileSync(path.join(source, 'pwa-192x192.png'), 'PUBLIC-PWA-ICON');
    const output = path.join(root, 'dist');
    cpSync(source, output, { recursive: true });
    filterImportedBuildAssets(output);
    expect(readdirSync(path.join(output, 'assets/aistudio')).sort()).toEqual(names.slice(0, 2).sort());
    expect(readdirSync(imported).sort()).toEqual([...names].sort());
    for (const name of names) expect(readFileSync(path.join(imported, name), 'utf8')).toBe(`SOURCE-${name}`);
    expect(readFileSync(path.join(output, 'pwa-192x192.png'), 'utf8')).toBe('PUBLIC-PWA-ICON');
  });

  it.skipIf(process.platform === 'win32')('refuses a linked output namespace without modifying the link target', () => {
    const root = fixture();
    const outside = path.join(root, 'originals');
    mkdirSync(outside);
    writeFileSync(path.join(outside, 'unused.pdf'), 'PRESERVE-ORIGINAL');
    const output = path.join(root, 'dist');
    mkdirSync(path.join(output, 'assets'), { recursive: true });
    symlinkSync(outside, path.join(output, 'assets/aistudio'), 'dir');
    expect(() => filterImportedBuildAssets(output)).toThrow(/regular output directory/);
    expect(readFileSync(path.join(outside, 'unused.pdf'), 'utf8')).toBe('PRESERVE-ORIGINAL');
  });

  it.skipIf(process.platform === 'win32')('removes namespace aliases from output before PWA scans it', () => {
    const root = fixture();
    const source = path.join(root, 'public');
    const aliases = [
      'ASSETS/AISTUDIO/unused.png', 'assets/aistudio./unused.png',
      'assets/aistudio /unused.png', 'assets/aistudio::$INDEX_ALLOCATION/unused.png',
      'public/assets/aistudio/unused.png',
    ];
    for (const relative of aliases) {
      const filename = path.join(source, relative);
      mkdirSync(path.dirname(filename), { recursive: true });
      writeFileSync(filename, 'PRESERVE-SOURCE-ALIAS');
    }
    const output = path.join(root, 'dist');
    cpSync(source, output, { recursive: true });
    filterImportedBuildAssets(output);
    for (const relative of aliases) {
      expect(() => readFileSync(path.join(output, relative))).toThrow();
      expect(readFileSync(path.join(source, relative), 'utf8')).toBe('PRESERVE-SOURCE-ALIAS');
    }
  });
});
