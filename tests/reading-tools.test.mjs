import test from 'node:test';
import assert from 'node:assert/strict';
import { citationKey, cleanText, markdownQuote, chatPrompt, exportNotes, prompts } from '../editor/reading-tools.mjs';
import { locateQuote } from '../editor/revisions.mjs';

test('Quarto citations use one explicit bibliography key and reject unsafe or ambiguous input', () => {
  for (const value of ['kaya:2026', '@kaya:2026', '@article{kaya:2026, title = {Paper}}', '@book( kaya:2026,\n)']) {
    assert.equal(citationKey(value), 'kaya:2026');
  }
  for (const value of ['', '@article{key,}\n@book{other,}', '@comment{abc,}', '@string{abc,}', '[hidden]', '@key, p. 2', '<script>']) {
    assert.equal(citationKey(value), '');
  }
});

test('revision matching ignores layout breaks and ligatures, requires a single unambiguous passage', () => {
  const note = { text: 'The ﬁrst\nparagraph', first: 7, last: 7 };
  const match = 'Thefirstparagraph';
  assert.equal(locateQuote(['', match], note).page, 2);
  assert.equal(locateQuote([match], { category: 'bookmark', anchor: 'The first paragraph' }).page, 1);
  for (const pages of [[match, match], [match + match], ['Theotherparagraph']]) {
    assert.ok(locateQuote(pages, note).reason);
  }
  assert.ok(locateQuote([match], { ...note, text: 'The' }).reason);
  assert.ok(locateQuote([match], { ...note, last: 8 }).reason);
});

test('clean text handles soft hyphens, line wrapping, paragraphs and non-English words', () => {
  assert.equal(cleanText('  regres-\nsion\t discon\u00adtinuity\n design \r\n \n Türkiye’de\nnüfus  '),
    'regression discontinuity design\n\nTürkiye’de nüfus');
  assert.equal(cleanText('x -\n2, evidence-based, a\u00ad\nb'), 'x - 2, evidence-based, ab');
});

test('Markdown quotes and exports keep embedded markup and Quarto code inert', () => {
  const text = '<img src="no"> [link](file) {{< include x >}} & ' + '\x60'.repeat(3) + '{r}';
  const quote = markdownQuote({ text, title: '# Title', pages: 'p. 2' });
  assert.ok(quote.includes('&#60;img') && quote.includes('&#38;'));
  const output = exportNotes([{ text, category: 'concern', first: 2, last: 3, comment: text }], 'Title\n---\nformat: pdf', true);
  assert.match(output, /^---\ntitle: "Research notes"\nformat: html\nexecute:\n  enabled: false\n---/);
  assert.match(output, /pp\. 2–3/);
  assert.doesNotMatch(output, /<img|\{\{<|\x60{3}|\[link\]|\nformat: pdf/);
});

test('notes export groups by category, orders pages and includes the bookmark name', () => {
  const md = exportNotes([
    { category: 'bookmark', name: 'Check estimates', first: 9, last: 9, comment: 'Table 2' },
    { category: 'finding', text: 'Later', first: 4, last: 4, comment: '' },
    { category: 'finding', text: 'Earlier', first: 1, last: 1, comment: '' },
  ], 'A paper', false);
  assert.match(md, /^# Research notes\n/);
  assert.match(md, /## Important finding[\s\S]*Earlier[\s\S]*Later[\s\S]*## Bookmarks[\s\S]*Check estimates[\s\S]*Table 2/);
  assert.ok(!md.includes('## Methodology'));
});

test('each prompt uses the selected passage and respects the context switch', () => {
  const selection = { title: 'Study', section: 'Results', pages: 'p. 3', text: 'A result.\nAnother line.', before: 'Above', after: 'Below' };
  for (const [, question] of prompts) {
    const request = chatPrompt(selection, question || 'My own question');
    assert.ok(request.includes('> A result.\n> Another line.') && request.includes('> Above') && request.includes('> Below'));
    assert.match(request, /Paper · Study[\s\S]+Section · Results/);
    assert.doesNotMatch(chatPrompt(selection, question, false), /Above|Below/);
  }
});
