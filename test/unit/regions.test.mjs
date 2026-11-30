// BL5: scripts/lib/regions.mjs (pure): connectivity graph, trigger table, seeds, region assignment.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

const load = () => import('../../scripts/lib/regions.mjs');

// A row of 128x128 sectors: sector i spans x 128i..128(i+1), y 0..128. Shared walls between i and i+1 are two-sided
// lines (id 100 + i), every other wall is one-sided. sectors: [{ floor, ceiling, ... }]; shared: { i: { flags, special,
// tag } } for the wall between i and i+1. Returns map.json-shaped data.
function rowMap(sectors, shared = {}) {
  const vertices = [], lines = [];
  const v = (x, y) => { const i = vertices.findIndex(p => p.x === x && p.y === y); if (i >= 0) return i; vertices.push({ x, y }); return vertices.length - 1; };
  let id = 0;
  sectors.forEach((s, i) => {
    const x0 = 128 * i, x1 = x0 + 128;
    lines.push({ id: id++, v1: v(x0, 0), v2: v(x1, 0), flags: 1, special: 0, tag: 0, frontSector: i, backSector: null });
    lines.push({ id: id++, v1: v(x1, 128), v2: v(x0, 128), flags: 1, special: 0, tag: 0, frontSector: i, backSector: null });
    if (i === 0) lines.push({ id: id++, v1: v(x0, 128), v2: v(x0, 0), flags: 1, special: 0, tag: 0, frontSector: i, backSector: null });
    if (i === sectors.length - 1) lines.push({ id: id++, v1: v(x1, 0), v2: v(x1, 128), flags: 1, special: 0, tag: 0, frontSector: i, backSector: null });
  });
  for (let i = 0; i + 1 < sectors.length; i++) {
    const x = 128 * (i + 1), o = shared[i] ?? {};
    lines.push({ id: 100 + i, v1: v(x, 0), v2: v(x, 128), flags: o.flags ?? 4, special: o.special ?? 0, tag: o.tag ?? 0,
      frontSector: i, backSector: i + 1 });
  }
  return { map: 'MAP01', vertices, lines,
    sectors: sectors.map((s, i) => ({ id: i, floor: 0, ceiling: 128, floorTex: 'FLAT', ceilingTex: 'FLAT', light: 160, special: 0, tag: 0, ...s })) };
}
// lines.json entry (special lines only)
const sp = (id, o) => ({ id, special: 1, tag: 0, trigger: 'DR', category: 'door', action: 'Door', key: null, monstersOnly: false,
  frontSector: null, backSector: null, secretLine: false, affects: [], ...o });

const pair = (g, a, b) => g.links.find(l => (l.a === a && l.b === b) || (l.a === b && l.b === a));
const edge = (g, a, b) => g.edges[a].find(e => e.to === b);

