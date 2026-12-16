// BL11 AC16, BL12 AC19-AC20: the CLI scripts/category.mjs (add | update <path>), run as a child process against a sandbox
// with the fake dsda-doom (test/helpers/fake-dsda.mjs) as DRA_TRACE_EXE. DRA_DSDA_EXE stays at the sandbox's missing
// exe, so the real dsda-doom is never launched. Indexing, replays, run folders, views, PB and progress are covered
// in-process by category-run.test.mjs; these tests cover argument parsing, the update demo list (the .lmp files directly in
// the folder given and each player folder's direct .lmp files under others/, relative to the demo dir), its path errors, traceBuild, the stdout report lines and the exit code.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync, mkdirSync, readFileSync, readdirSync, statSync, utimesSync, writeFileSync,
} from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { rmSync } from 'node:fs';

import { defaultCategory } from '../../scripts/lib/category.mjs';
import { parseCsv, formatTics } from '../../scripts/lib/demo.mjs';
import { routeId } from '../../scripts/lib/routecatalogue.mjs';
import { buildDemo } from '../helpers/build-demo.mjs';
import { holdOpen } from '../helpers/hold-open.mjs';
import { withSandbox } from '../helpers/sandbox.mjs';

const CLI = fileURLToPath(new URL('../../scripts/category.mjs', import.meta.url));
const FAKE = fileURLToPath(new URL('../helpers/fake-dsda.mjs', import.meta.url));
const REPO = fileURLToPath(new URL('../..', import.meta.url));

// Every demo's mtime: well over 60 s before the real clock, so still-recording never triggers.
const T_OLD = Date.parse('2026-11-20T12:00:00.000Z');
const CMD = '-iwad "DOOM2.WAD" -file "STRG.wad" ';
// MAP04 of DOOM2 + STRG.wad. Distinct tics → distinct bytes (distinct SHA1) per demo.
const demoBuf = ({ tics = 400 } = {}) =>
  buildDemo({ version: 109, skill: 3, episode: 1, map: 4, tics, marker: true, footer: { cmdline: CMD } });
const REGISTRY_JSON = JSON.stringify({ wads: { strg: { files: ['strg.wad'] } } });

const DIR = 'strg/strg04';
const F189 = 'strg04m-00189.lmp';
const A100 = 'strg04m-00100.lmp';
const S002 = 'strg04m-00002.lmp';
const F200 = 'strg04m-00200.lmp';

const setMtime = (p, ms) => utimesSync(p, ms / 1000, ms / 1000);

function setup(t, demos = {}) {
  const sb = withSandbox(t, {
    traceExe: FAKE, wads: { 'DOOM2.WAD': '', 'STRG.wad': '' }, data: { 'wads.json': REGISTRY_JSON },
  });
  const demo = rel => join(sb.paths.demos, ...rel.split('/'));
  for (const [rel, buf] of Object.entries(demos)) {
    const p = demo(rel);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, buf);
    setMtime(p, T_OLD);
  }
  return { sb, demo, mapDir: join(sb.paths.runs, 'strg', 'strg04') };
}

// Top level exits 98, so an unplanned replay fails loudly; every byDemo entry sets exitCode 0 (or its own code).
function fake(sb, byDemo = {}) {
  const dir = join(sb.root, 'fake-dsda');
  const argsDir = join(dir, 'args');
  const scenarioPath = join(dir, 'scenario.json');
  mkdirSync(dir, { recursive: true });
  writeFileSync(scenarioPath, JSON.stringify({
    argsDir, exitCode: 98, stderr: 'fake-dsda: no scenario for this demo\n', byDemo,
  }));
  return {
    scenarioPath,
    launches: () => existsSync(argsDir)
      ? readdirSync(argsDir).map(f => JSON.parse(readFileSync(join(argsDir, f), 'utf8')).demo).sort()
      : [],
  };
}

// ---- fake dsda-doom outputs ----
const TRACE_HEADER = 'tic,type,x,y,z,angle,speed,sector,health,armor,weapon,kills,items,secrets,fwd,side,turn,buttons,detail';
const traceLine = ({ tic, type = 'tic', sector = 0, health = 100, kills = 0, items = 0, secrets = 0, detail = '' }) =>
  `${tic},${type},0.00,0.00,0.00,90.00,0.000,${sector},${health},0,1,${kills},${items},${secrets},0,0,0,0,${detail}`;
const trace = lines => [TRACE_HEADER, ...lines].join('\n') + '\n';
const START_LINES = [0, 1, 2].map(tic => traceLine({ tic }));
const FINISH_TRACE = trace([...START_LINES, traceLine({ tic: 2, type: 'exit', detail: 'map=MAP04' })]);

const ANALYSIS_189 = readFileSync(new URL('../fixtures/analysis-189.txt', import.meta.url), 'latin1');
// analysis.txt with some flags replaced: analysisText({ nomonsters: 1, category: 'NoMo 100S' })
const analysisText = (over = {}) => ANALYSIS_189.split(/\r?\n/).filter(Boolean)
  .map(l => { const k = l.split(' ')[0]; return Object.hasOwn(over, k) ? `${k} ${over[k]}` : l; }).join('\n') + '\n';
const NOMO = { nomonsters: 1, '100s': 0, missed_secrets: 3, category: 'NoMo' };   // -> o

const FINISH = ({ time = '6:10.17', kills = '224/224', items = '43/114', secrets = '3/3', analysis = {}, delayMs } = {}) =>
  ({
    exitCode: 0, // overrides the top-level 'unplanned demo' exit 98
    files: {
      'levelstat.txt': `MAP04 - ${time} (${time.slice(0, -3)})  K: ${kills}  I: ${items}  S: ${secrets} \n`,
      'analysis.txt': analysisText(analysis),
      'trace.csv': FINISH_TRACE,
    },
    ...(delayMs ? { delayMs } : {}),
  });
const ATTEMPT = () => ({
  exitCode: 0,
  files: { 'trace.csv': trace([...START_LINES, traceLine({ tic: 399, sector: 12, health: 0, kills: 5, items: 2, secrets: 1 })]) },
});
const SHORT = () => ({ exitCode: 0, files: { 'trace.csv': trace(START_LINES) } });
const FAIL = { exitCode: 3, stderr: 'boom: bad wad\n' };

// ---- small helpers ----
function cli(sb, args, { env = {}, scenarioPath, cwd = sb.root } = {}) {
  const childEnv = {
    ...process.env, ...sb.env, DRA_FAKE_DSDA_SCENARIO: scenarioPath, DRA_TRACE_BUILD: 'run-trace abc1234', ...env,
  };
  for (const [k, v] of Object.entries(childEnv)) if (v === undefined) delete childEnv[k];
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd, env: childEnv, encoding: 'utf8', timeout: 30000 });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}
const allLines = s => s.split(/\r?\n/).filter(l => l !== '');
// demo lines only: drops the map-level lines the routes build adds (BL23 AC6)
const outLines = s => allLines(s).filter(l => !/^(routes |wrote |fight data:)/.test(l));
const shortPath = p => p.split(/[\\/]data[\\/]/).pop().split(/[\\/]/).join('/');
// a missing file is an AssertionError naming it, not ENOENT
const readCsv = p => { assert.ok(existsSync(p), `missing ${shortPath(p)}`); return parseCsv(readFileSync(p, 'utf8')); };
const readJson = p => { assert.ok(existsSync(p), `missing ${shortPath(p)}`); return JSON.parse(readFileSync(p, 'utf8')); };
const files = p => readCsv(p).map(r => r.file);
const sources = p => readCsv(p).map(r => r.source);

