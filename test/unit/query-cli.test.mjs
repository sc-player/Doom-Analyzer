// BL6 AC7: the query CLI scripts/query.mjs, run as a child process against a sandbox data dir holding one map
// (strg/strg04): index.csv, runs/<run>/trace.csv, map/lines.json + things.json and the strg04m view's pb.json.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { INDEX_COLUMNS } from '../../scripts/lib/category.mjs';
import { parseCsv, toCsv } from '../../scripts/lib/demo.mjs';
import { withSandbox } from '../helpers/sandbox.mjs';
import { assertShape } from '../helpers/json-shape.mjs';
import { RENAMES, assertRenamed, assertNoBareTicNames } from '../helpers/field-names.mjs';
import { mapWithOthers, simpleTrace } from '../helpers/others-fixture.mjs';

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
    const rs = json(cli(sb, ['strg/strg04', 'map', 'runs', '--cat', 'm', '--json']));
    assert.deepEqual(rs.rows.map(r => [r.name, r.time, r.pb]), [
      ['strg04m-00189', '0:02.86', true], ['strg04m-00300', '0:03.14', false], ['strg04m-00239', '0:03.43', false],
    ]);
  });

  test('run compare and run milestones show the catalogue\'s milestone names where fights.json names them; JSON and CSV keep the ids and add the names', (t) => {
    const sb = setup(t);
    const fp = join(sb.paths.runs, 'strg', 'strg04', 'fights.json');
    writeFileSync(fp, JSON.stringify({ milestones: { 'tag:3': 'main switch' }, routes: [], fights: [] }));
    const txt = cli(sb, ['strg/strg04', 'run', 'compare', '239', 'pb', '--cat', 'm']).stdout;
    assert.match(txt, /start\s+main switch\s/);
    assert.doesNotMatch(txt, /tag:3/);
    assert.match(txt, /main switch\s+tag:4/, 'an unnamed milestone shows its id');
    const c = json(cli(sb, ['strg/strg04', 'run', 'compare', '239', 'pb', '--cat', 'm', '--json']));
    assert.deepEqual([c.rows[0].to, c.rows[0].toName, c.rows[1].fromName, c.rows[1].toName], ['tag:3', 'main switch', 'main switch', 'tag:4']);
    const csv = cli(sb, ['strg/strg04', 'run', 'compare', '239', 'pb', '--cat', 'm', '--csv']).stdout;
    assert.match(csv.split(/\r?\n/)[0], /^kind,from,to,fromName,toName,/);
    const m = json(cli(sb, ['strg/strg04', 'run', 'milestones', 'pb', '--cat', 'm', '--json'])).rows;
    assert.deepEqual(m.map(x => [x.id, x.name]), [['tag:3', 'main switch'], ['tag:4', null], ['line:12', null], ['exit', null]]);
    assert.match(cli(sb, ['strg/strg04', 'run', 'milestones', 'pb', '--cat', 'm']).stdout, /tag:3\s+main switch\s/);
  });

  test('without --cat the UV Speed view: every finished run, its PB from strg04/analysis/pb.json', (t) => {
    const sb = setup(t);
    const rs = json(cli(sb, ['strg/strg04', 'map', 'runs', '--json']));
    assert.equal(rs.rows.length, 4);
    assert.deepEqual(rs.rows.filter(r => r.pb).map(r => r.name), ['strg04-00400']);
  });

  test('milestones <run> takes a unique part of the name or pb', (t) => {
    const sb = setup(t);
    const ms = json(cli(sb, ['strg/strg04', 'run', 'milestones', '239', '--cat', 'm', '--json']));
    assert.deepEqual(ms.rows.map(m => [m.id, m.tic]), [['tag:3', 30], ['tag:4', 70], ['line:12', 120], ['exit', 120]]);
    assert.deepEqual(json(cli(sb, ['strg/strg04', 'run', 'milestones', 'pb', '--cat', 'm', '--json'])).rows[0], {
      id: 'tag:3', tic: 20, kind: 'line', label: 'S1 Floor lower to lowest adjacent (tag 3, line 10)' });
  });

  test('an ambiguous or unknown run name is an error naming the candidates', (t) => {
    const sb = setup(t);
    const r = cli(sb, ['strg/strg04', 'run', 'milestones', '00', '--cat', 'm']);
    assert.equal(r.code, 1);
    assert.match(r.stderr, /ambiguous.*strg04m-00189.*strg04m-00239/s);
    const u = cli(sb, ['strg/strg04', 'run', 'milestones', '999', '--cat', 'm']);
    assert.equal(u.code, 1);
    assert.match(u.stderr, /no run matching 999/);
  });

  test('compare <a> [b] defaults b to the PB; text output shows segments and the running total', (t) => {
    const sb = setup(t);
    const c = json(cli(sb, ['strg/strg04', 'run', 'compare', '239', '--cat', 'm', '--json']));
    assert.deepEqual(c.total, { aTics: 120, bTics: 100, deltaTics: -20 });
    assert.deepEqual(c.rows.map(s => [s.from, s.to, s.kind, s.deltaTics]),
      [['start', 'tag:3', 'same', -10], ['tag:3', 'tag:4', 'same', 0], ['tag:4', 'line:12', 'same', -10], ['line:12', 'exit', 'same', 0]]);
    const txt = cli(sb, ['strg/strg04', 'run', 'compare', '239', 'pb', '--cat', 'm']);
    assert.equal(txt.code, 0, txt.stderr);
    assert.match(txt.stdout, /strg04m-00239 vs strg04m-00189/);
    assert.match(txt.stdout, /tag:3 .*-0\.29/);
  });

  test('sections, routes, bursts give the library results as --json', (t) => {
    const sb = setup(t);
    const s = json(cli(sb, ['strg/strg04', 'stats', 'sections', '--cat', 'm', '--json']));
    assert.deepEqual(s.pbRoute, { pbTics: 100, sumOfBestTics: 100, lossTics: 0 });
    // routes by milestone units: the two switches are under 2 s apart in every run, so the swapped order is the same route
    assert.equal(cli(sb, ['strg/strg04', 'routes', 'build', '--cat', 'm']).code, 0);
    const r = json(cli(sb, ['strg/strg04', 'routes', 'list', '--cat', 'm', '--json']));
    assert.deepEqual(r.rows.map(x => x.runs), [['strg04m-00189', 'strg04m-00300', 'strg04m-00239']]);
    assert.deepEqual(r.branches, []);
    const b = json(cli(sb, ['strg/strg04', 'stats', 'bursts', '--cat', 'm', '--n', '3', '--json']));
    assert.deepEqual(b.rows.map(x => [x.best.run, x.best.tics, x.pb.tics, x.gainTics]), [['strg04m-00239', 2, 4, 2]]);
    assertRenamed(b, 'stats bursts', RENAMES['stats bursts']);
  });

  test('pickups <run> shows placed items only unless --all; placed items are matched with things.json', (t) => {
    const sb = setup(t);
    const d = json(cli(sb, ['strg/strg04', 'run', 'pickups', '239', '--cat', 'm', '--json']));
    assert.deepEqual(d.rows.filter(i => i.who === 'strg04m-00189').map(i => [i.thing, i.tx, i.ty, i.placed]), [['MEDI', 64, 32, true]]);
    assert.deepEqual(d.rows.filter(i => i.who === 'strg04m-00239'), []);
  });

  test('sectors <a> <b> lists first entries relative to --from, with the delta', (t) => {
    const sb = setup(t);
    const rows = json(cli(sb, ['strg/strg04', 'run', 'sectors', '239', 'pb', '--cat', 'm', '--from', 'tag:3', '--to', 'exit', '--json'])).rows;
    assert.deepEqual(rows.map(r => [r.sector, r.aTic, r.bTic, r.deltaTics]), [[2, 0, 0, 0], [3, 40, 40, 0]]);
  });

  test('usage errors: missing args, unknown command, a map without data', (t) => {
    const sb = setup(t);
    assert.equal(cli(sb, []).code, 1);
    const u = cli(sb, ['strg/strg04', 'bogus']);
    assert.equal(u.code, 1);
    assert.match(u.stderr, /unknown command: bogus/);
    assert.match(u.stderr, /usage/);
    const m = cli(sb, ['strg/strg09', 'map', 'runs']);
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
    const rows = json(cli(sb, ['strg/strg04', 'stats', 'regions', '--cat', 'm', '--json'])).rows;
    assert.deepEqual(rows, [
      { region: 'yard', regionName: 'yard', pbFirstTic: 0, pbTics: 20, bestTics: 20, bestRun: 'strg04m-00189', pbKills: 3, bestKills: 3, medianTics: 25, runs: 3, lossTics: 0, deaths: 0, resets: 0, context: null },
      { region: 'hall', regionName: 'hall', pbFirstTic: 20, pbTics: 40, bestTics: 25, bestRun: 'strg04m-00300', pbKills: 0, bestKills: 0, medianTics: 40, runs: 3, lossTics: 15, deaths: 0, resets: 0, context: null },
      { region: 'exit', regionName: 'exit room', pbFirstTic: 60, pbTics: 41, bestTics: 41, bestRun: 'strg04m-00189', pbKills: 0, bestKills: 0, medianTics: 51, runs: 3, lossTics: 0, deaths: 0, resets: 0, context: null },
    ]);
  });

  test('milestones and sectors carry the region the player is in', (t) => {
    const sb = setup(t);
    withRegions(sb);
    const ms = json(cli(sb, ['strg/strg04', 'run', 'milestones', '239', '--cat', 'm', '--json']));
    assert.deepEqual(ms.rows.map(m => [m.id, m.region]), [['tag:3', 'hall'], ['tag:4', 'exit'], ['line:12', 'exit'], ['exit', 'exit']]);
    assert.deepEqual(ms.rows.map(m => [m.id, m.regionName]), [['tag:3', 'hall'], ['tag:4', 'exit room'], ['line:12', 'exit room'], ['exit', 'exit room']]);
    const rows = json(cli(sb, ['strg/strg04', 'run', 'sectors', '239', 'pb', '--cat', 'm', '--json'])).rows;
    assert.deepEqual(rows.map(r => [r.sector, r.region]), [[1, 'yard'], [2, 'hall'], [3, 'exit']]);
  });

  test('regions without region-map.json is an error that says how to make one', (t) => {
    const sb = setup(t);
    const r = cli(sb, ['strg/strg04', 'stats', 'regions', '--cat', 'm']);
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
    assert.deepEqual(json(cli(sb, ['strg/strg04', 'run', 'route', '239', '--cat', 'm', '--json'])).rows, [
      { region: 'yard', regionName: 'yard', enterTic: 0, tics: 30 }, { region: 'hall', regionName: 'hall', enterTic: 30, tics: 40 },
      { region: 'exit', regionName: 'exit room', enterTic: 70, tics: 51 },
    ]);
  });

  // BL20: region groups (region-map.json regionGroups, from regions.json)
  test('groups <run>: when the run is in each region group; groups: every finished run\'s first entry and time per group', (t) => {
    const sb = setup(t);
    withRegions(sb);
    const p = join(sb.paths.runs, 'strg', 'strg04', 'map', 'region-map.json');
    writeFileSync(p, JSON.stringify({ ...JSON.parse(readFileSync(p, 'utf8')),
      regionGroups: [{ name: 'outside', regions: ['yard'] }, { name: 'building', regions: ['hall', 'exit'] }] }));
    assert.deepEqual(json(cli(sb, ['strg/strg04', 'run', 'groups', '239', '--cat', 'm', '--json'])).rows, [
      { group: 'outside', enterTic: 0, leaveTic: 30, tics: 30 }, { group: 'building', enterTic: 30, leaveTic: 121, tics: 91 },
    ]);
    const txt = cli(sb, ['strg/strg04', 'run', 'groups', '239', '--cat', 'm']);
    assert.equal(txt.code, 0, txt.stderr);
    assert.match(txt.stdout, /^building\s+0:00\.86\s+0:03\.46\s+2\.60/m);
    const all = json(cli(sb, ['strg/strg04', 'stats', 'groups', '--cat', 'm', '--json']));
    const b239 = all.rows.find(r => r.run === 'strg04m-00239' && r.group === 'building');
    const o239 = all.rows.find(r => r.run === 'strg04m-00239' && r.group === 'outside');
    assert.deepEqual({ firstTic: b239.firstTic, tics: b239.tics }, { firstTic: 30, tics: 91 });
    assert.deepEqual({ firstTic: o239.firstTic, tics: o239.tics }, { firstTic: 0, tics: 30 });
  });

  // BL24 AC16 (F4): stats groups is one row per run and group; run groups names its positions enterTic / leaveTic
  describe('stats groups rows (BL24 AC16)', () => {
    const groupsSb = (t, groups = [{ name: 'outside', regions: ['yard'] }, { name: 'building', regions: ['hall', 'exit'] }]) => {
      const sb = setup(t);
      withRegions(sb);
      const p = join(sb.paths.runs, 'strg', 'strg04', 'map', 'region-map.json');
      writeFileSync(p, JSON.stringify({ ...JSON.parse(readFileSync(p, 'utf8')), regionGroups: groups }));
      return sb;
    };
    const statsGroups = (sb, ...flags) => cli(sb, ['strg/strg04', 'stats', 'groups', '--cat', 'm', ...flags]);
    const ROWS = [
      { run: 'strg04m-00189', time: '0:02.86', timeTics: 100, group: 'outside', firstTic: 0, tics: 20 },
      { run: 'strg04m-00189', time: '0:02.86', timeTics: 100, group: 'building', firstTic: 20, tics: 81 },
      { run: 'strg04m-00300', time: '0:03.14', timeTics: 110, group: 'outside', firstTic: 0, tics: 25 },
      { run: 'strg04m-00300', time: '0:03.14', timeTics: 110, group: 'building', firstTic: 25, tics: 86 },
      { run: 'strg04m-00239', time: '0:03.43', timeTics: 120, group: 'outside', firstTic: 0, tics: 30 },
      { run: 'strg04m-00239', time: '0:03.43', timeTics: 120, group: 'building', firstTic: 30, tics: 91 },
    ];

    test('stats groups --json is one row per run and group', (t) => {
      const out = json(statsGroups(groupsSb(t), '--json'));
      assertShape(out, { gone: ['groups'] }, 'stats groups');
      assert.deepEqual(out.rows, ROWS);
      for (const r of out.rows) {
        assert.deepEqual(Object.keys(r).sort(), ['firstTic', 'group', 'run', 'tics', 'time', 'timeTics']);
        assert.equal('groups' in r, false);
      }
    });

    test('stats groups --csv is the same rows in long form', (t) => {
      const r = statsGroups(groupsSb(t), '--csv');
      assert.equal(r.code, 0, r.stderr);
      assert.deepEqual(r.stdout.split(/\r?\n/).filter(Boolean), [
        'run,time,timeTics,group,firstTic,tics',
        'strg04m-00189,0:02.86,100,outside,0,20', 'strg04m-00189,0:02.86,100,building,20,81',
        'strg04m-00300,0:03.14,110,outside,0,25', 'strg04m-00300,0:03.14,110,building,25,86',
        'strg04m-00239,0:03.43,120,outside,0,30', 'strg04m-00239,0:03.43,120,building,30,91',
      ]);
      const rows = parseCsv(r.stdout);
      assert.equal(rows.length, 6);
      assert.deepEqual([...new Set(rows.map(x => x.group))].sort(), ['building', 'outside']);
    });

    test('stats groups text is unchanged', (t) => {
      const r = statsGroups(groupsSb(t));
      assert.equal(r.code, 0, r.stderr);
      assert.equal(r.stdout, 'run            time     outside in  outside time  building in  building time\n'
        + 'strg04m-00189  0:02.86  0:00.00     0.57          0:00.57      2.31\n'
        + 'strg04m-00300  0:03.14  0:00.00     0.71          0:00.71      2.46\n'
        + 'strg04m-00239  0:03.43  0:00.00     0.86          0:00.86      2.60\n');
    });

    test('stats groups: a group a run never enters is a row with firstTic null and tics 0, text shows -', (t) => {
      const sb = groupsSb(t, [{ name: 'outside', regions: ['yard'] }, { name: 'building', regions: ['hall', 'exit'] }, { name: 'nowhere', regions: [] }]);
      const rows = json(statsGroups(sb, '--json')).rows;
      assert.equal(rows.length, 9);
      const nowhere = rows.filter(r => r.group === 'nowhere');
      assert.equal(nowhere.length, 3);
      for (const r of nowhere) assert.deepEqual([r.firstTic, r.tics], [null, 0], r.run);
      const txt = statsGroups(sb);
      assert.equal(txt.code, 0, txt.stderr);
      const lines = txt.stdout.split(/\r?\n/);
      const head = lines[0].split(/\s{2,}/);
      const at = head.indexOf('nowhere in');
      assert.ok(at > 0 && head[at + 1] === 'nowhere time', lines[0]);
      for (const l of lines.slice(1).filter(Boolean)) {
        const cells = l.split(/\s{2,}/);
        assert.deepEqual(cells.slice(at, at + 2), ['-', '-'], l);
      }
    });

    test('run groups --json rows are group, enterTic, leaveTic, tics', (t) => {
      const sb = groupsSb(t);
      const rows = json(cli(sb, ['strg/strg04', 'run', 'groups', '239', '--cat', 'm', '--json'])).rows;
      assert.deepEqual(rows, [
        { group: 'outside', enterTic: 0, leaveTic: 30, tics: 30 }, { group: 'building', enterTic: 30, leaveTic: 121, tics: 91 },
      ]);
      assert.match(cli(sb, ['strg/strg04', 'run', 'groups', '239', '--cat', 'm']).stdout, /^building\s+0:00\.86\s+0:03\.46\s+2\.60/m);
    });
  });

  test('groups without region groups says how to add them', (t) => {
    const sb = setup(t);
    withRegions(sb);
    const r = cli(sb, ['strg/strg04', 'stats', 'groups', '--cat', 'm']);
    assert.notEqual(r.code, 0);
    assert.match(r.stderr, /no region groups: add "regionGroups" to regions.json/);
  });

  // BL9 (user, 2026-12-06): the briefing, context for Claude; parts whose data is missing are left out
  test('map brief and stats brief: the map and the notes to read; a line per category; --cat adds that category; --json gives the data', (t) => {
    const sb = setup(t);
    withRegions(sb);
    const md = join(sb.paths.runs, 'strg', 'strg04');
    writeFileSync(join(md, 'notes.md'), '# notes\n');
    const r = cli(sb, ['strg/strg04', 'map', 'brief']);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /^# strg\/strg04 \(MAP04, strg, complevel/m);
    assert.match(r.stdout, /^## Regions: 3, in 0 groups/m);
    assert.match(r.stdout, /read next: .*notes\.md \(the map's notes\)/);
    const s = cli(sb, ['strg/strg04', 'stats', 'brief']);
    assert.equal(s.code, 0, s.stderr);
    assert.match(s.stdout, /^- m UV Max: PB \S+ \(strg04m-\d+\), \d+ finished/m);
    assert.doesNotMatch(s.stdout, /^## UV Max \(m\)/m);
    const c = cli(sb, ['strg/strg04', 'stats', 'brief', '--cat', 'm']);
    assert.equal(c.code, 0, c.stderr);
    assert.match(c.stdout, /^## UV Max \(m\)/m);
    assert.match(c.stdout, /no notes yet: .*strg04m.notes\.md/);
    assert.equal(json(cli(sb, ['strg/strg04', 'map', 'brief', '--json'])).map.wad, 'strg');
    assert.equal(json(cli(sb, ['strg/strg04', 'stats', 'brief', '--cat', 'm', '--json'])).cat.code, 'm');
  });

  // the brief warns when the map's demo folder has demos not in index.csv (user, 2026-12-06: 65 STRG MAP04 demos were
  // missed and an analysis started on stale data)
  test('brief warns about demos in the map\'s demo folder that are not processed; none: no warning', (t) => {
    const sb = setup(t);
    withRegions(sb);
    const dd = join(sb.paths.demos, 'strg', 'strg04');
    mkdirSync(dd, { recursive: true });
    for (const f of ['strg04m-00189.lmp', 'STRG04M-00239.LMP', 'strg04m-00300.lmp', 'strg04-00400.lmp']) writeFileSync(join(dd, f), '');
    const quiet = cli(sb, ['strg/strg04', 'map', 'brief']);
    assert.equal(quiet.code, 0, quiet.stderr);
    assert.doesNotMatch(quiet.stdout, /not processed/);
    writeFileSync(join(dd, 'strg04o-00050.lmp'), ''); writeFileSync(join(dd, 'strg04o-00051.lmp'), '');
    mkdirSync(join(dd, 'sub'), { recursive: true }); writeFileSync(join(dd, 'sub', 'strg04o-00099.lmp'), '');
    const r = cli(sb, ['strg/strg04', 'map', 'brief']);
    assert.match(r.stdout, /warning: 2 demos in strg\/strg04 are not processed yet: run node scripts\/category\.mjs update strg\/strg04 first \(workflow step 10\)/);
    assert.deepEqual(json(cli(sb, ['strg/strg04', 'map', 'brief', '--json'])).map.unprocessed, { folder: 'strg/strg04', count: 2 });
  });

  // BL19 AC17: a player's unprocessed demo is named under the owner, with the map folder (never the player's folder)
  const PLAYER_WARNING = /^warning: 1 demos? of player someplayer are not processed yet: run node scripts\/category\.mjs update strg\/strg04 first \(workflow step 10\)$/;
  const warningLines = s => s.split(/\r?\n/).filter(l => /not processed/.test(l));

  test('brief\'s unprocessed warning counts a player\'s unprocessed demo under the owner (replaces the dropped B4 test)', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const r = cli(sb, ['strg/strg04', 'map', 'brief']);
    assert.equal(r.code, 0, r.stderr);
    const w = warningLines(r.stdout);
    assert.equal(w.length, 1, `expected one warning line, got: ${JSON.stringify(w)}`);
    assert.match(w[0], PLAYER_WARNING, `expected a line naming someplayer and update strg/strg04, got ${w[0]}`);
    assert.doesNotMatch(w[0], /strg\/strg04\/others/);
    const j = json(cli(sb, ['strg/strg04', 'map', 'brief', '--json']));
    assert.deepEqual(j.map.unprocessedOthers, [{ owner: 'someplayer', count: 1 }]);
    assert.equal(j.map.unprocessed ?? null, null);
  });

  test('brief warns about a player\'s unprocessed demo when that player has no indexed demo yet', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb, { others: false });
    const od = join(sb.paths.demos, 'strg', 'strg04', 'others', 'alpha');
    mkdirSync(od, { recursive: true }); writeFileSync(join(od, 'st04m602.lmp'), '');
    const r = cli(sb, ['strg/strg04', 'map', 'brief']);
    assert.equal(r.code, 0, r.stderr);
    const w = warningLines(r.stdout);
    assert.equal(w.length, 1, `expected a warning naming alpha, got: ${JSON.stringify(w)}`);
    assert.match(w[0], /^warning: 1 demos? of player alpha are not processed yet: run node scripts\/category\.mjs update strg\/strg04 first/);
    assert.doesNotMatch(r.stdout, /strg\/strg04\/others/);
  });

  test('a player folder with no unprocessed demos gives no warning', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    rmSync(join(sb.paths.demos, 'strg', 'strg04', 'others', 'someplayer', 'st04m605.lmp'));
    const r = cli(sb, ['strg/strg04', 'map', 'brief']);
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual(warningLines(r.stdout), []);
    const j = json(cli(sb, ['strg/strg04', 'map', 'brief', '--json']));
    assert.deepEqual(j.map.unprocessedOthers ?? [], []);
  });

  test('regression: a player\'s demo with the same file name as a user\'s indexed demo is still reported', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb, { userSameName: true });
    const j = json(cli(sb, ['strg/strg04', 'map', 'brief', '--json']));
    assert.deepEqual(j.map.unprocessedOthers, [{ owner: 'someplayer', count: 1 }]);
  });

  test('routes regions groups runs by region route with best time and sum of best', (t) => {
    const sb = setup(t);
    withRegions(sb);
    const g = json(cli(sb, ['strg/strg04', 'routes', 'regions', '--cat', 'm', '--json']));
    assert.deepEqual(g.rows.map(x => [x.regions, x.runs, x.bestTics, x.sumOfBestTics]),
      [[['yard', 'hall', 'exit'], ['strg04m-00189', 'strg04m-00300', 'strg04m-00239'], 100, 100]]);
    assert.deepEqual(g.blocks, []);
  });

  test('routes regions --json is { rows, blocks } and the old name is gone', (t) => {
    const sb = setup(t);
    withRegions(sb);
    assertShape(json(cli(sb, ['strg/strg04', 'routes', 'regions', '--cat', 'm', '--json'])), { extras: ['blocks'], gone: ['routes'] }, 'routes regions');
  });

  test('deaths: attempts of the category per region, deaths, resets, killers, median end', (t) => {
    const sb = setup(t);
    withRegions(sb);
    withAttempts(sb);
    assert.deepEqual(json(cli(sb, ['strg/strg04', 'map', 'deaths', '--cat', 'm', '--json'])).rows, [
      { region: 'hall', regionName: 'hall', attempts: 2, deaths: 2, resets: 0, killers: [{ killer: 'SKEL', n: 2 }], medianEndTic: 600 },
      { region: 'yard', regionName: 'yard', attempts: 1, deaths: 0, resets: 1, killers: [], medianEndTic: 100 },
    ]);
  });

  test('route, routes regions and deaths need regions; deaths needs attempts.csv; run compare --by takes regions or milestones', (t) => {
    const sb = setup(t);
    for (const args of [['run', 'route', '239'], ['routes', 'regions'], ['map', 'deaths']]) {
      const r = cli(sb, ['strg/strg04', ...args, '--cat', 'm']);
      assert.equal(r.code, 1, args.join(' '));
      assert.match(r.stderr, /no regions for this map/);
    }
    withRegions(sb);
    const d = cli(sb, ['strg/strg04', 'map', 'deaths', '--cat', 'm']);
    assert.equal(d.code, 1);
    assert.match(d.stderr, /no attempts\.csv/);
    const b = cli(sb, ['strg/strg04', 'run', 'compare', '239', 'pb', '--by', 'sectors', '--cat', 'm']);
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
    const b = json(cli(sb, ['strg/strg04', 'stats', 'bursts', '--cat', 'm', '--n', '3', '--json']));
    assert.deepEqual(b.rows[0].best.things, ['TROO', 'TROO', 'TROO']);
    assert.deepEqual(b.rows[0].best.names, ['fire imp', 'fire imp', 'fire imp']);
    const txt = cli(sb, ['strg/strg04', 'stats', 'bursts', '--cat', 'm', '--n', '3']);
    assert.equal(txt.code, 0, txt.stderr);
    assert.match(txt.stdout, /fire imp/);
    assert.doesNotMatch(txt.stdout, /TROO/);
  });

  test('pickups carry the item name from things.json by type index', (t) => {
    const sb = setup(t);
    writeFileSync(join(sb.paths.runs, 'strg', 'strg04', 'map', 'things.json'), JSON.stringify([{ ...THINGS[0], mtIndex: 60 }]));
    const d = json(cli(sb, ['strg/strg04', 'run', 'pickups', '239', '--cat', 'm', '--json']));
    assert.deepEqual(d.rows.filter(i => i.who === 'strg04m-00189').map(i => [i.thing, i.name]), [['MEDI', 'medikit']]);
    assert.match(cli(sb, ['strg/strg04', 'run', 'pickups', '239', '--cat', 'm']).stdout, /medikit/);
  });

  test('deaths text names the killers (vanilla fallback for a sprite no kill row pairs)', (t) => {
    const sb = setup(t);
    withRegions(sb);
    withAttempts(sb);
    const txt = cli(sb, ['strg/strg04', 'map', 'deaths', '--cat', 'm']);
    assert.equal(txt.code, 0, txt.stderr);
    assert.match(txt.stdout, /revenant 2/);
    assert.doesNotMatch(txt.stdout, /SKEL/);
  });
});

