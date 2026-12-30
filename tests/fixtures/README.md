# Fixture provenance

`pdf.mjs` produces original synthetic PDF bytes under this repository's MIT
licence. Options produce multiple pages, named destinations, nested outlines,
URI links, text-free vector pages and a zero-page document. No private files or
third-party PDF content are used. The equation is ASCII, and the rectangles/table
lines are vector primitives. This is not a complex typesetting fidelity corpus.

The `tables: true` option creates a synthetic appendix with 48 groups and
eight estimates per row, each in a separate text run. The benchmark uses
240 pages. No source data or third-party papers are needed.

`academic.mjs` produces an original four-page MIT synthetic PDF with nested
sections, linked citations/footnotes, an unavailable destination, caption-led
figures/tables, a numbered equation and controlled search text. Options remove
bookmarks/text, put sections on shared boundary pages or add unlinked object
mentions, numbered and author–year citations and a wrapped reference. A revision
option moves a sentence from page 1 to page 3. A title option supplies PDF
metadata for testing saved notes across revisions. No journal or private
manuscript content is included.

`quarto/reading-workshop.qmd` is a four-page practice paper with fictional
research, citations, and a bibliography. Use Quarto with LuaLaTeX to render
it as a PDF for manual checks of unlinked previews, citation backlinks,
reading options and referee reports. It executes no code.

`encrypted.pdf.hex` stores the exact bytes of a PDF generated from
`makePdf({pages:1, outline:false})` using
qpdf 256-bit encryption (test passwords `reader` / `owner`). It contains only that
synthetic content and is also MIT. Reproduce, with qpdf installed:

```sh
node --input-type=module - <<'JS'
import { writeFileSync } from 'node:fs';
import { makePdf } from './tests/fixtures/pdf.mjs';
writeFileSync('/tmp/orca-reader-plain.pdf', makePdf({pages:1, outline:false}));
JS
qpdf --encrypt reader owner 256 -- /tmp/orca-reader-plain.pdf /tmp/orca-reader-encrypted.pdf
xxd -p /tmp/orca-reader-encrypted.pdf > tests/fixtures/encrypted.pdf.hex
```

qpdf randomizes encryption metadata: reproduced bytes will differ. qpdf is only
needed to regenerate the checked-in fixture, not to build or run tests.

`quarto/desktop.qmd` is an original synthetic manuscript under this repository's
MIT licence. Quarto 1.10.18 / LuaLaTeX (TinyTeX 2026) produces four pages with
embedded Latin Modern fonts, mathematical notation, Unicode text, a table,
vector chart, internal links, bookmarks, four search matches and revision markers.
It executes no code and includes no private manuscript or journal content.
Generated PDF/TeX files and desktop evidence stay under ignored `.orca/`.

## Support assets

`support-assets.mjs` creates original PDFs that exercise the 14 unembedded standard
fonts, Japanese predefined CMaps, JPEG2000, CCITT Group 4 and ICC alternate colors.
Its tiny image payloads were generated from a quadrant grid and checkerboard with
Pillow/OpenJPEG 2.5.4; they contain no manuscript data or executable code. Upstream
font inputs used for rendering comparisons come from the pinned npm dependency
at test time and are not embedded in these PDF fixtures.
