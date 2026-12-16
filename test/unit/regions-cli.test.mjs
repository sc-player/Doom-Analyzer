// BL5 AC6: the CLI scripts/regions.mjs <map path>, run as a child process against a sandbox data dir holding one prepared
// map (data/runs/strg/strg04/map/{map,lines,things,sectors}.json). Writes data/runs/strg/strg04/regions.json (created when missing,
// otherwise only appended to), map/region-map.json and map/regions.html.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

import { withSandbox } from '../helpers/sandbox.mjs';

const CLI = fileURLToPath(new URL('../../scripts/regions.mjs', import.meta.url));

// sectors 0..3 in a row (512 x 128 rooms, each 32 lower than the last: one-way drops divide them); start in 0, a shotgun in 3, an S1 switch on the wall 1|2 (front 1)
function mapFiles({ closet = false } = {}) {
  const vertices = [], lines = [];
  const v = (x, y) => { const i = vertices.findIndex(p => p.x === x && p.y === y); if (i >= 0) return i; vertices.push({ x, y }); return vertices.length - 1; };
  let id = 0;
  const n = closet ? 5 : 4; // closet: sector 4 behind an impassable wall
  for (let i = 0; i < n; i++) {
    const x0 = 512 * i, x1 = x0 + 512;
    lines.push({ id: id++, v1: v(x0, 0), v2: v(x1, 0), flags: 1, special: 0, tag: 0, frontSector: i, backSector: null });
    lines.push({ id: id++, v1: v(x1, 128), v2: v(x0, 128), flags: 1, special: 0, tag: 0, frontSector: i, backSector: null });
    if (i === 0) lines.push({ id: id++, v1: v(0, 128), v2: v(0, 0), flags: 1, special: 0, tag: 0, frontSector: 0, backSector: null });
    if (i === n - 1) lines.push({ id: id++, v1: v(x1, 0), v2: v(x1, 128), flags: 1, special: 0, tag: 0, frontSector: i, backSector: null });
  }
  for (let i = 0; i + 1 < n; i++) {
    lines.push({ id: 100 + i, v1: v(512 * (i + 1), 0), v2: v(512 * (i + 1), 128), flags: i === 3 ? 1 : 4, special: i === 1 ? 103 : 0, tag: i === 1 ? 7 : 0,
      frontSector: i, backSector: i + 1 });
  }
  const sectors = Array.from({ length: n }, (_, i) => ({ id: i, floor: i < 4 ? -32 * i : 0, ceiling: 128, floorTex: 'F', ceilingTex: 'F', light: 160,
    special: 0, tag: 0, secret: false, damaging: false }));
  const special = [{ id: 101, special: 103, tag: 7, trigger: 'S1', category: 'door', action: 'Door open stay', key: null,
    monstersOnly: false, frontSector: 1, backSector: 2, secretLine: false, affects: [] }];
  const things = [
    { id: 0, x: 64, y: 64, type: 1, name: 'Player 1 start', category: 'marker', spawns: true, sector: 0 },
    { id: 1, x: 1800, y: 64, type: 2001, name: 'Shotgun', category: 'weapon', spawns: true, sector: 3 },
    { id: 2, x: 700, y: 64, type: 3001, name: 'Imp', category: 'monster', spawns: true, sector: 1 },
  ];
  return { 'map.json': { map: 'MAP04', vertices, lines, sectors }, 'lines.json': special, 'things.json': things, 'sectors.json': sectors };
}