describe('scripts/query.mjs compare --by regions and route end time', () => {
  test('compare <a> <b> --by regions lines up the two region routes with deltas and the running gap', (t) => {
    const sb = setup(t);
    withRegions(sb);
    const c = json(cli(sb, ['strg/strg04', 'run', 'compare', '239', 'pb', '--by', 'regions', '--cat', 'm', '--json']));
    assert.deepEqual(c.rows.map(s => [s.from, s.to, s.deltaTics]), [['start', 'yard', 0], ['yard', 'hall', -10], ['hall', 'exit', 0]]);
    const txt = cli(sb, ['strg/strg04', 'run', 'compare', '239', 'pb', '--by', 'regions', '--cat', 'm']);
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
    const c = json(cli(sb, ['strg/strg04', 'run', 'compare', '239', 'pb', '--by', 'regions', '--cat', 'm', '--json']));
    assert.deepEqual(c.rows.map(s => [s.from, s.to, s.a.kills, s.a.damage, s.b.kills, s.b.damage]), [
      ['start', 'yard', 0, 0, 0, 0], ['yard', 'hall', 3, 0, 3, 0], ['hall', 'exit', 0, 20, 0, 0],
    ]);
    const txt = cli(sb, ['strg/strg04', 'run', 'compare', '239', 'pb', '--by', 'regions', '--cat', 'm']);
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
    const r = cli(sb, ['strg/strg04', 'run', 'route', '239', '--cat', 'm']);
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
    const a = json(cli(sb, ['strg/strg04', 'run', 'ammo', '239', '--cat', 'm', '--json']));
    assert.equal(a.run, 'strg04m-00239');
    assert.deepEqual(a.labels, { clip: 'bullets', shell: 'shells', misl: '40mm', cell: '.223' });
    assert.deepEqual(a.rows.map(v => [v.region, v.regionName, v.enterTic, v.tics, v.endTic]),
      [['yard', 'yard', 0, 30, 30], ['hall', 'hall', 30, 40, 70], ['exit', 'exit room', 70, 51, null]]);
    const [yard, hall, exit] = a.rows;
    assert.deepEqual([yard.heldEntry, yard.heldExit, yard.spent, yard.pickedUp, yard.fires, yard.weaponTics],
      [A(50), A(49), A(1), A(0), { 1: 1 }, { 1: 30 }]);
    assert.deepEqual([hall.heldEntry, hall.heldExit, hall.spent, hall.pickedUp, hall.fires, hall.weaponTics],
      [A(49), A(49, 6), A(0, 2), A(0, 8), { 2: 2 }, { 1: 10, 2: 30 }]);
    assert.deepEqual([exit.heldEntry, exit.heldExit, exit.pickedUp], [A(49, 6), A(59, 6), A(10)]);
    assert.deepEqual([a.total.heldEntry, a.total.heldExit, a.total.spent, a.total.pickedUp, a.total.fires, a.total.weaponTics],
      [A(50), A(59, 6), A(1, 2), A(10, 8), { 1: 1, 2: 2 }, { 1: 40, 2: 81 }]);
  });

  test('ammo <run> text: a row per visit with entry->exit -spent +picked per ammo type and main weapons, then totals', (t) => {
    const sb = setup(t);
    withRegions(sb);
    put239(sb, ammoTrace());
    const r = cli(sb, ['strg/strg04', 'run', 'ammo', '239', '--cat', 'm']);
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
    const nr = cli(sb, ['strg/strg04', 'run', 'ammo', '239', '--cat', 'm']);
    assert.equal(nr.code, 1);
    assert.match(nr.stderr, /no regions for this map/);
    withRegions(sb);
    const old = cli(sb, ['strg/strg04', 'run', 'ammo', '189', '--cat', 'm']);
    assert.equal(old.code, 1);
    assert.match(old.stderr, /no ammo columns.*--retrace/);
  });
});

describe('scripts/query.mjs compare --by regions with ammo (BL16 step 2)', () => {
  test('ammo spent per stretch for both runs (null for a trace without ammo columns); text columns a ammo, b ammo', (t) => {
    const sb = setup(t);
    withRegions(sb);
    put239(sb, ammoTrace());
    const c = json(cli(sb, ['strg/strg04', 'run', 'compare', '239', 'pb', '--by', 'regions', '--cat', 'm', '--json']));
    assert.deepEqual(c.rows.map(s => [s.from, s.to, s.a.ammoSpent, s.b.ammoSpent]), [
      ['start', 'yard', A(0), null], ['yard', 'hall', A(1), null], ['hall', 'exit', A(0, 2), null],
    ]);
    const txt = cli(sb, ['strg/strg04', 'run', 'compare', '239', 'pb', '--by', 'regions', '--cat', 'm']);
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
  const ROW189 = { run: 'strg04m-00189', fight: 1, region: 'exit', regionName: 'exit room', startTic: 80, endTic: 85,
    regions: ['exit'], regionNames: ['exit room'], kills: 6, strays: 6 };
  const ROW239 = { run: 'strg04m-00239', fight: 1, region: 'yard', regionName: 'yard', startTic: 10, endTic: 15,
    regions: ['yard'], regionNames: ['yard'], kills: 6, strays: 0 };
  const herdingSb = t => { const sb = setup(t); withRegions(sb); withHerding(sb); return sb; };
  const herdCli = (sb, args) => json(cli(sb, ['strg/strg04', ...args, '--cat', 'm', '--json']));

  test('run herding --json rows are fight rows', (t) => {
    const sb = herdingSb(t);
    const h = herdCli(sb, ['run', 'herding', '189']);
    assertShape(h, { extras: ['run', 'time', 'params', 'summary', 'strayKills'], gone: ['fights'] }, 'run herding');
    assert.equal(h.run, 'strg04m-00189');
    assert.equal(h.time, '0:02.86');
    assert.equal(h.params.minFightKills, 6);
    assert.deepEqual(h.rows, [ROW189]);
    assert.deepEqual(h.strayKills.map(s => [s.fight, s.id, s.name, s.fromRegionName, s.toRegionName, s.moved, s.blow.kind]),
      IMPS.map(t => [1, t.id, 'imp', 'yard', 'exit room', 418, 'projectile']));
    assert.deepEqual(h.summary, { kills: 6, bigFights: 1, inBigFights: 6, strays: 6, byBlow: { projectile: 6, infight: 0, other: 0 } });
  });

  test('run herding with a fight without strays', (t) => {
    const none = herdCli(herdingSb(t), ['run', 'herding', '239']);
    assert.deepEqual(none.rows, [ROW239]);
    assert.deepEqual(none.strayKills, []);
    assert.equal(none.summary.strays, 0);
  });

  test('stats herding --json rows are the same fight rows, one per run and fight', (t) => {
    const x = herdCli(herdingSb(t), ['stats', 'herding']);
    assertShape(x, { extras: ['runs', 'regions'], gone: ['byRegion'] }, 'stats herding');
    assert.deepEqual(x.rows, [ROW189, ROW239]);
    assert.deepEqual(x.runs, [
      { run: 'strg04m-00189', time: '0:02.86', timeTics: 100, end: 'exit', strays: 6, fights: 1, byRegion: { exit: 6 } },
      { run: 'strg04m-00300', time: '0:03.14', timeTics: 110, end: 'exit', strays: 0, fights: 0, byRegion: { exit: 0 } },
      { run: 'strg04m-00239', time: '0:03.43', timeTics: 120, end: 'exit', strays: 0, fights: 1, byRegion: { exit: 0 } },
    ]);
    assert.deepEqual(x.regions, [{ region: 'exit', regionName: 'exit room' }]);
    for (const r of x.rows) { assert.equal('byRegion' in r, false); assert.equal('name' in r, false); }
  });

  test('the two commands give identical fight rows for a run', (t) => {
    const sb = herdingSb(t);
    const one = herdCli(sb, ['run', 'herding', '189']).rows;
    const all = herdCli(sb, ['stats', 'herding']).rows.filter(r => r.run === 'strg04m-00189');
    assert.equal(one.length, 1);
    assert.deepEqual(one, all);
  });

  test('stats herding rows sum to the text', (t) => {
    const sb = herdingSb(t);
    const x = herdCli(sb, ['stats', 'herding']);
    assert.ok(x.runs.length > 0);
    for (const r of x.runs) {
      assert.equal(r.strays, x.rows.filter(f => f.run === r.run).reduce((n, f) => n + f.strays, 0), r.run);
    }
    const txt = cli(sb, ['strg/strg04', 'stats', 'herding', '--cat', 'm']);
    assert.equal(txt.code, 0, txt.stderr);
    assert.match(txt.stdout, /^strg04m-00189  0:02\.86  6  +6/m);
  });

  test('stats herding --things adds fight number and fightRegion', (t) => {
    const sb = herdingSb(t);
    const th = herdCli(sb, ['stats', 'herding', '--things', '1,2']);
    assertShape(th, { extras: ['runs', 'regions', 'things'], gone: ['byRegion'] }, 'stats herding --things');
    const pick = run => th.things.filter(k => k.run === run);
    assert.deepEqual(pick('strg04m-00189').map(k => [k.id, k.tic, k.toRegionName, k.stray, k.fight, k.fightRegion, k.fightRegionName]),
      [[1, 80, 'exit room', true, 1, 'exit', 'exit room'], [2, 81, 'exit room', true, 1, 'exit', 'exit room']]);
    assert.deepEqual(pick('strg04m-00239').map(k => [k.id, k.toRegionName, k.stray, k.fight, k.fightRegion, k.fightRegionName]),
      [[1, 'yard', false, 1, 'yard', 'yard'], [2, 'yard', false, 1, 'yard', 'yard']]);
    for (const k of th.things.filter(k => k.fight !== null)) {
      const f = th.rows.find(r => r.run === k.run && r.fight === k.fight);
      assert.ok(f, JSON.stringify(k));
      assert.equal(f.region, k.fightRegion);
    }
  });

  // BL24 AC22
  const HEAD = 'run,fight,region,regionName,startTic,endTic,regions,regionNames,kills,strays';
  const csvOf = (sb, args) => { const r = cli(sb, ['strg/strg04', ...args, '--cat', 'm', '--csv']); assert.equal(r.code, 0, r.stderr); return r.stdout; };
  const hallEdit = sb => {
    const f = join(sb.paths.runs, 'strg', 'strg04', 'runs', '0002.86_strg04m-00189', 'trace.csv');
    const lines = readFileSync(f, 'utf8').split('\n').map(l => (/,kill,/.test(l) && /;id=[56]$/.test(l) ? l.replace(/tx=450/, 'tx=300') : l));
    writeFileSync(f, lines.join('\n'));
  };
  const renamed = sb => {
    const p = join(sb.paths.runs, 'strg', 'strg04', 'map', 'region-map.json');
    const rm = JSON.parse(readFileSync(p, 'utf8'));
    const nm = { yard: 'front yard', exit: 'exit room', hall: 'main hall' };
    rm.regions = rm.regions.map(r => ({ ...r, name: nm[r.id] ?? r.name }));
    writeFileSync(p, JSON.stringify(rm));
  };

  test('stats herding --csv is the fight rows', (t) => {
    const out = csvOf(herdingSb(t), ['stats', 'herding']);
    assert.equal(out, [HEAD, 'strg04m-00189,1,exit,exit room,80,85,exit,exit room,6,6', 'strg04m-00239,1,yard,yard,10,15,yard,yard,6,0'].join('\n') + '\n');
  });

  test('run herding --csv is the fight row, regions joined with a semicolon', (t) => {
    const sb = herdingSb(t);
    hallEdit(sb);
    const strays = herdCli(sb, ['run', 'herding', '189']).rows[0].strays;
    const lines = csvOf(sb, ['run', 'herding', '189']).split('\n');
    assert.equal(lines.length, 3);
    assert.equal(lines[2], '');
    assert.equal(lines[0], HEAD);
    assert.equal(lines[1], `strg04m-00189,1,exit,exit room,80,85,exit;hall,exit room;hall,6,${strays}`);
  });

  test('herding --csv rows equal the --json rows', (t) => {
    const sb = herdingSb(t);
    hallEdit(sb);
    for (const args of [['run', 'herding', '189'], ['stats', 'herding']]) {
      const want = herdCli(sb, args).rows.map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Array.isArray(v) ? v.join(';') : v === null ? '' : String(v)])));
      assert.ok(want.length > 0);
      assert.deepEqual(parseCsv(csvOf(sb, args)), want, args.join(' '));
    }
  });

  test('run herding strayKills carry region ids and names', (t) => {
    const sb = herdingSb(t);
    renamed(sb);
    const h = herdCli(sb, ['run', 'herding', '189']);
    assert.equal(h.strayKills.length, 6);
    for (const s of h.strayKills) {
      assert.deepEqual([s.fromRegion, s.fromRegionName, s.toRegion, s.toRegionName], ['yard', 'front yard', 'exit', 'exit room']);
      assert.equal('from' in s, false);
      assert.equal('to' in s, false);
      assert.equal(s.spawn.region, 'yard');
      assert.equal(s.death.region, 'exit');
    }
  });

  test('stats herding --things rows carry region ids and names', (t) => {
    const sb = herdingSb(t);
    renamed(sb);
    const th = herdCli(sb, ['stats', 'herding', '--things', '1,2']);
    const pick = run => th.things.filter(k => k.run === run).map(k => [k.id, k.fromRegion, k.fromRegionName, k.toRegion, k.toRegionName]);
    assert.deepEqual(pick('strg04m-00189'), [[1, 'yard', 'front yard', 'exit', 'exit room'], [2, 'yard', 'front yard', 'exit', 'exit room']]);
    assert.deepEqual(pick('strg04m-00239'), [[1, 'yard', 'front yard', 'yard', 'front yard'], [2, 'yard', 'front yard', 'yard', 'front yard']]);
    for (const k of th.things) { assert.equal('from' in k, false); assert.equal('to' in k, false); }
  });

  test('stats herding runs carry end and byRegion keyed by region id, zero-filled', (t) => {
    const x = herdCli(herdingSb(t), ['stats', 'herding']);
    assert.deepEqual(x.runs, [
      { run: 'strg04m-00189', time: '0:02.86', timeTics: 100, end: 'exit', strays: 6, fights: 1, byRegion: { exit: 6 } },
      { run: 'strg04m-00300', time: '0:03.14', timeTics: 110, end: 'exit', strays: 0, fights: 0, byRegion: { exit: 0 } },
      { run: 'strg04m-00239', time: '0:03.43', timeTics: 120, end: 'exit', strays: 0, fights: 1, byRegion: { exit: 0 } },
    ]);
    for (const r of x.runs) assert.deepEqual(Object.keys(r.byRegion), x.regions.map(g => g.region));
  });

  test('a thing never killed has fight null', (t) => {
    const th = herdCli(herdingSb(t), ['stats', 'herding', '--things', '999']);
    assert.equal(th.things.length, 3);
    for (const k of th.things) {
      assert.deepEqual({ id: k.id, tic: k.tic, stray: k.stray, fight: k.fight, fightRegion: k.fightRegion, fightRegionName: k.fightRegionName },
        { id: 999, tic: null, stray: false, fight: null, fightRegion: null, fightRegionName: null });
      assert.equal(typeof k.run, 'string');
      assert.equal(typeof k.time, 'string');
    }
  });

  test('herding text is unchanged', (t) => {
    const sb = herdingSb(t);
    const run = cli(sb, ['strg/strg04', 'run', 'herding', '189', '--cat', 'm']);
    assert.equal(run.stdout, "strg04m-00189 0:02.86: 1 big fights (6+ kills, gaps <= 3.00 s) with 6 of 6 kills (lost souls ignored); 6 strays herded (6 by splash, 0 by infighting, 0 other)\nfight  region     start    end      kills  strays  also\n1      exit room  0:02.29  0:02.43  6      6\n\nstrays: killed away from their spawn region (moved 256+), not aimed at (killing blow not a shot, direct fire under 50% of its damage)\nfight  at       monster  id  from  moved  to         blow            direct%  splash%  infight%\n1      0:02.29  imp      1   yard  418    exit room  splash: rocket  0        100      0\n1      0:02.31  imp      2   yard  418    exit room  splash: rocket  0        100      0\n1      0:02.34  imp      3   yard  418    exit room  splash: rocket  0        100      0\n1      0:02.37  imp      4   yard  418    exit room  splash: rocket  0        100      0\n1      0:02.40  imp      5   yard  418    exit room  splash: rocket  0        100      0\n1      0:02.43  imp      6   yard  418    exit room  splash: rocket  0        100      0\n");
    const all = cli(sb, ['strg/strg04', 'stats', 'herding', '--things', '1', '--cat', 'm']);
    assert.equal(all.stdout, "herded strays per run and fight region (fastest run first; columns: the region a big fight mostly happened in)\nrun            time     strays  exit room\nstrg04m-00189  0:02.86  6       6\nstrg04m-00300  0:03.14  0       0\nstrg04m-00239  0:03.43  0       0\n\nthe things' last death in each run (fight: the big fight it died in)\nrun            time     thing    died     from  to         moved  blow            fight      stray\nstrg04m-00189  0:02.86  thing 1  0:02.29  yard  exit room  418    splash: rocket  exit room  yes\nstrg04m-00300  0:03.14  thing 1  alive    -     -                                 -\nstrg04m-00239  0:03.43  thing 1  0:00.29  yard  yard       8      shot            yard\n");
  });

  test('a fight whose death regions differ keeps them in regions/regionNames, and the text\'s also column', (t) => {
    const sb = herdingSb(t);
    // 189's last two kills (ids 5, 6) die at tx 300 (sector 2, the hall) instead of tx 450 (the exit room)
    const f = join(sb.paths.runs, 'strg', 'strg04', 'runs', '0002.86_strg04m-00189', 'trace.csv');
    const lines = readFileSync(f, 'utf8').split('\n').map(l => (/,kill,/.test(l) && /;id=[56]$/.test(l) ? l.replace(/tx=450/, 'tx=300') : l));
    writeFileSync(f, lines.join('\n'));
    const rows = herdCli(sb, ['run', 'herding', '189']).rows;
    assert.equal(rows.length, 1);
    assert.deepEqual([rows[0].region, rows[0].regionName, rows[0].regions, rows[0].regionNames], ['exit', 'exit room', ['exit', 'hall'], ['exit room', 'hall']]);
    const txt = cli(sb, ['strg/strg04', 'run', 'herding', '189', '--cat', 'm']).stdout.split('\n');
    const head = txt.find(l => l.startsWith('fight  region'));
    const first = txt[txt.indexOf(head) + 1];
    assert.equal(first.slice(head.indexOf('also')).trim(), 'hall');
  });

  test('herding <run> text: fights, strays with where they came from and how they died, a summary line', (t) => {
    const sb = setup(t);
    withRegions(sb);
    withHerding(sb);
    const r = cli(sb, ['strg/strg04', 'run', 'herding', '189', '--cat', 'm']);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /exit room/);
    assert.match(r.stdout, /imp\s+1\s+yard/);
    assert.match(r.stdout, /rocket/);
    assert.match(r.stdout, /6 strays/);
  });

  test('herding --all text: the run table and the things table', (t) => {
    const sb = herdingSb(t);
    const txt = cli(sb, ['strg/strg04', 'stats', 'herding', '--things', '1', '--cat', 'm']);
    assert.equal(txt.code, 0, txt.stderr);
    assert.match(txt.stdout, /strg04m-00189\s+0:02\.86\s+6\s+6/);
    assert.match(txt.stdout, /thing 1/);
  });

  test('herding needs regions, and a run or --all', (t) => {
    const sb = setup(t);
    const r = cli(sb, ['strg/strg04', 'run', 'herding', '189', '--cat', 'm']);
    assert.equal(r.code, 1);
    assert.match(r.stderr, /no regions for this map/);
    withRegions(sb);
    const u = cli(sb, ['strg/strg04', 'run', 'herding', '--cat', 'm']);
    assert.equal(u.code, 1);
    assert.match(u.stderr, /stats herding/);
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
    const w = json(cli(sb, ['strg/strg04', 'run', 'weapons', '239', '--cat', 'm', '--json']));
    assert.deepEqual(w.runs, ['strg04m-00239']);
    assert.deepEqual(w.rows.map(x => [x.weapon, x.name, x.attacks, x.ammoType, x.ammoPerAttack]),
      [[1, 'pistol', 1, 'clip', 1], [2, 'boomstick', 2, 'shell', 1]]);
    assert.equal(w.ammo.misl.name, '40mm');
    assert.equal(w.ammo.misl.worth, 10);
    assert.equal(w.ammo.shell.worth, 4);
  });

  test('weapons without a run: every run of the view; monsters killed, with health and the weapons that suit them', (t) => {
    const sb = setup(t);
    put239(sb, ammoTrace());
    const w = json(cli(sb, ['strg/strg04', 'stats', 'weapons', '--cat', 'm', '--json']));
    assert.equal(w.runs.length, 3);
    const imp = w.monsters.find(m => m.sprite === 'TROO');
    assert.deepEqual([imp.name, imp.kills, imp.health, imp.measuredHealth], ['imp', 3, 60, null]);
    assert.ok(imp.use.length > 0 && imp.use.every(u => u.name && u.why));
    const txt = cli(sb, ['strg/strg04', 'stats', 'weapons', '--cat', 'm']);
    assert.equal(txt.code, 0, txt.stderr);
    assert.match(txt.stdout, /^weapon\s+ammo\s+attacks\s+ammo\/att\s+tics\/att\s+dmg\/att\s+dps\s+dmg\/ammo\s+dmg\/worth/m);
    assert.match(txt.stdout, /^imp\s+60\s+3\s+shotgun: /m);
  });
});

