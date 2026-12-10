// Original synthetic fixtures, MIT. No third-party paper or font is embedded.
function pdf() {
  const objects = [null, null];
  const add = value => (objects.push(Buffer.isBuffer(value) ? value : Buffer.from(value)), objects.length);
  const stream = (data, fields = '') => {
    data = Buffer.isBuffer(data) ? data : Buffer.from(data);
    return add(Buffer.concat([Buffer.from(`<< /Length ${data.length} ${fields} >>\nstream\n`), data, Buffer.from('\nendstream')]));
  };
  const page = (contents, resources, size = '500 800') => add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${size}] /Resources ${resources} /Contents ${contents} 0 R >>`);
  return { add, stream, page, finish(pages) {
    objects[0] = Buffer.from('<< /Type /Catalog /Pages 2 0 R >>');
    objects[1] = Buffer.from(`<< /Type /Pages /Kids [${pages.map(n => n + ' 0 R').join(' ')}] /Count ${pages.length} >>`);
    const parts = [Buffer.from('%PDF-1.7\n')], offsets = [];
    let offset = parts[0].length;
    objects.forEach((object, i) => {
      offsets.push(offset);
      const body = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), object, Buffer.from('\nendobj\n')]);
      parts.push(body); offset += body.length;
    });
    parts.push(Buffer.from(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(n => String(n).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${offset}\n%%EOF\n`));
    return Buffer.concat(parts);
  } };
}

export function fontPdf() {
  const doc = pdf(), names = ['Helvetica', 'Helvetica-Bold', 'Helvetica-Oblique', 'Helvetica-BoldOblique',
    'Times-Roman', 'Times-Bold', 'Times-Italic', 'Times-BoldItalic', 'Courier', 'Courier-Bold', 'Courier-Oblique', 'Courier-BoldOblique', 'Symbol', 'ZapfDingbats'];
  const fonts = names.map(name => doc.add(`<< /Type /Font /Subtype /Type1 /BaseFont /${name} >>`));
  const content = names.map((_, i) => `BT /F${i} 18 Tf 40 ${750 - i * 45} Td (ABC abc 123 !?) Tj ET`).join('\n');
  return doc.finish([doc.page(doc.stream(content), `<< /Font << ${fonts.map((n, i) => `/F${i} ${n} 0 R`).join(' ')} >> >>`)]);
}

export function cjkPdf() {
  const doc = pdf();
  const descriptor = doc.add('<< /Type /FontDescriptor /FontName /HeiseiMin-W3 /Flags 6 /FontBBox [0 -200 1000 900] /Ascent 880 /Descent -120 /CapHeight 700 /StemV 80 >>');
  const descendant = doc.add(`<< /Type /Font /Subtype /CIDFontType0 /BaseFont /HeiseiMin-W3 /CIDSystemInfo << /Registry (Adobe) /Ordering (Japan1) /Supplement 6 >> /FontDescriptor ${descriptor} 0 R /DW 1000 >>`);
  const font = doc.add(`<< /Type /Font /Subtype /Type0 /BaseFont /HeiseiMin-W3 /Encoding /UniJIS-UCS2-H /DescendantFonts [${descendant} 0 R] >>`);
  return doc.finish([doc.page(doc.stream('BT /F1 28 Tf 40 700 Td <65E5672C8A9E> Tj ET'), `<< /Font << /F1 ${font} 0 R >> >>`)]);
}

// A 16x16 RGB quadrant grid encoded losslessly with Pillow/OpenJPEG 2.5.4.
// A 16x16 one-bit checkerboard encoded with Pillow's TIFF Group 4 encoder;
// only its StripOffsets/StripByteCounts payload is used. Neither is executable.
const jpx = '0000000c6a5020200d0a870a00000014667479706a703220000000006a7032200000002d6a703268000000166968647200000010000000100003070700000000000f636f6c7201000000000010000001576a703263ff4fff51002f000000000010000000100000000000000000000000100000001000000000000000000003070101070101070101ff52000c00000001000404040001ff5c00104040484850484850484850484850ff640025000143726561746564206279204f70656e4a5045472076657273696f6e20322e352e34ff90000a0000000000d30001ff93c7d40402dfcfb408071fcfb408071fcfc00a7e0053f302072b072f001bcfc0080069a7e0040069cfc01a7e00b1f8028004edb6bd447f04c232061404303c1de9cfc01408f14b5d25a7e00a0642a1836fcfc02e7e0171f8040017b11f494c854850c21f7f0f1411d9b5751663d5fb7f16b06c900530c05fcfc024172ca8893a261657ada7e0120c784d08032c09fac4cfc0327e0191f80280221905501f53642efc34080f037adb11e3f7a28c5611e17f242c4eff7fc7da0800216e07faa3ed040000d4c05bffd9';
const ccitt = '36cdbfff26acdbffff36cdbfff26acdbffff001001';

export function imagePdf(only = null) {
  const doc = pdf();
  const color = doc.stream(Buffer.from(jpx, 'hex'), '/Type /XObject /Subtype /Image /Width 16 /Height 16 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /JPXDecode');
  const scan = doc.stream(Buffer.from(ccitt, 'hex'), '/Type /XObject /Subtype /Image /Width 16 /Height 16 /ColorSpace /DeviceGray /BitsPerComponent 1 /Decode [1 0] /Filter /CCITTFaxDecode /DecodeParms << /K -1 /Columns 16 /Rows 16 >>');
  const profile = doc.stream(Buffer.alloc(128), '/N 3 /Alternate /DeviceRGB');
  const alternate = doc.stream(Buffer.from([255, 0, 0]), `/Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace [/ICCBased ${profile} 0 R] /BitsPerComponent 8`);
  const pages = [color, scan, alternate].map(image => doc.page(doc.stream('q 80 0 0 80 20 20 cm /Image Do Q'), `<< /XObject << /Image ${image} 0 R >> >>`, '120 120'));
  return doc.finish(only === null ? pages : [pages[only]]);
}
