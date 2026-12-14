// BL25 AC1: placedPickups, the pickups a map places, per region and kind.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { placedPickups } from '../../scripts/lib/pickups.mjs';

const T = (id, category, sector, extra = {}) => ({
  id, x: id * 10, y: id * 20, type: 2000 + id, name: `thing ${id}`, category, sector, spawns: true, ...extra,
});
const REGIONS = { 0: 'yard', 1: 'yard', 2: 'hall', 3: 'exit room' };
const regionOfSector = s => REGIONS[s] ?? null;
const SECRET = new Set([3]);
const run = things => placedPickups(things, regionOfSector, SECRET);

const deepFreeze = o => {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); Object.values(o).forEach(deepFreeze); }
  return o;
};

// out of order on purpose: regions, kinds and ids all shuffled; ids 5 and 4 are the same kind in one region, reversed
const SHUFFLED = () => [
  T(12, 'key', 2),
  T(5, 'ammo', 0),
  T(30, 'armor', 3),
  T(4, 'ammo', 1),
  T(9, 'weapon', 0),
  T(21, 'health', 2),
  T(31, 'ammo', 3),
  T(8, 'powerup', 0),
];

describe('placedPickups (BL25 AC1)', () => {
  test('keeps the six pickup kinds and leaves out monsters and markers', () => {
    const things = [
      T(1, 'weapon', 0), T(2, 'ammo', 0), T(3, 'health', 0), T(4, 'armor', 0), T(5, 'powerup', 0), T(6, 'key', 0),
      T(7, 'monster', 0), T(8, 'marker', 0),
    ];
    const { items } = run(things);
    assert.deepEqual(items.map(i => i.kind).sort(), ['ammo', 'armor', 'health', 'key', 'powerup', 'weapon']);
    assert.ok(!items.some(i => i.id === 7 || i.id === 8));
  });

  test('an item carries id, name, kind, position, region and secret flag', () => {
    const { items } = run([
      T(7, 'weapon', 0, { name: 'Shotgun', x: 10, y: 20 }),
      T(8, 'armor', 3, { name: 'Armor', x: 30, y: 40 }),
    ]);
    assert.deepEqual(items.find(i => i.id === 7), { id: 7, name: 'Shotgun', kind: 'weapon', x: 10, y: 20, region: 'yard', secret: false });
    const armor = items.find(i => i.id === 8);
    assert.equal(armor.region, 'exit room');
    assert.equal(armor.secret, true);
  });

  test('items are sorted by region, then kind, then id', () => {
    const { items } = run(SHUFFLED());
    assert.deepEqual(items.map(i => [i.region, i.kind, i.id]), [
      ['exit room', 'ammo', 31],
      ['exit room', 'armor', 30],
      ['hall', 'health', 21],
      ['hall', 'key', 12],
      ['yard', 'weapon', 9],
      ['yard', 'ammo', 4],
      ['yard', 'ammo', 5],
      ['yard', 'powerup', 8],
    ]);
  });

  test('an item in a sector outside every region has region null and sorts last', () => {
    const { items, counts } = run([T(1, 'ammo', 0), T(2, 'weapon', 99), T(3, 'health', 3)]);
    const outside = items.find(i => i.id === 2);
    assert.equal(outside.region, null);
    assert.equal(items[items.length - 1].id, 2);
    assert.equal(counts[counts.length - 1].region, null);
    assert.equal(counts[counts.length - 1].kind, 'weapon');
  });

  test('counts give one row per region and kind with the secret ones counted apart', () => {
    const { counts } = run([
      T(1, 'ammo', 0), T(2, 'ammo', 1), T(3, 'weapon', 0),
      T(4, 'ammo', 3), T(5, 'armor', 3),
      T(6, 'health', 2), T(7, 'key', 2),
    ]);
    assert.deepEqual(counts, [
      { region: 'exit room', kind: 'ammo', count: 1, secret: 1 },
      { region: 'exit room', kind: 'armor', count: 1, secret: 1 },
      { region: 'hall', kind: 'health', count: 1, secret: 0 },
      { region: 'hall', kind: 'key', count: 1, secret: 0 },
      { region: 'yard', kind: 'weapon', count: 1, secret: 0 },
      { region: 'yard', kind: 'ammo', count: 2, secret: 0 },
    ]);
  });

  test('counts and items agree: counts total equals items length, secret total equals secret items', () => {
    const { items, counts } = run(SHUFFLED());
    assert.equal(counts.reduce((n, c) => n + c.count, 0), items.length);
    assert.equal(counts.reduce((n, c) => n + c.secret, 0), items.filter(i => i.secret).length);
    assert.ok(items.length > 0);
  });

  test('a row with spawns false is not placed', () => {
    const { items, counts } = run([T(1, 'health', 2, { spawns: false }), T(2, 'ammo', 0)]);
    assert.ok(!items.some(i => i.id === 1));
    assert.ok(!counts.some(c => c.kind === 'health'));
    assert.equal(items.length, 1);
  });

  test('no things gives empty items and counts', () => {
    assert.deepEqual(run([]), { items: [], counts: [] });
  });

  test('a row with an unknown category is ignored (decorations)', () => {
    const { items, counts } = run([T(1, 'decoration', 0), T(2, 'ammo', 0)]);
    assert.deepEqual(items.map(i => i.id), [2]);
    assert.equal(counts.length, 1);
  });

  test('input rows are not mutated and the result is reproducible', () => {
    const things = deepFreeze(SHUFFLED());
    const a = run(things);
    const b = run(things);
    assert.deepEqual(a, b);
  });
});