// BL19 AC13 + AC14 + AC15: other players' runs (fixture: test/helpers/others-fixture.mjs). The user's files are the same bytes
// with and without the player's rows; paths inside output are read against each sandbox's own root.
const unrooted = (sb, s) => s.split(sb.root).join('<root>').split(sb.root.replace(/\\/g, '\\\\')).join('<root>');
const STATS = [['map', 'runs'], ['routes', 'list', '--cat', 'm'], ['stats', 'sections', '--cat', 'm'], ['stats', 'bursts', '--cat', 'm'], ['stats', 'weapons'], ['stats', 'herding'], ['stats', 'groups', '--cat', 'm']];
const twoMaps = (t, opts = {}) => {
  const withSb = withSandbox(t, {}); mapWithOthers(withSb, opts);
  const withoutSb = withSandbox(t, {}); mapWithOthers(withoutSb, { ...opts, others: false });
  return { withSb, withoutSb };
};
// brief JSON in the sandbox's own paths, without map.unprocessed (AC17 owns that warning; it names a player's folder)
const mapBriefJson = (sb, args) => {
  const r = cli(sb, ['strg/strg04', 'map', 'brief', ...args]);
  assert.equal(r.code, 0, `map brief ${args.join(' ')}: ${r.stderr}`);
  const d = JSON.parse(unrooted(sb, r.stdout));
  delete d.map.unprocessed;
  delete d.map.unprocessedOthers;
  return d;
};
// stats brief JSON: { rows, cat }
const statsBriefJson = (sb, args) => {
  const r = cli(sb, ['strg/strg04', 'stats', 'brief', ...args]);
  assert.equal(r.code, 0, `stats brief ${args.join(' ')}: ${r.stderr}`);
  return JSON.parse(unrooted(sb, r.stdout));
};
const withoutUnprocessedLine = s => s.split(/\r?\n/).filter(l => !/not processed/.test(l)).join('\n');
// the per-run commands that print the run name today (BL19 AC15); milestones, route, sectors, pickups, groups and outline print none
const ANY_RUN = ['ammo', 'herding', 'weapons', 'fights'];

describe('query CLI: other players\' runs (BL19 AC13)', () => {
  test('the statistics commands print the same with and without another player\'s runs (--json)', (t) => {
    const { withSb, withoutSb } = twoMaps(t);
    for (const args of STATS) {
      const a = cli(withSb, ['strg/strg04', ...args, '--json']);
      const b = cli(withoutSb, ['strg/strg04', ...args, '--json']);
      assert.equal(a.code, 0, `${args.join(' ')} with others: ${a.stderr}`);
      assert.equal(b.code, 0, `${args.join(' ')} without others: ${b.stderr}`);
      assert.equal(unrooted(withSb, a.stdout), unrooted(withoutSb, b.stdout), args.join(' '));
    }
  });

  test('routes --json: a route only a player followed adds no count and no PB to the user\'s routes', (t) => {
    const { withSb, withoutSb } = twoMaps(t, { record2: true });
    const a = cli(withSb, ['strg/strg04', 'routes', 'list', '--cat', 'm', '--json']);
    const b = cli(withoutSb, ['strg/strg04', 'routes', 'list', '--cat', 'm', '--json']);
    assert.equal(a.code, 0, a.stderr);
    assert.equal(b.code, 0, b.stderr);
    assert.equal(unrooted(withSb, a.stdout), unrooted(withoutSb, b.stdout));
  });

  test('map brief and stats brief (text and --json) ignore another player\'s runs', (t) => {
    const { withSb, withoutSb } = twoMaps(t);
    assert.deepEqual(mapBriefJson(withSb, ['--json']), mapBriefJson(withoutSb, ['--json']), 'map brief');
    for (const args of [['--json'], ['--cat', 'm', '--json']]) {
      assert.deepEqual(statsBriefJson(withSb, args), statsBriefJson(withoutSb, args), `stats brief ${args.join(' ')}`);
    }
    for (const cmd of ['map', 'stats']) {
      const a = cli(withSb, ['strg/strg04', cmd, 'brief']);
      const b = cli(withoutSb, ['strg/strg04', cmd, 'brief']);
      assert.equal(a.code, 0, a.stderr);
      assert.equal(withoutUnprocessedLine(unrooted(withSb, a.stdout)), withoutUnprocessedLine(unrooted(withoutSb, b.stdout)), `${cmd} brief`);
    }
    assert.deepEqual(mapBriefJson(withSb, ['--json']).map.complevels, ['21']);
    assert.equal(statsBriefJson(withSb, ['--json']).rows.find(c => c.code === 'm').finished, 1);
  });

  test('regression: brief\'s route best time is the user\'s run\'s time when a player\'s run has the same file name', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const c = json(cli(sb, ['strg/strg04', 'stats', 'brief', '--cat', 'm', '--json'])).cat;
    assert.equal(c.routes[0].best, '0:02.86');
  });

  test('stats brief --owner someplayer --cat m --json gives that player\'s own aggregates from their rows only', (t) => {
    const { withSb, withoutSb } = twoMaps(t);
    const own = statsBriefJson(withSb, ['--owner', 'someplayer', '--cat', 'm', '--json']);
    const m = own.rows.find(c => c.code === 'm');
    assert.deepEqual([m.finished, m.attempts], [2, 1]);
    assert.deepEqual([m.pb.file, m.pb.time], ['someplayer/st04m602.lmp', '0:02.00']);
    assert.deepEqual(mapBriefJson(withSb, ['--owner', 'someplayer', '--json']).map.complevels, ['9']);
    assert.deepEqual(statsBriefJson(withSb, ['--cat', 'm', '--json']), statsBriefJson(withoutSb, ['--cat', 'm', '--json']));
  });

  test('runs --owner someplayer --json lists that player\'s finished runs and attempts, and no user run', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const rs = json(cli(sb, ['strg/strg04', 'map', 'runs', '--owner', 'someplayer', '--cat', 'm', '--json']));
    assert.deepEqual(rs.rows.map(r => [r.name.replace(/^.*\//, ''), r.time, r.end]),
      [['st04m602', '0:02.00', 'exit'], ['st04m603', '0:02.50', 'exit'], ['st04m604', '0:04.71', 'death']]);
    assert.doesNotMatch(JSON.stringify(rs), /0:02\.86|st04m601/);
  });
});

describe('query CLI: a map with no user runs (BL19 AC13)', () => {
  test('user-level statistics print with no user runs on the map (zero-user map, no --owner): empty results, exit 0', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb, { user: false });
    for (const args of [['map', 'runs'], ['map', 'deaths', '--cat', 'm'], ['stats', 'attempts', '--cat', 'm'], ['stats', 'weapons'], ['stats', 'herding'], ['stats', 'groups', '--cat', 'm'], ['stats', 'fights'], ['map', 'brief'], ['stats', 'brief']]) {
      const r = cli(sb, ['strg/strg04', ...args, '--json']);
      assert.equal(r.code, 0, `${args.join(' ')}: ${r.stderr}`);
    }
    assert.deepEqual(json(cli(sb, ['strg/strg04', 'map', 'runs', '--json'])), { rows: [] });
    assert.deepEqual(json(cli(sb, ['strg/strg04', 'map', 'deaths', '--cat', 'm', '--json'])), { rows: [] });
    const at = json(cli(sb, ['strg/strg04', 'stats', 'attempts', '--cat', 'm', '--json']));
    assert.deepEqual(at.attempts, []);
    const m = json(cli(sb, ['strg/strg04', 'stats', 'brief', '--json'])).rows.find(c => c.code === 'm');
    assert.deepEqual([m.finished, m.pb], [0, null]);
  });

  test('sections, routes, bursts, regions and fights with no user PB print no player\'s numbers: exit 0 and a note, no reference', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb, { user: false });
    const OLD_KEY = { sections: 'sections', bursts: 'bursts', regions: 'regions', fights: 'spans' };
    for (const args of [['stats', 'sections'], ['routes', 'list'], ['stats', 'bursts'], ['stats', 'regions'], ['stats', 'fights']]) {
      const r = cli(sb, ['strg/strg04', ...args, '--cat', 'm', '--json']);
      assert.equal(r.code, 0, `${args.join(' ')}: ${r.stderr}`);
      const out = JSON.parse(r.stdout);
      if (args[0] === 'stats') {
        assert.ok(Array.isArray(out.rows), `${args.join(' ')}: rows (keys: ${Object.keys(out).join(',')})`);
        assert.deepEqual(out.rows, [], args.join(' '));
        assert.match(String(out.note), /PB/, `${args.join(' ')}: the note`);
        assert.equal(out[OLD_KEY[args[1]]], undefined, `${args.join(' ')}: old key`);
      }
      assert.doesNotMatch(r.stdout, /someplayer/, args.join(' '));
      assert.match(String(out.note), /PB/, `${args.join(' ')}: the note`);
      assert.match(String(out.note), /categor/, `${args.join(' ')}: the note`);
    }
  });

  test('routes regions --json with no PB is { note, rows: [], blocks: [] }', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb, { user: false });
    const r = cli(sb, ['strg/strg04', 'routes', 'regions', '--cat', 'm', '--json']);
    assert.equal(r.code, 0, r.stderr);
    const d = JSON.parse(r.stdout);
    assert.deepEqual(Object.keys(d).sort(), ['blocks', 'note', 'rows']);
    assert.deepEqual(d.rows, []);
    assert.deepEqual(d.blocks, []);
    assert.match(String(d.note), /PB/);
  });

  test('stats brief --owner someplayer works on a map with no user runs', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb, { user: false });
    const m = statsBriefJson(sb, ['--owner', 'someplayer', '--cat', 'm', '--json']).rows.find(c => c.code === 'm');
    assert.deepEqual([m.finished, m.pb.time], [2, '0:02.00']);
  });
});

describe('query CLI: a player\'s run names (BL19 AC14)', () => {
  test('someplayer/603 matches the one run whose name contains it', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const r = cli(sb, ['strg/strg04', 'run', 'milestones', 'someplayer/603', '--cat', 'm', '--json']);
    assert.equal(r.code, 0, r.stderr);
    assert.ok(JSON.parse(r.stdout).rows.length > 0);
  });

  test('someplayer/st04m60 is ambiguous and names both candidates as someplayer/...', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const r = cli(sb, ['strg/strg04', 'run', 'milestones', 'someplayer/st04m60', '--cat', 'm']);
    assert.equal(r.code, 1);
    assert.match(r.stderr, /ambiguous run someplayer\/st04m60: .*someplayer\/st04m603.*someplayer\/st04m604/);
    // the user's own st04m602 is not a candidate (only the player's someplayer/st04m602 is, qualified)
    assert.doesNotMatch(r.stderr, /(^|[^/\w])st04m602/);
  });

  test('someplayer/st04m603 resolves to their finished run', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const ms = json(cli(sb, ['strg/strg04', 'run', 'milestones', 'someplayer/st04m603', '--cat', 'm', '--json']));
    assert.deepEqual(ms.rows.map(m => [m.id, m.tic]), [['tag:3', 40], ['line:12', 88], ['exit', 88]]);
  });

  test('someplayer/st04m604 resolves to their attempt, which ends at its death', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const ms = json(cli(sb, ['strg/strg04', 'run', 'milestones', 'someplayer/st04m604', '--cat', 'm', '--json']));
    assert.deepEqual(ms.rows.map(m => [m.id, m.tic]), [['tag:3', 20], ['tag:4', 95]]);
  });

  test('a bare run name resolves to the user\'s run only, never to a player\'s run of the same name', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const ms = json(cli(sb, ['strg/strg04', 'run', 'milestones', 'st04m602', '--cat', 'm', '--json']));
    assert.deepEqual(ms.rows.map(m => [m.id, m.tic]), [['tag:3', 20], ['tag:4', 95], ['line:12', 100], ['exit', 100]]);
  });

  test('someplayer/st04m602 resolves to the player\'s own run, not the user\'s (same file name)', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const ms = json(cli(sb, ['strg/strg04', 'run', 'milestones', 'someplayer/st04m602', '--cat', 'm', '--json']));
    assert.deepEqual(ms.rows.map(m => [m.id, m.tic]), [['tag:3', 20], ['tag:4', 95], ['line:12', 160], ['exit', 160]]);
  });

  test('SomePlayer/st04m603 resolves: the owner name is matched case-insensitively', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const ms = json(cli(sb, ['strg/strg04', 'run', 'milestones', 'SomePlayer/st04m603', '--cat', 'm', '--json']));
    assert.deepEqual(ms.rows.map(m => [m.id, m.tic]), [['tag:3', 40], ['line:12', 88], ['exit', 88]]);
  });

  test('nobody/st04m602 is an error that names the player', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const r = cli(sb, ['strg/strg04', 'run', 'milestones', 'nobody/st04m602', '--cat', 'm']);
    assert.equal(r.code, 1);
    assert.match(r.stderr, /no player nobody on this map/);
  });

  test('someplayer/zz is an error naming the player and the run: no run matching someplayer/zz', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const r = cli(sb, ['strg/strg04', 'run', 'milestones', 'someplayer/zz', '--cat', 'm']);
    assert.equal(r.code, 1);
    assert.match(r.stderr, /no run matching someplayer\/zz/);
  });

  test('pb names the user\'s run even when a player\'s demo has the same file name (the player\'s run is never pb: true)', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const pb = json(cli(sb, ['strg/strg04', 'run', 'milestones', 'pb', '--cat', 'm', '--json']));
    assert.deepEqual(pb.rows.map(m => [m.id, m.tic]), [['tag:3', 20], ['tag:4', 95], ['line:12', 100], ['exit', 100]]);
    const rg = cli(sb, ['strg/strg04', 'stats', 'regions', '--cat', 'm', '--json']);
    assert.equal(rg.code, 0, rg.stderr);
    assert.doesNotMatch(rg.stdout, /someplayer/);
  });

  test('someplayer/pb is that player\'s fastest finished run', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const ms = json(cli(sb, ['strg/strg04', 'run', 'milestones', 'someplayer/pb', '--cat', 'm', '--json']));
    assert.deepEqual(ms.rows.map(m => [m.id, m.tic]), [['tag:3', 20], ['tag:4', 95], ['line:12', 160], ['exit', 160]]);
  });

  test('pb with no user PB fails as today: a player\'s fastest run is never the user\'s PB', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    rmSync(join(sb.paths.runs, 'strg', 'strg04', 'strg04m', 'analysis', 'pb.json'));
    const r = cli(sb, ['strg/strg04', 'run', 'milestones', 'pb', '--cat', 'm', '--json']);
    assert.equal(r.code, 1);
    assert.match(r.stderr, /no PB for this category/);
    assert.doesNotMatch(r.stdout, /someplayer/);
  });

  test('a player\'s run resolves on a map with no user runs', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb, { user: false });
    const ms = json(cli(sb, ['strg/strg04', 'run', 'milestones', 'someplayer/st04m603', '--cat', 'm', '--json']));
    assert.deepEqual(ms.rows.map(m => [m.id, m.tic]), [['tag:3', 40], ['line:12', 88], ['exit', 88]]);
  });
});

describe('query CLI: every per-run command takes <player>/<run> (BL19 AC15)', () => {
  test('compare takes the user\'s run and a player\'s run side by side, the player\'s named someplayer/...', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const c = json(cli(sb, ['strg/strg04', 'run', 'compare', 'st04m602', 'someplayer/st04m603', '--cat', 'm', '--json']));
    assert.deepEqual([c.a.name, c.b.name], ['st04m602', 'someplayer/st04m603']);
  });

  test('every per-run command takes <player>/<run> and names it in its output', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb, { ammo: true });
    for (const cmd of ANY_RUN) {
      const args = cmd === 'fights' ? ['--propose', 'someplayer/st04m603'] : ['someplayer/st04m603'];
      const r = cli(sb, ['strg/strg04', ...(cmd === 'ammo' || cmd === 'herding' || cmd === 'weapons' ? ['run', cmd] : cmd === 'fights' ? ['routes', cmd] : [cmd]), ...args, '--cat', 'm', '--json']);
      assert.equal(r.code, 0, `${cmd}: ${r.stderr}`);
      assert.match(r.stdout, /someplayer\/st04m603/, cmd);
    }
  });

  test('regions (no run argument) is unchanged by the player\'s runs', (t) => {
    const { withSb, withoutSb } = twoMaps(t);
    const a = cli(withSb, ['strg/strg04', 'stats', 'regions', '--cat', 'm', '--json']);
    const b = cli(withoutSb, ['strg/strg04', 'stats', 'regions', '--cat', 'm', '--json']);
    assert.equal(a.code, 0, a.stderr);
    assert.equal(b.code, 0, b.stderr);
    assert.equal(unrooted(withSb, a.stdout), unrooted(withoutSb, b.stdout));
  });

  test('a route only a player followed takes that player\'s run as its reference (zero-user map)', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb, { user: false });
    const md = join(sb.paths.runs, 'strg', 'strg04');
    rmSync(join(md, 'fights.json'));
    rmSync(join(md, 'someplayerm', 'analysis', 'fight-data.json'));
    const w = cli(sb, ['strg/strg04', 'routes', 'fights', '--propose', 'someplayer/pb', '--write', '--cat', 'm', '--json']);
    assert.equal(w.code, 0, w.stderr);
    const doc = JSON.parse(readFileSync(join(md, 'fights.json'), 'utf8'));
    assert.equal(doc.routes[0].reference, 'someplayer/st04m602');
    const b = cli(sb, ['strg/strg04', 'stats', 'fights', '--build', '--owner', 'someplayer', '--cat', 'm']);
    assert.equal(b.code, 0, b.stderr);
    assert.ok(existsSync(join(md, 'someplayerm', 'analysis', 'fight-data.json')), 'someplayerm/analysis/fight-data.json');
    assert.ok(!existsSync(join(md, 'strg04m', 'analysis', 'fight-data.json')), 'no user fight-data on a zero-user map');
  });

  test('fights --propose keeps the user\'s run as the reference of a route the user ran, even when a player\'s run follows the same route', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const r = cli(sb, ['strg/strg04', 'routes', 'fights', '--propose', 'someplayer/st04m602', '--write', '--route', 'record-player', '--cat', 'm']);
    assert.equal(r.code, 0, r.stderr);
    const doc = JSON.parse(readFileSync(join(sb.paths.runs, 'strg', 'strg04', 'fights.json'), 'utf8'));
    assert.equal(doc.routes.find(x => x.id === 'record-player').reference, 'st04m602');
  });
});

