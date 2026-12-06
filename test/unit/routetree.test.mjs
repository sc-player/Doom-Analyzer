// Route tree (user, 2026-12-05: attempts are runs too; how many routes are there and which collapse): every run, finished
// or not, as its order of milestone units. Routes come from attempts as well (user, 2026-12-06): every finished order
// is a route, and so is every place attempts went that no other run continued past (attempts-only routes).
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
    assert.deepEqual(t.routes.map(r => [r.units, r.runs, r.best, r.finished]), [
      [['x', 'z', 'exit'], ['b'], 25, true],
      [['x', 'y', 'exit'], ['a', 'c'], 30, true],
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

  test('a branch no finished run took is an attempts-only route: as far as its attempts got, with how far and how fast', async () => {
    const { routeTree } = await load();
    const t = routeTree([
      run('a', 'exit', [['x', 10], ['y', 20], ['exit', 30]]),
      run('e1', 'death', [['x', 10], ['w', 14]]),
      run('e2', 'death', [['x', 10], ['w', 15], ['v', 19]]),
      run('e3', 'reset', [['x', 10], ['w', 13], ['v', 18]]),
    ]);
    // e1 stopped at w, which only the x w v route passes: it is on it
    assert.deepEqual(t.routes.map(r => [r.units.join(' '), r.finished, r.runs, r.attempts, r.best, r.furthest]), [
      ['x y exit', true, ['a'], [], 30, 30],
      ['x w v', false, [], ['e1', 'e2', 'e3'], null, 18],
    ]);
    assert.deepEqual(t.branches[0].sides.map(s => [s.key, s.reached, s.route]), [['y', 1, true], ['w', 3, false]]);
    assert.equal(t.offRoute, undefined);
  });

  test('attempts-only routes come after the finished ones, most attempts first', async () => {
    const { routeTree } = await load();
    const t = routeTree([
      run('a', 'exit', [['x', 10], ['exit', 30]]),
      run('p', 'death', [['q', 5]]),
      run('w1', 'death', [['w', 5]]), run('w2', 'death', [['w', 6]]),
    ]);
    assert.deepEqual(t.routes.map(r => r.units.join(' ')), ['x exit', 'w', 'q']);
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
    assert.deepEqual(t.routes.map(r => [r.units, r.runs, r.attempts]), [[['x', 'w+y', 'exit'], ['a', 'b'], ['d']], [['y', 'x'], [], ['o']]]);
  });

  test('a run with no units (reset at the start) reaches nothing: shared', async () => {
    const { routeTree } = await load();
    const t = routeTree([run('a', 'exit', [['x', 10], ['exit', 20]]), run('r', 'reset', [])]);
    assert.deepEqual(t.shared, ['r']);
    assert.deepEqual(t.branches, []);
  });
});
