// AC13-AC19: the core routine processDemos (scripts/lib/category-run.mjs), run in-process in a sandbox with the
// fake dsda-doom (test/helpers/fake-dsda.mjs) as DRA_TRACE_EXE. DRA_DSDA_EXE stays at the sandbox's missing exe,
// so a replay that does not use the trace exe fails. Nothing outside the sandbox and os.tmpdir() is touched.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync,
} from 'node:fs';
import { basename, dirname, isAbsolute, join, normalize, relative } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

import {
  defaultCategory, demoTarget, pickPb, runJson, reportLine, INDEX_COLUMNS, ATTEMPT_COLUMNS, RUN_KEYS,
  CATEGORY_KEYS,
} from '../../scripts/lib/category.mjs';
import { parseCsv, formatTics } from '../../scripts/lib/demo.mjs';
import { loadRegistry } from '../../scripts/lib/wads-registry.mjs';
import { buildDemo, DEFAULT_PORT } from '../helpers/build-demo.mjs';
import { withSandbox } from '../helpers/sandbox.mjs';

// Imported inside each test so a missing module or export fails each test on its own.
const loadRun = () => import('../../scripts/lib/category-run.mjs');

const FAKE = fileURLToPath(new URL('../helpers/fake-dsda.mjs', import.meta.url));
const REG = loadRegistry({ wads: { strg: { files: ['strg.wad'] } } });
const REG_MYSTERY = loadRegistry({ wads: { strg: { files: ['strg.wad'] }, mystery: { files: ['mystery.wad'] } } });
const T0 = Date.parse('2026-11-20T12:00:00.000Z');
const HOUR = 3600_000;
const DAY = 86400_000;
const CMD = '-iwad "DOOM2.WAD" -file "STRG.wad" ';
const DIR = 'strg/strg04';
const CAT = 'strg/strg04/strg04m';
const CAT_OS = 'strg/strg04/strg04os';

const F189 = 'strg04m-00189.lmp';
const A100 = 'strg04m-00100.lmp';
const S002 = 'strg04m-00002.lmp';
const O007 = 'strg04os-00007.lmp';
const F200 = 'strg04m-00200.lmp';
const R300 = 'strg04m-00300.lmp';
const T301 = 'strg04m-00301.lmp';
const V050 = 'strg04m-00050.lmp';
const U060 = 'strg04m-00060.lmp';
const X008 = 'strg04os-00008.lmp';

// MAP04 of DOOM2 + STRG.wad, PORTNAME = DEFAULT_PORT
const demoBuf = ({ tics = 400, marker = true, footer = true, cmdline = CMD } = {}) =>
  buildDemo({ version: 109, skill: 3, episode: 1, map: 4, tics, marker, footer: footer ? { cmdline } : undefined });

// index.csv / run.json source: path relative to the configured demo dir, '/' separators (approval decision 5)
const src = (name, dir = DIR) => `${dir}/${name}`;

const setMtime = (p, ms) => utimesSync(p, ms / 1000, ms / 1000);

function setup(t, demos = {}, { wads = {} } = {}) {
  const sb = withSandbox(t, { traceExe: FAKE, wads: { 'DOOM2.WAD': '', 'STRG.wad': '', ...wads } });
  const demo = (name, dir = DIR) => join(sb.paths.demos, ...dir.split('/'), name);
  const put = (name, { buf, mtimeMs = T0 - HOUR, dir = DIR }) => {
    const p = demo(name, dir);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, buf);
    setMtime(p, mtimeMs);
    return p;
  };
  for (const [name, spec] of Object.entries(demos)) put(name, spec);
  const tmp = join(sb.root, 'tmp');
  mkdirSync(tmp, { recursive: true });
  const catDir = (name, wadMap = DIR) => join(sb.paths.data, ...wadMap.split('/'), name);
  return { sb, tmp, demo, put, catDir };
}

function useFake(t, sb, byDemo = {}, top = { exitCode: 98, stderr: 'fake-dsda: no scenario for this demo\n' }) {
  const dir = join(sb.root, 'fake-dsda');
  const argsDir = join(dir, 'args');
  const scenarioPath = join(dir, 'scenario.json');
  const write = (bd) => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(scenarioPath, JSON.stringify({ argsDir, ...top, byDemo: bd }));
  };
  write(byDemo);
  const had = Object.prototype.hasOwnProperty.call(process.env, 'DRA_FAKE_DSDA_SCENARIO');
  const prev = process.env.DRA_FAKE_DSDA_SCENARIO;
  process.env.DRA_FAKE_DSDA_SCENARIO = scenarioPath;
  t.after(() => {
    if (had) process.env.DRA_FAKE_DSDA_SCENARIO = prev;
    else delete process.env.DRA_FAKE_DSDA_SCENARIO;
  });
  return {
    launches: () => existsSync(argsDir)
      ? readdirSync(argsDir).sort().map(f => JSON.parse(readFileSync(join(argsDir, f), 'utf8')))
      : [],
    clear: () => rmSync(argsDir, { recursive: true, force: true }),
    set: bd => write(bd),
  };
}

// ---- fake dsda-doom outputs ----
const TRACE_HEADER = 'tic,type,x,y,z,angle,speed,sector,health,armor,weapon,kills,items,secrets,fwd,side,turn,buttons,detail';
const traceLine = ({ tic, type = 'tic', sector = 0, health = 100, kills = 0, items = 0, secrets = 0, detail = '' }) =>
  `${tic},${type},0.00,0.00,0.00,90.00,0.000,${sector},${health},0,1,${kills},${items},${secrets},0,0,0,0,${detail}`;
const trace = (lines, eol = '\n') => [TRACE_HEADER, ...lines].join(eol) + eol;
const START_LINES = [0, 1, 2].map(tic => traceLine({ tic }));
const FINISH_TRACE = trace([...START_LINES, traceLine({ tic: 2, type: 'exit', detail: 'map=MAP04' })]);

