import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'node:net';
import { loadRuntime, RotatingLog, supervise } from '../../../deploy/pc/windows-supervisor.mjs';

const temporary: string[] = [];
afterEach(() => { for (const folder of temporary.splice(0)) fs.rmSync(folder, { recursive: true, force: true }); });

function fixture(program = 'process.exit(0);') {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'srvn-pc-test-'));
  temporary.push(root);
  const appDir = path.join(root, 'app');
  const privateDir = path.join(root, 'private');
  const logDir = path.join(privateDir, 'logs');
  const filesDir = path.join(privateDir, 'files');
  fs.mkdirSync(path.join(appDir, 'dist'), { recursive: true });
  fs.mkdirSync(logDir, { recursive: true });
  fs.mkdirSync(filesDir);
  fs.writeFileSync(path.join(appDir, 'dist', 'index.html'), '<!doctype html><title>isolated test</title>');
  fs.writeFileSync(path.join(appDir, 'server.ts'), program);
  fs.writeFileSync(path.join(appDir, 'package.json'), '{"type":"module"}');
  fs.writeFileSync(path.join(appDir, 'firebase-applet-config.json'), JSON.stringify({ projectId: 'demo-srvn-pc', firestoreDatabaseId: '(default)' }));
  const credential = path.join(privateDir, 'credential.json');
  // No Firebase SDK or provider is used by the child fixture.
  fs.writeFileSync(credential, '{}');
  const envFile = path.join(privateDir, 'runtime.env');
  const contents = [
    'NODE_ENV=production', 'SRVN_LISTEN_HOST=127.0.0.1', 'PORT=38080',
    'APP_URL=https://srvn-pc.example.test', 'SESSION_SECRET=synthetic-test-session-value-never-used-for-a-real-service',
    `GOOGLE_APPLICATION_CREDENTIALS="${credential.replaceAll('\\', '/')}"`,
    `SRVN_FILES_DIR="${filesDir.replaceAll('\\', '/')}"`,
  ].join('\n');
  fs.writeFileSync(envFile, contents);
  return { root, appDir, privateDir, envFile, logDir, filesDir, contents };
}

function httpFixture(delayMs = 350) {
  const childFixture = new URL('../../../server/__tests__/fixtures/httpLifecycleChild.mjs', import.meta.url).href;
  const files = fixture(`import ${JSON.stringify(childFixture)};`);
  fs.writeFileSync(files.envFile, files.contents + `\nSRVN_LIFECYCLE_TEST_DELAY_MS=${delayMs}\n`);
  const runtime = loadRuntime(files, {});
  // Only the isolated child uses an OS-selected port; loadRuntime itself still
  // validates the explicit, unprivileged production port in its configuration.
  runtime.environment.PORT = '0';
  const readEvents = () => fs.readFileSync(path.join(files.logDir, 'stdout.log'), 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line));
  const ready = () => vi.waitFor(() => {
    const entry = readEvents().find((event) => event.kind === 'lifecycle-ready');
    if (!entry) throw new Error('Waiting for the isolated HTTP child');
    runtime.port = entry.port;
    return 'http://127.0.0.1:' + entry.port;
  }, { timeout: 3000 });
  return { files, runtime, readEvents, ready };
}

