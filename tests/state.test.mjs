import test from 'node:test';
import assert from 'node:assert/strict';
import { clampPage, JumpHistory, validScale } from '../editor/state.mjs';

test('page bounds and invalid scales', () => {
  assert.equal(clampPage(99, 20), 20);
  assert.equal(clampPage(-1, 20), 1);
  assert.equal(clampPage('bad', 20), 1);
  for (const value of [null, {}, 0, -1, 99, 'NaN']) assert.equal(validScale(value), 'page-width');
  for (const value of ['page-fit', 'page-width', 'page-actual', '1.5', .2, 5]) assert.equal(validScale(value), value);
});
test('jump history supports back, forward and branch', () => {
  const h = new JumpHistory(); h.record(2, 19);
  assert.equal(h.back(19), 2); assert.equal(h.forward(2), 19);
  assert.equal(h.back(19), 2); h.record(2, 4);
  assert.equal(h.forward(4), null); assert.equal(h.back(4), 2);
});
test('history preserves same-page coordinates and caps old entries', () => {
  const h = new JumpHistory();
  const from = { page: 2, left: 0, top: 700, scale: 'page-width' };
  const to = { ...from, top: 200 };
  h.record(from, to); assert.deepEqual(h.back(to), from); assert.deepEqual(h.forward(from), to);
  h.record(to, { ...to }); assert.equal(h.backStack.length, 1);
  for (let p = 0; p < 300; p++) h.record(p, p + 1);
  assert.equal(h.backStack.length, 200);
});
