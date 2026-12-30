import * as pdfjs from './vendor/build/pdf.mjs';
import { clampPage, JumpHistory, validScale } from './state.mjs';
import { subscribeToDocument } from './host.mjs';
import { DocumentLoader } from './lifecycle.mjs';
import { createThumbnails } from './thumbnails.mjs';
import { createPreviews } from './previews.mjs';
import { createPanning } from './pan.mjs';
import { createRegionSelection } from './region-select.mjs';
import { createContextMenu } from './context-menu.mjs';
import { createHoverPreview } from './hover-preview.mjs';
import { createReferenceActions } from './reference-actions.mjs';
import { createAppearance } from './appearance.mjs';
import { createPreferences, createPositionMemory, documentKey } from './preferences.mjs';
import { createReaderDialogs } from './reader-dialogs.mjs';
import { createNotes } from './notes.mjs';
import { describePassage } from './note-marks.mjs';
import { createNavigation } from './navigation.mjs';
import { createFindController } from './search.mjs';
import { ReaderBinaryDataFactory } from './font-data.mjs';

globalThis.pdfjsLib = pdfjs;
const { EventBus, PDFLinkService, PDFFindController, PDFViewer, RenderingStates } = await import('./vendor/web/pdf_viewer.mjs');
pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/build/pdf.worker.mjs', import.meta.url).href;
const $ = id => document.getElementById(id);
const asset = path => new URL('./vendor/' + path, import.meta.url).href;
const bus = new EventBus();
const history = new JumpHistory();
const lifetime = new AbortController();
let current = null, ready = false, generation = 0, query = '', thumbs = null, documentEvents = null, pendingPosition = null;
let activeRange = [1, 1];
let searchGeneration = 0;
let rangePending = false;
let searchTimer = null;
const link = new PDFLinkService({ eventBus: bus });
link.externalLinkEnabled = false;
const finder = createFindController({ PDFFindController, eventBus: bus, linkService: link });
const viewer = new PDFViewer({
  container: $('viewerContainer'), viewer: $('viewer'), eventBus: bus,
  linkService: link, findController: finder,
  annotationEditorMode: pdfjs.AnnotationEditorType.DISABLE,
  annotationMode: pdfjs.AnnotationMode.ENABLE, textLayerMode: 1,
  // Scripting stays disabled: no scriptingManager, QuickJS, XFA or auto-linking.
  enableScripting: false, enableAutoLinking: false,
  imageResourcesPath: asset('web/images/'), abortSignal: lifetime.signal,
});
link.setViewer(viewer);
const preferences = createPreferences();
const memory = createPositionMemory({ preferences, signal: lifetime.signal,
  getPosition: () => ready && viewer.container.clientHeight ? position() : null });
const previews = createPreviews({ peekRoot: $('peekPanel'), splitRoot: $('splitPanel'), TextLayer: pdfjs.TextLayer,
  onTextLayer: layer => notes.paint(layer),
  onNavigate: dest => navigateDestination(dest).catch(error => status(error.message)) });
const hover = createHoverPreview({ container: $('viewerContainer'), panel: $('peekPanel'), previews,
  canInfer: () => preferences.state.smartPreviews,
  infer: hit => references.hover(hit),
  getDocument: () => ready ? current : null, signal: lifetime.signal });
const panning = createPanning($('readingWorkspace'), { toggle: $('handTool') });
const regions = createRegionSelection({ root: $('readingWorkspace'), container: $('viewerContainer'),
  onPin: target => previews.pinRegion(target) });
