// Run from the repository root after npm run build. No timing thresholds in CI.
import { chromium, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { once } from 'node:events';
import { server } from './server.mjs';
import { makePdf } from './fixtures/pdf.mjs';

const pdf = process.argv[2] ? await readFile(process.argv[2]) : makePdf({ pages: 240, tables: true, outline: false });
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH });
try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const page = await browser.newPage({ viewport: { width: 1152, height: 820 }, deviceScaleFactor: 2 });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const url = route.request().url();
    if (!url.startsWith(origin + '/')) { errors.push('Unexpected external request'); return route.abort(); }
    if (url === origin + '/fixture.pdf') return route.fulfill({ body: pdf, contentType: 'application/pdf' });
    return route.continue();
  });
  await page.addInitScript(() => {
    window.orca = { document: { onDidChange(callback) {
      let version = 0;
      window.replacePaper = async () => {
        const bytes = await (await fetch('/fixture.pdf')).arrayBuffer();
        callback({ version: ++version, content: { kind: 'bytes', bytes } });
      };
      void window.replacePaper();
      return { dispose() {} };
    } } };
  });
  const cdp = await page.context().newCDPSession(page);
  async function snapshot() {
    await cdp.send('HeapProfiler.collectGarbage');
    const { usedSize } = await cdp.send('Runtime.getHeapUsage');
    const stats = await page.evaluate(() => {
      const canvases = [...document.querySelectorAll('#viewer canvas')];
      const pixels = canvases.reduce((n, canvas) => n + canvas.width * canvas.height, 0);
      return { canvases: canvases.length, canvasMiB: +(pixels * 4 / 2 ** 20).toFixed(1),
        nodes: document.querySelectorAll('*').length, thumbnails: document.querySelectorAll('#thumbs button').length };
    });
    return { ...stats, jsHeapMiB: +(usedSize / 2 ** 20).toFixed(1), workers: page.workers().length };
  }
  const first = page.locator('#viewer .page').first().locator('.textLayer span').first();
  const start = performance.now();
  await page.goto(origin + '/editor/index.html');
  await expect(first).toBeVisible();
  const firstTextMs = Math.round(performance.now() - start);
  const pages = await page.locator('#viewer .page').count();
  await page.locator('#zoom').selectOption('page-width');
  await expect(first).toBeVisible();
  await page.waitForTimeout(350);
  const opened = await snapshot();
  const results = [];
  for (const number of [1, Math.max(1, pages - 24)]) {
    await page.locator('#page').fill(String(number));
    await page.locator('#page').press('Enter');
    await expect(page.locator('#viewer .page').nth(number - 1).locator('.textLayer span').first()).toBeVisible();
    const frames = await page.evaluate(async () => {
      const pane = document.getElementById('viewerContainer');
      const step = document.querySelector('#viewer .page').offsetHeight / 10;
      const samples = [];
      for (let i = 0; i <= 200; i++) {
        samples.push(await new Promise(requestAnimationFrame));
        if (i < 200) pane.scrollTop += step;
      }
      const times = samples.slice(1).map((t, i) => t - samples[i]).sort((a, b) => a - b);
      return { p95Ms: +times[Math.ceil(times.length * .95) - 1].toFixed(1),
        over50ms: times.filter(t => t > 50).length, elapsedMs: Math.round(samples.at(-1) - samples[0]) };
    });
    await page.waitForTimeout(400);
    const endPage = Number(await page.locator('#page').inputValue());
    expect(endPage).toBeGreaterThanOrEqual(number + 18);
    results.push({ startPage: number, endPage, ...frames, ...await snapshot() });
  }
  const replaced = [];
  for (let n = 0; n < 3; n++) {
    const old = await page.locator('#viewer .page').first().elementHandle();
    await page.evaluate(() => window.replacePaper());
    await old.waitForElementState('hidden');
    await old.dispose();
    await expect(page.locator('#status')).toContainText('Read only');
    await expect(page.locator('#viewer .textLayer span').first()).toBeVisible();
    await expect.poll(() => page.workers().length).toBe(1);
    await page.waitForTimeout(350);
    replaced.push(await snapshot());
  }
  expect(errors).toEqual([]);
  console.log(JSON.stringify({ chrome: browser.version(), pages, firstTextMs, opened, results, replaced }, null, 2));
} finally {
  await browser.close();
  server.close();
}
