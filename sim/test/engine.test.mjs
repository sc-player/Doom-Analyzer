// Weapon simulator engine (sim/, BL16, user 2026-11-30): Doom II weapons against groups of monsters, simulated with the
// engine's damage formulas (p_pspr.c) and frame timings (info.c). rng: a function returning 0..255 like P_Random.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { WEAPONS, simulate, summarize, seededRng, loadSet, scenarioSets, RNDTABLE, doomRng } from '../lib/engine.mjs';

const always = v => () => v;

describe('weapons as the engine has them', () => {
  test('timings: attack cycle while held and the delay to the first hit', () => {
    assert.deepEqual([WEAPONS.berserk.cycle, WEAPONS.berserk.firstHit], [17, 4]);
    assert.deepEqual([WEAPONS.chaingun.cycle, WEAPONS.chaingun.firstHit], [4, 0]);
    assert.deepEqual([WEAPONS.shotgun.cycle, WEAPONS.shotgun.firstHit, WEAPONS.shotgun.pellets], [37, 3, 7]);
    assert.deepEqual([WEAPONS.ssg.cycle, WEAPONS.ssg.firstHit, WEAPONS.ssg.pellets], [57, 3, 20]);
    assert.deepEqual([WEAPONS.ssg.ammo, WEAPONS.shotgun.ammo, WEAPONS.chaingun.ammo, WEAPONS.berserk.ammo], [2, 1, 1, 0]);
  });

  test('damage: a berserk punch is (rnd % 10 + 1) * 2 * 10; a bullet or pellet 5 * (rnd % 3 + 1)', () => {
    assert.equal(WEAPONS.berserk.damage(always(0)), 20);
    assert.equal(WEAPONS.berserk.damage(always(9)), 200);
    assert.equal(WEAPONS.chaingun.damage(always(0)), 5);
    assert.equal(WEAPONS.chaingun.damage(always(2)), 15);
    assert.equal(WEAPONS.ssg.damage(always(4)), 10);
  });
});

describe('simulate one fight', () => {
  test('chaingun on one zombieman at 15 a bullet: two bullets, the second hits at tic 4', () => {
    const r = simulate({ health: 20, count: 1, weapon: 'chaingun', rng: always(2) });
    assert.deepEqual([r.attacks, r.tics, r.ammo], [2, 4, 2]);
  });

  test('berserk one-punches an imp on a high roll; the penalty stretches the time', () => {
    const r = simulate({ health: 60, count: 1, weapon: 'berserk', rng: always(9) });
    assert.deepEqual([r.attacks, r.tics], [1, 4]);
    const p = simulate({ health: 60, count: 3, weapon: 'berserk', penalty: 0.2, rng: always(9) });
    assert.equal(p.attacks, 3);
    assert.equal(p.tics, (4 + 2 * 17) * 1.2);
  });

  test('overkill is wasted: one punch never damages a second monster', () => {
    const r = simulate({ health: 20, count: 2, weapon: 'berserk', rng: always(9) });
    assert.equal(r.attacks, 2);
  });

  test('a multi-kill blast spreads its pellets over the lined-up monsters; survivors cost another blast', () => {
    // every pellet goes to the first target with a constant rng: the second imp needs its own blast
    const r = simulate({ health: 60, count: 2, weapon: 'ssg', perShot: 2, rng: always(2) });
    assert.equal(r.attacks, 2);
    // per pellet: target roll, then damage roll. Targets 0,1,0,1... at 15 each: 10 pellets of 15 on each imp kills both
    const seq = [0, 2, 1, 2];
    let i = 0;
    const alt = () => seq[i++ % seq.length];
    const both = simulate({ health: 60, count: 2, weapon: 'ssg', perShot: 2, rng: alt });
    assert.equal(both.attacks, 1);
  });
});

