import { test, expect } from '@playwright/test';
import { makeAcademicPdf } from '../fixtures/academic.mjs';

import { item, selection, copied, firstLayer, open } from './reading-host.mjs';

test('right-click selects a word, copies it and searches the same term locally', async ({ page }) => {
  const errors = await open(page);
  const line = page.locator(firstLayer + ' span').filter({ hasText: 'Evidence supports' });
  const box = await line.boundingBox();
  const click = () => page.mouse.click(box.x + 9, box.y + box.height / 2, { button: 'right' });
  await click();
  await expect(item(page, 'Copy')).toBeFocused();
  expect(await selection(page)).toBe('Evidence');
  await page.getByRole('menu').screenshot({ path: '.orca/selection-menu.png' });
  await item(page, 'Copy').click();
  expect(await copied(page)).toBe('Evidence');
  expect(await selection(page)).toBe('Evidence');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await click();
  await item(page, 'Find in PDF').click();
  await expect(page.locator('#query')).toBeFocused();
  await expect(page.locator('#query')).toHaveValue('Evidence');
  await expect(page.locator('.highlight.selected').first()).toHaveText(/Evidence/i);
  expect(await page.evaluate(() => testHost.urls)).toEqual([]);
  expect(errors).toEqual([]);
});

test('dragged passage survives menu focus and copies with page or chat context', async ({ page }) => {
  const errors = await open(page);
  const line = page.locator(firstLayer + ' span').filter({ hasText: 'Evidence supports' });
  const box = await line.boundingBox(), y = box.y + box.height / 2;
  await page.mouse.move(box.x + 1, y); await page.mouse.down();
  await page.mouse.move(box.x + box.width - 1, y, { steps: 8 }); await page.mouse.up();
  const text = await selection(page);
  expect(text).toContain('supports the claim; evidence repeats');
  await line.click({ button: 'right' });
  expect(await selection(page)).toBe(text);
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowRight');
  await expect(item(page, 'Copy with page number')).toBeFocused(); await page.keyboard.press('Enter');
  expect(await copied(page)).toBe('“' + text.trim() + '” (p. 1)');
  await page.keyboard.press('Shift+F10');
  await item(page, 'Chat prompts').click(); await item(page, 'Copy prompt for chat').click();
  expect(await copied(page)).toContain('PDF (p. 1)\n> ' + text.trim());
  await expect(page.locator('.menuNotice')).toContainText('Paste it into chat');
  expect(await page.evaluate(() => testHost.urls)).toEqual([]);
  expect(errors).toEqual([]);
});

test('only explicit search actions open fixed Google URLs with encoded selection', async ({ page }) => {
  const term = 'A&B + C? #data = 100%';
  const errors = await open(page, { label: term });
  const line = page.locator(firstLayer + ' span').filter({ hasText: term });
  await line.evaluate(span => {
    const range = new Range(); range.selectNodeContents(span);
    getSelection().removeAllRanges(); getSelection().addRange(range);
  });
  await line.click({ button: 'right' });
  expect(await page.evaluate(() => testHost.urls)).toEqual([]);
  await item(page, 'Web search').click(); await item(page, 'Search Google').click();
  await line.click({ button: 'right' });
  await item(page, 'Web search').click(); await item(page, 'Search Google Scholar').click();
  const query = new URLSearchParams({ q: term });
  expect(await page.evaluate(() => testHost.urls)).toEqual([
    'https://www.google.com/search?' + query, 'https://scholar.google.com/scholar?' + query,
  ]);
  expect(await copied(page)).toBeNull();
  expect(errors).toEqual([]);
});

test('preview and pinned quotations use the source page, Escape dismisses just the menu', async ({ page }) => {
  const errors = await open(page, { rotation: 90 });
  await page.locator('.annotationLayer a').first().evaluate(node => node.click());
  for (const pane of ['#peekPanel', '#splitPanel']) {
    const title = page.locator(pane + ' .textLayer span').filter({ hasText: 'References' });
    await title.click({ button: 'right' });
    await expect(item(page, 'Pin region…')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.locator(pane + ' .previewViewport')).toBeFocused();
    await page.keyboard.press('Shift+F10');
    await item(page, 'Copy as').click(); await item(page, 'Copy with page number').click();
    expect(await copied(page)).toBe('“References” (p. 4)');
    await expect(page.locator('#page')).toHaveValue('1');
    if (pane === '#peekPanel') await page.locator('#peekPin').click();
  }
  expect(errors).toEqual([]);
});

