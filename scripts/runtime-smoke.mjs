import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { cp, lstat, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repository = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const reportPath = path.join(repository, 'test-results/runtime-smoke.json');
const ciArguments = ['ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund'];
const children = new Set();
let interrupted = false;

function inside(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

function digest(bytes) { return createHash('sha256').update(bytes).digest('hex'); }

// Deliberately supports the Dockerfile's current, simple COPY form. An unknown
// stage, variable, glob or instruction fails instead of silently testing a
// different filesystem after the Dockerfile changes.
export function runtimeCopyPlan(dockerfile) {
  const stages = new Map();
  let stage;
  for (const raw of dockerfile.replace(/\\\r?\n/g, ' ').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const from = /^FROM\s+(\S+)\s+AS\s+(\S+)$/i.exec(line);
    if (from) { stage = { base: from[1], workdir: '/', copies: [], runs: [] }; stages.set(from[2], stage); continue; }
    if (!stage) throw new Error('Unsupported Dockerfile stage declaration.');
    if (/^WORKDIR\s/i.test(line)) { stage.workdir = path.posix.resolve(stage.workdir, line.slice(8).trim()); continue; }
    if (/^RUN\s/i.test(line)) stage.runs.push(line.slice(4));
    if (!/^COPY\s/i.test(line)) continue;
    const tokens = line.slice(5).trim().split(/\s+/);
    let fromStage = null;
    while (tokens[0]?.startsWith('--')) {
      const flag = tokens.shift();
      if (flag.startsWith('--from=')) fromStage = flag.slice(7);
      else if (!/^--chown=[\w:-]+$/.test(flag)) throw new Error('Update runtime smoke for the new Docker COPY flag.');
    }
    if (tokens.length < 2 || tokens.some((token) => /[\[\]"'${}*?]/.test(token))) throw new Error('Update runtime smoke for the new Docker COPY syntax.');
    stage.copies.push({ from: fromStage, sources: tokens.slice(0, -1), destination: tokens.at(-1), workdir: stage.workdir });
  }
  const runtime = stages.get('runtime');
  const build = stages.get('build');
  assert.ok(runtime && build, 'Dockerfile needs named build/runtime stages.');
  assert.match(runtime.base, /^node:24(?:-|$)/, 'Runtime smoke requires the same Node 24 major as Docker.');
  assert.ok(runtime.runs.some((run) => run.startsWith(`npm ${ciArguments.join(' ')}`)), 'Update runtime smoke if Docker production npm ci flags change.');
  return runtime.copies.map((copy) => {
    assert.ok(copy.from === null || copy.from === 'build', 'Only context/build COPY sources have a local counterpart.');
    const sourceRoot = copy.from ? build.workdir : '/';
    return {
      from: copy.from || 'context',
      sources: copy.sources.map((source) => {
        const sourcePath = path.posix.resolve(sourceRoot, source);
        const relative = path.posix.relative(sourceRoot, sourcePath);
        assert.ok(relative && !relative.startsWith('../'), 'COPY source escapes its stage root.');
        return relative;
      }),
      destination: path.posix.relative(runtime.workdir, path.posix.resolve(copy.workdir, copy.destination)),
      directoryTarget: copy.destination.endsWith('/') || copy.sources.length > 1,
    };
  });
}

async function stageRuntime(plan, runtimeRoot) {
  for (const instruction of plan) {
    const destination = path.resolve(runtimeRoot, instruction.destination);
    assert.ok(inside(runtimeRoot, destination), 'COPY destination escapes the runtime root.');
    for (const source of instruction.sources) {
      const fullSource = path.resolve(repository, source);
      assert.ok(inside(repository, fullSource), 'COPY source escapes the repository.');
      const info = await lstat(fullSource).catch(() => null);
      assert.ok(info, `Missing Docker COPY input ${source}; run the source packaging and frontend build first.`);
      assert.equal(info.isSymbolicLink(), false, `Refusing a symlink Docker COPY source: ${source}`);
      const target = !info.isDirectory() && instruction.directoryTarget ? path.join(destination, path.basename(source)) : destination;
      await mkdir(path.dirname(target), { recursive: true });
      await cp(fullSource, target, {
        recursive: true,
        filter: async (candidate) => {
          const metadata = await lstat(candidate);
          assert.equal(metadata.isSymbolicLink(), false, 'Runtime smoke requires regular COPY inputs, not links into the dev workspace.');
          return true;
        },
      });
    }
  }
  assert.equal(await lstat(path.join(runtimeRoot, 'node_modules')).catch(() => null), null, 'Dependencies must be installed fresh, never copied from dev.');
  assert.equal(await lstat(path.join(runtimeRoot, '.env')).catch(() => null), null, 'Runtime smoke must not load a real .env file.');
}

function installEnvironment() {
  // Keep npm registry/proxy/CA settings needed for dependency installation only.
  // The application receives a separate, explicit fixture environment below.
  const allowed = /^(PATH|PATHEXT|HOME|USERPROFILE|SYSTEMROOT|COMSPEC|TEMP|TMP|TMPDIR|LANG|LC_ALL|CI|HTTP_PROXY|HTTPS_PROXY|ALL_PROXY|NO_PROXY|SSL_CERT_FILE|SSL_CERT_DIR|NODE_EXTRA_CA_CERTS|NODE_USE_SYSTEM_CA|NODE_USE_ENV_PROXY|NPM_TOKEN|NODE_AUTH_TOKEN|NPM_CONFIG_.*)$/i;
  return { ...Object.fromEntries(Object.entries(process.env).filter(([key]) => allowed.test(key))), NODE_ENV: 'production', NODE_OPTIONS: '', NODE_PATH: '' };
}

function redact(text, env) {
  let result = text.replace(/(https?:\/\/)[^\s/@]+:[^\s/@]+@/gi, '$1[redacted]@');
  for (const [key, value] of Object.entries(env)) if (/TOKEN|PASSWORD|SECRET|AUTH|PASS(?:WORD)?$/i.test(key) && value?.length >= 4) result = result.split(value).join('[redacted]');
  return result;
}

function launch(args, { cwd, env, timeoutMs = 30_000 } = {}) {
  assert.equal(interrupted, false, 'Runtime verification was interrupted.');
  const child = spawn(process.execPath, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
  children.add(child);
  let output = '';
  const capture = (data) => { output = (output + data.toString()).slice(-16_000); };
  child.stdout.on('data', capture);
  child.stderr.on('data', capture);
  const timer = timeoutMs ? setTimeout(() => child.kill('SIGKILL'), timeoutMs) : null;
  const done = new Promise((resolve) => {
    const finish = (code, signal, error) => {
      if (timer) clearTimeout(timer);
      children.delete(child);
      resolve({ code, signal, output: redact(output, env), error });
    };
    child.once('error', (error) => finish(null, null, error.message));
    child.once('close', (code, signal) => finish(code, signal));
  });
  return { child, done, output: () => redact(output, env) };
}

async function run(args, options, expectedExit = 0) {
  const result = await launch(args, options).done;
  assert.equal(result.code, expectedExit, `Child command failed (${result.signal || result.error || result.code}):\n${result.output}`);
  return result.output;
}

async function npmCli() {
  const bin = path.dirname(process.execPath);
  for (const candidate of [process.env.npm_execpath, path.join(bin, 'npm'), path.join(bin, '../lib/node_modules/npm/bin/npm-cli.js'), path.join(bin, 'node_modules/npm/bin/npm-cli.js')].filter(Boolean)) {
    const resolved = await realpath(candidate).catch(() => null);
    if (resolved?.endsWith('npm-cli.js') && !inside(path.join(repository, 'node_modules'), resolved)) return resolved;
  }
  throw new Error('Use a Node.js 24 installation with npm available alongside it.');
}

async function events(file) {
  return (await readFile(file, 'utf8').catch(() => '')).split('\n').filter(Boolean).map((line) => JSON.parse(line));
}

function waitForListener(processInfo) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Runtime did not listen within 20 seconds.\n${processInfo.output()}`)), 20_000);
    processInfo.child.on('message', (message) => {
      if (message?.kind === 'runtime-smoke-listening' && Number.isInteger(message.port) && message.port > 0) { clearTimeout(timer); resolve(message); }
    });
    void processInfo.done.then((result) => { clearTimeout(timer); reject(new Error(`Runtime exited before listening.\n${result.output}`)); });
  });
}

async function stop(processInfo) {
  if (processInfo.child.exitCode !== null || processInfo.child.signalCode !== null) return processInfo.done;
  processInfo.child.kill('SIGTERM');
  const timer = setTimeout(() => processInfo.child.kill('SIGKILL'), 5000);
  try { return await processInfo.done; } finally { clearTimeout(timer); }
}

export async function main() {
  assert.equal(Number(process.versions.node.split('.')[0]), 24, 'Run this check with the supported Node.js 24 runtime.');
  await rm(reportPath, { force: true }); // A failed run must not leave a stale PASS report.
  const startedAt = Date.now();
  const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), 'srvn-runtime-'));
  assert.equal(inside(repository, temporaryRoot), false, 'Runtime fixture must be outside the development repository.');
  const runtimeRoot = path.join(temporaryRoot, 'app');
  const controlRoot = path.join(temporaryRoot, 'checks');
  const interrupt = () => { interrupted = true; for (const child of children) child.kill('SIGKILL'); };
  process.once('SIGINT', interrupt);
  process.once('SIGTERM', interrupt);
  let server;
  try {
    await mkdir(runtimeRoot);
    await mkdir(controlRoot);
    const dockerfile = await readFile(path.join(repository, 'Dockerfile'));
    const lockBytes = await readFile(path.join(repository, 'package-lock.json'));
    const plan = runtimeCopyPlan(dockerfile.toString());
    await stageRuntime(plan, runtimeRoot);
    // Use an explicit demo target in this isolated copy, matching the fixture backend.
    // The repository config and built frontend remain untouched; outbound traffic is blocked.
    const fixtureConfigPath = path.join(runtimeRoot, 'firebase-applet-config.json');
    const fixtureConfig = JSON.parse(await readFile(fixtureConfigPath, 'utf8'));
    await writeFile(fixtureConfigPath, JSON.stringify({ ...fixtureConfig, projectId: 'demo-srvn-runtime', firestoreDatabaseId: '(default)' }));
    const packageJson = JSON.parse(await readFile(path.join(runtimeRoot, 'package.json'), 'utf8'));
    assert.equal(packageJson.scripts.prestart, 'node scripts/check-production-env.mjs', 'Follow the updated production prestart command.');
    assert.equal(packageJson.scripts.start, 'node server.ts', 'Follow the updated production entry point.');
    const npm = await npmCli();
    const npmEnv = installEnvironment();
    const npmVersion = (await run([npm, '--version'], { cwd: runtimeRoot, env: npmEnv })).trim().split('\n').at(-1);
    console.log(`Runtime smoke: installing fresh production dependencies with npm ${npmVersion}; no dev node_modules copy.`);
    await run([npm, ...ciArguments], { cwd: runtimeRoot, env: npmEnv, timeoutMs: 300_000 });
    assert.deepEqual(await readFile(path.join(runtimeRoot, 'package-lock.json')), lockBytes, 'npm ci must not rewrite the lockfile.');
    const lockedPackages = Object.entries(JSON.parse(lockBytes).packages).filter(([location]) => location.startsWith('node_modules/'));
    const installed = await Promise.all(lockedPackages.map(async ([location, metadata]) => ({ location, metadata, exists: Boolean(await lstat(path.join(runtimeRoot, location, 'package.json')).catch(() => null)) })));
    const unexpectedDev = installed.filter((entry) => entry.exists && entry.metadata.dev === true).map((entry) => entry.location);
    assert.deepEqual(unexpectedDev, [], 'A dependency marked dev-only in the lockfile was installed.');

    const guard = path.join(controlRoot, 'runtime-smoke-guard.mjs');
    await cp(path.join(repository, 'scripts/runtime-smoke-guard.mjs'), guard);
    const nodeFlags = ['--permission', `--allow-fs-read=${temporaryRoot}`, `--allow-fs-write=${controlRoot}`, '--no-global-search-paths', '--import', pathToFileURL(guard).href];
    const privateFilesFixture = path.join(controlRoot, 'files');
    await mkdir(privateFilesFixture);
    const fixtureEnv = {
      NODE_ENV: 'production', PORT: '0', APP_URL: 'https://srvn-runtime.example.test',
      SESSION_SECRET: randomBytes(32).toString('base64url'), ENABLE_QA_LOGIN: 'false',
      FIREBASE_PROJECT_ID: 'demo-srvn-runtime', FIRESTORE_DATABASE_ID: '(default)',
      SRVN_FILES_DIR: privateFilesFixture,
      NODE_OPTIONS: '', NODE_PATH: '', SRVN_RUNTIME_ROOT: runtimeRoot, SRVN_RUNTIME_CONTROL: controlRoot,
      ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
    };
    const envFor = (label, extra = {}) => ({ ...fixtureEnv, SRVN_RUNTIME_EVIDENCE: path.join(controlRoot, `${label}.ndjson`), ...extra });
    const preflight = await run([...nodeFlags, 'scripts/check-production-env.mjs'], { cwd: runtimeRoot, env: envFor('preflight') });
    assert.match(preflight, /Production environment structure validated/);
    const rejected = await run([...nodeFlags, 'scripts/check-production-env.mjs'], { cwd: runtimeRoot, env: envFor('invalid-preflight', { ENABLE_QA_LOGIN: 'true', QA_DEMO_PASSWORD: 'fixture-only-disabled-in-production', FIRESTORE_EMULATOR_HOST: '127.0.0.1:9' }) }, 1);
    assert.match(rejected, /Remove QA credentials/);
    assert.match(rejected, /Emulator endpoints must not be set/);
    const directRejected = await run([...nodeFlags, 'server.ts'], {
      cwd: runtimeRoot, env: envFor('invalid-direct-start', { SESSION_SECRET: '' }),
    }, 1);
    assert.match(directRejected, /Sunrise server failed to start/);
    assert.equal((await events(path.join(controlRoot, 'invalid-direct-start.ndjson'))).some((event) => event.event === 'server-listening'), false,
      'Direct production startup must reject invalid configuration before opening a socket.');

    const outside = path.join(temporaryRoot, 'outside-runtime.mjs');
    await writeFile(outside, 'throw new Error("An outside-runtime module must never execute");\n');
    const probe = path.join(controlRoot, 'guard-probe.mjs');
    await writeFile(probe, `import assert from 'node:assert/strict';\nimport net from 'node:net';\nimport dns from 'node:dns';\nimport http from 'node:http';\nawait assert.rejects(fetch('https://runtime-smoke.invalid'), { code: 'RUNTIME_NETWORK_BLOCKED' });\nassert.throws(() => net.connect(9, '127.0.0.1'), { code: 'RUNTIME_NETWORK_BLOCKED' });\nassert.throws(() => dns.lookup('runtime-smoke.invalid', () => {}), { code: 'RUNTIME_NETWORK_BLOCKED' });\nawait assert.rejects(import(${JSON.stringify(pathToFileURL(outside).href)}), { code: 'RUNTIME_MODULE_ESCAPE' });\nconst listener = http.createServer();\nawait new Promise((resolve, reject) => { listener.once('error', reject); listener.listen(0, '0.0.0.0', () => listener.close(resolve)); });\n`);
    await run([...nodeFlags, probe], { cwd: runtimeRoot, env: envFor('guard-probe') });
    const guardEvents = await events(path.join(controlRoot, 'guard-probe.ndjson'));
    assert.equal(guardEvents.filter((event) => event.event === 'network-blocked').length, 3);
    assert.equal(guardEvents.filter((event) => event.event === 'module-blocked').length, 1);

    console.log('Runtime smoke: production preflight passed; networking and external-module guards verified. Starting node server.ts.');
    server = launch([...nodeFlags, 'server.ts'], { cwd: runtimeRoot, env: envFor('application'), timeoutMs: 0 });
    let listening;
    try { listening = await waitForListener(server); }
    catch (error) {
      const blocked = (await events(path.join(controlRoot, 'application.ndjson'))).filter((event) => ['network-blocked', 'module-blocked'].includes(event.event));
      throw new Error(`${error.message}${blocked.length ? `\nGuard events: ${JSON.stringify(blocked)}` : ''}`);
    }
    assert.equal(listening.address, '0.0.0.0', 'The default container listener must remain compatible.');
    const origin = `http://127.0.0.1:${listening.port}`;
    const checks = [];
    async function request(method, route, status, type) {
      const url = new URL(route, origin);
      assert.equal(url.origin, origin, 'HTTP probes must stay on the isolated loopback server.');
      const response = await fetch(url, { method, redirect: 'error', signal: AbortSignal.timeout(5000), ...(method === 'POST' ? { headers: { 'Content-Type': 'application/json' }, body: '{}' } : {}) });
      assert.equal(response.status, status, `${method} ${route}`);
      assert.match(response.headers.get('content-type') || '', type, `${route} MIME type`);
      if (route.startsWith('/api/')) assert.equal(response.headers.get('cache-control'), 'no-store', `${route} cache policy`);
      checks.push({ method, path: route, status });
      return response;
    }
    const health = await (await request('GET', '/api/health', 200, /json/)).json();
    assert.equal(health.status, 'ok');
    assert.equal(health.geminiConfigured, false);
    for (const [method, route] of [
      ['POST', '/api/ai/assist'], ['POST', '/api/ai/parse-pricing-message'], ['POST', '/api/ai/parse-quote-file'],
      ['GET', '/api/schedules/status'], ['POST', '/api/schedules/search'], ['POST', '/api/tracking/vessel'], ['POST', '/api/tracking/cargo'],
      ['GET', '/api/email/status'], ['POST', '/api/email/send'], ['GET', '/api/email/deliveries/runtime-key-12345678'],
      ['POST', '/api/invites/nonexistent/send'], ['GET', '/api/connect/state'], ['GET', '/api/connect/stream'], ['POST', '/api/connect/ai'],
      ['POST', '/api/crm/tax-check'], ['POST', '/api/crm/customers'], ['GET', '/api/crm/customers/nonexistent/summary'],
      ['PATCH', '/api/crm/customers/nonexistent/identity'], ['POST', '/api/crm/customers/nonexistent/reassign'],
      ['GET', '/api/crm/requests'], ['POST', '/api/crm/requests'],
      ['POST', '/api/crm/requests/nonexistent/respond'], ['POST', '/api/crm/requests/nonexistent/approve'],
    ]) await (await request(method, route, 401, /json/)).arrayBuffer();
    for (const route of ['/api/auth/login', '/api/auth/preview-token']) await (await request('POST', route, 403, /json/)).arrayBuffer();
    await (await request('GET', '/api/runtime-smoke-unknown', 404, /json/)).arrayBuffer();
    const html = await (await request('GET', '/', 200, /html/)).text();
    for (const [route, type] of [
      ['/manifest.webmanifest', /manifest\+json|json/], ['/sw.js', /javascript/], ['/pwa-192x192.png', /image\/png/],
      ['/src/assets/images/auth_hero_spring_1797578821435.jpg', /image\/jpeg/],
    ]) {
      const body = Buffer.from(await (await request('GET', route, 200, type)).arrayBuffer());
      assert.deepEqual(body, await readFile(path.join(runtimeRoot, 'dist', route.slice(1))), `Served bytes must come from the copied dist: ${route}`);
    }
    const entryScript = /<script\b[^>]*\bsrc="([^"]+)"/i.exec(html)?.[1];
    assert.ok(entryScript, 'Built HTML must reference a bundled script.');
    await (await request('GET', entryScript, 200, /javascript/)).arrayBuffer();
    for (const filename of ['sunrise-business-os-code-only.zip', 'sunrise-business-os-full-source.zip']) {
      const response = await request('HEAD', `/downloads/${filename}`, 401, /json/);
      assert.match(response.headers.get('cache-control') || '', /private.*no-store/);
      assert.match(response.headers.get('vary') || '', /Authorization/i);
    }
    const stopped = await stop(server);
    assert.ok(stopped.code === 0 || stopped.signal === 'SIGTERM', `Production server exited unexpectedly: ${stopped.output}`);
    server = null;
    // Exercise the actual PC entry point binding, not only the supervisor fixture.
    server = launch([...nodeFlags, 'server.ts'], { cwd: runtimeRoot, env: envFor('loopback-application', { SRVN_LISTEN_HOST: '127.0.0.1' }), timeoutMs: 0 });
    const loopbackListener = await waitForListener(server);
    assert.equal(loopbackListener.address, '127.0.0.1', 'PC hosting must bind only to loopback.');
    const loopbackHealth = await fetch(`http://127.0.0.1:${loopbackListener.port}/api/health`, { redirect: 'error', signal: AbortSignal.timeout(5000) });
    assert.equal(loopbackHealth.status, 200);
    assert.equal((await loopbackHealth.json()).status, 'ok');
    checks.push({ method: 'GET', path: '/api/health', status: 200, listener: '127.0.0.1' });
    await stop(server);
    server = null;
    const observed = (await Promise.all(['preflight', 'invalid-preflight', 'invalid-direct-start', 'application', 'loopback-application'].map((label) => events(path.join(controlRoot, `${label}.ndjson`))))).flat();
    assert.equal(observed.filter((event) => event.event === 'guard-ready').length, 5, 'Every application/preflight process must load the guard.');
    assert.deepEqual(observed.filter((event) => ['network-blocked', 'module-blocked'].includes(event.event)), [], 'Application code attempted an outbound request or escaped the staged runtime.');
    const modules = [...new Set(observed.filter((event) => event.event === 'module').map((event) => event.path))];
    assert.ok(modules.some((entry) => entry.startsWith('node_modules/express/')), 'Verify that real installed production dependencies were loaded.');
    assert.ok(modules.includes('server.ts'), 'The production server.ts entry point must execute.');
    const report = {
      status: 'PASS', checkedAt: new Date().toISOString(), node: process.version, npm: npmVersion,
      verification: 'isolated-production-dependencies-not-docker', dockerTested: false,
      dockerfileSha256: digest(dockerfile), packageLockSha256: digest(lockBytes),
      npmCommand: `npm ${ciArguments.join(' ')}`, runtimeCopies: plan,
      installedLockedPackages: installed.filter((entry) => entry.exists).length, devOnlyPackagesInstalled: unexpectedDev,
      loadedModuleFiles: modules.length, productionDependencyModuleFiles: modules.filter((entry) => entry.startsWith('node_modules/')).length,
      preflightChecks: 3, guardChecks: 5, applicationOutboundAttempts: 0, moduleEscapes: 0,
      listenerChecks: ['0.0.0.0 default for containers', '127.0.0.1 explicit for PC'],
      fixtureConfigOverrides: ['projectId=demo-srvn-runtime', 'firestoreDatabaseId=(default)'],
      httpChecks: checks, durationMs: Date.now() - startedAt,
      limitations: ['No Docker image build/run or container USER/OS verification.', 'No live Firebase/ADC/SMTP/Gemini requests, valid-token flows or Enterprise database checks.', 'Consumes the existing dist build; does not execute the frontend or prove ZIP source freshness.'],
    };
    assert.equal(interrupted, false, 'Runtime verification was interrupted.');
    await mkdir(path.dirname(reportPath), { recursive: true });
    await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`);
    console.log(`PASS: ${checks.length} HTTP/PWA checks, 3 production preflights, 5 guard checks; ${report.installedLockedPackages} installed lockfile packages, ${modules.length} runtime module files, zero provider network attempts. Docker was not tested.`);
    console.log(`Evidence: ${path.relative(repository, reportPath)} (temporary runtime removed).`);
    return report;
  } finally {
    if (server) await stop(server);
    for (const child of children) child.kill('SIGKILL');
    await rm(temporaryRoot, { recursive: true, force: true });
    process.off('SIGINT', interrupt);
    process.off('SIGTERM', interrupt);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => { console.error(`FAIL: isolated runtime verification: ${error.message}`); process.exitCode = 1; });
}
