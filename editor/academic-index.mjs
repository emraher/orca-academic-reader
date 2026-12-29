// Local, best-effort navigation hints. These never change the PDF or invent links.
const number = '(?:[A-Za-z][.\\-]?)?\\d+(?:[.\\-]\\d+)*[a-z]?';
const caption = new RegExp(`^(figure|fig\\.?|table)\\s*(${number})(?=\\b|[.:)])`, 'i');
const explicitEquation = new RegExp(`^(?:equation|eq\\.)\\s*\\(?(${number})\\)?(?=\\b|[.:\\s])`, 'i');
const equationLabel = new RegExp(`\\(\\s*(${number})\\s*\\)\\s*$`, 'i');
const math = /[=<>≤≥≈∑∫√±×÷^_]|\b(?:log|ln|sin|cos|exp)\s*\(/u;
const knownHeading = /^(?:abstract|introduction|background|related work|literature review|methods?|methodology|data(?: and .+)?|empirical (?:strategy|analysis)|identification(?: strategy)?|results|discussion|conclusions?|references|bibliography|appendi(?:x|ces)(?:\s+[A-Z0-9]+)?|acknowledg(?:e)?ments|robustness(?: checks)?|supplementary (?:material|information))$/i;
const clean = text => text.replace(/\s+/g, ' ').trim();

function checkAbort(signal) {
  if (signal?.aborted) throw signal.reason ?? new DOMException('Academic indexing cancelled.', 'AbortError');
}

function fontInfo(item, styles) {
  const style = styles[item.fontName] ?? {};
  const fontSize = Math.abs(item.height) || Math.hypot(item.transform?.[2] ?? 0, item.transform?.[3] ?? 0) || 12;
  const family = `${item.fontName ?? ''} ${style.fontFamily ?? ''}`;
  return { fontSize, bold: /bold|black|heavy|semibold|demi/i.test(family) || Number(style.fontWeight) >= 600 };
}

function makeLine(parts) {
  let text = '', right = null, sizeWeight = 0, weight = 0, boldWeight = 0;
  const names = new Map();
  for (const part of parts) {
    if (right !== null && part.x - right > part.fontSize * .12 && !/\s$/.test(text) && !/^\s/.test(part.text)) text += ' ';
    text += part.text;
    right = Math.max(right ?? part.x, part.x + part.width);
    const characters = Math.max(1, part.text.trim().length);
    sizeWeight += part.fontSize * characters;
    weight += characters;
    boldWeight += part.bold ? characters : 0;
    names.set(part.fontName, (names.get(part.fontName) ?? 0) + characters);
  }
  const first = parts[0];
  return {
    text: clean(text), x: first.x, y: first.y,
    width: Math.max(0, right - first.x), height: Math.max(...parts.map(part => part.fontSize)),
    fontSize: sizeWeight / weight,
    fontName: [...names].sort((a, b) => b[1] - a[1])[0][0],
    bold: boldWeight / weight >= .5,
  };
}

function textLines(items, styles, signal) {
  const positioned = [];
  for (let i = 0; i < items.length; i++) {
    if (i % 256 === 0) checkAbort(signal);
    const item = items[i];
    const x = item.transform?.[4], y = item.transform?.[5];
    if (!item.str.trim() || !Number.isFinite(x) || !Number.isFinite(y)) continue;
    const font = fontInfo(item, styles);
    positioned.push({ text: item.str, x, y, width: Math.max(0, Number(item.width) || 0), fontName: item.fontName ?? '', ...font });
  }
  positioned.sort((a, b) => b.y - a.y || a.x - b.x);
  const rows = [];
  for (const item of positioned) {
    // Sorted baselines mean only the last few rows can be a near match.
    const row = rows.slice(-3).find(row => Math.abs(row.y - item.y) <= Math.max(2, Math.min(row.size, item.fontSize) * .22));
    if (row) row.parts.push(item);
    else rows.push({ y: item.y, size: item.fontSize, parts: [item] });
  }
  const lines = [];
  for (const row of rows) {
    row.parts.sort((a, b) => a.x - b.x);
    let segment = [], right = null;
    for (const item of row.parts) {
      // A column gutter is not a word space. Equation labels across a gutter
      // are associated separately after retaining each column's own line.
      if (right !== null && item.x - right > Math.max(36, item.fontSize * 3)) {
        lines.push(makeLine(segment)); segment = [];
      }
      segment.push(item); right = Math.max(right ?? item.x, item.x + item.width);
    }
    if (segment.length) lines.push(makeLine(segment));
  }
  return lines.filter(line => line.text);
}

function bodySize(pages) {
  const weights = new Map();
  for (const page of pages) for (const line of page.lines) {
    const size = Math.round(line.fontSize * 2) / 2;
    weights.set(size, (weights.get(size) ?? 0) + line.text.length);
  }
  return [...weights].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 12;
}

function repeatedMarginText(pages) {
  const locations = new Map();
  for (const page of pages) for (const line of page.lines) {
    if (!page.height || (line.y > page.height * .12 && line.y < page.height * .88)) continue;
    const key = clean(line.text).toLowerCase().replace(/\b\d+\b/g, '#');
    const entry = locations.get(key) ?? new Set();
    entry.add(page.pageNumber); locations.set(key, entry);
  }
  return new Set([...locations].filter(([, pageNumbers]) => pageNumbers.size >= 2).map(([key]) => key));
}

function isRunningText(page, line, repeated) {
  return page.height && (line.y <= page.height * .12 || line.y >= page.height * .88) &&
    repeated.has(clean(line.text).toLowerCase().replace(/\b\d+\b/g, '#'));
}

function findObjects(pages, repeated) {
  const objects = [];
  for (const page of pages) {
    const seen = new Map();
    for (let lineIndex = 0; lineIndex < page.lines.length; lineIndex++) {
      const line = page.lines[lineIndex];
      if (isRunningText(page, line, repeated)) continue;
      let kind, label, target = line;
      const lead = caption.exec(line.text);
      if (lead) {
        kind = /^table$/i.test(lead[1]) ? 'table' : 'figure'; label = lead[2];
      } else if (explicitEquation.test(line.text)) {
        kind = 'equation'; label = explicitEquation.exec(line.text)[1];
      } else {
        const trailing = equationLabel.exec(line.text);
        if (!trailing) continue;
        let expression = line.text.slice(0, trailing.index).trim();
        if (!expression) {
          target = page.lines.find(candidate => candidate !== line && candidate.x < line.x &&
            Math.abs(candidate.y - line.y) <= Math.max(2, line.fontSize * .25) && math.test(candidate.text));
          expression = target?.text ?? '';
        }
        // A parenthesized prose/list/reference number is not evidence of an equation.
        if (!target || !math.test(expression) || expression.length > 160) continue;
        kind = 'equation'; label = trailing[1];
      }
      const key = `${kind}:${label?.toLowerCase()}`;
      // An explicit caption delimiter is stronger evidence than a line-leading
      // prose mention such as "Figure 1 shows ...". Prefer it on duplicate labels.
      const confidence = lead && /^[.:)\u2013\u2014-]/u.test(line.text.slice(lead[0].length).trim()) ? 2 : 1;
      const previous = seen.get(key);
      if (previous && previous.confidence >= confidence) continue;
      let title = target === line ? line.text : `${target.text} ${line.text}`;
      const following = page.lines[lineIndex + 1];
      if (lead && line.text.length <= lead[0].length + 3 && following &&
        line.y > following.y && line.y - following.y <= line.fontSize * 1.8 &&
        Math.abs(line.x - following.x) <= line.fontSize * 2 &&
        Math.abs(line.fontSize - following.fontSize) <= 1.5 && !caption.test(following.text)) {
        title += ' ' + following.text;
      }
      const leadLength = (lead ?? explicitEquation.exec(line.text))?.[0].length;
      const prose = Boolean(leadLength && /^\s+(?:shows?|reports?|provides?|displays?|presents?|depicts?|illustrates?|summari[sz]es?|is|was|gives?|contains?|for|in|above|below|we|the)\b/i.test(line.text.slice(leadLength)));
      const entry = { id: `object-${page.pageNumber}-${previous?.index ?? objects.length}`, kind, label, prose, title: title.slice(0, 220), pageNumber: page.pageNumber, x: target.x, y: target.y, inferred: true };
      if (previous) objects[previous.index] = entry;
      else objects.push(entry);
      seen.set(key, { index: previous?.index ?? objects.length - 1, confidence });
    }
  }
  return objects;
}

