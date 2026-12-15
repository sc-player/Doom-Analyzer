// Attempts as runs (user, 2026-12-05: "build attempts into the pipeline as full fledged runs, just with a termination at a
// death event"): the query CLI loads attempts (attempts.csv + kept traces attempts/<stem>.csv.gz) as runs that end in a
// death or reset; --finished keeps the finished runs only.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

import { INDEX_COLUMNS, ATTEMPT_COLUMNS } from '../../scripts/lib/category.mjs';
import { parseCsv, toCsv } from '../../scripts/lib/demo.mjs';
import { withSandbox } from '../helpers/sandbox.mjs';
import { mapWithOthers } from '../helpers/others-fixture.mjs';
import { RENAMES, AMMO_RENAMES, assertRenamed } from '../helpers/field-names.mjs';

const CLI = fileURLToPath(new URL('../../scripts/query.mjs', import.meta.url));
const HEADER = 'tic,type,x,y,z,angle,speed,sector,health,armor,weapon,kills,items,secrets,fwd,side,turn,buttons,detail';
const row = ({ tic, type = 'tic', sector = 0, kills = 0, detail = '' }) =>
  `${tic},${type},0.00,0.00,0.00,90.00,0.000,${sector},100,0,1,${kills},0,0,0,0,0,0,${detail}`;
const LINES = [
  { id: 10, special: 38, tag: 3, trigger: 'S1', action: 'Floor lower to lowest adjacent' },
  { id: 11, special: 103, tag: 4, trigger: 'S1', action: 'Door open stay' },
  { id: 12, special: 11, tag: 0, trigger: 'S1', action: 'Exit level' },
];

// tag 3 at t3, tag 4 at t4 (left out when past the end), the exit at end when finished; sectors 1 -> 2 -> 3
function trace({ t3, t4, end, finished = true }) {
  const rows = [];
  for (let t = 0; t <= end; t++) rows.push({ tic: t, sector: t < t3 ? 1 : t < t4 ? 2 : 3 });
  if (t3 <= end) rows.push({ tic: t3, type: 'line_use', sector: 1, detail: 'line=10;special=38;tag=3' });
  if (t4 <= end) rows.push({ tic: t4, type: 'line_use', sector: 2, detail: 'line=11;special=103;tag=4' });
  if (finished) {
    rows.push({ tic: end, type: 'line_use', sector: 3, detail: 'line=12;special=11;tag=0' });
    rows.push({ tic: end, type: 'exit', sector: 3, detail: 'secret=0' });
  }
  return [HEADER, ...rows.sort((a, b) => a.tic - b.tic).map(row)].join('\n') + '\n';
}

const idx = (file, time, timeTics, milestones = '') => ({
  ...Object.fromEntries(INDEX_COLUMNS.map(c => [c, ''])),
  file, intended: 'm', source: `strg/strg04/${file}`, recorded: '2026-11-20T10:00:00.000Z', wad: 'strg', map: 'MAP04',
  tics: String(timeTics + 10), finished: 'true', time, timeTics: String(timeTics), category: 'UV Max', satisfied: 'm', milestones,
});

// two finished UV Max runs (00189 the PB, 00239); attempts 00001 (died at 45, after tag 3), 00002 (reset at 15),
// 00003 (no kept trace) and a NoMo attempt 00004
// stored: { '<number>': count } puts a stored milestone count in the index rows (00189, 00239) and attempts rows (00001-00004);
// without it the files are the old ones (an empty index column, the 5-column attempts header)
function setup(t, { stored } = {}) {
  const st = n => (stored && stored[n] != null ? String(stored[n]) : '');
  const sb = withSandbox(t, {});
  const md = join(sb.paths.runs, 'strg', 'strg04');
  const put = (rel, data) => { const p = join(md, ...rel.split('/')); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, data); };
  put('map/lines.json', JSON.stringify(LINES));
  put('map/things.json', '[]');
  put('index.csv', toCsv([idx('strg04m-00189.lmp', '0:02.86', 100, st('00189')), idx('strg04m-00239.lmp', '0:03.43', 120, st('00239'))], INDEX_COLUMNS));
  put('runs/0002.86_strg04m-00189/trace.csv', trace({ t3: 20, t4: 60, end: 100 }));
  put('runs/0003.43_strg04m-00239/trace.csv', trace({ t3: 30, t4: 70, end: 120 }));
  put('strg04m/analysis/pb.json', JSON.stringify({ pb: 'runs/0002.86_strg04m-00189', file: 'strg04m-00189.lmp' }));
  put('attempts.csv', stored
    ? 'file,intended,endTic,endTime,cause,milestones\n' +
      `strg04m-00001.lmp,m,45,0:01.29,death,${st('00001')}\nstrg04m-00002.lmp,m,15,0:00.43,reset,${st('00002')}\n` +
      `strg04m-00003.lmp,m,80,0:02.29,death,${st('00003')}\nstrg04o-00004.lmp,o,30,0:00.86,death,${st('00004')}\n`
    : 'file,intended,endTic,endTime,cause\n' +
      'strg04m-00001.lmp,m,45,0:01.29,death\nstrg04m-00002.lmp,m,15,0:00.43,reset\n' +
      'strg04m-00003.lmp,m,80,0:02.29,death\nstrg04o-00004.lmp,o,30,0:00.86,death\n');
  put('attempts/strg04m-00001.csv.gz', gzipSync(trace({ t3: 25, t4: 999, end: 45, finished: false })));
  put('attempts/strg04m-00002.csv.gz', gzipSync(trace({ t3: 999, t4: 999, end: 15, finished: false })));
  put('attempts/strg04o-00004.csv.gz', gzipSync(trace({ t3: 999, t4: 999, end: 30, finished: false })));
  return sb;
}