function setup(t, opts) {
  const sb = withSandbox(t, {});
  const md = join(sb.paths.runs, 'strg', 'strg04');
  mkdirSync(join(md, 'map'), { recursive: true });
  for (const [f, o] of Object.entries(mapFiles(opts))) writeFileSync(join(md, 'map', f), JSON.stringify(o));
  return { sb, md, rj: join(md, 'regions.json') };
}
const cli = (sb, args) => {
  const r = spawnSync(process.execPath, [CLI, ...args], { cwd: sb.root, env: { ...process.env, ...sb.env }, encoding: 'utf8', timeout: 30000 });
  return { code: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
};
const readJson = p => JSON.parse(readFileSync(p, 'utf8'));
// the fixture's rooms level, divided where they meet (regions.json cuts; the other auto seeds are appended by the CLI)
const LEVEL_CUTS = { seeds: [], cuts: [[0, 1], [1, 2], [2, 3]] };

describe('scripts/regions.mjs (BL5 AC6)', () => {
  test('creates regions.json from the auto seeds and writes region-map.json', (t) => {
    const { sb, md, rj } = setup(t);
    const r = cli(sb, ['strg/strg04']);
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual(readJson(rj), { seeds: [{ id: 'start', name: 'start' }, { id: 'weapon:1', name: 'shotgun' },
      { id: 's1:101', name: 'S1 door open stay (tag 7)' }], exclude: [], sectors: {} });
    const rm = readJson(join(md, 'map', 'region-map.json'));
    assert.deepEqual(rm.regions.map(x => [x.id, x.name, x.sectors, x.monsters]),
      [['start', 'start', [0], 0], ['s1:101', 'S1 door open stay (tag 7)', [1], 1], ['section:2', 'unnamed 1', [2], 0],
        ['weapon:1', 'shotgun', [3], 0]]);
    // each room is its own section (each one 32 below the last: drops cut); sector 2 has no landmark
    assert.deepEqual(rm.sectorRegions, { 0: ['start'], 1: ['s1:101'], 2: ['section:2'], 3: ['weapon:1'] });
    assert.deepEqual(rm.areaRegion, ['start', 's1:101', 'section:2', 'weapon:1']);
    assert.ok(Array.isArray(rm.triggers));
    assert.match(r.stdout, /4 regions \(1 unnamed\)/);
    assert.match(r.stdout, /created .*regions\.json/);
  });

  test('regions.html draws the map as SVG with every region name', (t) => {
    const { sb, md } = setup(t);
    assert.equal(cli(sb, ['strg/strg04']).code, 0);
    const html = readFileSync(join(md, 'map', 'regions.html'), 'utf8');
    assert.match(html, /<svg[^>]*viewBox=/);
    for (const name of ['start', 'shotgun', 'S1 door open stay (tag 7)']) assert.ok(html.includes(name), name);
  });

  test('regions.html: hovering a region lights it up; clicking it goes to its name (user, 2026-12-05)', (t) => {
    const { sb, md } = setup(t);
    assert.equal(cli(sb, ['strg/strg04']).code, 0);
    const html = readFileSync(join(md, 'map', 'regions.html'), 'utf8');
    assert.ok(html.includes("svg.addEventListener('pointerover'"), 'hover handler on the map');
    assert.ok(html.includes("svg.addEventListener('click'"), 'click handler on the map');
    assert.ok(html.includes('scrollIntoView'), 'clicking scrolls to the name');
    assert.match(html, /path\.f \{[^}]*cursor: pointer/);
  });

  test('an edited regions.json is used and left as it is; names and pins show in region-map.json', (t) => {
    const { sb, md, rj } = setup(t);
    const mine = { seeds: [{ id: 's1:101', name: 'button' }, { id: 'start', name: 'yard' }, { id: 'weapon:1', name: 'shotgun' }],
      exclude: [], sectors: { 2: 'weapon:1' } };
    const text = JSON.stringify(mine, null, 2) + '\n';
    writeFileSync(rj, text);
    const r = cli(sb, ['strg/strg04']);
    assert.equal(r.code, 0, r.stderr);
    assert.equal(readFileSync(rj, 'utf8'), text);
    const rm = readJson(join(md, 'map', 'region-map.json'));
    assert.deepEqual(rm.areaRegion, ['start', 's1:101', 'weapon:1', 'weapon:1']);
    // regions are listed in map order (lowest area first); the pinned sector 2 left 'unnamed 1' empty, so it is gone
    assert.deepEqual(rm.regions.map(x => x.name), ['yard', 'button', 'shotgun']);
  });

  test('warnings go to stderr; new auto seeds are written back to regions.json', (t) => {
    const { sb, rj } = setup(t);
    writeFileSync(rj, JSON.stringify({ seeds: [{ id: 'start', name: 'start' }, { id: 'weapon:9', name: 'gone' }], exclude: ['s1:101'], sectors: {} }));
    const r = cli(sb, ['strg/strg04']);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stderr, /warning: seed weapon:9: not on this map/);
    assert.match(r.stderr, /warning: new seed weapon:1 \(shotgun\) added/);
    assert.deepEqual(readJson(rj).seeds.map(s => s.id), ['start', 'weapon:9', 'weapon:1']);
  });

  test('a regions.json that is not valid JSON stops with an error and is not touched', (t) => {
    const { sb, md, rj } = setup(t);
    writeFileSync(rj, '{ "seeds": [ oops');
    const before = statSync(rj).mtimeMs;
    const r = cli(sb, ['strg/strg04']);
    assert.equal(r.code, 1);
    assert.match(r.stderr, /regions\.json/);
    assert.equal(readFileSync(rj, 'utf8'), '{ "seeds": [ oops');
    assert.equal(statSync(rj).mtimeMs, before);
    assert.equal(existsSync(join(md, 'map', 'region-map.json')), false);
  });

  test('usage: a map path is required; a map without prepared data is an error', (t) => {
    const { sb } = setup(t);
    assert.equal(cli(sb, []).code, 1);
    const r = cli(sb, ['strg/strg09']);
    assert.equal(r.code, 1);
    assert.match(r.stderr, /no prepared map/);
  });
});

