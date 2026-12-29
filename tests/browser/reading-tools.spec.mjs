import { test, expect } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import { makeAcademicPdf } from '../fixtures/academic.mjs';
import { item, copied, firstLayer, open } from './reading-host.mjs';

const title = page => page.locator(firstLayer + ' span').filter({ hasText: 'Introduction' });
const right = { button: 'right' };
async function mark(page, category = 'Important finding', target = title(page)) {
  await target.click(right);
  await item(page, 'Highlight…').click();
  await item(page, category).click();
  await expect(page.locator('#notesPanel')).toBeVisible();
}
async function selectTab(page) {
  if (await page.locator('#sidebar').isHidden()) await page.locator('#sidebarToggle').click();
  await page.locator('#notesTab').click();
}

test('copy options and customizable prompts include page, section and optional context', async ({ page }) => {
  const errors = await open(page);
  await expect(page.locator('#currentSection')).toHaveText('1 Introduction');
  await title(page).click(right); await item(page, 'Copy as').click(); await item(page, 'Copy clean text').click();
  expect(await copied(page)).toBe('Introduction');
  await title(page).click(right); await item(page, 'Copy as').click(); await item(page, 'Copy as Markdown').click();
  expect(await copied(page)).toBe('> Introduction\n>\n> — 1 Introduction · p. 1');
  await title(page).click(right); await item(page, 'Chat prompts').click(); await item(page, 'Choose chat prompt…').click();
  await page.locator('#promptTask').selectOption({ label: 'Critique the identification strategy' });
  await expect(page.locator('#promptPreview')).toContainText('plausible threats');
  await expect(page.locator('#promptPreview')).toContainText('Evidence supports');
  await page.locator('#promptTask').selectOption({ label: 'Custom question' });
  await expect(page.locator('#copyPrompt')).toBeDisabled();
  await page.locator('#promptQuestion').fill('Does the evidence support this claim?');
  await page.locator('#promptContext').uncheck();
  await page.locator('#copyPrompt').click();
  const prompt = await copied(page);
  expect(prompt).toContain('Does the evidence support this claim?');
  expect(prompt).toContain('PDF (p. 1)\n> Introduction');
  expect(prompt).not.toContain('Evidence supports');
  expect(await page.evaluate(() => testHost.urls)).toEqual([]);
  expect(errors).toEqual([]);
});

test('hover preview leaves focus in place, dismisses on exit and promotes on click', async ({ page }) => {
  const errors = await open(page);
  const link = page.locator('.annotationLayer a').first();
  await page.locator('#viewerContainer').focus();
  await link.hover();
  await expect(page.locator('#peekPageLabel')).toHaveText('Page 4 of 4');
  await expect(page.locator('#viewerContainer')).toBeFocused();
  await page.mouse.move(8, 100);
  await expect(page.locator('#peekPanel')).toBeHidden();
  await link.hover();
  await expect(page.locator('#peekPageLabel')).toHaveText('Page 4 of 4');
  await page.locator('#peekPin').click();
  await expect(page.locator('#splitPage')).toHaveValue('4');
  await expect(page.locator('#peekPanel')).toBeHidden();
  await expect(page.locator('#page')).toHaveValue('1');
  expect(errors).toEqual([]);
});

