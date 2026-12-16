// Game data (data/game/doom2/): engine facts read from the dsda-doom submodule source (info.c, d_items.c, p_pspr.c),
// exact damage and attacks-to-kill distributions for both RNG models. Rockets and the BFG are left out for now (splash and
// tracer geometry need decisions). Expected values: hand-checked frames from earlier sessions and Billa's Kill Chances
// Datadump (sim/reference/kill-chances.json).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { readEngine, weaponTiming, monsterFacts, damageDistribution, attacksToKill, buildGameData, WEAPON_IDS, parseStates }
  from '../lib/gamedata.mjs';

const eng = readEngine();
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);

describe('weapon timing from the engine frames', () => {
  const w = weaponTiming(eng);

  test('the weapons covered (rockets and the BFG left out)', () => {
    assert.deepEqual(WEAPON_IDS, ['fist', 'berserk', 'chainsaw', 'pistol', 'shotgun', 'ssg', 'chaingun', 'rocket', 'plasma', 'bfg']);
    assert.deepEqual(Object.keys(w.weapons), WEAPON_IDS);
  });

  test('hit tics, held cycle and released tail match the hand-checked frames', () => {
    const t = id => [w.weapons[id].hits, w.weapons[id].heldCycle, w.weapons[id].releasedCycle];
    assert.deepEqual(t('fist'), [[4], 17, 22]);
    assert.deepEqual(t('berserk'), [[4], 17, 22]);
    assert.deepEqual(t('pistol'), [[4], 14, 19]);
    assert.deepEqual(t('shotgun'), [[3], 37, 44]);
    assert.deepEqual(t('ssg'), [[3], 57, 62]);
    assert.deepEqual(t('chaingun'), [[0, 4], 8, 8]);
  });

  test('chainsaw and plasma from the same frame walk', () => {
    const t = id => [w.weapons[id].hits, w.weapons[id].heldCycle, w.weapons[id].releasedCycle];
    assert.deepEqual(t('chainsaw'), [[0, 4], 8, 8]);
    assert.deepEqual(t('plasma'), [[0], 3, 23]);
  });

  test('ammo per attack, ammo type, pellets and the switch (16 lower + 16 raise)', () => {
    const a = id => [w.weapons[id].ammo, w.weapons[id].ammoPerAttack, w.weapons[id].pellets];
    assert.deepEqual(a('fist'), [null, 0, 1]);
    assert.deepEqual(a('pistol'), ['clip', 1, 1]);
    assert.deepEqual(a('shotgun'), ['shell', 1, 7]);
    assert.deepEqual(a('ssg'), ['shell', 2, 20]);
    assert.deepEqual(a('chaingun'), ['clip', 1, 1]);
    assert.deepEqual(a('plasma'), ['cell', 1, 1]);
    assert.deepEqual(w.switch, { lower: 16, raise: 16, total: 32 });
    assert.equal(w.weapons.plasma.projectile.speed, 25);
  });
});

describe('monster facts from the mobj table and frames', () => {
  const m = monsterFacts(eng);

  test('health, pain chance and speed', () => {
    const f = id => [m.monsters[id].health, m.monsters[id].painchance, m.monsters[id].speed];
    assert.deepEqual(f('imp'), [60, 200, 8]);
    assert.deepEqual(f('demon'), [150, 180, 10]);
    assert.deepEqual(f('hell knight'), [500, 50, 8]);
    assert.deepEqual(f('arch-vile'), [700, 10, 15]);
    assert.deepEqual(f('pain elemental'), [400, 128, 8]);
  });

  test('attack timing: the imp attacks 16 tics in, the arch-vile blast lands 66 tics in and its attack lasts 94', () => {
    assert.equal(m.monsters.imp.missile.firstAction.at, 16);
    assert.equal(m.monsters.imp.missile.firstAction.action, 'A_TroopAttack');
    const vile = m.monsters['arch-vile'].missile;
    assert.equal(vile.actions.find(a => a.action === 'A_VileAttack').at, 66);
    assert.equal(vile.total, 94); // 66 to A_VileAttack, its own 8, then 20 (an earlier session said 86, missing the 8)
    assert.equal(m.monsters.imp.painTics, 4);
    assert.equal(m.monsters['arch-vile'].painTics, 10);
  });

  // monsters whose walk frames chase through A_BabyMetal / A_Metal / A_Hoof / A_VileChase (not A_Chase), and whose seestate is a
  // sighting frame (arachnotron): pain and chase step end at the first chase frame
  test('pain and chase step for monsters that do not walk with A_Chase', () => {
    assert.deepEqual([m.monsters.arachnotron.painTics, m.monsters.arachnotron.chaseTics], [6, 3]);
    assert.equal(m.monsters.cyberdemon.chaseTics, 3);
    assert.equal(m.monsters['arch-vile'].chaseTics, 2);
  });
});

describe('damage per attack, exact', () => {
  test('averages match the datadump for both RNG models', () => {
    const avg = (id, model) => damageDistribution(id, model).mean;
    near(avg('fist', 'vanilla'), 10.796875, 1e-9, 'fist vanilla');
    near(avg('berserk', 'vanilla'), 107.96875, 1e-9, 'berserk vanilla');
    near(avg('berserk', 'boom'), 109.0625, 1e-9, 'berserk boom');
    near(avg('pistol', 'vanilla'), 10.3515625, 1e-9, 'bullet vanilla');
    near(avg('pistol', 'boom'), 9.98046875, 1e-9, 'bullet boom');
    near(avg('shotgun', 'vanilla'), 72.4609375, 1e-9, 'shotgun vanilla');
    near(avg('shotgun', 'boom'), 69.86328125, 1e-9, 'shotgun boom');
    near(avg('ssg', 'vanilla'), 207.03125, 1e-9, 'ssg vanilla');
    near(avg('ssg', 'boom'), 199.609375, 1e-9, 'ssg boom');
    near(avg('plasma', 'vanilla'), 22.3828125, 1e-9, 'plasma vanilla');
    near(avg('plasma', 'boom'), 22.5, 1e-9, 'plasma boom');
  });

  // boom: 20 pellets can total 100-300, but the ends need every pellet rolling 5 (or 15), about 3 in 10 billion; the datadump's
  // tables leave rolls that rare out, so its "110-295" is a display cut-off
  test('ranges: vanilla SSG 170-245 (the pellet walk), boom SSG 100-300', () => {
    const r = (id, model) => { const d = damageDistribution(id, model); return [d.min, d.max]; };
    assert.deepEqual(r('ssg', 'vanilla'), [170, 245]);
    assert.deepEqual(r('ssg', 'boom'), [100, 300]);
    assert.deepEqual(r('shotgun', 'vanilla'), [45, 100]);
  });
});

