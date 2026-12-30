import { categories, groups, isIssue, pageLabel } from './reading-tools.mjs';
import { selectedRects, paintMarks } from './note-marks.mjs';
import { revisionReview } from './revisions.mjs';
import { documentKey } from './preferences.mjs';

const $ = id => document.getElementById(id);
const colors = Object.fromEntries(groups.map(group => [group.id, group.color]));
function node(tag, text, className) {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  if (className) el.className = className;
  return el;
}
function button(label, action) {
  const el = node('button', label);
  el.type = 'button'; el.onclick = action; return el;
}

const notePrefix = 'reader.notes.v1.';

// A shared title is only a hint for offering a manual comparison after
// remount. Never attach notes or transfer coordinates based on metadata.
function earlierKeys(book) {
  const keys = JSON.parse(localStorage.getItem(book.revisions) ?? '[]');
  return Array.isArray(keys) ? keys.filter(key => typeof key === 'string' && key.startsWith(notePrefix) && key !== book.key) : [];
}
function indexRevision(book) {
  if (!book.revisions) return;
  try {
    const keys = earlierKeys(book);
    if (book.saved) keys.unshift(book.key);
    localStorage.setItem(book.revisions, JSON.stringify(keys.slice(0, 3)));
  } catch { /* Earlier copies remain available under their own PDF keys. */ }
}

function validNote(note, numPages) {
  const page = n => Number.isInteger(n) && n > 0 && n <= numPages;
  return note && Object.hasOwn(colors, note.category) && page(note.first) && page(note.last) &&
    note.first <= note.last && ['name', 'text', 'comment', 'section'].every(key => typeof note[key] === 'string') &&
    (note.request == null || typeof note.request === 'string') &&
    (note.anchor == null || typeof note.anchor === 'string') &&
    Array.isArray(note.parts) && note.parts.every(part => page(part.page) && Array.isArray(part.rects) &&
      part.rects.every(r => Array.isArray(r) && r.length === 4 && r.every(Number.isFinite)));
}

