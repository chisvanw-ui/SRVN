import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'node:net';
import { loadRuntime, RotatingLog, supervise } from '../../../deploy/pc/windows-supervisor.mjs';

const temporary: string[] = [];
afterEach(() => { for (const folder of temporary.splice(0)) fs.rmSync(folder, { recursive: true, force: true }); });

function fixture(program = 'process.exit(0);') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'srvn-pc-test-'));
  temporary.push(root);
  const appDir = path.join(root, 'app');
  const privateDir = path.join(root, 'private');
  const logDir = path.join(privateDir, 'logs');
  fs.mkdirSync(path.join(appDir, 'dist'), { recursive: true });
  fs.mkdirSync(logDir, { recursive: true });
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
  ].join('\n');
  fs.writeFileSync(envFile, contents);
  return { root, appDir, privateDir, envFile, logDir, contents };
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
    const result = supervise(loadRuntime(files, {}), { signal: controller.signal });
    const timeout = setTimeout(() => controller.abort(), 100);
    try { expect(await result).toBe(0); } finally { clearTimeout(timeout); }
  });
  it('stops an unresponsive process using only loopback health checks', async () => {
    const probe = createServer();
    await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
    const address = probe.address();
    if (!address || typeof address === 'string') throw new Error('Expected test TCP port');
    await new Promise<void>((resolve) => probe.close(() => resolve()));
    const files = fixture('setInterval(() => {}, 1000);');
    fs.writeFileSync(files.envFile, files.contents.replace('PORT=38080', `PORT=${address.port}`));
    expect(await supervise(loadRuntime(files, {}), { graceMs: 0, intervalMs: 30, healthTimeoutMs: 30, maxFailures: 1 })).toBe(1);
    expect(fs.readFileSync(path.join(files.logDir, 'supervisor.log'), 'utf8')).toContain('Local health check failed');
  });
});
