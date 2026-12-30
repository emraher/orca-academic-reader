# Testing

## Automated checks

Requires Node.js >=22.13.0 and npm:

```sh
npm ci
npx playwright install chromium
npm run check
```

Use an installed Chrome instead of downloading Chromium:

```sh
PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' npm run check
```

Individual commands are `npm run build`, `npm run validate`, `npm test` and
`npm run test:browser`. Build before the other checks: they inspect or serve
`dist/`. GitHub Actions runs the full check on Node 24 / Ubuntu.

## Current coverage (2026-12-30)

**47 Node tests and 99 browser tests** pass locally on macOS 27.2.1 / Apple
Silicon, Node 26.15.0, Chrome 159.0.8154.59 and Playwright 1.65.2.

Node tests cover byte validation, replacement cancellation/failure recovery,
coordinate history, academic text analysis, preview destination validation,
search excerpts/ranges/selection and distribution assets/licences. They also
exercise line breaks and hyphen repair, prompt context, note grouping and
escaping Markdown and Quarto syntax inside source material. Reference tests
cover ambiguous matches, joint authors, year suffixes, wrapped citations,
numeric groups and ranges. Margin tests cover edge marks and blank pages.
Report tests verify that private notes are excluded. An unchanged
rebuild preserves watched files and directories so it does not remount Orca.
Every converted CMap is compared with its upstream mappings, and all 14 font
programs must survive WOFF packaging byte for byte. The package check rejects
binary/bytecode assets outside permitted image and web-font formats.

Browser tests run real PDF.js 6.5.438, its text/annotation layers and local worker
against synthetic fixtures and the documented Orca binary API mock. They cover:

- Rendering, selectable text, bookmarks, history, zoom/resize and lazy thumbnails.
- Valid WOFF loading and pixel-identical rendering of the 14 standard fonts;
  Japanese extraction/search through text CMaps; JPEG2000, CCITT fax images and
  ICC alternate colors with local JavaScript decoders and no WASM requests.
- Empty, corrupt, encrypted, no-outline and text-free input; stale/rapid/failed
  replacements; input-byte preservation, worker/subscription teardown and no
  document writes or requests outside the loopback origin.
- Linked citation/footnote previews, unavailable destinations, explicit jumps,
  independent pinned pages, bounded canvases and narrow stacked panes.
- Caption/equation detection, outline filtering/collapse, same-page section
  tracking, optional heading inference and honest empty states.
- Exact search selection, next/previous continuation, case/word/page/section-page
  scope, shared boundary pages, replacements, stale rows, delayed scope lookup
  and phrases spanning PDF line breaks.
- Preview lookup/render resize races, keyboard focus/Escape and editable ranges.
- Draggable/resizable reference popups with independent zoom, keyboard handles,
  workspace bounds, no duplicate text, and cleanup during a drag/pending paint.
- Divider dragging in all four placements, keyboard resizing, size limits,
  narrow stacking and cancellation during a pending pinned render.
- Independent pinned zoom with bounded canvases, all four pane placements,
  height-aware page fit, narrow stacking and no duplicated pinned-text excerpt.
- Region pinning through the context menu and a drawn rectangle, with exact
  cropped-pixel checks at all four page rotations; equation text alignment,
  high-density rendering, image-only pages, edge clamping, tiny selections,
  cancellation and return to whole-page reading.
- Selectable PDF text in popups and pinned pages/regions, crop-excluded text
  removal, zoom/placement alignment and late text extraction after replacement.
- Right-click and keyboard menus, word selection through links and highlights,
  dragged passages, page and region selection, cross-page quotes, chat prompts,
  local search and placement in a short dark window. Mock clipboard and Orca
  shell calls exercise copy fallback, URL encoding for Google and Scholar,
  cancellation and refusal without sending any queries or touching the system
  clipboard.
- Clean and Markdown copy, editable prompts with optional context, hover
  previews and focus, document changes, and a 360-pixel reader pane.
