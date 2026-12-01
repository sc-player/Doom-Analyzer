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

// last: tics from an attack's start to the weapon being ready again when the trigger is released (A_ReFire's frame plays
// out): punch 4+4+5+4+5, SSG 57+5, shotgun 37+7, chaingun 4+4+0. burst: the chaingun fires bullets in pairs (A_FireCGun
// on both frames), so a kill on the first of a pair still spends the second.
export const WEAPONS = {
  berserk: { name: 'berserk fist', cycle: 17, last: 22, firstHit: 4, pellets: 1, ammo: 0, damage: rng => ((rng() % 10) + 1) * 2 * 10 },
  chaingun: { name: 'chaingun', cycle: 4, last: 8, burst: 2, firstHit: 0, pellets: 1, ammo: 1, damage: roll3 },
  shotgun: { name: 'shotgun', cycle: 37, last: 44, firstHit: 3, pellets: 7, stride: 8, ammo: 1, damage: roll3 },
  ssg: { name: 'super shotgun', cycle: 57, last: 62, firstHit: 3, pellets: 20, stride: 10, ammo: 2, damage: roll3 },
};

// Weapon switch: A_Lower moves the weapon 96 units at 6 a tic (16 tics), A_Raise the same (16): 32 tics, from the ready
// frame only (a reload finishes first).
export const SWITCH_TICS = 32;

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
// monsters: a mixed group instead of health/count, [{ name, health, count }] in the order they are fought; penalty: a
// number, or { monster name: penalty } so each attack takes its (first) target's penalty. switchIn: switch to the weapon
// before the first attack (SWITCH_TICS, no penalty); switchBack: switch away after the last (added to ready).
// Each attack takes cycle x (1 + its penalty); its hit lands firstHit x (1 + penalty) after it starts.
// -> { attacks, tics (to the hit that kills the last monster), ready (until the weapon, or the one switched back to, is
//    ready again), ammo }
// burstFire (chaingun): one tic between pairs for the release and re-press, so every bullet is exact.
// windows (arch-vile): { punches, period, painchance }: at most `punches` attacks per window of the monster's attack, the
// next window starts `period` tics after the last; an attack that leaves its target alive pains it when rng() <
// painchance, which cancels the monster's attack, so the count starts over. -> also { windows } used.
// windows gap mode (arch-vile, chaingun): { gap, period, blastAt, painchance, painTics }: keep attacking, but attacks due
// in the `gap` tics before each blast (blastAt into each period) wait for the blast; a pain roll cancels the monster's
// attack and its next starts painTics after that hit. -> { windows }: blasts hidden from.
export function simulate({ health, count, monsters, weapon, perShot = 1, penalty = 0, rng, walk, switchIn = false, switchBack = false, windows: win, burstFire = false }) {
  const w = WEAPONS[weapon];
  const list = monsters ? monsters.flatMap(m => Array(m.count ?? 1).fill(m)) : Array(count).fill({ health });
  const n = list.length;
  const hp = list.map(m => m.health);
  const penOf = i => (typeof penalty === 'number' ? penalty : (penalty?.[list[i].name] ?? 0));
  const starts = [];
  let first = 0, t = switchIn ? SWITCH_TICS : 0, hit = 0;
  const gapMode = !!win && win.gap !== undefined;
  let winStart = t, inWin = 0, windowsUsed = gapMode ? 0 : 1;
  while (first < n) {
    if (gapMode) {
      while (t >= winStart + win.period) winStart += win.period;
      const blast = winStart + win.blastAt;
      if (t >= blast - win.gap && t < blast) { t = blast; windowsUsed++; }
    } else if (win && inWin >= win.punches) {
      winStart += win.period;
      t = Math.max(t, winStart);
      inWin = 0;
      windowsUsed++;
    }
    const targets = [];
    for (let i = first; i < n && targets.length < Math.max(1, perShot); i++) if (hp[i] > 0) targets.push(i);
    const p = penOf(targets[0]);
    const start = walk && w.stride ? walk() : null;
    for (let k = 0; k < w.pellets; k++) {
      const pick = walk && w.stride ? walk : rng;
      const tg = targets.length > 1 ? targets[pick() % targets.length] : targets[0];
      hp[tg] -= start === null ? w.damage(rng) : 5 * ((RNDTABLE[(start + w.stride * k) % 256] % 3) + 1);
    }
    starts.push({ at: t, p });
    hit = t + w.firstHit * (1 + p);
    t += w.cycle * (1 + p);
    if (burstFire && w.burst && starts.length % w.burst === 0) t += 1; // release + re-press between pairs
    if (gapMode) {
      if (hp[targets[0]] > 0 && rng() < win.painchance) winStart = hit + win.painTics;
    } else if (win) {
      inWin++;
      if (hp[targets[0]] > 0 && rng() < win.painchance) { inWin = 0; winStart = t; }
    }
    while (first < n && hp[first] <= 0) first++;
  }
  const attacks = starts.length, burst = w.burst ?? 1;
  const lastBurst = starts[Math.floor((attacks - 1) / burst) * burst];
  const ready = lastBurst.at + w.last * (1 + lastBurst.p) + (switchBack ? SWITCH_TICS : 0);
  const exact = x => Math.round(x * 1e6) / 1e6; // summing penalised attacks one by one leaves float noise
  const out = { attacks, tics: exact(hit), ready: exact(ready), ammo: Math.ceil(attacks / burst) * burst * w.ammo };
  if (win) out.windows = windowsUsed;
  return out;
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
  const tics = [], ready = [], attacks = [], ammo = [], wins = [];
  let clean = 0;
  const count = fight.monsters ? fight.monsters.reduce((s, m) => s + (m.count ?? 1), 0) : fight.count;
  const ideal = Math.ceil(count / Math.max(1, fight.perShot ?? 1));
  for (let i = 0; i < trials; i++) {
    const r = simulate({ ...fight, rng, walk });
    tics.push(r.tics);
    ready.push(r.ready);
    attacks.push(r.attacks);
    ammo.push(r.ammo);
    if (r.windows) wins.push(r.windows);
    if (r.attacks <= ideal) clean++;
  }
  tics.sort((a, b) => a - b);
  ready.sort((a, b) => a - b);
  const mean = xs => xs.reduce((s, x) => s + x, 0) / xs.length;
  const m = mean(tics), rm = mean(ready);
  return { mean: r2(m), p10: r2(pct(tics, 0.1)), p90: r2(pct(tics, 0.9)), seconds: r2(m / TICRATE),
    readyMean: r2(rm), readyP10: r2(pct(ready, 0.1)), readyP90: r2(pct(ready, 0.9)), readySeconds: r2(rm / TICRATE),
    attacks: r2(mean(attacks)), ammo: r2(mean(ammo)), oneAttackShare: r2(clean / trials), ...(wins.length ? { windows: r2(mean(wins)) } : {}) };
}

