// Companion views share the active PDFDocumentProxy, never another loading task.
// Keep their render tasks/canvases independent from PDFViewer and its page cache.
import { createSplitDivider } from './split-resize.mjs';

const MAX_PIXELS = 4_000_000;
const CSS_UNITS = 96 / 72;

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(id, label) {
  const node = element('button', '', label);
  node.type = 'button'; node.id = id;
  node.title = label;
  return node;
}

export async function resolvePreviewDestination(doc, destination) {
  const explicit = typeof destination === 'string' ? await doc.getDestination(destination) : destination;
  if (!Array.isArray(explicit) || explicit.length < 2) {
    throw new Error('This link has no destination in the current PDF.');
  }
  const reference = explicit[0];
  const index = Number.isInteger(reference) ? reference :
    reference && typeof reference === 'object' ? await doc.getPageIndex(reference) : -1;
  if (!Number.isInteger(index) || index < 0 || index >= doc.numPages) {
    throw new Error('This link points to an unavailable page.');
  }
  const mode = explicit[1]?.name;
  const finite = value => Number.isFinite(value) ? value : null;
  let left = null, top = null;
  if (mode === 'XYZ') { left = finite(explicit[2]); top = finite(explicit[3]); }
  else if (mode === 'FitH' || mode === 'FitBH') top = finite(explicit[2]);
  else if (mode === 'FitV' || mode === 'FitBV') left = finite(explicit[2]);
  else if (mode === 'FitR') { left = finite(explicit[2]); top = finite(explicit[5]); }
  return { pageNumber: index + 1, left, top, destination };
}

export function cropBounds(view, region) {
  if (!region) return { x: 0, y: 0, width: view.width, height: view.height };
  const [x1, y1] = view.convertToViewportPoint(region[0], region[1]);
  const [x2, y2] = view.convertToViewportPoint(region[2], region[3]);
  return { x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) };
}