function walk(dir, base = dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, base, out);
    else out.push(relative(base, p).split(/[\\/]/).join('/'));
  }
  return out.sort();
}
const nothingWritten = sb => assert.deepEqual(walk(sb.paths.data), ['wads.json']);

const NEW_PB_189 = 'strg04m-00189.lmp  finished 6:10.17  NEW PB: strg04m, strg04';

// BL22 AC11 / BL23 AC6: a preload logs the argv of every query.mjs child to <sb.root>/query-spawns.jsonl
function spawnLog(sb) {
  const logFile = join(sb.root, 'query-spawns.jsonl');
  const preload = join(sb.root, 'log-query-spawns.mjs');
  writeFileSync(preload, `import { appendFileSync } from 'node:fs';` + String.fromCharCode(10) +
    `if (/query[.]mjs$/.test(process.argv[1] ?? '')) appendFileSync(${JSON.stringify(logFile)}, JSON.stringify(process.argv.slice(2)) + String.fromCharCode(10));`);
  return {
    env: { NODE_OPTIONS: `--import ${pathToFileURL(preload).href}` },
    spawns: () => existsSync(logFile) ? readFileSync(logFile, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) : [],
    clear: () => rmSync(logFile, { force: true }),
  };
}

describe('scripts/category.mjs add (BL11 AC16)', () => {
  test('add prints one report line per demo in input order, then the routes line, and exits 0', (t) => {
    const { sb, demo, mapDir } = setup(t, {
      [`${DIR}/${F189}`]: demoBuf({ tics: 400 }),
      [`${DIR}/${A100}`]: demoBuf({ tics: 401 }),
      [`${DIR}/${S002}`]: demoBuf({ tics: 100 }),
    });
    const f = fake(sb, { [F189]: FINISH({ delayMs: 300 }), [A100]: ATTEMPT(), [S002]: SHORT() });
    const r = cli(sb, ['add', demo(`${DIR}/${F189}`), demo(`${DIR}/${A100}`), demo(`${DIR}/${S002}`), '--jobs', '3'],
      { scenarioPath: f.scenarioPath });
    assert.deepEqual(allLines(r.stdout).slice(0, 4), [
      NEW_PB_189,
      'strg04m-00100.lmp  attempt  ended 0:11.43  sector 12  hp 0  death',
      'strg04m-00002.lmp  short ' + formatTics(100),
      'routes UV Max [m]: 1 added, 0 removed, 0 kept, 0 changed',
    ], r.stderr);
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual(f.launches(), [S002, A100, F189].sort());
    assert.deepEqual(files(join(mapDir, 'index.csv')), [S002, A100, F189]);
  });

  // user, 2026-12-06: fight data is generated when demos are processed, for each map with a fights.json (per category
  // its routes are declared for)
  test('add rebuilds the fight data of a map with a fights.json', (t) => {
    const { sb, demo, mapDir } = setup(t, { [`${DIR}/${F189}`]: demoBuf({ tics: 400 }), [`${DIR}/${A100}`]: demoBuf({ tics: 401 }) });
    mkdirSync(mapDir, { recursive: true });
    writeFileSync(join(mapDir, 'fights.json'), JSON.stringify({ fights: [{ id: 'all', name: 'all', from: 'start', to: 'exit' }],
      routes: [{ id: 'r', cat: 'm', units: ['exit'], fights: ['all'] }] }));
    const f = fake(sb, { [F189]: FINISH(), [A100]: ATTEMPT() });
    const r = cli(sb, ['add', demo(`${DIR}/${F189}`), demo(`${DIR}/${A100}`)], { scenarioPath: f.scenarioPath });
    assert.equal(r.code, 0, r.stderr);
    const data = JSON.parse(readFileSync(join(mapDir, 'strg04m', 'analysis', 'fight-data.json'), 'utf8'));
    assert.deepEqual([data.category, data.summary.runs, data.summary.attempts], ['m', 1, 1]);
    assert.match(r.stdout, /fight data: wrote .*fight-data\.json/);
  });

  // BL22 AC11: category.mjs builds the fight data through `stats fights --build` (the flat form is gone); a preload logs the
  // arguments of every query.mjs child
  test('add spawns query.mjs with stats fights --build, once per owner and category', (t) => {
    const { sb, demo, mapDir } = setup(t, { [`${DIR}/${F189}`]: demoBuf({ tics: 400 }), [`${DIR}/${A100}`]: demoBuf({ tics: 401 }) });
    mkdirSync(mapDir, { recursive: true });
    const log = spawnLog(sb);
    const env = log.env;
    writeFileSync(join(mapDir, 'fights.json'), JSON.stringify({ fights: [{ id: 'all', name: 'all', from: 'start', to: 'exit' }],
      routes: [{ id: 'r', cat: 'm', units: ['exit'], fights: ['all'] }] }));
    const f = fake(sb, { [F189]: FINISH(), [A100]: ATTEMPT() });
    const r = cli(sb, ['add', demo(`${DIR}/${F189}`), demo(`${DIR}/${A100}`)], { scenarioPath: f.scenarioPath, env });
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual(log.spawns(), [['strg/strg04', 'routes', 'build'], ['strg/strg04', 'stats', 'fights', '--build', '--cat', 'm']]);
    assert.match(r.stdout, /fight data: wrote .*fight-data\.json/);
  });

  test('a failing fight data build is a warning with the reason, and add still exits 0', (t) => {
    const { sb, demo, mapDir } = setup(t, { [`${DIR}/${F189}`]: demoBuf({ tics: 400 }) });
    mkdirSync(mapDir, { recursive: true });
    writeFileSync(join(mapDir, 'fights.json'), JSON.stringify({ fights: [{ id: 'all', name: 'all', from: 'start', to: 'exit' }],
      routes: [{ id: 'r', cat: 'm', units: ['exit'], fights: ['missing-fight'] }] }));
    const f = fake(sb, { [F189]: FINISH() });
    const r = cli(sb, ['add', demo(`${DIR}/${F189}`)], { scenarioPath: f.scenarioPath });
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stderr, /warning: fight data for strg\/strg04 \(m\) not built: /);
    assert.ok(!existsSync(join(mapDir, 'strg04m', 'analysis', 'fight-data.json')));
  });

  // BL19 AC10: a player's folder gets its own fight data (the player's runs only); the user's file is not rebuilt differently
  test("update of a player's folder builds the player's fight data beside the user's and leaves the user's bytes unchanged", (t) => {
    const { sb, demo, mapDir } = setup(t, {
      [`${DIR}/${F189}`]: demoBuf({ tics: 400 }), [`${DIR}/${A100}`]: demoBuf({ tics: 401 }),
      [`${DIR}/others/player4/${F200}`]: demoBuf({ tics: 402 }), [`${DIR}/others/player4/${A100}`]: demoBuf({ tics: 403 }),
    });
    mkdirSync(mapDir, { recursive: true });
    writeFileSync(join(mapDir, 'fights.json'), JSON.stringify({ fights: [{ id: 'all', name: 'all', from: 'start', to: 'exit' }],
      routes: [{ id: 'r', cat: 'm', units: ['exit'], fights: ['all'] }] }));
    const f = fake(sb, { [F189]: FINISH(), [A100]: ATTEMPT(), [F200]: FINISH({ time: '5:00.00' }) });
    const r0 = cli(sb, ['add', demo(`${DIR}/${F189}`), demo(`${DIR}/${A100}`)], { scenarioPath: f.scenarioPath });
    assert.equal(r0.code, 0, r0.stderr);
    const userFd = join(mapDir, 'strg04m', 'analysis', 'fight-data.json');
    const userBytes = readFileSync(userFd);
    const r = cli(sb, ['update', `${DIR}/others/player4`], { scenarioPath: f.scenarioPath });
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual(readFileSync(userFd), userBytes, "the user's fight data unchanged");
    const pfd = join(mapDir, 'player4m', 'analysis', 'fight-data.json');
    assert.ok(existsSync(pfd), 'player4m/analysis/fight-data.json');
    const data = JSON.parse(readFileSync(pfd, 'utf8'));
    assert.deepEqual([data.summary.runs, data.summary.attempts], [1, 1]);
    assert.ok(!readFileSync(pfd, 'utf8').includes('strg04m-00189'), 'the player\'s file names no user view');
  });

  test("update of a map with only a player's demos builds the player's fight data and exits 0", (t) => {
    const { sb, mapDir } = setup(t, { [`${DIR}/others/player4/${F200}`]: demoBuf({ tics: 402 }) });
    mkdirSync(mapDir, { recursive: true });
    writeFileSync(join(mapDir, 'fights.json'), JSON.stringify({ fights: [{ id: 'all', name: 'all', from: 'start', to: 'exit' }],
      routes: [{ id: 'r', cat: 'm', units: ['exit'], fights: ['all'] }] }));
    const f = fake(sb, { [F200]: FINISH({ time: '5:00.00' }) });
    const r = cli(sb, ['update', `${DIR}/others/player4`], { scenarioPath: f.scenarioPath });
    assert.equal(r.code, 0, r.stderr);
    assert.ok(existsSync(join(mapDir, 'player4m', 'analysis', 'fight-data.json')), 'player4m/analysis/fight-data.json');
    assert.ok(!existsSync(join(mapDir, 'strg04m', 'analysis', 'fight-data.json')), 'no user fight data');
  });

  test('add exits 1 when a replay fails, after recording the demos that worked', (t) => {
    const { sb, demo, mapDir } = setup(t, {
      [`${DIR}/${F189}`]: demoBuf({ tics: 400 }),
      [`${DIR}/${F200}`]: demoBuf({ tics: 401 }),
    });
    const f = fake(sb, { [F189]: FINISH(), [F200]: FAIL });
    const r = cli(sb, ['add', demo(`${DIR}/${F189}`), demo(`${DIR}/${F200}`)], { scenarioPath: f.scenarioPath });
    // lines before the exit code, so a failure names the missing report line
    const lines = outLines(r.stdout);
    assert.equal(lines[0], NEW_PB_189, r.stderr);
    assert.ok(lines[1]?.startsWith('strg04m-00200.lmp  replay failed: '), `line 1: ${lines[1]}\n${r.stderr}`);
    assert.equal(r.code, 1, r.stderr);
    assert.deepEqual(files(join(mapDir, 'index.csv')), [F189]);
  });

  test('add exits 1 for a missing demo file and still records the others', (t) => {
    const { sb, demo, mapDir } = setup(t, { [`${DIR}/${F189}`]: demoBuf({ tics: 400 }) });
    const f = fake(sb, { [F189]: FINISH() });
    const r = cli(sb, ['add', demo(`${DIR}/strg04m-00999.lmp`), demo(`${DIR}/${F189}`)], { scenarioPath: f.scenarioPath });
    const lines = outLines(r.stdout);
    assert.ok(lines[0]?.startsWith('strg04m-00999.lmp  error: '), `line 0: ${lines[0]}\n${r.stderr}`);
    assert.equal(lines[1], NEW_PB_189, r.stderr);
    assert.equal(r.code, 1, r.stderr);
    assert.deepEqual(files(join(mapDir, 'index.csv')), [F189]);
  });

  test('add exits 0 when every demo is already indexed', (t) => {
    const { sb, demo } = setup(t, { [`${DIR}/${F189}`]: demoBuf({ tics: 400 }) });
    const f = fake(sb, { [F189]: FINISH() });
    const first = cli(sb, ['add', demo(`${DIR}/${F189}`)], { scenarioPath: f.scenarioPath });
    assert.equal(first.code, 0, first.stderr);
    const r = cli(sb, ['add', demo(`${DIR}/${F189}`)], { scenarioPath: f.scenarioPath });
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual(outLines(r.stdout), ['strg04m-00189.lmp  already indexed']);
    assert.equal(f.launches().length, 1);
  });

  test('add resolves relative paths against the working directory', (t) => {
    const { sb, mapDir } = setup(t, { [`${DIR}/${F189}`]: demoBuf({ tics: 400 }) });
    const f = fake(sb, { [F189]: FINISH() });
    const r = cli(sb, ['add', `demos/${DIR}/${F189}`], { scenarioPath: f.scenarioPath, cwd: sb.root });
    assert.deepEqual(outLines(r.stdout), [NEW_PB_189], r.stderr);
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual(sources(join(mapDir, 'index.csv')), [`${DIR}/${F189}`]);
  });

  test('add writes DRA_TRACE_BUILD into run.json as traceBuild', (t) => {
    const { sb, demo, mapDir } = setup(t, { [`${DIR}/${F189}`]: demoBuf({ tics: 400 }) });
    const f = fake(sb, { [F189]: FINISH() });
    const r = cli(sb, ['add', demo(`${DIR}/${F189}`)],
      { scenarioPath: f.scenarioPath, env: { DRA_TRACE_BUILD: 'run-trace test999' } });
    assert.deepEqual(outLines(r.stdout), [NEW_PB_189], r.stderr);
    assert.equal(r.code, 0, r.stderr);
    const rj = join(mapDir, 'runs', '0610.17_strg04m-00189', 'run.json');
    assert.ok(existsSync(rj), 'run.json at data/runs/strg/strg04/runs/0610.17_strg04m-00189/');
    assert.equal(readJson(rj).traceBuild, 'run-trace test999');
  });

  test("add without DRA_TRACE_BUILD records run-trace and the dsda-doom submodule's short HEAD", (t) => {
    const g = spawnSync('git', ['-C', join(REPO, 'dsda-doom'), 'rev-parse', '--short=7', 'HEAD'], { encoding: 'utf8' });
    if (g.status !== 0 || !g.stdout.trim()) {
      t.skip('dsda-doom submodule not checked out');
      return;
    }
    const expected = 'run-trace ' + g.stdout.trim();
    const { sb, demo, mapDir } = setup(t, { [`${DIR}/${F189}`]: demoBuf({ tics: 400 }) });
    const f = fake(sb, { [F189]: FINISH() });
    const r = cli(sb, ['add', demo(`${DIR}/${F189}`)],
      { scenarioPath: f.scenarioPath, env: { DRA_TRACE_BUILD: undefined }, cwd: sb.root });
    assert.equal(r.code, 0, r.stderr);
    const tb = readJson(join(mapDir, 'runs', '0610.17_strg04m-00189', 'run.json')).traceBuild;
    assert.equal(tb, expected);
    assert.match(tb, /^run-trace [0-9a-f]{7}$/);
  });

  test('add warns and records run-trace unknown when the submodule commit cannot be read', (t) => {
    const { sb, demo, mapDir } = setup(t, { [`${DIR}/${F189}`]: demoBuf({ tics: 400 }) });
    const f = fake(sb, { [F189]: FINISH() });
    const r = cli(sb, ['add', demo(`${DIR}/${F189}`)],
      { scenarioPath: f.scenarioPath, env: { DRA_TRACE_BUILD: undefined, GIT_DIR: join(sb.root, 'no-such-git-dir') }, cwd: sb.root });
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stderr, /warning: could not read the dsda-doom submodule commit; traceBuild = run-trace unknown/);
    assert.equal(readJson(join(mapDir, 'runs', '0610.17_strg04m-00189', 'run.json')).traceBuild, 'run-trace unknown');
  });

  test('regression: add stops with one line and writes nothing when index.csv is open in another program (BR5)', async (t) => {
    if (process.platform !== 'win32') { t.skip('Windows file sharing only'); return; }
    const { sb, demo, mapDir } = setup(t, { [`${DIR}/${F189}`]: demoBuf({ tics: 400 }) });
    const f = fake(sb, { [F189]: FINISH() });
    mkdirSync(mapDir, { recursive: true });
    const idx = join(mapDir, 'index.csv');
    writeFileSync(idx, '');
    const held = await holdOpen(idx, 8000);
    if (!held) { t.skip('pwsh not available'); return; }
    if (held.error) { t.skip(held.error); return; }
    const r = cli(sb, ['add', demo(`${DIR}/${F189}`)], { scenarioPath: f.scenarioPath });
    await held.released;
    assert.equal(r.code, 1);
    assert.equal(r.stderr.trim(), 'error: close index.csv and run again');
    assert.equal(existsSync(join(mapDir, 'runs')), false, 'a run folder was written');
  });

  test('add with no demo files prints usage and exits 1', (t) => {
    const { sb } = setup(t);
    const f = fake(sb);
    for (const args of [['add'], ['add', '--jobs', '2']]) {
      const r = cli(sb, args, { scenarioPath: f.scenarioPath });
      assert.equal(r.code, 1, `${args.join(' ')}: ${r.stderr}`);
      assert.match(r.stderr, /usage/i, args.join(' '));
      assert.ok(r.stderr.includes('add') && r.stderr.includes('update'), r.stderr);
      assert.equal(r.stdout, '');
    }
    assert.deepEqual(f.launches(), []);
    nothingWritten(sb);
  });

  test('an unknown or missing subcommand prints usage naming update <path> and exits 1', (t) => {
    const { sb, demo } = setup(t, { [`${DIR}/${F189}`]: demoBuf({ tics: 400 }) });
    const f = fake(sb, { [F189]: FINISH() });
    for (const args of [[], ['remove', demo(`${DIR}/${F189}`)], ['update'], ['update', 'strg/strg04', 'strg/strg05']]) {
      const r = cli(sb, args, { scenarioPath: f.scenarioPath });
      assert.equal(r.code, 1, `[${args.join(' ')}]: ${r.stderr}`);
      assert.match(r.stderr, /usage/i, `[${args.join(' ')}]`);
      assert.ok(r.stderr.includes('update <path>'), `[${args.join(' ')}]: ${r.stderr}`);
      assert.equal(r.stdout, '');
    }
    assert.deepEqual(f.launches(), []);
    nothingWritten(sb);
  });

  test('add rejects a --jobs value that is not a positive integer', (t) => {
    const { sb, demo } = setup(t, { [`${DIR}/${F189}`]: demoBuf({ tics: 400 }) });
    const f = fake(sb, { [F189]: FINISH() });
    for (const jobs of ['0', 'abc']) {
      const r = cli(sb, ['add', demo(`${DIR}/${F189}`), '--jobs', jobs], { scenarioPath: f.scenarioPath });
      assert.equal(r.code, 1, `--jobs ${jobs}: ${r.stderr}`);
      assert.ok(r.stderr.includes('--jobs'), `--jobs ${jobs}: ${r.stderr}`);
      assert.equal(r.stdout, '');
    }
    assert.deepEqual(f.launches(), []);
    nothingWritten(sb);
  });
});

