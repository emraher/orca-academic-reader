# Academic Reader for Orca

Read academic PDFs in [Orca](https://orca.dev) with a minimal browser-style
interface and tools for moving between sections, references, figures and search
results.

Academic Reader is a read-only editor. Your PDF stays unchanged, and documents
are rendered locally without uploads or external services.

## Install

Requires **Orca desktop 1.4.248 or later**. Tested on Orca 1.4.304 on macOS with
Apple Silicon.

In Orca, open **Plugins**, search for **Academic Reader** and choose the plugin
published by **emraher**. You can also install from this repository using the CLI:

```sh
orca plugin install emraher/orca-academic-reader
```

Review the plugin in Orca and approve it when prompted. If the CLI prints an
approval command, run that exact command. The plugin requests no host capabilities.
Node.js and a separate PDF.js installation are not required to use the plugin.

## Open a PDF

1. Open your project or folder in Orca.
2. Open a `.pdf` file.
3. Select **Academic Reader** in the editor view toggle above the document.

The paper opens fitted to the page, with one compact toolbar. The sidebar and
search box stay closed until you need them. Hover over an icon to see its name.

## Use the reader

| Task | How |
| --- | --- |
| Go to a page | Enter its number in the toolbar, or use the previous/next arrows. |
| Change zoom | Use **−** / **+**, or select **Fit page**, **Fit width** or **100%**. |
| Pan a zoomed page | Click the **Hand tool** beside zoom, then drag in the document, reference popup or pinned pane. Click it again to select text and follow links. Holding **Space** while dragging also works temporarily. |
| Copy a passage | Select text directly on the PDF, including in reference popups and pinned panes, then press **Cmd/Ctrl+C**. |
| Return after a jump | Use **Back** and **Forward** in the toolbar. |
| Browse sections | Open the upper-left sidebar icon and choose **Outline**. Filter sections or expand/collapse branches. |
| Browse pages visually | Choose **Pages** in the sidebar to see thumbnails. |
| Find a figure, table or equation | Choose **Figures & equations**, select a type or filter its caption, then click a result. |
| Search the paper | Press **Cmd/Ctrl+F** or click the magnifying glass, then type a word or phrase. |
| See search context and filters | Click **Results & search options** in the find box. Select a result to jump to its exact highlight. |

### References and footnotes

Click an internal citation or footnote link to open a **Reference preview**
without leaving your passage. Choose **Go to passage** to follow it, then use
**Back** to return. Choose **Pin beside text** to keep it open while reading.

Drag the popup header to move it, or drag its bottom-right corner to resize it.
Its **Fit width**, **Fit page**, percentage and **−** / **+** controls zoom the
preview independently. The move and resize handles also accept arrow keys;
hold **Shift** for larger steps. The popup stays inside the reader's bounds.

Previews work with links embedded in the PDF. Plain-text citations without a
link are not resolved automatically.

### Read two places at once

Click **Split view** at the right of the toolbar to pin the current page below
the main document by default. The
pinned pane has its own page and zoom controls: changing them leaves the main
document in place. Use its placement menu to pin it **Left**, **Right**, **Top**
or **Bottom**. Choose **Fit width**, **Fit page**, a zoom percentage or **−** / **+**
independently of the main reader. Close it with its **×** button. In narrow
windows, left/right placements stack above/below the document.

Drag the divider between the two views to resize the pinned pane. When the
divider is focused, arrow keys resize it too; hold **Shift** for larger steps.

To keep just a figure, table or equation visible, right-click its page, choose
**Pin region…**, then drag a rectangle around it. Press **Escape** or **Cancel**
to abandon the selection. The region uses the same pinned pane, with independent
zoom, placement and divider controls. **Show full page** restores its source page;
the pinned page arrows also return to whole-page reading.

Region text is selectable when a complete text run fits inside the rectangle.
Draw around the full line to copy it. Text cut by the edge stays visible in the
image but is excluded from selection, along with text outside the region.

### Outlines, figures and equations

The outline uses the PDF's embedded bookmarks and marks the section you are
reading. If the PDF has no bookmarks, **Detect headings** offers an optional
inferred outline.

Figures, tables, numbered equations and detected headings are inferred from
embedded text. Results are labeled **inferred** and can be incomplete or
incorrect, particularly in complex or non-English layouts.

### Search options

Search runs as you type. Use the arrows or **Enter** / **Shift+Enter** to move
between matches. **Results & search options** provides context excerpts,
**Match case**, **Whole words**, **Page range** and **Current section pages**.
The section option searches whole boundary pages; other sections on those pages
are included. Press **Escape** to close the find box and clear highlights.

## Keyboard shortcuts

These shortcuts apply while the reader is focused:

| Shortcut | Action |
| --- | --- |
| Cmd/Ctrl+F | Open search |
| Enter / Shift+Enter in search | Next / previous match |
| Escape in search or a preview pane | Close it |
| Cmd/Ctrl+Plus / Cmd/Ctrl+Minus | Zoom in / out |
| Cmd/Ctrl+0 | Fit width |
| Hold Space + drag | Pan the document, reference popup or pinned view |

## Reading position and limits

Position and zoom are retained when an updated PDF loads in the same open
reader. Closing/reopening or recreating the editor starts at page 1.
Normal Quarto renders can recreate the editor in Orca 1.4.304 and reset position;
an optional render helper is documented in [desktop acceptance](docs/DESKTOP_ACCEPTANCE.md).

Search and inferred navigation require embedded text; there is no OCR.
The package uses PDF.js's JavaScript image decoders. ICC-based colors use the
PDF's alternate color space rather than full ICC color management.
Password-protected PDFs are unsupported. The input limit is **64 MiB**.
Annotations and PDF editing are not included. External links are disabled.
Intel macOS, remote hosts and browser clients have not been validated.

## Development

Requires Node.js >=22.13.0 and npm:

```sh
git clone https://github.com/emraher/orca-academic-reader.git
cd orca-academic-reader
npm ci
npx playwright install chromium
npm run check
orca plugin dev watch dist --check
```

Approve the development plugin when prompted. After source changes, run
`npm run build` again. Ctrl-C stops watching and unloads the development plugin.
The committed `editor/vendor/` assets make Git installs work without a build;
`dist/` is an ignored, self-contained development package.

See [testing](docs/TESTING.md), [publishing](docs/PUBLISHING.md) and
[the roadmap](docs/ROADMAP.md) for contributor details.

## Licence

Original code is [MIT](LICENSE). PDF.js is pinned to **6.5.438**; its code and
bundled assets retain their own licences. See
[third-party notices](THIRD_PARTY_NOTICES.md) and [the source audit](docs/UPSTREAM_AUDIT.md).
