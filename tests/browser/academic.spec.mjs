import { test, expect } from '@playwright/test';
import { makeAcademicPdf } from '../fixtures/academic.mjs';
import { makePdf } from '../fixtures/pdf.mjs';

async function showFind(page) {
  if (await page.locator('#searchForm').isHidden()) await page.locator('#findToggle').click();
}

async function open(page, options, controls = true) {
  const bytes = makeAcademicPdf(options), errors = [], external = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (!request.url().startsWith('http://127.0.0.1:4173/')) external.push(request.url()); });
  await page.addInitScript(data => {
    let version = 1;
    const listeners = new Set();
    window.testHost = { edits: 0, replace(data) {
      const snapshot = { version: ++version, content: { kind: 'bytes', bytes: new Uint8Array(data).buffer } };
      for (const listener of listeners) listener(snapshot);
    } };
    window.orca = { document: {
      onDidChange(listener) {
        listeners.add(listener);
        queueMicrotask(() => listener({ version, content: { kind: 'bytes', bytes: new Uint8Array(data).buffer } }));
        return { dispose() { listeners.delete(listener); } };
      },
      applyEdit() { window.testHost.edits++; throw Error('PDF writes are forbidden'); },
    } };
  }, [...bytes]);
  await page.goto('/editor/index.html');
  await expect(page.locator('#status')).toHaveText('Read only · 4 pages');
  if (controls) await page.locator('#sidebarToggle').click();
  return { errors, external };
}

async function link(page, index) {
  const target = page.locator('.page[data-page-number="1"] .annotationLayer a').nth(index);
  await expect(target).toBeAttached();
  await target.evaluate(element => element.click());
}

test('citation/footnote peeks preserve reading position, navigate, and fail honestly', async ({ page }) => {
  const { errors, external } = await open(page);
  const before = await page.locator('#viewerContainer').evaluate(element => element.scrollTop);
  await link(page, 0);
  await expect(page.locator('#peekPanel')).toBeVisible();
  await expect(page.locator('#peekPageLabel')).toHaveText('Page 4 of 4');
  await expect(page.locator('#peekPanel .previewText')).toHaveCount(0);
  await expect(page.locator('#page')).toHaveValue('1');
  expect(await page.locator('#viewerContainer').evaluate(element => element.scrollTop)).toBe(before);
  expect(page.workers()).toHaveLength(1);
  await page.locator('#peekClose').click();
  await expect(page.locator('#peekPanel canvas')).toHaveCount(0);
  const footnoteLink = page.locator('.page[data-page-number="1"] .annotationLayer a').nth(1);
  await footnoteLink.focus(); await footnoteLink.press('Enter');
  await expect(page.locator('#peekPageLabel')).toHaveText('Page 1 of 4');
  await expect(page.locator('#peekPanel .previewText')).toHaveCount(0);
  await expect.poll(() => page.locator('#peekPanel .previewViewport').evaluate(element => element.scrollTop)).toBeGreaterThan(0);
  expect(await page.locator('#peekPanel .previewViewport').evaluate(viewport => {
    const canvas = viewport.querySelector('canvas'), box = canvas.getBoundingClientRect(), bounds = viewport.getBoundingClientRect();
    const footnoteY = box.top + (800 - 130) * (box.height / 800);
    return footnoteY >= bounds.top && footnoteY < bounds.bottom;
  })).toBe(true);
  await page.locator('#peekClose').press('Escape');
  await expect(page.locator('#peekPanel')).toBeHidden(); await expect(footnoteLink).toBeFocused();
  await link(page, 2);
  await expect(page.locator('#peekPanel .previewMessage')).toContainText('no destination');
  await expect(page.locator('#readerNotice')).toHaveClass('isQuiet');
  await expect(page.locator('#peekGo')).toBeDisabled();
  await page.locator('#peekClose').click();
  await link(page, 0);
  await expect(page.locator('#peekGo')).toBeEnabled();
  await page.locator('#peekGo').click();
  await expect(page.locator('#page')).toHaveValue('4');
  await page.locator('#back').click();
  await expect(page.locator('#page')).toHaveValue('1');
  expect(errors).toEqual([]); expect(external).toEqual([]);
});

