import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { assertProductionEnvironment, validateProductionEnvironment, validPrivateFilesDirectory } from '../../../scripts/check-production-env.mjs';

const config = { projectId: 'demo-srvn-config', firestoreDatabaseId: '(default)' };
let temporary = '';
const valid = { NODE_ENV: 'production', APP_URL: 'https://srvn.example.test', SESSION_SECRET: 'test-only-configuration-value-long-enough', SRVN_FILES_DIR: '' };
const cloud = {
  ...valid,
  SRVN_FILES_PROVIDER: 'supabase',
  SUPABASE_URL: 'https://abcdefghijklmnopqrst.supabase.co',
  SUPABASE_SECRET_KEY: 'sb_secret_' + 'test_only_fixture_value_not_a_real_key',
  SRVN_FILES_BUCKET: 'srvn-private-files',
};
beforeAll(() => {
  temporary = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'srvn-production-env-'));
  valid.SRVN_FILES_DIR = path.join(temporary, 'private-files');
  fs.mkdirSync(valid.SRVN_FILES_DIR);
});
afterAll(() => { if (temporary) fs.rmSync(temporary, { recursive: true, force: true }); });
describe('production configuration preflight', () => {
  it('allows HTTPS with identifiers and externally provided secrets', () => expect(validateProductionEnvironment(valid, config)).toEqual([]));
  it('rejects demo credentials and accidental emulator routing', () => {
    const errors = validateProductionEnvironment({ ...valid, ENABLE_QA_LOGIN: 'true', QA_DEMO_PASSWORD: 'synthetic', FIRESTORE_EMULATOR_HOST: 'localhost:8080' }, config);
    expect(errors).toHaveLength(2);
  });
  it('rejects insecure origins, missing session secret and incomplete SMTP', () => {
    const errors = validateProductionEnvironment({ ...valid, APP_URL: 'http://localhost:3000', SESSION_SECRET: '', SMTP_HOST: 'smtp.example.test', SMTP_USER: 'sender', SMTP_SECURE: 'false', SMTP_REQUIRE_TLS: 'false' }, config);
    expect(errors).toHaveLength(5);
  });
  it('does not require production secrets for local development', () => expect(validateProductionEnvironment({ NODE_ENV: 'development' }, {})).toEqual([]));
  it('accepts cloud storage without requiring a local originals directory', () => {
    expect(validateProductionEnvironment(cloud, config)).toEqual([]);
    expect(validateProductionEnvironment({ ...cloud, K_SERVICE: 'sunrise-business-os' }, config)).toEqual([]);
  });
  it.each(['K_SERVICE', 'RENDER', 'DYNO'])('rejects disk storage on the %s cloud runtime even with a valid local directory', (runtime) => {
    const errors = validateProductionEnvironment({ ...valid, [runtime]: 'active' }, config);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/Cloud production requires SRVN_FILES_PROVIDER=supabase/);
    expect(validateProductionEnvironment({ ...cloud, [runtime]: 'active' }, config)).toEqual([]);
  });
  it.each(['FIRESTORE_EMULATOR_HOST', 'FIREBASE_AUTH_EMULATOR_HOST', 'STORAGE_EMULATOR_HOST', 'FIREBASE_STORAGE_EMULATOR_HOST'])('rejects production emulator routing through %s with cloud storage', (setting) => {
    const errors = validateProductionEnvironment({ ...cloud, [setting]: 'localhost:9199' }, config);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/Emulator endpoints/);
  });
  it('rejects missing or invalid cloud storage configuration without falling back to disk', () => {
    const invalid = [
      { SRVN_FILES_PROVIDER: 'unknown' },
      { SUPABASE_URL: '' },
      { SUPABASE_URL: 'http://abcdefghijklmnopqrst.supabase.co' },
      { SUPABASE_URL: 'https://abcdefghijklmnopqrst.supabase.co/storage/v1' },
      { SUPABASE_SECRET_KEY: '' },
      { SUPABASE_SECRET_KEY: 'sb_publishable_' + 'test_only_value_not_a_real_key' },
      { SRVN_FILES_BUCKET: '' },
      { SRVN_FILES_BUCKET: '../private-files' },
    ];
    for (const override of invalid) {
      const errors = validateProductionEnvironment({ ...cloud, SRVN_FILES_DIR: valid.SRVN_FILES_DIR, ...override }, config);
      expect(errors).toHaveLength(1);
      expect(errors[0]).toMatch(/Configure SRVN_FILES_PROVIDER/);
    }
  });
  it('does not expose invalid storage credentials or URL credentials in startup errors', () => {
    const secret = 'invalid-private-storage-secret';
    const url = 'https://private-user:private-password@abcdefghijklmnopqrst.supabase.co';
    let failure = '';
    try { assertProductionEnvironment({ ...cloud, SUPABASE_SECRET_KEY: secret, SUPABASE_URL: url }, config); }
    catch (error) { failure = String(error); }
    expect(failure).toMatch(/Production configuration is incomplete/);
    for (const value of [secret, url, 'private-password']) expect(failure).not.toContain(value);
  });
  it('requires an explicit existing private originals directory in production', () => {
    for (const directory of ['', 'files', path.join(temporary, 'missing')]) {
      expect(validateProductionEnvironment({ ...valid, SRVN_FILES_DIR: directory }, config).join(' ')).toMatch(/SRVN_FILES_DIR/);
    }
    const ordinaryFile = path.join(temporary, 'not-a-directory');
    fs.writeFileSync(ordinaryFile, 'synthetic fixture');
    expect(validPrivateFilesDirectory(ordinaryFile)).toBe(false);
  });
  it('rejects files under the application/webroot and an ancestor of the application', () => {
    const app = path.join(temporary, 'app');
    for (const relative of ['public/files', 'dist/files']) fs.mkdirSync(path.join(app, relative), { recursive: true });
    for (const directory of [app, path.join(app, 'public/files'), path.join(app, 'dist/files'), temporary]) {
      expect(validPrivateFilesDirectory(directory, app)).toBe(false);
    }
    expect(validPrivateFilesDirectory(valid.SRVN_FILES_DIR, app)).toBe(true);
  });
  it.runIf(process.platform !== 'win32')('rejects a symlink leaf or parent even when its destination is private', () => {
    const leaf = path.join(temporary, 'linked-files');
    const parent = path.join(temporary, 'linked-parent');
    fs.symlinkSync(valid.SRVN_FILES_DIR, leaf, 'dir');
    fs.symlinkSync(temporary, parent, 'dir');
    expect(validPrivateFilesDirectory(leaf)).toBe(false);
    expect(validPrivateFilesDirectory(path.join(parent, 'private-files'))).toBe(false);
  });
  it('rejects backend overrides that point away from the frontend project or database', () => {
    const errors = validateProductionEnvironment({ ...valid, FIREBASE_PROJECT_ID: 'demo-other', FIRESTORE_DATABASE_ID: 'other-database' }, config);
    expect(errors).toHaveLength(2);
    expect(errors.join(' ')).toMatch(/Backend Firebase project/);
    expect(errors.join(' ')).toMatch(/Backend Firestore database/);
  });
  it('checks the effective ADC project and allows an explicit matching Firebase project', () => {
    expect(validateProductionEnvironment({ ...valid, GOOGLE_CLOUD_PROJECT: 'hosting-project' }, config)).toHaveLength(1);
    expect(validateProductionEnvironment({ ...valid, GOOGLE_CLOUD_PROJECT: 'hosting-project', FIREBASE_PROJECT_ID: config.projectId }, config)).toEqual([]);
  });
  it('enforces startup checks without exposing configured secrets in the error', () => {
    const secret = 'short-private-value';
    expect(() => assertProductionEnvironment({ ...valid, SESSION_SECRET: secret }, config)).toThrow(/Production configuration is incomplete/);
    try { assertProductionEnvironment({ ...valid, SESSION_SECRET: secret }, config); }
    catch (error) { expect(String(error)).not.toContain(secret); }
    expect(() => assertProductionEnvironment({ ...valid, FIREBASE_PROJECT_ID: config.projectId }, config)).not.toThrow();
    expect(() => assertProductionEnvironment({ NODE_ENV: 'development' }, {})).not.toThrow();
  });
});