describe('scripts/category.mjs warnings (BL12 AC15)', () => {
  test('add prints a category.json warning on stderr and exits 0', (t) => {
    const { sb, demo, mapDir } = setup(t, { [`${DIR}/${F189}`]: demoBuf() });
    const text = JSON.stringify({
      ...defaultCategory({ wad: 'strg', mapFolder: 'strg04', map: 'MAP04', code: 'm' }), attemptMinTics: '350',
    }, null, 2) + '\n';
    const catJson = join(mapDir, 'strg04m', 'category.json');
    mkdirSync(dirname(catJson), { recursive: true });
    writeFileSync(catJson, text);
    const f = fake(sb, { [F189]: FINISH() });
    const r = cli(sb, ['add', demo(`${DIR}/${F189}`)], { scenarioPath: f.scenarioPath });
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual(outLines(r.stdout), [NEW_PB_189], r.stderr);
    assert.ok(outLines(r.stderr).includes(
      'warning: strg/strg04/strg04m/category.json: attemptMinTics must be null or a whole number >= 0 (got "350")'),
    r.stderr);
    assert.equal(readFileSync(catJson, 'utf8'), text);
  });
});

describe('scripts/category.mjs update <path> (BL12 AC19)', () => {
  // the folder's direct .lmp files are processed; other files, subfolders and Success folders are not (an unplanned
  // replay exits 98 and would fail the run)
  const FOLDER_DEMOS = {
    [`${DIR}/${F189}`]: demoBuf({ tics: 400 }),
    [`${DIR}/STRG04O-00003.LMP`]: demoBuf({ tics: 402 }),
    [`${DIR}/notes.txt`]: 'notes\n',
    [`${DIR}/strg04m-00010.lmp.bak`]: demoBuf({ tics: 403 }),
    [`${DIR}/Success/strg04o/strg04o-00009.lmp`]: demoBuf({ tics: 405 }),
    [`${DIR}/other/strg04m-00011.lmp`]: demoBuf({ tics: 406 }),
  };
  const FOLDER_SCENARIO = {
    [F189]: FINISH({ delayMs: 300 }),
    'STRG04O-00003.LMP': FINISH({ time: '7:00.00', kills: '0/0', secrets: '0/3', analysis: NOMO }),
  };
  const FOLDER_STDOUT = [NEW_PB_189, 'STRG04O-00003.LMP  finished 7:00.00  NEW PB: strg04o'].sort();

  function checkFolderRun(t, arg) {
    const { sb, mapDir } = setup(t, FOLDER_DEMOS);
    const f = fake(sb, FOLDER_SCENARIO);
    // cwd is the sandbox root: 'strg/strg04' only exists relative to the demo dir
    const r = cli(sb, ['update', arg, '--jobs', '2'], { scenarioPath: f.scenarioPath, cwd: sb.root });
    assert.equal(r.code, 0, `${arg}: ${r.stderr}`);
    assert.deepEqual(outLines(r.stdout).sort(), FOLDER_STDOUT, `${arg}: ${r.stderr}`);
    assert.deepEqual(f.launches(), ['STRG04O-00003.LMP', F189].sort(), arg);
    assert.deepEqual(sources(join(mapDir, 'index.csv')).sort(),
      [`${DIR}/${F189}`, `${DIR}/STRG04O-00003.LMP`].sort(), arg);
    assert.deepEqual(readdirSync(join(sb.paths.runs, 'strg')), ['strg04'], arg);
    assert.deepEqual(readdirSync(mapDir).sort(), ['attempts.csv', 'fights.json', 'index.csv', 'runs', 'strg04', 'strg04m', 'strg04o'], arg);
  }

  test('update strg/strg04 processes exactly the .lmp files directly in the folder', (t) => {
    checkFolderRun(t, 'strg/strg04');
  });

  test('update accepts backslashes and a trailing slash', (t) => {
    for (const arg of ['strg\\strg04', 'strg/strg04/', 'strg\\strg04\\']) checkFolderRun(t, arg);
  });

  test('update refreshes an indexed map without replaying (intent.csv)', (t) => {
    const { sb, mapDir } = setup(t, { [`${DIR}/mydemo.lmp`]: demoBuf({ tics: 401 }) });
    const f = fake(sb, { 'mydemo.lmp': ATTEMPT() });
    const first = cli(sb, ['update', 'strg/strg04'], { scenarioPath: f.scenarioPath });
    assert.equal(first.code, 0, first.stderr);
    assert.equal(readCsv(join(mapDir, 'index.csv'))[0]?.intended, '?');
    writeFileSync(join(mapDir, 'intent.csv'), 'file,code\nmydemo.lmp,m\n');
    const r = cli(sb, ['update', 'strg/strg04'], { scenarioPath: f.scenarioPath });
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual(outLines(r.stdout), ['mydemo.lmp  already indexed'], r.stderr);
    assert.deepEqual(readCsv(join(mapDir, 'index.csv')).map(x => x.intended), ['m']);
    assert.deepEqual(readCsv(join(mapDir, 'attempts.csv')).map(x => x.intended), ['m']);
    assert.ok(existsSync(join(mapDir, 'strg04m', 'category.json')), 'strg04m view created by the refresh');
    assert.deepEqual(f.launches(), ['mydemo.lmp']);
  });

  test('update of a folder without .lmp files prints nothing, exits 0 and writes nothing', (t) => {
    const { sb } = setup(t, {
      [`${DIR}/notes.txt`]: 'notes\n', [`${DIR}/Success/strg04m/strg04m-00001.lmp`]: demoBuf({ tics: 401 }),
    });
    const f = fake(sb);
    const r = cli(sb, ['update', 'strg/strg04'], { scenarioPath: f.scenarioPath });
    assert.equal(r.code, 0, r.stderr);
    assert.equal(r.stdout, '');
    nothingWritten(sb);
    assert.deepEqual(f.launches(), []);
  });

  test("update ignores a view's category.json for the demo list and leaves it as written", (t) => {
    const { sb, mapDir } = setup(t, { [`${DIR}/${F189}`]: demoBuf({ tics: 400 }) });
    const hand = {
      ...defaultCategory({ wad: 'strg', mapFolder: 'strg04', map: 'MAP04', code: 'm' }),
      source: 'custom/missing', pattern: 'strg04m-001*.lmp', note: 'hand-edited',
    };
    const text = JSON.stringify(hand, null, 4) + '\n';
    const catJson = join(mapDir, 'strg04m', 'category.json');
    mkdirSync(dirname(catJson), { recursive: true });
    writeFileSync(catJson, text);
    setMtime(catJson, T_OLD);
    const mtimeBefore = statSync(catJson).mtimeMs;
    const f = fake(sb, { [F189]: FINISH() });
    const r = cli(sb, ['update', 'strg/strg04'], { scenarioPath: f.scenarioPath });
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual(outLines(r.stdout), [NEW_PB_189]);
    assert.equal(readFileSync(catJson, 'utf8'), text);
    assert.equal(statSync(catJson).mtimeMs, mtimeBefore);
    assert.deepEqual(sources(join(mapDir, 'index.csv')), [`${DIR}/${F189}`]);
  });
});

