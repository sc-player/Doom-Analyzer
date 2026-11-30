// BL16 step 3: weapon and monster data. weaponStats / monsterHealth measure from trace rows (parseTrace shape: tic,
// type, weapon, ammo, detail); DOOM2_BALANCE holds the Doom II defaults (names, ammo worth, pairings with a reason);
// mergeBalance lays a WAD's data/<wad>/balance.json over them.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { weaponStats, monsterHealth, mergeBalance, DOOM2_BALANCE } from '../../scripts/lib/balance.mjs';

const A = (clip = 50, shell = 0, misl = 0, cell = 0) => ({ clip, shell, misl, cell });
const tic = (t, weapon, ammo) => ({ tic: t, type: 'tic', weapon, ammo, detail: {} });
const fire = (t, weapon, ammo, refire = 0) => ({ tic: t, type: 'fire', weapon, ammo, detail: { weapon: String(weapon), refire: String(refire) } });
const hit = (t, weapon, ammo, { target = 'TROO', id = '1', amount, health, source = 'player', inflictor = 'player' }) =>
  ({ tic: t, type: 'hit', weapon, ammo, detail: { target, id, amount: String(amount), source, inflictor, target_health: String(health) } });

// shotgun (2) held from tic 0: attacks at 0 and 37 (trigger held: refire 1), one shell each; pellets hit an imp for
// 30 and 40 (the second hit is capped at the imp's remaining 30)
function shotgunRun() {
  const rows = [];
  let shells = 10;
  for (let t = 0; t <= 80; t++) {
    if (t === 0 || t === 37) rows.push(fire(t, 2, A(50, shells), t === 37 ? 1 : 0));
    if (t === 2 || t === 39) shells--;
    if (t === 3) rows.push(hit(t, 2, A(50, shells), { amount: 30, health: 60 }));
    if (t === 40) rows.push(hit(t, 2, A(50, shells), { amount: 40, health: 30 }));
    rows.push(tic(t, 2, A(50, shells)));
  }
  return rows;
}

describe('weaponStats (BL16 step 3)', () => {
  test('per weapon: attacks, the ammo type it spends, ammo and tics per attack, damage (capped at health), dps, damage per ammo', () => {
    const s = weaponStats([shotgunRun()]);
    const sg = s[2];
    assert.equal(sg.attacks, 2);
    assert.equal(sg.ammoType, 'shell');
    assert.equal(sg.ammoPerAttack, 1);
    assert.equal(sg.ticsPerAttack, 37);
    assert.equal(sg.damage, 60);
    assert.equal(sg.damagePerAttack, 30);
    assert.equal(sg.dps, Math.round(30 * 35 / 37 * 10) / 10);
    assert.equal(sg.damagePerAmmo, 30);
  });

  test('projectile hits count for the last projectile weapon fired, even after a switch; barrels and monsters count for none', () => {
    const rows = [];
    let misl = 5;
    for (let t = 0; t <= 60; t++) {
      const w = t < 10 ? 4 : 2;
      if (t === 0) rows.push(fire(t, 4, A(50, 4, misl)));
      if (t === 3) misl--;
      if (t === 20) rows.push(hit(t, w, A(50, 4, misl), { amount: 200, health: 60, inflictor: 'MISL' }));
      if (t === 21) rows.push(hit(t, w, A(50, 4, misl), { amount: 50, health: 100, id: '2', inflictor: 'BEXP' }));
      if (t === 22) rows.push(hit(t, w, A(50, 4, misl), { amount: 20, health: 100, id: '3', source: 'TROO', inflictor: 'BAL1' }));
      rows.push(tic(t, w, A(50, 4, misl)));
    }
    const s = weaponStats([rows]);
    assert.equal(s[4].attacks, 1);
    assert.equal(s[4].ammoType, 'misl');
    assert.equal(s[4].damage, 60);
    assert.equal(s[4].ticsPerAttack, null, 'one attack: no refire interval');
    assert.equal(s[4].dps, null);
    assert.equal(s[2]?.damage ?? 0, 0, 'the rocket hit landed while the shotgun was up but is the launcher\'s');
  });

  test('stats add up over several runs; a weapon never fired has no entry', () => {
    const s = weaponStats([shotgunRun(), shotgunRun()]);
    assert.equal(s[2].attacks, 4);
    assert.equal(s[2].damage, 120);
    assert.equal(s[2].ammoPerAttack, 1);
    assert.deepEqual(Object.keys(s), ['2']);
  });
});

