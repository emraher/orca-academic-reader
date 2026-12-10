import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { makeAcademicPdf } from '../fixtures/academic.mjs';

async function showFind(page) {
  if (await page.locator('#searchForm').isHidden()) await page.locator('#findToggle').click();
}

async function openReader(page, expose = false) {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  if (expose) {
    // Test-only access to the real PDF.js objects makes slow worker responses
    // deterministic. The production module and distribution remain unchanged.
    const source = await readFile(new URL('../../editor/reader.mjs', import.meta.url), 'utf8');
    await page.route('**/editor/reader.mjs', route => route.fulfill({
      contentType: 'text/javascript',
      body: source + '\nwindow.readerRaceTest = { get doc() { return current; }, finder, navigation };\n',
    }));
  }
  await page.addInitScript(data => {
    window.orca = { document: {
      onDidChange(listener) {
        let subscribed = true;
        queueMicrotask(() => {
          if (subscribed) listener({ version: 1, content: { kind: 'bytes', bytes: new Uint8Array(data).buffer } });
        });
        return { dispose() { subscribed = false; } };
      },
      applyEdit() { throw new Error('The reader must not write the PDF.'); },
    } };
  }, [...makeAcademicPdf()]);
  await page.goto('/editor/index.html');
  await expect(page.locator('#status')).toHaveText('Read only · 4 pages');
  await page.locator('#sidebarToggle').click();
  return errors;
}

test('pending section scope survives repeat navigation and tab changes without old rows', async ({ page }) => {
  const errors = await openReader(page, true);
  await showFind(page); await page.locator('#query').fill('claim'); await page.locator('#query').press('Enter');
  await expect(page.locator('#searchResults .searchResult')).toHaveCount(2);
  await page.evaluate(async () => {
    await Promise.all(window.readerRaceTest.finder._extractTextPromises);
    const boundary = await window.readerRaceTest.doc.getPage(3);
    const original = boundary.getTextContent;
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    window.scopeGate = { entered: false, release, restore() { boundary.getTextContent = original; } };
    boundary.getTextContent = async function (...args) {
      window.scopeGate.entered = true;
      await gate;
      return original.apply(this, args);
    };
  });
  try {
    await page.locator('#outlineTab').click();
    await page.getByRole('button', { name: '2 Methods', exact: true }).click();
    await page.locator('#searchTab').click();
    await page.locator('#searchScope').selectOption('section');
    await expect.poll(() => page.evaluate(() => window.scopeGate.entered)).toBe(true);
    await expect(page.locator('#searchResults .searchResult')).toHaveCount(0);
    // A disabled repeat button is also a valid way to keep the pending scope
    // authoritative. Native click() respects that state without a timed wait.
    await page.locator('#findNext').evaluate(button => button.click());
    await page.locator('#findPrev').evaluate(button => button.click());
    await page.locator('#outlineTab').click(); await page.locator('#searchTools').click();
    await page.evaluate(async () => { await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame); });
    await expect(page.locator('#searchResults .searchResult')).toHaveCount(0);
    await page.evaluate(() => window.scopeGate.release());
    await expect(page.locator('#searchSummary')).toHaveText('0 matches · pages 2–2');
    await expect(page.locator('#matches')).toHaveText('0 matches');
    await expect(page.locator('#searchScope')).toHaveValue('section');
  } finally {
    await page.evaluate(() => { window.scopeGate?.release(); window.scopeGate?.restore(); });
  }
  expect(errors).toEqual([]);
});