function findHeadings(pages, objects, repeated) {
  const body = bodySize(pages), headings = [];
  const objectLocations = new Map();
  for (const object of objects) {
    const locations = objectLocations.get(object.pageNumber) ?? [];
    locations.push(object); objectLocations.set(object.pageNumber, locations);
  }
  for (const page of pages) for (const line of page.lines) {
    const text = line.text;
    if (text.length < 3 || text.length > 110 || text.split(/\s+/).length > 16 || /[,;?!]$/.test(text)) continue;
    if (isRunningText(page, line, repeated) || caption.test(text) || explicitEquation.test(text) || math.test(text)) continue;
    if (objectLocations.get(page.pageNumber)?.some(object => Math.abs(object.y - line.y) < 2 && Math.abs(object.x - line.x) < 2)) continue;
    const sectionNumber = /^(\d+(?:\.\d+)*)\.?\s+(.+)$/.exec(text);
    const title = sectionNumber?.[2] ?? text;
    const typical = knownHeading.test(title);
    if (!typical && /[.]$/.test(text)) continue;
    const large = line.fontSize >= body * 1.18;
    const emphasis = line.bold && line.fontSize >= body * .98;
    if (!large && !emphasis && !(typical && line.fontSize >= body * .98)) continue;
    if (!typical && !large && !sectionNumber) continue;
    headings.push({ id: `heading-${page.pageNumber}-${headings.length}`, title: text, pageNumber: page.pageNumber, x: line.x, y: line.y, inferred: true, fontSize: line.fontSize, level: sectionNumber ? Math.min(3, sectionNumber[1].split('.').length) : 1 });
  }
  const sizes = [...new Set(headings.map(heading => Math.round(heading.fontSize)))].sort((a, b) => b - a);
  for (const heading of headings) {
    if (!/^\d+(?:\.\d+)*\.?\s/.test(heading.title)) heading.level = Math.min(3, sizes.indexOf(Math.round(heading.fontSize)) + 1);
    delete heading.fontSize;
  }
  return headings;
}