describe('sectorGraph (BL5 AC1)', () => {
  test('open walls link sectors both ways with the centroid distance as cost', async () => {
    const { sectorGraph } = await load();
    const g = sectorGraph(rowMap([{}, {}, {}]), []);
    assert.deepEqual(g.centroids.map(c => [c.x, c.y]), [[64, 64], [192, 64], [320, 64]]);
    assert.deepEqual(pair(g, 0, 1), { a: 0, b: 1, kind: 'open', ab: true, ba: true, lines: [100] });
    assert.deepEqual(edge(g, 1, 2), { to: 2, kind: 'open', cost: 128 });
    assert.deepEqual(edge(g, 1, 0), { to: 0, kind: 'open', cost: 128 });
  });

  test('a climb over 24 units is one-way (step); 24 is still open', async () => {
    const { sectorGraph } = await load();
    const g = sectorGraph(rowMap([{ floor: 0 }, { floor: 24 }, { floor: 64 }]), []);
    assert.equal(pair(g, 0, 1).kind, 'open');
    assert.deepEqual(pick(pair(g, 1, 2)), { kind: 'step', ab: false, ba: true });
    assert.equal(edge(g, 1, 2), undefined);
    assert.ok(edge(g, 2, 1));
  });

  test('impassable walls and openings under 56 units are not passable', async () => {
    const { sectorGraph } = await load();
    const g = sectorGraph(rowMap([{}, {}, { floor: 0, ceiling: 48 }], { 0: { flags: 5 } }), []);
    assert.deepEqual(pick(pair(g, 0, 1)), { kind: 'blocked', ab: false, ba: false });
    assert.deepEqual(pick(pair(g, 1, 2)), { kind: 'low', ab: false, ba: false });
    assert.deepEqual(g.edges[1], []);
  });

  test('door, keyed door and lift sectors are passable whatever their current height', async () => {
    const { sectorGraph } = await load();
    const m = rowMap([{}, { ceiling: 0 }, {}, { ceiling: 0 }, {}, { floor: 96 }, {}], {
      0: { special: 1 }, 2: { special: 26 }, 5: { special: 123, tag: 9 },
    });
    const lines = [
      sp(100, { special: 1, frontSector: 0, backSector: 1 }),
      sp(102, { special: 26, key: 'blue', frontSector: 2, backSector: 3 }),
      sp(105, { special: 123, tag: 9, trigger: 'SR', category: 'lift', action: 'Lift', frontSector: 5, backSector: 6, affects: [5] }),
    ];
    const g = sectorGraph(m, lines);
    assert.deepEqual(pick(pair(g, 0, 1)), { kind: 'door', ab: true, ba: true });
    assert.deepEqual(pick(pair(g, 1, 2)), { kind: 'door', ab: true, ba: true });
    assert.deepEqual(pick(pair(g, 2, 3)), { kind: 'keyed-door', ab: true, ba: true });
    assert.deepEqual(pick(pair(g, 4, 5)), { kind: 'lift', ab: true, ba: true });
  });

  test('a stairs builder (or a mover whose end height is unknown) is linked as moving and passable', async () => {
    const { sectorGraph } = await load();
    const m = rowMap([{}, { floor: 128, ceiling: 256 }, {}]);
    const lines = [sp(7, { special: 8, tag: 4, trigger: 'W1', category: 'stairs', action: 'Stairs raise 8', affects: [1] })];
    const g = sectorGraph(m, lines);
    assert.deepEqual(pick(pair(g, 0, 1)), { kind: 'moving', ab: true, ba: true });
  });

  test('a floor a trigger moves is linked at the height it ends at (lower to lowest adjacent)', async () => {
    const { sectorGraph } = await load();
    // sector 1 starts at 128 (blocked) and is lowered to its lowest neighbour, 0
    const m = rowMap([{}, { floor: 128, ceiling: 256 }, {}]);
    const lines = [sp(7, { special: 38, tag: 4, trigger: 'W1', category: 'floor', action: 'Floor lower to lowest adjacent', affects: [1] })];
    const g = sectorGraph(m, lines);
    assert.deepEqual(pick(pair(g, 0, 1)), { kind: 'open', ab: true, ba: true });
    assert.equal(g.floors[1], 0);
  });

  test('end heights: raise to next higher, lower to highest adjacent, 8 above highest, raise to lowest ceiling', async () => {
    const { sectorGraph } = await load();
    const m = rowMap([{ floor: 0, ceiling: 200 }, { floor: -64, ceiling: 256 }, { floor: 40, ceiling: 160 }]);
    const end = action => sectorGraph(m, [sp(7, { special: 1, tag: 1, trigger: 'W1', category: 'floor', action, affects: [1] })]).floors[1];
    assert.equal(end('Floor raise to next higher'), 0);
    assert.equal(end('Floor raise to next higher (fast)'), 0);
    assert.equal(end('Floor lower to highest adjacent'), 40);
    assert.equal(end('Floor lower to 8 above highest adjacent (fast)'), 48);
    assert.equal(end('Floor raise to lowest adjacent ceiling'), 160);
    assert.equal(end('Floor lower to lowest adjacent'), -64);
  });

  test('regression: a raised pillar is not climbable from below just because a trigger moves it', async () => {
    const { sectorGraph } = await load();
    // pillar 1 at -136 beside a floor at -176; it rises to the next higher floor (0), further out of reach
    const m = rowMap([{ floor: -176, ceiling: 256 }, { floor: -136, ceiling: 256 }, { floor: 0, ceiling: 256 }], { 1: { flags: 5 } });
    const g = sectorGraph(m, [sp(7, { special: 119, tag: 23, trigger: 'W1', category: 'floor', action: 'Floor raise to next higher', affects: [1] })]);
    assert.equal(pair(g, 0, 1).ab, false);
  });

  test('player teleports are one-way links to the destination; monster-only teleports are not', async () => {
    const { sectorGraph } = await load();
    const m = rowMap([{}, {}, {}, {}], { 1: { flags: 1 } });
    const lines = [
      sp(101, { special: 97, trigger: 'WR', category: 'teleport', action: 'Teleport', tag: 3, frontSector: 1, backSector: 2,
        affects: [3], destination: { x: 448, y: 64, sector: 3 } }),
      sp(50, { special: 126, trigger: 'WR', category: 'teleport', action: 'Teleport (monsters)', tag: 3, monstersOnly: true,
        frontSector: 0, backSector: null, affects: [3], destination: { x: 448, y: 64, sector: 3 } }),
    ];
    const g = sectorGraph(m, lines);
    const tp = g.links.filter(l => l.kind === 'teleport');
    assert.deepEqual(tp, [{ a: 1, b: 3, kind: 'teleport', ab: true, ba: false, lines: [101] }]);
    assert.deepEqual(edge(g, 1, 3), { to: 3, kind: 'teleport', cost: 64 });
    assert.equal(edge(g, 3, 1), undefined);
    assert.equal(edge(g, 0, 3), undefined);
  });

  test('several walls between one pair make one link; the most passable wall decides', async () => {
    const { sectorGraph } = await load();
    const m = rowMap([{}, {}]);
    m.lines.push({ id: 200, v1: 0, v2: 1, flags: 1, special: 0, tag: 0, frontSector: 0, backSector: 1 });
    const g = sectorGraph(m, []);
    assert.deepEqual(pair(g, 0, 1), { a: 0, b: 1, kind: 'open', ab: true, ba: true, lines: [100, 200] });
  });
});

function pick(l) { return { kind: l.kind, ab: l.ab, ba: l.ba }; }

// things.json entries (only the fields used)
const thing = (id, sector, category = 'monster', name = 'Imp', type = 3001) => ({ id, sector, category, name, type, spawns: true, x: 0, y: 0 });

describe('triggerTable (BL5 AC2)', () => {
  // 0 start; 1 lowered by line 7; 2 a closet behind 1 (blocked walls), its monsters teleport to 3; 3 reached by a
  // player teleport from 0
  const setup = async () => {
    const { sectorGraph, triggerTable } = await load();
    const m = rowMap([{}, { floor: 128, ceiling: 128 }, {}, {}], { 1: { flags: 1 }, 2: { flags: 1 } });
    const lines = [
      sp(7, { special: 38, tag: 4, trigger: 'W1', category: 'floor', action: 'Floor lower', frontSector: 0, affects: [1] }),
      sp(8, { special: 23, tag: 0, trigger: 'S1', category: 'floor', action: 'Floor lower', frontSector: 0, affects: [] }),
      sp(9, { special: 31, trigger: 'D1', category: 'door', action: 'Door open stay', frontSector: 0, backSector: 1 }),
      sp(999, { special: 97, trigger: 'WR', category: 'teleport', action: 'Teleport', frontSector: 0, destination: { x: 0, y: 0, sector: 3 } }),
      sp(55, { special: 126, trigger: 'WR', category: 'teleport', action: 'Teleport (monsters)', monstersOnly: true,
        frontSector: 2, destination: { x: 0, y: 0, sector: 3 } }),
    ];
    const things = [thing(10, 1), thing(11, 2, 'monster', 'Revenant', 66), thing(12, 3), thing(13, 2, 'health', 'Stimpack', 2011),
      { ...thing(14, 2), spawns: false }];
    return triggerTable(lines, things, sectorGraph(m, lines), 0);
  };

  test('a trigger releases the monsters in the sectors it moves and in closets behind them, and where they teleport', async () => {
    const t = await setup();
    assert.deepEqual(t.find(x => x.line === 7), {
      line: 7, special: 38, trigger: 'W1', action: 'Floor lower', tag: 4, sectors: [1], closets: [2],
      monsters: [{ thing: 10, name: 'Imp', sector: 1 }, { thing: 11, name: 'Revenant', sector: 2 }], teleportsTo: [3],
    });
  });

  test('every W/S/G trigger is listed, also with nothing to release; manual doors and teleports are not', async () => {
    const t = await setup();
    assert.deepEqual(t.map(x => x.line), [7, 8]);
    assert.deepEqual(t.find(x => x.line === 8).monsters, []);
  });
});

