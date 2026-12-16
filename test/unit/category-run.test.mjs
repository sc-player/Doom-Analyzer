// BL11 AC13-AC15: the core routine processDemos (scripts/lib/category-run.mjs) at the map level, run in-process in a
// sandbox with the fake dsda-doom (test/helpers/fake-dsda.mjs) as DRA_TRACE_EXE. DRA_DSDA_EXE stays at the sandbox's
// missing exe, so a replay that does not use the trace exe fails. Nothing outside the sandbox and os.tmpdir() is
// touched. Layout: data/<wad>/<mapFolder>/{index.csv, attempts.csv, runs/, <view>/{category.json, analysis/}}.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync,
} from 'node:fs';
import { basename, dirname, isAbsolute, join, normalize, relative } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

import {
  defaultCategory, runJson, reportLine, INDEX_COLUMNS, ATTEMPT_COLUMNS, RUN_KEYS, PROGRESS_COLUMNS,
} from '../../scripts/lib/category.mjs';
import { parseAnalysis, parseCsv, formatTics, toCsv } from '../../scripts/lib/demo.mjs';
import { holdOpen } from '../helpers/hold-open.mjs';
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
const MAP = 'strg/strg04';
const REC = new Date(T0 - HOUR).toISOString();

const F189 = 'strg04m-00189.lmp';
const A100 = 'strg04m-00100.lmp';
const S002 = 'strg04m-00002.lmp';
const O007 = 'strg04os-00007.lmp';
const F200 = 'strg04m-00200.lmp';
const F201 = 'strg04m-00201.lmp';
const R300 = 'strg04m-00300.lmp';
const T301 = 'strg04m-00301.lmp';
const V050 = 'strg04m-00050.lmp';
const U060 = 'strg04m-00060.lmp';
const X008 = 'strg04os-00008.lmp';

// MAP04 (or `map`) of DOOM2 + STRG.wad, PORTNAME = DEFAULT_PORT
const demoBuf = ({ tics = 400, marker = true, footer = true, cmdline = CMD, map = 4, nomonsters = 0 } = {}) =>
  buildDemo({ version: 109, skill: 3, episode: 1, map, tics, marker, nomonsters, footer: footer ? { cmdline } : undefined });

// index.csv / run.json source: path relative to the configured demo dir, '/' separators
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
  return { sb, tmp, demo, put };
}

// Top level exits 98, so an unplanned replay fails loudly; every byDemo entry sets exitCode 0 (or its own code).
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

const ANALYSIS_189 = readFileSync(new URL('../fixtures/analysis-189.txt', import.meta.url), 'latin1');
// analysis.txt with some flags replaced: analysisText({ nomonsters: 1, category: 'NoMo 100S' })
const analysisText = (over = {}) => ANALYSIS_189.split(/\r?\n/).filter(Boolean)
  .map(l => { const k = l.split(' ')[0]; return Object.hasOwn(over, k) ? `${k} ${over[k]}` : l; }).join('\n') + '\n';
const NOMO_100S = { nomonsters: 1, category: 'NoMo 100S' };                       // -> o;os
const NOMO = { nomonsters: 1, '100s': 0, missed_secrets: 3, category: 'NoMo' };   // -> o
const TYSON = { tyson_weapons: 1 };                                               // -> m;t (label UV Max)
const SPEED_ONLY = { missed_monsters: 3, '100k': 0, category: 'UV Speed' };       // -> '' (speed only)
const OTHER = { turbo: 1, category: 'Other' };                                    // -> counts for nothing

const FINISH = ({ time = '6:10.17', kills = '224/224', items = '43/114', secrets = '3/3', analysis = {}, delayMs,
  map = 'MAP04' } = {}) => ({
  exitCode: 0, // overrides useFake's top-level 'unplanned demo' exit 98
  files: {
    'levelstat.txt': `${map} - ${time} (${time.slice(0, -3)})  K: ${kills}  I: ${items}  S: ${secrets} \n`,
    'analysis.txt': analysisText(analysis),
    'trace.csv': FINISH_TRACE,
    'trace-detail.csv': `detail of ${FINISH_TRACE}`,
  },
  ...(delayMs ? { delayMs } : {}),
});
const ATTEMPT = ({ health = 0, sector = 12, lastTic = 399 } = {}) => {
  const text = trace([...START_LINES, traceLine({ tic: lastTic, sector, health, kills: 5, items: 2, secrets: 1 })]);
  return { exitCode: 0, files: { 'trace.csv': text, 'trace-detail.csv': `detail of ${text}` } };
};
const NO_TIC_ROWS = { exitCode: 0, files: { 'trace.csv': TRACE_HEADER + '\n' } };
const FAIL = { exitCode: 3, stderr: 'boom: bad wad\n' };

// ---- small helpers ----
const run = async (ctx, paths, extra = {}) => (await loadRun()).processDemos(paths, {
  now: T0, jobs: 1, traceBuild: 'run-trace abc1234', registry: REG, timeZone: 'UTC', tmpDir: ctx.tmp, ...extra,
});
const shortPath = p => p.split(/[\\/]data[\\/]/).pop().split(/[\\/]/).join('/');
// a missing file is an AssertionError naming it, not ENOENT
const readCsv = p => { assert.ok(existsSync(p), `missing ${shortPath(p)}`); return parseCsv(readFileSync(p, 'utf8')); };
const readJson = p => { assert.ok(existsSync(p), `missing ${shortPath(p)}`); return JSON.parse(readFileSync(p, 'utf8')); };
const sha1hex = buf => createHash('sha1').update(buf).digest('hex');
const firstLine = p => { assert.ok(existsSync(p), `missing ${shortPath(p)}`); return readFileSync(p, 'utf8').split(/\r?\n/)[0]; };
const files = p => readCsv(p).map(r => r.file);
const pick = (o, keys) => Object.fromEntries(keys.map(k => [k, o[k]]));
const lsSorted = p => { assert.ok(existsSync(p), `missing ${shortPath(p)}`); return readdirSync(p).sort(); };

const mapDir = (sb, mapFolder = 'strg04') => join(sb.paths.runs, 'strg', mapFolder);
const viewDir = (sb, name, mapFolder = 'strg04') => join(mapDir(sb, mapFolder), name);
// BL12 AC9: the data folder of a map key ('strg/strg04/success/strg04o')
const keyDir = (sb, key) => join(sb.paths.runs, ...key.split('/'));
// a demo outside the demo dir (placed by its recorded WAD/map)
const outsideDemo = (ctx, name, buf, mtimeMs = T0 - HOUR) => {
  const p = join(ctx.sb.root, 'elsewhere', name);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, buf);
  setMtime(p, mtimeMs);
  return p;
};
const defaultText = (code, mapFolder = 'strg04') => JSON.stringify(defaultCategory({ wad: 'strg', mapFolder,
  map: 'MAP' + mapFolder.slice(4), code }), null, 2) + '\n';
const day = (attempts, finishes, finishRate, bestTime, pbSoFar) =>
  ({ date: '2026-11-20', attempts, finishes, finishRate, bestTime, pbSoFar });
const pbJson = (sb, view) => readJson(join(viewDir(sb, view), 'analysis', 'pb.json'));
const progress = (sb, view) => readCsv(join(viewDir(sb, view), 'analysis', 'progress.csv'));
const idxRow = over => ({ ...Object.fromEntries(INDEX_COLUMNS.map(c => [c, ''])), ...over });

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
const only = (snap, keep) => new Map([...snap].filter(([k]) => keep(k)));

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

// ---- the AC13 sandbox: one map, demos of two categories, a finish, an attempt and a short demo each ----
function givenMap(t) {
  const bufs = {
    [F189]: demoBuf({ tics: 400 }), [A100]: demoBuf({ tics: 401 }), [O007]: demoBuf({ tics: 402, nomonsters: 1 }),
    [S002]: demoBuf({ tics: 100 }),
  };
  const ctx = setup(t, Object.fromEntries(Object.entries(bufs).map(([k, buf]) => [k, { buf }])));
  const fake = useFake(t, ctx.sb, {
    [F189]: FINISH({ delayMs: 300 }),
    [A100]: ATTEMPT(),
    [O007]: FINISH({ time: '7:00.00', kills: '0/0', analysis: NOMO_100S }),
    [S002]: ATTEMPT({ health: 50, lastTic: 99 }),
  });
  const paths = [ctx.demo(F189), ctx.demo(A100), ctx.demo(O007), ctx.demo(S002)];
  const PB189 = { pb: 'runs/0610.17_strg04m-00189', file: F189, sha1: sha1hex(bufs[F189]), time: '6:10.17',
    timeTics: 12956 };
  const PB007 = { pb: 'runs/0700.00_strg04os-00007', file: O007, sha1: sha1hex(bufs[O007]), time: '7:00.00',
    timeTics: 14700 };
  return { ...ctx, fake, bufs, paths, PB189, PB007 };
}

async function afterFirst(t) {
  const g = givenMap(t);
  const res1 = await run(g, g.paths, { jobs: 2 });
  g.fake.clear();
  ageAll(g.sb.paths.data, T0 - DAY);
  return { ...g, res1 };
}

const VIEWS4 = ['strg04', 'strg04m', 'strg04o', 'strg04os'];
const MAP_LIST4 = ['attempts', 'attempts.csv', 'index.csv', 'runs', ...VIEWS4];

// ---- AC13 ----
describe('processDemos: map level (BL11 AC13)', () => {
  test('processDemos writes one map-level index.csv for demos of every category', async (t) => {
    const g = givenMap(t);
    await run(g, g.paths, { jobs: 2 });
    const viewFiles = VIEWS4.flatMap(v => [`${v}/category.json`, `${v}/analysis/pb.json`, `${v}/analysis/progress.csv`]);
    const runFiles = ['0610.17_strg04m-00189', '0700.00_strg04os-00007']
      .flatMap(r => ['demo.lmp', 'run.json', 'trace.csv', 'trace-detail.csv.gz'].map(f => `runs/${r}/${f}`));
    const expected = ['index.csv', 'attempts.csv', 'attempts/strg04m-00100.csv.gz', 'attempts/strg04m-00100.detail.csv.gz', ...runFiles,
      ...viewFiles].map(f => `${MAP}/${f}`).sort();
    assert.equal(expected.length, 24);
    assert.deepEqual(walk(g.sb.paths.runs).sort(), expected);
    const idx = join(mapDir(g.sb), 'index.csv');
    assert.equal(firstLine(idx), INDEX_COLUMNS.join(','));
    const sha = f => sha1hex(g.bufs[f]);
    assert.deepEqual(readCsv(idx), [
      idxRow({ file: S002, intended: 'm', source: src(S002), sha1: sha(S002), recorded: REC, wad: 'strg', map: 'MAP04', complevel: '2',
        tics: '100', finished: 'false' }),
      idxRow({ file: A100, intended: 'm', source: src(A100), sha1: sha(A100), recorded: REC, wad: 'strg', map: 'MAP04', complevel: '2',
        tics: '401', finished: 'false' }),
      { file: F189, owner: '', intended: 'm', source: 'strg/strg04/strg04m-00189.lmp', sha1: sha(F189),
        recorded: '2026-11-20T11:00:00.000Z', wad: 'strg', map: 'MAP04', complevel: '2', tics: '400', finished: 'true', time: '6:10.17',
        timeTics: '12956', kills: '224/224', items: '43/114', secrets: '3/3', category: 'UV Max', satisfied: 'm',
        error: '', check: '', milestones: '' },
      { file: O007, owner: '', intended: 'os', source: src(O007), sha1: sha(O007), recorded: REC, wad: 'strg', map: 'MAP04', complevel: '2',
        tics: '402', finished: 'true', time: '7:00.00', timeTics: '14700', kills: '0/0', items: '43/114', secrets: '3/3',
        category: 'NoMo 100S', satisfied: 'o;os', error: '', check: '', milestones: '' },
    ]);
  });

  test('processDemos builds run folders at the map level named by time and file stem', async (t) => {
    const g = givenMap(t);
    await run(g, g.paths, { jobs: 2 });
    const runs = join(mapDir(g.sb), 'runs');
    assert.deepEqual(lsSorted(runs), ['0610.17_strg04m-00189', '0700.00_strg04os-00007']);
    const f189 = join(runs, '0610.17_strg04m-00189'), f007 = join(runs, '0700.00_strg04os-00007');
    assert.ok(readFileSync(join(f189, 'demo.lmp')).equals(g.bufs[F189]), 'demo.lmp is a byte copy of the source');
    assert.ok(readFileSync(join(f007, 'demo.lmp')).equals(g.bufs[O007]), 'demo.lmp is a byte copy of the source');
    const rj = readJson(join(f189, 'run.json'));
    assert.deepEqual(rj, {
      source: 'strg/strg04/strg04m-00189.lmp', file: F189, intended: 'm', sha1: sha1hex(g.bufs[F189]),
      recorded: REC, time: '6:10.17', timeTics: 12956, kills: '224/224', items: '43/114', secrets: '3/3',
      category: 'UV Max', satisfied: ['m'], analysis: parseAnalysis(ANALYSIS_189), port: DEFAULT_PORT,
      traceBuild: 'run-trace abc1234', tags: [],
    });
    assert.deepEqual(Object.keys(rj), RUN_KEYS);
    const os = readJson(join(f007, 'run.json'));
    assert.equal(os.intended, 'os');
    assert.deepEqual(os.satisfied, ['o', 'os']);
    assert.equal(os.analysis.nomonsters, 1);
    assert.equal(readFileSync(join(f189, 'trace.csv'), 'utf8'), FINISH_TRACE);
    assert.equal(readFileSync(join(f007, 'trace.csv'), 'utf8'), FINISH_TRACE);
  });

  test('processDemos traces every unfinished demo into the flat attempts.csv', async (t) => {
    const g = givenMap(t);
    await run(g, g.paths, { jobs: 2 });
    const att = join(mapDir(g.sb), 'attempts.csv');
    assert.equal(firstLine(att), ATTEMPT_COLUMNS.join(','));
    assert.deepEqual(readCsv(att), [
      { file: S002, intended: 'm', sha1: sha1hex(g.bufs[S002]), endTic: '99', endTime: '0:02.86',
        endSector: '12', health: '50', cause: 'reset', kills: '5', items: '2', secrets: '1',
        deathTic: '', killer: '', inflictor: '', damage: '', endX: '0', endY: '0', deathX: '', deathY: '', milestones: '' },
      { file: A100, intended: 'm', sha1: sha1hex(g.bufs[A100]), endTic: '399', endTime: '0:11.43',
        endSector: '12', health: '0', cause: 'death', kills: '5', items: '2', secrets: '1',
        deathTic: '', killer: '', inflictor: '', damage: '', endX: '0', endY: '0', deathX: '', deathY: '', milestones: '' },
    ]);
    const traces = walk(g.sb.paths.runs).filter(p => basename(p) === 'trace.csv' && !p.includes('/runs/'));
    assert.deepEqual(traces, []);
    assert.deepEqual(readdirSync(g.tmp), []);
  });

  test('processDemos keeps each attempt\'s trace gzipped in attempts/<stem>.csv.gz; short ones and finishes get none',
    async (t) => {
      const { gunzipSync } = await import('node:zlib');
      const g = givenMap(t);
      const res = await run(g, g.paths, { jobs: 2 });
      const status = Object.fromEntries(res.outcomes.map(o => [o.file, o.status]));
      const attDir = join(mapDir(g.sb), 'attempts');
      const kept = existsSync(attDir) ? readdirSync(attDir).sort() : [];
      const want = Object.entries(status).filter(([, st]) => st === 'attempt').map(([f]) => f.replace(/\.lmp$/, '.csv.gz')).sort();
      assert.ok(want.length >= 1, JSON.stringify(status));
      assert.deepEqual(kept.filter(f => !f.endsWith('.detail.csv.gz')), want);
      const text = gunzipSync(readFileSync(join(attDir, want[0]))).toString('utf8');
      const textLines = text.split(/\r?\n/);
      assert.match(textLines[0], /^tic,type,/);
      assert.ok(textLines.filter(Boolean).length > 1);
    });

  test('both traces are written by every replay and kept (user, 2026-12-06): the event log and the detail trace, gzipped',
    async (t) => {
      const { gunzipSync } = await import('node:zlib');
      const g = givenMap(t);
      const res = await run(g, g.paths, { jobs: 2 });
      // every replay asked for the detail trace in its own file
      for (const l of g.fake.launches()) {
        const i = l.args.indexOf('-trace_detail');
        assert.ok(i >= 0, JSON.stringify(l.args));
        assert.equal(l.args[i + 1], 'trace-detail.csv');
      }
      // finished runs: trace-detail.csv.gz next to trace.csv
      const f189 = join(mapDir(g.sb), 'runs', '0610.17_strg04m-00189');
      assert.equal(gunzipSync(readFileSync(join(f189, 'trace-detail.csv.gz'))).toString('latin1'), `detail of ${FINISH_TRACE}`);
      // attempts: attempts/<stem>.detail.csv.gz next to <stem>.csv.gz
      const status = Object.fromEntries(res.outcomes.map(o => [o.file, o.status]));
      const attDir = join(mapDir(g.sb), 'attempts');
      const attempts = Object.entries(status).filter(([, st]) => st === 'attempt').map(([f]) => f.replace(/\.lmp$/, ''));
      assert.deepEqual(readdirSync(attDir).filter(f => f.endsWith('.detail.csv.gz')).sort(), attempts.map(s => `${s}.detail.csv.gz`).sort());
      const att = gunzipSync(readFileSync(join(attDir, `${attempts[0]}.detail.csv.gz`))).toString('latin1');
      assert.match(att, /^detail of tic,type,/);
    });

  test("processDemos writes every view's category.json, pb.json and progress.csv", async (t) => {
    const g = givenMap(t);
    await run(g, g.paths, { jobs: 2 });
    for (const [view, code] of [['strg04', ''], ['strg04m', 'm'], ['strg04o', 'o'], ['strg04os', 'os']]) {
      const p = join(viewDir(g.sb, view), 'category.json');
      assert.ok(existsSync(p), `missing ${shortPath(p)}`);
      assert.equal(readFileSync(p, 'utf8'), defaultText(code), `${view}/category.json`);
    }
    assert.deepEqual(pbJson(g.sb, 'strg04'), g.PB189);
    assert.deepEqual(pbJson(g.sb, 'strg04m'), g.PB189);
    assert.deepEqual(pbJson(g.sb, 'strg04o'), g.PB007);
    assert.deepEqual(pbJson(g.sb, 'strg04os'), g.PB007);
    for (const v of VIEWS4) {
      assert.equal(firstLine(join(viewDir(g.sb, v), 'analysis', 'progress.csv')), PROGRESS_COLUMNS.join(','));
    }
    assert.deepEqual(progress(g.sb, 'strg04'), [day('1', '1', '1.000', '6:10.17', '6:10.17')]);
    // 100 is counted, 2 is under the 350-tic cutoff
    assert.deepEqual(progress(g.sb, 'strg04m'), [day('2', '1', '0.500', '6:10.17', '6:10.17')]);
    assert.deepEqual(progress(g.sb, 'strg04o'), [day('1', '1', '1.000', '7:00.00', '7:00.00')]);
    assert.deepEqual(progress(g.sb, 'strg04os'), [day('1', '1', '1.000', '7:00.00', '7:00.00')]);
  });

  test('processDemos reports what each finish counts for and the views where it set a PB', async (t) => {
    const g = givenMap(t);
    const res = await run(g, g.paths, { jobs: 2 });
    assert.deepEqual(res.maps, [MAP]);
    assert.equal(res.failed, false);
    assert.equal(res.outcomes.length, 4);
    const [o189, o100, o007, o002] = res.outcomes;
    const KEYS = ['file', 'path', 'dir', 'status', 'failed', 'time', 'timeTics', 'category', 'intended', 'counts',
      'newPb', 'run', 'sha1'];
    assert.deepEqual(pick(o189, KEYS), {
      file: F189, path: g.demo(F189), dir: MAP, status: 'finished', failed: false, time: '6:10.17', timeTics: 12956,
      category: 'UV Max', intended: 'm', counts: ['', 'm'], newPb: ['strg04m', 'strg04'],
      run: 'runs/0610.17_strg04m-00189', sha1: sha1hex(g.bufs[F189]),
    });
    assert.equal(o007.status, 'finished');
    assert.equal(o007.intended, 'os');
    assert.deepEqual(o007.counts, ['o', 'os']);
    assert.deepEqual(o007.newPb, ['strg04os', 'strg04o']);
    assert.equal(o100.status, 'attempt');
    assert.equal(o100.endTime, '0:11.43');
    assert.equal(o100.endSector, 12);
    assert.equal(o100.health, 0);
    assert.equal(o100.cause, 'death');
    assert.equal(o002.status, 'short');
    assert.equal(o002.time, formatTics(100));
    assert.deepEqual(res.outcomes.map(reportLine), [
      'strg04m-00189.lmp  finished 6:10.17  NEW PB: strg04m, strg04',
      'strg04m-00100.lmp  attempt  ended 0:11.43  sector 12  hp 0  death',
      'strg04os-00007.lmp  finished 7:00.00  NEW PB: strg04os, strg04o',
      'strg04m-00002.lmp  short 0:02.86',
    ]);
  });

  // BL12 AC3: the run folder comes from the name as written
  test('processDemos names the run of a demo without a number after its name', async (t) => {
    const name = 'strg04m.lmp';
    const buf = demoBuf({ tics: 400 });
    const ctx = setup(t, { [name]: { buf } });
    useFake(t, ctx.sb, { [name]: FINISH() });
    const res = await run(ctx, [ctx.demo(name)]);
    assert.deepEqual(lsSorted(join(mapDir(ctx.sb), 'runs')), ['0610.17_strg04m']);
    const rows = readCsv(join(mapDir(ctx.sb), 'index.csv'));
    assert.equal(rows.length, 1);
    assert.ok(!('number' in rows[0]), 'no number column');
    assert.equal(rows[0].file, 'strg04m.lmp');
    const pb = pbJson(ctx.sb, 'strg04m');
    assert.equal(pb.pb, 'runs/0610.17_strg04m');
    assert.equal(pb.file, 'strg04m.lmp');
    assert.ok(!('number' in pb), 'no number in pb.json');
    assert.equal(res.outcomes[0].run, 'runs/0610.17_strg04m');
  });

  test('processDemos lower-cases folder names of an upper-case demo file', async (t) => {
    const name = 'STRG04M-00189.LMP';
    const ctx = setup(t, { [name]: { buf: demoBuf({ tics: 400 }) } });
    useFake(t, ctx.sb, { [name]: FINISH() });
    const res = await run(ctx, [ctx.demo(name)]);
    // readdirSync, not existsSync: the file system may not care about case (Windows)
    assert.deepEqual(readdirSync(ctx.sb.paths.runs), ['strg']);
    assert.deepEqual(readdirSync(join(ctx.sb.paths.runs, 'strg')), ['strg04']);
    assert.deepEqual(lsSorted(join(mapDir(ctx.sb), 'runs')), ['0610.17_strg04m-00189']);
    const rows = readCsv(join(mapDir(ctx.sb), 'index.csv'));
    assert.equal(rows[0].file, 'STRG04M-00189.LMP');
    assert.equal(rows[0].intended, 'm');
    assert.equal(res.outcomes[0].dir, MAP);
  });

  test('processDemos writes each touched map and lists them in first-seen order', async (t) => {
    const N5 = 'strg05-00001.lmp';
    const ctx = setup(t, { [F189]: { buf: demoBuf({ tics: 400 }) } });
    const p5 = ctx.put(N5, { buf: demoBuf({ tics: 400, map: 5 }), dir: 'strg/strg05' });
    useFake(t, ctx.sb, { [N5]: FINISH({ time: '5:00.00', map: 'MAP05' }), [F189]: FINISH() });
    const m3 = mapDir(ctx.sb, 'strg03');
    mkdirSync(join(m3, 'strg03m'), { recursive: true });
    writeFileSync(join(m3, 'index.csv'), INDEX_COLUMNS.join(',') + '\n');
    writeFileSync(join(m3, 'strg03m', 'category.json'), defaultText('m', 'strg03'));
    ageAll(m3, T0 - 2 * DAY);
    const before3 = snapshot(m3);
    const res = await run(ctx, [p5, ctx.demo(F189)]);
    assert.deepEqual(res.maps, ['strg/strg05', 'strg/strg04']);
    sameFiles(before3, snapshot(m3), 'strg03/');
    const m5 = mapDir(ctx.sb, 'strg05');
    const rows = readCsv(join(m5, 'index.csv'));
    assert.equal(rows.length, 1);
    assert.equal(rows[0].intended, '');
    assert.equal(rows[0].satisfied, 'm');
    assert.equal(firstLine(join(m5, 'attempts.csv')), ATTEMPT_COLUMNS.join(','));
    assert.deepEqual(readCsv(join(m5, 'attempts.csv')), []);
    assert.deepEqual(lsSorted(m5), ['attempts.csv', 'index.csv', 'runs', 'strg05', 'strg05m']);
    assert.equal(readFileSync(join(m5, 'strg05', 'category.json'), 'utf8'), defaultText('', 'strg05'));
    assert.equal(readFileSync(join(m5, 'strg05m', 'category.json'), 'utf8'), defaultText('m', 'strg05'));
    assert.deepEqual(lsSorted(join(m5, 'runs')), ['0500.00_strg05-00001']);
    assert.deepEqual(res.outcomes[0].newPb, ['strg05', 'strg05m']);
  });

  test('processDemos replays with the trace build in its own work folder', async (t) => {
    const ctx = setup(t, { [F189]: { buf: demoBuf() } });
    const fake = useFake(t, ctx.sb, { [F189]: FINISH() });
    const res = await run(ctx, [ctx.demo(F189)]);
    const l = fake.launches();
    assert.equal(l.length, 1);
    assert.equal(l[0].demo, F189);
    assert.ok(l[0].args.includes('-trace'), '-trace is passed');
    assert.equal(valueAfter(l[0].args, '-fastdemo'), ctx.demo(F189));
    for (const flag of ['-config', '-data', '-save']) {
      assert.ok(inside(l[0].cwd, valueAfter(l[0].args, flag)), `${flag} inside the work folder`);
    }
    assert.ok(basename(l[0].cwd).startsWith('dra-play-'), `work folder ${l[0].cwd}`);
    assert.equal(existsSync(l[0].cwd), false, 'work folder removed');
    assert.equal(res.outcomes[0].status, 'finished', 'only the trace exe can finish');
    assert.deepEqual(readdirSync(ctx.tmp), []);
  });

  test('processDemos of an empty list returns no outcomes and no maps', async (t) => {
    const ctx = setup(t);
    useFake(t, ctx.sb, {});
    assert.deepEqual(await run(ctx, []), { outcomes: [], maps: [], failed: false, warnings: [] });
    assert.deepEqual(readdirSync(ctx.sb.paths.data), []);
  });
});