function cli(sb, args) {
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd: sb.root, env: { ...process.env, ...sb.env }, encoding: 'utf8', timeout: 30000 });
  return { code: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}
const json = r => { assert.equal(r.code, 0, r.stderr); return JSON.parse(r.stdout); };

// sectors 0-1 'yard', 2 'hall', 3 'exit' in a row (the traces go 1 -> 2 at tag 3 -> 3 at tag 4)
function withRegions(sb) {
  const md = join(sb.paths.runs, 'strg', 'strg04', 'map');
  const vertices = [], lines = [];
  const v = (x, y) => { const i = vertices.findIndex(p => p.x === x && p.y === y); if (i >= 0) return i; vertices.push({ x, y }); return vertices.length - 1; };
  let id = 0;
  for (let i = 0; i < 4; i++) {
    const x0 = 128 * i, x1 = x0 + 128;
    lines.push({ id: id++, v1: v(x0, 0), v2: v(x1, 0), flags: 1, special: 0, tag: 0, frontSector: i, backSector: null });
    lines.push({ id: id++, v1: v(x1, 128), v2: v(x0, 128), flags: 1, special: 0, tag: 0, frontSector: i, backSector: null });
    if (i === 0) lines.push({ id: id++, v1: v(0, 128), v2: v(0, 0), flags: 1, special: 0, tag: 0, frontSector: 0, backSector: null });
    if (i === 3) lines.push({ id: id++, v1: v(x1, 0), v2: v(x1, 128), flags: 1, special: 0, tag: 0, frontSector: 3, backSector: null });
  }
  for (let i = 0; i < 3; i++) lines.push({ id: 200 + i, v1: v(128 * (i + 1), 0), v2: v(128 * (i + 1), 128), flags: 4, special: 0, tag: 0, frontSector: i, backSector: i + 1 });
  const sectors = [0, 1, 2, 3].map(i => ({ id: i, floor: 0, ceiling: 128, floorTex: 'F', ceilingTex: 'F', light: 160, special: 0, tag: 0 }));
  writeFileSync(join(md, 'map.json'), JSON.stringify({ map: 'MAP04', vertices, lines, sectors }));
  writeFileSync(join(md, 'region-map.json'), JSON.stringify({
    map: 'MAP04', areaRegion: ['yard', 'yard', 'hall', 'exit'],
    regions: [{ id: 'yard', name: 'yard' }, { id: 'hall', name: 'hall' }, { id: 'exit', name: 'exit room' }],
  }));
}

describe('attempts as runs: sections and regions', () => {
  test('sections count a stretch once an attempt completed it; the stretch it ended in counts its death or reset', (t) => {
    const sb = setup(t);
    const s = json(cli(sb, ['strg/strg04', 'stats', 'sections', '--cat', 'm', '--json']));
    const at = (from, to) => s.rows.find(x => x.from === from && x.to === to);
    // start -> tag 3: 189 (20), 239 (30) and attempt 00001 (25); 00002 reset before it
    assert.deepEqual([at('start', 'tag:3').runs, at('start', 'tag:3').bestTics, at('start', 'tag:3').medianTics], [3, 20, 25]);
    assert.deepEqual([at('start', 'tag:3').deaths, at('start', 'tag:3').resets], [0, 1]);
    assert.deepEqual([at('tag:3', 'tag:4').runs, at('tag:3', 'tag:4').deaths, at('tag:3', 'tag:4').resets], [2, 1, 0]);
    assert.equal(json(cli(sb, ['strg/strg04', 'stats', 'sections', '--cat', 'm', '--finished', '--json'])).rows[0].runs, 2);
  });

  test('a best comes with the kills behind it: the PB\'s and the best run\'s kills in that stretch (user: comparability is judged case by case)', (t) => {
    const sb = setup(t);
    const md = join(sb.paths.runs, 'strg', 'strg04');
    // the PB kills twice before tag 3; attempt 00001 (25 tics, slower than the PB's 20) none; 239 (30) once
    const kill = tic => `${tic},kill,0.00,0.00,0.00,90.00,0.000,1,100,0,1,1,0,0,0,0,0,0,thing=TROO;type=11;tx=0;ty=0`;
    const withKills = (text, tics) => text.replace(/\n$/, '') + '\n' + tics.map(kill).join('\n') + '\n';
    writeFileSync(join(md, 'runs', '0002.86_strg04m-00189', 'trace.csv'), withKills(trace({ t3: 20, t4: 60, end: 100 }), [5, 9]));
    writeFileSync(join(md, 'runs', '0003.43_strg04m-00239', 'trace.csv'), withKills(trace({ t3: 30, t4: 70, end: 120 }), [12]));
    // an attempt that rushed tag 3 in 10 tics, killing nothing: the best, but with no kills against the PB's 2
    writeFileSync(join(md, 'attempts', 'strg04m-00001.csv.gz'), gzipSync(trace({ t3: 10, t4: 999, end: 45, finished: false })));
    const s = json(cli(sb, ['strg/strg04', 'stats', 'sections', '--cat', 'm', '--json']));
    const first = s.rows.find(x => x.from === 'start' && x.to === 'tag:3');
    assert.deepEqual([first.bestTics, first.bestRun, first.bestKills, first.pbKills], [10, 'strg04m-00001', 0, 2]);
  });

  test('regions count an attempt once it was done with the region (it reached the PB\'s next milestone after the PB\'s last visit); deaths and resets per region', (t) => {
    const sb = setup(t);
    withRegions(sb);
    const out = json(cli(sb, ['strg/strg04', 'stats', 'regions', '--cat', 'm', '--json']));
    const r = id => out.rows.find(x => x.region === id);
    // yard: 189 20, 239 30, attempt 00001 25 (it reached tag 3, the PB's milestone after the yard); 00002 did not
    assert.deepEqual([r('yard').runs, r('yard').bestTics, r('yard').medianTics, r('yard').deaths, r('yard').resets], [3, 20, 25, 0, 1]);
    // hall: 00001 died there before tag 4: no time, one death
    assert.deepEqual([r('hall').runs, r('hall').deaths, r('hall').resets], [2, 1, 0]);
    // the kills behind the times: none in these traces
    assert.deepEqual([r('yard').pbKills, r('yard').bestKills], [0, 0]);
  });
});