// BL19 AC19: a player's run is named someplayer/<stem> in every output; the user's runs keep bare names
const strings = v => typeof v === 'string' ? [v] : Array.isArray(v) ? v.flatMap(strings) : v && typeof v === 'object' ? Object.values(v).flatMap(strings) : [];
// the run-name values in a parsed document: a bare or owner-qualified stem
const runNames = v => strings(v).filter(s => /^(?:[a-z0-9-]+\/)?st04m60\d$/.test(s));
const bareNames = v => runNames(v).filter(s => !s.includes('/'));
// five kills in st04m603's first section (bursts reads a non-PB run's kills; the PB's kills give no row): rows added to its trace
const killsInSecondRun = sb => {
  const p = join(sb.paths.runs, 'strg', 'strg04', 'runs', 'someplayer_0002.50_st04m603', 'trace.csv');
  const [head, ...rows] = readFileSync(p, 'utf8').trimEnd().split('\n');
  const kills = [30, 31, 32, 33, 34].map(tic => `${tic},kill,0.00,0.00,0.00,90.00,0.000,1,100,0,1,0,0,0,0,0,0,0,thing=TROO;type=11;tx=0;ty=0`);
  const sorted = [...rows, ...kills].sort((a, b) => Number(a.split(',')[0]) - Number(b.split(',')[0]));
  writeFileSync(p, [head, ...sorted].join('\n') + '\n');
};
const BARE_IN_TEXT = /(?<![/\w])st04m60\d/;

describe('query CLI: a player\'s run names are qualified (BL19 AC19)', () => {
  test('runs --owner someplayer names each of its runs someplayer/<stem> in --json and in the text', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const names = json(cli(sb, ['strg/strg04', 'map', 'runs', '--owner', 'someplayer', '--cat', 'm', '--json'])).rows.map(r => r.name);
    assert.deepEqual(names, ['someplayer/st04m602', 'someplayer/st04m603', 'someplayer/st04m604']);
    const text = cli(sb, ['strg/strg04', 'map', 'runs', '--owner', 'someplayer', '--cat', 'm']);
    assert.equal(text.code, 0, text.stderr);
    for (const n of names) assert.match(text.stdout, new RegExp(n.replace('/', '\\/')), n);
    assert.doesNotMatch(text.stdout, BARE_IN_TEXT);
  });

  test('compare takes a player\'s run as someplayer/<run> and prints its qualified name in the title, the header and a.name/b.name', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const c = json(cli(sb, ['strg/strg04', 'run', 'compare', 'st04m602', 'someplayer/st04m603', '--cat', 'm', '--json']));
    assert.deepEqual([c.a.name, c.b.name], ['st04m602', 'someplayer/st04m603']);
    const text = cli(sb, ['strg/strg04', 'run', 'compare', 'st04m602', 'someplayer/st04m603', '--cat', 'm']);
    assert.equal(text.code, 0, text.stderr);
    assert.match(text.stdout.split('\n')[0], /someplayer\/st04m603/, 'title');
    assert.match(text.stdout.split('\n')[1], /someplayer\/st04m603/, 'header row');
  });

  test('sections --owner someplayer names the best run of each stretch someplayer/<stem>', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const s = json(cli(sb, ['strg/strg04', 'stats', 'sections', '--owner', 'someplayer', '--cat', 'm', '--json'])).rows;
    const best = s.map(x => x.bestRun).filter(x => x != null);
    assert.ok(best.length > 0, 'some stretch has a best run');
    for (const b of best) assert.match(b, /^someplayer\//);
  });

  test('routes --owner someplayer names every run, attempt and reference in the route tree qualified', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const r = json(cli(sb, ['strg/strg04', 'routes', 'list', '--owner', 'someplayer', '--cat', 'm', '--json']));
    assert.ok(runNames(r).length > 0, 'the route tree names some run');
    assert.deepEqual(bareNames(r), [], 'bare run names');
  });

  test('routes regions --owner someplayer names fastest, members and runs qualified', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const r = json(cli(sb, ['strg/strg04', 'routes', 'regions', '--owner', 'someplayer', '--cat', 'm', '--json']));
    assert.ok(runNames(r).length > 0, 'the region routes name some run');
    assert.deepEqual(bareNames(r), [], 'bare run names');
  });

  test('bursts --owner someplayer names the run in each row and in best.run qualified', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb); killsInSecondRun(sb);
    const rows = json(cli(sb, ['strg/strg04', 'stats', 'bursts', '--owner', 'someplayer', '--cat', 'm', '--json']));
    assert.ok(runNames(rows).length > 0, 'bursts has rows with run names');
    assert.deepEqual(bareNames(rows), [], 'bare run names');
    const text = cli(sb, ['strg/strg04', 'stats', 'bursts', '--owner', 'someplayer', '--cat', 'm']);
    assert.equal(text.code, 0, text.stderr);
    assert.match(text.stdout, /someplayer\/st04m603/);
    assert.doesNotMatch(text.stdout, BARE_IN_TEXT);
  });

  test('groups --owner someplayer names each run in a group row qualified', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const rows = json(cli(sb, ['strg/strg04', 'stats', 'groups', '--owner', 'someplayer', '--cat', 'm', '--json']));
    assert.ok(runNames(rows).length > 0, 'groups has rows');
    assert.deepEqual(bareNames(rows), [], 'bare run names');
  });

  test('weapons --owner someplayer names the runs it measured, and the single run in its heading, qualified', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb, { ammo: true });
    const w = json(cli(sb, ['strg/strg04', 'stats', 'weapons', '--owner', 'someplayer', '--cat', 'm', '--json']));
    assert.deepEqual(w.runs, ['someplayer/st04m602', 'someplayer/st04m603', 'someplayer/st04m604']);
    const text = cli(sb, ['strg/strg04', 'run', 'weapons', 'someplayer/st04m603', '--cat', 'm']);
    assert.equal(text.code, 0, text.stderr);
    assert.match(text.stdout.split('\n')[0], /someplayer\/st04m603/);
  });

  test('herding --owner someplayer names the run and the strays\' runs qualified, for herding <run> and herding --all', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb); killsInSecondRun(sb);
    const one = json(cli(sb, ['strg/strg04', 'run', 'herding', 'someplayer/st04m603', '--cat', 'm', '--json']));
    assert.ok(runNames(one).length > 0, 'herding <run> names a run');
    assert.deepEqual(bareNames(one), [], 'herding <run>: bare run names');
    const all = json(cli(sb, ['strg/strg04', 'stats', 'herding', '--owner', 'someplayer', '--cat', 'm', '--json']));
    assert.ok(runNames(all).length > 0, 'herding --all names a run');
    assert.deepEqual(bareNames(all), [], 'herding --all: bare run names');
  });

  test('stats brief --owner someplayer gives the PB as someplayer/<stem> in text and in JSON pbRun and pb.file', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const text = cli(sb, ['strg/strg04', 'stats', 'brief', '--owner', 'someplayer', '--cat', 'm']);
    assert.equal(text.code, 0, text.stderr);
    assert.match(text.stdout, /PB 0:02\.00 \(someplayer\/st04m602\)/);
    const pbs = json(cli(sb, ['strg/strg04', 'stats', 'brief', '--owner', 'someplayer', '--cat', 'm', '--json'])).rows.filter(c => c.pb);
    assert.ok(pbs.length > 0, 'a category has a PB');
    for (const c of pbs) {
      assert.equal(c.pbRun, 'someplayer/st04m602');
      assert.match(c.pb.file, /^someplayer\/st04m602/);
    }
  });

  test('stderr: an ambiguous run under --owner and a missing detail trace name the player\'s runs qualified', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const amb = cli(sb, ['strg/strg04', 'run', 'weapons', 'someplayer/st04m60', '--cat', 'm']);
    assert.equal(amb.code, 1, amb.stdout);
    assert.match(amb.stderr, /someplayer\/st04m602, someplayer\/st04m603/);
    const det = cli(sb, ['strg/strg04', 'map', 'runs', '--owner', 'someplayer', '--cat', 'm', '--detail']);
    assert.equal(det.code, 1, det.stdout);
    assert.match(det.stderr, /no detail trace for someplayer\/st04m602 /);
  });

  test('stderr: a trace without ammo columns names a player\'s run qualified (the trace of ...)', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const r = cli(sb, ['strg/strg04', 'run', 'ammo', 'someplayer/st04m603', '--cat', 'm']);
    assert.equal(r.code, 1, r.stdout);
    assert.match(r.stderr, /the trace of someplayer\/st04m603 has no ammo columns/);
  });

  test('the user\'s outputs keep bare names when another player\'s runs are on the map (no --owner)', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb); killsInSecondRun(sb);
    for (const args of [['map', 'runs', '--json'], ['run', 'compare', 'st04m602', 'st04m601', '--json'], ['stats', 'herding', '--json'], ['map', 'brief', '--json'], ['stats', 'brief', '--json']]) {
      const r = cli(sb, ['strg/strg04', ...args, ...(args[1] === 'brief' && args[0] === 'map' ? [] : ['--cat', 'm'])]);   // BL24: map brief takes no --cat
      assert.equal(r.code, 0, `${args[0]}: ${r.stderr}`);
      const doc = JSON.parse(r.stdout);
      assert.deepEqual(strings(doc).filter(s => s.startsWith('someplayer/')), [], `${args[0]}: qualified names`);
      assert.deepEqual(bareNames(doc).filter(s => !['st04m602', 'st04m601'].includes(s)), [], `${args[0]}: stems outside the user's`);
    }
  });

  test('a player\'s run given as <player>/<run> or a bare name under --owner resolves once, not qualified twice', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb, { ammo: true });
    const w = cli(sb, ['strg/strg04', 'run', 'weapons', 'someplayer/st04m603', '--cat', 'm', '--json']);
    assert.equal(w.code, 0, w.stderr);
    assert.doesNotMatch(w.stdout, /someplayer\/someplayer/);
    const c = json(cli(sb, ['strg/strg04', 'run', 'compare', 'st04m602', 'someplayer/st04m603', '--cat', 'm', '--json']));
    assert.equal(c.b.name, 'someplayer/st04m603');
    assert.doesNotMatch(JSON.stringify(c), /someplayer\/someplayer/);
  });
});

// BL19 AC16: routes --match <run> marks the user's routes the run follows (matchRoutes, AC12). Routes come from the user's
// runs and attempts; a player's run is matched against them. Fixture: the user's only route is `record` (tag:3 > exit+line:12+tag:4);
// the user's attempt st04m601 has no complete unit, so it is on no route.
const matchColumn = stdout => {
  const lines = stdout.split('\n');
  const head = lines.find(l => /^route\s/.test(l) && /\bmatch\b/.test(l));
  assert.ok(head, `routes text has a route header with a match column:\n${stdout}`);
  return { lines, at: head.indexOf('match') };
};
// the match cell of the route row named routeName (the catalogue's route name)
const matchCell = (stdout, routeName) => {
  const { lines, at } = matchColumn(stdout);
  const row = lines.find(l => l.startsWith(`${routeName} `));
  assert.ok(row, `a row for route ${routeName}:\n${stdout}`);
  return row.slice(at).trim().split(/\s+/)[0];
};

describe('query CLI: routes --match <run> (BL19 AC16)', () => {
  test('routes --match someplayer/st04m602 marks the route the player\'s run follows as yes', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const r = cli(sb, ['strg/strg04', 'routes', 'list', '--match', 'someplayer/st04m602', '--cat', 'm']);
    assert.equal(r.code, 0, r.stderr);
    assert.equal(matchCell(r.stdout, 'record'), 'yes', r.stdout);
    assert.equal(matchCell(r.stdout, 'attempts-only'), '-', r.stdout);
  });

  test('routes --match someplayer/st04m602 --json: the matched route has match true and no differs', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const d = json(cli(sb, ['strg/strg04', 'routes', 'list', '--match', 'someplayer/st04m602', '--cat', 'm', '--json']));
    assert.equal(d.rows[0].match, true);
    assert.equal(d.rows[0].differs, null);
  });

  test('routes --match someplayer/st04m603 (a run on no user route) marks every route - and gives the first differing unit', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const d = json(cli(sb, ['strg/strg04', 'routes', 'list', '--match', 'someplayer/st04m603', '--cat', 'm', '--json']));
    assert.ok(d.rows.length > 0, 'a route to compare with');
    for (const x of d.rows) assert.equal(x.match, false);
    // the run's second unit is exit+line:12; the route's is the merged exit+line:12+tag:4 (the user's run had tag:4 with the exit)
    assert.deepEqual(d.rows[0].differs, { at: 0, routeUnit: 'tag:3', runUnit: 'exit+line:12+tag:3' });
    // no matchNone key: the per-route match and the text's "no route matches" carry the answer (approved)
    assert.equal('matchNone' in d, false);
  });

  test('routes --match st04m602 (a bare name) matches the user\'s own run against the same routes', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const d = json(cli(sb, ['strg/strg04', 'routes', 'list', '--match', 'st04m602', '--cat', 'm', '--json']));
    assert.equal(d.rows[0].match, true);
  });

  test('routes --match st04m601 (the user\'s attempt, no complete unit) is on no route: its differs is the route\'s next unit', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const d = json(cli(sb, ['strg/strg04', 'routes', 'list', '--match', 'st04m601', '--cat', 'm', '--json']));
    assert.equal(d.rows[0].match, false);
    assert.deepEqual(d.rows[0].differs, { at: 0, routeUnit: 'tag:3', runUnit: null });
  });

  test('routes --match nobody/st04m602 is the player error: no player nobody on this map', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const r = cli(sb, ['strg/strg04', 'routes', 'list', '--match', 'nobody/st04m602', '--cat', 'm']);
    assert.equal(r.code, 1);
    assert.match(r.stderr, /no player nobody on this map/);
  });

  test('routes list --match with --by is the takes-no-by usage error', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const r = cli(sb, ['strg/strg04', 'routes', 'list', '--match', 'someplayer/st04m602', '--by', 'regions', '--cat', 'm']);
    assert.equal(r.code, 1);
    assert.match(r.stderr, /routes list takes no --by: use routes regions/);
    assert.doesNotMatch(r.stderr, /drop --by regions/);
  });

  test('routes --owner someplayer --match is a usage error: the message names both flags, then the usage', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const r = cli(sb, ['strg/strg04', 'routes', 'list', '--owner', 'someplayer', '--match', 'someplayer/st04m602', '--cat', 'm']);
    assert.equal(r.code, 1);
    assert.match(r.stderr.split('\n')[0], /--owner[^\n]*--match|--match[^\n]*--owner/);
    assert.match(r.stderr, /usage/);
  });

  test('routes --match with no user PB still matches (the PB note is for the normal listing only): no note, a match column', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    rmSync(join(sb.paths.runs, 'strg', 'strg04', 'strg04m', 'analysis', 'pb.json'));
    const r = cli(sb, ['strg/strg04', 'routes', 'list', '--match', 'someplayer/st04m602', '--cat', 'm']);
    assert.equal(r.code, 0, r.stderr);
    assert.doesNotMatch(r.stdout, /no PB of yours in this category/);
    assert.equal(matchCell(r.stdout, 'record'), 'yes', r.stdout);
  });

  test('routes without --match keeps its shape: no match or differs key, and none is the early-reset list', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const d = json(cli(sb, ['strg/strg04', 'routes', 'list', '--cat', 'm', '--json']));
    assert.ok(d.rows.every(x => !('match' in x) && !('differs' in x)), 'no match or differs on a route');
    assert.ok(Array.isArray(d.none), 'none is an array');
  });
});

// BL19 AC15 gap and pinning tests (GREEN on the current code): per-run commands give the player's own numbers, and the
// statistics commands keep their current answers with a player's runs on the map.
describe('query CLI: per-run commands give the player\'s own values (BL19 AC15 gaps)', () => {
  test('route someplayer/st04m603 gives the player\'s region visits, not the user\'s', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const visits = json(cli(sb, ['strg/strg04', 'run', 'route', 'someplayer/st04m603', '--cat', 'm', '--json'])).rows
      .filter(s => 'region' in s).map(s => [s.region, s.enterTic]);
    // the user's st04m602 enters hall at 20; the player's enters it at 40
    assert.deepEqual(visits, [['yard', 0], ['hall', 40]]);
  });

  test('sectors someplayer/st04m603 st04m602 takes the player\'s run as side a and uses its entries', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const rows = json(cli(sb, ['strg/strg04', 'run', 'sectors', 'someplayer/st04m603', 'st04m602', '--cat', 'm', '--json'])).rows;
    const s2 = rows.find(r => r.sector === 2);
    assert.ok(s2, 'sector 2 is in both runs');
    assert.equal(s2.aTic, 40);
    assert.equal(s2.bTic, 20);
  });

  test('pickups someplayer/st04m603 st04m602 lists the medikit the player picked up', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    // the player's trace with a medikit pickup at tic 5 (the option is off in the shared fixture, so the other runs are unchanged)
    writeFileSync(join(sb.paths.runs, 'strg', 'strg04', 'runs', 'someplayer_0002.50_st04m603', 'trace.csv'),
      simpleTrace({ t3: 40, end: 88, finished: true, medi: true }));
    const d = json(cli(sb, ['strg/strg04', 'run', 'pickups', 'someplayer/st04m603', 'st04m602', '--cat', 'm', '--all', '--json']));
    assert.ok(d.rows.some(i => i.who === 'someplayer/st04m603' && i.tic === 5 && i.thing === 'MEDI'), JSON.stringify(d.rows));
    assert.deepEqual(d.rows.filter(i => i.who === 'st04m602'), []);
  });

  test('groups someplayer/st04m603 gives the player\'s front span: entered at 0, left at the exit room', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const data = json(cli(sb, ['strg/strg04', 'run', 'groups', 'someplayer/st04m603', '--cat', 'm', '--json'])).rows;
    assert.equal(data.length, 1);
    assert.equal(data[0].group, 'front');
    assert.equal(data[0].enterTic, 0);
    // the exit room starts at the exit (tic 88); the span ends one tic later in the code's convention (the user's st04m602 leaves at 95 or 96)
    assert.equal(data[0].leaveTic, 89, `leaveTic ${data[0].leaveTic}`);
    assert.equal(data[0].tics, data[0].leaveTic - data[0].enterTic);
  });

  test('stats fights someplayer/st04m603 (no --propose) gives the player\'s span of fight-1 on route record', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const spans = json(cli(sb, ['strg/strg04', 'stats', 'fights', 'someplayer/st04m603', '--cat', 'm', '--json']))
      .rows.map(({ route, id, from, to, startTic, endTic }) => ({ route, id, from, to, startTic, endTic }));
    assert.deepEqual(spans, [{ route: 'record', id: 'fight-1', from: 'start', to: 'tag:3', startTic: 0, endTic: 40 }]);
  });
});

describe('query CLI: pinned current behaviour (BL19 AC15)', () => {
  test('stats brief --cat m --json gives the user\'s PB as { file } and pbRun, and null with no pb.json', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const c = json(cli(sb, ['strg/strg04', 'stats', 'brief', '--cat', 'm', '--json'])).cat;
    assert.deepEqual(c.pb, { file: 'st04m602.lmp' });
    assert.equal(c.pbRun, 'st04m602');
    const none = withSandbox(t, {}); mapWithOthers(none);
    rmSync(join(none.paths.runs, 'strg', 'strg04', 'strg04m', 'analysis', 'pb.json'));
    const d = json(cli(none, ['strg/strg04', 'stats', 'brief', '--cat', 'm', '--json'])).cat;
    assert.equal(d.pb ?? null, null);
    assert.equal(d.pbRun ?? null, null);
  });

  test('compare st04m602 --json: with one run, b is the PB and both names are given', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const c = json(cli(sb, ['strg/strg04', 'run', 'compare', 'st04m602', '--cat', 'm', '--json']));
    assert.deepEqual([c.a.name, c.b.name], ['st04m602', 'st04m602']);
  });

  test('outline st04m602 --cat m --json works on a trace without ammo columns', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const d = json(cli(sb, ['strg/strg04', 'run', 'outline', 'st04m602', '--cat', 'm', '--json']));
    assert.ok(Array.isArray(d.rows) && d.rows.length > 0, 'a non-empty outline');
  });

  test('deaths with no user attempts.csv still answers when a player has demos here', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    rmSync(join(sb.paths.runs, 'strg', 'strg04', 'attempts.csv'));
    const r = cli(sb, ['strg/strg04', 'map', 'deaths', '--cat', 'm', '--json']);
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout), { rows: [] });
  });

  test('sections with a user who has runs but no PB prints the PB note and exits 0', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    rmSync(join(sb.paths.runs, 'strg', 'strg04', 'strg04m', 'analysis', 'pb.json'));
    const d = json(cli(sb, ['strg/strg04', 'stats', 'sections', '--cat', 'm', '--json']));
    assert.match(String(d.note), /no PB of yours in this category/);
    assert.deepEqual(d.rows, []);
  });

  test('--owner on a command that is not a statistics command is a usage error naming the allowed commands', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const m = cli(sb, ['strg/strg04', 'run', 'milestones', 'st04m602', '--owner', 'someplayer', '--cat', 'm']);
    assert.equal(m.code, 1);
    assert.match(m.stderr, /--owner.*named <player>\/<run>/);
    const r = cli(sb, ['strg/strg04', 'map', 'runs', '--owner', 'Bad_Name', '--cat', 'm']);
    assert.equal(r.code, 1);
    assert.match(r.stderr, /--owner: a player name/);
  });
});

