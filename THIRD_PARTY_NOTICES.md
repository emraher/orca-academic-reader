# Third-party notices

Our original code is MIT (see LICENSE). Dependency and asset licences remain their own.

## Mozilla PDF.js / pdfjs-dist 6.5.438

Source: https://github.com/mozilla/pdf.js/tree/0a4153349dc473ba950fc17941c5ca7eda43c1de

Copyright Mozilla Foundation and contributors. Apache License 2.0.
Unmodified runtime modules, viewer CSS/images, worker, CMaps, fonts, decoders and ICC
profiles are copied from the pinned npm package. The full licence is distributed in
`editor/vendor/LICENSE`; file headers are retained. No upstream root NOTICE file is
present in this version. Subcomponent notices travel beside their assets:

- `cmaps/LICENSE`: Adobe CMap resources, redistribution terms and disclaimer.
- `standard_fonts/LICENSE_FOXIT`: Foxit font redistribution terms and disclaimer.
- `standard_fonts/LICENSE_LIBERATION`: Red Hat Liberation Sans 1.07.4, GPLv2 with the
  stated font exceptions, full licence and copyright. These font binaries are
  unmodified. Exact upstream font inputs and provenance:
  https://github.com/mozilla/pdf.js/tree/0a4153349dc473ba950fc17941c5ca7eda43c1de/external/standard_fonts
  (the four original TTFs and README). This is not the OFL licence used by
  Liberation 2.x. Retain the full included GPL/exception terms when distributing.
- `wasm/LICENSE_OPENJPEG`, `LICENSE_JBIG2`, `LICENSE_QCMS` and the corresponding
  `LICENSE_PDFJS_*` files: upstream decoder and PDF.js wrapper licences (BSD-style,
  Apache-2.0 and MIT as specified in those files).
- `iccs/LICENSE`: CC0 profile dedication.

QuickJS and its wrapper are not bundled: the reader has no PDF scripting manager.

## Presentation Viewer patterns

Source: https://github.com/thailoc-dev/orca-pptx-viewer/tree/75726d7068a24522d6eec39ffe9b67f1d21f3a3f

The replacement lifecycle (parse before swap, retain the readable version on failure),
binary validation and visible-thumbnail eviction patterns are adapted for PDF.js.
The upstream compiled presentation renderer and its dependencies are not included.

MIT License

Copyright (c) 2026 Loc Nguyen

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Orca schema snapshots (test tooling only)

`tests/contracts` contains unmodified schemas from stablyai/orca v1.4.248 and
v1.4.302, under MIT. The full upstream licence is in `tests/contracts/LICENSE`.
They are not included in `dist`. Other plugin source trees were inspected,
not vendored.

Development tools (Playwright, Ajv, ajv-formats) and their npm dependency licences
remain in node_modules and are not part of the distributed plugin.
