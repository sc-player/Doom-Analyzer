// BL25 AC7: routeDeaths, the per-route finish rate and deaths table (pure; the `routes deaths` command feeds it).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { routeDeaths } from '../../scripts/lib/routedeaths.mjs';

const R1 = { id: 'r1', name: 'r1', units: ['a', 'b+exit'], finished: true };
const R2 = { id: 'r2', name: 'r2', units: ['a', 'c'], finished: false };
const R3 = { id: 'r3', name: 'r3', units: ['z'], finished: false };
const regionAt = s => (s === 1 ? 'yard' : s === 2 ? 'hall' : null);
const attempt = (name, units, cause, killer, endSector, endTic = '100') =>
  ({ name, units, cause, killer, endSector: String(endSector), endX: '0', endY: '0', deathX: '', deathY: '', endTic });
const run = (name, units) => ({ name, units });

// the shared fixture, built fresh by each caller
function shared() {
  const runs = [run('f1', ['a', 'b+exit']), run('f2', ['a', 'b+exit']), run('f3', ['a', 'c+exit'])];
  const attempts = [
    attempt('A1', ['a'], 'death', 'POSS', 1),
    attempt('A2', ['a'], 'death', 'POSS', 1),
    attempt('A3', ['a', 'c'], 'death', 'TROO', 2),
    attempt('A4', ['a'], 'reset', '', 1),
    attempt('A5', [], 'reset', '', 1),
  ];
  return { routes: [R1, R2, R3], runs, attempts };
}
const byId = (rows, id) => rows.find(r => r.id === id);
const compute = () => { const d = shared(); return routeDeaths(d.routes, d.runs, d.attempts, regionAt); };

describe('routeDeaths', () => {
  test('counts finished runs and prefix-matching attempts per route', () => {
    const rows = compute();
    const r1 = byId(rows, 'r1'), r2 = byId(rows, 'r2');
    assert.equal(r1.finished, 2);
    assert.equal(r1.attempts, 3);
    assert.ok(Math.abs(r1.finishRate - 0.4) < 1e-9);
    assert.equal(r1.deaths, 2);
    assert.equal(r1.resets, 1);
    assert.equal(r2.finished, 0);
    assert.equal(r2.attempts, 4);
    assert.equal(r2.finishRate, 0);
    assert.equal(r2.deaths, 3);
    assert.equal(r2.resets, 1);
  });

  test('an attempt that matches several routes counts on each', () => {
    const rows = compute();
    assert.equal(byId(rows, 'r1').attempts + byId(rows, 'r2').attempts, 7);
    assert.equal(shared().attempts.length, 5);
  });

  test('top region and top killer come from the deaths', () => {
    const rows = compute();
    for (const id of ['r1', 'r2']) {
      const r = byId(rows, id);
      assert.equal(r.topRegion, 'yard', id);
      assert.equal(r.topRegionDeaths, 2, id);
      assert.equal(r.topKiller, 'POSS', id);
      assert.equal(r.topKillerN, 2, id);
    }
  });

  test('a route nobody follows gives zeros', () => {
    const r3 = byId(compute(), 'r3');
    assert.equal(r3.finished, 0);
    assert.equal(r3.attempts, 0);
    assert.equal(r3.finishRate, null);
    assert.equal(r3.deaths, 0);
    assert.equal(r3.resets, 0);
    assert.equal(r3.topRegion, null);
    assert.equal(r3.topRegionDeaths, 0);
    assert.equal(r3.topKiller, null);
    assert.equal(r3.topKillerN, 0);
  });

  test('resets alone leave top region and killer null', () => {
    const route = { id: 'x', name: 'x', units: ['a'], finished: false };
    const [r] = routeDeaths([route], [], [attempt('A1', ['a'], 'reset', '', 1), attempt('A2', ['a'], 'reset', '', 1)], regionAt);
    assert.equal(r.deaths, 0);
    assert.equal(r.resets, 2);
    assert.equal(r.topRegion, null);
    assert.equal(r.topKiller, null);
    assert.equal(r.finishRate, 0);
  });

  test('ties go to the first region of deathsByRegion and the first killer by name', () => {
    const route = { id: 'x', name: 'x', units: ['a'], finished: false };
    const attempts = [attempt('A1', ['a'], 'death', 'TROO', 1), attempt('A2', ['a'], 'death', 'TROO', 1),
      attempt('A3', ['a'], 'death', 'POSS', 2), attempt('A4', ['a'], 'death', 'POSS', 2)];
    const [r] = routeDeaths([route], [], attempts, regionAt);
    assert.equal(r.topRegion, 'hall');
    assert.equal(r.topRegionDeaths, 2);
    assert.equal(r.topKiller, 'POSS');
    assert.equal(r.topKillerN, 2);
  });

  test('the killer is summed over regions, the region by deaths', () => {
    const route = { id: 'x', name: 'x', units: ['a'], finished: false };
    const attempts = [attempt('A1', ['a'], 'death', 'POSS', 1), attempt('A2', ['a'], 'death', 'TROO', 2), attempt('A3', ['a'], 'death', 'TROO', 2)];
    const [r] = routeDeaths([route], [], attempts, regionAt);
    assert.equal(r.topRegion, 'hall');
    assert.equal(r.topRegionDeaths, 2);
    assert.equal(r.topKiller, 'TROO');
    assert.equal(r.topKillerN, 2);
  });

  test('a run split where the route joins units still follows it', () => {
    const route = { id: 'x', name: 'x', units: ['a+b', 'x+exit'], finished: true };
    const [r] = routeDeaths([route], [run('f1', ['a', 'b', 'x+exit'])], [], regionAt);
    assert.equal(r.finished, 1);
  });

  test('a finished route that no finished run follows has rate 0 only with attempts', () => {
    const [withAttempt] = routeDeaths([R1], [], [attempt('A1', ['a'], 'death', 'POSS', 1)], regionAt);
    assert.equal(withAttempt.finished, 0);
    assert.equal(withAttempt.attempts, 1);
    assert.equal(withAttempt.finishRate, 0);
    const [none] = routeDeaths([R1], [], [], regionAt);
    assert.equal(none.finishRate, null);
  });

  test('routes without units are left out and the input order is kept', () => {
    const noUnits = { id: 'n', name: 'n', units: [], finished: false, noUnits: true };
    const rows = routeDeaths([noUnits, R1], [], [], regionAt);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].id, 'r1');
    assert.deepEqual(routeDeaths([R3, R1, R2], [], [], regionAt).map(r => r.id), ['r3', 'r1', 'r2']);
  });

  test('a death in a place no region covers has a null top region with its deaths', () => {
    const route = { id: 'x', name: 'x', units: ['a'], finished: false };
    const [r] = routeDeaths([route], [], [attempt('A1', ['a'], 'death', 'POSS', 9)], regionAt);
    assert.equal(r.topRegion, null);
    assert.equal(r.topRegionDeaths, 1);
    assert.equal(r.topKiller, 'POSS');
  });
});

