import { describe, expect, it } from 'vitest';
import { validateProductionEnvironment } from '../../../scripts/check-production-env.mjs';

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
});