test('pinned reading remains independent while main pages change and closes cleanly', async ({ page }) => {
  const { errors } = await open(page);
  await link(page, 0);
  await expect(page.locator('#peekPin')).toBeEnabled();
  await page.locator('#peekPin').click();
  await expect(page.locator('#peekPanel')).toBeHidden();
  await expect(page.locator('#splitPanel')).toBeVisible();
  await expect(page.locator('#splitPage')).toHaveValue('4');
  await expect(page.locator('#splitPosition')).toHaveValue('bottom');
  await expect(page.locator('#splitPanel canvas')).toBeVisible();
  await page.locator('#page').fill('2'); await page.locator('#page').press('Enter');
  await expect(page.locator('#page')).toHaveValue('2');
  await expect(page.locator('#splitPage')).toHaveValue('4');
  await expect(page.locator('#splitPanel .previewText')).toHaveCount(0);
  await page.screenshot({ path: '.orca/academic-navigation.png' });
  await page.locator('#splitPrev').click();
  await expect(page.locator('#splitPage')).toHaveValue('3');
  await expect(page.locator('#page')).toHaveValue('2');
  const dimensions = await page.locator('#splitPanel canvas').evaluate(canvas => [canvas.width, canvas.height]);
  expect(dimensions[0] * dimensions[1]).toBeLessThanOrEqual(4_000_000);
  expect(page.workers()).toHaveLength(1);
  await page.locator('#splitClose').click();
  await expect(page.locator('#splitPanel canvas')).toHaveCount(0);
  await page.locator('#pinPage').click();
  await expect(page.locator('#splitPage')).toHaveValue('2');
  expect(errors).toEqual([]);
});

test('reference popup moves, resizes and zooms independently without duplicated text', async ({ page }) => {
  const { errors, external } = await open(page, undefined, false);
  await page.locator('#zoom').selectOption('page-actual');
  await link(page, 0);
  await expect(page.locator('#peekZoom')).toBeEnabled();
  const popup = page.locator('#peekPanel'), move = page.getByRole('button', { name: 'Move reference preview', exact: true });
  await expect(popup.locator('.previewText')).toHaveCount(0);
  const before = await popup.boundingBox(), header = await move.boundingBox();
  await page.mouse.move(header.x + 20, header.y + header.height / 2); await page.mouse.down();
  await page.mouse.move(header.x - 230, header.y + header.height / 2 + 100, { steps: 8 }); await page.mouse.up();
  const moved = await popup.boundingBox();
  expect(moved.x).toBeLessThan(before.x - 200); expect(moved.y).toBeGreaterThan(before.y + 90);
  const handle = await page.locator('#peekResize').boundingBox();
  await page.mouse.move(handle.x + 8, handle.y + 8); await page.mouse.down();
  await page.mouse.move(handle.x + 128, handle.y + 88, { steps: 8 }); await page.mouse.up();
  await expect(page.locator('#peekZoom')).toBeEnabled();
  const resized = await popup.boundingBox();
  expect(resized.width).toBeGreaterThan(moved.width + 100); expect(resized.height).toBeGreaterThan(moved.height + 60);
  const canvas = popup.locator('canvas');
  const width = () => canvas.evaluate(element => element.getBoundingClientRect().width);
  await expect.poll(width).toBeGreaterThan(450);
  const fitted = await width();
  await page.locator('#peekZoom').selectOption('2');
  await expect(page.locator('#peekPlus')).toBeEnabled();
  expect(await width()).toBeGreaterThan(fitted * 1.5);
  expect(await canvas.evaluate(element => element.width * element.height)).toBeLessThanOrEqual(4_000_000);
  const viewport = popup.locator('.previewViewport');
  await viewport.evaluate(async element => { element.scrollTop = 180; await new Promise(requestAnimationFrame); });
  const anchor = await viewport.evaluate(element => element.scrollTop / element.querySelector('canvas').getBoundingClientRect().height);
  await page.locator('#peekZoom').selectOption('1.5');
  await expect(page.locator('#peekPlus')).toBeEnabled();
  expect(await viewport.evaluate(element => element.scrollTop / element.querySelector('canvas').getBoundingClientRect().height)).toBeCloseTo(anchor, 2);
  await page.locator('#peekPlus').click(); await expect(page.locator('#peekMinus')).toBeEnabled();
  await expect(page.locator('#peekPlus')).toBeFocused();
  await page.locator('#peekMinus').click(); await expect(page.locator('#peekPlus')).toBeEnabled();
  await expect(page.locator('#page')).toHaveValue('1'); await expect(page.locator('#zoom')).toHaveValue('page-actual');
  await expect(page.locator('#peekPageLabel')).toHaveText('Page 4 of 4');
  await page.screenshot({ path: '.orca/reference-popup.png' });
  expect(page.workers()).toHaveLength(1); expect(await page.evaluate(() => window.testHost.edits)).toBe(0);
  expect(errors).toEqual([]); expect(external).toEqual([]);
});