describe('scripts/regions.mjs: playable areas (BL5 follow-up)', () => {
  const trace = rows => ['tic,type,x,y,z,angle,speed,sector,health,armor,weapon,kills,items,secrets,fwd,side,turn,buttons,detail',
    ...rows.map(([tic, x, s]) => `${tic},tic,${x}.00,64.00,0.00,0.00,0.000,${s},100,0,1,0,0,0,0,0,0,0,`), ''].join('\n');

  test('an area the player cannot reach from the start gets no region', (t) => {
    const { sb, md } = setup(t, { closet: true });
    const r = cli(sb, ['strg/strg04']);
    assert.equal(r.code, 0, r.stderr);
    const rm = readJson(join(md, 'map', 'region-map.json'));
    assert.equal(rm.areaRegion[4], null);
    assert.deepEqual(rm.clipped, [4]);
    assert.match(r.stdout, /1 area clipped/);
  });

  // user, 2026-12-06: regions come from the map alone; checking them against runs is a side command
  const withRuns = md => {
    mkdirSync(join(md, 'runs', '0001.00_strg04m-00001'), { recursive: true });
    writeFileSync(join(md, 'runs', '0001.00_strg04m-00001', 'trace.csv'), trace([[0, 100, 0], [1, 2200, 4]]));
    mkdirSync(join(md, 'attempts'), { recursive: true });
    writeFileSync(join(md, 'attempts', 'strg04m-00002.csv.gz'), gzipSync(trace([[0, 100, 0], [7, 2300, 4], [8, 2300, 4]])));
    writeFileSync(join(md, 'attempts', 'strg04m-00003.csv.gz'), gzipSync(trace([[0, 100, 0], [5, 600, 1]])));
  };

  test('regions come from the map alone: an area a run entered stays clipped', (t) => {
    const { sb, md } = setup(t, { closet: true });
    withRuns(md);
    const r = cli(sb, ['strg/strg04']);
    assert.equal(r.code, 0, r.stderr);
    const rm = readJson(join(md, 'map', 'region-map.json'));
    assert.equal(rm.areaRegion[4], null);
    assert.equal(rm.fromRuns, undefined);
    assert.doesNotMatch(r.stdout, /from runs/);
  });

  test('--check-runs lists the unreachable areas runs and attempts entered, and writes nothing', (t) => {
    const { sb, md, rj } = setup(t, { closet: true });
    assert.equal(cli(sb, ['strg/strg04']).code, 0);
    withRuns(md);
    const before = [rj, join(md, 'map', 'region-map.json')].map(p => readFileSync(p, 'utf8'));
    const r = cli(sb, ['strg/strg04', '--check-runs']);
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual([rj, join(md, 'map', 'region-map.json')].map(p => readFileSync(p, 'utf8')), before);
    assert.match(r.stdout, /3 runs checked \(1 finished, 2 attempts\)/);
    assert.match(r.stdout, /area 4 \(sector 4\): 2 runs: strg04m-00001 at tic 1, strg04m-00002 at tic 7/);
    assert.doesNotMatch(r.stdout, /strg04m-00003/);
  });

  test("--check-runs lists a player's run and attempt that enter an unreachable area, labelled with the owner", (t) => {
    const { sb, md, rj } = setup(t, { closet: true });
    assert.equal(cli(sb, ['strg/strg04']).code, 0);
    withRuns(md);
    const pRun = 'player4_0001.00_strg04m-00004';
    mkdirSync(join(md, 'runs', pRun), { recursive: true });
    writeFileSync(join(md, 'runs', pRun, 'trace.csv'), trace([[0, 100, 0], [3, 2300, 4]]));
    mkdirSync(join(md, 'attempts', 'player4'), { recursive: true });
    writeFileSync(join(md, 'attempts', 'player4', 'strg04m-00005.csv.gz'), gzipSync(trace([[0, 100, 0], [9, 2300, 4]])));
    const before = [rj, join(md, 'map', 'region-map.json')].map(p => readFileSync(p, 'utf8'));
    const r = cli(sb, ['strg/strg04', '--check-runs']);
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual([rj, join(md, 'map', 'region-map.json')].map(p => readFileSync(p, 'utf8')), before);
    assert.match(r.stdout, /5 runs checked \(2 finished, 3 attempts\)/);
    assert.match(r.stdout, /area 4 \(sector 4\): 4 runs/);
    assert.match(r.stdout, new RegExp(`player4/${pRun} at tic 3`));
    assert.match(r.stdout, /player4\/strg04m-00005 at tic 9/);
    // the user's entry is unlabelled: its name is not preceded by an owner
    assert.match(r.stdout, /(?:^|[:,] )strg04m-00001 at tic 1/m);
  });

  // BL17 (user, 2026-12-06): reachability questions use the access layer (doors from the side they open, keys, triggers,
  // openings the player fits through); the fixture's rooms step down 32 each, so they can be dropped into but not climbed
  test('--reach <region> [--from <region>] [--without ...] answers whether the player can get there, and writes nothing', (t) => {
    const { sb, md, rj } = setup(t);
    assert.equal(cli(sb, ['strg/strg04']).code, 0);
    const rm = readJson(join(md, 'map', 'region-map.json'));
    const name = s => rm.regions.find(r => r.sectors.includes(s)).name;
    const before = [rj, join(md, 'map', 'region-map.json')].map(p => readFileSync(p, 'utf8'));
    const down = cli(sb, ['strg/strg04', '--reach', name(3)]);
    assert.equal(down.code, 0, down.stderr);
    assert.match(down.stdout, new RegExp(`${name(3)}: reachable from ${name(0)}`));
    const up = cli(sb, ['strg/strg04', '--reach', name(0), '--from', name(3), '--without', 'key:red']);
    assert.equal(up.code, 0, up.stderr);
    assert.match(up.stdout, new RegExp(`${name(0)}: not reachable from ${name(3)} \\(without key:red\\)`));
    assert.deepEqual([rj, join(md, 'map', 'region-map.json')].map(p => readFileSync(p, 'utf8')), before);
    const bad = cli(sb, ['strg/strg04', '--reach', 'no such place']);
    assert.notEqual(bad.code, 0);
    assert.match(bad.stderr, /no region named "no such place"/);
  });

  // BL20 (user, 2026-12-06): region groups, named areas made of regions, in regions.json (a region can be in several)
  test('regionGroups in regions.json are resolved into region-map.json, kept in regions.json, and unknown names warned about', (t) => {
    const { sb, md, rj } = setup(t);
    assert.equal(cli(sb, ['strg/strg04']).code, 0);
    const rm0 = readJson(join(md, 'map', 'region-map.json'));
    const name = s => rm0.regions.find(r => r.sectors.includes(s)).name, id = s => rm0.regions.find(r => r.sectors.includes(s)).id;
    const cfg = readJson(rj);
    cfg.regionGroups = { 'upper rooms': [name(0), name(1)], 'lower rooms': [name(1), name(2), name(3), 'no such room'] };
    writeFileSync(rj, JSON.stringify(cfg, null, 2));
    const r = cli(sb, ['strg/strg04']);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stderr, /regionGroups "lower rooms": no region named "no such room"/);
    assert.deepEqual(readJson(join(md, 'map', 'region-map.json')).regionGroups,
      [{ name: 'upper rooms', regions: [id(0), id(1)] }, { name: 'lower rooms', regions: [id(1), id(2), id(3)] }]);
    assert.deepEqual(readJson(rj).regionGroups, cfg.regionGroups);
  });

  test('--check-runs on a map the runs never leave: nothing outside the regions', (t) => {
    const { sb } = setup(t);
    const r = cli(sb, ['strg/strg04', '--check-runs']);
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /0 runs checked/);
    assert.match(r.stdout, /no run entered an area outside the regions/);
  });

  test('the map page can show flagged areas outside the regions, greyed out', async (t) => {
    const { regionMap, regionsHtml } = await import('../../scripts/regions.mjs');
    const f = mapFiles({ closet: true });
    const res = regionMap(f['map.json'], f['lines.json'], f['things.json'], f['sectors.json'], null);
    assert.doesNotMatch(regionsHtml(f['map.json'], res.graph, res.out), /class="x"/);
    const html = regionsHtml(f['map.json'], res.graph, res.out, { flagged: [4] });
    assert.match(html, /<path class="x" [^>]*d="[^"]+" fill="var\(--muted\)" fill-opacity="0.35"[^>]*><title>area 4 \(sector 4\): outside the regions<\/title>/);
    assert.match(html, /Grey see-through areas/);
    assert.match(html, /data-label="sector 4 \(area 4\): outside the regions, runs entered it"/);   // the hover line names it
  });

  test('the map page can mark positions as dots by run, with a zoomed view of each spot', async (t) => {
    const { regionMap, regionsHtml } = await import('../../scripts/regions.mjs');
    const f = mapFiles({ closet: true });
    const res = regionMap(f['map.json'], f['lines.json'], f['things.json'], f['sectors.json'], null);
    const marks = [{ x: 2200, y: 64, run: 'strg04m-00001' }, { x: 2210, y: 64, run: 'strg04m-00001' }, { x: 2300, y: 70, run: 'strg04m-00002' }];
    const html = regionsHtml(f['map.json'], res.graph, res.out, { flagged: [4], marks,
      zooms: [{ title: 'the closet', box: { minX: 2048, minY: 0, maxX: 2560, maxY: 128 } }] });
    // the main map and the zoomed view both draw every dot; a run keeps one colour
    assert.equal((html.match(/<circle /g) ?? []).length, 6);
    const dots = [...html.matchAll(/<circle [^>]*data-run="([^"]+)"[^>]*fill="([^"]+)"/g)].map(m => [m[1], m[2]]);
    assert.equal(new Set(dots.filter(d => d[0] === 'strg04m-00001').map(d => d[1])).size, 1);
    assert.notEqual(dots.find(d => d[0] === 'strg04m-00001')[1], dots.find(d => d[0] === 'strg04m-00002')[1]);
    // the zoomed view: its own viewBox around the box (y flipped like the map), a heading, and the runs with their tic counts
    assert.match(html, /<h2>the closet<\/h2>/);
    assert.match(html, /<svg class="zoom" viewBox="2112 64 512 128"/);   // map x + the 64 margin
    assert.match(html, /strg04m-00001<\/code> 2 tics/);
    assert.match(html, /strg04m-00002<\/code> 1 tic\b/);
    // without marks: no dots, no zoomed views
    assert.doesNotMatch(regionsHtml(f['map.json'], res.graph, res.out), /<circle |class="zoom"/);
  });

  test('reached (regions.json): sectors the runs showed are reachable count as playable', (t) => {
    const { sb, md, rj } = setup(t, { closet: true });
    writeFileSync(rj, JSON.stringify({ seeds: [], reached: [4] }));
    const r = cli(sb, ['strg/strg04']);
    assert.equal(r.code, 0, r.stderr);
    const rm = readJson(join(md, 'map', 'region-map.json'));
    // the closet is its own section (behind an impassable wall): a region of its own, unnamed
    assert.equal(rm.areaRegion[4], 'section:4');
    assert.deepEqual(rm.clipped, []);
  });
});