describe('areas: disjoint pieces of one sector (BL5 AC1)', () => {
  // sector 0 has two pieces: x 0..128 (with the start) and x 384..512; sector 1 (128..256) joins the first, sector 2
  // (256..384) the second; the wall 1-2 is impassable
  const split = () => {
    const m = rowMap([{}, {}, {}, {}], { 1: { flags: 5 } });
    for (const l of m.lines) { if (l.frontSector === 3) l.frontSector = 0; if (l.backSector === 3) l.backSector = 0; }
    m.sectors.pop();
    return m;
  };

  test('each disjoint piece of a sector is its own area, linked only to its own neighbours', async () => {
    const { sectorGraph } = await load();
    const g = sectorGraph(split(), []);
    assert.deepEqual(g.areas.map(a => [a.id, a.sector]), [[0, 0], [1, 0], [2, 1], [3, 2]]);
    assert.deepEqual(g.areas.map(a => [g.centroids[a.id].x, g.centroids[a.id].y]), [[64, 64], [448, 64], [192, 64], [320, 64]]);
    assert.deepEqual(g.links.map(l => [l.a, l.b, l.kind]).sort(), [[0, 2, 'open'], [1, 3, 'open'], [2, 3, 'blocked']]);
    assert.deepEqual(g.sectorAreas, [[0, 1], [2], [3]]);
  });

  test('areaAt places a point in the piece containing it; a one-piece sector needs no point', async () => {
    const { sectorGraph, areaAt } = await load();
    const m = split();
    const g = sectorGraph(m, []);
    assert.equal(areaAt(m, g, 0, 40, 40), 0);
    assert.equal(areaAt(m, g, 0, 450, 100), 1);
    assert.equal(areaAt(m, g, 2, 9999, 9999), 3);
    assert.equal(areaAt(m, g, 0, 9999, 9999), 0); // outside every piece: the first piece
  });

  test('a hole (pillar) inside a sector stays part of the same area', async () => {
    const { sectorGraph } = await load();
    const m = rowMap([{}]);
    const v = m.vertices.length;
    m.vertices.push({ x: 48, y: 48 }, { x: 80, y: 48 }, { x: 80, y: 80 }, { x: 48, y: 80 });
    for (let i = 0; i < 4; i++) m.lines.push({ id: 300 + i, v1: v + i, v2: v + ((i + 1) % 4), flags: 1, special: 0, tag: 0, frontSector: 0, backSector: null });
    const g = sectorGraph(m, []);
    assert.equal(g.areas.length, 1);
  });
});

describe('autoSeeds (BL5 AC3)', () => {
  // five sectors in a row; things carry their area (= sector here)
  const setup = async () => {
    const { sectorGraph, autoSeeds } = await load();
    const m = rowMap([{}, {}, { secret: true }, {}, {}]);
    const sectors = m.sectors.map(s => ({ ...s, secret: !!s.secret }));
    const lines = [
      sp(100, { special: 103, tag: 7, trigger: 'S1', category: 'door', action: 'Door open stay', frontSector: 1, backSector: 2 }),
      sp(102, { special: 11, trigger: 'S1', category: 'exit', action: 'Exit level', frontSector: 3, backSector: 4 }),
      sp(103, { special: 38, tag: 2, trigger: 'W1', category: 'floor', action: 'Floor lower', frontSector: 3, backSector: 4 }),
    ];
    const T = (id, sector, category, name, type, extra = {}) => ({ ...thing(id, sector, category, name, type), area: sector, ...extra });
    const things = [
      T(1, 0, 'marker', 'Player 1 start', 1), T(2, 1, 'weapon', 'Super shotgun', 82), T(3, 3, 'key', 'Blue keycard', 5),
      T(4, 4, 'powerup', 'Berserk', 2023), T(5, 4, 'health', 'Soulsphere', 2013), T(6, 4, 'health', 'Stimpack', 2011),
      T(7, 1, 'ammo', 'Backpack', 8), T(8, 0, 'weapon', 'Shotgun', 2001, { spawns: false }), T(9, 3, 'monster', 'Imp', 3001),
    ];
    return autoSeeds(things, lines, sectors, sectorGraph(m, lines));
  };

  test('seeds: start, keys, weapons, powerups and big items, secrets, S1 switches, exit, with areas and labels', async () => {
    assert.deepEqual(await setup(), [
      { id: 'start', kind: 'start', area: 0, sector: 0, label: 'start' },
      { id: 'key:3', kind: 'key', area: 3, sector: 3, label: 'blue keycard' },
      { id: 'weapon:2', kind: 'weapon', area: 1, sector: 1, label: 'super shotgun' },
      { id: 'item:4', kind: 'item', area: 4, sector: 4, label: 'berserk' },
      { id: 'item:5', kind: 'item', area: 4, sector: 4, label: 'soulsphere' },
      { id: 'item:7', kind: 'item', area: 1, sector: 1, label: 'backpack' },
      { id: 'secret:2', kind: 'secret', area: 2, sector: 2, label: 'secret (sector 2)' },
      { id: 's1:100', kind: 's1', area: 1, sector: 1, label: 'S1 door open stay (tag 7)' },
      { id: 'exit:102', kind: 'exit', area: 3, sector: 3, label: 'exit' },
    ]);
  });

  test('things not placed on this skill, ammo, health and monsters are not seeds; W1 lines are not seeds', async () => {
    const ids = (await setup()).map(s => s.id);
    for (const id of ['weapon:8', 'item:6', 'item:9', 's1:103', 'exit:103']) assert.ok(!ids.includes(id), id);
  });
});