describe('attacks to kill, exact', () => {
  test('average attacks match the datadump', () => {
    const k = (id, hp, model = 'vanilla') => attacksToKill(id, hp, model).mean;
    near(k('berserk', 150), 1.9957, 1e-4, 'berserk demon');
    near(k('berserk', 700), 7.0315, 1e-4, 'berserk vile');
    near(k('fist', 60), 6.106, 1e-3, 'fist imp');
    near(k('pistol', 60), 6.1307, 1e-4, 'pistol imp');
    near(k('shotgun', 150), 2.5858, 1e-4, 'shotgun demon');
    near(k('ssg', 400), 2.2069, 1e-4, 'ssg caco vanilla');
    near(k('ssg', 400, 'boom'), 2.4736, 1e-4, 'ssg caco boom');
    near(k('plasma', 500), 22.856, 1e-3, 'plasma hell knight');
  });

  test('the distribution: berserk one-punches an imp 79.297% (vanilla)', () => {
    const d = attacksToKill('berserk', 60, 'vanilla');
    near(d.p[0], 0.79297, 1e-5, 'P(1)');
    near(d.p.reduce((a, b) => a + b, 0), 1, 1e-9, 'sums to 1');
  });
});

describe('the generated game data', () => {
  test('buildGameData gives weapons, monsters, damage and kills for every weapon x counted monster x model', () => {
    const g = buildGameData(eng);
    assert.deepEqual(Object.keys(g), ['weapons', 'monsters', 'damage', 'kills']);
    assert.deepEqual(Object.keys(g.damage), ['vanilla', 'boom']);
    assert.ok(g.kills.vanilla.berserk.imp.mean > 1);
    assert.ok(g.kills.boom.ssg.cacodemon.p.length >= 2);
    assert.ok(!('lost soul' in g.kills.vanilla.berserk) || g.monsters.monsters['lost soul'].countKill === false);
  });
});

