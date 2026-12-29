import { buildAcademicIndex } from './academic-index.mjs';
import { referenceIndex } from './references.mjs';
import { resolvePreviewDestination } from './previews.mjs';
import { searchExcerpt } from './search.mjs';

const $ = id => document.getElementById(id);
const node = (tag, text, className) => {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
};

export function createNavigation({ onJump, onDestination, onSearch, onResult, onError, onReference }) {
  const lifetime = new AbortController();
  const listen = (id, event, callback) => $(id).addEventListener(event, callback, { signal: lifetime.signal });
  const panels = { outline: 'outlinePanel', thumb: 'thumbs', objects: 'objectsPanel', search: 'searchPanel', notes: 'notesPanel' };
  let doc = null, signal = null, epoch = 0, tab = 'outline', pageNumber = 1, top = null;
  let tree = [], flat = [], active = null, index = null, indexPromise = null;
  let collapsed = new Set(), query = '', finder = null, resultLimit = 200, resultFrame = null, resultSerial = 0;
  let activeRange = [1, 1];
  let textCache = new Map();
  let awaitingSearch = false, resultSignature = null;

  function pageText(pageIndex) {
    if (!textCache.has(pageIndex)) {
      const snapshot = doc, token = epoch;
      const pending = snapshot.getPage(pageIndex + 1).then(page => page.getTextContent({ disableNormalization: true })).then(content => {
        if (token !== epoch) throw new DOMException('Document replaced.', 'AbortError');
        const items = content.items.filter(item => typeof item.str === 'string');
        let offset = 0; const breaks = [];
        for (const item of items) { offset += item.str.length; if (item.hasEOL) breaks.push(offset); }
        return { text: items.map(item => item.str).join(''), breaks, maxY: items.reduce((top, item) => item.str.trim() ? Math.max(top, item.transform?.[5] ?? -Infinity) : top, -Infinity) };
      });
      textCache.set(pageIndex, pending);
    }
    return textCache.get(pageIndex);
  }

  function showTab(name, { reveal = true } = {}) {
    if (!panels[name]) return;
    const changed = tab !== name;
    tab = name;
    for (const [key, panel] of Object.entries(panels)) {
      $(panel).hidden = key !== name;
      $(key + 'Tab').setAttribute('aria-pressed', String(key === name));
    }
    if (reveal) { $('sidebar').hidden = false; $('sidebarToggle').setAttribute('aria-expanded', 'true'); }
    if (changed) $('sidebar').scrollTop = 0;
    if (name === 'objects') void ensureIndex().then(renderObjects);
    if (name === 'search' && query) updateSearch(finder, query, activeRange);
  }

  async function ensureIndex() {
    if (!doc || signal?.aborted) return null;
    if (index) return index;
    if (!indexPromise) {
      const token = epoch;
      $('indexStatus').hidden = false;
      indexPromise = buildAcademicIndex(doc, { signal, onProgress: progress => {
        if (token === epoch) $('indexStatus').textContent = `Reading page text ${progress.completed} / ${progress.total}…`;
      } }).then(result => {
        if (token !== epoch) return null;
        index = { objects: result.objects, headings: result.headings, failures: result.failures, references: referenceIndex(result) };
        $('indexStatus').hidden = !result.failures.length;
        $('indexStatus').textContent = result.failures.length ? `Text unavailable on ${result.failures.length} page(s). Navigation results may be incomplete.` : '';
        return index;
      }).catch(error => {
        if (token !== epoch || signal?.aborted) return null;
        $('indexStatus').textContent = 'Page text could not be indexed.';
        onError(error);
        return null;
      });
    }
    return indexPromise;
  }

  function sectionAt(page, y) {
    // Sections are sorted by page and descending PDF y. This runs on every
    // scroll frame, including on long papers with hundreds of outline entries.
    let low = 0, high = flat.length;
    while (low < high) {
      const mid = (low + high) >>> 1, target = flat[mid].target;
      if (target.pageNumber < page || (target.pageNumber === page &&
          (!Number.isFinite(y) || !Number.isFinite(target.top) || target.top >= y - 12))) low = mid + 1;
      else high = mid;
    }
    return flat[low - 1] ?? (flat[0]?.target.pageNumber === page ? flat[0] : null);
  }

  function setPage(page, y = null, force = false) {
    pageNumber = page; top = y;
    const next = sectionAt(page, y);
    if (!force && active?.id === next?.id) return;
    active = next;
    $('currentSection').textContent = active?.title ?? '';
    for (const button of $('outline').querySelectorAll('[data-outline-id]')) {
      if (button.dataset.outlineId === active?.id) button.setAttribute('aria-current', 'location');
      else button.removeAttribute('aria-current');
    }
  }

  function renderOutline() {
    const focusId = document.activeElement?.dataset?.disclosureId;
    const filter = $('outlineFilter').value.trim().toLocaleLowerCase();
    const matches = item => item.title.toLocaleLowerCase().includes(filter) || item.children.some(matches);
    function list(items, ancestorMatched = false) {
      const ul = node('ul');
      for (const item of items) {
        const ownMatch = Boolean(filter && item.title.toLocaleLowerCase().includes(filter));
        if (filter && !ancestorMatched && !matches(item)) continue;
        const li = node('li'), row = node('div', undefined, 'outlineRow');
        if (item.children.length) {
          const expanded = Boolean(filter) || !collapsed.has(item.id);
          const toggle = node('button', expanded ? '▾' : '▸', 'outlineDisclosure');
          toggle.setAttribute('aria-label', `${expanded ? 'Collapse' : 'Expand'} ${item.title}`);
          toggle.setAttribute('aria-expanded', String(expanded));
          toggle.dataset.disclosureId = item.id;
          toggle.disabled = Boolean(filter);
          toggle.onclick = () => { if (collapsed.has(item.id)) collapsed.delete(item.id); else collapsed.add(item.id); renderOutline(); };
          row.append(toggle);
        } else row.append(node('span', '', 'outlineSpacer'));
        const button = node('button', item.title, 'outlineEntry');
        button.dataset.outlineId = item.id;
        button.disabled = !item.dest && !item.target;
        button.onclick = () => {
          if (item.inferred) onJump(item.target);
          else void onDestination(item.dest).catch(onError);
        };
        row.append(button); li.append(row);
        if (item.children.length) {
          const children = list(item.children, ancestorMatched || ownMatch);
          children.hidden = !filter && collapsed.has(item.id);
          li.append(children);
        }
        ul.append(li);
      }
      return ul;
    }
    if (!tree.length) $('outline').textContent = 'This PDF has no embedded bookmarks. Detect headings, or use Pages or Search.';
    else {
      const content = list(tree);
      $('outline').replaceChildren(content.childElementCount ? content : node('p', 'No matching sections.', 'panelHint'));
    }
    $('expandOutline').disabled = $('collapseOutline').disabled = !tree.length;
    setPage(pageNumber, top, true);
    if (focusId) $('outline').querySelector(`[data-disclosure-id="${focusId}"]`)?.focus({ preventScroll: true });
  }

  function flatten(items) {
    return items.flatMap(item => [item, ...flatten(item.children)]);
  }

  function updateSections() {
    flat = flatten(tree).filter(item => item.target).sort((a, b) =>
      a.target.pageNumber - b.target.pageNumber || (b.target.top ?? Infinity) - (a.target.top ?? Infinity));
    $('searchScope').querySelector('[value=section]').disabled = !flat.length;
    renderOutline();
    if ($('searchScope').value === 'section') onSearch();
  }

  async function loadOutline() {
    const token = epoch, snapshot = doc;
    try {
      const items = await snapshot.getOutline();
      if (token !== epoch) return;
      let serial = 0;
      const convert = items => items.map(item => ({ id: `outline-${serial++}`, title: item.title || 'Untitled section',
        dest: item.dest, target: null, children: convert(item.items ?? []) }));
      tree = convert(items ?? []);
      $('outlineInfo').textContent = tree.length ? 'Embedded section outline' : 'No embedded outline. Heading detection uses text and typography.';
      $('outlineInfo').hidden = Boolean(tree.length);
      $('inferOutline').hidden = Boolean(tree.length);
      renderOutline();
      await Promise.all(flatten(tree).map(async item => {
        if (!item.dest) return;
        try { item.target = await resolvePreviewDestination(snapshot, item.dest); } catch { /* Keep unavailable destinations disabled by the host link service. */ }
      }));
      if (token === epoch) updateSections();
    } catch {
      if (token !== epoch) return;
      $('outlineInfo').textContent = 'Embedded bookmarks could not be read. You can try heading detection.';
      $('outlineInfo').hidden = false;
      $('inferOutline').hidden = false;
      renderOutline();
    }
  }

  async function inferOutline() {
    const token = epoch;
    $('inferOutline').disabled = true;
    const result = await ensureIndex();
    if (token !== epoch) return;
    $('inferOutline').disabled = false;
    if (!result) return;
    tree = [];
    const parents = [];
    for (const heading of result.headings) {
      const item = { ...heading, target: { pageNumber: heading.pageNumber, left: heading.x, top: heading.y + 12 }, children: [] };
      while (parents.length && parents.at(-1).level >= item.level) parents.pop();
      (parents.at(-1)?.children ?? tree).push(item); parents.push(item);
    }
    collapsed.clear();
    $('outlineInfo').textContent = tree.length ? 'Inferred headings · best effort; verify section titles.' : 'No headings detected. This PDF may have no embedded text or clear heading styles.';
    $('outlineInfo').hidden = false;
    $('inferOutline').textContent = 'Detect headings again';
    updateSections();
  }

  function renderObjects() {
    if (!index || !doc || signal?.aborted) return;
    const filter = $('objectFilter').value.trim().toLocaleLowerCase(), kind = $('objectKind').value;
    if (kind === 'reference') {
      const entries = index.references.entries.filter(entry => entry.text.toLocaleLowerCase().includes(filter));
      $('objects').replaceChildren();
      $('objectsInfo').textContent = entries.length ? entries.length + ' inferred references · Select one to see where it is cited.' :
        filter ? 'No matching references.' : 'No bibliography detected. A References heading and embedded text are needed.';
      for (const entry of entries) {
        const button = node('button', undefined, 'navEntry');
        button.append(node('span', 'Page ' + entry.pageNumber + ' · Cited in ' + entry.links.length + ' passages', 'entryMeta'), node('span', entry.text));
        button.onclick = () => onReference([entry]);
        $('objects').append(button);
      }
      return;
    }
    const items = index.objects.filter(item => (kind === 'all' || item.kind === kind) && item.title.toLocaleLowerCase().includes(filter));
    $('objects').replaceChildren();
    for (const item of items) {
      const button = node('button', undefined, 'navEntry');
      button.append(node('span', `Page ${item.pageNumber} · inferred ${item.kind}`, 'entryMeta'), node('span', item.title));
      button.onclick = () => onJump({ pageNumber: item.pageNumber, left: item.x, top: item.y + 16 });
      $('objects').append(button);
    }
    if (!items.length) $('objects').append(node('p', index.objects.length ? 'No matching objects.' : 'No numbered captions or equations detected. Image-only PDFs need embedded text for this feature.', 'panelHint'));
    $('objectsInfo').textContent = `${items.length} detected object${items.length === 1 ? '' : 's'} · inferred from text, not a complete inventory.`;
  }

  async function getRange() {
    if (!doc) return [1, 1];
    if ($('searchScope').value === 'range') {
      const bound = value => Math.max(1, Math.min(doc.numPages, Math.trunc(Number(value)) || 1));
      const first = bound($('rangeStart').value), last = bound($('rangeEnd').value);
      const range = [Math.min(first, last), Math.max(first, last)];
      return range;
    }
    if ($('searchScope').value === 'section') {
      const section = sectionAt(pageNumber, top);
      if (section) {
        const following = flat.find(item => item.target.pageNumber > section.target.pageNumber);
        let end = following ? following.target.pageNumber - 1 : doc.numPages;
        if (following) {
          // Share the boundary page when text precedes the following heading.
          // If its position/text is unavailable, include it rather than omit a
          // possible continuation of the section being searched.
          try {
            const text = await pageText(following.target.pageNumber - 1);
            if (!Number.isFinite(following.target.top) || text.maxY > following.target.top + 2) end++;
          } catch { end++; }
        }
        return [section.target.pageNumber, Math.max(section.target.pageNumber, end)];
      }
    }
    return [1, doc.numPages];
  }

  function updateSearch(controller, nextQuery, range = activeRange) {
    if (awaitingSearch) return;
    finder = controller; query = nextQuery; activeRange = range;
    const token = epoch, serial = ++resultSerial;
    if (resultFrame !== null) cancelAnimationFrame(resultFrame);
    if (!query || !finder) {
      $('searchResults').replaceChildren(); $('moreSearch').hidden = true;
      $('searchSummary').textContent = 'Search for a word or phrase above.';
      return;
    }
    resultFrame = requestAnimationFrame(() => {
      resultFrame = null;
      if (!finder.resultsReady || finder.state?.query !== query) return;
      // Excerpts only need the pages with displayed matches. Do not make search
      // wait for full-paper geometry/caption/heading analysis.
      const rows = []; let total = 0;
      for (let page = 0; page < finder.pageMatches.length; page++) {
        const matches = finder.pageMatches[page] ?? [];
        total += matches.length;
        const visible = Math.min(matches.length, Math.max(0, resultLimit - rows.length));
        for (let match = 0; match < visible; match++) {
          rows.push({ page, match, index: matches[match], length: finder.pageMatchesLength[page][match] });
        }
      }
      const scoped = activeRange[0] !== 1 || activeRange[1] !== doc.numPages;
      $('searchSummary').textContent = `${total} match${total === 1 ? '' : 'es'}${scoped ? ` · pages ${activeRange[0]}–${activeRange[1]}` : ''}${total > resultLimit ? ` · showing ${resultLimit}` : ''}`;
      $('moreSearch').hidden = total <= resultLimit;
      const signature = JSON.stringify([token, query, activeRange, finder.selected.pageIdx, finder.selected.matchIdx, rows]);
      if (signature === resultSignature) return;
      const pages = [...new Set(rows.map(row => row.page))];
      void Promise.all(pages.map(async page => [page, await pageText(page).catch(() => ({ text: '' }))])).then(entries => {
        if (token !== epoch || serial !== resultSerial || finder.state?.query !== query || !finder.resultsReady) return;
        const texts = new Map(entries);
        const current = finder.selected;
        const focused = $('searchResults').contains(document.activeElement) ? document.activeElement.dataset.result : null;
        const fragment = document.createDocumentFragment();
        for (const { page, match, index, length } of rows) {
            const data = texts.get(page);
            const excerpt = searchExcerpt(data?.text ?? '', index, length, 65, data?.breaks);
            const button = node('button', undefined, 'navEntry searchResult');
            button.dataset.result = `${page}:${match}`;
            if (current.pageIdx === page && current.matchIdx === match) button.setAttribute('aria-current', 'location');
            button.append(node('span', `Page ${page + 1} · match ${match + 1}`, 'entryMeta'));
            const context = node('span');
            context.append(document.createTextNode(excerpt.before), node('mark', excerpt.match), document.createTextNode(excerpt.after));
            button.append(context); button.onclick = () => onResult(page, match);
            fragment.append(button);
        }
        $('searchResults').replaceChildren(fragment);
        resultSignature = signature;
        if (focused) $('searchResults').querySelector(`[data-result="${focused}"]`)?.focus({ preventScroll: true });
      });
    });
  }

  for (const name of Object.keys(panels)) listen(name + 'Tab', 'click', () => showTab(name));
  listen('searchTools', 'click', () => showTab('search'));
  listen('outlineFilter', 'input', renderOutline);
  listen('expandOutline', 'click', () => { collapsed.clear(); renderOutline(); });
  listen('collapseOutline', 'click', () => { collapsed = new Set(flatten(tree).map(item => item.id)); renderOutline(); });
  listen('inferOutline', 'click', () => { void inferOutline(); });
  listen('objectFilter', 'input', renderObjects);
  listen('objectKind', 'change', () => {
    $('objectFilter').placeholder = $('objectKind').value === 'reference' ? 'Filter references' : 'Filter captions';
    renderObjects();
  });
  for (const id of ['caseSensitive', 'wholeWord', 'searchScope', 'rangeStart', 'rangeEnd']) listen(id, 'change', () => {
    $('searchRangeControls').hidden = $('searchScope').value !== 'range';
    resultLimit = 200; onSearch();
  });
  listen('moreSearch', 'click', () => { resultLimit += 200; updateSearch(finder, query); });

  return {
    showTab, setPage, getRange, updateSearch, sectionAt, ensureIndex,
    beginSearch() {
      awaitingSearch = true; resultSignature = null;
      ++resultSerial;
      if (resultFrame !== null) { cancelAnimationFrame(resultFrame); resultFrame = null; }
      resultLimit = 200; $('searchResults').replaceChildren(); $('moreSearch').hidden = true;
      $('searchSummary').textContent = 'Searching…';
    },
    endSearch() { awaitingSearch = false; },
    setDocument(next, abortSignal) {
      const replacing = Boolean(doc);
      ++epoch; ++resultSerial; doc = next; signal = abortSignal;
      tree = []; flat = []; active = null; collapsed.clear(); index = null; indexPromise = null;
      query = ''; finder = null; pageNumber = 1; top = null;
      textCache = new Map();
      awaitingSearch = false; resultSignature = null;
      for (const id of ['outline', 'objects', 'searchResults']) $(id).replaceChildren();
      $('indexStatus').hidden = true; $('currentSection').textContent = '';
      $('outlineInfo').textContent = 'Loading outline…'; $('inferOutline').hidden = true;
      $('outlineInfo').hidden = false;
      $('inferOutline').disabled = false; $('inferOutline').textContent = 'Detect headings';
      $('searchScope').querySelector('[value=section]').disabled = true;
      for (const id of ['rangeStart', 'rangeEnd']) $(id).max = String(next.numPages);
      $('rangeStart').value = Math.max(1, Math.min(next.numPages, Number($('rangeStart').value) || 1));
      $('rangeEnd').value = replacing ? Math.max(1, Math.min(next.numPages, Number($('rangeEnd').value) || next.numPages)) : next.numPages;
      void loadOutline();
      if (tab === 'objects') void ensureIndex().then(renderObjects);
    },
    dispose() {
      ++epoch; ++resultSerial; doc = null; index = null; indexPromise = null; textCache.clear();
      if (resultFrame !== null) cancelAnimationFrame(resultFrame);
      lifetime.abort();
    },
  };
}
