import test from 'node:test';
import assert from 'node:assert/strict';
import { createFindController, searchExcerpt } from '../editor/search.mjs';

test('excerpts preserve the exact match offsets, including literal markup and diacritics', () => {
  const text = 'Before <evidence> café after';
  assert.deepEqual(searchExcerpt(text, 7, 10, 3), { before: '…re ', match: '<evidence>', after: ' ca…' });
  assert.deepEqual(searchExcerpt(text, 18, 4), { before: 'Before <evidence> ', match: 'café', after: ' after' });
});

test('excerpts handle document boundaries and reject invalid result offsets', () => {
  assert.deepEqual(searchExcerpt('evidence', 0, 8), { before: '', match: 'evidence', after: '' });
  assert.deepEqual(searchExcerpt('evidence', 0, 99, 0), { before: '', match: 'evidence', after: '' });
  for (const [text, index, length] of [['', 0, 1], ['abc', -1, 1], ['abc', 3, 1], ['abc', 0, 0], ['abc', NaN, 1]]) {
    assert.deepEqual(searchExcerpt(text, index, length), { before: '', match: '', after: '' });
  }
  assert.equal(searchExcerpt('x😀find😀y', 3, 4, 1).before, '…😀');
  assert.equal(searchExcerpt('x😀find😀y', 3, 4, 1).after, '😀…');
});

test('display restores line-boundary spaces after slicing PDF.js source offsets', () => {
  assert.deepEqual(searchExcerpt('Headingtreatmenteffectafter', 7, 15, 65, [7, 16, 22]), {
    before: 'Heading ', match: 'treatment effect ', after: 'after',
  });
});

// This lightweight boundary double lets Node check validation and event payloads.
// The actual PDF.js matcher/highlighter/next/previous chain is browser tested.
class FindBoundary {
  constructor() {
    this._selected = { pageIdx: 0, matchIdx: 0 };
    this._offset = {};
    this._pendingFindMatches = new Set();
    this._pageMatches = [[0], [], [0, 20], [0]];
    this._state = { query: 'evidence', entireWord: true };
    this._pdfDocument = {};
  }
  get selected() { return this._selected; }
  get pageMatches() { return this._pageMatches; }
  get state() { return this._state; }
  setDocument(value) { this._pdfDocument = value; this._pageMatches = []; }
  match(query, content) { return content.includes(query) ? [{ index: content.indexOf(query), length: query.length }] : []; }
}

function controller() {
  const events = [], linkService = { pagesCount: 4, page: 1 };
  const finder = createFindController({ PDFFindController: FindBoundary,
    eventBus: { dispatch: (name, data) => events.push({ name, data }) }, linkService });
  return { finder, events, linkService };
}

test('scope excludes other pages and normalizes reversed and out-of-bounds ranges', () => {
  const { finder } = controller();
  finder.setRange(3, 2);
  assert.deepEqual(finder.match('word', 'word', 0), []);
  assert.equal(finder.match('word', 'word', 1).length, 1);
  assert.equal(finder.match('word', 'word', 2).length, 1);
  assert.deepEqual(finder.match('word', 'word', 3), []);
  finder.setRange(-10, 100);
  assert.equal(finder.match('word', 'word', 0).length, 1);
  assert.equal(finder.match('word', 'word', 3).length, 1);
});

test('scope configured between viewer detachment and attachment is preserved', () => {
  const { finder } = controller();
  finder.setDocument(null); finder.setRange(2, 3); finder.setDocument({});
  assert.deepEqual(finder.match('word', 'word', 0), []);
  assert.equal(finder.match('word', 'word', 1).length, 1);
  assert.deepEqual(finder.match('word', 'word', 3), []);
  finder.setDocument(null); finder.setDocument({});
  assert.equal(finder.match('word', 'word', 0).length, 1);
});

test('direct selection moves the next/previous anchor and dispatches selected highlight/count state', () => {
  const { finder, events, linkService } = controller();
  assert.equal(finder.selectMatch(2, 1), true);
  assert.deepEqual(finder.selected, { pageIdx: 2, matchIdx: 1 });
  assert.deepEqual(finder._offset, { pageIdx: 2, matchIdx: 1, wrapped: false });
  assert.equal(finder._scrollMatches, true);
  assert.equal(linkService.page, 3);
  assert.deepEqual(events.filter(event => event.name === 'updatetextlayermatches').map(event => event.data.pageIndex), [0, 2]);
  assert.deepEqual(events.find(event => event.name === 'updatefindmatchescount').data.matchesCount, { current: 3, total: 4 });
});

test('stale, pending, missing and invalid result selections leave navigation untouched', () => {
  const { finder, events, linkService } = controller();
  for (const args of [[-1, 0], [0, -1], [0, 1], [1, 0], [99, 0], [NaN, 0]]) assert.equal(finder.selectMatch(...args), false);
  finder._pendingFindMatches.add(2);
  assert.equal(finder.selectMatch(2, 0), false);
  finder._pendingFindMatches.clear();
  finder.setRange(2, 4);
  assert.equal(finder.selectMatch(2, 0), false);
  assert.equal(events.length, 0);
  assert.equal(linkService.page, 1);
  finder._dirtyMatch = false;
  assert.equal(finder.selectMatch(0, 0), false);
  finder.setDocument(null);
  assert.equal(finder.selectMatch(2, 0), false);
});