const FINISH = ({ time = '6:10.17', kills = '224/224', items = '43/114', secrets = '3/3', category = 'UV Max', delayMs } = {}) => ({
  exitCode: 0, // overrides useFake's top-level 'unplanned demo' exit 98
  files: {
    'levelstat.txt': `MAP04 - ${time} (${time.slice(0, -3)})  K: ${kills}  I: ${items}  S: ${secrets} \n`,
    'analysis.txt': `category ${category}\n`,
    'trace.csv': FINISH_TRACE,
  },
  ...(delayMs ? { delayMs } : {}),
});
const ATTEMPT = ({ health = 0, sector = 12, lastTic = 399 } = {}) => ({
  exitCode: 0,
  files: { 'trace.csv': trace([...START_LINES, traceLine({ tic: lastTic, sector, health, kills: 5, items: 2, secrets: 1 })]) },
});
const FAIL = { exitCode: 3, stderr: 'boom: bad wad\n' };

// ---- small helpers ----
const run = async (ctx, paths, extra = {}) => (await loadRun()).processDemos(paths, {
  now: T0, jobs: 1, traceBuild: 'run-trace abc1234', registry: REG, timeZone: 'UTC', tmpDir: ctx.tmp, ...extra,
});
const readCsv = p => parseCsv(readFileSync(p, 'utf8'));
const readJson = p => JSON.parse(readFileSync(p, 'utf8'));
const sha1hex = buf => createHash('sha1').update(buf).digest('hex');
const firstLine = p => readFileSync(p, 'utf8').split(/\r?\n/)[0];
const numbers = p => readCsv(p).map(r => r.number);

function walk(dir, base = dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, base, out);
    else out.push(relative(base, p).split(/[\\/]/).join('/'));
  }
  return out;
}

function snapshot(dir, skip = () => false) {
  const m = new Map();
  for (const rel of walk(dir).sort()) {
    if (skip(rel)) continue;
    const p = join(dir, ...rel.split('/'));
    m.set(rel, { sha1: sha1hex(readFileSync(p)), mtimeMs: statSync(p).mtimeMs });
  }
  return m;
}

function sameFiles(before, after, label = 'files') {
  const diff = [...new Set([...before.keys(), ...after.keys()])]
    .filter(k => JSON.stringify(before.get(k)) !== JSON.stringify(after.get(k)));
  assert.deepEqual(after, before, `${label} changed: ${diff.join(', ')}`);
}

function ageAll(dir, ms) {
  for (const rel of walk(dir)) setMtime(join(dir, ...rel.split('/')), ms);
}

const inside = (dir, p) => {
  const rel = relative(normalize(dir), normalize(p));
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
};
const valueAfter = (args, flag) => {
  const i = args.indexOf(flag);
  return i === -1 ? undefined : args[i + 1];
};

// ---- AC13 ----
describe('processDemos: one finished demo (AC13)', () => {
  const given = (t) => {
    const buf = demoBuf();
    const ctx = setup(t, { [F189]: { buf } });
    const fake = useFake(t, ctx.sb, { [F189]: FINISH() });
    return { ...ctx, fake, buf };
  };

  test('processDemos writes category.json and one index row for a finished demo', async (t) => {
    const { demo, catDir, buf, ...ctx } = given(t);
    assert.equal(existsSync(join(ctx.sb.paths.data, 'strg')), false);
    await run(ctx, [demo(F189)]);
    const dir = catDir('strg04m');
    const cat = readJson(join(dir, 'category.json'));
    assert.deepEqual(cat, defaultCategory(demoTarget(F189, buf, REG)));
    assert.deepEqual(Object.keys(cat), CATEGORY_KEYS);
    const idx = join(dir, 'index.csv');
    assert.deepEqual(readCsv(idx), [{
      number: '189', source: src(F189), sha1: sha1hex(buf), recorded: new Date(T0 - HOUR).toISOString(),
      tics: '400', finished: 'true', time: '6:10.17', timeTics: '12956', kills: '224/224', items: '43/114',
      secrets: '3/3', category: 'UV Max', error: '',
    }]);
    assert.equal(firstLine(idx), INDEX_COLUMNS.join(','));
    // approval: a written category always has attempts/attempts.csv (header only when there are no attempts)
    const att = join(dir, 'attempts', 'attempts.csv');
    assert.ok(existsSync(att), 'attempts/attempts.csv is written');
    assert.equal(firstLine(att), ATTEMPT_COLUMNS.join(','));
    assert.deepEqual(readCsv(att), []);
  });

  test('processDemos builds the run folder of a finished demo', async (t) => {
    const { demo, catDir, buf, ...ctx } = given(t);
    await run(ctx, [demo(F189)]);
    const runs = join(catDir('strg04m'), 'runs');
    assert.deepEqual(readdirSync(runs), ['0610.17_00189']);
    const folder = join(runs, '0610.17_00189');
    assert.ok(readFileSync(join(folder, 'demo.lmp')).equals(buf), 'demo.lmp is a byte copy of the source');
    const rj = readJson(join(folder, 'run.json'));
    assert.deepEqual(rj, {
      source: src(F189), number: 189, sha1: sha1hex(buf), recorded: new Date(T0 - HOUR).toISOString(),
      time: '6:10.17', timeTics: 12956, kills: '224/224', items: '43/114', secrets: '3/3', category: 'UV Max',
      port: DEFAULT_PORT, traceBuild: 'run-trace abc1234', tags: [],
    });
    assert.deepEqual(Object.keys(rj), RUN_KEYS);
    assert.equal(readFileSync(join(folder, 'trace.csv'), 'utf8'), FINISH_TRACE);
  });

  test('processDemos sets the first finish as the PB and reports NEW PB', async (t) => {
    const { demo, catDir, buf, ...ctx } = given(t);
    const res = await run(ctx, [demo(F189)]);
    const dir = catDir('strg04m');
    assert.deepEqual(readJson(join(dir, 'analysis', 'pb.json')),
      { pb: 'runs/0610.17_00189', number: 189, sha1: sha1hex(buf), time: '6:10.17', timeTics: 12956 });
    assert.deepEqual(readCsv(join(dir, 'analysis', 'progress.csv')), [
      { date: '2026-11-20', attempts: '1', finishes: '1', finishRate: '1.000', bestTime: '6:10.17', pbSoFar: '6:10.17' },
    ]);
    assert.equal(res.outcomes.length, 1);
    assert.deepEqual(res.categories, [CAT]);
    assert.equal(res.failed, false);
    const o = res.outcomes[0];
    assert.equal(o.status, 'finished');
    assert.equal(o.file, F189);
    assert.equal(o.dir, CAT);
    assert.equal(o.newPb, true);
    assert.equal(o.run, 'runs/0610.17_00189');
    assert.equal(o.failed, false);
    assert.equal(reportLine(o), 'strg04m-00189.lmp  finished 6:10.17  NEW PB');
    assert.deepEqual(await run(ctx, []), { outcomes: [], categories: [], failed: false });
  });

  test('processDemos replays with the trace build in its own work folder', async (t) => {
    const { demo, fake, ...ctx } = given(t);
    const res = await run(ctx, [demo(F189)]);
    const l = fake.launches();
    assert.equal(l.length, 1);
    assert.equal(l[0].demo, F189);
    assert.ok(l[0].args.includes('-trace'), '-trace is passed');
    assert.equal(valueAfter(l[0].args, '-fastdemo'), demo(F189));
    for (const flag of ['-config', '-data', '-save']) {
      assert.ok(inside(l[0].cwd, valueAfter(l[0].args, flag)), `${flag} inside the work folder`);
    }
    assert.ok(basename(l[0].cwd).startsWith('dra-play-'), `work folder ${l[0].cwd}`);
    assert.equal(existsSync(l[0].cwd), false, 'work folder removed');
    assert.equal(res.outcomes[0].status, 'finished', 'only the trace exe can finish');
    assert.deepEqual(readdirSync(ctx.tmp), []);
  });
});