// BL22 AC1: query.mjs <map> <group> <command>; groups map, routes, stats, run. The run group holds milestones, compare,
// pickups, sectors, route, ammo and outline; the not yet moved flat commands keep working (a temporary LEGACY_FLAT list).
describe('scripts/query.mjs groups: the run group (BL22 AC1)', () => {
  const RUN_COMMANDS = ['milestones', 'compare', 'pickups', 'sectors', 'route', 'ammo', 'outline'];
  const GROUPS = ['map', 'routes', 'stats', 'run'];
  // the same arguments the flat command took, after the command word
  const SAME = {
    milestones: ['239'], compare: ['239', 'pb'], pickups: ['239'], sectors: ['239', 'pb', '--from', 'tag:3', '--to', 'exit'],
  };

  test('run milestones and run compare print exactly what the migrated tests assert (text and --json)', (t) => {
    const sb = setup(t);
    const ms = json(cli(sb, ['strg/strg04', 'run', 'milestones', '239', '--cat', 'm', '--json']));
    assert.deepEqual(ms.rows.map(m => [m.id, m.tic]), [['tag:3', 30], ['tag:4', 70], ['line:12', 120], ['exit', 120]]);
    const txt = cli(sb, ['strg/strg04', 'run', 'compare', '239', 'pb', '--cat', 'm']);
    assert.equal(txt.code, 0, txt.stderr);
    assert.match(txt.stdout, /strg04m-00239 vs strg04m-00189/);
    const c = json(cli(sb, ['strg/strg04', 'run', 'compare', '239', '--cat', 'm', '--json']));
    assert.deepEqual(c.total, { aTics: 120, bTics: 100, deltaTics: -20 });
  });

  for (const command of Object.keys(SAME)) {
    test(`run ${command}: text and --json run (exit 0) through the group`, (t) => {
      const sb = setup(t);
      const text = cli(sb, ['strg/strg04', 'run', command, ...SAME[command], '--cat', 'm']);
      assert.equal(text.code, 0, text.stderr);
      assert.ok(text.stdout.length > 0);
      JSON.parse(cli(sb, ['strg/strg04', 'run', command, ...SAME[command], '--cat', 'm', '--json']).stdout);
    });
  }

  test('an unknown group is a usage error listing the valid groups', (t) => {
    const sb = setup(t);
    const r = cli(sb, ['strg/strg04', 'nogroup', 'x', '--cat', 'm']);
    assert.equal(r.code, 1);
    assert.match(r.stderr, /nogroup/);
    for (const g of GROUPS) assert.match(r.stderr, new RegExp(`\\b${g}\\b`), g);
  });

  test('an unknown command in the run group is a usage error listing the run commands', (t) => {
    const sb = setup(t);
    const r = cli(sb, ['strg/strg04', 'run', 'nocommand', '--cat', 'm']);
    assert.equal(r.code, 1);
    assert.match(r.stderr, /nocommand/);
    for (const c of RUN_COMMANDS) assert.match(r.stderr, new RegExp(`\\b${c}\\b`), c);
  });

  test('a group with no command is a usage error', (t) => {
    const sb = setup(t);
    const r = cli(sb, ['strg/strg04', 'run', '--cat', 'm']);
    assert.equal(r.code, 1);
    assert.match(r.stderr, /usage/i);
    assert.doesNotMatch(r.stderr, /unknown command: run$/m);
    assert.match(r.stderr, /milestones/);
  });

  for (const command of RUN_COMMANDS) {
    test(`the flat ${command} is a usage error saying it moved to run ${command}`, (t) => {
      const sb = setup(t);
      const r = cli(sb, ['strg/strg04', command, '239', '--cat', 'm']);
      assert.equal(r.code, 1);
      assert.match(r.stderr, /moved/);
      assert.ok(r.stderr.includes(`run ${command}`), r.stderr);
      assert.equal(r.stdout, '');
    });
  }

  test('--owner with the run group is a usage error saying a run is named <player>/<run>', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    for (const command of ['milestones', 'compare']) {
      const r = cli(sb, ['strg/strg04', 'run', command, 'st04m602', '--owner', 'someplayer', '--cat', 'm']);
      assert.equal(r.code, 1, command);
      assert.match(r.stderr, /--owner/);
      assert.match(r.stderr, /<player>\/<run>/);
    }
  });

  test('the usage text lists the four groups and the run commands (no arguments, and with a usage error)', (t) => {
    const sb = setup(t);
    for (const r of [cli(sb, []), cli(sb, ['strg/strg04', 'nogroup'])]) {
      assert.equal(r.code, 1);
      for (const g of GROUPS) assert.match(r.stderr, new RegExp(`\\b${g}\\b`), g);
      for (const c of RUN_COMMANDS) assert.match(r.stderr, new RegExp(`\\b${c}\\b`), c);
    }
  });

  test('map runs lists the finished runs fastest first (the flat runs, moved in AC4)', (t) => {
    const sb = setup(t);
    const rs = json(cli(sb, ['strg/strg04', 'map', 'runs', '--cat', 'm', '--json']));
    assert.deepEqual(rs.rows.map(r => [r.name, r.time, r.pb]), [
      ['strg04m-00189', '0:02.86', true], ['strg04m-00300', '0:03.14', false], ['strg04m-00239', '0:03.43', false],
    ]);
  });
});

// BL22 AC2: the routes group holds one command, list (the listing, --match <run>, --by regions); fights comes in AC3.
// The flat `routes` is now the group name: used flat it is a usage error listing the group's commands.
describe('scripts/query.mjs groups: the routes group, list (BL22 AC2)', () => {
  test('routes list prints the route listing: text and --json (same values the flat routes gave)', (t) => {
    const sb = setup(t);
    assert.equal(cli(sb, ['strg/strg04', 'routes', 'build', '--cat', 'm']).code, 0);
    const text = cli(sb, ['strg/strg04', 'routes', 'list', '--cat', 'm']);
    assert.equal(text.code, 0, text.stderr);
    assert.match(text.stdout, /1 route/);
    assert.match(text.stdout, /strg04m-00189/);
    const d = json(cli(sb, ['strg/strg04', 'routes', 'list', '--cat', 'm', '--json']));
    assert.deepEqual(d.rows.map(x => x.runs), [['strg04m-00189', 'strg04m-00300', 'strg04m-00239']]);
    assert.deepEqual(d.branches, []);
  });

  test('routes regions prints the region routes with best time and sum of best', (t) => {
    const sb = setup(t);
    withRegions(sb);
    const text = cli(sb, ['strg/strg04', 'routes', 'regions', '--cat', 'm']);
    assert.equal(text.code, 0, text.stderr);
    const g = json(cli(sb, ['strg/strg04', 'routes', 'regions', '--cat', 'm', '--json']));
    assert.deepEqual(g.rows.map(x => [x.regions, x.runs, x.bestTics, x.sumOfBestTics]),
      [[['yard', 'hall', 'exit'], ['strg04m-00189', 'strg04m-00300', 'strg04m-00239'], 100, 100]]);
    assert.deepEqual(g.blocks, []);
  });

  // BL24 AC6: routes regions is the old routes list --by regions, same text and JSON
  test('routes regions prints the region routes in text: header, row, best and sum of best', (t) => {
    const sb = setup(t);
    withRegions(sb);
    const r = cli(sb, ['strg/strg04', 'routes', 'regions', '--cat', 'm']);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /1 region routes over 3 runs \(named regions only; --all for every region\); full routes in --json/);
    assert.match(r.stdout, /route 1/);
    assert.match(r.stdout, /strg04m-00189/);
    assert.match(r.stdout, /route 1\s+3\s+2\.86\s+2\.86\s+strg04m-00189/);
  });

  test('routes regions --all says every region', (t) => {
    const sb = setup(t);
    withRegions(sb);
    const r = cli(sb, ['strg/strg04', 'routes', 'regions', '--all', '--cat', 'm']);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /1 region routes over 3 runs \(every region\)/);
  });

  test('routes regions --csv prints the route rows', (t) => {
    const sb = setup(t);
    withRegions(sb);
    const r = cli(sb, ['strg/strg04', 'routes', 'regions', '--cat', 'm', '--csv']);
    assert.equal(r.code, 0, r.stderr);
    const lines = r.stdout.split('\n').filter(l => l.trim());
    assert.equal(lines[0], 'route,runs,best,sumOfBest,fastest,members');
    assert.equal(lines.length, 2);
    assert.match(lines[1], /^route 1,3,2\.86,2\.86,strg04m-00189,/);
  });

  test('routes regions needs regions', (t) => {
    const sb = setup(t);
    const r = cli(sb, ['strg/strg04', 'routes', 'regions', '--cat', 'm']);
    assert.equal(r.code, 1);
    assert.match(r.stderr, /no regions for this map/);
  });

  test('routes regions refuses options it does not take, with the usage text', (t) => {
    const sb = setup(t);
    for (const [opt, val] of [['match', 'x'], ['route', 'r'], ['by', 'regions'], ['n', '3']]) {
      const r = cli(sb, ['strg/strg04', 'routes', 'regions', '--' + opt, val, '--cat', 'm']);
      assert.equal(r.code, 1, opt);
      assert.equal(r.stdout, '', opt);
      assert.ok(r.stderr.startsWith('routes regions takes no --' + opt), opt + ': ' + r.stderr.split('\n')[0]);
      assert.ok(r.stderr.includes('usage: node scripts/query.mjs'), opt + ': usage text');
    }
  });

  // BL24 AC7: --by leaves routes list (run compare keeps it); --all too, it only belonged to the regions listing
  test('routes list --by regions is a usage error pointing at routes regions', (t) => {
    const sb = setup(t);
    withRegions(sb);
    const r = cli(sb, ['strg/strg04', 'routes', 'list', '--by', 'regions', '--cat', 'm']);
    assert.equal(r.code, 1);
    assert.equal(r.stdout, '');
    assert.ok(r.stderr.startsWith('routes list takes no --by: use routes regions'), r.stderr.split('\n')[0]);
    assert.ok(r.stderr.includes('usage: node scripts/query.mjs'));
  });

  test('routes list refuses --by in every form and value', (t) => {
    const sb = setup(t);
    for (const extra of [['--by', 'milestones'], ['--by=regions'], ['--by', 'sectors', '--cat', 'm']]) {
      const r = cli(sb, ['strg/strg04', 'routes', 'list', ...extra]);
      assert.equal(r.code, 1, extra.join(' '));
      assert.equal(r.stdout, '', extra.join(' '));
      assert.ok(r.stderr.startsWith('routes list takes no --by: use routes regions'), extra.join(' ') + ': ' + r.stderr.split('\n')[0]);
    }
  });

  test('routes list --by is refused before any data is read', (t) => {
    const sb = withSandbox(t, {});
    const r = cli(sb, ['nowad/nomap99', 'routes', 'list', '--by', 'regions']);
    assert.equal(r.code, 1);
    assert.ok(r.stderr.startsWith('routes list takes no --by'), r.stderr.split('\n')[0]);
    assert.doesNotMatch(r.stderr, /no map data/);
  });

  test('routes list --match with --by gives the takes-no-by error, not the old drop text', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const r = cli(sb, ['strg/strg04', 'routes', 'list', '--match', 'someplayer/st04m602', '--by', 'regions', '--cat', 'm']);
    assert.equal(r.code, 1);
    assert.match(r.stderr, /routes list takes no --by: use routes regions/);
    assert.doesNotMatch(r.stderr, /drop --by regions/);
  });

  test('routes list without --by still lists, and run compare still takes --by', (t) => {
    const sb = setup(t);
    withRegions(sb);
    const l = cli(sb, ['strg/strg04', 'routes', 'list', '--cat', 'm']);
    assert.doesNotMatch(l.stderr, /takes no --by/);
    const c = cli(sb, ['strg/strg04', 'run', 'compare', '239', 'pb', '--by', 'regions', '--cat', 'm']);
    assert.equal(c.code, 0, c.stderr);
    assert.notEqual(c.stdout, '');
  });

  test('routes list refuses --all: it only belonged to the regions listing', (t) => {
    const sb = setup(t);
    const r = cli(sb, ['strg/strg04', 'routes', 'list', '--all', '--cat', 'm']);
    assert.equal(r.code, 1);
    assert.ok(r.stderr.startsWith('routes list takes no --all'), r.stderr.split('\n')[0]);
  });

  test('routes list --match <run> marks the matched route, in text and --json', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const r = cli(sb, ['strg/strg04', 'routes', 'list', '--match', 'someplayer/st04m602', '--cat', 'm']);
    assert.equal(r.code, 0, r.stderr);
    assert.equal(matchCell(r.stdout, 'record'), 'yes', r.stdout);
    const d = json(cli(sb, ['strg/strg04', 'routes', 'list', '--match', 'someplayer/st04m602', '--cat', 'm', '--json']));
    assert.equal(d.rows[0].match, true);
    assert.equal(d.rows[0].differs, null);
  });

  test('routes list --owner someplayer lists a player\'s route tree, qualified names (as the flat routes --owner did)', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const text = cli(sb, ['strg/strg04', 'routes', 'list', '--owner', 'someplayer', '--cat', 'm']);
    assert.equal(text.code, 0, text.stderr);
    const r = json(cli(sb, ['strg/strg04', 'routes', 'list', '--owner', 'someplayer', '--cat', 'm', '--json']));
    assert.ok(runNames(r).length > 0, 'the route tree names some run');
    assert.deepEqual(bareNames(r), []);
  });

  test('routes with no command is a usage error listing the group\'s commands', (t) => {
    const sb = setup(t);
    const r = cli(sb, ['strg/strg04', 'routes']);
    assert.equal(r.code, 1);
    assert.match(r.stderr, /usage/i);
    assert.match(r.stderr, /\blist\b/);
    assert.equal(r.stdout, '');
  });

  test('routes nocommand is a usage error naming it and listing the group\'s commands', (t) => {
    const sb = setup(t);
    const r = cli(sb, ['strg/strg04', 'routes', 'nocommand', '--cat', 'm']);
    assert.equal(r.code, 1);
    assert.match(r.stderr, /nocommand/);
    assert.match(r.stderr, /\blist\b/);
    assert.equal(r.stdout, '');
  });

  test('the flat forms routes --cat m and routes --by regions are usage errors listing the group\'s commands, not a listing', (t) => {
    const sb = setup(t);
    withRegions(sb);
    for (const args of [['routes', '--cat', 'm'], ['routes', '--by', 'regions', '--cat', 'm']]) {
      const r = cli(sb, ['strg/strg04', ...args]);
      assert.equal(r.code, 1, args.join(' '));
      assert.match(r.stderr, /\blist\b/, args.join(' '));
      assert.match(r.stderr, /\bregions\b/, args.join(' '));
      assert.equal(r.stdout, '', args.join(' '));
    }
  });
});

// BL22 AC4: the map group: runs and deaths (the flat commands, moved) and attempts (the rows of attempts.csv, new).
describe('scripts/query.mjs groups: the map group (BL22 AC4)', () => {
  const MD = sb => join(sb.paths.runs, 'strg', 'strg04');
  // the user's attempts: st04m601 has a kept trace (fixture) and a killer; st04m606 has no kept trace; st04m607 is intended o
  const userAttempts = sb => writeFileSync(join(MD(sb), 'attempts.csv'),
    'file,intended,endTic,endTime,cause,killer\nst04m601.lmp,m,45,0:01.29,death,TROO\nst04m606.lmp,m,30,0:00.86,reset,\nst04m607.lmp,o,20,0:00.57,death,SHOT\n');
  const stripFile = f => f.replace(/^someplayer\//, '').replace(/\.lmp$/, '');

  test('map runs, deaths and attempts --json are { rows } and the old names are gone', async (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb); userAttempts(sb); withRegions(sb);
    const cases = [
      ['map runs', ['map', 'runs', '--cat', 'm', '--json'], [], 'name'],
      ['map deaths', ['map', 'deaths', '--cat', 'm', '--json'], [], 'region'],
      ['map attempts', ['map', 'attempts', '--cat', 'm', '--json'], ['attempts'], 'file'],
    ];
    for (const [label, args, gone, field] of cases) {
      await t.test(label, () => {
        const out = json(cli(sb, ['strg/strg04', ...args]));
        assertShape(out, { gone }, label);
        assert.notEqual(out.rows[0][field], undefined, `${label}: rows[0].${field}`);
      });
    }
  });

  test('map runs prints the text table with the PB mark, and --json the rows (the flat runs output)', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const txt = cli(sb, ['strg/strg04', 'map', 'runs', '--cat', 'm']);
    assert.equal(txt.code, 0, txt.stderr);
    assert.match(txt.stdout, /st04m602/);
    assert.match(txt.stdout, /0:02\.86/);
    const rs = json(cli(sb, ['strg/strg04', 'map', 'runs', '--cat', 'm', '--finished', '--json']));
    assert.deepEqual(rs.rows.map(r => [r.name, r.pb]), [['st04m602', true]]);
  });

  test('map deaths prints the text table and --json the per-region rows (the flat deaths output)', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb); userAttempts(sb);
    const txt = cli(sb, ['strg/strg04', 'map', 'deaths', '--cat', 'm']);
    assert.equal(txt.code, 0, txt.stderr);
    assert.match(txt.stdout, /2 attempts, where they ended/);   // the fixture has two category-m rows: a death and a reset
    const rows = json(cli(sb, ['strg/strg04', 'map', 'deaths', '--cat', 'm', '--json']));
    assert.equal(rows.rows.reduce((n, r) => n + r.attempts, 0), 2);
  });

  test('map attempts --json lists the user\'s attempts of the category: file, endTime, cause, killer and the kept-trace flag', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb); userAttempts(sb);
    const r = json(cli(sb, ['strg/strg04', 'map', 'attempts', '--cat', 'm', '--json']));
    assert.deepEqual(r.rows.map(a => [stripFile(a.file), a.endTime, a.cause, a.killer ?? '', a.trace]), [
      ['st04m601', '0:01.29', 'death', 'TROO', true],
      ['st04m606', '0:00.86', 'reset', '', false],
    ]);
    assert.ok(r.rows.every(a => !a.file.includes('/')), 'the user\'s files are bare');
  });

  test('map attempts prints a text table with file, endTime, cause, killer and trace (yes/no)', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb); userAttempts(sb);
    const r = cli(sb, ['strg/strg04', 'map', 'attempts', '--cat', 'm']);
    assert.equal(r.code, 0, r.stderr);
    for (const h of ['file', 'endTime', 'cause', 'killer', 'trace']) assert.match(r.stdout, new RegExp(`\\b${h}\\b`), h);
    const l601 = r.stdout.split(/\r?\n/).find(l => l.includes('st04m601'));
    const l606 = r.stdout.split(/\r?\n/).find(l => l.includes('st04m606'));
    assert.match(l601, /0:01\.29\s+death\s+TROO\s+yes\b/);
    assert.match(l606, /0:00\.86\s+reset\s+.*\bno\b/);
    assert.doesNotMatch(r.stdout, /st04m607|st04m604/);
  });

  test('map attempts --cat filters on the intended column', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb); userAttempts(sb);
    const r = json(cli(sb, ['strg/strg04', 'map', 'attempts', '--cat', 'o', '--json']));
    assert.deepEqual(r.rows.map(a => stripFile(a.file)), ['st04m607']);
  });

  test('map attempts --owner someplayer lists that player\'s attempts with qualified names and the trace flag', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const r = json(cli(sb, ['strg/strg04', 'map', 'attempts', '--owner', 'someplayer', '--cat', 'm', '--json']));
    assert.equal(r.rows.length, 1);
    assert.match(r.rows[0].file, /^someplayer\/st04m604(\.lmp)?$/);
    assert.equal(r.rows[0].endTime, '0:04.71');
    assert.equal(r.rows[0].cause, 'death');
    assert.equal(r.rows[0].trace, true);
    const txt = cli(sb, ['strg/strg04', 'map', 'attempts', '--owner', 'someplayer', '--cat', 'm']);
    assert.equal(txt.code, 0, txt.stderr);
    assert.match(txt.stdout, /someplayer\/st04m604/);
    assert.doesNotMatch(txt.stdout, /st04m601/);
  });

  test('map attempts flags an attempt whose kept trace is missing as trace false', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    rmSync(join(MD(sb), 'attempts', 'someplayer', 'st04m604.csv.gz'));
    const r = json(cli(sb, ['strg/strg04', 'map', 'attempts', '--owner', 'someplayer', '--cat', 'm', '--json']));
    assert.equal(r.rows.length, 1);
    assert.equal(r.rows[0].trace, false);
  });

  test('map attempts for an owner with no attempts file is an empty list with a note, exit 0', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    rmSync(join(MD(sb), 'attempts', 'someplayer', 'attempts.csv'));
    const j = cli(sb, ['strg/strg04', 'map', 'attempts', '--owner', 'someplayer', '--cat', 'm', '--json']);
    assert.equal(j.code, 0, j.stderr);
    const empty = JSON.parse(j.stdout);
    assert.deepEqual(Object.keys(empty).sort(), ['note', 'rows']);
    assert.deepEqual(empty.rows, []);
    const txt = cli(sb, ['strg/strg04', 'map', 'attempts', '--owner', 'someplayer', '--cat', 'm']);
    assert.equal(txt.code, 0, txt.stderr);
    assert.match(txt.stdout + txt.stderr, /no attempts/i);
  });

  test('map attempts needs no fights.json, no PB and no regions', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb); userAttempts(sb);
    rmSync(join(MD(sb), 'fights.json'));
    rmSync(join(MD(sb), 'strg04m', 'analysis'), { recursive: true });
    rmSync(join(MD(sb), 'map', 'region-map.json'));
    const r = cli(sb, ['strg/strg04', 'map', 'attempts', '--cat', 'm', '--json']);
    assert.equal(r.code, 0, r.stderr);
    assert.equal(JSON.parse(r.stdout).rows.length, 2);
  });

  test('map attempts with a bad --owner name is the usage error', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const r = cli(sb, ['strg/strg04', 'map', 'attempts', '--owner', 'Bad_Name', '--cat', 'm']);
    assert.equal(r.code, 1);
    assert.match(r.stderr, /--owner/);
    assert.doesNotMatch(r.stderr, /unknown command/);
    assert.equal(r.stdout, '');
  });

  for (const command of ['runs', 'deaths']) {
    test(`the flat ${command} is a usage error saying it moved to map ${command}`, (t) => {
      const sb = withSandbox(t, {}); mapWithOthers(sb); userAttempts(sb);
      const r = cli(sb, ['strg/strg04', command, '--cat', 'm']);
      assert.equal(r.code, 1);
      assert.match(r.stderr, /moved/);
      assert.ok(r.stderr.includes(`map ${command}`), r.stderr);
      assert.equal(r.stdout, '');
    });
  }

  test('the flat attempts is a usage error saying it moved to map attempts and stats attempts (BL22 AC12)', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb); userAttempts(sb);
    for (const extra of [['--cat', 'm'], ['--cat', 'm', '--json'], ['--owner', 'someplayer', '--cat', 'm']]) {
      const r = cli(sb, ['strg/strg04', 'attempts', ...extra]);
      assert.equal(r.code, 1, extra.join(' '));
      assert.match(r.stderr, /attempts moved/);
      assert.ok(r.stderr.includes('map attempts'), r.stderr);
      assert.ok(r.stderr.includes('stats attempts'), r.stderr);
      assert.doesNotMatch(r.stderr, /unknown command/);
      assert.equal(r.stdout, '');
    }
  });

  test('stats attempts without fights.json fails with the routes fights --propose --write message (BL22 AC12)', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb); userAttempts(sb);
    rmSync(join(sb.paths.runs, 'strg', 'strg04', 'fights.json'), { force: true });
    const r = cli(sb, ['strg/strg04', 'stats', 'attempts', '--cat', 'm']);
    assert.equal(r.code, 1);
    assert.match(r.stderr, /no fights.json/);
    assert.match(r.stderr, /routes fights --propose --write/);
    assert.doesNotMatch(r.stderr, /unknown command/);
    assert.equal(r.stdout, '');
  });

  test('stats with no command lists attempts among its commands (BL22 AC12)', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const r = cli(sb, ['strg/strg04', 'stats', '--cat', 'm']);
    assert.equal(r.code, 1);
    const line = r.stderr.split(/\r?\n/).find(l => /^stats needs a command/.test(l)) || '';
    assert.match(line, /\battempts\b/, r.stderr);
  });
});

