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

  // BL16 real-data fix (user, 2026-12-06): monsters at the health they had when the fight started (its initial state),
  // and efficiency by damage: what landed / attacks x shots per attack x the weapon's mean damage per hit
  describe('with the initial state and damage data', () => {
    const G = {
      ...GAME,
      kills: {
        pistol: { imp: { mean: 6, health: 60 }, demon: { mean: 15, health: 150 } },
        shotgun: { imp: { mean: 1, health: 60 }, demon: { mean: 3, health: 150 } },
        chaingun: { imp: { mean: 6, health: 60 }, demon: { mean: 15, health: 150 } },
        ssg: { imp: { mean: 1, health: 60 }, demon: { mean: 1, health: 150 } },
        rocket: { imp: { mean: 1, health: 60 }, demon: { mean: 1, health: 150 } },
      },
      damage: {
        pistol: { values: [[10, 1]], mean: 10 }, chaingun: { values: [[10, 1]], mean: 10 },
        shotgun: { values: [[70, 1]], mean: 70 }, ssg: { values: [[200, 1]], mean: 200 },
        rocket: { contact: { values: [[100, 1]], mean: 100 }, splashOnTarget: { imp: { average: { mean: 100 } }, demon: { average: { mean: 100 } } } },
      },
    };
    // 10 pistol shots, 80 damage landed: an imp from full health and a demon already down to 20
    const f = {
      kills: [{ id: '1', thing: 'TROO', weapon: 1 }, { id: '4', thing: 'SARG', weapon: 1 }],
      monsters: [{ id: '1', thing: 'TROO', health: 60, killed: true }, { id: '4', thing: 'SARG', health: 20, killed: true }],
      attacks: { 1: 10 }, landed: { 1: 80 },
      ammo: { entry: { clip: 100, shell: 10, misl: 0, cell: 0 }, pickedUp: { clip: 0, shell: 0, misl: 0, cell: 0 } },
      owned: { slots: [1, 2, 3, 8], berserk: false }, weaponAtStart: 1,
    };

    test('model: each kill from its health at the fight\'s start (the demon at 20 takes 2 bullets, not 15)', () => {
      const r = compareFightWeapons(f, G);
      assert.equal(r.model.tics, (6 + 2) * 14);
    });

    test('efficiency by damage: 80 landed of 10 shots x 10 = 80%; per weapon too', () => {
      const r = compareFightWeapons(f, G);
      assert.ok(Math.abs(r.efficiency - 0.8) < 1e-9);
      assert.deepEqual(r.actual.byWeapon.map(w => [w.weapon, w.landed, w.possible]), [['pistol', 80, 100]]);
    });

    test('a chaingun attack is its 2 shots; a rocket is contact plus splash on its target', () => {
      const cg = compareFightWeapons({ ...f, attacks: { 3: 10 }, landed: { 3: 150 } }, G);
      assert.deepEqual(cg.actual.byWeapon.map(w => [w.landed, w.possible]), [[150, 200]]);
      const rl = compareFightWeapons({ ...f, attacks: { 4: 2 }, landed: { 4: 300 }, owned: { slots: [1, 4], berserk: false } }, G);
      assert.deepEqual(rl.actual.byWeapon.map(w => [w.landed, w.possible]), [[300, 400]]);
    });

    test('alternatives at the same start health, flagged against the model (the choice of weapon)', () => {
      const r = compareFightWeapons(f, G);
      const by = Object.fromEntries(r.alternatives.map(a => [a.weapon, a]));
      assert.equal(by.chaingun.tics, 8 / 2 * 8 + 32);
      assert.equal(by.shotgun.tics, 2 * 37 + 32);
      assert.equal(by.ssg.tics, 2 * 57 + 32);
      assert.deepEqual(r.flags.map(x => x.weapon), ['chaingun']);
    });

    test('a kill with no start health (no hit of yours in the fight) counts at full health', () => {
      const r = compareFightWeapons({ ...f, monsters: [f.monsters[0]] }, G);
      assert.equal(r.model.tics, (6 + 15) * 14);
    });
  });

  // Splash weapons count blasts, not kills (user, 2026-12-06): the model's rocket attacks are the blasts that touched a
  // rocket kill, each landing (a blast that killed two is one attack); the other kills stay per kill
  test('model: rocket kills by the blasts that went into them; other kills per kill', () => {
    const f = {
      kills: [{ id: '1', thing: 'TROO', weapon: 4 }, { id: '2', thing: 'TROO', weapon: 4 }, { id: '3', thing: 'SARG', weapon: 4 },
        { id: '4', thing: 'TROO', weapon: 1 }],
      blasts: [{ tic: 10, ids: ['1', '2'], kills: 2 }, { tic: 30, ids: ['3'], kills: 1 }, { tic: 50, ids: ['9'], kills: 0 }],
      attacks: { 4: 4, 1: 7 },
      ammo: { entry: { clip: 50, shell: 0, misl: 10, cell: 0 }, pickedUp: { clip: 0, shell: 0, misl: 0, cell: 0 } },
      owned: { slots: [1, 4], berserk: false }, weaponAtStart: 4,
    };
    const r = compareFightWeapons(f, GAME);
    assert.ok(Math.abs(r.model.tics - (2 * 20 + 6.13 * 14)) < 1e-9);
    assert.deepEqual(r.model.blasts, { used: 2, kills: 3 });
  });

  test('slot numbers map to game data ids', () => {
    assert.deepEqual(SLOT_TO_ID, { 0: 'fist', 1: 'pistol', 2: 'shotgun', 3: 'chaingun', 4: 'rocket', 5: 'plasma', 6: 'bfg', 7: 'chainsaw', 8: 'ssg' });
  });
});