describe('scripts/regions.mjs: texture context (user, 2026-12-05)', () => {
  test('each region gets a context from its textures; data/runs/<wad>/textures.json names custom textures', (t) => {
    const { sb, md } = setup(t);
    const mp = join(md, 'map', 'map.json');
    const m = readJson(mp);
    m.sides = [];
    for (const l of m.lines) {
      l.right = m.sides.length;
      m.sides.push({ upper: '-', lower: '-', middle: l.backSector == null ? 'PTSCRP' : '-', sector: l.frontSector });
      if (l.backSector != null) { l.left = m.sides.length; m.sides.push({ upper: '-', lower: '-', middle: '-', sector: l.backSector }); }
    }
    m.sectors[3].ceilingTex = 'F_SKY1';
    writeFileSync(mp, JSON.stringify(m));
    assert.equal(cli(sb, ['strg/strg04']).code, 0);
    let rm = readJson(join(md, 'map', 'region-map.json'));
    const ctx = id => rm.regions.find(r => r.id === id).context;
    assert.equal(ctx('start').label, 'indoor, mostly unknown textures');
    assert.equal(ctx('weapon:1').label, 'outdoor, mostly unknown textures');
    assert.deepEqual(ctx('start').unknownNames, ['PTSCRP']);
    writeFileSync(join(sb.paths.runs, 'strg', 'textures.json'), JSON.stringify({ PTSCRP: 'rock' }));
    assert.equal(cli(sb, ['strg/strg04']).code, 0);
    rm = readJson(join(md, 'map', 'region-map.json'));
    assert.equal(ctx('weapon:1').label, 'outdoor, rock');
  });
});


