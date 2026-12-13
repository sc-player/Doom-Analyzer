// BL23: routes catalogue. A route gets a stable id from its category and its ordered unit keys (8 lower case hex
// characters, a hash of both), so the same route is the same id in every session.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { routeId } from '../../scripts/lib/routecatalogue.mjs';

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