// ---- AC14 ----
const NEW_MTIME = T0 - 30 * 60_000; // same UTC day as the first run's demos

describe('processDemos: views of a touched map (BL11 AC14)', () => {
  test('a faster run satisfying m and t becomes the PB of m, speed and the new t view', async (t) => {
    const g = await afterFirst(t);
    const md = mapDir(g.sb);
    const oldRows = readCsv(join(md, 'index.csv'));
    const before = snapshot(g.sb.paths.runs);
    const buf = demoBuf({ tics: 403 });
    const p200 = g.put(F200, { buf, mtimeMs: NEW_MTIME });
    g.fake.set({ [F200]: FINISH({ time: '6:05.00', analysis: TYSON }) });
    const res = await run(g, [...g.paths, p200], { jobs: 2 });
    assert.deepEqual(g.fake.launches().map(l => l.demo), [F200]);
    assert.deepEqual(res.outcomes.slice(0, 4).map(o => o.status), ['indexed', 'indexed', 'indexed', 'indexed']);
    const o = res.outcomes[4];
    assert.equal(o.status, 'finished');
    assert.deepEqual(o.counts, ['', 'm', 't']);
    assert.deepEqual(o.newPb, ['strg04m', 'strg04', 'strg04t']);
    assert.equal(reportLine(o), 'strg04m-00200.lmp  finished 6:05.00  NEW PB: strg04m, strg04, strg04t');
    assert.deepEqual(lsSorted(md), [...MAP_LIST4, 'strg04t']);
    assert.equal(readFileSync(join(viewDir(g.sb, 'strg04t'), 'category.json'), 'utf8'), defaultText('t'));
    const PB200 = { pb: 'runs/0605.00_strg04m-00200', file: F200, sha1: sha1hex(buf), time: '6:05.00',
      timeTics: 12775 };
    for (const v of ['strg04', 'strg04m', 'strg04t']) assert.deepEqual(pbJson(g.sb, v), PB200, `${v} pb.json`);
    assert.deepEqual(pbJson(g.sb, 'strg04o'), g.PB007);
    assert.deepEqual(pbJson(g.sb, 'strg04os'), g.PB007);
    const rows = readCsv(join(md, 'index.csv'));
    assert.deepEqual(rows.map(r => r.file), [S002, A100, F189, O007, F200]);
    assert.deepEqual(rows.filter(r => r.file !== F200), oldRows);
    assert.deepEqual(progress(g.sb, 'strg04m'), [day('3', '2', '0.667', '6:05.00', '6:05.00')]);
    assert.deepEqual(progress(g.sb, 'strg04'), [day('2', '2', '1.000', '6:05.00', '6:05.00')]);
    assert.deepEqual(progress(g.sb, 'strg04t'), [day('1', '1', '1.000', '6:05.00', '6:05.00')]);
    const keep = k => k.startsWith(`${MAP}/runs/0610.17_strg04m-00189/`) || k.startsWith(`${MAP}/runs/0700.00_strg04os-00007/`)
      || k === `${MAP}/attempts.csv` || VIEWS4.some(v => k === `${MAP}/${v}/category.json`);
    assert.equal(only(before, keep).size, 13, 'snapshot covers both old runs (four files each), attempts.csv and four category.json');
    sameFiles(only(before, keep), only(snapshot(g.sb.paths.runs), keep), 'unchanged files');
    assert.deepEqual(res.maps, [MAP]);
  });

  test('a run that missed its intended category counts as speed only', async (t) => {
    const g = await afterFirst(t);
    const name = 'strg04m-00079.lmp';
    const p = g.put(name, { buf: demoBuf({ tics: 404 }), mtimeMs: NEW_MTIME });
    g.fake.set({ [name]: FINISH({ time: '6:00.00', kills: '221/224', analysis: SPEED_ONLY }) });
    const res = await run(g, [...g.paths, p], { jobs: 2 });
    const o = res.outcomes[4];
    assert.deepEqual(o.counts, ['']);
    assert.deepEqual(o.newPb, ['strg04']);
    assert.equal(reportLine(o), 'strg04m-00079.lmp  finished 6:00.00  (recorded as m, counts as speed only)  NEW PB: strg04');
    const row = readCsv(join(mapDir(g.sb), 'index.csv')).find(r => r.file === 'strg04m-00079.lmp');
    assert.ok(row, 'row 79 indexed');
    assert.equal(row.category, 'UV Speed');
    assert.equal(row.satisfied, '');
    assert.ok(lsSorted(join(mapDir(g.sb), 'runs')).includes('0600.00_strg04m-00079'), 'run folder for 79');
    assert.equal(pbJson(g.sb, 'strg04').pb, 'runs/0600.00_strg04m-00079');
    assert.deepEqual(pbJson(g.sb, 'strg04m'), g.PB189);
    // a finished m-intended demo is an m attempt
    assert.deepEqual(progress(g.sb, 'strg04m'), [day('3', '1', '0.333', '6:10.17', '6:10.17')]);
    assert.deepEqual(progress(g.sb, 'strg04'), [day('2', '2', '1.000', '6:00.00', '6:00.00')]);
    assert.deepEqual(lsSorted(mapDir(g.sb)), MAP_LIST4);
  });

  test('a finished run that counts for nothing gets its run folder and sets no PB', async (t) => {
    const g = await afterFirst(t);
    const name = 'strg04m-00090.lmp';
    const p = g.put(name, { buf: demoBuf({ tics: 405 }), mtimeMs: NEW_MTIME });
    g.fake.set({ [name]: FINISH({ time: '5:00.00', analysis: OTHER }) });
    const res = await run(g, [...g.paths, p], { jobs: 2 });
    const o = res.outcomes[4];
    assert.deepEqual(o.counts, []);
    assert.deepEqual(o.newPb, []);
    assert.equal(reportLine(o), 'strg04m-00090.lmp  finished 5:00.00  (recorded as m, counts as nothing)');
    assert.ok(lsSorted(join(mapDir(g.sb), 'runs')).includes('0500.00_strg04m-00090'), 'run folder for 90');
    const row = readCsv(join(mapDir(g.sb), 'index.csv')).find(r => r.file === 'strg04m-00090.lmp');
    assert.ok(row, 'row 90 indexed');
    assert.equal(row.category, 'Other');
    assert.equal(row.satisfied, '');
    assert.deepEqual(pbJson(g.sb, 'strg04'), g.PB189);
    assert.deepEqual(pbJson(g.sb, 'strg04m'), g.PB189);
    assert.deepEqual(pbJson(g.sb, 'strg04o'), g.PB007);
    assert.deepEqual(pbJson(g.sb, 'strg04os'), g.PB007);
    assert.deepEqual(lsSorted(mapDir(g.sb)), MAP_LIST4);
    assert.deepEqual(progress(g.sb, 'strg04m'), [day('3', '1', '0.333', '6:10.17', '6:10.17')]);
  });

  test('processDemos recomputes every view of the touched map from the whole index', async (t) => {
    const g = await afterFirst(t);
    const md = mapDir(g.sb);
    const oldAttempts = readCsv(join(md, 'attempts.csv'));
    writeFileSync(join(viewDir(g.sb, 'strg04o'), 'analysis', 'pb.json'), '{"pb":null}\n');
    writeFileSync(join(viewDir(g.sb, 'strg04o'), 'analysis', 'progress.csv'), PROGRESS_COLUMNS.join(',') + '\n');
    writeFileSync(join(viewDir(g.sb, 'strg04m'), 'analysis', 'pb.json'), '{}');
    const name = 'strg04o-00100.lmp';
    const p = g.put(name, { buf: demoBuf({ tics: 406 }), mtimeMs: NEW_MTIME });
    g.fake.set({ [name]: ATTEMPT() });
    const res = await run(g, [...g.paths, p], { jobs: 2 });
    assert.equal(res.outcomes[4].status, 'attempt');
    assert.deepEqual(pbJson(g.sb, 'strg04o'), g.PB007);
    assert.deepEqual(progress(g.sb, 'strg04o'), [day('2', '1', '0.500', '7:00.00', '7:00.00')]);
    assert.deepEqual(pbJson(g.sb, 'strg04m'), g.PB189);
    assert.deepEqual(progress(g.sb, 'strg04os'), [day('1', '1', '1.000', '7:00.00', '7:00.00')]);
    const att = readCsv(join(md, 'attempts.csv'));
    assert.deepEqual(att.map(r => [r.intended, r.file]),
      [['m', S002], ['m', A100], ['o', 'strg04o-00100.lmp']]);
    assert.deepEqual(att.slice(0, 2), oldAttempts);
    assert.deepEqual(lsSorted(md), MAP_LIST4);
  });

  test('an existing category.json is used as written and a missing one is written once', async (t) => {
    const g = givenMap(t);
    const own = JSON.stringify({ ...defaultCategory({ wad: 'strg', mapFolder: 'strg04', map: 'MAP04', code: 'm' }),
      name: 'my max', attemptMinTics: 1000 }, null, 4) + '\n';
    const mCat = join(viewDir(g.sb, 'strg04m'), 'category.json');
    const pCat = join(viewDir(g.sb, 'strg04p'), 'category.json');
    mkdirSync(dirname(mCat), { recursive: true });
    mkdirSync(dirname(pCat), { recursive: true });
    writeFileSync(mCat, own);
    writeFileSync(pCat, defaultText('p'));
    ageAll(g.sb.paths.data, T0 - 2 * DAY);
    const beforeP = snapshot(viewDir(g.sb, 'strg04p'));
    const mMtime = statSync(mCat).mtimeMs;

    const res1 = await run(g, g.paths, { jobs: 2 });
    assert.deepEqual(res1.warnings, []);
    assert.equal(readFileSync(mCat, 'utf8'), own);
    assert.equal(statSync(mCat).mtimeMs, mMtime);
    assert.equal(res1.outcomes[1].status, 'short');
    assert.equal(res1.outcomes[1].time, formatTics(401));
    assert.deepEqual(files(join(mapDir(g.sb), 'attempts.csv')), [S002, A100]);
    assert.deepEqual(progress(g.sb, 'strg04m'), [day('1', '1', '1.000', '6:10.17', '6:10.17')]);
    assert.deepEqual(walk(viewDir(g.sb, 'strg04p')), ['category.json']);
    sameFiles(beforeP, snapshot(viewDir(g.sb, 'strg04p')), 'strg04p/');
    for (const [v, code] of [['strg04', ''], ['strg04o', 'o'], ['strg04os', 'os']]) {
      assert.equal(readFileSync(join(viewDir(g.sb, v), 'category.json'), 'utf8'), defaultText(code), `${v}/category.json`);
    }

    ageAll(g.sb.paths.data, T0 - DAY);
    const isCat = k => k.endsWith('/category.json');
    const before2 = only(snapshot(mapDir(g.sb)), isCat);
    assert.equal(before2.size, 5, 'five category.json files');
    const name = 'strg04m-00101.lmp';
    const p = g.put(name, { buf: demoBuf({ tics: 407 }), mtimeMs: NEW_MTIME });
    g.fake.set({ [name]: ATTEMPT() });
    g.fake.clear();
    const res2 = await run(g, [...g.paths, p], { jobs: 2 });
    assert.equal(res2.outcomes[4].status, 'short');
    assert.deepEqual(res2.warnings, []);
    sameFiles(before2, only(snapshot(mapDir(g.sb)), isCat), 'category.json files');
  });

  test('only the batch\'s final PB is reported as a new PB', async (t) => {
    const ctx = setup(t, { [F201]: { buf: demoBuf({ tics: 410 }) }, [F200]: { buf: demoBuf({ tics: 403 }) } });
    useFake(t, ctx.sb, { [F201]: FINISH({ time: '6:20.00' }), [F200]: FINISH({ time: '6:05.00' }) });
    const res = await run(ctx, [ctx.demo(F201), ctx.demo(F200)], { jobs: 2 });
    const [o201, o200] = res.outcomes;
    assert.deepEqual(o201.newPb, []);
    assert.equal(reportLine(o201), 'strg04m-00201.lmp  finished 6:20.00');
    assert.deepEqual(o200.newPb, ['strg04m', 'strg04']);
    assert.equal(pbJson(ctx.sb, 'strg04m').file, F200);
  });
});

