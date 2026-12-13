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