test('page selection, keyboard navigation, viewport bounds and replacement work without shell access', async ({ page }) => {
  const errors = await open(page);
  await page.evaluate(() => { delete window.orca.shell; });
  const layer = page.locator(firstLayer);
  const box = await layer.boundingBox();
  await page.mouse.click(box.x + box.width - 8, box.y + box.height - 8, { button: 'right' });
  await expect(item(page, 'Copy')).toHaveCount(0);
  await item(page, 'Select page text').click();
  const text = await selection(page);
  expect(text).toContain('1 Introduction'); expect(text).toContain('local note'); expect(text).not.toContain('2 Methods');
  await page.keyboard.press('Shift+F10');
  await expect(item(page, 'Web search')).toHaveCount(0);
  await page.keyboard.press('ArrowUp'); await expect(item(page, 'Page actions')).toBeFocused();
  await page.keyboard.press('Home'); await expect(item(page, 'Copy')).toBeFocused();
  await page.keyboard.press('End'); await expect(item(page, 'Page actions')).toBeFocused();
  const menu = page.getByRole('menu');
  const bounds = await menu.boundingBox();
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(page.viewportSize().height);
  await page.evaluate(bytes => testHost.replace(bytes), [...makeAcademicPdf({ label: 'Updated' })]);
  await expect(menu).toHaveCount(0);
  await expect(layer).toContainText('Updated');
  await page.locator('#page').click({ button: 'right' });
  await expect(menu).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('copy command fallback supplies plain text and reports a denied clipboard', async ({ page }) => {
  const errors = await open(page);
  await page.evaluate(() => {
    navigator.clipboard.writeText = async () => { throw Error('Denied'); };
    document.execCommand = command => {
      if (command !== 'copy') return false;
      const clipboardData = new DataTransfer();
      getSelection().anchorNode.dispatchEvent(new ClipboardEvent('copy', { clipboardData, bubbles: true, cancelable: true }));
      testHost.copied = clipboardData.getData('text/plain');
      return true;
    };
  });
  const title = page.locator(firstLayer + ' span').filter({ hasText: 'Introduction' });
  await title.click({ button: 'right' });
  await item(page, 'Copy as').click(); await item(page, 'Copy with page number').click();
  expect(await copied(page)).toBe('“Introduction” (p. 1)');
  await page.evaluate(() => { document.execCommand = () => false; });
  await title.click({ button: 'right' });
  await item(page, 'Copy').click();
  await expect(page.locator('.menuNotice')).toContainText('Copy failed');
  expect(await selection(page)).toBe('Introduction');
  expect(errors).toEqual([]);
});

test('a partial search highlight and a link annotation both select the underlying word', async ({ page }) => {
  const errors = await open(page);
  const link = page.locator('.annotationLayer a').first();
  await link.click({ button: 'right', position: { x: 9, y: 10 } });
  expect(await selection(page)).toBe('Jump');
  await expect(page.locator('#peekPanel')).toBeHidden();
  await page.keyboard.press('Escape');
  await page.locator('#findToggle').click();
  await page.locator('#query').fill('vide');
  await page.locator('.highlight.selected').first().click({ button: 'right' });
  expect(await selection(page)).toBe('Evidence');
  await item(page, 'Copy').click();
  expect(await copied(page)).toBe('Evidence');
  expect(errors).toEqual([]);
});

test('cross-page quotation uses ordered endpoints and ignores a stale selection elsewhere', async ({ page }) => {
  const errors = await open(page);
  await page.locator('#viewerContainer').evaluate(el => { el.scrollTop = el.clientHeight / 2; });
  const second = page.locator('.page[data-page-number="2"] .textLayer span').filter({ hasText: '2 Methods' });
  await second.evaluate(span => {
    const note = [...document.querySelectorAll('.page[data-page-number="1"] .textLayer span')].find(s => s.textContent.startsWith('Footnote 1.'));
    getSelection().setBaseAndExtent(span.firstChild, span.textContent.length, note.firstChild, 0);
  });
  await second.click({ button: 'right' });
  await item(page, 'Copy as').click(); await item(page, 'Copy with page number').click();
  const text = await copied(page);
  expect(text).toContain('Footnote 1.'); expect(text).toContain('2 Methods” (pp. 1–2)');
  const nextLine = page.locator('.page[data-page-number="2"] .textLayer span').filter({ hasText: 'Our method' });
  await nextLine.click({ button: 'right', position: { x: 8, y: 6 } });
  expect(await selection(page)).toBe('Our');
  await page.locator('#viewerContainer').evaluate(el => { el.scrollTop += 30; });
  await expect(page.getByRole('menu')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('external search cancellation and rejection do not open another URL or copy', async ({ page }) => {
  const errors = await open(page);
  await page.evaluate(() => {
    orca.shell.openExternal = async url => {
      testHost.urls.push(url);
      if (testHost.urls.length === 1) return { opened: false, reason: 'cancelled' };
      throw new Error('Unavailable');
    };
  });
  const title = page.locator(firstLayer + ' span').filter({ hasText: 'Introduction' });
  await title.click({ button: 'right' });
  await item(page, 'Web search').click(); await item(page, 'Search Google').click();
  await expect(page.locator('.menuNotice')).toBeEmpty();
  await title.click({ button: 'right' });
  await item(page, 'Web search').click(); await item(page, 'Search Google Scholar').click();
  await expect(page.locator('.menuNotice')).toContainText('could not open');
  expect(await page.evaluate(() => testHost.urls)).toHaveLength(2);
  expect(await copied(page)).toBeNull();
  expect(errors).toEqual([]);
});

test('a short dark viewport keeps the menu inside the reader and the selected word visible', async ({ page }) => {
  await page.setViewportSize({ width: 380, height: 380 });
  await page.emulateMedia({ colorScheme: 'dark' });
  const errors = await open(page);
  await page.locator('#zoom').selectOption('page-width');
  const footnote = page.locator(firstLayer + ' span').filter({ hasText: 'local note' });
  await footnote.click({ button: 'right', position: { x: 12, y: 4 } });
  expect(await selection(page)).toBe('Footnote');
  const menu = await page.getByRole('menu').boundingBox();
  const word = await page.evaluate(() => getSelection().getRangeAt(0).getBoundingClientRect().toJSON());
  expect(menu.y).toBeGreaterThanOrEqual(44);
  expect(menu.y + menu.height).toBeLessThanOrEqual(380);
  expect(menu.x + menu.width).toBeLessThanOrEqual(380);
  expect(menu.x >= word.right || menu.y >= word.bottom || menu.y + menu.height <= word.top).toBe(true);
  await page.screenshot({ path: '.orca/reader-menu-dark.png' });
  expect(errors).toEqual([]);
});