const contextMenu = createContextMenu({
  preferences,
  root: $('readingWorkspace'),
  getPageView: page => ready ? viewer.getPageView((page ?? viewer.currentPageNumber) - 1) : null,
  onPin: regions.begin,
  onCapture: view => regions.begin(view, region => dialogs.screenshot(view.pdfPage, region)),
  describe: (passage, context) => describePassage(passage, viewer.getPageView(passage.first - 1), notes.title, navigation.sectionAt, context),
  onHighlight: (passage, category, quick) => notes.highlight(passage, category, quick),
  onBookmark: page => notes.bookmark(page),
  onPrompt: passage => dialogs.preparePrompt(passage),
  onCitation: passage => dialogs.prepareCitation(passage),
  onReference: hit => references.open(hit),
  onFind(text) { $('query').value = text; openFind(); void search(); },
});
const references = createReferenceActions({
  getIndex: () => navigation.ensureIndex(), getPage: page => viewer.getPageView(page - 1),
  previews, jump: jumpTo, feedback: contextMenu.feedback, searchScholar: contextMenu.scholar,
});
const appearance = createAppearance({ viewer, bus, preferences, signal: lifetime.signal, onChange: cancelPageActions });
const dialogs = createReaderDialogs({ feedback: contextMenu.feedback, signal: lifetime.signal });
const notes = createNotes({
  preferences, TextLayer: pdfjs.TextLayer,
  sectionAt(page, parts) {
    const viewport = viewer.getPageView(page - 1)?.viewport;
    const y = parts[0]?.rects[0]?.[1];
    const top = viewport && Number.isFinite(y) ? viewport.convertToPdfPoint(0, y * viewport.height)[1] : null;
    return navigation.sectionAt(page, top)?.title ?? '';
  },
  reveal: () => { if (document.body.classList.contains('focusMode')) appearance.focus(false); navigation.showTab('notes'); },
  currentPage: () => viewer.currentPageNumber,
  onExport: dialogs.exportNotebook, feedback: contextMenu.feedback, signal: lifetime.signal,
  onJump(note) {
    const viewport = viewer.getPageView(note.first - 1)?.viewport;
    const rect = note.parts[0]?.rects[0];
    if (!viewport || !rect) { jump(note.first); return; }
    const [left, top] = viewport.convertToPdfPoint(Math.max(0, rect[0] * viewport.width - 32),
      Math.max(0, rect[1] * viewport.height - 60));
    jumpTo({ pageNumber: note.first, left, top });
  },
});
bus.on('textlayerrendered', event => {
  notes.paint(viewer.getPageView(event.pageNumber - 1)?.div.querySelector('.textLayer'));
}, { signal: lifetime.signal });
function cancelPageActions() { hover.cancel(); contextMenu.close(); regions.cancel(); }
bus.on('scalechanging', cancelPageActions, { signal: lifetime.signal });
bus.on('rotationchanging', cancelPageActions, { signal: lifetime.signal });
const navigation = createNavigation({ onJump: jumpTo, onDestination: navigateDestination, onSearch: () => search(),
  onReference: references.render,
  onResult: (page, match) => {
    if (!ready) return;
    viewer.update(); const from = position();
    if (finder.selectMatch(page, match)) { viewer.update(); history.record(from, position()); refresh(); }
  }, onError: error => status(error.message) });
const resize = new ResizeObserver(() => {
  if (!ready) return;
  viewer.update();
  if (['page-width', 'page-fit'].includes(viewer.currentScaleValue)) viewer.currentScaleValue = viewer.currentScaleValue;
  else appearance.refit();
  viewer.update();
});
resize.observe($('viewerContainer'));

