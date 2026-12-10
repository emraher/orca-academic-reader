// Resize the pinned pane along the workspace's actual flex axis, including
// side placements that stack vertically in narrow windows.
export function createSplitDivider(root, { signal }) {
  const workspace = root.parentElement;
  const divider = document.createElement('div');
  divider.className = 'splitDivider'; divider.tabIndex = 0;
  divider.setAttribute('role', 'separator');
  divider.setAttribute('aria-label', 'Resize pinned pane');
  divider.setAttribute('aria-description', 'Drag or use arrow keys to resize. Hold Shift for larger steps.');
  if (root.id) divider.setAttribute('aria-controls', root.id);
  divider.title = 'Drag to resize pinned pane'; root.append(divider);
  const listen = (node, name, handler) => node.addEventListener(name, handler, { signal });
  const fractions = { x: null, y: null };
  let drag = null;

  function geometry() {
    const axis = getComputedStyle(workspace).flexDirection.startsWith('column') ? 'y' : 'x';
    const total = axis === 'x' ? workspace.clientWidth : workspace.clientHeight;
    return { axis, total, before: Number(getComputedStyle(root).order) < 0,
      size: axis === 'x' ? root.getBoundingClientRect().width : root.getBoundingClientRect().height,
      min: Math.min(axis === 'x' ? 240 : 140, total / 3),
      max: total - Math.min(axis === 'x' ? 280 : 160, total / 3) };
  }
  function announce(info, size) {
    divider.dataset.axis = info.axis; divider.dataset.edge = info.before ? 'end' : 'start';
    divider.setAttribute('aria-orientation', info.axis === 'x' ? 'vertical' : 'horizontal');
    for (const [name, value] of [['min', info.min], ['max', info.max], ['now', size]]) {
      divider.setAttribute('aria-value' + name, String(Math.round(value / info.total * 100)));
    }
    divider.setAttribute('aria-valuetext', Math.round(size / info.total * 100) + '% pinned');
  }
  function setSize(size, info = geometry()) {
    if (root.hidden || !info.total) return;
    size = Math.max(info.min, Math.min(info.max, size));
    fractions[info.axis] = size / info.total;
    root.style.setProperty(info.axis === 'x' ? '--pin-width' : '--pin-height', size / info.total * 100 + '%');
    announce(info, size);
  }
  function cancel() {
    if (!drag) return;
    const { pointerId } = drag; drag = null;
    delete workspace.dataset.splitResizing;
    if (divider.hasPointerCapture(pointerId)) divider.releasePointerCapture(pointerId);
  }
  function sync() {
    divider.hidden = root.hidden;
    if (root.hidden) { cancel(); return; }
    const info = geometry();
    if (!info.total) return;
    if (drag && (info.axis !== drag.axis || info.before !== drag.before || info.total !== drag.total)) cancel();
    if (fractions[info.axis] !== null) setSize(fractions[info.axis] * info.total, info);
    else announce(info, info.size);
  }
  listen(divider, 'pointerdown', event => {
    if (event.button !== 0 || !event.isPrimary || root.hidden) return;
    event.preventDefault(); cancel();
    const info = geometry();
    drag = { ...info, pointerId: event.pointerId, origin: info.axis === 'x' ? event.clientX : event.clientY };
    divider.setPointerCapture(event.pointerId); divider.focus({ preventScroll: true });
    workspace.dataset.splitResizing = info.axis;
  });
  listen(window, 'pointermove', event => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const point = drag.axis === 'x' ? event.clientX : event.clientY;
    setSize(drag.size + (point - drag.origin) * (drag.before ? 1 : -1));
  });
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    listen(window, name, event => { if (drag?.pointerId === event.pointerId) cancel(); });
  }
  listen(window, 'blur', cancel);
  listen(divider, 'keydown', event => {
    const info = geometry();
    const arrows = info.axis === 'x' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
    if (!arrows.includes(event.key) && !['Home', 'End'].includes(event.key)) return;
    event.preventDefault(); event.stopPropagation();
    cancel();
    if (event.key === 'Home') setSize(info.min, info);
    else if (event.key === 'End') setSize(info.max, info);
    else setSize(info.size + (event.shiftKey ? 40 : 10) * (event.key === arrows[0] ? -1 : 1) * (info.before ? 1 : -1), info);
  });
  const observer = new ResizeObserver(sync);
  observer.observe(workspace);
  signal.addEventListener('abort', () => { cancel(); observer.disconnect(); }, { once: true });
  sync();
  return { sync, cancel };
}
