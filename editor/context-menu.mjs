import { categories, issues, chatPrompt, cleanText, markdownQuote, pageLabel, writeClipboard } from './reading-tools.mjs';
import { normalizeUnicode } from './vendor/build/pdf.mjs';
import { referenceAt } from './reference-actions.mjs';
import { mentions } from './references.mjs';

const words = new Intl.Segmenter(undefined, { granularity: 'word' });
const pageSelector = '.page[data-page-number], .previewSurface[data-page-number]';
const viewportSelector = '#viewerContainer, .previewViewport';
const elementOf = node => node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
const rectAt = (range, x, y) => [...range.getClientRects()].find(rect =>
  x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom);

function select(range) {
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
}

// A search highlight can split a single PDF.js run into several text nodes.
// Segment the whole run, then map its UTF-16 offsets back to DOM positions.
function runPosition(run, offset) {
  const walker = document.createTreeWalker(run, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (offset <= node.length) return [node, offset];
    offset -= node.length;
  }
}
function wordAt(layer, x, y) {
  // Use PDF.js's selection mode for hit testing underneath link annotations.
  const selecting = layer.classList.contains('selecting');
  layer.classList.add('selecting');
  const caret = document.caretPositionFromPoint(x, y);
  layer.classList.toggle('selecting', selecting);
  const node = caret?.offsetNode;
  if (node?.nodeType !== Node.TEXT_NODE || !layer.contains(node)) return null;
  const run = node.parentElement.closest('span:not(.highlight)');
  if (!run) return null;
  const prefix = new Range();
  prefix.selectNodeContents(run);
  prefix.setEnd(node, caret.offset);
  const index = prefix.toString().length;
  const segments = words.segment(run.textContent);
  // Chromium can place the caret on either side of the glyph under the pointer.
  for (const offset of [index, index - 1]) {
    const word = segments.containing(offset);
    if (!word?.isWordLike) continue;
    const range = new Range();
    range.setStart(...runPosition(run, word.index));
    range.setEnd(...runPosition(run, word.index + word.segment.length));
    if (rectAt(range, x, y)) return range;
  }
  return null;
}

function selectedPassage(viewport, point) {
  const selection = window.getSelection();
  if (selection.isCollapsed || !viewport.contains(selection.anchorNode) || !viewport.contains(selection.focusNode)) return null;
  const range = selection.getRangeAt(0);
  const start = elementOf(range.startContainer).closest('.textLayer');
  const end = elementOf(range.endContainer).closest('.textLayer');
  if (!start || !end) return null;
  const line = point ? rectAt(range, point.x, point.y) : range.getClientRects()[0];
  if (!line) return null;
  const first = Number(start.closest(pageSelector).dataset.pageNumber);
  const last = Number(end.closest(pageSelector).dataset.pageNumber);
  const text = normalizeUnicode(selection.toString().replaceAll('\0', ''));
  if (!text.trim()) return null;
  return { text, start, end, line, first, last, range: range.cloneRange(), pages: pageLabel(first, last) };
}

function positionMenu(menu, root, viewport, point, line) {
  const bounds = root.getBoundingClientRect();
  const width = menu.offsetWidth, height = menu.offsetHeight;
  let x = point?.x ?? (line ?? viewport.getBoundingClientRect()).left + 12;
  let y = line ? line.bottom + 3 : point?.y ?? viewport.getBoundingClientRect().top + 12;
  if (line && menu.classList.contains('quickTools')) {
    x = line.left + (line.width - width) / 2;
    if (line.top >= bounds.top + height + 6) y = line.top - height - 6;
  }
  if (line && y + height > bounds.bottom) {
    if (line.top - height - 3 >= bounds.top) y = line.top - height - 3;
    else if (line.right + width + 6 <= bounds.right) x = line.right + 6;
    else if (line.left - width - 6 >= bounds.left) x = line.left - width - 6;
  }
  menu.style.left = Math.max(0, Math.min(root.clientWidth - width, x - bounds.left)) + 'px';
  menu.style.top = Math.max(0, Math.min(root.clientHeight - height, y - bounds.top)) + 'px';
}

