// BL6 AC7: the query CLI scripts/query.mjs, run as a child process against a sandbox data dir holding one map
// (strg/strg04): index.csv, runs/<run>/trace.csv, map/lines.json + things.json and the strg04m view's pb.json.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { INDEX_COLUMNS } from '../../scripts/lib/category.mjs';
import { toCsv } from '../../scripts/lib/demo.mjs';
import { withSandbox } from '../helpers/sandbox.mjs';

const CLI = fileURLToPath(new URL('../../scripts/query.mjs', import.meta.url));
const HEADER = 'tic,type,x,y,z,angle,speed,sector,health,armor,weapon,kills,items,secrets,fwd,side,turn,buttons,detail';
const row = ({ tic, type = 'tic', sector = 0, kills = 0, detail = '' }) =>
  `${tic},${type},0.00,0.00,0.00,90.00,0.000,${sector},100,0,1,${kills},0,0,0,0,0,0,${detail}`;
const trace = rows => [HEADER, ...rows.map(row)].join('\n') + '\n';

const LINES = [
  { id: 10, special: 38, tag: 3, trigger: 'S1', action: 'Floor lower to lowest adjacent' },
  { id: 11, special: 103, tag: 4, trigger: 'S1', action: 'Door open stay' },
  { id: 12, special: 11, tag: 0, trigger: 'S1', action: 'Exit level' },
];
const THINGS = [{ id: 0, x: 64, y: 32, type: 2012, name: 'Medikit' }];

// a run: tag 3 at t3, tag 4 at t4, exit at end; sectors 1 -> 2 (at t3) -> 3 (at t4); a medikit at tic 5 if medi
function runTrace({ t3, t4, end, swap = false, medi = false, kills = [], damage = [] }) {
  const ev = [
    { tic: t3, type: 'line_use', sector: 1, detail: 'line=10;special=38;tag=3' },
    { tic: t4, type: 'line_use', sector: 2, detail: 'line=11;special=103;tag=4' },
  ];
  if (swap) { ev[0].tic = t4; ev[1].tic = t3; }
  const rows = [];
  for (let t = 0; t <= end; t++) rows.push({ tic: t, sector: t < t3 ? 1 : t < t4 ? 2 : 3 });
  for (const e of ev) rows.push(e);
  for (const k of kills) rows.push({ tic: k, type: 'kill', sector: 1, detail: 'thing=TROO;type=11;tx=0;ty=0' });
  for (const [tic, amount] of damage) rows.push({ tic, type: 'damage', sector: 1, detail: `amount=${amount};source=TROO;inflictor=BAL1` });
  if (medi) rows.push({ tic: 5, type: 'pickup', sector: 1, detail: 'thing=MEDI;type=60;counted=1;tx=64;ty=32' });
  rows.push({ tic: end, type: 'line_use', sector: 3, detail: 'line=12;special=11;tag=0' });
  rows.push({ tic: end, type: 'exit', sector: 3, detail: 'secret=0' });
  return trace(rows.sort((a, b) => a.tic - b.tic));
}

const idx = (file, time, timeTics, satisfied) => ({
  ...Object.fromEntries(INDEX_COLUMNS.map(c => [c, ''])),
  file, intended: 'm', source: `strg/strg04/${file}`, recorded: '2026-11-20T10:00:00.000Z', wad: 'strg', map: 'MAP04',
  tics: String(timeTics + 10), finished: 'true', time, timeTics: String(timeTics), category: 'UV Max', satisfied,
});

// three UV Max runs (00189 = PB, 00239, 00300 swapped route) and one UV Speed-only run (00400)
function setup(t) {
  const sb = withSandbox(t, {});
  const md = join(sb.paths.runs, 'strg', 'strg04');
  const put = (rel, text) => { const p = join(md, ...rel.split('/')); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, text); };
  put('map/lines.json', JSON.stringify(LINES));
  put('map/things.json', JSON.stringify(THINGS));
  put('index.csv', toCsv([
    idx('strg04m-00189.lmp', '0:02.86', 100, 'm'), idx('strg04m-00239.lmp', '0:03.43', 120, 'm'),
    idx('strg04m-00300.lmp', '0:03.14', 110, 'm'), idx('strg04-00400.lmp', '0:01.43', 50, ''),
  ], INDEX_COLUMNS));
  put('runs/0002.86_strg04m-00189/trace.csv', runTrace({ t3: 20, t4: 60, end: 100, medi: true, kills: [10, 12, 14] }));
  put('runs/0003.43_strg04m-00239/trace.csv', runTrace({ t3: 30, t4: 70, end: 120, kills: [10, 11, 12] }));
  put('runs/0003.14_strg04m-00300/trace.csv', runTrace({ t3: 25, t4: 50, end: 110, swap: true }));
  put('runs/0001.43_strg04-00400/trace.csv', runTrace({ t3: 10, t4: 20, end: 50 }));
  put('strg04m/analysis/pb.json', JSON.stringify({ pb: 'runs/0002.86_strg04m-00189', file: 'strg04m-00189.lmp' }));
  put('strg04/analysis/pb.json', JSON.stringify({ pb: 'runs/0001.43_strg04-00400', file: 'strg04-00400.lmp' }));
  return sb;
}

function cli(sb, args) {
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd: sb.root, env: { ...process.env, ...sb.env }, encoding: 'utf8', timeout: 30000 });
  return { code: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}