describe('scripts/category.mjs update path errors (BL12 AC20)', () => {
  // each case: exit 1, empty stdout, stderr names the argument as given, no replay, nothing written
  function refused(sb, f, arg) {
    const r = cli(sb, ['update', arg], { scenarioPath: f.scenarioPath });
    assert.equal(r.code, 1, `${arg}: exit code (stdout: ${r.stdout}, stderr: ${r.stderr})`);
    assert.equal(r.stdout, '', arg);
    assert.ok(r.stderr.includes(arg), `stderr names '${arg}': ${r.stderr}`);
    assert.deepEqual(f.launches(), [], arg);
    nothingWritten(sb);
    return r;
  }

  test('update strg04 (a bare name) exits 1: no demo folder strg04 under <demo dir>', (t) => {
    const { sb } = setup(t, { [`${DIR}/${F189}`]: demoBuf({ tics: 400 }) });
    const f = fake(sb, { [F189]: FINISH() });
    const r = refused(sb, f, 'strg04');
    assert.ok(r.stderr.includes(
      `no demo folder strg04 under ${sb.env.DRA_DEMO_DIR} (update takes a path such as strg/strg04)`), r.stderr);
  });

  test('update of a missing folder path exits 1 naming it', (t) => {
    const { sb } = setup(t, { [`${DIR}/${F189}`]: demoBuf({ tics: 400 }) });
    const f = fake(sb, { [F189]: FINISH() });
    refused(sb, f, 'strg/strg05');
  });

  test('update ../x exits 1 and never reads outside the demo dir', (t) => {
    const { sb } = setup(t);
    // a real folder with a demo next to the demo dir
    const outside = join(sb.root, 'x', F189);
    mkdirSync(dirname(outside), { recursive: true });
    writeFileSync(outside, demoBuf({ tics: 400 }));
    setMtime(outside, T_OLD);
    const f = fake(sb, { [F189]: FINISH() });
    for (const arg of ['../x', '..\\x', 'strg/../../x']) refused(sb, f, arg);
  });

  test('update of an absolute path exits 1, even for a folder in the demo dir', (t) => {
    const { sb } = setup(t, { [`${DIR}/${F189}`]: demoBuf({ tics: 400 }) });
    const f = fake(sb, { [F189]: FINISH() });
    refused(sb, f, join(sb.paths.demos, 'strg', 'strg04'));
  });

  test('update of a path to a file exits 1', (t) => {
    const { sb } = setup(t, { [`${DIR}/${F189}`]: demoBuf({ tics: 400 }) });
    const f = fake(sb, { [F189]: FINISH() });
    refused(sb, f, `${DIR}/${F189}`);
  });

  // Replaces the B-15 missing-source regression (R4 item 4): the demo list comes from the folder given, not from a
  // category.json source, and a missing demo folder must still fail.
  test('regression: update with a missing demo folder exited 0 as if the map had no demos', (t) => {
    const { sb } = setup(t, { [`${DIR}/${F189}`]: demoBuf({ tics: 400 }) });
    const text = JSON.stringify(defaultCategory({ wad: 'strg', mapFolder: 'strg05', map: 'MAP05', code: 'm' }), null, 2)
      + '\n';
    const catJson = join(sb.paths.runs, 'strg', 'strg05', 'strg05m', 'category.json');
    mkdirSync(dirname(catJson), { recursive: true });
    writeFileSync(catJson, text);
    setMtime(catJson, T_OLD);
    const mtimeBefore = statSync(catJson).mtimeMs;
    const f = fake(sb, { [F189]: FINISH() });
    const r = cli(sb, ['update', 'strg/strg05'], { scenarioPath: f.scenarioPath });
    assert.equal(r.code, 1, `exit code (stdout: ${r.stdout}, stderr: ${r.stderr})`);
    assert.match(r.stderr, /strg[\\/]strg05/);
    assert.doesNotMatch(r.stderr, /category\.json/);
    assert.equal(r.stdout, '');
    assert.deepEqual(f.launches(), []);
    assert.deepEqual(walk(sb.paths.data), ['runs/strg/strg05/strg05m/category.json', 'wads.json']);
    assert.equal(readFileSync(catJson, 'utf8'), text);
    assert.equal(statSync(catJson).mtimeMs, mtimeBefore);
  });
});

