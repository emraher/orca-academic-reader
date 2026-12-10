import test from 'node:test';
import assert from 'node:assert/strict';
import { DocumentLoader } from '../editor/lifecycle.mjs';
import { MAX_DOCUMENT_BYTES, subscribeToDocument, validateDocument } from '../editor/host.mjs';

const snapshot = version => ({ version, content: { kind: 'bytes', bytes: new ArrayBuffer(8) } });
const pdf = id => ({ id, getPage: async () => ({}) });
function task(promise) { return { promise, destroys: 0, async destroy() { this.destroys++; } }; }
function deferred() { return Promise.withResolvers(); }

test('host boundary rejects invalid binary payloads before loading', () => {
  for (const doc of [null, snapshot(-1), snapshot(1.5), snapshot(NaN), { ...snapshot(1), content: { kind: 'text', text: 'pdf' } }, { ...snapshot(1), content: { kind: 'bytes', bytes: new Uint8Array(8) } }]) {
    assert.throws(() => validateDocument(doc));
  }
  assert.throws(() => validateDocument({ ...snapshot(1), content: { kind: 'bytes', bytes: new ArrayBuffer(0) } }), /empty/);
  assert.throws(() => validateDocument({ ...snapshot(1), content: { kind: 'bytes', bytes: new ArrayBuffer(MAX_DOCUMENT_BYTES + 1) } }), /64 MiB/);
  assert.equal(validateDocument(snapshot(0)).version, 0);
});
test('subscribes only once to SDK initial replay, without calling get or write APIs', () => {
  let disposed = 0, received = 0;
  const subscription = subscribeToDocument({
    get() { assert.fail('onDidChange replays the initial document'); },
    onDidChange(listener) { listener(snapshot(1)); return { dispose() { disposed++; } }; },
  }, () => received++);
  assert.equal(received, 1); subscription.dispose(); assert.equal(disposed, 1);
  assert.throws(() => subscribeToDocument(null, () => {}), /Orca desktop/);
});
test('failed replacement keeps old PDF; successful replacement releases it', async () => {
  const a = task(Promise.resolve(pdf('old'))), b = task(Promise.resolve(pdf('new')));
  const seen = [], errors = [];
  const loader = new DocumentLoader({ createTask: doc => {
    if (doc.version === 2) throw new Error('partial write');
    return doc.version === 1 ? a : b;
  }, commit: doc => seen.push(doc.id), onError: (e, hasPrevious) => errors.push([e.message, hasPrevious]) });
  await loader.replace(snapshot(1)); await loader.replace(snapshot(2));
  assert.deepEqual(seen, ['old']); assert.equal(a.destroys, 0);
  assert.deepEqual(errors, [['partial write', true]]);
  await loader.replace(snapshot(3)); await loader.replace(snapshot(1));
  assert.deepEqual(seen, ['old', 'new']); assert.equal(a.destroys, 1);
  await loader.dispose(); await loader.dispose(); assert.equal(b.destroys, 1);
});
test('rapid writes cancel pending loads immediately and cannot commit stale PDFs', async () => {
  const gate = deferred(), seen = [], errors = [];
  const a = task(gate.promise), b = task(Promise.resolve(pdf('latest')));
  const loader = new DocumentLoader({ createTask: doc => doc.version === 1 ? a : b, commit: doc => seen.push(doc.id), onError: e => errors.push(e) });
  const first = loader.replace(snapshot(1));
  await loader.replace(snapshot(2));
  assert.equal(a.destroys, 1); assert.deepEqual(seen, ['latest']);
  gate.resolve(pdf('stale')); await first;
  assert.equal(a.destroys, 1); assert.deepEqual(seen, ['latest']); assert.deepEqual(errors, []);
  await loader.dispose(); assert.equal(b.destroys, 1);
});
test('page-parse failure destroys candidate and retains active PDF', async () => {
  const a = task(Promise.resolve(pdf('old'))), b = task(Promise.resolve({ getPage() { throw new Error('damaged page tree'); } }));
  const seen = [], errors = [];
  const loader = new DocumentLoader({ createTask: doc => doc.version === 1 ? a : b, commit: doc => seen.push(doc.id), onError: (e, previous) => errors.push(previous) });
  await loader.replace(snapshot(1)); await loader.replace(snapshot(2));
  assert.deepEqual(seen, ['old']); assert.equal(b.destroys, 1); assert.equal(a.destroys, 0);
  assert.deepEqual(errors, [true]); await loader.dispose();
});
test('close during load cancels candidate; late completion cannot update UI', async () => {
  const gate = deferred(), candidate = task(gate.promise), seen = [], errors = [];
  const loader = new DocumentLoader({ createTask: () => candidate, commit: doc => seen.push(doc), onError: e => errors.push(e) });
  const loading = loader.replace(snapshot(1)); await loader.dispose();
  assert.equal(candidate.destroys, 1);
  gate.reject(new Error('cancelled')); await loading; await loader.replace(snapshot(2));
  assert.equal(candidate.destroys, 1); assert.deepEqual(seen, []); assert.deepEqual(errors, []);
});
test('new invalid payload supersedes pending work and lower versions stay ignored', async () => {
  const gate = deferred(), candidate = task(gate.promise), seen = [], errors = [];
  const loader = new DocumentLoader({ createTask: () => candidate, commit: doc => seen.push(doc), onError: e => errors.push(e.message) });
  const loading = loader.replace(snapshot(1));
  await loader.replace({ version: 3, content: { kind: 'text', text: 'bad' } });
  await loader.replace(snapshot(2)); gate.resolve(pdf('stale')); await loading;
  assert.deepEqual(seen, []); assert.equal(candidate.destroys, 1); assert.equal(errors.length, 1);
  await loader.dispose();
});