const json = r => { assert.equal(r.code, 0, r.stderr); return JSON.parse(r.stdout); };

describe('scripts/query.mjs (BL6 AC7)', () => {
  test('runs lists the category\'s finished runs with time and PB mark (--json)', (t) => {
    const sb = setup(t);
    const rs = json(cli(sb, ['strg/strg04', 'runs', '--cat', 'm', '--json']));
    assert.deepEqual(rs.map(r => [r.name, r.time, r.pb]), [
      ['strg04m-00189', '0:02.86', true], ['strg04m-00300', '0:03.14', false], ['strg04m-00239', '0:03.43', false],
    ]);
  });

  test('without --cat the UV Speed view: every finished run, its PB from strg04/analysis/pb.json', (t) => {
    const sb = setup(t);
    const rs = json(cli(sb, ['strg/strg04', 'runs', '--json']));
    assert.equal(rs.length, 4);
    assert.deepEqual(rs.filter(r => r.pb).map(r => r.name), ['strg04-00400']);
  });

  test('milestones <run> takes a unique part of the name or pb', (t) => {
    const sb = setup(t);
    const ms = json(cli(sb, ['strg/strg04', 'milestones', '239', '--cat', 'm', '--json']));
    assert.deepEqual(ms.map(m => [m.id, m.tic]), [['tag:3', 30], ['tag:4', 70], ['line:12', 120], ['exit', 120]]);
    assert.deepEqual(json(cli(sb, ['strg/strg04', 'milestones', 'pb', '--cat', 'm', '--json']))[0], {
      id: 'tag:3', tic: 20, kind: 'line', label: 'S1 Floor lower to lowest adjacent (tag 3, line 10)' });
  });

  test('an ambiguous or unknown run name is an error naming the candidates', (t) => {
    const sb = setup(t);
    const r = cli(sb, ['strg/strg04', 'milestones', '00', '--cat', 'm']);
    assert.equal(r.code, 1);
    assert.match(r.stderr, /ambiguous.*strg04m-00189.*strg04m-00239/s);
    const u = cli(sb, ['strg/strg04', 'milestones', '999', '--cat', 'm']);
    assert.equal(u.code, 1);
    assert.match(u.stderr, /no run matching 999/);
  });

  test('compare <a> [b] defaults b to the PB; text output shows segments and the running total', (t) => {
    const sb = setup(t);
    const c = json(cli(sb, ['strg/strg04', 'compare', '239', '--cat', 'm', '--json']));
    assert.deepEqual(c.total, { a: 120, b: 100, delta: -20 });
    assert.deepEqual(c.segments.map(s => [s.from, s.to, s.kind, s.delta]),
      [['start', 'tag:3', 'same', -10], ['tag:3', 'tag:4', 'same', 0], ['tag:4', 'line:12', 'same', -10], ['line:12', 'exit', 'same', 0]]);
    const txt = cli(sb, ['strg/strg04', 'compare', '239', 'pb', '--cat', 'm']);
    assert.equal(txt.code, 0, txt.stderr);
    assert.match(txt.stdout, /strg04m-00239 vs strg04m-00189/);
    assert.match(txt.stdout, /tag:3 .*-0\.29/);
  });

  test('sections, routes, bursts give the library results as --json', (t) => {
    const sb = setup(t);
    const s = json(cli(sb, ['strg/strg04', 'sections', '--cat', 'm', '--json']));
    assert.deepEqual(s.pbRoute, { pb: 100, sumOfBest: 100, loss: 0 });
    // routes by milestone units: the two switches are under 2 s apart in every run, so the swapped order is the same route
    const r = json(cli(sb, ['strg/strg04', 'routes', '--cat', 'm', '--json']));
    assert.deepEqual(r.routes.map(x => x.runs), [['strg04m-00189', 'strg04m-00300', 'strg04m-00239']]);
    assert.deepEqual(r.branches, []);
    const b = json(cli(sb, ['strg/strg04', 'bursts', '--cat', 'm', '--n', '3', '--json']));
    assert.deepEqual(b.map(x => [x.best.run, x.best.tics, x.pb.tics, x.gain]), [['strg04m-00239', 2, 4, 2]]);
  });

  test('pickups <run> shows placed items only unless --all; placed items are matched with things.json', (t) => {
    const sb = setup(t);
    const d = json(cli(sb, ['strg/strg04', 'pickups', '239', '--cat', 'm', '--json']));
    assert.deepEqual(d.onlyPb.map(i => [i.thing, i.tx, i.ty, i.placed]), [['MEDI', 64, 32, true]]);
    assert.deepEqual(d.onlyRun, []);
  });

  test('sectors <a> <b> lists first entries relative to --from, with the delta', (t) => {
    const sb = setup(t);
    const rows = json(cli(sb, ['strg/strg04', 'sectors', '239', 'pb', '--cat', 'm', '--from', 'tag:3', '--to', 'exit', '--json']));
    assert.deepEqual(rows.map(r => [r.sector, r.a, r.b, r.delta]), [[2, 0, 0, 0], [3, 40, 40, 0]]);
  });

  test('usage errors: missing args, unknown command, a map without data', (t) => {
    const sb = setup(t);
    assert.equal(cli(sb, []).code, 1);
    const u = cli(sb, ['strg/strg04', 'bogus']);
    assert.equal(u.code, 1);
    assert.match(u.stderr, /unknown command: bogus/);
    assert.match(u.stderr, /usage/);
    const m = cli(sb, ['strg/strg09', 'runs']);
    assert.equal(m.code, 1);
    assert.match(m.stderr, /no map data/);
  });
});