describe('scripts/category.mjs --retrace (BL1 AC5)', () => {
  test('add --retrace replays a demo that is already indexed', (t) => {
    const { sb, demo, mapDir } = setup(t, { [`${DIR}/${F189}`]: demoBuf({ tics: 400 }) });
    const f = fake(sb, { [F189]: FINISH() });
    assert.equal(cli(sb, ['add', demo(`${DIR}/${F189}`)], { scenarioPath: f.scenarioPath }).code, 0);
    const r = cli(sb, ['add', demo(`${DIR}/${F189}`), '--retrace'], { scenarioPath: f.scenarioPath });
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual(outLines(r.stdout), ['strg04m-00189.lmp  finished 6:10.17'], r.stderr);
    assert.equal(f.launches().length, 2);
    assert.deepEqual(files(join(mapDir, 'index.csv')), [F189]);
  });

  test('update <path> --retrace replays every demo in the folder', (t) => {
    const { sb } = setup(t, { [`${DIR}/${F189}`]: demoBuf({ tics: 400 }), [`${DIR}/${A100}`]: demoBuf({ tics: 401 }) });
    const f = fake(sb, { [F189]: FINISH(), [A100]: ATTEMPT() });
    assert.equal(cli(sb, ['update', DIR], { scenarioPath: f.scenarioPath }).code, 0);
    assert.equal(f.launches().length, 2);
    const again = cli(sb, ['update', DIR], { scenarioPath: f.scenarioPath });
    assert.ok(outLines(again.stdout).every(l => l.endsWith('already indexed')), again.stdout);
    assert.equal(f.launches().length, 2);
    const r = cli(sb, ['update', '--retrace', DIR], { scenarioPath: f.scenarioPath });
    assert.equal(r.code, 0, r.stderr);
    assert.equal(f.launches().length, 4);
    assert.ok(!outLines(r.stdout).some(l => l.endsWith('already indexed')), r.stdout);
  });

  test('--retrace takes no value and is listed in the usage', (t) => {
    const { sb } = setup(t);
    const r = cli(sb, ['update', DIR, '--retrace=yes'], { scenarioPath: fake(sb).scenarioPath });
    assert.equal(r.code, 1);
    const u = cli(sb, ['bogus'], { scenarioPath: fake(sb).scenarioPath });
    assert.match(u.stderr, /--retrace/);
  });
});