describe('attempts as runs: outline', () => {
  test('outline <attempt> ends with the fight it ended in: how long it lasted there, kills, and how it ended', (t) => {
    const sb = setup(t);
    const md = join(sb.paths.runs, 'strg', 'strg04');
    writeFileSync(join(md, 'fights.json'), JSON.stringify({
      fights: [{ id: 'f1', name: 'yard fight', from: 'start', to: 'tag:3' }, { id: 'f2', name: 'hall fight', from: 'tag:3', to: 'tag:4' },
        { id: 'f3', name: 'exit fight', from: 'tag:4', to: 'exit' }],
      routes: [{ id: 'route', cat: 'm', reference: 'strg04m-00189', units: ['tag:3', 'tag:4', 'exit+line:12'], fights: ['f1', 'f2', 'f3'] }],
    }));
    // attempt 00001 with ammo columns: tag 3 at 25, a kill at 30, dies at 45
    const head = 'tic,type,x,y,z,angle,speed,sector,health,armor,weapon,kills,items,secrets,fwd,side,turn,buttons,ammo_clip,ammo_shell,ammo_misl,ammo_cell,detail';
    const rows = [];
    for (let t = 0; t <= 45; t++) {
      if (t === 25) rows.push(`${t},line_use,0,0,0,90,0,1,100,0,1,0,0,0,0,0,0,0,50,0,0,0,line=10;special=38;tag=3`);
      if (t === 30) rows.push(`${t},kill,0,0,0,90,0,2,100,0,1,1,0,0,0,0,0,0,50,0,0,0,thing=TROO;type=11;tx=0;ty=0`);
      rows.push(`${t},tic,0,0,0,90,0,${t < 25 ? 1 : 2},100,0,1,${t < 30 ? 0 : 1},0,0,0,0,0,0,50,0,0,0,`);
    }
    writeFileSync(join(md, 'attempts', 'strg04m-00001.csv.gz'), gzipSync([head, ...rows].join('\n') + '\n'));
    const outline = json(cli(sb, ['strg/strg04', 'run', 'outline', '00001', '--cat', 'm', '--json']));
    const steps = outline.rows;
    const last = steps.at(-1);
    assert.deepEqual([last.kind, last.id, last.startTic, last.endTic, last.ended, last.stats.kills.length], ['fight', 'f2', 25, 45, 'death', 1]);
    assertRenamed(outline, 'run outline', RENAMES['run outline']);
    assertRenamed(outline, 'run outline', AMMO_RENAMES['run outline']);
    // BL24 AC18: stats attempts names the position startTic (and through[] startTic/endTic)
    // 00001 dies 20 tics after tag 3 (no completed unit: on no route); 00006 completed tag 3 and ended in the next fight
    appendFileSync(join(md, 'attempts.csv'), 'strg04m-00006.lmp,m,200,0:05.71,death\n');
    writeFileSync(join(md, 'attempts', 'strg04m-00006.csv.gz'), gzipSync(trace({ t3: 25, t4: 999, end: 200, finished: false })));
    const sa = json(cli(sb, ['strg/strg04', 'stats', 'attempts', '--cat', 'm', '--json']));
    const ended = sa.attempts.find(a => a.endedIn);
    assert.ok(ended, 'an attempt that ended in a fight');
    assert.equal(ended.name, 'strg04m-00006');
    assert.equal(ended.endedIn.startTic, 25);
    const first = sa.attempts.find(a => a.name === 'strg04m-00001');
    assert.deepEqual([first.routes, first.endedIn], [[], null]);
    assertRenamed(sa, 'stats attempts', RENAMES['stats attempts endedIn']);
    assert.match(cli(sb, ['strg/strg04', 'run', 'outline', '00001', '--cat', 'm']).stdout, /\[hall fight\]\s+died after 0\.57 s, 1 kills/);
  });
});

