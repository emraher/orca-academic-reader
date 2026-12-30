import { expect } from '@playwright/test';
import { makeAcademicPdf } from '../fixtures/academic.mjs';

const item = (page, name) => page.getByRole('menuitem', { name, exact: true });
const selection = page => page.evaluate(() => getSelection().toString());
const copied = page => page.evaluate(() => window.testHost.copied);
const firstLayer = '.page[data-page-number="1"] .textLayer';

async function open(page, options, startPage = 1) {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => {
    if (!request.url().startsWith('http://127.0.0.1:4173/')) errors.push(request.url());
  });
  await page.addInitScript(bytes => {
    const host = window.testHost = { urls: [], copied: null };
    Object.defineProperty(navigator, 'clipboard', { value: { async writeText(text) { host.copied = text; } } });
    window.orca = {
      files: { async saveAs({ data, suggestedName, mimeType }) {
        host.file = { suggestedName, mimeType, data: typeof data === 'string' ? data : Array.from(new Uint8Array(data)) };
        return { status: 'saved' };
      } },
      shell: { async openExternal(url) { host.urls.push(url); return { opened: true }; } },
      document: {
        onDidChange(listener) {
          let version = 0;
          host.replace = data => listener({ version: ++version, content: { kind: 'bytes', bytes: new Uint8Array(data).buffer } });
          host.replace(bytes);
          return { dispose() {} };
        },
      },
    };
  }, [...makeAcademicPdf(options)]);
  await page.goto('/editor/index.html');
  await expect(page.locator('#viewer .page').nth(startPage - 1).locator('.textLayer span').first()).toBeVisible();
  return errors;
}

export { item, selection, copied, firstLayer, open };
