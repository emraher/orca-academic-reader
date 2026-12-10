import { readFile, stat } from 'node:fs/promises';
import Ajv from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';

// Offline validation against the actual minimum and stable host schemas.
// Orca's CLI additionally checks content limits and integration; this is not its replacement.
const manifest = JSON.parse(await readFile('dist/orca-plugin.json', 'utf8'));
for (const version of ['1.4.248', '1.4.302']) {
  const schema = JSON.parse(await readFile(`tests/contracts/orca-plugin-${version}.schema.json`, 'utf8'));
  const ajv = new Ajv({ allErrors: true, strict: false });
  addFormats(ajv);
  const valid = ajv.compile(schema);
  if (!valid(manifest)) throw new Error(`${version}: ${ajv.errorsText(valid.errors)}`);
  console.log(`Manifest passes Orca ${version} JSON Schema`);
}
for (const editor of manifest.contributes.customEditors) {
  if (!(await stat(`dist/${editor.entry}`)).isFile()) throw new Error(`Missing entry: ${editor.entry}`);
}
