// Visible-thumbnail eviction adapted from Presentation Viewer (MIT).
// Keep metadata buttons, release canvases and render tasks outside the viewport.
export function createThumbnails({ root, container, doc, onJump }) {
  const entries = new Map();
  const visible = new Set();
  let disposed = false;
  let running = 0;
  const buttons = [];

  function evict(button) {
    const entry = entries.get(button);
    if (entry) { entry.cancelled = true; entry.task?.cancel(); entries.delete(button); }
    button.querySelector('canvas')?.remove();
  }

  async function render(button) {
    const entry = { cancelled: false, task: null };
    entries.set(button, entry);
    running++;
    try {
      const page = await doc.getPage(Number(button.dataset.page));
      if (disposed || entry.cancelled) return;
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(140 / base.width, 220 / base.height) });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
      canvas.setAttribute('aria-hidden', 'true');
      entry.task = page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport });
      await entry.task.promise;
      if (!disposed && !entry.cancelled) button.prepend(canvas);
    } catch (error) {
      if (!disposed && !entry.cancelled) {
        button.title = 'Thumbnail unavailable';
        console.warn('Thumbnail:', error.message);
      }
    } finally {
      running--;
      pump();
    }
  }

  function pump() {
    if (disposed) return;
    for (const button of visible) {
      if (running >= 2) break;
      if (!entries.has(button)) void render(button);
    }
  }

  const observer = new IntersectionObserver(changes => {
    for (const change of changes) {
      if (change.isIntersecting) visible.add(change.target);
      else { visible.delete(change.target); evict(change.target); }
    }
    pump();
  }, { root, rootMargin: '180px' });
  const fragment = document.createDocumentFragment();
  for (let p = 1; p <= doc.numPages; p++) {
    const button = document.createElement('button');
    button.dataset.page = String(p); button.textContent = 'Page ' + p;
    button.onclick = () => onJump(p);
    fragment.append(button); buttons.push(button);
  }
  container.replaceChildren(fragment);
  for (const button of buttons) observer.observe(button);
  return {
    select(page) {
      for (const button of buttons) {
        if (Number(button.dataset.page) === page) button.setAttribute('aria-current', 'page');
        else button.removeAttribute('aria-current');
      }
    },
    dispose() {
      disposed = true; observer.disconnect(); visible.clear();
      for (const button of entries.keys()) evict(button);
      container.replaceChildren();
    },
  };
}
