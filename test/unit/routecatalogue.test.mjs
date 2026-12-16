// BL23: routes catalogue. A route gets a stable id from its category and its ordered unit keys (8 lower case hex
// characters, a hash of both), so the same route is the same id in every session.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { routeId } from '../../scripts/lib/routecatalogue.mjs';
import * as catalogue from '../../scripts/lib/routecatalogue.mjs';

const units = ['chaingun', 'blue key', 'yellow key', 'rocket launcher'];
const HEX8 = /^[0-9a-f]{8}$/;

test('routeId is 8 lower case hex characters', () => {
  const id = routeId('uvmax', units);
  assert.equal(typeof id, 'string');
  assert.match(id, HEX8);
});

test('the same category and units give the same id every time', () => {
  const copy = [...units];
  const a = routeId('uvmax', units);
  const b = routeId('uvmax', units);
  const c = routeId('uvmax', copy);
  assert.equal(a, b);
  // a different array with the same content: the identity of the array does not matter
  assert.equal(a, c);
});

test('a different unit order gives a different id', () => {
  const swapped = [units[0], units[2], units[1], units[3]];
  assert.notEqual(routeId('uvmax', units), routeId('uvmax', swapped));
});

test('a different unit list gives a different id', () => {
  const ids = [
    routeId('uvmax', units),
    routeId('uvmax', units.slice(0, 3)), // one dropped
    routeId('uvmax', [...units, 'plasma gun']), // one appended
    routeId('uvmax', [units[0], units[1], units[2], 'bfg']), // one replaced
  ];
  assert.equal(new Set(ids).size, 4);
});

test('the same units in another category give a different id', () => {
  assert.notEqual(routeId('uv', units), routeId('uvmax', units));
});

test('unit boundaries matter: splitting or joining keys changes the id', () => {
  // a naive join('') or join(',') hash collides on some of these
  const ids = [['ab', 'c'], ['a', 'bc'], ['a', 'b', 'c'], ['abc']].map((u) => routeId('uvmax', u));
  assert.equal(new Set(ids).size, 4);
  // the boundary between the category and the first unit
  assert.notEqual(routeId('a', ['b']), routeId('ab', []));
  // a + inside a key is not a separator
  assert.notEqual(routeId('uvmax', ['x+y']), routeId('uvmax', ['x', 'y']));
});

test('an empty unit list still gives a valid id', () => {
  const id = routeId('uvmax', []);
  assert.match(id, HEX8);
  assert.notEqual(id, routeId('uvmax', ['chaingun']));
  assert.equal(id, routeId('uvmax', []));
});

test('the id depends only on its own category and units, not on any other route', () => {
  const first = routeId('uvmax', units);
  const others = [
    ['uv', units], ['uvmax', units.slice(0, 2)], ['uvmax', [...units, 'plasma gun']], ['nomo', units],
    ['uvmax', []], ['uvmax', ['x+y']], ['a', ['b']], ['ab', []], ['uvmax', [...units].reverse()], ['os', ['chaingun']],
  ];
  for (const [cat, u] of others) routeId(cat, u);
  // no hidden state: no counter, no collision handling that depends on call history
  assert.equal(routeId('uvmax', units), first);
});

test('routeId does not change its input', () => {
  const frozen = Object.freeze([...units]);
  const copy = [...units];
  assert.doesNotThrow(() => routeId('uvmax', frozen));
  assert.deepEqual(frozen, copy);
});

test('a prefix route and its extension get different ids', () => {
  assert.notEqual(routeId('uvmax', units.slice(0, 2)), routeId('uvmax', units));
});

describe('buildRoutes (BL23 AC2)', () => {
  const run = (name, end, keys, { owner, kind, step = 100 } = {}) => ({
    name, end, kind, owner, units: keys.map((key, i) => ({ key, tic: (i + 1) * step })),
  });
  const makeR = () => [
    run('u1', 'exit', ['a', 'b', 'exit'], { kind: 'run' }),
    run('u2', 'exit', ['a', 'c', 'exit'], { owner: 'player', kind: 'run', step: 120 }),
    run('att1', 'death', ['a', 'b'], { owner: 'player', kind: 'attempt' }),
    run('att3', 'death', ['a', 'c'], { owner: 'zed', kind: 'attempt' }),
    run('att2', 'death', ['a', 'd', 'e'], { owner: 'zed', kind: 'attempt' }),
    run('att5', 'death', ['a', 'd'], { owner: 'ann', kind: 'attempt' }),
    run('att4', 'reset', ['x'], { kind: 'attempt' }),
  ];
  const R = makeR();
  const build = (runs = R, cat = 'm') => catalogue.buildRoutes(runs, { cat });
  const expectedUnits = [['a', 'b', 'exit'], ['a', 'c', 'exit'], ['a', 'd', 'e']];
  const expectedOwners = [['', 'player'], ['player', 'zed'], ['ann', 'zed']];

  test('buildRoutes returns one entry per route tree route, finished fastest first then attempts-only', () => {
    const out = build();
    assert.equal(out.length, 3);
    assert.deepEqual(out.map((e) => e.units), expectedUnits);
  });

  test('an entry has exactly id, cat, units, finished, furthest and owners', () => {
    const out = build();
    assert.ok(out.length > 0);
    for (const e of out) {
      assert.deepEqual(Object.keys(e).sort(), ['cat', 'finished', 'furthest', 'id', 'owners', 'units']);
    }
  });

  test('the id is routeId of the category and the units', () => {
    const out = build(R, 'm');
    assert.ok(out.length > 0);
    // every id is routeId of cat and units, and cat is stored as given
    for (const e of out) {
      assert.equal(e.id, routeId('m', e.units));
      assert.equal(e.cat, 'm');
    }
    // another category gives different ids for the same units
    const other = build(R, 'o');
    assert.deepEqual(other.map((e) => e.units), out.map((e) => e.units));
    other.forEach((e, i) => assert.notEqual(e.id, out[i].id));
  });

  test('finished is true only for a route some run exited on', () => {
    assert.deepEqual(build().map((e) => e.finished), [true, true, false]);
  });

  test('furthest is the last unit key, the exit unit for a finished route', () => {
    assert.deepEqual(build().map((e) => e.furthest), ['exit', 'exit', 'e']);
  });

  test('the exit unit is in units only for a finished route', () => {
    const out = build();
    assert.equal(out.length, 3);
    for (const e of out) {
      if (e.finished) assert.equal(e.units.at(-1), 'exit');
      else assert.ok(!e.units.includes('exit'));
    }
  });

  test('owners lists each owner that finished or got an attempt onto the route, sorted, user as the empty string', () => {
    assert.deepEqual(build().map((e) => e.owners), expectedOwners);
  });

  test('owners do not depend on the input order', () => {
    const key = (e) => JSON.stringify([e.id, e.units, e.finished, e.furthest, e.owners]);
    const base = build().map(key).sort();
    const reversed = build([...R].reverse());
    const rotated = build([...R.slice(3), ...R.slice(0, 3)]);
    for (const out of [reversed, rotated]) {
      assert.equal(out.length, 3);
      for (const e of out) {
        const i = expectedUnits.findIndex((u) => JSON.stringify(u) === JSON.stringify(e.units));
        assert.deepEqual(e.owners, expectedOwners[i]);
      }
      assert.deepEqual(out.map(key).sort(), base);
    }
  });

  test('an attempt that reached only a unit no route has is no route and no owner', () => {
    const out = build();
    assert.ok(out.length > 0);
    assert.ok(out.every((e) => !e.units.includes('x')));
    assert.deepEqual(out.map((e) => e.owners), expectedOwners);
  });

  test('a run with no units or an early reset adds nothing', () => {
    const base = build();
    assert.ok(base.length > 0);
    assert.deepEqual(build([...R, run('z', 'reset', [])]), base);
  });

  test('no runs gives no routes', () => {
    assert.deepEqual(build([]), []);
  });

  test('only attempts give attempts-only routes, none finished', () => {
    const out = build([R[4], R[5]]);
    assert.equal(out.length, 1);
    assert.deepEqual(out[0].units, ['a', 'd', 'e']);
    assert.equal(out[0].finished, false);
    assert.equal(out[0].furthest, 'e');
    assert.deepEqual(out[0].owners, ['ann', 'zed']);
  });

  test('the same route split differently is one route (mergeUnits)', () => {
    const m1 = run('m1', 'exit', ['a', 'b+c', 'exit']);
    const m2 = run('m2', 'exit', ['a', 'b', 'c', 'exit']);
    const out = build([m1, m2]);
    assert.equal(out.length, 1);
    assert.deepEqual(out[0].units, ['a', 'b+c', 'exit']);
    assert.deepEqual(out[0].owners, ['']);
  });

  test('the same input gives the same output, and the input is not changed', () => {
    const input = makeR();
    const before = structuredClone(input);
    for (const r of input) { r.units.forEach(Object.freeze); Object.freeze(r.units); Object.freeze(r); }
    Object.freeze(input);
    let first;
    let second;
    // no throw on frozen input
    assert.doesNotThrow(() => { first = build(input); second = build(input); });
    assert.ok(first.length > 0);
    // deterministic
    assert.deepEqual(first, second);
    // input unchanged
    assert.deepEqual(input, before);
  });

  test('a finished run\'s owner counts even when it is not the fastest on its route', () => {
    const out = build([
      run('f1', 'exit', ['a', 'b', 'exit']),
      run('f2', 'exit', ['a', 'b', 'exit'], { owner: 'player', step: 150 }),
    ]);
    assert.equal(out.length, 1);
    assert.deepEqual(out[0].owners, ['', 'player']);
  });
});

