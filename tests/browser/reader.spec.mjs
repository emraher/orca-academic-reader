import { test, expect } from '@playwright/test';
import { makePdf } from '../fixtures/pdf.mjs';
import { readFile } from 'node:fs/promises';

async function showFind(page) {
  if (await page.locator('#searchForm').isHidden()) await page.locator('#findToggle').click();
}

async function openReader(page, bytes = makePdf()) {
  const errors = [], externalRequests = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', req => { if (!req.url().startsWith('http://127.0.0.1:4173/')) externalRequests.push(req.url()); });
  await page.addInitScript(data => {
    let snapshot = { version: 1, readOnly: false, content: { kind: 'bytes', bytes: new Uint8Array(data).buffer } };
    const listeners = new Set();
    window.testHost = {
      edits: 0, subscriptions: 0,
      bytes: () => [...new Uint8Array(snapshot.content.bytes)],
      replace(data, version = snapshot.version + 1) {
        snapshot = { ...snapshot, version, content: { kind: 'bytes', bytes: new Uint8Array(data).buffer } };
        for (const listener of listeners) listener(snapshot);
      },
    };
    window.orca = Object.freeze({ document: Object.freeze({
      get: async () => snapshot,
      onDidChange(listener) {
        listeners.add(listener); window.testHost.subscriptions++;
        queueMicrotask(() => { if (listeners.has(listener)) listener(snapshot); });
        return { dispose() { listeners.delete(listener); window.testHost.subscriptions--; } };
      },
      applyEdit() { window.testHost.edits++; throw new Error('Reader must never edit the document'); },
    }) });
  }, [...bytes]);
  await page.goto('/editor/index.html');
  await page.locator('#sidebarToggle').click();
  return { errors, externalRequests };
}

test('renders actual canvases and selectable text using a local worker', async ({ page }) => {
  const { errors, externalRequests } = await openReader(page);
  await expect(page.locator('#status')).toContainText('Read only · 3 pages');
  expect(page.workers()).toHaveLength(1);
  await expect(page.locator('.textLayer').first()).toContainText('Academic reader fixture');
  expect(await page.locator('.page canvas').first().evaluate(canvas => {
    const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    return pixels.some((value, index) => index % 4 !== 3 && value < 150);
  })).toBe(true);
  expect(await page.locator('.textLayer').first().evaluate(layer => {
    const range = document.createRange(); range.selectNodeContents(layer);
    const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range);
    return selection.toString();
  })).toContain('Searchable evidence');
  await page.getByRole('button', { name: 'References', exact: true }).click();
  await expect(page.locator('#page')).toHaveValue('3');
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.locator('#page')).toHaveValue('1');
  await showFind(page); await page.locator('#query').fill('evidence');
  await page.locator('#query').press('Enter');
  await expect(page.locator('#matches')).toContainText('/ 6');
  await expect(page.locator('.highlight').first()).toBeAttached();
  await showFind(page); await page.locator('#query').fill('');
  await expect(page.locator('.highlight')).toHaveCount(0);
  expect(await page.evaluate(() => window.testHost.edits)).toBe(0);
  expect(await page.evaluate(() => window.testHost.bytes())).toEqual([...makePdf()]);
  expect(errors).toEqual([]);
  expect(externalRequests).toEqual([]);
});

test('failed/partial replacement stays readable; rapid writes choose latest and clamp page', async ({ page }) => {
  const { errors } = await openReader(page);
  await expect(page.locator('#status')).toContainText('Read only');
  await page.getByRole('button', { name: 'References', exact: true }).click();
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await page.evaluate(() => window.testHost.replace([1, 2, 3], 2));
  await expect(page.locator('#status')).toContainText('showing the previous version');
  await expect(page.locator('#page')).toHaveValue('3');
  await expect(page.locator('.textLayer').last()).toContainText('Searchable evidence');
  await expect(page.getByRole('button', { name: 'Previous page', exact: true })).toBeEnabled();
  await page.evaluate(([older, latest]) => {
    window.testHost.replace(older, 3);
    window.testHost.replace(latest, 4);
    window.testHost.replace(older, 3);
  }, [[...makePdf({ label: 'Stale document' })], [...makePdf({ pages: 1, label: 'Latest document' })]]);
  await expect(page.locator('#status')).toHaveText('Read only · 1 pages');
  await expect(page.locator('#page')).toHaveValue('1');
  await expect(page.locator('.textLayer').first()).toContainText('Latest document');
  await expect.poll(() => page.workers().length).toBe(1);
  expect(errors).toEqual([]);
});

