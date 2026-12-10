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

The directory rejects binary support files, including `.bcmap`, `.ttf`, `.pfb`,
`.wasm` and `.icc` assets. `npm run build` converts the pinned CMaps to text,
packages unchanged font programs in supported WOFF containers, and copies the
upstream JavaScript image decoders. It omits WASM bytecode and ICC profiles.
The asset tests verify mapping/font equivalence and the supported file formats.
Keep those checks passing before tagging; renaming a binary extension is not a
package conversion. The directory rechecks new version tags periodically; its
repository status page reports the version it has checked and any rejection.

Follow the current [Orca authoring and publishing guide](https://github.com/stablyai/orca/blob/main/docs/reference/plugin-authoring.md#4-list-it-in-the-orca-plugin-directory)
for directory and catalog requirements. A catalog submission uses the exact
output from `orca plugin release-entry .`; do not invent commit or content hashes.

GitHub installs use `emraher.academic-reader` as the plugin identity. Local
development folders use `local.academic-reader`.