describe('scripts/regions.mjs --describe (user, 2026-12-05: Claude names regions from their description)', () => {
  test('each region in region-map.json has its edges by direction; --describe prints one block per region', (t) => {
    const { sb, md, rj } = setup(t);
    // this fixture draws its lines with the front sector on the left; Doom puts the front side on the right of v1 -> v2
    const mp = join(md, 'map', 'map.json');
    const m = readJson(mp);
    for (const l of m.lines) [l.v1, l.v2] = [l.v2, l.v1];
    for (const sec of m.sectors) sec.floor = 0;      // level rooms, divided by cuts in regions.json
    writeFileSync(mp, JSON.stringify(m));
    writeFileSync(rj, JSON.stringify(LEVEL_CUTS));
    const r = cli(sb, ['strg/strg04', '--describe']);
    assert.equal(r.code, 0, r.stderr);
    const rm = readJson(join(md, 'map', 'region-map.json'));
    const start = rm.regions.find(x => x.id === 'start');
    assert.deepEqual(start.edges.W, { wall: { length: 128, height: 128 } });
    assert.match(r.stdout, /^start "start"/m);
    assert.match(r.stdout, /W: wall 128 high/);
    assert.match(r.stdout, /E: level 128/);
    assert.match(r.stdout, /neighbours: S1 door open stay \(tag 7\)/);
  });
});

