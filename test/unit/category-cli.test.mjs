// BL11 AC16: the CLI scripts/category.mjs (add | update <map|category>), run as a child process against a sandbox
// with the fake dsda-doom (test/helpers/fake-dsda.mjs) as DRA_TRACE_EXE. DRA_DSDA_EXE stays at the sandbox's missing
// exe, so the real dsda-doom is never launched. Indexing, replays, run folders, views, PB and progress are covered
// in-process by category-run.test.mjs; these tests cover argument parsing, the update demo list (mapDemos over the map
// folder and its Success folders), traceBuild, the stdout report lines and the exit code.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync, mkdirSync, readFileSync, readdirSync, statSync, utimesSync, writeFileSync,
} from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { defaultCategory } from '../../scripts/lib/category.mjs';
import { parseCsv, formatTics } from '../../scripts/lib/demo.mjs';
import { buildDemo } from '../helpers/build-demo.mjs';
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
  return { sb, demo, mapDir: join(sb.paths.data, 'strg', 'strg04') };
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
const outLines = s => s.split(/\r?\n/).filter(l => l !== '');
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

// ---- AC16 listing fixture: every category of strg04 in the map folder and its Success folders ----
function mapFolderSandbox(t) {
  const B12 = demoBuf({ tics: 401 });
  const ctx = setup(t, {
    [`${DIR}/strg04m-00189.lmp`]: demoBuf({ tics: 400 }),
    [`${DIR}/strg04-00012.lmp`]: B12,
    [`${DIR}/strg04m.lmp`]: demoBuf({ tics: 100 }),
    [`${DIR}/strg04o-00003.lmp`]: demoBuf({ tics: 402 }),
    [`${DIR}/Success/strg04/strg04-00012.lmp`]: B12,
    [`${DIR}/Success/strg04o/strg04o-00009.lmp`]: demoBuf({ tics: 405 }),
    // not listed (the top-level exit 98 would fail them)
    [`${DIR}/notes.txt`]: 'notes\n',
    [`${DIR}/strg04mx-00004.lmp`]: demoBuf({ tics: 403 }),
    [`${DIR}/strg04col-00005.lmp`]: demoBuf({ tics: 404 }),
    [`${DIR}/strg05m-00001.lmp`]: demoBuf({ tics: 406 }),
    [`${DIR}/Success/other/strg04m-00500.lmp`]: demoBuf({ tics: 407 }),
    [`${DIR}/Success/strg04m-00600.lmp`]: demoBuf({ tics: 408 }),
  });
  const f = fake(ctx.sb, {
    'strg04m-00189.lmp': FINISH({ delayMs: 300 }),
    'strg04-00012.lmp': ATTEMPT(),
    'strg04m.lmp': SHORT(),
    'strg04o-00003.lmp': FINISH({ time: '7:00.00', kills: '0/0', secrets: '0/3', analysis: NOMO }),
    'strg04o-00009.lmp': FINISH({ time: '6:50.00', kills: '0/0', secrets: '0/3', analysis: NOMO }),
  });
  return { ...ctx, f };
}
// BL12 AC9: each Success folder is a map of its own (until AC19 stops listing them). The Success copy of 00012 is a
// new file in strg/strg04/success/strg04, where the only '' demo makes the cutoff 100; 00009 is alone in
// strg/strg04/success/strg04o, whose o view is strg04oo.
const LISTING_STDOUT = [
  'strg04-00012.lmp  attempt  ended 0:11.43  sector 12  hp 0  death',
  'strg04-00012.lmp  attempt  ended 0:11.43  sector 12  hp 0  death',
  'strg04m.lmp  short 0:02.86',
  NEW_PB_189,
  'strg04o-00003.lmp  finished 7:00.00  NEW PB: strg04o',
  'strg04o-00009.lmp  finished 6:50.00  NEW PB: strg04oo',
];
const LISTING_LAUNCHES = ['strg04-00012.lmp', 'strg04-00012.lmp', 'strg04m-00189.lmp', 'strg04m.lmp',
  'strg04o-00003.lmp', 'strg04o-00009.lmp'];
