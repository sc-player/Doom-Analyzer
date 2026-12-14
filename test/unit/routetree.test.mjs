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

  // user, 2026-12-06: an attempt is on a route when every milestone it completed matches it (the stretch it died in
  // does not count against it); before routes part it matches, and counts on, each of them
  test('an attempt counts on every finished route its completed milestones match', async () => {
    const { routeTree } = await load();
    const t = routeTree([
      run('a', 'exit', [['x', 10], ['y', 20], ['exit', 30]]),
      run('b', 'exit', [['x', 12], ['z', 18], ['exit', 25]]),
      run('d1', 'death', [['x', 10], ['y', 21]]),     // x y so far: route x y
      run('d2', 'death', [['x', 11]]),                // died before the routes part: on both
      run('d3', 'reset', [['x', 9], ['z', 15]]),      // route x z
    ]);
    assert.deepEqual(t.routes.map(r => [r.units.join(' '), r.attempts]), [['x z exit', ['d2', 'd3']], ['x y exit', ['d1', 'd2']]]);
    assert.deepEqual(t.none, []);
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
      run('d', 'death', [['x', 11]]),                 // matches the finished route, so it does not count on x w v
    ]);
    // e1 stopped at w, which only the x w v route passes: it is on it
    assert.deepEqual(t.routes.map(r => [r.units.join(' '), r.finished, r.runs, r.attempts, r.best, r.furthest]), [
      ['x y exit', true, ['a'], ['d'], 30, 30],
      ['x w v', false, [], ['e1', 'e2', 'e3'], null, 18],
    ]);
    assert.deepEqual(t.branches[0].sides.map(s => [s.key, s.reached, s.route]), [['y', 1, true], ['w', 3, false]]);
    assert.equal(t.routes[1].furthestRun, 'e3');           // the attempt that reached its last unit fastest (a reference)
    assert.equal(t.offRoute, undefined);
  });

  test('attempts-only routes come after the finished ones, most attempts first', async () => {
    const { routeTree } = await load();
    const t = routeTree([
      run('a', 'exit', [['x', 10], ['exit', 30]]),
      run('p', 'death', [['q', 5], ['r', 9]]),
      run('w1', 'death', [['w', 5], ['v', 8]]), run('w2', 'death', [['w', 6], ['v', 9]]),
    ]);
    assert.deepEqual(t.routes.map(r => r.units.join(' ')), ['x exit', 'w v', 'q r']);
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

  // user, 2026-12-06: an attempts-only "route" that never got past its first milestone (an instant reset after a different
  // first pickup) is no route; its attempts are early resets, with those that completed no milestone
  test('a candidate route of one milestone is no route: its attempts are early resets', async () => {
    const { routeTree } = await load();
    const t = routeTree([
      run('a', 'exit', [['x', 10], ['exit', 20]]),
      run('s1', 'reset', [['q', 1]]), run('s2', 'reset', [['q', 2]]),
      run('w', 'death', [['x', 9], ['w', 15]]),        // two milestones, one off the route: a candidate route
    ]);
    assert.deepEqual(t.routes.map(r => r.units.join(' ')), ['x exit', 'x w']);
    assert.deepEqual(t.none, ['s1', 's2']);
    assert.ok(!t.branches.some(b => b.sides.some(sd => sd.key === 'q' && sd.route)));
  });

  test('a run with no units (reset at the start) reached no milestone: none, on no route', async () => {
    const { routeTree } = await load();
    const t = routeTree([run('a', 'exit', [['x', 10], ['exit', 20]]), run('r', 'reset', [])]);
    assert.deepEqual(t.none, ['r']);
    assert.deepEqual(t.routes[0].attempts, []);
    assert.deepEqual(t.branches, []);
  });
});

