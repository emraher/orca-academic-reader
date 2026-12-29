import { test } from 'node:test';
import assert from 'node:assert/strict';
import { margins } from '../editor/appearance.mjs';
import { mentions, referenceIndex } from '../editor/references.mjs';
import { exportReview } from '../editor/reading-tools.mjs';

const page = (pageNumber, ...texts) => ({
  pageNumber, lines: texts.map((text, i) => ({ text, x: 45, y: 760 - i * 17, height: 12 })),
});
const resolve = (index, text) => index.resolve(mentions(text)[0]);

test('cross-references handle appendix labels, short forms and conflicting destinations', () => {
  const objects = [
    { kind: 'table', label: 'A.2', title: 'Table A.2. Appendix results' },
    { kind: 'table', label: 'A.2', prose: true },
    { kind: 'figure', label: '1' }, { kind: 'figure', label: '1' },
    { kind: 'equation', label: '3a' },
  ];
  const index = referenceIndex({ pages: [], objects });
  assert.deepEqual(resolve(index, 'as shown in Table A.2.'), [objects[0]]);
  assert.deepEqual(resolve(index, 'Eq. (3a)'), [objects[4]]);
  assert.equal(resolve(index, 'Fig. 1').length, 2);
  assert.deepEqual(resolve(index, 'Figure 2'), []);
  assert.deepEqual(mentions('The sample starts in 2018 (1).'), []);
});

test('author-year suffixes and co-authors disambiguate citations without inventing backlinks', () => {
  const index = referenceIndex({ objects: [], pages: [
    page(1, 'Jones (2019) reports this.', 'Jones & Lee (2019) disagree.', 'Şen et al. (2021b) concur.'),
    page(2, 'References', 'Jones, C. and Lee, B. 2019. A first paper.', 'Jones, N. (2019). Another paper.',
      'Şen, S., et al. 2021b. A third paper.', 'Appendix A', 'See also (Jones and Lee, 2019).'),
  ] });
  assert.equal(resolve(index, 'Jones (2019)').length, 2);
  assert.equal(resolve(index, 'Jones and Lee (2019)').length, 1);
  assert.deepEqual(index.entries.map(e => e.links.length), [2, 0, 1]);
  assert.deepEqual(resolve(index, 'Şen (2021)'), []);
});

test('numeric ranges, groups, repeated citations and multi-line bibliography entries', () => {
  const index = referenceIndex({ objects: [], pages: [
    page(1, 'See [1–3] and [1].', 'Other results [1, 2].'),
    page(2, 'Works cited', '[1] First reference.', '1-12, Volume 2.', '[2] Second.', '[3] Third.'),
  ] });
  assert.equal(index.entries[0].text, '[1] First reference. 1-12, Volume 2.');
  assert.deepEqual(index.entries.map(e => e.links.length), [2, 2, 1]);
  assert.deepEqual(mentions('[1-9999]'), []);
  assert.deepEqual(referenceIndex({ pages: [page(1, 'No heading', '[1] Some text')], objects: [] }).entries, []);
});

test('crop analysis preserves blank pages, edge content and safety padding on sparse pages', () => {
  const data = new Uint8ClampedArray(100 * 100 * 4).fill(255);
  assert.deepEqual(margins(data, 100, 100), [0, 0, 0, 0]);
  data[(50 * 100 + 50) * 4] = 0;
  assert.deepEqual(margins(data, 100, 100), [.23, .23, .23, .23]);
  data[0] = 0;
  assert.deepEqual(margins(data, 100, 100), [0, .23, .23, 0]);
});

test('referee reports exclude private notes, group concerns and escape untrusted markup', () => {
  const issue = { first: 2, last: 3, section: 'Methods', text: '{{< include paper.qmd >}}', comment: 'Check *this*.' };
  const report = exportReview([
    { ...issue, category: 'presentation' }, { ...issue, category: 'major', request: 'Report all estimates.' },
    { ...issue, category: 'comment', comment: 'PRIVATE' }, { ...issue, category: 'bookmark', name: 'PRIVATE' },
  ], 'My study', true);
  assert.match(report, /enabled: false[\s\S]*## Major concerns[\s\S]*pp\. 2–3 · Methods[\s\S]*Report all estimates\.[\s\S]*## Presentation/);
  assert.doesNotMatch(report, /PRIVATE|\{\{<|## Minor comments/);
});

test('wrapped citations keep their source line and the start of their continuation', () => {
  const index = referenceIndex({ objects: [], pages: [
    page(1, 'We follow Lee and Smith', '(2019) in this example.'),
    page(2, 'References', 'Lee, A. and Smith, B. (2019). A paper.'),
  ] });
  assert.equal(index.entries[0].links.length, 1);
  assert.equal(index.entries[0].links[0].continuation, '(2019) in this example.');
});
