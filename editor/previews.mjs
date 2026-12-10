// Companion views share the active PDFDocumentProxy, never another loading task.
// Keep their render tasks/canvases independent from PDFViewer and its page cache.
const MAX_PIXELS = 4_000_000;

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

export function createPreviews({ peekRoot, splitRoot, onNavigate = () => {}, onError = () => {} }) {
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
    const excerpt = element('p', 'previewText');
    excerpt.setAttribute('aria-label', 'Text near the destination');
    header.append(heading); root.replaceChildren(header, message, viewport, excerpt);
    return { root, header, heading, viewport, message, excerpt, token: 0, task: null,
      canvas: null, target: null, scale: 1, lastWidth: 0, returnFocus: null,
      committedTarget: null, anchor: null, renderFocus: null };
  }

  const peekPane = pane(peekRoot, 'Reference preview');
  const pageLabel = element('span', 'previewPageLabel'); pageLabel.id = 'peekPageLabel';
  const go = button('peekGo', 'Go to passage');
  const pin = button('peekPin', 'Pin beside text');
  const closePeekButton = button('peekClose', 'Close preview');
  const peekActions = element('div', 'previewActions');
  peekActions.append(go, pin, closePeekButton);
  peekPane.header.append(pageLabel, peekActions);

  const splitPane = pane(splitRoot, 'Pinned page');
  const previous = button('splitPrev', '‹'); previous.setAttribute('aria-label', 'Previous pinned page');
  const next = button('splitNext', '›'); next.setAttribute('aria-label', 'Next pinned page');
  const pageInput = element('input'); pageInput.id = 'splitPage'; pageInput.type = 'number';
  pageInput.min = '1'; pageInput.value = '1'; pageInput.setAttribute('aria-label', 'Pinned page');
  const closeSplitButton = button('splitClose', 'Close split view');
  const splitActions = element('div', 'previewActions');
  splitActions.append(previous, pageInput, next, closeSplitButton);
  splitPane.header.append(splitActions);

  function cancel(state) {
    ++state.token;
    state.task?.cancel(); state.task = null;
    if (state.canvas) { state.canvas.width = 0; state.canvas.height = 0; state.canvas = null; }
    state.viewport.replaceChildren();
    state.excerpt.textContent = '';
  }

  function hide(state, restoreFocus = true) {
    const returnFocus = state.returnFocus;
    const hadFocus = state.root.contains(document.activeElement);
    state.root.hidden = true; state.target = null; state.returnFocus = null;
    state.committedTarget = null; state.anchor = null; state.renderFocus = null;
    cancel(state); state.message.textContent = '';
    if (restoreFocus && hadFocus && returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
  }

  function controls(state, enabled) {
    if (state === peekPane) { go.disabled = !enabled; pin.disabled = !enabled; }
    else {
      pageInput.disabled = !enabled;
      previous.disabled = !enabled || state.target?.pageNumber <= 1;
      next.disabled = !enabled || state.target?.pageNumber >= (doc?.numPages ?? 0);
    }
  }

  function show(state) {
    if (state.root.contains(document.activeElement)) state.renderFocus = document.activeElement;
    if (state.root.hidden) state.returnFocus = document.activeElement;
    state.root.hidden = false;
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
    state.message.textContent = 'Opening preview…';
    controls(state, false);
    try {
      const page = await snapshot.getPage(target.pageNumber);
      if (!live()) return false;
      const base = page.getViewport({ scale: 1 });
      const available = Math.max(100, state.viewport.clientWidth || state.root.clientWidth || 360);
      const scale = Math.min(2, Math.max(0.1, (available - 16) / base.width));
      const viewport = page.getViewport({ scale });
      const ratio = Math.min(2, window.devicePixelRatio || 1,
        8192 / Math.max(1, viewport.width), 8192 / Math.max(1, viewport.height),
        Math.sqrt(MAX_PIXELS / Math.max(1, viewport.width * viewport.height)));
      const canvas = element('canvas', 'previewCanvas');
      canvas.width = Math.max(1, Math.floor(viewport.width * ratio));
      canvas.height = Math.max(1, Math.floor(viewport.height * ratio));
      canvas.style.width = viewport.width + 'px'; canvas.style.height = viewport.height + 'px';
      canvas.setAttribute('aria-label', 'Page ' + target.pageNumber);
      state.canvas = canvas; state.scale = scale;
      state.viewport.replaceChildren(canvas);
      state.task = page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport,
        transform: ratio === 1 ? null : [ratio, 0, 0, ratio, 0, 0] });
      await state.task.promise;
      if (!live()) return false;
      state.task = null;
      state.message.textContent = '';
      if (state === peekPane) pageLabel.textContent = 'Page ' + target.pageNumber + ' of ' + snapshot.numPages;
      else { pageInput.max = String(snapshot.numPages); pageInput.value = String(target.pageNumber); }
      controls(state, true);
      const [left, top] = viewport.convertToViewportPoint(target.left ?? page.view[0], target.top ?? page.view[3]);
      state.viewport.scrollTop = Math.max(0, anchor ? anchor.top * scale : top - 24);
      state.viewport.scrollLeft = Math.max(0, anchor ? anchor.left * scale : left - 16);
      state.committedTarget = target;
      state.anchor = { top: state.viewport.scrollTop / scale, left: state.viewport.scrollLeft / scale };
      if (state.renderFocus?.isConnected && document.activeElement === document.body) {
        (state.renderFocus.disabled ? pageInput : state.renderFocus).focus({ preventScroll: true });
      }
      state.renderFocus = null;
      // An accessible/selectable excerpt complements the raster preview. Text
      // failures do not discard a successfully rendered scanned/image page.
      void page.getTextContent().then(content => {
        if (!live()) return;
        const items = content.items.filter(item => typeof item.str === 'string' && item.str.trim());
        if (!items.length) { state.excerpt.textContent = 'This page has no embedded text.'; return; }
        let first = 0;
        if (target.top !== null) {
          let distance = Infinity;
          items.forEach((item, index) => {
            const delta = Math.abs((item.transform?.[5] ?? 0) - target.top);
            if (delta < distance) { distance = delta; first = index; }
          });
        }
        state.excerpt.textContent = items.slice(Math.max(0, first - 1), first + 12)
          .map(item => item.str).join(' ').slice(0, 1600);
      }).catch(() => { if (live()) state.excerpt.textContent = 'Text preview is unavailable for this page.'; });
      return true;
    } catch (error) {
      if (!live() || error.name === 'RenderingCancelledException') return false;
      report(state, error);
      return false;
    }
  }

  async function openPeek(destination) {
    if (!doc || disposed) return false;
    const snapshot = doc, documentEpoch = epoch;
    show(peekPane); cancel(peekPane);
    peekPane.target = null;
    const token = peekPane.token;
    pageLabel.textContent = '';
    closePeekButton.focus({ preventScroll: true });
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
  listen(pageInput, 'change', () => {
    // Closing/disabling a dirty number input can itself emit change on blur.
    // That event must not reopen a pane or start a duplicate keyboard render.
    if (!splitPane.root.hidden && !pageInput.disabled) void pinCurrent(pageInput.value);
  });
  listen(pageInput, 'keydown', event => {
    if (event.key === 'Enter') { event.preventDefault(); void pinCurrent(pageInput.value); }
  });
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
      const state = entry.target === peekPane.viewport ? peekPane : splitPane;
      if (!state.root.hidden && state.target && Math.abs(state.viewport.clientWidth - state.lastWidth) > 2) {
        void render(state, state.target, true);
      }
    }
  });
  observer.observe(peekPane.viewport); observer.observe(splitPane.viewport);
  controls(peekPane, false); controls(splitPane, false);

  return {
    setDocument(nextDoc) {
      ++epoch; hide(peekPane, false); hide(splitPane, false); doc = nextDoc;
      controls(peekPane, false); controls(splitPane, false);
    },
    peek: openPeek,
    pinCurrent,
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