describe('mergeRoutes (BL23 AC3)', () => {
  const merge = (doc, built, opts) => catalogue.mergeRoutes(doc, built, opts);
  const mk = (cat, u, extra = {}) => ({
    id: routeId(cat, u), cat, units: u, finished: u.at(-1) === 'exit', furthest: u.at(-1), owners: [''], ...extra,
  });
  const stored = (id, cat, u, extra = {}) => ({ id, cat, units: u, ...extra });
  const deepFreeze = (o) => {
    if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); Object.values(o).forEach(deepFreeze); }
    return o;
  };
  const clone = (o) => structuredClone(o);

  const U1 = ['a', 'b', 'c', 'exit'];
  const U2 = ['a', 'c', 'b', 'exit'];
  const F1 = { id: 'f1', name: 'fight one' };
  const F2 = { id: 'f2', name: 'fight two' };

  // real-shape pre-BL23 routes (no finished, furthest or owners)
  const recordUnits = ['got:shotgun', 'got:chaingun', 'key:blue', 'got:rocket launcher+got:shotgun+secret:73', 'secret:12',
    'key:yellow', 'got:plasma gun', 'secret:40', 'key:red', 'got:supercharge', 'secret:55', 'got:bfg9000', 'exit'];
  const oldCgUnits = ['got:shotgun', 'got:chaingun', 'key:blue', 'got:rocket launcher+got:shotgun+secret:73', 'secret:12',
    'key:yellow', 'got:plasma gun', 'secret:40', 'key:red', 'got:supercharge', 'secret:55', 'got:bfg9000'];
  const speedUnits = ['got:rocket launcher+got:shotgun+secret:73', 'key:blue', 'key:yellow', 'got:chaingun'];
  const realRoutes = () => [
    { id: 'record', name: 'record', cat: 'm', units: [...recordUnits], reference: 'strg04m-01114', fights: ['f1', 'f2', 'f3'] },
    { id: 'old-cg-before-ssg', name: 'old chaingun before ssg', cat: 'm', units: [...oldCgUnits], fights: ['f4'] },
    { id: 'speed-rl-first', name: 'speed rl first', cat: '', units: [...speedUnits], fights: ['f5'] },
  ];

  test('merge into a doc with no routes adds every built route with empty fights', () => {
    const doc = { map: 'x', fights: [F1] };
    const built = [mk('m', U1), mk('m', U2)];
    const r = merge(doc, built);
    assert.deepEqual(r.doc.routes, built.map((b) => ({ ...b, fights: [] })));
    assert.ok(r.doc.routes.every((x) => !('name' in x)));
    assert.deepEqual(r.added, built.map((b) => b.id));
    assert.deepEqual(r.removed, []);
    assert.deepEqual(r.kept, []);
    assert.deepEqual(r.changed, []);
  });

  test('a built route with the same units and cat is the existing route: id, name and fights stay, state is refreshed', () => {
    const doc = { routes: [stored('r1', 'm', U1, { name: 'record', fights: ['f1', 'f2'], reference: 'd-1', finished: false, owners: [] })] };
    const r = merge(doc, [mk('m', U1, { owners: ['', 'player'] })]);
    assert.equal(r.doc.routes.length, 1);
    const x = r.doc.routes[0];
    assert.equal(x.id, 'r1');
    assert.equal(x.name, 'record');
    assert.deepEqual(x.fights, ['f1', 'f2']);
    assert.equal(x.reference, 'd-1');
    assert.equal(x.finished, true);
    assert.equal(x.furthest, 'exit');
    assert.deepEqual(x.owners, ['', 'player']);
    assert.deepEqual(r.kept, ['r1']);
    assert.deepEqual(r.changed, ['r1']);
    assert.deepEqual(r.added, []);
  });

  test('an existing route that already has the refreshed values is kept but not changed', () => {
    const route = stored('r1', 'm', U1, { name: 'record', fights: ['f1'], finished: true, furthest: 'exit', owners: ['', 'player'] });
    const doc = { routes: [route] };
    const r = merge(doc, [mk('m', U1, { owners: ['', 'player'] })]);
    assert.deepEqual(r.kept, ['r1']);
    assert.deepEqual(r.changed, []);
    assert.deepEqual(r.doc.routes[0], route);
  });

  test('the hand-written routes of the real file keep their id, order and fights and gain finished, furthest, owners', () => {
    const input = realRoutes();
    const doc = { routes: realRoutes() };
    const built = [
      mk('m', recordUnits, { owners: [''] }),
      mk('m', oldCgUnits, { finished: false, furthest: oldCgUnits.at(-1), owners: ['player'] }),
    ];
    const r = merge(doc, built);
    assert.deepEqual(r.doc.routes.map((x) => x.id), input.map((x) => x.id));
    r.doc.routes.forEach((x, i) => {
      assert.equal(x.reference, input[i].reference);
      assert.deepEqual(x.fights, input[i].fights);
    });
    assert.equal(r.doc.routes[0].finished, true);
    assert.equal(r.doc.routes[0].furthest, 'exit');
    assert.deepEqual(r.doc.routes[0].owners, ['']);
    assert.equal(r.doc.routes[1].finished, false);
    assert.equal(r.doc.routes[1].furthest, oldCgUnits.at(-1));
    assert.deepEqual(r.doc.routes[1].owners, ['player']);
    assert.deepEqual(r.doc.routes[2], input[2]);
    assert.deepEqual(r.added, []);
    assert.deepEqual(r.removed, []);
  });

  test('a built route with other units than any stored route is added after the existing routes', () => {
    const doc = { routes: [stored('r1', 'm', U1, { fights: [] })] };
    const b2 = mk('m', U2);
    const r = merge(doc, [mk('m', U1), b2]);
    assert.deepEqual(r.doc.routes.map((x) => x.id), ['r1', b2.id]);
    assert.deepEqual(r.added, [b2.id]);
    assert.deepEqual(r.kept, ['r1']);
  });

  test('the same units in another category are another route', () => {
    const doc = { routes: [stored('r1', 'm', U1, { name: 'named', fights: [] })] };
    const before = clone(doc.routes[0]);
    const r = merge(doc, [mk('', U1)]);
    assert.deepEqual(r.added, [routeId('', U1)]);
    assert.deepEqual(r.doc.routes[0], before);
  });

  test('an unnamed route with no fights that no run supports is removed', () => {
    const doc = { routes: [stored('a', 'm', U2, { fights: [] }), stored('b', 'm', U1, { fights: [] })] };
    const r = merge(doc, [mk('m', U1)]);
    assert.deepEqual(r.doc.routes.map((x) => x.id), ['b']);
    assert.deepEqual(r.removed, ['a']);
    assert.deepEqual(r.kept, ['b']);
  });

  test('a route with an auto name and no fights that no run supports is removed', () => {
    const doc = { routes: [stored('a', 'm', U2, { name: 'chaingun first', autoName: true, fights: [] })] };
    const r = merge(doc, [mk('m', U1)]);
    assert.deepEqual(r.removed, ['a']);
    assert.ok(!r.doc.routes.some((x) => x.id === 'a'));
  });

  test('a route with a name the user typed is never removed, its owners are cleared and finished stays', () => {
    const doc = { routes: [stored('a', 'm', U2, { name: 'old', fights: [], finished: true, furthest: 'exit', owners: ['', 'player'] })] };
    const r = merge(doc, [mk('m', U1)]);
    const a = r.doc.routes.find((x) => x.id === 'a');
    assert.ok(a);
    assert.deepEqual(a.owners, []);
    assert.equal(a.finished, true);
    assert.equal(a.furthest, 'exit');
    assert.equal(a.name, 'old');
    assert.deepEqual(r.removed, []);
    assert.deepEqual(r.kept, ['a']);
    assert.deepEqual(r.changed, ['a']);
  });

  test('a route with fights is never removed, named or not', () => {
    const doc = { routes: [
      stored('a', 'm', U2, { fights: ['f1'], owners: [''] }),
      stored('b', 'm', ['x', 'y'], { name: 'auto', autoName: true, fights: ['f2'], owners: ['player'] }),
    ] };
    const r = merge(doc, [mk('m', U1)]);
    assert.deepEqual(r.removed, []);
    assert.deepEqual(r.doc.routes.map((x) => x.id).slice(0, 2), ['a', 'b']);
    assert.deepEqual(r.doc.routes[0].owners, []);
    assert.deepEqual(r.doc.routes[1].owners, []);
  });

  test('a route without units is left untouched', () => {
    const doc = { routes: [{ id: 'a', name: 'x' }, { id: 'b' }] };
    const before = clone(doc.routes);
    const r = merge(doc, [mk('m', U1)]);
    assert.deepEqual(r.doc.routes.slice(0, 2), before);
    assert.deepEqual(r.kept, ['a', 'b']);
    assert.deepEqual(r.changed, []);
    assert.deepEqual(r.removed, []);
  });

  test('an unfinished route that a run later finishes: the attempts-only route goes and a new finished route is added', () => {
    const open = ['a', 'd', 'e'];
    const done = ['a', 'd', 'e', 'exit'];
    const doc = { routes: [stored('old', 'm', open, { finished: false, furthest: 'e', owners: ['player'] })] };
    const b = mk('m', done);
    const r = merge(doc, [b]);
    assert.deepEqual(r.removed, ['old']);
    assert.deepEqual(r.added, [b.id]);
    assert.notEqual(b.id, 'old');
    const added = r.doc.routes.find((x) => x.id === b.id);
    assert.ok(added);
    assert.equal(added.finished, true);
  });

  test('the same, when the attempts-only route has a typed name: the finished route is that route, it keeps its id and name (prefix identity, user 2026-12-13)', () => {
    const open = ['a', 'd', 'e'];
    const done = ['a', 'd', 'e', 'exit'];
    const doc = { routes: [stored('old', 'm', open, { name: 'deep', finished: false, furthest: 'e', owners: ['player'] })] };
    const b = mk('m', done);
    const r = merge(doc, [b]);
    assert.equal(r.doc.routes.length, 1);
    const old = r.doc.routes[0];
    assert.equal(old.id, 'old');
    assert.equal(old.name, 'deep');
    assert.deepEqual(old.units, done);
    assert.equal(old.finished, true);
    assert.deepEqual(r.removed, []);
    assert.deepEqual(r.added, []);
  });

  test('routes of a category the build did not cover are untouched', () => {
    const doc = { routes: [stored('m1', 'm', U2, { fights: [] }), stored('o1', '', U2, { fights: [] })] };
    const keep = clone(doc.routes[1]);
    const r = merge(doc, [mk('m', U1)]);
    assert.deepEqual(r.doc.routes.find((x) => x.id === 'o1'), keep);
    assert.deepEqual(r.removed, ['m1']);
  });

  test('cats makes a category authoritative even when the build has no route in it', () => {
    const doc = { routes: [stored('m1', 'm', U2, { fights: [] }), stored('o1', '', U2, { fights: [] })] };
    const r = merge(doc, [mk('m', U1)], { cats: ['m', ''] });
    assert.deepEqual(r.removed, ['m1', 'o1']);
  });

  test('fights, milestones, map and other keys survive and the key order is kept', () => {
    const doc = {
      map: 'strg04', milestones: [{ id: 'k' }], fights: [F1, F2],
      routes: [stored('r1', 'm', U1, { fights: [] })], extra: { k: 1 },
    };
    const input = clone(doc);
    const r = merge(doc, [mk('m', U1), mk('m', U2)]);
    for (const k of ['map', 'milestones', 'fights', 'extra']) assert.deepEqual(r.doc[k], input[k]);
    assert.deepEqual(Object.keys(r.doc), Object.keys(input));
    const noRoutes = { map: 'strg04', fights: [F1], extra: { k: 1 } };
    const r2 = merge(noRoutes, [mk('m', U1)]);
    assert.deepEqual(Object.keys(r2.doc), ['map', 'fights', 'extra', 'routes']);
  });

  test('merging the same build twice changes nothing', () => {
    const built = [mk('m', recordUnits), mk('m', oldCgUnits, { finished: false, furthest: oldCgUnits.at(-1), owners: ['player'] }), mk('m', U2)];
    const first = merge({ routes: realRoutes() }, built);
    const second = merge(first.doc, built);
    assert.deepEqual(second.added, []);
    assert.deepEqual(second.removed, []);
    assert.deepEqual(second.changed, []);
    assert.deepEqual(second.kept, first.doc.routes.map((x) => x.id));
    assert.deepEqual(second.doc, first.doc);
  });

  test('merge does not change its inputs and returns a new doc', () => {
    const doc = deepFreeze({ map: 'x', routes: [stored('r1', 'm', U1, { name: 'n', fights: [] }), stored('r2', 'm', U2, { fights: [] })] });
    const built = deepFreeze([mk('m', U1), mk('m', ['q', 'exit'])]);
    let r;
    assert.doesNotThrow(() => { r = merge(doc, built); });
    assert.notEqual(r.doc, doc);
    assert.notEqual(r.doc.routes, doc.routes);
  });

  test('existing routes keep their file order, added ones follow in built order', () => {
    const n1 = mk('m', ['n1', 'exit']);
    const n2 = mk('m', ['n2', 'exit']);
    const doc = { routes: [stored('r2', 'm', U2, { fights: [] }), stored('r1', 'm', U1, { fights: [] })] };
    const r = merge(doc, [mk('m', U1), n1, mk('m', U2), n2]);
    assert.deepEqual(r.doc.routes.map((x) => x.id), ['r2', 'r1', n1.id, n2.id]);
  });

  test('an empty built list removes only unnamed routes without fights, in the given cats', () => {
    const doc = { routes: [
      stored('gone', 'm', U1, { fights: [] }),
      stored('named', 'm', U2, { name: 'keep', fights: [], owners: ['player'] }),
    ] };
    const r = merge(doc, [], { cats: ['m'] });
    assert.deepEqual(r.removed, ['gone']);
    const named = r.doc.routes.find((x) => x.id === 'named');
    assert.ok(named);
    assert.deepEqual(named.owners, []);
    const none = merge(doc, []);
    assert.deepEqual(none.removed, []);
    assert.deepEqual(none.doc, doc);
  });
});

