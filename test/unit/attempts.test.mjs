// Attempts on the route (user, 2026-12-05): an attempt maps onto the map's declared fights (fights.json, in route order)
// by its milestones and region visits: the fights it got through, the fight it ended in (death or reset) and how far
// in it got; off route when it skipped a fight that a later one depends on. Finished runs map the same way.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { attemptProgress, fightFunnel } from '../../scripts/lib/attempts.mjs';

// route: fight a (start -> got:shotgun), b and c (got:shotgun -> key:blue-card, split where region C is entered), d
// (key:blue-card -> exit)
const FIGHTS = [
  { id: 'a', from: 'start', to: 'got:shotgun' },
  { id: 'b', from: 'got:shotgun', to: 'key:blue-card', endAt: 'C' },
  { id: 'c', from: 'got:shotgun', to: 'key:blue-card', startAt: 'C' },
  { id: 'd', from: 'key:blue-card', to: 'exit' },
];
const MS = [{ id: 'got:shotgun', tic: 100 }, { id: 'key:blue-card', tic: 900 }, { id: 'exit', tic: 1500 }];
const VISITS = [{ region: 'A', enter: 0 }, { region: 'B', enter: 120 }, { region: 'C', enter: 500 }, { region: 'D', enter: 950 }];

describe('attemptProgress', () => {
  test('a finished run gets through every fight, each with its span', () => {
    const p = attemptProgress(MS, FIGHTS, { visits: VISITS, kills: [], end: 1500, cause: 'exit' });
    assert.deepEqual(p.completed.map(f => [f.id, f.start, f.end]), [['a', 0, 100], ['b', 100, 500], ['c', 500, 900], ['d', 900, 1500]]);
    assert.equal(p.endedIn, null);
    assert.equal(p.offRoute, false);
  });

  test('an attempt that dies inside a piece ends in it: how long it was in and the kills there', () => {
    const p = attemptProgress(MS.slice(0, 1), FIGHTS, {
      visits: VISITS.slice(0, 3), kills: [50, 300, 520, 600], end: 700, cause: 'death' });
    assert.deepEqual(p.completed.map(f => f.id), ['a', 'b']);
    assert.deepEqual(p.endedIn, { id: 'c', start: 500, tics: 200, kills: 2, cause: 'death' });
    assert.equal(p.offRoute, false);
  });

  test('a piece is got through when its end region is entered, even before the next milestone', () => {
    const p = attemptProgress(MS.slice(0, 1), FIGHTS, { visits: VISITS.slice(0, 3), kills: [], end: 501, cause: 'reset' });
    assert.deepEqual(p.completed.map(f => f.id), ['a', 'b']);
    assert.deepEqual(p.endedIn, { id: 'c', start: 500, tics: 1, kills: 0, cause: 'reset' });
  });

  test('an attempt that ends before its first milestone ends in the first fight', () => {
    const p = attemptProgress([], FIGHTS, { visits: VISITS.slice(0, 1), kills: [10], end: 60, cause: 'reset' });
    assert.deepEqual(p.completed, []);
    assert.deepEqual(p.endedIn, { id: 'a', start: 0, tics: 60, kills: 1, cause: 'reset' });
  });

  test('off route: a fight never starts while a later one does (e.g. the blue key before the shotgun)', () => {
    const ms = [{ id: 'key:blue-card', tic: 400 }];
    const p = attemptProgress(ms, FIGHTS, { visits: VISITS.slice(0, 2), kills: [], end: 600, cause: 'death' });
    assert.deepEqual(p.completed, []);
    assert.equal(p.endedIn.id, 'a');
    assert.equal(p.offRoute, true);
  });
});

describe('fightFunnel', () => {
  test('per fight: entered, got through, ended there by death or reset, best and median time of those got through', () => {
    const P = [
      { completed: [{ id: 'a', start: 0, end: 100 }, { id: 'b', start: 100, end: 300 }], endedIn: null, offRoute: false },
      { completed: [{ id: 'a', start: 0, end: 120 }], endedIn: { id: 'b', start: 120, tics: 50, kills: 1, cause: 'death' }, offRoute: false },
      { completed: [{ id: 'a', start: 0, end: 90 }], endedIn: { id: 'b', start: 90, tics: 10, kills: 0, cause: 'reset' }, offRoute: false },
      { completed: [], endedIn: { id: 'a', start: 0, tics: 40, kills: 0, cause: 'reset' }, offRoute: true },
    ];
    assert.deepEqual(fightFunnel([{ id: 'a' }, { id: 'b' }], P), [
      { id: 'a', entered: 3, through: 3, died: 0, reset: 0, best: 90, median: 100 },
      { id: 'b', entered: 3, through: 1, died: 1, reset: 1, best: 200, median: 200 },
    ]);
  });
});

describe('bestRoute', () => {
  test('the route an attempt fits: on route first, then most fights got through, then the earlier route', async () => {
    const { bestRoute } = await import('../../scripts/lib/attempts.mjs');
    const P = { r1: { completed: [1, 2, 3], endedIn: { id: 'x' }, offRoute: true }, r2: { completed: [1], endedIn: { id: 'y' }, offRoute: false },
      r3: { completed: [1, 2], endedIn: { id: 'z' }, offRoute: false }, r4: { completed: [1, 2], endedIn: { id: 'w' }, offRoute: false } };
    const pick = bestRoute(['r1', 'r2', 'r3', 'r4'].map(id => ({ id })), r => P[r.id]);
    assert.equal(pick.route.id, 'r3');
    assert.equal(pick.progress, P.r3);
  });
});

describe('attemptProgress: a fight whose start milestone was never reached (BR3 coverage)', () => {
  test('the attempt ended between fights: the fight it was heading into, from where the last one ended', () => {
    const fights = [{ id: 'a', from: 'start', to: 'm1' }, { id: 'b', from: 'm2', to: 'm3' }];
    const p = attemptProgress([{ id: 'm1', tic: 100 }], fights, { kills: [10, 120, 140, 400], end: 200, cause: 'death' });
    assert.deepEqual(p.completed, [{ id: 'a', start: 0, end: 100 }]);
    assert.deepEqual(p.endedIn, { id: 'b', start: 100, tics: 100, kills: 2, cause: 'death' });
    assert.equal(p.offRoute, false);
  });

  test('when the very first fight never started, it counts from tic 0', () => {
    const p = attemptProgress([], [{ id: 'x', from: 'zzz', to: 'm1' }], { kills: [5, 50], end: 80, cause: 'reset' });
    assert.deepEqual(p.completed, []);
    assert.deepEqual(p.endedIn, { id: 'x', start: 0, tics: 80, kills: 2, cause: 'reset' });
  });
});
