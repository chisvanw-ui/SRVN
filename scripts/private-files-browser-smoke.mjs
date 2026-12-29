import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createServer } from 'vite';

// Real rendered views + privateFilesApi/authenticatedFetch, isolated from live
// Firebase. The context/auth substitutions exist ONLY on this test Vite server.
const fixtureRoot = path.resolve('tests/browser');
const fixtureServer = await createServer({
  cacheDir: 'node_modules/.vite-private-files-browser',
  plugins: [{
    name: 'isolated-private-files-fixture', enforce: 'pre',
    resolveId(source, importer) {
      if (/(?:^|\/)OsContext(?:\.tsx)?$/.test(source)) return path.join(fixtureRoot, 'privateFilesContext.tsx');
      if (source === './firebase' && /\/src\/lib\/(?:apiClient|privateFilesApi)\.ts$/.test(importer || '')) {
        return path.join(fixtureRoot, 'privateFilesAuth.ts');
      }
    },
  }],
  server: { host: '127.0.0.1', port: 0, hmr: false, ws: { host: '127.0.0.1', protocol: 'ws' }, watch: null },
});
await fixtureServer.listen();
const origin = new URL(fixtureServer.resolvedUrls.local[0]).origin;
assert.equal(new URL(origin).hostname, '127.0.0.1');
await mkdir('test-results', { recursive: true });
const checks = [];
const errors = [];
const consoleErrors = [];
const externalAttempts = [];
const unexpectedApiCalls = [];
const calls = [];
const held = [];
const documents = new Map();
const originalBytes = new Map();
const receipts = new Map();
let nextResponse = 'success';
let browser;
let context;
let page;
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const stamp = '2026-12-29T00:00:00.000Z';
const firstBytes = Buffer.from('%PDF-1.7\nPRIVATE-BROWSER-ORIGINAL-V1\n%%EOF\n', 'utf8');
const firstName = 'Chứng từ gốc v1.pdf';
const secondBytes = Buffer.from('PRIVATE-BROWSER-ORIGINAL-V2\nSố kiện,Trọng lượng\n3,48.5\n', 'utf8');
const secondName = 'Bản gốc v2.csv';
function receipt(fileName, mimeType, bytes, identity) {
  const result = { fileId: 'fil_' + sha256(Buffer.from(identity)), fileName, mimeType, sizeBytes: bytes.length,
    checksumSha256: sha256(bytes), uploadedAt: stamp };
  originalBytes.set(result.fileId, Buffer.from(bytes));
  return result;
}
function responseForUpload(meta, bytes, pathname) {
  const operationKey = pathname + ':' + meta.operationId;
  if (receipts.has(operationKey)) return receipts.get(operationKey);
  const file = receipt(meta.fileName, meta.mimeType, bytes, operationKey);
  let response;
  if (pathname === '/api/files/chat') {
    response = { ok: true, file, attachment: { ...file, id: meta.attachmentId, fileSizeKb: Math.ceil(bytes.length / 1024),
      category: meta.category, accessLevel: meta.accessLevel, uploadStatus: 'UPLOADED' } };
  } else {
    const previous = meta.documentId ? documents.get(meta.documentId) : undefined;
    const version = previous ? previous.revision + 1 : 1;
    const document = { ...(previous?.document || meta.document), id: previous?.document.id || 'fixture-document-' + documents.size,
      mimeType: file.mimeType, createdAt: stamp.slice(0, 10), currentVersion: version,
      versions: [...(previous?.document.versions || []), { ...file, version, uploadedBy: 'Files Fixture Admin',
        fileSizeKb: Math.ceil(file.sizeBytes / 1024), notes: meta.notes || '' }] };
    response = { ok: true, document, revision: version, file };
    documents.set(document.id, response);
  }
  receipts.set(operationKey, response);
  return response;
}
async function until(predicate, description, timeout = 15_000) {
  const deadline = Date.now() + timeout;
  while (!predicate()) {
    if (Date.now() >= deadline) throw new Error('Timed out: ' + description);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}
async function release() {
  await until(() => held.length > 0, 'a held response');
  const pending = held.shift();
  // A scope/logout transition intentionally aborts its old request.
  await pending.route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(pending.response) }).catch(() => undefined);
  return pending.response;
}
function mark(name, detail = {}) { checks.push({ case: name, ...detail }); console.log('PASS: ' + name); }
async function open(view = 'documents') {
  await page.goto(new URL('/tests/browser/private-files.html', origin).href);
  await page.getByTestId('fixture-view-' + view).waitFor({ timeout: 30_000 });
  await page.getByTestId('fixture-view-' + view).click();
}
async function assertNoDraftPersistence(fileNames) {
  const cache = await page.evaluate(() => ({ local: Object.values(localStorage).join('\n'), session: Object.values(sessionStorage).join('\n') }));
  for (const name of fileNames) {
    assert.ok(!cache.local.includes(name) && !cache.session.includes(name), 'Unsubmitted File draft names must stay out of persisted business state.');
  }
  assert.ok(!cache.local.includes('localDataBase64') && !cache.session.includes('localDataBase64'));
  assert.ok(!cache.local.includes(firstBytes.toString('base64')) && !cache.session.includes(firstBytes.toString('base64')));
}
async function downloadVersion(fileName, bytes) {
  const downloadEvent = page.waitForEvent('download');
  await page.getByRole('button', { name: fileName, exact: true }).click();
  const download = await downloadEvent;
  assert.equal(download.suggestedFilename(), fileName);
  assert.equal(await download.failure(), null);
  assert.deepEqual(await readFile(await download.path()), bytes);
}
try {
  browser = await chromium.launch({ headless: true,
    ...(process.env.SRVN_CHROMIUM_PATH ? { executablePath: process.env.SRVN_CHROMIUM_PATH } : {}), args: ['--no-sandbox'] });
  context = await browser.newContext({ viewport: { width: 1440, height: 1100 }, acceptDownloads: true, serviceWorkers: 'block' });
  await context.addInitScript(() => {
    const create = URL.createObjectURL.bind(URL), revoke = URL.revokeObjectURL.bind(URL);
    window.__fixtureBlobUrls = { created: [], revoked: [] };
    URL.createObjectURL = (blob) => { const value = create(blob); window.__fixtureBlobUrls.created.push(value); return value; };
    URL.revokeObjectURL = (value) => { window.__fixtureBlobUrls.revoked.push(value); revoke(value); };
  });
  page = await context.newPage();
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') consoleErrors.push(message.text()); });
  await context.route('**/*', async (route) => {
    const request = route.request(), url = new URL(request.url());
    if (['data:', 'blob:'].includes(url.protocol)) return route.continue();
    if (url.origin !== origin) { externalAttempts.push(url.origin + url.pathname); return route.abort('blockedbyclient'); }
    if (!url.pathname.startsWith('/api/')) return route.continue();
    try {
      assert.equal(request.headers().authorization, 'Bearer isolated-private-files-fixture-token');
      assert.equal(url.search, '', 'Credentials/context must not be put into query strings.');
      if (request.method() === 'POST' && ['/api/files/documents', '/api/files/chat'].includes(url.pathname)) {
        assert.equal(request.headers()['content-type'], 'application/octet-stream');
        const metadata = JSON.parse(Buffer.from(request.headers()['x-sunrise-file-metadata'], 'base64url').toString('utf8'));
        const bytes = request.postDataBuffer();
        assert.ok(bytes && bytes.length > 0);
        const response = responseForUpload(metadata, bytes, url.pathname);
        calls.push({ method: 'POST', path: url.pathname, metadata, bytes: Buffer.from(bytes), response });
        const planned = nextResponse; nextResponse = 'success';
        if (planned === 'abort') return route.abort('failed'); // Simulates lost ACK after an uncertain commit.
        if (planned === 'hold') { held.push({ route, response }); return; }
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(response) });
      }
      if (request.method() === 'POST' && url.pathname === '/api/files/vault-copy') {
        const metadata = request.postDataJSON();
        const file = [...receipts.values()].find((item) => item.attachment?.id === metadata.attachmentId)?.file || seedReceipt;
        const response = responseForUpload({ ...metadata, fileName: file.fileName, mimeType: file.mimeType },
          originalBytes.get(file.fileId), '/api/files/documents');
        calls.push({ method: 'POST', path: url.pathname, metadata, response });
        const planned = nextResponse; nextResponse = 'success';
        if (planned === 'hold') { held.push({ route, response }); return; }
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(response) });
      }
      const versionMatch = url.pathname.match(/^\/api\/files\/documents\/([^/]+)\/versions\/(\d+)$/);
      if (request.method() === 'GET' && versionMatch) {
        const version = documents.get(versionMatch[1])?.document.versions.find((item) => item.version === Number(versionMatch[2]));
        assert.ok(version);
        calls.push({ method: 'GET', path: url.pathname });
        return route.fulfill({ status: 200, headers: { 'Content-Type': version.mimeType,
          'Cache-Control': 'private, no-store', 'Content-Length': String(version.sizeBytes) },
          body: originalBytes.get(version.fileId) });
      }
      unexpectedApiCalls.push(request.method() + ' ' + url.pathname);
      return route.fulfill({ status: 403, json: { error: 'Unmocked API is forbidden in this fixture.' } });
    } catch (error) {
      errors.push('Fixture transport: ' + (error instanceof Error ? error.message : String(error)));
      return route.fulfill({ status: 500, json: { error: 'Isolated fixture transport failed.' } }).catch(() => undefined);
    }
  });
  await context.routeWebSocket('**/*', (socket) => {
    const url = new URL(socket.url());
    if (url.protocol === 'ws:' && url.host === new URL(origin).host) { socket.connectToServer(); return; }
    externalAttempts.push(url.origin + url.pathname); socket.close({ code: 1008, reason: 'Only the fixture origin is permitted.' });
  });
  const seedReceipt = receipt('Source original.pdf', 'application/pdf', firstBytes, 'fixture-source-original');
  const seedAttachment = { ...seedReceipt, id: 'fixture-source-attachment', fileSizeKb: Math.ceil(firstBytes.length / 1024),
    category: 'BILL_OF_LADING', accessLevel: 'DEPARTMENT', uploadStatus: 'UPLOADED' };

  // 1. A real File is mandatory. Unknown outcome retains the same File and
  // operation ID; the real form stays open until a valid server receipt arrives.
  await open();
  await page.getByRole('button', { name: 'Upload Document', exact: true }).click();
  let dialog = page.getByRole('dialog');
  assert.equal(await dialog.getByRole('button', { name: 'Store original file', exact: true }).isDisabled(), true);
  await dialog.locator('form').evaluate((form) => form.requestSubmit());
  assert.equal(calls.length, 0);
  await dialog.locator('input[type=file]').setInputFiles({ name: firstName, mimeType: 'application/pdf', buffer: firstBytes });
  await assertNoDraftPersistence([firstName]);
  nextResponse = 'abort';
  await dialog.getByRole('button', { name: 'Store original file', exact: true }).click();
  await dialog.getByRole('alert').waitFor();
  assert.equal(await dialog.locator('input[type=file]').evaluate((input) => input.files[0].name), firstName);
  assert.equal(await dialog.locator('input[type=file]').evaluate((input) => input.files[0].size), firstBytes.length);
  assert.deepEqual(calls[0].bytes, firstBytes);
  nextResponse = 'hold';
  await dialog.getByRole('button', { name: 'Retry', exact: true }).click();
  await until(() => held.length === 1, 'document retry held');
  assert.equal(await dialog.isVisible(), true);
  assert.equal(await page.evaluate(() => window.__privateFilesTest.observations.toasts.filter((toast) => toast.tone === 'success').length), 0);
  assert.equal(calls[1].metadata.operationId, calls[0].metadata.operationId);
  assert.deepEqual(calls[1].bytes, calls[0].bytes);
  const firstResponse = await release();
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(() => window.__privateFilesTest.documents.length), 0, 'An ACK alone must not invent a synchronized document.');
  await page.evaluate((response) => window.__privateFilesTest.applyDocument(response.document, response.revision), firstResponse);
  mark('document-real-file-required-and-retry-keeps-bytes-operation-until-ACK', { uploadAttempts: 2, committedDocuments: documents.size });

  // 2. Upload a true second version and retrieve both originals by the filenames
  // and byte sequences supplied to the real rendered form.
  await page.getByRole('button', { name: 'Upload new version', exact: true }).click();
  dialog = page.getByRole('dialog');
  assert.equal(await dialog.getByRole('button', { name: 'Store original file', exact: true }).isDisabled(), true);
  await dialog.locator('input[type=file]').setInputFiles({ name: secondName, mimeType: 'text/csv', buffer: secondBytes });
  nextResponse = 'hold';
  await dialog.getByRole('button', { name: 'Store original file', exact: true }).click();
  await until(() => held.length === 1, 'version upload held');
  assert.equal(calls.at(-1).metadata.documentId, firstResponse.document.id);
  assert.equal(calls.at(-1).metadata.expectedRevision, 1);
  assert.deepEqual(calls.at(-1).bytes, secondBytes);
  assert.equal(await dialog.isVisible(), true);
  const secondResponse = await release();
  await dialog.waitFor({ state: 'hidden' });
  await page.evaluate((response) => window.__privateFilesTest.applyDocument(response.document, response.revision), secondResponse);
  await downloadVersion(firstName, firstBytes);
  await downloadVersion(secondName, secondBytes);
  await page.waitForFunction(() => window.__fixtureBlobUrls.created.every((url) => window.__fixtureBlobUrls.revoked.includes(url)));
  mark('document-version-downloads-exact-original-bytes-and-unicode-filenames', { versions: 2, blobUrlsRevoked: true });

  // 3–6. Both production chat renderers use the common draft implementation,
  // but each must really connect its selector/send/Vault buttons to that code.
  for (const view of ['team', 'connect']) {
    await open(view);
    const input = page.getByTestId('private-files-view').locator('input[type=file]');
    const draftFile = (index) => ({ name: 'draft-' + view + '-' + index + '.txt', mimeType: 'text/plain',
      buffer: Buffer.from('PRIVATE-RAM-DRAFT-' + view + '-' + index) });
    await input.setInputFiles([draftFile(1), draftFile(2), draftFile(3)]);
    await input.setInputFiles([draftFile(4), draftFile(5), draftFile(6)]);
    assert.equal(await page.getByRole('button', { name: 'Remove file', exact: true }).count(), 4);
    await assertNoDraftPersistence([1, 2, 3, 4, 5, 6].map((index) => draftFile(index).name));
    while (await page.getByRole('button', { name: 'Remove file', exact: true }).count()) {
      await page.getByRole('button', { name: 'Remove file', exact: true }).first().click();
    }
    await input.setInputFiles({ name: 'too-large.txt', mimeType: 'text/plain', buffer: Buffer.alloc(10 * 1024 * 1024 + 1, 65) });
    assert.equal(await page.getByRole('button', { name: 'Remove file', exact: true }).count(), 0);
    await input.setInputFiles({ name: 'exact-limit.txt', mimeType: 'text/plain', buffer: Buffer.alloc(10 * 1024 * 1024, 65) });
    assert.equal(await page.getByRole('button', { name: 'Remove file', exact: true }).count(), 1);
    await page.getByRole('button', { name: 'Remove file', exact: true }).click();
    await input.setInputFiles({ name: 'empty.txt', mimeType: 'text/plain', buffer: Buffer.alloc(0) });
    assert.equal(await page.getByRole('button', { name: 'Remove file', exact: true }).count(), 0);
    mark(view + '-chat-caps-across-selections-and-uses-exact-byte-size', { maxAttachments: 4, maxBytes: 10 * 1024 * 1024, draftCache: false });

    const before = calls.length;
    const body = Buffer.from('PRIVATE-CHAT-RETRY-' + view);
    const name = 'retry-' + view + '.txt';
    await input.setInputFiles({ name, mimeType: 'text/plain', buffer: body });
    nextResponse = 'abort';
    await page.getByRole('button', { name: 'Send message', exact: true }).click();
    await page.getByRole('button', { name: 'Retry upload', exact: true }).waitFor();
    assert.equal(await page.evaluate(() => window.__privateFilesTest.observations.sentMessages.length), 0);
    assert.equal(await page.getByRole('button', { name: 'Remove file', exact: true }).count(), 1);
    nextResponse = 'hold';
    await page.getByRole('button', { name: 'Retry upload', exact: true }).click();
    await until(() => held.length === 1, 'chat retry held');
    assert.equal(calls[before + 1].metadata.operationId, calls[before].metadata.operationId);
    assert.equal(calls[before + 1].metadata.attachmentId, calls[before].metadata.attachmentId);
    assert.deepEqual(calls[before + 1].bytes, body);
    assert.equal(await page.evaluate(() => window.__privateFilesTest.observations.sentMessages.length), 0);
    await release();
    await page.getByText('File stored on server', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Send message', exact: true }).click();
    await page.waitForFunction(() => window.__privateFilesTest.observations.sentMessages.length === 1);
    assert.equal(calls.length, before + 2, 'Sending a confirmed attachment must not reupload it.');
    const sent = await page.evaluate(() => window.__privateFilesTest.observations.sentMessages[0]);
    assert.equal(sent.attachments[0].sizeBytes, body.length);
    assert.equal(sent.attachments[0].localDataBase64, undefined);
    assert.equal(await page.getByRole('button', { name: 'Remove file', exact: true }).count(), 0);

    const beforeCopy = calls.length;
    await page.getByTitle('Save to Document Vault', { exact: true }).first().click();
    dialog = page.getByRole('dialog');
    await dialog.getByText(/including a private DM/).waitFor();
    assert.equal(calls.length, beforeCopy, 'Opening Vault sharing must not copy or expand access.');
    await dialog.getByRole('combobox', { name: 'Who can access the copy?', exact: true }).selectOption('PUBLIC_TEAM');
    nextResponse = 'hold';
    await dialog.getByRole('button', { name: 'Confirm and share copy', exact: true }).click();
    await until(() => held.length === 1, 'Vault confirmation held');
    const copy = calls.at(-1);
    assert.equal(copy.path, '/api/files/vault-copy');
    assert.equal(copy.metadata.confirmShare, true);
    assert.equal(copy.metadata.document.accessLevel, 'PUBLIC_TEAM');
    assert.equal(copy.metadata.threadId, 'sales-pricing');
    assert.equal(copy.metadata.messageId, sent.id);
    assert.equal(await dialog.isVisible(), true);
    await release();
    await dialog.waitFor({ state: 'hidden' });
    mark(view + '-chat-retry-and-explicit-Vault-sharing-use-rendered-controls', { sameOperationId: true, scope: 'PUBLIC_TEAM' });
  }

  // 7. Logout cancels an outstanding Document command before its late ACK.
  await open();
  await page.getByRole('button', { name: 'Upload Document', exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog.locator('input[type=file]').setInputFiles({ name: 'logout-original.txt', mimeType: 'text/plain', buffer: Buffer.from('PRIVATE-LOGOUT') });
  nextResponse = 'hold';
  await dialog.getByRole('button', { name: 'Store original file', exact: true }).click();
  await until(() => held.length === 1, 'logout upload held');
  await page.evaluate(() => window.__privateFilesTest.logout());
  await dialog.waitFor({ state: 'hidden' });
  await release();
  await page.waitForFunction(() => window.__privateFilesTest.observations.pendingOperations === 0);
  assert.equal(await page.evaluate(() => window.__privateFilesTest.observations.toasts.filter((toast) => toast.tone === 'success').length), 0);
  assert.equal(await page.evaluate(() => window.__privateFilesTest.documents.length), 0);
  await assertNoDraftPersistence(['logout-original.txt']);
  mark('document-logout-discards-pending-File-and-late-success');

  // 8. A real access-scope change aborts both chat composers, and removes a
  // pending Vault dialog before a late ACK can announce an expanded-access copy.
  for (const view of ['team', 'connect']) {
    await open(view);
    await page.getByTestId('private-files-view').locator('input[type=file]').setInputFiles({
      name: 'scope-' + view + '.txt', mimeType: 'text/plain', buffer: Buffer.from('PRIVATE-SCOPE-' + view),
    });
    nextResponse = 'hold';
    await page.getByRole('button', { name: 'Send message', exact: true }).click();
    await until(() => held.length === 1, 'scope upload held');
    await page.evaluate(() => window.__privateFilesTest.changeScope());
    await page.getByRole('button', { name: 'Remove file', exact: true }).waitFor({ state: 'hidden' });
    await release();
    await page.waitForFunction(() => window.__privateFilesTest.observations.pendingOperations === 0);
    assert.equal(await page.evaluate(() => window.__privateFilesTest.observations.sentMessages.length), 0);
    await page.evaluate((attachment) => window.__privateFilesTest.seedAttachment(attachment), seedAttachment);
    await page.getByTitle('Save to Document Vault', { exact: true }).first().click();
    dialog = page.getByRole('dialog');
    nextResponse = 'hold';
    await dialog.getByRole('button', { name: 'Confirm and share copy', exact: true }).click();
    await until(() => held.length === 1, 'scope Vault copy held');
    await page.evaluate(() => window.__privateFilesTest.logout());
    await dialog.waitFor({ state: 'hidden' });
    await release();
    await page.waitForFunction(() => window.__privateFilesTest.observations.pendingOperations === 0);
    assert.equal(await page.evaluate(() => window.__privateFilesTest.observations.toasts.filter((toast) => toast.tone === 'success').length), 0);
  }
  mark('both-chat-scopes-and-logout-discard-old-upload-and-Vault-responses', { chatViews: 2 });

  // 9. Published receipt metadata survives soft deletion. Both rendered views
  // must hide the original and close an in-flight Vault dialog on that snapshot.
  for (const view of ['team', 'connect']) {
    await open(view);
    await page.evaluate((attachment) => window.__privateFilesTest.seedAttachment(attachment), seedAttachment);
    const surface = page.getByTestId('private-files-view');
    await surface.getByText(seedAttachment.fileName, { exact: true }).waitFor();
    await page.getByTitle('Save to Document Vault', { exact: true }).click();
    dialog = page.getByRole('dialog');
    nextResponse = 'hold';
    await dialog.getByRole('button', { name: 'Confirm and share copy', exact: true }).click();
    await until(() => held.length === 1, 'Vault response before source deletion');
    const callsAtDeletion = calls.length;
    await page.evaluate(() => window.__privateFilesTest.applySoftDeletedSnapshot('files-fixture-source-message'));
    await dialog.waitFor({ state: 'hidden' });
    await surface.getByText(seedAttachment.fileName, { exact: true }).waitFor({ state: 'hidden' });
    await surface.getByText('[Tin nhắn đã được thu hồi theo chính sách / Message deleted by policy]', { exact: true }).first().waitFor();
    const deleted = await page.evaluate(() => window.__privateFilesTest.chatMessages.find((message) => message.id === 'files-fixture-source-message'));
    assert.ok(deleted.deletedAt, 'The fixture must keep a soft-deleted message in the snapshot.');
    assert.deepEqual(deleted.attachments, [seedAttachment], 'Immutable receipts must remain byte-for-byte unchanged in business metadata.');
    assert.equal(await surface.getByTitle('Save to Document Vault', { exact: true }).count(), 0);
    assert.equal(await surface.getByTitle('Download', { exact: true }).count(), 0);
    assert.equal(await surface.getByRole('button', { name: 'View', exact: true }).count(), 0);
    await release();
    await page.waitForFunction(() => window.__privateFilesTest.observations.pendingOperations === 0);
    assert.equal(calls.length, callsAtDeletion, 'No new copy/download request may follow the deletion snapshot.');
    assert.equal(await page.evaluate(() => window.__privateFilesTest.observations.toasts.filter((toast) => toast.tone === 'success').length), 0);
  }
  mark('both-chat-soft-delete-retains-receipts-hides-file-controls-and-closes-Vault',
    { chatViews: 2, metadataRetained: true, postDeletionRequests: 0 });

  assert.deepEqual(externalAttempts, [], 'No Firebase/provider/network request may leave this origin.');
  assert.deepEqual(unexpectedApiCalls, []);
  assert.deepEqual(errors, [], 'No unhandled browser or fixture error.');
  const unexpectedConsole = consoleErrors.filter((value) => !/Failed to load resource: net::ERR_(?:FAILED|ABORTED)/.test(value));
  assert.deepEqual(unexpectedConsole, [], 'Only deliberately aborted transport errors are expected.');
  await page.screenshot({ path: 'test-results/private-files-browser-desktop.png', fullPage: true });
  const report = { passed: true, cases: checks, realViews: ['DocumentsModule', 'WorkspaceChatPanel', 'SunriseConnectModule'],
    realHttpClient: true, realOsProvider: false, mockedRequests: calls.length,
    externalProviderAttempts: externalAttempts.length, unexpectedApiCalls: unexpectedApiCalls.length,
    unhandledErrors: errors.length, expectedTransportConsoleErrors: consoleErrors.length,
    limitations: ['Fixture context and Firebase identity; actual privateFilesApi/authenticatedFetch and rendered views.',
      'No real OsProvider cloud hydration, Firebase Auth/RBAC, Firestore persistence, Windows disk or backup/restore proof.'] };
  await writeFile('test-results/private-files-browser-smoke.json', JSON.stringify(report, null, 2) + '\n');
  console.log('PASS: ' + checks.length + ' focused private-originals UI regressions. Report: test-results/private-files-browser-smoke.json');
} catch (error) {
  if (page) await page.screenshot({ path: 'test-results/private-files-browser-failure.png', fullPage: true }).catch(() => undefined);
  await writeFile('test-results/private-files-browser-failure.json', JSON.stringify({ checks, errors, consoleErrors, externalAttempts, unexpectedApiCalls,
    calls: calls.map(({ bytes, ...call }) => ({ ...call, ...(bytes ? { sizeBytes: bytes.length, checksumSha256: sha256(bytes) } : {}) })),
    error: error instanceof Error ? error.message : String(error) }, null, 2) + '\n');
  throw error;
} finally {
  if (context) await context.close();
  if (browser) await browser.close();
  await fixtureServer.close();
}
