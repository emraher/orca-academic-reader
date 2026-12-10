# Publishing

The repository root is the installable plugin: `orca-plugin.json`, `editor/`
and the local PDF.js runtime in `editor/vendor/`. Orca Git installs do not run
npm. Keep the runtime assets and all required licences committed. `dist/` is a
local development package and is not published to Git.

## Prepare a version

1. Set the same version in `orca-plugin.json` and `package.json`, and update
   `package-lock.json` with `npm install --package-lock-only`.
2. Run `npm ci`, `npm run check`, `orca plugin validate .` and
   `orca plugin check .`. `check` requires Playwright Chromium; install it with
   `npx playwright install chromium` if necessary.
3. Commit the source and regenerated `editor/vendor/` assets on `main`. Confirm
   GitHub Actions passes and that the README describes the released behavior.
4. Run `orca plugin release-entry .` against the committed snapshot to generate
   the version's commit/hash metadata for a catalog submission.

## Make the plugin discoverable

When the release is approved, make the GitHub repository public, tag the release
commit (for example `v0.1.0`), push that tag and add the `orca-plugin` repository
topic. These are publishing steps; preparing the repository does not perform them.
Check `https://orca.dev/plugins/emraher/orca-academic-reader` after indexing.

Follow the current [Orca authoring and publishing guide](https://github.com/stablyai/orca/blob/main/docs/reference/plugin-authoring.md#4-list-it-in-the-orca-plugin-directory)
for directory and catalog requirements. A catalog submission uses the exact
output from `orca plugin release-entry .`; do not invent commit or content hashes.

GitHub installs use `emraher.academic-reader` as the plugin identity. Local
development folders use `local.academic-reader`.