// ---- AC15 ----
describe('processDemos: unchanged guarantees (BL11 AC15)', () => {
  test('processDemos rerun on the same list replays nothing and rewrites nothing', async (t) => {
    const g = await afterFirst(t);
    const before = snapshot(g.sb.paths.runs);
    assert.ok(before.has('strg/strg04/index.csv') && before.has('strg/strg04/strg04m/analysis/pb.json'),
      'the first run wrote the map level');
    const res = await run(g, g.paths, { jobs: 2 });
    assert.equal(res.outcomes.length, 4);
    for (const o of res.outcomes) {
      assert.equal(o.status, 'indexed', `${o.file}: ${o.status}`);
      assert.equal(o.failed, false);
      assert.ok(reportLine(o).endsWith('already indexed'), reportLine(o));
    }
    assert.equal(res.failed, false);
    assert.deepEqual(g.fake.launches(), []);
    assert.deepEqual(res.maps, []);
    sameFiles(before, snapshot(g.sb.paths.runs), 'data/');
  });

  test('processDemos replays a demo once when the list repeats it under another path', async (t) => {
    const buf = demoBuf();
    const ctx = setup(t, { [F189]: { buf } });
    const copy = outsideDemo(ctx, F189, buf);
    const fake = useFake(t, ctx.sb, { [F189]: FINISH() });
    const res = await run(ctx, [ctx.demo(F189), copy]);
    assert.equal(fake.launches().length, 1);
    assert.deepEqual(res.outcomes.map(o => o.status), ['finished', 'indexed']);
    const rows = readCsv(join(mapDir(ctx.sb), 'index.csv'));
    assert.equal(rows.length, 1);
    assert.equal(rows[0].source, 'strg/strg04/strg04m-00189.lmp');
    assert.deepEqual(lsSorted(join(mapDir(ctx.sb), 'runs')), ['0610.17_strg04m-00189']);
  });

  test('processDemos records an absolute source for a demo outside the demo dir', async (t) => {
    const buf = demoBuf();
    const ctx = setup(t);
    mkdirSync(join(ctx.sb.paths.demos, 'strg', 'strg04'), { recursive: true });
    const outside = join(ctx.sb.root, 'elsewhere', F189);
    mkdirSync(dirname(outside), { recursive: true });
    writeFileSync(outside, buf);
    setMtime(outside, T0 - HOUR);
    useFake(t, ctx.sb, { [F189]: FINISH() });
    const res = await run(ctx, [outside]);
    assert.equal(res.outcomes[0].status, 'finished');
    const rows = readCsv(join(mapDir(ctx.sb), 'index.csv'));
    assert.equal(rows.length, 1);
    assert.equal(normalize(rows[0].source), normalize(outside));
    const rj = readJson(join(mapDir(ctx.sb), 'runs', '0610.17_strg04m-00189', 'run.json'));
    assert.equal(normalize(rj.source), normalize(outside));
  });

  const givenRecording = (t) => {
    const ctx = setup(t, {
      [R300]: { buf: demoBuf({ marker: false, footer: false }), mtimeMs: T0 - 10_000 },
      [T301]: { buf: demoBuf({ tics: 410, marker: false, footer: false }) },
    });
    const fake = useFake(t, ctx.sb, {});
    return { ...ctx, fake };
  };

  test('processDemos skips a demo that is still being recorded and reports an old truncated one incomplete', async (t) => {
    const ctx = givenRecording(t);
    const res = await run(ctx, [ctx.demo(R300), ctx.demo(T301)]);
    assert.deepEqual(ctx.fake.launches(), []);
    const [r, tr] = res.outcomes;
    assert.equal(r.status, 'recording');
    assert.equal(r.failed, false);
    assert.ok(reportLine(r).endsWith('still recording'), reportLine(r));
    assert.equal(tr.status, 'incomplete');
    assert.equal(tr.failed, false);
    assert.deepEqual(readdirSync(ctx.sb.paths.data), []);
    assert.deepEqual(res.maps, []);
    assert.equal(res.failed, false);
  });

  test('processDemos picks up the demo once its recording has finished', async (t) => {
    const ctx = givenRecording(t);
    await run(ctx, [ctx.demo(R300), ctx.demo(T301)]);
    ctx.put(R300, { buf: demoBuf(), mtimeMs: T0 + 100_000 });
    ctx.fake.set({ [R300]: FINISH({ time: '6:20.00' }) });
    ctx.fake.clear();
    const res = await run(ctx, [ctx.demo(R300), ctx.demo(T301)], { now: T0 + 120_000 });
    assert.deepEqual(ctx.fake.launches().map(l => l.demo), [R300]);
    assert.deepEqual(res.outcomes.map(o => o.status), ['finished', 'incomplete']);
    const rows = readCsv(join(mapDir(ctx.sb), 'index.csv'));
    assert.deepEqual(rows.map(r => r.file), [R300]);
    assert.equal(rows[0].finished, 'true');
    assert.equal(rows[0].error, '');
    assert.ok(existsSync(join(mapDir(ctx.sb), 'runs', '0620.00_strg04m-00300')), 'run folder for 300');
  });

  test('processDemos indexes an unreadable demo with its error in its folder', async (t) => {
    const b50 = demoBuf({ tics: 400 }), b51 = demoBuf({ tics: 401 });
    b50[0] = 255;
    b51[0] = 255;
    const N51 = 'STRG04-00051.LMP';
    const ctx = setup(t, { [V050]: { buf: b50 }, [N51]: { buf: b51 } });
    const fake = useFake(t, ctx.sb, {});
    const res1 = await run(ctx, [ctx.demo(V050), ctx.demo(N51)]);
    assert.deepEqual(fake.launches(), []);
    for (const o of res1.outcomes) {
      assert.equal(o.status, 'error', `${o.file}: ${o.status} ${o.message}`);
      assert.equal(o.failed, false);
      assert.equal(o.message, 'unsupported demo version 255');
      assert.equal(o.dir, MAP);
    }
    // BL12 AC12: error rows create no views
    assert.deepEqual(walk(ctx.sb.paths.runs).sort(), ['attempts.csv', 'index.csv'].map(f => `${MAP}/${f}`));
    const rows = readCsv(join(mapDir(ctx.sb), 'index.csv'));
    const KEYS = ['intended', 'file', 'sha1', 'tics', 'finished', 'error'];
    assert.deepEqual(rows.map(r => pick(r, KEYS)), [
      { intended: '', file: N51, sha1: sha1hex(b51), tics: '', finished: '',
        error: 'unsupported demo version 255' },
      { intended: 'm', file: V050, sha1: sha1hex(b50), tics: '', finished: '',
        error: 'unsupported demo version 255' },
    ]);
    assert.deepEqual(readCsv(join(mapDir(ctx.sb), 'attempts.csv')), []);
    const res2 = await run(ctx, [ctx.demo(V050), ctx.demo(N51)]);
    assert.deepEqual(fake.launches(), []);
    assert.deepEqual(res2.outcomes.map(o => o.status), ['indexed', 'indexed']);
  });

  // BL12 AC9: 'reports an unreadable demo with no matching demo folder…' is replaced by 'an unreadable demo outside
  // the demo dir…' (processDemos: the folder is the map); in its folder that demo is now indexed with its error.

  test('processDemos reports an unknown WAD outside the demo dir as failed and retries it', async (t) => {
    const buf = demoBuf({ cmdline: '-iwad "DOOM2.WAD" -file "mystery.wad" ' });
    const ctx = setup(t, {}, { wads: { 'mystery.wad': '' } });
    const M060 = 'mystery04m-00060.lmp';   // BL18: named after its WAD (a strg name would contradict the known mystery WAD)
    const u060 = outsideDemo(ctx, M060, buf);
    const fake = useFake(t, ctx.sb, { [M060]: FINISH({ time: '5:00.00' }) });
    const res1 = await run(ctx, [u060]);
    const o = res1.outcomes[0];
    assert.equal(o.status, 'error');
    assert.equal(o.failed, true);
    assert.ok(String(o.message).includes('mystery'), o.message);
    assert.equal(res1.failed, true);
    assert.deepEqual(fake.launches(), []);
    assert.deepEqual(res1.maps, []);
    assert.deepEqual(readdirSync(ctx.sb.paths.data), []);
    const res2 = await run(ctx, [u060], { registry: REG_MYSTERY });
    assert.equal(res2.outcomes[0].status, 'finished');
    assert.equal(fake.launches().length, 1);
    const md = join(ctx.sb.paths.runs, 'mystery', 'mystery04');
    assert.ok(existsSync(join(md, 'runs', '0500.00_mystery04m-00060', 'run.json')), 'mystery04 run.json');
    assert.equal(readCsv(join(md, 'index.csv')).length, 1);
    assert.deepEqual(res2.maps, ['mystery/mystery04']);
    assert.equal(res2.failed, false);
  });

  test('processDemos reports a failed replay, keeps the good demo and retries the failure', async (t) => {
    const ctx = setup(t, { [F189]: { buf: demoBuf() }, [X008]: { buf: demoBuf({ tics: 403 }) } });
    const fake = useFake(t, ctx.sb, { [F189]: FINISH(), [X008]: FAIL });
    const res1 = await run(ctx, [ctx.demo(X008), ctx.demo(F189)]);
    const o = res1.outcomes[0];
    assert.equal(o.status, 'failed');
    assert.equal(o.failed, true);
    assert.equal(o.message, 'exit 3: boom: bad wad');
    assert.equal(reportLine(o), 'strg04os-00008.lmp  replay failed: exit 3: boom: bad wad');
    assert.equal(res1.failed, true);
    const md = mapDir(ctx.sb);
    assert.deepEqual(files(join(md, 'index.csv')), [F189]);
    assert.deepEqual(lsSorted(join(md, 'runs')), ['0610.17_strg04m-00189']);
    assert.deepEqual(lsSorted(md), ['attempts.csv', 'index.csv', 'runs', 'strg04', 'strg04m']);
    assert.deepEqual(res1.maps, [MAP]);

    fake.set({ [F189]: FINISH(), [X008]: FINISH({ time: '7:10.00', kills: '0/0', analysis: NOMO_100S }) });
    fake.clear();
    const res2 = await run(ctx, [ctx.demo(X008), ctx.demo(F189)]);
    assert.deepEqual(fake.launches().map(l => l.demo), [X008]);
    assert.deepEqual(res2.outcomes.map(x => x.status), ['finished', 'indexed']);
    const r8 = readCsv(join(md, 'index.csv')).find(r => r.file === X008);
    assert.ok(r8, 'row 8 indexed');
    assert.equal(r8.finished, 'true');
    assert.deepEqual(lsSorted(md), ['attempts.csv', 'index.csv', 'runs', 'strg04', 'strg04m', 'strg04o', 'strg04os']);
    assert.equal(res2.failed, false);
  });

  test('processDemos reports a missing WAD file as a failed replay without launching', async (t) => {
    const ctx = setup(t, { [F189]: { buf: demoBuf() } });
    rmSync(join(ctx.sb.paths.wads, 'STRG.wad'));
    const fake = useFake(t, ctx.sb, { [F189]: FINISH() });
    const res = await run(ctx, [ctx.demo(F189)]);
    const o = res.outcomes[0];
    assert.equal(o.status, 'failed');
    assert.equal(o.failed, true);
    assert.match(o.message, /WAD not found: STRG\.wad/i);
    assert.deepEqual(fake.launches(), []);
    assert.deepEqual(readdirSync(ctx.sb.paths.data), []);
    assert.deepEqual(res.maps, []);
  });

  test('processDemos reports a missing or unreadable path as failed and indexes nothing', async (t) => {
    const ctx = setup(t);
    mkdirSync(join(ctx.sb.paths.demos, 'strg', 'strg04'), { recursive: true });
    const missing = ctx.demo('strg04m-00999.lmp');
    const folder = ctx.demo('strg04m-00998.lmp');
    mkdirSync(folder); // a directory: exists but cannot be read as a file
    const fake = useFake(t, ctx.sb, {});
    const res = await run(ctx, [missing, folder]);
    assert.equal(res.outcomes.length, 2);
    for (const o of res.outcomes) {
      assert.equal(o.status, 'error', `${o.file}: ${o.status}`);
      assert.equal(o.failed, true);
      assert.ok(o.message, 'has a message');
    }
    assert.deepEqual(res.outcomes.map(o => o.file), ['strg04m-00999.lmp', 'strg04m-00998.lmp']);
    assert.equal(res.failed, true);
    assert.deepEqual(res.maps, []);
    assert.deepEqual(readdirSync(ctx.sb.paths.data), []);
    assert.deepEqual(fake.launches(), []);
  });

  test('processDemos indexes an unfinished replay whose trace has no tic rows with its error and does not retry it',
    async (t) => {
      const name = 'strg04m-00042.lmp';
      const buf = demoBuf({ tics: 400 });
      const ctx = setup(t, { [name]: { buf } });
      const fake = useFake(t, ctx.sb, { [name]: NO_TIC_ROWS });
      const res1 = await run(ctx, [ctx.demo(name)]);
      const o = res1.outcomes[0];
      assert.equal(o.status, 'error', `${o.status}: ${o.message}`);
      assert.equal(o.failed, false);
      assert.match(String(o.message), /no tic rows/);
      assert.equal(res1.failed, false);
      const rows = readCsv(join(mapDir(ctx.sb), 'index.csv'));
      assert.equal(rows.length, 1);
      assert.equal(rows[0].sha1, sha1hex(buf));
      assert.equal(rows[0].finished, 'false');
      assert.match(rows[0].error, /no tic rows/);
      assert.deepEqual(readCsv(join(mapDir(ctx.sb), 'attempts.csv')), []);
      assert.equal(fake.launches().length, 1);
      fake.clear();
      const res2 = await run(ctx, [ctx.demo(name)]);
      assert.deepEqual(fake.launches(), []);
      assert.equal(res2.outcomes[0].status, 'indexed');
      assert.equal(res2.failed, false);
    });
});

describe('processDemos: safety (BL11 AC15)', () => {
  const OLD_RUN = {
    source: 'C:\\old\\strg04m-00189.lmp', file: 'OLD.lmp', intended: 'o', number: 189,
    recorded: '2026-01-01T00:00:00.000Z', time: '6:10.17', timeTics: 12956, kills: '224/224', items: '43/114',
    secrets: '3/3', category: 'UV Max', satisfied: ['p'], analysis: { stale: 1 }, port: 'dsda-doom 0.29.4',
    traceBuild: 'run-trace 506ee5e', tags: ['x'], note: 'user key',
  };
  const given = (t) => {
    const buf = demoBuf();
    const ctx = setup(t, { [F189]: { buf } });
    const fake = useFake(t, ctx.sb, { [F189]: FINISH() });
    const folder = join(mapDir(ctx.sb), 'runs', '0610.17_strg04m-00189');
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'demo.lmp'), 'old');
    writeFileSync(join(folder, 'trace.csv'), 'old trace\n');
    writeFileSync(join(folder, 'notes.md'), 'my notes\r\n');
    writeFileSync(join(folder, 'run.json'), JSON.stringify(OLD_RUN, null, 1));
    ageAll(ctx.sb.root, T0 - 2 * DAY);
    return { ...ctx, fake, buf, folder };
  };

  test('processDemos rebuilds an existing run folder in place and keeps the user\'s notes and tags', async (t) => {
    const { buf, folder, ...ctx } = given(t);
    const notesBefore = statSync(join(folder, 'notes.md')).mtimeMs;
    await run(ctx, [ctx.demo(F189)]);
    assert.deepEqual(lsSorted(join(mapDir(ctx.sb), 'runs')), ['0610.17_strg04m-00189']);
    assert.ok(readFileSync(join(folder, 'demo.lmp')).equals(buf), 'demo.lmp replaced by the source bytes');
    assert.equal(readFileSync(join(folder, 'trace.csv'), 'utf8'), FINISH_TRACE);
    const rows = readCsv(join(mapDir(ctx.sb), 'index.csv'));
    assert.equal(rows.length, 1);
    const rj = readJson(join(folder, 'run.json'));
    assert.deepEqual(rj, runJson(rows[0], {
      time: '6:10.17', timeTics: 12956, kills: '224/224', items: '43/114', secrets: '3/3', category: 'UV Max',
      analysis: parseAnalysis(ANALYSIS_189),
    }, { traceBuild: 'run-trace abc1234', port: DEFAULT_PORT, existing: OLD_RUN }));
    assert.deepEqual(rj.tags, ['x']);
    assert.equal(rj.note, 'user key');
    assert.equal(rj.sha1, sha1hex(buf));
    assert.equal(rj.source, src(F189));
    assert.deepEqual(Object.keys(rj), [...RUN_KEYS, 'note']);
    assert.equal(readFileSync(join(folder, 'notes.md'), 'utf8'), 'my notes\r\n');
    assert.equal(statSync(join(folder, 'notes.md')).mtimeMs, notesBefore);
  });

  test('regression: a run.json that no longer parses is kept as run.json.bak, not overwritten', async (t) => {
    const { folder, ...ctx } = given(t);
    const broken = '{ "tags": ["mine"], "note": ';
    writeFileSync(join(folder, 'run.json'), broken);
    await run(ctx, [ctx.demo(F189)]);
    assert.equal(readFileSync(join(folder, 'run.json.bak'), 'utf8'), broken);
    assert.equal(typeof readJson(join(folder, 'run.json')).sha1, 'string');
  });

  test('regression: a second broken run.json does not replace the first backup', async (t) => {
    const { folder, ...ctx } = given(t);
    writeFileSync(join(folder, 'run.json.bak'), 'first backup');
    writeFileSync(join(folder, 'run.json'), '{ nope');
    await run(ctx, [ctx.demo(F189)]);
    assert.equal(readFileSync(join(folder, 'run.json.bak'), 'utf8'), 'first backup');
    assert.equal(readFileSync(join(folder, 'run.json.bak2'), 'utf8'), '{ nope');
  });

  test('processDemos writes nothing outside the map folder and never touches the source demo', async (t) => {
    const { fake, buf, ...ctx } = given(t);
    const skip = rel => rel.startsWith('fake-dsda/') || rel.startsWith('tmp/');
    const before = snapshot(ctx.sb.root, skip);
    const srcPath = ctx.demo(F189);
    const srcMtime = statSync(srcPath).mtimeMs;
    const res = await run(ctx, [srcPath]);
    assert.equal(res.outcomes[0].status, 'finished');
    assert.ok(readFileSync(srcPath).equals(buf), 'source demo bytes unchanged');
    assert.equal(statSync(srcPath).mtimeMs, srcMtime);
    const after = snapshot(ctx.sb.root, skip);
    const own = 'data/runs/strg/strg04/';
    const outside = k => !k.startsWith(own);
    sameFiles(only(before, outside), only(after, outside), 'files outside the map folder');
    const added = [...after.keys()].filter(k => !before.has(k));
    assert.deepEqual(added.filter(outside), []);
    assert.ok(added.includes('data/runs/strg/strg04/runs/0610.17_strg04m-00189/run.json')
      || after.has('data/runs/strg/strg04/runs/0610.17_strg04m-00189/run.json'), 'run.json at the map level');
    assert.ok(added.includes('data/runs/strg/strg04/strg04m/analysis/pb.json'), `added: ${added.join(', ')}`);
    assert.deepEqual(readdirSync(ctx.tmp), []);
    const l = fake.launches();
    assert.ok(l.length >= 1, 'replayed');
    for (const x of l) assert.equal(existsSync(x.cwd), false, `work dir ${x.cwd} removed`);
  });
});

// ---- BL12 AC5-AC7 ----
const sortedBy = (rows, key) => [...rows].sort((a, b) => (a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0));

// BL15 (d): the flaky "rebuilds an existing run folder in place". On Windows a rename onto a file fails with EPERM while
// another process holds that file open without delete sharing, as a virus scanner or indexer does for a moment after a
// file is written; the test's run folder is written just before processDemos replaces its files by rename.
// holdOpen(path, ms): another process opens path that way for ms; resolves (to a promise of the release) once it is
// held; to { error } when pwsh starts but exits without holding it (e.g. the file is busy under load: this used to
// leave the promise pending, and the test run hung with no timeout); to null without pwsh.

describe('regression: renames retried while another process holds the file (BL15 d)', () => {
  const eperm = () => Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' });

  test('renameRetry retries a transient EPERM / EACCES / EBUSY and then renames', async () => {
    const { renameRetry } = await loadRun();
    const calls = [];
    const errs = [eperm(), Object.assign(new Error('busy'), { code: 'EBUSY' }), Object.assign(new Error('acc'), { code: 'EACCES' })];
    renameRetry('a.tmp', 'a', { waitMs: 1, rename: (from, to) => { calls.push([from, to]); if (errs.length) throw errs.shift(); } });
    assert.equal(calls.length, 4);
    assert.deepEqual(calls.at(-1), ['a.tmp', 'a']);
  });

  test('renameRetry throws any other error at once, and a lasting EPERM after its tries', async () => {
    const { renameRetry } = await loadRun();
    let n = 0;
    const enoent = Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    assert.throws(() => renameRetry('a.tmp', 'a', { waitMs: 1, rename: () => { n++; throw enoent; } }), /ENOENT/);
    assert.equal(n, 1);
    n = 0;
    assert.throws(() => renameRetry('a.tmp', 'a', { waitMs: 1, tries: 5, rename: () => { n++; throw eperm(); } }), /EPERM/);
    assert.equal(n, 5);
  });

  test('processDemos rebuilds a run folder whose run.json another process holds open for a moment', { timeout: 60000 }, async (t) => {
    if (process.platform !== 'win32') { t.skip('Windows file sharing only'); return; }
    const buf = demoBuf();
    const ctx = setup(t, { [F189]: { buf } });
    useFake(t, ctx.sb, { [F189]: FINISH() });
    const folder = join(mapDir(ctx.sb), 'runs', '0610.17_strg04m-00189');
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'run.json'), JSON.stringify({ tags: ['x'] }));
    const held = await holdOpen(join(folder, 'run.json'), 800);
    if (!held) { t.skip('pwsh not available'); return; }
    if (held.error) { t.skip(held.error); return; }
    const res = await run(ctx, [ctx.demo(F189)]);
    await held.released;
    assert.equal(res.outcomes[0].status, 'finished');
    assert.equal(readJson(join(folder, 'run.json')).sha1, sha1hex(buf));
    assert.deepEqual(readJson(join(folder, 'run.json')).tags, ['x']);
  });
});

