# Roadmap

The reader provides citation/footnote previews, split reading, inferred object
navigation, an enhanced outline and contextual search behind a minimal toolbar.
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
5. Add cross-session reading position only when the host supplies stable
   workspace/document identity. Direct Quarto remounts remain a host limitation;
   the optional atomic render command is available on the installed app.

## Later

Unlinked citation resolution, local annotations, review-note export, manuscript
comparison, Zotero, agent integration and SyncTeX.

Development stays within the plugin. Orca installation changes, upstream patches,
network telemetry and original-PDF edits are outside the current scope.
