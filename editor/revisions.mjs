import { selectedRects } from './note-marks.mjs';

const $ = id => document.getElementById(id);
const compact = text => text.normalize('NFKC').replace(/[\s\u00ad\u200b]/gu, '');
const pageText = content => compact(content.items.map(item => item.str ?? '').join(''));

export function locateQuote(pages, note) {
  if (note.last !== note.first) return { reason: 'Passage spans multiple pages' };
  const quote = compact(note.category === 'bookmark' ? note.anchor ?? '' : note.text);
  if (quote.length < 8) return { reason: 'Too little text to identify the passage' };
  let found;
  for (const [i, text] of pages.entries()) {
    const at = text.indexOf(quote);
    if (at < 0) continue;
    if (found || text.indexOf(quote, at + 1) !== -1) return { reason: 'Several possible matches' };
    found = { page: i + 1, quote };
  }
  return found ?? { reason: 'Passage changed or missing' };
}

// DOM and PDF offsets can differ around ligatures, line breaks and spaces.
// Map the compact quote back to actual text nodes on the new page.
function rangeFor(layer, quote) {
  const text = compact(layer.textContent);
  const start = text.indexOf(quote), end = start + quote.length;
  if (start < 0 || text.indexOf(quote, start + 1) !== -1) return null;
  const walk = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
  const range = new Range();
  let offset = 0;
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    let index = 0;
    for (const char of node.data) {
      const size = compact(char).length;
      if (offset === start && size) range.setStart(node, index);
      index += char.length;
      offset += size;
      if (offset === end) {
        range.setEnd(node, index);
        return compact(range.toString()) === quote ? range : null;
      }
    }
  }
  return null;
}

// Recompute rectangles using a temporary PDF.js text layer. Old coordinates
// are never reused, even for passages that stayed on the same page.
async function measurePage(doc, pageNumber, matches, TextLayer, signal) {
  const page = await doc.getPage(pageNumber);
  const content = await page.getTextContent();
  signal.throwIfAborted();
  const viewport = page.getViewport({ scale: 1 });
  const frame = document.createElement('div'), layer = document.createElement('div');
  frame.className = 'previewTextOffset'; layer.className = 'textLayer';
  frame.dataset.pageNumber = pageNumber; frame.setAttribute('aria-hidden', 'true');
  Object.assign(frame.style, { position: 'fixed', top: '0', left: '0', visibility: 'hidden',
    width: viewport.width + 'px', height: viewport.height + 'px', pointerEvents: 'none' });
  frame.style.setProperty('--total-scale-factor', viewport.scale * viewport.userUnit);
  frame.style.setProperty('--scale-round-x', '1px'); frame.style.setProperty('--scale-round-y', '1px');
  frame.append(layer); document.body.append(frame);
  try {
    await new TextLayer({ container: layer, viewport, textContentSource: content }).render();
    signal.throwIfAborted();
    for (const match of matches) {
      const range = rangeFor(layer, match.quote);
      const parts = range && selectedRects({ range, start: layer, end: layer });
      if (parts?.length) match.parts = parts;
      else match.reason = 'Could not locate the text on the page';
    }
  } finally { frame.remove(); }
}

export function revisionReview({ TextLayer, apply, sectionAt }) {
  const dialog = $('revisionDialog'), list = $('revisionList'), submit = $('applyRevision');
  const status = $('revisionStatus');
  let scan;
  function clear() {
    scan?.abort(); scan = null;
    list.replaceChildren(); submit.onclick = null;
  }
  function cancel() { clear(); dialog.close(); }
  $('cancelRevision').onclick = cancel;
  dialog.onclose = () => { if (!dialog.open) clear(); };
  async function open(doc, source, current) {
    clear();
    scan = new AbortController();
    const { signal } = scan;
    submit.disabled = true; status.textContent = 'Checking the new PDF…'; dialog.showModal();
    try {
      const pages = [];
      for (let i = 1; i <= doc.numPages; i++) {
        signal.throwIfAborted();
        status.textContent = 'Checking page ' + i + ' of ' + doc.numPages + '…';
        const page = await doc.getPage(i);
        pages.push(pageText(await page.getTextContent()));
        if (i % 5 === 0) await new Promise(resolve => setTimeout(resolve, 0));
      }
      signal.throwIfAborted();
      const results = source.notes.map(note => ({ note, ...locateQuote(pages, note) }));
      const byPage = new Map();
      for (const match of results) {
        if (!match.page) continue;
        if (match.note.category === 'bookmark') { match.parts = []; continue; }
        if (!byPage.has(match.page)) byPage.set(match.page, []);
        byPage.get(match.page).push(match);
      }
      for (const [page, matches] of byPage) {
        await measurePage(doc, page, matches, TextLayer, signal);
        signal.throwIfAborted();
      }
      const choices = [];
      function selected() { return choices.filter(choice => choice.input.checked); }
      function refresh() { submit.disabled = !selected().length; }
      for (const result of results) {
        const { note, page, parts } = result;
        const name = note.category === 'bookmark' && note.name === 'Page ' + note.first ? 'Page ' + page : note.name;
        const duplicate = current.notes.some(n => n.first === page && n.text === note.text && n.category === note.category &&
          n.name === name && n.comment === note.comment && n.request === note.request);
        const row = document.createElement('label'), input = document.createElement('input');
        const text = document.createElement('span'), hint = document.createElement('small');
        input.type = 'checkbox'; input.disabled = duplicate || !!result.reason;
        input.checked = !input.disabled; input.onchange = refresh;
        text.textContent = note.name || note.text;
        hint.textContent = 'p. ' + note.first + ' · ' + (duplicate ? 'Already present' : result.reason ?? 'Found on p. ' + page);
        if (note.comment) hint.textContent += ' · ' + note.comment;
        text.append(hint); row.append(input, text); list.append(row);
        if (input.disabled) continue;
        const moved = { ...note, name, first: page, last: page, parts, section: sectionAt(page, parts) };
        choices.push({ input, moved });
      }
      status.textContent = 'Check that these notes belong to this revision. Only unique matches can be copied. The earlier set stays intact.';
      submit.onclick = () => {
        const notes = selected().map(c => c.moved);
        cancel(); apply(notes);
      };
      refresh();
    } catch {
      if (!signal.aborted) status.textContent = 'Could not verify all pages. Export the earlier notes to review them.';
    }
  }
  return { open, cancel };
}
