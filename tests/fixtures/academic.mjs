// Original synthetic academic manuscript. No third-party paper or personal data.
export function makeAcademicPdf({ outline = true, text = true, label = '', sharedBoundary = false, rotation = 0, references = false, revision = false, title = '' } = {}) {
  const objects = [], add = value => (objects.push(value), objects.length);
  const escape = value => value.replaceAll('\\', '\\\\').replaceAll('(', '\\(').replaceAll(')', '\\)');
  const stream = value => `<< /Length ${Buffer.byteLength(value)} >>\nstream\n${value}\nendstream`;
  const catalog = add(''), pages = add('');
  const regular = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const bold = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');
  const pageRefs = Array.from({ length: 4 }, () => add(''));
  const line = (value, y, size = 14, font = 'F1', x = 42) => `BT /${font} ${size} Tf 1 0 0 1 ${x} ${y} Tm (${escape(value)}) Tj ET`;
  const bodies = [
    [line('1 Introduction', 744, 20, 'F2'), line('Evidence supports the claim; evidence repeats.', 695),
      line('Testing evidenced results and evidence-based arguments.', 660),
      line('Jump to [1] in the references.', 600), line('Read footnote 1.', 560), line('Unavailable reference.', 520),
      line('Footnote 1. This is a local note about the main claim.', 130, 11)],
    [line('2 Methods', 744, 20, 'F2'), line('Our method evaluates evidence with a simple model.', 695),
      line('2.1 Identification', 620, 17, 'F2'), line('An instrument isolates Evidence from background variation.', 585),
      line('Figure 1. Study design and comparison groups', 480), line('y = a + b x   (1)', 365, 16),
      '0.2 0.4 0.6 rg 45 395 180 55 re f 0 0 0 rg'],
    [line('3 Results', 744, 20, 'F2'), line('evidence changes across groups; Evidence remains robust.', 695),
      line('Table 1. Main estimates', 600), line('Estimate 0.42    Standard error 0.08', 565),
      '0 0 0 RG 42 585 m 450 585 l S'],
    [line('References', 744, 20, 'F2'), line('[1] Example author. Evidence in academic research.', 680),
      line('Appendix A contains supplementary evidence.', 600)],
  ];
  if (revision) {
    bodies[0].splice(1, 1);
    bodies[2].push(line('Evidence supports the claim; evidence repeats.', 370));
  }
  if (references) {
    bodies[0].push(line('As Table 1 indicates, the estimate is positive.', 465),
      line('See Figure 1 for the study design.', 425), line('Use Equation (1) to estimate the effect.', 385),
      line('This follows Lee and Smith (2019).', 345), line('A related result appears in [1].', 305));
    bodies[1].push(line('The estimator follows Lee and Smith (2019).', 260));
    bodies[2].push(line('Previously discussed in [1, 2].', 460));
    bodies[3].splice(2, 0, line('[2] Lee, A. and Smith, B. (2019). Synthetic results.', 644),
      line('Journal of Illustrative Methods, 1, 22-34.', 625, 14, 'F1', 65));
  }
  if (sharedBoundary) bodies[2] = [line('A continuationmarker from the Methods section.', 710), line('3 Results', 490, 20, 'F2'), line('Results begin midway down this shared page.', 450)];
  for (let i = 0; i < 4; i++) {
    const content = add(stream(text ? [...bodies[i], ...(label ? [line(label, 55, 10)] : [])].join('\n') : '0.2 0.4 0.6 rg 45 395 180 55 re f'));
    const links = i === 0 && text ? '/Annots [<< /Type /Annot /Subtype /Link /Rect [42 593 265 615] /Border [0 0 0] /Dest (reference-1) >> << /Type /Annot /Subtype /Link /Rect [42 553 165 575] /Border [0 0 0] /Dest (footnote-1) >> << /Type /Annot /Subtype /Link /Rect [42 513 210 535] /Border [0 0 0] /Dest (missing-reference) >>]' : '';
    objects[pageRefs[i] - 1] = `<< /Type /Page /Parent ${pages} 0 R /MediaBox [0 0 500 800] /Rotate ${rotation} /Resources << /Font << /F1 ${regular} 0 R /F2 ${bold} 0 R >> >> /Contents ${content} 0 R ${links} >>`;
  }
  let outlineEntry = '';
  if (outline) {
    const root = add(''), entries = Array.from({ length: 4 }, () => add('')), child = add('');
    const titles = ['1 Introduction', '2 Methods', '3 Results', 'References'];
    for (let i = 0; i < 4; i++) objects[entries[i] - 1] = `<< /Title (${titles[i]}) /Parent ${root} 0 R /Dest [${pageRefs[i]} 0 R /XYZ 42 ${sharedBoundary && i === 2 ? 506 : 760} null] ${i ? `/Prev ${entries[i - 1]} 0 R` : ''} ${i < 3 ? `/Next ${entries[i + 1]} 0 R` : ''} ${i === 1 ? `/First ${child} 0 R /Last ${child} 0 R /Count 1` : ''} >>`;
    objects[child - 1] = `<< /Title (2.1 Identification) /Parent ${entries[1]} 0 R /Dest [${pageRefs[1]} 0 R /XYZ 42 636 null] >>`;
    objects[root - 1] = `<< /Type /Outlines /First ${entries[0]} 0 R /Last ${entries[3]} 0 R /Count 5 >>`;
    outlineEntry = `/Outlines ${root} 0 R`;
  }
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${pages} 0 R ${outlineEntry} /Names << /Dests << /Names [(footnote-1) [${pageRefs[0]} 0 R /XYZ 42 145 null] (reference-1) [${pageRefs[3]} 0 R /XYZ 42 696 null]] >> >> >>`;
  objects[pages - 1] = `<< /Type /Pages /Kids [${pageRefs.map(ref => `${ref} 0 R`).join(' ')}] /Count 4 >>`;
  const info = title ? ' /Info ' + add('<< /Title (' + escape(title) + ') >>') + ' 0 R' : '';
  let pdf = '%PDF-1.7\n'; const offsets = [];
  for (let i = 0; i < objects.length; i++) { offsets.push(Buffer.byteLength(pdf)); pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`; }
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R${info} >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf);
}