function status(message) {
  $('status').textContent = message;
  const quiet = message.startsWith('Read only');
  $('readerNotice').classList.toggle('isQuiet', quiet);
  $('dismissStatus').hidden = quiet;
}
function openFind() {
  $('searchForm').hidden = false;
  $('findToggle').setAttribute('aria-expanded', 'true');
  $('query').focus(); $('query').select();
}
function closeFind() {
  clearTimeout(searchTimer);
  $('query').value = ''; void search();
  $('searchForm').hidden = true;
  $('findToggle').setAttribute('aria-expanded', 'false');
  $('viewerContainer').focus();
}
function position() {
  const page = viewer.currentPageNumber;
  const view = viewer.getPageView(page - 1);
  if (!view?.pdfPage) return { page, scale: viewer.currentScaleValue };
  const [left, top] = view.getPagePoint(
    $('viewerContainer').scrollLeft - view.div.offsetLeft - view.div.clientLeft,
    $('viewerContainer').scrollTop - view.div.offsetTop - view.div.clientTop,
  );
  return { page, scale: viewer.currentScaleValue, left, top };
}
function restore(target) {
  viewer.currentScaleValue = validScale(target.scale);
  const pageNumber = clampPage(target.page, current.numPages);
  if (pageNumber === target.page && Number.isFinite(target.left) && Number.isFinite(target.top)) {
    viewer.scrollPageIntoView({ pageNumber, destArray: [null, { name: 'XYZ' }, target.left, target.top, null], allowNegativeOffset: true });
  } else viewer.currentPageNumber = pageNumber;
  viewer.update();
  refresh();
}
function refresh() {
  const page = viewer.currentPageNumber;
  if (document.activeElement !== $('page')) $('page').value = page;
  $('total').textContent = '/ ' + (current?.numPages ?? '—');
  $('page').max = current?.numPages ?? 1;
  $('back').disabled = !ready || !history.backStack.length;
  $('forward').disabled = !ready || !history.forwardStack.length;
  $('prev').disabled = !ready || page <= 1;
  $('next').disabled = !ready || page >= (current?.numPages ?? 1);
  for (const id of ['page', 'minus', 'plus', 'zoom', 'query', 'findPrev', 'findNext', 'pinPage', 'handTool', 'trimMargins']) $(id).disabled = !ready;
  $('searchForm').querySelector('[type=submit]').disabled = !ready;
  $('zoom').value = ['page-width', 'page-fit', 'page-actual'].includes(viewer.currentScaleValue) ? viewer.currentScaleValue : 'custom';
  $('zoom').querySelector('[value=custom]').textContent = Math.round((viewer.currentScale || 1) * 100) + '%';
  thumbs?.select(page);
  navigation.setPage(page, position().top);
}
function jump(value) {
  if (!ready) return;
  const from = position();
  viewer.currentPageNumber = clampPage(value, current.numPages);
  appearance.refit();
  viewer.update();
  history.record(from, position());
  refresh();
}
const originalDestination = link.goToDestination.bind(link);
async function navigateDestination(dest) {
  if (!ready) return;
  const from = position(), doc = current;
  await originalDestination(dest);
  if (doc === current && ready) { viewer.update(); history.record(from, position()); refresh(); }
}
// Outline entries navigate directly. PDF link annotations open a reference peek.
link.goToDestination = dest => {
  hover.keep();
  return ready ? previews.peek(dest) : Promise.resolve(false);
};
function jumpTo(target) {
  if (!ready) return;
  viewer.update(); const from = position();
  const pageNumber = clampPage(target.pageNumber, current.numPages);
  // In whole-page view the target is already visible. Keep that page framed
  // instead of scrolling its lower half above the next page's larger area.
  if (viewer.currentScaleValue === 'page-fit' || appearance.pageFit) {
    viewer.currentPageNumber = pageNumber;
    appearance.refit();
  }
  else viewer.scrollPageIntoView({ pageNumber,
    destArray: [null, { name: 'XYZ' }, target.left ?? null, target.top ?? null, null], allowNegativeOffset: true });
  viewer.update(); history.record(from, position()); refresh();
}
function zoomTo(scale) {
  if (!ready) return;
  // Scroll/link events update PDF.js's location on the next animation frame.
  // Flush that update before zoom uses it to choose the page/anchor.
  viewer.update();
  viewer.currentScaleValue = scale;
}
// A double click on text still selects a word. On a graphic, zoom around the
// point under the pointer and remember the previous view for the return trip.
let detailView = null;
$('viewerContainer').addEventListener('dblclick', event => {
  const page = event.target.closest('.page');
  if (!ready || !page || event.button !== 0 ||
      event.target.closest('span, .annotationLayer, .regionOverlay, [data-pan-ready], [data-region-selecting]')) return;
  // Chrome can select a line break in the space between two text runs.
  if (getSelection().toString().trim()) return;
  getSelection().removeAllRanges();
  viewer.update();
  const number = Number(page.dataset.pageNumber);
  if (detailView?.page === number && detailView.scale === viewer.currentScaleValue) {
    const previous = detailView.previous;
    detailView = null; restore(previous);
    return;
  }
  if (viewer.currentScale >= 5) return;
  const previous = position(), box = page.getBoundingClientRect();
  const x = (event.clientX - box.left) / box.width, y = (event.clientY - box.top) / box.height;
  const container = $('viewerContainer'), area = container.getBoundingClientRect();
  zoomTo(Math.min(5, viewer.currentScale * 2));
  container.scrollLeft = page.offsetLeft + x * page.offsetWidth - (event.clientX - area.left);
  container.scrollTop = page.offsetTop + y * page.offsetHeight - (event.clientY - area.top);
  viewer.update();
  detailView = { page: number, scale: viewer.currentScaleValue, previous };
}, { signal: lifetime.signal });
async function search(type = '', previous = false) {
  clearTimeout(searchTimer);
  if (!ready) return;
  const token = ++searchGeneration, documentGeneration = generation;
  const next = $('query').value.trim();
  if (next !== query || finder.state?.query !== next || rangePending) type = '';
  query = next;
  if (!type) {
    navigation.beginSearch();
    $('matches').textContent = query ? '…' : '';
    rangePending = true;
    const range = query ? await navigation.getRange() : [1, current.numPages];
    if (token !== searchGeneration || documentGeneration !== generation || !ready) return;
    rangePending = false;
    activeRange = range; finder.setRange(...activeRange);
  }
  navigation.endSearch();
  if (!query) $('matches').textContent = '';
  if (query) navigation.showTab('search', { reveal: false });
  bus.dispatch('find', { source: window, type, query, phraseSearch: true,
    caseSensitive: $('caseSensitive').checked, entireWord: $('wholeWord').checked,
    highlightAll: true, findPrevious: previous, matchDiacritics: false });
  navigation.updateSearch(finder, query, activeRange);
}
function showCount(event) {
  if (rangePending) return;
  const c = event.matchesCount;
  if (c) $('matches').textContent = query ? (c.total ? c.current + ' / ' + c.total : '0 matches') : '';
  navigation.updateSearch(finder, query, activeRange);
}
bus.on('pagechanging', () => { detailView = null; refresh(); });
bus.on('scalechanging', () => { detailView = null; refresh(); });
bus.on('updateviewarea', ({ location }) => {
  if (!ready) return;
  const page = viewer.currentPageNumber;
  navigation.setPage(page, location.pageNumber === page ? location.top : position().top);
  memory.changed();
});
bus.on('updatefindmatchescount', showCount);
bus.on('updatefindcontrolstate', showCount);
// PDF.js bounds the number of cached pages. At high DPI a single page can
// still be tens of MiB. Keep full resolution and release distant pages first.
function trimPageCache() {
  const pages = [...viewer.getCachedPageViews()].filter(view => view.canvas);
  const pixels = view => view.canvas.width * view.canvas.height;
  const budget = 32 * 1024 * 1024; // 128 MiB of RGBA pixels, excluding detail layers.
  let total = pages.reduce((sum, view) => sum + pixels(view), 0);
  if (total <= budget) return;
  const pane = viewer.container.getBoundingClientRect();
  const keep = new Set([viewer.currentPageNumber]);
  for (const view of pages) {
    const box = view.div.getBoundingClientRect();
    if (box.bottom > pane.top && box.top < pane.bottom) {
      // Preserve the next page PDF.js pre-renders in either scroll direction.
      keep.add(view.id - 1).add(view.id).add(view.id + 1);
    }
  }
  const selection = getSelection();
  pages.sort((a, b) => Math.abs(b.id - viewer.currentPageNumber) - Math.abs(a.id - viewer.currentPageNumber));
  for (const view of pages) {
    if (total <= budget) break;
    if (view.renderingState !== RenderingStates.FINISHED || keep.has(view.id) ||
        (!selection.isCollapsed && selection.containsNode(view.div, true))) continue;
    total -= pixels(view);
    view.destroy();
  }
}
bus.on('pagerendered', event => {
  if (event.error) status('This page could not be rendered: ' + event.error.message);
  else if (ready && !event.cssTransform && event.source.div.isConnected) trimPageCache();
});
$('page').addEventListener('change', () => { jump($('page').value); $('page').value = viewer.currentPageNumber; });
$('page').addEventListener('keydown', e => {
  if (e.key === 'Enter') { e.preventDefault(); jump($('page').value); $('viewerContainer').focus(); }
});
$('prev').onclick = () => jump(viewer.currentPageNumber - 1);
$('next').onclick = () => jump(viewer.currentPageNumber + 1);
$('back').onclick = () => { const p = history.back(position()); if (p !== null) restore(p); };
$('forward').onclick = () => { const p = history.forward(position()); if (p !== null) restore(p); };
$('zoom').onchange = () => zoomTo($('zoom').value);
$('minus').onclick = () => zoomTo(Math.max(.2, viewer.currentScale / 1.2));
$('plus').onclick = () => zoomTo(Math.min(5, viewer.currentScale * 1.2));
$('pinPage').onclick = () => { if (ready) void previews.pinCurrent(viewer.currentPageNumber); };
$('findToggle').onclick = () => { if ($('searchForm').hidden) openFind(); else closeFind(); };
$('findClose').onclick = closeFind;
$('searchTab').addEventListener('click', openFind, { signal: lifetime.signal });
$('dismissStatus').onclick = () => { $('readerNotice').classList.add('isQuiet'); $('dismissStatus').hidden = true; };
$('searchForm').onsubmit = e => { e.preventDefault(); search('again', e.shiftKey); };
$('query').addEventListener('keydown', e => {
  if (e.key === 'Enter') { e.preventDefault(); search('again', e.shiftKey); }
});
$('searchForm').addEventListener('keydown', e => {
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeFind(); }
}, { signal: lifetime.signal });
$('findPrev').onclick = () => search('again', true);
$('findNext').onclick = () => search('again');
$('query').oninput = () => {
  clearTimeout(searchTimer);
  if (!$('query').value) void search();
  else searchTimer = setTimeout(() => { void search(); }, 180);
};
$('sidebarToggle').onclick = () => {
  $('sidebar').hidden = !$('sidebar').hidden;
  $('sidebarToggle').setAttribute('aria-expanded', String(!$('sidebar').hidden));
};
$('sidebarClose').onclick = () => {
  $('sidebar').hidden = true; $('sidebarToggle').setAttribute('aria-expanded', 'false'); $('sidebarToggle').focus();
};
document.addEventListener('keydown', e => {
  if (e.target.closest?.('dialog')) return;
  const mod = (e.metaKey || e.ctrlKey) && !e.altKey;
  if (mod && e.key.toLowerCase() === 'f') { e.preventDefault(); openFind(); }
  const editing = e.target.closest?.('input, select, textarea, [contenteditable=true]');
  if (!ready || editing) return;
  if (mod && ['=', '+', '-', '0'].includes(e.key)) {
    e.preventDefault();
    if (e.key === '0') zoomTo('page-width');
    else zoomTo(Math.min(5, Math.max(.2, viewer.currentScale * (e.key === '-' ? 1 / 1.2 : 1.2))));
  }
}, { signal: lifetime.signal });
function commitDocument(doc, snapshot, id) {
  detailView = null;
  cancelPageActions(); panning.cancel(); dialogs.reset(); references.reset();
  memory.flush();
  const saved = memory.start(id, doc.numPages);
  const target = ready ? position() : (pendingPosition ?? saved ?? { page: 1, scale: 'page-fit' });
  appearance.reset();
  pendingPosition = target;
  const token = ++generation;
  ready = false;
  documentEvents?.abort(); documentEvents = new AbortController();
  thumbs?.dispose(); thumbs = null;
  $('outline').replaceChildren(); $('matches').textContent = ''; query = '';
  current = doc;
  previews.setDocument(doc);
  navigation.setDocument(doc, documentEvents.signal);
  notes.setDocument(doc, id, documentEvents.signal);
  history.backStack = []; history.forwardStack = [];
  bus.on('pagesinit', () => {
    if (token !== generation) return;
    restore(target); pendingPosition = null; ready = true; refresh();
    memory.changed();
    status('Read only · ' + doc.numPages + ' pages');
    if ($('query').value) search();
  }, { signal: documentEvents.signal });
  link.setDocument(doc); viewer.setDocument(doc);
  thumbs = createThumbnails({ root: $('sidebar'), container: $('thumbs'), doc, onJump: jump });
}
const loader = new DocumentLoader({
  prepare: snapshot => documentKey(snapshot.content.bytes),
  createTask: hostDoc => pdfjs.getDocument({
    // PDF.js transfers/detaches its input. Orca's original buffer remains untouched.
    data: new Uint8Array(hostDoc.content.bytes.slice(0)),
    cMapUrl: asset('cmaps/'), cMapPacked: false, standardFontDataUrl: asset('standard_fonts/'),
    BinaryDataFactory: ReaderBinaryDataFactory, useWorkerFetch: false,
    wasmUrl: asset('decoders/'), useWasm: false,
    isEvalSupported: false, enableScripting: false, enableXfa: false,
  }),
  commit: commitDocument,
  onLoading: hasPrevious => status(hasPrevious ? 'Reloading PDF…' : 'Opening PDF…'),
  onError: (error, hasPrevious) => {
    const message = error.name === 'PasswordException' ? 'Password-protected PDFs are not supported.' : error.message;
    status((hasPrevious ? 'Changed PDF could not be read; showing the previous version. ' : 'PDF unavailable: ') + message);
    refresh();
  },
});
let subscription;
function dispose() {
  if (ready && preferences.state.remember && viewer.container.clientHeight) viewer.update();
  memory.flush();
  subscription?.dispose(); subscription = null;
  clearTimeout(searchTimer);
  ++generation; ready = false;
  documentEvents?.abort(); thumbs?.dispose(); thumbs = null;
  contextMenu.dispose(); regions.dispose(); panning.dispose(); previews.dispose(); navigation.dispose();
  references.reset(); appearance.reset();
  resize.disconnect();
  viewer.setDocument(null); link.setDocument(null); current = null;
  lifetime.abort();
  return loader.dispose();
}
window.addEventListener('pagehide', () => { void dispose(); }, { once: true });
refresh();
try { subscription = subscribeToDocument(window.orca?.document, doc => { void loader.replace(doc); }); }
catch (error) { status(error.message); }
