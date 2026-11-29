import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as deh from '../../../scripts/lib/wad/dehacked.mjs';
import * as things from '../../../scripts/lib/wad/things.mjs';
import { realEngine } from '../../helpers/engine-src.mjs';

// Namespace import: a missing export fails only the tests that call it.
const parseDehacked = (...a) => deh.parseDehacked(...a);
const applyDehacked = (...a) => deh.applyDehacked(...a);
const buildThingTable = (...a) => things.buildThingTable(...a);

const SAMPLE = readFileSync(new URL('../../fixtures/sample.deh', import.meta.url), 'latin1');

// Categories are checked on the unpatched engine table, so a fixture change can't hide a bug.
function vanillaTable() {
  const { engine } = realEngine();
  return buildThingTable(engine.entries, engine.flags);
}

function patchedTable() {
  const { engine, spriteNames } = realEngine();
  const entries = applyDehacked(engine, parseDehacked(SAMPLE), spriteNames);
  return buildThingTable(entries, engine.flags);
}

test('keycards and skull keys are keys with their colour', () => {
  const table = vanillaTable();
  const expected = { 5: 'blue', 40: 'blue', 6: 'yellow', 39: 'yellow', 13: 'red', 38: 'red' };
  for (const [num, colour] of Object.entries(expected)) {
    const t = table.get(Number(num));
    assert.ok(t, `thing ${num} present`);
    assert.equal(t.category, 'key', `thing ${num} category`);
    assert.equal(t.key, colour, `thing ${num} colour`);
  }
});

test('weapons get the weapon category', () => {
  const table = vanillaTable();
  for (const num of [2001, 2002, 2003, 2004, 2005, 2006, 82]) {
    assert.equal(table.get(num)?.category, 'weapon', `thing ${num}`);
  }
});

test('ammo and the backpack get the ammo category', () => {
  const table = vanillaTable();
  for (const num of [2007, 2008, 2010, 2046, 2047, 2048, 2049, 17, 8]) {
    assert.equal(table.get(num)?.category, 'ammo', `thing ${num}`);
  }
});

test('starts, teleport destinations and boss spots are markers', () => {
  const table = vanillaTable();
  for (const num of [11, 14, 87, 89]) {
    const t = table.get(num);
    assert.ok(t, `thing ${num} present`);
    assert.equal(t.category, 'marker', `thing ${num} category`);
    assert.equal(t.countKill, false, `thing ${num} countKill`);
  }
  assert.equal(table.get(11).name, 'Deathmatch start');
  assert.equal(table.get(14).name, 'Teleport destination');
});

test('the barrel is a barrel, not a monster', () => {
  const t = vanillaTable().get(2035);
  assert.ok(t, 'thing 2035 present');
  assert.equal(t.category, 'barrel');
  assert.equal(t.countKill, false);
  assert.equal(t.name, 'Barrel');
});

test('a real DEH rename is kept', () => {
  const table = patchedTable();
  const caco = table.get(3005);
  assert.equal(caco.name, 'Spectrocaco');
  assert.equal(caco.vanillaName, 'Cacodemon');
  assert.equal(caco.category, 'monster');
  assert.equal(table.get(2035).name, 'Barrel');
});

test('regression: DeHackEd default labels shown as monster names', () => {
  const table = patchedTable();
  assert.equal(table.get(3004).name, 'Zombieman');
  assert.equal(table.get(3004).health, 30, 'the sample patch was applied');
  assert.equal(table.get(9).name, 'Shotgun guy');
});

test('regression: player starts reported as unknown things', () => {
  for (const [label, table] of [['unpatched', vanillaTable()], ['patched', patchedTable()]]) {
    for (const n of [1, 2, 3, 4]) {
      const t = table.get(n);
      assert.ok(t, `${label}: type ${n} present`);
      assert.equal(t.category, 'marker', `${label}: type ${n} category`);
      assert.equal(t.name, `Player ${n} start`, `${label}: type ${n} name`);
    }
  }
});

test('a DEH rename from an earlier patch is still the thing name after a later patch', () => {
  const { engine, spriteNames } = realEngine();
  const first = applyDehacked(engine, parseDehacked('Thing 15 (Spectrocaco)\nHit points = 999\n'), spriteNames);
  const entries = applyDehacked({ ...engine, entries: first }, parseDehacked('Thing 2 (Trooper)\nHit points = 30\n'), spriteNames);
  const table = buildThingTable(entries, engine.flags);
  assert.equal(table.get(3005).name, 'Spectrocaco');
  assert.equal(table.get(3004).name, 'Zombieman');
});