// BL22 AC5: map regions: the region listing from region-map.json, with no run data and no PB.
describe('scripts/query.mjs groups: map regions (BL22 AC5)', () => {
  const MD = sb => join(sb.paths.runs, 'strg', 'strg04');
  // the real region-map shape: sectors as a list, monsters as a count
  const listing = sb => {
    const p = join(MD(sb), 'map', 'region-map.json');
    const m = JSON.parse(readFileSync(p, 'utf8'));
    writeFileSync(p, JSON.stringify({ ...m, regions: [
      { id: 'yard', name: 'yard', sectors: [0, 1, 4], monsters: 5, things: { monster: { Imp: 5 } } },
      { id: 'hall', name: 'hall', sectors: [2], monsters: 0, things: {} },
      { id: 'exit', name: 'exit room', sectors: [3, 5], monsters: 7, things: { monster: { Demon: 7 } } },
    ] }));
  };
  const EXPECTED = [
    { id: 'yard', name: 'yard', group: 'front', sectors: 3, monsters: 5 },
    { id: 'hall', name: 'hall', group: 'front', sectors: 1, monsters: 0 },
    { id: 'exit', name: 'exit room', group: '', sectors: 2, monsters: 7 },
  ];
  const setupMap = (t, opts) => { const sb = withSandbox(t, {}); mapWithOthers(sb, opts); listing(sb); return sb; };

  test('map regions prints a table of region name, group, sectors and monsters in region-map order', (t) => {
    const sb = setupMap(t);
    const r = cli(sb, ['strg/strg04', 'map', 'regions']);
    assert.equal(r.code, 0, r.stderr);
    const lines = r.stdout.split('\n').filter(l => l.trim());
    assert.match(lines[0], /region.*group.*sectors.*monsters/i);
    assert.match(lines[1], /^yard\s+front\s+3\s+5\s*$/);
    assert.match(lines[2], /^hall\s+front\s+1\s+0\s*$/);
    assert.match(lines[3], /^exit room\s+2\s+7\s*$/);
    assert.equal(lines.length, 4);
  });

  test('map regions --json is { rows, groups }', (t) => {
    const sb = setupMap(t);
    assertShape(json(cli(sb, ['strg/strg04', 'map', 'regions', '--json'])), { extras: ['groups'], gone: ['regions'] }, 'map regions');
  });

  test('map regions --json gives the regions with group, sector count and monsters, plus the groups by region name', (t) => {
    const sb = setupMap(t);
    assert.deepEqual(json(cli(sb, ['strg/strg04', 'map', 'regions', '--json'])), {
      rows: EXPECTED, groups: [{ name: 'front', regions: ['yard', 'hall'] }],
    });
  });

  test('map regions --csv has a header and one row per region', (t) => {
    const sb = setupMap(t);
    const r = cli(sb, ['strg/strg04', 'map', 'regions', '--csv']);
    assert.equal(r.code, 0, r.stderr);
    const lines = r.stdout.split('\n').filter(l => l.trim());
    assert.equal(lines.length, 4);
    assert.match(lines[0], /^id,name,group,sectors,monsters/i);
    assert.match(lines[1], /^[^,]+,yard,front,3,5$/);
    assert.match(lines[3], /^[^,]+,exit room,,2,7$/);
  });

  test('map regions works for a map where the user has no runs (only another player\'s)', (t) => {
    const sb = setupMap(t, { user: false });
    assert.deepEqual(json(cli(sb, ['strg/strg04', 'map', 'regions', '--json'])).rows, EXPECTED);
  });

  test('map regions works with no PB', (t) => {
    const sb = setupMap(t);
    rmSync(join(MD(sb), 'strg04m', 'analysis'), { recursive: true, force: true });
    rmSync(join(MD(sb), 'strg04', 'analysis'), { recursive: true, force: true });
    assert.deepEqual(json(cli(sb, ['strg/strg04', 'map', 'regions', '--json'])).rows, EXPECTED);
  });

  test('map regions works on a map with only map/region-map.json: no index, no runs, no demos', (t) => {
    const sb = withSandbox(t, {});
    mkdirSync(join(MD(sb), 'map'), { recursive: true });
    writeFileSync(join(MD(sb), 'map', 'region-map.json'), JSON.stringify({
      map: 'MAP04', areaRegion: [0], regionGroups: [{ name: 'front', regions: ['yard'] }],
      regions: [{ id: 'yard', name: 'yard', sectors: [0, 1], monsters: 2 }] }));
    assert.deepEqual(json(cli(sb, ['strg/strg04', 'map', 'regions', '--json'])).rows,
      [{ id: 'yard', name: 'yard', group: 'front', sectors: 2, monsters: 2 }]);
  });

  test('map regions without region-map.json is the error that says how to make one', (t) => {
    const sb = setupMap(t);
    rmSync(join(MD(sb), 'map', 'region-map.json'));
    const r = cli(sb, ['strg/strg04', 'map', 'regions']);
    assert.equal(r.code, 1);
    assert.match(r.stderr, /no regions for this map.*scripts\/regions\.mjs/);
    assert.doesNotMatch(r.stderr, /unknown command/);
  });

  test('map regions takes no --cat (BL24) and lists the same regions without it', (t) => {
    const sb = setupMap(t);
    assert.deepEqual(json(cli(sb, ['strg/strg04', 'map', 'regions', '--json'])).rows, EXPECTED);
  });

  test('map regions --owner is a usage error: the listing is map-level', (t) => {
    const sb = setupMap(t);
    const r = cli(sb, ['strg/strg04', 'map', 'regions', '--owner', 'someplayer']);
    assert.equal(r.code, 1);
    assert.match(r.stderr, /--owner/);
    assert.doesNotMatch(r.stderr, /unknown command/);
    assert.equal(r.stdout, '');
  });

  test('stats regions (time per region, needs a PB) lists the regions in the PB order', (t) => {
    const sb = setup(t);
    withRegions(sb);
    const out = json(cli(sb, ['strg/strg04', 'stats', 'regions', '--cat', 'm', '--json']));
    assert.deepEqual(out.rows.map(r => r.region), ['yard', 'hall', 'exit']);
  });
});

// BL22 AC6: stats regions: time spent in each region (the flat regions, moved), now with --owner.
describe('scripts/query.mjs groups: stats regions (BL22 AC6)', () => {
  test('stats regions text prints the table with the region names', (t) => {
    const sb = setup(t);
    withRegions(sb);
    const r = cli(sb, ['strg/strg04', 'stats', 'regions', '--cat', 'm']);
    assert.equal(r.code, 0, r.stderr);
    for (const name of ['yard', 'hall', 'exit room']) assert.match(r.stdout, new RegExp(name));
  });

  test('stats regions --owner someplayer prints the region times of that player, not of the user', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const mine = json(cli(sb, ['strg/strg04', 'stats', 'regions', '--cat', 'm', '--json']));
    const r = cli(sb, ['strg/strg04', 'stats', 'regions', '--owner', 'someplayer', '--cat', 'm', '--json']);
    assert.equal(r.code, 0, r.stderr);
    const theirs = JSON.parse(r.stdout);
    assert.ok(Array.isArray(theirs.rows), r.stdout);
    assert.deepEqual(theirs.rows.map(x => x.region), ['yard', 'hall', 'exit']);
    assert.notDeepEqual(theirs, mine);
  });

  test('stats regions --owner for a player with no finished run is a note naming the player, exit 0', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const j = cli(sb, ['strg/strg04', 'stats', 'regions', '--owner', 'nobody', '--cat', 'm', '--json']);
    assert.equal(j.code, 0, j.stderr);
    assert.match(String(JSON.parse(j.stdout).note), /no finished run of nobody/);
    const r = cli(sb, ['strg/strg04', 'stats', 'regions', '--owner', 'nobody', '--cat', 'm']);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /no finished run of nobody/);
  });

  test('stats regions with no PB of the user is the note, exit 0, and names no player', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb, { user: false });
    const r = cli(sb, ['strg/strg04', 'stats', 'regions', '--cat', 'm']);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /no PB of yours/);
    assert.doesNotMatch(r.stdout, /someplayer/);
  });

  test('the flat regions is a usage error saying it moved to map regions and stats regions', (t) => {
    const sb = setup(t);
    withRegions(sb);
    const r = cli(sb, ['strg/strg04', 'regions', '--cat', 'm']);
    assert.equal(r.code, 1);
    assert.match(r.stderr, /moved/);
    assert.ok(r.stderr.includes('map regions'), r.stderr);
    assert.ok(r.stderr.includes('stats regions'), r.stderr);
    assert.equal(r.stdout, '');
  });

  test('stats with no command is a usage error listing the commands of the group', (t) => {
    const sb = setup(t);
    const r = cli(sb, ['strg/strg04', 'stats', '--cat', 'm']);
    assert.equal(r.code, 1);
    assert.match(r.stderr, /\bregions\b/);
    assert.doesNotMatch(r.stderr, /has no commands yet/);
    assert.equal(r.stdout, '');
  });

  test('stats nocommand is a usage error naming it and listing regions', (t) => {
    const sb = setup(t);
    const r = cli(sb, ['strg/strg04', 'stats', 'nocommand', '--cat', 'm']);
    assert.equal(r.code, 1);
    assert.match(r.stderr, /nocommand/);
    assert.match(r.stderr, /\bregions\b/);
    assert.doesNotMatch(r.stderr, /has no commands yet/);
    assert.equal(r.stdout, '');
  });
});