const seed = (id, area, label = id) => ({ id, kind: 'x', area, sector: area, label });

describe('assignRegions (BL5 AC4)', () => {
  test('every area joins the seed nearest by walking; a tie goes to the seed listed first', async () => {
    const { sectorGraph, assignRegions } = await load();
    const g = sectorGraph(rowMap([{}, {}, {}, {}, {}]), []);
    const r = assignRegions(g, [seed('a', 0), seed('b', 4)]);
    assert.deepEqual(r.areaRegion, ['a', 'a', 'a', 'b', 'b']);
    assert.deepEqual(r.regions, [
      { id: 'a', name: 'a', seeds: ['a'], areas: [0, 1, 2] },
      { id: 'b', name: 'b', seeds: ['b'], areas: [3, 4] },
    ]);
  });

  test('walking distance, not straight-line: an area behind an impassable wall goes to the seed you can walk from', async () => {
    const { sectorGraph, assignRegions } = await load();
    // ssg platform (area 0) | impassable | area 1 | open | button (area 2)
    const g = sectorGraph(rowMap([{}, {}, {}], { 0: { flags: 5 } }), []);
    assert.deepEqual(assignRegions(g, [seed('ssg', 0), seed('button', 2)]).areaRegion, ['ssg', 'button', 'button']);
  });

  test('seeds in one area make one region named after all of them', async () => {
    const { sectorGraph, assignRegions } = await load();
    const g = sectorGraph(rowMap([{}, {}]), []);
    const r = assignRegions(g, [seed('weapon:1', 0, 'rocket launcher'), seed('secret:0', 0, 'secret (sector 0)'), seed('b', 1)]);
    assert.deepEqual(r.regions[0], { id: 'weapon:1', name: 'rocket launcher + secret (sector 0)', seeds: ['weapon:1', 'secret:0'], areas: [0] });
  });

  test('pinned areas go to their region whatever the distance', async () => {
    const { sectorGraph, assignRegions } = await load();
    const g = sectorGraph(rowMap([{}, {}, {}, {}]), []);
    assert.deepEqual(assignRegions(g, [seed('a', 0), seed('b', 3)], { pins: { 1: 'b' } }).areaRegion, ['a', 'b', 'b', 'b']);
    assert.deepEqual(assignRegions(g, [seed('a', 0), seed('b', 3)], { pins: { 2: 'a', 0: 'nope' } }).areaRegion, ['a', 'a', 'a', 'b']);
  });

  test('unreachable closets join the region their trigger releases into; other leftovers the nearest region', async () => {
    const { sectorGraph, assignRegions } = await load();
    // 0 a | 1 | 2 b | blocked | 3 closet (released to area 0 by a trigger) | blocked | 4 (unreachable, no trigger)
    const g = sectorGraph(rowMap([{}, {}, {}, {}, {}], { 2: { flags: 5 }, 3: { flags: 5 } }), []);
    const triggers = [{ line: 9, sectors: [2], closets: [3], teleportsTo: [0], monsters: [] }];
    const r = assignRegions(g, [seed('a', 0), seed('b', 2)], { triggers });
    assert.deepEqual(r.areaRegion, ['a', 'a', 'b', 'a', 'a']);
  });
});

describe('regions.json (BL5 AC5)', () => {
  const AUTO = [
    { id: 'start', kind: 'start', area: 0, sector: 0, label: 'start' },
    { id: 'weapon:2', kind: 'weapon', area: 1, sector: 1, label: 'shotgun' },
    { id: 'weapon:5', kind: 'weapon', area: 3, sector: 3, label: 'shotgun' },
    { id: 's1:100', kind: 's1', area: 2, sector: 2, label: 'S1 door open stay (tag 7)' },
  ];
  const graphMap = async () => {
    const { sectorGraph } = await load();
    const m = rowMap([{}, {}, {}, {}, {}]);
    return { m, g: sectorGraph(m, []) };
  };

  test('createRegionsConfig lists the auto seeds in order with names; repeated names are numbered', async () => {
    const { createRegionsConfig } = await load();
    assert.deepEqual(createRegionsConfig(AUTO), {
      seeds: [{ id: 'start', name: 'start' }, { id: 'weapon:2', name: 'shotgun' }, { id: 'weapon:5', name: 'shotgun 2' },
        { id: 's1:100', name: 'S1 door open stay (tag 7)' }],
      exclude: [], sectors: {},
    });
  });

  test('the file decides: names, order, own seeds by sector, exclusions and sector pins', async () => {
    const { resolveRegionsConfig } = await load();
    const { m, g } = await graphMap();
    const config = {
      seeds: [{ id: 's1:100', name: 'SSG button' }, { id: 'start', name: 'courtyard' }, { id: 'weapon:2', name: 'shotgun' },
        { id: 'mine', name: 'my room', sector: 4 }],
      exclude: ['weapon:5'], sectors: { 3: 'mine' },
    };
    const r = resolveRegionsConfig(config, AUTO, m, g);
    assert.deepEqual(r.seeds, [
      { id: 's1:100', area: 2, sector: 2, label: 'SSG button' }, { id: 'start', area: 0, sector: 0, label: 'courtyard' },
      { id: 'weapon:2', area: 1, sector: 1, label: 'shotgun' }, { id: 'mine', area: 4, sector: 4, label: 'my room' },
    ]);
    assert.deepEqual(r.pins, { 3: 'mine' });
    assert.deepEqual(r.warnings, []);
    assert.equal(r.changed, false);
    assert.deepEqual(r.config, config);
  });

  test('a new auto seed is added to the file with a warning; a seed the map no longer has is warned and skipped', async () => {
    const { resolveRegionsConfig } = await load();
    const { m, g } = await graphMap();
    const config = { seeds: [{ id: 'start', name: 'start' }, { id: 'weapon:99', name: 'gone' }, { id: 'weapon:2', name: 'shotgun' }],
      exclude: ['s1:100'], sectors: {} };
    const r = resolveRegionsConfig(config, AUTO, m, g);
    assert.deepEqual(r.seeds.map(s => s.id), ['start', 'weapon:2', 'weapon:5']);
    assert.equal(r.changed, true);
    assert.deepEqual(r.config.seeds.at(-1), { id: 'weapon:5', name: 'shotgun 2' });
    assert.deepEqual(r.config.seeds.slice(0, 3), config.seeds);
    assert.deepEqual(r.warnings, ['seed weapon:99: not on this map (kept in regions.json, skipped)',
      'new seed weapon:5 (shotgun 2) added to regions.json']);
  });

  test('invalid entries are warned and skipped: bad sector, duplicate id, pin to an unknown region or sector', async () => {
    const { resolveRegionsConfig } = await load();
    const { m, g } = await graphMap();
    const config = { seeds: [{ id: 'start', name: 'start' }, { id: 'start', name: 'again' }, { id: 'x', name: 'x', sector: 77 },
      { id: 'y' }], exclude: ['weapon:2', 'weapon:5', 's1:100'], sectors: { 1: 'nope', 99: 'start', 2: 'start' } };
    const r = resolveRegionsConfig(config, AUTO, m, g);
    assert.deepEqual(r.seeds.map(s => s.id), ['start']);
    assert.deepEqual(r.pins, { 2: 'start' });
    assert.deepEqual(r.warnings, [
      'seed start: listed twice (the first one counts)', 'seed x: no sector 77', 'seed y: not on this map (kept in regions.json, skipped)',
      'sectors.1: no region nope', 'sectors.99: no sector 99',
    ]);
  });

  test('a regions.json that is not an object with a seeds list is an error', async () => {
    const { resolveRegionsConfig } = await load();
    const { m, g } = await graphMap();
    for (const bad of [null, [], { seeds: 'x' }]) assert.throws(() => resolveRegionsConfig(bad, AUTO, m, g), /regions.json/);
  });
});

