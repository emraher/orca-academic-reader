import { chromium, test, expect } from '@playwright/test';
import { makeAcademicPdf } from '../fixtures/academic.mjs';
import { copied, item, firstLayer, open } from './reading-host.mjs';

const right = { button: 'right' };
const tools = page => page.getByRole('toolbar', { name: 'Selection tools' });
const title = page => page.locator(firstLayer + ' span').filter({ hasText: 'Introduction' }).first();
async function go(page, number) {
  await page.locator('#page').fill(String(number));
  await page.locator('#page').press('Enter');
  await expect(page.locator('#viewer .page').nth(number - 1).locator('.textLayer span').first()).toBeVisible();
}
async function notes(page) {
  if (await page.locator('#sidebar').isHidden()) await page.locator('#sidebarToggle').click();
  await page.locator('#notesTab').click();
}
async function addNote(page) {
  const line = page.locator(firstLayer + ' span').filter({ hasText: 'Evidence supports' });
  await line.evaluate(el => {
    const range = new Range(); range.selectNodeContents(el);
    getSelection().removeAllRanges(); getSelection().addRange(range);
  });
  await line.click(right);
  await item(page, 'Comment').click();
  await page.getByLabel('Comment', { exact: true }).fill('Check the estimate.');
  await page.locator('.noteActions').getByText('Done').click();
}

test('opted-in page, zoom, comment and highlight survive a full browser restart', async ({ baseURL }, testInfo) => {
  const profile = testInfo.outputPath('reader-profile');
  const start = () => chromium.launchPersistentContext(profile, {
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH, baseURL,
    viewport: { width: 1100, height: 800 },
  });
  const seed = await start();
  let offset;
  try {
    const page = seed.pages()[0];
    const errors = await open(page);
    await addNote(page);
    await page.locator('#persistNotes').check();
    await page.locator('#sidebarClose').click();
    await page.locator('#readingOptions').click();
    await page.locator('#remember').check();
    await page.keyboard.press('Escape');
    await page.locator('#zoom').selectOption('page-width');
    await go(page, 3);
    // Closing a persistent context can kill the renderer without pagehide.
    // Let Chrome deliver the actual scroll, then immediately exit the process.
    offset = await page.locator('#viewerContainer').evaluate(el => new Promise(resolve => {
      el.addEventListener('scrollend', () => resolve(el.scrollTop), { once: true });
      el.scrollTop += 133;
    }));
    expect(errors).toEqual([]);
  } finally { await seed.close(); }
  const reopened = await start();
  try {
    const page = reopened.pages()[0];
    const errors = await open(page, {}, 3);
    await expect(page.locator('#page')).toHaveValue('3');
    await expect(page.locator('#zoom')).toHaveValue('page-width');
    await expect.poll(async () => Math.abs(await page.locator('#viewerContainer').evaluate(p => p.scrollTop) - offset)).toBeLessThan(3);
    await notes(page);
    await expect(page.locator('.noteCard')).toHaveCount(0);
    await page.locator('#loadNotes').click();
    await expect(page.locator('.noteCard')).toContainText('Check the estimate.');
    await page.locator('.noteJump').click();
    await expect(page.locator('#page')).toHaveValue('1');
    await expect(page.locator('.noteMarks i')).toBeVisible();
    expect(errors).toEqual([]);
  } finally { await reopened.close(); }
});

test('only identical PDFs resume page, zoom and scroll after opt-in, and turning it off clears history', async ({ page, context }) => {
  const errors = await open(page);
  await page.locator('#readingOptions').click(); await page.locator('#remember').check();
  await page.keyboard.press('Escape');
  await page.locator('#zoom').selectOption('page-width');
  await go(page, 3);
  const viewport = page.locator('#viewerContainer');
  const offset = await viewport.evaluate(el => { el.scrollTop += 181; return el.scrollTop; });
  await page.reload();
  await expect(page.locator('#page')).toHaveValue('3');
  await expect(page.locator('#zoom')).toHaveValue('page-width');
  await expect.poll(async () => Math.abs(await viewport.evaluate(el => el.scrollTop) - offset)).toBeLessThan(3);
  const other = await context.newPage();
  await open(other, { label: 'different paper' });
  await expect(other.locator('#page')).toHaveValue('1');
  await expect(other.locator('#zoom')).toHaveValue('page-fit');
  await other.locator('#readingOptions').click();
  await other.locator('#remember').uncheck();
  await expect(page.locator('#remember')).not.toBeChecked();
  await other.close();
  await page.reload();
  await expect(page.locator('#page')).toHaveValue('1');
  expect(await page.evaluate(() => localStorage.getItem('reader.positions.v1'))).toBeNull();
  expect(errors).toEqual([]);
});

