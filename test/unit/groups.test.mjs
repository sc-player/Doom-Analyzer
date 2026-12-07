// BL20 (user, 2026-12-06): region groups, named areas made of regions (STRG MAP04: lower base, lower canyon, upper base,
// upper canyon), kept in regions.json; a region can be in several groups. A run's time in a group is every stretch of
// consecutive visits to its regions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupSpans } from '../../scripts/lib/groups.mjs';

const visits = [['yard', 0, 100], ['hall', 100, 50], ['yard', 150, 30], ['exit', 180, 20]].map(([region, enter, tics]) => ({ region, enter, tics }));
const groups = [{ name: 'outside', regions: ['yard'] }, { name: 'building', regions: ['hall', 'exit'] }, { name: 'ground floor', regions: ['yard', 'hall'] }];

test('each stretch of consecutive visits to a group\'s regions is one span, in time order; a region can be in several groups', () => {
  assert.deepEqual(groupSpans(visits, groups), [
    { group: 'outside', enter: 0, leave: 100, tics: 100 },
    { group: 'ground floor', enter: 0, leave: 180, tics: 180 },
    { group: 'building', enter: 100, leave: 150, tics: 50 },
    { group: 'outside', enter: 150, leave: 180, tics: 30 },
    { group: 'building', enter: 180, leave: 200, tics: 20 },
  ]);
});

test('no groups or no visits: no spans', () => {
  assert.deepEqual(groupSpans(visits, []), []);
  assert.deepEqual(groupSpans([], groups), []);
});
