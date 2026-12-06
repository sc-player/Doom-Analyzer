// Route tree (user, 2026-12-05: attempts are runs too; how many routes are there and which collapse): every run, finished
// or not, as its order of milestone units; finished orders are the routes, branch points show where runs split.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

const load = () => import('../../scripts/lib/routetree.mjs');
// a run: name, how it ended, and its milestone units as [key, tic]
const run = (name, end, units) => ({ name, end, units: units.map(([key, tic]) => ({ key, tic })) });

describe('routeTree', () => {
  test('routes are the finished runs\' unit orders, fastest best first, with their finished runs', async () => {
    const { routeTree } = await load();
    const t = routeTree([
      run('a', 'exit', [['x', 10], ['y', 20], ['exit', 30]]),
      run('b', 'exit', [['x', 12], ['z', 18], ['exit', 25]]),
      run('c', 'exit', [['x', 11], ['y', 22], ['exit', 33]]),
    ]);
    assert.deepEqual(t.routes.map(r => [r.units, r.runs, r.best]), [
      [['x', 'z', 'exit'], ['b'], 25],
      [['x', 'y', 'exit'], ['a', 'c'], 30],
    ]);
  });

  test('an attempt counts on a route once it got past where that route parts from the others; before that it is shared', async () => {
    const { routeTree } = await load();
    const t = routeTree([
      run('a', 'exit', [['x', 10], ['y', 20], ['exit', 30]]),
      run('b', 'exit', [['x', 12], ['z', 18], ['exit', 25]]),
      run('d1', 'death', [['x', 10], ['y', 21]]),     // on route x y
      run('d2', 'death', [['x', 11]]),                // died before the routes part: shared
      run('d3', 'reset', [['x', 9], ['z', 15]]),      // on route x z
    ]);
    assert.deepEqual(t.routes.map(r => [r.units.join(' '), r.attempts]), [['x z exit', ['d3']], ['x y exit', ['d1']]]);
    assert.deepEqual(t.shared, ['d2']);
  });

  test('branch points: where runs split, per side how many reached it, finished, ended there, and the best time to it', async () => {
    const { routeTree } = await load();
    const t = routeTree([
      run('a', 'exit', [['x', 10], ['y', 20], ['exit', 30]]),
      run('b', 'exit', [['x', 12], ['z', 18], ['exit', 25]]),
      run('d1', 'death', [['x', 10], ['y', 21]]),
      run('d2', 'death', [['x', 11]]),
      run('d3', 'reset', [['x', 9], ['z', 15]]),
    ]);
    assert.deepEqual(t.branches, [{
      after: ['x'], reached: 5, endedHere: 1,
      sides: [
        { key: 'y', reached: 2, finished: 1, endedHere: 1, best: 20, route: true },
        { key: 'z', reached: 2, finished: 1, endedHere: 1, best: 15, route: true },
      ],
    }]);
  });

  test('a branch no finished run took shows as an attempts-only side (route: false); routes do not count it', async () => {
    const { routeTree } = await load();
    const t = routeTree([
      run('a', 'exit', [['x', 10], ['y', 20], ['exit', 30]]),
      run('e1', 'death', [['x', 10], ['w', 14]]),
      run('e2', 'death', [['x', 10], ['w', 15], ['v', 19]]),
    ]);
    assert.deepEqual(t.routes.map(r => [r.units.join(' '), r.attempts]), [['x y exit', []]]);
    assert.deepEqual(t.branches[0].sides.map(s => [s.key, s.reached, s.route]), [['y', 1, true], ['w', 2, false]]);
    assert.deepEqual(t.offRoute, ['e1', 'e2']);
  });

  test('a route that only splits a unit another finished run has merged is the same route (no new threshold)', async () => {
    const { routeTree } = await load();
    // b reached y and w more than 2 s apart; a had them as one unit 'w+y': the same milestones in the same order
    const t = routeTree([
      run('a', 'exit', [['x', 10], ['w+y', 20], ['exit', 30]]),
      run('b', 'exit', [['x', 11], ['y', 20], ['w', 23], ['exit', 31]]),
      run('d', 'death', [['x', 10], ['y', 21], ['w', 24]]),      // merged the same way, so it is on the route
      run('o', 'death', [['y', 5], ['x', 9]]),                   // 'x+y' is no finished run's unit: not merged
    ]);
    assert.deepEqual(t.routes.map(r => [r.units, r.runs, r.attempts]), [[['x', 'w+y', 'exit'], ['a', 'b'], ['d']]]);
    assert.deepEqual(t.offRoute, ['o']);
  });

  test('a run with no units (reset at the start) reaches nothing: shared', async () => {
    const { routeTree } = await load();
    const t = routeTree([run('a', 'exit', [['x', 10], ['exit', 20]]), run('r', 'reset', [])]);
    assert.deepEqual(t.shared, ['r']);
    assert.deepEqual(t.branches, []);
  });
});
