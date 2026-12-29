import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createServer } from 'vite';

// Real OsProvider + workspaceCloudSync/projection + file client + views.
// Only Firebase identity/Firestore transport and loopback HTTP are fixtures.
const transport = path.resolve('tests/browser/privateFilesStoreTransport.ts');
const fixtureServer = await createServer({
  cacheDir: 'node_modules/.vite-private-files-store-browser',
  plugins: [{ name: 'private-files-real-store-fixture', enforce: 'pre', resolveId(source, importer) {
    if (source === 'firebase/auth' && /\/src\/lib\/useCustomerWorkflow\.ts$/.test(importer || '')) return transport;
    if (source === 'firebase/firestore' && /\/src\/lib\/workspaceCloudSync\.ts$/.test(importer || '')) return transport;
    if (/(?:^|\/)cloudStore$/.test(source) && /\/src\//.test(importer || '')) return transport;
    if (/(?:^|\/)FirebaseAuthContext$/.test(source) && /\/src\//.test(importer || '')) return transport;
    if (/(?:^|\/)firebase$/.test(source) && /\/src\/components\//.test(importer || '')) return transport;
    if (source === './firebase' && /\/src\/lib\//.test(importer || '')) return transport;
  } }],
  server: { host: '127.0.0.1', port: 0, hmr: false, ws: { host: '127.0.0.1', protocol: 'ws' }, watch: null },
});
await fixtureServer.listen();
const origin = new URL(fixtureServer.resolvedUrls.local[0]).origin;
const checks = []; const failures = []; const consoleErrors = []; const externalAttempts = []; const unexpectedApiCalls = [];
const calls = []; const held = []; const documents = new Map(); const operations = new Map();
const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const stamp = '2026-12-29T16:00:00.000Z';
let nextResponse = 'success'; let browser; let context; let page;
const firstBytes = Buffer.from('%PDF-1.7\nREAL-OSPROVIDER-PRIVATE-ORIGINAL\n%%EOF\n');
const secondBytes = Buffer.from('filename,original\nreal-provider,version-two\n');
function uploadResult(metadata, bytes, pathname) {
  const key = pathname + ':' + metadata.operationId;
  if (operations.has(key)) return operations.get(key);
  const file = { fileId: 'fil_' + sha256(key), fileName: metadata.fileName, mimeType: metadata.mimeType,
    sizeBytes: bytes.length, checksumSha256: sha256(bytes), uploadedAt: stamp };
  let result;
  if (pathname === '/api/files/chat') {
    result = { ok: true, file, attachment: { ...file, id: metadata.attachmentId, fileSizeKb: Math.ceil(bytes.length / 1024),
      category: metadata.category, accessLevel: metadata.accessLevel, uploadStatus: 'UPLOADED' } };
  } else {
    const previous = metadata.documentId ? documents.get(metadata.documentId) : undefined;
    const version = previous ? previous.document.currentVersion + 1 : 1;
    const document = { ...(previous?.document || metadata.document), id: previous?.document.id || 'file-store-document-' + documents.size,
      createdAt: stamp.slice(0, 10), mimeType: file.mimeType, currentVersion: version,
      versions: [...(previous?.document.versions || []), { ...file, version, uploadedBy: 'File Store Admin',
        fileSizeKb: Math.ceil(bytes.length / 1024), notes: metadata.notes || '' }] };
    result = { ok: true, file, document, revision: version }; documents.set(document.id, result);
  }
  operations.set(key, result); return result;
}
async function until(predicate, label, milliseconds = 15000) {
  const deadline = Date.now() + milliseconds;
  while (!predicate()) { if (Date.now() > deadline) throw new Error('Timed out: ' + label); await new Promise((resolve) => setTimeout(resolve, 25)); }
}
async function releaseHttp() { await until(() => held.length, 'held HTTP response'); const entry = held.shift();
  await entry.route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(entry.result) }).catch(() => undefined); return entry.result; }
const mark = (name, detail = {}) => { checks.push({ case: name, ...detail }); console.log('PASS: ' + name); };
async function selectFile(name, bytes, mimeType) { await page.getByRole('dialog').locator('input[type=file]').setInputFiles({ name, mimeType, buffer: bytes }); }
async function signIn() {
  await page.getByTestId('store-cloud-sign-in').click();
  await page.waitForFunction(() => window.__fileStoreTest?.os.cloudAuthActive && window.__fileStoreTest.os.state.chatThreads.some((thread) => thread.id === 'general')
    && window.__fileStoreTest.os.connectConnectionStatus === 'CONNECTED');
}
try {
  browser = await chromium.launch({ headless: true, ...(process.env.SRVN_CHROMIUM_PATH ? { executablePath: process.env.SRVN_CHROMIUM_PATH } : {}), args: ['--no-sandbox'] });
  context = await browser.newContext({ viewport: { width: 1440, height: 1100 }, serviceWorkers: 'block' });
  page = await context.newPage();
  page.on('pageerror', (error) => failures.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') consoleErrors.push(message.text()); });
  await context.route('**/*', async (route) => {
    const request = route.request(); const url = new URL(request.url());
    if (['blob:', 'data:'].includes(url.protocol)) return route.continue();
    if (url.origin !== origin) { externalAttempts.push({ host: url.host, path: url.pathname }); return route.abort('blockedbyclient'); }
    if (!url.pathname.startsWith('/api/')) return route.continue();
    if (url.pathname === '/api/crm/requests' && request.method() === 'GET') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, requests: [], nextCursor: null }) });
    if (request.method() === 'POST' && ['/api/files/documents', '/api/files/chat'].includes(url.pathname)) {
      assert.equal(request.headers().authorization, 'Bearer isolated-file-store-token');
      const metadata = JSON.parse(Buffer.from(request.headers()['x-sunrise-file-metadata'], 'base64url').toString('utf8'));
      const bytes = request.postDataBuffer(); const result = uploadResult(metadata, bytes, url.pathname);
      calls.push({ path: url.pathname, metadata, bytes, result });
      const mode = nextResponse; nextResponse = 'success';
      if (mode === 'hold') { held.push({ route, result }); return; }
      if (mode === 'abort') return route.abort('failed');
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(result) });
    }
    unexpectedApiCalls.push(`${request.method()} ${url.pathname}`);
    return route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: 'Unexpected isolated lifecycle request' }) });
  });
  await context.routeWebSocket('**/*', (socket) => {
    const url = new URL(socket.url());
    if (url.protocol === 'ws:' && url.host === new URL(origin).host) return socket.connectToServer();
    externalAttempts.push({ host: url.host, path: url.pathname }); socket.close({ code: 1008, reason: 'External fixture socket blocked' });
  });
  await page.goto(new URL('/tests/browser/private-files-store.html', origin).href);
  await page.getByTestId('store-cloud-sign-in').waitFor({ timeout: 30000 });
  await signIn();
  assert.deepEqual(failures, []);
  {
    await page.waitForFunction(() => window.__fileStoreTest.os.state.users.some((user) => user.id === 'file-store-staff'));
    const actions = [
      ['role', (os) => os.updateUserRole('file-store-staff', 'finance_controller')],
      ['profile', (os) => os.updateUserProfile('file-store-staff', { name: 'FALSE LOCAL NAME', title: 'FALSE LOCAL TITLE' })],
      ['delete', (os) => os.removeLocalStaffMember('file-store-staff')],
      ['add', (os) => os.addLocalStaffMember({ name: 'FALSE LOCAL USER', email: 'false-local@example.test', title: 'Fake', departmentId: 'dept-sales', role: 'sales_executive' })],
      ['purge', (os) => os.purgeDemoTestUsers()],
    ];
    const usersBefore = await page.evaluate(() => window.__fileStoreTest.os.state.users);
    const auditsBefore = await page.evaluate(() => window.__fileStoreTest.os.state.auditLogs);
    for (const [name, action] of actions) {
      const warningsBefore = await page.evaluate(() => window.__fileStoreTest.os.toasts.map((toast) => toast.id));
      await page.evaluate((source) => { const run = new Function('os', 'return (' + source + ')(os)'); run(window.__fileStoreTest.os); }, action.toString());
      await page.waitForFunction((ids) => window.__fileStoreTest.os.toasts.some((toast) => toast.title === 'Account unchanged' && !ids.includes(toast.id)), warningsBefore);
      assert.deepEqual(await page.evaluate(() => window.__fileStoreTest.os.state.users), usersBefore, name + ' must not mutate a cloud directory projection');
      assert.deepEqual(await page.evaluate(() => window.__fileStoreTest.os.state.auditLogs), auditsBefore, name + ' must not fabricate a cloud account audit');
    }
    assert.equal(await page.evaluate(() => window.__fileStoreTest.os.toasts.some((toast) => toast.tone === 'success')), false);
    assert.deepEqual(failures, []);
    mark('cloud-account-local-CRUD-and-purge-fail-closed-in-real-provider', { blockedMethods: 5, falseSuccessToasts: 0 });
    await page.getByTestId('file-store-view-admin').click();
    await page.getByRole('button', { name: 'Open Cloud account management', exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Add Staff', exact: true }).count(), 0);
    assert.equal(await page.getByRole('button', { name: 'Edit Title', exact: true }).count(), 0);
    assert.equal(await page.getByTitle('Delete account', { exact: true }).count(), 0);
    assert.equal(await page.getByRole('button', { name: 'Manage in Cloud', exact: true }).count(), usersBefore.length);
    await page.getByRole('button', { name: 'Open Cloud account management', exact: true }).click();
    assert.equal(await page.locator('#cloud-account-management').isVisible(), true);
    mark('cloud-admin-directory-removes-local-account-actions-and-opens-real-RBAC-panel');
    await page.getByTestId('file-store-view-documents').click();
  }
  {
    const departments = await page.evaluate(() => window.__fileStoreTest.os.state.departments);
    const audits = await page.evaluate(() => window.__fileStoreTest.os.state.auditLogs);
    await page.evaluate(() => {
      const os = window.__fileStoreTest.os;
      os.addDepartment({ code: 'FALSE_LOCAL', name: 'False Local Department', monthlyTargetUsd: 123 });
      os.updateDepartment(os.state.departments[0].id, { name: 'False Local Rename', monthlyTargetUsd: 456 });
    });
    await page.waitForFunction(() => window.__fileStoreTest.os.toasts.some((toast) => toast.title === 'Department catalog unchanged'));
    assert.deepEqual(await page.evaluate(() => window.__fileStoreTest.os.state.departments), departments);
    assert.deepEqual(await page.evaluate(() => window.__fileStoreTest.os.state.auditLogs), audits);
    await page.getByTestId('file-store-view-admin').click();
    await page.getByRole('button', { name: 'Master Data', exact: true }).click();
    await page.getByText('Corporate Departments', { exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Add Department', exact: true }).count(), 0);
    await page.getByText(/The department catalog is read-only/).waitFor();
    mark('cloud-department-local-create-edit-blocked-and-taxonomy-preserved');
    await page.getByRole('button', { name: 'Backup & Diagnostics', exact: true }).click();
    await page.getByRole('button', { name: 'Export Data / Metadata JSON', exact: true }).waitFor();
    await page.getByText(/This tool does not export legacy file cache/).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Export Backup JSON', exact: true }).count(), 0);
    mark('backup-screen-explicitly-excludes-originals-and-legacy-cache');
    await page.getByRole('button', { name: 'Users & RBAC', exact: true }).click();
    const assign = page.getByRole('combobox', { name: 'Assign team for Cloud Directory Staff', exact: true });
    await assign.waitFor();
    await assign.selectOption('file-store-manager');
    await page.waitForFunction(() => window.__fileStoreTest.transport.pendingManagerCount === 1);
    assert.equal(await assign.isDisabled(), true);
    await page.getByText('Waiting for Cloud to confirm the team assignment…', { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => window.__fileStoreTest.os.state.users.find((user) => user.id === 'file-store-staff').managerId), undefined);
    assert.deepEqual(await page.evaluate(() => window.__fileStoreTest.os.state.auditLogs), audits);
    assert.equal(await page.evaluate(() => window.__fileStoreTest.os.toasts.some((toast) => toast.tone === 'success')), false);
    await page.evaluate(() => { window.__fileStoreTest.os.updateUserManager('file-store-staff', undefined); });
    assert.equal(await page.evaluate(() => window.__fileStoreTest.transport.managerCalls.length), 1, 'A second command for the pending target must not be sent.');
    await page.evaluate(() => window.__fileStoreTest.transport.rejectManager());
    await page.waitForFunction(() => window.__fileStoreTest.os.pendingManagerAssignmentIds.length === 0);
    assert.equal(await assign.isDisabled(), false);
    assert.equal(await page.evaluate(() => window.__fileStoreTest.os.state.users.find((user) => user.id === 'file-store-staff').managerId), undefined);
    assert.deepEqual(await page.evaluate(() => window.__fileStoreTest.os.state.auditLogs), audits);
    assert.equal(await page.evaluate(() => window.__fileStoreTest.os.toasts.some((toast) => toast.tone === 'success')), false);
    mark('manager-pending-and-rejected-command-preserve-directory-audit-and-no-success', { duplicateCommandBlocked: true });

    await assign.selectOption('file-store-manager');
    await page.waitForFunction(() => window.__fileStoreTest.transport.pendingManagerCount === 1);
    await page.evaluate(() => window.__fileStoreTest.transport.acknowledgeManager(false));
    await page.waitForFunction(() => window.__fileStoreTest.os.toasts.some((toast) => toast.title === 'Cloud saved the team assignment.'));
    assert.equal(await page.evaluate(() => window.__fileStoreTest.os.state.auditLogs.filter((entry) => entry.action === 'TEAM_MANAGER_ASSIGNED').length), 1);
    assert.equal(await page.evaluate(() => window.__fileStoreTest.os.state.users.find((user) => user.id === 'file-store-staff').managerId), undefined, 'The directory snapshot is the only writer even after command ACK.');
    await page.evaluate(() => window.__fileStoreTest.transport.emitDirectory());
    await page.waitForFunction(() => window.__fileStoreTest.os.state.users.find((user) => user.id === 'file-store-staff').managerId === 'file-store-manager');
    mark('manager-success-audit-follows-ACK-and-directory-follows-confirmed-snapshot');

    const beforeLateAudit = await page.evaluate(() => window.__fileStoreTest.os.state.auditLogs);
    const beforeLateToasts = await page.evaluate(() => window.__fileStoreTest.os.toasts.map((toast) => toast.id));
    await page.evaluate(() => { window.__fileStoreTest.os.updateUserManager('usr-se', 'file-store-manager'); });
    await page.waitForFunction(() => window.__fileStoreTest.transport.pendingManagerCount === 1);
    await page.evaluate(() => window.__fileStoreTest.transport.replaceSession(true));
    await page.evaluate(() => window.__fileStoreTest.transport.acknowledgeManager(false));
    await page.waitForFunction(() => window.__fileStoreTest.os.pendingManagerAssignmentIds.length === 0 && window.__fileStoreTest.os.syncPendingCount === 0);
    assert.equal(await page.evaluate(() => window.__fileStoreTest.os.state.users.find((user) => user.id === 'usr-se').managerId), undefined);
    assert.deepEqual(await page.evaluate(() => window.__fileStoreTest.os.state.auditLogs), beforeLateAudit);
    assert.equal(await page.evaluate((ids) => window.__fileStoreTest.os.toasts.some((toast) => !ids.includes(toast.id)), beforeLateToasts), false);
    mark('manager-late-ACK-from-replaced-same-UID-Firebase-session-is-discarded');
    await page.getByTestId('file-store-view-documents').click();
  }
  {
    const company = { companyName: 'Confirmed Fixture Company', minMarginApprovalPct: 9, maxDiscountNoApprovalPct: 5,
      enforceMakerCheckerProfit: true, usdToVnd: 26000, usdToEur: 0.9, usdToCny: 7, usdToSgd: 1.3, usdToJpy: 150, updatedBy: 'file-store-admin' };
    await page.evaluate((settings) => window.__fileStoreTest.transport.emitCompanySettings(settings), company);
    await page.waitForFunction(() => window.__fileStoreTest.os.state.company.usdToCurrency.EUR === 0.9);
    await page.getByTestId('file-store-view-admin').click();
    await page.getByRole('button', { name: 'Company & FX', exact: true }).click();
    const eur = page.getByText('USD → EUR', { exact: true }).locator('..').getByRole('spinbutton');
    await eur.waitFor();
    assert.equal(await eur.inputValue(), '0.9');
    const originalCompany = await page.evaluate(() => window.__fileStoreTest.os.state.company);
    const originalAudit = await page.evaluate(() => window.__fileStoreTest.os.state.auditLogs);
    const beforeSettingsToasts = await page.evaluate(() => window.__fileStoreTest.os.toasts.map((toast) => toast.id));
    await eur.fill('0.91');
    await page.getByRole('button', { name: 'Save System Policies', exact: true }).click();
    await page.waitForFunction(() => window.__fileStoreTest.transport.pendingSettingsCount === 1);
    assert.equal(await page.getByRole('button', { name: 'Waiting for confirmation…', exact: true }).isDisabled(), true);
    assert.equal(await eur.isDisabled(), true);
    assert.deepEqual(await page.evaluate(() => window.__fileStoreTest.os.state.company), originalCompany);
    assert.deepEqual(await page.evaluate(() => window.__fileStoreTest.os.state.auditLogs), originalAudit);
    assert.equal(await page.evaluate((ids) => window.__fileStoreTest.os.toasts.some((toast) => toast.tone === 'success' && !ids.includes(toast.id)), beforeSettingsToasts), false);
    assert.deepEqual(await page.evaluate(() => window.__fileStoreTest.transport.settingsCalls[0]), { updatedBy: 'file-store-admin', usdToEur: 0.91 });
    const duplicate = await page.evaluate(() => window.__fileStoreTest.os.updateCompanySettings({ usdToCurrency: { JPY: 149 } }));
    assert.equal(duplicate, false);
    assert.equal(await page.evaluate(() => window.__fileStoreTest.transport.settingsCalls.length), 1, 'StrictMode and a duplicate call must not double-submit settings.');
    await page.evaluate(() => window.__fileStoreTest.transport.rejectSettings());
    await page.getByRole('button', { name: 'Save System Policies', exact: true }).waitFor();
    assert.equal(await eur.inputValue(), '0.91', 'A failed command must retain the reviewed draft.');
    assert.deepEqual(await page.evaluate(() => window.__fileStoreTest.os.state.company), originalCompany);
    assert.deepEqual(await page.evaluate(() => window.__fileStoreTest.os.state.auditLogs), originalAudit);
    assert.equal(await page.evaluate((ids) => window.__fileStoreTest.os.toasts.some((toast) => toast.tone === 'success' && !ids.includes(toast.id)), beforeSettingsToasts), false);
    mark('company-pending-rejected-command-keeps-confirmed-policy-audit-and-draft', { actualValidator: true, duplicateCommandBlocked: true });

    await page.getByRole('button', { name: 'Save System Policies', exact: true }).click();
    await page.waitForFunction(() => window.__fileStoreTest.transport.pendingSettingsCount === 1);
    await page.evaluate(() => window.__fileStoreTest.transport.acknowledgeSettings(false));
    await page.waitForFunction(() => window.__fileStoreTest.os.toasts.some((toast) => toast.title === 'System settings saved'));
    assert.equal(await page.evaluate(() => window.__fileStoreTest.os.state.company.usdToCurrency.EUR), 0.9, 'An ACK without a settings snapshot must not mutate the company projection.');
    assert.equal(await page.evaluate(() => window.__fileStoreTest.os.state.auditLogs.filter((entry) => entry.action === 'SETTINGS_UPDATED').length), 1);
    await page.evaluate(() => window.__fileStoreTest.transport.emitCompanySettings(window.__fileStoreTest.transport.companySettings));
    await page.waitForFunction(() => window.__fileStoreTest.os.state.company.usdToCurrency.EUR === 0.91);
    assert.equal(await eur.inputValue(), '0.91');
    const fx = JSON.parse(await page.getByTestId('shared-fx-observer').textContent());
    assert.deepEqual(fx, { eur: 0.91, vnd: 26000, jpy: 150, eurToUsd: 1 / 0.91 });
    mark('company-ACK-before-snapshot-and-confirmed-FX-reaches-form-and-second-consumer');

    await eur.fill('0');
    await page.getByRole('button', { name: 'Save System Policies', exact: true }).click();
    await page.waitForFunction(() => window.__fileStoreTest.os.toasts.some((toast) => toast.title === 'Invalid settings or exchange rates'));
    assert.equal(await page.evaluate(() => window.__fileStoreTest.transport.settingsCalls.length), 2);
    assert.equal(await page.evaluate(() => window.__fileStoreTest.os.state.company.usdToCurrency.EUR), 0.91);
    mark('zero-FX-is-rejected-by-production-validator-before-cloud-save');

    await eur.fill('0.92');
    await page.evaluate(() => window.__fileStoreTest.transport.emitCompanySettings({ ...window.__fileStoreTest.transport.companySettings, usdToVnd: 27000 }));
    await page.waitForFunction(() => window.__fileStoreTest.os.state.company.usdToCurrency.VND === 27000);
    assert.equal(await eur.inputValue(), '0.92', 'A concurrent snapshot must not silently replace the local draft.');
    await page.getByRole('button', { name: 'Save System Policies', exact: true }).click();
    await page.waitForFunction(() => window.__fileStoreTest.os.toasts.some((toast) => toast.title === 'Settings changed on another device'));
    assert.equal(await page.evaluate(() => window.__fileStoreTest.transport.settingsCalls.length), 2, 'A stale draft must not write over the current settings.');
    await page.getByRole('button', { name: 'Reload current settings', exact: true }).click();
    assert.equal(await eur.inputValue(), '0.91');
    await eur.fill('0.92');
    await page.getByRole('button', { name: 'Save System Policies', exact: true }).click();
    await page.waitForFunction(() => window.__fileStoreTest.transport.pendingSettingsCount === 1);
    assert.deepEqual(await page.evaluate(() => window.__fileStoreTest.transport.settingsCalls.at(-1)), { updatedBy: 'file-store-admin', usdToEur: 0.92 });
    await page.evaluate(() => window.__fileStoreTest.transport.acknowledgeSettings());
    await page.waitForFunction(() => window.__fileStoreTest.os.state.company.usdToCurrency.EUR === 0.92 && window.__fileStoreTest.os.syncPendingCount === 0);
    assert.equal(await page.evaluate(() => window.__fileStoreTest.os.state.company.usdToCurrency.VND), 27000);
    assert.equal(await page.evaluate(() => window.__fileStoreTest.os.state.company.usdToCurrency.JPY), 150);
    mark('stale-company-draft-blocks-save-and-reviewed-EUR-patch-preserves-VND-JPY');

    const beforeLateAudit = await page.evaluate(() => window.__fileStoreTest.os.state.auditLogs);
    const beforeLateToasts = await page.evaluate(() => window.__fileStoreTest.os.toasts.map((toast) => toast.id));
    const jpy = page.getByText('USD → JPY', { exact: true }).locator('..').getByRole('spinbutton');
    await jpy.fill('148');
    await page.getByRole('button', { name: 'Save System Policies', exact: true }).click();
    await page.waitForFunction(() => window.__fileStoreTest.transport.pendingSettingsCount === 1);
    assert.equal(await jpy.isDisabled(), true);
    await page.evaluate(() => window.__fileStoreTest.transport.replaceSession(true));
    await page.waitForFunction(() => !document.querySelector('button[type=submit]')?.textContent?.includes('Waiting for confirmation'));
    await page.getByRole('button', { name: 'Save System Policies', exact: true }).waitFor();
    assert.equal(await jpy.isDisabled(), false);
    assert.equal(await jpy.inputValue(), '150', 'A new Firebase session must not inherit the previous session\'s form draft.');
    await page.evaluate(() => window.__fileStoreTest.transport.acknowledgeSettings(false));
    await page.waitForFunction(() => window.__fileStoreTest.os.syncPendingCount === 0);
    assert.equal(await page.evaluate(() => window.__fileStoreTest.os.state.company.usdToCurrency.JPY), 150);
    assert.deepEqual(await page.evaluate(() => window.__fileStoreTest.os.state.auditLogs), beforeLateAudit);
    assert.equal(await page.evaluate((ids) => window.__fileStoreTest.os.toasts.some((toast) => !ids.includes(toast.id)), beforeLateToasts), false);
    mark('company-same-UID-session-clears-old-form-draft-and-discards-late-ACK-audit-toast');
    await page.getByTestId('file-store-view-documents').click();
  }
  assert.equal(await page.evaluate(() => window.__fileStoreTest.os.state.documents.length), 0);
  await page.getByRole('button', { name: 'Upload Document', exact: true }).click();
  await selectFile('real-provider-v1.pdf', firstBytes, 'application/pdf');
  nextResponse = 'hold';
  await page.getByRole('button', { name: 'Store original file', exact: true }).click();
  await until(() => held.length === 1, 'first document upload');
  assert.equal(await page.evaluate(() => window.__fileStoreTest.os.state.documents.length), 0);
  const first = await releaseHttp();
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(() => window.__fileStoreTest.os.state.documents.length), 0, 'HTTP ACK must not manually insert a document.');
  await page.evaluate((document) => window.__fileStoreTest.transport.put('document', document), first.document);
  await page.waitForFunction(() => window.__fileStoreTest.os.state.documents.length === 1);
  assert.equal(await page.evaluate(() => window.__fileStoreTest.transport.batches.some((batch) => batch.some((write) => write.data.kind === 'document'))), false);
  mark('document-HTTP-ACK-before-snapshot-has-single-projection-writer');

  await page.getByRole('button', { name: 'Upload new version', exact: true }).click();
  await selectFile('real-provider-v2.csv', secondBytes, 'text/csv');
  nextResponse = 'hold';
  await page.getByRole('button', { name: 'Store original file', exact: true }).click();
  await until(() => held.length === 1, 'version HTTP response');
  assert.equal(calls.at(-1).metadata.expectedRevision, 1);
  const second = held[0].result;
  await page.evaluate((document) => window.__fileStoreTest.transport.put('document', document), second.document);
  await page.waitForFunction(() => window.__fileStoreTest.os.state.documents[0]?.currentVersion === 2);
  assert.equal(await page.getByRole('dialog').isVisible(), true);
  await releaseHttp();
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(() => window.__fileStoreTest.os.state.documents[0].versions.length), 2);
  mark('document-snapshot-before-HTTP-ACK-preserves-version-and-no-false-local-diff');

  // A server commit can reach the listener while its HTTP response is lost.
  // Retry must keep the original operation/revision even after hydration moves on.
  await page.getByRole('button', { name: 'Upload new version', exact: true }).click();
  await selectFile('real-provider-v3.txt', Buffer.from('ORIGINAL LOST RESPONSE VERSION THREE'), 'text/plain');
  nextResponse = 'abort';
  await page.getByRole('button', { name: 'Store original file', exact: true }).click();
  await page.getByRole('dialog').getByRole('alert').waitFor();
  const lostAttempt = calls.at(-1);
  assert.equal(lostAttempt.metadata.expectedRevision, 2);
  await page.evaluate((document) => window.__fileStoreTest.transport.put('document', document), lostAttempt.result.document);
  await page.waitForFunction(() => window.__fileStoreTest.os.state.documents[0].currentVersion === 3);
  await page.getByRole('dialog').getByRole('button', { name: 'Retry', exact: true }).click();
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
  const retryAttempt = calls.at(-1);
  assert.equal(retryAttempt.metadata.operationId, lostAttempt.metadata.operationId);
  assert.equal(retryAttempt.metadata.expectedRevision, 2, 'A refreshed projection must not turn a retry into a fourth version.');
  assert.deepEqual(retryAttempt.bytes, lostAttempt.bytes);
  assert.equal(await page.evaluate(() => window.__fileStoreTest.os.state.documents[0].versions.length), 3);
  assert.equal(documents.get(first.document.id).document.versions.length, 3);
  mark('lost-version-HTTP-response-after-snapshot-retries-original-operation-and-revision', { committedVersions: 3, retryDidNotCreateVersion: true });

  for (const view of ['team', 'connect']) {
    await page.getByTestId('file-store-view-' + view).click();
    const initialMessages = await page.evaluate(() => window.__fileStoreTest.os.state.chatMessages.length);
    await page.evaluate(() => window.__fileStoreTest.transport.setCommitMode('hold'));
    const input = page.locator('input[type=file]').first();
    const bytes = Buffer.from('REAL-PROVIDER-CHAT-' + view);
    await input.setInputFiles({ name: 'real-provider-' + view + '.txt', mimeType: 'text/plain', buffer: bytes });
    nextResponse = 'hold';
    await page.getByRole('button', { name: 'Send message', exact: true }).click();
    await until(() => held.length === 1, 'chat upload response');
    assert.equal(await page.evaluate(() => window.__fileStoreTest.os.state.chatMessages.length), initialMessages);
    const response = await releaseHttp();
    await page.waitForFunction((length) => window.__fileStoreTest.os.state.chatMessages.length === length + 1, initialMessages);
    const message = await page.evaluate(() => window.__fileStoreTest.os.state.chatMessages.at(-1));
    assert.equal(message.deliveryStatus, 'SENDING');
    assert.equal(message.attachments[0].fileId, response.file.fileId);
    assert.equal(message.attachments[0].sizeBytes, bytes.length);
    await page.waitForFunction(() => window.__fileStoreTest.transport.pendingCount === 1);
    assert.equal(await page.evaluate(() => window.__fileStoreTest.os.state.chatMessages.at(-1).deliveryStatus), 'SENDING');
    await page.evaluate(() => window.__fileStoreTest.transport.releaseBatch(false));
    await page.waitForFunction(() => window.__fileStoreTest.os.state.chatMessages.at(-1).deliveryStatus === 'SENT');
    await page.evaluate(() => window.__fileStoreTest.transport.emit());
    assert.equal(await page.evaluate(() => window.__fileStoreTest.os.state.chatMessages.length), initialMessages + 1);
    const cache = await page.evaluate(() => Object.values(localStorage).join('\n'));
    assert.ok(!cache.includes('localDataBase64') && !cache.includes(bytes.toString('base64')));
    mark(view + '-chat-real-provider-distinguishes-upload-ACK-from-message-ACK', { immutableReceiptFields: Object.keys(message.attachments[0]).length });
  }

  await page.getByTestId('file-store-view-documents').click();
  await page.getByRole('button', { name: 'Upload Document', exact: true }).click();
  await selectFile('old-session-pending.txt', Buffer.from('OLD SESSION ORIGINAL'), 'text/plain');
  nextResponse = 'hold';
  await page.getByRole('button', { name: 'Store original file', exact: true }).click();
  await until(() => held.length === 1, 'old-session held upload');
  const oldSuccessIds = await page.evaluate(() => window.__fileStoreTest.os.toasts.filter((toast) => toast.tone === 'success').map((toast) => toast.id));
  await page.evaluate(() => window.__fileStoreTest.signOut());
  await page.waitForFunction(() => !window.__fileStoreTest.os.state.isAuthenticated);
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
  await releaseHttp();
  await page.waitForFunction(() => window.__fileStoreTest.os.syncPendingCount === 0);
  assert.equal(await page.evaluate(() => window.__fileStoreTest.os.state.documents.length), 0);
  assert.equal(await page.evaluate((ids) => window.__fileStoreTest.os.toasts.some((toast) => toast.tone === 'success' && !ids.includes(toast.id)), oldSuccessIds), false);
  const cached = await page.evaluate(() => Object.values(localStorage).join('\n'));
  assert.ok(!cached.includes('OLD SESSION ORIGINAL') && !cached.includes(Buffer.from('OLD SESSION ORIGINAL').toString('base64')) && !cached.includes('localDataBase64'));
  mark('sign-out-during-upload-rejects-late-ACK-clears-projection-and-keeps-bytes-out-of-cache');

  assert.deepEqual(externalAttempts, []);
  assert.deepEqual(unexpectedApiCalls, []);
  assert.deepEqual(failures, []);
  const expectedTransportErrors = consoleErrors.filter((message) => message === 'Failed to load resource: net::ERR_FAILED');
  assert.equal(expectedTransportErrors.length, 1, 'Only the intentionally lost HTTP response may log a transport failure.');
  assert.deepEqual(consoleErrors.filter((message) => !expectedTransportErrors.includes(message)), []);
  const result = { passed: true, checkedAt: new Date().toISOString(), realOsProvider: true, realWorkspaceCloudSync: true, realProjection: true,
    realHttpClient: true, strictMode: true, cases: checks, httpCalls: calls.length,
    externalProviderAttempts: 0, unexpectedApiCalls: 0, unhandledErrors: 0, expectedTransportErrors: expectedTransportErrors.length, unexpectedConsoleErrors: 0,
    limitations: ['Firebase identity, Firestore query/batch transport and file HTTP backend are isolated fixtures.',
      'No live Firebase rules, production backend/disk, Windows, migration or cross-device acceptance claim.'] };
  await mkdir('test-results', { recursive: true });
  await writeFile('test-results/private-files-store-browser-smoke.json', JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  console.error('LIFECYCLE DIAGNOSTIC', JSON.stringify({ checks, failures, consoleErrors, externalAttempts, unexpectedApiCalls, httpCalls: calls.length }));
  throw error;
} finally {
  for (const entry of held) await entry.route.abort('failed').catch(() => undefined);
  await context?.close(); await browser?.close(); await fixtureServer.close();
}
