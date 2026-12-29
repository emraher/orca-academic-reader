import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { makeAcademicPdf } from '../fixtures/academic.mjs';

async function open(page, options) {
  const errors = [], external = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', req => { if (!req.url().startsWith('http://127.0.0.1:4173/')) external.push(req.url()); });
  const source = await readFile(new URL('../../editor/reader.mjs', import.meta.url), 'utf8');
  await page.route('**/editor/reader.mjs', route => route.fulfill({ contentType: 'text/javascript',
    body: source + '\nwindow.readerTest = { viewer, previews, get doc() { return current; } };' }));
  await page.addInitScript(bytes => {
    let version = 1;
    window.testHost = { edits: 0 };
    window.orca = { document: {
      onDidChange(listener) {
        window.testHost.replace = bytes => listener({ version: ++version, content: { kind: 'bytes', bytes: new Uint8Array(bytes).buffer } });
        queueMicrotask(() => listener({ version, content: { kind: 'bytes', bytes: new Uint8Array(bytes).buffer } }));
        return { dispose() {} };
      }, applyEdit() { window.testHost.edits++; throw Error('Document writes are forbidden'); },
    } };
  }, [...makeAcademicPdf(options)]);
  await page.goto('/editor/index.html');
  await expect(page.locator('#status')).toHaveText('Read only · 4 pages');
  return { errors, external };
}
async function go(page, number) {
  await page.locator('#page').fill(String(number)); await page.locator('#page').press('Enter');
  await expect(page.locator(`.page[data-page-number="${number}"] canvas`)).toBeVisible();
}
async function points(page, rect, number = 2) {
  return page.evaluate(({ rect, number }) => {
    const view = window.readerTest.viewer.getPageView(number - 1), box = view.canvas.getBoundingClientRect();
    const point = (x, y) => {
      const p = view.viewport.convertToViewportPoint(x, y);
      return { x: box.left + p[0] * box.width / view.viewport.width, y: box.top + p[1] * box.height / view.viewport.height };
    };
    return [point(rect[0], rect[1]), point(rect[2], rect[3])];
  }, { rect, number });
}
async function begin(page, rect, number = 2) {
  const [a, b] = await points(page, rect, number);
  await page.mouse.click((a.x + b.x) / 2, (a.y + b.y) / 2, { button: 'right' });
  const actions = page.getByRole('menuitem', { name: 'Page actions' });
  if (await actions.isVisible()) await actions.click();
  await page.getByRole('menuitem', { name: 'Pin region…' }).click();
  await expect(page.locator('.regionOverlay')).toBeVisible();
}
async function crop(page, rect, number = 2, reverse = false) {
  await begin(page, rect, number);
  const [a, b] = await points(page, rect, number), from = reverse ? b : a, to = reverse ? a : b;
  await page.mouse.move(from.x, from.y); await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 5 }); await page.mouse.up();
  await expect(page.locator('#splitFullPage')).toBeVisible();
  await expect(page.locator('#splitZoom')).toBeEnabled();
}
async function readyText(page, pane) {
  await expect(page.locator(`${pane} .textLayer[data-ready=true]`)).toBeAttached();
}
async function selectText(page, locator) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  await page.mouse.move(box.x + 1, box.y + box.height / 2); await page.mouse.down();
  await page.mouse.move(box.x + box.width - 1, box.y + box.height / 2, { steps: 8 }); await page.mouse.up();
  return page.evaluate(() => window.getSelection().toString());
}

