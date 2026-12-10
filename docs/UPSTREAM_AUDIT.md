# Upstream source and compatibility audit

Audit date: 2026-12-10. The starting points were the actual
[Orca catalogue](https://orca.dev/plugins) listings linked below. Their **View
source** links were followed; repository names and feature descriptions were
not taken as proof of implementation. All six candidates have accessible source.
Sources were cloned under a separate temporary directory outside this checkout;
no full third-party repository or plugin is a runtime dependency here.

The candidate comparison is **source inspection**, with local tests of our
integration. None of the other plugins was installed or run in Orca. Our reader
was subsequently exercised in installed Orca **1.4.304**; see the
[desktop acceptance record](DESKTOP_ACCEPTANCE.md).
The host contracts were checked at the declared minimum **1.4.248** and audit
release **1.4.302**, rather than treating moving main as a compatibility guarantee.

## Pinned candidates

Paths and line numbers below belong to the pinned source commits, not this repo.
API 1 means the Orca host API major; manifest format 2 is a separate version.
Several upstream plugins ship compiled HTML; the line number plus named symbol
is given to make those minified bundles traceable.

| Candidate, verified owner/source and default branch | Commit / date; licence actually read | Orca API, frame and permissions | Source inspected and actual implemented behavior | Reuse decision, compatibility, limitations and verification |
| --- | --- | --- | --- | --- |
| **Orca**, stablyai, [source](https://github.com/stablyai/orca/tree/e83ff258fc5826a63feb2948c9f6f9b7800d029a), main | `e83ff258fc5826a63feb2948c9f6f9b7800d029a` (v1.4.302, 2026-12-09); minimum `965978bc78bf03a6a43187c1ed28fcffe0e01bb5` (v1.4.248, 2026-11-04). MIT, Copyright Lovecast Inc. | API 1; bytes editor, isolated desktop frame since 1.4.248. No capabilities needed for document subscription. Host app has privileged services; those are not plugin APIs. | Both versions: `resources/plugins/types/orca-frame.d.ts:17–52` gives the exact ArrayBuffer/version/replay/dispose contract. 1.4.248 `docs/reference/plugin-authoring.md:306–389`, `plugin-manifest.md:155–168`. 1.4.302: `src/renderer/src/store/plugins/file-editors/plugin-custom-editors.ts:48–82`, `components/editor/panel/editor-panel-render-model.ts:135–171`, `panel/EditorEditFileSurface.tsx:152–164` show matching, selection and bytes dispatch. `components/editor/plugin-editors/PluginBytesCustomEditorSurface.tsx:55–131` shows bounded host-byte reads and reload cancellation. `components/editor/pdf/PdfViewer.tsx:3–31,56–95` uses canonical PDF.js services and privileged file identity props. `src/shared/plugins/frames/plugin-panel-shell.ts:293–318` defines isolated-frame CSP. | **Use documented SDK at the boundary**, no Electron, private host stores or React imports. Source-only schemas vendored under MIT for offline validation; both pass. Canonical viewer services reused via pdfjs-dist, not copied from Orca. Desktop editor selection, protocol workers, actual external-change events and theme/shortcut behavior remain untested. |
| **LaTeX Preview**, shakedm100, [listing](https://orca.dev/plugins/shakedm100/orca-latex-preview), [source](https://github.com/shakedm100/orca-latex-preview/tree/a83c1565913d735cff2e1312ebdbfdb6b4d98ca2), main | `a83c1565913d735cff2e1312ebdbfdb6b4d98ca2`, 2026-11-13. MIT, Copyright Shaked M. Source version 0.5.1; catalogue showed 0.4.3 at `20f2929`, so the audit follows the pinned source, not that listing version. | API 1 explicit, manifest 2, >=1.4.248; **trusted-worker**. `workspace:read`, `workspace:write`, `storage:own`, `settings:own`; Node worker can run TeX and access files. Editors receive `.tex` text, not `.pdf` bytes. | `editor/viewer.js:19–35,42–88,138–149,201–253`: page/fraction anchors, canvas/TextLayer rendering, intersection-based pages, parse and paint before replacing. `editor/app.js:142–204`: per-file localStorage and pruning. `orca-plugin.json:139–177`: text editors and grants. `editor/vendor/pdfjs/LICENSE` read separately. | **Do not transplant the renderer or compiler.** Canvas, text, links and find are custom implementations; we retain PDFViewer, PDFLinkService and PDFFindController. Its file identity comes from worker-side project discovery and cannot be used in our sandbox. TeX citation metadata/source navigation is not available from arbitrary PDF bytes. No code copied, no upstream runtime test. The parse-before-swap idea agrees with the compatible Presentation Viewer adaptation. |
| **Reader for Orca**, RS-zlk, [listing](https://orca.dev/plugins/rs-zlk/orca-reader), [source](https://github.com/RS-zlk/orca-reader/tree/d627464b2854c3a95ffedab452704f17d7e469ed), main | `d627464b2854c3a95ffedab452704f17d7e469ed`, 2026-12-08, v0.2.1. MIT, Copyright RS-zlk. | API 1 explicit, manifest 2, >=1.4.248; **trusted-worker**. `settings:own`, `storage:own`, `agent:read`, `workspace:read`, `notifications:show`. `.pdf` uses bytes, `priority: option`; frame defaults to any. | `orca-plugin.json:1–125` and `package.json`: TTS/agent worker, PDF editor and PDF.js ^4.10.38 tool dependency. `editor/pdf/bundle.js:1840–1908,1910–1981,1990–1997`: byte copying, eager per-page text extraction, sentence reconstruction, zoom restoration guards and document subscription. `src/pdf-view-store.ts` validates stored state. Local worker path at `editor/pdf/bundle.js:1476–1477`. | **No code copied.** Binary subscription confirms the low-level API is used in practice. TTS/agent integration adds unnecessary privilege and potential document transmission. Custom sentence/text reconstruction targets read-aloud single-column content; it is not a fidelity-preserving academic text layer. Old PDF.js major and custom CMap reader are not reused with 6.5.438. Progress storage needs its worker. Inspected, not executed. |
| **Word Document Viewer**, stablyai, [listing](https://orca.dev/plugins/stablyai/orca-plugins/orca-docx), [actual source subfolder](https://github.com/stablyai/orca-plugins/tree/cd7e061c9434dd8d1a003289639496966569d4b4/plugins/docx), main | Monorepo commit `cd7e061c9434dd8d1a003289639496966569d4b4`, 2026-12-07; plugin v2.0.1. MIT, Copyright Lovecast Inc.; local plugin LICENSE read. | API 1 default, manifest 2, >=1.4.248; **sandboxed-ui**, capabilities `[]`; `.docx` bytes, default editor, frame any. | `plugins/docx/orca-plugin.json:1–34`. `plugins/docx/editor/index.html:29` (`Nu`, `Pu`, `Vi`) decodes/encodes bytes and uses `document.session`; `:66` (`Vc`, `Kc`, `xi`, `Si`) implements guarded storage, bounded preferences and async document rendering; `:67` attaches `onReplace`. Separate THIRD_PARTY_NOTICES includes the bundled DOCX engine. | **SDK pattern only**, no code copied. `document.session` is useful for editable documents, but our reader has no drafts, merges, encode or flush operation. Lower-level replay subscription is simpler and avoids writes. Its docx ID/hash preferences do not solve PDF file identity. Do not copy its compiled engine or combine its dependency licences. Browser source view errored; Git clone/subfolder inspection succeeded. |
| **Presentation Viewer**, thailoc-dev, [listing](https://orca.dev/plugins/thailoc-dev/orca-pptx-viewer), [source](https://github.com/thailoc-dev/orca-pptx-viewer/tree/75726d7068a24522d6eec39ffe9b67f1d21f3a3f), main | `75726d7068a24522d6eec39ffe9b67f1d21f3a3f`, 2026-11-26, v0.2.0. MIT, Copyright Loc Nguyen; full text retained in THIRD_PARTY_NOTICES. | API 1 default, manifest 2, >=1.4.246; **sandboxed-ui**, capabilities `[]`; bytes editor, frame any. Compatible document API; we explicitly require isolated >=1.4.248 for local PDF.js assets. | `orca-plugin.json:1–43`. `editor/index.html:138` (`Lj`) checks safe version and ArrayBuffer; `:142` (`Ofe`) guards version/generation, parses before swapping and retains previous render on bad reload; `H$`/`Hj` disconnect observers/dispose thumbnails when offscreen; final handlers implement focused navigation/search. Source is compiled on long lines: symbols identify the application wrapper, not the whole embedded PPTX engine. | **Adapt useful wrapper patterns** into `editor/host.mjs`, `lifecycle.mjs`, `thumbnails.mjs`. No PPTX runtime copied. Add first-page parse check, immediate PDF task cancellation, close cleanup, at most two thumbnail renders and stable-size slots. Tests cover malformed/stale events, corrupt/rapid replacements, viewport eviction and disposal. No elevated permissions or new dependency. |
| **Mozilla PDF.js**, mozilla, [source](https://github.com/mozilla/pdf.js/tree/0a4153349dc473ba950fc17941c5ca7eda43c1de), master; release v6.5.438 | `0a4153349dc473ba950fc17941c5ca7eda43c1de`, 2026-10-31 (release published 2026-11-01). Apache-2.0 code, Mozilla Foundation; **assets have additional licences** below. | No Orca API. npm package requires Node >=22.13.0; runtime is browser ESM plus module worker. The pinned viewer verifies the core/viewer version match. | `web/pdf_viewer.js:310–441,914–1161,1804–1988`: canonical viewer, text/annotation layers, render queue, lifecycle and PDF coordinates. `web/pdf_link_service.js:59–76,139–204`: destination lookup, navigation and external-link switch. `web/pdf_find_controller.js:433–473`: EventBus find integration. `web/pdf_history.js:63–102,630–670`: native browser history coupling. `external/standard_fonts/README.md:17–32`: Liberation 1.07.4 provenance. Actual npm `build/pdf.mjs`, `pdf.worker.mjs`, `web/pdf_viewer.mjs`, CSS and asset licences also inspected. | **Direct runtime reuse, pinned 6.5.438** with lockfile and local assets. Keep canonical PDFViewer/PDFFindController/PDFLinkService/render queue; no custom renderer or framework rewrite. Retain a small in-frame jump stack because PDFHistory mutates browser history/hash and does not provide Orca document identity. Tests render/select/search/navigation with the real worker; error/reload/teardown and matching module versions pass. PDF scripts/XFA/eval disabled; QuickJS omitted. Complete complex-font/image fidelity and real isolated-protocol compatibility remain desktop acceptance items. |

## Host contract and decisions

- Manifest ID **academic-reader** is valid. Development/local identity is
  `local.academic-reader`; a Git/catalogue install from this owner derives
  `emraher.academic-reader`. Do not set the reserved Orca publisher/id prefix.
  `manifestVersion: 2`, `execution: sandboxed-ui`, `.pdf`, `contentKind: bytes`,
  `priority: option`, `frame: isolated`, and minimum >=1.4.248 agree with both
  checked schemas. No host capabilities or trusted worker are added.
- `onDidChange` replays the current document and returns a Disposable. `get()`
  is supported but redundant on startup. Versions increase with host documents;
  they are not document identity. Input is an **ArrayBuffer**, not an arbitrary
  typed array or base64 string. PDF.js detaches its input, so make a copy.
- The SDK's EditorDocument type is identical at the two checked versions. It
  contains version/readOnly/content/fileType/ancestor, **no path, document ID or
  workspace ID**. Orca's built-in PDF viewer receives identity as privileged
  React props unavailable to an isolated plugin. Fingerprint-only persistence
  was removed to avoid sharing state across identical files/workspaces. Current
  page, PDF coordinates and zoom survive replacements in the same live frame;
  cross-tab/session persistence is deliberately deferred pending a stable host
  identity contract. No filesystem capability is justified to work around this.
- `priority: option` is intentional: offer the view toggle, don't silently change
  a user's default editor. At v1.4.302 the selection code matches `.pdf`, exposes
  bytes editors only when `byteSource` exists, and dispatches a selected bytes
  editor before generic binary rendering. Core default-editor restrictions do
  not list PDF (`plugin-custom-editor-core-file-types.ts:7–80`). These source
  conditions were then verified on 1.4.304 by switching Source (native PDF
  preview) to Academic Reader and back in the real workspace. No privileged
  interception or upstream change was made.
- Isolated assets are served relative to `orca-plugin-frame://<key>/`; source
  documents worker/WASM/font loading and per-plugin localStorage. Browser
  fallback has an opaque origin and no URL-loaded worker support, hence
  `frame: isolated`. Host CSP and guest session deny external network; the
  reader adds a restrictive CSP and disables external PDF links. Runtime
  protocol behavior is not reproduced by HTTP browser tests. Desktop 1.4.304
  subsequently loaded the real bundled worker over this protocol; six workers
  completed ready handshakes across five atomic Quarto replacements, with only
  one live worker remaining each time and no observed HTTP resources. Bundled
  WASM/CMap decoders still need suitable complex-font/image fixtures.
- Theme tokens (`--orca-background`, `--orca-foreground`, `--orca-primary`,
  `--orca-border`, `--orca-muted`) and html light/dark classes are host-injected.
  The reader follows the theme classes with its own neutral palette. Browser
  light/dark rendering and an installed-host light capture pass; host shortcut
  conflicts and broader desktop keyboard coverage remain unverified.
- Minimum host package pins Electron **43.8.4**, stable host **45.6.1**. This
  suggests a modern Chromium runtime, but does not replace embedded-runtime
  testing. The integration was exercised with Chrome **157.0.8103.52** on
  Apple Silicon. No claim of Intel/SSH/browser-client compatibility follows.

## Licence and asset handling

MIT sources were checked in their actual LICENSE files, not inferred from badges
or catalogue metadata. Only Presentation Viewer's small wrapper patterns are
adapted; its MIT copyright and full permission/disclaimer are retained in
THIRD_PARTY_NOTICES.md and copied to dist. Other plugin code was not copied.

PDF.js Apache-2.0 does **not** cover every bundled asset under one licence.
The build retains `cmaps/LICENSE` (Adobe), `LICENSE_FOXIT`,
`LICENSE_LIBERATION` (GPLv2 with the Liberation font exceptions, version 1.07.4,
not the OFL used for newer Liberation), decoder/wrapper licences under wasm,
and `iccs/LICENSE` (CC0). Exact font input/provenance links are in the notices;
keep these terms/source availability with any redistribution. No root NOTICE
file exists in the checked PDF.js release/npm package; code headers are retained.
No new permissive licence was assigned to those fonts or third-party assets.

The distribution contains only our manifest/editor, required PDF.js assets,
LICENSE and THIRD_PARTY_NOTICES. No node_modules, upstream plugin trees, test
fixtures, npm developer tools, scripts engine or private documents are packaged.
`npm audit --json` reported **0 known vulnerabilities** on 2026-12-10; this is a
registry advisory check, not a security guarantee. Reviewed Mozilla advisories:
[2024 eval issue](https://github.com/mozilla/pdf.js/security/advisories/GHSA-wgrm-67xf-hhpq)
and [2026 scripting issue](https://github.com/mozilla/pdf.js/security/advisories/GHSA-hq66-cqwq-w95j).
6.5.438 is after their patched releases; we also disable eval and do not install
a scripting manager. The API/core/viewer/worker all come from the same package.

## Reproduction and evidence limits

Public source clones used `git clone --depth 1`; PDF.js used tag v6.5.438 and
sparse checkout of web/src/display/external/standard_fonts. The large filtered
Orca main checkout did not complete promptly; release-specific files were
retrieved from raw GitHub instead. Their blob hashes were checked against the
fetched release Git trees (not merely trusted as downloaded text). The checked
schema copies are unmodified; upstream MIT licence is retained in tests/contracts.
Two guessed view-mode filenames returned 404; following actual imports resolved
the relevant render-model/selection files. The DOCX GitHub web view errored,
then source cloning succeeded. No repository/licence gap was filled by guessing.

Version-pinned `src/cli/specs/plugin.ts:67–92,203–243` confirms `plugin validate`,
`plugin check` and `plugin dev watch`. Installed 1.4.304 help, validation, checking,
development approval/loading, screenshots and test runner were subsequently
exercised successfully. Offline schema checks remain narrower than the real CLI.
[TESTING.md](TESTING.md) and [DESKTOP_ACCEPTANCE.md](DESKTOP_ACCEPTANCE.md) record
the separate automated/desktop evidence. Table entries above describe coverage
at the original source-audit milestone; the later desktop record supersedes their
untested routing/protocol statements. Later academic navigation and minimal
reader design are covered in [TESTING.md](TESTING.md).

The remaining integration issue is direct Quarto output remounting the host's
editor frame. Five atomic publications preserve the frame and reading state;
direct publication fails on its first replacement. This confirms why privileged
native-viewer persistence cannot be copied into our isolated SDK boundary. Keep
the failure reproducible and defer cross-frame state until the host provides a
safe identity/lifecycle contract.
