// Naming fights (user, 2026-12-06): names follow the regions and milestones. Milestones are named first (by Claude from
// what the map says about them, the user corrects), then each fight from its profile over every run through it: the
// regions passed through in order with time and kills in each, and what died. Pure: map data and runs in, data out.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

const load = () => import('../../scripts/lib/fightdescribe.mjs');

const regionOfSector = s => ({ 10: 'switch cave', 20: 'key pool', 30: 'secret nook', 40: 'ssg platform' }[s] ?? null);
const lines = [
  { id: 1, special: 23, tag: 7, trigger: 'S1', action: 'Floor lower to lowest adjacent', frontSector: 10, affects: [20] },
  { id: 2, special: 1, tag: 0, trigger: 'DR', action: 'Door open wait close', frontSector: 10, affects: [] },
  { id: 3, special: 11, tag: 0, trigger: 'S1', category: 'exit', action: 'Exit', frontSector: 40, affects: [] },
];
const things = [
  { id: 5, name: 'Red keycard', category: 'key', key: 'red', sector: 20 },
  { id: 6, name: 'Super shotgun', category: 'weapon', sector: 40 },
  { id: 7, name: 'Medikit', category: 'health', sector: 30 },
];

describe('describeMilestone', () => {
  test('a switch (tag): where it is pressed, what it does, and what sits on the sectors it moves', async () => {
    const { describeMilestone } = await load();
    assert.deepEqual(describeMilestone('tag:7', { lines, things, regionOfSector }), {
      id: 'tag:7', kind: 'switch',
      switches: [{ line: 1, trigger: 'S1', action: 'Floor lower to lowest adjacent', pressedIn: 'switch cave',
        moves: [{ sector: 20, region: 'key pool', things: ['Red keycard'] }] }],
    });
  });

  test('a secret, a key, a weapon and the exit: where they are', async () => {
    const { describeMilestone } = await load();
    const ctx = { lines, things, regionOfSector };
    assert.deepEqual(describeMilestone('secret:30', ctx), { id: 'secret:30', kind: 'secret', sector: 30, region: 'secret nook', things: ['Medikit'] });
    assert.deepEqual(describeMilestone('key:red-card', ctx), { id: 'key:red-card', kind: 'key', at: [{ thing: 'Red keycard', region: 'key pool' }] });
    assert.deepEqual(describeMilestone('got:super shotgun', ctx), { id: 'got:super shotgun', kind: 'weapon', at: [{ thing: 'Super shotgun', region: 'ssg platform' }] });
    assert.deepEqual(describeMilestone('exit', ctx), { id: 'exit', kind: 'exit', at: ['ssg platform'] });
  });
});

describe('fightProfile', () => {
  // two runs through the same fight: regions in order, per run on average; kills by the region you were in
  const run = (name, visits, kills) => ({ name, visits: visits.map(([region, enter]) => ({ region, enter })),
    kills: kills.map(([tic, thing]) => ({ tic, thing })) });
  const spans = [
    { run: run('a', [['hall', 0], ['loft', 100], ['ledge', 300]], [[120, 'POSS'], [150, 'POSS'], [320, 'TROO']]), start: 50, end: 350 },
    { run: run('b', [['hall', 0], ['loft', 80], ['ledge', 200]], [[90, 'POSS'], [210, 'TROO'], [220, 'TROO']]), start: 40, end: 250 },
  ];

  test('regions in the order runs go through them, with time and kills per run, and where most kills are', async () => {
    const { fightProfile } = await load();
    const p = fightProfile(spans);
    assert.equal(p.runs, 2);
    // hall: a 50..100 (50 tics), b 40..80 (40): 45 per run; loft: a 200, b 120: 160; ledge: a 50, b 50
    assert.deepEqual(p.regions.map(r => [r.region, r.runs, r.tics, r.kills]), [['hall', 2, 45, 0], ['loft', 2, 160, 1.5], ['ledge', 2, 50, 1.5]]);
    assert.deepEqual(p.things, [{ thing: 'POSS', perRun: 1.5 }, { thing: 'TROO', perRun: 1.5 }]);
    assert.deepEqual([p.tics, p.kills], [255, 3]);
    assert.deepEqual(p.mostKills, ['loft', 'ledge']);
  });

  test('no runs through it: an empty profile', async () => {
    const { fightProfile } = await load();
    assert.deepEqual(fightProfile([]), { runs: 0, tics: null, kills: null, regions: [], things: [], mostKills: [] });
  });
});