test('closing before the next scroll frame captures the last movement without stale tab writes', async ({ page, context }) => {
  const errors = await open(page);
  await page.locator('#readingOptions').click();
  await page.locator('#remember').check();
  await page.keyboard.press('Escape');
  await page.locator('#zoom').selectOption('page-width');
  await go(page, 2);
  const history = () => page.evaluate(() => JSON.parse(localStorage.getItem('reader.positions.v1'))[0]);
  await expect.poll(async () => (await history()).page).toBe(2);
  const before = await history();
  const offset = await page.locator('#viewerContainer').evaluate(pane => {
    pane.scrollTop += 149;
    const top = pane.scrollTop;
    // Simulate a host discarding the frame synchronously, before a scroll event.
    window.dispatchEvent(new PageTransitionEvent('pagehide'));
    return top;
  });
  expect((await history()).top).toBeLessThan(before.top);
  await page.reload();
  await expect(page.locator('#page')).toHaveValue('2');
  await expect.poll(async () => Math.abs(await page.locator('#viewerContainer').evaluate(p => p.scrollTop) - offset)).toBeLessThan(3);
  const other = await context.newPage();
  const otherErrors = await open(other, {}, 2);
  await go(other, 4);
  await expect.poll(async () => (await history()).page).toBe(4);
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
  expect((await history()).page).toBe(4);
  expect([...errors, ...otherErrors]).toEqual([]);
});

test('new and deleted local notes update an idle tab without exposing text or overwriting edits', async ({ page, context }) => {
  const errors = await open(page);
  const other = await context.newPage();
  const otherErrors = await open(other);
  await notes(other);
  await addNote(page);
  await page.locator('#persistNotes').check();
  await expect(other.locator('#loadNotes')).toBeVisible();
  await expect(other.locator('.noteCard, .noteMarks')).toHaveCount(0);
  await expect(other.locator('#persistNotes')).toBeDisabled();
  await page.locator('.noteActions').getByText('Remove').click();
  await expect(other.locator('#loadNotes')).toBeHidden();
  await expect(other.locator('#persistNotes')).toBeEnabled();
  await addNote(page);
  await other.locator('#loadNotes').click();
  await expect(other.locator('.noteMarks i')).toBeVisible();
  await page.locator('.noteActions').getByText('Edit').click();
  await page.locator('.noteCard textarea').fill('Change from the first tab');
  await expect(other.locator('#noteStorage')).toContainText('changed in another tab');
  await expect(other.locator('#persistNotes')).toBeDisabled();
  await expect(other.locator('.noteCard')).toContainText('Check the estimate.');
  expect([...errors, ...otherErrors]).toEqual([]);
});

