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

  test('the berserk scenario set (sim/scenarios/berserk.json): imps, zombiemen and shotgun guys, demons, big monsters, pain elemental', () => {
    assert.ok(scenarioSets().includes('berserk'));
    assert.throws(() => loadSet('nope'), /unknown scenario set: nope/);
    const BERSERK_SCENARIOS = loadSet('berserk').scenarios;
    const ids = BERSERK_SCENARIOS.map(s => s.id);
    assert.deepEqual(ids, ['imps', 'zombiemen', 'shotgun-guys', 'demons', 'big-monsters', 'pain-elemental']);
    // a pain elemental punched point-blank cannot spawn its lost soul (A_PainShootSkull kills a soul that cannot move
    // into its spawn spot): berserk at full efficiency
    const pe = BERSERK_SCENARIOS[5];
    assert.deepEqual(pe.monsters, [{ name: 'pain elemental', health: 400 }]);
    assert.equal(pe.weapons.find(w => w.weapon === 'berserk').penalty, 0);
    const imps = BERSERK_SCENARIOS[0];
    const pen = Object.fromEntries(imps.weapons.map(w => [w.label, w.penalty]));
    assert.deepEqual(pen, { berserk: 0.2, chaingun: 0, shotgun: 0.05, 'ssg x1': 0, 'ssg x2': 0.05, 'ssg x3': 0.1, 'ssg x4': 0.15 });
    assert.deepEqual(BERSERK_SCENARIOS[4].monsters.map(m => [m.name, m.health]),
      [['revenant', 300], ['cacodemon', 400], ['hell knight', 500], ['baron of hell', 1000]]);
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
