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

  test('a sector a trigger moves (floor, ceiling, stairs) is linked as moving and passable', async () => {
    const { sectorGraph } = await load();
    const m = rowMap([{}, { floor: 128, ceiling: 128 }, {}]);
    const lines = [sp(7, { special: 38, tag: 4, trigger: 'W1', category: 'floor', action: 'Floor lower', affects: [1] })];
    const g = sectorGraph(m, lines);
    assert.deepEqual(pick(pair(g, 0, 1)), { kind: 'moving', ab: true, ba: true });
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
