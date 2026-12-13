import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, utimesSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { makeSandbox } from '../helpers/sandbox.mjs';
import { parseCsv } from '../../scripts/lib/demo.mjs';
import { realPaths, realSandboxSpec, skipUnless, need, snapshotUserDsda, insideUserDsda, userDsdaDirs } from '../helpers/paths.mjs';

// BL11 AC18, BL12 AC21: copies of four fixed strg04m demos and one fixed strg04o demo (strg04o-00141) in the map
// folder strg/strg04/ of a sandbox demo dir, plus a copy of strg04m-00079 in strg/strg04/Success/strg04m/ (a subfolder:
// never indexed). Data dir sandboxed (with a copy of data/wads.json).
// `category.mjs add <copy of 00189>`, then `update strg/strg04` twice, replayed with the analyzer's fork.
// Everything lands at the map level strg/strg04/ (index.csv, attempts.csv, runs/, views).
// The user's dsda-doom folder (cfg, data, the source demos) and the repo's data/ must stay untouched.
const CATEGORY_CLI = fileURLToPath(new URL('../../scripts/category.mjs', import.meta.url));
const REPO_DATA = fileURLToPath(new URL('../../data', import.meta.url));
const M_DEMOS = ['strg04m-00189.lmp', 'strg04m-00079.lmp', 'strg04m-00100.lmp', 'strg04m-00002.lmp'];
const O_DEMO = 'strg04o-00141.lmp'; // fixed: in the user's demos/strg/strg04/ (a copy of Success/strg04o-0141)
const ALL = [...M_DEMOS, O_DEMO];
const MAP_REL = ['strg', 'strg04'];
const SUCCESS_COPY = ['Success', 'strg04m', 'strg04m-00079.lmp'];
const RUN_189 = 'runs/0610.17_strg04m-00189';
const NEW_PB_189 = 'strg04m-00189.lmp  finished 6:10.17  NEW PB: strg04m, strg04';
const ALREADY = /^strg04[a-z]*-\d+\.lmp {2}already indexed$/;

function cli(sb, args) {
  const r = spawnSync(process.execPath, [CATEGORY_CLI, ...args], {
    cwd: sb.root, env: { ...process.env, ...sb.env }, encoding: 'utf8', timeout: 120000,
  });
  return { code: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '', error: r.error };
}

// path -> 'sha1 mtimeMs' for every file and folder under dir (folders: mtime only)
function treeSnapshot(dir) {
  const snap = {};
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const abs = join(d, e.name);
      const st = statSync(abs);
      snap[abs] = e.isDirectory() ? `dir ${st.mtimeMs}`
        : `${createHash('sha1').update(readFileSync(abs)).digest('hex')} ${st.mtimeMs}`;
      if (e.isDirectory()) walk(abs);
    }
  };
  if (existsSync(dir)) walk(dir);
  return snap;
}

const fileStat = (f) => { const s = statSync(f); return `${s.size} ${s.mtimeMs}`; };
const readJson = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };
const readCsv = (f) => { try { return parseCsv(readFileSync(f, 'utf8')); } catch { return null; } };
const listDir = (d) => (existsSync(d) ? readdirSync(d).sort() : []);
const headerOf = (f) => { try { return readFileSync(f, 'utf8').split(/\r?\n/)[0].split(','); } catch { return null; } };
// demo lines only: drops the map-level lines the routes build adds (BL23 AC6)
const lines = (s) => s.split(/\r?\n/).filter((l) => l.trim() !== '' && !/^(routes |wrote |fight data:)/.test(l));
const show = (r) => `exit ${r.code}${r.error ? ` (${r.error.message})` : ''}\nstdout:\n${r.stdout}\nstderr:\n${r.stderr}`;

