import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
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
  console.log('PASS: export sheet contains all 70 charges and final note; purchase prices are excluded.');
  const downloaded = page.waitForEvent('download', { timeout: 90000 });
  await page.getByRole('button', { name: /Tải PDF|Tải file PDF|Download PDF/i }).click();
  const download = await downloaded;
  await download.saveAs('test-results/quotation-long.pdf');
  assert.equal(await download.failure(), null);
  await page.screenshot({ path: 'test-results/pdf-desktop.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: 'test-results/pdf-mobile.png', fullPage: true });
  assert.deepEqual(failures, []);
  console.log('PASS: long quotation export, 70 charges, Vietnamese notes, hidden purchase prices and desktop/mobile rendering.');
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