describe('monsterHealth (BL16 step 3)', () => {
  test('spawn health per sprite from the first hit on each monster, the highest over runs', () => {
    const r1 = [hit(1, 2, A(), { target: 'TROO', id: '1', amount: 30, health: 60 }), hit(2, 2, A(), { target: 'TROO', id: '1', amount: 30, health: 30 })];
    const r2 = [hit(5, 2, A(), { target: 'HEAD', id: '7', amount: 50, health: 400 }), hit(6, 2, A(), { target: 'TROO', id: '1', amount: 10, health: 60 })];
    assert.deepEqual(monsterHealth([r1, r2]), { TROO: 60, HEAD: 400 });
  });
});

describe('balance data (BL16 step 3)', () => {
  test('Doom II defaults: every weapon named with its ammo; ammo worth; pairings carry a reason', () => {
    for (let w = 0; w <= 8; w++) assert.ok(DOOM2_BALANCE.weapons[w]?.name, `weapon ${w}`);
    assert.equal(DOOM2_BALANCE.weapons[8].ammo, 'shell');
    for (const k of ['clip', 'shell', 'misl', 'cell']) assert.ok(DOOM2_BALANCE.ammo[k].worth > 0 && DOOM2_BALANCE.ammo[k].name, k);
    assert.ok(DOOM2_BALANCE.ammo.misl.worth > DOOM2_BALANCE.ammo.shell.worth, 'rockets are worth more than shells');
    for (const sprite of ['POSS', 'SPOS', 'CPOS', 'TROO', 'SARG', 'HEAD', 'SKEL', 'BOS2', 'VILE']) {
      const m = DOOM2_BALANCE.monsters[sprite];
      assert.ok(m?.name && m.health > 0 && m.use.length > 0, sprite);
      assert.ok(m.use.every(u => DOOM2_BALANCE.weapons[u.weapon] && u.why.length > 10), sprite);
    }
    assert.equal(DOOM2_BALANCE.monsters.SKUL.ignore, true, 'lost souls are incidental');
  });

  test('the fist is the berserk fist (the plain fist is never used): named so, with berserk damage in its note', () => {
    assert.equal(DOOM2_BALANCE.weapons[0].name, 'berserk fist');
    assert.match(DOOM2_BALANCE.weapons[0].note, /20-200/);
    assert.ok(DOOM2_BALANCE.monsters.SARG.use.some(u => u.weapon === 0), 'demons list the berserk fist');
  });

  test('a WAD override replaces the fields it gives and keeps the rest; a monster\'s use list is replaced whole', () => {
    const b = mergeBalance(DOOM2_BALANCE, {
      ammo: { misl: { name: '40mm', worth: 10, why: 'max 18' } },
      weapons: { 3: { name: 'dual-wield' } },
      monsters: { HEAD: { use: [{ weapon: 4, why: 'a grenade or two from range' }] } },
      notes: ['shotgun has a fast attack'],
    });
    assert.deepEqual([b.ammo.misl.name, b.ammo.misl.worth, b.ammo.shell.name], ['40mm', 10, DOOM2_BALANCE.ammo.shell.name]);
    assert.deepEqual([b.weapons[3].name, b.weapons[3].ammo], ['dual-wield', 'clip']);
    assert.deepEqual(b.monsters.HEAD.use, [{ weapon: 4, why: 'a grenade or two from range' }]);
    assert.equal(b.monsters.HEAD.health, DOOM2_BALANCE.monsters.HEAD.health);
    assert.ok(b.notes.includes('shotgun has a fast attack'));
    assert.notEqual(b, DOOM2_BALANCE);
    assert.equal(DOOM2_BALANCE.weapons[3].name, 'chaingun', 'defaults unchanged');
  });
});
