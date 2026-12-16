// BL17 (user, 2026-12-06): region links that match what the player can pass. A layer over sectorGraph that leaves the
// graph (and so the regions) unchanged: accessGraph adds who can open each door and how wide each opening is, and
// reachableWith walks it, picking up keys and triggers on the way.
//   - a use line works only from its front side (P_UseSpecialLine): a manual door opens from the side(s) its use lines face
//   - a door opened from elsewhere (switch, walk-over or shot line) is passable once that line's front area is reached,
//     and stays open (a map that needs it to close would not be finishable: user, 2026-12-06)
//   - a keyed door needs its key, picked up from the area the key thing is in
//   - an opening narrower than the player (32) is not passable; exactly 32 is (a squeeze glide gets in: user, 2026-12-06)
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

const load = async () => ({ ...(await import('../../scripts/lib/regions.mjs')), ...(await import('../../scripts/lib/access.mjs')) });

// A row of 128x128 sectors (as in regions.test.mjs): sector i spans x 128i..128(i+1); the wall between i and i+1 is line
// 100 + i, front sector i, back i + 1. Outer walls are one-sided (ids from 0).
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
    lines.push({ id: 100 + i, v1: v(x, 0), v2: v(x, 128), flags: o.flags ?? 4, special: o.special ?? 0, tag: o.tag ?? 0, frontSector: i, backSector: i + 1 });
  }
  return { map: 'MAP01', vertices, lines,
    sectors: sectors.map((s, i) => ({ id: i, floor: 0, ceiling: 128, floorTex: 'FLAT', ceilingTex: 'FLAT', light: 160, special: 0, tag: 0, ...s })) };
}
// turn a two-sided line round (its front faces the other sector)
const flip = (m, id) => { const l = m.lines.find(x => x.id === id); [l.v1, l.v2] = [l.v2, l.v1]; [l.frontSector, l.backSector] = [l.backSector, l.frontSector]; return m; };
const sp = (id, o) => ({ id, special: 1, tag: 0, trigger: 'DR', category: 'door', action: 'Door', key: null, monstersOnly: false,
  frontSector: null, backSector: null, secretLine: false, affects: [], ...o });
const key = (colour, sector) => ({ id: 900 + sector, name: `${colour} keycard`, category: 'key', key: colour, sector });

