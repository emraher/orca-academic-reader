import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir, stat } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';

test('distribution includes matching local worker, viewer, decoders and all asset licences', async () => {
  const pkg = JSON.parse(await readFile('package.json', 'utf8'));
  assert.equal(JSON.parse(await readFile('dist/editor/vendor/version.json', 'utf8')).pdfjs, pkg.dependencies['pdfjs-dist']);
  for (const file of ['build/pdf.mjs', 'build/pdf.worker.mjs', 'web/pdf_viewer.mjs', 'web/pdf_viewer.css', 'cmaps/LICENSE', 'standard_fonts/LICENSE_FOXIT', 'standard_fonts/LICENSE_LIBERATION', 'decoders/LICENSE_OPENJPEG', 'decoders/LICENSE_JBIG2', 'decoders/LICENSE_QCMS', 'LICENSE']) {
    assert.ok((await stat(`dist/editor/vendor/${file}`)).size > 0, file);
  }
  for (const file of ['build/pdf.mjs', 'build/pdf.worker.mjs', 'web/pdf_viewer.mjs']) {
    assert.ok((await readFile(`dist/editor/vendor/${file}`, 'utf8')).includes(pkg.dependencies['pdfjs-dist']), file);
    assert.deepEqual(await readFile(`editor/vendor/${file}`), await readFile(`dist/editor/vendor/${file}`),
      `Direct Git installs must ship the same ${file} as dist`);
  }
  assert.deepEqual((await readdir('dist')).sort(), ['LICENSE', 'THIRD_PARTY_NOTICES.md', 'editor', 'orca-plugin.json']);
  assert.ok(!(await readdir('dist/editor/vendor/decoders')).some(name => /quickjs|\.wasm$/i.test(name)));
  assert.ok(!(await readdir('dist/editor')).includes('desktop-probe.mjs'), 'The desktop test probe must not ship');
});

test('unchanged rebuild preserves watched plugin files and directory identity', async () => {
  const paths = ['dist', 'dist/editor', 'dist/orca-plugin.json', 'dist/editor/reader.mjs', 'dist/editor/vendor/build/pdf.worker.mjs'];
  const before = await Promise.all(paths.map(async path => {
    const info = await stat(path); return { ino: info.ino, mtimeMs: info.mtimeMs };
  }));
  execFileSync(process.execPath, ['scripts/build.mjs']);
  const after = await Promise.all(paths.map(async path => {
    const info = await stat(path); return { ino: info.ino, mtimeMs: info.mtimeMs };
  }));
  assert.deepEqual(after, before, 'A no-change build must not reload the live desktop editor');
});