- Floating selection actions in main and pinned views, including dismissal
  with Escape, the full menu and the option to turn off the toolbar.
- Custom menu order and visibility, one-click highlighting with the last
  category, double-click zoom on a graphic and text selection on words.
- Explicit citekey input, citation preview, simulated clipboard copy and
  clearing the key when the PDF changes. A separate Quarto render resolved
  single-page and page-range citations against a synthetic bibliography.
- Hover and pinning for unlinked objects, citation lookup and backlinks,
  reference search, copy and Scholar requests through the mock host.
- Margin detection on regular and rotated pages, fit restoration, replacement
  cleanup, paper colors and focus mode.
- Referee categories, requested changes, opt-in reload, reclassification and
  export to Markdown and Quarto with ordinary notes excluded.
- PNG capture at four rotations with pixel checks. A rotated region can also
  supply a text highlight that lines up on the main page.
- Categorized highlights across pages and views, comments, filtering, undo,
  named bookmarks, jumps, opt-in storage, conflicting edits in two tabs,
  storage failures and isolation between PDF versions.
- Exact-copy page, zoom and scroll restoration, clearing positions across
  tabs, moving a comment to another page with fresh highlight coordinates,
  duplicate detection and review of saved notes after reopening a revised PDF.
- A full Chromium process restart with a temporary profile, closing before
  the last scroll frame and closing a stale tab after reading elsewhere.
  Adding and removing a saved set updates the other tab's load option without
  revealing the notes. Conflicting edits pause autosave.
- Opening Pages after navigation, releasing distant canvases at high pixel
  density and repainting an aligned highlight on a table after eviction.
- Markdown and Quarto exports through a mock Save As dialog. The local check
  also rendered the generated `.qmd` to HTML with Quarto 1.11.9 and verified
  the quotation, comment and bookmark.
- Space-drag panning across all three views, text input preservation, suppressed
  link activation while panning, window-blur cleanup and ordinary selection
  afterward. Coverage includes dragging after a zoom button retains focus and
  toggling the Hand tool for dragging without Space in all three views.
- The minimal default UI: one 44-pixel toolbar, whole-page fit, hidden sidebar
  and find box, search while typing, Cmd/Ctrl+F and on-demand advanced tools.

The worker-delay regressions expose PDF.js objects through a test-time module
route. The desktop observer lives in a separate prepared test plugin. Neither
ships in the normal distribution. Fixture provenance and regeneration are in
[tests/fixtures/README.md](../tests/fixtures/README.md).

## Build and validation boundaries

`build` copies required PDF.js assets from the pinned npm package into
`editor/vendor/` and the generated `dist/` package, including fonts, CMaps,
decoders, ICC profiles and licences. The root assets are committed because Orca
Git installs do not run a build. CI checks they match the pinned dependency.
QuickJS, test fixtures and Node tools are excluded from `dist/`. Generated
distribution folders, test results and captures stay out of Git.

`validate` checks the manifest offline against unmodified Orca 1.4.248 and
1.4.302 schemas and checks editor-entry existence. Orca's own validator/checker
performs additional integration checks:

```sh
orca plugin validate dist
orca plugin check dist
```

The browser suite cannot prove Orca editor routing, custom-protocol asset support
or native lifecycle behavior. [DESKTOP_ACCEPTANCE.md](DESKTOP_ACCEPTANCE.md)
records the separate installed-host evidence and Quarto reload reproduction.
The minimal design also has inspected light/dark browser captures and an
installed-host light capture under ignored `.orca/minimal-reader*.png`.

On 2026-12-30, Orca 1.4.323 validated and checked the development build.
Desktop captures showed both a synthetic PDF and a locally rendered four-page
Quarto fixture in dark mode. Some captures returned before the page text
appeared, so inspect the image even when the CLI reports success. The
360-pixel capture showed the full toolbar and page content. The desktop app
was visible, so the CLI refused simulated input. Interactive coverage came
from Chrome. The development folder was unloaded after those initial checks.

