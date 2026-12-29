import { test, expect } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import { makeAcademicPdf } from '../fixtures/academic.mjs';
import { item, copied, firstLayer, open, selection } from './reading-host.mjs';

const run = (page, text) => page.locator(firstLayer + ' span').filter({ hasText: text }).first();
const tools = page => page.getByRole('toolbar', { name: 'Selection tools' });
async function drag(page, text = 'Evidence supports') {
  const box = await run(page, text).boundingBox();
  await page.mouse.move(box.x + 1, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 1, box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
}
async function point(page, phrase, within) {
  return run(page, phrase).evaluate((span, target) => {
    const index = span.textContent.indexOf(target);
    const range = new Range();
    range.setStart(span.firstChild, index); range.setEnd(span.firstChild, index + target.length);
    const box = range.getBoundingClientRect();
    return [box.x + box.width / 2, box.y + box.height / 2];
  }, within);
}

test('selection toolbar preserves text for copy, prompt and categorized highlights, and can be switched off', async ({ page }) => {
  const errors = await open(page);
  await drag(page);
  await expect(tools(page)).toBeVisible();
  await page.screenshot({ path: '.orca/quick-tools.png' });
  const passage = await selection(page);
  await tools(page).getByText('Copy').click();
  expect(await copied(page)).toBe(passage);
  await page.locator('#readingOptions').click();
  await page.locator('#actionOptions summary').click(); await page.locator('#ask').check();
  await page.keyboard.press('Escape');
  await run(page, 'Introduction').dblclick();
  await tools(page).getByText('Ask').click();
  await expect(page.locator('#promptPreview')).toContainText('Introduction');
  await page.keyboard.press('Escape');
  await drag(page);
  await tools(page).getByText('Highlight').click();
  await expect(page.locator('#sidebar')).toBeHidden();
  await expect(page.locator('#viewer .noteMarks')).toHaveCount(1);
  await expect(page.locator('.noteJump')).toContainText('Important finding');
  await page.locator('#readingOptions').click();
  await page.locator('#selectionTools').uncheck();
  await page.keyboard.press('Escape');
  await drag(page);
  await expect(tools(page)).toHaveCount(0);
  await run(page, 'Evidence supports').click({ button: 'right' });
  await expect(item(page, 'Copy')).toBeVisible();
  expect(errors).toEqual([]);
});

test('unlinked tables, figures and equations preview in place and pinned pages keep their targets', async ({ page }) => {
  const errors = await open(page, { references: true });
  for (const [phrase, target, kind] of [['Table 1', '3', 'table'], ['Figure 1', '2', 'figure'], ['Equation (1)', '2', 'equation']]) {
    await page.mouse.move(...await point(page, phrase, phrase));
    await expect(page.locator('#peekPageLabel')).toHaveText('Page ' + target + ' of 4');
    await expect(page.locator('#peekPanel h2')).toHaveText('Inferred ' + kind);
    await expect(page.locator('#page')).toHaveValue('1');
    if (target === '3') await page.screenshot({ path: '.orca/inferred-table.png' });
    await page.keyboard.press('Escape');
    await expect(page.locator('#peekPanel')).toBeHidden();
  }
  await page.mouse.click(...await point(page, 'Table 1', 'Table'), { button: 'right' });
  await item(page, 'Preview Table 1').click();
  await page.locator('#peekPin').click();
  await expect(page.locator('#splitPage')).toHaveValue('3');
  expect(errors).toEqual([]);
});

test('right-clicking one author resolves the full bibliography entry, copies and navigates backlinks', async ({ page }) => {
  const errors = await open(page, { references: true });
  await page.mouse.click(...await point(page, 'Lee and Smith', 'Smith'), { button: 'right' });
  await item(page, 'Look up citation…').click();
  const dialog = page.locator('#referenceDialog');
  await expect(dialog).toContainText('Journal of Illustrative Methods');
  await expect(dialog.locator('.navEntry')).toHaveCount(3);
  await dialog.getByText('Copy reference').click();
  expect(await copied(page)).toContain('Lee, A. and Smith, B. (2019). Synthetic results. Journal');
  expect(await page.evaluate(() => testHost.urls)).toEqual([]);
  await page.screenshot({ path: '.orca/citation-backlinks.png' });
  await dialog.locator('.navEntry').nth(1).click();
  await expect(page.locator('#page')).toHaveValue('2');
  await page.locator('#back').click();
  await expect(page.locator('#page')).toHaveValue('1');
  await page.locator('#sidebarToggle').click();
  await page.locator('#objectsTab').click();
  await page.locator('#objectKind').selectOption('reference');
  await expect(page.locator('#objects .navEntry')).toHaveCount(2);
  await page.locator('#objectFilter').fill('smith');
  await page.locator('#objects .navEntry').click();
  await dialog.getByText('Google Scholar').click();
  expect(await page.evaluate(() => testHost.urls)).toEqual(['https://scholar.google.com/scholar?' + new URLSearchParams({ q: await copied(page) })]);
  expect(errors).toEqual([]);
});

test('numbered citations use the same lookup and replacement releases the bibliography', async ({ page }) => {
  const errors = await open(page, { references: true });
  await page.mouse.click(...await point(page, 'A related result', '1'), { button: 'right' });
  await item(page, 'Look up citation…').click();
  await expect(page.locator('#referenceDialog')).toContainText('Example author');
  await expect(page.locator('#referenceList .navEntry')).toHaveCount(3);
  await page.evaluate(bytes => testHost.replace(bytes), [...makeAcademicPdf({ label: 'Other manuscript' })]);
  await expect(page.locator(firstLayer)).toContainText('Other manuscript');
  await expect(page.locator('#referenceDialog')).toBeHidden();
  await expect(page.locator('#referenceList')).toBeEmpty();
  expect(errors).toEqual([]);
});

test('auto-crop preserves selection, restores fit and supports paper colors and focus mode', async ({ page }) => {
  const errors = await open(page);
  const sheet = page.locator('#viewer .page').first();
  const width = (await sheet.boundingBox()).width;
  await page.locator('#readingOptions').click();
  await page.locator('[data-paper=sepia]').click();
  await page.locator('#trimMargins').check();
  await expect(sheet).toHaveClass(/trimmed/);
  await expect.poll(async () => (await sheet.boundingBox()).width).toBeGreaterThan(width);
  // Chromium on Linux can report 0.99999988 for fully visible scaled text.
  const fullText = { ratio: 1 - 1e-6 };
  await expect(run(page, 'Introduction')).toBeInViewport(fullText);
  await expect(run(page, 'Footnote 1.')).toBeInViewport(fullText);
  await page.screenshot({ path: '.orca/reading-options.png' });
  await page.locator('#enterFocus').click();
  await expect(page.locator('.readerToolbar')).toBeHidden();
  await expect(page.locator('.page .canvasWrapper').first()).toHaveCSS('filter', /sepia/);
  await page.keyboard.press('Escape');
  await expect(page.locator('.readerToolbar')).toBeVisible();
  await drag(page);
  await tools(page).getByText('Copy').click();
  expect(await copied(page)).toContain('Evidence supports');
  await page.locator('#next').click();
  await expect(page.locator('#page')).toHaveValue('2');
  await expect(page.locator('#viewer .page').nth(1)).toHaveClass(/trimmed/);
  await page.locator('#readingOptions').click();
  await page.locator('[data-paper=dark]').click();
  await expect(page.locator('.page .canvasWrapper').first()).toHaveCSS('filter', /invert/);
  await page.locator('#trimMargins').uncheck();
  await expect(sheet).not.toHaveClass(/trimmed/);
  await expect(page.locator('#zoom')).toHaveValue('page-fit');
  await expect(page.locator('#page')).toHaveValue('2');
  expect(errors).toEqual([]);
});

test('referee comments and requests export to Markdown and Quarto without private notes', async ({ page }) => {
  const errors = await open(page);
  await drag(page);
  await tools(page).getByText('Comment').click();
  await page.getByLabel('Comment', { exact: true }).fill('Private research idea');
  await page.locator('#reviewMode').check();
  await expect(page.locator('#noteList')).not.toContainText('Private research idea');
  await expect(page.locator('.noteMarks')).toHaveCount(0);
  await drag(page);
  await tools(page).getByText('Issue').click();
  await item(page, 'Robustness checks').click();
  await page.getByLabel('Comment', { exact: true }).fill('The estimate may depend on the sample window.');
  await page.getByLabel('Requested change').fill('Show sensitivity to alternative windows.');
  await page.getByText('Done', { exact: true }).click();
  await drag(page, 'Testing evidenced');
  await run(page, 'Testing evidenced').click({ button: 'right' });
  await item(page, 'Referee comment…').click();
  await item(page, 'Major concerns').click();
  await page.getByLabel('Comment', { exact: true }).fill('Explain the identifying assumption.');
  await page.getByText('Done', { exact: true }).click();
  await page.screenshot({ path: '.orca/referee-mode.png' });
  for (const format of ['md', 'qmd']) {
    await page.locator('#exportNotes').click();
    await page.locator('#exportFormat').selectOption(format);
    await page.locator('#saveExport').click();
    const { suggestedName, data } = await page.evaluate(() => testHost.file);
    expect(suggestedName).toBe('referee-report.' + format);
    expect(data).toMatch(/## Major concerns[\s\S]+assumption\.[\s\S]+## Robustness checks[\s\S]+alternative windows\./);
    expect(data).not.toContain('Private research idea');
    await writeFile('.orca/' + suggestedName, data);
  }
  await page.locator('#reviewMode').uncheck();
  await expect(page.locator('#noteList')).toContainText('Private research idea');
  expect(errors).toEqual([]);
});

test('rotated page crops retain readable text and discard outdated margins when replaced', async ({ page }) => {
  const errors = await open(page, { rotation: 90 });
  await page.locator('#readingOptions').click();
  await page.locator('#trimMargins').check();
  await page.keyboard.press('Escape');
  await expect(page.locator('#viewer .page').first()).toHaveClass(/trimmed/);
  await expect(run(page, 'Introduction')).toBeInViewport({ ratio: .99 });
  await expect(run(page, 'Footnote 1.')).toBeInViewport({ ratio: .99 });
  await page.evaluate(bytes => testHost.replace(bytes), [...makeAcademicPdf({ label: 'Changed layout' })]);
  await expect(page.locator(firstLayer)).toContainText('Changed layout');
  await expect(page.locator('#viewer .trimmed')).toHaveCount(0);
  await expect(page.locator('#trimMargins')).not.toBeChecked();
  expect(errors).toEqual([]);
});

test('toolbar in a pinned page opens the full action list and dismisses with Escape', async ({ page }) => {
  const errors = await open(page);
  await page.locator('#pinPage').click();
  const line = page.locator('#splitPanel .textLayer span').filter({ hasText: 'Evidence supports' });
  await line.dblclick();
  await expect(tools(page)).toBeVisible();
  await tools(page).getByTitle('More actions').click();
  await item(page, 'Copy as').click(); await item(page, 'Copy with page number').click();
  expect(await copied(page)).toContain('(p. 1)');
  await line.dblclick();
  await expect(tools(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(tools(page)).toHaveCount(0);
  await expect(page.locator('#splitPanel')).toBeVisible();
  expect(errors).toEqual([]);
});

test('referee fields survive an explicit save and reload, and a new issue can be reclassified', async ({ page }) => {
  const errors = await open(page);
  await page.locator('#sidebarToggle').click(); await page.locator('#notesTab').click();
  await page.locator('#reviewMode').check();
  await run(page, 'Introduction').click({ button: 'right' });
  await item(page, 'Referee comment…').click();
  await item(page, 'Minor comments').click();
  await page.getByLabel('Requested change').fill('Define the study period.');
  await page.locator('#persistNotes').check();
  await page.reload();
  await page.locator('#sidebarToggle').click();
  await page.locator('#notesTab').click();
  await page.locator('#loadNotes').click();
  await page.locator('#reviewMode').check();
  await expect(page.locator('.noteCard')).toContainText('Define the study period.');
  await page.locator('.noteActions').getByText('Edit').click();
  await page.getByLabel('Highlight category').selectOption('clarification');
  await page.getByText('Done', { exact: true }).click();
  await expect(page.locator('.noteJump')).toContainText('Clarification');
  await page.locator('#exportNotes').click();
  await expect(page.locator('#exportPreview')).toHaveValue(/## Clarification[\s\S]*Define the study period/);
  expect(errors).toEqual([]);
});
