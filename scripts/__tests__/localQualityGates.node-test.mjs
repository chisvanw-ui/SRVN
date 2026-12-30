import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { aggregate, assertNonProduction, attributeSource, GATES, runProcess, validateWorkflow } from '../local-quality-gates.mjs';

const repository = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const runner = path.join(repository, 'scripts/local-quality-gates.mjs');
const workflow = await readFile(path.join(repository, '.github/workflows/quality.yml'), 'utf8');
const childEnv = { PATH: process.env.PATH, LANG: 'C', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_TERMINAL_PROMPT: '0' };
const passSteps = () => GATES.map((gate) => ({ ...gate, status: 'PASS' }));

async function temporary(t) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'srvn-local-gates-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

async function sourceFixture(t) {
  const root = await temporary(t);
  const repo = path.join(root, 'source');
  await mkdir(path.join(repo, '.github/workflows'), { recursive: true });
  await writeFile(path.join(repo, '.github/workflows/quality.yml'), workflow);
  await writeFile(path.join(repo, 'package.json'), '{"private":true}\n');
  await writeFile(path.join(repo, 'package-lock.json'), '{"lockfileVersion":3}\n');
  await writeFile(path.join(repo, '.gitignore'), '.env\n');
  const git = (args) => execFileSync('git', args, { cwd: repo, env: childEnv, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  git(['init', '--quiet']);
  git(['add', '.']);
  // Fixture-only history: no write to the real repository or any remote.
  git(['-c', 'user.name=Local quality fixture', '-c', 'user.email=fixture@example.test', '-c', 'core.hooksPath=/dev/null', 'commit', '--quiet', '-m', 'Fixture']);
  return { root, repo, git };
}

test('the reviewed manifest includes every actual shell gate and Docker', () => {
  const gates = validateWorkflow(workflow);
  assert.equal(gates.length, 15);
  assert.equal(gates.at(-1).command, 'docker build --tag sunrise-os:ci .');
});

test('deleted/new gates, job conditions and setup changes fail closed', () => {
  for (const changed of [
    workflow.replace('      - run: npm run test:rules\n', ''),
    workflow.replace('      - run: npm test', '      - run: npm audit\n      - run: npm test'),
    workflow.replace('  container:\n', '  container:\n    if: false\n'),
    workflow.replace("java-version: '25'", "java-version: '26'"),
    workflow.replace('      - run: npm test', '      - uses: unreviewed/action@v1'),
  ]) assert.throws(() => validateWorkflow(changed), /Workflow drift/);
});

test('only the complete ordered gate set can yield LOCAL_PASS', () => {
  assert.deepEqual(aggregate(passSteps()), { status: 'LOCAL_PASS', exitCode: 0 });
  for (const steps of [[], passSteps().slice(0, -1), [...passSteps().slice(1), passSteps()[1]]]) {
    assert.deepEqual(aggregate(steps), { status: 'PARTIAL', exitCode: 2 });
  }
  assert.deepEqual(aggregate(passSteps(), { blocked: true }), { status: 'PARTIAL', exitCode: 2 });
});

test('failures outrank skips, while diagnostic skips and interruption cannot pass', () => {
  const failed = passSteps().map((step, i) => ({ ...step, status: i === 2 ? 'FAIL' : i > 2 ? 'NOT_RUN' : 'PASS' }));
  assert.deepEqual(aggregate(failed), { status: 'LOCAL_FAIL', exitCode: 1 });
  failed[2].status = 'TIMEOUT';
  assert.deepEqual(aggregate(failed), { status: 'LOCAL_FAIL', exitCode: 1 });
  failed.at(-1).status = 'SKIPPED';
  assert.deepEqual(aggregate(failed), { status: 'LOCAL_FAIL', exitCode: 1 });
  const skipped = passSteps();
  skipped.at(-1).status = 'SKIPPED';
  assert.deepEqual(aggregate(skipped), { status: 'PARTIAL', exitCode: 2 });
  assert.deepEqual(aggregate(passSteps(), { interrupted: true }), { status: 'PARTIAL', exitCode: 130 });
});

test('recovery provenance never calls a synthetic/mismatched commit the remote source', () => {
  const head = '1'.repeat(40), tree = '2'.repeat(40), remote = '3'.repeat(40);
  const recovery = { localMirrorHead: head, localTree: tree, remoteTree: tree, sourceCommit: remote };
  const recovered = attributeSource({ head, tree, clean: true }, recovery);
  assert.equal(recovered.sourceCommit, remote);
  assert.equal(recovered.localHead, head);
  assert.equal(recovered.gitTree, tree);
  assert.equal(recovered.attribution, 'verified-recovered-tree');
  const stale = attributeSource({ head: '4'.repeat(40), tree, clean: true }, recovery);
  assert.equal(stale.sourceCommit, null);
  assert.equal(stale.attribution, 'recovery-mismatch');
  assert.equal(attributeSource({ head, tree, clean: true }).sourceCommit, head);
});

test('--plan has no filesystem side effects and attributes the committed fixture', async (t) => {
  const { root, repo, git } = await sourceFixture(t);
  const output = path.join(root, 'must-not-exist');
  const before = git(['status', '--porcelain']);
  const plan = JSON.parse(execFileSync(process.execPath, [runner, '--plan', '--repo', repo, '--output', output], { env: childEnv, encoding: 'utf8' }));
  assert.equal(plan.status, 'PLAN_ONLY');
  assert.equal(plan.githubCi, 'NOT_ASSESSED');
  assert.equal(plan.windowsAcceptance, 'NOT_ASSESSED');
  assert.equal(plan.source.sourceCommit, git(['rev-parse', 'HEAD']));
  assert.equal(plan.source.gitTree, git(['rev-parse', 'HEAD^{tree}']));
  assert.ok(plan.steps.every((step) => step.status === 'NOT_RUN'));
  assert.equal(git(['status', '--porcelain']), before);
  await assert.rejects(stat(output), { code: 'ENOENT' });
});

test('dirty input refuses execution, preserves source, and writes honest NOT_RUN evidence', async (t) => {
  const { root, repo, git } = await sourceFixture(t);
  await writeFile(path.join(repo, 'uncommitted.txt'), 'candidate not committed');
  const output = path.join(root, 'evidence');
  const before = git(['status', '--porcelain']);
  assert.throws(() => execFileSync(process.execPath, [runner, '--repo', repo, '--output', output], { env: childEnv, stdio: 'pipe' }), (error) => error.status === 2);
  const report = JSON.parse(await readFile(path.join(output, 'report.json'), 'utf8'));
  assert.equal(report.status, 'PARTIAL');
  assert.ok(report.blockers.some((reason) => reason.includes('dirty')));
  assert.ok(report.steps.every((step) => step.status === 'NOT_RUN' && step.exitCode === null));
  assert.equal(git(['status', '--porcelain']), before);
});

test('runtime env and ignored .env are refused without exposing their values', async (t) => {
  const { repo } = await sourceFixture(t);
  await assert.rejects(assertNonProduction(repo, { SRVN_FILES_DIR: '/fixture/private' }), (error) => !error.message.includes('/fixture/private') && /Refusing/.test(error.message));
  for (const key of ['SUPABASE_URL', 'SUPABASE_SECRET_KEY', 'SRVN_FILES_BUCKET', 'SRVN_FILES_PROVIDER', 'STORAGE_EMULATOR_HOST']) {
    await assert.rejects(assertNonProduction(repo, { [key]: 'synthetic-cloud-setting' }),
      (error) => !error.message.includes('synthetic-cloud-setting') && /Refusing/.test(error.message));
  }
  await writeFile(path.join(repo, '.env'), 'SESSION_SECRET=fixture-value-only');
  await assert.rejects(assertNonProduction(repo, {}), /Refusing a working copy/);
});

test('unmet tool/browser prerequisites cannot create a local PASS or execute gates', async (t) => {
  const { root, repo } = await sourceFixture(t);
  const output = path.join(root, 'prerequisite-evidence');
  assert.throws(() => execFileSync(process.execPath, [runner, '--repo', repo, '--output', output], { env: childEnv, stdio: 'pipe', timeout: 60_000 }), (error) => error.status === 2);
  const report = JSON.parse(await readFile(path.join(output, 'report.json'), 'utf8'));
  assert.equal(report.status, 'PARTIAL');
  assert.equal(report.source.clean, true);
  assert.ok(report.blockers.length > 0);
  assert.ok(report.steps.every((step) => step.status === 'NOT_RUN' && step.exitCode === null));
  assert.equal(report.workspacesRemoved, true);
});

test('commands retain exit codes and redact credential-shaped log values', async (t) => {
  const cwd = await temporary(t);
  const logFile = path.join(cwd, 'failure.log');
  const result = await runProcess([process.execPath, '-e', "console.log('https://fixture-user:fixture-pass@example.test/');console.error('Authorization: Bearer fixture-token');process.exit(7)"], { cwd, env: childEnv, logFile, timeoutMs: 5_000 });
  assert.equal(result.status, 'FAIL');
  assert.equal(result.exitCode, 7);
  const log = await readFile(logFile, 'utf8');
  assert.match(log, /\[redacted\]/);
  assert.doesNotMatch(log, /fixture-pass|fixture-token/);
  assert.equal((await stat(logFile)).mode & 0o777, 0o600);
});

test('missing executables are NOT_RUN and deadlines are TIMEOUT', async (t) => {
  const cwd = await temporary(t);
  const missing = await runProcess(['/definitely-unavailable-srvn-command'], { cwd, env: childEnv, logFile: path.join(cwd, 'missing.log'), timeoutMs: 1_000 });
  assert.equal(missing.status, 'NOT_RUN');
  assert.equal(missing.exitCode, null);
  const timed = await runProcess([process.execPath, '-e', 'setInterval(()=>{},1000)'], { cwd, env: childEnv, logFile: path.join(cwd, 'timeout.log'), timeoutMs: 100 });
  assert.equal(timed.status, 'TIMEOUT');
  assert.notEqual(timed.exitCode, 0);
});

test('log creation failure terminates the command without hanging', { timeout: 5_000 }, async (t) => {
  const cwd = await temporary(t);
  const result = await runProcess([process.execPath, '-e', 'setInterval(()=>{},1000)'], { cwd, env: childEnv, logFile: path.join(cwd, 'missing', 'failure.log'), timeoutMs: 2_000 });
  assert.equal(result.status, 'FAIL');
});

test('an escaped detached process holding stdout cannot hang or yield PASS', { timeout: 10_000 }, async (t) => {
  const cwd = await temporary(t);
  const pidFile = path.join(cwd, 'detached-pid');
  const cleanup = async () => {
    const pid = Number(await readFile(pidFile, 'utf8').catch(() => '0'));
    if (pid > 0) { try { process.kill(-pid, 'SIGKILL'); } catch (error) { if (error.code !== 'ESRCH') throw error; } }
  };
  t.after(cleanup);
  // The fixture owns cleanup of this intentionally escaped process. It also
  // self-exits after five seconds, even if an assertion fails unexpectedly.
  const detached = `require('node:fs').writeFileSync(${JSON.stringify(pidFile)},String(process.pid));setTimeout(()=>process.exit(0),5000);`;
  const parent = `require('node:child_process').spawn(process.execPath,['-e',${JSON.stringify(detached)}],{detached:true,stdio:['ignore','inherit','inherit']}).unref();`;
  for (const timeoutMs of [150, 10_000]) {
    const started = Date.now();
    try {
      const result = await runProcess([process.execPath, '-e', parent], { cwd, env: childEnv, logFile: path.join(cwd, `detached-${timeoutMs}.log`), timeoutMs });
      assert.equal(result.status, timeoutMs === 150 ? 'TIMEOUT' : 'FAIL');
      assert.equal(result.cleanupConfirmed, false);
      assert.match(result.reason, /escaped descendant/);
      assert.ok(Date.now() - started < 3_000, 'hard cleanup deadline is independent of descendant lifetime');
    } finally { await cleanup(); }
  }
});

test('interruption terminates the process group, including a grandchild', { timeout: 10_000 }, async (t) => {
  const cwd = await temporary(t);
  const ready = path.join(cwd, 'ready');
  const stopped = path.join(cwd, 'stopped');
  const descendant = `const fs=require('node:fs');process.on('SIGTERM',()=>{fs.writeFileSync(${JSON.stringify(stopped)},'terminated');process.exit(0)});fs.writeFileSync(${JSON.stringify(ready)},String(process.pid));setInterval(()=>{},1000);`;
  const parent = `const {spawn}=require('node:child_process');spawn(process.execPath,['-e',${JSON.stringify(descendant)}],{stdio:'ignore'});process.on('SIGTERM',()=>{});setInterval(()=>{},1000);`;
  const controller = new AbortController();
  t.after(() => controller.abort());
  const task = runProcess([process.execPath, '-e', parent], { cwd, env: childEnv, logFile: path.join(cwd, 'interrupted.log'), signal: controller.signal, timeoutMs: 5_000 });
  const until = Date.now() + 3_000;
  while (Date.now() < until && !(await stat(ready).catch(() => null))) await new Promise((resolve) => setTimeout(resolve, 20));
  assert.ok(await stat(ready).catch(() => null), 'grandchild started');
  controller.abort();
  const result = await task;
  assert.equal(result.status, 'INTERRUPTED');
  assert.equal(await readFile(stopped, 'utf8'), 'terminated');
});

test('repeated OS signals still allow the CLI to clean up and persist PARTIAL', { timeout: 10_000 }, async (t) => {
  const { root, repo } = await sourceFixture(t);
  const bin = path.join(root, 'bin');
  const ready = path.join(root, 'signal-ready');
  const stopped = path.join(root, 'signal-stopped');
  const output = path.join(root, 'signal-evidence');
  await mkdir(bin);
  // Deliberately interrupt a setup probe, before npm ci or any workflow gate.
  const descendant = `const fs=require('node:fs');process.on('SIGTERM',()=>{fs.writeFileSync(${JSON.stringify(stopped)},'terminated');process.exit(0)});fs.writeFileSync(${JSON.stringify(ready)},'ready');setInterval(()=>{},1000);`;
  await writeFile(path.join(bin, 'npm'), `#!/usr/bin/env node\nconst {spawn}=require('node:child_process');spawn(process.execPath,['-e',${JSON.stringify(descendant)}],{stdio:'ignore'});process.on('SIGTERM',()=>{});setInterval(()=>{},1000);\n`, { mode: 0o700 });
  const cli = spawn(process.execPath, [runner, '--repo', repo, '--output', output], { env: { ...childEnv, PATH: `${bin}:${childEnv.PATH}` }, stdio: 'ignore' });
  const completed = new Promise((resolve) => cli.once('close', (code, signal) => resolve({ code, signal })));
  t.after(async () => { if (cli.exitCode === null && cli.signalCode === null) cli.kill('SIGTERM'); await completed; });
  const until = Date.now() + 3_000;
  while (Date.now() < until && !(await stat(ready).catch(() => null))) await new Promise((resolve) => setTimeout(resolve, 20));
  assert.ok(await stat(ready).catch(() => null), 'CLI setup probe started');
  cli.kill('SIGINT');
  await new Promise((resolve) => setTimeout(resolve, 30));
  cli.kill('SIGINT');
  assert.deepEqual(await completed, { code: 130, signal: null });
  const report = JSON.parse(await readFile(path.join(output, 'report.json'), 'utf8'));
  assert.equal(report.status, 'PARTIAL');
  assert.equal(report.workspacesRemoved, true);
  assert.ok(report.steps.every((step) => step.status === 'NOT_RUN'));
  assert.equal(await readFile(stopped, 'utf8'), 'terminated');
});
