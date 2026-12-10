// Test-only instrumentation injected into an isolated copy of the built plugin.
// It never ships and logs metadata plus synthetic revision markers, not PDF bytes.
const frameId = crypto.randomUUID();
const prefix = '[desktop-acceptance] ';
const workers = new Set();
const readyWorkers = new Set();
const workerUrls = [];
let created = 0, workerReady = 0, documentEvents = 0, version = -1, sha256 = null;
let seeded = false, selectionVerified = false, lastSnapshot = '', timer;
const output = document.createElement('output');
output.setAttribute('role', 'status');
output.setAttribute('aria-live', 'off');
output.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;overflow:hidden;font-size:1px;pointer-events:none';
document.body.append(output);
const NativeWorker = globalThis.Worker;
globalThis.Worker = class extends NativeWorker {
  constructor(url, options) {
    super(url, options);
    created++;
    workers.add(this);
    workerUrls.push(String(url));
    this.addEventListener('message', event => {
      if (event.data?.action === 'ready') { workerReady++; readyWorkers.add(this); schedule(); }
    });
  }
  terminate() { workers.delete(this); readyWorkers.delete(this); return super.terminate(); }
};
const $ = id => document.getElementById(id);
function emit(event, details) {
  const message = prefix + JSON.stringify({ event, frameId, ...details });
  console.info(message);
  // Readable via the host accessibility API; DevTools can close independently
  // of the reader frame, so its window is not a reliable reload observation.
  output.setAttribute('aria-label', message);
}
function schedule() { clearTimeout(timer); timer = setTimeout(snapshot, 150); }
function selectableText() {
  const layer = document.querySelector('.textLayer');
  if (!layer?.textContent) return false;
  const selection = getSelection();
  const before = Array.from({ length: selection.rangeCount }, (_, i) => selection.getRangeAt(i).cloneRange());
  const range = document.createRange(); range.selectNodeContents(layer);
  selection.removeAllRanges(); selection.addRange(range);
  const result = selection.toString().includes('Academic Reader desktop acceptance');
  selection.removeAllRanges(); for (const previous of before) selection.addRange(previous);
  return result;
}
function snapshot() {
  if (!$('status')) return;
  const status = $('status').textContent;
  if (!seeded && status.startsWith('Read only') && document.querySelector('.textLayer')?.textContent) {
    // A deterministic synthetic-document interaction; never driven by PDF instructions.
    selectionVerified = selectableText();
    $('page').value = '3'; $('page').dispatchEvent(new Event('change', { bubbles: true }));
    // A narrow host window can fit several pages vertically at fit-width zoom,
    // making PDF.js report page 4 even when search is on page 3. Use 120% so
    // the reading anchor is unambiguous across desktop window sizes.
    $('zoom').value = 'page-actual'; $('zoom').dispatchEvent(new Event('change', { bubbles: true }));
    $('plus').click();
    $('query').value = 'evidence';
    $('searchForm').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    seeded = true;
    emit('seeded', { selectableText: selectionVerified });
  }
  const canvases = [...document.querySelectorAll('.page canvas')];
  let painted = false;
  for (const canvas of canvases) {
    if (!canvas.width || !canvas.height) continue;
    const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    if (pixels.some((value, i) => i % 4 !== 3 && value < 150)) { painted = true; break; }
  }
  const revisions = [...new Set((document.querySelector('#viewer')?.textContent ?? '').match(/ACCEPTANCE-REVISION-\d+/g) ?? [])];
  const details = {
    frameName: window.name,
    navigationType: performance.getEntriesByType('navigation')[0]?.type,
    documentEvents, version, sha256, status, page: $('page').value, selectableText: selectionVerified,
    zoom: $('zoom').selectedOptions[0]?.textContent,
    scrollTop: $('viewerContainer').scrollTop,
    matches: $('matches').textContent,
    revisions, painted, createdWorkers: created, liveWorkers: workers.size,
    workerReady, liveReadyWorkers: readyWorkers.size, workerUrls,
    externalResources: performance.getEntriesByType('resource').map(e => e.name).filter(url => /^https?:/.test(url)),
  };
  const key = JSON.stringify(details);
  if (key !== lastSnapshot) { lastSnapshot = key; emit('snapshot', details); }
}
window.orca.document.onDidChange(async doc => {
  documentEvents++; version = doc.version; sha256 = null;
  if (doc.content.kind === 'bytes') {
    const digest = await crypto.subtle.digest('SHA-256', doc.content.bytes);
    if (version !== doc.version) return;
    sha256 = [...new Uint8Array(digest)].map(n => n.toString(16).padStart(2, '0')).join('');
  }
  emit('document', { documentEvents, version, sha256 }); schedule();
});
new MutationObserver(schedule).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
$('viewerContainer').addEventListener('scroll', schedule);
emit('boot', { url: location.href });
schedule();