describe('attempts as runs: commands over every run', () => {
  test('weapons without a run measures every run, attempts included; --finished the finished ones', (t) => {
    const sb = setup(t);
    assert.deepEqual(json(cli(sb, ['strg/strg04', 'stats', 'weapons', '--cat', 'm', '--json'])).runs,
      ['strg04m-00189', 'strg04m-00239', 'strg04m-00001', 'strg04m-00002']);
    assert.deepEqual(json(cli(sb, ['strg/strg04', 'stats', 'weapons', '--cat', 'm', '--finished', '--json'])).runs, ['strg04m-00189', 'strg04m-00239']);
  });

  test('herding --all has a row per run, attempts included', (t) => {
    const sb = setup(t);
    withRegions(sb);
    assert.deepEqual(json(cli(sb, ['strg/strg04', 'stats', 'herding', '--cat', 'm', '--json'])).runs.map(r => r.run),
      ['strg04m-00189', 'strg04m-00239', 'strg04m-00001', 'strg04m-00002']);
    // BL24 AC22: runs carry end as map runs does (exit | death | reset)
    const ends = json(cli(sb, ['strg/strg04', 'stats', 'herding', '--cat', 'm', '--json'])).runs.map(r => r.end);
    assert.deepEqual(ends, ['exit', 'exit', 'death', 'reset']);
  });
});

describe('which trace is read (user, 2026-12-06: both are always written; the event log is read unless --detail)', () => {
  test('--detail reads the detail traces: trace-detail.csv.gz of a run, <stem>.detail.csv.gz of an attempt', (t) => {
    const sb = setup(t);
    const md = join(sb.paths.runs, 'strg', 'strg04');
    // detail traces that differ from the event logs (tag 3 later), so the test can tell which one was read
    writeFileSync(join(md, 'runs', '0002.86_strg04m-00189', 'trace-detail.csv.gz'), gzipSync(trace({ t3: 33, t4: 60, end: 100 })));
    writeFileSync(join(md, 'runs', '0003.43_strg04m-00239', 'trace-detail.csv.gz'), gzipSync(trace({ t3: 30, t4: 70, end: 120 })));
    writeFileSync(join(md, 'attempts', 'strg04m-00001.detail.csv.gz'), gzipSync(trace({ t3: 40, t4: 999, end: 45, finished: false })));
    const tag3 = args => json(cli(sb, ['strg/strg04', 'run', 'milestones', ...args, '--cat', 'm', '--json'])).rows.find(m => m.id === 'tag:3').tic;
    assert.equal(tag3(['pb']), 20);
    assert.equal(tag3(['pb', '--detail']), 33);
    assert.equal(tag3(['00001']), 25);
    assert.equal(tag3(['00001', '--detail']), 40);
  });

  test('--detail without a detail trace for a run is an error that says how to make one', (t) => {
    const sb = setup(t);
    const r = cli(sb, ['strg/strg04', 'run', 'milestones', 'pb', '--cat', 'm', '--detail']);
    assert.notEqual(r.code, 0);
    assert.match(r.stderr, /no detail trace .*--retrace/);
  });
});