// Two 128x128 rooms side by side whose shared wall (x = 128) is impassable except for one opening `open` units wide in
// the middle.
function narrowMap(open) {
  const vertices = [{ x: 0, y: 0 }, { x: 128, y: 0 }, { x: 256, y: 0 }, { x: 256, y: 128 }, { x: 128, y: 128 }, { x: 0, y: 128 },
    { x: 128, y: 64 - open / 2 }, { x: 128, y: 64 + open / 2 }];
  const one = (id, a, b, s) => ({ id, v1: a, v2: b, flags: 1, special: 0, tag: 0, frontSector: s, backSector: null });
  const two = (id, a, b, flags) => ({ id, v1: a, v2: b, flags, special: 0, tag: 0, frontSector: 0, backSector: 1 });
  return { map: 'MAP01', vertices,
    lines: [one(0, 0, 1, 0), one(1, 4, 5, 0), one(2, 5, 0, 0), one(3, 1, 2, 1), one(4, 2, 3, 1), one(5, 3, 4, 1),
      two(10, 1, 6, 5), two(11, 6, 7, 4), two(12, 7, 4, 5)],
    sectors: [0, 1].map(id => ({ id, floor: 0, ceiling: 128, floorTex: 'FLAT', ceilingTex: 'FLAT', light: 160, special: 0, tag: 0 })) };
}
// A corridor (sector 0, 64 deep) between a south room (1) and a north room (2), with a row of three closed red key door
// posts (sectors 3-5, 16x8, used from the corridor) across it, `gap` apart and `gap` from the walls. STRG MAP04's bars
// between the vile room and the arena antechamber: the gaps are floor of the corridor sector itself, not links.
function postsMap(gap) {
  const W = 4 * gap + 48, vertices = [], lines = [], lj = [];
  const v = (x, y) => { const i = vertices.findIndex(p => p.x === x && p.y === y); if (i >= 0) return i; vertices.push({ x, y }); return vertices.length - 1; };
  let id = 0;
  const line = (a, b, front, back = null, flags = back == null ? 1 : 4) => { lines.push({ id, v1: v(...a), v2: v(...b), flags, special: 0, tag: 0, frontSector: front, backSector: back }); return id++; };
  line([0, 0], [0, 64], 0); line([W, 64], [W, 0], 0);                                   // corridor side walls
  line([W, -64], [0, -64], 1); line([0, -64], [0, 0], 1); line([W, 0], [W, -64], 1);    // south room
  line([0, 128], [W, 128], 2); line([0, 64], [0, 128], 2); line([W, 128], [W, 64], 2);  // north room
  line([0, 0], [W, 0], 1, 0); line([W, 64], [0, 64], 2, 0);                             // the room openings, full width
  for (let k = 0; k < 3; k++) {
    const a = gap + k * (16 + gap), s = 3 + k;
    for (const [p, q] of [[[a, 28], [a + 16, 28]], [[a + 16, 28], [a + 16, 36]], [[a + 16, 36], [a, 36]], [[a, 36], [a, 28]]]) {
      const lid = line(p, q, 0, s);
      lj.push(sp(lid, { special: 33, trigger: 'D1', key: 'red', frontSector: 0, backSector: s, affects: [s] }));
    }
  }
  const sec = (sid, o = {}) => ({ id: sid, floor: 0, ceiling: 128, floorTex: 'FLAT', ceilingTex: 'FLAT', light: 160, special: 0, tag: 0, ...o });
  return { map: { map: 'MAP01', vertices, lines, sectors: [sec(0), sec(1), sec(2), sec(3, { ceiling: 0 }), sec(4, { ceiling: 0 }), sec(5, { ceiling: 0 })] },
    lines: lj, key: { ...key('red', 1), x: W / 2, y: -32 } };
}
// A west room (0), two 16x16 floor tiles side by side (1 and 2, same floor and ceiling as the rooms: only their boundaries
// are 16 long) and an east room. The tiles together are a 32-wide passage; `tiles` = 1 leaves one tile, a 16-wide slit
// walled in on both sides. Holy Hell MAP01's cross corridor is a grid of such tiles.
function tilesMap(tiles) {
  const vertices = [], lines = [];
  const v = (x, y) => { const i = vertices.findIndex(p => p.x === x && p.y === y); if (i >= 0) return i; vertices.push({ x, y }); return vertices.length - 1; };
  let id = 0;
  const one = (a, b, s) => lines.push({ id: id++, v1: v(...a), v2: v(...b), flags: 1, special: 0, tag: 0, frontSector: s, backSector: null });
  const two = (a, b, f, k) => lines.push({ id: id++, v1: v(...a), v2: v(...b), flags: 4, special: 0, tag: 0, frontSector: f, backSector: k });
  const east = tiles === 2 ? 3 : 2;
  one([0, 0], [128, 0], 0); one([128, 128], [0, 128], 0); one([0, 128], [0, 0], 0);
  one([128, 0], [128, 48], 0); two([128, 48], [128, 64], 0, 1);
  one([128, 48], [144, 48], 1);
  if (tiles === 2) { two([128, 64], [128, 80], 0, 2); two([128, 64], [144, 64], 1, 2); one([128, 80], [144, 80], 2); one([128, 80], [128, 128], 0); }
  else { one([128, 64], [144, 64], 1); one([128, 64], [128, 128], 0); }
  two([144, 48], [144, 64], 1, east); if (tiles === 2) two([144, 64], [144, 80], 2, east);
  one([144, 0], [272, 0], east); one([272, 0], [272, 128], east); one([272, 128], [144, 128], east);
  one([144, 0], [144, 48], east); one([144, tiles === 2 ? 80 : 64], [144, 128], east);
  const sec = i => ({ id: i, floor: 0, ceiling: 128, floorTex: 'FLAT', ceilingTex: 'FLAT', light: 160, special: 0, tag: 0 });
  return { map: { map: 'MAP01', vertices, lines, sectors: Array.from({ length: east + 1 }, (_, i) => sec(i)) }, east };
}
const reach = async (m, lines, things, from, opts) => {
  const { sectorGraph, accessGraph, reachableWith } = await load();
  const g = sectorGraph(m, lines);
  return reachableWith(accessGraph(m, lines, things, g), from, opts);
};

