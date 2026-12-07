// Weapon and monster data (BL16 step 3). Measured: weaponStats / monsterHealth work on parseTrace rows (tic, type, weapon,
// ammo, detail) from any number of runs, so they hold for DEHACKED weapons without reading frames. Written: DOOM2_BALANCE
// (names, ammo worth, which weapon suits which monster and why), with a WAD's data/<wad>/balance.json laid over it.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { AMMO_TYPES } from './ammo.mjs';

const TICRATE = 35;
const round = (n, d = 1) => Math.round(n * 10 ** d) / 10 ** d;
const median = xs => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

// Per weapon number, over all runs (rows: one parseTrace row list per run):
//   attacks         'fire' rows (one per trigger pull or refire, not per pellet)
//   ammoType        the ammo key that drops most while the weapon is up (null for melee)
//   ammoPerAttack   that drop / attacks
//   ticsPerAttack   median tics between attacks while the trigger is held (next fire row has refire > 0); null without
//   damage          damage the player did with it, each hit capped at the target's health before it (no overkill).
//                   Hitscan and melee (inflictor = player) count for the weapon up at the hit; projectiles (another
//                   inflictor) for the last projectile weapon fired; barrel explosions (BEXP) for none.
//   damagePerAttack, dps (damagePerAttack at ticsPerAttack), damagePerAmmo
// Weapons never fired are left out.
export function weaponStats(runs, { projectileWeapons = [4, 5, 6] } = {}) {
  const acc = {};
  const get = w => (acc[w] ??= { attacks: 0, drops: Object.fromEntries(AMMO_TYPES.map(k => [k, 0])), gaps: [], damage: 0 });
  const proj = new Set(projectileWeapons.map(Number));
  for (const rows of runs ?? []) {
    let prev = null, lastFire = null, lastProjectile = null;
    for (const r of rows ?? []) {
      if (r.type === 'fire') {
        const w = Number(r.detail?.weapon ?? r.weapon);
        const a = get(w);
        a.attacks++;
        if (lastFire && lastFire.w === w && Number(r.detail?.refire ?? 0) > 0) a.gaps.push(r.tic - lastFire.tic);
        lastFire = { w, tic: r.tic };
        if (proj.has(w)) lastProjectile = w;
      } else if (r.type === 'hit' && r.detail?.source === 'player' && r.detail.inflictor !== 'BEXP') {
        const w = r.detail.inflictor === 'player' ? r.weapon : lastProjectile;
        const amount = Number(r.detail.amount), health = Number(r.detail.target_health);
        if (w !== null && w !== undefined && amount > 0) get(w).damage += health > 0 ? Math.min(amount, health) : amount;
      }
      if (r.ammo && prev?.ammo && r.weapon === prev.weapon && acc[r.weapon]) {
        for (const k of AMMO_TYPES) {
          const d = prev.ammo[k] - r.ammo[k];
          if (d > 0) acc[r.weapon].drops[k] += d;
        }
      }
      if (r.ammo) prev = r;
    }
  }
  const out = {};
  for (const [w, a] of Object.entries(acc)) {
    if (!a.attacks) continue;
    const ammoType = AMMO_TYPES.reduce((best, k) => (a.drops[k] > (best ? a.drops[best] : 0) ? k : best), null);
    const spent = ammoType ? a.drops[ammoType] : 0;
    const tpa = median(a.gaps);
    const dpa = round(a.damage / a.attacks);
    out[w] = {
      attacks: a.attacks, ammoType, ammoPerAttack: ammoType ? round(spent / a.attacks, 2) : 0, ticsPerAttack: tpa,
      damage: a.damage, damagePerAttack: dpa, dps: tpa ? round(dpa * TICRATE / tpa) : null,
      damagePerAmmo: spent ? round(a.damage / spent) : null,
    };
  }
  return out;
}

