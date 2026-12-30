import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validateProductionEnvironment } from './check-production-env.mjs';

// Local HTTP smoke only. No Firebase writes, SMTP or paid AI requests are made.
process.env.NODE_ENV = 'production';
process.env.ENABLE_QA_LOGIN = 'false';
delete process.env.QA_DEMO_PASSWORD;
process.env.SESSION_SECRET = randomBytes(32).toString('base64url');
process.env.APP_URL = 'https://srvn.example.test';
const privateFilesFixture = mkdtempSync(path.join(realpathSync(os.tmpdir()), 'srvn-production-files-'));
process.env.SRVN_FILES_DIR = privateFilesFixture;
process.once('exit', () => rmSync(privateFilesFixture, { recursive: true, force: true }));
const problems = validateProductionEnvironment(process.env, { projectId: 'demo-srvn-smoke', firestoreDatabaseId: '(default)' });
assert.deepEqual(problems, []);
const { createApp } = await import('../server.ts');
const app = await createApp();
const server = app.listen(0, '127.0.0.1');
await new Promise((resolve) => server.once('listening', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
let checked = 0;
try {
  const health = await fetch(`${origin}/api/health`);
  assert.equal(health.status, 200); checked += 1;
  for (const [method, path] of [
    ['POST', '/api/ai/assist'], ['POST', '/api/ai/parse-pricing-message'],
    ['POST', '/api/ai/parse-quote-file'], ['GET', '/api/schedules/status'],
    ['POST', '/api/schedules/search'], ['POST', '/api/tracking/vessel'],
    ['POST', '/api/tracking/cargo'], ['GET', '/api/email/status'],
    ['POST', '/api/email/send'], ['GET', '/api/connect/state'],
    ['POST', '/api/invites/nonexistent/send'],
    ['POST', '/api/crm/tax-check'], ['POST', '/api/crm/customers'],
    ['GET', '/api/crm/customers/nonexistent/summary'], ['PATCH', '/api/crm/customers/nonexistent/identity'],
    ['POST', '/api/crm/customers/nonexistent/reassign'], ['GET', '/api/crm/requests'],
    ['POST', '/api/crm/requests'], ['POST', '/api/crm/requests/nonexistent/respond'],
    ['POST', '/api/crm/requests/nonexistent/approve'],
    ['GET', '/downloads/sunrise-business-os-full-source.zip'],
    ['HEAD', '/downloads/sunrise-business-os-code-only.zip'],
    ['GET', '/%64ownloads/CHATGPT_HANDOFF.md'],
  ]) {
    const response = await fetch(`${origin}${path}`, { method, ...(method === 'POST' ? { headers: { 'Content-Type': 'application/json' }, body: '{}' } : {}) });
    assert.equal(response.status, 401, `${method} ${path} must authenticate before acting`);
    if (path.includes('downloads') || path.includes('%64ownloads')) {
      assert.match(response.headers.get('cache-control') || '', /private.*no-store/);
      assert.match(response.headers.get('vary') || '', /Authorization/i);
    }
    assert.match(response.headers.get('content-type') || '', /json/); checked += 1;
  }
  for (const path of ['/api/auth/login', '/api/auth/preview-token']) {
    const response = await fetch(`${origin}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(response.status, 403, `${path} is disabled in production`); checked += 1;
  }
  const missing = await fetch(`${origin}/api/nonexistent`);
  assert.equal(missing.status, 404);
  assert.match(missing.headers.get('content-type') || '', /json/); checked += 1;
  for (const [path, type] of [
    ['/', /html/], ['/manifest.webmanifest', /manifest\+json|json/], ['/sw.js', /javascript/],
    ['/pwa-192x192.png', /image\/png/],
    ['/src/assets/images/auth_hero_spring_1797578821435.jpg', /image\/jpeg/],
  ]) {
    const response = await fetch(`${origin}${path}`);
    assert.equal(response.status, 200, `Static asset ${path}`);
    assert.match(response.headers.get('content-type') || '', type, path); checked += 1;
  }
  console.log(`PASS: ${checked} production HTTP and PWA checks; no provider calls or live writes.`);
} finally {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
}
