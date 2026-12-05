// Texture context (user, 2026-12-05: go by texture names for now): each wall texture and flat gets a rough class from
// its name; a region's context is the share of its wall area per material, of its floor area per liquid, how much of it
// is under sky, its height range, and a short label ("outdoor, rock, slime floor, big height changes").
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { textureClass, sectorAreas, regionContext } from '../../scripts/lib/textures.mjs';

describe('textureClass', () => {
  test('materials from name keywords, stock and common custom names', () => {
    const c = n => textureClass(n).material;
    assert.equal(c('ROCK3'), 'rock');
    assert.equal(c('ASHWALL4'), 'rock');
    assert.equal(c('FLATROCK'), 'rock');
    assert.equal(c('PTBRCK'), 'brick');
    assert.equal(c('BRICK7'), 'brick');
    assert.equal(c('METAL2'), 'metal');
    assert.equal(c('PTMETAL'), 'metal');
    assert.equal(c('COMPBLUE'), 'tech');
    assert.equal(c('STARTAN2'), 'tech');
    assert.equal(c('SUPPORT2'), 'metal');
    assert.equal(c('WOOD5'), 'wood');
    assert.equal(c('MARBLE1'), 'stone');
    assert.equal(c('STONE3'), 'stone');
    assert.equal(c('SKIN2'), 'flesh');
    assert.equal(c('SP_FACE1'), 'flesh');
    assert.equal(c('STEP1'), 'trim');
    assert.equal(c('DOORTRAK'), 'trim');
    assert.equal(c('LITE5'), 'trim');
    assert.equal(c('PTSCRP'), 'unknown');
  });

  test('sky and liquids from flat and wall names', () => {
    assert.equal(textureClass('F_SKY1').sky, true);
    assert.equal(textureClass('NUKAGE1').liquid, 'slime');
    assert.equal(textureClass('FWATER2').liquid, 'water');
    assert.equal(textureClass('LAVA1').liquid, 'lava');
    assert.equal(textureClass('BLOOD3').liquid, 'blood');
    assert.equal(textureClass('WFALL1').liquid, 'water');
    assert.equal(textureClass('FLATROCK').liquid ?? null, null);
    assert.equal(textureClass('-').material, 'none');
  });
});

// sector 0: a 256 x 256 square; sector 1: a 64 x 64 square inside it (a pillar or pool)
const SQ = (x, y, s) => [{ x, y }, { x, y: y + s }, { x: x + s, y: y + s }, { x: x + s, y }];
const MAP = {
  vertices: [...SQ(0, 0, 256), ...SQ(96, 96, 64)],
  // outer walls: one-sided, front = sector 0 (clockwise, interior on the right); inner square: front sector 0, back 1
  lines: [[0, 1], [1, 2], [2, 3], [3, 0]].map(([v1, v2], i) => ({ id: i, v1, v2, frontSector: 0, backSector: null, right: i, left: null }))
    .concat([[4, 7], [7, 6], [6, 5], [5, 4]].map(([v1, v2], i) => ({ id: 4 + i, v1, v2, frontSector: 0, backSector: 1, right: 4 + i, left: 8 + i }))),
  sides: [
    ...[0, 1, 2, 3].map(() => ({ upper: '-', lower: '-', middle: 'ROCK3', sector: 0 })),
    ...[0, 1, 2, 3].map(() => ({ upper: '-', lower: 'METAL2', middle: '-', sector: 0 })),   // the pool's rim, 0 high (no area)
    ...[0, 1, 2, 3].map(() => ({ upper: '-', lower: '-', middle: '-', sector: 1 })),
  ],
  sectors: [
    { id: 0, floor: 0, ceiling: 128, floorTex: 'FLATROCK', ceilingTex: 'F_SKY1', light: 160, damaging: false },
    { id: 1, floor: 0, ceiling: 128, floorTex: 'NUKAGE1', ceilingTex: 'F_SKY1', light: 160, damaging: true },
  ],
};

describe('sectorAreas', () => {
  test('area of each sector from its lines (holes subtracted)', () => {
    assert.deepEqual(sectorAreas(MAP), { 0: 256 * 256 - 64 * 64, 1: 64 * 64 });
  });
});

describe('regionContext', () => {
  test('wall material shares, floor liquids, sky share, heights and a label', () => {
    const c = regionContext(MAP, [0, 1]);
    assert.deepEqual(c.walls, { rock: 1 });
    assert.equal(c.outdoor, 1);
    assert.deepEqual(c.liquids, { slime: 0.063 });     // 64 x 64 of 256 x 256, shares rounded to 3 decimals
    assert.equal(c.heights.range, 0);
    assert.equal(c.label, 'outdoor, rock');
  });

  test('a liquid share of 15% or more and a height range of 256+ go in the label; unknown names are reported', () => {
    const map = structuredClone(MAP);
    map.vertices = [...SQ(0, 0, 128), ...SQ(32, 32, 64)];
    map.sectors[0].floor = 300;
    map.sectors[0].ceiling = 512;
    map.sectors[0].ceilingTex = 'CEIL5_1';
    map.sectors[1].ceilingTex = 'CEIL5_1';
    map.sides[0].middle = 'PTSCRP';
    const c = regionContext(map, [0, 1]);
    assert.equal(c.outdoor, 0);
    assert.equal(c.heights.range, 300);
    assert.ok(c.unknown > 0.2 && c.unknown < 0.3, String(c.unknown));
    assert.deepEqual(c.unknownNames, ['PTSCRP']);
    assert.equal(c.label, 'indoor, rock, slime floor, big height changes');
  });
});

