import { describe, expect, it } from 'vitest';
import { assertProductionEnvironment, validateProductionEnvironment } from '../../../scripts/check-production-env.mjs';

const config = { projectId: 'demo-srvn-config', firestoreDatabaseId: '(default)' };
const valid = { NODE_ENV: 'production', APP_URL: 'https://srvn.example.test', SESSION_SECRET: 'test-only-configuration-value-long-enough' };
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