// BL22 AC7: the flat brief split in two: map brief (the map part) and stats brief (the categories, with --cat one category).
describe('query CLI: map brief and stats brief (BL22 AC7)', () => {
  const MAP_KEYS = ['complevels', 'gameData', 'groups', 'keys', 'map', 'mapName', 'milestones', 'notes', 'regions', 'unprocessed', 'unprocessedOthers', 'wad', 'weaponNames'];

  test('map brief --json is { map } with the map object but no categories field', (t) => {
    const sb = setup(t); withRegions(sb);
    const j = json(cli(sb, ['strg/strg04', 'map', 'brief', '--json']));
    assert.deepEqual(Object.keys(j), ['map']);
    assert.ok(!('categories' in j.map), 'no categories in map');
    assert.deepEqual(Object.keys(j.map).sort(), MAP_KEYS);
    assert.equal(j.map.wad, 'strg');
    assert.equal(j.map.regions, 3);
  });

  test('map brief --json stays { map } with no rows', (t) => {
    const sb = setup(t); withRegions(sb);
    const j = json(cli(sb, ['strg/strg04', 'map', 'brief', '--json']));
    assert.deepEqual(Object.keys(j), ['map']);
    assert.equal(j.rows, undefined);
  });

  test('stats brief --json without --cat is { rows, cat: null }', (t) => {
    const sb = setup(t); withRegions(sb);
    const j = json(cli(sb, ['strg/strg04', 'stats', 'brief', '--json']));
    assert.deepEqual(Object.keys(j).sort(), ['cat', 'rows']);
    assert.equal(j.cat, null);
    assert.ok(Array.isArray(j.rows));
    const m = j.rows.find(x => x.code === 'm');
    assert.deepEqual(Object.keys(m).sort(), ['attempts', 'code', 'finished', 'name', 'pb', 'pbRun']);
    assert.equal(m.name, 'UV Max');
  });

  test('stats brief --cat m --json has the categories and the category object', (t) => {
    const sb = setup(t); withRegions(sb);
    const j = json(cli(sb, ['strg/strg04', 'stats', 'brief', '--cat', 'm', '--json']));
    assert.deepEqual(Object.keys(j).sort(), ['cat', 'rows']);
    assert.equal(j.cat.code, 'm');
    for (const k of ['routes', 'pbGroups', 'fights', 'funnel', 'notes']) assert.ok(k in j.cat, `cat.${k}`);
    assert.equal(j.cat.finished, j.rows.find(x => x.code === 'm').finished);
  });

  test('text: each part has its own lines and not the other\'s', (t) => {
    const sb = setup(t); withRegions(sb);
    const m = cli(sb, ['strg/strg04', 'map', 'brief']);
    const s = cli(sb, ['strg/strg04', 'stats', 'brief', '--cat', 'm']);
    assert.equal(m.code, 0, m.stderr);
    assert.equal(s.code, 0, s.stderr);
    assert.match(m.stdout, /^# strg\/strg04 \(MAP04, strg, complevel/m);
    assert.match(m.stdout, /^## Regions: 3/m);
    assert.match(m.stdout, /^game data: /m);
    assert.doesNotMatch(m.stdout, /^## Categories/m);
    assert.doesNotMatch(m.stdout, /^- m UV Max: PB/m);
    assert.doesNotMatch(m.stdout, /^## UV Max \(m\)/m);
    assert.match(s.stdout, /^## Categories$/m);
    assert.match(s.stdout, /^- m UV Max: PB \S+ \(strg04m-\d+\), \d+ finished, \d+ attempts$/m);
    assert.match(s.stdout, /^## UV Max \(m\)/m);
    assert.doesNotMatch(s.stdout, /^# strg\/strg04 \(/m);
    assert.doesNotMatch(s.stdout, /^## Regions/m);
    assert.doesNotMatch(s.stdout, /^game data: /m);
  });

  test('stats brief --json carries what the flat brief had: map.categories and cat, byte for byte the same values', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const c = json(cli(sb, ['strg/strg04', 'stats', 'brief', '--cat', 'm', '--json']));
    assert.equal(c.rows.find(x => x.code === 'm').pbRun, 'st04m602');
    assert.deepEqual(c.cat.pb, { file: 'st04m602.lmp' });
    assert.equal(c.cat.routes[0].best, '0:02.86');
  });

  test('--owner on map brief: the player line in text, the owner in JSON, the player\'s complevels', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const r = cli(sb, ['strg/strg04', 'map', 'brief', '--owner', 'someplayer']);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /^\(runs of player someplayer\)$/m);
    const j = json(cli(sb, ['strg/strg04', 'map', 'brief', '--owner', 'someplayer', '--json']));
    assert.equal(j.map.owner, 'someplayer');
    assert.deepEqual(j.map.complevels, ['9']);
  });

  test('--owner on stats brief: that player\'s counts, not the user\'s', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const own = json(cli(sb, ['strg/strg04', 'stats', 'brief', '--owner', 'someplayer', '--json'])).rows.find(x => x.code === 'm');
    const user = json(cli(sb, ['strg/strg04', 'stats', 'brief', '--json'])).rows.find(x => x.code === 'm');
    assert.equal(own.finished, 2);
    assert.equal(user.finished, 1);
  });

  test('a map with no user runs: map brief and stats brief both work and stats brief lists what exists', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb, { user: false });
    const m = cli(sb, ['strg/strg04', 'map', 'brief']);
    assert.equal(m.code, 0, m.stderr);
    assert.match(m.stdout, /^# strg\/strg04 \(/m);
    const s = cli(sb, ['strg/strg04', 'stats', 'brief']);
    assert.equal(s.code, 0, s.stderr);
    assert.match(s.stdout, /^## Categories$/m);
    assert.match(s.stdout, /^- m UV Max: PB -.*0 finished/m);
  });

  test('the flat brief is a usage error saying it moved to map brief and stats brief', (t) => {
    const sb = setup(t); withRegions(sb);
    for (const args of [[], ['--cat', 'm'], ['--json']]) {
      const r = cli(sb, ['strg/strg04', 'brief', ...args]);
      assert.equal(r.code, 1, `brief ${args.join(' ')}`);
      assert.match(r.stderr, /moved/);
      assert.ok(r.stderr.includes('map brief'), r.stderr);
      assert.ok(r.stderr.includes('stats brief'), r.stderr);
      assert.equal(r.stdout, '');
    }
  });

  test('map and stats list brief among their commands', (t) => {
    const sb = setup(t);
    for (const g of ['map', 'stats']) {
      const r = cli(sb, ['strg/strg04', g]);
      assert.equal(r.code, 1);
      assert.match(r.stderr, /\bbrief\b/, `${g}: ${r.stderr}`);
    }
  });
});

// BL22 AC8: sections and bursts moved to the stats group (same outputs as the flat commands).
describe('query CLI: stats sections and stats bursts (BL22 AC8)', () => {
  for (const command of ['sections', 'bursts']) {
    test(`the flat ${command} is a usage error saying it moved to stats ${command}`, (t) => {
      const sb = setup(t);
      const r = cli(sb, ['strg/strg04', command, '--cat', 'm']);
      assert.equal(r.code, 1);
      assert.match(r.stderr, /moved/);
      assert.ok(r.stderr.includes(`stats ${command}`), r.stderr);
      assert.equal(r.stdout, '');
    });

    test(`stats ${command} --owner someplayer works`, (t) => {
      const sb = withSandbox(t, {}); mapWithOthers(sb);
      const r = cli(sb, ['strg/strg04', 'stats', command, '--owner', 'someplayer', '--cat', 'm', '--json']);
      assert.equal(r.code, 0, r.stderr);
      JSON.parse(r.stdout);
    });
  }

  test('stats with no command lists sections and bursts among its commands', (t) => {
    const sb = setup(t);
    const r = cli(sb, ['strg/strg04', 'stats', '--cat', 'm']);
    assert.equal(r.code, 1);
    const line = r.stderr.split(/\r?\n/).find(l => /^stats needs a command/.test(l)) || '';
    assert.match(line, /\bsections\b/, r.stderr);
    assert.match(line, /\bbursts\b/, r.stderr);
    assert.equal(r.stdout, '');
  });
});

// BL22 AC9: herding and groups split by scope: stats herding / stats groups (all runs), run herding <run> / run groups <run>.
describe('query CLI: stats and run herding and groups (BL22 AC9)', () => {
  const withGroups = sb => {
    withRegions(sb);
    const p = join(sb.paths.runs, 'strg', 'strg04', 'map', 'region-map.json');
    writeFileSync(p, JSON.stringify({ ...JSON.parse(readFileSync(p, 'utf8')),
      regionGroups: [{ name: 'outside', regions: ['yard'] }, { name: 'building', regions: ['hall', 'exit'] }] }));
  };
  const READY = { herding: withHerding, groups: withGroups };

  test('BL24 AC18: herding and groups carry no number under a bare tic name (start, end, enter, leave)', (t) => {
    const sb = setup(t); withHerding(sb); withGroups(sb);
    for (const args of [['run', 'herding', '189'], ['stats', 'herding', '--things', '1'], ['stats', 'groups'], ['run', 'groups', '189']]) {
      const r = cli(sb, ['strg/strg04', ...args, '--cat', 'm', '--json']);
      assert.equal(r.code, 0, r.stderr);
      assertNoBareTicNames(JSON.parse(r.stdout), args.join(' '));
    }
  });

  for (const command of ['herding', 'groups']) {
    const stats = `stats ${command}`, run = `run ${command} <run>`;

    test(`${stats} with a run is a usage error pointing to ${run}`, (t) => {
      const sb = setup(t); READY[command](sb);
      const r = cli(sb, ['strg/strg04', 'stats', command, '239', '--cat', 'm']);
      assert.equal(r.code, 1);
      assert.ok(r.stderr.includes(`run ${command}`), r.stderr);
      assert.doesNotMatch(r.stderr, /unknown command/);
      assert.equal(r.stdout, '');
    });

    test(`run ${command} with no run is a usage error pointing to ${stats}`, (t) => {
      const sb = setup(t); READY[command](sb);
      const r = cli(sb, ['strg/strg04', 'run', command, '--cat', 'm']);
      assert.equal(r.code, 1);
      assert.ok(r.stderr.includes(`stats ${command}`), r.stderr);
      assert.doesNotMatch(r.stderr, /unknown command/);
      assert.equal(r.stdout, '');
    });

    test(`the flat ${command} (with a run, and without) is a usage error saying it moved to ${stats} and ${run}`, (t) => {
      const sb = setup(t); READY[command](sb);
      for (const rest of [['239'], []]) {
        const r = cli(sb, ['strg/strg04', command, ...rest, '--cat', 'm']);
        assert.equal(r.code, 1, rest.join(' '));
        assert.match(r.stderr, /moved/);
        assert.ok(r.stderr.includes(`stats ${command}`), r.stderr);
        assert.ok(r.stderr.includes(`run ${command} <run>`), r.stderr);
        assert.equal(r.stdout, '');
      }
    });

    test(`stats ${command} --owner someplayer works`, (t) => {
      const sb = withSandbox(t, {}); mapWithOthers(sb);
      const r = cli(sb, ['strg/strg04', 'stats', command, '--owner', 'someplayer', '--cat', 'm', '--json']);
      assert.equal(r.code, 0, r.stderr);
      JSON.parse(r.stdout);
    });

    test(`run ${command} someplayer/st04m603 works (a player's run is named <player>/<run>)`, (t) => {
      const sb = withSandbox(t, {}); mapWithOthers(sb); killsInSecondRun(sb);
      const r = cli(sb, ['strg/strg04', 'run', command, 'someplayer/st04m603', '--cat', 'm', '--json']);
      assert.equal(r.code, 0, r.stderr);
      JSON.parse(r.stdout);
    });

    test(`--owner on run ${command} is a usage error saying a run is named <player>/<run>`, (t) => {
      const sb = withSandbox(t, {}); mapWithOthers(sb);
      const r = cli(sb, ['strg/strg04', 'run', command, 'st04m602', '--owner', 'someplayer', '--cat', 'm']);
      assert.equal(r.code, 1);
      assert.doesNotMatch(r.stderr, /unknown command/);
      assert.match(r.stderr, /--owner/);
      assert.match(r.stderr, /<player>\/<run>/);
    });
  }

  test('stats with no command lists herding and groups; run with no command lists herding and groups', (t) => {
    const sb = setup(t);
    for (const group of ['stats', 'run']) {
      const r = cli(sb, ['strg/strg04', group, '--cat', 'm']);
      assert.equal(r.code, 1);
      const line = r.stderr.split(/\r?\n/).find(l => new RegExp(`^${group} needs a command`).test(l)) || '';
      assert.match(line, /\bherding\b/, r.stderr);
      assert.match(line, /\bgroups\b/, r.stderr);
      assert.equal(r.stdout, '');
    }
  });
});

// BL22 AC13: map weapons: the game data and balance of the map's WAD (the first folder of the map path) with the monsters the
// map places (map/things.json). It reads no runs: no index.csv, PB or trace.
describe('scripts/query.mjs groups: map weapons (BL22 AC13)', () => {
  const GAME_DIR = fileURLToPath(new URL('../../data/game/doom2/', import.meta.url));
  const T = (id, type, name, category, sprite) => ({ id, x: id * 64, y: 0, angle: 0, type, flags: 7, name, category, sprite, spawns: true, countKill: category === 'monster' });
  const THINGS_MAP = [T(0, 3001, 'Imp', 'monster', 'TROO'), T(1, 3001, 'Imp', 'monster', 'TROO'), T(2, 9, 'Shotgun guy', 'monster', 'SPOS'),
    T(3, 3001, 'Imp', 'monster', 'TROO'), T(4, 2012, 'Medikit', 'health', 'MEDI'), T(5, 9, 'Shotgun guy', 'monster', 'SPOS')];
  const putMap = (sb, things = THINGS_MAP) => {
    const p = join(sb.paths.runs, 'strg', 'strg04', 'map');
    mkdirSync(p, { recursive: true });
    writeFileSync(join(p, 'things.json'), JSON.stringify(things));
  };
  const gameFor = (sb, wad) => {
    mkdirSync(join(sb.paths.data, 'game', wad), { recursive: true });
    for (const f of ['weapons.json', 'kills.json', 'monsters.json']) copyFileSync(join(GAME_DIR, f), join(sb.paths.data, 'game', wad, f));
  };
  const balanceFor = sb => writeFileSync(join(sb.paths.runs, 'strg', 'balance.json'),
    JSON.stringify({ weapons: { 2: { name: 'boomstick' } }, ammo: { misl: { name: '40mm', worth: 10 } } }));
  // a map with nothing but things.json (no index, no runs), doom2 game data and a balance
  const bare = (t, { game = 'doom2' } = {}) => {
    const sb = withSandbox(t, {});
    putMap(sb); balanceFor(sb);
    if (game) gameFor(sb, game);
    return sb;
  };
  const MW = ['strg/strg04', 'map', 'weapons'];

  test('map weapons --json is { rows, gameData, ammo, monsters, notes }', (t) => {
    const sb = bare(t);
    const out = json(cli(sb, [...MW, '--json']));
    assertShape(out, { extras: ['ammo', 'gameData', 'monsters', 'notes'], gone: ['weapons'] }, 'map weapons');
  });

  test('map weapons --json: weapons with their engine numbers, ammo worth and caps, and this map\'s monsters with counts and advice', (t) => {
    const sb = bare(t);
    const d = json(cli(sb, [...MW, '--json']));
    assert.equal(d.gameData, 'doom2');
    assert.equal(d.ammo.misl.name, '40mm');
    assert.equal(d.ammo.misl.worth, 10);
    assert.equal(d.ammo.shell.worth, 4);
    assert.equal(d.ammo.clip.max, 200);
    const by = n => d.rows.find(w => w.weapon === n);
    assert.deepEqual([1, 2, 3].map(n => [by(n).weapon, by(n).name, by(n).ammoType]),
      [[1, 'pistol', 'clip'], [2, 'boomstick', 'shell'], [3, 'chaingun', 'clip']]);
    assert.deepEqual(by(2).engine, { ammo: 'shell', shots: 1, ammoPerAttack: 1, pellets: 7, ticsPerAttack: 37 });
    assert.deepEqual(by(3).engine, { ammo: 'clip', shots: 2, ammoPerAttack: 2, pellets: 1, ticsPerAttack: 8 });
    assert.deepEqual(d.monsters.map(m => [m.sprite, m.name, m.count, m.health, m.advice]),
      [['TROO', 'imp', 3, 60, 'doom2'], ['SPOS', 'shotgun guy', 2, 30, 'doom2']]);
    for (const m of d.monsters) assert.ok(m.use.length > 0 && m.use.every(u => u.weapon !== undefined && u.name && u.why), m.sprite);
    assert.ok(Array.isArray(d.notes));
  });

  test('map weapons text: a weapons table, the ammo worths and caps, and the map\'s monsters with health and count', (t) => {
    const sb = bare(t);
    const r = cli(sb, MW);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /^boomstick\b.*\b37\b/m);
    assert.match(r.stdout, /^chaingun\b/m);
    assert.match(r.stdout, /40mm.*\b10\b/);
    assert.match(r.stdout, /^imp\b.*\b60\b.*\b3\b/m);
    assert.match(r.stdout, /^shotgun guy\b.*\b30\b.*\b2\b/m);
    assert.doesNotMatch(r.stdout, /medikit/i);
  });

  test('map weapons has no measured column: no dps, attacks or damagePerAttack in the text or the JSON', (t) => {
    const sb = bare(t);
    const txt = cli(sb, MW);
    assert.equal(txt.code, 0, txt.stderr);
    assert.doesNotMatch(txt.stdout, /\bdps\b|attacks|dmg\/att|dmg\/ammo/);
    const d = json(cli(sb, [...MW, '--json']));
    assert.ok(d.rows.length > 0);
    for (const w of d.rows) for (const k of ['dps', 'attacks', 'damagePerAttack', 'damagePerAmmo', 'ticsPerAttack']) assert.ok(!(k in w), `${w.name}.${k}`);
    assert.ok(!('runs' in d));
  });

  test('map weapons works with no index.csv, no runs and no PB, and never reads a trace', (t) => {
    const sb = setup(t);
    putMap(sb); balanceFor(sb); gameFor(sb, 'doom2');
    const md = join(sb.paths.runs, 'strg', 'strg04');
    for (const f of ['0002.86_strg04m-00189', '0003.43_strg04m-00239', '0003.14_strg04m-00300', '0001.43_strg04-00400']) writeFileSync(join(md, 'runs', f, 'trace.csv'), 'garbage\n');
    rmSync(join(md, 'strg04m'), { recursive: true, force: true });
    assert.equal(json(cli(sb, [...MW, '--json'])).monsters[0].count, 3);
    rmSync(join(md, 'index.csv'));
    rmSync(join(md, 'runs'), { recursive: true, force: true });
    assert.equal(json(cli(sb, [...MW, '--json'])).monsters[0].count, 3);
  });

  test('map weapons works for a map where the user has no runs (only another player\'s)', (t) => {
    const sb = withSandbox(t, {});
    mapWithOthers(sb, { user: false });
    putMap(sb); balanceFor(sb); gameFor(sb, 'doom2');
    assert.deepEqual(json(cli(sb, [...MW, '--json'])).monsters.map(m => [m.sprite, m.count]), [['TROO', 3], ['SPOS', 2]]);
  });

  test('map weapons with no game data at all still answers from the balance (gameData null)', (t) => {
    const sb = bare(t, { game: null });
    const d = json(cli(sb, [...MW, '--json']));
    assert.equal(d.gameData, null);
    assert.equal(d.ammo.misl.worth, 10);
    assert.deepEqual(d.monsters.map(m => [m.sprite, m.count]), [['TROO', 3], ['SPOS', 2]]);
  });

  test('map weapons: a WAD with its own game data and no advice of its own shows the Doom II advice marked', (t) => {
    const sb = bare(t, { game: 'strg' });
    const d = json(cli(sb, [...MW, '--json']));
    assert.equal(d.gameData, 'strg');
    assert.equal(d.monsters.find(m => m.sprite === 'TROO').advice, 'doom2');
    const r = cli(sb, MW);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /^imp\b.*\[Doom II advice\]/m);
  });

  test('map weapons on a map with no map data is the no map data error', (t) => {
    const sb = bare(t);
    const r = cli(sb, ['strg/strg09', 'map', 'weapons']);
    assert.equal(r.code, 1);
    assert.match(r.stderr, /no map data/);
    assert.equal(r.stdout, '');
  });

  test('map weapons --owner is a usage error: the reference is map-level', (t) => {
    const sb = bare(t);
    const r = cli(sb, [...MW, '--owner', 'someplayer']);
    assert.equal(r.code, 1);
    assert.match(r.stderr, /--owner/);
    assert.doesNotMatch(r.stderr, /unknown command/);
    assert.equal(r.stdout, '');
  });

  // BL26: the sprite comes from things.json (written by prepare-map), not from a table in query.mjs
  const noSprite = n => n.includes('no sprite') || /no sprite/i.test(n);
  const withThings = (t, things) => {
    const sb = withSandbox(t, {});
    putMap(sb, things); balanceFor(sb); gameFor(sb, 'doom2');
    return sb;
  };
  const IMP = () => T(0, 3001, 'Imp', 'monster', 'TROO');

  test('map weapons counts a monster with a sprite the old table lacked (dog)', (t) => {
    const sb = withThings(t, [T(0, 888, 'Dog', 'monster', 'DOGS'), T(1, 888, 'Dog', 'monster', 'DOGS'), { ...IMP(), id: 2 }]);
    const d = json(cli(sb, [...MW, '--json']));
    assert.deepEqual(d.monsters.map(m => [m.sprite, m.count]), [['DOGS', 2], ['TROO', 1]]);
    const dog = d.monsters[0];
    assert.equal(dog.name, 'dog');
    assert.equal(dog.health, null);
    assert.deepEqual(dog.use, []);
    assert.equal(dog.advice, 'doom2');
  });

  test('map weapons takes the sprite from the row, not the type', (t) => {
    const sb = withThings(t, [T(0, 3001, 'Imp', 'monster', 'SPOS'), T(1, 9, 'Shotgun guy', 'monster', 'SPOS')]);
    const d = json(cli(sb, [...MW, '--json']));
    assert.deepEqual(d.monsters.map(m => [m.sprite, m.count]), [['SPOS', 2]]);
  });

  test('map weapons notes a placed monster that has no sprite and does not count it', (t) => {
    const sb = withThings(t, [IMP(), T(7, 3004, 'Zombieman', 'monster'), { ...T(8, 3004, 'Zombieman', 'monster'), sprite: null }]);
    const d = json(cli(sb, [...MW, '--json']));
    assert.deepEqual(d.monsters.map(m => [m.sprite, m.count]), [['TROO', 1]]);
    assert.ok(d.notes.some(n => /2 .*no sprite/i.test(n)), JSON.stringify(d.notes));
  });

  test('map weapons text prints the no-sprite note', (t) => {
    const sb = withThings(t, [IMP(), T(7, 3004, 'Zombieman', 'monster'), { ...T(8, 3004, 'Zombieman', 'monster'), sprite: null }]);
    const r = cli(sb, MW);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /^note: .*no sprite/m);
    assert.match(r.stdout, /^imp\b/m);
  });

  test('map weapons does not note rows that never spawn or are not monsters', (t) => {
    const sb = withThings(t, [IMP(), { ...T(9, 3004, 'Zombieman', 'monster'), spawns: false }, T(10, 2012, 'Medikit', 'health')]);
    const d = json(cli(sb, [...MW, '--json']));
    assert.ok(!d.notes.some(noSprite), JSON.stringify(d.notes));
    assert.deepEqual(d.monsters.map(m => [m.sprite, m.count]), [['TROO', 1]]);
  });

  test('map weapons has no note when every placed monster has a sprite', (t) => {
    const sb = bare(t);
    const d = json(cli(sb, [...MW, '--json']));
    assert.ok(!d.notes.some(noSprite), JSON.stringify(d.notes));
  });

  test('the hand-kept doomednum table is gone from query.mjs', () => {
    assert.doesNotMatch(readFileSync(CLI, 'utf8'), /MONSTER_SPRITE/);
  });

  test('map with no command lists weapons among its commands', (t) => {
    const sb = bare(t);
    const r = cli(sb, ['strg/strg04', 'map']);
    assert.equal(r.code, 1);
    assert.match(r.stderr, /map needs a command:.*\bweapons\b/);
  });

  test('run weapons <run> is the former flat weapons <run> (moved in AC14)', (t) => {
    const sb = setup(t);
    put239(sb, ammoTrace());
    const w = json(cli(sb, ['strg/strg04', 'run', 'weapons', '239', '--cat', 'm', '--json']));
    assert.deepEqual(w.runs, ['strg04m-00239']);
    assert.equal(w.rows[0].attacks, 1);
  });
});

// BL22 AC14: weapons split by scope: stats weapons (every run of the category), run weapons <run> (one run); map weapons is AC13's.
describe('query CLI: stats and run weapons (BL22 AC14)', () => {
  test('stats weapons with a run is a usage error pointing to run weapons', (t) => {
    const sb = setup(t); put239(sb, ammoTrace());
    const r = cli(sb, ['strg/strg04', 'stats', 'weapons', '239', '--cat', 'm']);
    assert.equal(r.code, 1);
    assert.ok(r.stderr.includes('run weapons'), r.stderr);
    assert.doesNotMatch(r.stderr, /unknown command/);
    assert.equal(r.stdout, '');
  });

  test('run weapons with no run is a usage error pointing to stats weapons', (t) => {
    const sb = setup(t); put239(sb, ammoTrace());
    const r = cli(sb, ['strg/strg04', 'run', 'weapons', '--cat', 'm']);
    assert.equal(r.code, 1);
    assert.ok(r.stderr.includes('stats weapons'), r.stderr);
    assert.doesNotMatch(r.stderr, /unknown command/);
    assert.equal(r.stdout, '');
  });

  test('the flat weapons (plain, with a run, with --owner) is a usage error saying it moved to map, stats and run weapons', (t) => {
    const sb = setup(t); put239(sb, ammoTrace());
    for (const rest of [[], ['239'], ['--owner', 'someplayer']]) {
      const r = cli(sb, ['strg/strg04', 'weapons', ...rest, '--cat', 'm']);
      assert.equal(r.code, 1, rest.join(' '));
      assert.match(r.stderr, /moved/);
      assert.ok(r.stderr.includes('map weapons'), r.stderr);
      assert.ok(r.stderr.includes('stats weapons'), r.stderr);
      assert.ok(r.stderr.includes('run weapons <run>'), r.stderr);
      assert.equal(r.stdout, '');
    }
  });

  test('stats weapons --owner someplayer works; run weapons someplayer/<run> works', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb, { ammo: true });
    const a = cli(sb, ['strg/strg04', 'stats', 'weapons', '--owner', 'someplayer', '--cat', 'm', '--json']);
    assert.equal(a.code, 0, a.stderr);
    assert.ok(Array.isArray(JSON.parse(a.stdout).rows));
    const b = cli(sb, ['strg/strg04', 'run', 'weapons', 'someplayer/st04m603', '--cat', 'm', '--json']);
    assert.equal(b.code, 0, b.stderr);
    assert.deepEqual(JSON.parse(b.stdout).runs, ['someplayer/st04m603']);
  });

  test('--owner on run weapons is a usage error saying a run is named <player>/<run>', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb, { ammo: true });
    const r = cli(sb, ['strg/strg04', 'run', 'weapons', 'st04m603', '--owner', 'someplayer', '--cat', 'm']);
    assert.equal(r.code, 1);
    assert.doesNotMatch(r.stderr, /unknown command/);
    assert.match(r.stderr, /--owner/);
    assert.match(r.stderr, /<player>\/<run>/);
  });

  test('stats with no command lists weapons; run with no command lists weapons', (t) => {
    const sb = setup(t);
    for (const group of ['stats', 'run']) {
      const r = cli(sb, ['strg/strg04', group, '--cat', 'm']);
      assert.equal(r.code, 1);
      const line = r.stderr.split(/\r?\n/).find(l => new RegExp(`^${group} needs a command`).test(l)) || '';
      assert.match(line, /\bweapons\b/, r.stderr);
    }
  });
});

// BL24 AC13: the table commands of the stats group print --json as { rows, ...extras } (the route-sandbox ones are in
// query-stats-json-shape.test.mjs). Each subtest builds its own sandbox: herding, bursts and weapons need different traces of 239.
describe('stats group --json shape (BL24 AC13)', () => {
  const regionGroups = sb => {
    const p = join(sb.paths.runs, 'strg', 'strg04', 'map', 'region-map.json');
    writeFileSync(p, JSON.stringify({ ...JSON.parse(readFileSync(p, 'utf8')),
      regionGroups: [{ name: 'outside', regions: ['yard'] }, { name: 'building', regions: ['hall', 'exit'] }] }));
  };
  const balance = sb => writeFileSync(join(sb.paths.runs, 'strg', 'balance.json'),
    JSON.stringify({ weapons: { 2: { name: 'boomstick' } }, ammo: { misl: { name: '40mm', worth: 10 } } }));
  const WEAPON_EXTRAS = ['runs', 'gameData', 'ammo', 'monsters', 'notes'];
  const weaponsSb = t => { const sb = setup(t); put239(sb, ammoTrace()); balance(sb); return sb; };

  test('stats cli --json: regions, bursts, groups, herding, weapons, brief are { rows, ...extras }', async (t) => {
    await t.test('stats regions', (t) => {
      const sb = setup(t); withRegions(sb);
      const out = json(cli(sb, ['strg/strg04', 'stats', 'regions', '--cat', 'm', '--json']));
      assertShape(out, { min: 3 }, 'stats regions');
      assert.deepEqual(out.rows.map(r => r.region), ['yard', 'hall', 'exit']);
    });

    await t.test('stats bursts', (t) => {
      const sb = setup(t);
      const out = json(cli(sb, ['strg/strg04', 'stats', 'bursts', '--cat', 'm', '--n', '3', '--json']));
      assertShape(out, {}, 'stats bursts');
      assert.equal(out.rows[0].best.run, 'strg04m-00239');
    });

    await t.test('stats groups', (t) => {
      const sb = setup(t); withRegions(sb); regionGroups(sb);
      const out = json(cli(sb, ['strg/strg04', 'stats', 'groups', '--cat', 'm', '--json']));
      assertShape(out, { gone: ['groups'] }, 'stats groups');
      for (const r of out.rows) assert.deepEqual(Object.keys(r).sort(), ['firstTic', 'group', 'run', 'tics', 'time', 'timeTics'], r.run);
    });

    await t.test('stats herding', (t) => {
      const sb = setup(t); withRegions(sb); withHerding(sb);
      const out = json(cli(sb, ['strg/strg04', 'stats', 'herding', '--cat', 'm', '--json']));
      assertShape(out, { extras: ['runs', 'regions'], gone: ['byRegion'] }, 'stats herding');
      const th = json(cli(sb, ['strg/strg04', 'stats', 'herding', '--things', '1,2', '--cat', 'm', '--json']));
      assertShape(th, { extras: ['runs', 'regions', 'things'], gone: ['byRegion'] }, 'stats herding --things');
    });

    await t.test('stats weapons', (t) => {
      const sb = weaponsSb(t);
      const out = json(cli(sb, ['strg/strg04', 'stats', 'weapons', '--cat', 'm', '--json']));
      assertShape(out, { extras: WEAPON_EXTRAS, gone: ['weapons'] }, 'stats weapons');
    });

    await t.test('run weapons (same shared shape)', (t) => {
      const sb = weaponsSb(t);
      const a = json(cli(sb, ['strg/strg04', 'run', 'weapons', '239', '--cat', 'm', '--json']));
      assertShape(a, { extras: WEAPON_EXTRAS, gone: ['weapons'] }, 'run weapons');
      const b = json(cli(sb, ['strg/strg04', 'stats', 'weapons', '--cat', 'm', '--json']));
      assert.deepEqual(Object.keys(a).sort(), Object.keys(b).sort());
    });

    await t.test('stats brief', (t) => {
      const sb = setup(t); withRegions(sb);
      const none = json(cli(sb, ['strg/strg04', 'stats', 'brief', '--json']));
      assertShape(none, { extras: ['cat'], gone: ['categories'] }, 'stats brief');
      assert.equal(none.cat, null);
      const m = none.rows.find(x => x.code === 'm');
      assert.deepEqual(Object.keys(m).sort(), ['attempts', 'code', 'finished', 'name', 'pb', 'pbRun']);
      const one = json(cli(sb, ['strg/strg04', 'stats', 'brief', '--cat', 'm', '--json']));
      assertShape(one, { extras: ['cat'], gone: ['categories'] }, 'stats brief --cat m');
      assert.equal(one.cat.code, 'm');
    });
  });

  test('stats weapons with no runs in the category is { rows: [] ... }', (t) => {
    // only another player has finished runs here, so the user's own list is empty
    const sb = withSandbox(t, {}); mapWithOthers(sb, { user: false });
    const out = json(cli(sb, ['strg/strg04', 'stats', 'weapons', '--cat', 'm', '--json']));
    assertShape(out, { min: 0, extras: WEAPON_EXTRAS });
    assert.deepEqual(out.rows, []);
    assert.deepEqual(out.runs, []);
  });
});

