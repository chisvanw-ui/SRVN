#!/usr/bin/env node
import { spawn, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { access, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Reviewed as a whole, including setup actions, job dependencies and timeouts.
// Deliberately fail closed on ANY workflow edit instead of guessing at YAML.
export const WORKFLOW_SHA256 = '280672d1a07e954db18efdd9fa2a8d9db57b0dcf5a466dd414098f493ec0c57b';
const workflowPath = '.github/workflows/quality.yml';
const commands = [
  ['dependencies', 'npm ci'],
  ['typescript', 'npm run lint'],
  ['unit', 'npm test'],
  ['rules-lint', 'npm run lint:rules'],
  ['rules-emulator', 'npm run test:rules'],
  ['chromium-setup', 'npx playwright install --with-deps chromium'],
  ['browser', 'npm run test:browser'],
  ['store-browser', 'npm run test:store-browser'],
  ['private-files-browser', 'npm run test:private-files-browser'],
  ['private-files-store-browser', 'npm run test:private-files-store-browser'],
  ['source-packaging', 'python3 scripts/package-handoff.py'],
  ['frontend-build', 'npm run build'],
  ['production-smoke', 'npm run test:production'],
  ['runtime-smoke', 'npm run test:runtime'],
  ['container', 'docker build --tag sunrise-os:ci .'],
];
export const GATES = Object.freeze(commands.map(([id, command]) => Object.freeze({
  id, job: id === 'container' ? 'container' : 'verify', command,
})));
const jobTimeoutMs = 20 * 60_000;
const scriptPath = fileURLToPath(import.meta.url);
const digest = (value) => createHash('sha256').update(value).digest('hex');
const safeGitEnv = { PATH: process.env.PATH, LANG: 'C', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' };

export function validateWorkflow(contents) {
  if (digest(contents) !== WORKFLOW_SHA256) throw new Error('Workflow drift: review all jobs/steps, then update the local manifest and its fingerprint together.');
  const runs = [...contents.toString().matchAll(/^      - run: (.+)$/gm)].map((match) => match[1]);
  if (JSON.stringify(runs) !== JSON.stringify(GATES.map((gate) => gate.command))) throw new Error('The local manifest omits or changes a workflow run step.');
  return GATES;
}

export function aggregate(steps, { blocked = false, interrupted = false } = {}) {
  if (interrupted) return { status: 'PARTIAL', exitCode: 130 };
  if (steps.some((step) => ['FAIL', 'TIMEOUT', 'OUTPUT_LIMIT'].includes(step.status))) return { status: 'LOCAL_FAIL', exitCode: 1 };
  if (steps.some((step) => step.status === 'SKIPPED')) return { status: 'PARTIAL', exitCode: 2 };
  const complete = steps.length === GATES.length && steps.every((step, i) => step.id === GATES[i].id && step.status === 'PASS');
  return !blocked && complete ? { status: 'LOCAL_PASS', exitCode: 0 } : { status: 'PARTIAL', exitCode: 2 };
}

export function attributeSource({ head, tree, clean }, recovery = null) {
  const recovered = recovery && recovery.localMirrorHead === head && recovery.localTree === tree
    && recovery.remoteTree === tree && /^[a-f0-9]{40}$/.test(recovery.sourceCommit || '');
  return {
    localHead: head, gitTree: tree, clean,
    sourceCommit: recovered ? recovery.sourceCommit : recovery ? null : head,
    attribution: recovered ? 'verified-recovered-tree' : recovery ? 'recovery-mismatch' : 'git-head',
    // A recovered mirror is never represented as the remote commit/history.
    recoveredBaseline: recovery?.sourceCommit || null,
  };
}

function git(root, args, raw = false) {
  try {
    const value = execFileSync('git', ['-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', ...args], {
      cwd: root, env: safeGitEnv, encoding: raw ? null : 'utf8', timeout: 15_000, maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
    });
    return raw ? value : value.trimEnd();
  } catch { throw new Error('Cannot read the Git checkout; a local, committed Git source tree is required.'); }
}

async function sourceIdentity(root) {
  if (await realpath(git(root, ['rev-parse', '--show-toplevel'])) !== root) throw new Error('--repo must be the Git repository root.');
  const head = git(root, ['rev-parse', 'HEAD']);
  const tree = git(root, ['rev-parse', 'HEAD^{tree}']);
  const clean = !git(root, ['status', '--porcelain=v1', '--untracked-files=all']);
  const recoveryFile = path.resolve(root, git(root, ['rev-parse', '--git-path', 'recovery.json']));
  let recovery = null;
  try { recovery = JSON.parse(await readFile(recoveryFile, 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw new Error('Invalid Git recovery metadata; source attribution cannot be verified.'); }
  return {
    ...attributeSource({ head, tree, clean }, recovery),
    packageSha256: digest(git(root, ['show', `${head}:package.json`], true)),
    lockfileSha256: digest(git(root, ['show', `${head}:package-lock.json`], true)),
  };
}

export async function assertNonProduction(root, env) {
  const forbidden = /^(SRVN_FILES_(?:DIR|PROVIDER|BUCKET)|SUPABASE_.*|STORAGE_EMULATOR_HOST|GOOGLE_APPLICATION_CREDENTIALS|GOOGLE_CLOUD_PROJECT|GCLOUD_PROJECT|FIREBASE_.*|FIRESTORE_.*|GEMINI_API_KEY|SESSION_SECRET|SMTP_.*|APP_URL|TUNNEL_TOKEN|CLOUDFLARE_.*|ENABLE_QA_LOGIN|QA_DEMO_PASSWORD)$/i;
  if (env.NODE_ENV === 'production' || Object.entries(env).some(([key, value]) => value && forbidden.test(key))) {
    throw new Error('Refusing a production/provider-configured environment. Use a separate Linux development environment without application credentials.');
  }
  const excluded = new Set(['.git', 'node_modules', 'dist', 'build', 'coverage', 'test-results', 'playwright-report', '.firebase', '.cache']);
  const unsafeName = /(?:^\.env(?:\.|$)|\.env$|^cloudflared\.token$|^installation\.json$|credentials|service[-_]?account|private[-_]?key|^fil_[a-f0-9]{64}(?:\.|$)|\.(?:pem|key|p12|pfx)$)/i;
  async function scan(directory) {
    for (const item of await readdir(directory, { withFileTypes: true })) {
      if (item.name === '.env.example') continue;
      if (unsafeName.test(item.name) || /^(?:\.secrets|secrets|\.credentials|credentials)$/i.test(item.name)) {
        throw new Error('Refusing a working copy containing runtime configuration, credentials or private originals. Use a separate clean clone.');
      }
      if (excluded.has(item.name)) continue;
      if (item.isSymbolicLink()) throw new Error('Refusing symlinks in the source checkout.');
      if (item.isDirectory()) await scan(path.join(directory, item.name));
    }
  }
  await scan(root);
  if (git(root, ['ls-tree', '-r', 'HEAD']).split('\n').some((line) => /^(120000|160000) /.test(line))) {
    throw new Error('Symlinks and submodules require a reviewed checkout strategy.');
  }
}

function isolatedEnvironment(home, chromium) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => /^(PATH|LANG|LC_ALL|SSL_CERT_FILE|SSL_CERT_DIR|NODE_EXTRA_CA_CERTS|NODE_USE_SYSTEM_CA)$/.test(key)));
  return {
    ...env, ...safeGitEnv, CI: 'true', HOME: home,
    XDG_CONFIG_HOME: path.join(home, 'config'), XDG_CACHE_HOME: path.join(home, 'cache'), TMPDIR: path.join(home, 'tmp'),
    NPM_CONFIG_USERCONFIG: path.join(home, 'user.npmrc'), NPM_CONFIG_GLOBALCONFIG: path.join(home, 'global.npmrc'),
    NPM_CONFIG_CACHE: path.join(home, 'npm-cache'), DOCKER_CONFIG: path.join(home, 'docker'),
    ...(chromium ? { SRVN_CHROMIUM_PATH: chromium } : {}),
  };
}

function redact(value) {
  return value.replace(/(https?:\/\/)[^\s/@]+:[^\s/@]+@/gi, '$1[redacted]@')
    .replace(/(authorization\s*[:=]\s*(?:bearer|basic)\s+)\S+/gi, '$1[redacted]')
    .replace(/((?:api[_-]?key|password|secret|token)\s*[:=]\s*)["']?[^\s,"']+/gi, '$1[redacted]');
}

// Reviewed source runs in its own process group, not an OS sandbox. Descendants
// in that group are terminated too. An escaped session holding our pipes must
// not cause an unbounded wait or a PASS with unconfirmed process cleanup.
export async function runProcess(argv, { cwd, env, logFile, signal, timeoutMs = jobTimeoutMs, maxLogBytes = 32 * 1024 * 1024 }) {
  if (signal?.aborted) return { status: 'INTERRUPTED', exitCode: null, signal: null, durationMs: 0, logFile: null, cleanupConfirmed: true };
  const started = Date.now();
  const log = createWriteStream(logFile, { flags: 'wx', mode: 0o600 });
  const logClosed = new Promise((resolve) => { log.once('close', resolve); log.once('error', resolve); });
  const child = spawn(argv[0], argv.slice(1), { cwd, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let status = null;
  let spawnError = false;
  let bytes = 0;
  let cleanupFailed = false;
  let cleanupUnconfirmed = false;
  let forceTimer;
  let cleanupTimer;
  let complete;
  const closed = new Promise((resolve) => { complete = resolve; });
  const pending = { stdout: '', stderr: '' };
  const killGroup = (kind) => { if (child.pid) { try { process.kill(-child.pid, kind); } catch (error) { if (error.code !== 'ESRCH') cleanupFailed = true; } } };
  const boundCleanup = () => {
    if (cleanupTimer) return;
    cleanupTimer = setTimeout(() => {
      cleanupUnconfirmed = true;
      killGroup('SIGKILL');
      child.stdout.destroy();
      child.stderr.destroy();
      child.unref();
      complete({ exitCode: child.exitCode, signal: child.signalCode });
    }, 1_500);
  };
  const stop = (reason) => {
    if (status) return;
    status = reason;
    killGroup('SIGTERM');
    forceTimer = setTimeout(() => killGroup('SIGKILL'), 1_000);
    boundCleanup();
  };
  const write = (value) => {
    const safe = redact(value);
    bytes += Buffer.byteLength(safe);
    if (bytes > maxLogBytes) { stop('OUTPUT_LIMIT'); return; }
    log.write(safe);
  };
  const consume = (name, data) => {
    pending[name] += data.toString();
    const boundary = pending[name].lastIndexOf('\n');
    if (boundary >= 0) { write(pending[name].slice(0, boundary + 1)); pending[name] = pending[name].slice(boundary + 1); }
    if (pending[name].length > 64 * 1024) { pending[name] = ''; stop('OUTPUT_LIMIT'); }
  };
  child.stdout.on('data', (data) => consume('stdout', data));
  child.stderr.on('data', (data) => consume('stderr', data));
  child.on('error', () => { spawnError = true; });
  log.on('error', () => stop('FAIL'));
  child.on('exit', () => { killGroup('SIGKILL'); boundCleanup(); });
  child.once('close', (exitCode, childSignal) => complete({ exitCode, signal: childSignal }));
  const interrupt = () => stop('INTERRUPTED');
  signal?.addEventListener('abort', interrupt, { once: true });
  const timer = setTimeout(() => stop('TIMEOUT'), Math.max(1, timeoutMs));
  const result = await closed;
  clearTimeout(timer);
  clearTimeout(forceTimer);
  clearTimeout(cleanupTimer);
  signal?.removeEventListener('abort', interrupt);
  killGroup('SIGKILL');
  for (const tail of Object.values(pending)) if (tail) write(tail);
  clearTimeout(forceTimer);
  log.end();
  await logClosed;
  const cleanupConfirmed = !cleanupFailed && !cleanupUnconfirmed;
  return {
    ...result, exitCode: spawnError ? null : result.exitCode,
    status: !cleanupConfirmed ? (status || 'FAIL') : status || (spawnError ? 'NOT_RUN' : result.exitCode === 0 ? 'PASS' : 'FAIL'),
    durationMs: Date.now() - started, logFile, cleanupConfirmed,
    ...(!cleanupConfirmed ? { reason: 'Process cleanup could not be confirmed within the deadline. An escaped descendant may require cleanup in the separate Linux environment.' } : {}),
    ...(spawnError ? { reason: 'Executable unavailable; the command did not run.' } : {}),
  };
}

function options(args) {
  const result = { repo: path.resolve(path.dirname(scriptPath), '..'), plan: false, skipDocker: false, chromium: process.env.SRVN_CHROMIUM_PATH || null, output: null };
  for (let i = 0; i < args.length; i += 1) {
    const flag = args[i];
    if (flag === '--plan') result.plan = true;
    else if (flag === '--skip-docker') result.skipDocker = true;
    else if (['--repo', '--output', '--chromium'].includes(flag) && args[i + 1] && !args[i + 1].startsWith('--')) result[flag.slice(2)] = path.resolve(args[++i]);
    else throw new Error('Usage: node scripts/local-quality-gates.mjs [--plan] [--repo DIR] [--output NEW_DIR] [--chromium ABSOLUTE_BINARY] [--skip-docker]');
  }
  return result;
}

const browserProbe = "const {chromium}=await import('playwright');const browser=await chromium.launch({executablePath:process.env.SRVN_CHROMIUM_PATH,headless:true,args:['--no-sandbox']});try{console.log('Chromium '+browser.version());const page=await browser.newPage();await page.setContent('<title>local quality probe</title>');if(await page.title()!=='local quality probe')throw Error('Chromium probe failed');}finally{await browser.close();}";

export async function main(args = process.argv.slice(2)) {
  const opts = options(args);
  const repository = await realpath(opts.repo);
  const report = {
    schemaVersion: 1, kind: 'local-workflow-reproduction', githubCi: 'NOT_ASSESSED', windowsAcceptance: 'NOT_ASSESSED',
    isolation: 'Temporary checkouts, temporary HOME, filtered environment and owned process groups; reviewed code only, not an OS sandbox.',
    startedAt: new Date().toISOString(), platform: process.platform, nodeVersion: process.version,
    runnerSha256: digest(await readFile(scriptPath)),
    workflow: { path: workflowPath, expectedSha256: WORKFLOW_SHA256, actualSha256: null, validated: false },
    source: null, setup: [], blockers: [], diagnosticSkips: opts.skipDocker ? ['container'] : [],
    steps: GATES.map((gate) => ({ ...gate, status: 'NOT_RUN', exitCode: null, signal: null, durationMs: 0, logFile: null, reason: 'Not reached.' })),
  };
  try {
    const workflow = await readFile(path.join(repository, workflowPath));
    report.workflow.actualSha256 = digest(workflow);
    validateWorkflow(workflow);
    report.workflow.validated = true;
    report.source = await sourceIdentity(repository);
  } catch (error) { report.blockers.push(error.message); }
  if (opts.plan) {
    console.log(JSON.stringify({ ...report, status: 'PLAN_ONLY', requirements: ['Linux, Node 24, npm >= 11, Java 25, Python 3, Git', 'Clean committed source without runtime configuration', 'Existing Chromium binary and OS dependencies supplied separately', 'Reachable Docker daemon; container job uses a second clean checkout'], setupSubstitution: 'Explicit Chromium launch probe replaces privileged playwright install --with-deps; recorded in every execution report.', jobTimeoutMinutes: 20 }, null, 2));
    return report.blockers.length ? 2 : 0;
  }
  let output;
  const temporaryParent = await realpath(os.tmpdir());
  const isInSource = (candidate) => {
    const relative = path.relative(repository, candidate);
    return !relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative);
  };
  if (isInSource(temporaryParent)) throw new Error('Temporary directories must be outside the source checkout.');
  if (opts.output) {
    const parent = await realpath(path.dirname(opts.output));
    output = path.join(parent, path.basename(opts.output));
    if (isInSource(output)) throw new Error('--output must be outside the source checkout.');
    await mkdir(output, { mode: 0o700 });
  } else output = await mkdtemp(path.join(temporaryParent, 'srvn-quality-report-'));
  const reportFile = path.join(output, 'report.json');
  const controller = new AbortController();
  const interrupt = () => controller.abort();
  process.on('SIGINT', interrupt);
  process.on('SIGTERM', interrupt);
  let workspace;
  const persist = async () => writeFile(reportFile, `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 });
  try {
    if (report.blockers.length) throw new Error('Source/workflow validation failed.');
    if (process.platform !== 'linux' || Number(process.versions.node.split('.')[0]) !== 24) throw new Error('Execution requires Linux and Node 24; this is not Windows acceptance.');
    if (!report.source.clean) throw new Error('Source is dirty or has untracked files. Commit the candidate in a separate development clone first.');
    await assertNonProduction(repository, process.env);
    workspace = await mkdtemp(path.join(temporaryParent, 'srvn-quality-work-'));
    const home = path.join(workspace, 'home');
    await mkdir(path.join(home, 'tmp'), { recursive: true, mode: 0o700 });
    await writeFile(path.join(home, 'user.npmrc'), '');
    await writeFile(path.join(home, 'global.npmrc'), '');
    if (opts.chromium) { opts.chromium = await realpath(opts.chromium); await access(opts.chromium, 1); }
    const env = isolatedEnvironment(home, opts.chromium);
    const probe = async (id, argv, pattern) => {
      const logFile = path.join(output, `setup-${id}.log`);
      const result = await runProcess(argv, { cwd: workspace, env, logFile, signal: controller.signal, timeoutMs: 15_000 });
      const text = result.logFile ? await readFile(logFile, 'utf8') : '';
      const pass = result.status === 'PASS' && pattern.test(text);
      report.setup.push({ id, ...result, probeStatus: result.status, status: pass ? 'PASS' : 'NOT_RUN', reason: pass ? null : 'Required tool/version unavailable.', observedVersion: text.trim().split('\n')[0] || null });
      if (!pass) throw new Error(`Required ${id} prerequisite was not satisfied.`);
    };
    await probe('npm', ['npm', '--version'], /^(?:1[1-9]|[2-9]\d|\d{3,})\./);
    await probe('java', ['java', '-version'], /(?:openjdk|java) version "25(?:[.\"-])/);
    await probe('python', ['python3', '--version'], /^Python 3\./);
    if (!opts.chromium) throw new Error('Supply --chromium or SRVN_CHROMIUM_PATH with an installed Chromium binary. No privileged OS/browser dependency installation is performed.');
    const checkout = async (job) => {
      const target = path.join(workspace, job);
      const result = await runProcess(['git', '-c', 'core.hooksPath=/dev/null', 'clone', '--no-hardlinks', '--quiet', '--no-checkout', '--', repository, target], { cwd: workspace, env, logFile: path.join(output, `setup-checkout-${job}.log`), signal: controller.signal, timeoutMs: 60_000 });
      report.setup.push({ id: `checkout-${job}`, ...result });
      if (result.status !== 'PASS') throw new Error(`The isolated ${job} checkout was not created.`);
      const checked = await runProcess(['git', '-c', 'core.hooksPath=/dev/null', 'checkout', '--quiet', '--detach', report.source.localHead], { cwd: target, env, logFile: path.join(output, `setup-detach-${job}.log`), signal: controller.signal, timeoutMs: 60_000 });
      report.setup.push({ id: `detach-${job}`, ...checked });
      if (checked.status !== 'PASS' || git(target, ['rev-parse', 'HEAD^{tree}']) !== report.source.gitTree) throw new Error('Isolated checkout does not match the recorded source tree.');
      validateWorkflow(await readFile(path.join(target, workflowPath)));
      return target;
    };
    const verifyRoot = await checkout('verify');
    const verifyDeadline = Date.now() + jobTimeoutMs;
    for (const step of report.steps) {
      if (controller.signal.aborted) break;
      if (step.id === 'container' && opts.skipDocker) { step.status = 'SKIPPED'; step.reason = 'Explicit diagnostic --skip-docker; full local verification is incomplete.'; break; }
      let cwd = verifyRoot;
      let timeoutMs = verifyDeadline - Date.now();
      if (step.id === 'container') {
        // CI's container job checks out fresh source, not verify's generated ZIPs/dist.
        await probe('docker', ['docker', 'info', '--format', '{{.ServerVersion}}'], /^\d+\./);
        cwd = await checkout('container');
        timeoutMs = jobTimeoutMs;
      }
      let argv = step.command.split(' ');
      if (step.id === 'chromium-setup') {
        argv = [process.execPath, '--input-type=module', '-e', browserProbe];
        step.substitution = { reason: 'Installed Chromium supplied explicitly; no apt/sudo/OS changes.', binary: opts.chromium, check: 'Playwright launches browser and opens a page.' };
      }
      console.log(`[${step.job}] ${step.command}`);
      if (timeoutMs <= 0) { step.reason = 'Workflow job time budget exhausted before this step.'; report.blockers.push(step.reason); break; }
      const result = await runProcess(argv, { cwd, env, logFile: path.join(output, `${step.id}.log`), signal: controller.signal, timeoutMs });
      Object.assign(step, result, { reason: result.reason || (result.status === 'PASS' ? null : 'This step did not complete successfully; later steps are NOT_RUN.') });
      await persist();
      if (step.status !== 'PASS') break;
    }
  } catch (error) { report.blockers.push(error.message); }
  finally {
    if (opts.skipDocker) {
      const container = report.steps.at(-1);
      if (container.status === 'NOT_RUN') { container.status = 'SKIPPED'; container.reason = 'Explicit diagnostic --skip-docker.'; }
    }
    report.processCleanupConfirmed = [...report.setup, ...report.steps].every((step) => step.cleanupConfirmed !== false);
    report.workspacesRemoved = !workspace || report.processCleanupConfirmed;
    if (workspace && report.processCleanupConfirmed) {
      try { await rm(workspace, { recursive: true, force: true }); }
      catch { report.workspacesRemoved = false; report.blockers.push('Temporary checkout cleanup failed; remove only the runner-created temporary workspace after checking for running children.'); }
    }
    if (!report.workspacesRemoved) report.retainedWorkspace = workspace;
    report.finishedAt = new Date().toISOString();
    Object.assign(report, aggregate(report.steps, { blocked: report.blockers.length > 0, interrupted: controller.signal.aborted }));
    await persist();
    process.removeListener('SIGINT', interrupt);
    process.removeListener('SIGTERM', interrupt);
  }
  console.log(`${report.status}: ${reportFile}`);
  console.log('This is local evidence only. GitHub CI and Windows/production acceptance are NOT_ASSESSED.');
  return report.exitCode;
}

if (process.argv[1] && path.resolve(process.argv[1]) === scriptPath) {
  main().then((code) => { process.exitCode = code; }).catch((error) => { console.error(error.message); process.exitCode = 2; });
}