describe('scripts/regions.mjs: things per region (user, 2026-12-05: thing data for naming)', () => {
  test('each region lists its placed things by kind; --describe prints them', (t) => {
    const { sb, md } = setup(t);
    const r = cli(sb, ['strg/strg04', '--describe']);
    assert.equal(r.code, 0, r.stderr);
    const rm = readJson(join(md, 'map', 'region-map.json'));
    const th = id => rm.regions.find(x => x.id === id).things;
    assert.deepEqual(th('s1:101').monster, { Imp: 1 });
    assert.deepEqual(th('weapon:1').weapon, { Shotgun: 1 });
    assert.deepEqual(th('start'), {});        // the player start is a marker, not listed
    assert.match(r.stdout, /things: monster Imp/);
  });
});

describe('scripts/regions.mjs: regions compared with their neighbours (user, 2026-12-05)', () => {
  test('region-map.json has groups and per region relations; --describe prints them', (t) => {
    const { sb, md, rj } = setup(t);
    const mp = join(md, 'map', 'map.json');
    const m = readJson(mp);
    for (const l of m.lines) [l.v1, l.v2] = [l.v2, l.v1];      // front side on the right, as in Doom
    for (const sec of m.sectors) sec.floor = 0;      // level rooms, divided by cuts in regions.json
    m.sectors[3].floor = 16;
    writeFileSync(mp, JSON.stringify(m));
    writeFileSync(rj, JSON.stringify(LEVEL_CUTS));
    const r = cli(sb, ['strg/strg04', '--describe']);
    assert.equal(r.code, 0, r.stderr);
    const rm = readJson(join(md, 'map', 'region-map.json'));
    assert.deepEqual(rm.groups.map(g => g.regions), [['start', 's1:101', 'section:2', 'weapon:1']]);
    const rel = id => rm.regions.find(x => x.id === id).relations;
    assert.deepEqual(rel('start').neighbours, [{ to: 's1:101', dir: 'E', dz: 0, kinds: ['open'] }]);
    assert.ok(rel('start').role.includes('dead end'));
    assert.ok(rel('s1:101').role.includes('chokepoint'));
    assert.equal(rel('weapon:1').rank, 'upper');
    assert.match(r.stdout, /group 1 \(indoor, 4 regions\), upper, E side/);
    assert.match(r.stdout, /neighbours: S1 door open stay \(tag 7\) \(open, E, level\)/);
  });
});