describe('category.mjs on a real strg04 subset at the map level (BL11 AC18, BL12 AC21): add 00189, update strg/strg04 twice', () => {
  const p = realPaths();
  const spec = realSandboxSpec();
  const src = Object.fromEntries(ALL.map((f) => [f, p.demo(f)]));
  const needed = need({ exe: spec.traceExe, iwad: p.wad('DOOM2.WAD'), pwad: p.wad('STRG.wad'), demos: Object.values(src) });
  const usesUserBuild = () => [spec.dsdaExe, spec.traceExe].some((e) => !!e && insideUserDsda(e));
  let refused = null; // set when an exe is the user's build: every replaying test skips
  let sb, mapDir, add, up1, up2;
  let afterAdd = {}, afterUp1 = {}, dataAfterUp1, dataAfterUp2;
  let snapBefore, snapAfter, repoDataBefore, repoDataAfter, srcBefore, srcAfter;

  const ready = (t) => {
    if (refused) { t.skip(refused); return false; }
    return skipUnless(t, needed);
  };

  before(() => {
    if (usesUserBuild()) { refused = `refusing to replay with the user build: ${spec.traceExe}`; return; }
    if (!skipUnless({ skip() {} }, needed)) return;
    const dirs = [...userDsdaDirs(), dirname(spec.traceExe)];
    snapBefore = snapshotUserDsda(dirs);
    repoDataBefore = treeSnapshot(REPO_DATA);
    srcBefore = Object.fromEntries(ALL.map((f) => [f, fileStat(src[f])]));

    // the demo dir is the sandbox's own (DRA_DEMO_DIR not overridden); WADs are read from the user's folder
    sb = makeSandbox({ ...spec, env: { DRA_WAD_DIR: p.wadDir, DRA_TRACE_BUILD: 'run-trace test' } });
    if (insideUserDsda(sb.env.DRA_DEMO_DIR) || insideUserDsda(sb.env.DRA_DATA_DIR)) {
      refused = `sandbox demo/data dir is inside the user's folder: ${sb.env.DRA_DEMO_DIR}, ${sb.env.DRA_DATA_DIR}`;
      return;
    }
    const demoDir = join(sb.paths.demos, ...MAP_REL);
    const copy = (from, to) => {
      mkdirSync(dirname(to), { recursive: true });
      copyFileSync(from, to);
      const st = statSync(from);
      utimesSync(to, st.atime, st.mtime);
    };
    for (const f of ALL) copy(src[f], join(demoDir, f));
    copy(src['strg04m-00079.lmp'], join(demoDir, ...SUCCESS_COPY));
    mapDir = join(sb.paths.runs, ...MAP_REL);

    add = cli(sb, ['add', join(demoDir, 'strg04m-00189.lmp')]);
    afterAdd = {
      runs: listDir(join(mapDir, 'runs')),
      pbM: readJson(join(mapDir, 'strg04m', 'analysis', 'pb.json')),
      pbSpeed: readJson(join(mapDir, 'strg04', 'analysis', 'pb.json')),
      dataTop: listDir(join(sb.paths.runs, ...MAP_REL)),
    };

    up1 = cli(sb, ['update', 'strg/strg04', '--jobs', '2']);
    afterUp1 = {
      index: readCsv(join(mapDir, 'index.csv')),
      indexHeader: headerOf(join(mapDir, 'index.csv')),
      dataTop: listDir(mapDir),
      runs: listDir(join(mapDir, 'runs')),
      run189: readJson(join(mapDir, RUN_189, 'run.json')),
      pbM: readJson(join(mapDir, 'strg04m', 'analysis', 'pb.json')),
      pbSpeed: readJson(join(mapDir, 'strg04', 'analysis', 'pb.json')),
      pbO: readJson(join(mapDir, 'strg04o', 'analysis', 'pb.json')),
      oCategory: readJson(join(mapDir, 'strg04o', 'category.json')),
      attempts: readCsv(join(mapDir, 'attempts.csv')),
    };
    dataAfterUp1 = treeSnapshot(sb.paths.data);

    up2 = cli(sb, ['update', 'strg/strg04', '--jobs', '2']);
    dataAfterUp2 = treeSnapshot(sb.paths.data);

    snapAfter = snapshotUserDsda(dirs);
    repoDataAfter = treeSnapshot(REPO_DATA);
    srcAfter = Object.fromEntries(ALL.map((f) => [f, fileStat(src[f])]));
  });
  after(() => sb?.cleanup());

  test('add of a copy of 00189 writes runs/0610.17_strg04m-00189 and the strg04m and strg04 pb.json, NEW PB: strg04m, strg04', (t) => {
    if (!ready(t)) return;
    assert.equal(add.code, 0, show(add));
    assert.deepEqual(lines(add.stdout), [NEW_PB_189], show(add));
    assert.deepEqual(afterAdd.runs, ['0610.17_strg04m-00189']);
    assert.equal(afterAdd.pbM?.pb, RUN_189, `strg04m pb.json: ${JSON.stringify(afterAdd.pbM)}`);
    assert.equal(afterAdd.pbSpeed?.pb, RUN_189, `strg04 pb.json: ${JSON.stringify(afterAdd.pbSpeed)}`);
  });

  test('first update strg/strg04 indexes all five demos into strg/strg04/index.csv and reports 00189 as already indexed', (t) => {
    if (!ready(t)) return;
    assert.equal(up1.code, 0, show(up1));
    const out = lines(up1.stdout);
    assert.equal(out.length, 5, show(up1));
    assert.ok(out.includes('strg04m-00189.lmp  already indexed'), show(up1));
    assert.ok(afterUp1.index, 'strg/strg04/index.csv missing or unreadable');
    assert.deepEqual(afterUp1.index.map((r) => r.file).sort(), [...ALL].sort());
  });

  test("00189's index row is finished 6:10.17, category UV Max, satisfied m", (t) => {
    if (!ready(t)) return;
    const row = afterUp1.index?.find((r) => r.file === 'strg04m-00189.lmp');
    assert.ok(row, 'no index row for strg04m-00189.lmp');
    assert.deepEqual(
      { intended: row.intended, finished: row.finished, time: row.time, category: row.category, satisfied: row.satisfied },
      { intended: 'm', finished: 'true', time: '6:10.17', category: 'UV Max', satisfied: 'm' },
    );
    const rj = afterUp1.run189;
    assert.ok(rj, `${RUN_189}/run.json missing or unreadable`);
    assert.deepEqual(
      { file: rj.file, time: rj.time, kills: rj.kills, items: rj.items, secrets: rj.secrets, category: rj.category },
      { file: 'strg04m-00189.lmp', time: '6:10.17', kills: '224/224', items: '43/114', secrets: '3/3', category: 'UV Max' },
    );
  });

  test('index.csv has no number column, wad strg / map MAP04 on every row, ordered by recorded then file', (t) => {
    if (!ready(t)) return;
    assert.ok(afterUp1.index, 'strg/strg04/index.csv missing or unreadable');
    assert.equal(afterUp1.index.length, ALL.length, 'one row per demo in strg/strg04/');
    assert.ok(!afterUp1.indexHeader.includes('number'), `index.csv header: ${afterUp1.indexHeader.join(',')}`);
    for (const r of afterUp1.index) assert.deepEqual({ file: r.file, wad: r.wad, map: r.map }, { file: r.file, wad: 'strg', map: 'MAP04' });
    const order = afterUp1.index.map((r) => `${r.recorded} ${r.file}`);
    assert.deepEqual(order, [...order].sort(), 'rows ordered by recorded, then file');
  });

  test('the Success/strg04m copy of 00079 is never indexed and gets no data folder', (t) => {
    if (!ready(t)) return;
    assert.ok(afterUp1.index, 'strg/strg04/index.csv missing or unreadable');
    const sources = afterUp1.index.map((r) => r.source);
    assert.deepEqual(sources.filter((s) => /success/i.test(s)), [], `sources: ${sources.join(', ')}`);
    assert.deepEqual([...sources].sort(), ALL.map((f) => `strg/strg04/${f}`).sort());
    for (const top of [afterAdd.dataTop, afterUp1.dataTop, listDir(mapDir)]) {
      assert.ok(!top.some((d) => d.toLowerCase() === 'success'), `strg/strg04/: ${top.join(', ')}`);
    }
  });

  test('map-level runs include 0610.17_strg04m-00189 and the strg04o-00141 run', (t) => {
    if (!ready(t)) return;
    assert.ok(afterUp1.runs.includes('0610.17_strg04m-00189'), `runs: ${afterUp1.runs.join(', ')}`);
    assert.ok(afterUp1.runs.some((r) => /^\d{4}\.\d{2}_strg04o-00141$/.test(r)), `runs: ${afterUp1.runs.join(', ')}`);
  });

  test('pb.json of strg04m/ and of the UV Speed view strg04/ point at 00189; an strg04o/ view exists', (t) => {
    if (!ready(t)) return;
    assert.equal(afterUp1.pbM?.pb, RUN_189, `strg04m pb.json: ${JSON.stringify(afterUp1.pbM)}`);
    assert.equal(afterUp1.pbSpeed?.pb, RUN_189, `strg04 pb.json: ${JSON.stringify(afterUp1.pbSpeed)}`);
    assert.ok(afterUp1.oCategory, 'strg/strg04/strg04o/category.json missing or unreadable');
    assert.match(afterUp1.pbO?.pb ?? '', /^runs\/\d{4}\.\d{2}_strg04o-00141$/, `strg04o pb.json: ${JSON.stringify(afterUp1.pbO)}`);
  });

  test('the map-level attempts.csv holds 00002 and 00100', (t) => {
    if (!ready(t)) return;
    assert.ok(afterUp1.attempts, 'strg/strg04/attempts.csv missing or unreadable');
    assert.deepEqual(afterUp1.attempts.map((r) => r.file).sort(), ['strg04m-00002.lmp', 'strg04m-00100.lmp']);
  });

  test('second update strg/strg04 replays nothing: every line is already indexed, no data file changes (sha1 + mtime)', (t) => {
    if (!ready(t)) return;
    assert.ok(Object.keys(dataAfterUp1).length > 10, 'sandbox data snapshot is empty: wrong dir?');
    assert.equal(up2.code, 0, show(up2));
    const out2 = lines(up2.stdout);
    assert.equal(out2.length, 5, show(up2));
    for (const l of out2) assert.match(l, ALREADY, show(up2));
    assert.deepEqual(dataAfterUp2, dataAfterUp1);
  });

  test("category runs never write the user's dsda-doom config, data or source demos, nor the repo's data/", (t) => {
    if (!ready(t)) return;
    assert.ok(Object.keys(snapBefore).length > 1, 'user snapshot is empty: wrong dirs?');
    assert.deepEqual(snapAfter, snapBefore);
    assert.deepEqual(srcAfter, srcBefore);
    assert.ok(Object.keys(repoDataBefore).length > 1, 'repo data/ snapshot is empty: wrong dir?');
    assert.deepEqual(repoDataAfter, repoDataBefore);
  });

  test("regression: integration category runs use the analyzer's fork, never the user's dsda-doom build", () => {
    assert.ok(!usesUserBuild(),
      `exe ${resolve(spec.traceExe ?? '')} is inside the user's dsda-doom folder ${resolve(p.userDsdaDir)}; unset DRA_TRACE_EXE / DRA_DSDA_EXE`);
  });
});
