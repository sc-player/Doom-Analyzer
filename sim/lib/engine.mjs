import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Weapon simulator engine (sim/, BL16, user 2026-11-30): how long Doom II weapons take to clear a group of monsters. Damage formulas
// from p_pspr.c (A_Punch, P_GunShot, A_FireShotgun, A_FireShotgun2), timings from the weapon frames in info.c: cycle =
// tics per attack while the trigger is held (A_ReFire on the last frame starts the next attack at once, so that frame's
// own tics never play), firstHit = tics from the trigger to the first hit. Pure; rng returns 0..255 like P_Random.
//
// Model: every attack hits (no misses); single-target weapons hit the first live monster, overkill is wasted; a
// multi-kill blast (perShot > 1) spreads its pellets at random over the next perShot live monsters, and survivors take
// later attacks. Moving between monsters and switching weapons are not counted. A penalty stretches the attack time
// (0.2 = each attack takes 1.2x as long) for aiming, lining up and dodging.
//
// RNG (vanilla, complevel 2 - the user's runs): P_Random walks rndtable in order and every thinker shares it, so attacks
// tics apart (punches, chaingun bullets) are independent draws from the table (doomRng), but the pellets of ONE blast read
// entries a fixed stride apart from a random start (walk): per pellet hitting a live bleeding monster the engine calls
// damage 1, spread 2 (SSG + vertical 2), P_SpawnBlood 4 (2 + P_SpawnMobj lastlook + tics), pain chance 1 -> stride 8
// (shotgun) / 10 (SSG). A pellet that kills, or misses into a wall (puff, no pain roll), shifts the stride by a call or
// two; not modelled. Reproduces Billa's Kill Chances Datadump (Doomworld, 2024) vanilla tables exactly.

export const TICRATE = 35;
const roll3 = rng => 5 * ((rng() % 3) + 1);

export const WEAPONS = {
  berserk: { name: 'berserk fist', cycle: 17, firstHit: 4, pellets: 1, ammo: 0, damage: rng => ((rng() % 10) + 1) * 2 * 10 },
  chaingun: { name: 'chaingun', cycle: 4, firstHit: 0, pellets: 1, ammo: 1, damage: roll3 },
  shotgun: { name: 'shotgun', cycle: 37, firstHit: 3, pellets: 7, stride: 8, ammo: 1, damage: roll3 },
  ssg: { name: 'super shotgun', cycle: 57, firstHit: 3, pellets: 20, stride: 10, ammo: 2, damage: roll3 },
};

// One blast's damage in vanilla when every pellet hits a live bleeding monster: pellets read rndtable at start, start +
// stride, ... (pellet weapons only).
export function blastDamage(weapon, start) {
  const w = WEAPONS[weapon];
  let d = 0;
  for (let p = 0; p < w.pellets; p++) d += 5 * ((RNDTABLE[(start + w.stride * p) % 256] % 3) + 1);
  return d;
}

// One fight: count monsters of health, weapon id, perShot monsters lined up per blast (pellet weapons), penalty.
// rng: independent table draws (doomRng); walk: optional uniform 0..255 source that turns on the vanilla pellet walk
// (each blast starts at walk() and steps by the weapon's stride; targets are picked with walk() too).
// -> { attacks, tics (of the hit that kills the last monster, penalty included), ammo }
export function simulate({ health, count, weapon, perShot = 1, penalty = 0, rng, walk }) {
  const w = WEAPONS[weapon];
  const hp = Array(count).fill(health);
  let first = 0, attacks = 0;
  while (first < count) {
    const targets = [];
    for (let i = first; i < count && targets.length < Math.max(1, perShot); i++) if (hp[i] > 0) targets.push(i);
    const start = walk && w.stride ? walk() : null;
    for (let p = 0; p < w.pellets; p++) {
      const pick = walk && w.stride ? walk : rng;
      const t = targets.length > 1 ? targets[pick() % targets.length] : targets[0];
      hp[t] -= start === null ? w.damage(rng) : 5 * ((RNDTABLE[(start + w.stride * p) % 256] % 3) + 1);
    }
    attacks++;
    while (first < count && hp[first] <= 0) first++;
  }
  return { attacks, tics: (w.firstHit + (attacks - 1) * w.cycle) * (1 + penalty), ammo: attacks * w.ammo };
}

// Small seeded generator (mulberry32) giving 0..255, so runs repeat exactly.
export function seededRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) & 255;
  };
}

