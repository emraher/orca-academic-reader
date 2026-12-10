# Orca desktop acceptance — 2026-12-10

The reader opens and renders in Orca **1.4.304**. Native editor switching and
local worker loading pass. **Five actual Quarto recompiles pass when the finished
PDF is published atomically. Direct Quarto writes fail the same-frame test on
the first replacement.** This leaves unrestricted recompilation acceptance open.

This record describes the original installed-host baseline. Later academic
navigation and the minimal reader design are covered in [TESTING.md](TESTING.md).
The updated reader also rendered the synthetic academic fixture in the installed
app with no reported errors; its light capture is
`.orca/minimal-reader-desktop.png`. The Orca installation remains unchanged.

## Environment

macOS 15.7.3 / Apple Silicon; Orca 1.4.304 from `/Applications/Orca.app`, CLI on
PATH; Node v26.12.1, npm 11.20.0; Quarto 1.10.18, Pandoc 3.10, LuaHBTeX 1.24.0
(TinyTeX 2026). Browser regressions use Chrome 157.0.8103.52 / Playwright 1.65.2.
This supersedes the earlier baseline where Orca was unavailable.

The app's own CLI help and version-matched plugin-authoring/computer-use guides
were read. `orca plugin validate dist --json` and `orca plugin check dist --json`
pass with no issues or warnings. Development loading/approval succeeds with
`execution: sandboxed-ui`, PDF editor contribution, **capabilities: []**. No host
worker, private RPC, debugger injection, filesystem grant or upstream patch was
introduced.

## PDF editor selection

The normal, uninstrumented `local.academic-reader` build opened the generated
four-page PDF in a folder workspace. Background accessibility actions switched
the native **Source** radio to selected, revealing Orca's native PDF preview,
then selected **Academic Reader**, which rendered `Read only · 4 pages` again.
The native viewer does not prevent explicit selection on this host version.

Screenshots from `orca plugin shot ... --editor ...` settled successfully,
subscribed to the byte document and reported `errors: []`. Visual inspection
confirmed readable pages and the empty-outline state. Separate real-window
inspection of the Methods bookmark confirmed page 2, embedded mathematical
notation and Türkiye/café/naïve. `pdffonts` confirms embedded/subset fonts with
Unicode maps, including Latin Modern Math. Dark theme was exercised; a requested
light capture does not change an onscreen app's theme, so light is not accepted.

| Input | Actual desktop result |
| --- | --- |
| Synthetic Quarto manuscript | Four readable pages, bookmarks, real maths/fonts and text selection |
| Corrupt bytes | `PDF unavailable: Invalid PDF structure.` |
| Empty file | `PDF unavailable: This PDF is empty.` |
| Encrypted fixture | `PDF unavailable: Password-protected PDFs are not supported.` |
| Valid PDF without bookmarks | Two pages; `This PDF has no embedded bookmarks. Use Pages or Search.` |

These error messages are intentional UI states, not exceptions in Orca's
`errors` array. Screenshot success alone does not prove their wording; the PNGs
were inspected.

## Local worker and repeated Quarto reloads

`tests/fixtures/quarto/desktop.qmd` is an original MIT synthetic manuscript.
The desktop harness compiles it, changes revision markers and recompiles it
five times. It uses a separate temporary plugin copy with the same runtime
modules/assets, a distinct test label and a test-only observer. Normal dist is
never instrumented. This avoids concurrent dev-folder rebuilds confounding the
measurement.

The observer records a random frame ID, public SDK document versions and input
SHA-256, real Worker construction/termination and the worker's `ready` handshake,
canvas pixels, text-selection success and reading controls. A tiny accessibility
status exposes these records to the public `orca computer` API. No DevTools
window, `plugin open` or `plugin shot` is used during the reload loop: opening an
editor for a shot can itself remount it. Console logs alone were not available
through `plugin logs`; the live accessibility observation resolves that gap.

The atomic run retained one frame ID for versions 1 through 6:

| Revision | Page | Zoom | Scroll top (CSS px) | Search | Workers created / live |
| --- | --- | --- | --- | --- | --- |
| 1 | 3 | 123% | 2943.5 | 3 / 4 | 1 / 1 |
| 2 | 3 | 123% | 2943.5 | 3 / 4 | 2 / 1 |
| 3 | 3 | 123% | 2943.5 | 3 / 4 | 3 / 1 |
| 4 | 3 | 123% | 2943.5 | 3 / 4 | 4 / 1 |
| 5 | 3 | 123% | 2943.5 | 3 / 4 | 5 / 1 |
| 6 | 3 | 123% | 2943.5 | 3 / 4 | 6 / 1 |

