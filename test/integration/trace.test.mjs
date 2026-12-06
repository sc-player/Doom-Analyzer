import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { makeSandbox } from '../helpers/sandbox.mjs';
import { parseTrace } from '../../scripts/lib/trace.mjs';
import { realPaths, realSandboxSpec, skipUnless, need, snapshotUserDsda, insideUserDsda, userDsdaDirs } from '../helpers/paths.mjs';

// Traces strg04m-00189 once with the analyzer's fork (getConfig().traceExe, via realSandboxSpec), then
// prepares STRG MAP04 with that trace. WADs and demos are read from the user's folder; the data dir
// is sandboxed. The user's folder, the fork's folder and the repo's data/ must stay untouched.
const DEMO_CLI = fileURLToPath(new URL('../../scripts/demo.mjs', import.meta.url));
const PREPARE_MAP = fileURLToPath(new URL('../../scripts/prepare-map.mjs', import.meta.url));
const REPO = fileURLToPath(new URL('../../', import.meta.url));
const REPO_WAD_JSON = join(REPO, 'data', 'runs', 'strg', 'wad.json');
const CACHED_MAP = join(REPO, 'data', 'runs', 'strg', 'strg04', 'map');
const MAP_FILES = ['map.json', 'things.json', 'lines.json', 'sectors.json'];
const TRACE_HEADER = 'tic,type,x,y,z,angle,speed,sector,health,armor,weapon,kills,items,secrets,fwd,side,turn,buttons,ammo_clip,ammo_shell,ammo_misl,ammo_cell,detail';

