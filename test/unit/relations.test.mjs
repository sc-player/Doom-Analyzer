// Regions compared with their neighbours (user, 2026-12-05): relative height and direction, area groups with height
// rank and side, the region's role in the layout, entrances between groups, monster density against the group.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { regionRelations, sectorCentroids } from '../../scripts/lib/relations.mjs';

// An outdoor canyon of three regions in a row (west low, middle, east high ledge), a building (hall + a small closet)
// north of the middle one; the closet's only way in is the hall.
const link = (to, kind = 'open') => ({ to, kinds: [kind] });
const R = [
  { id: 'west', centroid: { x: 0, y: 0 }, area: 400000, floor: -128, outdoor: 1, monsters: 2, links: [link('mid', 'step')] },
  { id: 'mid', centroid: { x: 1000, y: 0 }, area: 400000, floor: 0, outdoor: 1, monsters: 2, links: [link('west', 'step'), link('east', 'gap'), link('hall', 'door')] },
  { id: 'east', centroid: { x: 2000, y: 0 }, area: 50000, floor: 160, outdoor: 1, monsters: 8, links: [link('mid', 'gap')] },
  { id: 'hall', centroid: { x: 1000, y: 1200 }, area: 300000, floor: 0, outdoor: 0, monsters: 1, links: [link('mid', 'door'), link('closet')] },
  { id: 'closet', centroid: { x: 1000, y: 1500 }, area: 20000, floor: 0, outdoor: 0, monsters: 0, links: [link('hall')] },
];

describe('regionRelations', () => {
  const rel = regionRelations(R);
  const of = id => rel.regions.find(r => r.id === id);

  test('neighbours: direction (compass, centre to centre) and height difference; overlooks the ones 64+ lower', () => {
    assert.deepEqual(of('mid').neighbours, [
      { to: 'west', dir: 'W', dz: -128, kinds: ['step'] }, { to: 'east', dir: 'E', dz: 160, kinds: ['gap'] },
      { to: 'hall', dir: 'N', dz: 0, kinds: ['door'] }]);
    assert.deepEqual(of('mid').overlooks, ['west']);
    assert.deepEqual(of('east').overlooks, ['mid']);
  });

  test('groups: connected regions of the same openness; rank by floor height and side from the group centre', () => {
    assert.deepEqual(rel.groups.map(g => [g.id, g.outdoor, g.regions]), [['group 1', true, ['west', 'mid', 'east']], ['group 2', false, ['hall', 'closet']]]);
    assert.deepEqual([of('west').rank, of('mid').rank, of('east').rank], ['lower', 'middle', 'upper']);
    assert.deepEqual([of('west').side, of('east').side], ['W', 'E']);
  });

  test('roles: hub, dead end, connector, ledge, chokepoint; entrances to other groups; nearest region of another group', () => {
    assert.ok(of('mid').role.includes('chokepoint'));
    assert.ok(of('closet').role.includes('dead end'));
    assert.ok(of('east').role.includes('ledge'));              // small, raised above its only neighbour
    assert.ok(of('hall').role.includes('chokepoint'));         // the only way to the closet
    assert.deepEqual(of('mid').entranceTo, ['group 2']);
    assert.deepEqual(of('hall').entranceTo, ['group 1']);
    assert.deepEqual(of('west').nearestOther, { id: 'hall', distance: 1562 });
  });

  test('monster density against the group (monsters per area, x the group mean)', () => {
    assert.ok(of('east').density > 2);                         // 8 monsters on a small ledge
    assert.ok(of('west').density < 1);
  });
});

describe('sectorCentroids', () => {
  test('centre of each sector from its lines (holes accounted for)', () => {
    const SQ = (x, y, s) => [{ x, y }, { x, y: y + s }, { x: x + s, y: y + s }, { x: x + s, y }];
    const map = {
      vertices: [...SQ(0, 0, 256)],
      lines: [[0, 1], [1, 2], [2, 3], [3, 0]].map(([v1, v2]) => ({ v1, v2, frontSector: 0, backSector: null })),
    };
    assert.deepEqual(sectorCentroids(map), { 0: { x: 128, y: 128 } });
  });
});