describe('processDemos: unknown intent (BL12 AC5)', () => {
  test('a demo with unknown intent is indexed and its attempt recorded but counted in no view', async (t) => {
    const MY = 'mydemo.lmp', OT = 'other.lmp', O1 = 'strg04o-00001.lmp', TINY = 'tiny.lmp';
    const bufs = {
      [MY]: demoBuf({ tics: 5000 }), [OT]: demoBuf({ tics: 400 }), [O1]: demoBuf({ tics: 200 }),
      [TINY]: demoBuf({ tics: 20 }),
    };
    const ctx = setup(t, Object.fromEntries(Object.entries(bufs).map(([k, buf]) => [k, { buf }])));
    useFake(t, ctx.sb, { [MY]: ATTEMPT(), [OT]: FINISH(), [O1]: ATTEMPT(), [TINY]: ATTEMPT({ lastTic: 19 }) });
    const res = await run(ctx, [ctx.demo(MY), ctx.demo(OT), ctx.demo(O1), ctx.demo(TINY)]);
    const md = mapDir(ctx.sb);
    const idx = sortedBy(readCsv(join(md, 'index.csv')), 'file');
    assert.deepEqual(idx.map(r => [r.file, r.intended]), [[MY, '?'], [OT, '?'], [O1, 'o'], [TINY, '?']]);
    for (const r of idx) assert.equal(r.error, '', r.file);
    const att = sortedBy(readCsv(join(md, 'attempts.csv')), 'file');
    assert.deepEqual(att.map(r => r.file), [MY, O1, TINY]);
    assert.deepEqual(att.map(r => r.intended), ['?', 'o', '?']);
    assert.deepEqual(res.outcomes.map(o => o.status), ['attempt', 'finished', 'attempt', 'attempt']);
    assert.equal(res.outcomes[0].intended, '?');
    assert.deepEqual(res.outcomes.map(reportLine), [
      'mydemo.lmp  attempt  ended 0:11.43  sector 12  hp 0  death  (intended unknown: not counted)',
      'other.lmp  finished 6:10.17  (intended unknown, counts as m)  NEW PB: strg04, strg04m',
      'strg04o-00001.lmp  attempt  ended 0:11.43  sector 12  hp 0  death',
      'tiny.lmp  attempt  ended 0:00.57  sector 12  hp 0  death  (intended unknown: not counted)',
    ]);
    assert.deepEqual(lsSorted(md), ['attempts', 'attempts.csv', 'index.csv', 'runs', 'strg04', 'strg04m', 'strg04o']);
    assert.deepEqual(progress(ctx.sb, 'strg04'), [day('1', '1', '1.000', '6:10.17', '6:10.17')]);
    assert.deepEqual(progress(ctx.sb, 'strg04m'), [day('1', '1', '1.000', '6:10.17', '6:10.17')]);
    // the o cutoff is 25% of 200 = 50, not raised by mydemo's 5000 tics
    assert.deepEqual(progress(ctx.sb, 'strg04o'), [day('1', '0', '0.000', '', '')]);
    assert.deepEqual(pbJson(ctx.sb, 'strg04m'),
      { pb: 'runs/0610.17_other', file: OT, sha1: sha1hex(bufs[OT]), time: '6:10.17', timeTics: 12956 });
    assert.deepEqual(lsSorted(join(md, 'runs')), ['0610.17_other']);
  });
});

describe('processDemos: recording-time order (BL12 AC6)', () => {
  test('index.csv and attempts.csv are ordered by recorded time, then file, with no number column', async (t) => {
    const ctx = setup(t, {
      'b.lmp': { buf: demoBuf({ tics: 400 }), mtimeMs: T0 - 2 * HOUR },
      'a.lmp': { buf: demoBuf({ tics: 401 }), mtimeMs: T0 - HOUR },
    });
    const fake = useFake(t, ctx.sb, { 'a.lmp': ATTEMPT(), 'b.lmp': ATTEMPT() });
    await run(ctx, [ctx.demo('a.lmp'), ctx.demo('b.lmp')]);
    const md = mapDir(ctx.sb);
    const idx = join(md, 'index.csv'), att = join(md, 'attempts.csv');
    assert.deepEqual(files(idx), ['b.lmp', 'a.lmp']);
    assert.deepEqual(files(att), ['b.lmp', 'a.lmp']);
    assert.equal(firstLine(idx), INDEX_COLUMNS.join(','));
    assert.ok(!firstLine(idx).split(',').includes('number'), firstLine(idx));
    assert.equal(firstLine(att), ATTEMPT_COLUMNS.join(','));
    assert.ok(!firstLine(att).split(',').includes('number'), firstLine(att));

    ctx.put('c.lmp', { buf: demoBuf({ tics: 402 }), mtimeMs: T0 - 3 * HOUR });
    fake.set({ 'a.lmp': ATTEMPT(), 'b.lmp': ATTEMPT(), 'c.lmp': ATTEMPT() });
    await run(ctx, [ctx.demo('a.lmp'), ctx.demo('b.lmp'), ctx.demo('c.lmp')]);
    assert.deepEqual(files(idx), ['c.lmp', 'b.lmp', 'a.lmp']);
    assert.deepEqual(files(att), ['c.lmp', 'b.lmp', 'a.lmp']);
  });
});

describe('processDemos: identity by file (BL12 AC7)', () => {
  test('a demo is identified by its file: same bytes indexed, new bytes an error, another name its own row',
    async (t) => {
      const X = demoBuf({ tics: 400 }), Y = demoBuf({ tics: 401 });
      const ctx = setup(t, { 'a.lmp': { buf: X } });
      const fake = useFake(t, ctx.sb, { 'a.lmp': ATTEMPT(), 'b.lmp': ATTEMPT() });
      await run(ctx, [ctx.demo('a.lmp')]);
      fake.clear();
      const md = mapDir(ctx.sb);
      const saved = readCsv(join(md, 'index.csv')).find(r => r.file === 'a.lmp');
      assert.ok(saved, 'a.lmp indexed by run 1');
      ctx.put('b.lmp', { buf: X, mtimeMs: T0 - 30 * 60_000 });
      // same name, other bytes, outside the demo dir: placed on strg/strg04 by its footer
      const outsideA = join(ctx.sb.root, 'elsewhere', 'a.lmp');
      mkdirSync(dirname(outsideA), { recursive: true });
      writeFileSync(outsideA, Y);
      setMtime(outsideA, T0 - HOUR);
      const res = await run(ctx, [ctx.demo('a.lmp'), outsideA, ctx.demo('b.lmp')]);
      assert.deepEqual(res.outcomes.map(o => o.status), ['indexed', 'error', 'attempt']);
      assert.equal(res.outcomes[1].message, 'changed since it was indexed');
      assert.equal(res.outcomes[1].failed, false);
      assert.equal(res.failed, false);
      assert.equal(reportLine(res.outcomes[1]), 'a.lmp  error: changed since it was indexed');
      assert.deepEqual(fake.launches().map(l => l.demo), ['b.lmp']);
      const idx = sortedBy(readCsv(join(md, 'index.csv')), 'file');
      assert.deepEqual(idx.map(r => r.file), ['a.lmp', 'b.lmp']);
      assert.deepEqual(idx[0], saved);
      assert.deepEqual(sortedBy(readCsv(join(md, 'attempts.csv')), 'file').map(r => r.file), ['a.lmp', 'b.lmp']);
    });
});

describe('processDemos: identity of a demo (BL19 AC3)', () => {
  const PLAYER_SRC = `${DIR}/others/someplayer/${F189}`;
  const seedIndex = (ctx, rows) => {
    mkdirSync(mapDir(ctx.sb), { recursive: true });
    writeFileSync(join(mapDir(ctx.sb), 'index.csv'), toCsv(rows, INDEX_COLUMNS));
  };
  const playerRow = sha1 => idxRow({
    file: F189, source: PLAYER_SRC, owner: 'someplayer', sha1, finished: 'false', recorded: REC, intended: 'm',
  });
  const userRow = (sha1, over = {}) => idxRow({
    file: F189, source: src(F189), owner: '', sha1, finished: 'true', recorded: REC, time: '6:10.17', intended: 'm', ...over,
  });
  const indexRows = ctx => readCsv(join(mapDir(ctx.sb), 'index.csv'));
  const byOwner = (rows, owner) => rows.find(r => r.owner === owner);

  test("processDemos replays the user's demo when a player's demo of the same name is indexed", async (t) => {
    const userBuf = demoBuf({ tics: 400 }), playerBuf = demoBuf({ tics: 401 });
    const ctx = setup(t, { [F189]: { buf: userBuf } });
    seedIndex(ctx, [playerRow(sha1hex(playerBuf))]);
    const fake = useFake(t, ctx.sb, { [F189]: FINISH() });
    const r = await run(ctx, [ctx.demo(F189)]);
    assert.equal(r.outcomes[0].status, 'finished');
    assert.equal(fake.launches().length, 1);
    const idx = indexRows(ctx);
    assert.equal(idx.length, 2);
    assert.equal(byOwner(idx, '').sha1, sha1hex(userBuf));
    assert.equal(byOwner(idx, 'someplayer').sha1, sha1hex(playerBuf));
  });

  test("processDemos does not index the user's demo as done because a player's same-bytes demo is indexed", async (t) => {
    const userBuf = demoBuf({ tics: 400 });
    const ctx = setup(t, { [F189]: { buf: userBuf } });
    seedIndex(ctx, [playerRow(sha1hex(userBuf))]);
    const fake = useFake(t, ctx.sb, { [F189]: FINISH() });
    const r = await run(ctx, [ctx.demo(F189)]);
    assert.equal(r.outcomes[0].status, 'finished');
    assert.equal(fake.launches().length, 1);
    assert.equal(indexRows(ctx).length, 2);
  });

  test("regression: a retrace of the user's demo keeps a player's row of the same file name", async (t) => {
    const userBuf = demoBuf({ tics: 400 }), playerBuf = demoBuf({ tics: 401 });
    const ctx = setup(t, { [F189]: { buf: userBuf } });
    seedIndex(ctx, [userRow(sha1hex(userBuf)), playerRow(sha1hex(playerBuf))]);
    const fake = useFake(t, ctx.sb, { [F189]: FINISH() });
    await run(ctx, [ctx.demo(F189)], { retrace: true });
    const idx = indexRows(ctx);
    assert.equal(idx.length, 2);
    assert.deepEqual(pick(byOwner(idx, 'someplayer'), ['sha1', 'owner', 'source']),
      { sha1: sha1hex(playerBuf), owner: 'someplayer', source: PLAYER_SRC });
    assert.equal(fake.launches().length, 1);
  });

  test("processDemos rerun of the user's demo replays nothing when a player's same-named row is indexed", async (t) => {
    const userBuf = demoBuf({ tics: 400 }), playerBuf = demoBuf({ tics: 401 });
    const ctx = setup(t, { [F189]: { buf: userBuf } });
    seedIndex(ctx, [userRow(sha1hex(userBuf)), playerRow(sha1hex(playerBuf))]);
    const fake = useFake(t, ctx.sb, { [F189]: FINISH() });
    const r = await run(ctx, [ctx.demo(F189)]);
    assert.deepEqual(r.outcomes.map(o => o.status), ['indexed']);
    assert.deepEqual(fake.launches(), []);
  });

  test("processDemos reports changed user bytes as an error and keeps the player's row", async (t) => {
    const ctx = setup(t, { [F189]: { buf: demoBuf({ tics: 400 }) } });
    seedIndex(ctx, [userRow('aa'), playerRow('bb')]);
    const fake = useFake(t, ctx.sb, { [F189]: FINISH() });
    const r = await run(ctx, [ctx.demo(F189)]);
    assert.equal(r.outcomes[0].status, 'error');
    assert.match(r.outcomes[0].message, /changed since it was indexed/);
    assert.deepEqual(fake.launches(), []);
    const idx = indexRows(ctx);
    assert.equal(idx.length, 2);
    assert.equal(byOwner(idx, '').sha1, 'aa');
    assert.equal(byOwner(idx, 'someplayer').sha1, 'bb');
  });
});

describe("processDemos: a player's demo is checked against the map folder (BL19 AC4)", () => {
  const PDIR = (owner) => `${DIR}/others/${owner}`;
  const indexRows = ctx => readCsv(join(mapDir(ctx.sb), 'index.csv'));

  test("processDemos replays a player's demo whose owner folder is named like another map", async (t) => {
    const ctx = setup(t, {});
    ctx.put(F189, { buf: demoBuf({ tics: 400 }), dir: PDIR('player02') });
    const fake = useFake(t, ctx.sb, { [F189]: FINISH() });
    const r = await run(ctx, [ctx.demo(F189, PDIR('player02'))]);
    assert.equal(r.outcomes[0].status, 'finished');
    assert.equal(fake.launches().length, 1);
    const row = indexRows(ctx).find(x => x.file === F189);
    assert.equal(row.owner, 'player02');
    assert.equal(row.error, '');
  });

  test("processDemos replays a player's demo whose owner folder is named like a WAD", async (t) => {
    const ctx = setup(t, {});
    ctx.put(F189, { buf: demoBuf({ tics: 400 }), dir: PDIR('scythe2') });
    const fake = useFake(t, ctx.sb, { [F189]: FINISH() });
    const registry = loadRegistry({ wads: { strg: { files: ['strg.wad'] }, scythe2: { files: ['scythe2.wad'] } } });
    const r = await run(ctx, [ctx.demo(F189, PDIR('scythe2'))], { registry });
    assert.equal(r.outcomes[0].status, 'finished');
    assert.equal(fake.launches().length, 1);
    const row = indexRows(ctx).find(x => x.file === F189);
    assert.equal(row.owner, 'scythe2');
    assert.equal(row.error, '');
  });
});

describe("processDemos: a player's demo is replayed and indexed under its owner (BL19 AC5)", () => {
  const PDIR = (owner) => `${DIR}/others/${owner}`;
  const PLAYER = 'someplayer';
  const USER_RUN = '0610.17_strg04m-00189';
  const PLAYER_RUN = `${PLAYER}_0610.17_strg04m-00189`;
  const runsOf = ctx => join(mapDir(ctx.sb), 'runs');
  const indexRows = ctx => readCsv(join(mapDir(ctx.sb), 'index.csv'));
  const byOwner = (rows, owner) => rows.find(r => r.owner === owner);
  // the user's demo and a player's demo of the same file name, with different bytes
  const bothDemos = (t) => {
    const userBuf = demoBuf({ tics: 400 });
    const playerBuf = demoBuf({ tics: 402 });
    const ctx = setup(t, { [F189]: { buf: userBuf } });
    ctx.put(F189, { buf: playerBuf, dir: PDIR(PLAYER) });
    const fake = useFake(t, ctx.sb, { [F189]: FINISH() });
    return { ctx, fake, userBuf, playerBuf, userPath: ctx.demo(F189), playerPath: ctx.demo(F189, PDIR(PLAYER)) };
  };

  test("processDemos replays the user's demo and a player's demo of the same file name", async (t) => {
    const { ctx, fake, userPath, playerPath } = bothDemos(t);
    const r = await run(ctx, [userPath, playerPath]);
    assert.equal(fake.launches().length, 2);
    assert.equal(r.outcomes[0].status, 'finished');
    assert.equal(r.outcomes[1].status, 'finished');
    assert.equal(r.outcomes[0].run, `runs/${USER_RUN}`);
    assert.equal(r.outcomes[1].run, `runs/${PLAYER_RUN}`);
    const rows = indexRows(ctx);
    assert.equal(rows.length, 2);
    assert.equal(byOwner(rows, '').file, F189);
    assert.equal(byOwner(rows, PLAYER).source, `${DIR}/others/${PLAYER}/${F189}`);
    assert.ok(!walk(runsOf(ctx)).some(p => p.includes('others')), 'no run or group under others/');
  });

  test("processDemos names a player's run folder <player>_<mmss.cc>_<stem> and gives its run.json the owner", async (t) => {
    const { ctx, playerBuf, userPath, playerPath } = bothDemos(t);
    await run(ctx, [userPath, playerPath]);
    assert.deepEqual(lsSorted(runsOf(ctx)), [PLAYER_RUN, USER_RUN].sort());
    const pdir = join(runsOf(ctx), PLAYER_RUN);
    assert.equal(sha1hex(readFileSync(join(pdir, 'demo.lmp'))), sha1hex(playerBuf));
    assert.equal(readFileSync(join(pdir, 'trace.csv'), 'utf8'), FINISH_TRACE);
    assert.ok(existsSync(join(pdir, 'trace-detail.csv.gz')));
    const prj = readJson(join(pdir, 'run.json'));
    assert.equal(prj.owner, PLAYER);
    assert.equal(prj.file, F189);
    assert.equal(prj.source, `${DIR}/others/${PLAYER}/${F189}`);
    assert.equal(prj.time, '6:10.17');
    assert.equal(prj.intended, 'm');
    const urj = readJson(join(runsOf(ctx), USER_RUN, 'run.json'));
    assert.deepEqual(Object.keys(urj), RUN_KEYS);
  });

  test("processDemos leaves the user's run folder unchanged when a player's demo of the same file name is processed later", async (t) => {
    const { ctx, fake, userPath, playerPath, playerBuf } = bothDemos(t);
    const userOnly = (k) => k.startsWith(`${USER_RUN}/`);
    await run(ctx, [userPath]);
    const before = only(snapshot(runsOf(ctx)), userOnly);
    assert.ok(before.size > 0, 'the user run folder exists');
    ctx.put(F189, { buf: playerBuf, dir: PDIR(PLAYER) });
    fake.set({ [F189]: FINISH() });
    await run(ctx, [playerPath]);
    const after = only(snapshot(runsOf(ctx)), userOnly);
    sameFiles(before, after, 'user run folder');
    assert.ok(existsSync(join(runsOf(ctx), PLAYER_RUN, 'demo.lmp')));
  });

  test("processDemos keeps a player's attempt trace in its own folder, not over the user's", async (t) => {
    const ctx = setup(t, { [A100]: { buf: demoBuf({ tics: 401 }) } });
    const fake = useFake(t, ctx.sb, { [A100]: ATTEMPT() });
    await run(ctx, [ctx.demo(A100)]);
    const attDir = join(mapDir(ctx.sb), 'attempts');
    const userGz = join(attDir, 'strg04m-00100.csv.gz');
    const userDetail = join(attDir, 'strg04m-00100.detail.csv.gz');
    const userSha = [userGz, userDetail].map(p => sha1hex(readFileSync(p)));

    ctx.put(A100, { buf: demoBuf({ tics: 401 }), dir: PDIR(PLAYER) });
    fake.set({ [A100]: ATTEMPT({ lastTic: 300 }) });
    await run(ctx, [ctx.demo(A100, PDIR(PLAYER))]);

    assert.deepEqual([userGz, userDetail].map(p => sha1hex(readFileSync(p))), userSha, "the user's traces unchanged");
    const pGz = join(attDir, PLAYER, 'strg04m-00100.csv.gz');
    const pDetail = join(attDir, PLAYER, 'strg04m-00100.detail.csv.gz');
    assert.ok(existsSync(pGz), `missing ${PLAYER}/strg04m-00100.csv.gz`);
    assert.ok(existsSync(pDetail), `missing ${PLAYER}/strg04m-00100.detail.csv.gz`);
    assert.ok(!lsSorted(attDir).some(f => f.startsWith(`${PLAYER}_`)), 'no owner-prefixed trace file');
    const { gunzipSync } = await import('node:zlib');
    const userText = gunzipSync(readFileSync(userGz)).toString('utf8');
    const playerText = gunzipSync(readFileSync(pGz)).toString('utf8');
    assert.notEqual(playerText, userText, "the player's trace differs from the user's");
  });

  test("processDemos rerun of a user's demo and a player's demo replays nothing", async (t) => {
    const { ctx, fake, userPath, playerPath } = bothDemos(t);
    await run(ctx, [userPath, playerPath]);
    assert.deepEqual(lsSorted(runsOf(ctx)), [PLAYER_RUN, USER_RUN].sort());
    const before = snapshot(mapDir(ctx.sb));
    fake.clear();
    const res = await run(ctx, [userPath, playerPath]);
    assert.deepEqual(res.outcomes.map(o => o.status), ['indexed', 'indexed']);
    assert.deepEqual(fake.launches(), []);
    sameFiles(before, snapshot(mapDir(ctx.sb)), 'map folder');
  });

  test("processDemos names the owner in a player's outcome and in its report line", async (t) => {
    const { ctx, userPath, playerPath } = bothDemos(t);
    const r = await run(ctx, [userPath, playerPath]);
    assert.equal(r.outcomes[0].owner, '');
    assert.equal(r.outcomes[1].owner, PLAYER);
    assert.match(reportLine(r.outcomes[1]), new RegExp(PLAYER));
  });
});