// A scenario set: sim/scenarios/<name>.json = { title, description, scenarios: [{ id, title, note, monsters: [{ name,
// health }], counts | groups: [{ label, monsters: [{ name, health, count }] }], weapons: [{ label, weapon (a WEAPONS key),
// penalty (number or { monster name: penalty }), perShot, switchIn, switchBack }] }] }.
export const SCENARIO_DIR = fileURLToPath(new URL('../scenarios/', import.meta.url));
export function scenarioSets() {
  return readdirSync(SCENARIO_DIR).filter(f => f.endsWith('.json')).map(f => f.slice(0, -5)).sort();
}
export function loadSet(name) {
  const p = join(SCENARIO_DIR, `${name}.json`);
  if (!existsSync(p)) throw new Error(`unknown scenario set: ${name} (known: ${scenarioSets().join(', ')})`);
  return JSON.parse(readFileSync(p, 'utf8'));
}

// Run a scenario: one row per (monster, count), or per group, with every weapon's summary.
export function runScenario(sc, { trials = 10000, seed = 1, model = 'vanilla' } = {}) {
  if (sc.kind === 'switch-cost') return runSwitchCost(sc, { trials, seed, model });
  const groups = sc.groups ?? sc.monsters.flatMap(m => sc.counts.map(count => ({
    label: String(count), monster: m.name, health: m.health, count, monsters: [{ name: m.name, health: m.health, count }] })));
  const rows = groups.map(g => ({
    label: g.label, monster: g.monster ?? null, health: g.health ?? null, count: g.count ?? g.monsters.reduce((s, m) => s + (m.count ?? 1), 0),
    results: sc.weapons.map(w => ({ label: w.label, weapon: w.weapon, penalty: w.penalty, perShot: w.perShot ?? 1,
      switchIn: !!w.switchIn, switchBack: !!w.switchBack,
      ...summarize({ monsters: g.monsters, weapon: w.weapon, perShot: w.perShot ?? 1, penalty: w.penalty ?? 0,
        switchIn: !!w.switchIn, switchBack: !!w.switchBack, windows: w.windows, burstFire: !!w.burstFire, trials, ...randomSources(model, seed) }) })),
  }));
  return { id: sc.id, title: sc.title, note: sc.note, model, rows };
}

// Switch cost over every monster type (kind 'switch-cost': { monsters: [{ name, health, maxCount }], counts, efficiencies,
// weapon (default berserk) }): per monster and group size, the fight with the weapon already out and the switch's share
// once you switch to it and back. The switch uses no randomness, so the switched fight is the same fight shifted by
// SWITCH_TICS (kill) and 2 x SWITCH_TICS (ready again). share = switch / switched ready.
function runSwitchCost(sc, { trials, seed, model }) {
  const weapon = sc.weapon ?? 'berserk';
  const rows = sc.monsters.map(m => ({
    monster: m.name, health: m.health,
    cells: sc.counts.map(count => (count > (m.maxCount ?? Infinity) ? null : {
      count,
      byEfficiency: sc.efficiencies.map(penalty => {
        const base = summarize({ monsters: [{ name: m.name, health: m.health, count }], weapon, penalty, trials, ...randomSources(model, seed) });
        const switchedReady = r2(base.readyMean + 2 * SWITCH_TICS);
        return { penalty, seconds: base.seconds, tics: base.mean, ready: base.readyMean, readySeconds: base.readySeconds,
          switchedTics: r2(base.mean + SWITCH_TICS), switchedReady, switchedReadySeconds: r2(switchedReady / TICRATE),
          share: Math.round((2 * SWITCH_TICS / switchedReady) * 1000) / 1000 };
      }),
    })),
  }));
  return { id: sc.id, kind: 'switch-cost', title: sc.title, note: sc.note, model, weapon, counts: sc.counts, efficiencies: sc.efficiencies, rows };
}