// BL19 AC12: a run matches a route when its unit keys are the route's, in the same order and count (no prefix, no case
// folding). Each route reports its first difference: the index, the route's unit there (null past its end), the run's.
describe('matchRoutes (BL19 AC12)', () => {
  // a route is what routeTree gives: an object whose units are the keys in order (other fields pass through)
  const routesOf = lists => lists.map(units => ({ units }));
  // [match, at, routeUnit, runUnit] of one entry, for compact assertions
  const shape = e => [e.match, e.at, e.routeUnit, e.runUnit];

  test('a route with the run\'s exact unit sequence matches, with no position', async () => {
    const { matchRoutes } = await load();
    const t = matchRoutes(routesOf([['a', 'b', 'c']]), ['a', 'b', 'c']);
    assert.deepEqual(t.routes.map(shape), [[true, null, null, null]]);
    assert.equal(t.none, false);
  });

  test('a run that differs from a route in the middle does not match, at the first differing unit', async () => {
    const { matchRoutes } = await load();
    const t = matchRoutes(routesOf([['a', 'b', 'c']]), ['a', 'x', 'c']);
    assert.deepEqual(t.routes.map(shape), [[false, 1, 'b', 'x']]);
  });

  test('a run that stops short of a route does not match, at the route\'s next unit', async () => {
    const { matchRoutes } = await load();
    const t = matchRoutes(routesOf([['a', 'b']]), ['a']);
    assert.deepEqual(t.routes.map(shape), [[false, 1, 'b', null]]);
  });

  test('a run that goes past the end of a route does not match, at the run\'s extra unit', async () => {
    const { matchRoutes } = await load();
    const t = matchRoutes(routesOf([['a']]), ['a', 'b']);
    assert.deepEqual(t.routes.map(shape), [[false, 1, null, 'b']]);
  });

  test('a run that differs from the route\'s first unit does not match at position 0', async () => {
    const { matchRoutes } = await load();
    const t = matchRoutes(routesOf([['a', 'b']]), ['z', 'b']);
    assert.deepEqual(t.routes.map(shape), [[false, 0, 'a', 'z']]);
  });

  test('an empty run matches only an empty route', async () => {
    const { matchRoutes } = await load();
    assert.deepEqual(matchRoutes(routesOf([[]]), []).routes.map(shape), [[true, null, null, null]]);
    assert.deepEqual(matchRoutes(routesOf([['a']]), []).routes.map(shape), [[false, 0, 'a', null]]);
  });

  test('unit keys compare as whole strings: a prefix key or other case is a difference', async () => {
    const { matchRoutes } = await load();
    assert.deepEqual(matchRoutes(routesOf([['a+b']]), ['a']).routes.map(shape), [[false, 0, 'a+b', 'a']]);
    assert.deepEqual(matchRoutes(routesOf([['A']]), ['a']).routes.map(shape), [[false, 0, 'A', 'a']]);
  });

  test('no route matches: none is true and each route gives its own first difference', async () => {
    const { matchRoutes } = await load();
    const t = matchRoutes(routesOf([['a', 'b'], ['a', 'c']]), ['a', 'd']);
    assert.deepEqual(t.routes.map(shape), [[false, 1, 'b', 'd'], [false, 1, 'c', 'd']]);
    assert.equal(t.none, true);
  });

  test('a matching route makes none false and the others still report their difference', async () => {
    const { matchRoutes } = await load();
    const t = matchRoutes(routesOf([['a', 'b'], ['a', 'c']]), ['a', 'c']);
    assert.deepEqual(t.routes.map(shape), [[false, 1, 'b', 'c'], [true, null, null, null]]);
    assert.equal(t.none, false);
  });

  test('route order is kept whichever route matches', async () => {
    const { matchRoutes } = await load();
    const routes = routesOf([['z'], ['a'], ['m']]);
    const t = matchRoutes(routes, ['a']);
    assert.equal(t.routes.length, routes.length);
    assert.ok(t.routes.every((e, i) => e.route === routes[i]), 'each entry holds the input route object, in input order');
    assert.deepEqual(t.routes.map(e => e.match), [false, true, false]);
  });

  test('an empty route list gives no routes and none', async () => {
    const { matchRoutes } = await load();
    const t = matchRoutes([], ['a']);
    assert.deepEqual(t.routes, []);
    assert.equal(t.none, true);
  });

  test('matchRoutes does not change its inputs', async () => {
    const { matchRoutes } = await load();
    const routes = routesOf([['a', 'b'], ['a', 'c']]);
    const units = ['a', 'c'];
    const before = structuredClone([routes, units]);
    matchRoutes(routes, units);
    assert.deepEqual([routes, units], before);
  });

  test('a route routeTree built from a finished run matches that run\'s units', async () => {
    const { matchRoutes, routeTree } = await load();
    const built = routeTree([{ name: 'r1', end: 'exit', units: [{ key: 'a', tic: 10 }, { key: 'b', tic: 20 }] }]).routes;
    const t = matchRoutes(built, ['a', 'b']);
    assert.equal(t.routes[0].match, true);
    assert.equal(t.routes[0].at, null);
    assert.equal(t.none, false);
  });
});