test('lean toolbar, menu visibility, order, paper color and last-used highlight survive a reload', async ({ page }) => {
  const errors = await open(page);
  await title(page).click(right);
  await expect(item(page, 'Referee comment…')).toHaveCount(0);
  await item(page, 'Highlight…').click(); await item(page, 'Methodology').click();
  await page.locator('#readingOptions').click(); await page.locator('[data-paper=sepia]').click();
  await page.locator('#smartPreviews').uncheck();
  await page.locator('#actionOptions summary').click();
  await page.getByLabel('Web search', { exact: true }).uncheck();
  await page.getByRole('button', { name: 'Move Highlight up' }).click();
  await page.reload();
  await expect(page.locator('#readingWorkspace')).toHaveAttribute('data-paper-style', 'sepia');
  await expect(page.locator('#smartPreviews')).not.toBeChecked();
  await title(page).click(right);
  await expect(page.getByRole('menuitem').nth(1)).toHaveAccessibleName('Highlight…');
  await expect(item(page, 'Web search')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await title(page).dblclick();
  await expect(tools(page).getByRole('button')).toHaveCount(4);
  await expect(tools(page).getByText('Ask')).toHaveCount(0);
  await tools(page).getByTitle('Highlight as Methodology').click();
  await expect(page.locator('#viewer .noteMarks i')).toHaveCount(1);
  await expect(page.locator('#sidebar')).toBeHidden();
  await notes(page);
  await expect(page.locator('.noteJump')).toContainText('Methodology');
  expect(errors).toEqual([]);
});

test('moving a passage to another page needs confirmation and recalculates the highlight geometry', async ({ page }) => {
  const errors = await open(page);
  await addNote(page);
  await page.evaluate(bytes => testHost.replace(bytes), [...makeAcademicPdf({ revision: true, label: 'New version' })]);
  await expect(page.locator(firstLayer)).toContainText('New version');
  await expect(page.locator('.noteCard')).toHaveCount(0);
  await page.locator('#reviewPrevious').click();
  await expect(page.locator('#revisionList')).toContainText('Found on p. 3');
  await page.screenshot({ path: '.orca/review-notes.png' });
  await page.locator('#applyRevision').click();
  await expect(page.locator('.noteCard')).toContainText('Check the estimate.');
  await page.locator('.noteJump').click();
  await expect(page.locator('#page')).toHaveValue('3');
  const sheet = page.locator('#viewer .page').nth(2);
  await expect(sheet.locator('.noteMarks i').first()).toBeVisible();
  const span = await sheet.locator('.textLayer span').filter({ hasText: 'Evidence supports' }).boundingBox();
  const mark = await sheet.locator('.noteMarks i').first().boundingBox();
  expect(Math.abs(span.y - mark.y)).toBeLessThan(3);
  expect(Math.abs(span.x - mark.x)).toBeLessThan(3);
  await page.locator('#reviewPrevious').click();
  await expect(page.locator('#revisionList')).toContainText('Already present');
  await expect(page.locator('#applyRevision')).toBeDisabled();
  expect(errors).toEqual([]);
});

test('matching titles offer an explicit review across remounts, without loading the previous notes automatically', async ({ page, context }) => {
  const options = { title: 'The test of a revised article' };
  const errors = await open(page, options);
  await addNote(page);
  await page.locator('#persistNotes').check();
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).some(k => k.startsWith('reader.revisions.')))).toBe(true);
  await page.close();
  const next = await context.newPage();
  await open(next, { ...options, revision: true });
  await notes(next);
  await expect(next.locator('#reviewPrevious')).toBeVisible();
  await expect(next.locator('#notesPanel')).not.toContainText('Check the estimate.');
  await next.locator('#reviewPrevious').click();
  await expect(next.locator('#revisionList')).toContainText('Found on p. 3');
  await next.locator('#cancelRevision').click();
  await expect(next.locator('.noteCard')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('double-click zoom returns to the previous page view and leaves words selectable', async ({ page }) => {
  const errors = await open(page);
  await go(page, 2);
  const sheet = page.locator('#viewer .page').nth(1);
  const before = await sheet.boundingBox();
  const figure = async () => {
    const box = await sheet.boundingBox();
    await page.mouse.dblclick(box.x + box.width * .27, box.y + box.height * .47);
  };
  await figure();
  await expect(page.locator('#zoom')).toHaveValue('custom');
  expect((await sheet.boundingBox()).width).toBeGreaterThan(before.width * 1.9);
  await figure();
  await expect(page.locator('#zoom')).toHaveValue('page-fit');
  await expect(page.locator('#page')).toHaveValue('2');
  await sheet.locator('.textLayer span').first().dblclick();
  await expect(tools(page)).toBeVisible();
  await expect(page.locator('#zoom')).toHaveValue('page-fit');
  expect(errors).toEqual([]);
});

test('Quarto citation requires a supplied key, previews the locator, and forgets the key on PDF change', async ({ page }) => {
  const errors = await open(page);
  async function citation() {
    await title(page).click(right);
    await item(page, 'Copy as').click();
    await item(page, 'Quarto citation…').click();
  }
  await citation();
  await expect(page.locator('#copyCitation')).toBeDisabled();
  await page.locator('#citationInput').fill('@article{paper2025, title={A paper}}');
  await expect(page.locator('#citationPreview')).toHaveText('[@paper2025, p. 1]');
  await page.locator('#copyCitation').click();
  expect(await copied(page)).toBe('[@paper2025, p. 1]');
  await citation();
  await expect(page.locator('#citationInput')).toHaveValue('paper2025');
  await page.evaluate(bytes => testHost.replace(bytes), [...makeAcademicPdf({ label: 'Changed paper' })]);
  await expect(page.locator(firstLayer)).toContainText('Changed paper');
  await citation();
  await expect(page.locator('#citationInput')).toHaveValue('');
  expect(errors).toEqual([]);
});