export function createNotes({ reveal, onJump, onExport, currentPage, feedback, signal, TextLayer, preferences, sectionAt }) {
  const list = $('noteList'), filter = $('noteFilter'), persist = $('persistNotes'), load = $('loadNotes');
  const sessions = new Map();
  let book = null, previous = null, removed = null, editing = null;
  const revisions = revisionReview({ TextLayer, sectionAt, apply(notes) {
    book.notes.push(...notes);
    setMode(false); editing = null; changed();
  } });
  const review = $('reviewMode');
  function setMode(enabled) {
    review.checked = enabled;
    filter.replaceChildren(new Option(enabled ? 'All issues' : 'All categories', ''));
    for (const { label, id } of groups) if (!enabled || isIssue(id)) filter.add(new Option(label, id));
    $('exportNotes').textContent = enabled ? 'Export report…' : 'Export…';
    $('addBookmark').hidden = enabled;
    $('reviewHint').hidden = !enabled;
  }
  setMode(false);
  review.onchange = () => { setMode(review.checked); editing = null; render(); repaint(); };

  function paint(layer) {
    if (layer?.isConnected && book) {
      paintMarks(layer, review.checked ? book.notes.filter(n => isIssue(n.category)) : book.notes, colors);
    }
  }
  function repaint() {
    for (const layer of document.querySelectorAll('#readingWorkspace .textLayer')) paint(layer);
  }
  function storageStatus(text) { $('noteStorage').textContent = text; }
  function conflict() {
    persist.checked = false; persist.disabled = true;
    storageStatus('Saved notes changed in another tab. Export your changes before closing.');
  }
  function offerSavedNotes() {
    persist.checked = false; persist.disabled = true; load.hidden = false;
    storageStatus('A local copy exists for these exact PDF bytes.');
  }
  // Other readers can save or delete this copy while this tab is idle.
  // Never replace the open notebook or reveal its contents on a storage event.
  window.addEventListener('storage', event => {
    if (!book?.key || (event.key !== null && event.key !== book.key)) return;
    try {
      const raw = localStorage.getItem(book.key);
      if (book.saved !== null) {
        if (book.saved !== raw) conflict();
      } else if (raw !== null) offerSavedNotes();
      else if (!load.hidden) {
        load.hidden = true; persist.disabled = false;
        storageStatus('Session only. Export before closing.');
      }
    } catch { storageStatus('Local storage unavailable. Export before closing.'); }
  }, { signal });
  function store() {
    if (!persist.checked || !book.key) return;
    try {
      if (localStorage.getItem(book.key) !== book.saved) {
        conflict();
        return;
      }
      const value = book.notes.length ? JSON.stringify(book.notes) : null;
      if (value) localStorage.setItem(book.key, value);
      else localStorage.removeItem(book.key);
      const wasSaved = Boolean(book.saved);
      book.saved = value;
      if (wasSaved !== Boolean(value)) indexRevision(book);
      storageStatus('Saved locally for identical copies of this PDF.');
    } catch {
      persist.checked = false;
      storageStatus('Could not save locally. Export before closing.');
    }
  }
  function changed() { store(); render(); repaint(); }

  persist.onchange = () => {
    if (persist.checked) { store(); return; }
    // Disabling autosave must not erase the last backup.
    storageStatus('Autosave off. Any previous local copy is retained.');
  };
  load.onclick = () => {
    try {
      const raw = localStorage.getItem(book.key);
      const items = JSON.parse(raw ?? '[]');
      if (!Array.isArray(items) || !items.every(n => validNote(n, book.count))) throw Error();
      book.saved = raw; book.notes.unshift(...items);
      persist.checked = true; persist.disabled = false; load.hidden = true;
      changed();
    } catch {
      storageStatus('Saved notes could not be loaded. You can still export current notes.');
    }
  };

  function add(note, quick = false) {
    if (!book) return;
    if (review.checked !== isIssue(note.category)) setMode(isIssue(note.category));
    book.notes.push(note);
    filter.value = ''; editing = quick ? null : note; removed = null;
    window.getSelection()?.removeAllRanges();
    if (quick) { changed(); return; }
    reveal(); changed();
    const field = list.querySelector('input, textarea');
    field?.focus();
    if (field?.tagName === 'INPUT') field.select();
  }
  function rememberCategory(category) {
    if (categories.some(c => c.id === category)) preferences.change('category', category);
  }
  function highlight(passage, category, quick) {
    const parts = selectedRects(passage);
    if (!parts.length) { feedback('Select the passage again to highlight it.'); return; }
    const { first, last, text, section } = passage;
    rememberCategory(category);
    add({ category, first, last, name: '', text: text.trim(), section, parts, comment: '' }, quick);
  }
  function bookmark(first) {
    const anchor = document.querySelector('#viewer .page[data-page-number="' + first + '"] .textLayer')
      ?.textContent.replace(/\s+/gu, ' ').trim().slice(0, 100);
    add({ category: 'bookmark', first, last: first, name: 'Page ' + first, anchor,
      text: '', section: '', parts: [], comment: '' });
  }

  function editFields(card, note, updateTitle) {
    if (note.category === 'bookmark') {
      const name = node('input'); name.value = note.name; name.placeholder = 'Bookmark name';
      name.setAttribute('aria-label', 'Bookmark name');
      name.oninput = () => { note.name = name.value; updateTitle(); store(); };
      card.append(name);
    } else {
      const select = node('select'); select.setAttribute('aria-label', 'Highlight category');
      for (const { label, id } of groups) {
        if (id !== 'bookmark' && isIssue(note.category) === isIssue(id)) select.add(new Option(label, id));
      }
      select.value = note.category;
      select.onchange = () => {
        note.category = select.value; rememberCategory(note.category); filter.value = '';
        card.style.setProperty('--category', colors[note.category]);
        updateTitle(); store(); repaint();
      };
      card.append(select);
    }
    const field = node('textarea');
    field.rows = 3; field.placeholder = 'Add a comment…'; field.value = note.comment;
    field.setAttribute('aria-label', 'Comment');
    field.oninput = () => { note.comment = field.value; store(); };
    card.append(field);
    if (isIssue(note.category)) {
      const request = node('textarea');
      request.rows = 2; request.placeholder = 'Requested change…'; request.value = note.request ?? '';
      request.setAttribute('aria-label', 'Requested change');
      request.oninput = () => { note.request = request.value; store(); };
      card.append(request);
    }
  }

  function render() {
    list.replaceChildren();
    $('undoRow').hidden = !removed;
    const items = (book?.notes ?? []).filter(n => !review.checked || isIssue(n.category));
    $('exportNotes').disabled = !items.length;
    $('noteCount').textContent = items.length || '';
    $('addBookmark').disabled = !book;
    if (!book) return;
    const matching = items.filter(n => !filter.value || filter.value === n.category).sort((a, b) => a.first - b.first);
    if (!matching.length) list.append(node('p', items.length ? 'No notes in this category.' : review.checked ? 'Select text and choose Comment to add a referee issue.' :
      'Right-click a passage to highlight it or add a bookmark for the current page.', 'panelHint'));
    for (const note of matching) {
      const card = node('article', '', 'noteCard'), isBookmark = note.category === 'bookmark';
      card.style.setProperty('--category', colors[note.category]);
      const page = pageLabel(note.first, note.last);
      const jump = button('', () => onJump(note));
      const updateTitle = () => {
        jump.textContent = page + ' · ' + (isBookmark ? note.name || 'Bookmark' : groups.find(g => g.id === note.category).label);
      };
      updateTitle();
      jump.className = 'noteJump'; jump.title = 'Go to passage'; card.append(jump);
      if (note.text) card.append(node('blockquote', note.text));
      if (editing === note) editFields(card, note, updateTitle);
      else {
        if (note.comment) card.append(node('p', note.comment));
        if (note.request) card.append(node('p', 'Requested change · ' + note.request));
      }
      const actions = node('div', '', 'noteActions');
      actions.append(button(editing === note ? 'Done' : 'Edit', () => {
        editing = editing === note ? null : note;
        render();
        if (editing) list.querySelector('input, textarea')?.focus();
      }), button('Remove', () => {
        removed = note; editing = null; book.notes.splice(book.notes.indexOf(note), 1); changed();
      }));
      card.append(actions); list.append(card);
    }
  }
  $('undoNote').onclick = () => {
    if (!removed) return;
    if (review.checked && !isIssue(removed.category)) setMode(false);
    book.notes.push(removed); removed = null; filter.value = ''; changed();
  };
  $('addBookmark').onclick = () => bookmark(currentPage());
  $('exportNotes').onclick = () => onExport(book.notes, book.title, review.checked);
  filter.onchange = () => { editing = null; render(); };

  function setDocument(doc, id, docSignal) {
    revisions.cancel();
    if (book) book.autosave = persist.checked;
    if (book?.key && !book.notes.length) sessions.delete(book.key);
    if (book?.notes.length) previous = book;
    const key = id && notePrefix + id;
    const prior = key && sessions.get(key);
    book = prior || { key, saved: null, notes: [], count: doc.numPages, title: '' };
    if (key) sessions.set(key, book);
    removed = editing = null;
    filter.value = ''; persist.checked = false; persist.disabled = true;
    let source = previous !== book ? previous : null;
    load.hidden = true; $('previousNotes').hidden = $('reviewPrevious').hidden = !source;
    $('reviewPrevious').onclick = () => {
      if (!source) {
        try {
          const notes = JSON.parse(localStorage.getItem(book.earlier));
          if (!Array.isArray(notes) || !notes.every(n => validNote(n, Number.MAX_SAFE_INTEGER))) throw Error();
          source = { title: book.title, notes };
          $('previousNotes').hidden = false;
        } catch {
          storageStatus('The earlier notes are unavailable.'); return;
        }
      }
      void revisions.open(doc, source, book);
    };
    $('previousNotes').onclick = () => onExport(source.notes, source.title);
    storageStatus('Session only. Export before closing.'); render();
    void doc.getMetadata().then(async metadata => {
      if (docSignal.aborted) return;
      book.title = metadata.info?.Title?.trim().slice(0, 300) ?? '';
      if (!key || book.title.length < 8 || /^untitled/i.test(book.title)) return;
      const titleKey = await documentKey(new TextEncoder().encode(book.title));
      if (!titleKey || docSignal.aborted) return;
      book.revisions = 'reader.revisions.v1.' + titleKey;
      if (persist.checked) indexRevision(book);
      if (!source && !book.notes.length && load.hidden) {
        book.earlier = earlierKeys(book).find(k => localStorage.getItem(k) !== null);
        $('reviewPrevious').hidden = !book.earlier;
      }
    }).catch(() => {});
    try {
      if (!key) throw Error();
      const raw = localStorage.getItem(key);
      if (book.saved === null && raw !== null) {
        offerSavedNotes();
      } else if (book.saved !== raw) {
        conflict();
      } else {
        persist.disabled = false;
        if (prior?.autosave) { persist.checked = true; store(); }
      }
    } catch { storageStatus('Local storage unavailable. Export before closing.'); }
  }
  signal.addEventListener('abort', () => {
    $('reviewPrevious').onclick = $('previousNotes').onclick = null;
    revisions.cancel(); sessions.clear(); book = previous = null; render();
  }, { once: true });
  return { highlight, bookmark, setDocument, paint, get title() { return book?.title ?? ''; } };
}
