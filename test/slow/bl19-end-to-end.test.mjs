import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, utimesSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { makeSandbox } from '../helpers/sandbox.mjs';
import { parseCsv } from '../../scripts/lib/demo.mjs';
import { realPaths, realSandboxSpec, skipUnless, need, snapshotUserDsda, insideUserDsda, userDsdaDirs } from '../helpers/paths.mjs';

// BL19 AC18 (slow tier, npm run test:slow): end to end on STRG MAP04 with the real files. A sandbox holds a fixed list of
// strg04m/strg04o demos in strg/strg04/ and the map's fights.json (copied from the repo's data/); `update strg/strg04` runs
// and the user's fight data is built (the user's outputs, snapshotted); one real finished strg04m demo (strg04m-01114.lmp)
// is copied into others/someplayer/, with one unfinished strg04m demo (strg04m-00037.lmp, a stand-in attempt); `update
// strg/strg04` runs again and the player's fight data is built. The user's outputs must not change, `compare` must
// print both runs, and the owner split must show in index.csv and in `runs`. Replays with the analyzer's fork (trace build); each test skips when a file is missing.
const CATEGORY_CLI = fileURLToPath(new URL('../../scripts/category.mjs', import.meta.url));
const QUERY_CLI = fileURLToPath(new URL('../../scripts/query.mjs', import.meta.url));
const REPO_FIGHTS = fileURLToPath(new URL('../../data/runs/strg/strg04/fights.json', import.meta.url));
const M_DEMOS = ['strg04m-00189.lmp', 'strg04m-00079.lmp', 'strg04m-00100.lmp', 'strg04m-00002.lmp'];
const O_DEMO = 'strg04o-00141.lmp'; // fixed: in the user's demos/strg/strg04/
const ALL = [...M_DEMOS, O_DEMO];
const PLAYER_DEMO = 'strg04m-01114.lmp'; // a finished strg04m demo (6:02.94), the reference of fights.json route "record", copied in as another player's run
const PLAYER_STEM = PLAYER_DEMO.replace('.lmp', '');
// stand-ins (user-approved): a player's finished run and an unfinished attempt. The unfinished one is strg04m-00037 (died at
// 0:18.06, an attempt on route "record" in the user's attempts.csv), copied in as the same player's attempt.
const ATTEMPT_DEMO = 'strg04m-00037.lmp';
const MAP_REL = ['strg', 'strg04'];
const RUN_189 = 'runs/0610.17_strg04m-00189';
// the user's outputs (paths under the map folder); the user's fight data is built by `query stats fights --build --cat m`
const USER_FILES = [
  'strg04m/category.json',
  'strg04m/analysis/pb.json',
  'strg04m/analysis/progress.csv',
  'strg04m/analysis/fight-data.json',
  'attempts.csv',
];
const TIMEOUT = 600000;

function cli(sb, script, args) {
  const r = spawnSync(process.execPath, [script, ...args], {
    cwd: sb.root, env: { ...process.env, ...sb.env }, encoding: 'utf8', timeout: TIMEOUT,
  });
  return { code: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '', error: r.error };
}

const show = (r) => `exit ${r.code}${r.error ? ` (${r.error.message})` : ''}\nstdout:\n${r.stdout}\nstderr:\n${r.stderr}`;
const sha1 = (f) => (existsSync(f) ? createHash('sha1').update(readFileSync(f)).digest('hex') : null);
const readJson = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };
const readCsv = (f) => { try { return parseCsv(readFileSync(f, 'utf8')); } catch { return null; } };

// the user's files: name -> sha1 (null when absent)
function userSnapshot(mapDir) {
  return Object.fromEntries(USER_FILES.map((rel) => [rel, sha1(join(mapDir, ...rel.split('/')))]));
}

