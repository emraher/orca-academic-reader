import { mentions } from './references.mjs';
import { writeClipboard } from './reading-tools.mjs';

const $ = id => document.getElementById(id);

// PDF.js can split a label across runs, and a Find match can split a run
// into text nodes. Use the caret in the existing layer without rewriting it.
export function referenceAt(layer, point) {
  if (!layer || !point) return null;
  const selecting = layer.classList.contains('selecting');
  layer.classList.add('selecting');
  const caret = document.caretPositionFromPoint(point.x, point.y);
  layer.classList.toggle('selecting', selecting);
  const node = caret?.offsetNode;
  if (node?.nodeType !== Node.TEXT_NODE || !layer.contains(node)) return null;
  const run = node.parentElement.closest('span:not(.highlight)');
  if (!run) return null;
  const box = run.getBoundingClientRect();
  if (point.x < box.left || point.x > box.right || point.y < box.top || point.y > box.bottom) return null;
  const prefix = new Range();
  prefix.selectNodeContents(run); prefix.setEnd(node, caret.offset);
  const runs = [...layer.querySelectorAll('span[role="presentation"]')];
  const index = runs.indexOf(run);
  const before = index > 0 ? runs.slice(Math.max(0, index - 5), index).map(s => s.textContent + ' ').join('') : '';
  const after = index >= 0 ? runs.slice(index + 1, index + 6).map(s => ' ' + s.textContent).join('') : '';
  const offset = before.length + prefix.toString().length;
  const hit = mentions(before + run.textContent + after).find(m => m.start <= offset && m.end >= offset);
  return hit && { ...hit, layer, point, pageNumber: Number(layer.closest('[data-page-number]').dataset.pageNumber) };
}

function destination(target) {
  // Figures often have captions below the graphic. Leave extra space above.
  return [target.pageNumber - 1, { name: 'XYZ' }, Math.max(0, target.x - 12),
    target.y + (target.kind === 'figure' ? 175 : 28), null];
}

export function createReferenceActions({ getIndex, getPage, previews, jump, feedback, searchScholar }) {
  const dialog = $('referenceDialog'), list = $('referenceList');
  let revision = 0;
  function reset() {
    revision++;
    dialog.close(); list.replaceChildren();
  }
  $('closeReferences').onclick = reset;
  dialog.addEventListener('close', () => { if (!dialog.open) list.replaceChildren(); });

  function render(entries) {
    list.replaceChildren();
    $('referenceStatus').textContent = entries.length > 1 ? 'Multiple possible matches. Verify the source before using it.' :
      'Inferred from PDF text. Verify the entry and cited passages.';
    for (const item of entries) {
      const card = document.createElement('article');
      const excerpt = document.createElement('p');
      excerpt.textContent = item.text ?? item.title;
      const actions = document.createElement('div');
      actions.className = 'referenceActions';
      const action = (label, fn) => {
        const button = document.createElement('button');
        button.textContent = label; button.onclick = fn; actions.append(button);
      };
      const go = place => { reset(); jump({ pageNumber: place.pageNumber, left: place.x - 12, top: place.y + 24 }); };
      action('Go to p. ' + item.pageNumber, () => go(item));
      action('Preview', () => { reset(); void previews.peek(destination(item), { title: 'Inferred ' + item.kind }); });
      if (item.kind === 'citation') {
        action('Copy reference', async () => {
          const token = revision, ok = await writeClipboard(item.text);
          if (token === revision) $('referenceStatus').textContent = ok ? 'Reference copied.' : 'Select the reference and press Cmd/Ctrl+C.';
        });
        if (typeof window.orca?.shell?.openExternal === 'function') action('Google Scholar ↗', () => {
          reset(); searchScholar(item.text);
        });
      }
      card.append(excerpt, actions);
      if (item.links) {
        const heading = document.createElement('h3');
        heading.textContent = 'Cited in this paper (' + item.links.length + ')';
        card.append(heading);
        for (const place of item.links) {
          const button = document.createElement('button');
          button.className = 'navEntry';
          button.textContent = 'p. ' + place.pageNumber + ' · ' + place.text + (place.continuation ? ' ' + place.continuation : '');
          button.onclick = () => go(place);
          card.append(button);
        }
      }
      list.append(card);
    }
    dialog.showModal();
    dialog.scrollTop = 0;
  }

  async function resolve(hit) {
    const index = await getIndex();
    if (!index || !hit.layer?.isConnected) return [];
    return index.references.resolve(hit);
  }

  async function open(hit) {
    const token = ++revision;
    feedback('Looking up reference…');
    const entries = await resolve(hit);
    if (token !== revision) return;
    if (!entries.length) { feedback('No matching entry detected in this PDF.'); return; }
    feedback('');
    if (entries.length === 1 && hit.kind !== 'citation') {
      void previews.peek(destination(entries[0]), { title: 'Inferred ' + hit.kind });
    } else render(entries);
  }

  async function hover(hit) {
    if (hit.keys.length !== 1) return;
    const matches = await resolve(hit);
    if (matches.length !== 1) return;
    const target = matches[0];
    if (target.pageNumber === hit.pageNumber) {
      const view = getPage(hit.pageNumber), box = hit.layer.getBoundingClientRect();
      if (!view?.viewport) return;
      const [, y] = view.viewport.convertToPdfPoint(hit.point.x - box.x, hit.point.y - box.y);
      if (Math.abs(y - target.y) < 22) return;
    }
    return { dest: destination(target), title: 'Inferred ' + target.kind };
  }
  return { render, open, hover, reset };
}