// ---- AC14 ----
describe('processDemos: unfinished attempts (AC14)', () => {
  const given = (t) => {
    const bufA = demoBuf({ tics: 400 }), bufS = demoBuf({ tics: 100 });
    const ctx = setup(t, { [A100]: { buf: bufA }, [S002]: { buf: bufS } });
    const fake = useFake(t, ctx.sb, { [A100]: ATTEMPT(), [S002]: ATTEMPT({ health: 50, lastTic: 99 }) });
    return { ...ctx, fake, bufA, bufS };
  };

  test('processDemos records an unfinished demo of 10 s or more in attempts.csv', async (t) => {
    const { demo, catDir, bufA, ...ctx } = given(t);
    const res = await run(ctx, [demo(A100), demo(S002)]);
    const att = join(catDir('strg04m'), 'attempts', 'attempts.csv');
    assert.deepEqual(readCsv(att), [{
      number: '100', sha1: sha1hex(bufA), endTic: '399', endTime: '0:11.43', endSector: '12', health: '0',
      cause: 'death', kills: '5', items: '2', secrets: '1',
    }]);
    assert.equal(firstLine(att), ATTEMPT_COLUMNS.join(','));
    const o = res.outcomes[0];
    assert.equal(o.status, 'attempt');
    assert.equal(o.endTime, '0:11.43');
    assert.equal(o.endSector, 12);
    assert.equal(o.health, 0);
    assert.equal(o.cause, 'death');
    assert.equal(reportLine(o), 'strg04m-00100.lmp  attempt  ended 0:11.43  sector 12  hp 0  death');
  });

  test('processDemos keeps a short unfinished demo in index.csv only', async (t) => {
    const { demo, catDir, fake, sb, ...ctx } = given(t);
    const res = await run({ ...ctx }, [demo(A100), demo(S002)]);
    const rows = readCsv(join(catDir('strg04m'), 'index.csv'));
    assert.deepEqual(rows.map(r => r.number), ['2', '100']);
    for (const r of rows) {
      assert.equal(r.finished, 'false');
      assert.equal(r.error, '');
    }
    const runs = join(catDir('strg04m'), 'runs');
    assert.ok(!existsSync(runs) || readdirSync(runs).length === 0, 'no run folder');
    assert.deepEqual(fake.launches().map(l => l.demo).sort(), [S002, A100].sort());
    assert.equal(res.outcomes[1].status, 'short');
    assert.equal(res.outcomes[1].time, formatTics(100));
    assert.equal(formatTics(100), '0:02.86');
    const traces = walk(sb.root).filter(p => basename(p) === 'trace.csv' && !p.startsWith('fake-dsda/'));
    assert.deepEqual(traces, []);
    assert.deepEqual(readdirSync(ctx.tmp), []);
  });

  test('processDemos counts only attempts of 10 s or more in progress.csv', async (t) => {
    const { demo, catDir, ...ctx } = given(t);
    const res = await run(ctx, [demo(A100), demo(S002)]);
    const dir = catDir('strg04m');
    assert.deepEqual(readCsv(join(dir, 'analysis', 'progress.csv')), [
      { date: '2026-11-20', attempts: '1', finishes: '0', finishRate: '0.000', bestTime: '', pbSoFar: '' },
    ]);
    assert.deepEqual(readJson(join(dir, 'analysis', 'pb.json')), { pb: null });
    assert.equal(res.failed, false);
  });

  test('processDemos uses an existing category.json as written', async (t) => {
    const bufA = demoBuf({ tics: 400 });
    const { demo, catDir, sb, ...ctx } = setup(t, { [A100]: { buf: bufA } });
    useFake(t, sb, { [A100]: ATTEMPT() });
    const dir = catDir('strg04m');
    const own = JSON.stringify({ ...defaultCategory(demoTarget(A100, bufA, REG)), attemptMinTics: 1000 });
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'category.json'), own);
    const res = await run(ctx, [demo(A100)]);
    assert.equal(readFileSync(join(dir, 'category.json'), 'utf8'), own);
    assert.equal(res.outcomes[0].status, 'short');
    const att = join(dir, 'attempts', 'attempts.csv');
    assert.ok(existsSync(att), 'attempts/attempts.csv is written (header only)');
    assert.equal(firstLine(att), ATTEMPT_COLUMNS.join(','));
    assert.deepEqual(readCsv(att), []);
    assert.deepEqual(readCsv(join(dir, 'analysis', 'progress.csv')), []);
  });
});