describe('slow: BL19 AC18, the owner split on STRG MAP04 with a real player demo', () => {
  const p = realPaths();
  const spec = realSandboxSpec();
  const src = Object.fromEntries([...ALL, PLAYER_DEMO, ATTEMPT_DEMO].map((f) => [f, p.demo(f)]));
  const needed = [
    ...need({ exe: spec.traceExe, iwad: p.wad('DOOM2.WAD'), pwad: p.wad('STRG.wad'), demos: Object.values(src) }),
    { what: 'strg/strg04 fights.json', path: REPO_FIGHTS },
  ];
  const usesUserBuild = () => [spec.dsdaExe, spec.traceExe].some((e) => !!e && insideUserDsda(e));
  let refused = null; // set when an exe is the user's build: every test skips
  let sb, mapDir, up1, up2, fd1, fd2, copyOk = false;
  let userBefore = {}, userAfter = {}, snapBefore, snapAfter, indexAfter = null, runsUser = null, runsPlayer = null;
  let compareOut = null;

  const ready = (t) => {
    if (refused) { t.skip(refused); return false; }
    return skipUnless(t, needed);
  };

  before(() => {
    if (usesUserBuild()) { refused = `refusing to replay with the user build: ${spec.traceExe}`; return; }
    if (!skipUnless({ skip() {} }, needed)) return;
    const dirs = [...userDsdaDirs(), dirname(spec.traceExe)];
    snapBefore = snapshotUserDsda(dirs);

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
    mapDir = join(sb.paths.runs, ...MAP_REL);
    copy(REPO_FIGHTS, join(mapDir, 'fights.json'));

    // (a) the map-level update without the player's demo, then the user's fight data
    up1 = cli(sb, CATEGORY_CLI, ['update', 'strg/strg04', '--jobs', '2']);
    fd1 = cli(sb, QUERY_CLI, ['strg/strg04', 'stats', 'fights', '--build', '--cat', 'm']);
    userBefore = userSnapshot(mapDir);

    // (b) one real demo under another player's folder
    copy(src[PLAYER_DEMO], join(demoDir, 'others', 'someplayer', PLAYER_DEMO));
    copy(src[ATTEMPT_DEMO], join(demoDir, 'others', 'someplayer', ATTEMPT_DEMO));
    copyOk = true;

    // (c) the map-level update again, the player's fight data, and the user's views and runs
    up2 = cli(sb, CATEGORY_CLI, ['update', 'strg/strg04', '--jobs', '2']);
    fd2 = cli(sb, QUERY_CLI, ['strg/strg04', 'stats', 'fights', '--build', '--owner', 'someplayer', '--cat', 'm']);
    userAfter = userSnapshot(mapDir);
    indexAfter = readCsv(join(mapDir, 'index.csv'));
    runsUser = cli(sb, QUERY_CLI, ['strg/strg04', 'map', 'runs', '--cat', 'm', '--json']);
    runsPlayer = cli(sb, QUERY_CLI, ['strg/strg04', 'map', 'runs', '--owner', 'someplayer', '--cat', 'm', '--json']);
    compareOut = cli(sb, QUERY_CLI, ['strg/strg04', 'run', 'compare', 'pb', `someplayer/${PLAYER_STEM}`, '--cat', 'm']);
    snapAfter = snapshotUserDsda(dirs);
  });
  after(() => sb?.cleanup());

  test('the user\'s pb.json, progress.csv, attempts.csv, category.json and fight data are byte-identical after a player\'s demo is added', (t) => {
    if (!ready(t)) return;
    assert.equal(up1.code, 0, show(up1));
    assert.equal(up2.code, 0, show(up2));
    assert.equal(fd1.code, 0, show(fd1));
    assert.ok(copyOk, 'the player demo was not copied');
    for (const rel of USER_FILES) assert.ok(userBefore[rel] !== null, `${rel} missing after the first update`);
    const changed = USER_FILES.filter((rel) => userBefore[rel] !== userAfter[rel]);
    assert.deepEqual(changed, [], `user files changed after the player's demo was added: ${changed.join(', ')}`);

    const rj = readJson(join(mapDir, RUN_189, 'run.json'));
    assert.ok(rj, `${RUN_189}/run.json missing or unreadable`);
    assert.deepEqual(
      { time: rj.time, kills: rj.kills, items: rj.items, secrets: rj.secrets },
      { time: '6:10.17', kills: '224/224', items: '43/114', secrets: '3/3' },
    );
    assert.deepEqual(snapAfter, snapBefore, 'the user\'s dsda-doom folder changed during the replay');
  });

  test('query compare pb someplayer/<stem> --cat m prints both runs and a total', (t) => {
    if (!ready(t)) return;
    assert.equal(compareOut.code, 0, show(compareOut));
    const out = compareOut.stdout;
    assert.match(out, /strg04m-00189/, show(compareOut));
    assert.match(out, new RegExp(`someplayer/${PLAYER_STEM}`), show(compareOut));
    assert.match(out, /^total /m, show(compareOut));
  });

  test('the owner split holds on the real folder: the user\'s runs are bare, the player\'s are owner-qualified', (t) => {
    if (!ready(t)) return;
    assert.ok(indexAfter, 'strg/strg04/index.csv missing or unreadable');
    for (const r of indexAfter.filter((x) => ALL.includes(x.file))) {
      assert.equal(r.owner, '', `${r.file}: owner "${r.owner}"`);
    }
    const copied = indexAfter.find((r) => r.file === PLAYER_DEMO);
    assert.ok(copied, `no index row for ${PLAYER_DEMO}`);
    assert.equal(copied.owner, 'someplayer');
    assert.ok(copied.source.startsWith('strg/strg04/others/someplayer/'), `source: ${copied.source}`);

    assert.equal(runsUser.code, 0, show(runsUser));
    const userNames = JSON.parse(runsUser.stdout).rows.map((r) => r.name);
    assert.ok(userNames.includes('strg04m-00189'), `user run missing or qualified: ${userNames.join(', ')}`);
    assert.deepEqual(userNames.filter((n) => n.includes('/')), [], 'the user\'s runs carry an owner');

    assert.equal(runsPlayer.code, 0, show(runsPlayer));
    const playerNames = JSON.parse(runsPlayer.stdout).rows.map((r) => r.name);
    assert.ok(playerNames.includes(`someplayer/${PLAYER_STEM}`), `player run missing: ${playerNames.join(', ')}`);
    assert.deepEqual(playerNames.filter((n) => !n.startsWith('someplayer/')), [], 'runs name an owner other than someplayer');
  });
});
