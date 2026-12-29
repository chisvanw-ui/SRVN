import { afterEach, describe, expect, it, vi } from 'vitest';
import { SunriseConnectStore } from '../connectStore.ts';

afterEach(() => vi.unstubAllEnvs());

describe('Connect production data boundaries', () => {
  it('never loads synthetic accounts or messages in production even with QA options', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('ENABLE_QA_LOGIN', 'true');
    vi.stubEnv('QA_DEMO_PASSWORD', 'test-only-password');
    const store = new SunriseConnectStore({ qaSeed: true });
    expect(store.getUsers()).toEqual([]);
    expect(store.getOnlineUserIds()).toEqual([]);
  });

  it('keeps a normal development store empty unless QA is explicitly enabled', () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('ENABLE_QA_LOGIN', 'false');
    expect(new SunriseConnectStore().getUsers()).toEqual([]);
    expect(new SunriseConnectStore({ qaSeed: true }).getUsers().length).toBeGreaterThan(0);
  });
});