describe("processDemos: a player's failing demo is indexed under its owner (BL19 AC6)", () => {
  const PDIR = (owner) => `${DIR}/others/${owner}`;
  const PLAYER = 'someplayer';
  const MSG = /file name strg04m-00189 says MAP04, but the demo is on MAP05/;
  // a player's demo of MAP05 named as MAP04 (the folder's map)
  const putMismatch = (ctx) => ctx.put(F189, { buf: demoBuf({ tics: 400, map: 5 }), dir: PDIR(PLAYER) });

  test("processDemos indexes a player's demo that fails its checks with its error under its owner, in the map folder", async (t) => {
    const ctx = setup(t, {});
    const fake = useFake(t, ctx.sb, {});
    putMismatch(ctx);
    const res = await run(ctx, [ctx.demo(F189, PDIR(PLAYER))]);
    const o = res.outcomes[0];
    assert.equal(o.status, 'error');
    assert.equal(o.failed, false);
    assert.equal(o.dir, MAP);
    assert.equal(o.owner, PLAYER);
    assert.match(o.message, MSG);
    assert.deepEqual(fake.launches(), []);
    const md = mapDir(ctx.sb);
    const rows = readCsv(join(md, 'index.csv'));
    assert.equal(rows.length, 1);
    assert.equal(rows[0].file, F189);
    assert.equal(rows[0].owner, PLAYER);
    assert.equal(rows[0].source, `${DIR}/others/${PLAYER}/${F189}`);
    assert.match(rows[0].error, MSG);
    assert.equal(rows[0].finished, '');
    assert.deepEqual(readCsv(join(md, 'attempts.csv')), []);
    assert.deepEqual(lsSorted(md), ['attempts.csv', 'index.csv']);
  });

  test("processDemos leaves the user's rows, run folders and attempts unchanged when a player's failing demo is processed", async (t) => {
    const g = await afterFirst(t);
    const md = mapDir(g.sb);
    const keep = k => k === 'attempts.csv' || k.startsWith('runs/') || k.includes('/analysis/');
    const before = only(snapshot(md), keep);
    const userRowsBefore = readCsv(join(md, 'index.csv'));
    const userF189Before = userRowsBefore.find(r => r.file === F189 && r.owner === '');
    assert.ok(userF189Before, 'the user row for F189 exists');
    g.put(F189, { buf: demoBuf({ tics: 402, map: 5 }), dir: PDIR(PLAYER), mtimeMs: NEW_MTIME });
    const playerPath = g.demo(F189, PDIR(PLAYER));
    await run(g, [...g.paths, playerPath], { jobs: 2 });
    sameFiles(before, only(snapshot(md), keep), 'the user files');
    const rows = readCsv(join(md, 'index.csv'));
    assert.deepEqual(rows.find(r => r.file === F189 && r.owner === ''), userF189Before);
    const playerRow = rows.find(r => r.owner === PLAYER);
    assert.ok(playerRow, 'the player row is in the map index');
    assert.equal(playerRow.file, F189);
    assert.match(playerRow.error, MSG);
    assert.equal(rows.length, userRowsBefore.length + 1);
  });

  test("processDemos gives a rerun of a player's failing demo the indexed status, launches nothing and keeps one row", async (t) => {
    const ctx = setup(t, {});
    const fake = useFake(t, ctx.sb, {});
    putMismatch(ctx);
    const path = ctx.demo(F189, PDIR(PLAYER));
    await run(ctx, [path]);
    const res = await run(ctx, [path]);
    const o = res.outcomes[0];
    assert.equal(o.status, 'indexed');
    assert.equal(o.failed, false);
    assert.deepEqual(fake.launches(), []);
    const rows = readCsv(join(mapDir(ctx.sb), 'index.csv'));
    assert.equal(rows.filter(r => r.owner === PLAYER).length, 1);
  });

  test("processDemos reports a player's failed replay with its owner and indexes nothing", async (t) => {
    const ctx = setup(t, {});
    useFake(t, ctx.sb, { [F189]: FAIL });
    ctx.put(F189, { buf: demoBuf({ tics: 400 }), dir: PDIR(PLAYER) });
    const res = await run(ctx, [ctx.demo(F189, PDIR(PLAYER))]);
    const o = res.outcomes[0];
    assert.equal(o.status, 'failed');
    assert.equal(o.failed, true);
    assert.equal(o.dir, MAP);
    assert.equal(o.owner, PLAYER);
    assert.equal(o.message, 'exit 3: boom: bad wad');
    const md = mapDir(ctx.sb);
    const idx = join(md, 'index.csv');
    if (existsSync(idx)) assert.equal(readCsv(idx).length, 0, 'no index row');
    assert.equal(existsSync(join(md, 'runs')), false, 'no runs folder');
  });

  test("processDemos reports a player's demo in an owner folder that is not a valid owner as an error and gives it no user row", async (t) => {
    const ctx = setup(t, {});
    const fake = useFake(t, ctx.sb, {});
    const badDir = `${DIR}/others/some_player`;
    const nestedDir = `${DIR}/others/${PLAYER}/sub`;
    ctx.put(F189, { buf: demoBuf({ tics: 400 }), dir: badDir });
    ctx.put(F189, { buf: demoBuf({ tics: 401 }), dir: nestedDir });
    const res = await run(ctx, [ctx.demo(F189, badDir), ctx.demo(F189, nestedDir)]);
    const [bad, nested] = res.outcomes;
    assert.equal(bad.status, 'error');
    assert.equal(bad.failed, false);
    assert.match(bad.message, /owner folder some_player is not \[a-z0-9-\]\+/);
    assert.equal(nested.status, 'error');
    assert.equal(nested.failed, false);
    assert.match(nested.message, /demo nested below the owner folder/);
    assert.deepEqual(fake.launches(), []);
    const runs = ctx.sb.paths.runs;
    for (const rel of walk(runs).filter(p => basename(p) === 'index.csv')) {
      const rows = readCsv(join(runs, ...rel.split('/')));
      assert.ok(!rows.some(r => r.file === F189 && r.owner === ''), `${rel} has a user row for ${F189}`);
    }
    assert.ok(!walk(runs).some(p => p.split('/').includes('others')), 'no group or folder named others');
  });

  test("regression: a demo placed directly in others/ made a map group named others", async (t) => {
    const ctx = setup(t, {});
    useFake(t, ctx.sb, {});
    ctx.put(F189, { buf: demoBuf({ tics: 400 }), dir: `${DIR}/others` });
    const res = await run(ctx, [ctx.demo(F189, `${DIR}/others`)]);
    const o = res.outcomes[0];
    assert.equal(o.status, 'error');
    assert.equal(o.failed, false);
    assert.match(o.message, /no owner folder after others/);
    assert.ok(!walk(ctx.sb.paths.runs).some(p => p.split('/').includes('others')), 'no path with an others segment');
  });
});

describe("processDemos: a player's demo leaves the user's run folders and rows alone (BL19 AC7)", () => {
  const PDIR = (owner) => `${DIR}/others/${owner}`;
  const PLAYER = 'someplayer';
  const USER_RUN = '0610.17_strg04m-00189';
  const PLAYER_RUN = `${PLAYER}_0610.17_strg04m-00189`;
  const runsOf = ctx => join(mapDir(ctx.sb), 'runs');
  const indexRows = ctx => readCsv(join(mapDir(ctx.sb), 'index.csv'));
  const userRunOnly = k => k.startsWith(`${USER_RUN}/`);
  const playerRunOnly = k => k.startsWith(`${PLAYER_RUN}/`);
  // the user's demo and a player's demo of the same file name, both finished
  const bothFinished = (t) => {
    const ctx = setup(t, { [F189]: { buf: demoBuf({ tics: 400 }) } });
    ctx.put(F189, { buf: demoBuf({ tics: 402 }), dir: PDIR(PLAYER) });
    const fake = useFake(t, ctx.sb, { [F189]: FINISH() });
    const userPath = ctx.demo(F189);
    const playerPath = ctx.demo(F189, PDIR(PLAYER));
    return { ctx, fake, userPath, playerPath };
  };

  test("processDemos retrace of a player's demo rewrites only that player's run folder", async (t) => {
    const { ctx, fake, userPath, playerPath } = bothFinished(t);
    await run(ctx, [userPath, playerPath]);
    assert.deepEqual(lsSorted(runsOf(ctx)), [PLAYER_RUN, USER_RUN].sort());
    const userSnap = only(snapshot(runsOf(ctx)), userRunOnly);
    assert.ok(userSnap.size > 0, 'the user run folder exists');
    const userRowBefore = indexRows(ctx).find(r => r.owner === '');

    fake.set({ [F189]: FINISH({ time: '6:10.20' }) });
    const r = await run(ctx, [playerPath], { retrace: true });

    assert.deepEqual(lsSorted(runsOf(ctx)), [USER_RUN, 'someplayer_0610.20_strg04m-00189'].sort());
    sameFiles(userSnap, only(snapshot(runsOf(ctx)), userRunOnly), 'user run folder');
    assert.deepEqual(indexRows(ctx).find(r => r.owner === ''), userRowBefore);
    assert.equal(r.outcomes[0].run, 'runs/someplayer_0610.20_strg04m-00189');
  });

  test("processDemos retrace of a player's demo that no longer finishes removes only that player's run folder", async (t) => {
    const { ctx, fake, userPath, playerPath } = bothFinished(t);
    await run(ctx, [userPath, playerPath]);
    const userSnap = only(snapshot(runsOf(ctx)), userRunOnly);

    fake.set({ [F189]: ATTEMPT() });
    await run(ctx, [playerPath], { retrace: true });

    assert.deepEqual(lsSorted(runsOf(ctx)), [USER_RUN]);
    sameFiles(userSnap, only(snapshot(runsOf(ctx)), userRunOnly), 'user run folder');
  });

  test("a retrace of the user's demo leaves a player's run folder and run.json unchanged", async (t) => {
    const { ctx, fake, userPath, playerPath } = bothFinished(t);
    await run(ctx, [userPath, playerPath]);
    const playerSnap = only(snapshot(runsOf(ctx)), playerRunOnly);
    assert.ok(playerSnap.has(`${PLAYER_RUN}/run.json`), 'the player run folder exists');

    fake.set({ [F189]: FINISH({ time: '6:10.20' }) });
    await run(ctx, [userPath], { retrace: true });

    assert.deepEqual(lsSorted(runsOf(ctx)), ['0610.20_strg04m-00189', PLAYER_RUN].sort());
    sameFiles(playerSnap, only(snapshot(runsOf(ctx)), playerRunOnly), 'player run folder');
  });

  test("regression: a retrace of a player's demo removes the user's attempts row and trace of the same file name", async (t) => {
    const ctx = setup(t, {});
    ctx.put(A100, { buf: demoBuf({ tics: 401 }), dir: PDIR(PLAYER) });
    ctx.put(A100, { buf: demoBuf({ tics: 400 }) });
    const fake = useFake(t, ctx.sb, { [A100]: FINISH() });
    const playerPath = ctx.demo(A100, PDIR(PLAYER));
    const userPath = ctx.demo(A100);
    const attempts = join(mapDir(ctx.sb), 'attempts.csv');
    const userGz = join(mapDir(ctx.sb), 'attempts', 'strg04m-00100.csv.gz');

    await run(ctx, [playerPath]);
    fake.set({ [A100]: ATTEMPT() });
    await run(ctx, [userPath]);
    assert.ok(rowOf(attempts, A100), "the user's attempt row exists before the retrace");
    const attBytes = readFileSync(attempts);
    const userTrace = sha1hex(readFileSync(userGz));

    fake.set({ [A100]: FINISH({ time: '6:10.20' }) });
    await run(ctx, [playerPath], { retrace: true });

    assert.ok(rowOf(attempts, A100), "the user's attempts row survives the player's retrace");
    assert.deepEqual(readFileSync(attempts), attBytes, "attempts.csv unchanged by the player's retrace");
    assert.equal(sha1hex(readFileSync(userGz)), userTrace, "the user's attempt trace unchanged");
    assert.ok(existsSync(join(runsOf(ctx), `${PLAYER}_0610.20_strg04m-00100`)), "the player's new run folder exists");
  });

  describe('an intent change for the user\'s file', () => {
    const intentFor = (ctx, text) => {
      mkdirSync(mapDir(ctx.sb), { recursive: true });
      writeFileSync(join(mapDir(ctx.sb), 'intent.csv'), text);
    };

    test("an intent change for the user's file leaves a player's run folder and run.json unchanged", async (t) => {
      const { ctx, fake, userPath, playerPath } = bothFinished(t);
      await run(ctx, [userPath, playerPath]);
      const playerSnap = only(snapshot(runsOf(ctx)), playerRunOnly);

      intentFor(ctx, 'file,code\nstrg04m-00189,o\n');
      const r = await run(ctx, [], { maps: [MAP] });

      assert.equal(readJson(join(runsOf(ctx), USER_RUN, 'run.json')).intended, 'o', 'positive control: the user run changed');
      sameFiles(playerSnap, only(snapshot(runsOf(ctx)), playerRunOnly), 'player run folder');
      assert.equal(readJson(join(runsOf(ctx), PLAYER_RUN, 'run.json')).intended, 'm');
      assert.deepEqual(r.warnings, []);
      assert.equal(fake.launches().length, 2, 'no replay');
    });

    test("regression: an owner-qualified intent line for a player's file changes neither the user's intended nor run.json", async (t) => {
      const { ctx, userPath, playerPath } = bothFinished(t);
      await run(ctx, [userPath, playerPath]);
      const userSnap = only(snapshot(runsOf(ctx)), userRunOnly);
      assert.equal(indexRows(ctx).find(r => r.owner === '').intended, 'm');

      intentFor(ctx, `file,code\n${PLAYER}/strg04m-00189,o\n`);
      await run(ctx, [], { maps: [MAP] });

      assert.equal(indexRows(ctx).find(r => r.owner === '').intended, 'm', "the user's index row");
      assert.equal(readJson(join(runsOf(ctx), USER_RUN, 'run.json')).intended, 'm', "the user's run.json");
      sameFiles(userSnap, only(snapshot(runsOf(ctx)), userRunOnly), 'user run folder');
    });
  });

  describe('an owner-qualified intent line names a player\'s demo (BL19 AC11)', () => {
    const intentFor = (ctx, text) => {
      mkdirSync(mapDir(ctx.sb), { recursive: true });
      writeFileSync(join(mapDir(ctx.sb), 'intent.csv'), text);
    };

    test("an owner-qualified intent line sets the player's index row and run.json and leaves the user's run.json", async (t) => {
      const { ctx, fake, userPath, playerPath } = bothFinished(t);
      await run(ctx, [userPath, playerPath]);

      intentFor(ctx, `file,code\n${PLAYER}/strg04m-00189,o\n`);
      const r = await run(ctx, [], { maps: [MAP] });

      assert.equal(indexRows(ctx).find(x => x.owner === PLAYER).intended, 'o', "the player's index row");
      assert.equal(readJson(join(runsOf(ctx), PLAYER_RUN, 'run.json')).intended, 'o', "the player's run.json");
      assert.equal(readJson(join(runsOf(ctx), USER_RUN, 'run.json')).intended, 'm', "the user's run.json");
      assert.deepEqual(r.warnings, []);
      assert.equal(fake.launches().length, 2, 'no replay');
    });
  });
});