describe('texture context: liquids on walls, unknown-heavy regions, per-WAD names', () => {
  test('waterfalls and nukage edges are liquid walls, not unknown', () => {
    assert.deepEqual(textureClass('WFALL1'), { material: 'liquid', liquid: 'water' });
    assert.deepEqual(textureClass('NUKEDGE1'), { material: 'liquid', liquid: 'slime' });
  });

  test('a per-WAD name list classifies custom names (case-insensitive), over the keywords', () => {
    assert.equal(textureClass('PTSCRP', { ptscrp: 'rock' }).material, 'rock');
    assert.equal(textureClass('PTBRCK', { PTBRCK: 'metal' }).material, 'metal');
  });

  test('half or more unknown wall area: the label names no material; the name list fixes it', () => {
    const map = structuredClone(MAP);
    for (const i of [0, 1, 2]) map.sides[i].middle = 'PTSCRP';
    assert.equal(regionContext(map, [0, 1]).label, 'outdoor, mostly unknown textures');
    assert.equal(regionContext(map, [0, 1], undefined, { PTSCRP: 'rock' }).label, 'outdoor, rock');
  });
});

describe('texture context: region edges only (user, 2026-12-05)', () => {
  test('walls between two sectors of the same region do not count; walls facing another region do, seen from inside', () => {
    const map = structuredClone(MAP);
    map.sectors[1].floor = 64;                   // the inner square is a raised platform: its rim shows a lower texture
    map.sides[4].lower = map.sides[5].lower = map.sides[6].lower = map.sides[7].lower = 'BRICK7';
    // one region holding both sectors: the platform's rim is inside the region
    assert.deepEqual(regionContext(map, [0, 1]).walls, { rock: 1 });
    // a region of the outer sector only: the rim faces another region, so it is part of the outline
    assert.deepEqual(regionContext(map, [0]).walls, { rock: 0.889, brick: 0.111 });   // 4 x 256 x 128 rock, 4 x 64 x 64 brick
  });
});

describe('texture context: reviewed labels (user, 2026-12-05: judged from the picture)', () => {
  test('a reviewed entry may be { material, liquid } and decides the liquid too, over the name', () => {
    const names = { SLIME01: { material: 'liquid', liquid: 'water' }, NUKEDGE1: 'rock', FLAT14: { material: 'tech' } };
    assert.deepEqual(textureClass('SLIME01', names), { material: 'liquid', liquid: 'water' });
    assert.deepEqual(textureClass('NUKEDGE1', names), { material: 'rock' });
    assert.deepEqual(textureClass('FLAT14', names), { material: 'tech' });
    assert.deepEqual(textureClass('NUKAGE1', names), { material: 'liquid', liquid: 'slime' });     // not reviewed: name hint
  });
});

describe('regression: reviewed labels were not used for floors', () => {
  test('regression: a floor reviewed as water still counted as slime by its name', () => {
    const c = regionContext(MAP, [0, 1], undefined, { NUKAGE1: { material: 'liquid', liquid: 'water' } });
    assert.deepEqual(c.liquids, { water: 0.063 });
  });
});

describe('regionContext: shape', () => {
  test('the shape: floor area, outline length and the average width (2 x area / outline)', () => {
    assert.deepEqual(regionContext(MAP, [0, 1]).shape, { area: 65536, outline: 1024, width: 128 });
  });
});

// Region edges by direction (user, 2026-12-05: Claude names regions from the description, e.g. rock and big height
// changes on both sides = canyon, a big drop on one side = cliff or ledge)
describe('regionEdges', () => {
  test('outline edges per compass direction (the way they face out): walls with height, rises, drops, level openings', async () => {
    const { regionEdges } = await import('../../scripts/lib/textures.mjs');
    // the outer sector alone: four 256-long walls 128 high; the pool (same floor) is a level opening on each side
    const e = regionEdges(MAP, [0]);
    for (const d of ['N', 'E', 'S', 'W']) assert.deepEqual(e[d].wall, { length: 256, height: 128 }, d);
    assert.equal(e.N.level, 64);
    const raised = structuredClone(MAP);
    raised.sectors[1].floor = 64;
    const r = regionEdges(raised, [0]);
    assert.deepEqual(r.N.rise, { length: 64, height: 64 });
    // seen from the platform, every side drops 64
    const p = regionEdges(raised, [1]);
    for (const d of ['N', 'E', 'S', 'W']) assert.deepEqual(p[d].drop, { length: 64, depth: 64 }, d);
    assert.equal(p.N.wall, undefined);
  });
});