describe('summarize many fights', () => {
  test('seeded and repeatable; berserk one-punches an imp about 80% of the time', () => {
    const a = summarize({ health: 60, count: 1, weapon: 'berserk', trials: 4000, rng: seededRng(1) });
    const b = summarize({ health: 60, count: 1, weapon: 'berserk', trials: 4000, rng: seededRng(1) });
    assert.deepEqual(a, b);
    assert.ok(Math.abs(a.oneAttackShare - 0.8) < 0.03, String(a.oneAttackShare));
    assert.ok(a.p10 <= a.mean && a.mean <= a.p90);
    assert.equal(typeof a.seconds, 'number');
  });

  // user, 2026-11-30: berserk only for now, no other weapons; every scenario compares berserk efficiency 20-40% in 5% steps,
  // except the arch-vile, which compares punches per window (1-4) at full efficiency
  test('the berserk scenario set (sim/scenarios/weapons.json): berserk only, efficiency 20-40%, arch-vile by punches per window', () => {
    assert.ok(scenarioSets().includes('weapons'));
    assert.throws(() => loadSet('nope'), /unknown scenario set: nope/);
    const BERSERK_SCENARIOS = loadSet('weapons').scenarios;
    assert.deepEqual(BERSERK_SCENARIOS.map(s => s.id), ['imps', 'zombiemen', 'shotgun-guys', 'chaingunners', 'demons',
      'revenants', 'cacodemons', 'hell-knights', 'barons', 'pain-elementals', 'arch-vile', 'imps-demons', 'hitscanners-demons', 'switch-cost', 'switch-cost-chaingun']);
    // hitscanners mixed with demons (user, for context): zombiemen and shotgun guys with 0-8 demons, 8 monsters
    const hd = BERSERK_SCENARIOS.find(s => s.id === 'hitscanners-demons');
    assert.equal(hd.groups.length, 9);
    assert.deepEqual(hd.groups[0].monsters.map(m => m.name).sort(), ['shotgun guy', 'zombieman']);
    assert.deepEqual(hd.groups[8].monsters, [{ name: 'demon', health: 150, count: 8 }]);
    const byId = Object.fromEntries(BERSERK_SCENARIOS.map(s => [s.id, s]));
    for (const sc of BERSERK_SCENARIOS) {
      if (sc.kind === 'switch-cost') { assert.equal(sc.weapon ?? 'berserk', sc.id === 'switch-cost-chaingun' ? 'chaingun' : 'berserk', sc.id); continue; } // no weapon columns: one weapon (berserk), checked below
      // the chaingun is a column in every punching table (user): held, no penalty (easy to keep at max efficiency); not in the
      // arch-vile table (punch windows) or the switch-cost table (switching to the fist)
      const fists = sc.weapons.filter(w => w.weapon === 'berserk'), others = sc.weapons.filter(w => w.weapon !== 'berserk');
      if (sc.id !== 'arch-vile') assert.deepEqual(others.map(w => [w.label, w.weapon, w.penalty]), [['chaingun', 'chaingun', 0]], sc.id);
      if (!['arch-vile', 'switch-cost'].includes(sc.id)) assert.deepEqual(fists.map(w => w.penalty), [0.2, 0.25, 0.3, 0.35, 0.4], sc.id);
    }
    const vile = byId['arch-vile'];
    assert.deepEqual(vile.monsters, [{ name: 'arch-vile', health: 700 }]);
    assert.deepEqual(vile.weapons.filter(w => w.weapon === 'berserk').map(w => [w.penalty, w.windows.punches, w.windows.period, w.windows.painchance]),
      [[0, 1, 94, 10], [0, 2, 94, 10], [0, 3, 94, 10], [0, 4, 94, 10]]);
    // one switch-cost table over every monster type (user): switching to the fist and back as a share of the fight
    const sw = byId['switch-cost'];
    assert.equal(sw.kind, 'switch-cost');
    assert.deepEqual(sw.counts, [1, 2, 3, 4, 6, 8]);
    assert.deepEqual(sw.efficiencies, [0.2, 0.4]);
    assert.deepEqual(sw.monsters.map(m => m.name), ['imp', 'zombieman', 'shotgun guy', 'chaingunner', 'demon', 'revenant',
      'cacodemon', 'hell knight', 'baron of hell', 'pain elemental']);
    assert.deepEqual(byId['chaingunners'].monsters, [{ name: 'chaingunner', health: 70 }]);
    // one table per big monster (user), groups of 1-4
    for (const [id, name, health] of [['revenants', 'revenant', 300], ['cacodemons', 'cacodemon', 400], ['hell-knights', 'hell knight', 500],
      ['barons', 'baron of hell', 1000], ['pain-elementals', 'pain elemental', 400]]) {
      assert.deepEqual([byId[id].monsters, byId[id].counts], [[{ name, health }], [1, 2, 3, 4]], id);
    }
  });

});