// BL19 AC9: update of a map folder also reads each player folder's direct .lmp files under others/ (one level); update of
// a player folder reads that player's demos only. Owners come from the path (AC5); the refresh key is the map's.
describe('scripts/category.mjs update reads one level of others/ (BL19 AC9)', () => {
  const ALPHA_A100 = `${DIR}/others/alpha/${A100}`;
  const ALPHA_S002 = `${DIR}/others/alpha/${S002}`;
  const ALPHA_F189 = `${DIR}/others/alpha/${F189}`;
  const F200_DEEP = `${DIR}/others/alpha/sub/${F200}`;
  const MIXED = {
    [`${DIR}/${F189}`]: demoBuf({ tics: 400 }),
    [ALPHA_A100]: demoBuf({ tics: 401 }),
    [ALPHA_S002]: demoBuf({ tics: 100 }),
    [`${DIR}/others/beta/notes.txt`]: 'notes\n',
    [F200_DEEP]: demoBuf({ tics: 402 }),
  };
  const MIXED_SCENARIO = { [F189]: FINISH(), [A100]: FINISH({ time: '7:00.00' }), [S002]: ATTEMPT(), [F200]: FINISH() };

  test('update strg/strg04 replays the map\'s own demos and each player\'s direct demos, and nothing deeper', (t) => {
    const { sb, mapDir } = setup(t, MIXED);
    const f = fake(sb, MIXED_SCENARIO);
    const r = cli(sb, ['update', DIR], { scenarioPath: f.scenarioPath });
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual(f.launches(), [A100, F189, S002].sort());
    const rows = readCsv(join(mapDir, 'index.csv'));
    const src = rows.map(x => x.source);
    assert.ok(src.includes(ALPHA_A100), src.join(', '));
    assert.ok(src.includes(ALPHA_S002), src.join(', '));
    assert.ok(!src.some(s => s.endsWith(F200)), src.join(', '));
    assert.equal(rows.find(x => x.file === A100)?.owner, 'alpha');
  });

  test('update strg/strg04 reads a player\'s demos under the same map as the user\'s, and a same-named player demo does not replace the user\'s', (t) => {
    const { sb, mapDir } = setup(t, { ...MIXED, [ALPHA_F189]: demoBuf({ tics: 401 }) });
    const f = fake(sb, MIXED_SCENARIO);
    const r = cli(sb, ['update', DIR], { scenarioPath: f.scenarioPath });
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual(f.launches(), [A100, F189, F189, S002].sort());
    const owners = readCsv(join(mapDir, 'index.csv')).filter(x => x.file === F189).map(x => x.owner).sort();
    assert.deepEqual(owners, ['', 'alpha']);
  });

  test('update strg/strg04/others/alpha replays that player\'s demos only', (t) => {
    const { sb, mapDir } = setup(t, { [`${DIR}/${F189}`]: demoBuf({ tics: 400 }), [ALPHA_A100]: demoBuf({ tics: 401 }) });
    const f = fake(sb, { [F189]: FINISH(), [A100]: FINISH({ time: '7:00.00' }) });
    const r = cli(sb, ['update', 'strg/strg04/others/alpha'], { scenarioPath: f.scenarioPath });
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual(f.launches(), [A100]);
    const lines = outLines(r.stdout);
    assert.equal(lines.length, 1, r.stdout);
    assert.ok(lines[0].includes(A100), lines[0]);
    const src = readCsv(join(mapDir, 'index.csv')).map(x => x.source);
    assert.ok(!src.includes(`${DIR}/${F189}`), src.join(', '));
    assert.ok(src.includes(ALPHA_A100), src.join(', '));
  });

  test('update strg/strg04/others/alpha refreshes the map\'s views, not a folder named after the player', (t) => {
    // alpha has no .lmp files, so the update has no demo to process and only the refresh can build the view
    const { sb, mapDir } = setup(t, { [`${DIR}/${F189}`]: demoBuf({ tics: 400 }), [`${DIR}/others/alpha/notes.txt`]: 'notes\n' });
    const f = fake(sb, { [F189]: FINISH() });
    const first = cli(sb, ['update', DIR], { scenarioPath: f.scenarioPath });
    assert.equal(first.code, 0, first.stderr);
    // the refresh must rebuild the view itself, so remove the one the first run wrote
    rmSync(join(mapDir, 'strg04m'), { recursive: true, force: true });
    writeFileSync(join(mapDir, 'intent.csv'), 'file,code\n' + `${F189},m\n`);
    const r = cli(sb, ['update', 'strg/strg04/others/alpha'], { scenarioPath: f.scenarioPath });
    assert.equal(r.code, 0, r.stderr);
    assert.ok(existsSync(join(mapDir, 'strg04m', 'category.json')), 'strg04m view refreshed from the map');
    assert.ok(!existsSync(join(sb.paths.runs, 'strg', 'strg04', 'others')), 'no folder named others under the map');
    assert.ok(!existsSync(join(mapDir, 'alpha')), 'no folder named after the player under the map');
  });

  test('update strg/strg04/others/beta with no .lmp files prints nothing, exits 0 and writes nothing', (t) => {
    const { sb } = setup(t, { [`${DIR}/others/beta/notes.txt`]: 'notes\n', [`${DIR}/${F189}`]: demoBuf({ tics: 400 }) });
    const f = fake(sb);
    const r = cli(sb, ['update', 'strg/strg04/others/beta'], { scenarioPath: f.scenarioPath });
    assert.equal(r.code, 0, r.stderr);
    assert.equal(r.stdout, '');
    nothingWritten(sb);
    assert.deepEqual(f.launches(), []);
  });

  test('update strg/strg04 refuses a .lmp directly in others/ as an error and replays nothing of it', (t) => {
    const { sb, mapDir } = setup(t, { [`${DIR}/others/stray.lmp`]: demoBuf({ tics: 402 }), [`${DIR}/${F189}`]: demoBuf({ tics: 400 }) });
    const f = fake(sb, { [F189]: FINISH() });
    const r = cli(sb, ['update', DIR], { scenarioPath: f.scenarioPath });
    assert.equal(r.code, 1, `stdout: ${r.stdout}; stderr: ${r.stderr}`);
    assert.deepEqual(f.launches(), [F189]);
    assert.ok(outLines(r.stdout).some(l => l.includes('stray.lmp') && l.includes('error')), r.stdout);
    assert.deepEqual(sources(join(mapDir, 'index.csv')), [`${DIR}/${F189}`]);
  });

  test('update strg/strg04 reports a player folder whose name is not [a-z0-9-]+ as an error', (t) => {
    const { sb } = setup(t, { [`${DIR}/others/some player/${A100}`]: demoBuf({ tics: 401 }), [`${DIR}/${F189}`]: demoBuf({ tics: 400 }) });
    const f = fake(sb, { [F189]: FINISH() });
    const r = cli(sb, ['update', DIR], { scenarioPath: f.scenarioPath });
    assert.equal(r.code, 1, `stdout: ${r.stdout}; stderr: ${r.stderr}`);
    assert.deepEqual(f.launches(), [F189]);
    assert.ok(outLines(r.stdout).some(l => l.includes('some player') && l.includes('error')), r.stdout);
  });

  test('update strg/strg04 with no others folder works as before', (t) => {
    const { sb } = setup(t, { [`${DIR}/${F189}`]: demoBuf({ tics: 400 }), [`${DIR}/other/${S002}`]: demoBuf({ tics: 100 }) });
    const f = fake(sb, { [F189]: FINISH() });
    const r = cli(sb, ['update', DIR], { scenarioPath: f.scenarioPath });
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual(f.launches(), [F189]);
    assert.deepEqual(outLines(r.stdout), [NEW_PB_189]);
  });
});

