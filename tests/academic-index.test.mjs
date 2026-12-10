import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAcademicIndex } from '../editor/academic-index.mjs';

const item = (str, x, y, fontSize = 12, width = str.length * fontSize * .5, fontName = 'Body') => ({ str, transform: [fontSize, 0, 0, fontSize, x, y], width, height: fontSize, fontName });
const page = items => ({ view: [0, 0, 600, 800], getTextContent: async options => {
  assert.equal(options.disableNormalization, true);
  return { items, styles: { Body: { fontFamily: 'serif' }, Bold: { fontFamily: 'serif-bold' } } };
} });
const document = pages => ({ numPages: pages.length, getPage: async number => pages[number - 1] });
const prose = (y = 650) => item('We estimate the model using the observed sample and report confidence intervals.', 50, y);

test('prefers an actual caption over an earlier identically numbered prose mention', async () => {
  const result = await buildAcademicIndex(document([page([
    item('Figure 1 shows the outcome from our design.', 50, 650),
    item('Figure 1. Study design and comparison groups', 50, 400, 11),
  ])]));
  assert.equal(result.objects.length, 1);
  assert.equal(result.objects[0].title, 'Figure 1. Study design and comparison groups');
  assert.equal(result.objects[0].y, 400);
});

test('finds caption-leading objects and associates a separated equation number', async () => {
  const result = await buildAcademicIndex(document([page([
    prose(), item('Figure', 50, 550, 11, 30), item('1.', 85, 550, 11, 8), item('Treatment effects', 100, 550, 11),
    item('Table 2: Descriptive statistics', 50, 430, 11),
    item('See Figure 1 for the treatment effects.', 50, 380),
    item('y = x + 1', 80, 300, 12, 100), item('(1)', 480, 300),
    item('Ordinary text with a parenthesized number (2)', 50, 250),
  ])]));
  assert.deepEqual(result.objects.map(object => object.kind), ['figure', 'table', 'equation']);
  assert.equal(result.objects[0].title, 'Figure 1. Treatment effects');
  assert.equal(result.objects[2].title, 'y = x + 1 (1)');
  assert.equal(result.objects[2].x, 80);
  assert.ok(result.objects.every(object => object.inferred && object.pageNumber === 1));
});

test('retains column separation rather than merging captions on one baseline', async () => {
  const result = await buildAcademicIndex(document([page([
    item('Figure 1. Left plot', 40, 500, 10, 120),
    item('Table 2. Right table', 340, 500, 10, 120),
  ])]));
  assert.equal(result.pages[0].lines.length, 2);
  assert.deepEqual(result.objects.map(object => object.title), ['Figure 1. Left plot', 'Table 2. Right table']);
});

test('includes a wrapped caption and keeps supplementary equation numbers distinct', async () => {
  const result = await buildAcademicIndex(document([page([
    prose(), item('Figure S1.', 50, 500, 10), item('Supplementary treatment effects', 50, 487, 10),
    item('Eq. (A.1): Baseline specification', 50, 400),
    item('Equation A.2: Alternative specification', 50, 350),
  ])]));
  assert.deepEqual(result.objects.map(object => object.title), [
    'Figure S1. Supplementary treatment effects', 'Eq. (A.1): Baseline specification', 'Equation A.2: Alternative specification',
  ]);
});

test('infers typography-supported headings while excluding repeated running headers', async () => {
  const result = await buildAcademicIndex(document([
    page([item('Journal of useful results', 40, 780, 16), item('1 Introduction', 50, 700, 18, undefined, 'Bold'), prose(650), prose(630)]),
    page([item('Journal of useful results', 40, 780, 16), item('2 Methods', 50, 700, 18, undefined, 'Bold'), item('2.1 Estimation', 50, 660, 15, undefined, 'Bold'), prose(610), prose(590)]),
  ]));
  assert.deepEqual(result.headings.map(heading => [heading.title, heading.level]), [['1 Introduction', 1], ['2 Methods', 1], ['2.1 Estimation', 2]]);
});

test('keeps original text offsets and ignores marked-content records', async () => {
  const hello = { ...item('Hello', 40, 600), hasEOL: true };
  const result = await buildAcademicIndex(document([page([hello, { type: 'beginMarkedContent' }, item('world', 40, 580)])]));
  assert.equal(result.pages[0].text, 'Helloworld');
  assert.deepEqual(result.pages[0].lines.map(line => line.text), ['Hello', 'world']);
});

test('empty scanned pages and ordinary prose have no invented navigation objects', async () => {
  const result = await buildAcademicIndex(document([page([]), page([
    prose(), item('[1] An author. A reference title.', 50, 620),
    item('We obtain positive estimates (1)', 50, 600), item('x = y', 50, 560),
  ])]));
  assert.deepEqual(result.objects, []);
  assert.deepEqual(result.headings, []);
  assert.equal(result.pages[0].text, '');
  assert.deepEqual(await buildAcademicIndex(document([])), { pages: [], objects: [], headings: [], failures: [] });
});

test('skips a failed page without losing successful pages and reports bounded progress', async () => {
  const progress = [];
  let inFlight = 0, maximum = 0;
  const doc = { numPages: 3, async getPage(number) {
    inFlight++; maximum = Math.max(maximum, inFlight);
    await Promise.resolve(); inFlight--;
    if (number === 2) throw new Error('Unreadable page');
    return page([item(`Table ${number}. Available results`, 50, 400)]);
  } };
  const result = await buildAcademicIndex(doc, { onProgress: value => progress.push(value) });
  assert.equal(maximum, 1);
  assert.equal(result.pages.length, 3);
  assert.equal(result.pages[1].failed, true);
  assert.deepEqual(result.objects.map(object => object.pageNumber), [1, 3]);
  assert.deepEqual(result.failures, [{ pageNumber: 2, message: 'Unreadable page' }]);
  assert.deepEqual(progress.map(value => value.completed), [1, 2, 3]);
});

test('cancels before extraction and while waiting without publishing stale progress', async () => {
  const before = new AbortController(); before.abort();
  await assert.rejects(buildAcademicIndex(document([page([])]), { signal: before.signal }), { name: 'AbortError' });
  const controller = new AbortController(), progress = [];
  let complete;
  const doc = { numPages: 2, getPage: async () => ({ getTextContent: () => new Promise(resolve => { complete = resolve; }) }) };
  const pending = buildAcademicIndex(doc, { signal: controller.signal, onProgress: value => progress.push(value) });
  await Promise.resolve();
  controller.abort(); complete({ items: [], styles: {} });
  await assert.rejects(pending, { name: 'AbortError' });
  assert.deepEqual(progress, []);
});