// The engine's random table (m_random.c rndtable). P_Random walks it in order, shared by everything in the game, so the
// draw a weapon gets is effectively any entry; doomRng draws entries at random (seeded) so the damage rolls carry the
// table's bias: (r % 3) is 0/1/2 on 75/88/93 entries, so a bullet or pellet averages about 10.35, a berserk punch 108.
export const RNDTABLE = [
  0, 8, 109, 220, 222, 241, 149, 107, 75, 248, 254, 140, 16, 66, 74, 21, 211, 47, 80, 242, 154, 27, 205, 128,
  161, 89, 77, 36, 95, 110, 85, 48, 212, 140, 211, 249, 22, 79, 200, 50, 28, 188, 52, 140, 202, 120, 68, 145, 62,
  70, 184, 190, 91, 197, 152, 224, 149, 104, 25, 178, 252, 182, 202, 182, 141, 197, 4, 81, 181, 242, 145, 42, 39,
  227, 156, 198, 225, 193, 219, 93, 122, 175, 249, 0, 175, 143, 70, 239, 46, 246, 163, 53, 163, 109, 168, 135, 2,
  235, 25, 92, 20, 145, 138, 77, 69, 166, 78, 176, 173, 212, 166, 113, 94, 161, 41, 50, 239, 49, 111, 164, 70,
  60, 2, 37, 171, 75, 136, 156, 11, 56, 42, 146, 138, 229, 73, 146, 77, 61, 98, 196, 135, 106, 63, 197, 195, 86,
  96, 203, 113, 101, 170, 247, 181, 113, 80, 250, 108, 7, 255, 237, 129, 226, 79, 107, 112, 166, 103, 241, 24,
  223, 239, 120, 198, 58, 60, 82, 128, 3, 184, 66, 143, 224, 145, 224, 81, 206, 163, 45, 63, 90, 168, 114, 59,
  33, 159, 95, 28, 139, 123, 98, 125, 196, 15, 70, 194, 253, 54, 14, 109, 226, 71, 17, 161, 93, 186, 87, 244,
  138, 20, 52, 123, 251, 26, 36, 17, 46, 52, 231, 232, 76, 31, 221, 84, 37, 216, 165, 212, 106, 197, 242, 98, 43,
  39, 175, 254, 145, 190, 84, 118, 222, 187, 136, 120, 163, 236, 249
];
export function doomRng(seed) {
  const next = seededRng(seed);
  return () => RNDTABLE[next()];
}

const pct = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
const r2 = n => Math.round(n * 100) / 100;

// RNG model of a complevel: m_random.c returns rndtable[] while demo_compatibility (doomstat.h: complevel <
// boom_compatibility_compatibility = 7), else the Boom LCG. Vanilla: 0-6 (2 Doom II, 3 Ultimate Doom, 4 Final Doom);
// boom: 7 and up (9 Boom, 11 MBF, 21 MBF21).
export const complevelRng = complevel => (Number(complevel) < 7 ? 'vanilla' : 'boom');

// Random sources for a model. vanilla: independent rndtable draws between attacks, the pellet walk within a blast.
// boom: every roll an independent uniform byte (the LCG's (seed >> 20) & 255), pellets included.
export function randomSources(model = 'vanilla', seed = 1) {
  if (model === 'boom') return { rng: seededRng(seed) };
  if (model === 'vanilla') return { rng: doomRng(seed), walk: seededRng(seed + 1000) };
  throw new Error(`unknown RNG model: ${model} (vanilla or boom)`);
}

// Many fights: mean, p10 and p90 of the clear time in tics, mean seconds, attacks and ammo, and the share of fights
// where one attack per perShot monsters was enough (a clean one-shot / multi-kill). model picks the random sources
// (vanilla by default); an explicit rng (and walk) overrides it.
export function summarize({ trials = 10000, model = 'vanilla', rng, walk, ...fight }) {
  if (!rng) ({ rng, walk } = randomSources(model, 1));
  const tics = [], attacks = [], ammo = [];
  let clean = 0;
  const ideal = Math.ceil(fight.count / Math.max(1, fight.perShot ?? 1));
  for (let i = 0; i < trials; i++) {
    const r = simulate({ ...fight, rng, walk });
    tics.push(r.tics);
    attacks.push(r.attacks);
    ammo.push(r.ammo);
    if (r.attacks <= ideal) clean++;
  }
  tics.sort((a, b) => a - b);
  const mean = xs => xs.reduce((s, x) => s + x, 0) / xs.length;
  const m = mean(tics);
  return { mean: r2(m), p10: r2(pct(tics, 0.1)), p90: r2(pct(tics, 0.9)), seconds: r2(m / TICRATE),
    attacks: r2(mean(attacks)), ammo: r2(mean(ammo)), oneAttackShare: r2(clean / trials) };
}

// A scenario set: sim/scenarios/<name>.json = { title, description, scenarios: [{ id, title, note, monsters: [{ name,
// health }], counts, weapons: [{ label, weapon (a WEAPONS key), penalty, perShot }] }] }.
export const SCENARIO_DIR = fileURLToPath(new URL('../scenarios/', import.meta.url));
export function scenarioSets() {
  return readdirSync(SCENARIO_DIR).filter(f => f.endsWith('.json')).map(f => f.slice(0, -5)).sort();
}
export function loadSet(name) {
  const p = join(SCENARIO_DIR, `${name}.json`);
  if (!existsSync(p)) throw new Error(`unknown scenario set: ${name} (known: ${scenarioSets().join(', ')})`);
  return JSON.parse(readFileSync(p, 'utf8'));
}

// Run a scenario: one row per (monster, count) with every weapon's summary.
export function runScenario(sc, { trials = 10000, seed = 1, model = 'vanilla' } = {}) {
  const rows = [];
  for (const m of sc.monsters) {
    for (const count of sc.counts) {
      const results = sc.weapons.map(w => ({ label: w.label, weapon: w.weapon, penalty: w.penalty, perShot: w.perShot,
        ...summarize({ health: m.health, count, weapon: w.weapon, perShot: w.perShot, penalty: w.penalty, trials, ...randomSources(model, seed) }) }));
      rows.push({ monster: m.name, health: m.health, count, results });
    }
  }
  return { id: sc.id, title: sc.title, note: sc.note, model, rows };
}