test('history restores page coordinates and zoom after an internal link', async ({ page }) => {
  await openReader(page);
  await expect(page.locator('#status')).toContainText('Read only');
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await page.locator('#viewerContainer').evaluate(el => { el.scrollTop = 180; });
  const before = await page.locator('#viewerContainer').evaluate(el => el.scrollTop);
  await page.getByRole('button', { name: 'References', exact: true }).click();
  await expect(page.locator('#page')).toHaveValue('3');
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.locator('#page')).toHaveValue('1');
  await expect.poll(async () => Math.abs(await page.locator('#viewerContainer').evaluate(el => el.scrollTop) - before)).toBeLessThan(3);
  await page.getByRole('button', { name: 'Forward', exact: true }).click();
  await expect(page.locator('#page')).toHaveValue('3');
});

test('no-outline and image-only documents have honest empty states', async ({ page }) => {
  const { errors } = await openReader(page, makePdf({ pages: 1, outline: false, text: false }));
  await expect(page.locator('#status')).toContainText('Read only');
  await expect(page.locator('#outline')).toContainText('no embedded bookmarks');
  await showFind(page); await page.locator('#query').fill('evidence'); await page.locator('#query').press('Enter');
  await expect(page.locator('#matches')).toHaveText('0 matches');
  await page.locator('#query').press('Escape');
  await expect(page.locator('#matches')).toHaveText('');
  await expect(page.locator('#viewerContainer')).toBeFocused();
  expect(errors).toEqual([]);
});

for (const [name, fixture, message] of [
  ['corrupt', () => Buffer.from('not a PDF'), 'PDF unavailable'],
  ['empty bytes', () => Buffer.alloc(0), 'This PDF is empty'],
  ['zero pages', () => makePdf({ pages: 0 }), 'PDF unavailable'],
  ['encrypted', async () => Buffer.from((await readFile(new URL('../fixtures/encrypted.pdf.hex', import.meta.url), 'utf8')).replace(/\s/g, ''), 'hex'), 'Password-protected PDFs are not supported'],
]) {
  test(`${name} input fails without an unhandled browser error`, async ({ page }) => {
    const { errors } = await openReader(page, await fixture());
    await expect(page.locator('#status')).toContainText(message);
    await expect(page.locator('#page')).toBeDisabled();
    await expect.poll(() => page.workers().length).toBe(0);
    expect(errors).toEqual([]);
  });
}