// ---- AC15 ----
const givenMixed = (t, { premade = false } = {}) => {
  const bufs = { [F189]: demoBuf(), [O007]: demoBuf({ tics: 402 }), [A100]: demoBuf({ tics: 400, cmdline: CMD + ' ' }) };
  const ctx = setup(t, Object.fromEntries(Object.entries(bufs).map(([k, buf]) => [k, { buf }])));
  if (premade) {
    const d = ctx.catDir('strg04');
    mkdirSync(d, { recursive: true });
    writeFileSync(join(d, 'category.json'), JSON.stringify(defaultCategory('strg04', { folderExists: () => true })));
    writeFileSync(join(d, 'index.csv'), INDEX_COLUMNS.join(',') + '\n');
    ageAll(d, T0 - 2 * DAY);
  }
  const fake = useFake(t, ctx.sb, {
    [F189]: FINISH({ delayMs: 400 }),
    [O007]: FINISH({ time: '7:00.00', category: 'NoMo 100S' }),
    [A100]: ATTEMPT(),
  });
  const paths = [ctx.demo(F189), ctx.demo(O007), ctx.demo(A100)];
  return { ...ctx, fake, bufs, paths };
};

describe('processDemos: mixed categories (AC15)', () => {
  test('processDemos sends each demo to its own category folder', async (t) => {
    const { catDir, paths, ...ctx } = givenMixed(t);
    const res = await run(ctx, paths, { jobs: 2 });
    assert.deepEqual(res.outcomes.map(o => [o.file, o.status, o.dir]), [
      [F189, 'finished', CAT], [O007, 'finished', CAT_OS], [A100, 'attempt', CAT],
    ]);
    const m = catDir('strg04m'), os = catDir('strg04os');
    assert.deepEqual(numbers(join(m, 'index.csv')), ['100', '189']);
    assert.deepEqual(numbers(join(os, 'index.csv')), ['7']);
    const osCat = readJson(join(os, 'category.json'));
    assert.deepEqual(osCat, defaultCategory(demoTarget(O007, ctx.bufs[O007], REG)));
    assert.equal(osCat.categoryName, 'NoMo 100S');
    assert.equal(readJson(join(os, 'analysis', 'pb.json')).pb, 'runs/0700.00_00007');
    assert.equal(readJson(join(m, 'analysis', 'pb.json')).pb, 'runs/0610.17_00189');
    const pm = readCsv(join(m, 'analysis', 'progress.csv'));
    assert.equal(pm.length, 1);
    assert.equal(pm[0].attempts, '2');
    assert.equal(pm[0].finishes, '1');
    const po = readCsv(join(os, 'analysis', 'progress.csv'));
    assert.equal(po.length, 1);
    assert.equal(po[0].attempts, '1');
    assert.equal(po[0].finishes, '1');
    assert.deepEqual(readdirSync(join(os, 'runs')), ['0700.00_00007']);
  });

  test('processDemos leaves an untouched category alone', async (t) => {
    const { catDir, paths, sb, ...ctx } = givenMixed(t, { premade: true });
    const before = snapshot(catDir('strg04'));
    const res = await run(ctx, paths, { jobs: 2 });
    sameFiles(before, snapshot(catDir('strg04')), 'strg04/');
    assert.deepEqual(readdirSync(join(sb.paths.data, 'strg', 'strg04')).sort(), ['strg04', 'strg04m', 'strg04os']);
    assert.deepEqual(res.categories, [CAT, CAT_OS]);
  });
});

