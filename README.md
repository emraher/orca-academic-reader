# Academic Reader for Orca

Read academic PDFs in [Orca](https://orca.dev) with a minimal browser-style
interface and tools for moving between sections, references, figures and search
results.

Academic Reader is a read-only editor. It renders your PDF locally and leaves
the file unchanged. Optional Google and Google Scholar searches share only the
text you choose to search for.

## Install

Requires **Orca desktop 1.4.248 or later**. Local desktop checks used Orca
1.4.304 and 1.4.323 on Apple Silicon Macs.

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
| Change the reading view | Choose **Reading options** beside Find to adjust paper color, crop margins or enter focus mode. |
| Pan a zoomed page | Click the **Hand tool** beside zoom, then drag in the document, reference popup or pinned pane. Click it again to select text and follow links. Holding **Space** while dragging also works temporarily. |
| Copy a passage | Right-click a word or a selection and choose **Copy**. **Cmd/Ctrl+C** also works on selected text. |
| Capture a screenshot | Right-click a page, choose **Capture region…**, drag a rectangle, then copy the image or save a PNG. |
| Highlight and comment | Right-click a passage, choose **Highlight…** and select a category. Add a comment in the Notes sidebar. |
| Bookmark a page | Right-click blank space and choose **Bookmark page**, or use **+ Bookmark** in the Notes sidebar. |
| Return after a jump | Use **Back** and **Forward** in the toolbar. |
| Browse sections | Open the upper-left sidebar icon and choose **Outline**. Filter sections or expand/collapse branches. |
| Browse pages visually | Choose **Pages** in the sidebar to see thumbnails. |
| Find a figure, table or equation | Choose **Figures & equations**, select a type or filter its caption, then click a result. |
| Browse citations | Choose **Figures & equations** in the sidebar, then select **References** under **Show**. |
| Write a referee report | Enable **Referee mode** in Notes, then select a passage and choose **Issue**. Use **Export report…** in Notes. |
| Search the paper | Press **Cmd/Ctrl+F** or click the magnifying glass, then type a word or phrase. |
| See search context and filters | Click **Results & search options** in the find box. Select a result to jump to its exact highlight. |

### Work with selected text

Drag over a passage or double-click a word to show the floating toolbar.
Choose **Copy**, **Highlight**, **Comment**, or **•••** for the full menu.
**Highlight** uses your last category and leaves the sidebar as it was.
Choose **Highlight…** in the full menu to change category. **Escape** dismisses
the toolbar. Double-click a graphic or blank space to zoom in, then double-click
again to return to the previous view.

Open **Reading options** to turn off the floating toolbar. Expand **Selection
actions** to show **Ask** on the toolbar or reorder and hide right-click menu
groups. Where local storage is available, the reader remembers those choices,
the last highlight category, paper color and unlinked preview preference.

Right-click a word to select it, or drag across a passage and right-click
inside the selection. The same menu works in reference previews and pinned
panes. Right-click blank space on a page with text to **Select page text**.
In a pinned crop, **Select region text** selects only the included text runs.
With text selected, use **Page actions** for page and region commands.
The **Copy as** submenu contains the following formats.

- **Copy with page number** adds quotation marks and the PDF page number or
  range. Printed page labels may differ.
- **Copy clean text** joins wrapped lines, normalizes spaces and repairs likely
  word breaks. Check ambiguous hyphens. Use plain **Copy** for verbatim text.
- **Copy as Markdown** creates a blockquote with cleaned text, its page range
  and the paper title and section when available.
- **Quarto citation…** accepts one BibTeX entry or a key from your bibliography.
  Check the key and PDF page in the preview, for example `[@paper2025, p. 3]`.
  The reader keeps only the confirmed key until the PDF changes or closes.
  It cannot verify the key against your project bibliography.

The menu also offers **Chat prompts**, **Find in PDF** and **Web search**.

- **Copy prompt for chat** prepares a plain-language explanation request with
  the passage, nearby text and source details. **Choose chat prompt…** lets you
  edit a template, turn off nearby context and preview what will be copied.
  Tasks include explaining econometrics or equations, identifying assumptions,
  critiquing identification, suggesting robustness checks, translating into
  Turkish, summarizing for a literature review and writing a custom question.
  Paste the result into your preferred chat. The reader never sends a message.
- **Find in PDF** runs the selected phrase through the reader's search with
  your current filters.
- **Search Google** and **Search Google Scholar** ask Orca to open a search in
  your default browser. Orca may ask for confirmation. These actions appear
  when the host supports opening external URLs.

### Research notes

Open the sidebar and select the bookmark-shaped **Notes** tab. Use the six
highlight categories to mark important findings, methodology, passages useful
for your research, concerns or criticisms, literature to follow up and
identification assumptions. Colored marks appear over the PDF, including previews and
pinned panes. Notes and bookmarks leave the original PDF untouched.

Select a note's heading to jump to its passage. Use **Edit** to change the
category, comment or bookmark name. **Remove** offers an undo for the last
removal. Filter by category or bookmarks to narrow the list.

Notes start in memory. **Export…** includes every category and bookmark, even
when the list is filtered. Choose Markdown or Quarto and copy the text or use
Orca's **Save as…** dialog. Quarto exports have execution disabled. Export
before closing the tab or rebuilding a draft to keep a portable copy.

Where local storage is available, **Autosave locally** stores notes in the
isolated reader. Identical PDF bytes share a saved set within that storage.
In a new tab, use **Load saved notes** to bring that set into view. Switching
off autosave leaves the last saved copy intact. To clear it, remove all notes
with autosave on. Uninstalling the plugin or clearing its data can erase notes.
If a second tab changes your saved notes, the reader keeps your current edits
in memory and pauses autosave. Export your edits before closing that tab.
A changed PDF has its own set. When the same editor stays open, **Export
previous PDF notes…** lets you recover the preceding set after a reload.

Use **Review earlier notes…** to compare that set against a new draft. If you
autosaved, a matching PDF metadata title can also offer a comparison after
reopening. Verify that the drafts belong together and choose which notes to
copy. The reader checks each passage for a unique match on one page, then
recalculates the highlight at its new location. Short, repeated, changed or
multi-page passages stay in the original set for manual review. Bookmarks
use text from the start of the bookmarked page when available. The original
set is preserved.

### Referee mode

Turn on **Referee mode** in Notes. Choose **Referee comment…** from the menu
or **Issue** on the floating toolbar to classify a passage under
major concerns, minor comments, clarification, robustness checks or
presentation. **Comment** starts a major concern, which you can reclassify.
Write your assessment and requested change separately.

**Export report…** prepares a Markdown or Quarto draft with the manuscript
title when available, numbered issues grouped by category, pages, sections,
quotes, comments and requested changes. It includes all referee issues even
when the list is filtered. Regular research notes and bookmarks stay out of
the report. Switching off referee mode restores the combined notes view.
The ordinary **Export…** includes both research notes and referee issues.

### Reading options

The sliders button beside Find opens **Reading options**.
Choose **White**, **Sepia** or **Dark**. Color filters affect illustrations
as well as text, so switch to White to check chart colors. Region screenshots
always use the original PDF colors. **Focus mode** hides the main toolbar
and sidebar. Press **Escape** or select **Exit focus** to return.

**Auto-crop white margins** estimates the paper edges from rendered pixels,
including images. It trims the main view with a small safety border and
retains at least 54% of each page dimension. When you start in Fit page or
Fit width it adjusts the zoom to the cropped content. Faint marks or colored
paper can affect detection. Turn cropping off to see the full sheet. Cropping
resets when the PDF is replaced.

### Region screenshots

Capture a figure, equation or table from the main document. Drag in either
direction, or press **Escape** to cancel. The screenshot uses the original
PDF at up to 216 dpi, bounded by 8 million pixels and 8,192 pixels per side.
It excludes reader highlights and controls. If image clipboard access is
unavailable, use **Save PNG…** where supported by Orca.

### References and footnotes

Hover over an unlinked mention such as “Table 3”, “Figure A.2” or “Eq. (7)”
to preview a matching caption or numbered equation. Right-click a citation
such as “Lee and Smith (2019)” or “[2]” and choose **Look up citation…**.
The lookup shows the inferred bibliography entry and the passages that cite
it. Jump to a passage, preview the source, copy the entry or explicitly
search for it in Google Scholar. The Scholar action sends the displayed entry.

The reader indexes embedded text locally on first use. Automatic previews
require a single match. Lookups can show alternatives. Shared author names,
unusual bibliography headings, wrapped lines, columns and image-only text
can cause missed or incorrect matches. Check the source before citing it.
**Preview unlinked references** in Reading options controls inferred hover
previews. Links embedded in the PDF take priority.

Hover briefly over an internal PDF link to see its destination without moving
keyboard focus. Move away to dismiss the preview or interact with it to keep it
open. Click an internal citation or footnote link to open a **Reference preview**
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
| Shift+F10 or Menu key | Open the menu for the focused page or selection |
| Up / Down, Enter, Escape in the menu | Move between actions, choose one or dismiss the menu |
| Enter / Shift+Enter in search | Next / previous match |
| Escape in search or a preview pane | Close it |
| Cmd/Ctrl+Plus / Cmd/Ctrl+Minus | Zoom in / out |
| Cmd/Ctrl+0 | Fit width |
| Hold Space + drag | Pan the document, reference popup or pinned view |

## Reading position and limits

Position and zoom are retained when an updated PDF loads in the same open
reader. Reopening starts at page 1 by default. Enable **Reading options → Remember
page and zoom** to store the last 60 positions locally, separately from notes.
The reader stores a digest of the PDF bytes, page, zoom and coordinates.
Identical copies share a position. Turning the option off clears the positions.

When Orca recreates the editor and the PDF bytes change, the new draft starts
at page 1. Normal Quarto renders can recreate the editor in Orca 1.4.304.
An optional render helper is documented in [desktop acceptance](docs/DESKTOP_ACCEPTANCE.md).

Search and inferred navigation require embedded text; there is no OCR.
The package uses PDF.js's JavaScript image decoders. ICC-based colors use the
PDF's alternate color space rather than full ICC color management.
Password-protected PDFs are unsupported. The input limit is **64 MiB**.
Writing annotations into PDFs and editing the source are unsupported. External
links embedded in PDFs are disabled.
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