describe('Doom\'s random table (m_random.c)', () => {
  test('doomRng draws from the engine\'s 256-entry rndtable, so damage rolls carry its bias (bullets about 10.35, not 10)', async () => {
    assert.equal(RNDTABLE.length, 256);
    assert.deepEqual(RNDTABLE.slice(0, 5), [0, 8, 109, 220, 222]);
    const rng = doomRng(1), set = new Set(RNDTABLE);
    let sum = 0;
    for (let i = 0; i < 20000; i++) { const v = rng(); assert.ok(set.has(v)); sum += WEAPONS.chaingun.damage(() => v); }
    assert.ok(Math.abs(sum / 20000 - 10.35) < 0.1, String(sum / 20000));
  });
});

// vanilla (complevel 2, the user's runs): P_Random walks rndtable in order, so one blast's pellets read entries a fixed
// stride apart. A pellet hitting a live bleeding monster makes: damage 1, spread 2 (SSG: + vertical 2), P_SpawnBlood 4
// (2 + P_SpawnMobj lastlook + tics), pain chance 1 -> shotgun stride 8, SSG stride 10. Reproduces Billa's Kill Chances
// Datadump (Doomworld, 2024) vanilla tables exactly.
describe('vanilla pellet walk (complevel 2)', () => {
  test('strides from the engine call order', () => {
    assert.equal(WEAPONS.shotgun.stride, 8);
    assert.equal(WEAPONS.ssg.stride, 10);
  });

  test('blast damage over all 256 table positions: shotgun 45-100, SSG 170-245 (205 on 48 of 256 starts)', async () => {
    const { blastDamage } = await import('../lib/engine.mjs');
    const sg = [...Array(256).keys()].map(s => blastDamage('shotgun', s));
    const ssg = [...Array(256).keys()].map(s => blastDamage('ssg', s));
    assert.deepEqual([Math.min(...sg), Math.max(...sg)], [45, 100]);
    assert.deepEqual([Math.min(...ssg), Math.max(...ssg)], [170, 245]);
    assert.equal(ssg.filter(d => d === 205).length, 48);
    assert.equal(sg.reduce((a, b) => a + b, 0) / 256, 72.4609375);
  });

  test('kill chances match the datadump: SSG kills a cacodemon in 2 blasts 79.3%, the shotgun one-shots an imp 94.1%', () => {
    const caco = summarize({ health: 400, count: 1, weapon: 'ssg', trials: 20000 });
    assert.ok(Math.abs(caco.attacks - 2.2069) < 0.02, String(caco.attacks));
    const imp = summarize({ health: 60, count: 1, weapon: 'shotgun', trials: 20000 });
    assert.ok(Math.abs(imp.oneAttackShare - 0.9414) < 0.01, String(imp.oneAttackShare));
  });
});

