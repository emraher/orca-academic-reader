import * as pdfjs from './vendor/build/pdf.mjs';
import { clampPage, JumpHistory, validScale } from './state.mjs';
import { subscribeToDocument } from './host.mjs';
import { DocumentLoader } from './lifecycle.mjs';
import { createThumbnails } from './thumbnails.mjs';
import { createPreviews } from './previews.mjs';
import { createPanning } from './pan.mjs';
import { createRegionSelection } from './region-select.mjs';
import { createNavigation } from './navigation.mjs';
import { createFindController } from './search.mjs';
import { ReaderBinaryDataFactory } from './font-data.mjs';

globalThis.pdfjsLib = pdfjs;
const { EventBus, PDFLinkService, PDFFindController, PDFViewer } = await import('./vendor/web/pdf_viewer.mjs');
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
const previews = createPreviews({ peekRoot: $('peekPanel'), splitRoot: $('splitPanel'), TextLayer: pdfjs.TextLayer,
  onNavigate: dest => navigateDestination(dest).catch(error => status(error.message)) });
const panning = createPanning($('readingWorkspace'), { toggle: $('handTool') });
const regions = createRegionSelection({ root: $('readingWorkspace'), container: $('viewerContainer'),
  getPageView: index => ready ? viewer.getPageView(index ?? viewer.currentPageNumber - 1) : null,
  onPin: target => previews.pinRegion(target) });
bus.on('scalechanging', () => regions.cancel(), { signal: lifetime.signal });
bus.on('rotationchanging', () => regions.cancel(), { signal: lifetime.signal });
const navigation = createNavigation({ onJump: jumpTo, onDestination: navigateDestination, onSearch: () => search(),
  onResult: (page, match) => {
    if (!ready) return;
    viewer.update(); const from = position();
    if (finder.selectMatch(page, match)) { viewer.update(); history.record(from, position()); refresh(); }
  }, onError: error => status(error.message) });
const resize = new ResizeObserver(() => {
  if (!ready) return;
  viewer.update();
  if (['page-width', 'page-fit'].includes(viewer.currentScaleValue)) viewer.currentScaleValue = viewer.currentScaleValue;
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
  for (const id of ['page', 'minus', 'plus', 'zoom', 'query', 'findPrev', 'findNext', 'pinPage', 'handTool']) $(id).disabled = !ready;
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
link.goToDestination = dest => ready ? previews.peek(dest) : Promise.resolve(false);
function jumpTo(target) {
  if (!ready) return;
  viewer.update(); const from = position();
  const pageNumber = clampPage(target.pageNumber, current.numPages);
  // In whole-page view the target is already visible. Keep that page framed
  // instead of scrolling its lower half above the next page's larger area.
  if (viewer.currentScaleValue === 'page-fit') viewer.currentPageNumber = pageNumber;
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
bus.on('pagechanging', refresh);
bus.on('scalechanging', refresh);
bus.on('updateviewarea', () => { if (ready) navigation.setPage(viewer.currentPageNumber, position().top); });
bus.on('updatefindmatchescount', showCount);
bus.on('updatefindcontrolstate', showCount);
bus.on('pagerendered', event => {
  if (event.error) status('This page could not be rendered: ' + event.error.message);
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
function commitDocument(doc) {
  regions.cancel(); panning.cancel();
  const target = ready ? position() : (pendingPosition ?? { page: 1, scale: 'page-fit' });
  pendingPosition = target;
  const token = ++generation;
  ready = false;
  documentEvents?.abort(); documentEvents = new AbortController();
  thumbs?.dispose(); thumbs = null;
  $('outline').replaceChildren(); $('matches').textContent = ''; query = '';
  current = doc;
  previews.setDocument(doc);
  navigation.setDocument(doc, documentEvents.signal);
  history.backStack = []; history.forwardStack = [];
  bus.on('pagesinit', () => {
    if (token !== generation) return;
    restore(target); pendingPosition = null; ready = true; refresh();
    status('Read only · ' + doc.numPages + ' pages');
    if ($('query').value) search();
  }, { signal: documentEvents.signal });
  link.setDocument(doc); viewer.setDocument(doc);
  thumbs = createThumbnails({ root: $('sidebar'), container: $('thumbs'), doc, onJump: jump });
}
const loader = new DocumentLoader({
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
  subscription?.dispose(); subscription = null;
  clearTimeout(searchTimer);
  ++generation; ready = false;
  documentEvents?.abort(); thumbs?.dispose(); thumbs = null;
  regions.dispose(); panning.dispose(); previews.dispose(); navigation.dispose();
  resize.disconnect();
  viewer.setDocument(null); link.setDocument(null); current = null;
  lifetime.abort();
  return loader.dispose();
}
window.addEventListener('pagehide', () => { void dispose(); }, { once: true });
refresh();
try { subscription = subscribeToDocument(window.orca?.document, doc => { void loader.replace(doc); }); }
catch (error) { status(error.message); }
