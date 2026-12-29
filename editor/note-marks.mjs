// Coordinates are fractions of the entire, rotated page. In a crop the
// full-size offset element sits behind the clipped preview window.
function frame(layer) {
  return layer.closest('.previewTextOffset, .page');
}
function fraction(box, rect) {
  return [(rect.left - box.left) / box.width, (rect.top - box.top) / box.height,
    rect.width / box.width, rect.height / box.height].map(n => Math.round(n * 1e6) / 1e6);
}

// Range.getClientRects() also returns the bounding boxes of selected containers.
// Walking text nodes avoids highlighting the entire middle page of a selection.
export function selectedRects({ range, start, end }) {
  const layers = start === end ? [start] : start.closest('#viewer').querySelectorAll('.textLayer');
  const parts = [];
  for (const layer of layers) {
    if (!range.intersectsNode(layer)) continue;
    const box = frame(layer).getBoundingClientRect();
    if (!box.width || !box.height) continue;
    const nodes = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
    const slice = new Range(), rects = [];
    for (let node = nodes.nextNode(); node; node = nodes.nextNode()) {
      if (!range.intersectsNode(node) || !node.length) continue;
      slice.setStart(node, node === range.startContainer ? range.startOffset : 0);
      slice.setEnd(node, node === range.endContainer ? range.endOffset : node.length);
      for (const rect of slice.getClientRects()) {
        if (rect.width && rect.height) rects.push(fraction(box, rect));
      }
    }
    if (rects.length) parts.push({ page: Number(layer.closest('[data-page-number]').dataset.pageNumber), rects });
  }
  return parts;
}

export function describePassage(passage, view, title, sectionAt, context) {
  const { range, start, end, first } = passage;
  const box = frame(start).getBoundingClientRect();
  const [x, y] = fraction(box, range.getClientRects()[0]);
  const top = view?.viewport?.convertToPdfPoint(x * view.viewport.width, y * view.viewport.height)[1];
  const source = { ...passage, title, section: sectionAt(first, top)?.title ?? '' };
  if (!context) return source;
  const prefix = new Range(), suffix = new Range();
  prefix.selectNodeContents(start); prefix.setEnd(range.startContainer, range.startOffset);
  suffix.selectNodeContents(end); suffix.setStart(range.endContainer, range.endOffset);
  // Preserve line boundaries between absolutely positioned PDF text runs.
  const nearby = fragment => Array.from(fragment.cloneContents().childNodes, node => node.textContent)
    .join(' ').replace(/\s+/gu, ' ').trim();
  return { ...source, before: nearby(prefix).slice(-360), after: nearby(suffix).slice(0, 360) };
}

export function paintMarks(layer, notes, colors) {
  const parent = frame(layer);
  parent.querySelector(':scope > .noteMarks')?.remove();
  const page = Number(layer.closest('[data-page-number]').dataset.pageNumber);
  const overlay = document.createElement('div');
  overlay.className = 'noteMarks'; overlay.setAttribute('aria-hidden', 'true');
  for (const note of notes) {
    const part = note.parts.find(item => item.page === page);
    if (!part) continue;
    for (const [x, y, w, h] of part.rects) {
      const mark = document.createElement('i');
      Object.assign(mark.style, { left: x * 100 + '%', top: y * 100 + '%', width: w * 100 + '%',
        height: h * 100 + '%', backgroundColor: colors[note.category] });
      overlay.append(mark);
    }
  }
  if (overlay.childElementCount) parent.append(overlay);
}
