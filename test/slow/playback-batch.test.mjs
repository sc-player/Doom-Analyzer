import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpus } from 'node:os';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { makeSandbox } from '../helpers/sandbox.mjs';
import { parseCsv } from '../../scripts/lib/demo.mjs';
import {
  realPaths, realSandboxSpec, skipUnless, need, snapshotUserDsda, excludedFooterWad,
} from '../helpers/paths.mjs';

// Slow tier (npm run test:slow): replays the 67 strg04m demos named in the baseline CSV in one batch
// with the analyzer's fork, and compares every column of every row with the baseline. WADs and demos
// are read from the user's folder; the data dir is sandboxed; the user's folder must stay untouched.
// On a mismatch the fresh CSV is written to output/test-slow/strg04m-playback.csv (untracked); if the
// change is intended, copy it over test/fixtures/strg04m-playback-baseline.csv.
const DEMO_CLI = fileURLToPath(new URL('../../scripts/demo.mjs', import.meta.url));
const BASELINE = fileURLToPath(new URL('../fixtures/strg04m-playback-baseline.csv', import.meta.url));
const FRESH_OUT = fileURLToPath(new URL('../../output/test-slow/strg04m-playback.csv', import.meta.url));
const PLAYBACK_HEADER = 'file,finished,map,time,timeTics,kills,items,secrets,category,message';
const JOBS = String(Math.max(1, Math.min(8, cpus().length - 1)));

function cli(sb, args) {
  const r = spawnSync(process.execPath, [DEMO_CLI, ...args], {
    cwd: sb.root, env: { ...process.env, ...sb.env }, encoding: 'utf8', timeout: 600000,
  });
  return { code: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

const norm = (p) => (process.platform === 'win32' ? resolve(p).toLowerCase() : resolve(p));
const usesUserBuild = (p) => norm(p.exe).startsWith(norm(p.userDsdaDir));
const summary = (r) => (r ? `${r.finished} ${r.time} K ${r.kills} I ${r.items} S ${r.secrets} ${r.category} ${r.message}` : '(missing)');

describe('slow: batch playback of the 67 baseline strg04m demos with the fork', () => {
  const p = realPaths();
  const baselineText = readFileSync(BASELINE, 'utf8');
  const baseline = parseCsv(baselineText);
  const demos = baseline.map((r) => p.demo(r.file));
  const needed = need({ exe: p.exe, iwad: p.wad('DOOM2.WAD'), pwad: p.wad('STRG.wad'), demos });
  let refused = null; // set when the exe is the user's build (D4): S3 and S4 skip instead of replaying
  let sb, res, csvText, rows, snapBefore, snapAfter;

  const ready = (t) => {
    if (refused) { t.skip(refused); return false; }
    return skipUnless(t, needed);
  };

  before(() => {
    if (usesUserBuild(p)) { refused = `refusing to replay with the user build: ${p.exe}`; return; }
    if (!skipUnless({ skip() {} }, needed)) return;
    const dirs = [p.userDsdaDir, dirname(p.exe)];
    snapBefore = snapshotUserDsda(dirs);
    sb = makeSandbox(realSandboxSpec());
    const csv = join(sb.root, 'pb.csv');
    res = cli(sb, ['playback', ...demos, '--jobs', JOBS, '--csv', csv]);
    snapAfter = snapshotUserDsda(dirs);
    try { csvText = readFileSync(csv, 'utf8'); rows = parseCsv(csvText); } catch { csvText = ''; rows = []; }
  });
  after(() => sb?.cleanup());

  test('the slow baseline lists 67 strg04m demos by name, 22 of them finished', () => {
    assert.equal(baselineText.split('\n')[0], PLAYBACK_HEADER);
    assert.equal(baseline.length, 67);
    const files = baseline.map((r) => r.file);
    assert.equal(new Set(files).size, files.length, 'baseline files are not unique');
    for (const f of files) assert.match(f, /^strg04m-\d{5}\.lmp$/);
    assert.deepEqual(Object.keys(baseline[0]), PLAYBACK_HEADER.split(','));
    assert.equal(baseline.filter((r) => r.finished === 'true').length, 22);
    const r189 = baseline.find((r) => r.file === 'strg04m-00189.lmp');
    assert.ok(r189, 'strg04m-00189.lmp missing from baseline');
    assert.equal(r189.time, '6:10.17');
  });

  test('the slow baseline contains no renamed-WAD demos', (t) => {
    if (!skipUnless(t, need({ demos }))) return;
    const bad = demos
      .map((d, i) => [baseline[i].file, excludedFooterWad(readFileSync(d))])
      .filter(([, w]) => w !== null);
    assert.equal(bad.length, 0, `renamed WADs in footer: ${bad.map(([f, w]) => `${f}: ${w}`).join(', ')}`);
  });

  test('batch playback of the 67 baseline strg04m demos with the fork matches the baseline', (t) => {
    if (!ready(t)) return;
    assert.equal(res.code, 0, res.stderr);
    assert.ok(res.stdout.includes('67 demos in'), res.stdout);
    assert.ok(res.stdout.includes('22 finished, 0 errors'), res.stdout);
    const byFile = Object.fromEntries(rows.map((r) => [r.file, r]));
    const sameFiles = JSON.stringify(rows.map((r) => r.file)) === JSON.stringify(baseline.map((r) => r.file));
    const diffs = baseline
      .filter((b) => JSON.stringify(byFile[b.file]) !== JSON.stringify(b))
      .map((b) => `${b.file}: expected ${summary(b)} got ${summary(byFile[b.file])}`);
    const extra = rows.filter((r) => !baseline.some((b) => b.file === r.file)).map((r) => `${r.file}: not in baseline`);
    if (!sameFiles || diffs.length || extra.length) {
      mkdirSync(dirname(FRESH_OUT), { recursive: true });
      writeFileSync(FRESH_OUT, csvText);
      const lines = [...diffs, ...extra];
      assert.fail(
        `batch playback differs from the baseline (${lines.length} rows${sameFiles ? '' : ', file list differs'}):\n`
        + `${lines.slice(0, 10).join('\n')}\n`
        + `fresh CSV written to ${FRESH_OUT}; if the change is intended, copy it over `
        + 'test/fixtures/strg04m-playback-baseline.csv',
      );
    }
    assert.deepEqual(rows, baseline);
  });

  test("batch playback never writes the user's dsda-doom config or data, nor the fork's", (t) => {
    if (!ready(t)) return;
    assert.ok(Object.keys(snapBefore).length > 1, 'snapshot is empty: wrong dirs?');
    assert.deepEqual(snapAfter, snapBefore);
  });
});
