import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'vite';

// A dedicated loopback Vite server keeps this fixture independent from live APIs.
const fixtureServer = process.env.SRVN_TEST_ORIGIN ? null : await createServer({
  server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
});
if (fixtureServer) await fixtureServer.listen();
const origin = process.env.SRVN_TEST_ORIGIN || fixtureServer.resolvedUrls.local[0];
const target = new URL(origin);
assert.ok(['127.0.0.1', 'localhost'].includes(target.hostname), 'Browser fixtures must use a loopback server');
await mkdir('test-results', { recursive: true });
let browser;
let page;
try {
  browser = await chromium.launch({ headless: true, ...(process.env.SRVN_CHROMIUM_PATH ? { executablePath: process.env.SRVN_CHROMIUM_PATH } : {}), args: ['--no-sandbox'] });
  page = await browser.newPage({ viewport: { width: 1440, height: 1100 }, acceptDownloads: true });
  let smtpRequests = 0;
  let firestoreRequests = 0;
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/email/send') smtpRequests += 1;
    if (new URL(request.url()).hostname === 'firestore.googleapis.com') firestoreRequests += 1;
  });
  await page.route('**/*', (route) => {
    const requestUrl = new URL(route.request().url());
    return ['127.0.0.1', 'localhost'].includes(requestUrl.hostname) || ['data:', 'blob:'].includes(requestUrl.protocol)
      ? route.continue() : route.abort();
  });
  const failures = [];
  page.on('pageerror', (error) => failures.push(error.message));
  await page.goto(new URL('/tests/browser/pdf.html', origin).href);
  await page.getByRole('button', { name: /Tải PDF|Tải file PDF|Download PDF/i }).waitFor({ timeout: 20000 });
  const content = page.locator('[data-pdf-content]');
  await content.getByText(/^CHARGE-70 —/).waitFor({ state: 'attached' });
  const exportText = await content.innerText();
  assert.ok(exportText.includes('END_OF_QUOTATION'));
  assert.ok(!exportText.includes('987,654,321') && !exportText.includes('987654321'), 'Internal purchase price must not be rendered in the export sheet');
  // Fixed public-price oracle: 70 charges (123.45..192.45), explicitly discounted 2%.
  for (const [attribute, amount] of [
    ['data-pdf-subtotal-usd', 11056.50],
    ['data-pdf-discount-usd', 221.13],
    ['data-pdf-net-total-usd', 10835.37],
  ]) {
    const cell = content.locator(`[${attribute}]`).first();
    assert.equal(Number(await cell.getAttribute(attribute)), amount, `Customer-facing ${attribute}`);
  }
  assert.match(await content.locator('[data-pdf-net-total-usd]').first().innerText(), /10,835\.37/);
  console.log('PASS: customer subtotal 11,056.50 - discount 221.13 = final USD 10,835.37.');
  console.log('PASS: export sheet contains all 70 charges and final note; purchase prices are excluded.');
  const downloaded = page.waitForEvent('download', { timeout: 90000 });
  await page.getByRole('button', { name: /Tải PDF|Tải file PDF|Download PDF/i }).click();
  const download = await downloaded;
  await download.saveAs('test-results/quotation-long.pdf');
  assert.equal(await download.failure(), null);
  await page.screenshot({ path: 'test-results/pdf-desktop.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: 'test-results/pdf-mobile.png', fullPage: true });

  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.getByRole('button', { name: 'Đính kèm vào email', exact: true }).click();
  const attachmentChip = page.getByRole('status', { name: 'PDF đính kèm', exact: true });
  await attachmentChip.waitFor({ timeout: 90000 });
  const attached = await page.evaluate(() => window.__pdfAttachment);
  assert.equal(attached.source, 'generated');
  assert.equal(attached.language, 'bilingual');
  assert.ok(!attached.contentRevision.includes('987654321'), 'Internal purchase prices must not enter the public revision key');
  const attachedBytes = Buffer.from(attached.contentBase64, 'base64');
  assert.equal(attachedBytes.length, attached.byteLength);
  assert.ok(attachedBytes.length <= 8 * 1024 * 1024);
  assert.equal(attachedBytes.subarray(0, 5).toString(), '%PDF-');
  await writeFile('test-results/quotation-attached.pdf', attachedBytes);
  await page.screenshot({ path: 'test-results/pdf-email-desktop.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await attachmentChip.scrollIntoViewIfNeeded();
  assert.equal(await attachmentChip.evaluate((element) => {
    const box = element.getBoundingClientRect();
    return box.left >= 0 && box.right <= window.innerWidth && element.scrollWidth <= element.clientWidth;
  }), true, 'A long attached PDF filename must wrap inside the mobile viewport');
  await page.screenshot({ path: 'test-results/pdf-email-mobile.png', fullPage: true });
  assert.equal(smtpRequests, 0, 'Attaching a PDF must not send an email automatically');

  await page.evaluate(() => window.__pdfHarness.changeContent());
  await attachmentChip.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => window.__pdfAttachment === null);
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.evaluate(() => window.__pdfHarness.openPdf());
  await page.getByRole('button', { name: 'Đính kèm vào email', exact: true }).click();
  await attachmentChip.waitFor({ timeout: 90000 });
  await page.evaluate(() => window.__pdfHarness.changeQuote());
  await attachmentChip.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => window.__pdfAttachment === null);
  assert.equal(await page.evaluate(() => Boolean(window.__pdfMarkedSent)), false);
  assert.equal(smtpRequests, 0);
  console.log('PASS: selected-template PDF attaches to email without sending; content/quotation changes remove stale attachments.');

  await page.goto(new URL('/tests/browser/invites.html', origin).href);
  const inviteInput = page.getByTestId('bulk-invite-input');
  await inviteInput.waitFor();
  const invitationList = await page.evaluate(() => window.__bulkInviteTest.input);
  await inviteInput.fill(`${invitationList}\nSTAFF01@example.test\nnot-an-email`);
  assert.match(await page.getByTestId('bulk-invite-summary').innerText(), /Hợp lệ 15.*Trùng 1.*Không hợp lệ 1/s);
  await page.getByTestId('bulk-invite-create').click();
  await page.getByTestId('bulk-invite-notice').getByText(/Đã tạo 14 lời mời; 1 dòng chưa tạo được/).waitFor();
  await page.getByTestId('bulk-invite-retry').click();
  await page.getByTestId('bulk-invite-notice').getByText(/Đã tạo 15 lời mời/).waitFor();
  const batch = await page.evaluate(() => window.__bulkInviteTest);
  assert.equal(batch.created.length, 15);
  assert.equal(new Set(batch.created).size, 15);
  assert.equal(batch.maxActive, 1);
  assert.equal(batch.busy, false);
  for (const [email, calls] of Object.entries(batch.calls)) {
    assert.equal(calls, email === 'staff08@example.test' ? 2 : 1, `Retry count for ${email}`);
  }
  assert.equal(Object.keys(batch.calls).length, 15, 'Invalid and duplicate rows must not be submitted');
  // Exercise the real clipboard-denied fallback inside this isolated fixture.
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', {
    configurable: true, value: { writeText: async () => { throw new Error('Clipboard unavailable in isolated fixture'); } },
  }));
  await page.getByTestId('bulk-invite-copy-all').click();
  const copied = await page.getByRole('textbox', { name: 'Nội dung lời mời để sao chép' }).inputValue();
  assert.equal((copied.match(/invite=SR-FIXTURE/g) || []).length, 15);
  await page.screenshot({ path: 'test-results/invites-desktop.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByTestId('fixture-language').click();
  await page.getByRole('heading', { name: 'Invite multiple members from a list', exact: true }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'Bulk invitations must fit the mobile viewport');
  await page.screenshot({ path: 'test-results/invites-mobile.png', fullPage: true });
  await page.getByTestId('fixture-switch-actor').click();
  await page.waitForFunction(() => document.querySelector('[data-testid="bulk-invite-input"]')?.value === '');
  assert.equal(await page.locator('[data-result-status]').count(), 0);
  assert.equal(await page.getByTestId('bulk-invite-copy-all').count(), 0);
  console.log('PASS: 15 invitations, partial failure/retry, duplicate/invalid exclusion, clipboard fallback, VI/EN, mobile and account reset.');

  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.goto(new URL('/tests/browser/crm.html', origin).href);
  await page.getByTestId('fixture-tax').fill('031.234.5678');
  await page.getByTestId('crm-tax-duplicate').waitFor();
  assert.match(await page.getByTestId('crm-tax-duplicate').innerText(), /Sales Bình/);
  assert.ok(!(await page.locator('body').innerText()).includes('PRIVATE_FOREIGN_COMPANY'));
  assert.ok(!(await page.locator('body').innerText()).includes('PRIVATE-CODE'));
  await page.getByTestId('crm-request-duplicate').click();
  await page.getByTestId('crm-transfer-type').selectOption('SWAP');
  await page.getByTestId('crm-swap-own-customer').selectOption('account-a');
  await page.getByTestId('crm-swap-preview').waitFor();
  await page.getByTestId('crm-transfer-reason').fill('Hoán đổi để cân đối khu vực chăm sóc khách hàng.');
  await page.screenshot({ path: 'test-results/crm-swap-desktop.png', fullPage: true });
  await page.evaluate(() => { window.__crmTest.failNextRequest = true; });
  await page.getByTestId('crm-submit-request').click();
  await page.getByRole('alert').getByText('Intentional request fixture error', { exact: true }).waitFor();
  assert.match(await page.getByTestId('crm-transfer-reason').inputValue(), /cân đối khu vực/);
  assert.deepEqual(await page.evaluate(() => window.__crmTest.owners), { 'account-a': 'sale-a', 'account-b': 'sale-b' });
  await page.getByTestId('crm-submit-request').evaluate((button) => { button.click(); button.click(); });
  await page.getByTestId('crm-request-compose').waitFor({ state: 'hidden' });
  const swapInput = await page.evaluate(() => window.__crmTest.created);
  assert.equal(swapInput.length, 2, 'One failed attempt plus exactly one retry, despite double submit');
  assert.equal(swapInput[1].type, 'SWAP');
  assert.equal(swapInput[1].customerId, 'account-b');
  assert.equal(swapInput[1].swapCustomerId, 'account-a');
  assert.equal(swapInput[1].lookupTaxCode, '0312345678');
  assert.equal(swapInput[1].expectedRevision, 1);
  assert.equal(swapInput[1].swapExpectedRevision, 1);
  assert.deepEqual(await page.evaluate(() => window.__crmTest.owners), { 'account-a': 'sale-a', 'account-b': 'sale-b' });
  await page.getByTestId('fixture-actor').selectOption('sale-b');
  await page.getByTestId('crm-request-review').waitFor();
  await page.getByTestId('crm-action-accept').click();
  await page.getByTestId('crm-confirm-action').click();
  await page.waitForFunction(() => window.__crmTest.requests[0]?.status === 'PENDING_APPROVAL');
  await page.keyboard.press('Escape');
  await page.getByTestId('crm-request-review').waitFor({ state: 'hidden' });
  assert.deepEqual(await page.evaluate(() => window.__crmTest.owners), { 'account-a': 'sale-a', 'account-b': 'sale-b' });
  await page.getByTestId('fixture-language').click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByTestId('fixture-actor').selectOption('manager');
  await page.getByTestId('crm-action-approve').waitFor();
  await page.waitForFunction(() => {
    const dialog = document.querySelector('[role="dialog"]');
    const surface = dialog?.firstElementChild;
    return dialog && surface && Number(getComputedStyle(dialog).opacity) === 1 && Number(getComputedStyle(surface).opacity) === 1;
  });
  assert.match(await page.getByTestId('crm-request-review').innerText(), /Approve & apply/);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'CRM popup must fit the mobile viewport');
  await page.screenshot({ path: 'test-results/crm-swap-mobile.png', fullPage: true });
  await page.getByTestId('crm-action-approve').click();
  await page.getByTestId('crm-confirm-action').click();
  await page.getByTestId('crm-request-review').waitFor({ state: 'hidden' });
  await page.waitForFunction(() => window.__crmTest.requests[0]?.status === 'APPROVED');
  assert.deepEqual(await page.evaluate(() => window.__crmTest.owners), { 'account-a': 'sale-b', 'account-b': 'sale-a' });
  await page.getByTestId('crm-toggle-history').click();
  await page.getByTestId('crm-request-request-1').waitFor();
  console.log('PASS: normalized MST conflict, private fields hidden, swap proofs, retry/double-submit, Sales consent, manager popup, history and mobile VI/EN.');

  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.goto(new URL('/tests/browser/crm.html', origin).href);
  assert.match(await page.getByTestId('crm-tax-status').innerText(), /Chưa có MST/);
  await page.getByTestId('fixture-request-own').click();
  await page.getByTestId('crm-transfer-target').selectOption('sale-b');
  await page.getByTestId('crm-transfer-reason').fill('Bàn giao khách hàng để tiếp tục chăm sóc.');
  await page.getByTestId('crm-submit-request').click();
  await page.getByTestId('crm-request-compose').waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(() => window.__crmTest.created[0].type), 'TRANSFER');
  await page.getByTestId('fixture-actor').selectOption('sale-b');
  await page.getByTestId('crm-action-accept').click();
  await page.getByTestId('crm-confirm-action').click();
  await page.waitForFunction(() => window.__crmTest.requests[0]?.status === 'PENDING_APPROVAL');
  await page.keyboard.press('Escape');
  await page.getByTestId('crm-request-review').waitFor({ state: 'hidden' });
  await page.getByTestId('fixture-actor').selectOption('manager');
  await page.getByTestId('crm-action-approve').click();
  await page.getByTestId('crm-confirm-action').click();
  await page.getByTestId('crm-request-review').waitFor({ state: 'hidden' });
  await page.waitForFunction(() => window.__crmTest.requests[0]?.status === 'APPROVED');
  assert.deepEqual(await page.evaluate(() => window.__crmTest.owners), { 'account-a': 'sale-b', 'account-b': 'sale-b' });
  await page.getByTestId('fixture-actor').selectOption('sale-b');
  await page.getByTestId('fixture-request-own').click();
  await page.getByTestId('crm-transfer-target').selectOption('sale-a');
  await page.getByTestId('crm-transfer-reason').fill('Yêu cầu cần hủy sau khi rà soát.');
  await page.getByTestId('crm-submit-request').click();
  await page.getByTestId('crm-request-compose').waitFor({ state: 'hidden' });
  await page.getByTestId('crm-request-request-2').click();
  await page.getByTestId('crm-action-cancel').click();
  assert.equal(await page.getByTestId('crm-confirm-action').isDisabled(), true);
  await page.getByTestId('crm-action-reason').fill('Khách hàng đề nghị giữ Sales hiện tại.');
  await page.getByTestId('crm-confirm-action').click();
  await page.getByTestId('crm-request-review').waitFor({ state: 'hidden' });
  await page.waitForFunction(() => window.__crmTest.requests[1]?.status === 'CANCELLED');
  assert.deepEqual(await page.evaluate(() => window.__crmTest.owners), { 'account-a': 'sale-b', 'account-b': 'sale-b' });
  await page.getByTestId('fixture-tax').fill('0312345678');
  await page.getByTestId('crm-tax-duplicate').waitFor();
  await page.getByTestId('fixture-switch-session').click();
  await page.getByTestId('crm-tax-duplicate').waitFor({ state: 'hidden' });
  assert.equal(await page.getByTestId('fixture-tax').inputValue(), '');
  console.log('PASS: one-account transfer completes independently; cancellation requires a reason and keeps ownership; session renewal clears tax lookup.');

  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.goto(new URL('/tests/browser/operations.html', origin).href);
  await page.getByTestId('fixture-open-operations').click();
  await page.getByTestId('shipment-operation-bookingNo').fill('ACTUAL-FIXTURE-BOOKING');
  await page.getByTestId('shipment-operation-vesselOrFlight').fill('Tàu đã được xác nhận trong fixture');
  await page.getByTestId('shipment-operation-etd').fill('2027-01-10');
  await page.getByTestId('shipment-operation-eta').fill('2027-01-09');
  await page.getByTestId('shipment-operations-save').click();
  await page.getByRole('alert').getByText('ETA không được sớm hơn ETD.', { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => window.__operationsTest.submissions.length), 0);
  await page.getByTestId('shipment-operation-eta').fill('2027-01-20');
  await page.getByTestId('shipment-operations-save').evaluate((button) => { button.click(); button.click(); });
  await page.getByTestId('shipment-operations-editor').waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(() => window.__operationsTest.saved.length), 1);
  assert.equal(await page.getByTestId('fixture-saved-booking').innerText(), 'ACTUAL-FIXTURE-BOOKING');
  assert.equal(await page.getByTestId('fixture-booking-status').innerText(), 'DRAFT', 'Editing operational data must not confirm the carrier milestone');

  await page.getByTestId('fixture-open-operations').click();
  await page.getByTestId('shipment-operation-bookingNo').fill('UNSAVED-LOCAL-BOOKING');
  await page.evaluate(() => window.__operationsHarness.remoteChange());
  await page.getByTestId('shipment-operations-reload').waitFor();
  assert.equal(await page.getByTestId('shipment-operations-save').isDisabled(), true);
  await page.getByTestId('shipment-operations-reload').click();
  assert.equal(await page.getByTestId('shipment-operation-bookingNo').inputValue(), 'SERVER-BOOKING');
  await page.getByTestId('shipment-operation-bookingNo').fill('OLD-SESSION-DRAFT');
  await page.evaluate(() => window.__operationsHarness.renewSession());
  await page.waitForFunction(() => document.querySelector('[data-testid="shipment-operation-bookingNo"]')?.value === 'SERVER-BOOKING');
  await page.screenshot({ path: 'test-results/operations-desktop.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.__operationsHarness.useEnglish());
  await page.getByRole('heading', { name: 'Update operational details', exact: true }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'Operations editor must fit a 390px viewport');
  assert.equal(await page.getByTestId('shipment-operations-form').evaluate((form) => form.scrollWidth <= form.clientWidth), true, 'Long job numbers and date fields must not overflow the form');
  await page.screenshot({ path: 'test-results/operations-mobile.png', fullPage: true });
  const previousCloseCount = await page.evaluate(() => window.__operationsTest.closed);
  await page.evaluate(() => { window.__operationsTest.delayMs = 350; });
  await page.getByTestId('shipment-operation-bookingNo').fill('LATE-OLD-SAVE');
  await page.getByTestId('shipment-operations-save').click();
  await page.evaluate(() => window.__operationsHarness.renewSession());
  await page.waitForFunction(() => document.querySelector('[data-testid="shipment-operation-bookingNo"]')?.value === 'SERVER-BOOKING');
  await page.waitForTimeout(400);
  assert.equal(await page.evaluate(() => window.__operationsTest.closed), previousCloseCount, 'An old save completion must not close the new session editor');
  assert.equal(await page.getByTestId('shipment-operation-bookingNo').inputValue(), 'SERVER-BOOKING');
  await page.evaluate(() => window.__operationsHarness.changeShipment());
  // A keyed dialog remounts for the new shipment. Wait for its keyboard focus
  // before pressing Escape, rather than racing the dialog's focus effect.
  await page.waitForFunction(() => {
    const input = document.querySelector('[data-testid="shipment-operation-bookingNo"]');
    return input?.value === 'NEXT-SHIPMENT' && input.closest('[role="dialog"]')?.contains(document.activeElement);
  });
  await page.keyboard.press('Escape');
  await page.getByTestId('shipment-operations-editor').waitFor({ state: 'hidden' });
  console.log('PASS: operational editor saves once, rejects invalid dates, reloads conflicts, resets session/shipment drafts, ignores stale saves and fits mobile VI/EN.');
  assert.deepEqual(failures, []);
  assert.equal(firestoreRequests, 0, 'Browser fixtures must not start live Firestore reads');
  console.log('PASS: browser workflows completed without live Firebase, SMTP or AI requests.');
} catch (error) {
  if (page) {
    console.error('Browser export notice:', await page.evaluate(() => window.__pdfNotice || null));
    await page.screenshot({ path: 'test-results/pdf-failure.png', fullPage: true }).catch(() => {});
  }
  throw error;
} finally {
  if (browser) await browser.close();
  if (fixtureServer) await fixtureServer.close();
}