// BL12 AC6: recording-time order (all T_OLD), then file; '-' < '.' puts strg04m-00189 before strg04m.lmp
const LISTING_SOURCES = ['strg/strg04/strg04-00012.lmp', 'strg/strg04/strg04m-00189.lmp', 'strg/strg04/strg04m.lmp',
  'strg/strg04/strg04o-00003.lmp'];

describe('scripts/category.mjs add (BL11 AC16)', () => {
  test('add prints one report line per demo in input order and exits 0', (t) => {
    const { sb, demo, mapDir } = setup(t, {
      [`${DIR}/${F189}`]: demoBuf({ tics: 400 }),
      [`${DIR}/${A100}`]: demoBuf({ tics: 401 }),
      [`${DIR}/${S002}`]: demoBuf({ tics: 100 }),
    });
    const f = fake(sb, { [F189]: FINISH({ delayMs: 300 }), [A100]: ATTEMPT(), [S002]: SHORT() });
    const r = cli(sb, ['add', demo(`${DIR}/${F189}`), demo(`${DIR}/${A100}`), demo(`${DIR}/${S002}`), '--jobs', '3'],
      { scenarioPath: f.scenarioPath });
    assert.deepEqual(outLines(r.stdout), [
      NEW_PB_189,
      'strg04m-00100.lmp  attempt  ended 0:11.43  sector 12  hp 0  death',
      'strg04m-00002.lmp  short ' + formatTics(100),
    ], r.stderr);
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual(f.launches(), [S002, A100, F189].sort());
    assert.deepEqual(files(join(mapDir, 'index.csv')), [S002, A100, F189]);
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
    assert.ok(existsSync(rj), 'run.json at data/strg/strg04/runs/0610.17_strg04m-00189/');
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

  test('an unknown or missing subcommand prints usage naming update <map|category> and exits 1', (t) => {
    const { sb, demo } = setup(t, { [`${DIR}/${F189}`]: demoBuf({ tics: 400 }) });
    const f = fake(sb, { [F189]: FINISH() });
    for (const args of [[], ['remove', demo(`${DIR}/${F189}`)], ['update'], ['update', 'strg04', 'strg04m']]) {
      const r = cli(sb, args, { scenarioPath: f.scenarioPath });
      assert.equal(r.code, 1, `[${args.join(' ')}]: ${r.stderr}`);
      assert.match(r.stderr, /usage/i, `[${args.join(' ')}]`);
      assert.ok(r.stderr.includes('update <map|category>'), `[${args.join(' ')}]: ${r.stderr}`);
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

describe('scripts/category.mjs update <map|category> (BL11 AC16)', () => {
  test("update <map> processes every category's demos of the map folder; its Success folders are maps of their own",
    (t) => {
      const { sb, mapDir, f } = mapFolderSandbox(t);
      const r = cli(sb, ['update', 'strg04', '--jobs', '2'], { scenarioPath: f.scenarioPath });
      assert.equal(r.code, 0, r.stderr);
      assert.deepEqual(outLines(r.stdout), LISTING_STDOUT);
      assert.deepEqual(f.launches(), LISTING_LAUNCHES);
      assert.deepEqual(sources(join(mapDir, 'index.csv')), LISTING_SOURCES);
      assert.deepEqual(readdirSync(mapDir).sort(),
        ['attempts.csv', 'index.csv', 'runs', 'strg04', 'strg04m', 'strg04o', 'success']);
      assert.equal(readJson(join(mapDir, 'strg04o', 'analysis', 'pb.json')).file, 'strg04o-00003.lmp');
    });

  test('update of a category or an upper-case name processes the same list as its map', (t) => {
    for (const name of ['strg04m', 'STRG04']) {
      const { sb, mapDir, f } = mapFolderSandbox(t);
      const r = cli(sb, ['update', name, '--jobs', '2'], { scenarioPath: f.scenarioPath });
      assert.equal(r.code, 0, `${name}: ${r.stderr}`);
      assert.deepEqual(outLines(r.stdout), LISTING_STDOUT, name);
      assert.deepEqual(f.launches(), LISTING_LAUNCHES, name);
      assert.deepEqual(sources(join(mapDir, 'index.csv')), LISTING_SOURCES, name);
    }
  });

  test('update of a map without demos prints nothing, exits 0 and writes nothing', (t) => {
    const { sb } = setup(t, { [`${DIR}/notes.txt`]: 'notes\n' });
    const f = fake(sb);
    const r = cli(sb, ['update', 'strg04m'], { scenarioPath: f.scenarioPath });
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
    const r = cli(sb, ['update', 'strg04m'], { scenarioPath: f.scenarioPath });
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual(outLines(r.stdout), [NEW_PB_189]);
    assert.equal(readFileSync(catJson, 'utf8'), text);
    assert.equal(statSync(catJson).mtimeMs, mtimeBefore);
    assert.deepEqual(sources(join(mapDir, 'index.csv')), [`${DIR}/${F189}`]);
  });

  // Replaces the B-15 missing-source regression (R4 item 4): the demo list now comes from resolveMap, not from a
  // category.json source, and a missing demo folder must still fail.
  test('regression: update with a missing demo folder exited 0 as if the map had no demos', (t) => {
    const { sb } = setup(t, { [`${DIR}/${F189}`]: demoBuf({ tics: 400 }) });
    const text = JSON.stringify(defaultCategory({ wad: 'strg', mapFolder: 'strg05', map: 'MAP05', code: 'm' }), null, 2)
      + '\n';
    const catJson = join(sb.paths.data, 'strg', 'strg05', 'strg05m', 'category.json');
    mkdirSync(dirname(catJson), { recursive: true });
    writeFileSync(catJson, text);
    setMtime(catJson, T_OLD);
    const mtimeBefore = statSync(catJson).mtimeMs;
    const f = fake(sb, { [F189]: FINISH() });
    const r = cli(sb, ['update', 'strg05m'], { scenarioPath: f.scenarioPath });
    assert.equal(r.code, 1, `exit code (stdout: ${r.stdout}, stderr: ${r.stderr})`);
    assert.match(r.stderr, /strg[\\/]strg05/);
    assert.doesNotMatch(r.stderr, /category\.json/);
    assert.equal(r.stdout, '');
    assert.deepEqual(f.launches(), []);
    assert.deepEqual(walk(sb.paths.data), ['strg/strg05/strg05m/category.json', 'wads.json']);
    assert.equal(readFileSync(catJson, 'utf8'), text);
    assert.equal(statSync(catJson).mtimeMs, mtimeBefore);
  });

  test('update of an unknown map exits 1 naming the folder it looked for and creates nothing', (t) => {
    const { sb } = setup(t, { [`${DIR}/${F189}`]: demoBuf({ tics: 400 }) });
    const f = fake(sb);
    const r = cli(sb, ['update', 'nosuch04m'], { scenarioPath: f.scenarioPath });
    assert.equal(r.code, 1, r.stderr);
    assert.match(r.stderr, /nosuch[\\/]nosuch04/);
    assert.equal(r.stdout, '');
    assert.deepEqual(f.launches(), []);
    nothingWritten(sb);
  });

  test('update of a name without a DSDA category code exits 1 and creates nothing', (t) => {
    const { sb } = setup(t, { [`${DIR}/${F189}`]: demoBuf({ tics: 400 }) });
    const f = fake(sb);
    for (const name of ['strg04q', 'strg04col']) {
      const r = cli(sb, ['update', name], { scenarioPath: f.scenarioPath });
      assert.equal(r.code, 1, `${name}: ${r.stderr}`);
      assert.ok(r.stderr.includes(name), `${name}: ${r.stderr}`);
      assert.equal(r.stdout, '');
    }
    assert.deepEqual(f.launches(), []);
    nothingWritten(sb);
  });
});