// BL5 AC7: with map/map.json and map/region-map.json present, the query CLI names regions. Four 128-wide sectors in a
// row (the runs above walk sectors 1 -> 2 -> 3); regions: yard (sectors 0, 1), hall (2), exit room (3).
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

describe('scripts/query.mjs with regions (BL5 AC7)', () => {
  test('regions: time spent in each region by the PB, the best run and the median, in the PB\'s order', (t) => {
    const sb = setup(t);
    withRegions(sb);
    const rows = json(cli(sb, ['strg/strg04', 'regions', '--cat', 'm', '--json']));
    assert.deepEqual(rows, [
      { region: 'yard', name: 'yard', pbFirst: 0, pb: 20, best: 20, bestRun: 'strg04m-00189', pbKills: 3, bestKills: 3, median: 25, runs: 3, loss: 0, deaths: 0, resets: 0, context: null },
      { region: 'hall', name: 'hall', pbFirst: 20, pb: 40, best: 25, bestRun: 'strg04m-00300', pbKills: 0, bestKills: 0, median: 40, runs: 3, loss: 15, deaths: 0, resets: 0, context: null },
      { region: 'exit', name: 'exit room', pbFirst: 60, pb: 41, best: 41, bestRun: 'strg04m-00189', pbKills: 0, bestKills: 0, median: 51, runs: 3, loss: 0, deaths: 0, resets: 0, context: null },
    ]);
  });

  test('milestones and sectors carry the region the player is in', (t) => {
    const sb = setup(t);
    withRegions(sb);
    const ms = json(cli(sb, ['strg/strg04', 'milestones', '239', '--cat', 'm', '--json']));
    assert.deepEqual(ms.map(m => [m.id, m.region]), [['tag:3', 'hall'], ['tag:4', 'exit room'], ['line:12', 'exit room'], ['exit', 'exit room']]);
    const rows = json(cli(sb, ['strg/strg04', 'sectors', '239', 'pb', '--cat', 'm', '--json']));
    assert.deepEqual(rows.map(r => [r.sector, r.region]), [[1, 'yard'], [2, 'hall'], [3, 'exit room']]);
  });

  test('regions without region-map.json is an error that says how to make one', (t) => {
    const sb = setup(t);
    const r = cli(sb, ['strg/strg04', 'regions', '--cat', 'm']);
    assert.equal(r.code, 1);
    assert.match(r.stderr, /no regions for this map.*scripts\/regions\.mjs/);
  });
});

// BL7+BL8 AC5: route, routes --by regions, deaths
function withAttempts(sb) {
  const md = join(sb.paths.runs, 'strg', 'strg04');
  const cols = 'file,intended,sha1,endTic,endTime,endSector,health,cause,kills,items,secrets,deathTic,killer,inflictor,damage,endX,endY,deathX,deathY';
  const row = (file, intended, endTic, sector, cause, killer = '') =>
    `${file},${intended},x,${endTic},0:01.00,${sector},0,${cause},0,0,0,${cause === 'death' ? endTic - 10 : ''},${killer},${killer},${cause === 'death' ? 20 : ''},300,64,${cause === 'death' ? '300,64' : ','}`;
  writeFileSync(join(md, 'attempts.csv'), [cols,
    row('strg04m-00001.lmp', 'm', 500, 2, 'death', 'SKEL'), row('strg04m-00002.lmp', 'm', 700, 2, 'death', 'SKEL'),
    row('strg04m-00003.lmp', 'm', 100, 1, 'reset'), row('strg04o-00004.lmp', 'o', 300, 3, 'death', 'TROO'),
  ].join('\n') + '\n');
}