// BL5 follow-up: foldRegions(map, graph, assigned, { keep }). An enclosed region (>= 90% of its boundary on one region)
// or a small one (perimeter under 768) joins its neighbour; key, secret, exit and start regions and `keep` ids never fold.
describe('foldRegions (BL5 follow-up)', () => {
  // a 384 square room (sector 0) with a 128 square island (sector 1) in the middle
  const island = () => {
    const vertices = [{ x: 0, y: 0 }, { x: 384, y: 0 }, { x: 384, y: 384 }, { x: 0, y: 384 },
      { x: 128, y: 128 }, { x: 256, y: 128 }, { x: 256, y: 256 }, { x: 128, y: 256 }];
    const lines = [];
    for (let i = 0; i < 4; i++) lines.push({ id: i, v1: i, v2: (i + 1) % 4, flags: 1, special: 0, tag: 0, frontSector: 0, backSector: null });
    for (let i = 0; i < 4; i++) lines.push({ id: 10 + i, v1: 4 + i, v2: 4 + ((i + 1) % 4), flags: 4, special: 0, tag: 0, frontSector: 1, backSector: 0 });
    const sectors = [0, 1].map(id => ({ id, floor: 0, ceiling: 128, floorTex: 'F', ceilingTex: 'F', light: 160, special: 0, tag: 0 }));
    return { map: 'MAP01', vertices, lines, sectors };
  };
  const reg = (id, areas, seeds = [id]) => ({ id, name: id, seeds, areas });

  test('a region surrounded by another folds into it; its seeds are kept on the region it joins', async () => {
    const { sectorGraph, foldRegions } = await load();
    const m = island(), g = sectorGraph(m, []);
    const r = foldRegions(m, g, { regions: [reg('weapon:1', [0]), reg('weapon:2', [1])], areaRegion: ['weapon:1', 'weapon:2'] });
    assert.deepEqual(r.areaRegion, ['weapon:1', 'weapon:1']);
    assert.deepEqual(r.regions, [{ id: 'weapon:1', name: 'weapon:1', seeds: ['weapon:1', 'weapon:2'], areas: [0, 1] }]);
    assert.deepEqual(r.folded, [{ id: 'weapon:2', into: 'weapon:1', reason: 'enclosed' }]);
  });

  test('a small region joins the neighbour it shares the most wall with; larger regions stay', async () => {
    const { sectorGraph, foldRegions } = await load();
    // a = sectors 0-1 (256 x 128), b = sector 2 alone (perimeter 512), c = sectors 3-4
    const m = rowMap([{}, {}, {}, {}, {}]), g = sectorGraph(m, []);
    const r = foldRegions(m, g, { regions: [reg('item:1', [0, 1]), reg('item:2', [2]), reg('item:3', [3, 4])],
      areaRegion: ['item:1', 'item:1', 'item:2', 'item:3', 'item:3'] });
    assert.deepEqual(r.folded, [{ id: 'item:2', into: 'item:1', reason: 'small' }]);
    assert.deepEqual(r.areaRegion, ['item:1', 'item:1', 'item:1', 'item:3', 'item:3']);
  });

  test('key, secret, exit and start regions never fold, nor regions listed in keep', async () => {
    const { sectorGraph, foldRegions } = await load();
    const m = island(), g = sectorGraph(m, []);
    for (const id of ['key:5', 'secret:1', 'exit:9', 'start']) {
      const r = foldRegions(m, g, { regions: [reg('weapon:1', [0]), reg(id, [1])], areaRegion: ['weapon:1', id] });
      assert.deepEqual(r.folded, [], id);
    }
    const k = foldRegions(m, g, { regions: [reg('weapon:1', [0]), reg('item:7', [1])], areaRegion: ['weapon:1', 'item:7'] }, { keep: ['item:7'] });
    assert.deepEqual(k.folded, []);
  });
});