// ---- AC16 ----
describe('processDemos: incremental (AC16)', () => {
  test('processDemos rerun on the same list replays nothing and rewrites nothing', async (t) => {
    const { paths, fake, sb, ...ctx } = givenMixed(t);
    await run(ctx, paths, { jobs: 2 });
    fake.clear();
    ageAll(sb.paths.data, T0 - DAY);
    const before = snapshot(sb.paths.data);
    assert.ok(before.has('strg/strg04/strg04m/index.csv') && before.has('strg/strg04/strg04os/index.csv'),
      'the first run wrote both categories');
    const res = await run(ctx, paths, { jobs: 2 });
    assert.equal(res.outcomes.length, 3);
    assert.deepEqual(fake.launches(), []);
    for (const o of res.outcomes) {
      assert.equal(o.status, 'indexed', `${o.file}: ${o.status}`);
      assert.equal(o.failed, false);
      assert.ok(reportLine(o).endsWith('already indexed'), reportLine(o));
    }
    assert.deepEqual(res.categories, []);
    sameFiles(before, snapshot(sb.paths.data), 'data/');
  });

  test('processDemos adds a faster finish and moves the PB to it', async (t) => {
    const { paths, fake, sb, catDir, put, demo, ...ctx } = givenMixed(t);
    await run(ctx, paths, { jobs: 2 });
    const bufF200 = demoBuf({ tics: 401 });
    put(F200, { buf: bufF200, mtimeMs: T0 - 30 * 60_000 });
    fake.set({ [F200]: FINISH({ time: '6:05.00', items: '40/114' }) });
    fake.clear();
    ageAll(sb.paths.data, T0 - DAY);
    const m = catDir('strg04m');
    const oldRows = readCsv(join(m, 'index.csv'));
    const before = snapshot(sb.paths.data);

    const res = await run(ctx, [...paths, demo(F200)], { jobs: 2 });
    assert.deepEqual(fake.launches().map(l => l.demo), [F200]);
    assert.deepEqual(res.outcomes.slice(0, 3).map(o => o.status), ['indexed', 'indexed', 'indexed']);
    const o = res.outcomes[3];
    assert.equal(o.status, 'finished');
    assert.equal(o.newPb, true);
    assert.ok(reportLine(o).endsWith('finished 6:05.00  NEW PB'), reportLine(o));
    assert.deepEqual(readJson(join(m, 'analysis', 'pb.json')),
      { pb: 'runs/0605.00_00200', number: 200, sha1: sha1hex(bufF200), time: '6:05.00', timeTics: 12775 });
    const rows = readCsv(join(m, 'index.csv'));
    assert.deepEqual(rows.map(r => r.number), ['100', '189', '200']);
    assert.deepEqual(rows.filter(r => r.number !== '200'), oldRows);
    assert.deepEqual(readdirSync(join(m, 'runs')).sort(), ['0605.00_00200', '0610.17_00189']);
    const after = snapshot(sb.paths.data);
    const keep = k => k.startsWith('strg/strg04/strg04m/runs/0610.17_00189/')
      || k === 'strg/strg04/strg04m/attempts/attempts.csv' || k.startsWith('strg/strg04/strg04os/');
    const pick = snap => new Map([...snap].filter(([k]) => keep(k)));
    assert.ok(pick(before).size >= 6, 'snapshot covers the old run, attempts.csv and strg04os/');
    sameFiles(pick(before), pick(after), 'unchanged files');
    assert.deepEqual(readCsv(join(m, 'analysis', 'progress.csv')), [
      { date: '2026-11-20', attempts: '3', finishes: '2', finishRate: '0.667', bestTime: '6:05.00', pbSoFar: '6:05.00' },
    ]);
    assert.deepEqual(res.categories, [CAT]);
  });

  test('processDemos replays a demo once when the list repeats it under another path', async (t) => {
    const buf = demoBuf();
    const successDir = 'strg/strg04/Success/strg04m';
    const { demo, catDir, sb, ...ctx } = setup(t, { [F189]: { buf } });
    const copy = ctx.put(F189, { buf, dir: successDir });
    const fake = useFake(t, sb, { [F189]: FINISH() });
    const res = await run(ctx, [demo(F189), copy]);
    assert.equal(fake.launches().length, 1);
    assert.deepEqual(res.outcomes.map(o => o.status), ['finished', 'indexed']);
    const rows = readCsv(join(catDir('strg04m'), 'index.csv'));
    assert.equal(rows.length, 1);
    assert.equal(rows[0].source, src(F189));
  });

  test('processDemos records an absolute source for a demo outside the demo dir', async (t) => {
    const buf = demoBuf();
    const { catDir, sb, ...ctx } = setup(t);
    mkdirSync(join(sb.paths.demos, 'strg', 'strg04'), { recursive: true });
    const outside = join(sb.root, 'elsewhere', F189);
    mkdirSync(dirname(outside), { recursive: true });
    writeFileSync(outside, buf);
    setMtime(outside, T0 - HOUR);
    useFake(t, sb, { [F189]: FINISH() });
    const res = await run(ctx, [outside]);
    assert.equal(res.outcomes[0].status, 'finished');
    const rows = readCsv(join(catDir('strg04m'), 'index.csv'));
    assert.equal(rows.length, 1);
    assert.equal(normalize(rows[0].source), normalize(outside));
    assert.equal(normalize(readJson(join(catDir('strg04m'), 'runs', '0610.17_00189', 'run.json')).source), normalize(outside));
  });
});

// ---- AC17 ----
describe('processDemos: still recording (AC17)', () => {
  const given = (t) => {
    const bufR = demoBuf({ marker: false, footer: false });
    const bufT = demoBuf({ tics: 410, marker: false, footer: false });
    const ctx = setup(t, { [R300]: { buf: bufR, mtimeMs: T0 - 10_000 }, [T301]: { buf: bufT } });
    const fake = useFake(t, ctx.sb, {});
    return { ...ctx, fake, bufR, bufT };
  };

  // R4 item 1 (user-approved requirement change): an old file with a valid header and no end marker is reported
  // 'incomplete' and not indexed (it was indexed with a 'no end marker' error).
  test('processDemos skips a demo that is still being recorded and reports an old truncated one incomplete', async (t) => {
    const { demo, catDir, fake, sb, ...ctx } = given(t);
    const res = await run(ctx, [demo(R300), demo(T301)]);
    assert.deepEqual(fake.launches(), []);
    const [r, tr] = res.outcomes;
    assert.equal(r.status, 'recording');
    assert.equal(r.failed, false);
    assert.ok(reportLine(r).endsWith('still recording'), reportLine(r));
    assert.equal(tr.status, 'incomplete');
    assert.equal(tr.failed, false);
    assert.equal(existsSync(catDir('strg04m')), false, 'no category folder: nothing was indexed');
    assert.deepEqual(readdirSync(sb.paths.data), []);
    assert.deepEqual(res.categories, []);
    assert.equal(res.failed, false);
  });

  test('processDemos picks up the demo once its recording has finished', async (t) => {
    const { demo, catDir, fake, put, ...ctx } = given(t);
    await run(ctx, [demo(R300), demo(T301)]);
    put(R300, { buf: demoBuf(), mtimeMs: T0 + 100_000 });
    fake.set({ [R300]: FINISH({ time: '6:20.00' }) });
    fake.clear();
    const res = await run(ctx, [demo(R300), demo(T301)], { now: T0 + 120_000 });
    assert.deepEqual(fake.launches().map(l => l.demo), [R300]);
    assert.deepEqual(res.outcomes.map(o => o.status), ['finished', 'incomplete']);
    const rows = readCsv(join(catDir('strg04m'), 'index.csv'));
    assert.deepEqual(rows.map(r => r.number), ['300']);
    assert.equal(rows[0].finished, 'true');
    assert.equal(rows[0].error, '');
    assert.ok(existsSync(join(catDir('strg04m'), 'runs', '0620.00_00300')), 'run folder for 300');
  });
});

