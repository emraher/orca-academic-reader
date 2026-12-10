import { mkdir, rm, readFile, writeFile, readdir, rename, mkdtemp } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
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
for (const path of ['build/pdf.mjs', 'build/pdf.worker.mjs', 'web/pdf_viewer.mjs', 'web/pdf_viewer.css', 'web/images', 'cmaps', 'standard_fonts', 'wasm', 'iccs', 'LICENSE']) {
  // No PDF scripting manager is installed: omit its QuickJS runtime and licences.
  if (['web/images', 'cmaps', 'standard_fonts', 'wasm', 'iccs'].includes(path)) {
    await collect(join(source, path), path, vendor, name => !/quickjs/i.test(name));
  } else vendor.set(path, await readFile(join(source, path)));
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