Each worker used the bundled
`orca-plugin-frame://<plugin-key>/editor/vendor/build/pdf.worker.mjs` URL and
completed its real handshake. Canvas pixels were nonblank; DOM text selection
succeeded; no HTTP(S) resources were observed. Input-byte hashes matched the
finished file on each revision and the reader left that file's SHA-256 unchanged.
The tab remained clean. The watcher delivered replacements without clicking
Reload or accepting a prompt while this workspace was active. An earlier check
in an inactive workspace delivered its update when that PDF was reactivated;
background-workspace delivery is not claimed.

Atomic publication compiles a **sibling source with a distinct basename**, then
renames its completed PDF over the live path on the same filesystem. Failed
compilation leaves the previous live PDF untouched. Quarto's `--output` option
alone was insufficient here: LaTeX still used the source basename during its
passes. The harness shares the staged-source implementation with
`npm run render:pdf -- /path/to/paper.qmd`. The command supports standalone
documents and publishes `<source basename>.pdf` next to the source.
The shared command passed five reloads on installed Orca 1.4.304 at page 3 and
120% zoom. A separate real Quarto failure check confirmed the existing PDF's
bytes and file identity stayed unchanged.

## Direct-write failure and fix boundary

`npm run test:desktop` compiles directly to the live `paper.pdf`. Its first
replacement changed the frame UUID and reset SDK version/document-event counts
to 1. It exits nonzero with:

```text
The viewer remounted; this is not a same-frame reload
```

The probe deliberately seeds page/zoom/search on a new frame, so seeing those
controls alone would produce a false pass. The strict frame identity assertion
detects that remount. The uninstrumented reader starts from its defaults on a
new frame. The SDK has no stable workspace/file identity for safe restoration;
fingerprint-only storage would mix identical files across workspaces. Keep the
direct-write regression failing until host lifecycle/identity support resolves
it. No Orca modification or unsafe persistence workaround was made.

A separate, fixable remount source was our build deleting/recreating all of
dist. The build now stages outside the watched folder and compares bytes before
atomically replacing changed files; an unchanged build now reports zero changed
entries and preserves file/directory inode and mtime. A Node regression covers
this. Changed source still correctly triggers a development reload.

## Reproduce

Requires the installed desktop app with CLI/accessibility access, Quarto and
LuaLaTeX. Keep one Orca main window open and this synthetic PDF's workspace
active throughout the measured loop.

```sh
npm run prepare:desktop
# Substitute the temporary directory printed by prepare:
orca plugin dev load /path/printed/by/prepare --json
# Inspect the proposed sandboxed editor grants; approve the returned fingerprint.
npm run test:desktop -- --atomic
```

The runner unloads its test plugin even on failure. To reproduce the direct
failure, load **the same prepared directory** again, then run:

```sh
npm run test:desktop
```

Reports are written to ignored
`.orca/desktop-acceptance/reload-report-{atomic,direct}.json`. They include
timestamps, baseline and observed snapshots, assertions and failures. Temporary
setup failures (including a missing initial PDF after an unsuccessful staged
output attempt) were corrected before the results above were measured. Do not
count those attempts or a screenshot as a successful reload test.

Other executed checks:

```sh
PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' npm run check
orca plugin test . --json
orca plugin validate dist --json
orca plugin check dist --json
```

At this baseline, **12 Node tests and 13 browser tests** passed; Orca's test runner separately
passes the same 12 Node tests (it does not run the browser specs). The browser
regression covers five replacements, zoom/search/page retention, one worker and
zero writes/external requests. Orca's runner emits a Node 26 `module.register`
deprecation warning; no test fails. Hosted CI was not run.

## Remaining coverage limits

Direct-write continuity and cross-session state remain open. OS clipboard copy,
light theme, host keyboard-shortcut conflicts, complete nested-link/history and
thumbnail interaction in desktop, scanned raster/OCR behavior, CJK/complex image
decoders, oversized host rejection and measured memory/performance need further
coverage. Worker counts are a lifecycle check, not a memory profile. Intel,
SSH/paired hosts and browser clients were not tested. Current academic-feature
coverage and remaining limits are tracked in [TESTING.md](TESTING.md).