describe('scripts/regions.mjs --openings (user, 2026-12-05: start joined, Claude decides the cuts)', () => {
  test('region-map.json lists the openings that would split a region; --openings prints them, narrowest first', (t) => {
    const { sb, md } = setup(t);
    const mp = join(md, 'map', 'map.json');
    const m = readJson(mp);
    for (const sec of m.sectors) sec.floor = 0;      // level rooms, no cuts: one region
    writeFileSync(mp, JSON.stringify(m));
    const r = cli(sb, ['strg/strg04', '--openings']);
    assert.equal(r.code, 0, r.stderr);
    const rm = readJson(join(md, 'map', 'region-map.json'));
    assert.equal(rm.regions.length, 1);
    assert.deepEqual(rm.openings.map(o => [o.sectors, o.width]), [[[0, 1], 128], [[1, 2], 128], [[2, 3], 128]]);
    assert.deepEqual(rm.openings[0].sides, [{ sectors: [0], seeds: ['start'] },
      { sectors: [1, 2, 3], seeds: ['shotgun', 'S1 door open stay (tag 7)'] }]);
    assert.match(r.stdout, /^ *128 +sectors 0 \| 1 \(floors 0 \/ 0\)/m);
    assert.match(r.stdout, /1 sector \(start\) \| 3 sectors \(shotgun, S1 door open stay \(tag 7\)\)/);
  });
});