// BL23 AC6: add and update run `query.mjs <map> routes build` once per map, before the fight data is built
describe('scripts/category.mjs builds the routes catalogue (BL23 AC6)', () => {
  const ROUTE_EXIT = {
    id: routeId('m', ['exit']), cat: 'm', units: ['exit'], finished: true, furthest: 'exit', owners: [''], fights: [],
    name: 'to exit', autoName: true,
  };
  const ROUTES_LINE = 'routes UV Max [m]: 1 added, 0 removed, 0 kept, 0 changed';
  const FIGHTS = [{ id: 'all', name: 'all', from: 'start', to: 'exit' }];
  const routesDoc = mapDir => {
    const p = join(mapDir, 'fights.json');
    assert.ok(existsSync(p), 'missing fights.json');
    return JSON.parse(readFileSync(p, 'utf8'));
  };
  const addSetup = t => {
    const s = setup(t, { [`${DIR}/${F189}`]: demoBuf({ tics: 400 }), [`${DIR}/${A100}`]: demoBuf({ tics: 401 }) });
    const f = fake(s.sb, { [F189]: FINISH(), [A100]: ATTEMPT() });
    return { ...s, f, args: ['add', s.demo(`${DIR}/${F189}`), s.demo(`${DIR}/${A100}`)] };
  };
  // BL28: a route is auto-named only when its units have names; the milestone name of 'exit' is stored in fights.json
  const NAMED_EXIT = { map: 'strg/strg04', fights: [], milestones: { exit: 'exit' }, routes: [] };
  const writeNamed = mapDir => { mkdirSync(mapDir, { recursive: true }); writeFileSync(join(mapDir, 'fights.json'), JSON.stringify(NAMED_EXIT)); };
  const OTHERS = { [`${DIR}/${F189}`]: demoBuf({ tics: 400 }), [`${DIR}/others/player4/${F200}`]: demoBuf({ tics: 402 }) };
  const OTHERS_SCENARIO = { [F189]: FINISH(), [F200]: FINISH({ time: '5:00.00' }) };

  test('add builds the routes catalogue for a map that has no fights.json', (t) => {
    const { sb, mapDir, f, args } = addSetup(t);
    writeNamed(mapDir);
    const r = cli(sb, args, { scenarioPath: f.scenarioPath });
    assert.equal(r.code, 0, r.stderr);
    const doc = routesDoc(mapDir);
    assert.equal(doc.map, 'strg/strg04');
    assert.deepEqual(doc.fights, []);
    assert.deepEqual(doc.routes, [ROUTE_EXIT]);
  });

  test('the routes report follows the demo lines', (t) => {
    const { sb, f, args } = addSetup(t);
    const r = cli(sb, args, { scenarioPath: f.scenarioPath });
    assert.deepEqual(allLines(r.stdout).slice(0, 3), [
      NEW_PB_189,
      'strg04m-00100.lmp  attempt  ended 0:11.43  sector 12  hp 0  death',
      'routes UV Max [m]: 1 added, 0 removed, 0 kept, 0 changed',
    ], r.stderr);
    assert.match(r.stdout, /^wrote .*fights\.json$/m);
  });

  test('routes build runs once per map, before the fight data of each category', (t) => {
    const { sb, f, args } = addSetup(t);
    const log = spawnLog(sb);
    const r = cli(sb, args, { scenarioPath: f.scenarioPath, env: log.env });
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual(log.spawns(), [['strg/strg04', 'routes', 'build'], ['strg/strg04', 'stats', 'fights', '--build', '--cat', 'm']]);
  });

  test('the fight data is attempted for a map whose fights.json the build just made', (t) => {
    const { sb, f, args } = addSetup(t);
    const r = cli(sb, args, { scenarioPath: f.scenarioPath });
    assert.ok(/fight data: wrote .*fight-data\.json/.test(r.stdout) || /warning: fight data for strg\/strg04 \(m\) not built: /.test(r.stderr),
      `stdout: ${r.stdout}\nstderr: ${r.stderr}`);
  });

  test('add keeps the hand-written routes of an existing fights.json and merges the built ones into them', (t) => {
    const { sb, mapDir, f, args } = addSetup(t);
    mkdirSync(mapDir, { recursive: true });
    writeFileSync(join(mapDir, 'fights.json'), JSON.stringify({ fights: FIGHTS, milestones: NAMED_EXIT.milestones,
      routes: [{ id: 'r', cat: 'm', units: ['exit'], fights: ['all'] }] }));
    const r = cli(sb, args, { scenarioPath: f.scenarioPath });
    assert.equal(r.code, 0, r.stderr);
    const doc = routesDoc(mapDir);
    assert.equal(doc.routes.length, 1);
    assert.deepEqual(
      { id: doc.routes[0].id, fights: doc.routes[0].fights, finished: doc.routes[0].finished, owners: doc.routes[0].owners,
        furthest: doc.routes[0].furthest, autoName: doc.routes[0].autoName, name: doc.routes[0].name },
      { id: 'r', fights: ['all'], finished: true, owners: [''], furthest: 'exit', autoName: true, name: 'to exit' });
    assert.deepEqual(doc.fights, FIGHTS);
    assert.ok(allLines(r.stdout).includes('routes UV Max [m]: 0 added, 0 removed, 1 kept, 1 changed'), r.stdout);
  });

  test('a routes build failure is a warning, the demos are still processed and the exit code is unchanged', (t) => {
    const { sb, mapDir, f, args } = addSetup(t);
    mkdirSync(mapDir, { recursive: true });
    writeFileSync(join(mapDir, 'fights.json'), '{not json');
    const r = cli(sb, args, { scenarioPath: f.scenarioPath });
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stderr, /warning: routes for strg\/strg04 not built: .*not valid JSON/);
    assert.equal(allLines(r.stdout)[0], NEW_PB_189);
    assert.equal(readFileSync(join(mapDir, 'fights.json'), 'utf8'), '{not json');
    assert.deepEqual(files(join(mapDir, 'index.csv')).sort(), [A100, F189].sort());
  });

  test('a failing demo still exits 1 and the catalogue is built from what worked', (t) => {
    const { sb, demo, mapDir } = setup(t, { [`${DIR}/${F189}`]: demoBuf({ tics: 400 }), [`${DIR}/${A100}`]: demoBuf({ tics: 401 }) });
    const f = fake(sb, { [F189]: FINISH(), [A100]: FAIL });
    writeNamed(mapDir);
    const r = cli(sb, ['add', demo(`${DIR}/${F189}`), demo(`${DIR}/${A100}`)], { scenarioPath: f.scenarioPath });
    assert.equal(r.code, 1, r.stderr);
    assert.deepEqual(routesDoc(mapDir).routes, [ROUTE_EXIT]);
  });

  test('update of a map folder builds the catalogue from the map and every player folder', (t) => {
    const { sb, mapDir } = setup(t, OTHERS);
    const f = fake(sb, OTHERS_SCENARIO);
    const r = cli(sb, ['update', DIR], { scenarioPath: f.scenarioPath });
    assert.equal(r.code, 0, r.stderr);
    const routes = routesDoc(mapDir).routes;
    assert.equal(routes.length, 1);
    assert.deepEqual(routes[0].units, ['exit']);
    assert.deepEqual(routes[0].owners, ['', 'player4']);
    assert.ok(allLines(r.stdout).includes(ROUTES_LINE), r.stdout);
  });

  test("update of a player's folder still builds from every owner and keeps the user's runs on the routes", (t) => {
    const { sb, demo, mapDir } = setup(t, { [`${DIR}/${F189}`]: demoBuf({ tics: 400 }), [`${DIR}/others/player4/${F200}`]: demoBuf({ tics: 402 }) });
    const f = fake(sb, OTHERS_SCENARIO);
    const log = spawnLog(sb);
    const first = cli(sb, ['add', demo(`${DIR}/${F189}`)], { scenarioPath: f.scenarioPath });
    assert.equal(first.code, 0, first.stderr);
    log.clear();
    const r = cli(sb, ['update', `${DIR}/others/player4`], { scenarioPath: f.scenarioPath, env: log.env });
    assert.equal(r.code, 0, r.stderr);
    const routes = routesDoc(mapDir).routes;
    assert.equal(routes.length, 1);
    assert.deepEqual(routes[0].owners, ['', 'player4']);
    assert.ok(allLines(r.stdout).includes('routes UV Max [m]: 0 added, 0 removed, 1 kept, 1 changed'), r.stdout);
    assert.deepEqual(log.spawns(), [['strg/strg04', 'routes', 'build'], ['strg/strg04', 'stats', 'fights', '--build', '--cat', 'm', '--owner', 'player4']]);
  });

  test('a second update leaves the catalogue untouched and says unchanged', (t) => {
    const { sb, mapDir } = setup(t, OTHERS);
    const f = fake(sb, OTHERS_SCENARIO);
    const first = cli(sb, ['update', DIR], { scenarioPath: f.scenarioPath });
    assert.equal(first.code, 0, first.stderr);
    assert.ok(existsSync(join(mapDir, 'fights.json')), 'missing fights.json');
    const bytes = readFileSync(join(mapDir, 'fights.json'));
    const r = cli(sb, ['update', DIR], { scenarioPath: f.scenarioPath });
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual(readFileSync(join(mapDir, 'fights.json')), bytes);
    assert.ok(allLines(r.stdout).includes('routes UV Max [m]: unchanged (1 route)'), r.stdout);
  });

  test('update of a folder without .lmp files builds no routes catalogue', (t) => {
    const { sb } = setup(t, { [`${DIR}/notes.txt`]: 'notes\n' });
    const f = fake(sb);
    const log = spawnLog(sb);
    const r = cli(sb, ['update', DIR], { scenarioPath: f.scenarioPath, env: log.env });
    assert.equal(r.code, 0, r.stderr);
    assert.equal(r.stdout, '');
    nothingWritten(sb);
    assert.deepEqual(log.spawns(), []);
  });
});