describe('scripts/query.mjs routes and deaths by region (BL7+BL8 AC5)', () => {
  test('route <run>: the regions in entry order with entry tic and time spent', (t) => {
    const sb = setup(t);
    withRegions(sb);
    assert.deepEqual(json(cli(sb, ['strg/strg04', 'route', '239', '--cat', 'm', '--json'])), [
      { region: 'yard', name: 'yard', enter: 0, tics: 30 }, { region: 'hall', name: 'hall', enter: 30, tics: 40 },
      { region: 'exit', name: 'exit room', enter: 70, tics: 51 },
    ]);
  });

  // BL20: region groups (region-map.json regionGroups, from regions.json)
  test('groups <run>: when the run is in each region group; groups: every finished run\'s first entry and time per group', (t) => {
    const sb = setup(t);
    withRegions(sb);
    const p = join(sb.paths.runs, 'strg', 'strg04', 'map', 'region-map.json');
    writeFileSync(p, JSON.stringify({ ...JSON.parse(readFileSync(p, 'utf8')),
      regionGroups: [{ name: 'outside', regions: ['yard'] }, { name: 'building', regions: ['hall', 'exit'] }] }));
    assert.deepEqual(json(cli(sb, ['strg/strg04', 'groups', '239', '--cat', 'm', '--json'])), [
      { group: 'outside', enter: 0, leave: 30, tics: 30 }, { group: 'building', enter: 30, leave: 121, tics: 91 },
    ]);
    const txt = cli(sb, ['strg/strg04', 'groups', '239', '--cat', 'm']);
    assert.equal(txt.code, 0, txt.stderr);
    assert.match(txt.stdout, /^building\s+0:00\.86\s+0:03\.46\s+2\.60/m);
    const all = json(cli(sb, ['strg/strg04', 'groups', '--cat', 'm', '--json']));
    const r239 = all.find(r => r.run === 'strg04m-00239');
    assert.deepEqual(r239.groups.building, { first: 30, tics: 91 });
    assert.deepEqual(r239.groups.outside, { first: 0, tics: 30 });
  });

  test('groups without region groups says how to add them', (t) => {
    const sb = setup(t);
    withRegions(sb);
    const r = cli(sb, ['strg/strg04', 'groups', '--cat', 'm']);
    assert.notEqual(r.code, 0);
    assert.match(r.stderr, /no region groups: add "regionGroups" to regions.json/);
  });

  // BL9 (user, 2026-12-06): the briefing, context for Claude; parts whose data is missing are left out
  test('brief: the map and a line per category, and the notes to read; --cat adds that category; --json gives the data', (t) => {
    const sb = setup(t);
    withRegions(sb);
    const md = join(sb.paths.runs, 'strg', 'strg04');
    writeFileSync(join(md, 'notes.md'), '# notes\n');
    const r = cli(sb, ['strg/strg04', 'brief']);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /^# strg\/strg04 \(MAP04, strg, complevel/m);
    assert.match(r.stdout, /^## Regions: 3, in 0 groups/m);
    assert.match(r.stdout, /^- m UV Max: PB \S+ \(strg04m-\d+\), \d+ finished/m);
    assert.match(r.stdout, /read next: .*notes\.md \(the map's notes\)/);
    const c = cli(sb, ['strg/strg04', 'brief', '--cat', 'm']);
    assert.equal(c.code, 0, c.stderr);
    assert.match(c.stdout, /^## UV Max \(m\)/m);
    assert.match(c.stdout, /no notes yet: .*strg04m.notes\.md/);
    const j = json(cli(sb, ['strg/strg04', 'brief', '--cat', 'm', '--json']));
    assert.equal(j.map.wad, 'strg');
    assert.equal(j.cat.code, 'm');
  });

  // the brief warns when the map's demo folder has demos not in index.csv (user, 2026-12-06: 65 STRG MAP04 demos were
  // missed and an analysis started on stale data)
  test('brief warns about demos in the map\'s demo folder that are not processed; none: no warning', (t) => {
    const sb = setup(t);
    withRegions(sb);
    const dd = join(sb.paths.demos, 'strg', 'strg04');
    mkdirSync(dd, { recursive: true });
    for (const f of ['strg04m-00189.lmp', 'STRG04M-00239.LMP', 'strg04m-00300.lmp', 'strg04-00400.lmp']) writeFileSync(join(dd, f), '');
    const quiet = cli(sb, ['strg/strg04', 'brief']);
    assert.equal(quiet.code, 0, quiet.stderr);
    assert.doesNotMatch(quiet.stdout, /not processed/);
    writeFileSync(join(dd, 'strg04o-00050.lmp'), ''); writeFileSync(join(dd, 'strg04o-00051.lmp'), '');
    mkdirSync(join(dd, 'sub'), { recursive: true }); writeFileSync(join(dd, 'sub', 'strg04o-00099.lmp'), '');
    const r = cli(sb, ['strg/strg04', 'brief']);
    assert.match(r.stdout, /warning: 2 demos in strg\/strg04 are not processed yet: run node scripts\/category\.mjs update strg\/strg04 first \(workflow step 10\)/);
    assert.deepEqual(json(cli(sb, ['strg/strg04', 'brief', '--json'])).map.unprocessed, { folder: 'strg/strg04', count: 2 });
  });

  test('routes --by regions groups runs by region route with best time and sum of best', (t) => {
    const sb = setup(t);
    withRegions(sb);
    const g = json(cli(sb, ['strg/strg04', 'routes', '--by', 'regions', '--cat', 'm', '--json']));
    assert.deepEqual(g.routes.map(x => [x.regions, x.runs, x.best, x.sumOfBest]),
      [[['yard', 'hall', 'exit'], ['strg04m-00189', 'strg04m-00300', 'strg04m-00239'], 100, 100]]);
    assert.deepEqual(g.blocks, []);
  });

  test('deaths: attempts of the category per region, deaths, resets, killers, median end', (t) => {
    const sb = setup(t);
    withRegions(sb);
    withAttempts(sb);
    assert.deepEqual(json(cli(sb, ['strg/strg04', 'deaths', '--cat', 'm', '--json'])), [
      { region: 'hall', name: 'hall', attempts: 2, deaths: 2, resets: 0, killers: [{ killer: 'SKEL', n: 2 }], medianEnd: 600 },
      { region: 'yard', name: 'yard', attempts: 1, deaths: 0, resets: 1, killers: [], medianEnd: 100 },
    ]);
  });

  test('route, routes --by regions and deaths need regions; deaths needs attempts.csv; --by takes regions or milestones', (t) => {
    const sb = setup(t);
    for (const args of [['route', '239'], ['routes', '--by', 'regions'], ['deaths']]) {
      const r = cli(sb, ['strg/strg04', ...args, '--cat', 'm']);
      assert.equal(r.code, 1, args.join(' '));
      assert.match(r.stderr, /no regions for this map/);
    }
    withRegions(sb);
    const d = cli(sb, ['strg/strg04', 'deaths', '--cat', 'm']);
    assert.equal(d.code, 1);
    assert.match(d.stderr, /no attempts\.csv/);
    const b = cli(sb, ['strg/strg04', 'routes', '--by', 'sectors', '--cat', 'm']);
    assert.equal(b.code, 1);
    assert.match(b.stderr, /--by must be regions or milestones/);
  });
});

// BL15 (a): monsters and items by name (things.json, DEHACKED renames included), not by sprite
describe('scripts/query.mjs names things (BL15 a)', () => {
  test('bursts name the kills: best.names in --json, names in the text things column', (t) => {
    const sb = setup(t);
    writeFileSync(join(sb.paths.runs, 'strg', 'strg04', 'map', 'things.json'),
      JSON.stringify([...THINGS, { id: 1, x: 0, y: 0, type: 3001, name: 'Fire Imp', mtIndex: 11 }]));
    const b = json(cli(sb, ['strg/strg04', 'bursts', '--cat', 'm', '--n', '3', '--json']));
    assert.deepEqual(b[0].best.things, ['TROO', 'TROO', 'TROO']);
    assert.deepEqual(b[0].best.names, ['fire imp', 'fire imp', 'fire imp']);
    const txt = cli(sb, ['strg/strg04', 'bursts', '--cat', 'm', '--n', '3']);
    assert.equal(txt.code, 0, txt.stderr);
    assert.match(txt.stdout, /fire imp/);
    assert.doesNotMatch(txt.stdout, /TROO/);
  });

  test('pickups carry the item name from things.json by type index', (t) => {
    const sb = setup(t);
    writeFileSync(join(sb.paths.runs, 'strg', 'strg04', 'map', 'things.json'), JSON.stringify([{ ...THINGS[0], mtIndex: 60 }]));
    const d = json(cli(sb, ['strg/strg04', 'pickups', '239', '--cat', 'm', '--json']));
    assert.deepEqual(d.onlyPb.map(i => [i.thing, i.name]), [['MEDI', 'medikit']]);
    assert.match(cli(sb, ['strg/strg04', 'pickups', '239', '--cat', 'm']).stdout, /medikit/);
  });

  test('deaths text names the killers (vanilla fallback for a sprite no kill row pairs)', (t) => {
    const sb = setup(t);
    withRegions(sb);
    withAttempts(sb);
    const txt = cli(sb, ['strg/strg04', 'deaths', '--cat', 'm']);
    assert.equal(txt.code, 0, txt.stderr);
    assert.match(txt.stdout, /revenant 2/);
    assert.doesNotMatch(txt.stdout, /SKEL/);
  });
});

describe('scripts/query.mjs compare --by regions and route end time', () => {
  test('compare <a> <b> --by regions lines up the two region routes with deltas and the running gap', (t) => {
    const sb = setup(t);
    withRegions(sb);
    const c = json(cli(sb, ['strg/strg04', 'compare', '239', 'pb', '--by', 'regions', '--cat', 'm', '--json']));
    assert.deepEqual(c.segments.map(s => [s.from, s.to, s.delta]), [['start', 'yard', 0], ['yard', 'hall', -10], ['hall', 'exit', 0]]);
    const txt = cli(sb, ['strg/strg04', 'compare', '239', 'pb', '--by', 'regions', '--cat', 'm']);
    assert.equal(txt.code, 0, txt.stderr);
    assert.match(txt.stdout, /yard -> hall/);
    assert.match(txt.stdout, /end: strg04m-00239 0:03\.43, strg04m-00189 0:02\.86/);
  });

  test('BL15 b: compare --by regions gives kills and damage taken per stretch for both runs', (t) => {
    const sb = setup(t);
    withRegions(sb);
    // 239: kills 10, 11, 12 in the yard (0-30); damage 15 + 5 in the hall (30-70), 9 at tic 70 (the exit room entry)
    writeFileSync(join(sb.paths.runs, 'strg', 'strg04', 'runs', '0003.43_strg04m-00239', 'trace.csv'),
      runTrace({ t3: 30, t4: 70, end: 120, kills: [10, 11, 12], damage: [[40, 15], [45, 5], [70, 9]] }));
    const c = json(cli(sb, ['strg/strg04', 'compare', '239', 'pb', '--by', 'regions', '--cat', 'm', '--json']));
    assert.deepEqual(c.segments.map(s => [s.from, s.to, s.a.kills, s.a.damage, s.b.kills, s.b.damage]), [
      ['start', 'yard', 0, 0, 0, 0], ['yard', 'hall', 3, 0, 3, 0], ['hall', 'exit', 0, 20, 0, 0],
    ]);
    const txt = cli(sb, ['strg/strg04', 'compare', '239', 'pb', '--by', 'regions', '--cat', 'm']);
    assert.equal(txt.code, 0, txt.stderr);
    const lines = txt.stdout.split(/\r?\n/);
    const header = lines.find(l => l.startsWith('step'));
    assert.match(header, /a kills\s+b kills\s+a dmg\s+b dmg/);
    assert.match(lines.find(l => l.startsWith('hall -> exit room')), /\s0\s+0\s+20\s+0\s*$/);
    assert.match(txt.stdout, /a = strg04m-00239, b = strg04m-00189/);
  });

  test('route ends with the run time', (t) => {
    const sb = setup(t);
    withRegions(sb);
    const r = cli(sb, ['strg/strg04', 'route', '239', '--cat', 'm']);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout.trim().split(/\r?\n/).at(-1), /end 0:03\.43/);
  });
});

// BL16 step 2: ammo across the route. 239's trace with ammo columns: sectors 1 (yard) 0-29, 2 (hall) 30-69, 3 (exit room)
// 70-120; pistol until tic 39, then the shotgun. 50 bullets at the start; a pistol shot at 10; shells (8) at 35; shotgun
// shots at 45 and 50; a clip (10) at 80. Fire rows show the ammo before the shot, the tic row after it.
const AMMO_HEADER = 'tic,type,x,y,z,angle,speed,sector,health,armor,weapon,kills,items,secrets,fwd,side,turn,buttons,' +
  'ammo_clip,ammo_shell,ammo_misl,ammo_cell,detail';
function ammoTrace() {
  const rows = [];
  const r = (tic, type, sector, weapon, [clip, shell], detail = '') =>
    rows.push(`${tic},${type},0.00,0.00,0.00,90.00,0.000,${sector},100,0,${weapon},0,0,0,0,0,0,0,${clip},${shell},0,0,${detail}`);
  let clip = 50, shell = 0;
  for (let t = 0; t <= 120; t++) {
    const sector = t < 30 ? 1 : t < 70 ? 2 : 3, weapon = t < 40 ? 1 : 2;
    if (t === 30) r(t, 'line_use', sector, weapon, [clip, shell], 'line=10;special=38;tag=3');
    if (t === 70) r(t, 'line_use', sector, weapon, [clip, shell], 'line=11;special=103;tag=4');
    if (t === 10) { r(t, 'fire', sector, 1, [clip, shell], 'weapon=1;refire=0'); clip--; }
    if (t === 35) { shell += 8; r(t, 'pickup', sector, weapon, [clip, shell], 'thing=SHEL;type=69;counted=0;tx=0;ty=0'); }
    if (t === 45 || t === 50) { r(t, 'fire', sector, 2, [clip, shell], 'weapon=2;refire=0'); shell--; }
    if (t === 80) { clip += 10; r(t, 'pickup', sector, weapon, [clip, shell], 'thing=CLIP;type=63;counted=0;tx=0;ty=0'); }
    if (t === 120) {
      r(t, 'line_use', sector, weapon, [clip, shell], 'line=12;special=11;tag=0');
      r(t, 'exit', sector, weapon, [clip, shell], 'secret=0');
    }
    r(t, 'tic', sector, weapon, [clip, shell]);
  }
  return [AMMO_HEADER, ...rows].join('\n') + '\n';
}
const put239 = (sb, text) => writeFileSync(join(sb.paths.runs, 'strg', 'strg04', 'runs', '0003.43_strg04m-00239', 'trace.csv'), text);
const A = (clip, shell = 0) => ({ clip, shell, misl: 0, cell: 0 });

describe('scripts/query.mjs ammo (BL16 step 2)', () => {
  test('ammo <run> --json: per region visit held at entry and exit, spent, picked up, fires and tics per weapon; totals', (t) => {
    const sb = setup(t);
    withRegions(sb);
    put239(sb, ammoTrace());
    const a = json(cli(sb, ['strg/strg04', 'ammo', '239', '--cat', 'm', '--json']));
    assert.equal(a.run, 'strg04m-00239');
    assert.deepEqual(a.labels, { clip: 'bullets', shell: 'shells', misl: '40mm', cell: '.223' });
    assert.deepEqual(a.visits.map(v => [v.region, v.name, v.enter, v.tics, v.end]),
      [['yard', 'yard', 0, 30, 30], ['hall', 'hall', 30, 40, 70], ['exit', 'exit room', 70, 51, null]]);
    const [yard, hall, exit] = a.visits;
    assert.deepEqual([yard.entry, yard.exit, yard.spent, yard.pickedUp, yard.fires, yard.weaponTics],
      [A(50), A(49), A(1), A(0), { 1: 1 }, { 1: 30 }]);
    assert.deepEqual([hall.entry, hall.exit, hall.spent, hall.pickedUp, hall.fires, hall.weaponTics],
      [A(49), A(49, 6), A(0, 2), A(0, 8), { 2: 2 }, { 1: 10, 2: 30 }]);
    assert.deepEqual([exit.entry, exit.exit, exit.pickedUp], [A(49, 6), A(59, 6), A(10)]);
    assert.deepEqual([a.total.entry, a.total.exit, a.total.spent, a.total.pickedUp, a.total.fires, a.total.weaponTics],
      [A(50), A(59, 6), A(1, 2), A(10, 8), { 1: 1, 2: 2 }, { 1: 40, 2: 81 }]);
  });

  test('ammo <run> text: a row per visit with entry->exit -spent +picked per ammo type and main weapons, then totals', (t) => {
    const sb = setup(t);
    withRegions(sb);
    put239(sb, ammoTrace());
    const r = cli(sb, ['strg/strg04', 'ammo', '239', '--cat', 'm']);
    assert.equal(r.code, 0, r.stderr);
    const lines = r.stdout.split(/\r?\n/);
    assert.match(lines.find(l => l.startsWith('at')), /region\s+time\s+bullets\s+shells\s+40mm\s+\.223\s+weapons/);
    const hall = lines.find(l => /^\S+\s+hall\s/.test(l));
    assert.match(hall, /49\s+0->6 -2 \+8\s+0\s+0\s+shotgun 0\.86s \(2 shots\), pistol 0\.29s/);
    assert.match(lines.find(l => /^\S+\s+yard\s/.test(l)), /50->49 -1\s/);
    assert.match(r.stdout, /total: bullets 50->59 -1 \+10; shells 0->6 -2 \+8; 40mm 0; \.223 0/);
  });

  test('ammo needs regions and a trace with ammo columns', (t) => {
    const sb = setup(t);
    const nr = cli(sb, ['strg/strg04', 'ammo', '239', '--cat', 'm']);
    assert.equal(nr.code, 1);
    assert.match(nr.stderr, /no regions for this map/);
    withRegions(sb);
    const old = cli(sb, ['strg/strg04', 'ammo', '189', '--cat', 'm']);
    assert.equal(old.code, 1);
    assert.match(old.stderr, /no ammo columns.*--retrace/);
  });
});

describe('scripts/query.mjs compare --by regions with ammo (BL16 step 2)', () => {
  test('ammo spent per stretch for both runs (null for a trace without ammo columns); text columns a ammo, b ammo', (t) => {
    const sb = setup(t);
    withRegions(sb);
    put239(sb, ammoTrace());
    const c = json(cli(sb, ['strg/strg04', 'compare', '239', 'pb', '--by', 'regions', '--cat', 'm', '--json']));
    assert.deepEqual(c.segments.map(s => [s.from, s.to, s.a.ammo, s.b.ammo]), [
      ['start', 'yard', A(0), null], ['yard', 'hall', A(1), null], ['hall', 'exit', A(0, 2), null],
    ]);
    const txt = cli(sb, ['strg/strg04', 'compare', '239', 'pb', '--by', 'regions', '--cat', 'm']);
    assert.equal(txt.code, 0, txt.stderr);
    const lines = txt.stdout.split(/\r?\n/);
    assert.match(lines.find(l => l.startsWith('step')), /gap\s+a ammo\s+b ammo\s+a kills/);
    assert.match(lines.find(l => l.startsWith('yard -> hall')), /\sbul 1\s+-\s/);
    assert.match(lines.find(l => l.startsWith('hall -> exit room')), /\ssh 2\s+-\s/);
    assert.match(lines.find(l => l.startsWith('start -> yard')), /\s0\s+-\s/);
    assert.match(txt.stdout, /ammo = spent \(bul bullets, sh shells, 40mm 40mm, \.223 \.223\)/);
  });
});

// BL14: herding <run> and herding --all. Six imps (things 1-6) spawn in the yard (sector 0); 189 rockets them in the
// exit room (sector 3, ~420 units away) within a few tics: six herded strays in one big fight. 239 shoots them where
// they stand (no strays); 300 has no hits or kills with ids.
const IMPS = [1, 2, 3, 4, 5, 6].map(id => ({ id, x: 32, y: 64, sector: 0, type: 3001, name: 'Imp', mtIndex: 11 }));
function withHerding(sb) {
  const md = join(sb.paths.runs, 'strg', 'strg04');
  writeFileSync(join(md, 'map', 'things.json'), JSON.stringify([...THINGS, ...IMPS]));
  const run = (file, opts, rows) => {
    const base = runTrace(opts).trimEnd().split('\n');
    writeFileSync(join(md, 'runs', file, 'trace.csv'), [...base, ...rows.map(row)].join('\n') + '\n');
  };
  const hitKill = (tic, id, inflictor, tx) => [
    { tic, type: 'hit', sector: 3, detail: `target=TROO;id=${id};amount=60;source=player;inflictor=${inflictor};target_health=60` },
    { tic, type: 'kill', sector: 3, detail: `thing=TROO;type=11;tx=${tx};ty=64;id=${id}` },
  ];
  run('0002.86_strg04m-00189', { t3: 20, t4: 60, end: 100 }, IMPS.flatMap((t, i) => hitKill(80 + i, t.id, 'MISL', 450)));
  run('0003.43_strg04m-00239', { t3: 30, t4: 70, end: 120 }, IMPS.flatMap((t, i) => hitKill(10 + i, t.id, 'player', 40)));
}

describe('scripts/query.mjs herding (BL14)', () => {
  test('herding <run> --json: big fights with region, span, kills and the strays they collected; summary', (t) => {
    const sb = setup(t);
    withRegions(sb);
    withHerding(sb);
    const h = json(cli(sb, ['strg/strg04', 'herding', '189', '--cat', 'm', '--json']));
    assert.equal(h.run, 'strg04m-00189');
    assert.equal(h.time, '0:02.86');
    assert.equal(h.params.minFightKills, 6);
    assert.equal(h.fights.length, 1);
    const f = h.fights[0];
    assert.deepEqual([f.start, f.end, f.region, f.name, f.kills], [80, 85, 'exit', 'exit room', 6]);
    assert.deepEqual(f.strays.map(s => [s.id, s.name, s.from, s.to, s.moved, s.blow.kind]),
      IMPS.map(t => [t.id, 'imp', 'yard', 'exit room', 418, 'projectile']));
    assert.deepEqual(h.summary, { kills: 6, bigFights: 1, inBigFights: 6, strays: 6, byBlow: { projectile: 6, infight: 0, other: 0 } });
    const none = json(cli(sb, ['strg/strg04', 'herding', '239', '--cat', 'm', '--json']));
    assert.equal(none.fights[0].strays.length, 0);
    assert.equal(none.summary.strays, 0);
  });

  test('herding <run> text: fights, strays with where they came from and how they died, a summary line', (t) => {
    const sb = setup(t);
    withRegions(sb);
    withHerding(sb);
    const r = cli(sb, ['strg/strg04', 'herding', '189', '--cat', 'm']);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /exit room/);
    assert.match(r.stdout, /imp\s+1\s+yard/);
    assert.match(r.stdout, /rocket/);
    assert.match(r.stdout, /6 strays/);
  });

  test('herding --all: one row per run, fastest first, strays per fight region; --things follows given things', (t) => {
    const sb = setup(t);
    withRegions(sb);
    withHerding(sb);
    const x = json(cli(sb, ['strg/strg04', 'herding', '--all', '--cat', 'm', '--json']));
    assert.deepEqual(x.regions, [{ region: 'exit', name: 'exit room' }]);
    assert.deepEqual(x.runs.map(r => [r.name, r.time, r.strays, r.byRegion.exit]),
      [['strg04m-00189', '0:02.86', 6, 6], ['strg04m-00300', '0:03.14', 0, 0], ['strg04m-00239', '0:03.43', 0, 0]]);
    const th = json(cli(sb, ['strg/strg04', 'herding', '--all', '--things', '1,2', '--cat', 'm', '--json']));
    assert.deepEqual(th.things.filter(k => k.run === 'strg04m-00189').map(k => [k.id, k.tic, k.to, k.stray, k.fight]),
      [[1, 80, 'exit room', true, 'exit room'], [2, 81, 'exit room', true, 'exit room']]);
    assert.deepEqual(th.things.filter(k => k.run === 'strg04m-00239').map(k => [k.id, k.to, k.stray]),
      [[1, 'yard', false], [2, 'yard', false]]);
    const txt = cli(sb, ['strg/strg04', 'herding', '--all', '--things', '1', '--cat', 'm']);
    assert.equal(txt.code, 0, txt.stderr);
    assert.match(txt.stdout, /strg04m-00189\s+0:02\.86\s+6\s+6/);
    assert.match(txt.stdout, /thing 1/);
  });

  test('herding needs regions, and a run or --all', (t) => {
    const sb = setup(t);
    const r = cli(sb, ['strg/strg04', 'herding', '189', '--cat', 'm']);
    assert.equal(r.code, 1);
    assert.match(r.stderr, /no regions for this map/);
    withRegions(sb);
    const u = cli(sb, ['strg/strg04', 'herding', '--cat', 'm']);
    assert.equal(u.code, 1);
    assert.match(u.stderr, /herding needs a run or --all/);
  });
});

// BL16 step 3: weapons. 239's ammo trace: one pistol attack (1 bullet) and two shotgun attacks (1 shell each); 189 kills
// three imps (no hit rows, so no measured health). data/runs/strg/balance.json renames the shotgun.
describe('scripts/query.mjs weapons (BL16 step 3)', () => {
  const withBalance = sb => writeFileSync(join(sb.paths.runs, 'strg', 'balance.json'),
    JSON.stringify({ weapons: { 2: { name: 'boomstick' } }, ammo: { misl: { name: '40mm', worth: 10 } } }));

  test('weapons <run> --json: measured stats per weapon fired, named from the WAD\'s balance over the Doom II defaults', (t) => {
    const sb = setup(t);
    put239(sb, ammoTrace());
    withBalance(sb);
    const w = json(cli(sb, ['strg/strg04', 'weapons', '239', '--cat', 'm', '--json']));
    assert.deepEqual(w.runs, ['strg04m-00239']);
    assert.deepEqual(w.weapons.map(x => [x.weapon, x.name, x.attacks, x.ammoType, x.ammoPerAttack]),
      [[1, 'pistol', 1, 'clip', 1], [2, 'boomstick', 2, 'shell', 1]]);
    assert.equal(w.ammo.misl.name, '40mm');
    assert.equal(w.ammo.misl.worth, 10);
    assert.equal(w.ammo.shell.worth, 4);
  });

  test('weapons without a run: every run of the view; monsters killed, with health and the weapons that suit them', (t) => {
    const sb = setup(t);
    put239(sb, ammoTrace());
    const w = json(cli(sb, ['strg/strg04', 'weapons', '--cat', 'm', '--json']));
    assert.equal(w.runs.length, 3);
    const imp = w.monsters.find(m => m.sprite === 'TROO');
    assert.deepEqual([imp.name, imp.kills, imp.health, imp.measuredHealth], ['imp', 3, 60, null]);
    assert.ok(imp.use.length > 0 && imp.use.every(u => u.name && u.why));
    const txt = cli(sb, ['strg/strg04', 'weapons', '--cat', 'm']);
    assert.equal(txt.code, 0, txt.stderr);
    assert.match(txt.stdout, /^weapon\s+ammo\s+attacks\s+ammo\/att\s+tics\/att\s+dmg\/att\s+dps\s+dmg\/ammo\s+dmg\/worth/m);
    assert.match(txt.stdout, /^imp\s+60\s+3\s+shotgun: /m);
  });
});
