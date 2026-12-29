import { referenceAt } from './reference-actions.mjs';

// Prefer embedded internal destinations. Hover never executes a link.
export function createHoverPreview({ container, panel, previews, getDocument, canInfer, infer, signal }) {
  const destinations = new WeakMap();
  const listen = (node, type, fn) => node.addEventListener(type, fn, { signal });
  let pending = null, opening, closing, temporary = false, origin;
  function stop() {
    clearTimeout(opening); clearTimeout(closing); pending = null;
  }
  function cancel() {
    stop();
    if (temporary) previews.closePeek();
    temporary = false;
  }
  function keep() { stop(); temporary = false; }
  function leave() {
    stop();
    if (temporary) closing = setTimeout(cancel, 450);
  }
  listen(container, 'pointermove', event => {
    const point = { x: event.clientX, y: event.clientY };
    if (temporary && !panel.hidden && !closing && Math.hypot(point.x - origin.x, point.y - origin.y) > 20) leave();
    const link = event.target.closest('.annotationLayer [data-internal-link] a[data-element-id]');
    const layer = event.target.closest('.textLayer');
    if ((!link && (!layer || !canInfer())) || event.pointerType === 'touch' || event.buttons || !panel.hidden ||
        container.closest('[data-pan-ready], [data-region-selecting]') || !getSelection().isCollapsed) return;
    const doc = getDocument();
    if (!doc) return;
    stop();
    const token = pending = {};
    opening = setTimeout(async () => {
      try {
        let dest, title;
        if (link) {
          const page = await doc.getPage(Number(link.closest('.page').dataset.pageNumber));
          if (!destinations.has(page)) {
            const annotations = await page.getAnnotations({ intent: 'display' });
            destinations.set(page, new Map(annotations.filter(item => item.dest).map(item => [item.id, item.dest])));
          }
          dest = destinations.get(page).get(link.dataset.elementId);
        } else {
          if (!canInfer()) return;
          const hit = referenceAt(layer, point);
          if (!hit) return;
          ({ dest, title } = await infer(hit) ?? {});
        }
        if (!dest || pending !== token || !panel.hidden || !(link ?? layer).matches(':hover') ||
            !getSelection().isCollapsed || doc !== getDocument()) return;
        temporary = true; origin = point;
        await previews.peek(dest, { focus: false, title });
      } catch { /* A click still provides the full unavailable-destination message. */ }
    }, 480);
  });
  listen(container, 'pointerout', event => {
    if (event.target.closest('.annotationLayer a, .textLayer')) leave();
  });
  listen(panel, 'pointerenter', () => { clearTimeout(closing); closing = null; });
  listen(panel, 'pointerleave', leave);
  listen(panel, 'focusin', keep);
  listen(window, 'pointerdown', event => {
    if (panel.contains(event.target)) keep();
    else cancel();
  });
  listen(window, 'keydown', event => {
    if (event.key === 'Escape' || event.code === 'Space') cancel();
  });
  listen(container, 'scroll', cancel);
  listen(window, 'blur', cancel);
  signal.addEventListener('abort', cancel, { once: true });
  return { cancel, keep };
}