describe('attempts as runs: loading and runs', () => {
  test('runs lists finished runs (fastest first) then the category\'s attempts with a kept trace, each with how it ended', (t) => {
    const sb = setup(t);
    assert.deepEqual(json(cli(sb, ['strg/strg04', 'map', 'runs', '--cat', 'm', '--json'])).rows, [
      { name: 'strg04m-00189', time: '0:02.86', timeTics: 100, end: 'exit', milestones: 4, pb: true },
      { name: 'strg04m-00239', time: '0:03.43', timeTics: 120, end: 'exit', milestones: 4, pb: false },
      { name: 'strg04m-00001', time: '0:01.29', timeTics: 45, end: 'death', milestones: 1, pb: false },
      { name: 'strg04m-00002', time: '0:00.43', timeTics: 15, end: 'reset', milestones: 0, pb: false },
    ]);
  });

  test('--finished keeps the finished runs only', (t) => {
    const sb = setup(t);
    assert.deepEqual(json(cli(sb, ['strg/strg04', 'map', 'runs', '--cat', 'm', '--finished', '--json'])).rows.map(r => r.name),
      ['strg04m-00189', 'strg04m-00239']);
  });

  test('a run name may be an attempt: milestones <attempt> lists what it reached before it ended', (t) => {
    const sb = setup(t);
    assert.deepEqual(json(cli(sb, ['strg/strg04', 'run', 'milestones', '00001', '--cat', 'm', '--json'])).rows.map(m => [m.id, m.tic]), [['tag:3', 25]]);
  });

  test('compare <attempt> <run> compares as far as the attempt got (no trailing stretch for what it never reached)', (t) => {
    const sb = setup(t);
    const c = json(cli(sb, ['strg/strg04', 'run', 'compare', '00001', 'pb', '--cat', 'm', '--json']));
    assert.deepEqual(c.rows.map(x => [x.from, x.to, x.a.tics, x.b.tics]), [['start', 'tag:3', 25, 20]]);
    assert.deepEqual(c.total, { aTics: 25, bTics: 20, deltaTics: -5 });
  });

  test('every command that takes a run takes an attempt: fights --propose <attempt> drafts its fights', (t) => {
    const sb = setup(t);
    const f = json(cli(sb, ['strg/strg04', 'routes', 'fights', '--propose', '00001', '--cat', 'm', '--json']));
    assert.equal(f.reference, 'strg04m-00001');
    assert.equal(Array.isArray(f.rows), true);
  });

  test('a kept attempt trace is read gzipped wherever a command reads the trace (weapons <attempt>)', (t) => {
    const sb = setup(t);
    // attempt 00001 again, with ammo columns and two pistol shots before it dies
    const head = 'tic,type,x,y,z,angle,speed,sector,health,armor,weapon,kills,items,secrets,fwd,side,turn,buttons,ammo_clip,ammo_shell,ammo_misl,ammo_cell,detail';
    const rows = [];
    let clip = 50;
    for (let t = 0; t <= 45; t++) {
      if (t === 10 || t === 20) { rows.push(`${t},fire,0,0,0,90,0,1,100,0,1,0,0,0,0,0,0,0,${clip},0,0,0,weapon=1;refire=0`); clip--; }
      rows.push(`${t},tic,0,0,0,90,0,1,100,0,1,0,0,0,0,0,0,0,${clip},0,0,0,`);
    }
    writeFileSync(join(sb.paths.runs, 'strg', 'strg04', 'attempts', 'strg04m-00001.csv.gz'), gzipSync([head, ...rows].join('\n') + '\n'));
    const w = json(cli(sb, ['strg/strg04', 'run', 'weapons', '00001', '--cat', 'm', '--json']));
    assert.deepEqual(w.rows.map(x => [x.weapon, x.attacks]), [[1, 2]]);
  });

  test('routes: finished runs\' milestone-unit orders, with the attempts on each; branch points include attempts', (t) => {
    const sb = setup(t);
    const md = join(sb.paths.runs, 'strg', 'strg04');
    // longer runs, so the two switches are separate units (over 2 s apart)
    writeFileSync(join(md, 'runs', '0002.86_strg04m-00189', 'trace.csv'), trace({ t3: 100, t4: 300, end: 500 }));
    writeFileSync(join(md, 'runs', '0003.43_strg04m-00239', 'trace.csv'), trace({ t3: 120, t4: 340, end: 560 }));
    writeFileSync(join(md, 'attempts.csv'), 'file,intended,endTic,endTime,cause\nstrg04m-00001.lmp,m,250,0:07.14,death\n' +
      'strg04m-00002.lmp,m,15,0:00.43,reset\nstrg04m-00005.lmp,m,140,0:04.00,death\n');
    writeFileSync(join(md, 'attempts', 'strg04m-00001.csv.gz'), gzipSync(trace({ t3: 110, t4: 999, end: 250, finished: false })));
    // 00005 died 30 tics after tag 3: that unit may be incomplete (tag 4 could have joined it), so it counts as not reached
    writeFileSync(join(md, 'attempts', 'strg04m-00005.csv.gz'), gzipSync(trace({ t3: 110, t4: 999, end: 140, finished: false })));
    assert.equal(cli(sb, ['strg/strg04', 'routes', 'build', '--cat', 'm']).code, 0);
    const r = json(cli(sb, ['strg/strg04', 'routes', 'list', '--cat', 'm', '--json']));
    assert.deepEqual(r.rows.map(x => [x.units, x.runs, x.attempts]),
      [[['tag:3', 'tag:4', 'exit+line:12'], ['strg04m-00189', 'strg04m-00239'], ['strg04m-00001']]]);
    assert.deepEqual(r.none.sort(), ['strg04m-00002', 'strg04m-00005']);
    assert.match(cli(sb, ['strg/strg04', 'routes', 'list', '--cat', 'm']).stdout, /1 route: 1 finished \(2 finished runs\), 0 from attempts only; 3 attempts: 1 on a route, 2 early resets/);
  });

  // user, 2026-12-06: fight data is generated for analysis: fights.json routes keep their milestone units, and
  // fights --build writes the view's analysis/fight-data.json from every run and attempt
  test('fights --propose --write keeps the route units; fights --build writes the fight data with the attempts', (t) => {
    const sb = setup(t);
    const md = join(sb.paths.runs, 'strg', 'strg04');
    writeFileSync(join(md, 'runs', '0002.86_strg04m-00189', 'trace.csv'), trace({ t3: 100, t4: 300, end: 500 }));
    writeFileSync(join(md, 'runs', '0003.43_strg04m-00239', 'trace.csv'), trace({ t3: 120, t4: 340, end: 560 }));
    writeFileSync(join(md, 'attempts.csv'), 'file,intended,endTic,endTime,cause\nstrg04m-00001.lmp,m,250,0:07.14,death\n' +
      'strg04m-00002.lmp,m,15,0:00.43,reset\nstrg04m-00005.lmp,m,140,0:04.00,death\n');
    writeFileSync(join(md, 'attempts', 'strg04m-00001.csv.gz'), gzipSync(trace({ t3: 110, t4: 999, end: 250, finished: false })));
    writeFileSync(join(md, 'attempts', 'strg04m-00005.csv.gz'), gzipSync(trace({ t3: 110, t4: 999, end: 140, finished: false })));
    const w = cli(sb, ['strg/strg04', 'routes', 'fights', '--propose', '189', '--write', '--route', 'record', '--cat', 'm']);
    assert.equal(w.code, 0, w.stderr);
    const doc = JSON.parse(readFileSync(join(md, 'fights.json'), 'utf8'));
    assert.deepEqual([doc.routes[0].cat, doc.routes[0].units], ['m', ['tag:3', 'tag:4', 'exit+line:12']]);
    const b = cli(sb, ['strg/strg04', 'stats', 'fights', '--build', '--cat', 'm']);
    assert.equal(b.code, 0, b.stderr);
    const data = JSON.parse(readFileSync(join(md, 'strg04m', 'analysis', 'fight-data.json'), 'utf8'));
    assert.deepEqual(data.summary, { runs: 2, attempts: 3, onRoutes: 1, noRoute: 2, undecided: 0, pastRoute: 0 });
    assert.deepEqual(data.routes[0].runs.sort(), ['strg04m-00189', 'strg04m-00239']);
    assert.equal(data.attempts.find(a => a.name === 'strg04m-00001').endedIn.cause, 'death');
    // stats fights --describe: every route milestone with what the map says, every fight's profile over the runs through it
    const ds = cli(sb, ['strg/strg04', 'stats', 'fights', '--describe', '--cat', 'm', '--json']);
    assert.equal(ds.code, 0, ds.stderr);
    const desc = JSON.parse(ds.stdout);
    assert.deepEqual(desc.milestones.find(m => m.id === 'tag:3').kind, 'switch');
    const first = desc.fights.find(f => f.from === 'start');
    assert.deepEqual([first.runs, first.tics], [3, 110]);   // start > tag 3: 189 100, 239 120, attempt 00001 110 (00005 completed no unit)
    assert.match(cli(sb, ['strg/strg04', 'stats', 'fights', '--describe', '--cat', 'm']).stdout, /^milestones\n/);
    assert.match(b.stdout, /fight-data\.json: 2 runs, 3 attempts \(1 on a route, 2 on none, 0 undecided, 0 past their route\)/);
  });

  test('an attempt of another category, or without a kept trace, is no run of this one', (t) => {
    const sb = setup(t);
    const r = cli(sb, ['strg/strg04', 'run', 'milestones', '00004', '--cat', 'm', '--json']);
    assert.notEqual(r.code, 0);
    assert.match(r.stderr, /no run matching 00004/);
    assert.match(cli(sb, ['strg/strg04', 'run', 'milestones', '00003', '--cat', 'm']).stderr, /no run matching 00003/);
  });
});