// RNG model per complevel (doomstat.h: demo_compatibility = complevel < boom_compatibility_compatibility (7); m_random.c
// returns rndtable[] then, else the LCG): vanilla below 7 (2 Doom II, 3 Ultimate Doom, 4 Final Doom), Boom from 7 up.
describe('RNG model per complevel: vanilla and Boom results', () => {
  test('complevelRng: below 7 vanilla, 7 and up boom', async () => {
    const { complevelRng } = await import('../lib/engine.mjs');
    assert.deepEqual([0, 2, 3, 4, 5, 6].map(complevelRng), Array(6).fill('vanilla'));
    assert.deepEqual([7, 9, 11, 17, 21].map(complevelRng), Array(5).fill('boom'));
  });

  test('the boom model matches the datadump\'s Boom numbers: SSG caco 2.4736 blasts, shotgun one-shots an imp 87.2%, 1.2134 punches per imp', () => {
    const caco = summarize({ health: 400, count: 1, weapon: 'ssg', trials: 20000, model: 'boom' });
    assert.ok(Math.abs(caco.attacks - 2.4736) < 0.02, String(caco.attacks));
    const imp = summarize({ health: 60, count: 1, weapon: 'shotgun', trials: 20000, model: 'boom' });
    assert.ok(Math.abs(imp.oneAttackShare - 0.8718) < 0.01, String(imp.oneAttackShare));
    const punch = summarize({ health: 60, count: 1, weapon: 'berserk', trials: 20000, model: 'boom' });
    assert.ok(Math.abs(punch.attacks - 1.2134) < 0.02, String(punch.attacks));
  });

  test('runScenario records its model; vanilla is the default', async () => {
    const { runScenario } = await import('../lib/engine.mjs');
    const sc = { id: 't', title: 't', monsters: [{ name: 'imp', health: 60 }], counts: [1], weapons: [{ label: 'ssg', weapon: 'ssg', penalty: 0, perShot: 1 }] };
    assert.equal(runScenario(sc, { trials: 100 }).model, 'vanilla');
    assert.equal(runScenario(sc, { trials: 100, model: 'boom' }).model, 'boom');
  });
});

// Imp scenarios C-F (user, 2026-11-30): ready again, weapon switching, mixed groups with a penalty per monster.
// Released trigger: A_ReFire's last frame plays out, so ready again after the last attack: punch 4+4+5+4+5 = 22,
// SSG 57+5 = 62, shotgun 37+7 = 44, chaingun 4+4+0 = 8 (A_FireCGun on both frames: bullets come in pairs).
// Switching: A_Lower 96 units at 6/tic = 16 tics, A_Raise the same = 16 (p_pspr.c LOWERSPEED, RAISESPEED, WEAPONTOP/BOTTOM).
describe('ready again, switching and mixed groups', () => {
  test('full cycle when the trigger is released, and chaingun bursts of 2', async () => {
    assert.deepEqual([WEAPONS.berserk.last, WEAPONS.chaingun.last, WEAPONS.shotgun.last, WEAPONS.ssg.last], [22, 8, 44, 62]);
    assert.equal(WEAPONS.chaingun.burst, 2);
    const { SWITCH_TICS } = await import('../lib/engine.mjs');
    assert.equal(SWITCH_TICS, 32);
  });

  test('ready: from the trigger to the weapon ready again after the last attack, penalty included', () => {
    assert.equal(simulate({ health: 60, count: 1, weapon: 'berserk', rng: always(9) }).ready, 22);
    assert.equal(simulate({ health: 60, count: 3, weapon: 'berserk', penalty: 0.2, rng: always(9) }).ready, (2 * 17 + 22) * 1.2);
    assert.equal(simulate({ health: 60, count: 1, weapon: 'ssg', rng: always(2) }).ready, 62);
  });

  test('the chaingun always finishes its pair: a third bullet costs the fourth (ammo and ready), not the kill time', () => {
    const r = simulate({ health: 40, count: 1, weapon: 'chaingun', rng: always(2) });
    assert.deepEqual([r.attacks, r.tics, r.ready, r.ammo], [3, 8, 16, 4]);
  });

  test('switchIn adds the 32-tic switch before the first attack; switchBack adds another 32 to ready', () => {
    const r = simulate({ health: 60, count: 1, weapon: 'berserk', rng: always(9), switchIn: true });
    assert.deepEqual([r.tics, r.ready], [32 + 4, 32 + 22]);
    const b = simulate({ health: 60, count: 1, weapon: 'berserk', rng: always(9), switchIn: true, switchBack: true });
    assert.deepEqual([b.tics, b.ready], [36, 32 + 22 + 32]);
  });

  test('mixed monsters with a penalty per monster: each attack takes its target\'s penalty', () => {
    const r = simulate({ monsters: [{ name: 'demon', health: 150 }, { name: 'imp', health: 60 }], weapon: 'berserk',
      penalty: { imp: 0.2, demon: 0 }, rng: always(9) });
    assert.equal(r.attacks, 2);
    assert.ok(Math.abs(r.tics - (17 + 4 * 1.2)) < 1e-9, String(r.tics));
    assert.ok(Math.abs(r.ready - (17 + 22 * 1.2)) < 1e-9, String(r.ready));
  });

  test('summarize reports ready again next to the last kill; runScenario takes groups of mixed monsters', async () => {
    const s = summarize({ health: 60, count: 2, weapon: 'berserk', trials: 500 });
    assert.ok(s.readySeconds > s.seconds);
    const { runScenario } = await import('../lib/engine.mjs');
    const sc = { id: 'mix', title: 'mix', groups: [{ label: '1 demon + 1 imp', monsters: [{ name: 'demon', health: 150, count: 1 }, { name: 'imp', health: 60, count: 1 }] }],
      weapons: [{ label: 'berserk', weapon: 'berserk', penalty: { imp: 0.2, demon: 0 } }, { label: 'berserk from ssg', weapon: 'berserk', penalty: 0, switchIn: true, switchBack: true }] };
    const out = runScenario(sc, { trials: 200 });
    assert.equal(out.rows[0].label, '1 demon + 1 imp');
    assert.ok(out.rows[0].results[1].readySeconds > out.rows[0].results[0].readySeconds + 1.5);
  });
});

