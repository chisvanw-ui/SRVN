import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runProductionDataProbe, type ProbeAuthUser, type ProbeDocument, type ProbeTarget, type ReadOnlyProbeClients } from '../../../scripts/check-production-data.ts';

const config = { projectId: 'demo-srvn-data-probe', firestoreDatabaseId: 'srvn-private-named-database' };
const env = { NODE_ENV: 'production', APP_URL: 'https://srvn.example.test', SESSION_SECRET: 'fixture-only-session-secret-do-not-print', SRVN_FILES_DIR: '' };
beforeAll(() => { env.SRVN_FILES_DIR = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'srvn-data-probe-files-')); });
afterAll(() => { if (env.SRVN_FILES_DIR) fs.rmSync(env.SRVN_FILES_DIR, { recursive: true, force: true }); });
const adminUid = 'private_admin_fixture';
const customerId = 'private_customer_fixture';
const ownerId = 'private_owner_fixture';
const taxKey = 'VN__0123456789';
const customerPath = `workspace_records/customer__${customerId}`;
type Data = Record<string, unknown>;

function fixture() {
  const documents = new Map<string, Data>([
    ['settings/workspace_sync', { schemaVersion: 2, migrationCompleted: true }],
    ['settings/customer_identity', { schemaVersion: 1, migrationCompleted: true }],
    [`admins/${adminUid}`, { uid: adminUid }],
    [`users/${adminUid}`, { uid: adminUid, role: 'super_admin', status: 'ACTIVE', email: 'private-admin@example.test' }],
    [customerPath, { schemaVersion: 2, kind: 'customer', entityId: customerId, deleted: false, ownerId, revision: 6,
      payload: { id: customerId, ownerId, taxCode: '012.345.678-9', country: 'Việt Nam', companyName: 'Private company fixture' } }],
    [`customer_tax_identities/${taxKey}`, { schemaVersion: 1, key: taxKey, countryCode: 'VN', normalizedTaxCode: '0123456789', customerId, ownerId, revision: 2 }],
  ]);
  const doc = (path: string): ProbeDocument => ({ id: path.split('/').at(-1)!, exists: documents.has(path), data: documents.get(path) ?? null });
  const authUsers = new Map<string, ProbeAuthUser>([[adminUid, { uid: adminUid, email: 'private-admin@example.test', emailVerified: true, disabled: false }]]);
  const clients = {
    getDocuments: vi.fn(async (paths: string[]) => paths.map(doc)),
    listDocuments: vi.fn(async (collection: 'admins' | 'customer_tax_identities', limit: number) =>
      [...documents.keys()].filter((path) => path.startsWith(`${collection}/`)).slice(0, limit).map(doc)),
    getAuthUser: vi.fn(async (uid: string) => authUsers.get(uid) ?? null),
    close: vi.fn(async () => undefined),
  } satisfies ReadOnlyProbeClients;
  const connect = vi.fn(async (_target: ProbeTarget) => clients);
  const loadConfig = vi.fn(() => config);
  return { documents, authUsers, clients, connect, loadConfig, options: { env, connect, loadConfig }, doc };
}

afterEach(() => vi.useRealTimers());