// BL5 follow-up 2: playable areas (reachable from the start, plus areas runs entered) and rooms (areas joined across
// lines hidden from the automap).
describe('playable areas and automap rooms (BL5 follow-up)', () => {
  test('roomsOf joins areas across two-sided lines hidden from the automap (ML_DONTDRAW)', async () => {
    const { sectorGraph, roomsOf } = await load();
    const m = rowMap([{}, {}, {}, {}], { 0: { flags: 4 | 128 }, 2: { flags: 4 | 128 } });
    assert.deepEqual(roomsOf(m, sectorGraph(m, [])), [0, 0, 2, 2]);
  });

  test('assignRegions with playable: other areas get no region and are never walked through', async () => {
    const { sectorGraph, assignRegions } = await load();
    // 0 a | 1 (not playable) | 2 | 3 b : area 2 is nearer a through 1, but 1 is clipped
    const m = rowMap([{}, {}, {}, {}, {}]);
    const g = sectorGraph(m, []);
    const r = assignRegions(g, [seed('a', 0), seed('b', 4)], { playable: new Set([0, 2, 3, 4]) });
    assert.deepEqual(r.areaRegion, ['a', null, 'b', 'b', 'b']);
    assert.deepEqual(r.regions.map(x => x.areas), [[0], [2, 3, 4]]);
  });

  test('a seed in an area that is not playable makes no region', async () => {
    const { sectorGraph, assignRegions } = await load();
    const g = sectorGraph(rowMap([{}, {}, {}]), []);
    const r = assignRegions(g, [seed('a', 0), seed('closet', 2)], { playable: new Set([0, 1]) });
    assert.deepEqual(r.regions.map(x => x.id), ['a']);
    assert.deepEqual(r.areaRegion, ['a', 'a', null]);
  });

  test('with rooms, a room is never split: the region of a seed inside it, else the region most of it chose', async () => {
    const { sectorGraph, assignRegions } = await load();
    // a at 0, b at 5; room [2, 3, 4] would split 2 -> a, 3/4 -> b by distance; most of it chose b
    const g = sectorGraph(rowMap([{}, {}, {}, {}, {}, {}]), []);
    const rooms = [0, 1, 2, 2, 2, 5];
    assert.deepEqual(assignRegions(g, [seed('a', 0), seed('b', 5)], { rooms }).areaRegion, ['a', 'a', 'b', 'b', 'b', 'b']);
    // a seed inside the room decides it
    const r = assignRegions(g, [seed('a', 0), seed('b', 5), seed('c', 4)], { rooms: [0, 1, 2, 2, 2, 5] });
    assert.deepEqual(r.areaRegion.slice(2, 5), ['c', 'c', 'c']);
  });
});

describe('switch seeds and shared rooms (BL5 follow-up)', () => {
  test('pressArea: the playable area with a wall closest to the switch line, within 128 units; null when none', async () => {
    const { sectorGraph, pressArea } = await load();
    // 0 1 | alcove 2 (floor 32, not playable) | 3 4 ; the switch is the wall 1|2 (line 101), facing the alcove
    const m = rowMap([{}, {}, { floor: 32 }, {}, {}]);
    const g = sectorGraph(m, []);
    assert.equal(pressArea(m, g, 101, new Set([0, 1, 3, 4])), 1);
    assert.equal(pressArea(m, g, 101, new Set([4])), null);
  });

  test('a region whose seed area ends up in another region\'s room is absorbed; its seeds move there', async () => {
    const { sectorGraph, assignRegions } = await load();
    // c's only area (4) is in b's room [2, 3, 4]
    const g = sectorGraph(rowMap([{}, {}, {}, {}, {}]), []);
    const r = assignRegions(g, [seed('a', 0), seed('b', 3), seed('c', 4)], { rooms: [0, 1, 2, 2, 2] });
    assert.deepEqual(r.regions.map(x => [x.id, x.seeds]), [['a', ['a']], ['b', ['b', 'c']]]);
    assert.deepEqual(r.absorbed, [{ id: 'c', into: 'b' }]);
    assert.ok(!r.areaRegion.includes('c'));
  });
});

describe('gap links (BL5 follow-up)', () => {
  test('across a lower sector, areas whose walls are within 256 units are linked; a jump lands at most 24 above takeoff', async () => {
    const { sectorGraph, reachable } = await load();
    // ledge 0 (floor 72) | pit 1 (floor -88) | platform 2 (floor 8): 128 across the pit
    const g = sectorGraph(rowMap([{ floor: 72, ceiling: 200 }, { floor: -88, ceiling: 200 }, { floor: 8, ceiling: 200 }]), []);
    const gap = g.links.filter(l => l.kind === 'gap');
    // ledge (72) -> platform (8) is a drop; platform -> ledge would climb 64
    assert.deepEqual(gap.map(l => [l.a, l.b, l.ab, l.ba]), [[0, 2, true, false]]);
    assert.deepEqual([...reachable(g, 0)].sort(), [0, 1, 2]);
    assert.deepEqual(edge(g, 0, 2), { to: 2, kind: 'gap', cost: 128 });
  });

  test('no gap link across a wider pit, across an impassable wall, or when the middle sector is not lower', async () => {
    const { sectorGraph } = await load();
    // a pit two sectors wide (256 + 128 across) is too far
    const wide = sectorGraph(rowMap([{ floor: 72 }, { floor: -88 }, { floor: -88 }, { floor: 72 }]), []);
    assert.equal(wide.links.filter(l => l.kind === 'gap').length, 0);
    const blocked = sectorGraph(rowMap([{ floor: 72 }, { floor: -88 }, { floor: 8 }], { 1: { flags: 5 } }), []);
    assert.equal(blocked.links.filter(l => l.kind === 'gap').length, 0);
    const flat = sectorGraph(rowMap([{}, {}, {}]), []);
    assert.equal(flat.links.filter(l => l.kind === 'gap').length, 0);
  });
});

describe('gap links and region growth (BL5 follow-up)', () => {
  test('regions grow over walking edges only; an area reached only by a jump joins the nearest region by wall', async () => {
    const { sectorGraph, assignRegions, reachable } = await load();
    // ledge 0 (seed a, floor 72) | pit 1 (-88) | platform 2 (8) | room 3 (8, seed b)
    const g = sectorGraph(rowMap([{ floor: 72, ceiling: 200 }, { floor: -88, ceiling: 200 }, { floor: 8, ceiling: 200 },
      { floor: 8, ceiling: 200 }]), []);
    const playable = reachable(g, 0);
    assert.ok(playable.has(2));
    // by the jump, 2 is as near a (128) as b (128); by walking only b reaches it
    assert.deepEqual(assignRegions(g, [seed('a', 0), seed('b', 3)], { playable }).areaRegion, ['a', 'a', 'b', 'b']);
  });
});

