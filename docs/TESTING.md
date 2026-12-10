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

## Current coverage (2026-12-10)

**35 Node tests and 56 browser tests** pass locally on macOS 15.7.3 / Apple
Silicon, Node 26.12.1, Chrome 157.0.8103.52 and Playwright 1.65.2.

Node tests cover byte validation, replacement cancellation/failure recovery,
coordinate history, academic text analysis, preview destination validation,
search excerpts/ranges/selection and distribution assets/licences. An unchanged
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

## Remaining acceptance work

- Exercise OS clipboard copy, host shortcut conflicts, full keyboard navigation,
  desktop nested links/history and repeated opening/closing.
- Expand complex-font/image/decoder, oversized-host and large-document coverage;
  measure memory and render performance. Worker counts are not memory profiles.
- Test Intel and SSH/paired hosts separately; browser fallback is excluded.
- Keep direct Quarto writes documented as an Orca 1.4.304 remount limitation.
  The optional atomic render command has separate desktop evidence.

Object/heading heuristics do not establish accuracy on arbitrary journal layouts.
Section search uses whole pages. There is no OCR, password entry or cross-session
state restoration; those are not implied by passing fixtures.
