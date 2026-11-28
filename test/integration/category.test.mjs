import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, utimesSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { makeSandbox } from '../helpers/sandbox.mjs';
import { parseCsv } from '../../scripts/lib/demo.mjs';
import { realPaths, realSandboxSpec, skipUnless, need, snapshotUserDsda, insideUserDsda, userDsdaDirs } from '../helpers/paths.mjs';

// B-15 AC22: copies of four fixed strg04m demos in a sandbox demo dir (strg/strg04/), data dir sandboxed
// (with a copy of data/wads.json). `category.mjs add <copy of 00189>`, then `update strg04m` twice, replayed
// with the analyzer's fork. The user's dsda-doom folder (cfg, data, the source demos) and the repo's data/
// must stay untouched.
const CATEGORY_CLI = fileURLToPath(new URL('../../scripts/category.mjs', import.meta.url));
const REPO_DATA = fileURLToPath(new URL('../../data', import.meta.url));
const DEMOS = ['strg04m-00189.lmp', 'strg04m-00079.lmp', 'strg04m-00100.lmp', 'strg04m-00002.lmp'];
const CAT_REL = ['strg', 'strg04', 'strg04m'];

function cli(sb, args) {
  const r = spawnSync(process.execPath, [CATEGORY_CLI, ...args], {
    cwd: sb.root, env: { ...process.env, ...sb.env }, encoding: 'utf8', timeout: 120000,
  });
  return { code: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '', error: r.error };
}

// path -> 'size mtimeMs' for every file and folder under dir (folders: mtime only)
function treeSnapshot(dir) {
  const snap = {};
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const abs = join(d, e.name);
      const st = statSync(abs);
      snap[abs] = e.isDirectory() ? `dir ${st.mtimeMs}` : `${st.size} ${st.mtimeMs}`;
      if (e.isDirectory()) walk(abs);
    }
  };
  if (existsSync(dir)) walk(dir);
  return snap;
}

const fileStat = (f) => { const s = statSync(f); return `${s.size} ${s.mtimeMs}`; };
const readJson = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };
const readCsv = (f) => { try { return parseCsv(readFileSync(f, 'utf8')); } catch { return null; } };
const lines = (s) => s.split(/\r?\n/).filter((l) => l.trim() !== '');
const show = (r) => `exit ${r.code}${r.error ? ` (${r.error.message})` : ''}\nstdout:\n${r.stdout}\nstderr:\n${r.stderr}`;