test('thumbnail canvases are lazy and evicted when scrolled away', async ({ page }) => {
  const { errors } = await openReader(page, makePdf({ pages: 40, outline: false }));
  await expect(page.locator('#status')).toContainText('Read only');
  await expect(page.locator('#thumbs canvas')).toHaveCount(0);
  await expect(page.locator('#thumbs button')).toHaveCount(0);
  await page.getByRole('button', { name: 'Pages', exact: true }).click();
  await expect(page.locator('#thumbs button').first().locator('canvas')).toBeAttached();
  expect(await page.locator('#thumbs canvas').count()).toBeLessThan(15);
  await page.locator('#sidebar').evaluate(el => { el.scrollTop = el.scrollHeight; });
  await expect(page.locator('#thumbs button').last().locator('canvas')).toBeAttached();
  await expect(page.locator('#thumbs button').first().locator('canvas')).toHaveCount(0);
  expect(await page.locator('#thumbs canvas').count()).toBeLessThan(15);
  await page.getByRole('button', { name: 'Outline', exact: true }).click();
  await expect(page.locator('#thumbs canvas')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test.describe('high-density displays', () => {
  test.use({ deviceScaleFactor: 2 });
  test('large canvases are released and returning to a table repaints its highlight', async ({ page }) => {
    const { errors } = await openReader(page, makePdf({ pages: 18, tables: true, outline: false }));
    await page.locator('#sidebarClose').click();
    await page.locator('#zoom').selectOption('page-width');
    const row = page.locator('#viewer .page').first().locator('.textLayer span').filter({ hasText: /^Group 11$/ });
    await row.evaluate(node => {
      const range = new Range(); range.selectNodeContents(node);
      getSelection().removeAllRanges(); getSelection().addRange(range);
    });
    await row.click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Highlight…' }).click();
    await page.getByRole('menuitem', { name: 'Methodology' }).click();
    await page.locator('#sidebarClose').click();
    await expect(page.locator('#viewer .noteMarks i')).toBeVisible();
    for (const number of [3, 5, 7, 9, 11, 13]) {
      await page.locator('#page').fill(String(number));
      await page.locator('#page').press('Enter');
      await expect(page.locator('#viewer .page').nth(number - 1).locator('.textLayer span').first()).toBeVisible();
    }
    await expect(page.locator('#viewer .page').first().locator('canvas')).toHaveCount(0);
    const canvases = page.locator('#viewer canvas');
    await expect.poll(() => canvases.evaluateAll(nodes => nodes.reduce((n, c) => n + c.width * c.height, 0)))
      .toBeLessThanOrEqual(32 * 1024 ** 2);
    await page.locator('#sidebarToggle').click();
    await page.locator('#thumbTab').click();
    await expect(page.locator('#thumbs [aria-current=page]')).toHaveText('Page 13');
    await page.locator('#thumbs button').first().click();
    await expect(row).toBeVisible();
    const mark = page.locator('#viewer .noteMarks i').first();
    await expect(mark).toBeVisible();
    expect(Math.abs((await mark.boundingBox()).y - (await row.boundingBox()).y)).toBeLessThan(3);
    expect(errors).toEqual([]);
  });
});

test('close releases subscription and worker; reopen starts without a fingerprint identity leak', async ({ page }) => {
  const { errors } = await openReader(page);
  await expect(page.locator('#status')).toContainText('Read only');
  await page.getByRole('button', { name: 'References', exact: true }).click();
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  expect(await page.evaluate(() => window.testHost.subscriptions)).toBe(0);
  await expect.poll(() => page.workers().length).toBe(0);
  await page.reload();
  await expect(page.locator('#status')).toContainText('Read only');
  await expect(page.locator('#page')).toHaveValue('1');
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([]);
  expect(errors).toEqual([]);
});

test('external links cannot navigate or make external requests', async ({ page }) => {
  const { errors, externalRequests } = await openReader(page);
  await expect(page.locator('.annotationLayer a[title*="example.com"]')).toBeAttached();
  let popups = 0; page.on('popup', () => popups++);
  await page.locator('.annotationLayer a[title*="example.com"]').evaluate(a => a.click());
  expect(page.url()).toBe('http://127.0.0.1:4173/editor/index.html');
  expect(popups).toBe(0); expect(externalRequests).toEqual([]); expect(errors).toEqual([]);
});

test('fit width follows container resize; page entry and search shortcuts retain focus', async ({ page }) => {
  const { errors } = await openReader(page);
  await expect(page.locator('#status')).toContainText('Read only');
  await page.locator('#zoom').selectOption('page-width');
  const width = await page.locator('.page').first().evaluate(el => el.clientWidth);
  await page.setViewportSize({ width: 850, height: 750 });
  await expect.poll(() => page.locator('.page').first().evaluate(el => el.clientWidth)).toBeLessThan(width - 200);
  await page.locator('#page').fill('2'); await page.locator('#page').press('Enter');
  await expect(page.locator('#page')).toHaveValue('2');
  await expect(page.locator('#viewerContainer')).toBeFocused();
  await page.keyboard.press('Control+f');
  await expect(page.locator('#query')).toBeFocused();
  await showFind(page); await page.locator('#query').fill('evidence'); await page.locator('#query').press('Enter');
  await expect(page.locator('#matches')).toContainText('/ 6');
  await page.locator('#query').press('Shift+Enter');
  await expect(page.locator('#matches')).toContainText('/ 6');
  expect(errors).toEqual([]);
});

test('repeated replacements retain zoom and search while releasing previous workers', async ({ page }) => {
  const { errors, externalRequests } = await openReader(page);
  await expect(page.locator('#status')).toContainText('Read only');
  await page.getByRole('button', { name: 'References', exact: true }).click();
  await expect(page.locator('#page')).toHaveValue('3');
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  const zoom = await page.locator('#zoom option:checked').textContent();
  await showFind(page); await page.locator('#query').fill('evidence');
  await page.locator('#query').press('Enter');
  await expect(page.locator('#matches')).toContainText('/ 6');
  for (let revision = 2; revision <= 6; revision++) {
    await page.evaluate(([bytes, version]) => window.testHost.replace(bytes, version), [[...makePdf({ label: `Revision ${revision}` })], revision]);
    await expect(page.locator('.page[data-page-number="3"] .textLayer')).toContainText(`Revision ${revision}`);
    await expect(page.locator('#page')).toHaveValue('3');
    await expect(page.locator('#zoom option:checked')).toHaveText(zoom);
    await expect(page.locator('#query')).toHaveValue('evidence');
    await expect(page.locator('#matches')).toContainText('/ 6');
    await expect.poll(() => page.workers().length).toBe(1);
  }
  expect(await page.evaluate(() => window.testHost.edits)).toBe(0);
  expect(errors).toEqual([]);
  expect(externalRequests).toEqual([]);
});
