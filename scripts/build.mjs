import { mkdir, rm, readFile, writeFile, readdir, rename, mkdtemp } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { pdfjsBuildInternals, textCMap, sfntToWoff, cffToWoff } from './pdfjs-assets.mjs';
const root = fileURLToPath(new URL('..', import.meta.url));
const source = join(root, 'node_modules', 'pdfjs-dist');
// Git installs do not run npm: keep the root editor's runtime assets ready.
const target = join(root, 'editor', 'vendor');
const pkg = JSON.parse(await readFile(join(source, 'package.json'), 'utf8'));
const vendor = new Map();
async function collect(directory, prefix, files, filter = () => true) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (!filter(entry.name)) continue;
    const name = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) await collect(join(directory, entry.name), name, files, filter);
    else if (entry.isFile()) files.set(name, await readFile(join(directory, entry.name)));
  }
}
for (const path of ['build/pdf.mjs', 'build/pdf.worker.mjs', 'web/pdf_viewer.mjs', 'web/pdf_viewer.css', 'web/images', 'LICENSE']) {
  if (path === 'web/images') {
    await collect(join(source, path), path, vendor);
  } else vendor.set(path, await readFile(join(source, path)));
}
const internals = await pdfjsBuildInternals(source);
const { BinaryCMapReader } = internals;
for (const name of await readdir(join(source, 'cmaps'))) {
  const bytes = await readFile(join(source, 'cmaps', name));
  vendor.set('cmaps/' + name.replace(/\.bcmap$/, ''), name.endsWith('.bcmap') ? await textCMap(bytes, name.slice(0, -6), BinaryCMapReader) : bytes);
}
for (const name of await readdir(join(source, 'standard_fonts'))) {
  const bytes = await readFile(join(source, 'standard_fonts', name));
  const output = name.replace(/\.(ttf|pfb)$/, '.woff');
  vendor.set('standard_fonts/' + output, name.endsWith('.ttf') ? sfntToWoff(bytes) : name.endsWith('.pfb') ? cffToWoff(bytes, name.slice(0, -4), internals) : bytes);
}
for (const name of await readdir(join(source, 'wasm'))) {
  // Ship upstream JavaScript decoders, with no WASM bytecode or QuickJS runtime.
  if (/quickjs/i.test(name) || name.endsWith('.wasm')) continue;
  vendor.set('decoders/' + name, await readFile(join(source, 'wasm', name)));
}
vendor.set('version.json', Buffer.from(JSON.stringify({ pdfjs: pkg.version }) + '\n'));
const distribution = new Map();
for (const path of ['orca-plugin.json', 'LICENSE', 'THIRD_PARTY_NOTICES.md']) {
  distribution.set(path, await readFile(join(root, path)));
}
await collect(join(root, 'editor'), 'editor', distribution, name => name !== 'vendor' && !name.startsWith('.'));
for (const [path, bytes] of vendor) distribution.set(`editor/vendor/${path}`, bytes);

// Stage outside Orca's watched dist folder. Replacing only changed files avoids
// destroying live frames on an unchanged build and never exposes partial modules.
await mkdir(join(root, '.orca'), { recursive: true });
const staging = await mkdtemp(join(root, '.orca', 'build-'));
let serial = 0;
async function sync(destination, files) {
  await mkdir(destination, { recursive: true });
  let changed = 0;
  for (const [path, bytes] of files) {
    const output = join(destination, ...path.split('/'));
    let current;
    try { current = await readFile(output); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (current?.equals(bytes)) continue;
    await mkdir(dirname(output), { recursive: true });
    const temporary = join(staging, String(serial++));
    await writeFile(temporary, bytes);
    await rename(temporary, output);
    changed++;
  }
  async function prune(directory, prefix = '') {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      // Orca owns any generated typing/shot metadata, not the distribution build.
      if (entry.name === '.orca') continue;
      const path = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory() && [...files.keys()].some(name => name.startsWith(path + '/'))) {
        await prune(join(directory, entry.name), path);
      } else if (!files.has(path)) {
        await rm(join(directory, entry.name), { recursive: true, force: true });
        changed++;
      }
    }
  }
  await prune(destination);
  return changed;
}
const dist = join(root, 'dist');
try {
  await sync(target, vendor);
  const changed = await sync(dist, distribution);
  console.log(`Built PDF.js ${pkg.version}: dist ready (${changed} changed entries).`);
} finally {
  await rm(staging, { recursive: true, force: true });
}
