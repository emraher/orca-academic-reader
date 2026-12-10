#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { closeSync, copyFileSync, existsSync, lstatSync, openSync, readSync, realpathSync, renameSync, rmSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export function renderPdf(input) {
  const extension = extname(input);
  if (extension.toLowerCase() !== '.qmd') throw new Error('Expected a .qmd file.');
  const directory = realpathSync(dirname(resolve(input)));
  const source = join(directory, basename(input));
  const output = join(directory, basename(input, extension) + '.pdf');

  // Quarto projects can redirect or clean output and run project hooks. This
  // command relies on the output paths of a standalone document.
  for (let parent = directory; ; parent = dirname(parent)) {
    if (['_quarto.yml', '_quarto.yaml'].some(name => existsSync(join(parent, name)))) {
      throw new Error('This command supports standalone .qmd files only. Found a Quarto project configuration in ' + parent);
    }
    if (parent === dirname(parent)) break;
  }
  if (lstatSync(output, { throwIfNoEntry: false })?.isSymbolicLink()) {
    throw new Error('The output PDF is a symbolic link. Use a regular file for the Orca preview.');
  }

  // LaTeX writes intermediate PDFs under the input basename, even with
  // --output. A sibling source keeps relative inputs resolving as usual.
  const name = `orca-quarto-${randomUUID()}`;
  const stagedSource = join(directory, name + '.qmd');
  const stagedPdf = join(directory, name + '.pdf');
  try {
    copyFileSync(source, stagedSource);
    const result = spawnSync('quarto', ['render', basename(stagedSource), '--to', 'pdf', '--output', basename(stagedPdf)], {
      cwd: directory, stdio: 'inherit',
    });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(`Quarto exited with ${result.signal ?? `status ${result.status}`}.`);
    const header = Buffer.alloc(5);
    const fd = openSync(stagedPdf, 'r');
    try {
      if (readSync(fd, header) !== header.length || header.toString('ascii') !== '%PDF-') {
        throw new Error('Quarto did not produce a PDF.');
      }
    } finally { closeSync(fd); }
    // Both files are in the same directory. Orca sees one replacement of the
    // PDF that is already open, without a gap or partially written bytes.
    renameSync(stagedPdf, output);
    return output;
  } finally {
    for (const suffix of ['.qmd', '.pdf', '.tex', '.md', '.log', '.aux', '.toc', '_files']) {
      rmSync(join(directory, name + suffix), { force: true, recursive: suffix === '_files' });
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const args = process.argv.slice(2);
    const usage = 'Usage: node scripts/render-pdf.mjs <document.qmd>';
    if (args.length === 1 && ['--help', '-h'].includes(args[0])) console.log(usage);
    else if (args.length !== 1) throw new Error(usage);
    else console.log(`Published ${renderPdf(args[0])}`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