test('category marks stay aligned across zoom, search, split view, editing, removal and undo', async ({ page }) => {
  const errors = await open(page);
  await mark(page);
  const markRect = page.locator('#viewer .noteMarks i').first();
  await expect(markRect).toBeVisible();
  await page.getByLabel('Comment', { exact: true }).fill('Check the sample period.');
  await page.getByLabel('Highlight category').selectOption('method');
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.locator('.noteJump')).toContainText('Methodology');
  await page.locator('#zoom').selectOption('page-width');
  await page.locator('#findToggle').click(); await page.locator('#query').fill('Intro');
  await expect(page.locator('.highlight.selected')).toHaveCount(1);
  await expect(markRect).toBeVisible();
  await page.locator('#findClose').click(); await page.locator('#notesTab').click();
  await page.locator('#pinPage').click();
  await expect(page.locator('#splitPanel .noteMarks i')).toBeVisible();
  await expect(page.locator('#viewer .highlight')).toHaveCount(0);
  for (const root of ['#viewer', '#splitPanel']) {
    const delta = await page.locator(root).evaluate(el => {
      const span = el.querySelector('.textLayer span'), range = new Range();
      range.setStart(span.firstChild, 2); range.setEnd(span.firstChild, span.firstChild.length);
      const rect = range.getBoundingClientRect(), mark = el.querySelector('.noteMarks i').getBoundingClientRect();
      return [Math.abs(rect.x - mark.x), Math.abs(rect.width - mark.width), Math.abs(rect.y - mark.y)];
    });
    expect(Math.max(...delta), root + JSON.stringify(delta)).toBeLessThan(2);
  }
  await page.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(page.locator('.noteMarks')).toHaveCount(0);
  await page.locator('#undoNote').click();
  await expect(page.locator('.noteCard')).toContainText('Check the sample period.');
  await page.locator('#noteFilter').selectOption('research'); await expect(page.locator('.noteCard')).toHaveCount(0);
  await page.locator('#noteFilter').selectOption('method'); await expect(page.locator('.noteCard')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('named bookmarks, notes navigation and real Markdown and Quarto export payloads', async ({ page }) => {
  const errors = await open(page);
  const line = page.locator(firstLayer + ' span').filter({ hasText: 'Evidence supports' });
  await line.evaluate(node => {
    const range = new Range(); range.selectNodeContents(node);
    getSelection().removeAllRanges(); getSelection().addRange(range);
  });
  await mark(page, 'Identification assumption', line);
  await page.locator('.noteCard textarea').fill('Revisit parallel trends.');
  await page.getByRole('button', { name: 'Done' }).click();
  await page.locator('#page').fill('2'); await page.locator('#page').press('Enter');
  await page.locator('#addBookmark').click(); await page.getByLabel('Bookmark name').fill('Methods and model');
  await page.getByRole('button', { name: 'Done' }).click();
  await page.locator('.noteJump').first().click(); await expect(page.locator('#page')).toHaveValue('1');
  await page.locator('.noteJump').last().click(); await expect(page.locator('#page')).toHaveValue('2');
  await page.locator('#back').click(); await expect(page.locator('#page')).toHaveValue('1');
  await page.screenshot({ path: '.orca/research-notes.png' });
  for (const format of ['md', 'qmd']) {
    await page.locator('#exportNotes').click();
    await page.locator('#exportFormat').selectOption(format);
    await page.locator('#saveExport').click();
    const file = await page.evaluate(() => testHost.file);
    expect(file.suggestedName).toBe('research-notes.' + format);
    expect(file.data).toContain('## Identification assumption');
    expect(file.data).toContain('> Evidence supports the claim');
    expect(file.data).toContain('Revisit parallel trends.');
    expect(file.data).toContain('**Methods and model** · p. 2');
    await writeFile('.orca/' + file.suggestedName, file.data);
  }
  expect(errors).toEqual([]);
});

test('local storage is opt-in and reopening or replacing a PDF cannot expose a different set of notes', async ({ page }) => {
  const errors = await open(page);
  await mark(page, 'Literature to follow up');
  await page.locator('.noteCard textarea').fill('Private reading note');
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual(['reader.preferences.v1']);
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('Private reading note');
  await page.locator('#persistNotes').check();
  await expect(page.locator('#noteStorage')).toContainText('Saved locally');
  await page.reload();
  await selectTab(page);
  await expect(page.locator('#loadNotes')).toBeVisible();
  await expect(page.locator('#noteList')).not.toContainText('Private reading note');
  await page.locator('#loadNotes').click();
  await expect(page.locator('.noteCard')).toContainText('Private reading note');
  await expect(page.locator('.noteMarks i')).toBeVisible();
  await page.evaluate(bytes => testHost.replace(bytes), [...makeAcademicPdf({ label: 'Other paper' })]);
  await expect(page.locator(firstLayer)).toContainText('Other paper');
  await expect(page.locator('.noteCard, .noteMarks')).toHaveCount(0);
  await expect(page.locator('#loadNotes')).toBeHidden();
  await expect(page.locator('#previousNotes')).toBeVisible();
  await page.evaluate(bytes => testHost.replace(bytes), [...makeAcademicPdf()]);
  await expect(page.locator('.noteCard')).toContainText('Private reading note');
  await expect(page.locator('.noteMarks i')).toBeVisible();
  expect(errors).toEqual([]);
});

test('simultaneous readers preserve the latest saved note and allow export of a conflicting edit', async ({ page, context }) => {
  const errors = await open(page);
  await mark(page);
  await page.locator('#persistNotes').check();
  const other = await context.newPage();
  const otherErrors = await open(other);
  await selectTab(other);
  await other.locator('#loadNotes').click();
  await other.getByRole('button', { name: 'Edit', exact: true }).click();
  await other.locator('.noteCard textarea').fill('First saved change');
  await page.locator('.noteCard textarea').fill('Second change');
  await expect(page.locator('#persistNotes')).toBeDisabled();
  await expect(page.locator('#noteStorage')).toContainText('changed in another tab');
  await page.locator('#exportNotes').click();
  await page.locator('#copyExport').click();
  expect(await copied(page)).toContain('Second change');
  await other.reload();
  await selectTab(other);
  await other.locator('#loadNotes').click();
  await expect(other.locator('.noteCard')).toContainText('First saved change');
  expect([...errors, ...otherErrors]).toEqual([]);
});

test('narrow panes render the first page and keep reading tools and notes accessible', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 580 });
  const errors = await open(page);
  const toolbar = page.locator('.readerToolbar');
  expect(await toolbar.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
  const canvas = page.locator('#viewer .page canvas').first();
  await expect.poll(() => canvas.evaluate(el => {
    const ctx = el.getContext('2d');
    return ctx.getImageData(0, 0, el.width, el.height).data.some((v, i) => i % 4 === 0 && v < 130);
  })).toBe(true);
  await mark(page);
  await expect(page.locator('#notesTab')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#exportNotes')).toBeInViewport({ ratio: 1 });
  await page.locator('#exportNotes').click();
  await expect(page.locator('#copyExport')).toBeInViewport({ ratio: 1 });
  expect(errors).toEqual([]);
});

test('notes on multiple pages survive highlights and blocked local storage still allows copy export', async ({ page }) => {
  const errors = await open(page);
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new Error('Quota'); }; });
  await page.locator('#viewerContainer').evaluate(el => { el.scrollTop = el.clientHeight / 2; });
  const second = page.locator('.page[data-page-number="2"] .textLayer span').filter({ hasText: '2 Methods' });
  await second.evaluate(span => {
    const note = [...document.querySelectorAll('.page[data-page-number="1"] .textLayer span')].find(s => s.textContent.startsWith('Footnote 1.'));
    getSelection().setBaseAndExtent(span.firstChild, span.textContent.length, note.firstChild, 0);
  });
  await mark(page, 'Useful for my research', second);
  await expect(page.locator('.noteJump')).toContainText('pp. 1–2');
  await expect(page.locator('#viewer .noteMarks')).toHaveCount(2);
  await page.locator('#persistNotes').click();
  await expect(page.locator('#noteStorage')).toContainText('Could not save');
  await page.locator('#exportNotes').click(); await page.locator('#copyExport').click();
  expect(await copied(page)).toContain('Footnote 1.');
  expect(await copied(page)).toContain('pp. 1–2');
  expect(errors).toEqual([]);
});

test('a document change clears a prompt and the old selection', async ({ page }) => {
  const errors = await open(page);
  await title(page).click(right);
  await item(page, 'Chat prompts').click(); await item(page, 'Choose chat prompt…').click();
  await page.locator('#promptQuestion').fill('Previous question');
  await page.evaluate(bytes => testHost.replace(bytes), [...makeAcademicPdf({ label: 'Replacement' })]);
  await expect(page.locator(firstLayer)).toContainText('Replacement');
  await expect(page.locator('#promptDialog')).toBeHidden();
  await expect(page.locator('#promptPreview')).toBeEmpty();
  await expect(page.locator('#promptQuestion')).toHaveValue('');
  expect(errors).toEqual([]);
});
