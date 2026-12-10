import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export async function pdfjsBuildInternals(source) {
  // Build/test only: use the pinned upstream parser to translate its own CMaps.
  // Production ships the original worker unchanged, without these extra exports.
  const worker = await readFile(source + '/build/pdf.worker.mjs', 'utf8');
  const temporary = await mkdtemp(join(tmpdir(), 'reader-pdfjs-assets-'));
  // Upstream's name-table builder uses this new Math method for byte lengths.
  // Older Node releases need an exact integer-only fallback, scoped here.
  const shim = `const Math = Object.create(globalThis.Math);
const Map = globalThis.Map.prototype.getOrInsertComputed ? globalThis.Map : class extends globalThis.Map {
  getOrInsertComputed(key, compute) {
    if (this.has(key)) return this.get(key);
    const value = compute(key); this.set(key, value); return value;
  }
};
Math.sumPrecise ??= values => {
  let total = 0;
  for (const value of values) {
    if (!Number.isSafeInteger(value) || value < 0) throw new Error('Expected asset byte length');
    total += value;
  }
  if (!Number.isSafeInteger(total)) throw new Error('Asset size overflow');
  return total;
};\n`;
  try {
    const path = join(temporary, 'pdfjs-assets.mjs');
    await writeFile(path, shim + worker + '\nexport { BinaryCMapReader, CMapFactory, Name, CFFParser, Stream, Font, getGlyphsUnicode };\n');
    return await import(pathToFileURL(path).href);
  } finally { await rm(temporary, { recursive: true, force: true }); }
}

export async function textCMap(bytes, name, BinaryCMapReader) {
  const lines = [], ranges = [];
  let operation = '', rows = [], parent = null, hasBf = false;
  const hex = (number, length) => number.toString(16).padStart(length * 2, '0');
  const pair = (low, high, length = Math.max(1, Math.ceil(high.toString(16).length / 2))) => `<${hex(low, length)}> <${hex(high, length)}>`;
  const string = value => '<' + [...value].map(c => hex(c.charCodeAt(0), 1)).join('') + '>';
  function flush() {
    if (rows.length) lines.push(`${rows.length} begin${operation}`, ...rows, `end${operation}`);
    rows = [];
  }
  function add(op, row) {
    if (op !== operation || rows.length === 100) flush();
    operation = op; rows.push(row);
  }
  const map = {
    vertical: false,
    addCodespaceRange(length, low, high) { ranges.push(pair(low, high, length)); },
    mapOne(src, dst) {
      if (typeof dst === 'string') { hasBf = true; add('bfchar', `<${hex(src, 2)}> ${string(dst)}`); }
      else add('cidchar', `<${hex(src, Math.max(1, Math.ceil(src.toString(16).length / 2)))}> ${dst}`);
    },
    mapCidRange(low, high, dst) { add('cidrange', `${pair(low, high)} ${dst}`); },
    mapBfRange(low, high, dst) { hasBf = true; add('bfrange', `${pair(low, high, 2)} ${string(dst)}`); },
  };
  await new BinaryCMapReader().process(bytes, map, use => { parent = use; return map; });
  flush();
  return Buffer.from([
    '%!PS-Adobe-3.0 Resource-CMap',
    `% ${name}: lossless text conversion from pdfjs-dist; see LICENSE.`,
    'begincmap', `/CMapName /${name} def`, `/CMapType ${hasBf ? 2 : 1} def`, `/WMode ${map.vertical ? 1 : 0} def`,
    ...(parent ? [`/${parent} usecmap`] : []),
    `${ranges.length} begincodespacerange`, ...ranges, 'endcodespacerange', ...lines, 'endcmap', '',
  ].join('\n'));
}

export function sfntToWoff(input) {
  const raw = Buffer.from(input), count = raw.readUInt16BE(4);
  const sfntDirectoryEnd = 12 + count * 16, woffDirectoryEnd = 44 + count * 20;
  const delta = woffDirectoryEnd - sfntDirectoryEnd;
  const output = Buffer.alloc(raw.length + delta);
  output.write('wOFF', 0, 'ascii'); raw.copy(output, 4, 0, 4);
  output.writeUInt32BE(output.length, 8); output.writeUInt16BE(count, 12);
  output.writeUInt32BE(raw.length, 16); output.writeUInt16BE(1, 20);
  for (let i = 0; i < count; i++) {
    const original = 12 + i * 16, entry = 44 + i * 20;
    const offset = raw.readUInt32BE(original + 8), length = raw.readUInt32BE(original + 12);
    if (offset < sfntDirectoryEnd || offset + length > raw.length) throw new Error('Invalid SFNT table.');
    raw.copy(output, entry, original, original + 4);
    output.writeUInt32BE(offset + delta, entry + 4);
    output.writeUInt32BE(length, entry + 8); output.writeUInt32BE(length, entry + 12);
    raw.copy(output, entry + 16, original + 4, original + 8);
  }
  raw.copy(output, woffDirectoryEnd, sfntDirectoryEnd);
  return output;
}

export function cffToWoff(input, name, { CFFParser, Stream, Font, getGlyphsUnicode }) {
  // PDF.js's Foxit .pfb inputs are actually bare CFF programs. Wrap those exact
  // bytes in a complete OpenType web font using the upstream table builder.
  const properties = { loadedName: name, cssFontInfo: {}, firstChar: 0, lastChar: 255 };
  const cff = new CFFParser(new Stream(input), properties, false).parse();
  properties.bbox = cff.topDict.getByName('FontBBox');
  properties.fontMatrix = cff.topDict.getByName('FontMatrix');
  properties.ascent = properties.bbox[3]; properties.descent = properties.bbox[1];
  properties.capHeight = properties.ascent; properties.xHeight = properties.ascent / 2;
  properties.italicAngle = cff.topDict.getByName('ItalicAngle');
  const glyphs = getGlyphsUnicode(), mapping = new Map();
  cff.charset.charset.forEach((glyph, id) => { if (id) mapping.set(glyphs[glyph] ?? 0xe000 + id, id); });
  const font = { data: input, cff, numGlyphs: cff.charStrings.count, getGlyphMapping: () => mapping };
  const sfnt = Font.prototype.convert.call({}, name, font, properties);
  return sfntToWoff(sfnt);
}