// Arch-vile windows (user, 2026-11-30): punch at full efficiency until you have to hide. A_VileAttack lands 66 tics after
// the attack starts (frames 0+10+8+6x8) and only with sight (P_CheckSight); its whole attack is 86 tics (+20 recovery).
// windows: { punches: k per attack, period: tics between attack starts, painchance }: a punch that does not kill pains
// the vile when P_Random < painchance (10), which cancels its attack, so the punch count starts over without hiding.
describe('arch-vile windows', () => {
  test('k punches per window; the next window starts a period later', () => {
    // 100 a punch (rng 4), 300 health: 3 punches; 2 per window -> punches at 0, 17, then 86; the kill lands at 86 + 4
    const r = simulate({ health: 300, count: 1, weapon: 'berserk', rng: always(4), windows: { punches: 2, period: 86, painchance: 0 } });
    assert.deepEqual([r.attacks, r.tics, r.windows], [3, 90, 2]);
  });

  test('a pain roll cancels the attack: the punches go on without hiding', () => {
    // rng 4 < painchance 10: every punch that does not kill pains the vile
    const r = simulate({ health: 300, count: 1, weapon: 'berserk', rng: always(4), windows: { punches: 2, period: 86, painchance: 10 } });
    assert.deepEqual([r.attacks, r.tics, r.windows], [3, 38, 1]);
  });

  test('summarize reports the mean windows used', () => {
    const s = summarize({ health: 700, count: 1, weapon: 'berserk', trials: 2000, windows: { punches: 4, period: 86, painchance: 10 } });
    assert.ok(s.windows >= 1.5 && s.windows <= 2.5, String(s.windows));
  });
});

