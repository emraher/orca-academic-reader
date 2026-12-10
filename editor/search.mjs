// Keep matching and text-layer highlights in PDF.js. Only scope and direct
// selection are added here; the reader still dispatches its normal find events.
export function createFindController({ PDFFindController, eventBus, linkService }) {
  return new class extends PDFFindController {
    #firstPage = 1;
    #lastPage = Infinity;

    setDocument(document) {
      // PDFViewer emits pagesinit before attaching the new document. Preserve
      // the scope the reader configured there; only detachment clears it.
      if (!document) { this.#firstPage = 1; this.#lastPage = Infinity; }
      super.setDocument(document);
    }

    get resultsReady() { return Boolean(this.state?.query) && !this._dirtyMatch && !this._findTimeout; }

    setRange(firstPage, lastPage) {
      const pageCount = Math.max(1, linkService.pagesCount || 1);
      const page = (value, fallback) => Number.isFinite(Number(value))
        ? Math.max(1, Math.min(pageCount, Math.trunc(Number(value)))) : fallback;
      const first = page(firstPage, 1), last = page(lastPage, pageCount);
      const start = Math.min(first, last), end = Math.max(first, last);
      if (start === this.#firstPage && end === this.#lastPage) return false;
      this.#firstPage = start;
      this.#lastPage = end;
      // Reject clicks on old result rows while a new scoped search is pending.
      // The caller follows this with a fresh (type: '') PDF.js find event.
      this._dirtyMatch = true;
      return true;
    }

    match(query, pageContent, pageIndex) {
      const page = pageIndex + 1;
      return page < this.#firstPage || page > this.#lastPage
        ? [] : super.match(query, pageContent, pageIndex);
    }

    selectMatch(pageIndex, matchIndex) {
      if (!Number.isSafeInteger(pageIndex) || !Number.isSafeInteger(matchIndex) ||
          pageIndex < 0 || matchIndex < 0 || !this._pdfDocument || !this.state?.query ||
          this._dirtyMatch || this._findTimeout || this._pendingFindMatches.has(pageIndex) ||
          pageIndex + 1 < this.#firstPage || pageIndex + 1 > this.#lastPage ||
          matchIndex >= (this.pageMatches[pageIndex]?.length ?? 0)) return false;

      // PDF.js 6.5.438 has no public select-result operation. This small adapter
      // follows its #updateMatch/#updatePage protocol. Keep these protected fields
      // together and exercise the real next/previous/highlighter chain in browser
      // tests before changing the pinned PDF.js version.
      const oldPage = this.selected.pageIdx;
      this.selected.pageIdx = pageIndex;
      this.selected.matchIdx = matchIndex;
      Object.assign(this._offset, { pageIdx: pageIndex, matchIdx: matchIndex, wrapped: false });
      this._resumePageIdx = null;
      this._highlightMatches = true;
      this._scrollMatches = true;
      linkService.page = pageIndex + 1;

      const total = this.pageMatches.reduce((sum, matches) => sum + (matches?.length || 0), 0);
      const before = this.pageMatches.slice(0, pageIndex).reduce((sum, matches) => sum + (matches?.length || 0), 0);
      const matchesCount = { current: before + matchIndex + 1, total };
      if (oldPage !== -1 && oldPage !== pageIndex) {
        eventBus.dispatch('updatetextlayermatches', { source: this, pageIndex: oldPage });
      }
      eventBus.dispatch('updatefindcontrolstate', {
        source: this, state: 0, previous: false, entireWord: this.state.entireWord ?? false,
        rawQuery: this.state.query, matchesCount,
      });
      eventBus.dispatch('updatefindmatchescount', { source: this, matchesCount });
      eventBus.dispatch('updatetextlayermatches', { source: this, pageIndex });
      return true;
    }
  }({ eventBus, linkService });
}

export function searchExcerpt(text, index, length, radius = 65, breaks = []) {
  if (typeof text !== 'string' || !Number.isSafeInteger(index) || !Number.isSafeInteger(length) ||
      index < 0 || index >= text.length || length < 1) return { before: '', match: '', after: '' };
  const context = Number.isFinite(radius) ? Math.max(0, Math.trunc(radius)) : 65;
  const matchEnd = Math.min(text.length, index + length);
  let start = Math.max(0, index - context), end = Math.min(text.length, matchEnd + context);
  // PDF.js indexes UTF-16 code units. Do not cut a surrogate pair in the context.
  if (start > 0 && /[\uDC00-\uDFFF]/.test(text[start])) start--;
  if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1])) end++;
  // Text-layer offsets omit PDF line endings. Restore their display spacing
  // after slicing, so words are readable without shifting any match offsets.
  const display = (start, end) => {
    let value = '', cursor = start;
    for (const at of breaks) {
      if (at <= start || at > end || at >= text.length || at < cursor) continue;
      value += text.slice(cursor, at);
      if (!/\s/.test(text[at - 1]) && !/\s/.test(text[at])) value += ' ';
      cursor = at;
    }
    return value + text.slice(cursor, end);
  };
  return {
    before: (start ? '…' : '') + display(start, index),
    match: display(index, matchEnd),
    after: display(matchEnd, end) + (end < text.length ? '…' : ''),
  };
}