// Spawn health per target sprite: target_health on the first hit each monster (run, id) takes, the highest over runs.
export function monsterHealth(runs) {
  const out = {};
  for (const rows of runs ?? []) {
    const seen = new Set();
    for (const r of rows ?? []) {
      if (r.type !== 'hit' || !r.detail?.target) continue;
      const key = `${r.detail.target}:${r.detail.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const h = Number(r.detail.target_health);
      if (h > 0 && h > (out[r.detail.target] ?? 0)) out[r.detail.target] = h;
    }
  }
  return out;
}

// Doom II defaults. ammo worth: what one unit is worth against one bullet, for weighing ammo spent (scarcity and power).
// weapons: number -> { name, ammo }. monsters: sprite -> { name, health, use: [{ weapon, why }] (best first), ignore }.
export const DOOM2_BALANCE = Object.freeze({
  ammo: {
    clip: { name: 'bullets', max: 200, worth: 1, why: 'plentiful: clips everywhere, 200 max, about 10 damage a bullet' },
    shell: { name: 'shells', max: 50, worth: 4, why: '50 max; a shell is 7 pellets, about 70 damage point-blank' },
    misl: { name: 'rockets', max: 50, worth: 8, why: '50 max; 20-160 on impact plus up to 128 splash, often on several monsters' },
    cell: { name: 'cells', max: 300, worth: 2, why: 'a plasma cell is about 22 damage, but cells also feed the BFG (40 a shot)' },
  },
  weapons: {
    0: { name: 'berserk fist', ammo: null, note: 'only used with berserk: 20-200 a punch (about 110), one every 17 tics held, ' +
      'melee range (64), wakes monsters like any weapon; the plain fist (2-20) is never worth using' }, 1: { name: 'pistol', ammo: 'clip' }, 2: { name: 'shotgun', ammo: 'shell' },
    3: { name: 'chaingun', ammo: 'clip' }, 4: { name: 'rocket launcher', ammo: 'misl' }, 5: { name: 'plasma rifle', ammo: 'cell' },
    6: { name: 'bfg9000', ammo: 'cell' }, 7: { name: 'chainsaw', ammo: null }, 8: { name: 'super shotgun', ammo: 'shell' },
  },
  monsters: {
    POSS: { name: 'zombieman', health: 20, use: [
      { weapon: 3, why: '20 health: two or three bullets, no shell or rocket is worth spending' },
      { weapon: 2, why: 'one shotgun blast kills at any sensible range' }] },
    SPOS: { name: 'shotgun guy', health: 30, use: [
      { weapon: 2, why: '30 health: one shotgun blast; drops a shotgun and shells' },
      { weapon: 3, why: 'hitscan at range, and the chaingun stops him firing back' }] },
    CPOS: { name: 'chaingunner', health: 70, use: [
      { weapon: 8, why: '70 health dies to one super shotgun blast up close; kill first, his hitscan shreds health' },
      { weapon: 3, why: 'high pain chance: a stream of bullets keeps him flinching instead of firing' }] },
    TROO: { name: 'imp', health: 60, use: [
      { weapon: 2, why: '60 health: one close shotgun blast usually kills' },
      { weapon: 3, why: 'at range, a burst is cheaper than closing in' }] },
    SARG: { name: 'demon', health: 150, use: [
      { weapon: 8, why: '150 health: one point-blank super shotgun blast (about 200 average)' },
      { weapon: 0, why: 'with berserk: one or two punches (about 110 each) for no ammo' },
      { weapon: 7, why: 'the chainsaw stunlocks it (high pain chance) for no ammo' },
      { weapon: 4, why: 'only when several are packed together; one rocket each is wasteful' }] },
    SKUL: { name: 'lost soul', health: 100, ignore: true, use: [
      { weapon: 3, why: 'incidental: kill only what is in the way, a few bullets or a punch' }] },
    HEAD: { name: 'cacodemon', health: 400, use: [
      { weapon: 8, why: '400 health: two super shotgun blasts point-blank; its pain chance makes each one stagger it' },
      { weapon: 4, why: 'two or three rockets from range, safe from its ball' },
      { weapon: 5, why: 'plasma keeps it in pain while it closes' }] },
    BOS2: { name: 'hell knight', health: 500, use: [
      { weapon: 4, why: '500 health: about four rockets, more if splash also hits others' },
      { weapon: 8, why: 'three super shotgun blasts up close; slow enough to dodge between them' },
      { weapon: 5, why: 'plasma is the fastest single-target damage' }] },
    BOSS: { name: 'baron of hell', health: 1000, use: [
      { weapon: 5, why: '1000 health: plasma or the BFG; shotguns take too long' },
      { weapon: 4, why: 'six or seven rockets, best when it is grouped with others' }] },
    SKEL: { name: 'revenant', health: 300, use: [
      { weapon: 8, why: '300 health: two super shotgun blasts; stay close so its missiles cannot turn' },
      { weapon: 4, why: 'two rockets, but it dodges into melee range quickly' }] },
    FATT: { name: 'mancubus', health: 600, use: [
      { weapon: 4, why: '600 health and a big target: rockets hit every time' },
      { weapon: 8, why: 'point-blank super shotgun between its volleys' }] },
    BSPI: { name: 'arachnotron', health: 500, use: [
      { weapon: 5, why: '500 health: plasma pins it in pain so it cannot fire' },
      { weapon: 4, why: 'rockets from cover' }] },
    PAIN: { name: 'pain elemental', health: 400, use: [
      { weapon: 8, why: '400 health: kill fast before it fills the room with lost souls' },
      { weapon: 4, why: 'rockets also catch the souls it spits out' }] },
    VILE: { name: 'arch-vile', health: 700, use: [
      { weapon: 5, why: '700 health and low pain chance: plasma or the BFG, and break line of sight between attacks' },
      { weapon: 8, why: 'super shotgun from behind cover; it revives everything else, so it goes first' }] },
    SPID: { name: 'spider mastermind', health: 3000, use: [
      { weapon: 6, why: '3000 health and immune to splash: the BFG point-blank' }] },
    CYBR: { name: 'cyberdemon', health: 4000, use: [
      { weapon: 6, why: '4000 health: BFG shots, or about 20 direct rockets (no splash damage)' }] },
    SSWV: { name: 'wolfenstein ss', health: 50, use: [{ weapon: 2, why: '50 health: one shotgun blast' }] },
  },
  notes: [],
});

// Lay a WAD's override over the defaults: ammo, weapons and monsters merge per entry (an entry's use list is replaced
// whole), notes add up, any other key replaces. Returns a new object.
export function mergeBalance(base, over = {}) {
  const out = structuredClone(base);
  for (const [key, val] of Object.entries(over ?? {})) {
    if (['ammo', 'weapons', 'monsters'].includes(key)) {
      out[key] ??= {};
      for (const [k, v] of Object.entries(val ?? {})) out[key][k] = { ...(out[key][k] ?? {}), ...v };
    } else if (key === 'notes') out.notes = [...(out.notes ?? []), ...(val ?? [])];
    else out[key] = val;
  }
  return out;
}

// A WAD's own balance (<runsDir>/<wad>/balance.json), {} when it has none: what the WAD says, without the Doom II defaults.
export function readWadBalance(runsDir, wad) {
  const p = join(runsDir, String(wad ?? '').toLowerCase(), 'balance.json');
  return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : {};
}

// The balance for a WAD: Doom II defaults with <runsDir>/<wad>/balance.json over them when it exists.
export function readBalance(runsDir, wad) {
  return mergeBalance(DOOM2_BALANCE, readWadBalance(runsDir, wad));
}
