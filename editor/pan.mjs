// The toolbar toggles a hand tool in every view; Space enables it temporarily.
export function createPanning(root, { toggle } = {}) {
  const lifetime = new AbortController();
  const listen = (node, type, handler) => node.addEventListener(type, handler, { capture: true, signal: lifetime.signal });
  const interactive = node => node instanceof Element && node.closest('input, textarea, select, button, [contenteditable]:not([contenteditable=false]), [role=button], [role=separator]');
  let armed = false, hand = false, gesture = null, suppressClick = false, pointer = null, pointerFocus = null;
  const scroller = node => node?.closest?.('#viewerContainer, .previewViewport');
  function overPage() {
    const node = pointer && scroller(document.elementFromPoint(pointer.x, pointer.y));
    return node && root.contains(node);
  }
  function refresh() {
    root.toggleAttribute('data-pan-ready', hand || armed);
    toggle?.setAttribute('aria-pressed', String(hand));
  }
  function end() {
    const old = gesture; gesture = null;
    delete root.dataset.panning;
    if (old?.node.hasPointerCapture(old.id)) old.node.releasePointerCapture(old.id);
  }
  function cancel() {
    end(); armed = false; refresh();
  }
  if (toggle) listen(toggle, 'click', () => { end(); hand = !hand; refresh(); });
  listen(window, 'pointerdown', event => { pointerFocus = event.target.closest?.('button'); });
  listen(window, 'keydown', event => {
    if (event.key === 'Tab') pointerFocus = null;
    // Pointer use of a toolbar button leaves it focused. The next Space over
    // the paper should pan, while Space on a focused control still activates it.
    const toolbarFocus = pointerFocus && event.target === pointerFocus && overPage();
    if (event.code !== 'Space' || event.altKey || event.ctrlKey || event.metaKey ||
        (interactive(event.target) && !toolbarFocus) || event.target.closest?.('a') || root.hasAttribute('data-region-selecting')) return;
    event.preventDefault(); armed = true; refresh();
  });
  listen(window, 'keyup', event => { if (event.code === 'Space') cancel(); });
  listen(window, 'blur', event => {
    // Capture listeners also see individual controls losing focus. Only a real
    // window blur should cancel a drag as it focuses the page under the pointer.
    if (event.target === window) { pointer = null; pointerFocus = null; cancel(); }
  });
  listen(root, 'pointerdown', event => {
    suppressClick = false;
    if (!(hand || armed) || root.hasAttribute('data-region-selecting') || event.button !== 0 || !event.isPrimary) return;
    const node = scroller(event.target);
    if (!node || interactive(event.target)) return;
    event.preventDefault(); event.stopImmediatePropagation(); end();
    window.getSelection()?.removeAllRanges();
    gesture = { node, id: event.pointerId, x: event.clientX, y: event.clientY, left: node.scrollLeft, top: node.scrollTop };
    node.setPointerCapture(event.pointerId); node.focus({ preventScroll: true });
    root.dataset.panning = ''; suppressClick = true;
  });
  listen(window, 'pointermove', event => {
    pointer = { x: event.clientX, y: event.clientY };
    if (!gesture || event.pointerId !== gesture.id) return;
    event.preventDefault();
    gesture.node.scrollLeft = gesture.left + gesture.x - event.clientX;
    gesture.node.scrollTop = gesture.top + gesture.y - event.clientY;
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    listen(window, type, event => { if (event.pointerId === gesture?.id) end(); });
  }
  listen(root, 'click', event => {
    if (!suppressClick || event.detail === 0) return;
    suppressClick = false; event.preventDefault(); event.stopImmediatePropagation();
  });
  refresh();
  return { cancel, dispose() { hand = false; cancel(); lifetime.abort(); } };
}