// BL24 AC14: the table commands of the run group print --json as { rows, ...extras } (run outline is in
// query-stats-json-shape.test.mjs and, with --weapons, query-fights.test.mjs). Each subtest builds its own sandbox.
describe('run group --json shape (BL24 AC14)', () => {
  const regionGroups = sb => {
    const p = join(sb.paths.runs, 'strg', 'strg04', 'map', 'region-map.json');
    writeFileSync(p, JSON.stringify({ ...JSON.parse(readFileSync(p, 'utf8')),
      regionGroups: [{ name: 'outside', regions: ['yard'] }, { name: 'building', regions: ['hall', 'exit'] }] }));
  };
  const withBal = sb => writeFileSync(join(sb.paths.runs, 'strg', 'balance.json'),
    JSON.stringify({ weapons: { 2: { name: 'boomstick' } }, ammo: { misl: { name: '40mm', worth: 10 } } }));
  const regionsSb = t => { const sb = setup(t); withRegions(sb); regionGroups(sb); return sb; };
  const run = (sb, ...args) => json(cli(sb, ['strg/strg04', 'run', ...args, '--cat', 'm', '--json']));

  test('run group --json: every table command is { rows, ...extras } and the old names are gone', async (t) => {
    await t.test('run milestones', (t) => {
      const out = run(regionsSb(t), 'milestones', '239');
      assertShape(out, { min: 4 }, 'run milestones');
      assert.deepEqual(out.rows.map(m => m.id), ['tag:3', 'tag:4', 'line:12', 'exit']);
      assert.equal(out.rows[0].region, 'hall');
    });

    await t.test('run compare (milestones)', (t) => {
      const out = run(setup(t), 'compare', '239', 'pb');
      assertShape(out, { extras: ['a', 'b', 'total'], gone: ['segments'], min: 4 }, 'run compare');
      assert.deepEqual(out.a, { name: 'strg04m-00239' });
      assert.deepEqual(out.b, { name: 'strg04m-00189' });
      assert.deepEqual(out.total, { aTics: 120, bTics: 100, deltaTics: -20 });
    });

    await t.test('run compare --by regions', (t) => {
      const out = run(regionsSb(t), 'compare', '239', 'pb', '--by', 'regions');
      assertShape(out, { extras: ['total'], gone: ['segments', 'a', 'b'], min: 3 }, 'run compare --by regions');
      assert.deepEqual(out.rows.map(s => [s.from, s.to]), [['start', 'yard'], ['yard', 'hall'], ['hall', 'exit']]);
      assert.ok('ammoSpent' in out.rows[0].a, 'rows[0].a has ammoSpent');
    });

    await t.test('run pickups', (t) => {
      const out = run(setup(t), 'pickups', '239');
      assertShape(out, { gone: ['onlyRun', 'onlyPb'] }, 'run pickups');
      assert.equal(out.rows.length, 1);
      assert.equal(out.rows[0].who, 'strg04m-00189');
      assert.equal(out.rows[0].thing, 'MEDI');
      assert.equal(out.rows[0].placed, true);
    });

    await t.test('run sectors', (t) => {
      const out = run(regionsSb(t), 'sectors', '239', 'pb');
      assertShape(out, { min: 3 }, 'run sectors');
      assert.deepEqual(out.rows.map(r => r.sector), [1, 2, 3]);
    });

    await t.test('run route', (t) => {
      const out = run(regionsSb(t), 'route', '239');
      assertShape(out, { min: 3 }, 'run route');
      assert.deepEqual(out.rows.map(r => r.region), ['yard', 'hall', 'exit']);
    });

    await t.test('run ammo', (t) => {
      const sb = regionsSb(t); put239(sb, ammoTrace());
      const out = run(sb, 'ammo', '239');
      assertShape(out, { extras: ['run', 'labels', 'total'], gone: ['visits'], min: 3 }, 'run ammo');
      assert.equal(out.run, 'strg04m-00239');
      assert.deepEqual(out.rows.map(v => v.region), ['yard', 'hall', 'exit']);
    });

    await t.test('run herding', (t) => {
      const sb = regionsSb(t); withHerding(sb);
      const out = run(sb, 'herding', '189');
      assertShape(out, { extras: ['run', 'time', 'params', 'summary', 'strayKills'], gone: ['fights'] }, 'run herding');
      assert.equal(out.rows.length, 1);
      assert.equal(out.rows[0].region, 'exit');
    });

    await t.test('run herding, no big fight', (t) => {
      const sb = regionsSb(t); withHerding(sb);
      const out = run(sb, 'herding', '239');
      assertShape(out, { extras: ['run', 'time', 'params', 'summary', 'strayKills'], gone: ['fights'] }, 'run herding 239');
      assert.equal(out.rows[0].strays, 0);
    });

    await t.test('run groups', (t) => {
      const out = run(regionsSb(t), 'groups', '239');
      assertShape(out, { min: 2 }, 'run groups');
      assert.deepEqual(out.rows.map(r => r.group), ['outside', 'building']);
      assert.deepEqual(Object.keys(out.rows[0]).sort(), ['enterTic', 'group', 'leaveTic', 'tics']);
    });

    await t.test('run weapons (pin)', (t) => {
      const sb = setup(t); put239(sb, ammoTrace()); withBal(sb);
      const out = run(sb, 'weapons', '239');
      assertShape(out, { extras: ['runs', 'gameData', 'ammo', 'monsters', 'notes'], gone: ['weapons'] }, 'run weapons');
    });
  });
});

// BL24 AC15 (F2): `region` is the region id (what regions.at() returns, the `id` of `map regions`), `regionName` the display
// name, on every command that prints a region. A sector in two regions has region null and the names joined in regionName.
describe('region and regionName on every command (BL24 AC15)', () => {
  const REGION_NAMES = { yard: 'front yard', hall: 'main hall', exit: 'exit room' };
  // every name differs from its id (the exit room's too), so an id / name mix-up cannot pass
  const names = sb => {
    const p = join(sb.paths.runs, 'strg', 'strg04', 'map', 'region-map.json');
    const rm = JSON.parse(readFileSync(p, 'utf8'));
    rm.regions = rm.regions.map(r => ({ ...r, name: REGION_NAMES[r.id] }));
    rm.sectorRegions = { 1: ['yard'], 2: ['hall'], 3: ['exit'], 5: ['hall', 'exit'] };
    writeFileSync(p, JSON.stringify(rm));
  };
  const thingAt = (id, x, y, type, name, category, sector) => ({ id, x, y, type, name, category, sector, spawns: true });
  const placed = sb => {
    const md = join(sb.paths.runs, 'strg', 'strg04', 'map');
    writeFileSync(join(md, 'things.json'), JSON.stringify([
      thingAt(1, 64, 32, 2012, 'Medikit', 'health', 1),
      thingAt(2, 200, 40, 2007, 'Clip', 'ammo', 2),
      thingAt(3, 330, 40, 2018, 'Green armor', 'armor', 3),
      thingAt(4, 40, 100, 2007, 'Clip', 'ammo', 4),
      thingAt(5, 90, 100, 2007, 'Clip', 'ammo', 5),
    ]));
    writeFileSync(join(md, 'sectors.json'), JSON.stringify([0, 1, 2, 3, 4, 5].map(id => ({ id, secret: false }))));
  };
  const regionSb = (t, { ammo = false } = {}) => {
    const sb = setup(t); withRegions(sb); names(sb); placed(sb); withAttempts(sb);
    if (ammo) put239(sb, ammoTrace());
    return sb;
  };
  const mapLevel = args => args[0] === 'map' && (args[1] === 'regions' || args[1] === 'pickups'); // these take no --cat
  const q = (sb, args, flag) => cli(sb, ['strg/strg04', ...args, ...(mapLevel(args) ? [] : ['--cat', 'm']), ...(flag ? [flag] : [])]);
  const idName = sb => new Map(json(q(sb, ['map', 'regions'], '--json')).rows.map(r => [r.id, r.name]));
  const sortKey = r => `${r.regionName}|${r.kind}`;

  const ENTRIES = [
    { label: 'map pickups (rows)', args: ['map', 'pickups'], min: 3 },
    { label: 'map pickups (items)', args: ['map', 'pickups'], part: 'items', min: 3 },
    { label: 'stats pickups', args: ['stats', 'pickups'], min: 3 },
    { label: 'run milestones', args: ['run', 'milestones', '239'], min: 4 },
    { label: 'run sectors', args: ['run', 'sectors', '239', 'pb'], min: 3 },
    { label: 'stats bursts', args: ['stats', 'bursts', '--n', '3'], min: 1 },
    { label: 'run pickups', args: ['run', 'pickups', '239'], min: 1 },
    { label: 'stats regions', args: ['stats', 'regions'], min: 3, noName: true },
    { label: 'stats ammo', args: ['stats', 'ammo'], ammo: true, min: 1, noName: true },
    { label: 'map deaths', args: ['map', 'deaths'], min: 2, noName: true },
    { label: 'run route', args: ['run', 'route', '239'], min: 3, noName: true },
    { label: 'run ammo', args: ['run', 'ammo', '239'], ammo: true, min: 3, noName: true },
  ];

  test('the oracle: map regions lists the ids with the fixture names', (t) => {
    const sb = regionSb(t);
    assert.deepEqual(Object.fromEntries(idName(sb)), REGION_NAMES);
  });

  test('every command that prints a region has region (id or null) and regionName (its name), in JSON and CSV', async (t) => {
    for (const e of ENTRIES) {
      await t.test(`${e.label} --json`, (t) => {
        const sb = regionSb(t, { ammo: e.ammo });
        const ids = idName(sb);
        const out = json(q(sb, e.args, '--json'));
        const rows = out[e.part ?? 'rows'];
        assert.ok(rows.length > 0, 'no rows');
        let withRegion = 0;
        for (const r of rows) {
          if (!('region' in r)) { assert.equal(e.label, 'run route', `row without region: ${JSON.stringify(r)}`); continue; }
          assert.ok('regionName' in r, `no regionName in ${JSON.stringify(r)}`);
          if (r.region === null) {
            assert.ok(r.regionName === null || r.regionName.includes(' / '), `region null but regionName ${r.regionName}`);
          } else {
            withRegion++;
            assert.ok(ids.has(r.region), `region '${r.region}' is not an id of map regions`);
            assert.equal(r.regionName, ids.get(r.region));
          }
          if (e.noName) assert.ok(!('name' in r), `row still has name: ${JSON.stringify(r)}`);
        }
        assert.ok(withRegion >= e.min, `${withRegion} rows with a region, expected at least ${e.min}`);
      });

      await t.test(`${e.label} --csv`, (t) => {
        const sb = regionSb(t, { ammo: e.ammo });
        const ids = idName(sb);
        const r = q(sb, e.args, '--csv');
        assert.equal(r.code, 0, r.stderr);
        const rows = parseCsv(r.stdout);
        assert.ok(rows.length > 0, 'no rows');
        const header = Object.keys(rows[0]);
        assert.ok(header.includes('region'), `header ${header}`);
        assert.ok(header.includes('regionName'), `header ${header}`);
        assert.equal(header.indexOf('regionName'), header.indexOf('region') + 1, `header ${header}`);
        let withRegion = 0;
        for (const row of rows) {
          if (row.region === '') continue;
          withRegion++;
          assert.ok(ids.has(row.region), `region '${row.region}' is not an id of map regions`);
          assert.equal(row.regionName, ids.get(row.region));
        }
        assert.ok(withRegion >= e.min, `${withRegion} rows with a region, expected at least ${e.min}`);
      });
    }
  });

  test('map pickups: region is the id and regionName the name; a sector in two regions has region null and the names joined; no region has both null', (t) => {
    const sb = regionSb(t);
    const out = json(q(sb, ['map', 'pickups'], '--json'));
    const expected = [
      { region: 'exit', regionName: 'exit room', kind: 'armor', count: 1, secret: 0 },
      { region: 'yard', regionName: 'front yard', kind: 'health', count: 1, secret: 0 },
      { region: 'hall', regionName: 'main hall', kind: 'ammo', count: 1, secret: 0 },
      { region: null, regionName: 'main hall / exit room', kind: 'ammo', count: 1, secret: 0 },
      { region: null, regionName: null, kind: 'ammo', count: 1, secret: 0 },
    ];
    assert.deepEqual([...out.rows].sort((a, b) => sortKey(a).localeCompare(sortKey(b))), expected.sort((a, b) => sortKey(a).localeCompare(sortKey(b))));
    const by = id => out.items.find(i => i.id === id);
    assert.equal(by(5).region, null);
    assert.equal(by(5).regionName, 'main hall / exit room');
    assert.equal(by(4).region, null);
    assert.equal(by(4).regionName, null);
    assert.equal(by(3).region, 'exit');
    assert.equal(by(3).regionName, 'exit room');
    for (const i of out.items) assert.deepEqual(Object.keys(i).sort(), ['id', 'name', 'kind', 'x', 'y', 'region', 'regionName', 'regions', 'secret'].sort());
  });

  test('map pickups --csv header and empty cells', (t) => {
    const sb = regionSb(t);
    const lines = q(sb, ['map', 'pickups'], '--csv').stdout.split(/\r?\n/).filter(l => l.trim());
    assert.equal(lines[0], 'region,regionName,kind,count,secret');
    assert.ok(lines.includes('exit,exit room,armor,1,0'), lines.join('\n'));
    assert.ok(lines.includes(',main hall / exit room,ammo,1,0'), lines.join('\n'));
    assert.ok(lines.includes(',,ammo,1,0'), lines.join('\n'));
  });

  test('map pickups text still shows names (pin)', (t) => {
    const sb = regionSb(t);
    const lines = q(sb, ['map', 'pickups']).stdout.split(/\r?\n/).filter(l => l.trim());
    assert.ok(lines.some(l => /^front yard\s+health\s+1\s+0$/.test(l)), lines.join('\n'));
    assert.ok(lines.some(l => /^main hall \/ exit room\s+ammo/.test(l)), lines.join('\n'));
    assert.ok(lines.some(l => /^-\s+ammo\s+1\s+0$/.test(l)), lines.join('\n'));
    assert.ok(!lines.some(l => /^yard\s/.test(l)), 'the region id is not a column');
  });

  test('stats pickups: region id and regionName; name stays the pickup\'s', (t) => {
    const sb = regionSb(t);
    const rows = json(q(sb, ['stats', 'pickups'], '--json')).rows;
    const by = id => rows.find(i => i.id === id);
    assert.equal(by(1).name, 'Medikit');
    assert.equal(by(1).region, 'yard');
    assert.equal(by(1).regionName, 'front yard');
    assert.equal(by(5).region, null);
    assert.equal(by(5).regionName, 'main hall / exit room');
    assert.equal(by(4).region, null);
    assert.equal(by(4).regionName, null);
    const header = q(sb, ['stats', 'pickups']).stdout.split(/\r?\n/).find(l => l.trim());
    assert.match(header, /^id\s+name\s+kind\s+region\s+secret\s+took\s+median$/);
  });

  test('stats regions row has no name key; map deaths and run route likewise (exact rows)', (t) => {
    const sb = regionSb(t);
    const exit = json(q(sb, ['stats', 'regions'], '--json')).rows.find(r => r.region === 'exit');
    assert.equal(exit.regionName, 'exit room');
    assert.ok(!('name' in exit));
    assert.deepEqual(json(q(sb, ['run', 'route', '239'], '--json')).rows.find(r => r.region === 'exit'),
      { region: 'exit', regionName: 'exit room', enterTic: 70, tics: 51 });
    assert.deepEqual(json(q(sb, ['map', 'deaths'], '--json')).rows[0],
      { region: 'hall', regionName: 'main hall', attempts: 2, deaths: 2, resets: 0, killers: [{ killer: 'SKEL', n: 2 }], medianEndTic: 600 });
  });

  test('without regions the commands carry neither region nor regionName (pin)', (t) => {
    const sb = setup(t);
    for (const args of [['run', 'milestones', '239'], ['run', 'sectors', '239', 'pb'], ['run', 'pickups', '239'], ['stats', 'bursts', '--n', '3']]) {
      const rows = json(q(sb, args, '--json')).rows;
      assert.ok(rows.length > 0, args.join(' '));
      for (const r of rows) {
        assert.ok(!('region' in r), `${args.join(' ')}: ${JSON.stringify(r)}`);
        assert.ok(!('regionName' in r), `${args.join(' ')}: ${JSON.stringify(r)}`);
      }
    }
  });

  // BL24 AC22: golden strings captured from the code before out() lost its hidden regionName -> region rewrite
  test('run milestones, stats bursts and run pickups text show the region name in the region column', (t) => {
    const sb = regionSb(t);
    const GOLDEN = [
      [['run', 'milestones', '239'], "tic  time     id       region     label\n30   0:00.86  tag:3    main hall  S1 Floor lower to lowest adjacent (tag 3, line 10)\n70   0:02.00  tag:4    exit room  S1 Door open stay (tag 4, line 11)\n120  0:03.43  line:12  exit room  S1 Exit level (line 12)\n120  0:03.43  exit     exit room  exit\n"],
      [['stats', 'bursts', '--n', '3'], "section         region      run            start    best  pb    gain  things\nstart -> tag:3  front yard  strg04m-00239  0:00.29  0.06  0.11  0.06  imp\n"],
      [['run', 'pickups', '239'], "who            name  thing  tx  ty  at       region      section         runS  pbS\nstrg04m-00189  MEDI  MEDI   64  32  0:00.14  front yard  start -> tag:3  0.86  0.57\n"],
    ];
    for (const [args, golden] of GOLDEN) {
      const r = q(sb, args);
      assert.equal(r.code, 0, r.stderr);
      assert.equal(r.stdout, golden, args.join(' '));
    }
  });

  test('out has no region-name rewrite and the three callers pass their text', () => {
    const src = readFileSync(CLI, 'utf8').split('\n');
    const start = src.findIndex(l => /^\s*const out = \(/.test(l));
    assert.ok(start >= 0, 'const out not found');
    let end = start + 1;
    while (end < src.length && !/^\s*};?\s*$/.test(src[end])) end++;
    const body = src.slice(start, end).join('\n');
    assert.doesNotMatch(body, /'regionName' in r \? \{ \.\.\.r, region: r\.regionName \}/, 'out still rewrites regionName');
    assert.match(src[end - 1].trim(), /^else console\.log\(table\(rows, cols\)\)/, 'last text line of out');
  });

  test('text tables keep the names (pin)', (t) => {
    const sb = regionSb(t);
    const cases = [
      [['run', 'milestones', '239'], [/main hall/, /exit room/]],
      [['run', 'sectors', '239', 'pb'], [/main hall/, /exit room/]],
      [['stats', 'regions'], [/main hall/, /exit room/]],
      [['map', 'deaths'], [/main hall/, /front yard/]],
      [['run', 'route', '239'], [/main hall/, /exit room/]],
    ];
    for (const [args, wanted] of cases) {
      const r = q(sb, args);
      assert.equal(r.code, 0, r.stderr);
      for (const re of wanted) assert.match(r.stdout, re, args.join(' '));
      assert.ok(!/(^|\s)hall(\s|$)/m.test(r.stdout.replaceAll('main hall', '')), `${args.join(' ')} prints the id hall`);
    }
  });
});

describe('query CLI: stats brief reports unnamed units (BL28 AC3)', () => {
  test('stats brief --cat m lists them in text and cat.unnamedUnits in JSON', (t) => {
    const sb = withSandbox(t, {}); mapWithOthers(sb);
    const r = cli(sb, ['strg/strg04', 'stats', 'brief', '--cat', 'm']);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /^- \d+ units? without a name: .*exit\+line:12\+tag:4/m);
    const j = json(cli(sb, ['strg/strg04', 'stats', 'brief', '--cat', 'm', '--json']));
    assert.deepEqual(Object.keys(j).sort(), ['cat', 'rows']);
    assert.ok(Array.isArray(j.cat.unnamedUnits), JSON.stringify(j.cat.unnamedUnits));
    const row = j.cat.unnamedUnits.find(x => x.unit === 'exit+line:12+tag:4');
    assert.ok(row, JSON.stringify(j.cat.unnamedUnits));
    assert.ok(row.routes.includes('record'));
  });
});

// BR3 coverage: regions that do not fit the map, runs outside every region
describe('scripts/query.mjs region edge cases (BR3 coverage)', () => {
  test('a region-map.json that no longer matches the map warns once and the command goes on without regions', (t) => {
    const sb = setup(t);
    withRegions(sb);
    const p = join(sb.paths.runs, 'strg', 'strg04', 'map', 'region-map.json');
    const rm = JSON.parse(readFileSync(p, 'utf8'));
    writeFileSync(p, JSON.stringify({ ...rm, areaRegion: ['yard'] }));
    const r = cli(sb, ['strg/strg04', 'run', 'milestones', '239', '--cat', 'm', '--json']);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stderr, /warning: region-map\.json does not match the map \(run scripts\/regions\.mjs again\); regions not used/);
  });

  test('a run that spends time in no region points at regions.mjs --check-runs', (t) => {
    const sb = setup(t);
    withRegions(sb);
    const rows = Array.from({ length: 30 }, (_, i) => ({ tic: i, sector: 99 }));
    writeFileSync(join(sb.paths.runs, 'strg', 'strg04', 'runs', '0002.86_strg04m-00189', 'trace.csv'),
      trace([...rows, { tic: 30, type: 'exit', sector: 99, detail: 'secret=0' }]));
    const r = cli(sb, ['strg/strg04', 'stats', 'regions', '--cat', 'm']);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stderr, /note: 1 run entered areas outside every region \(strg04m-00189\): node scripts\/regions\.mjs strg\/strg04 --check-runs/);
  });
});

describe('map brief: what each key opens (BR3 coverage)', () => {
  test('a key on the map is listed with its region and what cannot be reached without it', (t) => {
    const sb = setup(t);
    withRegions(sb);
    const things = [
      { id: 0, x: 64, y: 64, type: 1, name: 'Player 1 start', sector: 0 },
      { id: 1, x: 200, y: 64, type: 13, name: 'Red keycard', category: 'key', key: 'red', sector: 1 },
    ];
    writeFileSync(join(sb.paths.runs, 'strg', 'strg04', 'map', 'things.json'), JSON.stringify(things));
    const r = cli(sb, ['strg/strg04', 'map', 'brief', '--json']);
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout).map.keys, [{ key: 'red', region: 'yard', needed: [] }]);
  });
});
