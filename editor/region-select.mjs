// Store rectangles in PDF coordinates so crops survive zoom and rotated pages.
export function createRegionSelection({ root, container, onPin }) {
  const lifetime = new AbortController();
  let selection = null;
  const listen = (node, type, handler) => node.addEventListener(type, handler, { signal: lifetime.signal });
  function cancel() {
    const old = selection; selection = null;
    delete root.dataset.regionSelecting;
    if (!old) return;
    old.events.abort(); old.overlay.remove(); old.tools.remove();
    if (old.id !== null && old.overlay.hasPointerCapture(old.id)) old.overlay.releasePointerCapture(old.id);
    container.focus({ preventScroll: true });
  }
  function begin(view, onRegion = onPin) {
    cancel();
    if (!view?.canvas || !view.pdfPage) return;
    const overlay = document.createElement('div'); overlay.className = 'regionOverlay';
    overlay.tabIndex = 0; overlay.setAttribute('aria-label', onRegion === onPin ? 'Draw a region to pin' : 'Draw a region to capture');
    const rectangle = document.createElement('div'); rectangle.className = 'regionRectangle'; rectangle.hidden = true;
    overlay.append(rectangle); view.div.append(overlay);
    const tools = document.createElement('div'); tools.className = 'regionTools'; tools.setAttribute('role', 'status');
    const hint = document.createElement('span'); hint.textContent = 'Drag around a figure, table or equation. Escape cancels.';
    const stop = document.createElement('button'); stop.type = 'button'; stop.textContent = 'Cancel';
    tools.append(hint, stop); root.append(tools);
    const events = new AbortController();
    const state = selection = { overlay, tools, events, id: null, start: null, width: container.clientWidth, height: container.clientHeight };
    root.dataset.regionSelecting = ''; overlay.focus({ preventScroll: true });
    stop.addEventListener('click', cancel, { signal: events.signal });
    const point = event => {
      const box = view.canvas.getBoundingClientRect();
      return { x: Math.min(box.width, Math.max(0, event.clientX - box.left)),
        y: Math.min(box.height, Math.max(0, event.clientY - box.top)), box };
    };
    const move = event => {
      const end = point(event), start = state.start;
      const page = view.div.getBoundingClientRect();
      Object.assign(rectangle.style, {
        left: end.box.left - page.left + Math.min(start.x, end.x) + 'px',
        top: end.box.top - page.top + Math.min(start.y, end.y) + 'px',
        width: Math.abs(end.x - start.x) + 'px', height: Math.abs(end.y - start.y) + 'px',
      });
      return end;
    };
    overlay.addEventListener('pointerdown', event => {
      if (event.button !== 0 || !event.isPrimary) return;
      event.preventDefault(); event.stopPropagation();
      state.id = event.pointerId; state.start = point(event);
      state.scroll = [container.scrollLeft, container.scrollTop];
      overlay.setPointerCapture(event.pointerId); rectangle.hidden = false; move(event);
    }, { signal: events.signal });
    overlay.addEventListener('pointermove', event => {
      if (state.start && event.pointerId === state.id) move(event);
    }, { signal: events.signal });
    overlay.addEventListener('pointerup', event => {
      if (!state.start || event.pointerId !== state.id) return;
      const end = move(event), start = state.start;
      if (Math.abs(end.x - start.x) < 8 || Math.abs(end.y - start.y) < 8) {
        state.start = null; rectangle.hidden = true;
        if (overlay.hasPointerCapture(state.id)) overlay.releasePointerCapture(state.id);
        return;
      }
      const viewport = view.viewport;
      const pdfPoint = p => viewport.convertToPdfPoint(p.x * viewport.width / end.box.width, p.y * viewport.height / end.box.height);
      const a = pdfPoint(start), b = pdfPoint(end);
      const target = { pageNumber: view.id, rotation: viewport.rotation,
        rect: [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])] };
      cancel(); void onRegion(target);
    }, { signal: events.signal });
    overlay.addEventListener('pointercancel', cancel, { signal: events.signal });
    overlay.addEventListener('lostpointercapture', () => { if (state.start) cancel(); }, { signal: events.signal });
  }
  listen(window, 'keydown', event => {
    if (event.key === 'Escape' && selection) { event.preventDefault(); cancel(); }
  });
  listen(container, 'scroll', () => {
    if (selection?.start && (selection.scroll[0] !== container.scrollLeft || selection.scroll[1] !== container.scrollTop)) cancel();
  });
  listen(window, 'blur', cancel);
  const observer = new ResizeObserver(() => {
    if (selection && (container.clientWidth !== selection.width || container.clientHeight !== selection.height)) cancel();
  });
  observer.observe(container);
  return { begin, cancel, dispose() { cancel(); observer.disconnect(); lifetime.abort(); } };
}
