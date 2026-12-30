import { categories } from './reading-tools.mjs';
import { validScale } from './state.mjs';

const preferencesKey = 'reader.preferences.v1';
const positionsKey = 'reader.positions.v1';
const defaults = {
  paper: 'white', selectionTools: true, smartPreviews: true, ask: false, remember: false,
  category: categories[0].id,
};
export const menuGroups = {
  formats: 'Copy as', highlight: 'Highlight', comment: 'Comment', find: 'Find in PDF',
  web: 'Web search', chat: 'Chat prompts', page: 'Page actions',
};
const groupKeys = Object.keys(menuGroups);

function read(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}
function write(key, value) {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch { return false; }
}

// The frame has no path or workspace ID. Use the same full-byte digest for
// positions and notes. No PDF text, filename or title goes into the history.
export async function documentKey(bytes) {
  try {
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
  } catch { return null; }
}

export function createPreferences() {
  const saved = read(preferencesKey);
  const state = { ...defaults };
  for (const [key, value] of Object.entries(defaults)) {
    if (typeof value === 'boolean' && typeof saved?.[key] === 'boolean') state[key] = saved[key];
  }
  if (['white', 'sepia', 'dark'].includes(saved?.paper)) state.paper = saved.paper;
  if (categories.some(c => c.id === saved?.category)) state.category = saved.category;
  const groups = value => Array.isArray(value) ? value.filter(id => groupKeys.includes(id)) : [];
  state.order = [...new Set([...groups(saved?.order), ...groupKeys])];
  state.hidden = groups(saved?.hidden);
  function save() {
    const ok = write(preferencesKey, state);
    document.getElementById('preferenceStatus').hidden = ok;
    return ok;
  }
  function change(key, value) {
    if (state[key] === value) return;
    state[key] = value;
    save();
  }
  return { state, change, save };
}

export function createPositionMemory({ preferences, getPosition, signal }) {
  let current = null, timer, lastPoint;
  const records = () => {
    const saved = read(positionsKey);
    return Array.isArray(saved) ? saved.filter(item => typeof item?.id === 'string') : [];
  };
  function flush() {
    clearTimeout(timer);
    if (!current || !preferences.state.remember) return;
    // Closing an editor can precede the final scroll event. Sample its actual
    // viewport, but never replay an idle tab's position over another reader's.
    const point = getPosition();
    if (!point) return;
    if (lastPoint && point.page === lastPoint.page && point.scale === lastPoint.scale) {
      // A restored page can be waiting for PDF.js to attach the actual page.
      // Don't let an intermediate scroll erase a more precise saved location.
      if (point.top == null || (point.left === lastPoint.left && point.top === lastPoint.top)) return;
    }
    if (read(preferencesKey)?.remember !== true) return;
    const entries = records().filter(entry => entry.id !== current);
    entries.unshift({ id: current, ...point });
    if (write(positionsKey, entries.slice(0, 60))) lastPoint = point;
    else document.getElementById('preferenceStatus').hidden = false;
  }
  function changed() {
    if (!current || !preferences.state.remember) return;
    clearTimeout(timer); timer = setTimeout(flush, 400);
  }
  function start(id, count) {
    clearTimeout(timer); lastPoint = null;
    current = id;
    if (!id || !preferences.state.remember) return;
    const item = records().find(record => record.id === id);
    if (!Number.isInteger(item?.page) || item.page < 1 || item.page > count) return;
    const target = { page: item.page, scale: validScale(item.scale) };
    if (Number.isFinite(item.left) && Number.isFinite(item.top)) Object.assign(target, { left: item.left, top: item.top });
    lastPoint = target;
    return target;
  }
  const toggle = document.getElementById('remember');
  toggle.checked = preferences.state.remember;
  window.addEventListener('storage', event => {
    if (event.key === positionsKey && current && preferences.state.remember) {
      // Writers put the updated document first. A newer position from
      // another tab supersedes even a pending save of our restored viewport.
      if (records()[0]?.id === current) {
        clearTimeout(timer);
        lastPoint = getPosition() ?? lastPoint;
      }
      return;
    }
    if (event.key && event.key !== preferencesKey) return;
    // A reader open in another tab can turn history off while a save is queued.
    toggle.checked = preferences.state.remember = read(preferencesKey)?.remember === true;
    if (!toggle.checked) { clearTimeout(timer); lastPoint = null; }
  }, { signal });
  toggle.addEventListener('change', () => {
    preferences.change('remember', toggle.checked);
    if (toggle.checked) flush();
    else {
      clearTimeout(timer); lastPoint = null;
      if (!write(positionsKey, null)) document.getElementById('preferenceStatus').hidden = false;
    }
  }, { signal });
  document.getElementById('viewerContainer').addEventListener('scrollend', flush, { signal });
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); }, { signal });
  return { start, changed, flush };
}