// BL19 AC13: the user's attempts only (the player's attempts file is read by its owner, never by the user's statistics)
const unrootedOut = (sb, s) => s.split(sb.root).join('<root>').split(sb.root.replace(/\\/g, '\\\\')).join('<root>');
describe('query attempts: other players\' runs (BL19 AC13)', () => {
  test('attempts --json and deaths --json list the user\'s attempts only (the player\'s attempt is not in them)', (t) => {
    const withSb = withSandbox(t, {}); mapWithOthers(withSb);
    const withoutSb = withSandbox(t, {}); mapWithOthers(withoutSb, { others: false });
    for (const args of [['stats', 'attempts', '--cat', 'm', '--json'], ['map', 'deaths', '--cat', 'm', '--json']]) {
      const a = cli(withSb, ['strg/strg04', ...args]);
      const b = cli(withoutSb, ['strg/strg04', ...args]);
      assert.equal(a.code, 0, `${args[0]}: ${a.stderr}`);
      assert.equal(unrootedOut(withSb, a.stdout), unrootedOut(withoutSb, b.stdout), args[0]);
      assert.doesNotMatch(a.stdout, /st04m604/, args[0]);
    }
  });

  test('brief\'s attempts count reads only attempts.csv (a player\'s attempts file does not count)', (t) => {
    const withSb = withSandbox(t, {}); mapWithOthers(withSb);
    const withoutSb = withSandbox(t, {}); mapWithOthers(withoutSb, { others: false });
    for (const sb of [withSb, withoutSb]) {
      const m = json(cli(sb, ['strg/strg04', 'stats', 'brief', '--cat', 'm', '--json'])).rows.find(c => c.code === 'm');
      assert.equal(m.attempts, 1);
    }
  });

  test('attempts --owner someplayer --cat m --json lists that player\'s attempts only', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const a = json(cli(sb, ['strg/strg04', 'stats', 'attempts', '--owner', 'someplayer', '--cat', 'm', '--json'])).attempts;
    assert.equal(a.length, 1);
    assert.match(JSON.stringify(a), /st04m604/);
    assert.doesNotMatch(JSON.stringify(a), /st04m601/);
  });
});

