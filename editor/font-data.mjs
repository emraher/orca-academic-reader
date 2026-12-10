// WOFF 1 stores the same SFNT font tables in a web-font container. Our build
// uses uncompressed tables and preserves their original layout, so PDF.js can
// read an exact reconstruction of its pinned TrueType font input.
export function woffToSfnt(bytes) {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 44 || data.getUint32(0) !== 0x774f4646 || data.getUint32(8) !== bytes.length) throw new Error('Invalid WOFF font.');
  const count = data.getUint16(12), directoryEnd = 44 + count * 20;
  const size = data.getUint32(16), delta = directoryEnd - (12 + count * 16);
  if (!count || directoryEnd > bytes.length || size !== bytes.length - delta) throw new Error('Unsupported WOFF font layout.');
  const result = new Uint8Array(size), sfnt = new DataView(result.buffer);
  sfnt.setUint32(0, data.getUint32(4)); sfnt.setUint16(4, count);
  const power = 2 ** Math.floor(Math.log2(count));
  sfnt.setUint16(6, power * 16); sfnt.setUint16(8, Math.log2(power)); sfnt.setUint16(10, count * 16 - power * 16);
  for (let i = 0; i < count; i++) {
    const input = 44 + i * 20, output = 12 + i * 16;
    const offset = data.getUint32(input + 4), length = data.getUint32(input + 12);
    if (data.getUint32(input + 8) !== length || offset < directoryEnd || offset + length > bytes.length) throw new Error('Unsupported WOFF font table.');
    sfnt.setUint32(output, data.getUint32(input)); sfnt.setUint32(output + 4, data.getUint32(input + 16));
    sfnt.setUint32(output + 8, offset - delta); sfnt.setUint32(output + 12, length);
  }
  result.set(bytes.subarray(directoryEnd), 12 + count * 16);
  return result;
}

export function cffTable(bytes) {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0; i < data.getUint16(4); i++) {
    const table = 12 + i * 16;
    if (data.getUint32(table) !== 0x43464620) continue;
    const offset = data.getUint32(table + 8), length = data.getUint32(table + 12);
    if (offset + length > bytes.length) throw new Error('Invalid CFF font table.');
    return bytes.subarray(offset, offset + length);
  }
  throw new Error('Missing CFF font table.');
}

export class ReaderBinaryDataFactory {
  constructor({ cMapUrl, standardFontDataUrl }) {
    this.cMapUrl = cMapUrl; this.standardFontDataUrl = standardFontDataUrl;
  }
  async fetch({ kind, filename }) {
    if (kind === 'cMapUrl' && /^[\w-]+$/.test(filename)) {
      return new Uint8Array(await (await this.response(this.cMapUrl + filename)).arrayBuffer());
    }
    if (kind !== 'standardFontDataUrl' || !/^[\w-]+\.(ttf|pfb)$/.test(filename)) throw new Error('Unsupported PDF support asset.');
    const file = filename.replace(/\.(ttf|pfb)$/, '.woff');
    const bytes = new Uint8Array(await (await this.response(this.standardFontDataUrl + file)).arrayBuffer());
    const sfnt = woffToSfnt(bytes);
    return filename.endsWith('.ttf') ? sfnt : cffTable(sfnt);
  }
  async response(url) {
    const response = await fetch(url);
    if (!response.ok) throw new Error('PDF support asset unavailable: ' + response.status);
    return response;
  }
}