The later reading and referee tools were checked with the development folder
loaded again. The desktop capture showed the toolbar and the first page of
`tests/fixtures/quarto/reading-workshop.qmd` rendered as a PDF. Local Chrome
also previewed Table 1, Figure 1, Equation (1) and the author–year citation
on this paper and found three backlinks for the first reference. Quarto
1.11.9 rendered a generated referee report to HTML.

The local Chrome checks also used a [76-page difference-in-differences
guide](https://arxiv.org/abs/2503.13323) and a [two-column crop economics
paper](https://www.nature.com/articles/s41467-020-18725-w). Across seven
sampled pages the reader rendered text and showed the selection toolbar when
double-clicking words. Both PDFs reopened at the saved page and fit-width zoom
with zero measured vertical drift in the same-size window. Search, inferred
navigation and margin trimming ran with one worker per reader and no external
requests. The PDFs are outside the test suite and are not distributed.

## Restart and performance checks

On Orca 1.4.323 a temporary profile loaded a test copy of the built reader.
A test-only script used the reader controls to highlight a table row, add a
comment, enable local autosave and position history, and set the view. After
quitting that instance and opening the same synthetic PDF in a new Orca
process, the reader returned to page 183 at 100% zoom, 160 pixels into the
page. Notes stayed hidden until **Load saved notes** was selected. The comment
and category matched and the highlight's top-left corner was within 1.2 CSS
pixels of the text. The PDF checksum was unchanged.

Run the local scrolling benchmark from the repository root with Playwright's
Chromium or set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` as above.

```sh
npm run build
node tests/benchmark.mjs
```

The benchmark uses a 1152 × 820 viewport, 2× device scale and fit-width zoom.
It scrolls through the first and last parts of a 240-page appendix in two
200-frame runs. It then replaces the PDF three times. To check a long local
paper with embedded text, pass its path as the first argument. The test host
serves the reader on loopback and intercepts the fixture request locally.

Canvas estimates use the pixel dimensions of the main viewer canvases at
four bytes per pixel. The script reports the JavaScript heap separately after
garbage collection. Total process and GPU memory were not measured.
The reader aims for 128 MiB of main page pixels. Visible pages, neighboring
pages and active text selections take priority over this target.

The same benchmark ran against v0.2.0 and the local changes on the Mac above.
Each row shows the retained main canvas pixels after scrolling. Measurements
were identical at both stopping points for each build and paper.

| PDF | Runs per build | v0.2.0 | Local build |
| --- | ---: | ---: | ---: |
| Synthetic 240-page appendix | 3 | 301.6 MiB | 120.6 MiB |
| 76-page difference-in-differences guide | 1 | 244.2 MiB | 122.1 MiB |

The 95th percentile frame interval was 16.7–16.8 ms across both builds.
No measured interval exceeded 50 ms. After reaching page 236 the median
JavaScript heap was 7.6 MiB before and 6.7 MiB after the changes. Each
replacement settled with one PDF worker. These results cover the specified
Chrome workload. Desktop restart checks were performed separately in Orca.

## Remaining acceptance work

- Exercise OS clipboard copy, native Save As, Orca's external search confirmation and browser
  launch, host shortcut conflicts, full keyboard navigation, desktop nested
  links/history and repeated opening/closing.
- Extend the scrolling measurements to image-heavy scans and mixed page sizes.
  Profile the full desktop process and GPU memory on these inputs.
- Test Intel and SSH/paired hosts separately; browser fallback is excluded.
- Keep direct Quarto writes documented as an Orca 1.4.304 remount limitation.
  The optional atomic render command has separate desktop evidence.

Object/heading heuristics do not establish accuracy on arbitrary journal layouts.
Section search uses whole pages. OCR and password entry remain unsupported.
Position history is opt-in and only works with identical PDF bytes across sessions.
