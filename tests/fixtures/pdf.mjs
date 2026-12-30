// Original synthetic fixtures, covered by the repository MIT licence. No manuscript data.
export function makePdf({ pages = 3, outline = true, text = true, label = 'Academic reader fixture', tables = false } = {}) {
  const objects = [];
  const add = value => { objects.push(value); return objects.length; };
  const stream = value => `<< /Length ${Buffer.byteLength(value)} >>\nstream\n${value}\nendstream`;
  const catalog = add('');
  const tree = add('');
  const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const refs = [];
  for (let i = 1; i <= pages; i++) {
    const content = text ? `BT /F1 20 Tf 50 730 Td (${label}) Tj 0 -35 Td /F1 14 Tf (Page ${i}: energy = mass x c^2) Tj 0 -45 Td (Searchable evidence and repeated evidence.) Tj 0 -80 Td (Jump to references) Tj 0 -40 Td (External website - blocked) Tj ET\n0.2 0.4 0.7 rg 50 250 180 90 re f\n0 0 0 RG 50 200 m 400 200 l 400 160 l 50 160 l h S` : '0.2 0.4 0.7 rg 50 250 180 90 re f';
    const contents = add(stream(tables ? appendixTable(i) : content));
    refs.push(add(`<< /Type /Page /Parent ${tree} 0 R /MediaBox [0 0 500 800] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${contents} 0 R ${i === 1 && pages >= 3 ? '/Annots [<< /Type /Annot /Subtype /Link /Rect [50 555 230 585] /Border [0 0 0] /Dest (references) >> << /Type /Annot /Subtype /Link /Rect [50 515 290 545] /Border [0 0 0] /A << /S /URI /URI (https://example.com/) >> >>]' : ''} >>`));
  }
  let outlines = '';
  if (outline && pages >= 3) {
    const root = add('');
    const parent = add('');
    const child = add(`<< /Title (References) /Parent ${parent} 0 R /Dest (references) >>`);
    objects[parent - 1] = `<< /Title (Results) /Parent ${root} 0 R /Dest [${refs[1]} 0 R /XYZ 0 650 null] /First ${child} 0 R /Last ${child} 0 R /Count 1 >>`;
    objects[root - 1] = `<< /Type /Outlines /First ${parent} 0 R /Last ${parent} 0 R /Count 2 >>`;
    outlines = `/Outlines ${root} 0 R`;
  }
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${tree} 0 R ${outlines} ${pages >= 3 ? `/Names << /Dests << /Names [(references) [${refs[2]} 0 R /XYZ 0 450 null]] >> >>` : ''} >>`;
  objects[tree - 1] = `<< /Type /Pages /Kids [${refs.map(n => `${n} 0 R`).join(' ')}] /Count ${pages} >>`;
  let pdf = '%PDF-1.7\n';
  const offsets = [0];
  let xref = Buffer.byteLength(pdf);
  objects.forEach((value, i) => {
    offsets.push(xref);
    const body = `${i + 1} 0 obj\n${value}\nendobj\n`;
    pdf += body; xref += Buffer.byteLength(body);
  });
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.slice(1).map(n => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf);
}

// Separately positioned cells exercise the text layer on dense appendices.
function appendixTable(page) {
  const rows = [`BT /F1 14 Tf 32 753 Td (Table A${page}. Estimates by group) Tj ET`,
    '0.5 w 32 741 m 468 741 l S', 'BT /F1 9 Tf'];
  for (let i = 0; i < 48; i++) {
    const y = 725 - i * 14;
    rows.push(`1 0 0 1 32 ${y} Tm (Group ${i + 1}) Tj`);
    for (let col = 0; col < 8; col++) {
      const value = ((page * (col + 1) - i) / 1000).toFixed(3);
      rows.push(`1 0 0 1 ${96 + col * 47} ${y} Tm (${value}) Tj`);
    }
  }
  rows.push('ET', '32 57 m 468 57 l S', `BT /F1 9 Tf 32 38 Td (Synthetic appendix - page ${page}) Tj ET`);
  return rows.join('\n');
}
