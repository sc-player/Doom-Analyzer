// Weapon comparison per fight (user, 2026-12-04; Doom II game data). Everything in trigger time = attack cycles x the
// weapon's held cycle: a fire row is one cycle (P_FireWeapon), which is 2 bullets for the chaingun (hits per cycle =
// the weapon's hits), while kills.json counts single hits (bullets, blasts, rockets).
//   actual       your fire rows per weapon x held cycle
//   model        what you did with every attack hitting: each kill by the weapon that did most of its damage, its
//                average hits to kill / hits per cycle x held cycle
//   efficiency   model / actual (your hit rate in the fight)
//   alternatives every weapon owned at the fight's start, alone on its kills (+ one 32-tic switch if not in hand); ammo
//                against what you had going in plus picked up (ammo per hit x hits)
//   flags        feasible alternatives at least minSaving tics faster than the model (the choice of weapon)
// Rockets and the BFG are counted per target (singleTarget).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { ownedWeapons, compareFightWeapons, SLOT_TO_ID } from '../../scripts/lib/fightweapons.mjs';

const GAME = {
  switchTics: 32,
  weapons: {
    pistol: { hits: [4], heldCycle: 14, ammo: 'clip', ammoPerAttack: 1 },
    shotgun: { hits: [3], heldCycle: 37, ammo: 'shell', ammoPerAttack: 1 },
    chaingun: { hits: [0, 4], heldCycle: 8, ammo: 'clip', ammoPerAttack: 1 },
    ssg: { hits: [3], heldCycle: 57, ammo: 'shell', ammoPerAttack: 2 },
    rocket: { hits: [8], heldCycle: 20, ammo: 'misl', ammoPerAttack: 1 },
  },
  kills: {
    pistol: { imp: { mean: 6.13 }, demon: { mean: 14.83 } },
    shotgun: { imp: { mean: 1.06 }, demon: { mean: 2.59 } },
    chaingun: { imp: { mean: 6.13 }, demon: { mean: 14.83 } },
    ssg: { imp: { mean: 1 }, demon: { mean: 1 } },
    rocket: { imp: { mean: 1 }, demon: { mean: 1.16 } },
  },
  sprites: { TROO: 'imp', SARG: 'demon' },
};
const BULLETS = 2 * 6.13 + 14.83;     // two imps and a demon, in bullets

describe('ownedWeapons', () => {
  test('fist and pistol always; others from weapon pickups (dropped ones too) up to the tic; berserk from the pack', () => {
    const ev = [{ tic: 10, type: 'pickup', detail: { thing: 'SHOT' } }, { tic: 20, type: 'pickup', detail: { thing: 'PSTR' } },
      { tic: 100, type: 'pickup', detail: { thing: 'MGUN' } }, { tic: 500, type: 'pickup', detail: { thing: 'SGN2' } }];
    assert.deepEqual(ownedWeapons(ev, 100), { slots: [0, 1, 2, 3], berserk: true });   // the chaingun picked up on the tic counts
  });
});

describe('compareFightWeapons', () => {
  // 40 pistol shots on two imps and a demon, with a shotgun, chaingun and SSG in hand
  const fight = {
    kills: [{ thing: 'TROO', weapon: 1 }, { thing: 'TROO', weapon: 1 }, { thing: 'SARG', weapon: 1 }],
    attacks: { 1: 40 },
    ammo: { entry: { clip: 100, shell: 2, misl: 0, cell: 0 }, pickedUp: { clip: 0, shell: 4, misl: 0, cell: 0 } },
    owned: { slots: [0, 1, 2, 3, 8], berserk: false }, weaponAtStart: 1,
  };

  test('actual: 40 pistol shots are 560 tics; model: the same kills with every shot hitting', () => {
    const r = compareFightWeapons(fight, GAME);
    assert.deepEqual(r.actual, { tics: 560, byWeapon: [{ slot: 1, weapon: 'pistol', attacks: 40, tics: 560 }] });
    assert.ok(Math.abs(r.model.tics - BULLETS * 14) < 1e-9);
    assert.ok(Math.abs(r.efficiency - BULLETS * 14 / 560) < 1e-9);
  });

  test('alternatives in cycles: the chaingun fires 2 bullets per 8-tic cycle; ammo per hit; switch if not in hand', () => {
    const r = compareFightWeapons(fight, GAME);
    const cg = r.alternatives.find(a => a.weapon === 'chaingun');
    assert.ok(Math.abs(cg.tics - (BULLETS / 2 * 8 + 32)) < 1e-9);
    assert.ok(Math.abs(cg.ammoNeeded - BULLETS) < 1e-9);
    const sg = r.alternatives.find(a => a.weapon === 'shotgun');
    assert.ok(Math.abs(sg.tics - ((2 * 1.06 + 2.59) * 37 + 32)) < 1e-9);
    assert.equal(sg.ammoAvailable, 6);
    assert.equal(sg.feasible, true);
    const ssg = r.alternatives.find(a => a.weapon === 'ssg');
    assert.deepEqual([ssg.tics, ssg.ammoNeeded, ssg.feasible], [3 * 57 + 32, 6, true]);
    assert.equal(r.alternatives.find(a => a.weapon === 'pistol').switchTics, 0);
    assert.ok(!r.alternatives.some(a => a.weapon === 'rocket'), 'not owned');
  });

  test('flags: feasible alternatives at least minSaving tics faster than the model, fastest first; not the weapon used', () => {
    const r = compareFightWeapons(fight, GAME, { minSaving: 35 });
    assert.deepEqual(r.flags.map(f => f.weapon), ['chaingun', 'ssg', 'shotgun']);
    assert.ok(r.flags.every(f => f.saving >= 35 && f.feasible));
  });

  test('a fight full of misses: low efficiency, but no flag when nothing beats the model', () => {
    const cgFight = { ...fight, kills: fight.kills.map(k => ({ ...k, weapon: 3 })), attacks: { 3: 60 }, weaponAtStart: 3 };
    const r = compareFightWeapons(cgFight, GAME);
    assert.ok(Math.abs(r.efficiency - (BULLETS / 2 * 8) / 480) < 1e-9);
    assert.deepEqual(r.flags, []);
  });

  test('not enough ammo: not feasible, never flagged; rockets are marked single-target', () => {
    const f2 = { ...fight, owned: { slots: [1, 4], berserk: false },
      ammo: { entry: { clip: 5, shell: 0, misl: 1, cell: 0 }, pickedUp: { clip: 0, shell: 0, misl: 0, cell: 0 } } };
    const r = compareFightWeapons(f2, GAME);
    const rl = r.alternatives.find(a => a.weapon === 'rocket');
    assert.deepEqual([rl.feasible, rl.singleTarget], [false, true]);
    assert.ok(!r.flags.some(x => x.weapon === 'rocket'));
  });

  test('monsters the game data does not know are listed, not counted', () => {
    const r = compareFightWeapons({ ...fight, kills: [...fight.kills, { thing: 'XYZZ', weapon: 1 }] }, GAME);
    assert.deepEqual(r.unknown, ['XYZZ']);
  });

  test('slot numbers map to game data ids', () => {
    assert.deepEqual(SLOT_TO_ID, { 0: 'fist', 1: 'pistol', 2: 'shotgun', 3: 'chaingun', 4: 'rocket', 5: 'plasma', 6: 'bfg', 7: 'chainsaw', 8: 'ssg' });
  });
});