// Switch cost (user, 2026-11-30): one table over all monster types; the switch (in and back) is a flat 2 x SWITCH_TICS,
// so what changes per monster is the fight it is added to.
describe('switch-cost scenarios', () => {
  test('per monster and group size: ready with the fist out, with switching in and back, and the switch\x27s share', async () => {
    const { runScenario } = await import('../lib/engine.mjs');
    const sc = { id: 'sw', kind: 'switch-cost', title: 'sw', counts: [1, 2, 8], efficiencies: [0.2, 0.4],
      monsters: [{ name: 'imp', health: 60 }, { name: 'baron of hell', health: 1000, maxCount: 2 }] };
    const out = runScenario(sc, { trials: 300 });
    assert.equal(out.kind, 'switch-cost');
    assert.deepEqual(out.rows.map(r => r.monster), ['imp', 'baron of hell']);
    const imp1 = out.rows[0].cells[0];
    assert.deepEqual([imp1.count, imp1.byEfficiency.map(e => e.penalty)], [1, [0.2, 0.4]]);
    const e = imp1.byEfficiency[0];
    assert.ok(Math.abs(e.switchedReady - e.ready - 64) < 1e-6, 'the same fights, 64 tics more');
    assert.ok(Math.abs(e.share - 64 / e.switchedReady) < 1e-3);
    assert.equal(out.rows[1].cells[2], null, 'beyond maxCount');
    assert.ok(out.rows[0].cells[2].byEfficiency[0].share < imp1.byEfficiency[0].share, 'a longer fight makes the switch a smaller share');
  });
});

// Chaingun burst fire (user, 2026-11-30): release on the tic A_ReFire runs (refire resets to 0) and press again on the
// 1-tic ready frame (A_WeaponReady, no NOAUTOFIRE): a pair every 9 tics instead of 8, every bullet exact (P_GunShot
// !refire). burstFire adds that tic between pairs.
describe('chaingun burst fire', () => {
  test('a pair every 9 tics: bullets at 0, 4, 9, 13; ready 8 after the last pair starts', () => {
    const r = simulate({ health: 40, count: 1, weapon: 'chaingun', rng: always(2), burstFire: true });
    assert.deepEqual([r.attacks, r.tics, r.ready, r.ammo], [3, 9, 17, 4]);
    const held = simulate({ health: 40, count: 1, weapon: 'chaingun', rng: always(2) });
    assert.deepEqual([held.tics, held.ready], [8, 16]);
  });


});

// Arch-vile with the chaingun (user, 2026-11-30): keep firing and lose a few attacks around each blast. windows.gap: tics
// out of sight before each blast (blastAt 66 into the vile's 86-tic attack); attacks due in [blast - gap, blast) wait for
// the blast. A pain roll cancels the attack: the next starts painTics (10: S_VILE_PAIN 5 + 5) after that hit.
describe('arch-vile gap mode (chaingun)', () => {
  test('bullets due in the gap before the blast wait for it', () => {
    // 15 a bullet, 240 health: 16 bullets; bullets at 0..56, then 60 and 64 fall in [58, 66): the 16th goes at 66
    const r = simulate({ health: 240, count: 1, weapon: 'chaingun', rng: always(2),
      windows: { gap: 8, period: 86, blastAt: 66, painchance: 0, painTics: 10 } });
    assert.deepEqual([r.attacks, r.tics, r.windows], [16, 66, 1]);
  });

  test('pain cancels the attack, so there is nothing to hide from', () => {
    const r = simulate({ health: 240, count: 1, weapon: 'chaingun', rng: always(2),
      windows: { gap: 8, period: 86, blastAt: 66, painchance: 256, painTics: 10 } });
    assert.deepEqual([r.tics, r.windows], [60, 0]);
  });

  test('the arch-vile table: punches per window, and the chaingun losing 2-8 bullets per blast', () => {
    const vile = loadSet('weapons').scenarios.find(s => s.id === 'arch-vile');
    assert.deepEqual(vile.weapons.filter(w => w.weapon === 'chaingun').map(w => [w.windows.gap, w.windows.blastAt, w.windows.painTics, w.windows.period]),
      [[8, 66, 10, 94], [16, 66, 10, 94], [24, 66, 10, 94], [32, 66, 10, 94]]);
  });
});

describe('random sources (BR3 coverage)', () => {
  test('an unknown RNG model is an error that names the two there are', async () => {
    const { randomSources } = await import('../lib/engine.mjs');
    assert.throws(() => randomSources('nope'), /unknown RNG model: nope \(vanilla or boom\)/);
    assert.equal(typeof randomSources('boom').rng, 'function');
    assert.equal(typeof randomSources('vanilla').walk, 'function');
  });
});
