// AC20-AC21: the CLI scripts/category.mjs (add | update), run as a child process against a sandbox with the fake
// dsda-doom (test/helpers/fake-dsda.mjs) as DRA_TRACE_EXE. DRA_DSDA_EXE stays at the sandbox's missing exe, so the
// real dsda-doom is never launched. Indexing, replays, run folders, PB and progress are covered in-process by
// category-run.test.mjs; these tests cover argument parsing, the update demo list, category.json lookup/default,
// traceBuild, the stdout report lines and the exit code.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync, mkdirSync, readFileSync, readdirSync, statSync, utimesSync, writeFileSync,
} from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { defaultCategory, CATEGORY_KEYS } from '../../scripts/lib/category.mjs';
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
const F201 = 'strg04m-00201.lmp';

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
  return { sb, demo, catDir: join(sb.paths.data, 'strg', 'strg04', 'strg04m') };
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

const FINISH = ({ time = '6:10.17', category = 'UV Max', delayMs } = {}) => ({
  exitCode: 0, // overrides the top-level 'unplanned demo' exit 98
  files: {
    'levelstat.txt': `MAP04 - ${time} (${time.slice(0, -3)})  K: 224/224  I: 43/114  S: 3/3 \n`,
    'analysis.txt': `category ${category}\n`,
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
const readCsv = p => parseCsv(readFileSync(p, 'utf8'));
const readJson = p => JSON.parse(readFileSync(p, 'utf8'));
const numbers = p => readCsv(p).map(r => r.number);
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

const ordered = obj => Object.fromEntries(CATEGORY_KEYS.map(k => [k, obj[k]]));
const DEFAULT_TEXT = () =>
  JSON.stringify(ordered(defaultCategory('strg04m', { folderExists: () => true })), null, 2) + '\n';

const NEW_PB_189 = 'strg04m-00189.lmp  finished 6:10.17  NEW PB';

describe('scripts/category.mjs add (AC20)', () => {
  test('add prints one report line per demo in input order and exits 0', (t) => {
    const { sb, demo, catDir } = setup(t, {
      [`${DIR}/${F189}`]: demoBuf({ tics: 400 }),
      [`${DIR}/${A100}`]: demoBuf({ tics: 401 }),
      [`${DIR}/${S002}`]: demoBuf({ tics: 100 }),
    });
    const f = fake(sb, { [F189]: FINISH({ delayMs: 300 }), [A100]: ATTEMPT(), [S002]: SHORT() });
    const r = cli(sb, ['add', demo(`${DIR}/${F189}`), demo(`${DIR}/${A100}`), demo(`${DIR}/${S002}`), '--jobs', '3'],
      { scenarioPath: f.scenarioPath });
    assert.equal(r.code, 0, r.stderr);
    const lines = outLines(r.stdout);
    assert.equal(lines.length, 3, r.stdout);
    assert.equal(lines[0], NEW_PB_189);
    assert.match(lines[1], /^strg04m-00100\.lmp {2}attempt {2}ended \S+ {2}sector 12 {2}hp 0 {2}death$/);
    assert.equal(lines[2], 'strg04m-00002.lmp  short ' + formatTics(100));
    assert.deepEqual(f.launches(), [S002, A100, F189].sort());
    assert.deepEqual(numbers(join(catDir, 'index.csv')), ['2', '100', '189']);
  });

  test('add exits 1 when a replay fails, after recording the demos that worked', (t) => {
    const { sb, demo, catDir } = setup(t, {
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
    assert.deepEqual(numbers(join(catDir, 'index.csv')), ['189']);
  });

  test('add exits 1 for a missing demo file and still records the others', (t) => {
    const { sb, demo, catDir } = setup(t, { [`${DIR}/${F189}`]: demoBuf({ tics: 400 }) });
    const f = fake(sb, { [F189]: FINISH() });
    const r = cli(sb, ['add', demo(`${DIR}/strg04m-00999.lmp`), demo(`${DIR}/${F189}`)], { scenarioPath: f.scenarioPath });
    const lines = outLines(r.stdout);
    assert.ok(lines[0]?.startsWith('strg04m-00999.lmp  error: '), `line 0: ${lines[0]}\n${r.stderr}`);
    assert.equal(lines[1], NEW_PB_189, r.stderr);
    assert.equal(r.code, 1, r.stderr);
    assert.deepEqual(numbers(join(catDir, 'index.csv')), ['189']);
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
    const { sb, catDir } = setup(t, { [`${DIR}/${F189}`]: demoBuf({ tics: 400 }) });
    const f = fake(sb, { [F189]: FINISH() });
    const r = cli(sb, ['add', `demos/${DIR}/${F189}`], { scenarioPath: f.scenarioPath, cwd: sb.root });
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual(sources(join(catDir, 'index.csv')), [`${DIR}/${F189}`]);
  });

  test('add writes DRA_TRACE_BUILD into run.json as traceBuild', (t) => {
    const { sb, demo, catDir } = setup(t, { [`${DIR}/${F189}`]: demoBuf({ tics: 400 }) });
    const f = fake(sb, { [F189]: FINISH() });
    const r = cli(sb, ['add', demo(`${DIR}/${F189}`)],
      { scenarioPath: f.scenarioPath, env: { DRA_TRACE_BUILD: 'run-trace test999' } });
    assert.equal(r.code, 0, r.stderr);
    assert.equal(readJson(join(catDir, 'runs', '0610.17_00189', 'run.json')).traceBuild, 'run-trace test999');
  });

  test("add without DRA_TRACE_BUILD records run-trace and the dsda-doom submodule's short HEAD", (t) => {
    const g = spawnSync('git', ['-C', join(REPO, 'dsda-doom'), 'rev-parse', '--short=7', 'HEAD'], { encoding: 'utf8' });
    if (g.status !== 0 || !g.stdout.trim()) {
      t.skip('dsda-doom submodule not checked out');
      return;
    }
    const expected = 'run-trace ' + g.stdout.trim();
    const { sb, demo, catDir } = setup(t, { [`${DIR}/${F189}`]: demoBuf({ tics: 400 }) });
    const f = fake(sb, { [F189]: FINISH() });
    const r = cli(sb, ['add', demo(`${DIR}/${F189}`)],
      { scenarioPath: f.scenarioPath, env: { DRA_TRACE_BUILD: undefined }, cwd: sb.root });
    assert.equal(r.code, 0, r.stderr);
    const tb = readJson(join(catDir, 'runs', '0610.17_00189', 'run.json')).traceBuild;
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

  test('an unknown or missing subcommand prints usage and exits 1', (t) => {
    const { sb, demo } = setup(t, { [`${DIR}/${F189}`]: demoBuf({ tics: 400 }) });
    const f = fake(sb, { [F189]: FINISH() });
    for (const args of [[], ['remove', demo(`${DIR}/${F189}`)], ['update'], ['update', 'strg04m', 'strg04os']]) {
      const r = cli(sb, args, { scenarioPath: f.scenarioPath });
      assert.equal(r.code, 1, `[${args.join(' ')}]: ${r.stderr}`);
      assert.match(r.stderr, /usage/i, `[${args.join(' ')}]`);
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

describe('scripts/category.mjs update (AC21)', () => {
  test('update with no category.json writes the default and records the demos from the source and Success folders', (t) => {
    const B = demoBuf({ tics: 400 });
    const { sb, catDir } = setup(t, {
      [`${DIR}/${F189}`]: B,
      [`${DIR}/strg04-00257.lmp`]: demoBuf({ tics: 403 }),
      [`${DIR}/strg04os-00007.lmp`]: demoBuf({ tics: 404 }),
      [`${DIR}/notes.txt`]: 'notes\n',
      [`${DIR}/Success/strg04m/${F189}`]: B,
      [`${DIR}/Success/strg04m/${F201}`]: demoBuf({ tics: 402 }),
    });
    const f = fake(sb, { [F189]: FINISH({ delayMs: 300 }), [F201]: FINISH({ time: '6:20.00' }) });
    const r = cli(sb, ['update', 'strg04m', '--jobs', '2'], { scenarioPath: f.scenarioPath });
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual(outLines(r.stdout), [
      NEW_PB_189,
      'strg04m-00189.lmp  already indexed',
      'strg04m-00201.lmp  finished 6:20.00',
    ]);
    assert.deepEqual(f.launches(), [F189, F201]);
    assert.equal(readFileSync(join(catDir, 'category.json'), 'utf8'), DEFAULT_TEXT());
    assert.deepEqual(sources(join(catDir, 'index.csv')), [`${DIR}/${F189}`, `${DIR}/Success/strg04m/${F201}`]);
    assert.deepEqual(readdirSync(join(sb.paths.data, 'strg', 'strg04')), ['strg04m']);
  });

  test('update with no category.json and no matching demos writes only the default category.json', (t) => {
    const { sb, catDir } = setup(t, { [`${DIR}/strg04-00257.lmp`]: demoBuf({ tics: 400 }) });
    const f = fake(sb);
    const r = cli(sb, ['update', 'strg04m'], { scenarioPath: f.scenarioPath });
    assert.equal(r.code, 0, r.stderr);
    assert.equal(r.stdout, '');
    assert.deepEqual(walk(sb.paths.data), ['strg/strg04/strg04m/category.json', 'wads.json']);
    assert.equal(readFileSync(join(catDir, 'category.json'), 'utf8'), DEFAULT_TEXT());
    assert.deepEqual(f.launches(), []);
  });

  test('update uses a hand-edited category.json as written and leaves it untouched', (t) => {
    const { sb, catDir } = setup(t, {
      'custom/place/strg04m-00101.lmp': demoBuf({ tics: 400 }),
      // outside the hand-edited pattern strg04m-001*.lmp (strg04m-00189 would match it)
      'custom/place/strg04m-00200.lmp': demoBuf({ tics: 403 }),
      'custom/place/Success/strg04m/strg04m-00150.lmp': demoBuf({ tics: 401 }),
    });
    const hand = {
      ...ordered(defaultCategory('strg04m', { folderExists: () => true })),
      source: 'custom/place', pattern: 'strg04m-001*.lmp', note: 'hand-edited',
    };
    const text = JSON.stringify(hand, null, 4) + '\n';
    const catJson = join(catDir, 'category.json');
    mkdirSync(catDir, { recursive: true });
    writeFileSync(catJson, text);
    setMtime(catJson, T_OLD);
    const mtimeBefore = statSync(catJson).mtimeMs;
    assert.equal(existsSync(join(sb.paths.demos, 'strg')), false);

    const f = fake(sb, { 'strg04m-00101.lmp': FINISH({ time: '6:30.00' }), 'strg04m-00150.lmp': FINISH() });
    const r = cli(sb, ['update', 'strg04m'], { scenarioPath: f.scenarioPath });
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual(outLines(r.stdout), [
      'strg04m-00101.lmp  finished 6:30.00',
      'strg04m-00150.lmp  finished 6:10.17  NEW PB',
    ]);
    assert.deepEqual(f.launches(), ['strg04m-00101.lmp', 'strg04m-00150.lmp']);
    assert.equal(readFileSync(catJson, 'utf8'), text);
    assert.equal(statSync(catJson).mtimeMs, mtimeBefore);
    assert.deepEqual(sources(join(catDir, 'index.csv')),
      ['custom/place/strg04m-00101.lmp', 'custom/place/Success/strg04m/strg04m-00150.lmp']);
  });

  test('update of an unknown category exits 1 naming the folder it looked for and creates nothing', (t) => {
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
    const r = cli(sb, ['update', 'strg04q'], { scenarioPath: f.scenarioPath });
    assert.equal(r.code, 1, r.stderr);
    assert.ok(r.stderr.includes('strg04q'), r.stderr);
    assert.equal(r.stdout, '');
    assert.deepEqual(f.launches(), []);
    nothingWritten(sb);
  });

  // From the B-15 code review (R4 item 4): a category.json whose source folder is missing (renamed, typo)
  // ran as an empty category and exited 0.
  test('regression: update with a missing source folder exited 0 as if the category had no demos', (t) => {
    const { sb, catDir } = setup(t, { [`${DIR}/${F189}`]: demoBuf({ tics: 400 }) });
    const cat = { ...ordered(defaultCategory('strg04m', { folderExists: () => true })), source: 'custom/missing' };
    const text = JSON.stringify(cat, null, 2) + '\n';
    const catJson = join(catDir, 'category.json');
    mkdirSync(catDir, { recursive: true });
    writeFileSync(catJson, text);
    setMtime(catJson, T_OLD);
    const mtimeBefore = statSync(catJson).mtimeMs;
    const f = fake(sb, { [F189]: FINISH() });
    const r = cli(sb, ['update', 'strg04m'], { scenarioPath: f.scenarioPath });
    assert.equal(r.code, 1, `exit code (stdout: ${r.stdout}, stderr: ${r.stderr})`);
    assert.match(r.stderr, /custom[\\/]missing/);
    assert.equal(r.stdout, '');
    assert.deepEqual(f.launches(), []);
    assert.deepEqual(walk(sb.paths.data), ['strg/strg04/strg04m/category.json', 'wads.json']);
    assert.equal(readFileSync(catJson, 'utf8'), text);
    assert.equal(statSync(catJson).mtimeMs, mtimeBefore);
  });
});