export function createPreviews({ peekRoot, splitRoot, TextLayer, onNavigate = () => {}, onTextLayer = () => {}, onError = () => {} }) {
  let doc = null, epoch = 0, disposed = false;
  const lifetime = new AbortController();
  const listen = (node, event, handler) => node.addEventListener(event, handler, { signal: lifetime.signal });

  function pane(root, name) {
    root.hidden = true;
    const header = element('header', 'previewHeader');
    const heading = element('h2', 'previewTitle', name);
    const viewport = element('div', 'previewViewport');
    viewport.tabIndex = 0; viewport.setAttribute('aria-label', name + ' page');
    const message = element('p', 'previewMessage');
    message.setAttribute('role', 'status');
    header.append(heading); root.replaceChildren(header, message, viewport);
    return { root, header, heading, viewport, message, token: 0, task: null,
      canvas: null, textLayer: null, target: null, scale: 1, zoom: 'page-width', lastWidth: 0, lastHeight: 0, returnFocus: null,
      committedTarget: null, anchor: null, renderFocus: null };
  }

  const peekPane = pane(peekRoot, 'Reference preview');
  peekPane.header.classList.add('peekHeader');
  peekPane.heading.tabIndex = 0; peekPane.heading.setAttribute('role', 'button');
  peekPane.heading.setAttribute('aria-label', 'Move reference preview');
  peekPane.heading.setAttribute('aria-description', 'Drag or use arrow keys to move. Hold Shift for larger steps.');
  peekPane.heading.title = 'Drag to move; use arrow keys when focused';
  const pageLabel = element('span', 'previewPageLabel'); pageLabel.id = 'peekPageLabel';
  const go = button('peekGo', 'Go to passage');
  const pin = button('peekPin', 'Pin beside text');
  const closePeekButton = button('peekClose', 'Close preview');
  const peekActions = element('div', 'previewActions');
  peekActions.append(go, pin);
  const peekTools = element('div', 'peekTools');
  peekTools.append(peekActions, zoomControls(peekPane, 'peek', 'Reference preview'));
  peekPane.header.append(pageLabel, closePeekButton, peekTools);
  const resizeHandle = button('peekResize', '');
  resizeHandle.setAttribute('aria-label', 'Resize reference preview');
  resizeHandle.setAttribute('aria-description', 'Drag or use arrow keys to resize. Hold Shift for larger steps.');
  resizeHandle.title = 'Drag to resize; use arrow keys when focused';
  peekRoot.append(resizeHandle);

  const splitPane = pane(splitRoot, 'Pinned page');
  splitPane.header.classList.add('pinnedHeader');
  splitRoot.dataset.position = 'bottom';
  const previous = button('splitPrev', '‹'); previous.setAttribute('aria-label', 'Previous pinned page');
  const next = button('splitNext', '›'); next.setAttribute('aria-label', 'Next pinned page');
  const pageInput = element('input'); pageInput.id = 'splitPage'; pageInput.type = 'number';
  pageInput.min = '1'; pageInput.value = '1'; pageInput.setAttribute('aria-label', 'Pinned page');
  const closeSplitButton = button('splitClose', 'Close split view');
  const splitActions = element('div', 'previewActions');
  splitActions.append(previous, pageInput, next);
  splitPane.header.append(splitActions);
  const tools = element('div', 'pinnedTools');
  const fullPage = button('splitFullPage', 'Show full page'); fullPage.hidden = true;
  const placement = element('select'); placement.id = 'splitPosition';
  placement.setAttribute('aria-label', 'Pinned page position'); placement.title = 'Pinned page position';
  for (const value of ['right', 'left', 'top', 'bottom']) {
    const option = element('option', '', value[0].toUpperCase() + value.slice(1)); option.value = value; placement.append(option);
  }
  placement.value = splitRoot.dataset.position;
  tools.append(zoomControls(splitPane, 'split', 'Pinned page'), fullPage, placement); splitPane.header.append(tools, closeSplitButton);
  const splitter = createSplitDivider(splitRoot, { signal: lifetime.signal });

  function zoomControls(state, prefix, label) {
    const group = element('div', 'previewZoom');
    const minus = button(prefix + 'Minus', '−'), plus = button(prefix + 'Plus', '+');
    for (const [node, action] of [[minus, 'out'], [plus, 'in']]) {
      node.title = 'Zoom ' + action + ' ' + label.toLowerCase(); node.setAttribute('aria-label', node.title);
    }
    const select = element('select'); select.id = prefix + 'Zoom';
    select.setAttribute('aria-label', label + ' zoom'); select.title = label + ' zoom';
    for (const [value, text] of [['page-width', 'Fit width'], ['page-fit', 'Fit page'], ['1', '100%'], ['1.5', '150%'], ['2', '200%'], ['custom', 'Custom']]) {
      const option = element('option', '', text); option.value = value; option.disabled = value === 'custom'; select.append(option);
    }
    listen(select, 'change', () => changeZoom(state, select.value.startsWith('page-') ? select.value : Number(select.value)));
    listen(minus, 'click', () => changeZoom(state, state.scale / CSS_UNITS / 1.2));
    listen(plus, 'click', () => changeZoom(state, state.scale / CSS_UNITS * 1.2));
    state.zoomControls = { select, minus, plus };
    group.append(minus, select, plus); return group;
  }

  const popupContainer = peekRoot.parentElement;
  let gesture = null;
  function popupBox() {
    const box = peekRoot.getBoundingClientRect(), parent = popupContainer.getBoundingClientRect();
    return { x: box.left - parent.left, y: box.top - parent.top, width: box.width, height: box.height };
  }
  function placePopup(box) {
    const inset = Math.min(8, popupContainer.clientWidth / 4, popupContainer.clientHeight / 4);
    const maxWidth = Math.max(1, popupContainer.clientWidth - inset * 2);
    const maxHeight = Math.max(1, popupContainer.clientHeight - inset * 2);
    const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
    const width = clamp(box.width, Math.min(280, maxWidth), maxWidth);
    const height = clamp(box.height, Math.min(180, maxHeight), maxHeight);
    const x = clamp(box.x, inset, popupContainer.clientWidth - inset - width);
    const y = clamp(box.y, inset, popupContainer.clientHeight - inset - height);
    Object.assign(peekRoot.style, { left: x + 'px', top: y + 'px', right: 'auto', width: width + 'px', height: height + 'px' });
  }
  function constrainPopup() {
    if (peekRoot.hidden) return;
    const box = popupBox();
    if (box.x < 8 || box.y < 8 || box.x + box.width > popupContainer.clientWidth - 8 || box.y + box.height > popupContainer.clientHeight - 8) placePopup(box);
  }
  function endGesture() {
    if (!gesture) return;
    const { node, pointerId } = gesture; gesture = null;
    peekRoot.classList.remove('isMoving', 'isResizing');
    if (node.hasPointerCapture(pointerId)) node.releasePointerCapture(pointerId);
  }
  function startGesture(event, mode, node) {
    if (event.button !== 0 || !event.isPrimary || peekRoot.hidden) return;
    if (mode === 'move' && event.target.closest('button, input, select, a')) return;
    event.preventDefault(); endGesture();
    gesture = { mode, node, pointerId: event.pointerId, x: event.clientX, y: event.clientY, box: popupBox() };
    node.setPointerCapture(event.pointerId);
    (mode === 'move' ? peekPane.heading : resizeHandle).focus({ preventScroll: true });
    peekRoot.classList.add(mode === 'move' ? 'isMoving' : 'isResizing');
  }
  listen(peekPane.header, 'pointerdown', event => startGesture(event, 'move', peekPane.header));
  listen(resizeHandle, 'pointerdown', event => startGesture(event, 'resize', resizeHandle));
  listen(window, 'pointermove', event => {
    if (!gesture || event.pointerId !== gesture.pointerId) return;
    const { mode, box } = gesture, dx = event.clientX - gesture.x, dy = event.clientY - gesture.y;
    placePopup(mode === 'move' ? { ...box, x: box.x + dx, y: box.y + dy } : { ...box, width: box.width + dx, height: box.height + dy });
  });
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    listen(window, name, event => { if (gesture?.pointerId === event.pointerId) endGesture(); });
  }
  listen(window, 'blur', endGesture);
  for (const [node, mode] of [[peekPane.heading, 'move'], [resizeHandle, 'resize']]) {
    listen(node, 'keydown', event => {
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
      event.preventDefault();
      const step = event.shiftKey ? 40 : 10, box = popupBox();
      const dx = event.key === 'ArrowRight' ? step : event.key === 'ArrowLeft' ? -step : 0;
      const dy = event.key === 'ArrowDown' ? step : event.key === 'ArrowUp' ? -step : 0;
      placePopup(mode === 'move' ? { ...box, x: box.x + dx, y: box.y + dy } : { ...box, width: box.width + dx, height: box.height + dy });
    });
  }

  function cancel(state) {
    ++state.token;
    state.task?.cancel(); state.task = null;
    state.textLayer?.cancel(); state.textLayer = null;
    if (state.canvas) { state.canvas.width = 0; state.canvas.height = 0; state.canvas = null; }
    state.viewport.replaceChildren();
  }

  function hide(state, restoreFocus = true) {
    if (state === peekPane) endGesture();
    const returnFocus = state.returnFocus;
    const hadFocus = state.root.contains(document.activeElement);
    state.root.hidden = true; state.target = null; state.returnFocus = null;
    if (state === splitPane) splitter.sync();
    state.committedTarget = null; state.anchor = null; state.renderFocus = null;
    cancel(state); state.message.textContent = '';
    if (restoreFocus && hadFocus && returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
  }

  function controls(state, enabled) {
    const { select, minus, plus } = state.zoomControls;
    select.disabled = !enabled;
    minus.disabled = !enabled || state.scale / CSS_UNITS <= .2;
    plus.disabled = !enabled || state.scale / CSS_UNITS >= 5;
    if (state === peekPane) { go.disabled = !enabled; pin.disabled = !enabled; }
    else {
      pageInput.disabled = !enabled;
      previous.disabled = !enabled || state.target?.pageNumber <= 1;
      next.disabled = !enabled || state.target?.pageNumber >= (doc?.numPages ?? 0);
      fullPage.disabled = !enabled;
      placement.disabled = !doc;
    }
  }

  function show(state) {
    if (state.root.contains(document.activeElement)) state.renderFocus = document.activeElement;
    if (state.root.hidden) state.returnFocus = document.activeElement;
    state.root.hidden = false;
    if (state === peekPane) constrainPopup();
    else splitter.sync();
    state.message.textContent = 'Opening preview…';
    controls(state, false);
  }

  function report(state, error) {
    state.message.textContent = 'Preview unavailable: ' + (error.message || 'This page could not be rendered.');
    controls(state, false);
    onError(error);
  }

  async function render(state, target, preserveScroll = false) {
    if (!doc || disposed || state.root.hidden) return false;
    const snapshot = doc, documentEpoch = epoch;
    const anchor = preserveScroll && state.committedTarget === target
      ? state.canvas && !state.task
        ? { top: state.viewport.scrollTop / state.scale, left: state.viewport.scrollLeft / state.scale }
        : state.anchor
      : null;
    if (state.root.contains(document.activeElement)) state.renderFocus = document.activeElement;
    cancel(state);
    const token = state.token;
    const live = () => !disposed && snapshot === doc && documentEpoch === epoch &&
      token === state.token && !state.root.hidden;
    state.target = target;
    state.lastWidth = state.viewport.clientWidth;
    // The loading notice temporarily occupies viewport height. Include it so
    // fit-page uses the final reading area and does not trigger a resize loop.
    state.lastHeight = state.viewport.clientHeight + state.message.offsetHeight;
    state.message.textContent = 'Opening preview…';
    controls(state, false);
    try {
      const page = await snapshot.getPage(target.pageNumber);
      if (!live()) return false;
      const rotation = target.rotation ?? page.rotate;
      // Normalize once in PDF space, including non-zero CropBoxes.
      let region = null;
      if (target.rect) {
        region = target.rect.map((value, i) => Math.max(page.view[i % 2], Math.min(page.view[i % 2 + 2], value)));
        if (region[2] <= region[0] || region[3] <= region[1]) throw new Error('The selected region is outside this page.');
      }
      const base = cropBounds(page.getViewport({ scale: 1, rotation }), region);
      const available = Math.max(100, state.viewport.clientWidth || state.root.clientWidth || 360);
      const height = Math.max(1, state.viewport.clientHeight + state.message.offsetHeight);
      const fitWidth = (available - 16) / base.width;
      let scale = fitWidth;
      if (state.zoom === 'page-fit') scale = Math.min(scale, (height - 16) / base.height);
      else if (typeof state.zoom === 'number') scale = state.zoom * CSS_UNITS;
      // Fit-page may need a small scale after the divider shortens the viewport.
      scale = Math.max(.01, scale);
      const viewport = page.getViewport({ scale, rotation }), bounds = cropBounds(viewport, region);
      const ratio = Math.min(2, window.devicePixelRatio || 1,
        8192 / Math.max(1, bounds.width), 8192 / Math.max(1, bounds.height),
        Math.sqrt(MAX_PIXELS / Math.max(1, bounds.width * bounds.height)));
      const surface = element('div', 'previewSurface');
      surface.dataset.pageNumber = target.pageNumber;
      surface.toggleAttribute('data-region', !!region);
      surface.style.width = bounds.width + 'px'; surface.style.height = bounds.height + 'px';
      surface.style.setProperty('--total-scale-factor', viewport.scale * viewport.userUnit);
      surface.style.setProperty('--scale-round-x', '1px'); surface.style.setProperty('--scale-round-y', '1px');
      const canvas = element('canvas', 'previewCanvas');
      canvas.width = Math.max(1, Math.floor(bounds.width * ratio));
      canvas.height = Math.max(1, Math.floor(bounds.height * ratio));
      canvas.style.width = bounds.width + 'px'; canvas.style.height = bounds.height + 'px';
      canvas.setAttribute('aria-label', (region ? 'Region of page ' : 'Page ') + target.pageNumber);
      state.canvas = canvas; state.scale = scale;
      surface.append(canvas); state.viewport.replaceChildren(surface);
      state.task = page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport,
        transform: [ratio, 0, 0, ratio, -bounds.x * ratio, -bounds.y * ratio] });
      await state.task.promise;
      if (!live()) return false;
      state.task = null;
      state.message.textContent = '';
      if (state === peekPane) pageLabel.textContent = 'Page ' + target.pageNumber + ' of ' + snapshot.numPages;
      else {
        pageInput.max = String(snapshot.numPages); pageInput.value = String(target.pageNumber);
        splitPane.heading.textContent = region ? 'Pinned region' : 'Pinned page';
        fullPage.hidden = !region;
      }
      const { select } = state.zoomControls;
      select.value = [...select.options].some(option => option.value === String(state.zoom)) ? String(state.zoom) : 'custom';
      select.querySelector('[value=custom]').textContent = Math.round(scale / CSS_UNITS * 100) + '%';
      controls(state, true);
      const [left, top] = viewport.convertToViewportPoint(target.left ?? page.view[0], target.top ?? page.view[3]);
      state.viewport.scrollTop = Math.max(0, anchor ? anchor.top * scale : region ? 0 : top - 24);
      state.viewport.scrollLeft = Math.max(0, anchor ? anchor.left * scale : region ? 0 : left - 16);
      state.committedTarget = target;
      state.anchor = { top: state.viewport.scrollTop / scale, left: state.viewport.scrollLeft / scale };
      if (state.renderFocus?.isConnected && document.activeElement === document.body) {
        (state.renderFocus.disabled ? state === peekPane ? select : pageInput : state.renderFocus).focus({ preventScroll: true });
      }
      state.renderFocus = null;
      // The raster remains usable even when a malformed page has no text layer.
      // Each layer belongs to this render token and is cancelled on repaint.
      if (TextLayer) void renderText(state, page, viewport, bounds, surface, !!region, live);
      return true;
    } catch (error) {
      if (!live() || error.name === 'RenderingCancelledException') return false;
      report(state, error);
      return false;
    }
  }

  async function renderText(state, page, viewport, bounds, surface, cropped, live) {
    try {
      const text = await page.getTextContent();
      if (!live()) return;
      const offset = element('div', 'previewTextOffset');
      offset.style.width = viewport.width + 'px'; offset.style.height = viewport.height + 'px';
      offset.style.left = -bounds.x + 'px'; offset.style.top = -bounds.y + 'px';
      const layer = element('div', 'textLayer'); layer.style.visibility = 'hidden';
      offset.append(layer); surface.append(offset);
      const task = new TextLayer({ textContentSource: text, container: layer, viewport });
      state.textLayer = task;
      await task.render();
      if (!live()) return;
      if (cropped) {
        const box = surface.getBoundingClientRect();
        // Remove cropped-out runs from the DOM too, so copying a region cannot
        // include invisible text from the rest of the source page.
        for (const span of task.textDivs) {
          const rect = span.getBoundingClientRect();
          if (rect.left < box.left - 1 || rect.right > box.right + 1 ||
              rect.top < box.top - 1 || rect.bottom > box.bottom + 1) span.remove();
        }
      }
      layer.style.visibility = '';
      layer.dataset.ready = 'true';
      onTextLayer(layer);
    } catch (error) {
      if (live() && error.name !== 'AbortException') onError(error);
    }
  }

  async function openPeek(destination, { focus = true, title = 'Reference preview' } = {}) {
    if (!doc || disposed) return false;
    const snapshot = doc, documentEpoch = epoch;
    show(peekPane); cancel(peekPane);
    peekPane.heading.textContent = title;
    peekPane.target = null;
    const token = peekPane.token;
    pageLabel.textContent = '';
    if (focus) closePeekButton.focus({ preventScroll: true });
    try {
      const target = await resolvePreviewDestination(snapshot, destination);
      if (disposed || snapshot !== doc || documentEpoch !== epoch || token !== peekPane.token || peekPane.root.hidden) return false;
      return await render(peekPane, target);
    } catch (error) {
      if (!disposed && snapshot === doc && documentEpoch === epoch && token === peekPane.token && !peekPane.root.hidden) report(peekPane, error);
      return false;
    }
  }

  async function pinTarget(target, fromPeek = false) {
    if (!doc || disposed) return false;
    show(splitPane);
    if (fromPeek) {
      splitPane.returnFocus = peekPane.returnFocus;
      hide(peekPane, false);
      closeSplitButton.focus({ preventScroll: true });
    }
    return render(splitPane, target);
  }

  async function pinCurrent(pageNumber) {
    if (!doc || disposed) return false;
    const page = Math.min(doc.numPages, Math.max(1, Math.trunc(Number(pageNumber) || 1)));
    return pinTarget({ pageNumber: page, left: null, top: null, destination: [page - 1, { name: 'Fit' }] });
  }

  function pinRegion({ pageNumber, rect, rotation }) {
    if (!doc || !Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > doc.numPages ||
        !Array.isArray(rect) || rect.length !== 4 || !rect.every(Number.isFinite) ||
        rect[2] <= rect[0] || rect[3] <= rect[1] || ![0, 90, 180, 270].includes(rotation)) return Promise.resolve(false);
    return pinTarget({ pageNumber, rect: [...rect], rotation, left: null, top: null });
  }

  listen(closePeekButton, 'click', () => hide(peekPane));
  listen(closeSplitButton, 'click', () => hide(splitPane));
  listen(go, 'click', () => {
    const target = peekPane.target;
    if (!target) return;
    hide(peekPane);
    // The preview already resolved the named link; avoid a second asynchronous
    // lookup before the main reader follows this passage.
    void Promise.resolve().then(() => onNavigate([target.pageNumber - 1, { name: 'XYZ' }, target.left, target.top, null])).catch(onError);
  });
  listen(pin, 'click', () => { if (peekPane.target) void pinTarget(peekPane.target, true); });
  listen(previous, 'click', () => { if (splitPane.target) void pinCurrent(splitPane.target.pageNumber - 1); });
  listen(next, 'click', () => { if (splitPane.target) void pinCurrent(splitPane.target.pageNumber + 1); });
  listen(fullPage, 'click', () => { if (splitPane.target) void pinCurrent(splitPane.target.pageNumber); });
  listen(pageInput, 'change', () => {
    // Closing/disabling a dirty number input can itself emit change on blur.
    // That event must not reopen a pane or start a duplicate keyboard render.
    if (!splitPane.root.hidden && !pageInput.disabled) void pinCurrent(pageInput.value);
  });
  listen(pageInput, 'keydown', event => {
    if (event.key === 'Enter') { event.preventDefault(); void pinCurrent(pageInput.value); }
  });
  function changeZoom(state, value) {
    if (state.root.hidden || !state.target) return;
    if (typeof value === 'number' && !Number.isFinite(value)) return;
    state.zoom = typeof value === 'number' ? Math.min(5, Math.max(.2, value)) : value;
    void render(state, state.target, true);
  }
  listen(placement, 'change', () => { splitRoot.dataset.position = placement.value; splitter.sync(); });
  for (const state of [peekPane, splitPane]) {
    listen(state.viewport, 'scroll', () => {
      if (state.canvas && !state.task && state.committedTarget === state.target) {
        state.anchor = { top: state.viewport.scrollTop / state.scale, left: state.viewport.scrollLeft / state.scale };
      }
    });
    listen(state.root, 'keydown', event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); hide(state); }
    });
  }

  const observer = new ResizeObserver(entries => {
    for (const entry of entries) {
      if (entry.target === popupContainer) { constrainPopup(); continue; }
      const state = entry.target === peekPane.viewport ? peekPane : splitPane;
      const widthChanged = Math.abs(state.viewport.clientWidth - state.lastWidth) > 2;
      const heightChanged = state.zoom === 'page-fit' &&
        Math.abs(state.viewport.clientHeight + state.message.offsetHeight - state.lastHeight) > 2;
      if (!state.root.hidden && state.target && (widthChanged || heightChanged)) {
        void render(state, state.target, true);
      }
    }
  });
  observer.observe(peekPane.viewport); observer.observe(splitPane.viewport);
  if (popupContainer) observer.observe(popupContainer);
  controls(peekPane, false); controls(splitPane, false);

  return {
    setDocument(nextDoc) {
      ++epoch; hide(peekPane, false); hide(splitPane, false); doc = nextDoc;
      controls(peekPane, false); controls(splitPane, false);
    },
    peek: openPeek,
    pinCurrent,
    pinRegion,
    closePeek: () => hide(peekPane),
    closeSplit: () => hide(splitPane),
    dispose() {
      if (disposed) return;
      disposed = true; ++epoch;
      hide(peekPane, false); hide(splitPane, false); doc = null;
      observer.disconnect(); lifetime.abort();
    },
  };
}
