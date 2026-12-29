// Match only evidence from this PDF. Keys are for lookup, never bibliographic IDs.
const label = String.raw`(?:[A-Za-z][.-]?)?\d+(?:[.-]\d+)*[a-z]?`;
const cross = new RegExp(String.raw`\b(figure|fig\.?|table|equation|eq\.?)\s*\(?(${label})\b\)?`, 'gi');
const surname = String.raw`[\p{Lu}][\p{L}\p{M}'’-]+`;
const authorYear = new RegExp(String.raw`(?<![\p{L}])(${surname})(?:\s+(?:and|&)\s+(${surname})|\s+et\s+al\.?)?(?:\s*,)?\s*\(?((?:18|19|20)\d\d[a-z]?)\b\)?`, 'gu');
const numbers = /\[\s*\d{1,4}(?:\s*[,;–-]\s*\d{1,4})*\s*\]/gu;
const normalize = text => text.normalize('NFKC').toLowerCase().replaceAll('’', "'");
const yearPattern = /\b(?:18|19|20)\d\d[a-z]?\b/u;
const numbered = /^\s*(?:\[(\d{1,4})\]|(\d{1,3})[.)])\s*/;
const heading = /^(?:\d+\.?\s+)?(?:references(?: cited)?|bibliography|works cited|literature cited|kaynakça)\s*:?$/iu;
const end = /^(?:appendi(?:x|ces)\b|supplementary (?:materials?|information)|acknowledg(?:e)?ments?\s*$)/i;

function groupNumbers(text) {
  const keys = new Set();
  for (const segment of text.slice(1, -1).split(/[,;]/)) {
    const [first, last = first] = segment.split(/[–-]/).map(Number);
    if (last < first || last - first > 50) continue;
    for (let n = first; n <= last; n++) keys.add('number:' + n);
  }
  return [...keys];
}

export function mentions(text) {
  const result = [];
  function add(m, keys, kind, second) {
    if (keys.length) result.push({ start: m.index, end: m.index + m[0].length, text: m[0], keys, kind, second });
  }
  for (const m of text.matchAll(cross)) {
    const kind = /^fig/i.test(m[1]) ? 'figure' : /^eq/i.test(m[1]) ? 'equation' : 'table';
    add(m, [kind + ':' + m[2].toLowerCase()], kind);
  }
  for (const m of text.matchAll(numbers)) add(m, groupNumbers(m[0]), 'citation');
  for (const m of text.matchAll(authorYear)) {
    if (/^(?:Figure|Table|Equation|Since|In|During|Year|From|Between|Until|By|For|The)$/.test(m[1])) continue;
    add(m, [normalize(m[1]) + ':' + m[3]], 'citation', m[2] && normalize(m[2]));
  }
  return result;
}

function entryStart(text) {
  const marker = numbered.exec(text);
  const body = text.slice(marker?.[0].length ?? 0);
  const year = yearPattern.exec(body.slice(0, 210));
  const name = /^([\p{Lu}][\p{L}\p{M}'’-]+)(?=[,\s])/u.exec(body);
  if (!marker && !(year && name && year.index > name[0].length)) return null;
  const keys = [];
  if (marker) keys.push('number:' + Number(marker[1] || marker[2]));
  if (name && year) keys.push(normalize(name[1]) + ':' + year[0]);
  return { keys, authors: normalize(body.slice(0, year?.index ?? 0)) };
}

export function referenceIndex({ pages, objects }) {
  const entries = [], targets = new Map(), lines = [];
  const register = (key, value) => {
    if (!targets.has(key)) targets.set(key, []);
    targets.get(key).push(value);
  };
  for (const obj of objects) {
    // Suppress leading narrative mentions. Never choose arbitrarily between
    // repeated labels (for example, a paper and an unnumbered appendix).
    if (!obj.label || obj.prose) continue;
    register(obj.kind + ':' + obj.label.toLowerCase(), obj);
  }
  let bibliography = false, last = null, lastY = 0;
  for (const page of pages) {
    for (const line of page.lines) {
      const { text, x, y } = line;
      const place = { pageNumber: page.pageNumber, x, y };
      if (heading.test(text)) { bibliography = true; last = null; continue; }
      if (end.test(text)) { bibliography = false; last = null; }
      if (!bibliography) { lines.push({ ...place, text, height: line.height }); continue; }
      if (/^\d+$/.test(text)) continue;
      const start = entryStart(text);
      if (start) {
        last = { ...place, ...start, text, kind: 'citation', links: [] };
        entries.push(last);
        for (const key of start.keys) register(key, last);
      } else if (last && last.text.length < 1600 && last.pageNumber === page.pageNumber &&
          lastY - y <= Math.max(26, line.height * 2.2) && lastY > y) {
        last.text += ' ' + text;
      } else last = null;
      lastY = y;
    }
  }
  function resolve(hit) {
    const matches = hit.keys.flatMap(key => targets.get(key) ?? []).filter(target =>
      !hit.second || target.authors?.split(/[^\p{L}\p{M}'-]+/u).includes(hit.second));
    return [...new Set(matches)];
  }
  if (!entries.length) return { entries, resolve };
  for (const [i, line] of lines.entries()) {
    const next = lines[i + 1];
    const continues = next?.pageNumber === line.pageNumber && line.y > next.y &&
      line.y - next.y <= Math.max(26, line.height * 2.2) && Math.abs(line.x - next.x) < 70;
    const text = continues ? line.text + ' ' + next.text.slice(0, 100) : line.text;
    for (const hit of mentions(text)) {
      if (hit.start >= line.text.length) continue;
      if (hit.kind !== 'citation') continue;
      // Each member of [1, 2] has its own backlink. Ambiguous author/year
      // pairs are offered for inspection but never assigned to either paper.
      for (const key of hit.keys) {
        const candidates = resolve({ ...hit, keys: [key] });
        if (candidates.length !== 1) continue;
        const target = candidates[0];
        if (target.links.at(-1) !== line) target.links.push(line);
        if (hit.end > line.text.length) line.continuation = next.text;
      }
    }
  }
  return { entries, resolve };
}