// ---- From the B-15 code review (R4), adapted to the map level ----
describe("processDemos: a player's attempts go to their own file and trace folder (BL19 AC8)", () => {
  const PDIR = (owner) => `${DIR}/others/${owner}`;
  const PLAYER = 'someplayer';
  const playerDir = ctx => join(mapDir(ctx.sb), 'attempts', PLAYER);
  const playerFile = ctx => join(playerDir(ctx), 'attempts.csv');
  const userFile = ctx => join(mapDir(ctx.sb), 'attempts.csv');
  const attDir = ctx => join(mapDir(ctx.sb), 'attempts');
  const present = p => assert.ok(existsSync(p), `missing ${shortPath(p)}`);
  const gunzip = async p => {
    present(p);
    const { gunzipSync } = await import('node:zlib');
    return gunzipSync(readFileSync(p)).toString('utf8');
  };
  // the user's F189 finished (the PB, so the cutoff is 350 tics); demos and byDemo add to it
  const userPb = (t, { demos = {}, byDemo = {} } = {}) => {
    const ctx = setup(t, { [F189]: { buf: demoBuf({ tics: 400 }) }, ...demos });
    const fake = useFake(t, ctx.sb, { [F189]: FINISH(), ...byDemo });
    return { ctx, fake, userPath: ctx.demo(F189) };
  };
  // a player's demo in its own folder; returns its path
  const playerDemo = (ctx, name, buf) => {
    ctx.put(name, { buf, dir: PDIR(PLAYER) });
    return ctx.demo(name, PDIR(PLAYER));
  };

  test("processDemos writes a player's attempt past the cutoff to attempts/<player>/attempts.csv, not to attempts.csv", async (t) => {
    const { ctx, userPath } = userPb(t, { byDemo: { [A100]: ATTEMPT() } });
    await run(ctx, [userPath]);
    const buf = demoBuf({ tics: 400 });
    await run(ctx, [playerDemo(ctx, A100, buf)]);
    const rows = readCsv(playerFile(ctx));
    assert.equal(rows.length, 1);
    assert.equal(rows[0].file, A100);
    assert.equal(rows[0].sha1, sha1hex(buf));
    assert.equal(firstLine(playerFile(ctx)), ATTEMPT_COLUMNS.join(','));
    assert.ok(!readCsv(userFile(ctx)).some(r => r.sha1 === sha1hex(buf)), "the user's attempts.csv has no row for the player's demo");
  });

  test("processDemos writes a player's short unfinished demo a row in attempts/<player>/attempts.csv but keeps no trace", async (t) => {
    const { ctx, userPath } = userPb(t, { byDemo: { [S002]: ATTEMPT({ health: 50, lastTic: 99 }) } });
    await run(ctx, [userPath]);
    // the player's own finish first (BL19 AC10): the player's cutoff is 25% of its own PB (350 tics), so the 100-tic
    // demo is short; with no player PB it would be judged by the 25-tic cutoff of its own length and be an attempt
    await run(ctx, [playerDemo(ctx, F189, demoBuf({ tics: 400 }))]);
    const r = await run(ctx, [playerDemo(ctx, S002, demoBuf({ tics: 100 }))]);
    assert.equal(r.outcomes[0].status, 'short');
    assert.deepEqual(readCsv(playerFile(ctx)).map(x => x.file), [S002]);
    assert.deepEqual(lsSorted(playerDir(ctx)), ['attempts.csv']);
  });

  test("processDemos keeps a player's attempt trace in attempts/<player>/<stem>.csv.gz and .detail.csv.gz", async (t) => {
    const { ctx, userPath } = userPb(t, { byDemo: { [A100]: ATTEMPT() } });
    await run(ctx, [userPath]);
    await run(ctx, [playerDemo(ctx, A100, demoBuf({ tics: 400 }))]);
    const gz = join(playerDir(ctx), 'strg04m-00100.csv.gz');
    const detail = join(playerDir(ctx), 'strg04m-00100.detail.csv.gz');
    present(gz);
    present(detail);
    assert.ok((await gunzip(gz)).startsWith('tic,type,'), 'the trace is the event log');
    assert.ok(!lsSorted(attDir(ctx)).some(f => f.startsWith(`${PLAYER}_`)), 'no owner-prefixed trace file');
  });

  test("processDemos keeps a user's and a player's attempt of the same file name in separate files and traces", async (t) => {
    const { ctx, fake, userPath } = userPb(t, {
      demos: { [A100]: { buf: demoBuf({ tics: 401 }) } }, byDemo: { [A100]: ATTEMPT() },
    });
    await run(ctx, [userPath, ctx.demo(A100)]);
    const userBytes = readFileSync(userFile(ctx));
    const userText = await gunzip(join(attDir(ctx), 'strg04m-00100.csv.gz'));
    const playerPath = playerDemo(ctx, A100, demoBuf({ tics: 401 }));
    fake.set({ [F189]: FINISH(), [A100]: ATTEMPT({ lastTic: 300 }) });
    await run(ctx, [playerPath]);
    assert.deepEqual(readFileSync(userFile(ctx)), userBytes, "the user's attempts.csv unchanged");
    assert.deepEqual(readCsv(userFile(ctx)).map(r => r.file), [A100]);
    assert.deepEqual(readCsv(playerFile(ctx)).map(r => r.file), [A100]);
    const playerText = await gunzip(join(playerDir(ctx), 'strg04m-00100.csv.gz'));
    assert.notEqual(playerText, userText, "the player's trace differs from the user's");
  });

  test("processDemos writes a player with only finished runs an attempts/<player>/attempts.csv holding just its header", async (t) => {
    const { ctx, fake, userPath } = userPb(t);
    await run(ctx, [userPath]);
    fake.set({ [F189]: FINISH({ time: '6:10.20' }) });
    await run(ctx, [playerDemo(ctx, F189, demoBuf({ tics: 402 }))]);
    assert.deepEqual(readCsv(playerFile(ctx)), []);
    assert.equal(firstLine(playerFile(ctx)), ATTEMPT_COLUMNS.join(','));
  });

  test("processDemos rerun of a player's attempt replays nothing and keeps its file and trace bytes", async (t) => {
    const { ctx, fake, userPath } = userPb(t, { byDemo: { [A100]: ATTEMPT() } });
    await run(ctx, [userPath]);
    const p = playerDemo(ctx, A100, demoBuf({ tics: 400 }));
    await run(ctx, [p]);
    const inPlayer = k => k.startsWith(`${PLAYER}/`);
    const before = only(snapshot(attDir(ctx)), inPlayer);
    assert.ok(before.has(`${PLAYER}/attempts.csv`), `missing ${PLAYER}/attempts.csv`);
    fake.clear();
    const r = await run(ctx, [p]);
    assert.equal(r.outcomes[0].status, 'indexed');
    assert.deepEqual(fake.launches(), []);
    sameFiles(before, only(snapshot(attDir(ctx)), inPlayer), "the player's attempts folder");
  });

  test("processDemos retrace of a player's attempt rewrites only that player's attempts file and trace", async (t) => {
    const { ctx, fake, userPath } = userPb(t, {
      demos: { [A100]: { buf: demoBuf({ tics: 401 }) } }, byDemo: { [A100]: ATTEMPT() },
    });
    await run(ctx, [userPath, ctx.demo(A100)]);
    const p = playerDemo(ctx, A100, demoBuf({ tics: 401 }));
    fake.set({ [F189]: FINISH(), [A100]: ATTEMPT({ lastTic: 300 }) });
    await run(ctx, [p]);
    const inPlayer = k => k.startsWith(`${PLAYER}/`);
    const playerInAttempts = () => only(snapshot(attDir(ctx)), inPlayer);
    const beforePlayer = playerInAttempts();
    assert.ok(beforePlayer.has(`${PLAYER}/attempts.csv`), `missing ${PLAYER}/attempts.csv`);
    // the player's own view folders (player4m/, ...) change with the player's PB and progress: skipped too (BL19 AC10)
    const skipPlayer = rel => rel.startsWith(`attempts/${PLAYER}/`) || rel.split('/')[0].startsWith(PLAYER);
    const outsideBefore = snapshot(mapDir(ctx.sb), skipPlayer);
    fake.set({ [F189]: FINISH(), [A100]: ATTEMPT({ lastTic: 320 }) });
    await run(ctx, [p], { retrace: true });
    sameFiles(outsideBefore, snapshot(mapDir(ctx.sb), skipPlayer), "the map folder outside the player's attempts");
    assert.notDeepEqual(playerInAttempts(), beforePlayer, "the player's attempts file and trace changed");
  });

  test("processDemos drops a player's attempts row and trace when its retrace finishes, and keeps the user's", async (t) => {
    const { ctx, fake, userPath } = userPb(t, {
      demos: { [A100]: { buf: demoBuf({ tics: 401 }) } }, byDemo: { [A100]: ATTEMPT() },
    });
    await run(ctx, [userPath, ctx.demo(A100)]);
    const userBytes = readFileSync(userFile(ctx));
    const userGz = readFileSync(join(attDir(ctx), 'strg04m-00100.csv.gz'));
    const p = playerDemo(ctx, A100, demoBuf({ tics: 401 }));
    fake.set({ [F189]: FINISH(), [A100]: ATTEMPT({ lastTic: 300 }) });
    await run(ctx, [p]);
    fake.set({ [F189]: FINISH(), [A100]: FINISH({ time: '6:10.20' }) });
    await run(ctx, [p], { retrace: true });
    assert.deepEqual(readCsv(playerFile(ctx)), []);
    assert.deepEqual(lsSorted(playerDir(ctx)).filter(f => f.startsWith('strg04m-00100')), []);
    assert.deepEqual(readFileSync(userFile(ctx)), userBytes, "the user's attempts.csv unchanged");
    assert.deepEqual(readFileSync(join(attDir(ctx), 'strg04m-00100.csv.gz')), userGz, "the user's trace unchanged");
  });

  test("processDemos leaves the user's attempts.csv bytes unchanged when a player's attempt is added", async (t) => {
    const { ctx, userPath } = userPb(t, {
      demos: { [A100]: { buf: demoBuf({ tics: 401 }) } }, byDemo: { [A100]: ATTEMPT() },
    });
    await run(ctx, [userPath, ctx.demo(A100)]);
    const before = readFileSync(userFile(ctx));
    await run(ctx, [playerDemo(ctx, A100, demoBuf({ tics: 401 }))]);
    assert.deepEqual(readFileSync(userFile(ctx)), before, "the user's attempts.csv bytes unchanged");
  });
});

describe('regression: an old demo without an end marker was indexed with an error', () => {
  test('regression: an old incomplete demo got an index row and was never picked up again', async (t) => {
    const bufT = demoBuf({ tics: 410, marker: false, footer: false });
    const ctx = setup(t, { [F189]: { buf: demoBuf() }, [T301]: { buf: bufT } });
    const fake = useFake(t, ctx.sb, { [F189]: FINISH(), [T301]: ATTEMPT() });
    const res1 = await run(ctx, [ctx.demo(F189), ctx.demo(T301)]);
    assert.deepEqual(fake.launches().map(l => l.demo), [F189]);
    const o = res1.outcomes[1];
    assert.equal(o.status, 'incomplete');
    assert.equal(o.failed, false);
    assert.equal(res1.failed, false);
    const md = mapDir(ctx.sb);
    assert.deepEqual(files(join(md, 'index.csv')), [F189]);
    assert.equal(readCsv(join(md, 'index.csv')).some(r => r.sha1 === sha1hex(bufT)), false);
    assert.deepEqual(readCsv(join(md, 'attempts.csv')), []);

    // completed later: processed normally (replayed, one index row, an attempt)
    const bufDone = demoBuf({ tics: 410 });
    ctx.put(T301, { buf: bufDone, mtimeMs: T0 - 30 * 60_000 });
    fake.clear();
    const res2 = await run(ctx, [ctx.demo(F189), ctx.demo(T301)]);
    assert.deepEqual(fake.launches().map(l => l.demo), [T301]);
    assert.deepEqual(res2.outcomes.map(x => x.status), ['indexed', 'attempt']);
    const rows = readCsv(join(md, 'index.csv'));
    assert.deepEqual(rows.map(r => r.file), [F189, T301]);
    assert.equal(rows[1].sha1, sha1hex(bufDone));
    assert.equal(rows[1].error, '');
    const att = readCsv(join(md, 'attempts.csv'));
    assert.deepEqual(att.map(r => r.file), [T301]);
    assert.equal(att[0].file, 'strg04m-00301.lmp');
  });

  test('regression: an unsupported-version demo must still be indexed with its error', async (t) => {
    const buf = demoBuf();
    buf[0] = 255;
    const ctx = setup(t, { [V050]: { buf } });
    const fake = useFake(t, ctx.sb, {});
    const res = await run(ctx, [ctx.demo(V050)]);
    assert.deepEqual(fake.launches(), []);
    assert.equal(res.outcomes[0].status, 'error');
    const rows = readCsv(join(ctx.sb.paths.runs, 'strg', 'strg04', 'index.csv'));
    assert.equal(rows.length, 1);
    assert.equal(rows[0].error, 'unsupported demo version 255');
    assert.equal(rows[0].intended, 'm');
  });

  test('regression: reportLine had no text for an incomplete demo', () => {
    assert.equal(reportLine({ file: T301, status: 'incomplete' }),
      'strg04m-00301.lmp  incomplete (no end marker yet; picked up on a later run)');
  });
});

// Names are lower case, so an upper-case file name and a lower-case one land in one map folder.
describe('regression: an upper-case demo file name made a second category group', () => {
  test('regression: STRG04M-… and strg04m-… demos were written as two groups, one overwriting the other', async (t) => {
    const U750 = 'STRG04M-00750.lmp', L751 = 'strg04m-00751.lmp';
    const bufU = demoBuf();
    bufU[0] = 255; // unreadable: indexed in its folder
    const bufL = demoBuf({ tics: 100 });
    const ctx = setup(t, { [U750]: { buf: bufU }, [L751]: { buf: bufL } });
    useFake(t, ctx.sb, { [L751]: ATTEMPT({ lastTic: 99 }) });
    const res = await run(ctx, [ctx.demo(U750), ctx.demo(L751)]);
    // L751 is the only error-free m demo: cutoff = 25% of its own 100 tics, so it is an attempt
    assert.deepEqual(res.outcomes.map(o => o.status), ['error', 'attempt']);
    assert.deepEqual(res.outcomes.map(o => o.dir), [MAP, MAP]);
    assert.deepEqual(res.maps, [MAP]);
    // readdirSync, not existsSync: the file system may not care about case (Windows)
    assert.deepEqual(readdirSync(ctx.sb.paths.runs), ['strg']);
    assert.deepEqual(readdirSync(join(ctx.sb.paths.runs, 'strg')), ['strg04']);
    assert.deepEqual(lsSorted(mapDir(ctx.sb)), ['attempts', 'attempts.csv', 'index.csv', 'strg04m']);
    assert.deepEqual(files(join(mapDir(ctx.sb), 'index.csv')), [U750, L751]);
    assert.deepEqual(files(join(mapDir(ctx.sb), 'attempts.csv')), [L751]);
  });
});

// A file directly in the demo dir whose name starts with '..' is inside it (relative source).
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

// ---- BL12 AC9: the folder is the map ----
describe('processDemos: the folder is the map (BL12 AC9)', () => {
  test('a demo in the demo dir goes to its folder, one outside or at the top by its recorded WAD/map', async (t) => {
    const ctx = setup(t);
    const { sb } = ctx;
    const x = ctx.put('x.lmp', { buf: demoBuf({ tics: 400 }) });
    const y = ctx.put('y.lmp', { buf: demoBuf({ tics: 401 }), dir: 'strg/strg04/Success/strg04o' });
    const bad = ctx.put('bad.lmp', { buf: demoBuf({ tics: 402, footer: false }) });
    const top = join(sb.paths.demos, 'top.lmp');
    writeFileSync(top, demoBuf({ tics: 404 }));
    setMtime(top, T0 - HOUR);
    const z = outsideDemo(ctx, 'z.lmp', demoBuf({ tics: 403 }));
    const fake = useFake(t, sb, { 'x.lmp': ATTEMPT(), 'y.lmp': ATTEMPT(), 'z.lmp': ATTEMPT(), 'top.lmp': ATTEMPT() });
    const res = await run(ctx, [x, y, bad, z, top]);
    const NO_FOOTER = 'no dsda-doom footer (cannot tell the WAD)';
    assert.deepEqual(res.outcomes.map(o => o.status), ['attempt', 'attempt', 'error', 'attempt', 'attempt']);
    assert.deepEqual(res.outcomes.map(o => o.dir),
      ['strg/strg04', 'strg/strg04/success/strg04o', 'strg/strg04', 'strg/strg04', 'strg/strg04']);
    assert.equal(res.outcomes[2].failed, false);
    assert.equal(res.outcomes[2].message, NO_FOOTER);
    assert.deepEqual(res.maps, ['strg/strg04', 'strg/strg04/success/strg04o']);
    const idx = sortedBy(readCsv(join(keyDir(sb, 'strg/strg04'), 'index.csv')), 'file');
    assert.deepEqual(idx.map(r => [r.file, r.error]),
      [['bad.lmp', NO_FOOTER], ['top.lmp', ''], ['x.lmp', ''], ['z.lmp', '']]);
    assert.equal(idx[0].source, 'strg/strg04/bad.lmp');
    assert.equal(idx[1].source, 'top.lmp');
    const succ = keyDir(sb, 'strg/strg04/success/strg04o');
    const yRows = readCsv(join(succ, 'index.csv'));
    assert.deepEqual(yRows.map(r => r.file), ['y.lmp']);
    assert.equal(yRows[0].source, 'strg/strg04/Success/strg04o/y.lmp');
    assert.deepEqual(files(join(succ, 'attempts.csv')), ['y.lmp']);
    assert.deepEqual(fake.launches().map(l => l.demo).sort(), ['top.lmp', 'x.lmp', 'y.lmp', 'z.lmp']);
    // lower case; no views, since every intent is '?'
    assert.deepEqual(readdirSync(keyDir(sb, 'strg/strg04')).sort(), ['attempts', 'attempts.csv', 'index.csv', 'success']);
  });

  test('a demo with an unknown WAD in the demo dir is replayed and indexed in its folder', async (t) => {
    const ctx = setup(t, { [U060]: { buf: demoBuf({ cmdline: '-iwad "DOOM2.WAD" -file "mystery.wad" ' }) } },
      { wads: { 'mystery.wad': '' } });
    const fake = useFake(t, ctx.sb, { [U060]: FINISH({ time: '5:00.00' }) });
    const res = await run(ctx, [ctx.demo(U060)]);
    const o = res.outcomes[0];
    assert.equal(o.status, 'finished', `${o.status}: ${o.message}`);
    assert.equal(o.failed, false);
    assert.equal(o.dir, MAP);
    assert.equal(res.failed, false);
    assert.equal(fake.launches().length, 1);
    assert.deepEqual(lsSorted(join(mapDir(ctx.sb), 'runs')), ['0500.00_strg04m-00060']);
    assert.deepEqual(readdirSync(ctx.sb.paths.runs), ['strg']);
  });

  test('an unreadable demo outside the demo dir is an error and is not placed by its file name', async (t) => {
    const ctx = setup(t);
    mkdirSync(join(ctx.sb.paths.demos, 'strg', 'strg04'), { recursive: true });
    ctx.put(S002, { buf: demoBuf({ tics: 100 }) }); // readable, not run
    const buf = demoBuf();
    buf[0] = 255;
    const out = outsideDemo(ctx, 'strg04m-00001.lmp', buf);
    const fake = useFake(t, ctx.sb, {});
    for (let i = 0; i < 2; i++) {
      const res = await run(ctx, [out]);
      const o = res.outcomes[0];
      assert.equal(o.status, 'error', `run ${i + 1}`);
      assert.equal(o.failed, false);
      assert.equal(o.message, 'unsupported demo version 255');
      assert.deepEqual(readdirSync(ctx.sb.paths.data), []);
      assert.deepEqual(res.maps, []);
      assert.deepEqual(fake.launches(), []);
    }
  });
});

// ---- BL12 AC10-AC11: recorded WAD/map ----
describe('processDemos: recorded WAD/map (BL12 AC10-AC11)', () => {
  test('a new view takes wad and map from the folder reference, not the first demo', async (t) => {
    const N1 = 'strg04m-00001.lmp', N2 = 'strg04m-00002.lmp', N3 = 'strg04m-00003.lmp';
    const ctx = setup(t, {
      [N1]: { buf: demoBuf({ tics: 409, map: 5 }) }, [N2]: { buf: demoBuf({ tics: 410 }) },
      [N3]: { buf: demoBuf({ tics: 411 }) },
    });
    useFake(t, ctx.sb, { [N1]: FINISH({ time: '6:30.00', map: 'MAP05' }), [N2]: ATTEMPT(), [N3]: ATTEMPT() });
    const res = await run(ctx, [ctx.demo(N1), ctx.demo(N2), ctx.demo(N3)]);
    assert.deepEqual(res.maps, [MAP]);
    assert.deepEqual(readdirSync(join(ctx.sb.paths.runs, 'strg')), ['strg04']);
    assert.equal(readFileSync(join(viewDir(ctx.sb, 'strg04m'), 'category.json'), 'utf8'), defaultText('m'));
    // (no UV Speed view: N1, the only finish, is no longer replayed under BL18)
    const idx = sortedBy(readCsv(join(mapDir(ctx.sb), 'index.csv')), 'file');
    // BL18: N1 is named and filed MAP04 but recorded on MAP05: an error, indexed in its folder and never replayed
    assert.deepEqual(idx.map(r => [r.file, r.wad, r.map]), [[N1, '', ''], [N2, 'strg', 'MAP04'], [N3, 'strg', 'MAP04']]);
    assert.match(idx[0].error, /file name strg04m-00001 says MAP04, but the demo is on MAP05; folder strg04 says MAP04/);
  });

  test('a demo recorded on another map stays in its folder and its line names the mismatch', async (t) => {
    const g = await afterFirst(t);
    const P500 = 'strg04m-00500.lmp', P501 = 'strg04m-00501.lmp';
    const p500 = g.put(P500, { buf: demoBuf({ tics: 412, map: 5 }), mtimeMs: NEW_MTIME });
    const p501 = g.put(P501, { buf: demoBuf({ tics: 413 }), mtimeMs: NEW_MTIME });
    g.fake.set({ [P500]: FINISH({ time: '6:30.00', map: 'MAP05' }), [P501]: ATTEMPT() });
    const res = await run(g, [...g.paths, p500, p501], { jobs: 2 });
    // BL18 (user, 2026-12-06): its file name and folder say MAP04, the demo is on MAP05: an error, indexed, not replayed.
    // (A demo recorded elsewhere is still replayed with a mismatch note when none of its names carries a map.)
    const E = 'error: file name strg04m-00500 says MAP04, but the demo is on MAP05; folder strg04 says MAP04, but the demo is on MAP05';
    assert.deepEqual(res.outcomes.map(reportLine), [
      'strg04m-00189.lmp  already indexed', 'strg04m-00100.lmp  already indexed',
      'strg04os-00007.lmp  already indexed', 'strg04m-00002.lmp  already indexed',
      `strg04m-00500.lmp  ${E}`,
      'strg04m-00501.lmp  attempt  ended 0:11.43  sector 12  hp 0  death',
    ]);
    assert.equal(res.outcomes[4].dir, MAP);
    assert.deepEqual(readdirSync(join(g.sb.paths.runs, 'strg')), ['strg04']);
    const r500 = readCsv(join(mapDir(g.sb), 'index.csv')).find(r => r.file === P500);
    assert.ok(r500, 'row 500 indexed');
    assert.match(r500.error, /says MAP04, but the demo is on MAP05/);
    assert.ok(!lsSorted(join(mapDir(g.sb), 'runs')).includes('0630.00_strg04m-00500'), 'never replayed');
  });
});