describe('catalogueRoutes (BL23 AC4)', () => {
  const cr = (doc, cat) => catalogue.catalogueRoutes(doc, cat);
  const deepFreeze = (o) => {
    if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); Object.values(o).forEach(deepFreeze); }
    return o;
  };
  const route = (id, cat, us, extra = {}) => ({ id, cat, units: us, ...extra });

  test('a route written before BL23 gets finished, furthest and owners derived', () => {
    const doc = { routes: [{ id: 'record', cat: 'm', units: ['a', 'b', 'exit'], reference: 'r', fights: ['f1'] }] };
    const [r] = cr(doc, 'm');
    assert.equal(r.finished, true);
    assert.equal(r.furthest, 'exit');
    assert.deepEqual(r.owners, []);
    assert.equal(r.name, 'record');
    assert.equal(r.hasName, false);
  });

  test('a route whose last unit is not the exit is unfinished and furthest is that unit', () => {
    const [r] = cr({ routes: [route('r', 'm', ['a', 'b', 'c'])] }, 'm');
    assert.equal(r.finished, false);
    assert.equal(r.furthest, 'c');
  });

  test('an exit merged into a unit key counts as the exit', () => {
    const doc = { routes: [route('r1', 'm', ['a', 'secret:591+exit']), route('r2', 'm', ['a', 'exit+tag:30'])] };
    assert.deepEqual(cr(doc, 'm').map((r) => r.finished), [true, true]);
  });

  test('a unit key that only contains the letters of exit does not count', () => {
    const doc = { routes: [route('r1', 'm', ['a', 'got:exit door']), route('r2', 'm', ['a', 'exitless'])] };
    assert.deepEqual(cr(doc, 'm').map((r) => r.finished), [false, false]);
  });

  test('stored finished, furthest and owners win over the derived values', () => {
    const doc = { routes: [route('r', 'm', ['a', 'b', 'exit'], { finished: false, furthest: 'b', owners: ['', 'player'] })] };
    const [r] = cr(doc, 'm');
    assert.equal(r.finished, false);
    assert.equal(r.furthest, 'b');
    assert.deepEqual(r.owners, ['', 'player']);
  });

  test('the name is the stored name, else the id; hasName tells which', () => {
    const doc = { routes: [
      route('x1', 'm', ['a'], { name: 'record' }),
      route('x2', 'm', ['a']),
      route('x3', 'm', ['a'], { name: '' }),
      route('x4', 'm', ['a'], { name: 'chaingun first', autoName: true }),
    ] };
    const rs = cr(doc, 'm');
    assert.deepEqual(rs.map((r) => r.name), ['record', 'x2', 'x3', 'chaingun first']);
    assert.deepEqual(rs.map((r) => r.hasName), [true, false, false, true]);
    assert.equal(rs[3].autoName, true);
  });

  test('a route without units is returned flagged noUnits', () => {
    const doc = { routes: [{ id: 'old', cat: 'm', name: 'legacy' }, route('new', 'm', ['a', 'exit'])] };
    const [old, fresh] = cr(doc, 'm');
    assert.equal(old.noUnits, true);
    assert.deepEqual(old.units, []);
    assert.equal(old.furthest, null);
    assert.equal(old.finished, false);
    assert.equal(old.name, 'legacy');
    assert.ok(!fresh.noUnits);
  });

  test('the order is the file order', () => {
    const doc = { routes: [
      route('zz', 'm', ['a', 'exit']),
      route('b3', 'm', ['a']),
      { id: 'mm', cat: 'm' },
      route('aa', 'm', ['q', 'exit'], { finished: false }),
      route('k9', 'm', ['c']),
    ] };
    assert.deepEqual(cr(doc, 'm').map((r) => r.id), ['zz', 'b3', 'mm', 'aa', 'k9']);
  });

  test('only the asked category is returned; the empty string is UV Speed', () => {
    const doc = { routes: [
      route('m1', 'm', ['a']),
      route('o1', 'o', ['a']),
      route('s1', '', ['a']),
      { id: 'n1', units: ['a'] },
      route('m2', 'm', ['b']),
    ] };
    // user, 2026-12-13: a route with no cat is UV Speed ('', the --cat default)
    assert.deepEqual(cr(doc, 'm').map((r) => r.id), ['m1', 'm2']);
    const speed = cr(doc, '');
    assert.deepEqual(speed.map((r) => r.id), ['s1', 'n1']);
    assert.ok(speed.every((r) => r.cat === ''));
    assert.deepEqual(cr(doc, 'x'), []);
  });

  test('with no category every route is returned in file order', () => {
    const doc = { routes: [
      route('m1', 'm', ['a']),
      route('o1', 'o', ['a']),
      route('s1', '', ['a']),
      { id: 'n1', units: ['a'] },
    ] };
    assert.deepEqual(cr(doc).map((r) => r.id), ['m1', 'o1', 's1', 'n1']);
  });

  test('reference, fights and unknown keys pass through', () => {
    const doc = { routes: [
      route('r1', 'm', ['a'], { reference: 'ref', fights: ['f1', 'f2'], extra: 1 }),
      route('r2', 'm', ['a']),
    ] };
    const [r1, r2] = cr(doc, 'm');
    assert.equal(r1.reference, 'ref');
    assert.deepEqual(r1.fights, ['f1', 'f2']);
    assert.equal(r1.extra, 1);
    assert.deepEqual(r2.fights, []);
  });

  test('a doc with no routes gives an empty list', () => {
    assert.deepEqual(cr({}, 'm'), []);
    assert.deepEqual(cr({ routes: [] }, 'm'), []);
    assert.deepEqual(cr({ map: 'x' }, 'm'), []);
  });

  test('the result is a copy: changing it does not change the doc, and the doc is not changed', () => {
    const frozen = deepFreeze({ routes: [route('r', 'm', ['a', 'exit'], { fights: ['f1'], owners: ['player'] })] });
    let rs;
    assert.doesNotThrow(() => { rs = cr(frozen, 'm'); });
    const doc = { routes: [route('r', 'm', ['a', 'exit'], { fights: ['f1'], owners: ['player'] })] };
    const before = structuredClone(doc);
    const [r] = cr(doc, 'm');
    assert.notEqual(r, doc.routes[0]);
    r.units.push('zzz');
    r.fights.push('f9');
    r.owners.push('x');
    assert.deepEqual(doc, before);
    assert.ok(rs);
  });

  test('a route of the real file shape reads back with its units unchanged', () => {
    const recU = ['chaingun', 'blue key', 'secret:591', 'exit'];
    const spdU = ['shotgun', 'yellow key', 'exit'];
    const doc = { routes: [
      { id: 'record', cat: 'm', units: recU, fights: ['f1'] },
      { id: 'speed', cat: '', units: spdU, fights: [] },
    ] };
    const [rec] = cr(doc, 'm');
    const [spd] = cr(doc, '');
    assert.deepEqual(rec.units, recU);
    assert.deepEqual(spd.units, spdU);
    assert.equal(rec.finished, true);
    assert.equal(spd.finished, true);
  });
});

