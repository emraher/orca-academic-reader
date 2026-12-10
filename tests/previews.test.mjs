import test from 'node:test';
import assert from 'node:assert/strict';
import { resolvePreviewDestination } from '../editor/previews.mjs';

test('named reference destinations resolve page refs and keep their PDF coordinates', async () => {
  const reference = { num: 19, gen: 0 };
  const calls = [];
  const doc = {
    numPages: 4,
    async getDestination(name) { calls.push(name); return [reference, { name: 'XYZ' }, 36, 620, null]; },
    async getPageIndex(ref) { assert.equal(ref, reference); return 2; },
  };
  assert.deepEqual(await resolvePreviewDestination(doc, 'reference-3'), {
    pageNumber: 3, left: 36, top: 620, destination: 'reference-3',
  });
  assert.deepEqual(calls, ['reference-3']);
});

test('explicit destinations use zero-based page indexes and preserve rotation-independent PDF positions', async () => {
  const destination = [0, { name: 'FitR' }, 80, 100, 320, 480];
  assert.deepEqual(await resolvePreviewDestination({ numPages: 2 }, destination), {
    pageNumber: 1, left: 80, top: 480, destination,
  });
  const horizontal = [1, { name: 'FitH' }, 530];
  assert.deepEqual(await resolvePreviewDestination({ numPages: 2 }, horizontal), {
    pageNumber: 2, left: null, top: 530, destination: horizontal,
  });
});

test('null and non-finite offsets retain the page default rather than producing invalid scroll positions', async () => {
  const destination = [1, { name: 'XYZ' }, Infinity, null, null];
  const result = await resolvePreviewDestination({ numPages: 2 }, destination);
  assert.equal(result.left, null); assert.equal(result.top, null);
});

test('missing targets and invalid page references fail without opening another document', async () => {
  await assert.rejects(resolvePreviewDestination({ numPages: 2, getDestination: async () => null }, 'missing'), /no destination/);
  for (const destination of [[-1, { name: 'Fit' }], [2, { name: 'Fit' }], [0.5, { name: 'Fit' }], [null, { name: 'Fit' }]]) {
    await assert.rejects(resolvePreviewDestination({ numPages: 2 }, destination), /unavailable page/);
  }
  await assert.rejects(resolvePreviewDestination({ numPages: 2, getPageIndex: async () => -1 }, [{ num: 7, gen: 0 }, { name: 'Fit' }]), /unavailable page/);
});
