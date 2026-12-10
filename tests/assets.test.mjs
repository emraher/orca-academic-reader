import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir, lstat } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { pdfjsBuildInternals } from '../scripts/pdfjs-assets.mjs';
import { woffToSfnt, cffTable } from '../editor/font-data.mjs';

test('every packaged font retains the exact upstream font program in a WOFF container', async () => {
  for (const name of await readdir('node_modules/pdfjs-dist/standard_fonts')) {
    if (!/\.(ttf|pfb)$/.test(name)) continue;
    const original = await readFile('node_modules/pdfjs-dist/standard_fonts/' + name);
    const packed = await readFile('editor/vendor/standard_fonts/' + name.replace(/\.(ttf|pfb)$/, '.woff'));
    const sfnt = woffToSfnt(packed);
    assert.deepEqual(Buffer.from(name.endsWith('.ttf') ? sfnt : cffTable(sfnt)), original, name);
  }
});

test('every text CMap preserves all upstream mappings, code spaces, inheritance and writing mode', async () => {
  const { CMapFactory, Name } = await pdfjsBuildInternals('node_modules/pdfjs-dist');
  const cache = new Map();
  const fetchMap = compressed => async name => {
    const path = compressed ? `node_modules/pdfjs-dist/cmaps/${name}.bcmap` : `editor/vendor/cmaps/${name}`;
    if (!cache.has(path)) cache.set(path, await readFile(path));
    return { cMapData: cache.get(path), isCompressed: compressed };
  };
  const snapshot = map => {
    const entries = [];
    map.forEach((key, value) => entries.push([key, value]));
    entries.sort((a, b) => a[0] - b[0]);
    return { entries, codeSpaces: map.codespaceRanges, vertical: map.vertical, parent: map.useCMap?.name };
  };
  for (const name of await readdir('node_modules/pdfjs-dist/cmaps')) {
    if (!name.endsWith('.bcmap')) continue;
    const encoding = Name.get(name.slice(0, -6));
    const original = await CMapFactory.create({ encoding, fetchBuiltInCMap: fetchMap(true) });
    const converted = await CMapFactory.create({ encoding, fetchBuiltInCMap: fetchMap(false) });
    // Binary CMaps do not store their own names; text CMaps do. Compare parent
    // mappings through the flattened entries rather than incidental metadata.
    const a = snapshot(original), b = snapshot(converted); delete a.parent; delete b.parent;
    assert.deepEqual(b, a, name);
  }
});

test('the distribution and installable repository contain only text and permitted image/web-font assets', async () => {
  let files = 0, size = 0;
  async function check(name) {
    let bytes;
    try { bytes = await readFile(name); } catch (error) { if (error.code === 'ENOENT') return; throw error; }
    assert.ok(!(await lstat(name)).isSymbolicLink(), name);
    files++; size += bytes.length;
    assert.ok(!/\.(wasm|bcmap|pfb|ttf|otf|icc|zip|pdf|node|exe|dll)$/i.test(name), name);
    if (/\.woff$/.test(name)) { assert.equal(bytes.toString('ascii', 0, 4), 'wOFF', name); return; }
    if (/\.(png|jpe?g|webp|gif)$/i.test(name)) return;
    assert.ok(!bytes.includes(0), name + ' must be text');
  }
  async function inspect(path) {
    for (const entry of await readdir(path, { withFileTypes: true })) {
      if (entry.name === '.orca') continue;
      const name = path + '/' + entry.name;
      assert.ok(!entry.isSymbolicLink(), name);
      if (entry.isDirectory()) { await inspect(name); continue; }
      await check(name);
    }
  }
  await inspect('dist');
  assert.ok(files <= 2000); assert.ok(size <= 50 * 1024 * 1024);
  files = size = 0;
  const paths = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
  for (const path of new Set(paths)) await check(path);
  assert.ok(files <= 2000); assert.ok(size <= 50 * 1024 * 1024);
});