/** Extract one page at a time; callers decide when to expose inferred headings. */
export async function buildAcademicIndex(doc, { signal, onProgress } = {}) {
  const pages = [], failures = [];
  checkAbort(signal);
  for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber++) {
    checkAbort(signal);
    let entry = { pageNumber, text: '', lines: [], width: 0, height: 0 };
    try {
      const page = await doc.getPage(pageNumber);
      checkAbort(signal);
      const content = await page.getTextContent({ disableNormalization: true });
      checkAbort(signal);
      const items = content.items.filter(item => typeof item.str === 'string');
      const [left = 0, bottom = 0, right = 0, top = 0] = page.view ?? [];
      entry = { pageNumber, text: items.map(item => item.str).join(''), lines: textLines(items, content.styles ?? {}, signal), width: Math.abs(right - left), height: Math.abs(top - bottom) };
    } catch (error) {
      checkAbort(signal);
      failures.push({ pageNumber, message: error instanceof Error ? error.message : String(error) });
      entry.failed = true;
    }
    pages.push(entry);
    checkAbort(signal);
    onProgress?.({ completed: pageNumber, total: doc.numPages, failures: failures.length });
    checkAbort(signal);
    // Give navigation and cancellation input a chance to run on long documents.
    if (pageNumber < doc.numPages) await new Promise(resolve => setTimeout(resolve, 0));
  }
  checkAbort(signal);
  const repeated = repeatedMarginText(pages);
  const objects = findObjects(pages, repeated);
  return { pages, objects, headings: findHeadings(pages, objects, repeated), failures };
}
