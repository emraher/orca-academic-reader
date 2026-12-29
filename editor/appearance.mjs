import { menuGroups } from './preferences.mjs';

// Estimate margins from a bounded sample of the rendered page, including
// figures and scans. Keep a safety border and limit cuts on sparse pages.
export function margins(data, width, height) {
  let left = width, top = height, right = -1, bottom = -1;
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      const i = (row * width + col) * 4;
      if (!data[i + 3] || Math.min(data[i], data[i + 1], data[i + 2]) >= 248) continue;
      left = Math.min(left, col); right = Math.max(right, col);
      top = Math.min(top, row); bottom = Math.max(bottom, row);
    }
  }
  if (right < 0) return [0, 0, 0, 0];
  const fraction = (n, size) => Math.max(0, Math.min(.23, n / size - .018));
  return [fraction(top, height), fraction(width - right - 1, width),
    fraction(height - bottom - 1, height), fraction(left, width)];
}

function measure(canvas) {
  const sample = document.createElement('canvas');
  const scale = Math.min(1, 960 / Math.max(canvas.width, canvas.height));
  sample.width = Math.max(1, Math.round(canvas.width * scale));
  sample.height = Math.max(1, Math.round(canvas.height * scale));
  const ctx = sample.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(canvas, 0, 0, sample.width, sample.height);
  const pixels = ctx.getImageData(0, 0, sample.width, sample.height);
  return margins(pixels.data, pixels.width, pixels.height);
}

