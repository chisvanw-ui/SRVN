import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { parseEnv } from 'node:util';
import { pathToFileURL } from 'node:url';
import { validateProductionEnvironment } from '../../scripts/check-production-env.mjs';
import { HTTP_DRAIN_TIMEOUT_MS, SHUTDOWN_IPC_TYPE } from '../../server/httpLifecycle.ts';

function realPath(input, directory) {
  if (!path.isAbsolute(input)) throw new Error('Use absolute paths for the PC runtime.');
  const resolved = path.resolve(input);
  const actual = fs.realpathSync(resolved);
  const normalize = (value) => process.platform === 'win32' ? value.toLowerCase() : value;
  if (normalize(actual) !== normalize(resolved)) throw new Error('Runtime paths must not contain symlinks or junctions.');
  const stat = fs.lstatSync(resolved);
  if (stat.isSymbolicLink() || (directory ? !stat.isDirectory() : !stat.isFile())) throw new Error('Unexpected runtime file type.');
  for (let cursor = resolved; ; cursor = path.dirname(cursor)) {
    if (fs.lstatSync(cursor).isSymbolicLink()) throw new Error('Runtime paths must not contain symlinks or junctions.');
    if (path.dirname(cursor) === cursor) break;
  }
  return actual;
}

function isInside(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

export function loadRuntime({ appDir, envFile, logDir }, inherited = process.env) {
  appDir = realPath(appDir, true);
  envFile = realPath(envFile, false);
  logDir = realPath(logDir, true);
  if (isInside(appDir, envFile) || isInside(appDir, logDir)) throw new Error('Keep secrets and logs outside the application directory.');
  const serverFile = realPath(path.join(appDir, 'server.ts'), false);
  realPath(path.join(appDir, 'dist', 'index.html'), false);
  const firebase = JSON.parse(fs.readFileSync(realPath(path.join(appDir, 'firebase-applet-config.json'), false), 'utf8'));
  const fileEnvironment = parseEnv(fs.readFileSync(envFile, 'utf8'));
  const environment = { ...inherited, ...fileEnvironment };
  if (fileEnvironment.NODE_ENV !== 'production' || fileEnvironment.SRVN_LISTEN_HOST !== '127.0.0.1') {
    throw new Error('The Windows runtime requires production mode and the loopback listener.');
  }
  if (environment.NODE_OPTIONS || environment.NODE_PATH || environment.SSLKEYLOGFILE || environment.NODE_TLS_REJECT_UNAUTHORIZED === '0') {
    throw new Error('Remove custom Node execution options and TLS overrides from the service environment.');
  }
  const port = Number(fileEnvironment.PORT);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Use an explicit unprivileged local TCP port.');
  const filesDir = realPath(fileEnvironment.SRVN_FILES_DIR || '', true);
  const expectedFilesDir = path.join(path.dirname(envFile), 'files');
  const normalize = (value) => process.platform === 'win32' ? value.toLowerCase() : value;
  if (normalize(filesDir) !== normalize(expectedFilesDir) || isInside(appDir, filesDir) || isInside(filesDir, appDir)
      || isInside(logDir, filesDir) || isInside(filesDir, logDir)) {
    throw new Error('SRVN_FILES_DIR must be the private configuration files directory, separate from the release and logs.');
  }
  const problems = validateProductionEnvironment(environment, firebase, appDir);
  if (problems.length) throw new Error('Production environment validation failed. Run the production preflight without printing private values.');
  const credentialFile = realPath(environment.GOOGLE_APPLICATION_CREDENTIALS || '', false);
  if (isInside(appDir, credentialFile)) throw new Error('Keep Firebase Admin credentials outside the application directory.');
  if (isInside(filesDir, credentialFile) || isInside(filesDir, envFile)) throw new Error('Keep runtime secrets outside the writable original-files directory.');
  return { appDir, envFile, logDir, filesDir, serverFile, environment, port };
}

export class RotatingLog {
  constructor(filename, maxBytes = 2 * 1024 * 1024, copies = 3) {
    if (!Number.isInteger(maxBytes) || maxBytes < 1 || !Number.isInteger(copies) || copies < 1 || copies > 10) throw new Error('Invalid log bounds.');
    this.filename = filename;
    this.maxBytes = maxBytes;
    this.copies = copies;
    this.checkFiles();
    this.size = fs.existsSync(filename) ? fs.statSync(filename).size : 0;
    if (this.size >= maxBytes) this.rotate();
  }
  checkFiles() {
    for (let index = 0; index <= this.copies; index++) {
      const filename = index ? `${this.filename}.${index}` : this.filename;
      try {
        const stat = fs.lstatSync(filename);
        if (stat.isSymbolicLink() || !stat.isFile()) throw new Error('Unsafe log file.');
      } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
  }
  rotate() {
    this.checkFiles();
    fs.rmSync(`${this.filename}.${this.copies}`, { force: true });
    for (let index = this.copies - 1; index >= 1; index--) {
      if (fs.existsSync(`${this.filename}.${index}`)) fs.renameSync(`${this.filename}.${index}`, `${this.filename}.${index + 1}`);
    }
    if (fs.existsSync(this.filename)) fs.renameSync(this.filename, `${this.filename}.1`);
    this.size = 0;
  }
  write(value) {
    this.checkFiles();
    let data = Buffer.isBuffer(value) ? value : Buffer.from(value);
    while (data.length) {
      if (this.size >= this.maxBytes) this.rotate();
      const count = Math.min(data.length, this.maxBytes - this.size);
      fs.appendFileSync(this.filename, data.subarray(0, count), { mode: 0o600 });
      this.size += count;
      data = data.subarray(count);
    }
  }
}

// The task owns process restart; this supervisor returns a failure code if the
// child exits unexpectedly or stops answering health checks. No Firebase writes.
/**
 * @param {ReturnType<typeof loadRuntime>} runtime
 * @param {{signal?: AbortSignal, graceMs?: number, intervalMs?: number, healthTimeoutMs?: number, maxFailures?: number, shutdownTimeoutMs?: number, forceKillGraceMs?: number}} [options]
 */
export async function supervise(runtime, { signal, graceMs = 120_000, intervalMs = 30_000, healthTimeoutMs = 5_000, maxFailures = 3,
  shutdownTimeoutMs = HTTP_DRAIN_TIMEOUT_MS, forceKillGraceMs = 5_000 } = {}) {
  if (!Number.isSafeInteger(shutdownTimeoutMs) || shutdownTimeoutMs < 1 || shutdownTimeoutMs > HTTP_DRAIN_TIMEOUT_MS
    || !Number.isSafeInteger(forceKillGraceMs) || forceKillGraceMs < 1 || forceKillGraceMs > 5_000) {
    throw new Error('Invalid supervisor shutdown deadline.');
  }
  const stdout = new RotatingLog(path.join(runtime.logDir, 'stdout.log'));
  const stderr = new RotatingLog(path.join(runtime.logDir, 'stderr.log'));
  const events = new RotatingLog(path.join(runtime.logDir, 'supervisor.log'), 1024 * 1024, 2);
  const event = (value) => events.write(`${new Date().toISOString()} ${value}\n`);
  if (signal?.aborted) return 0;
  event('Starting the local Sunrise process.');
  const child = spawn(process.execPath, [`--env-file=${runtime.envFile}`, runtime.serverFile], {
    cwd: runtime.appDir, env: runtime.environment, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe', 'ipc'], shell: false,
  });
  let stopped = false;
  let failed = false;
  let checking = false;
  let failures = 0;
  let terminating = false;
  let killTimer;
  const startedAt = Date.now();
  const healthController = new AbortController();
  const terminate = () => {
    if (terminating) return;
    terminating = true;
    healthController.abort();
    try { event('Requesting bounded HTTP drain through the parent IPC channel.'); } catch { /* Still stop. */ }
    killTimer = setTimeout(() => {
      try { event('HTTP shutdown deadline expired; force-stopping the local process.'); } catch { /* Still stop. */ }
      child.kill('SIGKILL');
      child.stdout.destroy();
      child.stderr.destroy();
    }, shutdownTimeoutMs + forceKillGraceMs);
    killTimer.unref();
    if (child.connected) {
      child.send({ type: SHUTDOWN_IPC_TYPE, timeoutMs: shutdownTimeoutMs }, (error) => {
        if (error) { try { event('The child IPC shutdown request could not be delivered; awaiting the force-stop deadline.'); } catch { /* Still stop. */ } }
      });
    }
  };
  const onStop = () => { stopped = true; terminate(); };
  signal?.addEventListener('abort', onStop, { once: true });
  const handleLog = (log, chunk) => {
    try { log.write(chunk); }
    catch { failed = true; terminate(); }
  };
  child.stdout.on('data', (chunk) => handleLog(stdout, chunk));
  child.stderr.on('data', (chunk) => handleLog(stderr, chunk));
  const timer = setInterval(async () => {
    if (checking || stopped || failed || terminating || Date.now() - startedAt < graceMs) return;
    checking = true;
    try {
      const response = await fetch(`http://127.0.0.1:${runtime.port}/api/health`, {
        signal: AbortSignal.any([healthController.signal, AbortSignal.timeout(healthTimeoutMs)]),
        redirect: 'error',
      });
      await response.body?.cancel();
      if (!response.ok) throw new Error('Unhealthy');
      failures = 0;
    } catch {
      if (!stopped && !healthController.signal.aborted && ++failures >= maxFailures) {
        failed = true;
        try { event('Local health check failed repeatedly; stopping for Task Scheduler recovery.'); } catch { /* Still stop. */ }
        terminate();
      }
    } finally { checking = false; }
  }, intervalMs);
  timer.unref();
  return await new Promise((resolve) => {
    let completed = false;
    let exited = false;
    let exitCode = null;
    const finish = (code) => {
      if (completed) return;
      completed = true;
      clearInterval(timer);
      clearTimeout(killTimer);
      healthController.abort();
      signal?.removeEventListener('abort', onStop);
      const result = stopped ? 0 : failed || code === 0 || code === null ? 1 : code;
      try { event(`Local Sunrise process stopped; supervisor exit code ${result}.`); } catch { /* Preserve exit status. */ }
      resolve(result);
    };
    // IPC disconnect can suppress ChildProcess's aggregate close event on some
    // Node builds. Wait for the process and both captured pipes explicitly too.
    const finishAfterOutput = () => {
      if (exited && child.stdout.destroyed && child.stderr.destroyed) finish(exitCode);
    };
    child.once('exit', (code) => { exited = true; exitCode = code; finishAfterOutput(); });
    child.stdout.once('close', finishAfterOutput);
    child.stderr.once('close', finishAfterOutput);
    child.once('error', () => { failed = true; finish(1); });
    child.once('close', finish);
  });
}

function argumentsFrom(argv) {
  const args = {};
  const allowed = { '--app-dir': 'appDir', '--env-file': 'envFile', '--log-dir': 'logDir' };
  for (let index = 0; index < argv.length; index += 2) {
    const key = allowed[argv[index]];
    if (!key || args[key] || !argv[index + 1]) throw new Error('Invalid supervisor arguments.');
    args[key] = argv[index + 1];
  }
  if (Object.keys(args).length !== 3) throw new Error('Specify --app-dir, --env-file and --log-dir.');
  return args;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const controller = new AbortController();
  process.on('SIGINT', () => controller.abort());
  process.on('SIGTERM', () => controller.abort());
  try {
    const runtime = loadRuntime(argumentsFrom(process.argv.slice(2)));
    process.exitCode = await supervise(runtime, { signal: controller.signal });
  } catch {
    console.error('Sunrise PC startup failed. Verify Node 24, private paths, permissions, the production configuration and the built application.');
    process.exitCode = 2;
  }
}