export function createContextMenu({ root, preferences, getPageView, onPin, onFind, onCapture, describe, onHighlight, onBookmark, onPrompt, onCitation, onReference }) {
  const lifetime = new AbortController();
  const listen = (node, type, handler, capture = false) =>
    node.addEventListener(type, handler, { capture, signal: lifetime.signal });
  const notice = document.createElement('div');
  notice.className = 'menuNotice'; notice.setAttribute('role', 'status');
  root.append(notice);
  let active = null, timer, dragStart;

  function feedback(message) {
    if (lifetime.signal.aborted) return;
    clearTimeout(timer);
    notice.textContent = message;
    timer = setTimeout(() => { notice.textContent = ''; }, 3000);
  }
  async function copy(text, message = 'Copied') {
    feedback(await writeClipboard(text) ? message : 'Copy failed. Select the text and press Cmd/Ctrl+C.');
  }
  async function webSearch(url) {
    try {
      const result = await window.orca.shell.openExternal(url);
      if (result.opened || result.reason === 'cancelled') return;
    } catch (error) {
      if (error.code === 'cancelled') return;
      if (error.code === 'invalid_params' || error.code === 'too_large') {
        feedback('Try searching for a shorter passage.');
        return;
      }
    }
    feedback('Orca could not open the search. Copy the text to search in your browser.');
  }
  function close(restoreFocus = false) {
    if (!active) return;
    const { menu, viewport } = active;
    active = null;
    menu.remove();
    if (restoreFocus) viewport.focus({ preventScroll: true });
  }
  function scholar(text) {
    const url = new URL('https://scholar.google.com/scholar');
    url.searchParams.set('q', text);
    void webSearch(url.href);
  }
  function open(event, keyboard = false, quick = false) {
    const viewport = event.target.closest(viewportSelector);
    if (!viewport || root.hasAttribute('data-region-selecting') || root.hasAttribute('data-panning') ||
        event.target.closest('input, textarea, select, button, [contenteditable=true]')) return;
    close();
    const point = keyboard || quick ? null : { x: event.clientX, y: event.clientY };
    let passage = selectedPassage(viewport, point);
    if (quick && !passage) return;
    const page = ((keyboard || quick) && passage ? passage.start : event.target).closest(pageSelector);
    const view = viewport.id === 'viewerContainer' ? getPageView(page ? Number(page.dataset.pageNumber) : undefined) : null;
    const surface = page ?? view?.div ?? viewport.querySelector('.previewSurface');
    const layer = surface?.querySelector('.textLayer');
    const pin = view?.canvas && view.pdfPage;
    const hasText = layer?.textContent.trim() && !layer.hidden && layer.style.visibility !== 'hidden';
    if (!hasText && !pin && !passage) return;
    if (!quick) { event.preventDefault(); event.stopPropagation(); }
    if (!passage && point && hasText) {
      const range = wordAt(layer, point.x, point.y);
      if (range) { select(range); passage = selectedPassage(viewport); }
    }

    const reviewing = document.getElementById('reviewMode').checked;
    const settings = preferences.state;
    let described;
    const details = () => described ??= describe(passage, true);
    const mark = (category, quick = false) => onHighlight(describe(passage, false), category, quick);
    const menu = document.createElement('div');
    menu.className = 'readerMenu'; menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', 'PDF actions');
    function add(label, action, hint) {
      const item = document.createElement('button');
      item.type = 'button'; item.tabIndex = -1; item.setAttribute('role', 'menuitem');
      item.textContent = label;
      if (hint) {
        const icon = document.createElement('span'); icon.setAttribute('aria-hidden', 'true');
        icon.textContent = hint; item.append(icon);
      }
      item.onclick = () => { close(true); action(); };
      menu.append(item); return item;
    }
    function separate() {
      const line = document.createElement('div'); line.setAttribute('role', 'separator'); menu.append(line);
    }
    function display(element, anchor) {
      root.append(element);
      active = { menu: element, viewport, left: viewport.scrollLeft, top: viewport.scrollTop };
      positionMenu(element, root, viewport, point, anchor);
    }
    function submenu(label, build) {
      const trigger = add(label, null, '›');
      trigger.setAttribute('aria-haspopup', 'menu');
      trigger.onclick = () => {
        const original = [...menu.children];
        menu.replaceChildren();
        const back = add('‹ Back', null);
        back.onclick = () => {
          menu.replaceChildren(...original); active.back = null;
          positionMenu(menu, root, viewport, point, passage.line); trigger.focus();
        };
        active.back = back;
        separate(); build();
        positionMenu(menu, root, viewport, point, passage.line);
        menu.querySelectorAll('button')[1].focus({ preventScroll: true });
      };
      return trigger;
    }
    function pageActions() {
      if (hasText) add(surface.hasAttribute('data-region') ? 'Select region text' : 'Select page text', () => {
        const range = new Range(); range.selectNodeContents(layer); select(range);
      });
      if (surface) add('Bookmark page', () => onBookmark(Number(surface.dataset.pageNumber)));
      if (pin) {
        add('Capture region…', () => onCapture(view));
        add('Pin region…', () => onPin(view));
      }
    }
    function chooseCategory() {
      return submenu(reviewing ? 'Referee comment…' : 'Highlight…', () => {
        for (const category of reviewing ? issues : categories) {
          const choice = add(category.label, () => mark(category.id));
          choice.style.setProperty('--category', category.color);
          choice.className = 'categoryChoice';
        }
      });
    }
    function fullMenu(issuePicker = false) {
      const selected = passage?.text.trim();
      const hit = referenceAt(layer, point) ?? (selected?.length < 180 && mentions(selected).find(m => m.text === selected));
      if (passage) add('Copy', () => copy(passage.text), navigator.platform.startsWith('Mac') ? '⌘C' : 'Ctrl+C');
      if (hit) add(hit.kind === 'citation' ? 'Look up citation…' : 'Preview ' + hit.text,
        () => onReference({ ...hit, layer }));
      let picker;
      if (!passage) pageActions();
      else {
        const { text, pages } = passage;
        const phrase = selected.replace(/\s+/gu, ' ');
        const commands = {
          formats: () => submenu('Copy as', () => {
            add('Copy with page number', () => copy('“' + selected + '” (' + pages + ')'));
            add('Copy clean text', () => copy(cleanText(text)));
            add('Copy as Markdown', () => copy(markdownQuote(describe(passage, false))));
            add('Quarto citation…', () => onCitation(describe(passage, false)));
          }),
          highlight: () => { picker = chooseCategory(); },
          comment: () => add('Comment', () => mark(reviewing ? 'major' : 'comment')),
          find: () => add('Find in PDF', () => onFind(phrase)),
          web: () => {
            if (typeof window.orca?.shell?.openExternal !== 'function') return;
            submenu('Web search', () => {
              add('Search Google', () => {
                const url = new URL('https://www.google.com/search');
                url.searchParams.set('q', phrase);
                void webSearch(url.href);
              }, '↗');
              add('Search Google Scholar', () => scholar(phrase), '↗');
            });
          },
          chat: () => submenu('Chat prompts', () => {
            add('Choose chat prompt…', () => onPrompt(details()));
            add('Copy prompt for chat', () => copy(chatPrompt(details()), 'Prompt copied. Paste it into chat.'));
          }),
          page: () => submenu('Page actions', pageActions),
        };
        for (const id of settings.order) {
          if (!settings.hidden.includes(id) || (issuePicker && id === 'highlight')) commands[id]();
        }
      }
      display(menu, passage?.line);
      if (issuePicker) picker.click();
      else menu.querySelector('button').focus({ preventScroll: true });
    }
    if (!quick) { fullMenu(); return; }
    const toolbar = document.createElement('div');
    toolbar.className = 'readerMenu quickTools'; toolbar.setAttribute('role', 'toolbar');
    toolbar.setAttribute('aria-label', 'Selection tools');
    function option(label, action, title) {
      const button = document.createElement('button');
      button.textContent = label; button.title = title;
      button.onclick = () => { close(); action(); };
      toolbar.append(button);
      return button;
    }
    // Leave selection and focus in the PDF until the user chooses an action.
    toolbar.onmousedown = e => e.preventDefault();
    option('Copy', () => copy(passage.text), 'Copy selected text');
    if (reviewing) option('Issue', () => fullMenu(true), 'Choose referee issue');
    else {
      const category = categories.find(c => c.id === settings.category);
      const button = option('Highlight', () => mark(category.id, true), 'Highlight as ' + category.label);
      button.classList.add('quickHighlight');
      button.style.setProperty('--category', category.color);
    }
    option('Comment', () => mark(reviewing ? 'major' : 'comment'), reviewing ? 'Add a referee comment' : 'Add a comment');
    if (settings.ask) option('Ask', () => onPrompt(details()), 'Prepare a chat prompt');
    option('•••', () => fullMenu(), 'More actions').setAttribute('aria-label', 'More actions');
    const rects = passage.range.getClientRects(), first = rects[0], last = rects[rects.length - 1];
    display(toolbar, first.top > root.getBoundingClientRect().top + 48 ? first : last);
  }

  listen(root, 'pointerdown', event => {
    dragStart = event.button === 0 && event.target.closest('.textLayer') ? event.target : null;
  });
  listen(window, 'pointercancel', () => { dragStart = null; });
  listen(window, 'pointerup', event => {
    const target = dragStart; dragStart = null;
    if (event.button !== 0 || !target?.isConnected || !document.getElementById('selectionTools').checked ||
        root.hasAttribute('data-pan-ready') || getSelection().isCollapsed) return;
    open({ target }, false, true);
  });
  listen(document, 'selectionchange', () => {
    if (active?.menu.classList.contains('quickTools') && getSelection().isCollapsed) close();
  });
  // Selection keeps focus in the originating pane. Dismiss the overlay
  // before that pane consumes Escape as a request to close the entire view.
  listen(window, 'keydown', event => {
    if (event.key !== 'Escape' || !active?.menu.classList.contains('quickTools')) return;
    event.preventDefault(); event.stopPropagation(); close(true);
  }, true);
  listen(root, 'contextmenu', event => open(event));
  listen(root, 'keydown', event => {
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) { open(event, true); return; }
    if (!active) return;
    const { menu } = active;
    if (menu.classList.contains('quickTools') && event.key !== 'Escape' && !menu.contains(event.target)) return;
    if (active.back && ['Escape', 'ArrowLeft'].includes(event.key)) {
      event.preventDefault(); active.back.click(); return;
    }
    if (event.key === 'ArrowRight' && event.target.hasAttribute('aria-haspopup')) {
      event.preventDefault(); event.target.click(); return;
    }
    if (event.key === 'Escape' || event.key === 'Tab') {
      if (event.key === 'Escape') event.preventDefault();
      close(true); return;
    }
    const items = [...menu.querySelectorAll('button')];
    const index = items.indexOf(document.activeElement);
    const next = { Home: 0, End: items.length - 1, ArrowDown: index + 1, ArrowUp: index - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    items[(next + items.length) % items.length].focus();
  });
  const dismissOutside = event => { if (active && !active.menu.contains(event.target)) close(); };
  listen(window, 'pointerdown', dismissOutside, true);
  listen(window, 'focusin', dismissOutside);
  listen(root, 'scroll', event => {
    if (event.target === active?.viewport &&
        (active.left !== event.target.scrollLeft || active.top !== event.target.scrollTop)) close();
  }, true);
  listen(window, 'blur', () => close());
  listen(window, 'resize', () => close());
  return { close, feedback, scholar, dispose() { close(); clearTimeout(timer); notice.remove(); lifetime.abort(); } };
}
