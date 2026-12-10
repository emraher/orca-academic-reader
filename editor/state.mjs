export function clampPage(value, total) {
  const n = Number(value);
  return Math.max(1, Math.min(Math.max(1, total), Number.isFinite(n) ? Math.trunc(n) : 1));
}

export function validScale(value) {
  return ['page-width', 'page-fit', 'page-actual'].includes(value) ||
    (Number.isFinite(Number(value)) && Number(value) >= .2 && Number(value) <= 5) ? value : 'page-width';
}

// Entries can be page numbers or PDF coordinates. Normal scrolling never records a jump.
export class JumpHistory {
  constructor() { this.backStack = []; this.forwardStack = []; }
  record(from, to) {
    if (JSON.stringify(from) === JSON.stringify(to)) return;
    this.backStack.push(from);
    if (this.backStack.length > 200) this.backStack.shift();
    this.forwardStack = [];
  }
  back(current) {
    if (!this.backStack.length) return null;
    this.forwardStack.push(current);
    return this.backStack.pop();
  }
  forward(current) {
    if (!this.forwardStack.length) return null;
    this.backStack.push(current);
    return this.forwardStack.pop();
  }
}