// BL23 review: category.mjs builds the catalogue for every category, UV Speed (cat '') included. Its fight-less auto routes
// must not make the fight data build warn.
describe('scripts/category.mjs on a UV Speed map (BL23 review)', () => {
  const UVS = 'strg04-00200.lmp';
  const UVS_RUN = () => FINISH({ analysis: { '100k': 0, '100s': 0, missed_monsters: 5, missed_secrets: 1, category: 'UV Speed' } });
  const run = (t, args = ['update', DIR]) => {
    const s = setup(t, { [`${DIR}/${UVS}`]: demoBuf({ tics: 400 }) });
    const f = fake(s.sb, { [UVS]: UVS_RUN() });
    const log = spawnLog(s.sb);
    const r = cli(s.sb, args, { scenarioPath: f.scenarioPath, env: log.env });
    return { ...s, r, log };
  };

  test('guard: update of a UV Speed map exits 0 and prints no warning', t => {
    const { r } = run(t);
    assert.equal(r.code, 0, r.stderr);
    assert.doesNotMatch(r.stderr, /warning/);
  });

  test('guard: the catalogue gets a UV Speed route with cat "" and the fight data is built without warning for it', t => {
    const { r, mapDir, log } = run(t);
    const doc = JSON.parse(readFileSync(join(mapDir, 'fights.json'), 'utf8'));
    assert.deepEqual(doc.routes.map(x => x.cat), ['']);
    assert.deepEqual(log.spawns().map(a => a.slice(1)), [['routes', 'build'], ['stats', 'fights', '--build', '--cat', '']]);
    assert.doesNotMatch(r.stderr, /warning/);
    assert.match(r.stdout, /fight data: (wrote|unchanged) .*fight-data\.json/);
  });
});