describe('accessGraph / reachableWith (BL17)', () => {
  test('a manual door opens only from the side its use line faces', async () => {
    const m = rowMap([{}, { ceiling: 0 }, {}], { 0: { special: 31 } });
    const lines = [sp(100, { special: 31, trigger: 'D1', frontSector: 0, backSector: 1, affects: [1] })];
    assert.ok((await reach(m, lines, [], 0)).has(2), 'through the door from its use side');
    const back = await reach(m, lines, [], 2);
    assert.ok(!back.has(0) && !back.has(1), 'the far side has no use line: the door stays shut');
  });

  test('regression: a door whose front sector also lies on the far side opens only from the piece its use line faces', async () => {
    // STRG MAP04's side stairs door (line 4117, door sector 373): sector 372 is the stairs and a piece of floor on the gorge
    // side. Here the far room (2) is made part of sector 0, so sector 0 is two pieces, one on each side of the door.
    const m = rowMap([{}, { ceiling: 0 }, {}], { 0: { special: 31 } });
    for (const l of m.lines) { if (l.frontSector === 2) l.frontSector = 0; if (l.backSector === 2) l.backSector = 0; }
    const lines = [sp(100, { special: 31, trigger: 'D1', frontSector: 0, backSector: 1, affects: [1] })];
    const { sectorGraph, accessGraph, reachableWith } = await load();
    const g = sectorGraph(m, lines);
    const [left, right] = g.sectorAreas[0];
    const acc = accessGraph(m, lines, [], g);
    assert.ok(reachableWith(acc, left).has(right), 'from the use side');
    assert.ok(!reachableWith(acc, right).has(left), 'the other piece of the same sector is not the use side');
  });

  test('a door with use lines on both faces opens from both sides', async () => {
    const m = flip(rowMap([{}, { ceiling: 0 }, {}], { 0: { special: 1 }, 1: { special: 1 } }), 101);
    const lines = [sp(100, { frontSector: 0, backSector: 1, affects: [1] }), sp(101, { frontSector: 2, backSector: 1, affects: [1] })];
    assert.ok((await reach(m, lines, [], 2)).has(0));
    assert.ok((await reach(m, lines, [], 0)).has(2));
  });

  test('a keyed door needs its key: picked up on the way, or left out with without', async () => {
    const m = rowMap([{}, { ceiling: 0 }, {}], { 0: { special: 26 } });
    const lines = [sp(100, { special: 26, key: 'blue', frontSector: 0, backSector: 1, affects: [1] })];
    assert.ok((await reach(m, lines, [key('blue', 0)], 0)).has(2), 'key in the start room');
    assert.ok(!(await reach(m, lines, [], 0)).has(2), 'no key on the map');
    assert.ok(!(await reach(m, lines, [key('blue', 0)], 0, { without: ['key:blue'] })).has(2), 'key left out');
  });

  test('a door opened from elsewhere is passable both ways once its trigger line is reached', async () => {
    // the switch is the start room's bottom wall (line 0): S1, tag 5, opens door sector 1; the door lines have no special
    const m = rowMap([{}, { ceiling: 0 }, {}]);
    const lines = [sp(0, { special: 103, tag: 5, trigger: 'S1', frontSector: 0, affects: [1] })];
    assert.ok((await reach(m, lines, [], 0)).has(2), 'switch pressed in the start room');
    assert.ok(!(await reach(m, lines, [], 0, { without: ['line:0'] })).has(2), 'switch left out');
    assert.ok(!(await reach(m, lines, [], 2)).has(0), 'the switch is on the other side');
  });

  test('a key behind a triggered door unlocks a keyed door further on (unlocks repeat until nothing changes)', async () => {
    // 0 | door 1 (switch in 0) | 2 holds the red key | keyed door 3 (used from 2) | 4
    const m = rowMap([{}, { ceiling: 0 }, {}, { ceiling: 0 }, {}], { 2: { special: 28 } });
    const lines = [sp(0, { special: 103, tag: 5, trigger: 'S1', frontSector: 0, affects: [1] }),
      sp(102, { special: 28, key: 'red', frontSector: 2, backSector: 3, affects: [3] })];
    assert.ok((await reach(m, lines, [key('red', 2)], 0)).has(4));
  });

  test('closed door posts inside an area: gaps under 32 between them pass only once the posts open (the bars)', async () => {
    const p = postsMap(16);
    assert.ok(!(await reach(p.map, p.lines, [p.key], 1, { without: ['key:red'] })).has(2), '16-wide gaps, posts shut');
    assert.ok((await reach(p.map, p.lines, [p.key], 1)).has(2), 'the red key opens the posts');
    const wide = postsMap(32);
    assert.ok((await reach(wide.map, wide.lines, [wide.key], 1, { without: ['key:red'] })).has(2), '32-wide gaps: through without opening');
  });

  test('an opening narrower than the player (32) is not passable; exactly 32 is', async () => {
    assert.ok(!(await reach(narrowMap(16), [], [], 0)).has(1), '16 wide: the bars');
    assert.ok((await reach(narrowMap(32), [], [], 0)).has(1), '32 wide: a squeeze glide');
  });
});

describe('regression: openings made of several tiles (R9, user, 2026-12-16)', () => {
  test('regression: floor tiles at one height side by side add up to the opening they make', async () => {
    const m = tilesMap(2);
    assert.ok((await reach(m.map, [], [], 0)).has(m.east), 'two 16-wide tiles side by side are a 32-wide passage');
  });
  test('a single 16-wide tile between two rooms is still a slit', async () => {
    const m = tilesMap(1);
    assert.ok(!(await reach(m.map, [], [], 0)).has(m.east), 'one 16-wide tile, walled in: not passable');
  });
});