export function createAppearance({ viewer, bus, preferences, signal, onChange }) {
  const $ = id => document.getElementById(id);
  const trim = $('trimMargins'), pages = $('viewer'), container = $('viewerContainer');
  const cuts = new Map();
  let previousFit, fittedScale, pendingPage;
  const listen = (node, type, fn) => node.addEventListener(type, fn, { signal });

  function focus(active) {
    $('appearance').hidePopover();
    document.body.classList.toggle('focusMode', active);
    $('exitFocus').hidden = !active;
    container.focus({ preventScroll: true });
  }
  listen($('enterFocus'), 'click', () => focus(true));
  listen($('exitFocus'), 'click', () => focus(false));
  listen(document, 'keydown', event => {
    if (event.key === 'Escape' && !event.defaultPrevented && !$('exitFocus').hidden &&
        !document.querySelector('dialog[open], #peekPanel:not([hidden]), .readerMenu, .regionOverlay')) focus(false);
  });
  const colors = document.querySelectorAll('[data-paper]');
  const { state, change: saveOption } = preferences;
  function paper(value) {
    $('readingWorkspace').dataset.paperStyle = value;
    for (const item of colors) item.setAttribute('aria-pressed', String(item.dataset.paper === value));
    saveOption('paper', value);
  }
  paper(state.paper);
  for (const button of colors) listen(button, 'click', () => paper(button.dataset.paper));
  for (const id of ['selectionTools', 'smartPreviews', 'ask']) {
    $(id).checked = state[id];
    listen($(id), 'change', () => saveOption(id, $(id).checked));
  }

  function showGroups() {
    const list = $('menuGroups');
    list.replaceChildren();
    for (const [index, id] of state.order.entries()) {
      const row = document.createElement('div'), label = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'checkbox'; input.checked = !state.hidden.includes(id);
      input.onchange = () => saveOption('hidden', input.checked
        ? state.hidden.filter(item => item !== id) : [...state.hidden, id]);
      label.append(input, menuGroups[id]); row.append(label);
      for (const step of [-1, 1]) {
        const move = document.createElement('button');
        move.textContent = step < 0 ? '↑' : '↓';
        move.title = 'Move ' + menuGroups[id] + (step < 0 ? ' up' : ' down');
        move.setAttribute('aria-label', move.title);
        move.disabled = !state.order[index + step];
        move.onclick = () => {
          const next = [...state.order];
          next.splice(index, 1); next.splice(index + step, 0, id);
          saveOption('order', next); showGroups();
          const buttons = list.children[index + step].querySelectorAll('button');
          ([...buttons].find(b => b.title === move.title && !b.disabled) ?? [...buttons].find(b => !b.disabled)).focus();
        };
        row.append(move);
      }
      list.append(row);
    }
  }
  listen($('actionOptions'), 'toggle', showGroups);
  listen($('resetMenu'), 'click', () => {
    state.order = Object.keys(menuGroups); state.hidden = []; state.ask = $('ask').checked = false;
    preferences.save(); showGroups();
  });

  function decorate(view) {
    const page = view.div;
    if (cuts.has(page)) return;
    if (!view.canvas?.width || !view.canvas.height) return;
    const values = measure(view.canvas);
    cuts.set(page, values);
    // The page and its text/annotation layers keep their full PDF coordinates.
    // Only the whitespace outside the visible rectangle is removed from layout.
    const [top, right, bottom, left] = values;
    const unit = view.viewport.scale * view.viewport.userUnit;
    for (const [name, size] of Object.entries({ top: top * view.height, right: right * view.width,
      bottom: bottom * view.height, left: left * view.width })) {
      page.style.setProperty('--cut-' + name, 'calc(var(--total-scale-factor) * ' + size / unit + 'px)');
    }
    page.classList.add('trimmed');
  }
  function clear() {
    for (const page of cuts.keys()) {
      page.classList.remove('trimmed');
      for (const side of ['top', 'right', 'bottom', 'left']) page.style.removeProperty('--cut-' + side);
    }
    cuts.clear();
    pages.classList.remove('trimPages');
    previousFit = fittedScale = pendingPage = null;
  }
  function fit(view) {
    const cut = cuts.get(view.div);
    if (!previousFit || !trim.checked) return;
    if (!cut) { pendingPage = view.id; return; }
    pendingPage = null;
    const [top, right, bottom, left] = cut;
    const w = (1 - left - right) * view.width;
    const h = (1 - top - bottom) * view.height;
    const ratio = Math.min((container.clientWidth - 24) / w,
      previousFit === 'page-fit' ? (container.clientHeight - 32) / h : Infinity);
    viewer.currentScale = Math.max(.2, Math.min(5, viewer.currentScale * ratio));
    fittedScale = viewer.currentScaleValue;
    container.scrollTop = view.div.offsetTop + top * view.height - 12;
    container.scrollLeft = view.div.offsetLeft + left * view.width - 12;
    viewer.update();
  }
  function refit() {
    if (fittedScale && fittedScale === viewer.currentScaleValue && previousFit) {
      fit(viewer.getPageView(viewer.currentPageNumber - 1));
    }
  }
  function change() {
    onChange();
    const number = viewer.currentPageNumber, view = viewer.getPageView(number - 1);
    if (!view) return;
    if (trim.checked) {
      const mode = viewer.currentScaleValue;
      previousFit = ['page-fit', 'page-width'].includes(mode) ? mode : null;
      pages.classList.add('trimPages');
      for (const canvas of pages.querySelectorAll('.page[data-loaded] .canvasWrapper canvas')) {
        const candidate = viewer.getPageView(Number(canvas.closest('.page').dataset.pageNumber) - 1);
        if (candidate?.renderingState === 3) decorate(candidate);
      }
      fit(view);
    } else {
      const restore = fittedScale === viewer.currentScaleValue && previousFit;
      clear();
      if (restore) viewer.currentScaleValue = restore;
      viewer.currentPageNumber = number;
    }
    viewer.update();
  }
  listen(trim, 'change', change);
  bus.on('pagerendered', event => {
    if (!trim.checked || event.error || event.cssTransform || !pages.contains(event.source.div)) return;
    decorate(event.source);
    if (event.pageNumber === pendingPage && pendingPage === viewer.currentPageNumber) fit(event.source);
  }, { signal });
  return {
    focus, refit,
    get pageFit() { return previousFit === 'page-fit' && fittedScale === viewer.currentScaleValue; },
    reset() { clear(); trim.checked = false; $('appearance').hidePopover(); },
  };
}