describe('category.mjs on a real strg04m subset: add 00189, then update twice', () => {
  const p = realPaths();
  const spec = realSandboxSpec();
  const src = Object.fromEntries(DEMOS.map((f) => [f, p.demo(f)]));
  const needed = need({ exe: spec.traceExe, iwad: p.wad('DOOM2.WAD'), pwad: p.wad('STRG.wad'), demos: Object.values(src) });
  const usesUserBuild = () => [spec.dsdaExe, spec.traceExe].some((e) => !!e && insideUserDsda(e));
  let refused = null; // set when an exe is the user's build: every replaying test skips
  let sb, catDir, add, up1, up2;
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
    srcBefore = Object.fromEntries(DEMOS.map((f) => [f, fileStat(src[f])]));

    // the demo dir is the sandbox's own (DRA_DEMO_DIR not overridden); WADs are read from the user's folder
    sb = makeSandbox({ ...spec, env: { DRA_WAD_DIR: p.wadDir, DRA_TRACE_BUILD: 'run-trace test' } });
    if (insideUserDsda(sb.env.DRA_DEMO_DIR) || insideUserDsda(sb.env.DRA_DATA_DIR)) {
      refused = `sandbox demo/data dir is inside the user's folder: ${sb.env.DRA_DEMO_DIR}, ${sb.env.DRA_DATA_DIR}`;
      return;
    }
    const demoDir = join(sb.paths.demos, 'strg', 'strg04');
    mkdirSync(demoDir, { recursive: true });
    for (const f of DEMOS) {
      const to = join(demoDir, f);
      copyFileSync(src[f], to);
      const st = statSync(src[f]);
      utimesSync(to, st.atime, st.mtime);
    }
    catDir = join(sb.paths.data, ...CAT_REL);

    add = cli(sb, ['add', join(demoDir, 'strg04m-00189.lmp')]);
    afterAdd = {
      category: existsSync(join(catDir, 'category.json')),
      runs: existsSync(join(catDir, 'runs')) ? readdirSync(join(catDir, 'runs')).sort() : [],
      pb: readJson(join(catDir, 'analysis', 'pb.json')),
    };

    up1 = cli(sb, ['update', 'strg04m', '--jobs', '2']);
    afterUp1 = {
      index: readCsv(join(catDir, 'index.csv')),
      runs: existsSync(join(catDir, 'runs')) ? readdirSync(join(catDir, 'runs')).sort() : [],
      run189: readJson(join(catDir, 'runs', '0610.17_00189', 'run.json')),
      pb: readJson(join(catDir, 'analysis', 'pb.json')),
      attempts: readCsv(join(catDir, 'attempts', 'attempts.csv')),
    };
    dataAfterUp1 = treeSnapshot(sb.paths.data);

    up2 = cli(sb, ['update', 'strg04m', '--jobs', '2']);
    dataAfterUp2 = treeSnapshot(sb.paths.data);

    snapAfter = snapshotUserDsda(dirs);
    repoDataAfter = treeSnapshot(REPO_DATA);
    srcAfter = Object.fromEntries(DEMOS.map((f) => [f, fileStat(src[f])]));
  });
  after(() => sb?.cleanup());

  test('add of a copy of 00189 writes category.json, runs/0610.17_00189 and pb.json, and reports NEW PB', (t) => {
    if (!ready(t)) return;
    assert.equal(add.code, 0, show(add));
    assert.deepEqual(lines(add.stdout), ['strg04m-00189.lmp  finished 6:10.17  NEW PB'], show(add));
    assert.ok(afterAdd.category, 'category.json not written by add');
    assert.deepEqual(afterAdd.runs, ['0610.17_00189']);
    assert.equal(afterAdd.pb?.pb, 'runs/0610.17_00189', `pb.json: ${JSON.stringify(afterAdd.pb)}`);
  });

  test('first update indexes all 4 demos and reports 00189 as already indexed', (t) => {
    if (!ready(t)) return;
    assert.equal(up1.code, 0, show(up1));
    const out = lines(up1.stdout);
    assert.equal(out.length, 4, show(up1));
    assert.ok(out.includes('strg04m-00189.lmp  already indexed'), show(up1));
    assert.ok(afterUp1.index, 'index.csv missing or unreadable');
    assert.deepEqual(afterUp1.index.map((r) => r.number).sort((a, b) => a - b), ['2', '79', '100', '189']);
  });

  test('first update leaves exactly the run folders 0610.17_00189 and 0630.60_00079', (t) => {
    if (!ready(t)) return;
    assert.deepEqual(afterUp1.runs, ['0610.17_00189', '0630.60_00079']);
  });

  test("after the first update 189's run.json is 6:10.17 K 224/224 I 43/114 S 3/3 UV Max and pb.json still points at it", (t) => {
    if (!ready(t)) return;
    const rj = afterUp1.run189;
    assert.ok(rj, 'runs/0610.17_00189/run.json missing or unreadable');
    assert.deepEqual(
      { number: rj.number, time: rj.time, kills: rj.kills, items: rj.items, secrets: rj.secrets, category: rj.category },
      { number: 189, time: '6:10.17', kills: '224/224', items: '43/114', secrets: '3/3', category: 'UV Max' },
    );
    assert.equal(afterUp1.pb?.pb, 'runs/0610.17_00189', `pb.json: ${JSON.stringify(afterUp1.pb)}`);
  });

  test('attempts.csv holds exactly 00100; 00002 is in index.csv only', (t) => {
    if (!ready(t)) return;
    assert.ok(afterUp1.attempts, 'attempts/attempts.csv missing or unreadable');
    assert.deepEqual(afterUp1.attempts.map((r) => r.number), ['100']);
    assert.ok(afterUp1.index?.some((r) => r.number === '2'), '00002 not in index.csv');
  });

  test('second update replays nothing: every line is already indexed and no data file changes', (t) => {
    if (!ready(t)) return;
    assert.equal(up2.code, 0, show(up2));
    const out = lines(up2.stdout);
    assert.equal(out.length, 4, show(up2));
    for (const l of out) assert.match(l, /^strg04m-\d{5}\.lmp {2}already indexed$/, show(up2));
    assert.ok(Object.keys(dataAfterUp1).length > 5, 'sandbox data snapshot is empty: wrong dir?');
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
