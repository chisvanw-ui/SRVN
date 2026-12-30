import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'vite';

// Dedicated loopback Vite server and browser context. This test uses the real
// OsProvider and substitutes only the external QA login/Connect transport.
const fixtureServer = await createServer({
  cacheDir: 'node_modules/.vite-store-browser',
  server: { host: '127.0.0.1', port: 0, hmr: false, ws: { host: '127.0.0.1', protocol: 'ws' }, watch: null },
});
await fixtureServer.listen();
const origin = new URL(fixtureServer.resolvedUrls.local[0]).origin;
assert.equal(new URL(origin).hostname, '127.0.0.1');
await mkdir('test-results', { recursive: true });
let browser;
let context;
let page;
const failures = [];
const consoleErrors = [];
const externalAttempts = [];
const unexpectedApiCalls = [];
const mockedCalls = [];
const checks = [];
let localDevWebSockets = 0;
try {
  browser = await chromium.launch({ headless: true, ...(process.env.SRVN_CHROMIUM_PATH ? { executablePath: process.env.SRVN_CHROMIUM_PATH } : {}), args: ['--no-sandbox'] });
  context = await browser.newContext({ viewport: { width: 1440, height: 1100 }, serviceWorkers: 'block' });
  page = await context.newPage();
  page.on('pageerror', (error) => failures.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') consoleErrors.push(message.text()); });
  await context.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (['data:', 'blob:'].includes(url.protocol)) return route.continue();
    if (url.origin !== origin) {
      externalAttempts.push({ protocol: url.protocol, host: url.hostname, path: url.pathname });
      return route.abort('blockedbyclient');
    }
    if (!url.pathname.startsWith('/api/')) return route.continue();
    const call = `${request.method()} ${url.pathname}`;
    if (call === 'POST /api/auth/login') {
      const body = request.postDataJSON();
      assert.equal(body.email, 'store-admin@example.test');
      assert.equal(body.password, 'fixture-only-password');
      mockedCalls.push(call);
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ token: 'isolated-store.fixture-token' }) });
    }
    if (call === 'GET /api/connect/state') {
      mockedCalls.push(call);
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ threads: [], messages: [], onlineUserIds: ['store-fixture-admin'] }) });
    }
    if (call === 'GET /api/connect/stream') {
      mockedCalls.push(call);
      return route.fulfill({ status: 200, contentType: 'text/event-stream', body: 'event: ready\ndata: {"onlineUserIds":["store-fixture-admin"]}\n\n' });
    }
    unexpectedApiCalls.push(call);
    return route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: 'No provider access in the isolated store fixture.' }) });
  });
  await context.routeWebSocket('**/*', (socket) => {
    const url = new URL(socket.url());
    // Vite's local development transport is allowed only on this exact server;
    // any application/provider socket to another origin remains blocked.
    if (url.protocol === 'ws:' && url.host === new URL(origin).host) {
      localDevWebSockets += 1;
      socket.connectToServer();
      return;
    }
    externalAttempts.push({ protocol: url.protocol, host: url.hostname, path: url.pathname });
    socket.close({ code: 1008, reason: 'WebSockets are disabled in the isolated store fixture.' });
  });

  await page.goto(new URL('/tests/browser/store.html', origin).href);
  await page.getByTestId('store-sign-in').waitFor({ timeout: 30_000 });
  await page.getByTestId('store-sign-in').click();
  await page.waitForFunction(() => window.__storeTest?.authenticated === true);
  const initial = await page.evaluate(() => window.__storeTest);
  assert.equal(initial.realProvider, true); assert.equal(initial.strictMode, true);
  assert.equal(initial.cloudAuthActive, false); assert.equal(initial.crmEnabled, false);
  assert.equal(initial.invoice.paidUsd, 0); assert.equal(initial.invoice.payments.length, 0);
  assert.equal(initial.createdInvoices.length, 0);

  await page.getByTestId('store-double-payment').click();
  await page.waitForFunction(() => window.__storeTest?.results.payments?.length === 2);
  const payment = await page.evaluate(() => window.__storeTest);
  assert.equal(payment.results.payments[0].ok, true);
  assert.equal(payment.results.payments[0].duplicate, false);
  assert.equal(payment.results.payments[1].ok, false, 'The second command must report rejection, not silently lose its update.');
  assert.match(payment.results.payments[1].error, /remaining invoice balance/i);
  assert.equal(payment.invoice.paidUsd, 60);
  assert.equal(payment.invoice.status, 'PARTIAL');
  assert.deepEqual(payment.invoice.payments.map((entry) => ({ id: entry.id, amountUsd: entry.amountUsd })), [{ id: 'store-payment-first', amountUsd: 60 }]);
  assert.equal(payment.auditCounts.payments, 1);
  checks.push({ case: 'same-handler-different-payments', accepted: 1, rejected: 1, paidUsd: 60, ledgerEntries: 1, auditEntries: 1 });
  console.log('PASS: real OsProvider rejects the second same-handler USD 60 payment on a USD 100 invoice; paid=60, ledger=1, audit=1.');

  await page.getByTestId('store-replay-payment').click();
  await page.waitForFunction(() => window.__storeTest?.results.replay?.length === 2);
  const replay = await page.evaluate(() => window.__storeTest);
  assert.deepEqual(replay.results.replay.map(({ ok, duplicate }) => ({ ok, duplicate })), [{ ok: true, duplicate: true }, { ok: true, duplicate: true }]);
  assert.equal(replay.invoice.paidUsd, 60); assert.equal(replay.invoice.payments.length, 1); assert.equal(replay.auditCounts.payments, 1);
  checks.push({ case: 'same-handler-payment-id-replays', duplicateResponses: 2, paidUsd: 60, ledgerEntries: 1, auditEntries: 1 });
  console.log('PASS: replaying the same payment ID twice leaves one payment and one audit.');

  await page.getByTestId('store-double-invoice').click();
  await page.waitForFunction(() => window.__storeTest?.results.invoices?.length === 2);
  const invoices = await page.evaluate(() => window.__storeTest);
  assert.equal(invoices.results.invoices[0].duplicate, false);
  assert.equal(invoices.results.invoices[1].duplicate, true);
  assert.equal(invoices.results.invoices[0].id, invoices.results.invoices[1].id);
  assert.equal(invoices.createdInvoices.length, 1); assert.equal(invoices.createdInvoices[0].amountUsd, 240);
  assert.equal(invoices.createdInvoices[0].paidUsd, 0); assert.deepEqual(invoices.createdInvoices[0].payments, []);
  assert.equal(invoices.auditCounts.invoices, 1);
  checks.push({ case: 'same-handler-invoice-creation', created: 1, duplicateResponses: 1, amountUsd: 240, auditEntries: 1 });
  console.log('PASS: two same-handler invoice creations return one new invoice and one duplicate; audit=1.');

  await page.getByTestId('store-double-operations').click();
  await page.waitForFunction(() => window.__storeTest?.results.operations?.length === 2);
  const operations = await page.evaluate(() => window.__storeTest);
  assert.deepEqual(operations.results.operations, [{ ok: true }, { ok: false, code: 'SHIPMENT_CHANGED' }]);
  assert.equal(operations.shipment.bookingNo, 'STORE-FIRST-BOOKING');
  assert.equal(operations.shipment.etd, '2027-01-03'); assert.equal(operations.shipment.eta, '2027-01-07');
  assert.equal(operations.shipment.milestones.find((item) => item.stage === 'DEPARTED').plannedDate, '2027-01-03');
  assert.equal(operations.shipment.milestones.find((item) => item.stage === 'ARRIVED').plannedDate, '2027-01-07');
  assert.equal(operations.shipment.profitApproved, true);
  assert.deepEqual(operations.shipment.costLines, initial.shipment.costLines);
  assert.deepEqual(operations.createdInvoices, invoices.createdInvoices);
  assert.equal(operations.auditCounts.operations, 1);
  checks.push({ case: 'same-handler-operations-stale-baseline', applied: 1, rejectedCode: 'SHIPMENT_CHANGED', auditEntries: 1, preservedFinancials: true });
  console.log('PASS: the second operations edit throws SHIPMENT_CHANGED; first booking/milestones remain, financial fields unchanged.');

  assert.equal(operations.cloudAuthActive, false); assert.equal(operations.crmEnabled, false);
  assert.equal(mockedCalls.filter((call) => call === 'POST /api/auth/login').length, 1);
  assert.ok(mockedCalls.includes('GET /api/connect/state')); assert.ok(mockedCalls.includes('GET /api/connect/stream'));
  assert.deepEqual(externalAttempts, [], 'The fixture must not attempt Firebase or any external provider request.');
  assert.deepEqual(unexpectedApiCalls, [], 'Only explicitly mocked QA login/Connect endpoints may be requested.');
  assert.deepEqual(failures, [], 'The real provider must not throw an unhandled browser error.');
  assert.deepEqual(consoleErrors, [], 'React and the provider must not report console errors.');
  await page.screenshot({ path: 'test-results/store-real-provider-desktop.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.screenshot({ path: 'test-results/store-real-provider-mobile.png', fullPage: true });
  const report = { passed: true, realProvider: true, strictMode: true, cases: checks,
    mockedCalls, localDevWebSockets, externalProviderAttempts: 0, unexpectedApiCalls: 0, unhandledErrors: 0, consoleErrors: 0,
    limitations: ['Isolated local mode with mocked QA login/Connect transport; no live Firebase, Firestore persistence, IAM or cross-device commit proof.'] };
  await writeFile('test-results/store-real-provider-smoke.json', JSON.stringify(report, null, 2) + '\n');
  console.log('PASS: 4 real-store React regressions, zero external/provider attempts; screenshots and JSON in test-results/store-real-provider-*.');
} catch (error) {
  if (page) await page.screenshot({ path: 'test-results/store-real-provider-failure.png', fullPage: true }).catch(() => {});
  await writeFile('test-results/store-real-provider-failure.json', JSON.stringify({ checks, failures, consoleErrors, externalAttempts, unexpectedApiCalls, mockedCalls,
    error: error instanceof Error ? error.message : 'Store fixture failed' }, null, 2) + '\n');
  throw error;
} finally {
  if (context) await context.close();
  if (browser) await browser.close();
  await fixtureServer.close();
}