// BL24 AC4: one attempt-counting function. An attempt is on every route its units so far are a prefix of.
describe('attemptsByRoute (BL24 AC4)', () => {
  const routes = [
    { id: 'F1', units: ['a', 'b', 'exit'] }, { id: 'F2', units: ['a', 'c', 'exit'] },
    { id: 'U1', units: ['a', 'b'] }, { id: 'U2', units: ['z'] }, { id: 'nu', units: [], noUnits: true },
  ];
  const at = (name, keys) => ({ name, units: keys.map(key => ({ key })) });

  test('an attempt is on every route its units are a prefix of', async () => {
    const { attemptsByRoute } = await load();
    const r = attemptsByRoute(routes, [at('A', ['a']), at('B', ['a', 'b']), at('C', ['a', 'c']), at('G', ['z'])]);
    assert.deepEqual(r.byRoute.get('F1'), ['A', 'B']);
    assert.deepEqual(r.byRoute.get('F2'), ['A', 'C']);
    assert.deepEqual(r.byRoute.get('U1'), ['A', 'B']);
    assert.deepEqual(r.byRoute.get('U2'), ['G']);
    assert.deepEqual(r.none, []);
  });

  test('an attempt with no units or matching no route is in none', async () => {
    const { attemptsByRoute } = await load();
    const r = attemptsByRoute(routes, [at('D', []), at('E', ['q']), at('H', ['a', 'b', 'x'])]);
    assert.deepEqual(r.none, ['D', 'E', 'H']);
    for (const id of ['F1', 'F2', 'U1', 'U2']) assert.deepEqual(r.byRoute.get(id), [], id);
  });

  test('a route without units has no entry, other routes an empty list', async () => {
    const { attemptsByRoute } = await load();
    const r = attemptsByRoute(routes, []);
    assert.equal(r.byRoute.has('nu'), false);
    for (const id of ['F1', 'F2', 'U1', 'U2']) assert.deepEqual(r.byRoute.get(id), [], id);
  });

  test('names keep input order', async () => {
    const { attemptsByRoute } = await load();
    const r = attemptsByRoute(routes, [at('A', ['a']), at('B', ['a', 'b']), at('A2', ['a'])]);
    assert.deepEqual(r.byRoute.get('F1'), ['A', 'B', 'A2']);
  });

  test('units are merged where the route joins them', async () => {
    const { attemptsByRoute } = await load();
    const r = attemptsByRoute([{ id: 'R', units: ['a+b', 'exit'] }], [at('x', ['a', 'b'])]);
    assert.deepEqual(r.byRoute.get('R'), ['x']);
  });

  test('extra fields on units (tic) are ignored', async () => {
    const { attemptsByRoute } = await load();
    const withTic = { name: 'T', units: [{ key: 'a', tic: 5 }, { key: 'b', tic: 9 }] };
    const r = attemptsByRoute(routes, [withTic]);
    assert.deepEqual(r.byRoute.get('F1'), ['T']);
    assert.deepEqual(r.byRoute.get('U1'), ['T']);
  });
});