test('resizing during first paint and repeated repaint retains destination and stable scroll anchors', async ({ page }) => {
  const errors = await openReader(page);
  const outcome = await page.evaluate(async () => {
    const { createPreviews } = await import('/editor/previews.mjs');
    const peek = document.createElement('section'), split = document.createElement('section');
    const paneStyle = 'position:fixed;top:100px;width:400px;height:500px;display:flex;flex-direction:column;z-index:99';
    peek.style.cssText = paneStyle + ';left:30px';
    split.style.cssText = paneStyle + ';left:470px';
    document.body.append(peek, split);
    const frames = async () => { await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame); };
    const fakePage = {
      view: [0, 0, 400, 800],
      getViewport({ scale }) { return {
        width: 400 * scale, height: 800 * scale,
        convertToViewportPoint: (x, y) => [x * scale, (800 - y) * scale],
      }; },
      render({ canvasContext }) {
        canvasContext.fillRect(0, 0, 30, 30);
        return { promise: Promise.resolve(), cancel() {} };
      },
      getTextContent: async () => ({ items: [] }),
    };
    let releasePage, entered;
    let gate = new Promise(resolve => { releasePage = resolve; });
    let pageEntered = new Promise(resolve => { entered = resolve; });
    let blocked = true;
    const previews = createPreviews({ peekRoot: peek, splitRoot: split });
    try {
      previews.setDocument({ numPages: 1,
        getDestination: async () => [0, { name: 'XYZ' }, 0, 130, null],
        getPage: async () => { if (blocked) { entered(); return gate; } return fakePage; },
      });
      const opening = previews.peek('footnote');
      await pageEntered;
      // The target has resolved, but no canvas has committed its scroll anchor.
      peek.style.width = '360px'; await frames();
      peek.style.width = '330px'; await frames();
      blocked = false; releasePage(fakePage);
      await opening; await frames();
      const initialScroll = peek.querySelector('.previewViewport').scrollTop;
      const label = peek.querySelector('#peekPageLabel').textContent;

      await previews.pinCurrent(1);
      const viewport = split.querySelector('.previewViewport');
      // Keep the anchor away from the bottom clamp when the pane gets narrower.
      viewport.scrollTop = 120; await frames();
      const before = viewport.scrollTop / (viewport.querySelector('canvas').getBoundingClientRect().height / 800);
      gate = new Promise(resolve => { releasePage = resolve; });
      pageEntered = new Promise(resolve => { entered = resolve; });
      blocked = true;
      split.style.width = '350px'; await pageEntered;
      await frames(); split.style.width = '310px'; await frames();
      blocked = false; releasePage(fakePage); await frames();
      const after = viewport.scrollTop / (viewport.querySelector('canvas').getBoundingClientRect().height / 800);
      return { initialScroll, label, before, after };
    } finally { previews.dispose(); peek.remove(); split.remove(); }
  });
  expect(outcome.label).toBe('Page 1 of 1');
  expect(outcome.initialScroll).toBeGreaterThan(100);
  expect(outcome.before).toBeGreaterThan(100);
  expect(Math.abs(outcome.after - outcome.before)).toBeLessThan(3);
  expect(errors).toEqual([]);
});

test('pinned page controls keep keyboard focus through repaint and Escape restores the opener', async ({ page }) => {
  const errors = await openReader(page);
  await page.locator('#pinPage').click();
  await expect(page.locator('#splitNext')).toBeEnabled();
  await page.locator('#splitNext').focus(); await page.keyboard.press('Space');
  await expect(page.locator('#splitPage')).toHaveValue('2');
  await expect(page.locator('#splitNext')).toBeFocused();
  await page.keyboard.press('Space');
  await expect(page.locator('#splitPage')).toHaveValue('3');
  await expect(page.locator('#splitNext')).toBeFocused();
  await page.locator('#splitPage').fill('2'); await page.locator('#splitPage').press('Enter');
  await expect(page.locator('#splitPrev')).toBeEnabled();
  await expect(page.locator('#splitPage')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#splitPanel')).toBeHidden();
  await expect(page.locator('#pinPage')).toBeFocused();
  expect(errors).toEqual([]);
});

test('a phrase spanning PDF lines has readable excerpt spacing and exact selected highlights', async ({ page }) => {
  const errors = await openReader(page);
  await showFind(page); await page.locator('#query').fill('repeats. Testing'); await page.locator('#query').press('Enter');
  await expect(page.locator('#searchResults .searchResult')).toHaveCount(1);
  await expect(page.locator('#searchResults mark')).toHaveText('repeats. Testing');
  await page.locator('#searchResults .searchResult').click();
  await expect(page.locator('#matches')).toHaveText('1 / 1');
  await expect.poll(async () => (await page.locator('.page[data-page-number="1"] .highlight.selected').allTextContents()).join(' ')).toContain('repeats. Testing');
  expect(errors).toEqual([]);
});