describe('walkable vs playable (BL5 follow-up)', () => {
  test('regions grow only through walkable areas; playable areas beyond them join the nearest region by wall', async () => {
    const { sectorGraph, assignRegions } = await load();
    // a at 0, b at 4, flat row; area 1 is playable but not walkable (reached by a jump)
    const g = sectorGraph(rowMap([{}, {}, {}, {}, {}]), []);
    const r = assignRegions(g, [seed('a', 0), seed('b', 4)], { playable: new Set([0, 1, 2, 3, 4]), walkable: new Set([0, 2, 3, 4]) });
    // walking, a cannot pass area 1, so b takes area 2; area 1 then joins its nearest region by wall (a, listed first)
    assert.deepEqual(r.areaRegion, ['a', 'a', 'b', 'b', 'b']);
  });

  test('reachable without jumps leaves out areas only a gap link reaches', async () => {
    const { sectorGraph, reachable } = await load();
    const g = sectorGraph(rowMap([{ floor: 72, ceiling: 200 }, { floor: -88, ceiling: 200 }, { floor: 8, ceiling: 200 }]), []);
    assert.deepEqual([...reachable(g, 0, { jumps: false })].sort(), [0, 1]);
    assert.deepEqual([...reachable(g, 0)].sort(), [0, 1, 2]);
  });
});

describe('gap links are not walls (BL5 follow-up)', () => {
  test('regression: a gap link (no walls) merged rooms as if it were a hidden line', async () => {
    const { sectorGraph, roomsOf } = await load();
    const m = rowMap([{ floor: 72, ceiling: 200 }, { floor: -88, ceiling: 200 }, { floor: 8, ceiling: 200 }]);
    assert.deepEqual(roomsOf(m, sectorGraph(m, [])), [0, 1, 2]);
  });
});

// ---- passability sections (BL5 rework) ----
// Rectangles in a row, bottoms on y = 0: spec { w, h = 128, ...sector }. The wall between i and i+1 is two-sided from
// y 0 to the lower of the two heights (id 100 + i, overrides in shared[i]); the rest of every outline is one-sided.
function rects(specs, shared = {}) {
  const vertices = [], lines = [];
  const v = (x, y) => { const i = vertices.findIndex(p => p.x === x && p.y === y); if (i >= 0) return i; vertices.push({ x, y }); return vertices.length - 1; };
  let id = 0, x = 0;
  const xs = specs.map(s => { const x0 = x; x += s.w; return x0; });
  specs.forEach((s, i) => {
    const x0 = xs[i], x1 = x0 + s.w, h = s.h ?? 128;
    lines.push({ id: id++, v1: v(x0, 0), v2: v(x1, 0), flags: 1, special: 0, tag: 0, frontSector: i, backSector: null });
    lines.push({ id: id++, v1: v(x1, h), v2: v(x0, h), flags: 1, special: 0, tag: 0, frontSector: i, backSector: null });
    const left = i ? Math.min(h, specs[i - 1].h ?? 128) : 0;
    if (h > left) lines.push({ id: id++, v1: v(x0, h), v2: v(x0, left), flags: 1, special: 0, tag: 0, frontSector: i, backSector: null });
    const right = i < specs.length - 1 ? Math.min(h, specs[i + 1].h ?? 128) : 0;
    if (h > right) lines.push({ id: id++, v1: v(x1, right), v2: v(x1, h), flags: 1, special: 0, tag: 0, frontSector: i, backSector: null });
  });
  for (let i = 0; i + 1 < specs.length; i++) {
    const hh = Math.min(specs[i].h ?? 128, specs[i + 1].h ?? 128), o = shared[i] ?? {}, xb = xs[i + 1];
    lines.push({ id: 100 + i, v1: v(xb, 0), v2: v(xb, hh), flags: o.flags ?? 4, special: o.special ?? 0, tag: o.tag ?? 0, frontSector: i, backSector: i + 1 });
  }
  const sectors = specs.map(({ w, h, ...s }, i) => ({ id: i, floor: 0, ceiling: 256, floorTex: 'F', ceilingTex: 'F', light: 160, special: 0, tag: 0, ...s }));
  return { map: 'MAP01', vertices, lines, sectors };
}
const BIG = { w: 1024, h: 1024 };