for (const rotation of [0, 90, 180, 270]) {
  test(`figure region matches the selected pixels at ${rotation} degrees`, async ({ page }) => {
    const { errors, external } = await open(page, { rotation });
    await go(page, 2);
    await crop(page, [40, 390, 230, 455], 2, rotation === 180);
    const canvas = page.locator('#splitPanel canvas');
    const result = await canvas.evaluate(canvas => {
      const ctx = canvas.getContext('2d');
      return { ratio: canvas.clientWidth / canvas.clientHeight,
        center: [...ctx.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data],
        corner: [...ctx.getImageData(1, 1, 1, 1).data], pixels: canvas.width * canvas.height };
    });
    expect(result.ratio).toBeCloseTo(rotation % 180 ? 65 / 190 : 190 / 65, 1);
    expect(result.center).toEqual([51, 102, 153, 255]); expect(result.corner).toEqual([255, 255, 255, 255]);
    expect(result.pixels).toBeLessThanOrEqual(4_000_000);
    await readyText(page, '#splitPanel');
    await expect(page.locator('#splitPanel .textLayer')).toHaveText('');
    await expect(page.locator('#splitPanel h2')).toHaveText('Pinned region');
    await expect(page.locator('#page')).toHaveValue('2');
    await expect(page.locator('#splitPosition')).toHaveValue('bottom');
    await page.locator('#splitZoom').selectOption('2');
    await expect(page.locator('#splitPlus')).toBeEnabled();
    await readyText(page, '#splitPanel');
    await expect(page.locator('#zoom')).toHaveValue('page-fit');
    await page.locator('#splitFullPage').click();
    await expect(page.locator('#splitPanel h2')).toHaveText('Pinned page');
    await expect(page.locator('#splitFullPage')).toBeHidden();
    expect(page.workers()).toHaveLength(1);
    expect(await page.evaluate(() => window.testHost.edits)).toBe(0);
    expect(errors).toEqual([]); expect(external).toEqual([]);
  });
}

test('equation crops have aligned selectable text, survive zoom and placement, and clear on page changes', async ({ page }) => {
  const { errors } = await open(page);
  await go(page, 2); await crop(page, [35, 345, 300, 390]);
  await readyText(page, '#splitPanel');
  await expect(page.locator('#splitPanel .textLayer')).toHaveText('y = a + b x   (1)');
  expect(await selectText(page, page.locator('#splitPanel .textLayer span').first())).toContain('y = a + b x');
  await page.locator('#splitPanel .textLayer span').first().click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Page actions' }).click();
  await page.getByRole('menuitem', { name: 'Select region text' }).click();
  const selected = await page.evaluate(() => window.getSelection().toString());
  expect(selected.trim().replace(/\s+/g, ' ')).toBe('y = a + b x (1)');
  await page.evaluate(() => window.getSelection().removeAllRanges());
  await page.locator('#zoom').selectOption('page-actual');
  await expect(page.locator('.page[data-page-number="2"] .textLayer span').filter({ hasText: 'y = a + b x' })).toBeVisible();
  for (const position of ['right', 'top', 'left', 'bottom']) {
    await page.locator('#splitPosition').selectOption(position);
    await page.locator('#splitZoom').selectOption('1');
    await expect(page.locator('#splitPlus')).toBeEnabled(); await readyText(page, '#splitPanel');
    const alignment = await page.locator('#splitPanel').evaluate(pane => {
      const surface = pane.querySelector('.previewSurface').getBoundingClientRect();
      const span = pane.querySelector('.textLayer span').getBoundingClientRect();
      const source = document.querySelector('.page[data-page-number="2"]');
      const canvas = source.querySelector('canvas').getBoundingClientRect();
      const original = [...source.querySelectorAll('.textLayer span')].find(node => node.textContent.includes('y = a + b x')).getBoundingClientRect();
      const scale = window.readerTest.viewer.getPageView(1).viewport.scale;
      // Compare the same PDF text at the same zoom, allowing a pixel for canvas
      // rounding and pointer coordinates. Font metrics differ across platforms.
      return { x: span.left - surface.left - (original.left - canvas.left - 35 * scale),
        y: span.top - surface.top - (original.top - canvas.top - (800 - 390) * scale) };
    });
    expect(Math.abs(alignment.x)).toBeLessThan(1);
    expect(Math.abs(alignment.y)).toBeLessThan(1);
  }
  await page.screenshot({ path: '.orca/pin-region-preview.png' });
  await page.locator('#splitNext').click();
  await expect(page.locator('#splitPage')).toHaveValue('3');
  await expect(page.locator('#splitPanel h2')).toHaveText('Pinned page');
  await expect(page.locator('#splitFullPage')).toBeHidden();
  expect(errors).toEqual([]);
});