function cli(sb, script, args, timeout) {
  const r = spawnSync(process.execPath, [script, ...args], {
    cwd: sb.root, env: { ...process.env, ...sb.env }, encoding: 'utf8', timeout,
  });
  return { code: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

const mtimeOrNull = (f) => (existsSync(f) ? statSync(f).mtimeMs : null);
const readJson = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };
const countBy = (xs) => xs.reduce((m, e) => ((m[e.type] = (m[e.type] || 0) + 1), m), {});
const fmtCounts = (c) => Object.entries(c).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ');

describe('STRG MAP04: trace of strg04m-00189 and map prep', () => {
  const p = realPaths();
  const traceExe = realSandboxSpec().traceExe;
  const usesUserBuild = () => !!traceExe && insideUserDsda(traceExe);
  const p189 = p.demo('strg04m-00189.lmp');
  const needed = need({ exe: traceExe, iwad: p.wad('DOOM2.WAD'), pwad: p.wad('STRG.wad'), demos: [p189] });
  let refused = null; // set when traceExe is the user's build (D7): T1-T6 skip instead of replaying
  let sb, tr, prep, snapBefore, snapAfter, repoWadJsonMtime, traceText = '', validation = null, lines = null;
  let trDetail = null, detailText = '';

  const ready = (t) => {
    if (refused) { t.skip(refused); return false; }
    return skipUnless(t, needed);
  };

  before(() => {
    if (usesUserBuild()) { refused = `refusing to trace with the user build: ${traceExe}`; return; }
    if (!skipUnless({ skip() {} }, needed)) return;
    const dirs = [...userDsdaDirs(), dirname(traceExe)];
    snapBefore = snapshotUserDsda(dirs);
    repoWadJsonMtime = mtimeOrNull(REPO_WAD_JSON);
    sb = makeSandbox(realSandboxSpec());
    const csv = join(sb.root, 't189.csv');
    tr = cli(sb, DEMO_CLI, ['trace', p189, '--out', csv], 120000);
    snapAfter = snapshotUserDsda(dirs);
    try { traceText = readFileSync(csv, 'latin1'); } catch { traceText = ''; }
    if (!existsSync(csv)) return;
    // the same demo with --detail: per-tic rows (movement and inputs) on top of the event log
    const csvDetail = join(sb.root, 't189-detail.csv');
    trDetail = cli(sb, DEMO_CLI, ['trace', p189, '--out', csvDetail, '--detail'], 120000);
    try { detailText = readFileSync(csvDetail, 'latin1'); } catch { detailText = ''; }
    const out = join(sb.root, 'map');
    prep = cli(sb, PREPARE_MAP, ['--iwad', 'DOOM2.WAD', '--pwad', 'STRG.wad', '--map', 'MAP04', '--out', out, '--trace', csv], 60000);
    validation = readJson(join(out, 'validation.json'));
    lines = readJson(join(out, 'lines.json'));
  });
  after(() => sb?.cleanup());

  test('trace of strg04m-00189 with the fork still finishes 6:10.17 with full kills and secrets', (t) => {
    if (!ready(t)) return;
    assert.equal(tr.code, 0, tr.stderr || tr.stdout);
    const out = tr.stdout.split(/\r?\n/);
    const line = out.find((l) => l.includes('strg04m-00189.lmp: finished 6:10.17'));
    assert.ok(line, `no line containing 'strg04m-00189.lmp: finished 6:10.17' in: ${tr.stdout}`);
    for (const s of ['K 224/224', 'I 43/114', 'S 3/3', 'UV Max']) assert.ok(line.includes(s), `${s} not in: ${line}`);
    assert.ok(tr.stdout.includes('trace →'), `no 'trace →' in: ${tr.stdout}`);
    assert.ok(!out.some((l) => l.trimStart().startsWith('! ')), `problem line in: ${tr.stdout}`);
  });

  test('trace --detail of strg04m-00189: a tic row for every tic 0..12,955; without them it is the event log', (t) => {
    if (!ready(t)) return;
    assert.ok(detailText, `no detail trace written: ${trDetail?.stdout}${trDetail?.stderr}`);
    const lines = text => text.split(/\r?\n/).filter(Boolean);
    const tics = lines(detailText).slice(1).filter((l) => l.split(',')[1] === 'tic').map((l) => +l.split(',')[0]);
    assert.equal(tics.length, 12956);
    assert.ok(tics.every((v, i) => v === i), 'tic rows are not exactly 0..12955');
    assert.deepEqual(lines(detailText).filter((l) => l.split(',')[1] !== 'tic'), lines(traceText));
  });

  test('trace of strg04m-00189: the event log reads as one row per tic, 3,007 events (579 + 1,691 hit + 737 fire) and the exit on tic 12,955', (t) => {
    if (!ready(t)) return;
    assert.ok(traceText, `no trace CSV written; demo.mjs said: ${tr.stdout}${tr.stderr}`);
    const rows = traceText.split(/\r?\n/).filter(Boolean);
    assert.equal(rows[0], TRACE_HEADER);
    // the event log (user, 2026-12-05): no per-tic rows in the file, state rows instead; the reader rebuilds a tic row
    // for every tic from them
    const raw = rows.slice(1).map((r) => r.split(','));
    assert.equal(raw.filter((f) => f[1] === 'tic').length, 0, 'the event log has no tic rows (they come with --detail)');
    assert.ok(raw.some((f) => f[1] === 'state'), 'state rows');
    const ticRows = parseTrace(traceText).filter((e) => e.type === 'tic');
    const ticVals = ticRows.map((r) => r.tic);
    assert.equal(ticRows.length, 12956, `tic rows: ${ticRows.length}`);
    assert.ok(ticVals.every((v, i) => v === i), 'tic rows are not exactly 0..12955 (gap or duplicate)');
    assert.equal(ticRows.at(-1).tic, 12955, 'last tic row');

    const events = parseTrace(traceText).filter((e) => e.type !== 'tic');
    const counts = countBy(events);
    // 3007 events before the explode rows (2026-12-04) + 65 explode rows
    assert.equal(events.length, 3072, `expected 3072, got ${events.length} (${fmtCounts(counts)})`);
    assert.equal(counts.explode, 65);
    assert.equal(counts.kill, 224, `kill events (${fmtCounts(counts)})`);
    assert.equal(counts.hit, 1691, `hit events (${fmtCounts(counts)})`);
    assert.equal(counts.fire, 737, `fire events (${fmtCounts(counts)})`);
    assert.equal(counts.secret, 3, `secret events (${fmtCounts(counts)})`);
    assert.equal(counts.exit, 1, `exit events (${fmtCounts(counts)})`);
    const exit = events.find((e) => e.type === 'exit');
    assert.equal(exit.tic, 12955, 'exit tic');
    assert.equal(exit.detail.secret, '0', 'exit detail.secret');
    assert.deepEqual([exit.kills, exit.items, exit.secrets], [224, 43, 3], 'exit kills/items/secrets');
  });

  test("tracing never writes the user's dsda-doom config or data, nor the fork's", (t) => {
    if (!ready(t)) return;
    assert.ok(Object.keys(snapBefore).length > 1, 'snapshot is empty: wrong dirs?');
    assert.deepEqual(snapAfter, snapBefore);
  });

  test('prepare-map of STRG MAP04 with the 189 trace reports 224 kills, 114 items, 3 secrets and passes every check', (t) => {
    if (!ready(t)) return;
    assert.ok(prep, `prepare-map not run: no trace CSV (demo.mjs said: ${tr.stdout}${tr.stderr})`);
    assert.equal(prep.code, 0, prep.stderr || prep.stdout);
    assert.ok(prep.stdout.includes('kills 224, items 114, secrets 3'), prep.stdout);
    assert.ok(!prep.stdout.includes('[FAIL]'), prep.stdout);
    assert.ok(validation, 'validation.json missing or unreadable');
    const { map, totalKills, totalItems, totalSecrets } = validation.stats;
    assert.deepEqual({ map, totalKills, totalItems, totalSecrets }, { map: 'MAP04', totalKills: 224, totalItems: 114, totalSecrets: 3 });
    const names = validation.checks.map((c) => c.name);
    assert.equal(validation.checks.length, 10, `checks: ${names.join(' | ')}`);
    const failing = validation.checks.filter((c) => c.ok !== true);
    assert.equal(failing.length, 0, `failing checks: ${failing.map((c) => `${c.name} (${c.detail})`).join('; ')}`);
    for (const n of ['trace kills == map UV kill total', 'every traced line exists with same special+tag',
      'kill ids are placed monsters of the same type']) {
      assert.ok(names.includes(n), `check '${n}' missing: ${names.join(' | ')}`);
    }
    assert.ok(existsSync(join(sb.paths.runs, 'strg', 'wad.json')), 'sandbox data/runs/strg/wad.json not written');
    assert.equal(mtimeOrNull(REPO_WAD_JSON), repoWadJsonMtime, "repo's data/runs/strg/wad.json was touched");
  });

  test('regression: line tag field is id in dsda-doom, not tag', (t) => {
    if (!ready(t)) return;
    assert.ok(lines, 'prepared lines.json missing or unreadable');
    const lineEvents = parseTrace(traceText).filter((e) => e.type.startsWith('line_'));
    assert.ok(lineEvents.length >= 50, `only ${lineEvents.length} line events`);
    const tagged = lineEvents.filter((e) => +e.detail.tag !== 0).length;
    assert.ok(tagged >= 20, `only ${tagged} line events with a non-zero tag`);
    const byId = new Map(lines.map((l) => [l.id, l]));
    const bad = lineEvents.filter((e) => {
      const l = byId.get(+e.detail.line);
      return !l || l.special !== +e.detail.special || l.tag !== +e.detail.tag;
    });
    assert.equal(bad.length, 0, `${bad.length} mismatches, first: ${bad.slice(0, 5).map((e) =>
      `line ${e.detail.line}: traced tag ${e.detail.tag}, map tag ${byId.get(+e.detail.line)?.tag}`).join('; ')}`);
  });

  test('prepared STRG MAP04 data matches the cached data/runs/strg/strg04/map', (t) => {
    if (!ready(t)) return;
    if (!skipUnless(t, [{ what: 'cached map', path: join(CACHED_MAP, 'lines.json') }])) return;
    for (const f of MAP_FILES) {
      const got = join(sb.root, 'map', f);
      assert.ok(existsSync(got), `prepared ${f} missing`);
      assert.ok(readFileSync(got).equals(readFileSync(join(CACHED_MAP, f))),
        `${f} differs from data/runs/strg/strg04/map/${f}; re-run prepare-map into data/runs/strg/strg04/map if the change is intended`);
    }
  });

  test("regression: integration trace uses the analyzer's fork, never the user's dsda-doom build", () => {
    assert.ok(!usesUserBuild(),
      `trace exe ${resolve(traceExe ?? '')} is inside the user's dsda-doom folder ${resolve(p.userDsdaDir)}; unset DRA_TRACE_EXE`);
  });
});