describe('passabilitySections (BL5 rework)', () => {
  const run = async (m, lines = [], playable) => {
    const { sectorGraph, passabilitySections, reachable } = await load();
    const g = sectorGraph(m, lines);
    return passabilitySections(m, g, { playable: playable ?? reachable(g, 0) });
  };

  test('stairs and the room they lead into are one section: wide two-way openings join whatever the height', async () => {
    const s = await run(rects([{ w: 128, h: 256, floor: 0 }, { w: 128, h: 256, floor: 16 }, { w: 128, h: 256, floor: 32 },
      { w: 512, h: 256, floor: 48 }]));
    assert.equal(new Set(s).size, 1);
  });

  test('an opening under 128 units cuts: two big rooms joined by a 64-unit gap stay apart', async () => {
    const s = await run(rects([BIG, { w: 128, h: 64 }, BIG]));
    assert.notEqual(s[0], s[2]);
  });

  test('an opening narrow compared with the spaces it joins cuts, though it is over 128', async () => {
    // a 256-wide corridor between two big rooms: under 15% of a big room's outline
    const s = await run(rects([BIG, { w: 256, h: 256 }, BIG]));
    assert.notEqual(s[0], s[2]);
  });

  test('a drop that cannot be climbed back cuts', async () => {
    const s = await run(rects([{ ...BIG, floor: 64 }, { ...BIG, floor: 0 }]));
    assert.notEqual(s[0], s[1]);
  });

  test('a plain door joins the rooms on either side; a keyed door cuts', async () => {
    const room = { w: 256, h: 256 }, door = { w: 16, h: 256, ceiling: 0 };
    const sp = (special, key = null) => [{ id: 100, special, tag: 0, trigger: 'DR', category: 'door', action: 'Door', key,
      monstersOnly: false, frontSector: 0, backSector: 1, secretLine: false, affects: [] }];
    const plain = await run(rects([room, door, room], { 0: { special: 1 } }), sp(1));
    assert.equal(new Set(plain).size, 1);
    const keyed = await run(rects([room, door, room], { 0: { special: 26 } }), sp(26, 'blue'), new Set([0, 1, 2]));
    assert.notEqual(keyed[0], keyed[2]);
  });

  test('lines hidden from the automap join pieces only when the floors are within 24', async () => {
    // a small sector between two big rooms, both of its walls hidden; floor 8: detail, floor 72: a ledge
    const detail = await run(rects([BIG, { w: 64, h: 64, floor: 8 }, BIG], { 0: { flags: 4 | 128 }, 1: { flags: 4 | 128 } }));
    assert.equal(detail[0], detail[2]);
    const ledge = await run(rects([BIG, { w: 64, h: 64, floor: 72 }, BIG], { 0: { flags: 4 | 128 }, 1: { flags: 4 | 128 } }),
      [], new Set([0, 1, 2]));
    assert.notEqual(ledge[0], ledge[2]);
  });

  test('a small ledge reached only by drops joins the neighbour closest to its height', async () => {
    // room 0 (floor 0) | ledge 1 (floor 64) | room 2 (floor 32): the ledge drops to both
    const s = await run(rects([BIG, { w: 128, h: 128, floor: 64 }, { ...BIG, floor: 32 }]), [], new Set([0, 1, 2]));
    assert.equal(s[1], s[2]);
    assert.notEqual(s[0], s[2]);
  });

  test('a floor a trigger moves joins only when the height difference (at its end height) is 24 or less', async () => {
    const lines = [{ id: 7, special: 119, tag: 4, trigger: 'W1', category: 'floor', action: 'Floor raise to next higher', key: null,
      monstersOnly: false, frontSector: 0, backSector: null, secretLine: false, affects: [1] }];
    const s = await run(rects([BIG, { w: 256, h: 1024, floor: 128 }, BIG]), lines);
    assert.notEqual(s[0], s[2]);
  });

  test('areas that are not playable get no section; section ids are numbered from 0 by lowest area', async () => {
    const s = await run(rects([BIG, { w: 128, h: 64 }, BIG]), [], new Set([0, 1]));
    assert.equal(s[2], null);
    assert.equal(s[0], 0);
  });
});

describe('regionsFromSections (BL5 rework)', () => {
  test('seeds name their section; several seeds join names; sections without one are unnamed, numbered', async () => {
    const { regionsFromSections } = await load();
    const sections = [0, 0, 1, 2, 2, null];
    const r = regionsFromSections(sections, [seed('weapon:1', 0, 'rocket launcher'), seed('secret:1', 1, 'secret (sector 1)'),
      seed('weapon:9', 3, 'shotgun')]);
    assert.deepEqual(r.regions, [
      { id: 'weapon:1', name: 'rocket launcher + secret (sector 1)', seeds: ['weapon:1', 'secret:1'], areas: [0, 1] },
      { id: 'section:2', name: 'unnamed 1', seeds: [], areas: [2] },
      { id: 'weapon:9', name: 'shotgun', seeds: ['weapon:9'], areas: [3, 4] },
    ]);
    assert.deepEqual(r.areaRegion, ['weapon:1', 'weapon:1', 'section:2', 'weapon:9', 'weapon:9', null]);
  });

  test('pins move areas to a seed\'s region; seeds in areas without a section are dropped', async () => {
    const { regionsFromSections } = await load();
    const r = regionsFromSections([0, 0, 1], [seed('a', 0), seed('b', 2), seed('c', 9)], { pins: { 1: 'b' } });
    assert.deepEqual(r.areaRegion, ['a', 'b', 'b']);
    assert.deepEqual(r.regions.map(x => x.id), ['a', 'b']);
  });
});

describe('regions with the same name merge (BL5 naming)', () => {
  test('two regions named the same (case and outer spaces aside) become one, adjacent or not', async () => {
    const { regionsFromSections } = await load();
    const sections = [0, 1, 2, 3];
    const r = regionsFromSections(sections, [seed('a', 0, 'Courtyard'), seed('b', 1, 'hall'), seed('c', 3, ' courtyard ')]);
    assert.deepEqual(r.regions, [
      { id: 'a', name: 'Courtyard', seeds: ['a', 'c'], areas: [0, 3] },
      { id: 'b', name: 'hall', seeds: ['b'], areas: [1] },
      { id: 'section:2', name: 'unnamed 1', seeds: [], areas: [2] },
    ]);
    assert.deepEqual(r.areaRegion, ['a', 'b', 'section:2', 'a']);
  });

  test('a pin to a merged-away seed lands in the merged region', async () => {
    const { regionsFromSections } = await load();
    const r = regionsFromSections([0, 1, 2], [seed('a', 0, 'x'), seed('c', 2, 'X')], { pins: { 1: 'c' } });
    assert.deepEqual(r.areaRegion, ['a', 'a', 'a']);
    assert.equal(r.regions.length, 1);
  });
});

describe('end heights in jumps (BL5 follow-up)', () => {
  test('regression: a jump used the start height of a floor that a trigger lowers', async () => {
    const { sectorGraph, reachable } = await load();
    // 0 (floor -32) | 1 starts at 32, lowered to the lowest neighbour (-32) | pit 2 (-80) | ledge 3 (8)
    // before the trigger 1 cannot be climbed onto; after it, the ledge is 40 above it: never reachable
    const m = rowMap([{ floor: -32, ceiling: 256 }, { floor: 32, ceiling: 256 }, { floor: -80, ceiling: 256 }, { floor: 8, ceiling: 256 }]);
    const g = sectorGraph(m, [sp(7, { special: 38, tag: 4, trigger: 'W1', category: 'floor', action: 'Floor lower to lowest adjacent', affects: [1] })]);
    assert.ok(!reachable(g, 0).has(3));
  });
});