// ---- AC18 ----
describe('processDemos: errors (AC18)', () => {
  test('processDemos indexes an unsupported-format demo with its error and never replays it', async (t) => {
    const buf = demoBuf();
    buf[0] = 255;
    const { demo, catDir, sb, ...ctx } = setup(t, { [V050]: { buf } });
    const fake = useFake(t, sb, {});
    const res1 = await run(ctx, [demo(V050)]);
    assert.deepEqual(fake.launches(), []);
    const o = res1.outcomes[0];
    assert.equal(o.status, 'error');
    assert.equal(o.failed, false);
    assert.equal(o.message, 'unsupported demo version 255');
    const rows = readCsv(join(catDir('strg04m'), 'index.csv'));
    assert.equal(rows.length, 1);
    assert.equal(rows[0].number, '50');
    assert.equal(rows[0].sha1, sha1hex(buf));
    assert.equal(rows[0].tics, '');
    assert.equal(rows[0].error, 'unsupported demo version 255');
    assert.deepEqual(readJson(join(catDir('strg04m'), 'analysis', 'pb.json')), { pb: null });
    const res2 = await run(ctx, [demo(V050)]);
    assert.deepEqual(fake.launches(), []);
    assert.equal(res2.outcomes[0].status, 'indexed');
  });

  test('processDemos reports an unknown WAD as failed and retries it', async (t) => {
    const buf = demoBuf({ cmdline: '-iwad "DOOM2.WAD" -file "mystery.wad" ' });
    const { demo, sb, ...ctx } = setup(t, { [U060]: { buf } }, { wads: { 'mystery.wad': '' } });
    const fake = useFake(t, sb, { [U060]: FINISH({ time: '5:00.00' }) });
    const res1 = await run(ctx, [demo(U060)]);
    const o = res1.outcomes[0];
    assert.equal(o.status, 'error');
    assert.equal(o.failed, true);
    assert.ok(String(o.message).includes('mystery'), o.message);
    assert.equal(res1.failed, true);
    assert.deepEqual(fake.launches(), []);
    assert.deepEqual(res1.categories, []);
    assert.deepEqual(readdirSync(sb.paths.data), []);
    const res2 = await run(ctx, [demo(U060)], { registry: REG_MYSTERY });
    assert.equal(res2.outcomes[0].status, 'finished');
    assert.equal(fake.launches().length, 1);
    assert.ok(existsSync(join(sb.paths.data, 'mystery', 'mystery04', 'mystery04m', 'runs', '0500.00_00060')));
    assert.equal(res2.failed, false);
  });

  test('processDemos reports a failed replay, keeps the good demo and retries the failure', async (t) => {
    const buf = demoBuf(), bufX = demoBuf({ tics: 403 });
    const { demo, catDir, sb, ...ctx } = setup(t, { [F189]: { buf }, [X008]: { buf: bufX } });
    const fake = useFake(t, sb, { [F189]: FINISH(), [X008]: FAIL });
    const res1 = await run(ctx, [demo(X008), demo(F189)]);
    const o = res1.outcomes[0];
    assert.equal(o.status, 'failed');
    assert.equal(o.failed, true);
    assert.equal(o.message, 'exit 3: boom: bad wad');
    assert.equal(reportLine(o), 'strg04os-00008.lmp  replay failed: exit 3: boom: bad wad');
    assert.equal(res1.failed, true);
    const m = catDir('strg04m');
    assert.deepEqual(numbers(join(m, 'index.csv')), ['189']);
    assert.deepEqual(readdirSync(join(m, 'runs')), ['0610.17_00189']);
    assert.equal(readJson(join(m, 'analysis', 'pb.json')).pb, 'runs/0610.17_00189');
    assert.equal(existsSync(catDir('strg04os')), false, 'no folder for a category with no recorded demo');
    assert.deepEqual(res1.categories, [CAT]);

    fake.set({ [F189]: FINISH(), [X008]: FINISH({ time: '7:10.00', category: 'NoMo 100S' }) });
    fake.clear();
    const res2 = await run(ctx, [demo(X008), demo(F189)]);
    assert.deepEqual(fake.launches().map(l => l.demo), [X008]);
    assert.deepEqual(res2.outcomes.map(x => x.status), ['finished', 'indexed']);
    const rows = readCsv(join(catDir('strg04os'), 'index.csv'));
    const r8 = rows.find(r => r.number === '8');
    assert.ok(r8, 'row 8 indexed');
    assert.equal(r8.finished, 'true');
    assert.equal(res2.failed, false);
  });

  test('processDemos reports a missing WAD file as a failed replay without launching', async (t) => {
    const { demo, catDir, sb, ...ctx } = setup(t, { [F189]: { buf: demoBuf() } });
    rmSync(join(sb.paths.wads, 'STRG.wad'));
    const fake = useFake(t, sb, { [F189]: FINISH() });
    const res = await run(ctx, [demo(F189)]);
    const o = res.outcomes[0];
    assert.equal(o.status, 'failed');
    assert.equal(o.failed, true);
    assert.match(o.message, /WAD not found: STRG\.wad/i);
    assert.deepEqual(fake.launches(), []);
    assert.equal(existsSync(catDir('strg04m')), false);
  });

  test('processDemos reports an unreadable demo with no matching demo folder and indexes nothing', async (t) => {
    const buf = demoBuf();
    buf[0] = 255;
    const name = 'strg05m-00001.lmp';
    const { demo, sb, ...ctx } = setup(t, { [name]: { buf } });
    const fake = useFake(t, sb, {});
    for (let i = 0; i < 2; i++) {
      const res = await run(ctx, [demo(name)]);
      const o = res.outcomes[0];
      assert.equal(o.status, 'error', `run ${i + 1}`);
      assert.equal(o.failed, false);
      assert.match(o.message, /unsupported demo version 255/);
      assert.deepEqual(readdirSync(sb.paths.data), []);
      assert.equal(res.failed, false);
      assert.deepEqual(fake.launches(), []);
    }
  });

  test('processDemos reports a missing or unreadable path as failed and indexes nothing', async (t) => {
    const { demo, sb, ...ctx } = setup(t);
    mkdirSync(join(sb.paths.demos, 'strg', 'strg04'), { recursive: true });
    const missing = demo('strg04m-00999.lmp');
    const folder = demo('strg04m-00998.lmp');
    mkdirSync(folder); // a directory: exists but cannot be read as a file
    const fake = useFake(t, sb, {});
    const res = await run(ctx, [missing, folder]);
    assert.equal(res.outcomes.length, 2);
    for (const o of res.outcomes) {
      assert.equal(o.status, 'error', `${o.file}: ${o.status}`);
      assert.equal(o.failed, true);
      assert.ok(o.message, 'has a message');
    }
    assert.deepEqual(res.outcomes.map(o => o.file), ['strg04m-00999.lmp', 'strg04m-00998.lmp']);
    assert.equal(res.failed, true);
    assert.deepEqual(res.categories, []);
    assert.deepEqual(readdirSync(sb.paths.data), []);
    assert.deepEqual(fake.launches(), []);
  });
});