describe('sim/build-game-data.mjs', () => {
  test('writes weapons, monsters, damage and kills JSON for doom2 into the output folder', async () => {
    const { mkdtempSync, readFileSync, readdirSync, rmSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { spawnSync } = await import('node:child_process');
    const { fileURLToPath } = await import('node:url');
    const out = mkdtempSync(join(tmpdir(), 'dra-game-'));
    try {
      const cli = fileURLToPath(new URL('../build-game-data.mjs', import.meta.url));
      const r = spawnSync(process.execPath, [cli, 'doom2', '--out', out], { encoding: 'utf8', timeout: 300000 });
      assert.equal(r.status, 0, r.stderr);
      assert.deepEqual(readdirSync(join(out, 'doom2')).sort(), ['damage.json', 'kills.json', 'monsters.json', 'weapons.json']);
      const kills = JSON.parse(readFileSync(join(out, 'doom2', 'kills.json'), 'utf8'));
      assert.ok(Math.abs(kills.vanilla.berserk.demon.mean - 1.9957) < 1e-4);
      assert.ok(kills.about.includes('every attack hits'));
    } finally { rmSync(out, { recursive: true, force: true }); }
  });
});

// Monster by monster (user, 2026-11-30): attack details and drops from the source in monsters.json; the user's speedrunning
// knowledge in the hand-written data/game/doom2/behaviour.json (never written by the generator).
describe('monster attacks, drops and behaviour', () => {
  const m = monsterFacts(eng);

  test('zombieman: one hitscan bullet, 3-15 damage, spread about 22 degrees, fires 10 tics in; drops a clip', () => {
    const a = m.monsters.zombieman.missile.attack;
    assert.deepEqual([a.kind, a.shots, a.damage.min, a.damage.max, a.damage.formula], ['hitscan', 1, 3, 15, '(P_Random % 5 + 1) * 3']);
    assert.ok(Math.abs(a.spreadDegrees - 22.41) < 0.01, String(a.spreadDegrees));
    assert.equal(m.monsters.zombieman.missile.firstAction.at, 10);
    assert.equal(m.monsters.zombieman.drops, 'MT_CLIP');
  });

  test('behaviour.json holds the user\'s notes per monster, starting with the zombieman', async () => {
    const { readFileSync } = await import('node:fs');
    const b = JSON.parse(readFileSync(new URL('../../data/game/doom2/behaviour.json', import.meta.url), 'utf8'));
    assert.equal(b.monsters.zombieman.priority, 'low');
    assert.ok(b.monsters.zombieman.notes.some(n => /chaingun/.test(n)));
  });
});

// each ATTACKS entry's damage formula and spread shift appear in its action's body in p_enemy.c
test('every attack spec matches its action in p_enemy.c', async () => {
  const { ATTACKS } = await import('../lib/gamedata.mjs');
  const body = name => { const i = eng.enemy.indexOf(`void ${name}(`); return eng.enemy.slice(i, eng.enemy.indexOf('\n}', i)); };
  const norm = s => s.replace(/\s+/g, '').replace(/pr_\w+/g, '');
  for (const [name, a] of Object.entries(ATTACKS)) {
    if (!a.damage) continue; // spawn attacks (pain elemental) do no damage themselves
    const b = norm(body(name));
    const f = norm(a.damage.formula).replace('P_Random', 'P_Random()');
    assert.ok(b.includes(f.replace('*3', ')*3').replace('(P_Random()', '(P_Random(')) || b.includes(f), `${name}: ${a.damage.formula} not in ${b.slice(0, 300)}`);
    if (a.spreadShift) assert.ok(b.includes(`<<${a.spreadShift}`), `${name}: spread << ${a.spreadShift}`);
  }
});

test('shotgun guy: 3 hitscan pellets of 3-15, each spread about 22 degrees, fires 10 tics in, attack 30; drops a shotgun; medium priority', async () => {
  const m = monsterFacts(eng).monsters['shotgun guy'];
  const a = m.missile.attack;
  assert.deepEqual([a.kind, a.shots, a.damage.min, a.damage.max, m.missile.firstAction.at, m.missile.total, m.drops],
    ['hitscan', 3, 3, 15, 10, 30, 'MT_SHOTGUN']);
  const { readFileSync } = await import('node:fs');
  const b = JSON.parse(readFileSync(new URL('../../data/game/doom2/behaviour.json', import.meta.url), 'utf8'));
  assert.equal(b.monsters['shotgun guy'].priority, 'medium');
  assert.ok(b.monsters['shotgun guy'].notes.some(n => /weapon/.test(n)));
});

test('chaingunner: hitscan stream after a 10-tic wind-up, 2 bullets every 9 tics while it sees you; drops a chaingun; rank 3', async () => {
  const m = monsterFacts(eng).monsters.chaingunner;
  const a = m.missile.attack;
  assert.deepEqual([a.kind, a.shots, a.damage.min, a.damage.max, m.missile.firstAction.at, m.drops], ['hitscan', 1, 3, 15, 10, 'MT_CHAINGUN']);
  assert.deepEqual(a.stream, { refireAction: 'A_CPosRefire', bulletsPerCycle: 2, cycleTics: 9, stopsWhen: 'out of sight or target dead', keepFiringChance: 40 / 256 });
  const { readFileSync } = await import('node:fs');
  const b = JSON.parse(readFileSync(new URL('../../data/game/doom2/behaviour.json', import.meta.url), 'utf8'));
  const c = b.monsters.chaingunner;
  assert.deepEqual([c.priority, c.rank], ['high', 3]);
  assert.ok(c.notes.some(n => /infight/.test(n)) && c.notes.some(n => /cover/.test(n)));
});

test('imp: claw 3-24 if within melee range at tic 16, else a fireball (speed 10, 3-24); low priority', async () => {
  const m = monsterFacts(eng).monsters.imp;
  const a = m.missile.attack;
  assert.deepEqual([a.kind, a.damage.min, a.damage.max, m.missile.firstAction.at], ['melee-or-missile', 3, 24, 16]);
  assert.deepEqual(a.outOfRange, 'missile');
  assert.deepEqual(a.projectile, { mobj: 'MT_TROOPSHOT', speed: 10, radius: 6, damage: { formula: '(P_Random % 8 + 1) * 3', min: 3, max: 24 } });
  assert.equal(m.meleeRange, 60); // meleerange 64 + player radius 16 - 20 (P_CheckMeleeRange)
  const { readFileSync } = await import('node:fs');
  const b = JSON.parse(readFileSync(new URL('../../data/game/doom2/behaviour.json', import.meta.url), 'utf8'));
  assert.equal(b.monsters.imp.priority, 'low');
});

test('demon and spectre: bite 4-40 at tic 16 that whiffs out of range; notes on body blocking, speed and size', async () => {
  for (const name of ['demon', 'spectre']) {
    const m = monsterFacts(eng).monsters[name];
    const a = m.melee.attack;
    assert.deepEqual([a.kind, a.damage.min, a.damage.max, a.outOfRange, m.melee.firstAction.at, m.radius, m.chaseTics],
      ['melee', 4, 40, 'miss', 16, 30, 2]);
  }
  const { readFileSync } = await import('node:fs');
  const b = JSON.parse(readFileSync(new URL('../../data/game/doom2/behaviour.json', import.meta.url), 'utf8'));
  assert.ok(b.monsters.demon.notes.some(n => /body block/.test(n)));
  assert.equal(b.monsters.spectre.sameAs, 'demon');
});

test('cacodemon: bite 10-60 within range at tic 10, else a fireball (speed 10, 5-40); flies; behaviour notes it flies', async () => {
  const m = monsterFacts(eng).monsters.cacodemon;
  const a = m.missile.attack;
  assert.deepEqual([a.kind, a.damage.min, a.damage.max, a.outOfRange, m.missile.firstAction.at, m.painTics],
    ['melee-or-missile', 10, 60, 'missile', 10, 12]);
  assert.deepEqual([a.projectile.mobj, a.projectile.speed, a.projectile.damage.min, a.projectile.damage.max], ['MT_HEADSHOT', 10, 5, 40]);
  assert.equal(m.flies, true);
  const { readFileSync } = await import('node:fs');
  const b = JSON.parse(readFileSync(new URL('../../data/game/doom2/behaviour.json', import.meta.url), 'utf8'));
  assert.ok(b.monsters.cacodemon.notes.some(n => /fl(y|ies)/.test(n)));
});

test('pain elemental: spits a charging lost soul at tic 15, three on death, 20-soul cap only with comp_pain; rank 2', async () => {
  const m = monsterFacts(eng).monsters['pain elemental'];
  const a = m.missile.attack;
  assert.deepEqual([a.kind, a.spawns, a.charging, m.missile.firstAction.at, m.missile.total], ['spawn', 'MT_SKULL', true, 15, 15]);
  assert.deepEqual(a.limit, { souls: 20, when: 'comp_pain: complevels 0-7, or 11+ when the option is set (default off)' });
  assert.deepEqual(m.death.spawns, { action: 'A_PainDie', at: 32, count: 3 });
  const { readFileSync } = await import('node:fs');
  const b = JSON.parse(readFileSync(new URL('../../data/game/doom2/behaviour.json', import.meta.url), 'utf8'));
  const pe = b.monsters['pain elemental'];
  assert.deepEqual([pe.priority, pe.rank], ['high', 2]);
  assert.ok(pe.notes.some(n => /bfg/i.test(n)) && pe.notes.some(n => /infight/.test(n)) && pe.notes.some(n => /herd/.test(n)));
});

test('revenant: punch 6-60 at tic 12 (whiffs), homing-capable missile 10-80 at tic 10, no missile within 260 units; notes', async () => {
  const m = monsterFacts(eng).monsters.revenant;
  assert.deepEqual([m.melee.attack.kind, m.melee.attack.damage.min, m.melee.attack.damage.max, m.melee.attack.outOfRange, m.melee.firstAction.at],
    ['melee', 6, 60, 'miss', 12]);
  const a = m.missile.attack;
  assert.deepEqual([a.kind, a.projectile.mobj, a.projectile.speed, a.projectile.damage.min, a.projectile.damage.max], ['missile', 'MT_TRACER', 10, 10, 80]);
  assert.equal(a.homing.turnDegrees, 16.88);
  assert.deepEqual(m.flags2, ['MF2_LONGMELEE', 'MF2_RANGEHALF']);
  const { readFileSync } = await import('node:fs');
  const b = JSON.parse(readFileSync(new URL('../../data/game/doom2/behaviour.json', import.meta.url), 'utf8'));
  const r = b.monsters.revenant;
  assert.ok(['ball', 'cover', 'punch', 'parity'].every(w => r.notes.some(n => n.includes(w))));
  assert.ok(b.monsters['pain elemental'].notes.some(n => /lost soul info/.test(n)));
});

test('hell knight and baron: claw 10-80 at tic 16, else a fireball (speed 15, 8-64); one family with the imp', async () => {
  for (const name of ['hell knight', 'baron of hell']) {
    const a = monsterFacts(eng).monsters[name].missile.attack;
    assert.deepEqual([a.kind, a.damage.min, a.damage.max, a.outOfRange, a.projectile.mobj, a.projectile.speed, a.projectile.damage.max],
      ['melee-or-missile', 10, 80, 'missile', 'MT_BRUISERSHOT', 15, 64]);
  }
  const { readFileSync } = await import('node:fs');
  const b = JSON.parse(readFileSync(new URL('../../data/game/doom2/behaviour.json', import.meta.url), 'utf8'));
  assert.deepEqual(['imp', 'hell knight', 'baron of hell'].map(n => b.monsters[n].family), Array(3).fill('imp'));
  assert.ok(b.monsters['hell knight'].notes.some(n => /meat shield/.test(n)));
});

test('mancubus: three volleys of two fireballs (speed 20, 8-64) at tics 20, 40, 60 with fixed spreads; notes', async () => {
  const m = monsterFacts(eng).monsters.mancubus;
  const a = m.missile.attack;
  assert.deepEqual([a.kind, a.projectile.mobj, a.projectile.speed, a.projectile.damage.min, a.projectile.damage.max, m.missile.total],
    ['volleys', 'MT_FATSHOT', 20, 8, 64, 80]);
  assert.deepEqual(a.volleys, [{ at: 20, degrees: [0, 11.25] }, { at: 40, degrees: [0, -22.5] }, { at: 60, degrees: [-5.625, 5.625] }]);
  assert.deepEqual(m.missile.actions.filter(x => x.action.startsWith('A_FatAttack')).map(x => x.at), [20, 40, 60]);
  const { readFileSync } = await import('node:fs');
  const b = JSON.parse(readFileSync(new URL('../../data/game/doom2/behaviour.json', import.meta.url), 'utf8'));
  assert.ok(['turret', 'meat shield', 'dense'].every(w => b.monsters.mancubus.notes.some(n => n.includes(w))));
});

test('arachnotron: plasma stream (speed 25, 5-40) from tic 20, one every 9 tics, 10/256 refires ignore sight; like the chaingunner but dodgeable', async () => {
  const m = monsterFacts(eng).monsters.arachnotron;
  const a = m.missile.attack;
  assert.deepEqual([a.kind, a.projectile.mobj, a.projectile.speed, a.projectile.damage.min, a.projectile.damage.max, m.missile.firstAction.at],
    ['missile', 'MT_ARACHPLAZ', 25, 5, 40, 20]);
  assert.deepEqual(a.stream, { refireAction: 'A_SpidRefire', shotsPerCycle: 1, cycleTics: 9, stopsWhen: 'out of sight or target dead', keepFiringChance: 10 / 256 });
  const { readFileSync } = await import('node:fs');
  const b = JSON.parse(readFileSync(new URL('../../data/game/doom2/behaviour.json', import.meta.url), 'utf8'));
  assert.ok(b.monsters.arachnotron.notes.some(n => /chaingunner/.test(n) && /dodge/.test(n)));
  assert.ok(b.monsters.chaingunner.notes.some(n => /15\.6%/.test(n)));
});

test('arch-vile: fire at tic 10, blast at 66 needing sight (20 direct + 70 radius), launch 1000/mass; rank 1 with the user\'s notes', async () => {
  const m = monsterFacts(eng).monsters['arch-vile'];
  const a = m.missile.attack;
  assert.equal(a.kind, 'vile');
  assert.deepEqual(a.blast, { action: 'A_VileAttack', at: 66, needsSight: true, direct: 20, radius: 70, firePlacedUnits: 24,
    launchMomz: '1000 / target mass (player: 10 units per tic up)' });
  assert.deepEqual(a.knockback, 'damage * 100 / 8 / mass units per tic away from the inflictor (player mass 100: damage / 8)');
  assert.deepEqual(m.flags2, ['MF2_SHORTMRANGE', 'MF2_DMGIGNORED', 'MF2_NOTHRESHOLD']);
  const { readFileSync } = await import('node:fs');
  const b = JSON.parse(readFileSync(new URL('../../data/game/doom2/behaviour.json', import.meta.url), 'utf8'));
  const v = b.monsters['arch-vile'];
  assert.deepEqual([v.priority, v.rank], ['high', 1]);
  assert.ok(['resurrect', 'cyber', 'cover', 'area denial', 'vile jump'].every(w => v.notes.some(n => n.includes(w))));
});

test('cyberdemon and spider mastermind: rockets at 6/24/42, spider stream, both splash-immune; retarget threshold; notes', async () => {
  const ms = monsterFacts(eng).monsters;
  const c = ms.cyberdemon.missile.attack;
  assert.deepEqual([c.kind, c.projectile.mobj, c.projectile.speed, c.projectile.damage.min, c.projectile.damage.max, c.splash],
    ['volleys', 'MT_ROCKET', 20, 20, 160, { damage: 128, radius: 128 }]);
  assert.deepEqual(c.volleys.map(v => v.at), [6, 24, 42]);
  assert.deepEqual(ms['spider mastermind'].missile.attack.stream,
    { refireAction: 'A_SpidRefire', blastsPerCycle: 2, cycleTics: 9, stopsWhen: 'out of sight or target dead', keepFiringChance: 10 / 256 });
  for (const n of ['cyberdemon', 'spider mastermind']) assert.ok(ms[n].flags2.includes('MF2_NORADIUSDMG'));
  const { readFileSync } = await import('node:fs');
  const b = JSON.parse(readFileSync(new URL('../../data/game/doom2/behaviour.json', import.meta.url), 'utf8'));
  assert.ok(['infight', 'bfg', 'one shot', 'threshold'].every(w => b.monsters.cyberdemon.notes.some(n => n.toLowerCase().includes(w))));
  assert.ok(['cover', 'infight', 'bfg'].every(w => b.monsters['spider mastermind'].notes.some(n => n.toLowerCase().includes(w))));
  assert.ok(b.rules.retarget.includes('threshold'));
  assert.deepEqual([b.monsters.cyberdemon.priority, b.monsters['spider mastermind'].priority], ['situational', 'situational']);
  assert.ok(b.monsters.cyberdemon.notes.some(n => n.includes('2nd rocket') && n.includes('tic 54')));
});

test('wolfenstein ss: the chaingunner bullet in a slow stream, 2 bullets every 25 tics; zombieman group', async () => {
  const m = monsterFacts(eng).monsters['wolfenstein ss'];
  assert.deepEqual([m.missile.attack.kind, m.missile.firstAction.at, m.drops], ['hitscan', 20, 'MT_CLIP']);
  assert.deepEqual(m.missile.attack.stream, { refireAction: 'A_CPosRefire', bulletsPerCycle: 2, cycleTics: 25, stopsWhen: 'out of sight or target dead', keepFiringChance: 40 / 256 });
  assert.equal(monsterFacts(eng).monsters.chaingunner.missile.attack.stream.cycleTics, 9);
  const { readFileSync } = await import('node:fs');
  const b = JSON.parse(readFileSync(new URL('../../data/game/doom2/behaviour.json', import.meta.url), 'utf8'));
  assert.deepEqual([b.monsters['wolfenstein ss'].family, b.monsters['wolfenstein ss'].priority, b.monsters.zombieman.family], ['zombieman', 'low', 'zombieman']);
});

// Rockets (user, 2026-12-04): contact (P_Random % 8 + 1) * 20 plus splash on the target. The rocket explodes where it was the
// tic before the move that would touch the target (P_TryMove), so the gap (larger of x, y minus the target's radius) is
// 11 + k for k = 0..19 head-on: splash 117 - k. On a tic the target walks toward it (1 in its step tics) the gap shrinks by
// its speed; splash is capped at 128. Spider and cyberdemon take none (MF2_BOSS). Checked against Billa's datadump.
describe('rockets', () => {
  test('launcher timing: rocket leaves 8 tics in, 20 per rocket held or released; MT_ROCKET speed 20, radius 11', () => {
    const w = weaponTiming(eng).weapons.rocket;
    assert.deepEqual([w.hits, w.heldCycle, w.releasedCycle, w.ammo, w.ammoPerAttack, w.noAutofire], [[8], 20, 20, 'misl', 1, true]);
    assert.deepEqual([w.projectile.mobj, w.projectile.speed, w.projectile.radius, w.projectile.damage], ['MT_ROCKET', 20, 11, 20]);
  });

  test('splash on the target, head-on: ranges as in the datadump', async () => {
    const { rocketSplash } = await import('../lib/gamedata.mjs');
    const m = monsterFacts(eng).monsters;
    const range = name => { const v = rocketSplash(m[name], 'head-on').map(([s]) => s); return [Math.min(...v), Math.max(...v)]; };
    assert.deepEqual(range('hell knight'), [98, 125]);
    assert.deepEqual(range('demon'), [98, 127]);
    assert.deepEqual(range('arachnotron'), [98, 128]);
    assert.deepEqual(range('mancubus'), [98, 125]);
    assert.deepEqual(range('arch-vile'), [98, 128]);
    assert.deepEqual(rocketSplash(m.cyberdemon, 'head-on'), [[0, 1]]);
    const vile = rocketSplash(m['arch-vile'], 'head-on');
    const p = s => vile.find(([v]) => v === s)?.[1] ?? 0;
    // step tics give 113-128 with 128 for gaps 0-4 (capped); 118-127 only come from step tics
    assert.ok(Math.abs(p(128) / p(120) - 5) < 1e-9, 'vile: 128 five times as likely as any single value from a step tic');
  });

  test('rockets to kill (vanilla, head-on) match the datadump averages', async () => {
    const { rocketsToKill } = await import('../lib/gamedata.mjs');
    const m = monsterFacts(eng).monsters;
    const billa = { demon: 1.166, revenant: 2.0584, cacodemon: 2.5036, 'hell knight': 3.0429, mancubus: 3.5259, 'arch-vile': 3.9591,
      'baron of hell': 5.5303, 'spider mastermind': 34.025, cyberdemon: 45.194 };
    for (const [name, mean] of Object.entries(billa))
      assert.ok(Math.abs(rocketsToKill(m[name], 'vanilla', 'head-on').mean - mean) < 1e-3, `${name}: ${rocketsToKill(m[name], 'vanilla', 'head-on').mean}`);
    const caco = rocketsToKill(m.cacodemon, 'vanilla', 'head-on');
    assert.equal(caco.first, 2);
    assert.ok(Math.abs(caco.p[0] - 0.49895) < 1e-5, String(caco.p[0]));   // datadump: rockets kill a caco in 2, 49.895%
  });

  test('the default splash model averages over approach angles 0-45 degrees and gives a bit more than head-on', async () => {
    const { rocketSplash } = await import('../lib/gamedata.mjs');
    const m = monsterFacts(eng).monsters;
    const mean = d => d.reduce((a, [s, p]) => a + s * p, 0);
    assert.ok(mean(rocketSplash(m['hell knight'])) > mean(rocketSplash(m['hell knight'], 'head-on')));
    assert.ok(Math.abs(rocketSplash(m.imp).reduce((a, [, p]) => a + p, 0) - 1) < 1e-12);
  });

  test('game data: rocket kills per monster and splash per monster in damage.json', () => {
    const g = buildGameData(eng);
    assert.ok(g.kills.vanilla.rocket.cacodemon.mean > 2 && g.kills.vanilla.rocket.cacodemon.mean < 2.6);
    assert.deepEqual(g.damage.vanilla.rocket.contact.min, 20);
    assert.ok(g.damage.vanilla.rocket.splashOnTarget['hell knight'].headOn.max === 125);
  });
});

test('rockets to kill (boom, head-on) match the datadump averages and key chances', async () => {
  const { rocketsToKill } = await import('../lib/gamedata.mjs');
  const m = monsterFacts(eng).monsters;
  const billa = { demon: 1.16875, revenant: 2.059, cacodemon: 2.4976, 'hell knight': 3.0372, mancubus: 3.5188, 'arch-vile': 3.9513,
    'baron of hell': 5.519, 'spider mastermind': 33.852, cyberdemon: 44.963 };
  for (const [name, mean] of Object.entries(billa))
    assert.ok(Math.abs(rocketsToKill(m[name], 'boom', 'head-on').mean - mean) < 1e-3, `${name}: ${rocketsToKill(m[name], 'boom', 'head-on').mean}`);
  const caco = rocketsToKill(m.cacodemon, 'boom', 'head-on'), hk = rocketsToKill(m['hell knight'], 'boom', 'head-on');
  assert.ok(Math.abs(caco.p[0] - 0.50499) < 1e-5);                                         // caco in 2
  assert.ok(Math.abs(hk.p.slice(0, 3 - hk.first + 1).reduce((a, b) => a + b, 0) - 0.89001) < 1e-5);   // hell knight in at most 3
});

// Neighbour splash (rocket layer 2, user 2026-12-04): every other shootable thing within reach of the blast takes
// 128 - gap, gap = floor(max(|dx|, |dy|) - radius) and never below 0 (PIT_RadiusAttack); a square, not a circle.
describe('rocket splash on neighbours', () => {
  test('splash by distance from the blast, along an axis and on the diagonal', async () => {
    const { neighbourSplash } = await import('../lib/gamedata.mjs');
    const imp = monsterFacts(eng).monsters.imp;                          // radius 20
    assert.equal(neighbourSplash(imp, 0), 128);
    assert.equal(neighbourSplash(imp, 20), 128);
    assert.equal(neighbourSplash(imp, 100), 48);
    assert.equal(neighbourSplash(imp, 147), 1);
    assert.equal(neighbourSplash(imp, 148), 0);
    assert.equal(neighbourSplash(imp, 100, 45), 78);                    // max(|dx|,|dy|) = 70.7 -> gap 50
    assert.equal(neighbourSplash(monsterFacts(eng).monsters.cyberdemon, 10), 0);
  });

  test('game data: per monster reach, table, averages within a packing radius, splash-only kill range; the player too', () => {
    const n = buildGameData(eng).damage.vanilla.rocket.neighbours;
    const imp = n.imp;
    assert.deepEqual([imp.radius, imp.reachAxis, imp.reachDiagonal], [20, 147, 209]);   // diagonal: 209 * 0.7071 = 147.8, gap 127
    assert.ok(imp.averageWithin['64'] > imp.averageWithin['128'] && imp.averageWithin['128'] > imp.averageWithin['192']);
    assert.ok(imp.averageWithin['64'] > 100 && imp.averageWithin['64'] <= 128);
    assert.equal(n.zombieman.killedBySplashWithinAxis, 128 - 20 + 20);   // 20 health: splash >= 20 while gap <= 108
    assert.equal(n.demon.killedBySplashWithinAxis, null);                // 150 health: never from splash alone
    assert.equal(n.player.radius, 16);
    assert.ok(Array.isArray(imp.byDistance) && imp.byDistance[0][0] === 0);
  });
});

// BFG (user, 2026-12-04). The ball: (P_Random % 8 + 1) * 100 on contact. 12-15 tics later (A_BFGSpray on the ball's third
// death frame) 40 tracers fan out over 90 degrees (2.25 apart) along the ball's direction from where the player stands
// then, each hitting the first thing on its line within 1024 for 15 x ((P_Random & 7) + 1). In vanilla each tracer that
// hits uses 17 table entries in a row (1 for the flash spawn, 15 damage, 1 pain or death roll), so one spray is a walk
// through the table (reproduces the datadump's 40-tracer range); the datadump's tracers-to-kill column draws each tracer
// independently. The share of the 40 tracers a monster takes depends on how wide it looks from the player.
describe('BFG', () => {
  test('timing: ball leaves 30 tics in; 40 per shot held, 60 released; 40 cells; MT_BFG speed 25, radius 13', () => {
    const w = weaponTiming(eng).weapons.bfg;
    assert.deepEqual([w.hits, w.heldCycle, w.releasedCycle, w.ammo, w.ammoPerAttack, w.noAutofire], [[30], 40, 60, 'cell', 40, true]);
    assert.deepEqual([w.projectile.mobj, w.projectile.speed, w.projectile.radius, w.projectile.damage], ['MT_BFG', 25, 13, 100]);
    // the ball's first death frame (8 tics) is shortened by P_Random & 3 when it explodes and counts down once on that
    // same tic (P_MobjThinker after the move): tracers 12-15 tics after the touch (seen in a Holyhell trace: 12 and 14)
    assert.deepEqual(w.spray, { delayTics: { min: 12, max: 15 }, tracers: 40, fanDegrees: 90, range: 1024 });
  });

  test('tracer damage: vanilla 49-87 (avg 67.1484375), boom 15-120 (avg 67.5); 40 vanilla tracers in one spray 2628-2759', async () => {
    const { bfgTracer, bfgTracers } = await import('../lib/gamedata.mjs');
    const s = d => [Math.min(...d.map(([v]) => v)), Math.max(...d.map(([v]) => v)), d.reduce((a, [v, p]) => a + v * p, 0)];
    assert.deepEqual(s(bfgTracer('vanilla')), [49, 87, 67.1484375]);
    const b = s(bfgTracer('boom'));
    assert.deepEqual([b[0], b[1]], [15, 120]);
    assert.ok(Math.abs(b[2] - 67.5) < 1e-9);
    const forty = s(bfgTracers(40, 'vanilla'));
    assert.deepEqual([forty[0], forty[1]], [2628, 2759]);
    assert.ok(Math.abs(forty[2] - 2685.9375) < 1e-9);
  });

  test('kills match the datadump: balls only, tracers (independent), full shot (ball + 40 tracers, the walk)', async () => {
    const { bfgTracersToKill, bfgFullShots } = await import('../lib/gamedata.mjs');
    const m = monsterFacts(eng).monsters;
    const near = (a, b, tol = 1e-3) => assert.ok(Math.abs(a - b) < tol, `${a} vs ${b}`);
    near(attacksToKill('bfg', 4000, 'vanilla').mean, 9.4528);
    near(attacksToKill('bfg', 1000, 'vanilla').mean, 2.7705);
    near(bfgTracersToKill(m.cacodemon, 'vanilla').mean, 6.4298);
    near(bfgTracersToKill(m['baron of hell'], 'vanilla').mean, 15.387);
    near(bfgTracersToKill(m.cyberdemon, 'vanilla').mean, 60.069);
    near(bfgFullShots(m['spider mastermind'], 'vanilla').mean, 1.3495);
    near(bfgFullShots(m.cyberdemon, 'vanilla').mean, 2, 1e-9);
    near(bfgFullShots(m['baron of hell'], 'vanilla').mean, 1, 1e-9);
  });

  test('tracers on one target by how wide it looks: cyberdemon at 256 about 8, spider at 256 about 29, none past range', async () => {
    const { bfgTracersOn } = await import('../lib/gamedata.mjs');
    const m = monsterFacts(eng).monsters;
    assert.ok(Math.abs(bfgTracersOn(m.cyberdemon, 256, 'axis') - 7.89) < 0.01, String(bfgTracersOn(m.cyberdemon, 256, 'axis')));
    assert.ok(Math.abs(bfgTracersOn(m['spider mastermind'], 256) - 28.85) < 0.05, String(bfgTracersOn(m['spider mastermind'], 256)));
    assert.equal(bfgTracersOn(m.imp, 1100), 0);
    assert.equal(bfgTracersOn(m['spider mastermind'], 40), 40);
  });

  test('kill chance by tracer count: a cacodemon with the ball and 5 tracers, the walk; more tracers never lower it', async () => {
    const { bfgKillChance } = await import('../lib/gamedata.mjs');
    const m = monsterFacts(eng).monsters;
    let last = -1;
    for (let n = 0; n <= 40; n += 5) { const p = bfgKillChance(m.cacodemon, 'vanilla', n, true); assert.ok(p >= last - 1e-12); last = p; }
    assert.equal(bfgKillChance(m.cyberdemon, 'vanilla', 40, true), 0);
    assert.equal(bfgKillChance(m.zombieman, 'vanilla', 1, false), 1);   // one tracer is at least 49
    assert.equal(bfgKillChance(m.imp, 'vanilla', 1, false), 213 / 256); // 60 health: 83.2%, the datadump's 1.168 tracers per imp
  });

  test('game data: bfg damage (ball, tracer, 40 tracers), full-shot kills, and a by-distance table per monster', () => {
    const g = buildGameData(eng);
    const d = g.damage.vanilla.bfg;
    assert.deepEqual([d.ball.min, d.ball.max, d.tracer.min, d.tracer.max, d.fortyTracers.min, d.fortyTracers.max], [100, 800, 49, 87, 2628, 2759]);
    assert.ok(Math.abs(g.kills.vanilla.bfg['spider mastermind'].mean - 1.3495) < 1e-3);
    const row = g.kills.vanilla.bfg.cyberdemon.byDistance.find(r => r.distance === 256);
    assert.ok(row.tracers > 9 && row.tracers < 11, String(row.tracers));     // averaged over view angles: about 10
    assert.ok(row.killWithBall === 0 && row.meanDamageWithBall > 1000);
  });
});

// DEHACKED (user, 2026-12-04): a WAD's patch applied to the engine model; the game data follows. Frames, things and
// weapons are numbered in the engine's order; a Pointer gives a frame the original action of another frame.
describe('patched game data (DEHACKED)', () => {
  const states = () => [...parseStates(eng.info).keys()];
  const fr = name => states().indexOf(name);
  const patch = async text => { const { patchEngine } = await import('../lib/gamedata.mjs'); return patchEngine(eng, text); };

  test('an empty patch changes nothing', async () => {
    const p = await patch('');
    assert.deepEqual(weaponTiming(p), weaponTiming(eng));
    assert.deepEqual(monsterFacts(p), monsterFacts(eng));
  });

  test('frame durations change a weapon\'s cycle; a Pointer swaps the action (shotgun firing the SSG blast)', async () => {
    const s2 = parseStates(eng.info).get('S_SGUN2');
    const p = await patch(`Frame ${fr('S_SGUN2')}\nDuration = ${s2.tics - 5}\n\nPointer 1 (Frame ${fr('S_SGUN2')})\nCodep Frame = ${fr('S_DSGUN2')}\n`);
    const sg = weaponTiming(p).weapons.shotgun;
    assert.equal(sg.heldCycle, 37 - 5);
    assert.deepEqual([sg.action, sg.pellets, sg.ammoPerAttack], ['A_FireShotgun2', 20, 2]);
  });

  test('BEX [CODEPTR] sets an action by name', async () => {
    const p = await patch(`[CODEPTR]\nFRAME ${fr('S_SGUN2')} = FireShotgun2\n`);
    assert.equal(weaponTiming(p).weapons.shotgun.action, 'A_FireShotgun2');
  });

  test('a faster, bigger, harder rocket (STRG\'s 40mm): projectile, contact 50-400, splash on its target', async () => {
    const p = await patch('Thing 34 (Rocket in flight)\nWidth = 786432\nSpeed = 1966080\nMissile damage = 50\n');
    const w = weaponTiming(p).weapons.rocket;
    assert.deepEqual([w.projectile.speed, w.projectile.radius, w.projectile.damage], [30, 12, 50]);
    const g = buildGameData(p);
    assert.deepEqual([g.damage.vanilla.rocket.contact.min, g.damage.vanilla.rocket.contact.max], [50, 400]);
    // imp: gap 12 + 0..29 head-on (splash 116..87), its 8-unit step closes it up to 124
    assert.deepEqual([g.damage.vanilla.rocket.splashOnTarget.imp.headOn.min, g.damage.vanilla.rocket.splashOnTarget.imp.headOn.max], [87, 124]);
  });

  test('a monster change reaches the facts and the kills', async () => {
    const p = await patch('Thing 12 (Imp)\nHit points = 80\n');
    assert.equal(monsterFacts(p).monsters.imp.health, 80);
    assert.equal(buildGameData(p).kills.vanilla.shotgun.imp.health, 80);
  });

  test('Ammo caps and pickups, BFG cells per shot and a weapon\'s ammo type', async () => {
    const p = await patch('Ammo 0 (Bullets)\nMax ammo = 180\nPer ammo = 12\n\nMisc 0\nBFG Cells/Shot = 6\n\nWeapon 6 (BFG 9000)\nAmmo type = 3\n');
    const w = weaponTiming(p);
    assert.deepEqual(w.ammo.clip, { max: 180, perClip: 12 });
    assert.deepEqual(w.ammo.misl, { max: 50, perClip: 1 });
    assert.deepEqual([w.weapons.bfg.ammo, w.weapons.bfg.ammoPerAttack], ['misl', 6]);
    assert.deepEqual(weaponTiming(eng).ammo.clip, { max: 200, perClip: 10 });
  });
});

test('a weapon whose attack returns to its ready frame without A_ReFire: the cycle is the time back to ready', async () => {
  const { patchEngine } = await import('../lib/gamedata.mjs');
  const names = [...parseStates(eng.info).keys()];
  // pistol: S_PISTOL4 (A_ReFire) jumps straight back to the ready frame S_PISTOL instead
  const p = patchEngine(eng, `Frame ${names.indexOf('S_PISTOL3')}\nNext frame = ${names.indexOf('S_PISTOL')}\n`);
  const w = weaponTiming(p).weapons.pistol;
  const s = parseStates(eng.info);
  const back = ['S_PISTOL1', 'S_PISTOL2', 'S_PISTOL3'].reduce((a, n) => a + s.get(n).tics, 0);
  assert.deepEqual([w.heldCycle, w.releasedCycle, w.hits], [back, back, [4]]);
});

describe('patched game data: names and broken frames (BR3 coverage)', () => {
  const names = () => [...parseStates(eng.info).keys()];
  const patch = async text => { const { patchEngine } = await import('../lib/gamedata.mjs'); return patchEngine(eng, text); };

  test('Bits given as names (SOLID+SHOOTABLE) become MF_ flag names', async () => {
    const p = await patch('Thing 12 (Imp)\nBits = SOLID+SHOOTABLE\n');
    assert.deepEqual(monsterFacts(p).monsters.imp.flags, ['MF_SOLID', 'MF_SHOOTABLE']);
  });

  test('an attack that ends in S_NULL without A_ReFire or the ready frame is an error naming the attack', async () => {
    const p = await patch(`Frame ${names().indexOf('S_PISTOL3')}\nNext frame = 0\n`);
    assert.throws(() => weaponTiming(p), /no A_ReFire after S_PISTOL1/);
  });
});