test('reference popup supports keyboard adjustment, fit-page and workspace bounds', async ({ page }) => {
  const { errors } = await open(page, undefined, false);
  await link(page, 0); await expect(page.locator('#peekZoom')).toBeEnabled();
  const popup = page.locator('#peekPanel'), move = page.getByRole('button', { name: 'Move reference preview', exact: true });
  const before = await popup.boundingBox();
  await move.focus(); await page.keyboard.press('Shift+ArrowLeft'); await page.keyboard.press('ArrowDown');
  const moved = await popup.boundingBox();
  expect(moved.x).toBeCloseTo(before.x - 40, 0); expect(moved.y).toBeCloseTo(before.y + 10, 0);
  await page.locator('#peekResize').focus();
  await page.keyboard.press('Shift+ArrowRight'); await page.keyboard.press('Shift+ArrowDown');
  const resized = await popup.boundingBox();
  expect(resized.width).toBeCloseTo(before.width + 40, 0); expect(resized.height).toBeCloseTo(before.height + 40, 0);
  const header = await move.boundingBox();
  await page.mouse.move(header.x + 20, header.y + 5); await page.mouse.down();
  await page.mouse.move(-500, -500, { steps: 8 }); await page.mouse.up();
  await page.setViewportSize({ width: 360, height: 400 });
  await expect.poll(async () => {
    const box = await popup.boundingBox(), bounds = await page.locator('#readingWorkspace').boundingBox();
    return box.x >= bounds.x && box.y >= bounds.y && box.x + box.width <= bounds.x + bounds.width && box.y + box.height <= bounds.y + bounds.height;
  }).toBe(true);
  await expect(page.locator('#peekZoom')).toBeEnabled();
  await page.locator('#peekZoom').selectOption('page-fit');
  await expect(page.locator('#peekZoom')).toBeEnabled();
  expect(await popup.locator('.previewViewport').evaluate(element => {
    const canvas = element.querySelector('canvas').getBoundingClientRect();
    return canvas.width <= element.clientWidth && canvas.height <= element.clientHeight;
  })).toBe(true);
  await page.locator('#peekResize').press('Escape');
  await expect(popup).toBeHidden(); await expect(popup.locator('canvas')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('pinned zoom and all four placements stay independent from the main reader', async ({ page }) => {
  const { errors, external } = await open(page, undefined, false);
  await page.locator('#zoom').selectOption('page-actual');
  await page.locator('#page').fill('2'); await page.locator('#page').press('Enter');
  await page.locator('#pinPage').click();
  await expect(page.locator('#splitZoom')).toBeEnabled();
  await expect(page.locator('#splitPosition')).toHaveValue('bottom');
  const main = await page.locator('#reader').boundingBox(), pinned = await page.locator('#splitPanel').boundingBox();
  expect(pinned.y).toBeGreaterThanOrEqual(main.y + main.height - 1);
  await page.screenshot({ path: '.orca/pinned-bottom-default.png' });
  await page.locator('#splitPosition').selectOption('right');
  await expect(page.locator('#splitPanel .previewText')).toHaveCount(0);
  const pinnedCanvas = page.locator('#splitPanel canvas');
  const width = () => pinnedCanvas.evaluate(canvas => canvas.getBoundingClientRect().width);
  await expect.poll(width).toBeLessThan(await page.locator('#splitPanel').evaluate(element => element.clientWidth));
  const fittedWidth = await width();
  await page.locator('#splitZoom').selectOption('2');
  await expect(page.locator('#splitPlus')).toBeEnabled();
  expect(await width()).toBeGreaterThan(fittedWidth * 1.5);
  expect(await pinnedCanvas.evaluate(canvas => canvas.width * canvas.height)).toBeLessThanOrEqual(4_000_000);
  const viewport = page.locator('#splitPanel .previewViewport');
  await viewport.evaluate(async element => { element.scrollTop = 180; await new Promise(requestAnimationFrame); });
  const anchor = await viewport.evaluate(element => element.scrollTop / element.querySelector('canvas').getBoundingClientRect().height);
  await page.locator('#splitZoom').selectOption('1.5');
  await expect(page.locator('#splitPlus')).toBeEnabled();
  expect(await viewport.evaluate(element => element.scrollTop / element.querySelector('canvas').getBoundingClientRect().height)).toBeCloseTo(anchor, 2);
  const numericWidth = await width();
  await page.locator('#splitPlus').click();
  await expect(page.locator('#splitMinus')).toBeEnabled();
  await expect(page.locator('#splitPlus')).toBeFocused();
  expect(await width()).toBeGreaterThan(numericWidth);
  await page.locator('#splitMinus').click();
  await expect(page.locator('#splitPlus')).toBeEnabled();
  expect(await width()).toBeCloseTo(numericWidth, 0);
  await page.locator('#page').fill('3'); await page.locator('#page').press('Enter');
  for (const position of ['left', 'top', 'bottom', 'right']) {
    await page.locator('#splitPosition').selectOption(position);
    await expect(page.locator('#splitPlus')).toBeEnabled();
    const main = await page.locator('#reader').boundingBox(), pinned = await page.locator('#splitPanel').boundingBox();
    if (position === 'left') expect(pinned.x + pinned.width).toBeLessThanOrEqual(main.x + 1);
    if (position === 'right') expect(pinned.x).toBeGreaterThanOrEqual(main.x + main.width - 1);
    if (position === 'top') expect(pinned.y + pinned.height).toBeLessThanOrEqual(main.y + 1);
    if (position === 'bottom') expect(pinned.y).toBeGreaterThanOrEqual(main.y + main.height - 1);
    await expect(page.locator('#splitPage')).toHaveValue('2');
    await expect(page.locator('#page')).toHaveValue('3');
    await expect(page.locator('#zoom')).toHaveValue('page-actual');
    await expect.poll(width).toBeCloseTo(numericWidth, 0);
  }
  expect(page.workers()).toHaveLength(1);
  expect(await page.evaluate(() => window.testHost.edits)).toBe(0);
  expect(errors).toEqual([]); expect(external).toEqual([]);
});

test('pinned fit-page follows height changes and narrow placement remains usable', async ({ page }) => {
  const { errors } = await open(page, undefined, false);
  await page.locator('#pinPage').click();
  await expect(page.locator('#splitZoom')).toBeEnabled();
  await page.locator('#splitPosition').selectOption('top');
  await expect(page.locator('#splitZoom')).toBeEnabled();
  await page.locator('#splitZoom').selectOption('page-fit');
  await expect(page.locator('#splitZoom')).toBeEnabled();
  const canvas = page.locator('#splitPanel canvas'), viewport = page.locator('#splitPanel .previewViewport');
  // A pending resize briefly adds a loading notice. Compare both dimensions
  // in the same frame instead of freezing that temporary viewport height.
  const overflow = () => viewport.evaluate(element => {
    const canvas = element.querySelector('canvas');
    return canvas ? canvas.getBoundingClientRect().height - element.clientHeight : Infinity;
  });
  await expect.poll(overflow).toBeLessThan(0);
  const before = (await canvas.boundingBox()).height;
  await page.setViewportSize({ width: 1200, height: 650 });
  await expect.poll(() => canvas.evaluate(element => element.getBoundingClientRect().height)).toBeLessThan(before - 20);
  await expect(page.locator('#splitZoom')).toBeEnabled();
  await page.screenshot({ path: '.orca/pinned-top.png' });
  await page.setViewportSize({ width: 760, height: 850 });
  for (const position of ['left', 'right', 'top', 'bottom']) {
    await page.locator('#splitPosition').selectOption(position);
    await expect(page.locator('#splitZoom')).toBeEnabled();
    const main = await page.locator('#reader').boundingBox(), pinned = await page.locator('#splitPanel').boundingBox();
    if (['left', 'top'].includes(position)) expect(pinned.y + pinned.height).toBeLessThanOrEqual(main.y + 1);
    else expect(pinned.y).toBeGreaterThanOrEqual(main.y + main.height - 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(760);
  }
  await expect.poll(overflow).toBeLessThan(0);
  expect(errors).toEqual([]);
});

test('divider dragging resizes all four pinned placements without changing pages or zoom', async ({ page }) => {
  const { errors, external } = await open(page, undefined, false);
  await page.locator('#zoom').selectOption('page-actual');
  await page.locator('#page').fill('2'); await page.locator('#page').press('Enter');
  await page.locator('#pinPage').click(); await expect(page.locator('#splitZoom')).toBeEnabled();
  await page.locator('#splitZoom').selectOption('1.5'); await expect(page.locator('#splitPlus')).toBeEnabled();
  await page.locator('#page').fill('3'); await page.locator('#page').press('Enter');
  const divider = page.getByRole('separator', { name: 'Resize pinned pane' });
  for (const position of ['bottom', 'top', 'left', 'right']) {
    await page.locator('#splitPosition').selectOption(position);
    const vertical = ['left', 'right'].includes(position);
    await expect(divider).toHaveAttribute('aria-orientation', vertical ? 'vertical' : 'horizontal');
    const before = await page.locator('#splitPanel').boundingBox(), grip = await divider.boundingBox();
    const x = grip.x + grip.width / 2, y = grip.y + grip.height / 2;
    const delta = ['left', 'top'].includes(position) ? 70 : -70;
    await page.mouse.move(x, y); await page.mouse.down();
    await page.mouse.move(x + (vertical ? delta : 0), y + (vertical ? 0 : delta), { steps: 8 }); await page.mouse.up();
    await expect.poll(async () => {
      const box = await page.locator('#splitPanel').boundingBox(); return vertical ? box.width : box.height;
    }).toBeGreaterThan((vertical ? before.width : before.height) + 50);
    await expect(page.locator('#readingWorkspace')).not.toHaveAttribute('data-split-resizing');
    await expect(page.locator('#splitPage')).toHaveValue('2'); await expect(page.locator('#page')).toHaveValue('3');
    await expect(page.locator('#splitZoom')).toHaveValue('1.5'); await expect(page.locator('#zoom')).toHaveValue('page-actual');
    await expect(page.locator('#splitPlus')).toBeEnabled();
  }
  await page.screenshot({ path: '.orca/pinned-divider.png' });
  expect(page.workers()).toHaveLength(1); expect(await page.evaluate(() => window.testHost.edits)).toBe(0);
  expect(errors).toEqual([]); expect(external).toEqual([]);
});

test('divider keyboard resizing stays bounded and adapts to stacked side panes', async ({ page }) => {
  await page.setViewportSize({ width: 760, height: 850 });
  const { errors } = await open(page, undefined, false);
  await page.locator('#pinPage').click(); await expect(page.locator('#splitZoom')).toBeEnabled();
  await page.locator('#splitPosition').selectOption('left');
  const divider = page.getByRole('separator', { name: 'Resize pinned pane' });
  await expect(divider).toHaveAttribute('aria-orientation', 'horizontal');
  const before = await page.locator('#splitPanel').boundingBox();
  await divider.focus(); await page.keyboard.press('Shift+ArrowDown');
  await expect.poll(async () => (await page.locator('#splitPanel').boundingBox()).height).toBeGreaterThan(before.height + 35);
  await divider.press('End');
  expect((await page.locator('#reader').boundingBox()).height).toBeGreaterThanOrEqual(150);
  expect(Number(await divider.getAttribute('aria-valuenow'))).toBeLessThanOrEqual(Number(await divider.getAttribute('aria-valuemax')));
  await page.setViewportSize({ width: 360, height: 560 });
  await divider.press('Home');
  await expect(page.locator('#splitZoom')).toBeEnabled(); await page.locator('#splitZoom').selectOption('page-fit');
  await expect(page.locator('#splitZoom')).toBeEnabled();
  expect(await page.locator('#splitPanel .previewViewport').evaluate(element => {
    const canvas = element.querySelector('canvas').getBoundingClientRect(); return canvas.height <= element.clientHeight;
  })).toBe(true);
  const workspace = await page.locator('#readingWorkspace').boundingBox(), pinned = await page.locator('#splitPanel').boundingBox();
  expect(pinned.height).toBeGreaterThanOrEqual(130); expect(pinned.y + pinned.height).toBeLessThanOrEqual(workspace.y + workspace.height + 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await page.screenshot({ path: '.orca/pinned-divider-narrow.png' });
  expect(errors).toEqual([]);
});

test('numbered-object index finds captions/equations and its filter jumps with history', async ({ page }) => {
  const { errors } = await open(page);
  await page.locator('#objectsTab').click();
  await expect(page.locator('#objects .navEntry')).toHaveCount(3);
  await expect(page.locator('#objectsInfo')).toContainText('inferred');
  await page.locator('#objectKind').selectOption('equation');
  await expect(page.locator('#objects .navEntry')).toHaveCount(1);
  await expect(page.locator('#objects')).toContainText('y = a + b x');
  await page.locator('#objects .navEntry').click();
  await expect(page.locator('#page')).toHaveValue('2');
  await page.locator('#back').click(); await expect(page.locator('#page')).toHaveValue('1');
  await page.locator('#objectKind').selectOption('all');
  await page.locator('#objectFilter').fill('Main estimates');
  await expect(page.locator('#objects .navEntry')).toHaveCount(1);
  await page.locator('#objects .navEntry').click(); await expect(page.locator('#page')).toHaveValue('3');
  expect(errors).toEqual([]);
});

test('outline collapses, searches ancestors and tracks current sections', async ({ page }) => {
  await open(page);
  await expect(page.getByRole('button', { name: '2.1 Identification', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Collapse 2 Methods', exact: true }).focus();
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: 'Expand 2 Methods', exact: true })).toBeFocused();
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: 'Collapse 2 Methods', exact: true })).toBeFocused();
  await page.locator('#collapseOutline').click();
  await expect(page.getByRole('button', { name: '2.1 Identification', exact: true })).toBeHidden();
  await page.locator('#outlineFilter').fill('Identification');
  await expect(page.getByRole('button', { name: '2 Methods', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '2.1 Identification', exact: true }).click();
  await expect(page.locator('#page')).toHaveValue('2');
  await expect(page.locator('#currentSection')).toHaveText('2.1 Identification');
  await expect(page.getByRole('button', { name: '2.1 Identification', exact: true })).toHaveAttribute('aria-current', 'location');
  await page.locator('#outlineFilter').fill(''); await page.locator('#expandOutline').click();
  await expect(page.getByRole('button', { name: 'References', exact: true })).toBeVisible();
});

test('heading inference is opt-in and image-only pages report honest empty states', async ({ page }) => {
  const { errors } = await open(page, { outline: false });
  await expect(page.locator('#outline')).toContainText('no embedded bookmarks');
  await page.locator('#inferOutline').click();
  await expect(page.locator('#outlineInfo')).toContainText('Inferred headings');
  await page.getByRole('button', { name: '2 Methods', exact: true }).click();
  await expect(page.locator('#page')).toHaveValue('2');
  await page.evaluate(bytes => window.testHost.replace(bytes), [...makeAcademicPdf({ outline: false, text: false })]);
  await expect(page.locator('#outline')).toContainText('no embedded bookmarks');
  await page.locator('#inferOutline').click();
  await expect(page.locator('#outlineInfo')).toContainText('No headings detected');
  await page.locator('#objectsTab').click();
  await expect(page.locator('#objects')).toContainText('No numbered captions or equations detected');
  expect(errors).toEqual([]);
});

test('same-page scrolling updates the active section and shared boundary pages remain searchable', async ({ page }) => {
  const { errors } = await open(page, { sharedBoundary: true });
  await page.getByRole('button', { name: '2 Methods', exact: true }).click();
  await page.locator('#plus').click();
  await expect(page.locator('#currentSection')).toHaveText('2 Methods');
  await page.locator('.page[data-page-number="2"] .textLayer').waitFor();
  await page.locator('#viewerContainer').evaluate(async element => {
    // Let PDF.js finish the zoom's queued anchor restoration before scrolling.
    await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame);
    element.scrollTop += 330;
  });
  await expect(page.locator('#currentSection')).toHaveText('2.1 Identification');
  await page.getByRole('button', { name: '2 Methods', exact: true }).click();
  await showFind(page); await page.locator('#searchTools').click(); await page.locator('#searchScope').selectOption('section');
  await showFind(page); await page.locator('#query').fill('continuationmarker'); await page.locator('#query').press('Enter');
  await expect(page.locator('#searchResults .searchResult')).toHaveCount(1);
  await expect(page.locator('#searchSummary')).toHaveText('1 match · pages 2–3');
  await page.locator('#searchResults .searchResult').click();
  await expect(page.locator('#currentSection')).toHaveText('2.1 Identification');
  expect(errors).toEqual([]);
});

test('scoped searches stay scoped across replacements and hide stale rows during new searches', async ({ page }) => {
  const { errors } = await open(page);
  await showFind(page); await page.locator('#query').fill('evidence'); await page.locator('#query').press('Enter');
  await expect(page.locator('#searchResults .searchResult')).toHaveCount(10);
  await page.locator('#searchScope').selectOption('range');
  await page.locator('#rangeStart').fill('2'); await page.locator('#rangeStart').press('Tab');
  await page.locator('#rangeEnd').fill('2'); await page.locator('#rangeEnd').press('Tab');
  await expect(page.locator('#searchResults .searchResult')).toHaveCount(2);
  for (let revision = 2; revision <= 3; revision++) {
    await page.evaluate(bytes => window.testHost.replace(bytes), [...makeAcademicPdf({ label: 'Scope revision ' + revision })]);
    await expect(page.locator('#searchResults .searchResult')).toHaveCount(2);
    await expect(page.locator('#searchSummary')).toHaveText('2 matches · pages 2–2');
    await expect(page.locator('#searchResults .entryMeta').first()).toContainText('Page 2');
    await expect(page.locator('.page[data-page-number="1"] .highlight')).toHaveCount(0);
  }
  // Warm text cache, then observe every animation frame through PDF.js's debounce.
  const stale = await page.evaluate(async () => {
    const query = document.getElementById('query'); query.value = 'instrument'; query.dispatchEvent(new Event('input'));
    document.getElementById('searchForm').dispatchEvent(new Event('submit', { cancelable: true }));
    let stale = false; const until = performance.now() + 180;
    while (performance.now() < until) {
      await new Promise(requestAnimationFrame);
      stale ||= [...document.querySelectorAll('#searchResults mark')].some(mark => mark.textContent.toLowerCase() !== 'instrument');
    }
    return stale;
  });
  expect(stale).toBe(false);
  await expect(page.locator('#searchResults .searchResult')).toHaveCount(1);
  await expect(page.locator('#searchResults mark')).toHaveText('instrument');
  await page.locator('#rangeStart').fill('4'); await page.locator('#rangeStart').press('Tab');
  await expect(page.locator('#rangeStart')).toHaveValue('4');
  await page.locator('#rangeEnd').fill('4'); await page.locator('#rangeEnd').press('Tab');
  await showFind(page); await page.locator('#query').fill('evidence'); await page.locator('#query').press('Enter');
  await expect(page.locator('#searchSummary')).toHaveText('2 matches · pages 4–4');
  await expect(page.locator('#searchResults .entryMeta').first()).toContainText('Page 4');
  expect(errors).toEqual([]);
});

test('a delayed new preview survives resizing without reviving its previous destination', async ({ page }) => {
  const { errors } = await open(page);
  const outcome = await page.evaluate(async () => {
    const { createPreviews } = await import('/editor/previews.mjs');
    const peek = document.createElement('section'), split = document.createElement('section');
    peek.style.cssText = 'position:fixed;top:100px;left:100px;width:400px;height:500px;display:flex;flex-direction:column;z-index:99';
    document.body.append(peek, split);
    let resolve;
    const delayed = new Promise(done => { resolve = done; });
    const fakePage = { view: [0, 0, 400, 800], getViewport({ scale }) { return { width: 400 * scale, height: 800 * scale, convertToViewportPoint: (x, y) => [x * scale, (800 - y) * scale] }; },
      render({ canvasContext }) { canvasContext.fillRect(0, 0, 30, 30); return { promise: Promise.resolve(), cancel() {} }; }, getTextContent: async () => ({ items: [] }) };
    const previews = createPreviews({ peekRoot: peek, splitRoot: split });
    try {
      previews.setDocument({ numPages: 2, getPage: async () => fakePage, getDestination: name => name === 'first' ? Promise.resolve([0, { name: 'Fit' }]) : delayed });
      await previews.peek('first');
      const second = previews.peek('second'); peek.style.width = '330px';
      await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame);
      resolve([1, { name: 'Fit' }]);
      const success = await second;
      return { success, label: peek.querySelector('#peekPageLabel').textContent };
    } finally { previews.dispose(); peek.remove(); split.remove(); }
  });
  expect(outcome).toEqual({ success: true, label: 'Page 2 of 2' });
  expect(errors).toEqual([]);
});

test('contextual results select exact highlights and preserve next/previous, word/case and scope', async ({ page }) => {
  const { errors } = await open(page);
  await showFind(page); await page.locator('#query').fill('evidence'); await page.locator('#query').press('Enter');
  await expect(page.locator('#searchResults .searchResult')).toHaveCount(10);
  await expect(page.locator('#searchResults mark').first()).toHaveText('Evidence');
  await page.locator('[data-result="2:1"]').click();
  await expect(page.locator('#matches')).toHaveText('8 / 10');
  await expect(page.locator('.page[data-page-number="3"] .highlight.selected')).toContainText('Evidence');
  await page.locator('#findNext').click(); await expect(page.locator('#matches')).toHaveText('9 / 10');
  await page.locator('#findPrev').click(); await expect(page.locator('#matches')).toHaveText('8 / 10');
  await page.locator('#caseSensitive').check();
  await expect(page.locator('#searchResults .searchResult')).toHaveCount(6);
  await page.locator('#wholeWord').check();
  await expect(page.locator('#searchResults .searchResult')).toHaveCount(5);
  await page.locator('#caseSensitive').uncheck(); await page.locator('#wholeWord').uncheck();
  await page.locator('#searchScope').selectOption('range');
  await page.locator('#rangeStart').fill('2'); await page.locator('#rangeStart').press('Tab');
  await page.locator('#rangeEnd').fill('2'); await page.locator('#rangeEnd').press('Tab');
  await expect(page.locator('#searchResults .searchResult')).toHaveCount(2);
  await expect(page.locator('#searchSummary')).toHaveText('2 matches · pages 2–2');
  await expect(page.locator('#searchResults .entryMeta').first()).toContainText('Page 2');
  await page.locator('#searchScope').selectOption('all');
  await expect(page.locator('#searchResults .searchResult')).toHaveCount(10);
  await page.locator('#outlineTab').click(); await page.getByRole('button', { name: '2 Methods', exact: true }).click();
  await page.locator('#searchTab').click(); await page.locator('#searchScope').selectOption('section');
  await expect(page.locator('#searchResults .searchResult')).toHaveCount(2);
  expect(errors).toEqual([]);
});

test('replacement cancels analysis/previews and releases all companion canvases', async ({ page }) => {
  const { errors, external } = await open(page);
  await link(page, 0); await expect(page.locator('#peekPin')).toBeEnabled(); await page.locator('#peekPin').click();
  await expect(page.locator('#splitPage')).toHaveValue('4');
  await link(page, 1); await expect(page.locator('#peekPageLabel')).toContainText('Page 1');
  await page.locator('#objectsTab').click();
  await page.evaluate(bytes => window.testHost.replace(bytes), [...makePdf({ pages: 1, label: 'Replacement paper', outline: false })]);
  await expect(page.locator('#status')).toHaveText('Read only · 1 pages');
  await expect(page.locator('#peekPanel')).toBeHidden(); await expect(page.locator('#splitPanel')).toBeHidden();
  await expect(page.locator('#peekPanel canvas, #splitPanel canvas')).toHaveCount(0);
  await expect(page.locator('#objects')).toContainText('No numbered captions');
  await expect.poll(() => page.workers().length).toBe(1);
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await expect.poll(() => page.workers().length).toBe(0);
  expect(await page.evaluate(() => window.testHost.edits)).toBe(0);
  expect(errors).toEqual([]); expect(external).toEqual([]);
});

test('narrow split view stacks within the reader without horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 760, height: 850 });
  const { errors } = await open(page);
  await page.locator('#pinPage').click();
  await expect(page.locator('#splitPanel canvas')).toBeVisible();
  const reader = await page.locator('#reader').boundingBox(), split = await page.locator('#splitPanel').boundingBox();
  expect(split.y).toBeGreaterThanOrEqual(reader.y + reader.height - 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(760);
  expect(errors).toEqual([]);
});

test('minimal reader opens with a single toolbar and reveals find/sidebar on demand', async ({ page }) => {
  const { errors } = await open(page, undefined, false);
  await expect(page.locator('#sidebar')).toBeHidden();
  await expect(page.locator('#searchForm')).toBeHidden();
  await expect(page.locator('#zoom')).toHaveValue('page-fit');
  await expect(page.locator('#readerNotice')).toHaveClass('isQuiet');
  expect((await page.locator('.readerToolbar').boundingBox()).height).toBe(44);
  await page.screenshot({ path: '.orca/minimal-reader.png' });
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect.poll(() => page.locator('.page canvas').first().evaluate(canvas => {
    const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    return pixels.some((value, index) => index % 4 !== 3 && value < 150);
  })).toBe(true);
  await page.screenshot({ path: '.orca/minimal-reader-dark.png' });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.locator('#findToggle').click();
  await expect(page.locator('#query')).toBeFocused();
  await page.locator('#query').fill('evidence');
  await expect(page.locator('#matches')).toContainText('/ 10');
  await expect(page.locator('#sidebar')).toBeHidden();
  await page.locator('#query').press('Escape');
  await expect(page.locator('#searchForm')).toBeHidden();
  await expect(page.locator('#viewerContainer')).toBeFocused();
  await page.keyboard.press('Control+f');
  await expect(page.locator('#searchForm')).toBeVisible();
  await page.locator('#findNext').focus(); await page.keyboard.press('Escape');
  await expect(page.locator('#searchForm')).toBeHidden();
  await page.keyboard.press('Control+f');
  await showFind(page); await page.locator('#searchTools').click();
  await expect(page.locator('#sidebar')).toBeVisible();
  await expect(page.locator('#searchPanel')).toBeVisible();
  await page.locator('#sidebarClose').click();
  await expect(page.locator('#sidebar')).toBeHidden();
  await expect(page.locator('#sidebarToggle')).toBeFocused();
  await page.locator('#sidebarToggle').click();
  await page.locator('#objectsTab').click();
  await expect(page.locator('#objects .navEntry')).toHaveCount(3);
  expect(errors).toEqual([]);
});