// ---- AC19 ----
describe('processDemos: safety (AC19)', () => {
  const OLD_RUN = {
    source: 'C:\\old\\strg04m-00189.lmp', number: 189, recorded: '2026-01-01T00:00:00.000Z', time: '6:10.17',
    timeTics: 12956, kills: '224/224', items: '43/114', secrets: '3/3', category: 'UV Max',
    port: 'dsda-doom 0.29.4', traceBuild: 'run-trace 506ee5e', tags: ['x'], note: 'user key',
  };
  const given = (t) => {
    const buf = demoBuf();
    const ctx = setup(t, { [F189]: { buf } });
    const fake = useFake(t, ctx.sb, { [F189]: FINISH() });
    const folder = join(ctx.catDir('strg04m'), 'runs', '0610.17_00189');
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'demo.lmp'), 'old');
    writeFileSync(join(folder, 'trace.csv'), 'old trace\n');
    writeFileSync(join(folder, 'notes.md'), 'my notes\r\n');
    writeFileSync(join(folder, 'run.json'), JSON.stringify(OLD_RUN, null, 1));
    ageAll(ctx.sb.root, T0 - 2 * DAY);
    return { ...ctx, fake, buf, folder };
  };

  test('processDemos rebuilds an existing run folder in place and keeps the user\'s notes and tags', async (t) => {
    const { demo, catDir, buf, folder, ...ctx } = given(t);
    const notesBefore = statSync(join(folder, 'notes.md')).mtimeMs;
    await run(ctx, [demo(F189)]);
    assert.deepEqual(readdirSync(join(catDir('strg04m'), 'runs')), ['0610.17_00189']);
    assert.ok(readFileSync(join(folder, 'demo.lmp')).equals(buf), 'demo.lmp replaced by the source bytes');
    assert.equal(readFileSync(join(folder, 'trace.csv'), 'utf8'), FINISH_TRACE);
    const rows = readCsv(join(catDir('strg04m'), 'index.csv'));
    assert.equal(rows.length, 1);
    const rj = readJson(join(folder, 'run.json'));
    assert.deepEqual(rj, runJson(rows[0],
      { time: '6:10.17', timeTics: 12956, kills: '224/224', items: '43/114', secrets: '3/3', category: 'UV Max' },
      { traceBuild: 'run-trace abc1234', port: DEFAULT_PORT, existing: OLD_RUN }));
    assert.deepEqual(rj.tags, ['x']);
    assert.equal(rj.note, 'user key');
    assert.equal(rj.traceBuild, 'run-trace abc1234');
    assert.equal(rj.sha1, sha1hex(buf));
    assert.equal(rj.source, src(F189));
    assert.deepEqual(Object.keys(rj), [...RUN_KEYS, 'note']);
    assert.equal(readFileSync(join(folder, 'notes.md'), 'utf8'), 'my notes\r\n');
    assert.equal(statSync(join(folder, 'notes.md')).mtimeMs, notesBefore);
  });

  test('processDemos writes nothing outside the category folder and never touches the source demo', async (t) => {
    const { demo, fake, buf, sb, ...ctx } = given(t);
    const skip = rel => rel.startsWith('fake-dsda/') || rel.startsWith('tmp/');
    const before = snapshot(sb.root, skip);
    const srcPath = demo(F189);
    const srcMtime = statSync(srcPath).mtimeMs;
    const res = await run(ctx, [srcPath]);
    assert.equal(res.outcomes[0].status, 'finished');
    assert.ok(existsSync(srcPath), 'source demo still exists');
    assert.ok(readFileSync(srcPath).equals(buf), 'source demo bytes unchanged');
    assert.equal(statSync(srcPath).mtimeMs, srcMtime);
    const after = snapshot(sb.root, skip);
    const own = 'data/strg/strg04/strg04m/';
    const keepOut = snap => new Map([...snap].filter(([k]) => !k.startsWith(own)));
    sameFiles(keepOut(before), keepOut(after), 'files outside the category');
    const added = [...after.keys()].filter(k => !before.has(k));
    assert.deepEqual(added.filter(k => !k.startsWith(own)), []);
    assert.deepEqual(readdirSync(ctx.tmp), []);
    const l = fake.launches();
    assert.ok(l.length >= 1, 'replayed');
    for (const x of l) assert.equal(existsSync(x.cwd), false, `work dir ${x.cwd} removed`);
  });
});