// Runs inform the regions (user, 2026-12-16, Holy Hell MAP01: most of the geometry is never reachable in a quarter map):
// regions.json `outside` lists sectors that are not playable, and --unvisited proposes them from the runs.
describe('scripts/regions.mjs: outside and --unvisited (user, 2026-12-16)', () => {
  const trace = rows => ['tic,type,x,y,z,angle,speed,sector,health,armor,weapon,kills,items,secrets,fwd,side,turn,buttons,detail',
    ...rows.map(([tic, x, s]) => `${tic},tic,${x}.00,64.00,0.00,0.00,0.000,${s},100,0,1,0,0,0,0,0,0,0,`), ''].join(String.fromCharCode(10))
  // one run that stays in sector 0, one attempt that reaches sector 1 (where the imp is)
  const withRuns = md => {
    mkdirSync(join(md, 'runs', '0001.00_strg04m-00001'), { recursive: true });
    writeFileSync(join(md, 'runs', '0001.00_strg04m-00001', 'trace.csv'), trace([[0, 100, 0], [1, 200, 0]]));
  };
  const files = (sb, md) => [join(md, 'regions.json'), join(md, 'map', 'region-map.json')].map(p => existsSync(p) ? readFileSync(p, 'utf8') : '');

  test('outside (regions.json): the sectors listed get no region and count as clipped', (t) => {
    const { sb, md, rj } = setup(t);
    writeFileSync(rj, JSON.stringify({ seeds: [], outside: [3] }));
    const r = cli(sb, ['strg/strg04']);
    assert.equal(r.code, 0, r.stderr);
    const rm = readJson(join(md, 'map', 'region-map.json'));
    assert.equal(rm.areaRegion[3], null);
    assert.deepEqual(rm.clipped, [3]);
    assert.equal(rm.sectorRegions[3], undefined);
    assert.match(r.stderr, /seed weapon:1 .* is where the player cannot reach/);
    assert.match(r.stdout, /1 area clipped/);
  });

  test('--unvisited lists the regions no run entered, with their monsters, and writes nothing', (t) => {
    const { sb, md } = setup(t);
    assert.equal(cli(sb, ['strg/strg04']).code, 0);
    withRuns(md);
    const before = files(sb, md);
    const r = cli(sb, ['strg/strg04', '--unvisited']);
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual(files(sb, md), before);
    assert.match(r.stdout, /2 runs? checked|1 run checked/);
    assert.match(r.stdout, /3 regions no run entered \(2 without monsters\)/);
    assert.match(r.stdout, /S1 door open stay \(tag 7\): 1 sector, 1 monster/);
    assert.match(r.stdout, /unnamed 1: 1 sector, 0 monsters/);
    assert.match(r.stdout, /shotgun: 1 sector, 0 monsters/);
    assert.doesNotMatch(r.stdout, /^start:/m);
    assert.match(r.stdout, /--write/);
  });

  test('--unvisited --write adds the sectors of unvisited regions with no monsters to outside, and a second run finds nothing new', (t) => {
    const { sb, md, rj } = setup(t);
    assert.equal(cli(sb, ['strg/strg04']).code, 0);
    withRuns(md);
    const r = cli(sb, ['strg/strg04', '--unvisited', '--write']);
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual(readJson(rj).outside, [2, 3]);
    assert.match(r.stdout, /added 2 sectors to outside/);
    const rm = readJson(join(md, 'map', 'region-map.json'));
    assert.deepEqual(rm.regions.map(x => x.id), ['start', 's1:101']);   // the imp's room stays: its monsters need a place
    assert.deepEqual(rm.clipped, [2, 3]);
    const before = files(sb, md);
    const again = cli(sb, ['strg/strg04', '--unvisited', '--write']);
    assert.equal(again.code, 0, again.stderr);
    assert.match(again.stdout, /nothing new to add to outside/);
    assert.deepEqual(files(sb, md), before);
  });

  test('--unvisited with no runs says so and adds nothing', (t) => {
    const { sb, md } = setup(t);
    assert.equal(cli(sb, ['strg/strg04']).code, 0);
    const r = cli(sb, ['strg/strg04', '--unvisited', '--write']);
    assert.notEqual(r.code, 0);
    assert.match(r.stderr, /no runs on this map to judge by/);
  });
});
