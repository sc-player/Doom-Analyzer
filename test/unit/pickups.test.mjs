// BL25 AC1: placedPickups, the pickups a map places, per region and kind.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import * as P from '../../scripts/lib/pickups.mjs'; const { placedPickups } = P;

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

// BL25 AC3: pickupStats(placed, runs), how many of a category's runs took each placed pickup and when.
const I = (id, x, y, extra = {}) => ({ id, name: `thing ${id}`, kind: 'ammo', x, y, region: 'yard', secret: false, ...extra });
const pk = (tic, tx, ty) => ({ type: 'pickup', tic, detail: { thing: 'SHOT', tx: String(tx), ty: String(ty) } });
const R = (name, ...events) => ({ name, events });
const A = () => I(1, 10, 20);
const B = () => I(2, 30, 40);
const C = () => I(3, 50, 60);
const D = () => I(4, 70, 80);
const ABCD = () => [A(), B(), C(), D()];
const statsOf = (placed, runs) => P.pickupStats(placed, runs);
const rowFor = (rows, id) => rows.find(r => r.id === id);

describe('pickupStats (BL25 AC3)', () => {
  test('took counts the runs that took the item and runs is the total', () => {
    const rows = statsOf(ABCD(), [
      R('r1', pk(10, 10, 20), pk(11, 30, 40)),
      R('r2', pk(10, 10, 20), pk(12, 30, 40)),
      R('r3', pk(10, 10, 20)),
    ]);
    assert.equal(rowFor(rows, 1).took, 3);
    assert.equal(rowFor(rows, 2).took, 2);
    assert.equal(rowFor(rows, 3).took, 0);
    assert.ok(rows.every(r => r.runs === 3));
  });

  test('a repeat pickup in one run counts once and keeps the first tic', () => {
    const rows = statsOf([A()], [R('r1', pk(40, 10, 20), pk(60, 10, 20)), R('r2', pk(50, 10, 20))]);
    assert.equal(rows[0].took, 2);
    assert.equal(rows[0].firstTic, 40);
    assert.equal(rows[0].lastTic, 50);
    assert.equal(rows[0].medianTic, 45);
  });

  test('an item nobody took is listed with took 0 and null times', () => {
    const rows = statsOf(ABCD(), [R('r1', pk(10, 10, 20))]);
    const c = rowFor(rows, 3);
    assert.ok(c);
    assert.equal(c.took, 0);
    assert.equal(c.medianTic, null);
    assert.equal(c.firstTic, null);
    assert.equal(c.lastTic, null);
  });

  test('medianTic is the middle tic for an odd count', () => {
    const rows = statsOf([A()], [R('a', pk(10, 10, 20)), R('b', pk(20, 10, 20)), R('c', pk(90, 10, 20))]);
    assert.equal(rows[0].medianTic, 20);
  });

  test('medianTic is the mean of the middle two for an even count', () => {
    const rows = statsOf([A()], [R('a', pk(10, 10, 20)), R('b', pk(20, 10, 20)), R('c', pk(30, 10, 20)), R('d', pk(41, 10, 20))]);
    assert.equal(rows[0].medianTic, 25);
  });

  test('firstTic and lastTic are the earliest and latest first-take over the runs', () => {
    const rows = statsOf([A()], [R('a', pk(30, 10, 20)), R('b', pk(10, 10, 20)), R('c', pk(20, 10, 20))]);
    assert.equal(rows[0].firstTic, 10);
    assert.equal(rows[0].lastTic, 30);
  });

  test('rows keep placed order and every item field, plus the five stats', () => {
    const placed = [D(), A(), C(), B()];
    const rows = statsOf(placed, [R('a', pk(10, 10, 20))]);
    assert.deepEqual(rows.map(r => r.id), [4, 1, 3, 2]);
    assert.deepEqual(rows[1], { ...A(), took: 1, runs: 1, medianTic: 10, firstTic: 10, lastTic: 10 });
    assert.deepEqual(rows[0], { ...D(), took: 0, runs: 1, medianTic: null, firstTic: null, lastTic: null });
  });

  test('only pickup events at the item\'s position count', () => {
    const rows = statsOf([A()], [R('a',
      { type: 'kill', tic: 5, detail: { thing: 'TROO', tx: '10', ty: '20' } },
      pk(6, 10, 21),
      pk(7, 11, 20))]);
    assert.equal(rows[0].took, 0);
  });

  test('a pickup at no placed position (a monster drop) is ignored and not listed', () => {
    const placed = ABCD();
    const rows = statsOf(placed, [R('a', pk(10, 10, 20), pk(11, 999, 999))]);
    assert.equal(rows.length, placed.length);
    assert.ok(!rows.some(r => r.x === 999));
    assert.equal(rowFor(rows, 1).took, 1);
    assert.equal(rowFor(rows, 2).took, 0);
  });

  test('a negative coordinate matches', () => {
    const rows = statsOf([I(1, -96, -64)], [R('a', pk(10, -96, -64))]);
    assert.equal(rows[0].took, 1);
  });

  test('regression: stacked items at one position are taken one pickup each (review: one pickup credited both)', () => {
    const rows = statsOf([A(), I(9, 10, 20)], [R('a', pk(10, 10, 20)), R('b', pk(10, 10, 20), pk(30, 10, 20))]);
    assert.equal(rows[0].took, 2);
    assert.equal(rows[1].took, 1);
    assert.equal(rows[1].medianTic, 30);
  });

  test('no runs gives took 0 and runs 0 for every item', () => {
    const rows = statsOf(ABCD(), []);
    assert.equal(rows.length, 4);
    for (const r of rows) {
      assert.equal(r.took, 0);
      assert.equal(r.runs, 0);
      assert.equal(r.medianTic, null);
      assert.equal(r.firstTic, null);
      assert.equal(r.lastTic, null);
    }
  });

  test('no placed items gives an empty array', () => {
    assert.deepEqual(statsOf([], [R('a', pk(10, 10, 20))]), []);
  });

  test('inputs are not mutated', () => {
    const placed = deepFreeze(ABCD());
    const runs = deepFreeze([R('a', pk(10, 10, 20)), R('b', pk(20, 30, 40))]);
    const a = statsOf(placed, runs);
    const b = statsOf(placed, runs);
    assert.deepEqual(a, b);
  });
});
