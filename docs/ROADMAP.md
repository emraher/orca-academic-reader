# Roadmap

The reader provides citation/footnote previews, split reading, inferred object
navigation, an enhanced outline and contextual search behind a minimal toolbar.
Reading tools include a configurable selection menu, clean and Markdown copy, chat
prompts, PNG crops, margin trimming, paper colors and focus mode. Inferred
previews and citation backlinks supplement embedded links.
The Notes sidebar supports categorized highlights, comments, bookmarks,
opt-in local storage for identical PDFs, manual review of earlier notes and
Markdown and Quarto export. Readers can copy a Quarto citation with a supplied
key and opt into local position history.
Referee mode produces a separate report from review comments.
See [README.md](../README.md) for current behavior and
[TESTING.md](TESTING.md) for verification.

## Next

1. Expand keyboard-only desktop coverage, host shortcut checks and measured
   memory/render performance across repeated opening and replacement.
2. Add openly licensed fixtures for complex fonts/equations, tables, images,
   CJK, scanned pages, rotation, mixed page sizes and large documents.
3. Improve object/heading detection using those fixtures while retaining
   explicit inferred labels and useful empty/partial-result states.
4. Validate Intel macOS and SSH/paired hosts separately. Browser fallback stays
   excluded until its constraints support a tested renderer.
5. Restore position across changed drafts after an editor remount when the
   host supplies stable workspace and document identity. Until then,
   the optional atomic render command is available on the installed app.

## Later

Broader citation style coverage, review of passages split across pages,
manuscript comparison, Zotero, agent integration and SyncTeX.

Development stays within the plugin. Orca installation changes, upstream patches,
network telemetry and original-PDF edits are outside the current scope.
