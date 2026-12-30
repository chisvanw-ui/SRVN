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

  it('never fabricates a downloadable original from preview metadata in compatibility chat', () => {
    vi.stubEnv('NODE_ENV', 'development');
    const store = new SunriseConnectStore({ qaSeed: true });
    const user = store.getUsers()[0];
    const state = store.getStateForUser(user);
    const channel = state.threads.find((thread) => thread.type === 'CHANNEL')!.id;
    const metadata = { id: 'qa-file', fileName: 'document.txt', mimeType: 'text/plain', fileSizeKb: 1,
      category: 'CONTRACT' as const, accessLevel: 'PUBLIC_TEAM' as const, previewSnippet: 'Only a summary' };
    expect(store.sendMessage(user, { channel, text: '', attachments: [metadata] })).toMatchObject({ ok: false, status: 400 });
    expect(store.getPrivateAttachment(user, metadata.id)).toMatchObject({ ok: false, status: 404 });
    const bytes = Buffer.from('Exact QA original');
    expect(store.sendMessage(user, { channel, text: '', attachments: [{ ...metadata, localDataBase64: bytes.toString('base64') }] })).toMatchObject({ ok: true });
    const download = store.getPrivateAttachment(user, metadata.id);
    expect(download.ok && Buffer.from(download.file.contentBase64, 'base64')).toEqual(bytes);
  });

  it('rejects original uploads into the ephemeral production compatibility store', () => {
    vi.stubEnv('NODE_ENV', 'development');
    const user = new SunriseConnectStore({ qaSeed: true }).getUsers()[0];
    vi.stubEnv('NODE_ENV', 'production');
    const store = new SunriseConnectStore({ qaSeed: true });
    store.upsertUser(user);
    const channel = store.createChannel(user, { name: 'company-files' });
    if (!channel.ok) throw new Error('Could not create isolated test channel');
    const response = store.sendMessage(user, { channel: channel.thread.id, text: '', attachments: [{ fileName: 'original.txt', mimeType: 'text/plain',
      fileSizeKb: 1, category: 'CONTRACT', accessLevel: 'PUBLIC_TEAM', localDataBase64: Buffer.from('real bytes').toString('base64') }] });
    expect(response).toMatchObject({ ok: false, status: 409 });
    expect(store.getStateForUser(user).messages).toEqual([]);
  });
});