test('popup and pinned text select on the PDF at different zooms without an excerpt', async ({ page }) => {
  const { errors } = await open(page, { rotation: 90 });
  await page.locator('.page[data-page-number="1"] .annotationLayer a').first().evaluate(node => node.click());
  for (const zoom of ['1', '1.5']) {
    await expect(page.locator('#peekZoom')).toBeEnabled();
    await page.locator('#peekZoom').selectOption(zoom); await readyText(page, '#peekPanel');
    const span = page.locator('#peekPanel .textLayer span').filter({ hasText: 'References' });
    // A rotated line runs vertically. Native selection still operates on it.
    await span.scrollIntoViewIfNeeded();
    await span.dblclick();
    expect(await page.evaluate(() => window.getSelection().toString())).toBe('References');
    await page.evaluate(() => window.getSelection().removeAllRanges());
    const normalized = await page.locator('#peekPanel').evaluate(pane => {
      const text = [...pane.querySelectorAll('.textLayer span')].find(node => node.textContent === 'References').getBoundingClientRect();
      const canvas = pane.querySelector('canvas').getBoundingClientRect();
      return { x: (text.left - canvas.left) / canvas.width, y: (text.top - canvas.top) / canvas.height };
    });
    expect(normalized.y).toBeCloseTo(42 / 500, 2);
    expect(normalized.x).toBeCloseTo((744 - 20 * .197) / 800, 2);
  }
  await page.locator('#peekPin').click(); await readyText(page, '#splitPanel');
  await page.locator('#splitPanel .textLayer span').filter({ hasText: 'References' }).dblclick();
  expect(await page.evaluate(() => window.getSelection().toString())).toBe('References');
  await expect(page.locator('.previewText')).toHaveCount(0);
  await page.locator('#splitClose').click(); await expect(page.locator('#splitPanel .textLayer')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('region selection cancels safely, rejects tiny drags, and coexists with Copy', async ({ page }) => {
  const { errors } = await open(page);
  await go(page, 2); const rect = [40, 390, 230, 455];
  await begin(page, rect); await page.keyboard.press('Escape');
  await expect(page.locator('.regionOverlay')).toHaveCount(0);
  await begin(page, rect);
  const [a] = await points(page, rect);
  await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(a.x + 2, a.y + 2); await page.mouse.up();
  await expect(page.locator('.regionOverlay')).toBeVisible(); await expect(page.locator('#splitPanel')).toBeHidden();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await begin(page, rect); await page.locator('#zoom').selectOption('page-width');
  await expect(page.locator('.regionOverlay')).toHaveCount(0);
  await page.locator('#zoom').selectOption('page-fit');
  const text = page.locator('.page[data-page-number="2"] .textLayer span').filter({ hasText: '2 Methods' });
  await text.dblclick();
  expect(await page.evaluate(() => window.getSelection().toString())).not.toBe('');
  await text.click({ button: 'right' });
  await expect(page.getByRole('menuitem', { name: 'Copy', exact: true })).toBeVisible();
  await page.getByRole('menuitem', { name: 'Page actions' }).click();
  await expect(page.getByRole('menuitem', { name: 'Pin region…' })).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Escape'); await page.evaluate(() => window.getSelection().removeAllRanges());
  await begin(page, rect);
  await page.evaluate(bytes => window.testHost.replace(bytes), [...makeAcademicPdf({ label: 'REPLACED' })]);
  await expect(page.locator('.regionOverlay')).toHaveCount(0);
  await expect(page.locator('#splitPanel')).toBeHidden();
  expect(errors).toEqual([]);
});

test('Space-drag pans main, popup and pinned views and restores ordinary selection', async ({ page }) => {
  const { errors } = await open(page);
  await page.locator('#zoom').selectOption('page-actual');
  await page.locator('#plus').click(); await page.locator('#plus').click(); await page.locator('#plus').click();
  await page.locator('.page[data-page-number="1"] .annotationLayer a').first().evaluate(node => node.click());
  await expect(page.locator('#peekZoom')).toBeEnabled(); await page.locator('#peekZoom').selectOption('2');
  await page.locator('#pinPage').click(); await expect(page.locator('#splitZoom')).toBeEnabled();
  await page.locator('#splitZoom').selectOption('2'); await page.locator('#splitPosition').selectOption('left');
  await expect(page.locator('#splitPlus')).toBeEnabled();
  for (const selector of ['#viewerContainer', '#peekPanel .previewViewport', '#splitPanel .previewViewport']) {
    const view = page.locator(selector);
    await view.evaluate(node => { node.scrollTop = 150; node.scrollLeft = 0; node.focus({ preventScroll: true }); });
    const before = await view.evaluate(node => ({ x: node.scrollLeft, y: node.scrollTop }));
    const box = await view.boundingBox();
    // Use a clear part of each view, with popup moved away from the main/pin tests.
    const x = selector === '#viewerContainer' ? box.x + 40 : box.x + 70, y = box.y + 90;
    await page.keyboard.down('Space');
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x - 45, y - 55, { steps: 5 });
    await page.mouse.up(); await page.keyboard.up('Space');
    const after = await view.evaluate(node => ({ x: node.scrollLeft, y: node.scrollTop }));
    expect(after.x).toBeGreaterThan(before.x + 40); expect(after.y).toBeGreaterThan(before.y + 50);
    expect(await page.evaluate(() => window.getSelection().toString())).toBe('');
    await expect(page.locator('#readingWorkspace')).not.toHaveAttribute('data-panning', '');
  }
  await readyText(page, '#peekPanel');
  await page.locator('#peekPanel .textLayer span').filter({ hasText: 'References' }).dblclick();
  expect(await page.evaluate(() => window.getSelection().toString())).toBe('References');
  await page.locator('#findToggle').click(); await page.locator('#query').fill('two'); await page.locator('#query').press('Space');
  await expect(page.locator('#query')).toHaveValue('two ');
  await expect(page.locator('#readingWorkspace')).not.toHaveAttribute('data-pan-ready', '');
  expect(errors).toEqual([]);
});

test('Space works over the page immediately after clicking a zoom button', async ({ page }) => {
  await open(page);
  await page.locator('#zoom').selectOption('page-actual');
  await page.locator('#plus').click();
  await expect(page.locator('#plus')).toBeFocused();
  const view = page.locator('#viewerContainer'), box = await view.boundingBox();
  await page.mouse.move(box.x + 100, box.y + 150);
  await page.keyboard.down('Space');
  await expect(page.locator('#readingWorkspace')).toHaveAttribute('data-pan-ready', '');
  await page.mouse.down(); await page.mouse.move(box.x + 100, box.y + 70, { steps: 5 }); await page.mouse.up();
  await page.keyboard.up('Space');
  expect(await view.evaluate(node => node.scrollTop)).toBeGreaterThan(70);
  await expect(page.locator('#zoom option[value=custom]')).toHaveText('120%');
  // Keyboard focus still owns Space even if the pointer was left on the paper.
  await page.locator('#plus').click();
  await page.mouse.move(box.x + 100, box.y + 150);
  await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Tab');
  await expect(page.locator('#plus')).toBeFocused();
  await page.keyboard.press('Space');
  await expect(page.locator('#zoom option[value=custom]')).toHaveText('173%');
});

test('Hand tool toggles ordinary dragging in all three views and returns to text selection', async ({ page }) => {
  const { errors } = await open(page);
  await page.locator('#zoom').selectOption('page-actual');
  await page.locator('.page[data-page-number="1"] .annotationLayer a').first().evaluate(node => node.click());
  await expect(page.locator('#peekZoom')).toBeEnabled(); await page.locator('#peekZoom').selectOption('2');
  await page.locator('#pinPage').click(); await expect(page.locator('#splitZoom')).toBeEnabled();
  await page.locator('#splitZoom').selectOption('2'); await expect(page.locator('#splitPlus')).toBeEnabled();
  const toggle = page.getByRole('button', { name: 'Hand tool', exact: true });
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await toggle.click(); await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  for (const selector of ['#viewerContainer', '#peekPanel .previewViewport', '#splitPanel .previewViewport']) {
    const view = page.locator(selector);
    await view.evaluate(node => { node.scrollTop = 150; });
    const before = await view.evaluate(node => node.scrollTop), box = await view.boundingBox();
    await page.mouse.move(box.x + 100, box.y + 100); await page.mouse.down();
    await page.mouse.move(box.x + 100, box.y + 45, { steps: 5 }); await page.mouse.up();
    expect(await view.evaluate(node => node.scrollTop)).toBeGreaterThan(before + 50);
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(() => window.getSelection().toString())).toBe('');
  }
  await page.screenshot({ path: '.orca/hand-tool-preview.png' });
  await toggle.click(); await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await readyText(page, '#peekPanel');
  await page.locator('#peekPanel .textLayer span').filter({ hasText: 'References' }).dblclick();
  expect(await page.evaluate(() => window.getSelection().toString())).toBe('References');
  // Keep native keyboard activation of the toggle and the zoom buttons.
  await toggle.click(); await toggle.press('Space');
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await page.locator('#plus').click(); await page.locator('#plus').press('Space');
  await expect(page.locator('#zoom option[value=custom]')).toHaveText('144%');
  expect(errors).toEqual([]);
});

test('delayed preview text cannot reappear after replacement or close', async ({ page }) => {
  const { errors } = await open(page);
  await page.evaluate(async () => {
    const doc = window.readerTest.doc, target = await doc.getPage(4), original = target.getTextContent;
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    window.textGate = { release, entered: false };
    target.getTextContent = async function (...args) {
      window.textGate.entered = true; await gate; return original.apply(this, args);
    };
  });
  await page.locator('.page[data-page-number="1"] .annotationLayer a').first().evaluate(node => node.click());
  await expect.poll(() => page.evaluate(() => window.textGate.entered)).toBe(true);
  await page.locator('#peekClose').click();
  await page.evaluate(bytes => window.testHost.replace(bytes), [...makeAcademicPdf({ label: 'REPLACED' })]);
  await page.evaluate(() => window.textGate.release());
  await expect(page.locator('.page[data-page-number="1"] .textLayer')).toContainText('REPLACED');
  await expect(page.locator('#peekPanel .textLayer')).toHaveCount(0);
  await expect(page.locator('#peekPanel')).toBeHidden();
  await page.locator('#pinPage').click(); await readyText(page, '#splitPanel');
  await expect(page.locator('#splitPanel .textLayer')).toContainText('REPLACED');
  expect(errors).toEqual([]);
});

test.describe('high density rotated text', () => {
  test.use({ deviceScaleFactor: 2 });
  for (const rotation of [90, 180, 270]) {
    test(`cropped equation stays selectable at ${rotation} degrees`, async ({ page }) => {
      const { errors } = await open(page, { rotation });
      await go(page, 2); await crop(page, [35, 345, 300, 390]);
      await readyText(page, '#splitPanel');
      await expect(page.locator('#splitPanel .textLayer')).toHaveText('y = a + b x   (1)');
      await page.locator('#splitPanel .textLayer span').first().dblclick();
      expect(await page.evaluate(() => window.getSelection().toString())).not.toBe('');
      await page.evaluate(() => window.getSelection().removeAllRanges());
      const snapshot = await page.locator('#splitPanel').evaluate(pane => {
        const canvas = pane.querySelector('canvas'), surface = canvas.getBoundingClientRect();
        const text = pane.querySelector('.textLayer span').getBoundingClientRect();
        return { pixels: canvas.width * canvas.height,
          inside: text.left >= surface.left - 1 && text.right <= surface.right + 1 &&
            text.top >= surface.top - 1 && text.bottom <= surface.bottom + 1 };
      });
      expect(snapshot.inside).toBe(true); expect(snapshot.pixels).toBeLessThanOrEqual(4_000_000);
      expect(errors).toEqual([]);
    });
  }
});

test('hand tool suppresses link activation, releases on blur and allows the next ordinary click', async ({ page }) => {
  const { errors } = await open(page);
  await page.locator('#zoom').selectOption('page-actual');
  const link = page.locator('.page[data-page-number="1"] .annotationLayer a').first();
  await link.scrollIntoViewIfNeeded();
  await page.locator('#viewerContainer').focus();
  const box = await link.boundingBox();
  await page.keyboard.down('Space');
  await page.mouse.move(box.x + 20, box.y + box.height / 2); await page.mouse.down();
  await page.mouse.move(box.x + 20, box.y - 40, { steps: 5 }); await page.mouse.up();
  await page.keyboard.up('Space');
  await expect(page.locator('#peekPanel')).toBeHidden();
  await page.locator('#viewerContainer').focus(); await page.keyboard.down('Space');
  await page.mouse.down(); await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect(page.locator('#readingWorkspace')).not.toHaveAttribute('data-panning', '');
  await expect(page.locator('#readingWorkspace')).not.toHaveAttribute('data-pan-ready', '');
  await page.mouse.up(); await page.keyboard.up('Space');
  await link.click(); await expect(page.locator('#peekZoom')).toBeEnabled();
  expect(errors).toEqual([]);
});

test('an image-only page can pin an edge-clamped region without text or extra workers', async ({ page }) => {
  const { errors } = await open(page, { text: false });
  const rect = [0, 0, 75, 80];
  await begin(page, rect, 1);
  const [a, b] = await points(page, rect, 1);
  await page.mouse.move(b.x, b.y); await page.mouse.down();
  await page.mouse.move(a.x - 30, a.y + 15, { steps: 5 }); await page.mouse.up();
  await expect(page.locator('#splitFullPage')).toBeVisible();
  await readyText(page, '#splitPanel');
  await expect(page.locator('#splitPanel .textLayer')).toHaveText('');
  const ratio = await page.locator('#splitPanel canvas').evaluate(node => node.clientWidth / node.clientHeight);
  expect(ratio).toBeCloseTo(75 / 80, 1);
  expect(page.workers()).toHaveLength(1); expect(errors).toEqual([]);
});

for (const rotation of [0, 90, 180, 270]) {
  test(`region screenshot renders a high-resolution PNG at ${rotation} degrees`, async ({ page }) => {
    const { errors, external } = await open(page, { rotation });
    await page.evaluate(() => {
      window.orca.files = { async saveAs(options) {
        testHost.image = [options.suggestedName, options.mimeType, ...new Uint8Array(options.data).slice(0, 8)];
        return { status: 'saved' };
      } };
      Object.defineProperty(navigator, 'clipboard', { value: { async write(items) {
        testHost.type = (await items[0].getType('image/png')).type;
      } } });
    });
    await go(page, 2);
    const [a, b] = await points(page, [40, 390, 230, 455]);
    async function capture() {
      await page.mouse.click(a.x, a.y, { button: 'right' });
      await page.getByRole('menuitem', { name: 'Capture region…' }).click();
      await page.mouse.move(a.x, a.y); await page.mouse.down();
      await page.mouse.move(b.x, b.y, { steps: 4 }); await page.mouse.up();
      await expect(page.locator('#captureImage')).toBeVisible();
    }
    await capture();
    const snapshot = await page.locator('#captureImage').evaluate(canvas => ({
      w: canvas.width, h: canvas.height,
      center: [...canvas.getContext('2d').getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data],
      corner: [...canvas.getContext('2d').getImageData(1, 1, 1, 1).data],
    }));
    expect(snapshot.center).toEqual([51, 102, 153, 255]);
    expect(snapshot.corner).toEqual([255, 255, 255, 255]);
    expect(Math.abs(snapshot.w - (rotation % 180 ? 195 : 570))).toBeLessThan(5);
    expect(Math.abs(snapshot.h - (rotation % 180 ? 570 : 195))).toBeLessThan(5);
    if (rotation === 0) {
      await page.screenshot({ path: '.orca/region-screenshot.png' });
      await page.locator('#copyImage').click();
      await expect.poll(() => page.evaluate(() => testHost.type)).toBe('image/png');
      await capture();
    }
    await page.locator('#saveImage').click();
    expect(await page.evaluate(() => testHost.image)).toEqual(['page-2-region.png', 'image/png', 137,80,78,71,13,10,26,10]);
    await expect(page.locator('#splitPanel')).toBeHidden();
    await expect.poll(() => page.locator('#captureImage').evaluate(el => el.width)).toBe(0);
    expect(errors).toEqual([]); expect(external).toEqual([]);
  });
}

test('a highlight created in a rotated crop aligns with the original page', async ({ page }) => {
  const { errors } = await open(page, { rotation: 90 });
  await go(page, 2); await crop(page, [35, 345, 300, 390]); await readyText(page, '#splitPanel');
  const run = page.locator('#splitPanel .textLayer span').first();
  await run.evaluate(span => {
    const range = new Range(); range.selectNodeContents(span);
    getSelection().removeAllRanges(); getSelection().addRange(range);
  });
  await run.click({ button: 'right' }); await page.getByRole('menuitem', { name: 'Highlight…' }).click();
  await page.getByRole('menuitem', { name: 'Methodology' }).click();
  for (const root of ['.page[data-page-number="2"]', '#splitPanel']) {
    const mark = page.locator(root + ' .noteMarks i').first();
    await expect(mark).toBeVisible();
    await expect.poll(async () => {
      const bounds = await mark.boundingBox();
      const line = await page.locator(root + ' .textLayer span').filter({ hasText: 'y = a + b x' }).boundingBox();
      if (!line || !bounds) return 100;
      return Math.max(Math.abs(line.y - bounds.y), Math.abs(line.height - bounds.height));
    }).toBeLessThan(3);
  }
  expect(errors).toEqual([]);
});
