// Real Orca desktop acceptance. Requires the installed app, Quarto/LaTeX and an
// already approved test development folder. No private RPC/CDP.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, cpSync, mkdtempSync, renameSync, rmSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import { renderPdf } from './render-pdf.mjs';

const root = resolve(import.meta.dirname, '..');
process.chdir(root);
const out = resolve('.orca/desktop-acceptance');
const pdf = resolve(out, 'paper.pdf');
const qmd = resolve(out, 'paper.qmd');
const key = 'local.academic-reader-acceptance';
const orca = process.env.ORCA_CLI_COMMAND || 'orca';
const desktopApp = process.env.ORCA_DESKTOP_APP || 'Orca';
const label = process.env.ORCA_DESKTOP_LABEL || '';
assert.match(label, /^[a-z0-9-]*$/);
const prefix = '[desktop-acceptance] ';
mkdirSync(out, { recursive: true });
function command(binary, args, env = process.env) {
  try { return execFileSync(binary, args, { cwd: root, env, encoding: 'utf8', timeout: 60000, maxBuffer: 8 * 1024 * 1024 }); }
  catch (error) { throw new Error(`${binary} ${args.join(' ')}\n${error.stdout ?? ''}\n${error.stderr ?? error.message}`); }
}
function host(...args) {
  // A source-build runtime may lack the packaged native observer. It can use a
  // separate installed controller, still targeting the explicit test app PID.
  const computer = args[0] === 'computer' && process.env.ORCA_COMPUTER_USER_DATA_PATH;
  const env = computer ? { ...process.env, ORCA_USER_DATA_PATH: process.env.ORCA_COMPUTER_USER_DATA_PATH } : process.env;
  if (computer === 'default') delete env.ORCA_USER_DATA_PATH;
  const result = JSON.parse(command(orca, [...args, '--json'], env));
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.result;
}
function sha() { return createHash('sha256').update(readFileSync(pdf)).digest('hex'); }
function render(revision) {
  const source = readFileSync('tests/fixtures/quarto/desktop.qmd', 'utf8');
  writeFileSync(qmd, source.replaceAll('ACCEPTANCE-REVISION-1', `ACCEPTANCE-REVISION-${revision}`));
  if (process.argv.includes('--atomic') && process.argv[2] === 'run') renderPdf(qmd);
  else command('quarto', ['render', qmd, '--to', 'pdf']);
  return sha();
}
function prepare() {
  command('npm', ['run', 'build']);
  render(1);
  // Isolate this measured frame from concurrent edits/rebuilds of the real dev
  // folder. Runtime modules/assets are unchanged; only manifest labels and the
  // test observer differ. The normal product build is never instrumented.
  const directory = mkdtempSync(resolve(tmpdir(), 'orca-reader-acceptance-'));
  cpSync('dist', directory, { recursive: true });
  const manifestFile = resolve(directory, 'orca-plugin.json');
  const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));
  manifest.id = 'academic-reader-acceptance'; manifest.name = 'Academic Reader acceptance';
  manifest.contributes.customEditors[0].title = 'Academic Reader acceptance';
  writeFileSync(manifestFile, JSON.stringify(manifest, null, 2) + '\n');
  copyFileSync('tests/desktop/probe.mjs', resolve(directory, 'editor/desktop-probe.mjs'));
  const entry = resolve(directory, 'editor/index.html');
  const html = readFileSync(entry, 'utf8');
  const script = '<script type="module" src="./reader.mjs">';
  assert.ok(html.includes(script), 'Cannot locate the production module entry');
  writeFileSync(entry, html.replace(script, '<script type="module" src="./desktop-probe.mjs"></script>' + script));
  writeFileSync(resolve(out, 'config.json'), JSON.stringify({ directory }) + '\n');
  console.log(`Prepared test-only plugin: ${directory}\nLoad/approve that directory in Orca, then run this script with run.`);
}
function ui(windowId, query) {
  const args = ['computer', 'get-app-state', '--app', desktopApp, '--window-id', String(windowId), '--no-screenshot'];
  if (query) args.push('--query', query);
  return host(...args).snapshot.treeText;
}
function events(windowId) {
  return ui(windowId, prefix).split('\n').flatMap(line => {
    const match = line.match(/\[desktop-acceptance\] (\{.*\})$/);
    if (!match) return [];
    try { return [JSON.parse(match[1])]; } catch { return []; }
  });
}
function waitFor(windowId, text, timeout = 10000) {
  host('computer', 'wait', '--app', desktopApp, '--window-id', String(windowId), '--text', text, '--timeout', String(timeout));
}
function check(snapshot, expectedSha, frameId) {
  assert.ok(snapshot, 'No complete runtime snapshot');
  assert.equal(snapshot.frameId, frameId, 'The viewer remounted; this is not a same-frame reload');
  assert.equal(snapshot.sha256, expectedSha, 'Host bytes do not match the rendered file');
  assert.equal(snapshot.page, '3', 'Reading page was lost');
  assert.equal(snapshot.liveWorkers, 1, 'Old PDF workers were not released');
  assert.equal(snapshot.liveReadyWorkers, 1, 'The live worker did not complete its handshake');
  assert.ok(snapshot.workerUrls.every(url => /^orca-plugin-frame:\/\/[^/]+\/editor\/vendor\/build\/pdf\.worker\.mjs$/.test(url)), 'Worker is not a bundled local asset');
  assert.equal(snapshot.painted, true, 'No nonblank PDF canvas');
  assert.equal(snapshot.status, 'Read only · 4 pages');
  assert.deepEqual(snapshot.externalResources, [], 'Unexpected HTTP resource load');
}
function run() {
  const atomic = process.argv.includes('--atomic');
  const report = { startedAt: new Date().toISOString(), publication: atomic ? 'atomic' : 'direct', runs: [], observed: [] };
  const { directory } = JSON.parse(readFileSync(resolve(out, 'config.json'), 'utf8'));
  let windowId;
  try {
    const plugin = host('plugin', 'list').plugins.find(p => p.pluginKey === key);
    assert.ok(plugin?.isDev && ['idle', 'running'].includes(plugin.status), 'Load and approve this exact development plugin first');
    const status = host('status');
    report.host = { appVersion: status.runtime?.appVersion, pid: status.app?.pid, runtimeId: status.runtime?.runtimeId, label };
    if (desktopApp.startsWith('pid:')) assert.equal(desktopApp, `pid:${status.app?.pid}`, 'Observer targets a different runtime');
    // A failed direct compilation may remove the previous PDF. Start each run
    // from a fresh, known revision before measuring a frame.
    render(1);
    host('plugin', 'open', key, '--editor', pdf);
    const windows = host('computer', 'list-windows', '--app', desktopApp).windows;
    const main = windows.filter(w => w.title === 'Orca');
    report.windows = windows.map(w => ({ id: w.id, title: w.title }));
    assert.equal(main.length, 1, 'Keep one Orca main window open to avoid ambiguity');
    windowId = main[0].id;
    waitFor(windowId, '"matches":"3 / 4"');
    const initial = events(windowId);
    const baseline = initial.findLast(e => e.event === 'snapshot');
    assert.equal(baseline?.selectableText, true, 'PDF text selection failed');
    check(baseline, sha(), baseline.frameId);
    report.baseline = baseline;
    let previous = baseline;
    const firstRevision = Number(baseline.revisions[0].match(/(\d+)$/)[1]);
    for (let revision = firstRevision + 1; revision <= firstRevision + 5; revision++) {
      // Do not issue plugin open/shot during the measurement: those are allowed
      // to remount a selected editor. Only the host's file watcher may replace it.
      const expectedSha = render(revision);
      const marker = `ACCEPTANCE-REVISION-${revision}`;
      waitFor(windowId, `"matches":"3 / 4","revisions":["${marker}"]`);
      const snapshot = events(windowId).findLast(e => e.event === 'snapshot');
      report.observed.push(snapshot);
      check(snapshot, expectedSha, baseline.frameId);
      assert.equal(snapshot.zoom, baseline.zoom, 'Zoom changed after recompilation');
      assert.ok(Math.abs(snapshot.scrollTop - baseline.scrollTop) <= 2, 'Reading offset changed after recompilation');
      // Normal LaTeX passes can publish several valid/partial versions. Tasks
      // cancelled before their handshake are allowed; the final live one is not.
      assert.ok(snapshot.createdWorkers > previous.createdWorkers, 'The replacement did not create a worker');
      assert.ok(snapshot.documentEvents > previous.documentEvents && snapshot.version > previous.version, 'The host did not deliver a replacement');
      assert.deepEqual(snapshot.revisions, [marker]);
      assert.equal(sha(), expectedSha, 'Reading modified the original PDF');
      report.runs.push(snapshot); previous = snapshot;
      console.log(`Revision ${revision}: same frame, page ${snapshot.page}, zoom ${snapshot.zoom}, one local worker, ${snapshot.matches} matches, SHA-256 unchanged.`);
    }
    if (process.argv.includes('--faults')) {
      const held = resolve(out, 'paper-held.pdf');
      assert.equal(existsSync(held), false, 'A previous fault test needs recovery first');
      const expectedSha = sha();
      report.faults = {};
      try {
        renameSync(pdf, held);
        // A rename may be reported as deletion without attempting another read;
        // that path keeps the frame and marks the native tab as deleted.
        waitFor(windowId, 'paper.pdf deleted');
        const missing = events(windowId).findLast(e => e.event === 'snapshot');
        check(missing, expectedSha, baseline.frameId);
        report.faults.missing = missing;
        writeFileSync(pdf, new Uint8Array([1, 2, 3]));
        waitFor(windowId, 'Changed PDF could not be read; showing the previous version.');
        const partial = events(windowId).findLast(e => e.event === 'snapshot');
        assert.equal(partial.frameId, baseline.frameId, 'Partial output remounted the viewer');
        assert.equal(partial.page, baseline.page);
        report.faults.partial = partial;
      } finally { renameSync(held, pdf); }
      waitFor(windowId, `"sha256":"${expectedSha}","status":"Read only · 4 pages"`);
      const recovered = events(windowId).findLast(e => e.event === 'snapshot');
      check(recovered, expectedSha, baseline.frameId);
      assert.equal(recovered.zoom, baseline.zoom);
      assert.ok(Math.abs(recovered.scrollTop - baseline.scrollTop) <= 2);
      assert.equal(sha(), expectedSha);
      report.faults.recovered = recovered;
      console.log('Missing/partial output and recovery: same frame, reading state retained, original SHA-256 restored.');
    }
    report.passed = true;
  } catch (error) {
    report.error = error.message;
    if (windowId) {
      try { report.lastSnapshot = events(windowId).findLast(e => e.event === 'snapshot'); }
      catch (observationError) { report.observationError = observationError.message; }
    }
    throw error;
  } finally {
    report.finishedAt = new Date().toISOString();
    writeFileSync(resolve(out, `reload-report-${report.publication}${label ? '-' + label : ''}.json`), JSON.stringify(report, null, 2) + '\n');
    // The test-only plugin is removed even on failure. The normal dev build stays.
    host('plugin', 'dev', 'unload', directory);
  }
  console.log(`Desktop reload report: ${resolve(out, `reload-report-${report.publication}${label ? '-' + label : ''}.json`)}`);
}

const mode = process.argv[2];
if (mode === 'prepare') prepare();
else if (mode === 'run') run();
else throw new Error('Usage: node scripts/desktop-acceptance.mjs prepare|run [--atomic] [--faults]');