// BL19 AC19: a player's attempts and their names (owner-qualified) in the attempts output
describe('query attempts: a player\'s run names are qualified (BL19 AC19)', () => {
  test('attempts --owner someplayer names each attempt and each attempt without a trace someplayer/<stem>', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    // an attempt row with no kept trace: attempts/someplayer/st04m606.csv.gz is not written
    const af = join(sb.paths.runs, 'strg', 'strg04', 'attempts', 'someplayer', 'attempts.csv');
    writeFileSync(af, readFileSync(af, 'utf8') + 'st04m606.lmp,m,30,0:01.00,death\n');
    const r = json(cli(sb, ['strg/strg04', 'stats', 'attempts', '--owner', 'someplayer', '--cat', 'm', '--json']));
    const names = r.attempts.map(a => a.name);
    assert.deepEqual(names, ['someplayer/st04m604']);
    assert.ok(r.noTrace.length > 0, 'the attempt without a trace is listed');
    assert.match(JSON.stringify(r.noTrace), /someplayer\/st04m606/);
    assert.doesNotMatch(JSON.stringify(r.noTrace), /"st04m606/);
    const bare = JSON.stringify(r).match(/"st04m60\d/g) ?? [];
    assert.deepEqual(bare, [], 'bare run names in the attempts output');
  });
});

// BL24 AC9: map runs lists the milestone count stored at processing time and reads a trace only for a row without one
describe('BL24 AC9: map runs reads the stored count', () => {
  const NAMES = ['strg04m-00189', 'strg04m-00239', 'strg04m-00001', 'strg04m-00002'];
  const ALL = { '00189': 9, '00239': 8, '00001': 7, '00002': 6 };
  const TRUE_COUNTS = { '00189': 4, '00239': 4, '00001': 1, '00002': 0 };
  const md = sb => join(sb.paths.runs, 'strg', 'strg04');
  const runs = (sb, ...extra) => json(cli(sb, ['strg/strg04', 'map', 'runs', '--cat', 'm', ...extra, '--json'])).rows;
  const counts = rows => rows.map(r => r.milestones);
  const R189 = ['runs', '0002.86_strg04m-00189'], R239 = ['runs', '0003.43_strg04m-00239'];
  const rm = (sb, ...parts) => rmSync(join(md(sb), ...parts), { force: true });

  test('a stored count is listed instead of the trace\'s', (t) => {
    const sb = setup(t, { stored: ALL });
    assert.deepEqual(runs(sb), [
      { name: NAMES[0], time: '0:02.86', timeTics: 100, end: 'exit', milestones: 9, pb: true },
      { name: NAMES[1], time: '0:03.43', timeTics: 120, end: 'exit', milestones: 8, pb: false },
      { name: NAMES[2], time: '0:01.29', timeTics: 45, end: 'death', milestones: 7, pb: false },
      { name: NAMES[3], time: '0:00.43', timeTics: 15, end: 'reset', milestones: 6, pb: false },
    ]);
  });

  test('a run with a stored count is listed without reading its trace', (t) => {
    const sb = setup(t, { stored: { '00189': 9, '00001': 7 } });
    writeFileSync(join(md(sb), ...R189, 'trace.csv'), 'garbage');
    writeFileSync(join(md(sb), 'attempts', 'strg04m-00001.csv.gz'), 'garbage');
    const r = cli(sb, ['strg/strg04', 'map', 'runs', '--cat', 'm', '--json']);
    assert.equal(r.code, 0, r.stderr);
    const rows = JSON.parse(r.stdout).rows;
    assert.deepEqual(rows.map(x => x.name), NAMES);
    assert.deepEqual(counts(rows), [9, 4, 7, 0]);
  });

  test('a row without a stored count loads its trace and counts as today', (t) => {
    const sb = setup(t, { stored: { '00189': 9, '00001': 7 } });
    assert.deepEqual(counts(runs(sb)), [9, 4, 7, 0]);
  });

  test('rows of files without the column (old files) are counted from the trace', (t) => {
    const sb = setup(t);
    const oldCols = INDEX_COLUMNS.filter(c => c !== 'milestones');
    writeFileSync(join(md(sb), 'index.csv'), toCsv(parseCsv(readFileSync(join(md(sb), 'index.csv'), 'utf8')), oldCols));
    assert.match(readFileSync(join(md(sb), 'index.csv'), 'utf8').split(/\r?\n/)[0], /,check$/);
    assert.deepEqual(counts(runs(sb)), [4, 4, 1, 0]);
  });

  test('the output is identical whether the counts are stored or counted (text, json, csv)', (t) => {
    const counted = setup(t), stored = setup(t, { stored: TRUE_COUNTS });
    for (const fmt of [[], ['--json'], ['--csv']]) {
      const a = cli(counted, ['strg/strg04', 'map', 'runs', '--cat', 'm', ...fmt]);
      const b = cli(stored, ['strg/strg04', 'map', 'runs', '--cat', 'm', ...fmt]);
      assert.equal(a.code, 0, a.stderr);
      assert.equal(b.stdout, a.stdout, `format ${fmt[0] ?? 'text'}`);
    }
  });

  test('an empty stored count is not 0: it falls back to the trace', (t) => {
    const sb = setup(t, { stored: { '00189': 9, '00239': '', '00001': 7, '00002': 6 } });
    const rows = runs(sb);
    assert.equal(rows.find(x => x.name === NAMES[1]).milestones, 4);
  });

  test('a stored count never lists a run whose trace is gone', (t) => {
    const sb = setup(t, { stored: ALL });
    rm(sb, ...R239, 'trace.csv');
    rm(sb, 'attempts', 'strg04m-00002.csv.gz');
    assert.deepEqual(runs(sb).map(x => x.name), [NAMES[0], NAMES[2]]);
  });

  test('--finished lists the finished runs with stored counts and loads no attempt', (t) => {
    const sb = setup(t, { stored: ALL });
    writeFileSync(join(md(sb), 'attempts', 'strg04m-00001.csv.gz'), 'garbage');
    const rows = runs(sb, '--finished');
    assert.deepEqual(rows.map(x => x.name), [NAMES[0], NAMES[1]]);
    assert.deepEqual(counts(rows), [9, 8]);
  });

  test('--owner lists that player\'s rows with their stored counts, an empty one counted from the trace', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const dir = md(sb);
    const ip = join(dir, 'index.csv');
    const rows = parseCsv(readFileSync(ip, 'utf8')).map(r => (r.owner === 'someplayer' && r.file === 'st04m602.lmp' ? { ...r, milestones: '9' } : r));
    writeFileSync(ip, toCsv(rows, INDEX_COLUMNS));
    writeFileSync(join(dir, 'attempts', 'someplayer', 'attempts.csv'),
      'file,intended,endTic,endTime,cause,milestones\nst04m604.lmp,m,165,0:04.71,death,8\n');
    assert.deepEqual(json(cli(sb, ['strg/strg04', 'map', 'runs', '--cat', 'm', '--owner', 'someplayer', '--json'])).rows, [
      { name: 'someplayer/st04m602', time: '0:02.00', timeTics: 70, end: 'exit', milestones: 9, pb: false },
      { name: 'someplayer/st04m603', time: '0:02.50', timeTics: 88, end: 'exit', milestones: 3, pb: false },
      { name: 'someplayer/st04m604', time: '0:04.71', timeTics: 165, end: 'death', milestones: 8, pb: false },
    ]);
  });

  test('--detail with a stored count still needs the detail trace to exist', (t) => {
    const sb = setup(t, { stored: ALL });
    const r = cli(sb, ['strg/strg04', 'map', 'runs', '--cat', 'm', '--detail']);
    assert.equal(r.code, 1);
    assert.match(r.stderr, /no detail trace for strg04m-00189/);
    assert.match(r.stderr, /--retrace/);
  });

  test('with --detail and the detail traces present, the stored count is listed', (t) => {
    const sb = setup(t, { stored: ALL });
    const dir = md(sb);
    writeFileSync(join(dir, ...R189, 'trace-detail.csv.gz'), gzipSync(trace({ t3: 20, t4: 60, end: 100 })));
    writeFileSync(join(dir, ...R239, 'trace-detail.csv.gz'), gzipSync(trace({ t3: 30, t4: 70, end: 120 })));
    writeFileSync(join(dir, 'attempts', 'strg04m-00001.detail.csv.gz'), gzipSync(trace({ t3: 25, t4: 999, end: 45, finished: false })));
    writeFileSync(join(dir, 'attempts', 'strg04m-00002.detail.csv.gz'), gzipSync(trace({ t3: 999, t4: 999, end: 15, finished: false })));
    const rows = runs(sb, '--detail');
    assert.deepEqual(rows.map(x => x.name), NAMES);
    assert.deepEqual(counts(rows), [9, 8, 7, 6]);
  });

  test('no finished run for the category is still the same error', (t) => {
    const sb = setup(t, { stored: ALL });
    const r = cli(sb, ['strg/strg04', 'map', 'runs', '--cat', 'o']);
    assert.equal(r.code, 1);
    assert.match(r.stderr, /no finished runs for category 'o'/);
  });

  test('no other command is affected by the stored count', (t) => {
    const sb = setup(t, { stored: ALL });
    const ms = json(cli(sb, ['strg/strg04', 'run', 'milestones', '00189', '--cat', 'm', '--json']));
    assert.equal(ms.rows.length, 4);
    const a = json(cli(sb, ['strg/strg04', 'map', 'attempts', '--cat', 'm', '--json']));
    const cause = file => a.rows.find(x => x.file === file)?.cause;
    assert.deepEqual([cause('strg04m-00001.lmp'), cause('strg04m-00002.lmp')], ['death', 'reset']);
  });
});