// BL24 AC5: one de-duplicated total over the listed routes.
describe('routeDeathsTotal (BL24 AC5)', () => {
  const total = async (routes, runs, attempts) => {
    const { routeDeathsTotal } = await import('../../scripts/lib/routedeaths.mjs');
    return routeDeathsTotal(routes, runs, attempts);
  };

  test('the total counts each attempt once though it is on several routes', async () => {
    const d = shared();
    const t = await total(d.routes, d.runs, d.attempts);
    assert.equal(t.attempts, 4);   // A1 A2 A3 A4; A5 has no units
    assert.equal(t.deaths, 3);     // A1 A2 A3
    assert.equal(t.resets, 1);     // A4
  });

  test('the total counts each finished run once', async () => {
    const d = shared();
    const t = await total(d.routes, d.runs, d.attempts);
    assert.equal(t.finished, 2);   // f3 [a, c+exit] follows no route
    assert.ok(Math.abs(t.finishRate - 2 / 6) < 1e-9, String(t.finishRate));
  });

  test('a finished run that follows two routes counts once', async () => {
    const x = { id: 'x', name: 'x', units: ['a', 'b+exit'], finished: true };
    const y = { id: 'y', name: 'y', units: ['a', 'b+exit'], finished: true };
    const rows = routeDeaths([x, y], [run('f', ['a', 'b+exit'])], [], regionAt);
    assert.deepEqual(rows.map(r => r.finished), [1, 1]);
    const t = await total([x, y], [run('f', ['a', 'b+exit'])], []);
    assert.equal(t.finished, 1);
  });

  test('a route list of one route gives that route\'s numbers', async () => {
    const d = shared();
    const t = await total([R1], d.runs, d.attempts);
    assert.equal(t.finished, 2);
    assert.equal(t.attempts, 3);
    assert.equal(t.deaths, 2);
    assert.equal(t.resets, 1);
    assert.ok(Math.abs(t.finishRate - 0.4) < 1e-9, String(t.finishRate));
  });

  test('nothing followed gives zeros and a null rate', async () => {
    const d = shared();
    const zero = { finished: 0, attempts: 0, finishRate: null, deaths: 0, resets: 0 };
    assert.deepEqual(await total([R3], d.runs, d.attempts), zero);
    const nu = { id: 'n', name: 'n', units: [], finished: false, noUnits: true };
    assert.deepEqual(await total([nu], d.runs, d.attempts), zero);
  });
});