// ---- BL12 AC15: category.json check ----
describe('processDemos: category.json check (BL12 AC15)', () => {
  const M_DEFAULT = () => defaultCategory({ wad: 'strg', mapFolder: 'strg04', map: 'MAP04', code: 'm' });
  const writeCat = (g, text) => {
    const p = join(viewDir(g.sb, 'strg04m'), 'category.json');
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, text);
    return p;
  };

  test('a category.json with problems is reported, left as written, and the view uses the default', async (t) => {
    const g = givenMap(t);
    writeCat(g, JSON.stringify({ ...M_DEFAULT(), category: 'o', attemptMinTics: -1 }, null, 2) + '\n');
    ageAll(g.sb.paths.data, T0 - 2 * DAY);
    const isCat = k => k === 'category.json';
    const before = only(snapshot(viewDir(g.sb, 'strg04m')), isCat);
    const res = await run(g, g.paths, { jobs: 2 });
    assert.deepEqual(res.warnings, [
      'strg/strg04/strg04m/category.json: category must be "m" (got "o")',
      'strg/strg04/strg04m/category.json: attemptMinTics must be null or a whole number >= 0 (got -1)',
    ]);
    assert.deepEqual(pbJson(g.sb, 'strg04m'), g.PB189);
    // S002 is under the default cutoff 350, not -1
    assert.equal(res.outcomes[3].status, 'short');
    assert.deepEqual(progress(g.sb, 'strg04m'), [day('2', '1', '0.500', '6:10.17', '6:10.17')]);
    sameFiles(before, only(snapshot(viewDir(g.sb, 'strg04m')), isCat), 'strg04m/category.json');
    assert.equal(res.failed, false);
  });

  test('a category.json that is not valid JSON is reported and the view uses the default', async (t) => {
    const g = givenMap(t);
    const p = writeCat(g, '{ not json\n');
    const res = await run(g, g.paths, { jobs: 2 });
    assert.ok(Array.isArray(res.warnings), 'warnings is a list');
    assert.equal(res.warnings.length, 1, JSON.stringify(res.warnings));
    assert.match(res.warnings[0], /^strg\/strg04\/strg04m\/category\.json: not valid JSON/);
    assert.deepEqual(pbJson(g.sb, 'strg04m'), g.PB189);
    assert.equal(readFileSync(p, 'utf8'), '{ not json\n');
  });
});

// ---- BL12 AC17-AC18: intent.csv ----
describe('processDemos: intent.csv (BL12 AC17-AC18)', () => {
  const MY = 'mydemo.lmp', OT = 'other.lmp';
  const given = (t) => {
    const ctx = setup(t, { [MY]: { buf: demoBuf({ tics: 5000 }) }, [OT]: { buf: demoBuf({ tics: 400 }) } });
    const fake = useFake(t, ctx.sb, { [MY]: ATTEMPT(), [OT]: FINISH() });
    const md = mapDir(ctx.sb);
    const intent = text => { mkdirSync(md, { recursive: true }); writeFileSync(join(md, 'intent.csv'), text); };
    return { ...ctx, fake, md, intent };
  };
  const intents = md => Object.fromEntries(readCsv(join(md, 'index.csv')).map(r => [r.file, r.intended]));
  const attIntent = (md, file) => readCsv(join(md, 'attempts.csv')).find(r => r.file === file)?.intended;
  const otherRun = md => join(md, 'runs', '0610.17_other', 'run.json');

  test('intent.csv sets the intent of index, attempts, run.json and views, and removing a line restores it',
    async (t) => {
      const ctx = given(t);
      const { md, fake } = ctx;
      const TEXT1 = 'file,code\nmydemo.lmp,m\nOTHER,m\n';
      ctx.intent(TEXT1);
      const res1 = await run(ctx, [ctx.demo(MY), ctx.demo(OT)]);
      assert.deepEqual(intents(md), { [MY]: 'm', [OT]: 'm' });
      assert.equal(attIntent(md, MY), 'm');
      assert.deepEqual(res1.outcomes.map(reportLine), [
        'mydemo.lmp  attempt  ended 0:11.43  sector 12  hp 0  death',
        'other.lmp  finished 6:10.17  NEW PB: strg04m, strg04',
      ]);
      assert.deepEqual(progress(ctx.sb, 'strg04m'), [day('2', '1', '0.500', '6:10.17', '6:10.17')]);
      const rj1 = readJson(otherRun(md));
      assert.equal(rj1.intended, 'm');
      assert.deepEqual(lsSorted(md), ['attempts', 'attempts.csv', 'index.csv', 'intent.csv', 'runs', 'strg04', 'strg04m']);
      assert.equal(readFileSync(join(md, 'intent.csv'), 'utf8'), TEXT1);
      assert.deepEqual(res1.warnings, []);

      fake.clear();
      ctx.intent('file,code\n');
      const pc = ctx.put('c.lmp', { buf: demoBuf({ tics: 402 }), mtimeMs: T0 - 30 * 60_000 });
      fake.set({ [MY]: ATTEMPT(), [OT]: FINISH(), 'c.lmp': ATTEMPT() });
      const res2 = await run(ctx, [ctx.demo(MY), ctx.demo(OT), pc]);
      assert.deepEqual(fake.launches().map(l => l.demo), ['c.lmp']);
      assert.deepEqual(res2.outcomes.map(o => o.status), ['indexed', 'indexed', 'attempt']);
      assert.deepEqual(intents(md), { [MY]: '?', [OT]: '?', 'c.lmp': '?' });
      assert.equal(attIntent(md, MY), '?');
      assert.deepEqual(progress(ctx.sb, 'strg04m'), [day('1', '1', '1.000', '6:10.17', '6:10.17')]);
      const rj2 = readJson(otherRun(md));
      assert.equal(rj2.intended, '?');
      const { intended: _a, ...rest1 } = rj1;
      const { intended: _b, ...rest2 } = rj2;
      assert.deepEqual(rest2, rest1);
      assert.deepEqual(Object.keys(rj2), Object.keys(rj1));
      assert.equal(pbJson(ctx.sb, 'strg04m').file, OT);
    });

  test('intent.csv warnings are reported with the map key', async (t) => {
    const ctx = given(t);
    ctx.intent('file,code\nghost.lmp,m\nmydemo.lmp,zz\n');
    const res = await run(ctx, [ctx.demo(MY)]);
    assert.deepEqual(res.warnings, [
      'strg/strg04/intent.csv: no demo named ghost.lmp',
      'strg/strg04/intent.csv: unknown category code "zz" for mydemo.lmp (ignored)',
    ]);
    assert.equal(intents(ctx.md)[MY], '?');
    assert.equal(res.failed, false);
  });

  test('processDemos([], { maps }) recomputes a map from intent.csv without replays, and changes nothing when nothing changed',
    async (t) => {
      const ctx = given(t);
      const { md, fake } = ctx;
      await run(ctx, [ctx.demo(MY), ctx.demo(OT)]);
      assert.deepEqual(lsSorted(md), ['attempts', 'attempts.csv', 'index.csv', 'runs', 'strg04', 'strg04m']);
      fake.clear();
      ageAll(ctx.sb.paths.data, T0 - DAY);
      ctx.intent('file,code\nmydemo.lmp,o\nother.lmp,m\n');

      const r2 = await run(ctx, [], { maps: ['strg/strg04', 'strg/strg09'] });
      assert.deepEqual(r2.outcomes, []);
      assert.deepEqual(r2.maps, ['strg/strg04']);
      assert.equal(r2.failed, false);
      assert.deepEqual(r2.warnings, []);
      assert.deepEqual(fake.launches(), []);
      assert.deepEqual(intents(md), { [MY]: 'o', [OT]: 'm' });
      assert.equal(attIntent(md, MY), 'o');
      assert.deepEqual(lsSorted(md),
        ['attempts', 'attempts.csv', 'index.csv', 'intent.csv', 'runs', 'strg04', 'strg04m', 'strg04o']);
      assert.equal(readFileSync(join(viewDir(ctx.sb, 'strg04o'), 'category.json'), 'utf8'), defaultText('o'));
      assert.deepEqual(pbJson(ctx.sb, 'strg04o'), { pb: null });
      assert.deepEqual(progress(ctx.sb, 'strg04o'), [day('1', '0', '0.000', '', '')]);
      assert.equal(readJson(otherRun(md)).intended, 'm');
      assert.equal(existsSync(keyDir(ctx.sb, 'strg/strg09')), false);

      // aged again so that a rewrite with the same bytes still shows in the mtimes
      ageAll(ctx.sb.paths.data, T0 - DAY / 2);
      const snap = snapshot(ctx.sb.paths.data);
      const r3 = await run(ctx, [], { maps: ['strg/strg04'] });
      assert.deepEqual(r3.outcomes, []);
      assert.deepEqual(r3.maps, ['strg/strg04']);
      assert.deepEqual(fake.launches(), []);
      sameFiles(snap, snapshot(ctx.sb.paths.data), 'data/');
    });
});

// BL1 AC5: retrace replays demos that are already indexed (same bytes) and refreshes what they produce.
const ATTEMPT_DEATH = () => ({
  exitCode: 0,
  files: { 'trace.csv': trace([...START_LINES,
    traceLine({ tic: 380, type: 'damage', sector: 12, health: 0, kills: 5, items: 2, secrets: 1,
      detail: 'amount=30;source=SARG;inflictor=SARG' }),
    traceLine({ tic: 380, type: 'death', sector: 12, health: 0, kills: 5, items: 2, secrets: 1,
      detail: 'killer=SARG;inflictor=SARG;damage=30' }),
    traceLine({ tic: 399, sector: 12, health: 0, kills: 5, items: 2, secrets: 1 })]) },
});
const RETRACE_SCENARIOS = {
  [F189]: FINISH({ analysis: TYSON }),
  [A100]: ATTEMPT_DEATH(),
  [O007]: FINISH({ time: '7:00.00', kills: '0/0', analysis: NOMO_100S }),
  [S002]: ATTEMPT({ health: 50, lastTic: 99 }),
};
const rowOf = (p, file) => readCsv(p).find(r => r.file === file);

describe('processDemos retrace (BL1 AC5)', () => {
  test('retrace replays every indexed demo; NEW PB only for a view it newly satisfies', async (t) => {
    const g = await afterFirst(t);
    g.fake.set(RETRACE_SCENARIOS);
    const r = await run(g, g.paths, { retrace: true });
    assert.equal(g.fake.launches().length, 4);
    assert.equal(r.failed, false);
    assert.deepEqual(r.outcomes.map(o => o.status).filter(s => s === 'indexed'), []);
    assert.deepEqual(r.outcomes.map(o => o.status), ['finished', 'attempt', 'finished', 'short']);
    // 189 now also satisfies Tyson (new view strg04t); its existing views keep their PB
    assert.deepEqual(r.outcomes[0].newPb, ['strg04t']);
    assert.deepEqual(r.outcomes[2].newPb, []);
    assert.deepEqual(r.maps, ['strg/strg04']);
  });

  test('retrace rewrites the attempts row and the index row from the new replay', async (t) => {
    const g = await afterFirst(t);
    const md = mapDir(g.sb);
    assert.equal(rowOf(join(md, 'attempts.csv'), A100).killer, '');
    g.fake.set(RETRACE_SCENARIOS);
    await run(g, g.paths, { retrace: true });
    const att = readCsv(join(md, 'attempts.csv'));
    assert.deepEqual(att.map(x => x.file).sort(), [A100, S002].sort());
    assert.deepEqual(pick(rowOf(join(md, 'attempts.csv'), A100), ['cause', 'deathTic', 'killer', 'inflictor', 'damage']),
      { cause: 'death', deathTic: '380', killer: 'SARG', inflictor: 'SARG', damage: '30' });
    const idx = readCsv(join(md, 'index.csv'));
    assert.equal(idx.length, 4);
    assert.equal(rowOf(join(md, 'index.csv'), F189).satisfied, 'm;t');
    assert.deepEqual(readJson(join(md, 'runs', '0610.17_strg04m-00189', 'run.json')).satisfied, ['m', 't']);
    assert.deepEqual(pbJson(g.sb, 'strg04m'), g.PB189);
  });

  test('a failed replay during retrace keeps the old index and attempts rows', async (t) => {
    const g = await afterFirst(t);
    const md = mapDir(g.sb);
    const idxBefore = rowOf(join(md, 'index.csv'), A100);
    const attBefore = rowOf(join(md, 'attempts.csv'), A100);
    g.fake.set({ ...RETRACE_SCENARIOS, [A100]: FAIL });
    const r = await run(g, g.paths, { retrace: true });
    assert.equal(r.failed, true);
    assert.equal(r.outcomes[1].status, 'failed');
    assert.deepEqual(rowOf(join(md, 'index.csv'), A100), idxBefore);
    assert.deepEqual(rowOf(join(md, 'attempts.csv'), A100), attBefore);
    assert.equal(readCsv(join(md, 'index.csv')).length, 4);
  });

  test('retrace still refuses a known file whose bytes changed', async (t) => {
    const g = await afterFirst(t);
    g.put(A100, { buf: demoBuf({ tics: 777 }) });
    g.fake.set(RETRACE_SCENARIOS);
    const r = await run(g, [g.demo(A100)], { retrace: true });
    assert.equal(r.outcomes[0].status, 'error');
    assert.match(r.outcomes[0].message, /changed since it was indexed/);
    assert.deepEqual(g.fake.launches(), []);
  });

  test('without retrace indexed demos are still skipped', async (t) => {
    const g = await afterFirst(t);
    g.fake.set(RETRACE_SCENARIOS);
    const r = await run(g, g.paths);
    assert.deepEqual(r.outcomes.map(o => o.status), ['indexed', 'indexed', 'indexed', 'indexed']);
    assert.deepEqual(g.fake.launches(), []);
  });
});

describe('retrace regressions (BL1 review)', () => {
  test('regression: retrace kept a stale attempts row when the new trace has no tic rows', async (t) => {
    const g = await afterFirst(t);
    const md = mapDir(g.sb);
    assert.ok(rowOf(join(md, 'attempts.csv'), A100));
    g.fake.set({ ...RETRACE_SCENARIOS, [A100]: NO_TIC_ROWS });
    const r = await run(g, g.paths, { retrace: true });
    assert.equal(r.outcomes[1].status, 'error');
    assert.equal(rowOf(join(md, 'index.csv'), A100).error, 'trace has no tic rows');
    assert.equal(rowOf(join(md, 'attempts.csv'), A100), undefined);
  });

  test('regression: retrace left the old run folder when the time changed', async (t) => {
    const g = await afterFirst(t);
    const runs = join(mapDir(g.sb), 'runs');
    assert.ok(lsSorted(runs).includes('0610.17_strg04m-00189'));
    g.fake.set({ ...RETRACE_SCENARIOS, [F189]: FINISH({ time: '6:10.20' }) });
    await run(g, g.paths, { retrace: true });
    const after = lsSorted(runs);
    assert.ok(after.includes('0610.20_strg04m-00189'), after.join(', '));
    assert.ok(!after.includes('0610.17_strg04m-00189'), after.join(', '));
    assert.ok(after.includes('0700.00_strg04os-00007'), after.join(', '));
  });

  test('regression: retrace left the run folder of a demo that no longer finishes', async (t) => {
    const g = await afterFirst(t);
    const runs = join(mapDir(g.sb), 'runs');
    g.fake.set({ ...RETRACE_SCENARIOS, [F189]: ATTEMPT_DEATH() });
    await run(g, g.paths, { retrace: true });
    assert.deepEqual(lsSorted(runs), ['0700.00_strg04os-00007']);
    assert.ok(rowOf(join(mapDir(g.sb), 'attempts.csv'), F189));
  });

  test('a failed replay during retrace keeps the run folder', async (t) => {
    const g = await afterFirst(t);
    const runs = join(mapDir(g.sb), 'runs');
    g.fake.set({ ...RETRACE_SCENARIOS, [F189]: FAIL });
    await run(g, g.paths, { retrace: true });
    assert.ok(lsSorted(runs).includes('0610.17_strg04m-00189'));
  });
});