describe('PC runtime boundaries and process recovery', () => {
  it('requires an explicit production loopback configuration', () => {
    const files = fixture();
    const runtime = loadRuntime(files, {});
    expect(runtime.environment.NODE_ENV).toBe('production');
    fs.writeFileSync(files.envFile, files.contents.replace('127.0.0.1', '0.0.0.0'));
    expect(() => loadRuntime(files, {})).toThrow(/loopback/);
    fs.writeFileSync(files.envFile, files.contents.replace('NODE_ENV=production', 'NODE_ENV=development'));
    expect(() => loadRuntime(files, {})).toThrow(/production/);
  });
  it('rejects secrets or logs inside the downloadable application tree', () => {
    const files = fixture();
    const envFile = path.join(files.appDir, 'runtime.env');
    fs.copyFileSync(files.envFile, envFile);
    expect(() => loadRuntime({ ...files, envFile }, {})).toThrow(/outside/);
    expect(() => loadRuntime({ ...files, logDir: files.appDir }, {})).toThrow(/outside/);
  });
  it('keeps originals at the same private files path across release directories', () => {
    const files = fixture();
    const first = loadRuntime(files, {});
    const secondApp = path.join(files.root, 'release-2');
    fs.cpSync(files.appDir, secondApp, { recursive: true });
    const second = loadRuntime({ ...files, appDir: secondApp }, {});
    expect(first.filesDir).toBe(files.filesDir);
    expect(second.filesDir).toBe(first.filesDir);
  });
  it('refuses an inherited-only or noncanonical originals location', () => {
    const files = fixture();
    fs.writeFileSync(files.envFile, files.contents.split('\n').filter((line) => !line.startsWith('SRVN_FILES_DIR=')).join('\n'));
    expect(() => loadRuntime(files, { SRVN_FILES_DIR: files.filesDir })).toThrow(/absolute paths/);
    const other = path.join(files.root, 'other-files');
    fs.mkdirSync(other);
    fs.writeFileSync(files.envFile, files.contents.replace(files.filesDir.replaceAll('\\', '/'), other.replaceAll('\\', '/')));
    expect(() => loadRuntime(files, {})).toThrow(/private configuration files directory/);
  });
  it('refuses credentials in the writable originals directory', () => {
    const files = fixture();
    const unsafeCredential = path.join(files.filesDir, 'credential.json');
    fs.writeFileSync(unsafeCredential, '{}');
    fs.writeFileSync(files.envFile, files.contents.replace(path.join(files.privateDir, 'credential.json').replaceAll('\\', '/'), unsafeCredential.replaceAll('\\', '/')));
    expect(() => loadRuntime(files, {})).toThrow(/outside the writable/);
  });
  it('does not inherit execution injection, emulator configuration or expose private values on validation errors', () => {
    const files = fixture();
    expect(() => loadRuntime(files, { NODE_OPTIONS: '--inspect=0.0.0.0:9229' })).toThrow(/execution options/);
    expect(() => loadRuntime(files, { FIRESTORE_EMULATOR_HOST: '127.0.0.1:1234' })).toThrow(/validation failed/);
    fs.writeFileSync(files.envFile, files.contents.replace('synthetic-test-session-value-never-used-for-a-real-service', 'private-short-value'));
    try { loadRuntime(files, {}); throw new Error('Expected validation failure'); }
    catch (error) { expect(String(error)).not.toContain('private-short-value'); }
  });
  it.runIf(process.platform !== 'win32')('refuses symlinked private configuration paths', () => {
    const files = fixture();
    const alias = path.join(files.root, 'alias');
    fs.symlinkSync(files.privateDir, alias, 'dir');
    expect(() => loadRuntime({ ...files, envFile: path.join(alias, 'runtime.env') }, {})).toThrow(/symlinks or junctions/);
  });
  it.runIf(process.platform !== 'win32')('refuses a symlinked originals directory', () => {
    const files = fixture();
    const outside = path.join(files.root, 'outside-originals');
    fs.mkdirSync(outside);
    fs.rmdirSync(files.filesDir);
    fs.symlinkSync(outside, files.filesDir, 'dir');
    expect(() => loadRuntime(files, {})).toThrow(/symlinks or junctions/);
  });
  it('bounds logs across a long-running process and repeated starts', () => {
    const files = fixture();
    const filename = path.join(files.logDir, 'stdout.log');
    const first = new RotatingLog(filename, 32, 3);
    first.write(Buffer.alloc(1000, 120));
    const second = new RotatingLog(filename, 32, 3);
    second.write('tail');
    const logs = fs.readdirSync(files.logDir);
    expect(logs.length).toBeLessThanOrEqual(4);
    expect(logs.every((file) => fs.statSync(path.join(files.logDir, file)).size <= 32)).toBe(true);
    expect(fs.readFileSync(filename, 'utf8')).toContain('tail');
  });
  it('captures stdout/stderr and returns a child failure to Task Scheduler', async () => {
    const files = fixture("process.stdout.write('isolated stdout'); process.stderr.write('isolated stderr'); process.exitCode = 7;");
    expect(await supervise(loadRuntime(files, {}))).toBe(7);
    expect(fs.readFileSync(path.join(files.logDir, 'stdout.log'), 'utf8')).toBe('isolated stdout');
    expect(fs.readFileSync(path.join(files.logDir, 'stderr.log'), 'utf8')).toBe('isolated stderr');
    expect(fs.readFileSync(path.join(files.logDir, 'supervisor.log'), 'utf8').trim().split('\n')).toHaveLength(2);
  });
  it('requests recovery even when a server unexpectedly exits with zero', async () => {
    const files = fixture();
    expect(await supervise(loadRuntime(files, {}))).toBe(1);
  });
  it('does not mark an intentional supervisor stop as a failure', async () => {
    const files = fixture('setInterval(() => {}, 1000);');
    const controller = new AbortController();
    const result = supervise(loadRuntime(files, {}), { signal: controller.signal, shutdownTimeoutMs: 80, forceKillGraceMs: 80 });
    const timeout = setTimeout(() => controller.abort(), 100);
    try {
      expect(await result).toBe(0);
      expect(fs.readFileSync(path.join(files.logDir, 'supervisor.log'), 'utf8')).toContain('force-stopping');
    } finally { clearTimeout(timeout); }
  });
  it('stops an unresponsive process using only loopback health checks', async () => {
    const probe = createServer();
    await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
    const address = probe.address();
    if (!address || typeof address === 'string') throw new Error('Expected test TCP port');
    await new Promise<void>((resolve) => probe.close(() => resolve()));
    const files = fixture('setInterval(() => {}, 1000);');
    fs.writeFileSync(files.envFile, files.contents.replace('PORT=38080', `PORT=${address.port}`));
    expect(await supervise(loadRuntime(files, {}), { graceMs: 0, intervalMs: 30, healthTimeoutMs: 30, maxFailures: 1,
      shutdownTimeoutMs: 50, forceKillGraceMs: 50 })).toBe(1);
    expect(fs.readFileSync(path.join(files.logDir, 'supervisor.log'), 'utf8')).toContain('Local health check failed');
  });
  it('uses parent IPC to finish an active HTTP response before an intentional stop', async () => {
    const { files, runtime, readEvents, ready } = httpFixture();
    const controller = new AbortController();
    const result = supervise(runtime, { signal: controller.signal, shutdownTimeoutMs: 2000, forceKillGraceMs: 200 });
    try {
      const origin = await ready();
      const original = Buffer.from('Complete bytes through supervised shutdown\n');
      const response = fetch(origin + '/slow', { method: 'POST', body: original })
        .then(async (res) => ({ status: res.status, bytes: Buffer.from(await res.arrayBuffer()) }));
      await vi.waitFor(() => expect(readEvents().some((event) => event.kind === 'slow-started')).toBe(true));
      controller.abort();
      expect(await response).toEqual({ status: 200, bytes: original });
      expect(await result).toBe(0);
      const log = fs.readFileSync(path.join(files.logDir, 'supervisor.log'), 'utf8');
      expect(log).toContain('parent IPC');
      expect(log).not.toContain('force-stopping');
    } finally { controller.abort(); await result; }
  });
  it('drains active HTTP work before reporting a health failure for Task Scheduler recovery', async () => {
    const { files, runtime, readEvents, ready } = httpFixture(2000);
    const controller = new AbortController();
    const result = supervise(runtime, { signal: controller.signal, graceMs: 1000, intervalMs: 100, healthTimeoutMs: 100,
      maxFailures: 2, shutdownTimeoutMs: 2000, forceKillGraceMs: 200 });
    try {
      const origin = await ready();
      const original = Buffer.from('Finish the accepted request before health recovery\n');
      const response = fetch(origin + '/slow?unhealthy=1', { method: 'POST', body: original })
        .then(async (res) => ({ status: res.status, bytes: Buffer.from(await res.arrayBuffer()) }));
      await vi.waitFor(() => expect(readEvents().some((event) => event.kind === 'slow-started')).toBe(true));
      expect(await response).toEqual({ status: 200, bytes: original });
      expect(await result).toBe(1);
      const log = fs.readFileSync(path.join(files.logDir, 'supervisor.log'), 'utf8');
      expect(log).toContain('Local health check failed repeatedly');
      expect(log).toContain('parent IPC');
      expect(log).not.toContain('force-stopping');
    } finally { controller.abort(); await result; }
  });
});
