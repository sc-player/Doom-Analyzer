// Weapon comparison per fight (user, 2026-12-04; Doom II game data). Actual: trigger time per weapon fired (attacks x
// its held cycle). Alternatives: every weapon owned at the fight's start, alone on the fight's kills: per monster the
// average attacks to kill (kills.json), first hit + (attacks - 1) x held cycle, plus one 32-tic switch if it is not the
// weapon in hand; ammo against what you had going in plus picked up in the fight. Rockets and the BFG are counted per
// target (singleTarget: their splash and tracers would do better in a group). Like for like: each kill is credited to the
// weapon that did most of its damage, and what you did is also modelled with every attack hitting (model); flags compare
// alternatives with that (the choice of weapon), efficiency = model / actual trigger time (your hit rate in the fight).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { ownedWeapons, compareFightWeapons, SLOT_TO_ID } from '../../scripts/lib/fightweapons.mjs';

// a tiny slice of data/game/doom2 (shapes as the generator writes them)
const GAME = {
  switchTics: 32,
  weapons: {
    pistol: { hits: [4], heldCycle: 14, ammo: 'clip', ammoPerAttack: 1 },
    shotgun: { hits: [3], heldCycle: 37, ammo: 'shell', ammoPerAttack: 1 },
    chaingun: { hits: [0, 4], heldCycle: 8, ammo: 'clip', ammoPerAttack: 1 },
    ssg: { hits: [3], heldCycle: 57, ammo: 'shell', ammoPerAttack: 2 },
    rocket: { hits: [8], heldCycle: 20, ammo: 'misl', ammoPerAttack: 1 },
  },
  kills: {                     // mean attacks to kill per weapon and monster
    pistol: { imp: { mean: 6.13 }, demon: { mean: 14.83 } },
    shotgun: { imp: { mean: 1.06 }, demon: { mean: 2.59 } },
    chaingun: { imp: { mean: 6.13 }, demon: { mean: 14.83 } },
    ssg: { imp: { mean: 1 }, demon: { mean: 1 } },
    rocket: { imp: { mean: 1 }, demon: { mean: 1.16 } },
  },
  sprites: { TROO: 'imp', SARG: 'demon' },
};

describe('ownedWeapons', () => {
  test('fist and pistol always; others from weapon pickups (dropped ones too) before the tic; berserk from the pack', () => {
    const ev = [{ tic: 10, type: 'pickup', detail: { thing: 'SHOT' } }, { tic: 20, type: 'pickup', detail: { thing: 'PSTR' } },
      { tic: 500, type: 'pickup', detail: { thing: 'SGN2' } }];
    assert.deepEqual(ownedWeapons(ev, 100), { slots: [0, 1, 2], berserk: true });
  });
});

describe('compareFightWeapons', () => {
  const fight = {
    kills: [{ thing: 'TROO', weapon: 3 }, { thing: 'TROO', weapon: 3 }, { thing: 'SARG', weapon: 3 }],
    attacks: { 3: 30 },                                  // 30 chaingun attacks
    ammo: { entry: { clip: 100, shell: 2, misl: 0, cell: 0 }, pickedUp: { clip: 0, shell: 4, misl: 0, cell: 0 } },
    owned: { slots: [0, 1, 2, 3, 8], berserk: false }, weaponAtStart: 3,
  };

  test('actual: 30 chaingun attacks are 240 trigger tics', () => {
    const r = compareFightWeapons(fight, GAME);
    assert.deepEqual(r.actual, { tics: 240, byWeapon: [{ slot: 3, weapon: 'chaingun', attacks: 30, tics: 240 }] });
  });

  test('alternatives per owned weapon: time, ammo, whether you had the ammo, and the saving', () => {
    const r = compareFightWeapons(fight, GAME);
    const sg = r.alternatives.find(a => a.weapon === 'shotgun');
    // imps 2 x (3 + 0.06 x 37), demon 3 + 1.59 x 37, plus a switch
    assert.ok(Math.abs(sg.tics - (2 * (3 + 0.06 * 37) + (3 + 1.59 * 37) + 32)) < 1e-9);
    assert.ok(Math.abs(sg.ammoNeeded - (1.06 * 2 + 2.59)) < 1e-9);
    assert.equal(sg.ammoAvailable, 6);
    assert.equal(sg.feasible, true);
    const ssg = r.alternatives.find(a => a.weapon === 'ssg');
    assert.deepEqual([ssg.ammoNeeded, ssg.feasible], [6, true]);    // 3 blasts x 2 shells, 6 available
    const cg = r.alternatives.find(a => a.weapon === 'chaingun');
    assert.equal(cg.switchTics, 0);                                   // already in hand
    assert.ok(!r.alternatives.some(a => a.weapon === 'rocket'), 'not owned');
  });

  test('what you did, with every attack hitting: kills by their weapon; efficiency is that over the real trigger time', () => {
    const r = compareFightWeapons(fight, GAME);
    const model = 2 * (0 + 5.13 * 8) + (0 + 13.83 * 8);
    assert.ok(Math.abs(r.model.tics - model) < 1e-9, String(r.model.tics));
    assert.ok(Math.abs(r.efficiency - model / 240) < 1e-9);
  });

  test('flags: feasible alternatives at least minSaving tics faster than the model of what you did, fastest first', () => {
    const r = compareFightWeapons(fight, GAME, { minSaving: 35 });
    assert.deepEqual(r.flags.map(f => f.weapon), ['ssg', 'shotgun']);
    assert.ok(r.flags.every(f => f.saving >= 35 && f.feasible));
    assert.ok(!r.flags.some(f => f.weapon === 'chaingun'), 'the weapon you used is not flagged against itself');
  });

  test('not enough ammo: not feasible, never flagged; rockets are marked single-target', () => {
    const f2 = { ...fight, owned: { slots: [1, 4], berserk: false }, weaponAtStart: 1,
      ammo: { entry: { clip: 5, shell: 0, misl: 1, cell: 0 }, pickedUp: { clip: 0, shell: 0, misl: 0, cell: 0 } } };
    const r = compareFightWeapons(f2, GAME);
    const rl = r.alternatives.find(a => a.weapon === 'rocket');
    assert.deepEqual([rl.feasible, rl.singleTarget], [false, true]);
    assert.ok(!r.flags.some(x => x.weapon === 'rocket'));
  });

  test('monsters the game data does not know (or lost souls) are listed, not counted', () => {
    const r = compareFightWeapons({ ...fight, kills: [...fight.kills, { thing: 'XYZZ' }] }, GAME);
    assert.deepEqual(r.unknown, ['XYZZ']);
  });

  test('slot numbers map to game data ids', () => {
    assert.deepEqual(SLOT_TO_ID, { 0: 'fist', 1: 'pistol', 2: 'shotgun', 3: 'chaingun', 4: 'rocket', 5: 'plasma', 6: 'bfg', 7: 'chainsaw', 8: 'ssg' });
  });
});