describe('autoNames (BL23 AC4b)', () => {
  const RL = 'got:rocket launcher+got:shotgun+secret:73';
  const CG = 'got:chaingun';
  const SW = 'tag:8';
  const SSG = 'got:super shotgun';
  const BLUE = 'key:blue-card';
  const NAMES = {
    [RL]: 'opening grab', [CG]: 'chaingun', [SW]: 'SSG switch', [SSG]: 'SSG', [BLUE]: 'blue key', exit: 'exit',
    u1: 'one', u2: 'two', u3: 'three', u4: 'four',
  };
  const J = 'secret:591+tag:46'; // a joined key no stored name covers
  const RAW = /\b(got|key|secret|tag|line):/;
  const milestoneName = (k) => NAMES[k];
  const opts = { milestoneName };
  const rt = (id, cat, us, extra) => ({ id, cat, units: us, finished: us.at(-1) === 'exit', ...extra });
  const entries = (m) => [...m.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const vals = (m) => [...m.values()];
  const mkE = () => [
    rt('A', 'm', [RL, CG, SW, SSG, 'exit']),
    rt('B', 'm', [RL, SW, SSG, CG, 'exit']),
    rt('C', 'm', [RL, SW, SSG, 'exit']),
  ];
  const nonEmpty = (s) => typeof s === 'string' && s.length > 0;
  const perms = (arr) => (arr.length <= 1 ? [arr] : arr.flatMap((x, i) => perms([...arr.slice(0, i), ...arr.slice(i + 1)]).map((p) => [x, ...p])));
  const mk24 = () => perms(['u1', 'u2', 'u3', 'u4']).map((p, i) => rt('p' + String(i).padStart(2, '0'), 'm', [...p, 'exit']));
  const deepFreezeAll = (o) => { Object.values(o).forEach((v) => { if (v && typeof v === 'object') deepFreezeAll(v); }); return Object.freeze(o); };

  test('a route that takes the chaingun before the SSG switch is named "chaingun first"', () => {
    assert.equal(catalogue.autoNames(mkE(), opts).get('A'), 'chaingun first');
  });

  test('every route in the example set gets a name, and the names are different', () => {
    const names = catalogue.autoNames(mkE(), opts);
    for (const id of ['A', 'B', 'C']) assert.ok(nonEmpty(names.get(id)), id);
    assert.equal(new Set(vals(names)).size, 3);
  });

  test('the names say what sets the route apart, not the whole route', () => {
    const MS = {
      'got:rocket launcher': 'rocket launcher', 'secret:73': 'start area rocket launcher secret', 'got:shotgun': 'shotgun',
      'got:chaingun': 'chaingun', 'tag:8': 'SSG platform switch', 'tag:7': 'hell knight switch', 'tag:16': 'backpack nook switch',
      'secret:103': 'central hall rocket launcher secret', 'got:super shotgun': 'SSG', 'key:blue-card': 'blue key',
      'key:red-card': 'red key', 'tag:2': 'covered bridge switch', 'tag:46': 'soulsphere switch',
      [RL]: 'opening grab', [J]: 'soulsphere pair',
      'secret:591': 'soulsphere secret', 'tag:30': 'final switch', exit: 'exit', 'got:chainsaw': 'chainsaw',
    };
    const real = [
      rt('record', 'm', [RL, CG, 'tag:8', 'tag:7', 'tag:16', 'secret:103', SSG, 'key:blue-card', 'key:red-card', 'tag:2', 'secret:591+tag:46', 'tag:30', 'exit']),
      rt('old', 'm', [RL, 'tag:8', SSG, CG, 'tag:7', 'tag:16', 'secret:103', 'key:blue-card', 'key:red-card', 'tag:2', 'secret:591+tag:46', 'tag:30', 'exit']),
      rt('old-cg-before-ssg', 'm', [RL, 'tag:8', CG, 'tag:7', 'tag:16', 'secret:103', SSG, 'key:blue-card', 'key:red-card', 'tag:2', 'secret:591+tag:46', 'tag:30']),
      rt('record-chainsaw', 'm', [RL, CG, 'got:chainsaw', 'tag:8', 'tag:7', 'tag:16', 'secret:103', SSG, 'key:blue-card', 'key:red-card', 'tag:2', 'secret:591+tag:46', 'tag:30']),
      rt('record-red-switch-first', 'm', [RL, CG, 'tag:7', 'tag:8', 'tag:16', 'secret:103', SSG]),
    ];
    const label = (k) => MS[k] ?? k;
    const names = catalogue.autoNames(real, { milestoneName: label });
    assert.equal(names.size, 5);
    assert.equal(new Set(vals(names)).size, 5);
    for (const r of real) {
      const n = names.get(r.id);
      assert.ok(nonEmpty(n), r.id);
      assert.ok(n.length <= 40, `${r.id}: "${n}" is ${n.length} characters`);
      assert.ok(!n.includes(' > '), `${r.id}: "${n}"`);
      const shown = r.units.filter((k) => n.includes(label(k))).length;
      assert.ok(shown <= 3, `${r.id}: "${n}" shows ${shown} unit labels`);
    }
  });

  test('a missing unit is named: the route that skips it and the route that has it each mention it', () => {
    const names = catalogue.autoNames([rt('X', 'm', [RL, BLUE, SSG, 'exit']), rt('Y', 'm', [RL, SSG, 'exit'])], opts);
    assert.ok(names.get('X')?.includes('blue key'), String(names.get('X')));
    assert.ok(names.get('Y')?.includes('blue key'), String(names.get('Y')));
    assert.notEqual(names.get('X'), names.get('Y'));
  });

  test('a swap further on is named by its units', () => {
    const names = catalogue.autoNames([rt('P', 'm', [RL, CG, SW, SSG, 'exit']), rt('Q', 'm', [RL, CG, SSG, SW, 'exit'])], opts);
    for (const id of ['P', 'Q']) {
      const n = names.get(id);
      assert.ok(nonEmpty(n), id);
      assert.ok(n.includes('SSG'), n);
      assert.ok(n.length <= 40, n);
    }
    assert.notEqual(names.get('P'), names.get('Q'));
  });

  test('a region is not a name: a unit with only a region is unnamed', () => {
    const mn = (k) => (k === BLUE ? undefined : NAMES[k]);
    const regionOf = (k) => (k === BLUE ? 'main hall' : undefined);
    const names = catalogue.autoNames([rt('X', 'm', [RL, BLUE, SSG, 'exit']), rt('Y', 'm', [RL, SSG, 'exit'])], { milestoneName: mn, regionOf });
    assert.equal(names.has('X'), false);
    for (const n of vals(names)) {
      assert.ok(!n.includes('main hall'), n);
      assert.ok(!RAW.test(n), n);
    }
  });

  test('a unit with no name never shows its raw key: the route with it and the route that skips it are both left out', () => {
    const mn = (k) => (k === BLUE ? undefined : NAMES[k]);
    const names = catalogue.autoNames([rt('X', 'm', [RL, BLUE, SSG, 'exit']), rt('Y', 'm', [RL, SSG, 'exit'])], { milestoneName: mn });
    assert.equal(names.has('X'), false);
    // Y's name would need the label of X's unnamed unit ("skips <unit>"): omitted too (orchestrator decision)
    assert.equal(names.has('Y'), false);
    for (const n of vals(names)) assert.ok(!RAW.test(n), n);
  });

  test('with no options at all no unit is named, so no route gets a name', () => {
    assert.equal(catalogue.autoNames(mkE()).size, 0);
    assert.equal(catalogue.autoNames(mkE(), {}).size, 0);
  });

  test('a route with a unit no stored name covers is left out', () => {
    const names = catalogue.autoNames([rt('only', 'm', [RL, J, 'exit'])], opts);
    assert.equal(names.has('only'), false);
    assert.equal(names.size, 0);
  });

  test('a joined key is not split: milestoneName knowing both parts does not name it', () => {
    const milestoneName2 = (k) => ({ ...NAMES, 'secret:591': 'soulsphere secret', 'tag:46': 'soulsphere switch' })[k];
    const names = catalogue.autoNames([rt('only', 'm', [RL, J, 'exit'])], { milestoneName: milestoneName2 });
    assert.equal(names.has('only'), false);
  });

  test('a unit named in unitNames names a joined key', () => {
    const X = rt('X', 'm', [RL, J, SSG, 'exit']);
    const Y = rt('Y', 'm', [RL, SSG, 'exit']);
    const names = catalogue.autoNames([X, Y], { ...opts, unitNames: { [J]: 'soulsphere pair' } });
    assert.ok(nonEmpty(names.get('X')), 'X named');
    assert.ok(nonEmpty(names.get('Y')), 'Y named');
    assert.ok(names.get('X').includes('soulsphere pair'), String(names.get('X')));
    assert.ok(names.get('Y').includes('soulsphere pair'), String(names.get('Y')));
    for (const n of vals(names)) assert.ok(!RAW.test(n), n);
    assert.notEqual(names.get('X'), names.get('Y'));
  });

  test('unitNames wins over milestoneName', () => {
    const names = catalogue.autoNames([rt('X', 'm', [RL, BLUE, SSG, 'exit']), rt('Y', 'm', [RL, SSG, 'exit'])],
      { milestoneName, unitNames: { [BLUE]: 'blue card' } });
    for (const id of ['X', 'Y']) {
      assert.ok(names.get(id)?.includes('blue card'), String(names.get(id)));
      assert.ok(!names.get(id).includes('blue key'), names.get(id));
    }
  });

  test('unitNames alone can name every unit', () => {
    const unitNames = { [RL]: 'opening grab', [BLUE]: 'blue card', [SSG]: 'SSG', exit: 'exit' };
    const names = catalogue.autoNames([rt('X', 'm', [RL, BLUE, SSG, 'exit']), rt('Y', 'm', [RL, SSG, 'exit'])], { unitNames });
    assert.ok(nonEmpty(names.get('X')), 'X named');
    assert.ok(nonEmpty(names.get('Y')), 'Y named');
    for (const n of vals(names)) assert.ok(!RAW.test(n), n);
  });

  test('a unit absent from unitNames falls back to milestoneName', () => {
    const X = rt('X', 'm', [RL, J, BLUE, 'exit']);
    const Y = rt('Y', 'm', [RL, J, 'exit']);
    const Y2 = rt('Y2', 'm', [RL, 'exit']);
    const names = catalogue.autoNames([X, Y, Y2], { ...opts, unitNames: { [J]: 'soulsphere pair' } });
    for (const id of ['X', 'Y', 'Y2']) assert.ok(nonEmpty(names.get(id)), id);
    assert.ok(names.get('X').includes('blue key'), names.get('X'));
    for (const n of vals(names)) assert.ok(!RAW.test(n), n);
    assert.ok(names.get('Y2').includes('soulsphere pair'), names.get('Y2'));
  });

  test('in a mixed set the routes with all units named still get names', () => {
    const A = rt('A', 'm', [RL, SW, SSG, 'exit']);
    const B = rt('B', 'm', [RL, SW, CG, SSG, 'exit']);
    const U = rt('U', 'm', [RL, J, SSG, 'exit']);
    const T = rt('T', 'm', [RL, J, 'exit'], { name: 'mine' });
    const names = catalogue.autoNames([A, B, U, T], opts);
    assert.equal(names.has('U'), false);
    assert.equal(names.has('T'), false);
    assert.equal(names.get('A'), 'skips chaingun');
    assert.equal(names.get('B'), 'adds chaingun');
  });

  test('an unnamed route still counts as a relative for the others\' base names', () => {
    const names = catalogue.autoNames([rt('P', 'm', [RL, SW]), rt('U', 'm', [RL, SW, J, 'exit'])], opts);
    assert.equal(names.get('P'), 'stops at SSG switch');
    assert.equal(names.has('U'), false);
  });

  test('an empty unitNames value counts as unnamed', () => {
    const mn = (k) => (k === BLUE ? undefined : NAMES[k]);
    const names = catalogue.autoNames([rt('X', 'm', [RL, BLUE, SSG, 'exit']), rt('Y', 'm', [RL, SSG, 'exit'])],
      { milestoneName: mn, unitNames: { [BLUE]: '' } });
    assert.equal(names.has('X'), false);
    for (const n of vals(names)) assert.ok(!RAW.test(n), n);
  });

  test('no returned name contains a raw kind: key', () => {
    const MS = {
      [RL]: 'opening grab', 'got:chaingun': 'chaingun', 'tag:8': 'SSG platform switch', 'tag:7': 'hell knight switch',
      'tag:16': 'backpack nook switch', 'secret:103': 'central hall rocket launcher secret', 'got:super shotgun': 'SSG',
      'key:blue-card': 'blue key', 'key:red-card': 'red key', 'tag:2': 'covered bridge switch', 'tag:30': 'final switch',
      exit: 'exit', 'got:chainsaw': 'chainsaw',
    };
    const real = [
      rt('record', 'm', [RL, CG, 'tag:8', 'tag:7', 'tag:16', 'secret:103', SSG, BLUE, 'key:red-card', 'tag:2', J, 'tag:30', 'exit']),
      rt('old', 'm', [RL, 'tag:8', SSG, CG, 'tag:7', 'tag:16', 'secret:103', BLUE, 'key:red-card', 'tag:2', J, 'tag:30', 'exit']),
      rt('old-cg-before-ssg', 'm', [RL, 'tag:8', CG, 'tag:7', 'tag:16', 'secret:103', SSG, BLUE, 'key:red-card', 'tag:2', J, 'tag:30']),
      rt('record-chainsaw', 'm', [RL, CG, 'got:chainsaw', 'tag:8', 'tag:7', 'tag:16', 'secret:103', SSG, BLUE, 'key:red-card', 'tag:2', J, 'tag:30']),
      rt('record-red-switch-first', 'm', [RL, CG, 'tag:7', 'tag:8', 'tag:16', 'secret:103', SSG]),
      rt('extra', 'm', [RL, CG, 'tag:99', 'exit']),
    ];
    const names = catalogue.autoNames(real, { milestoneName: (k) => MS[k] });
    for (const n of vals(names)) assert.ok(!RAW.test(n), n);
    assert.ok(nonEmpty(names.get('record-red-switch-first')), 'the route with no unnamed unit is named');
    for (const id of ['record', 'old', 'old-cg-before-ssg', 'record-chainsaw', 'extra']) assert.equal(names.has(id), false, id);
  });

  test('unitNames do not name a route with another unit still unnamed', () => {
    const names = catalogue.autoNames([rt('only', 'm', [RL, J, 'tag:99', 'exit'])], { ...opts, unitNames: { [J]: 'soulsphere pair' } });
    assert.equal(names.has('only'), false);
  });

  test("a map's only route gets a very short name: to exit", () => {
    const names = catalogue.autoNames([rt('only', 'm', [RL, CG, 'exit'])], opts);
    assert.equal(names.get('only'), 'to exit');
  });

  test('a lone unfinished route is named for its last unit', () => {
    const names = catalogue.autoNames([rt('only', 'm', [RL, CG])], opts);
    assert.equal(names.get('only'), 'to chaingun');
  });

  test('a lone route with a long unit list stays short', () => {
    const us = Array.from({ length: 13 }, (_, i) => `tag:${i + 1}`);
    const names = catalogue.autoNames([rt('only', 'm', us)], { milestoneName: (k) => NAMES[k] ?? k.replace('tag:', 'switch ') });
    const n = names.get('only');
    assert.ok(nonEmpty(n));
    assert.ok(n.length <= 24, `"${n}" is ${n.length} characters`);
  });

  test('each category is named on its own: a lone route per category is lone in its own category', () => {
    const both = catalogue.autoNames([rt('a', 'm', [RL, CG, 'exit']), rt('b', 'o', [RL, 'exit'])], opts);
    assert.equal(both.get('a'), 'to exit');
    assert.equal(both.get('b'), 'to exit');
    const alone = catalogue.autoNames(mkE(), opts);
    const mixed = catalogue.autoNames([...mkE(), rt('z', 'o', [RL, CG, 'exit'])], opts);
    for (const id of ['A', 'B', 'C']) assert.equal(mixed.get(id), alone.get(id));
    assert.deepEqual(entries(mixed).filter(([id]) => id !== 'z'), entries(alone));
  });

  test('names are unique among many similar routes', () => {
    const names = catalogue.autoNames(mk24(), opts);
    assert.equal(names.size, 24);
    assert.ok(vals(names).every(nonEmpty));
    assert.equal(new Set(vals(names)).size, 24);
  });

  test('naming is deterministic and does not depend on the input order', () => {
    for (const make of [mkE, mk24]) {
      const base = make();
      const ref = entries(catalogue.autoNames(base, opts));
      const rotated = [...base.slice(2), ...base.slice(0, 2)];
      for (const order of [base, [...base].reverse(), rotated]) {
        assert.deepEqual(entries(catalogue.autoNames(order, opts)), ref);
      }
      assert.deepEqual(catalogue.autoNames(base, opts), catalogue.autoNames(base, opts));
    }
  });

  test('a name the user typed is not given a new name', () => {
    const E = mkE();
    E[0] = { ...E[0], name: 'record' };
    const names = catalogue.autoNames(E, opts);
    assert.equal(names.has('A'), false);
    assert.ok(nonEmpty(names.get('B')));
    assert.ok(nonEmpty(names.get('C')));
  });

  test('a user-typed name is not taken by an auto name', () => {
    const E = mkE();
    E[1] = { ...E[1], name: 'chaingun first' };
    const names = catalogue.autoNames(E, opts);
    assert.equal(names.has('B'), false);
    assert.ok(nonEmpty(names.get('A')));
    assert.notEqual(names.get('A'), 'chaingun first');
  });

  // BL28 AC4: colliding names are extended, a number only as the last resort
  const mkCollide = (kind) => {
    const r = kind === 'next' ? [BLUE, CG, SW, 'exit'] : kind === 'stops' ? [BLUE, CG, SW] : [BLUE, CG, SW, 'exit'];
    const s = kind === 'next' ? [BLUE, SW, 'exit'] : kind === 'stops' ? [BLUE, SW] : [BLUE, SW, 'exit'];
    return [
      rt('p', 'm', [RL, SW, 'exit']),
      rt('q', 'm', kind === 'next' ? [RL, CG, SW, SSG, 'exit'] : [RL, CG, SW, 'exit']),
      rt('r', 'm', r),
      rt('s', 'm', s),
    ];
  };
  const asObj = (m) => Object.fromEntries(entries(m));
  const NEXT = { p: 'skips chaingun, then skips SSG', q: 'adds chaingun, then adds SSG', r: 'adds chaingun', s: 'skips chaingun' };
  const STOPS = { p: 'skips chaingun (to exit)', q: 'adds chaingun (to exit)', r: 'adds chaingun (stops at SSG switch)', s: 'skips chaingun (stops at SSG switch)' };
  const unique = (m) => new Set(vals(m)).size === m.size;

  test('a base name taken by a typed route is extended with the route\'s next difference', () => {
    const A = rt('A', 'm', [RL, SW, SSG, 'exit'], { name: 'adds chaingun' });
    const B = rt('B', 'm', [RL, CG, SW, SSG, BLUE, 'exit']);
    const names = catalogue.autoNames([A, B], opts);
    assert.equal(names.get('B'), 'adds chaingun, then adds blue key');
    assert.equal(names.has('A'), false);
    assert.doesNotMatch(names.get('B'), /\d$/);
  });

  test('two auto routes with the same base are told apart by the next difference of the route that has one, no number', () => {
    const names = catalogue.autoNames(mkCollide('next'), opts);
    assert.deepEqual(asObj(names), NEXT);
    assert.ok(unique(names));
    for (const v of vals(names)) {
      assert.doesNotMatch(v, / \d+$/);
      assert.ok(v.length <= 80, v);
    }
  });

  test('routes that share a base and have no next difference are told apart by where they stop', () => {
    const names = catalogue.autoNames(mkCollide('stops'), opts);
    assert.deepEqual(asObj(names), STOPS);
    assert.ok(unique(names));
    for (const v of vals(names)) assert.doesNotMatch(v, /\d$/);
  });

  test('a typed name equal to an extended name: the cumulative form is the last resort', () => {
    const R = mkCollide('next');
    R[0] = { ...R[0], name: 'adds chaingun, then adds SSG' };
    const names = catalogue.autoNames(R, opts);
    assert.equal(names.get('q'), 'adds chaingun, then adds SSG (to exit)');
    assert.equal(names.get('r'), 'adds chaingun');
    assert.equal(names.get('s'), 'skips chaingun');
    assert.equal(names.has('p'), false);
  });

  test('a number is the last resort: routes nothing else separates are numbered in id order', () => {
    const names = catalogue.autoNames(mkCollide('number'), opts);
    assert.deepEqual(asObj(names), { p: 'skips chaingun', q: 'adds chaingun', r: 'adds chaingun 2', s: 'skips chaingun 2' });
    assert.ok(unique(names));
  });

  test('the routes that needed a number are listed in names.numbered', () => {
    assert.deepEqual([...catalogue.autoNames(mkCollide('number'), opts).numbered].sort(), ['r', 's']);
    assert.deepEqual([...catalogue.autoNames(mkCollide('next'), opts).numbered], []);
  });

  test('the unnamed-units heading is exported for the CLI that strips it', () => {
    assert.equal(catalogue.UNNAMED_UNITS_HEADING, 'units without a name');
    assert.ok(catalogue.unnamedUnitsText([{ unit: 'a', parts: ['a'], regions: [], routes: ['x'] }]).startsWith(catalogue.UNNAMED_UNITS_HEADING));
    assert.ok(catalogue.numberedRoutesText([{ id: 'r', name: 'x 2' }]).startsWith(catalogue.NUMBERED_ROUTES_HEADING));
    assert.equal(catalogue.numberedRoutesText([]), '');
  });

  test('an extension never uses an unnamed unit\'s label: the route is omitted instead', () => {
    const A = rt('A', 'm', [RL, SW, SSG, BLUE, 'exit'], { name: 'adds chaingun' });
    const B = rt('B', 'm', [RL, CG, SW, SSG, 'exit']);
    const mn = (k) => (k === BLUE ? undefined : NAMES[k]);
    const names = catalogue.autoNames([A, B], { milestoneName: mn });
    assert.equal(names.has('B'), false);
    for (const v of vals(names)) assert.doesNotMatch(v, RAW);
  });

  test('extended names do not depend on the input order', () => {
    for (const [kind, want] of [['next', NEXT], ['stops', STOPS]]) {
      const base = mkCollide(kind);
      const ref = entries(catalogue.autoNames(base, opts));
      assert.deepEqual(asObj(new Map(ref)), want);
      for (const p of perms(base)) assert.deepEqual(entries(catalogue.autoNames(p, opts)), ref);
    }
  });

  test('extended names are unique per category and a name free in another category is not extended', () => {
    const z = rt('z', 'o', [RL, 'exit']);
    const names = catalogue.autoNames([...mkCollide('next'), z], opts);
    assert.equal(names.get('z'), 'to exit');
    for (const id of ['p', 'q', 'r', 's']) assert.equal(names.get(id), NEXT[id]);
    assert.equal(vals(names).filter((v) => v === names.get('z')).length, 1);
  });

  test('a number is only added when the unnumbered name is also used', () => {
    const names = catalogue.autoNames(mk24(), opts);
    assert.equal(names.size, 24);
    assert.ok(unique(names));
    const all = new Set(vals(names));
    for (const v of all) {
      const m = /^(.*) (\d+)$/.exec(v);
      if (m) assert.ok(all.has(m[1]), `${v} has no unnumbered ${m[1]}`);
    }
  });

  // BL28 AC7: a collision adds one difference, not a chain
  const mkSameNext = () => [
    rt('a', 'm', [RL, CG, SW, SSG, BLUE]),
    rt('b', 'm', [CG, BLUE, SW]),
    rt('c', 'm', [BLUE, CG, 'exit']),
  ];
  const SAME1 = { a: 'adds opening grab', b: 'skips opening grab (stops at SSG switch)', c: 'skips opening grab (to exit)' };
  const mkTyped = () => [...mkSameNext(), rt('d', 'm', [RL, SW], { name: 'skips opening grab (to exit)' })];
  const SAME3 = { a: 'adds chaingun', b: 'skips opening grab, then blue key first (stops at SSG switch)', c: 'skips opening grab, then blue key first (to exit)' };

  test('routes with the same base and the same next difference are told apart by where they stop, alone', () => {
    const names = catalogue.autoNames(mkSameNext(), opts);
    assert.deepEqual(asObj(names), SAME1);
    for (const v of vals(names)) assert.doesNotMatch(v, /then/);
    assert.ok(unique(names));
  });

  test('a collision name carries one difference: never a next difference and a stop together unless nothing else separates', () => {
    for (const R of [mkSameNext(), mkCollide('next'), mkCollide('stops')]) {
      for (const v of vals(catalogue.autoNames(R, opts))) assert.doesNotMatch(v, /, then .*\((to exit|stops at)/, v);
    }
  });

  test('the stops-at name is skipped when a typed name already has it: the cumulative form is the last resort', () => {
    const names = catalogue.autoNames(mkTyped(), opts);
    assert.equal(names.has('d'), false);
    assert.deepEqual(asObj(names), SAME3);
    assert.ok(unique(names));
  });

  test('the strategy is chosen per group, not per route, whatever the input order', () => {
    const sets = [[mkSameNext(), SAME1], [mkCollide('next'), NEXT], [mkCollide('stops'), STOPS], [mkCollide('number'), null], [mkTyped(), SAME3]];
    for (const [base, want] of sets) {
      const ref = entries(catalogue.autoNames(base, opts));
      if (want) assert.deepEqual(asObj(new Map(ref)), want);
      for (const p of perms(base)) assert.deepEqual(entries(catalogue.autoNames(p, opts)), ref);
    }
  });

  test('a group the next difference only partly separates keeps the base on the route with none', () => {
    const names = catalogue.autoNames(mkCollide('next'), opts);
    assert.equal(names.get('p'), 'skips chaingun, then skips SSG');
    assert.equal(names.get('s'), 'skips chaingun');
    assert.equal(names.get('q'), 'adds chaingun, then adds SSG');
    assert.equal(names.get('r'), 'adds chaingun');
    for (const v of vals(names)) assert.doesNotMatch(v, /\((to exit|stops at)/);
  });

  test('an auto name is recomputed', () => {
    const E = mkE();
    E[0] = { ...E[0], name: 'stale', autoName: true };
    assert.equal(catalogue.autoNames(E, opts).get('A'), 'chaingun first');
  });

  test('a route whose name is only the id fallback is named', () => {
    const E = mkE();
    E[0] = { ...E[0], name: 'A', hasName: false };
    assert.ok(catalogue.autoNames(E, opts).has('A'));
  });

  test('an unfinished route and a finished one it is a prefix of get different names', () => {
    const names = catalogue.autoNames([rt('P', 'm', [RL, CG, SW, 'exit']), rt('U', 'm', [RL, CG])], opts);
    assert.ok(nonEmpty(names.get('P')));
    assert.ok(nonEmpty(names.get('U')));
    assert.notEqual(names.get('P'), names.get('U'));
  });

  test('no routes, or only typed names, give an empty map', () => {
    assert.equal(catalogue.autoNames([], opts).size, 0);
    assert.equal(catalogue.autoNames([rt('only', 'm', [RL, 'exit'], { name: 'mine' })], opts).size, 0);
  });

  test('autoNames does not change its input', () => {
    const E = mkE();
    const before = structuredClone(E);
    deepFreezeAll(E);
    assert.doesNotThrow(() => catalogue.autoNames(E, opts));
    assert.deepEqual(E, before);
  });
});

describe('pickRoute (BL23 AC7)', () => {
  const R = (id, cat, finished, name) => ({ id, cat, finished, name: name ?? id, units: ['a'], furthest: 'a', owners: [], fights: [] });
  const deepFreeze = o => { for (const v of Object.values(o)) if (v && typeof v === 'object') deepFreeze(v); return Object.freeze(o); };
  const mk = () => deepFreeze([R('a1b2c3d4', 'm', true), R('a1ffee00', 'm', false, 'chaingun first'), R('record', 'm', true), R('record2', 'm', true), R('0b0b0b0b', 'o', false, 'skips key')]);
  const UNKNOWN = id => ({ message: `no route ${id} in fights.json (routes: a1b2c3d4, a1ffee00 (chaingun first), record, record2, 0b0b0b0b (skips key))` });

  test('returns a finished route by its exact id', () => {
    const routes = mk();
    assert.strictEqual(catalogue.pickRoute(routes, 'a1b2c3d4'), routes[0]);
  });
  test('returns an unfinished route', () => {
    const routes = mk();
    const r = catalogue.pickRoute(routes, 'a1ffee00');
    assert.strictEqual(r, routes[1]);
    assert.equal(r.finished, false);
  });
  test('returns a route of another category', () => {
    const routes = mk();
    assert.strictEqual(catalogue.pickRoute(routes, '0b0b0b0b'), routes[4]);
  });
  test('no id returns null', () => {
    const routes = mk();
    assert.equal(catalogue.pickRoute(routes, undefined), null);
    assert.equal(catalogue.pickRoute(routes, null), null);
    assert.equal(catalogue.pickRoute([], undefined), null);
  });
  test('an unknown id throws listing the ids with names beside them', () => {
    assert.throws(() => catalogue.pickRoute(mk(), 'nope'), UNKNOWN('nope'));
  });
  test('an unknown id with no routes says none', () => {
    assert.throws(() => catalogue.pickRoute([], 'nope'), { message: 'no route nope in fights.json (routes: none)' });
  });
  test('an exact id wins over a longer id sharing its start', () => {
    const routes = mk();
    assert.strictEqual(catalogue.pickRoute(routes, 'record'), routes[2]);
  });
  test('a unique id prefix of 3 or more characters picks the route', () => {
    const routes = mk();
    assert.strictEqual(catalogue.pickRoute(routes, 'a1b'), routes[0]);
    assert.strictEqual(catalogue.pickRoute(routes, 'a1f'), routes[1]);
    assert.strictEqual(catalogue.pickRoute(routes, 'record2'), routes[3]);
  });
  test('an ambiguous prefix throws naming the candidates', () => {
    const routes2 = deepFreeze([R('abc12345', 'm', true), R('abc99999', 'm', true)]);
    assert.throws(() => catalogue.pickRoute(routes2, 'abc'), { message: 'route abc is ambiguous: abc12345, abc99999' });
  });
  test('a prefix under 3 characters is not matched', () => {
    const routes = mk();
    assert.throws(() => catalogue.pickRoute(routes, 'a1'), UNKNOWN('a1'));
    assert.throws(() => catalogue.pickRoute(routes, 're'), UNKNOWN('re'));
  });
  test('a route is picked by its name', () => {
    const routes = mk();
    assert.strictEqual(catalogue.pickRoute(routes, 'chaingun first'), routes[1]);
    assert.strictEqual(catalogue.pickRoute(routes, 'skips key'), routes[4]);
  });
  test('a name is not prefix-matched and is case-sensitive', () => {
    const routes = mk();
    assert.throws(() => catalogue.pickRoute(routes, 'chaingun'), UNKNOWN('chaingun'));
    assert.throws(() => catalogue.pickRoute(routes, 'Chaingun first'), UNKNOWN('Chaingun first'));
  });
  test('a name shared by two routes is ambiguous', () => {
    const routes3 = deepFreeze([R('id000001', 'm', true, 'twin'), R('id000002', 'o', false, 'twin')]);
    assert.throws(() => catalogue.pickRoute(routes3, 'twin'), { message: 'route twin is ambiguous: id000001 (twin), id000002 (twin)' });
    assert.strictEqual(catalogue.pickRoute(routes3, 'id000001'), routes3[0]);
    assert.strictEqual(catalogue.pickRoute(routes3, 'id000002'), routes3[1]);
  });
  test('an id beats another route\'s name', () => {
    const routes4 = deepFreeze([R('xyz00001', 'm', true, 'abc'), R('abc', 'm', true)]);
    assert.strictEqual(catalogue.pickRoute(routes4, 'abc'), routes4[1]);
  });
  test('an empty string is an unknown id, not "no id"', () => {
    assert.throws(() => catalogue.pickRoute(mk(), ''), e => e instanceof Error && e.message.startsWith('no route  in fights.json'));
  });
  test('pickRoute does not change its input', () => {
    const routes = mk();
    const before = structuredClone(routes);
    catalogue.pickRoute(routes, 'a1b');
    catalogue.pickRoute(routes, 'chaingun first');
    assert.throws(() => catalogue.pickRoute(routes, 'nope'));
    assert.deepEqual(routes, before);
  });
});

describe('referenceFor (BL23 AC13)', () => {
  const deepFreeze = o => { for (const v of Object.values(o)) if (v && typeof v === 'object') deepFreeze(v); return Object.freeze(o); };
  const U = { id: 'u', finished: false, units: ['a', 'b', 'c'] };
  const F = { id: 'f', finished: true, units: ['a', 'exit'] };
  // R(name, { owner, end, pb, tics, keys, at, ends }): units [{ key, tic: at[i] }], default at = 10, 20, 30...
  const R = (name, { owner = '', end = 'death', pb = false, tics = 100, keys = [], at, ends } = {}) => ({
    name, owner, end, pb, tics,
    units: keys.map((key, i) => ({ key, tic: (at ?? keys.map((_, j) => 10 * (j + 1)))[i], ...(ends ? { end: ends[i] } : {}) })),
  });
  // frozen in place: the result is an element of runs
  const pick = (route, runs) => catalogue.referenceFor(deepFreeze(route), deepFreeze(runs));

  test('an unfinished route\'s reference is the attempt that got furthest, not a faster one that got less far', () => {
    const A1 = R('A1', { keys: ['a', 'b'], at: [10, 20], tics: 30 });
    const A2 = R('A2', { keys: ['a', 'b', 'c'], at: [50, 100, 150], tics: 400 });
    assert.strictEqual(pick(U, [A1, A2]), A2);
  });

  test('among attempts equally far the fastest to the last unit wins', () => {
    const A1 = R('A1', { keys: ['a', 'b', 'c'], at: [10, 20, 200], tics: 205 });
    const A2 = R('A2', { keys: ['a', 'b', 'c'], at: [10, 20, 150], tics: 400 });
    assert.strictEqual(pick(U, [A1, A2]), A2);
  });

  test('time to the last unit uses the unit\'s end when it has one', () => {
    const A1 = R('A1', { keys: ['a', 'b', 'c'], at: [10, 50, 100], ends: [15, 60, 190] });
    const A2 = R('A2', { keys: ['a', 'b', 'c'], at: [10, 50, 150], ends: [15, 60, 160] });
    assert.strictEqual(pick(U, [A1, A2]), A2);
  });

  test('a tie goes to the user, even when a player\'s run is listed first', () => {
    const P = R('P', { owner: 'bob', keys: ['a', 'b'] });
    const X = R('X', { owner: '', keys: ['a', 'b'] });
    assert.strictEqual(pick(U, [P, X]), X);
  });

  test('a tie between players goes to the first name in owner order', () => {
    const bob = R('bob1', { owner: 'bob', keys: ['a', 'b'] });
    const alice = R('alice1', { owner: 'alice', keys: ['a', 'b'] });
    assert.strictEqual(pick(U, [bob, alice]), alice);
  });

  test('a tie within one owner goes to the first listed', () => {
    const A = R('A', { keys: ['a', 'b'] });
    const B = R('B', { keys: ['a', 'b'] });
    assert.strictEqual(pick(U, [A, B]), A);
    assert.strictEqual(pick(U, [B, A]), B);
  });

  test('an attempt that stops short of the route\'s last unit is the reference when no attempt got further', () => {
    const A1 = R('A1', { keys: ['a'] });
    assert.strictEqual(pick(U, [A1]), A1);
  });

  test('an attempt that leaves the route is no candidate', () => {
    const A1 = R('A1', { keys: ['a', 'c'] });
    const A2 = R('A2', { keys: ['b'] });
    assert.equal(pick(U, [A1, A2]), null);
  });

  test('an attempt with no complete unit is no candidate', () => {
    assert.equal(pick(U, [R('A', { keys: [] })]), null);
  });

  test('a finished run is never the reference of an unfinished route', () => {
    const run = R('run', { end: 'exit', keys: ['a', 'b', 'c'] });
    assert.equal(pick(U, [run]), null);
    const A = R('A', { keys: ['a', 'b'] });
    assert.strictEqual(pick(U, [run, A]), A);
  });

  test('units the route joins are merged before comparing', () => {
    const route = { id: 'j', finished: false, units: ['a', 'b+c'] };
    const A1 = R('A1', { keys: ['a'], at: [10] });
    const A2 = R('A2', { keys: ['a', 'b', 'c'], at: [10, 20, 30] });
    assert.strictEqual(pick(route, [A1, A2]), A2);
  });

  test('a finished route\'s reference is the user\'s PB on it, even when another run is faster', () => {
    const PB = R('PB', { end: 'exit', pb: true, tics: 300, keys: ['a', 'exit'] });
    const Q = R('Q', { owner: 'bob', end: 'exit', tics: 250, keys: ['a', 'exit'] });
    assert.strictEqual(pick(F, [Q, PB]), PB);
  });

  test('the PB wins over a faster non-PB run of the same owner', () => {
    const PB = R('PB', { end: 'exit', pb: true, tics: 300, keys: ['a', 'exit'] });
    const N = R('N', { end: 'exit', tics: 280, keys: ['a', 'exit'] });
    assert.strictEqual(pick(F, [N, PB]), PB);
  });

  test('with no PB the fastest finished run on the route is the reference, any owner', () => {
    const user = R('user', { end: 'exit', tics: 300, keys: ['a', 'exit'] });
    const bob = R('bob1', { owner: 'bob', end: 'exit', tics: 250, keys: ['a', 'exit'] });
    assert.strictEqual(pick(F, [user, bob]), bob);
  });

  test('a PB that is not on this route is not the reference', () => {
    const PB = R('PB', { end: 'exit', pb: true, tics: 100, keys: ['a', 'z', 'exit'] });
    const other = R('other', { end: 'exit', tics: 300, keys: ['a', 'exit'] });
    assert.strictEqual(pick(F, [PB, other]), other);
  });

  test('a tie on the fastest finished run goes to the user, then to the first listed', () => {
    const bob = R('bob1', { owner: 'bob', end: 'exit', tics: 250, keys: ['a', 'exit'] });
    const user = R('user', { end: 'exit', tics: 250, keys: ['a', 'exit'] });
    assert.strictEqual(pick(F, [bob, user]), user);
    const u1 = R('u1', { end: 'exit', tics: 250, keys: ['a', 'exit'] });
    const u2 = R('u2', { end: 'exit', tics: 250, keys: ['a', 'exit'] });
    assert.strictEqual(pick(F, [u1, u2]), u1);
  });

  test('several PBs: owner order decides', () => {
    const user = R('user', { end: 'exit', pb: true, tics: 400, keys: ['a', 'exit'] });
    const alice = R('alice1', { owner: 'alice', end: 'exit', pb: true, tics: 200, keys: ['a', 'exit'] });
    const bob = R('bob1', { owner: 'bob', end: 'exit', pb: true, tics: 100, keys: ['a', 'exit'] });
    assert.strictEqual(pick(F, [bob, alice, user]), user);
    assert.strictEqual(pick(F, [bob, alice]), alice);
  });

  test('a finished route compares finish time, not the last unit\'s tic', () => {
    const X = R('X', { end: 'exit', tics: 300, keys: ['a', 'exit'], at: [50, 100] });
    const Y = R('Y', { end: 'exit', tics: 250, keys: ['a', 'exit'], at: [50, 200] });
    assert.strictEqual(pick(F, [X, Y]), Y);
  });

  test('an attempt is never the reference of a finished route', () => {
    const A = R('A', { keys: ['a'] });
    assert.equal(pick(F, [A]), null);
    const run = R('run', { end: 'exit', tics: 300, keys: ['a', 'exit'] });
    assert.strictEqual(pick(F, [A, run]), run);
  });

  test('a finished run on another route is not a candidate', () => {
    assert.equal(pick(F, [R('run', { end: 'exit', keys: ['a', 'b', 'exit'] })]), null);
  });

  test('merged units equal the finished route', () => {
    const route = { id: 'j', finished: true, units: ['a', 'b+c'] };
    const run = R('run', { end: 'exit', keys: ['a', 'b', 'c'] });
    assert.strictEqual(pick(route, [run]), run);
  });

  test('no runs, or a route with no units, gives null', () => {
    assert.equal(pick(U, []), null);
    assert.equal(pick({ id: 'e', finished: false, units: [] }, [R('A', { keys: ['a'] })]), null);
  });

  test('the inputs are not changed and the result is one of the input objects', () => {
    const A1 = R('A1', { keys: ['a', 'b'] });
    const A2 = R('A2', { keys: ['a', 'b', 'c'] });
    const runs = [A1, A2];
    let got;
    assert.doesNotThrow(() => { got = pick(U, runs); });
    assert.ok(runs.includes(got));
  });
});

describe('missing cat means UV Speed (BL23 review, user 2026-12-13)', () => {
  const noCat = { id: 'old', units: ['a', 'exit'], fights: ['f1'], name: 'my route' };
  const doc = { routes: [noCat] };
  const built = (cat, units) => ({ id: catalogue.routeId(cat, units), cat, units, finished: true, furthest: 'exit', owners: [''] });

  test('regression: catalogueRoutes(doc, "") includes a route with no cat', () => {
    assert.deepEqual(catalogue.catalogueRoutes(doc, '').map(r => r.id), ['old']);
  });

  test('regression: catalogueRoutes(doc, "m") does not include a route with no cat', () => {
    assert.deepEqual(catalogue.catalogueRoutes(doc, 'm').map(r => r.id), []);
  });

  test('regression: mergeRoutes matches a built route in cat "" to a cat-less stored route with the same units', () => {
    const r = catalogue.mergeRoutes(doc, [built('', ['a', 'exit'])]);
    assert.equal(r.doc.routes.length, 1, JSON.stringify(r.doc.routes.map(x => x.id)));
    assert.deepEqual(r.added, []);
    const kept = r.doc.routes[0];
    assert.equal(kept.id, 'old');
    assert.equal(kept.name, 'my route');
    assert.deepEqual(kept.fights, ['f1']);
  });

  test('regression: a build for cat "m" does not touch or remove a cat-less route', () => {
    const r = catalogue.mergeRoutes({ routes: [{ id: 'old', units: ['a', 'exit'], fights: [] }] }, [built('m', ['b', 'exit'])]);
    assert.deepEqual(r.removed, []);
    assert.ok(r.doc.routes.some(x => x.id === 'old'));
    assert.deepEqual(r.doc.routes.find(x => x.id === 'old'), { id: 'old', units: ['a', 'exit'], fights: [] });
  });
});

describe('prefix identity (BL23)', () => {
  const id = catalogue.routeId;
  const built = (cat, units, extra = {}) => ({ id: id(cat, units), cat, units, finished: false, furthest: units.at(-1), owners: [''], ...extra });
  const stored = (over = {}) => ({
    id: 'old1', cat: 'm', units: ['a', 'b'], finished: false, furthest: 'b', owners: [''], fights: ['f1'], ...over,
  });
  const merge = (routes, b) => catalogue.mergeRoutes({ routes }, b);

  test('a built route that extends an unsupported unfinished route adopts it: id, name, fights and other keys stay', () => {
    const old = stored({ name: 'my route', reference: 'run1', note: 'x' });
    const r = merge([old], [built('m', ['a', 'b', 'c'])]);
    assert.equal(r.doc.routes.length, 1, JSON.stringify(r.doc.routes.map(x => x.id)));
    const got = r.doc.routes[0];
    assert.equal(got.id, 'old1');
    assert.equal(got.name, 'my route');
    assert.deepEqual(got.fights, ['f1']);
    assert.equal(got.reference, 'run1');
    assert.equal(got.note, 'x');
    assert.deepEqual(got.units, ['a', 'b', 'c']);
    assert.equal(got.furthest, 'c');
    assert.equal(got.finished, false);
  });

  test('autoName flag is kept and finished, furthest and owners are refreshed from the built route', () => {
    const old = stored({ name: 'to b', autoName: true, owners: ['p1'] });
    const r = merge([old], [built('m', ['a', 'b', 'exit'], { finished: true, furthest: 'exit', owners: ['', 'p2'] })]);
    const got = r.doc.routes[0];
    assert.equal(got.id, 'old1');
    assert.equal(got.autoName, true);
    assert.equal(got.finished, true);
    assert.equal(got.furthest, 'exit');
    assert.deepEqual(got.owners, ['', 'p2']);
  });

  test('the report lists the adopted route as kept and changed, not added or removed', () => {
    const r = merge([stored()], [built('m', ['a', 'b', 'c'])]);
    assert.deepEqual(r.added, []);
    assert.deepEqual(r.removed, []);
    assert.deepEqual(r.kept, ['old1']);
    assert.deepEqual(r.changed, ['old1']);
  });

  test('no orphan: the old unit list is gone and no route has the built hash id', () => {
    const r = merge([stored()], [built('m', ['a', 'b', 'c'])]);
    assert.ok(!r.doc.routes.some(x => x.id === id('m', ['a', 'b', 'c'])), JSON.stringify(r.doc.routes.map(x => x.id)));
    assert.ok(!r.doc.routes.some(x => JSON.stringify(x.units) === JSON.stringify(['a', 'b'])));
  });

  test('when several built routes extend the same old route the first in built order adopts it, the others are new', () => {
    const b1 = built('m', ['a', 'b', 'c']);
    const b2 = built('m', ['a', 'b', 'd']);
    const r = merge([stored()], [b1, b2]);
    assert.equal(r.doc.routes.length, 2, JSON.stringify(r.doc.routes.map(x => x.id)));
    const adopted = r.doc.routes.find(x => x.id === 'old1');
    assert.deepEqual(adopted.units, ['a', 'b', 'c']);
    assert.deepEqual(adopted.fights, ['f1']);
    assert.deepEqual(r.added, [b2.id]);
    const fresh = r.doc.routes.find(x => x.id === b2.id);
    assert.deepEqual(fresh.units, ['a', 'b', 'd']);
    assert.deepEqual(fresh.fights, []);
  });

  test('an old route no built route extends behaves as before: removed when unnamed without fights', () => {
    const r = merge([stored({ fights: [] })], [built('m', ['x', 'y'])]);
    assert.deepEqual(r.removed, ['old1']);
    assert.ok(!r.doc.routes.some(x => x.id === 'old1'));
  });

  test('an old route no built route extends behaves as before: kept with owners [] when it has fights', () => {
    const r = merge([stored()], [built('m', ['x', 'y'])]);
    const got = r.doc.routes.find(x => x.id === 'old1');
    assert.deepEqual(got.units, ['a', 'b']);
    assert.deepEqual(got.owners, []);
  });

  test('an old finished route is never adopted: the longer built route is new and the old one is handled as before', () => {
    const old = stored({ units: ['a', 'exit'], finished: true, furthest: 'exit', fights: ['f1'] });
    const b = built('m', ['a', 'exit', 'z']);
    const r = merge([old], [b]);
    assert.deepEqual(r.added, [b.id]);
    const got = r.doc.routes.find(x => x.id === 'old1');
    assert.deepEqual(got.units, ['a', 'exit']);
    assert.deepEqual(got.owners, []);
    assert.ok(r.doc.routes.some(x => x.id === b.id));
  });

  test('an old route in another category is not adopted', () => {
    const r = merge([stored({ cat: 'o' })], [built('m', ['a', 'b', 'c'])]);
    assert.deepEqual(r.added, [id('m', ['a', 'b', 'c'])]);
    assert.deepEqual(r.doc.routes.find(x => x.id === 'old1').units, ['a', 'b']);
  });

  test('an old route that a built route equals is not adopted from: it matches that route', () => {
    const r = merge([stored()], [built('m', ['a', 'b']), built('m', ['a', 'b', 'c'])]);
    assert.equal(r.doc.routes.find(x => x.id === 'old1').units.length, 2);
    assert.equal(r.doc.routes.length, 2);
    assert.equal(r.added.length, 1);
  });

  test('a second merge changes nothing', () => {
    const b = [built('m', ['a', 'b', 'c'])];
    const once = merge([stored()], b);
    const twice = catalogue.mergeRoutes(once.doc, b);
    assert.deepEqual(twice.doc, once.doc);
    assert.deepEqual(twice.added, []);
    assert.deepEqual(twice.removed, []);
    assert.deepEqual(twice.changed, []);
  });

  test('the inputs are not changed', () => {
    const doc = { routes: [stored()] };
    const copy = structuredClone(doc);
    const b = [built('m', ['a', 'b', 'c'])];
    const bc = structuredClone(b);
    catalogue.mergeRoutes(doc, b);
    assert.deepEqual(doc, copy);
    assert.deepEqual(b, bc);
  });

  test('buildCatalogue keeps the id of an extended unfinished route and its fights', () => {
    const doc = { routes: [stored({ units: ['tag:3', 'tag:4'] })] };
    const runs = [{ name: 'att', end: 'death', units: [{ key: 'tag:3', tic: 20, end: 20 }, { key: 'tag:4', tic: 95, end: 95 }, { key: 'secret:3', tic: 200, end: 200 }], owner: '' }];
    const r = catalogue.buildCatalogue(doc, [{ cat: 'm', runs }]);
    assert.equal(r.doc.routes.length, 1, JSON.stringify(r.doc.routes.map(x => x.id)));
    assert.equal(r.doc.routes[0].id, 'old1');
    assert.deepEqual(r.doc.routes[0].units, ['tag:3', 'tag:4', 'secret:3']);
    assert.deepEqual(r.doc.routes[0].fights, ['f1']);
  });
});

// BL24 AC4: listRoutes puts an attempt on every route its units start (finished or not), as routeDeaths does.
describe('listRoutes attempts (BL24 AC4)', () => {
  const F = { id: 'F', units: ['a', 'b', 'exit'], finished: true, furthest: 'exit', owners: [] };
  const U = { id: 'U', units: ['a', 'b'], finished: false, furthest: 'b', owners: [] };
  const mk = (name, end, list) => ({ name, end, units: list.map(([key, tic]) => ({ key, tic })) });
  const rows = (extra = []) => [
    mk('r1', 'exit', [['a', 10], ['b', 30], ['exit', 50]]),
    mk('t0', 'death', []), mk('t1', 'death', [['a', 10]]), mk('t2', 'death', [['a', 10], ['b', 30]]), ...extra,
  ];
  const byId = (l, id) => l.routes.find(r => r.id === id);

  test('an attempt is on a finished route and on an unfinished one it also starts', () => {
    const l = catalogue.listRoutes([F, U], rows());
    assert.deepEqual(byId(l, 'F').attempts, ['t1', 't2']);
    assert.deepEqual(byId(l, 'U').attempts, ['t1', 't2']);
    assert.deepEqual(l.none, ['t0']);
  });

  test('furthest of an unfinished route is the attempt that reached its last unit', () => {
    const u = byId(catalogue.listRoutes([F, U], rows()), 'U');
    assert.equal(u.furthest, 30);
    assert.equal(u.furthestRun, 't2');
  });

  test('none is unchanged: attempts with no units or matching nothing', () => {
    const l = catalogue.listRoutes([F, U], rows([mk('qq', 'death', [['q', 5]])]));
    assert.deepEqual(l.none, ['t0', 'qq']);
  });
});

// BL28 AC2: buildCatalogue reads doc.unitNames itself and hands it to autoNames (before milestoneName).
describe('buildCatalogue unit names (BL28 AC2)', () => {
  const J = 'exit+line:12+tag:4';
  const U = (key, tic) => ({ key, tic, end: tic });
  const fin = { name: 'fin', end: 'exit', kind: 'run', owner: '', units: [U('tag:3', 20), U(J, 100)] };
  const att = { name: 'att', end: 'death', kind: 'attempt', owner: '', units: [U('tag:3', 20), U('tag:4', 95)] };
  const groups = (runs = [fin, att]) => [{ cat: 'm', runs }];
  const NAMES = { 'tag:3': 'door', 'tag:4': 'lift', [J]: 'lift and exit' };
  const rawKey = (n) => /tag:|exit\+line/.test(n);

  test('stored unitNames name a route with a joined unit', () => {
    const doc = { routes: [], unitNames: { ...NAMES } };
    const r = catalogue.buildCatalogue(doc, groups());
    assert.equal(r.doc.routes.length, 2);
    for (const x of r.doc.routes) {
      assert.equal(x.autoName, true);
      assert.equal(typeof x.name, 'string');
      assert.ok(x.name.length > 0);
      assert.ok(!rawKey(x.name), x.name);
    }
    const want = catalogue.autoNames(catalogue.catalogueRoutes(r.doc), { unitNames: NAMES });
    assert.equal(want.size, 2);
    for (const x of r.doc.routes) assert.equal(x.name, want.get(x.id));
  });

  test('a single finished route with a joined unit is named "to exit"', () => {
    const doc = { routes: [], unitNames: { ...NAMES } };
    const r = catalogue.buildCatalogue(doc, groups([fin]));
    assert.equal(r.doc.routes.length, 1);
    assert.equal(r.doc.routes[0].name, 'to exit');
    assert.equal(r.doc.routes[0].autoName, true);
  });

  test('unitNames beats milestones', () => {
    const doc = { routes: [], milestones: { [J]: 'old label' }, unitNames: { ...NAMES, [J]: 'new label' } };
    const r = catalogue.buildCatalogue(doc, groups(), { milestoneName: (k) => doc.milestones[k] });
    const names = r.doc.routes.map(x => x.name);
    assert.ok(names.every(n => typeof n === 'string'), JSON.stringify(names));
    assert.ok(names.some(n => n.includes('new label')), JSON.stringify(names));
    assert.ok(names.every(n => !n.includes('old label')), JSON.stringify(names));
  });

  test('the output keeps unitNames and milestones unchanged and the input is not changed', () => {
    const doc = { map: 'm/x', extra: { a: 1 }, milestones: { [J]: 'old label', 'tag:3': 'start' }, unitNames: { ...NAMES }, routes: [] };
    const copy = structuredClone(doc);
    const r = catalogue.buildCatalogue(doc, groups());
    assert.equal(JSON.stringify(r.doc.unitNames), JSON.stringify(doc.unitNames));
    assert.equal(JSON.stringify(r.doc.milestones), JSON.stringify(doc.milestones));
    assert.deepEqual(r.doc.extra, { a: 1 });
    assert.deepEqual(Object.keys(r.doc).filter(k => k !== 'routes'), Object.keys(doc).filter(k => k !== 'routes'));
    assert.deepEqual(doc, copy);
    assert.ok(r.doc.routes.every(x => x.autoName === true), 'routes carry auto names');
  });

  test('typed names are untouched and the other route gets an auto name', () => {
    const typed = { id: 'typed', cat: 'm', name: 'my route', units: ['tag:3', J], finished: true, furthest: J, owners: [''], fights: [] };
    const doc = { routes: [typed], unitNames: { ...NAMES } };
    const r = catalogue.buildCatalogue(doc, groups());
    const t = r.doc.routes.find(x => x.id === 'typed');
    assert.equal(t.name, 'my route');
    assert.equal(t.autoName, undefined);
    const other = r.doc.routes.find(x => x.id !== 'typed');
    assert.equal(r.doc.routes.length, 2);
    assert.equal(typeof other.name, 'string');
    assert.equal(other.autoName, true);
    assert.ok(!rawKey(other.name), other.name);
  });

  test('a second build changes nothing', () => {
    const opts = {};
    const r1 = catalogue.buildCatalogue({ routes: [], unitNames: { ...NAMES } }, groups(), opts);
    assert.ok(r1.doc.routes.length === 2 && r1.doc.routes.every(x => typeof x.name === 'string' && x.autoName === true), 'first build names the routes');
    const r2 = catalogue.buildCatalogue(r1.doc, groups(), opts);
    assert.equal(JSON.stringify(r2.doc), JSON.stringify(r1.doc));
    for (const c of r2.categories) {
      assert.deepEqual(c.changed, []);
      assert.deepEqual(c.added, []);
      assert.deepEqual(c.removed, []);
    }
  });

  test('a route with a unit missing from unitNames and milestones stays unnamed', () => {
    const { 'tag:4': _drop, ...partial } = NAMES;
    const r = catalogue.buildCatalogue({ routes: [], unitNames: partial }, groups());
    const finished = r.doc.routes.find(x => x.finished);
    const unnamed = r.doc.routes.find(x => x.units.includes('tag:4'));
    assert.equal(unnamed.name, undefined);
    assert.equal(unnamed.autoName, undefined);
    // the finished route's phrase (skips tag:4) would need the unnamed unit's label, so it is left out too (AC1 rule)
    assert.equal(finished.name, undefined);
    for (const x of r.doc.routes) assert.ok(!rawKey(x.name ?? ''), x.id);
  });

  test('regression: an auto-named route that can no longer be named loses its old name', () => {
    const r1 = catalogue.buildCatalogue({ routes: [], unitNames: { ...NAMES } }, groups());
    assert.ok(r1.doc.routes.every(x => x.autoName === true && x.name), 'first build names both routes');
    const { 'tag:4': _drop, ...partial } = NAMES;
    const r2 = catalogue.buildCatalogue({ ...r1.doc, unitNames: partial }, groups());
    const stale = r2.doc.routes.find(x => x.units.includes('tag:4'));
    assert.equal(stale.name, undefined);
    assert.equal(stale.autoName, undefined);
    const finished = r2.doc.routes.find(x => x.finished);
    assert.equal(finished.name, undefined);
    assert.equal(finished.autoName, undefined);
  });

  test('regression: a typed name stays when its unit loses its label', () => {
    const typed = { id: 'typed', cat: 'm', name: 'my route', units: ['tag:3', J], finished: true, furthest: J, owners: [''], fights: [] };
    const { 'tag:4': _drop, ...partial } = NAMES;
    const r = catalogue.buildCatalogue({ routes: [typed], unitNames: partial }, groups());
    assert.equal(r.doc.routes.find(x => x.id === 'typed').name, 'my route');
  });
});

// BL28 AC3: the units no stored name covers are reported (pure list; the CLIs print it)
describe('unnamedUnits (BL28 AC3)', () => {
  const R = (id, units) => ({ id, cat: 'm', units });
  const mn = k => ({ 'tag:3': 'door', 'got:shotgun': 'shotgun' })[k];
  const JU = 'got:shotgun+tag:7';

  test('lists a joined unit with no stored name, parts via milestoneName else plain text', () => {
    const l = catalogue.unnamedUnits([R('a', ['tag:3', JU])], { milestoneName: mn });
    assert.deepEqual(l, [{ unit: JU, parts: ['shotgun', 'tag 7'], regions: [], routes: ['a'] }]);
  });

  test('a single milestone with a milestoneName is not listed', () => {
    assert.deepEqual(catalogue.unnamedUnits([R('a', ['tag:3', 'got:shotgun'])], { milestoneName: mn }), []);
  });

  test('a unit with a unitNames entry is not listed', () => {
    const l = catalogue.unnamedUnits([R('a', ['tag:3', JU])], { milestoneName: mn, unitNames: { [JU]: 'shotgun room' } });
    assert.deepEqual(l, []);
  });

  test('unitNames beats a missing milestoneName for a single key', () => {
    assert.deepEqual(catalogue.unnamedUnits([R('a', ['tag:9'])], { milestoneName: mn, unitNames: { 'tag:9': 'x' } }), []);
  });

  test('an empty-string unitNames entry counts as unnamed', () => {
    const l = catalogue.unnamedUnits([R('a', ['tag:3', JU])], { milestoneName: mn, unitNames: { [JU]: '' } });
    assert.equal(l.length, 1);
    assert.equal(l[0].unit, JU);
  });

  test('an unnamed single milestone is listed with one part', () => {
    const l = catalogue.unnamedUnits([R('a', ['tag:9'])], { milestoneName: mn });
    assert.deepEqual(l, [{ unit: 'tag:9', parts: ['tag 9'], regions: [], routes: ['a'] }]);
  });

  test('a unit shared by several routes lists every route, sorted, once', () => {
    const l = catalogue.unnamedUnits([R('b', ['x+y']), R('a', ['x+y', 'tag:3']), R('c', ['tag:3'])], { milestoneName: mn });
    assert.equal(l.length, 1);
    assert.equal(l[0].unit, 'x+y');
    assert.deepEqual(l[0].routes, ['a', 'b']);
  });

  test('rows and routes are in a deterministic order independent of input order', () => {
    const rs = [R('r1', ['q+z', 'a+b']), R('r2', ['m+n', 'a+b']), R('r3', ['q+z'])];
    const one = catalogue.unnamedUnits(rs, { milestoneName: mn });
    const two = catalogue.unnamedUnits([rs[2], rs[0], rs[1]], { milestoneName: mn });
    assert.deepEqual(one, two);
    assert.deepEqual(one.map(x => x.unit), ['a+b', 'm+n', 'q+z']);
  });

  test('regionOf fills regions per part, de-duplicated, undefined results skipped', () => {
    const regionOf = p => ({ 'tag:7': 'hall', x: 'hall' })[p];
    const l = catalogue.unnamedUnits([R('a', ['x+tag:7'])], { milestoneName: mn, regionOf });
    assert.deepEqual(l[0].regions, ['hall']);
  });

  test('works with no options object and with routes lacking units', () => {
    assert.deepEqual(catalogue.unnamedUnits([{ id: 'n', cat: 'm' }]), []);
    assert.deepEqual(catalogue.unnamedUnits([]), []);
  });
});

// BL28 AC3: buildCatalogue returns the unnamed units of the routes it built
describe('buildCatalogue unnamed (BL28 AC3)', () => {
  const J = 'exit+line:12+tag:4';
  const U = (key, tic) => ({ key, tic, end: tic });
  const fin = { name: 'fin', end: 'exit', kind: 'run', owner: '', units: [U('tag:3', 20), U(J, 100)] };
  const att = { name: 'att', end: 'death', kind: 'attempt', owner: '', units: [U('tag:3', 20), U('tag:4', 95)] };
  const groups = (runs = [fin, att]) => [{ cat: 'm', runs }];
  const PART = { 'tag:3': 'door', 'tag:4': 'lift' };

  test('returns unnamed for the built categories routes', () => {
    const r = catalogue.buildCatalogue({ routes: [], unitNames: { ...PART } }, groups());
    const finRoute = r.doc.routes.find(x => x.finished);
    const attRoute = r.doc.routes.find(x => !x.finished);
    assert.equal(finRoute.name, undefined);
    // att's phrase (skips the unnamed joined unit) needs its label, so it has no name either (AC1 rule)
    assert.equal(attRoute.name, undefined);
    assert.deepEqual(r.unnamed, [{ unit: J, parts: ['exit', 'line 12', 'tag 4'], regions: [], routes: [finRoute.id] }]);
  });

  test('unnamed is empty when every unit is named, and other categories routes are not counted', () => {
    const other = { id: 'oroute', cat: 'o', name: 'typed o', units: ['p+q'], finished: false, furthest: 'p+q', owners: [''], fights: [] };
    const r = catalogue.buildCatalogue({ routes: [other], unitNames: { ...PART, [J]: 'lift and exit' } }, groups());
    assert.deepEqual(r.unnamed, []);
  });

  test('a typed-name route in the built category with an unnamed unit is counted', () => {
    const typed = { id: 'typed', cat: 'm', name: 'my route', units: ['tag:3', J], finished: true, furthest: J, owners: [''], fights: [] };
    const r = catalogue.buildCatalogue({ routes: [typed], unitNames: { ...PART } }, groups());
    const row = r.unnamed.find(x => x.unit === J);
    assert.ok(row, JSON.stringify(r.unnamed));
    assert.deepEqual(row.routes, ['typed']);
  });

  test('the document and categories are unchanged by the new return: four keys', () => {
    const r = catalogue.buildCatalogue({ routes: [], unitNames: { ...PART, [J]: 'lift and exit' } }, groups());
    assert.deepEqual(Object.keys(r).sort(), ['categories', 'doc', 'numbered', 'unnamed']);
  });
});