// ---- From the B-15 code review (R4) ----
// Item 1: a demo with a valid header but no end marker is never indexed, however old it is; it is reported
// 'incomplete' and picked up on a later run once complete. Unreadable demos (v255) are still indexed (AC18).
describe('regression: an old demo without an end marker was indexed with an error', () => {
  test('regression: an old incomplete demo got an index row and was never picked up again', async (t) => {
    const bufT = demoBuf({ tics: 410, marker: false, footer: false });
    const { demo, catDir, put, sb, ...ctx } = setup(t, { [F189]: { buf: demoBuf() }, [T301]: { buf: bufT } });
    const fake = useFake(t, sb, { [F189]: FINISH(), [T301]: ATTEMPT() });
    const res1 = await run(ctx, [demo(F189), demo(T301)]);
    assert.deepEqual(fake.launches().map(l => l.demo), [F189]);
    const o = res1.outcomes[1];
    assert.equal(o.status, 'incomplete');
    assert.equal(o.failed, false);
    assert.equal(res1.failed, false);
    const m = catDir('strg04m');
    assert.deepEqual(numbers(join(m, 'index.csv')), ['189']);
    assert.equal(readCsv(join(m, 'index.csv')).some(r => r.sha1 === sha1hex(bufT)), false);
    assert.deepEqual(readCsv(join(m, 'attempts', 'attempts.csv')), []);
    assert.deepEqual(readdirSync(join(m, 'runs')), ['0610.17_00189']);

    // completed later: processed normally (replayed, one index row, an attempt)
    const bufDone = demoBuf({ tics: 410 });
    put(T301, { buf: bufDone, mtimeMs: T0 - 30 * 60_000 });
    fake.clear();
    const res2 = await run(ctx, [demo(F189), demo(T301)]);
    assert.deepEqual(fake.launches().map(l => l.demo), [T301]);
    assert.deepEqual(res2.outcomes.map(x => x.status), ['indexed', 'attempt']);
    const rows = readCsv(join(m, 'index.csv'));
    assert.deepEqual(rows.map(r => r.number), ['189', '301']);
    assert.equal(rows.filter(r => r.number === '301').length, 1);
    assert.equal(rows[1].sha1, sha1hex(bufDone));
    assert.equal(rows[1].error, '');
    assert.deepEqual(numbers(join(m, 'attempts', 'attempts.csv')), ['301']);
  });

  test('regression: an unsupported-version demo must still be indexed with its error', async (t) => {
    const buf = demoBuf();
    buf[0] = 255;
    const { demo, catDir, sb, ...ctx } = setup(t, { [V050]: { buf } });
    const fake = useFake(t, sb, {});
    const res = await run(ctx, [demo(V050)]);
    assert.deepEqual(fake.launches(), []);
    assert.equal(res.outcomes[0].status, 'error');
    const rows = readCsv(join(catDir('strg04m'), 'index.csv'));
    assert.equal(rows.length, 1);
    assert.equal(rows[0].error, 'unsupported demo version 255');
  });

  test('regression: reportLine had no text for an incomplete demo', () => {
    assert.equal(reportLine({ file: T301, status: 'incomplete' }),
      'strg04m-00301.lmp  incomplete (no end marker yet; picked up on a later run)');
  });
});

// Item 2: names are lower case, so an upper-case file name and a lower-case one land in one category.
describe('regression: an upper-case demo file name made a second category group', () => {
  test('regression: STRG04M-… and strg04m-… demos were written as two groups, one overwriting the other', async (t) => {
    const U750 = 'STRG04M-00750.lmp', L751 = 'strg04m-00751.lmp';
    const bufU = demoBuf();
    bufU[0] = 255; // unplaceable: falls back to its file name
    const bufL = demoBuf({ tics: 100 });
    const { demo, catDir, sb, ...ctx } = setup(t, { [U750]: { buf: bufU }, [L751]: { buf: bufL } });
    useFake(t, sb, { [L751]: ATTEMPT({ lastTic: 99 }) });
    const res = await run(ctx, [demo(U750), demo(L751)]);
    assert.deepEqual(res.outcomes.map(o => o.status), ['error', 'short']);
    assert.deepEqual(res.outcomes.map(o => o.dir), [CAT, CAT]);
    assert.deepEqual(res.categories, [CAT]);
    // readdirSync, not existsSync: the file system may not care about case (Windows)
    assert.deepEqual(readdirSync(sb.paths.data), ['strg']);
    assert.deepEqual(readdirSync(join(sb.paths.data, 'strg')), ['strg04']);
    assert.deepEqual(readdirSync(join(sb.paths.data, 'strg', 'strg04')), ['strg04m']);
    assert.deepEqual(numbers(join(catDir('strg04m'), 'index.csv')), ['750', '751']);
  });
});

// Item 5: a file directly in the demo dir whose name starts with '..' is inside it (relative source).
describe("regression: a demo named '..…' in the demo dir got an absolute source", () => {
  const demoDir = join(tmpdir(), 'dra-demos-root');

  test("regression: sourceOf treated a name starting with '..' as outside the demo dir", async () => {
    const mod = await loadRun();
    assert.equal(typeof mod.sourceOf, 'function', 'sourceOf is exported from category-run.mjs');
    assert.equal(mod.sourceOf(join(demoDir, '..x.lmp'), demoDir), '..x.lmp');
    assert.equal(mod.sourceOf(join(demoDir, '..strg', 'x.lmp'), demoDir), '..strg/x.lmp');
  });

  test('regression: sourceOf must keep a path outside the demo dir absolute', async () => {
    const mod = await loadRun();
    assert.equal(typeof mod.sourceOf, 'function', 'sourceOf is exported from category-run.mjs');
    const outside = join(demoDir, '..', 'x.lmp');
    assert.equal(normalize(mod.sourceOf(outside, demoDir)), normalize(outside));
    assert.ok(isAbsolute(mod.sourceOf(outside, demoDir)));
    assert.equal(mod.sourceOf(join(demoDir, 'strg', 'x.lmp'), demoDir), 'strg/x.lmp');
  });
});