describe('production data probe with isolated read-only dependencies', () => {
  it.each([[], ['--help'], ['-h']])('keeps ordinary invocation offline: %j', async (...parameters) => {
    const args = parameters as string[];
    const f = fixture();
    const report = await runProductionDataProbe(args, f.options);
    expect(report).toMatchObject({ mode: 'INSTRUCTIONS', code: 'LIVE_REQUIRED', sampleOnly: true, sampleChecksPassed: false });
    expect(f.loadConfig).not.toHaveBeenCalled(); expect(f.connect).not.toHaveBeenCalled();
  });

  it.each([['--live', '--live'], ['--force'], ['--live', '--project=other']])('rejects unsupported arguments without connecting: %j', async (...parameters) => {
    const f = fixture();
    expect((await runProductionDataProbe(parameters as string[], f.options)).code).toBe('INVALID_ARGUMENTS');
    expect(f.connect).not.toHaveBeenCalled(); expect(f.loadConfig).not.toHaveBeenCalled();
  });

  it('requires production configuration and rejects backend/frontend project or named-database drift', async () => {
    for (const changed of [{ NODE_ENV: 'development' }, { APP_URL: 'http://localhost:3000' },
      { FIREBASE_PROJECT_ID: 'demo-other-project' }, { FIRESTORE_DATABASE_ID: '(default)' }, { FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080' }]) {
      const f = fixture();
      const report = await runProductionDataProbe(['--live'], { ...f.options, env: { ...env, ...changed } });
      expect(report.code).toBe('INVALID_PRODUCTION_CONFIG'); expect(report.configProblemCount).toBeGreaterThan(0);
      expect(report).not.toHaveProperty('projectId'); expect(f.connect).not.toHaveBeenCalled();
    }
  });

  it('does not echo a failed configuration read', async () => {
    const f = fixture();
    f.loadConfig.mockImplementation(() => { throw new Error('private-admin@example.test and credential-secret'); });
    const report = await runProductionDataProbe(['--live'], f.options);
    expect(report.code).toBe('CONFIG_READ_FAILED'); expect(f.connect).not.toHaveBeenCalled();
    expect(JSON.stringify(report)).not.toMatch(/private-admin|credential-secret/);
  });

  it('uses the configured named database and returns only sample status, counts and public identifiers', async () => {
    const f = fixture();
    const report = await runProductionDataProbe(['--live'], f.options);
    expect(f.connect).toHaveBeenCalledWith({ projectId: config.projectId, databaseId: config.firestoreDatabaseId });
    expect(f.clients.listDocuments.mock.calls).toEqual([['admins', 20], ['customer_tax_identities', 1]]);
    expect(f.clients.getDocuments.mock.calls).toEqual([
      [['settings/workspace_sync', 'settings/customer_identity']], [[`users/${adminUid}`]], [[customerPath]],
    ]);
    expect(report).toMatchObject({ mode: 'LIVE_READ_ONLY', code: 'SAMPLE_CHECKS_PASSED', sampleChecksPassed: true,
      sampleOnly: true, certifiesFullRegistry: false, certifiesWriteIam: false, canEnableReadinessMarker: false,
      checks: { workspaceV2Ready: true, customerIdentityReady: true, activeVerifiedAdminFound: true, registrySamplePresent: true, registrySampleConsistent: true },
      counts: { adminMarkersSampled: 1, validAdminMarkers: 1, activeAdminProfiles: 1, authUsersChecked: 1, registryClaimsSampled: 1 } });
    const output = JSON.stringify(report);
    for (const privateValue of [adminUid, customerId, ownerId, taxKey, '0123456789', 'private-admin@example.test', 'Private company fixture', env.SESSION_SECRET]) {
      expect(output).not.toContain(privateValue);
    }
    expect(f.clients.close).toHaveBeenCalledOnce();
  });

  it('never samples more than 20 Admin markers/profiles even when a dependency returns extra rows', async () => {
    const f = fixture(); const markers: ProbeDocument[] = [];
    for (let index = 0; index < 21; index += 1) {
      const uid = `sample_admin_${index}`;
      markers.push({ id: uid, exists: true, data: { uid } });
      f.documents.set(`users/${uid}`, { uid, role: 'super_admin', status: index === 20 ? 'ACTIVE' : 'LOCKED' });
      f.authUsers.set(uid, { uid, email: 'private-admin@example.test', emailVerified: true, disabled: false });
    }
    f.clients.listDocuments.mockImplementation(async (collection) => collection === 'admins' ? markers : [f.doc(`customer_tax_identities/${taxKey}`)]);
    const report = await runProductionDataProbe(['--live'], f.options);
    expect(report).toMatchObject({ adminSampleAtLimit: true, counts: { adminMarkersSampled: 20, validAdminMarkers: 20, activeAdminProfiles: 0, authUsersChecked: 0 } });
    expect(report.errorCodes).toContain('ACTIVE_VERIFIED_ADMIN_NOT_FOUND_IN_SAMPLE');
    expect(f.clients.getDocuments.mock.calls[1][0]).toHaveLength(20);
    expect(f.clients.getDocuments.mock.calls.flat(2)).not.toContain('users/sample_admin_20');
    expect(f.clients.getAuthUser).not.toHaveBeenCalled();
  });

  it.each([
    ['settings/workspace_sync', { schemaVersion: 1, migrationCompleted: true }, 'WORKSPACE_MARKER_NOT_READY'],
    ['settings/customer_identity', { schemaVersion: 1, migrationCompleted: false }, 'IDENTITY_MARKER_NOT_READY'],
  ])('fails the sample check for an unready marker: %s', async (path, value, code) => {
    const f = fixture(); f.documents.set(path as string, value as Data);
    const report = await runProductionDataProbe(['--live'], f.options);
    expect(report.sampleChecksPassed).toBe(false); expect(report.errorCodes).toContain(code);
  });

  it.each([
    { emailVerified: false }, { disabled: true }, { email: '' }, { uid: 'different_private_user' },
  ])('requires verified, enabled Auth membership for the matching Admin: %j', async (change) => {
    const f = fixture(); f.authUsers.set(adminUid, { ...f.authUsers.get(adminUid)!, ...change });
    const report = await runProductionDataProbe(['--live'], f.options);
    expect(report.checks.activeVerifiedAdminFound).toBe(false);
    expect(report.errorCodes).toContain('ACTIVE_VERIFIED_ADMIN_NOT_FOUND_IN_SAMPLE');
  });

  it('requires a matching marker and ACTIVE super_admin profile before reading Auth', async () => {
    for (const changed of [{ role: 'executive_director' }, { status: 'LOCKED' }, { uid: 'different_private_user' }]) {
      const f = fixture(); f.documents.set(`users/${adminUid}`, { ...f.documents.get(`users/${adminUid}`), ...changed });
      const report = await runProductionDataProbe(['--live'], f.options);
      expect(report.checks.activeVerifiedAdminFound).toBe(false); expect(f.clients.getAuthUser).not.toHaveBeenCalled();
    }
    const f = fixture(); f.documents.set(`admins/${adminUid}`, { uid: 'different_private_user' });
    expect((await runProductionDataProbe(['--live'], f.options)).counts.validAdminMarkers).toBe(0);
    expect(f.clients.getAuthUser).not.toHaveBeenCalled();
  });

  it.each([
    { ownerId: 'wrong_private_owner' }, { schemaVersion: 1 }, { deleted: true }, { entityId: 'wrong_private_customer' }, { revision: 0 },
  ])('detects mismatched customer/claim metadata: %j', async (change) => {
    const f = fixture(); f.documents.set(customerPath, { ...f.documents.get(customerPath), ...change });
    const report = await runProductionDataProbe(['--live'], f.options);
    expect(report.checks.registrySampleConsistent).toBe(false); expect(report.errorCodes).toContain('REGISTRY_SAMPLE_INCONSISTENT');
  });

  it('checks normalized tax identity and rejects an invalid claim before using its document path', async () => {
    const f = fixture();
    const customer = f.documents.get(customerPath)!;
    f.documents.set(customerPath, { ...customer, payload: { ...(customer.payload as Data), taxCode: '0999999999' } });
    expect((await runProductionDataProbe(['--live'], f.options)).errorCodes).toContain('REGISTRY_SAMPLE_INCONSISTENT');
    const bad = fixture();
    bad.documents.set(`customer_tax_identities/${taxKey}`, { ...bad.documents.get(`customer_tax_identities/${taxKey}`), customerId: '../../private' });
    expect((await runProductionDataProbe(['--live'], bad.options)).errorCodes).toContain('REGISTRY_SAMPLE_INCONSISTENT');
    expect(bad.clients.getDocuments).toHaveBeenCalledTimes(2);
  });

  it('reports an empty registry as unverified instead of certifying it', async () => {
    const f = fixture(); f.documents.delete(`customer_tax_identities/${taxKey}`);
    const report = await runProductionDataProbe(['--live'], f.options);
    expect(report).toMatchObject({ code: 'REGISTRY_SAMPLE_EMPTY', sampleChecksPassed: false,
      checks: { registrySamplePresent: false, registrySampleConsistent: null }, counts: { registryClaimsSampled: 0 } });
  });

  it.each(['FIRESTORE', 'AUTH'])('redacts raw provider failures from %s', async (scope) => {
    const f = fixture();
    const error = Object.assign(new Error('Bearer credential-secret private-admin@example.test https://secret:password@example.test'), { code: 7 });
    if (scope === 'FIRESTORE') f.clients.getDocuments.mockRejectedValueOnce(error);
    else f.clients.getAuthUser.mockRejectedValueOnce(error);
    const report = await runProductionDataProbe(['--live'], f.options);
    expect(report.errorCodes).toContain(`${scope}_READ_PERMISSION_DENIED`);
    expect(JSON.stringify(report)).not.toMatch(/Bearer|credential-secret|private-admin|password|https:/);
    expect(f.clients.close).toHaveBeenCalledOnce();
  });

  it('bounds stalled reads and does not start more reads when the late result arrives', async () => {
    vi.useFakeTimers(); const f = fixture();
    let resolveRead!: (value: ProbeDocument[]) => void;
    f.clients.getDocuments.mockImplementationOnce(() => new Promise((resolve) => { resolveRead = resolve; }));
    const pending = runProductionDataProbe(['--live'], { ...f.options, timeoutMs: 25 });
    await vi.advanceTimersByTimeAsync(25);
    const report = await pending;
    expect(report.code).toBe('PROBE_TIMEOUT'); expect(report.sampleChecksPassed).toBe(false);
    expect(f.clients.close).toHaveBeenCalledOnce();
    const output = JSON.stringify(report);
    resolveRead([f.doc('settings/workspace_sync'), f.doc('settings/customer_identity')]);
    await vi.advanceTimersByTimeAsync(1);
    expect(f.clients.listDocuments).not.toHaveBeenCalled(); expect(JSON.stringify(report)).toBe(output);
  });
});