describe("processDemos: a player's view set beside the user's (BL19 AC10)", () => {
  const PDIR = (owner) => `${DIR}/others/${owner}`;
  const P4 = 'player4';
  const P5 = 'player5';
  const NOMO_OFF = 0;
  const mapPath = ctx => mapDir(ctx.sb);
  const views = ctx => lsSorted(mapPath(ctx)).filter(n => existsSync(join(mapPath(ctx), n, 'category.json'))).sort();
  const idxRows = ctx => readCsv(join(mapPath(ctx), 'index.csv'));
  const inView = (ctx, view, rel) => join(mapPath(ctx), view, ...rel.split('/'));
  // a player's demo in its own folder; returns its path
  const pdemo = (ctx, owner, name, buf) => {
    ctx.put(name, { buf, dir: PDIR(owner) });
    return ctx.demo(name, PDIR(owner));
  };
  // the user's outputs that a player's demo must not change: view analysis files and the user's attempts.csv
  const keepUser = k => /^strg04m?\/analysis\//.test(k) || k === 'attempts.csv';
  const userBytes = ctx => {
    const out = {};
    for (const rel of walk(mapPath(ctx)).filter(keepUser).sort()) {
      out[rel] = sha1hex(readFileSync(join(mapPath(ctx), ...rel.split('/'))));
    }
    return out;
  };
  const userRows = ctx => idxRows(ctx).filter(r => r.owner === '');
  // the user's F189 finish (PB 6:10.17, cutoff 350) and A100 attempt, processed as the user's own batch
  const userBatch = (t) => {
    const ctx = setup(t, { [F189]: { buf: demoBuf({ tics: 400 }) }, [A100]: { buf: demoBuf({ tics: 401 }) } });
    const fake = useFake(t, ctx.sb, { [F189]: FINISH(), [A100]: ATTEMPT() });
    return { ctx, fake };
  };

  test("processDemos leaves the user's pb.json, progress.csv, attempts.csv and view list unchanged when a player's faster finish and attempt are added", async (t) => {
    const { ctx, fake } = userBatch(t);
    await run(ctx, [ctx.demo(F189), ctx.demo(A100)]);
    const before = userBytes(ctx);
    const rowsBefore = userRows(ctx);
    fake.set({ [F189]: FINISH(), [A100]: ATTEMPT(), 'strg04m-00190.lmp': FINISH({ time: '5:00.00' }), 'strg04m-00191.lmp': ATTEMPT() });
    await run(ctx, [pdemo(ctx, P4, 'strg04m-00190.lmp', demoBuf({ tics: 402 })), pdemo(ctx, P4, 'strg04m-00191.lmp', demoBuf({ tics: 401 }))]);
    assert.deepEqual(userBytes(ctx), before, "the user's pb.json, progress.csv and attempts.csv bytes");
    assert.deepEqual(userRows(ctx), rowsBefore, "the user's index rows");
    assert.deepEqual(views(ctx), ['player4', 'player4m', 'strg04', 'strg04m'], 'the views: the user\'s two and the player\'s own');
    assert.ok(!existsSync(join(mapPath(ctx), 'strg04o')), 'no strg04o view');
  });

  test("processDemos creates no user view for a player's NoMo attempt; the player's own view holds it", async (t) => {
    const { ctx, fake } = userBatch(t);
    await run(ctx, [ctx.demo(F189)]);
    fake.set({ [F189]: FINISH(), 'strg04o-00007.lmp': ATTEMPT() });
    await run(ctx, [pdemo(ctx, P4, 'strg04o-00007.lmp', demoBuf({ tics: 400, nomonsters: 1 }))]);
    assert.ok(!existsSync(join(mapPath(ctx), 'strg04o')), 'no strg04o/ view');
    const v = inView(ctx, 'player4o', 'category.json');
    assert.ok(existsSync(v), 'player4o/category.json');
    assert.deepEqual(readJson(inView(ctx, 'player4o', 'analysis/pb.json')), { pb: null });
    const prog = readCsv(inView(ctx, 'player4o', 'analysis/progress.csv'));
    assert.equal(prog.length, 1);
    assert.equal(prog[0].attempts, '1');
    assert.equal(prog[0].finishes, '0');
    assert.deepEqual(readCsv(join(mapPath(ctx), 'attempts', P4, 'attempts.csv')).map(r => r.file), ['strg04o-00007.lmp']);
  });

  test("processDemos gives a player's finished NoMo run its own view's PB and reports it there", async (t) => {
    const { ctx, fake } = userBatch(t);
    await run(ctx, [ctx.demo(F189)]);
    const userPbBefore = readFileSync(inView(ctx, 'strg04', 'analysis/pb.json'));
    fake.set({ [F189]: FINISH(), 'strg04o-00007.lmp': FINISH({ time: '7:00.00', analysis: NOMO }) });
    const r = await run(ctx, [pdemo(ctx, P4, 'strg04o-00007.lmp', demoBuf({ tics: 420, nomonsters: 1 }))]);
    assert.equal(readJson(inView(ctx, 'player4o', 'analysis/pb.json')).pb, 'runs/player4_0700.00_strg04o-00007');
    assert.deepEqual(readFileSync(inView(ctx, 'strg04', 'analysis/pb.json')), userPbBefore, "the user's UV Speed pb.json unchanged");
    assert.deepEqual(r.outcomes[0].newPb, ['player4o']);
    assert.ok(reportLine(r.outcomes[0]).includes('NEW PB: player4o'), reportLine(r.outcomes[0]));
  });

  test("processDemos keeps two players' views apart: each PB is that player's fastest", async (t) => {
    const { ctx, fake } = userBatch(t);
    await run(ctx, [ctx.demo(F189)]);
    fake.set({ [F189]: FINISH(), 'strg04m-00190.lmp': FINISH({ time: '6:00.00' }), 'strg04m-00191.lmp': FINISH({ time: '5:00.00' }) });
    await run(ctx, [pdemo(ctx, P4, 'strg04m-00190.lmp', demoBuf({ tics: 402 })), pdemo(ctx, P5, 'strg04m-00191.lmp', demoBuf({ tics: 401 }))]);
    assert.equal(readJson(inView(ctx, 'player4m', 'analysis/pb.json')).pb, 'runs/player4_0600.00_strg04m-00190');
    assert.equal(readJson(inView(ctx, 'player5m', 'analysis/pb.json')).pb, 'runs/player5_0500.00_strg04m-00191');
    assert.equal(readJson(inView(ctx, 'strg04m', 'analysis/pb.json')).pb, `runs/${'0610.17_strg04m-00189'}`);
  });

  test("regression: a player's demo at another complevel adds no complevel note to the user's index row", async (t) => {
    const ctx = setup(t, { [F189]: { buf: demoBuf({ tics: 400 }) } });
    const fake = useFake(t, ctx.sb, { [F189]: FINISH(), 'strg04m-00190.lmp': FINISH({ time: '6:00.00' }), 'strg04m-00191.lmp': ATTEMPT() });
    await run(ctx, [ctx.demo(F189)]);
    const before = userRows(ctx).map(r => r.check);
    assert.deepEqual(before, ['']);
    const boom = CMD.replace('"STRG.wad" ', '"STRG.wad" -complevel 9 ');
    await run(ctx, [pdemo(ctx, P4, 'strg04m-00190.lmp', demoBuf({ tics: 402, cmdline: boom })),
      pdemo(ctx, P4, 'strg04m-00191.lmp', demoBuf({ tics: 401, cmdline: boom }))]);
    assert.deepEqual(userRows(ctx).map(r => r.check), before, "the user's check unchanged");
    const playerChecks = idxRows(ctx).filter(r => r.owner === P4).map(r => r.check);
    assert.equal(playerChecks.length, 2);
    for (const c of playerChecks) assert.ok(c.includes('complevel 9'), c);
    assert.ok(fake.launches().length >= 3);
  });

  test("processDemos of only a player's demos builds the player's view set and does not fail (no user demo in the map)", async (t) => {
    const ctx = setup(t, {});
    useFake(t, ctx.sb, { 'strg04m-00190.lmp': FINISH({ time: '5:00.00' }), 'strg04o-00007.lmp': ATTEMPT() });
    const r = await run(ctx, [pdemo(ctx, P4, 'strg04m-00190.lmp', demoBuf({ tics: 402 })),
      pdemo(ctx, P4, 'strg04o-00007.lmp', demoBuf({ tics: 400, nomonsters: 1 }))]);
    assert.equal(r.failed, false);
    assert.deepEqual(r.outcomes.map(o => o.status), ['finished', 'attempt']);
    assert.deepEqual(views(ctx), ['player4', 'player4m', 'player4o']);
    for (const v of ['player4m', 'player4o']) {
      assert.ok(existsSync(inView(ctx, v, 'category.json')), `${v}/category.json`);
      assert.ok(existsSync(inView(ctx, v, 'analysis/pb.json')), `${v}/analysis/pb.json`);
      assert.ok(existsSync(inView(ctx, v, 'analysis/progress.csv')), `${v}/analysis/progress.csv`);
    }
    const cat = readJson(inView(ctx, 'player4m', 'category.json'));
    assert.equal(cat.wad, 'strg');
    assert.equal(cat.map, 'MAP04');
    assert.ok(readJson(inView(ctx, 'player4m', 'analysis/pb.json')).pb.startsWith('runs/player4_0500.00_'));
    for (const d of ['strg04', 'strg04m', 'strg04o']) assert.ok(!existsSync(join(mapPath(ctx), d)), `no ${d} directory`);
    assert.deepEqual(readCsv(join(mapPath(ctx), 'attempts.csv')), [], "the user's attempts.csv holds no rows");
    const rows = idxRows(ctx);
    assert.equal(rows.length, 2);
    assert.ok(rows.every(x => x.owner === P4));
  });

  test("processDemos of only a player's attempts (no finish of any owner) builds their views with no PB and does not fail", async (t) => {
    const ctx = setup(t, {});
    useFake(t, ctx.sb, { 'strg04o-00007.lmp': ATTEMPT() });
    const r = await run(ctx, [pdemo(ctx, P4, 'strg04o-00007.lmp', demoBuf({ tics: 400, nomonsters: 1 }))]);
    assert.equal(r.failed, false);
    assert.deepEqual(readJson(inView(ctx, 'player4o', 'analysis/pb.json')), { pb: null });
    assert.ok(!existsSync(join(mapPath(ctx), 'strg04o')), 'no strg04o/ view');
  });

  test("regression: a player's view folder is not written over a folder the map keeps", async (t) => {
    // owner 'runs' with a UV Speed demo: its view would be the map's runs/ folder
    const { ctx, fake } = userBatch(t);
    await run(ctx, [ctx.demo(F189)]);
    const before = userBytes(ctx);
    fake.set({ [F189]: FINISH(), 'strg04-00190.lmp': FINISH({ time: '6:00.00' }) });
    await run(ctx, [pdemo(ctx, 'runs', 'strg04-00190.lmp', demoBuf({ tics: 402 }))]);
    const row = idxRows(ctx).find(r => r.owner === 'runs');
    assert.ok(row, "the player's row is indexed");
    assert.match(row.error, /runs/, 'the error names the clash');
    assert.ok(!existsSync(join(mapPath(ctx), 'runs', 'category.json')), 'no view written over runs/');
    assert.deepEqual(userBytes(ctx), before, "the user's files unchanged");
  });
});

// BL24 AC8: the milestone count is stored in index.csv (finished rows) and attempts.csv when the demo is processed
describe('BL24 AC8: the milestone count is stored', () => {
  const MS_LINES = [
    { id: 10, special: 38, tag: 3, trigger: 'S1', action: 'Floor lower to lowest adjacent' },
    { id: 11, special: 103, tag: 4, trigger: 'S1', action: 'Door open stay' },
  ];
  const eventRow = (tic, tag) => traceLine({ tic, type: 'line_use',
    detail: `line=${tag === 3 ? 10 : 11};special=${tag === 3 ? 38 : 103};tag=${tag}` });
  const putLines = (sb, doc = MS_LINES) => {
    mkdirSync(join(mapDir(sb), 'map'), { recursive: true });
    writeFileSync(join(mapDir(sb), 'map', 'lines.json'), JSON.stringify(doc));
  };
  const withTrace = (scn, text) => ({ ...scn, files: { ...scn.files, 'trace.csv': text } });
  // 3 milestones: tag 3, tag 4, the exit
  const FINISH_MS = () => withTrace(FINISH(), trace([...START_LINES, eventRow(1, 3), eventRow(2, 4),
    traceLine({ tic: 2, type: 'exit', detail: 'secret=0' })]));
  // 1 milestone: tag 3
  const ATTEMPT_MS = () => withTrace(ATTEMPT(), trace([...START_LINES, eventRow(1, 3), traceLine({ tic: 399, health: 0 })]));
  const OLD_INDEX = INDEX_COLUMNS.filter(c => c !== 'milestones');
  const OLD_ATTEMPTS = ATTEMPT_COLUMNS.filter(c => c !== 'milestones');

  // F189 (finished) and A100 (attempt) with the given scenarios
  function given(t, { lines = MS_LINES, fin = FINISH_MS(), att = ATTEMPT_MS() } = {}) {
    const ctx = setup(t, { [F189]: { buf: demoBuf({ tics: 400 }) }, [A100]: { buf: demoBuf({ tics: 401 }) } });
    const fake = useFake(t, ctx.sb, { [F189]: fin, [A100]: att });
    if (lines) putLines(ctx.sb, lines);
    return { ...ctx, fake, paths: [ctx.demo(F189), ctx.demo(A100)] };
  }
  const idxOf = (g, file) => rowOf(join(mapDir(g.sb), 'index.csv'), file);
  const attOf = (g, file) => rowOf(join(mapDir(g.sb), 'attempts.csv'), file);

  test('a finished run\'s index row gets the count of its trace; an unfinished row stays empty', async (t) => {
    const g = given(t);
    await run(g, g.paths);
    assert.equal(idxOf(g, F189).milestones, '3');
    assert.equal(idxOf(g, A100).milestones, '');
  });

  test('an attempt\'s attempts.csv row gets the count of its trace', async (t) => {
    const g = given(t);
    await run(g, g.paths);
    assert.equal(attOf(g, A100).milestones, '1');
  });

  test('with no lines.json the column is empty, not 0', async (t) => {
    const g = given(t, { lines: null });
    await run(g, g.paths);
    assert.equal(idxOf(g, F189).milestones, '');
    assert.equal(attOf(g, A100).milestones, '');
  });

  test('a trace with no milestone events counts 0 (attempt) and 1 (the exit, finished) when lines.json exists', async (t) => {
    const g = given(t, { fin: FINISH(), att: ATTEMPT() });
    await run(g, g.paths);
    assert.equal(idxOf(g, F189).milestones, '1');
    assert.equal(attOf(g, A100).milestones, '0');
  });

  test('the stored count is the count the query computes from the kept traces', async (t) => {
    const { gunzipSync } = await import('node:zlib');
    const { milestoneCount } = await import('../../scripts/lib/timeline.mjs');
    const g = given(t);
    await run(g, g.paths);
    const finText = readFileSync(join(mapDir(g.sb), 'runs', '0610.17_strg04m-00189', 'trace.csv'), 'utf8');
    const attText = gunzipSync(readFileSync(join(mapDir(g.sb), 'attempts', 'strg04m-00100.csv.gz'))).toString('utf8');
    assert.equal(milestoneCount(finText, MS_LINES), Number(idxOf(g, F189).milestones));
    assert.equal(milestoneCount(attText, MS_LINES), Number(attOf(g, A100).milestones));
    assert.deepEqual([milestoneCount(finText, MS_LINES), milestoneCount(attText, MS_LINES)], [3, 1]);
  });

  test('rows already in the index and attempts files (old header) keep an empty count when new demos are processed', async (t) => {
    const g = given(t);
    const old = idxRow({ file: F200, source: src(F200), sha1: 's200', finished: 'true', recorded: REC, time: '6:30.00',
      timeTics: '13650', intended: 'm', category: 'UV Max', satisfied: 'm', wad: 'strg', map: 'MAP04' });
    writeFileSync(join(mapDir(g.sb), 'index.csv'), toCsv([old], OLD_INDEX));
    const oldAtt = { file: S002, intended: 'm', sha1: 's002', endTic: '99', endTime: '0:02.86', endSector: '12', health: '50',
      cause: 'reset', kills: '5', items: '2', secrets: '1', deathTic: '', killer: '', inflictor: '', damage: '',
      endX: '0', endY: '0', deathX: '', deathY: '' };
    writeFileSync(join(mapDir(g.sb), 'attempts.csv'), toCsv([oldAtt], OLD_ATTEMPTS));
    await run(g, g.paths);
    assert.match(firstLine(join(mapDir(g.sb), 'index.csv')), /,check,milestones$/);
    assert.match(firstLine(join(mapDir(g.sb), 'attempts.csv')), /,deathY,milestones$/);
    assert.equal(idxOf(g, F200).milestones, '');
    assert.equal(idxOf(g, F189).milestones, '3');
    assert.equal(attOf(g, S002).milestones, '');
    assert.equal(attOf(g, A100).milestones, '1');
  });

  test('a row written with the column keeps its stored value when new demos are processed', async (t) => {
    const g = given(t);
    const kept = idxRow({ file: F201, source: src(F201), sha1: 's201', finished: 'true', recorded: REC, time: '6:31.00',
      timeTics: '13685', intended: 'm', category: 'UV Max', satisfied: 'm', wad: 'strg', map: 'MAP04', milestones: '7' });
    writeFileSync(join(mapDir(g.sb), 'index.csv'), toCsv([kept], INDEX_COLUMNS));
    await run(g, g.paths);
    assert.equal(idxOf(g, F201).milestones, '7');
    assert.equal(idxOf(g, F189).milestones, '3');
  });

  test('a demo already indexed is counted only when retraced', async (t) => {
    const g = given(t, { lines: null });
    await run(g, g.paths);
    assert.equal(idxOf(g, F189).milestones, '');
    putLines(g.sb);
    await run(g, g.paths);
    assert.equal(idxOf(g, F189).milestones, '');
    await run(g, g.paths, { retrace: true });
    assert.equal(idxOf(g, F189).milestones, '3');
    assert.equal(attOf(g, A100).milestones, '1');
  });

  test('lines.json in the { lines: [...] } form is read', async (t) => {
    const g = given(t, { lines: { lines: MS_LINES } });
    await run(g, g.paths);
    assert.equal(idxOf(g, F189).milestones, '3');
  });
});

// BR5: a file open in another program (Excel holds index.csv) stops the run before anything is written
describe('regression: a locked output file stops the run with a clear message (BR5)', () => {
  test('lockedFiles lists the existing output files that cannot be opened for writing', async () => {
    const { lockedFiles } = await loadRun();
    const dir = mkdtempSync(join(tmpdir(), 'dra-lock-'));
    try {
      mkdirSync(join(dir, 'strg04m', 'analysis'), { recursive: true });
      writeFileSync(join(dir, 'index.csv'), 'a\n');
      writeFileSync(join(dir, 'attempts.csv'), 'a\n');
      writeFileSync(join(dir, 'strg04m', 'analysis', 'progress.csv'), 'a\n');
      const busy = (p) => { if (/index\.csv$|progress\.csv$/.test(p)) throw Object.assign(new Error('busy'), { code: 'EBUSY' }); return 1; };
      assert.deepEqual(lockedFiles(dir, { open: busy, close: () => {} }).sort(), ['index.csv', 'strg04m/analysis/progress.csv']);
      assert.deepEqual(lockedFiles(dir, { open: () => 1, close: () => {} }), []);
      const other = () => { throw Object.assign(new Error('nope'), { code: 'ENOENT' }); };
      assert.throws(() => lockedFiles(dir, { open: other, close: () => {} }), /nope/);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test('processDemos stops before replaying or writing when index.csv is open elsewhere', { timeout: 60000 }, async (t) => {
    if (process.platform !== 'win32') { t.skip('Windows file sharing only'); return; }
    const ctx = setup(t, { [F189]: { buf: demoBuf() } });
    mkdirSync(mapDir(ctx.sb), { recursive: true });
    const idx = join(mapDir(ctx.sb), 'index.csv');
    writeFileSync(idx, '');
    const fake = useFake(t, ctx.sb, { [F189]: FINISH() });
    const held = await holdOpen(idx, 4000);
    if (!held) { t.skip('pwsh not available'); return; }
    if (held.error) { t.skip(held.error); return; }
    await assert.rejects(run(ctx, [ctx.demo(F189)]), /close index\.csv and run again/);
    await held.released;
    assert.equal(existsSync(join(mapDir(ctx.sb), 'runs')), false, 'a run folder was written');
  });
});

// A map that makes some kills impossible (unreachable.json, user, 2026-12-16): a max run misses exactly that many.
describe('unreachable.json: kills a map makes impossible (user, 2026-12-16)', () => {
  const MISSED3 = { analysis: SPEED_ONLY, kills: '221/224' };   // the engine says: 3 missed, not UV Max
  const writeAllowance = (sb, obj) => writeFileSync(join(mapDir(sb), 'unreachable.json'), typeof obj === 'string' ? obj : JSON.stringify(obj));

  test('a new replay that missed exactly the allowed kills satisfies UV Max, with no category note', async (t) => {
    const ctx = setup(t, { [F189]: { buf: demoBuf({ tics: 400 }) } });
    mkdirSync(mapDir(ctx.sb), { recursive: true });
    writeAllowance(ctx.sb, { kills: 3, monsters: [1, 2, 3], note: 'sealed closets' });
    useFake(t, ctx.sb, { [F189]: FINISH(MISSED3) });
    const res = await run(ctx, [ctx.demo(F189)]);
    assert.deepEqual(res.warnings, []);
    const row = rowOf(join(mapDir(ctx.sb), 'index.csv'), F189);
    assert.equal(row.satisfied, 'm');
    assert.equal(row.check, '');
    assert.deepEqual(readJson(join(mapDir(ctx.sb), 'runs', '0610.17_strg04m-00189', 'run.json')).satisfied, ['m']);
    assert.equal(pbJson(ctx.sb, 'strg04m').file, F189);
  });

  test('without the file the same replay is not UV Max and says so', async (t) => {
    const ctx = setup(t, { [F189]: { buf: demoBuf({ tics: 400 }) } });
    useFake(t, ctx.sb, { [F189]: FINISH(MISSED3) });
    await run(ctx, [ctx.demo(F189)]);
    const row = rowOf(join(mapDir(ctx.sb), 'index.csv'), F189);
    assert.equal(row.satisfied, '');
    assert.match(row.check, /does not satisfy m/);
  });

  test('adding the file later fixes the stored rows and run.json on the next update, with no replay', async (t) => {
    const ctx = setup(t, { [F189]: { buf: demoBuf({ tics: 400 }) } });
    const fake = useFake(t, ctx.sb, { [F189]: FINISH(MISSED3) });
    await run(ctx, [ctx.demo(F189)]);
    fake.clear();
    writeAllowance(ctx.sb, { kills: 3 });
    const res = await run(ctx, [], { maps: [MAP] });
    assert.deepEqual(res.warnings, []);
    assert.equal(fake.launches().length, 0, 'no replay');
    const row = rowOf(join(mapDir(ctx.sb), 'index.csv'), F189);
    assert.equal(row.satisfied, 'm');
    assert.equal(row.check, '');
    assert.deepEqual(readJson(join(mapDir(ctx.sb), 'runs', '0610.17_strg04m-00189', 'run.json')).satisfied, ['m']);
    assert.equal(pbJson(ctx.sb, 'strg04m').file, F189);
  });

  test('a run that missed more than the allowance stays out of UV Max', async (t) => {
    const ctx = setup(t, { [F189]: { buf: demoBuf({ tics: 400 }) } });
    mkdirSync(mapDir(ctx.sb), { recursive: true });
    writeAllowance(ctx.sb, { kills: 2 });
    useFake(t, ctx.sb, { [F189]: FINISH(MISSED3) });
    await run(ctx, [ctx.demo(F189)]);
    assert.equal(rowOf(join(mapDir(ctx.sb), 'index.csv'), F189).satisfied, '');
  });

  test('a broken or invalid unreachable.json is a warning and gives no allowance', async (t) => {
    for (const [text, re] of [['{ nope', /unreachable\.json: not valid JSON/], [JSON.stringify({ kills: -1 }), /unreachable\.json: kills must be a whole number/]]) {
      const ctx = setup(t, { [F189]: { buf: demoBuf({ tics: 400 }) } });
      mkdirSync(mapDir(ctx.sb), { recursive: true });
      writeAllowance(ctx.sb, text);
      useFake(t, ctx.sb, { [F189]: FINISH(MISSED3) });
      const res = await run(ctx, [ctx.demo(F189)]);
      assert.match(res.warnings.join(';'), re);
      assert.equal(rowOf(join(mapDir(ctx.sb), 'index.csv'), F189).satisfied, '');
    }
  });
});
