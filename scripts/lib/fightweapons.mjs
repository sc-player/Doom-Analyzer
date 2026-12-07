// Weapon comparison per fight (user, 2026-12-04; game data from data/game/<wad> or doom2). Pure. Everything is trigger
// time = attack cycles x the weapon's held cycle: a fire row is one cycle (P_FireWeapon), 2 bullets for the chaingun (hits
// per cycle = the weapon's hits), while kills.json counts single hits (bullets, blasts, rockets, BFG shots).
// Monsters count at the health they had when the fight started (its initial state, fightStats stateIn.monsters; user,
// 2026-12-06): hits to kill from that health come from the weapon's damage rolls (killDistribution); from full health,
// or with no start health known (killed with no hit of yours in the fight), from kills.json.
//   actual       your fire rows per weapon x its held cycle; with damage data, per weapon also landed (fightStats landed)
//                and possible (attacks x hits per cycle x mean damage per hit; a rocket: contact plus the mean splash on
//                its target, over the fight's kills)
//   model        what you did with every attack hitting: each kill by the weapon that did most of its damage
//   efficiency   with damage data: landed / possible (your hit rate; splash on several monsters can pass 100%);
//                without: model / actual trigger time
//   alternatives every weapon owned at the fight's start, used alone on the fight's kills: per monster the hits to kill
//                / hits per cycle x held cycle, plus one switch if it is not the weapon in hand; ammo (per hit x hits)
//                against what you had going in plus picked up
//   flags        feasible alternatives at least minSaving tics faster than the model (both with every attack hitting,
//                from the same start health: the choice of weapon, not aim), fastest first
// Rockets and the BFG are counted per target (singleTarget): in a group their splash and tracers do better, which the
// explosion reader measures. At partial health a rocket's rolls are its contact plus the mean splash on its target, and a
// BFG shot's its ball alone.
import { killDistribution } from '../../sim/lib/engine-api.mjs';

export const SLOT_TO_ID = { 0: 'fist', 1: 'pistol', 2: 'shotgun', 3: 'chaingun', 4: 'rocket', 5: 'plasma', 6: 'bfg', 7: 'chainsaw', 8: 'ssg' };
const PICKUP_SLOT = { SHOT: 2, SGN2: 8, MGUN: 3, LAUN: 4, PLAS: 5, BFUG: 6, CSAW: 7 };
const SINGLE_TARGET = new Set(['rocket', 'bfg']);

// Weapons owned at `tic`: fist and pistol always, others from weapon pickups up to it (dropped ones too), berserk from
// the berserk pack. -> { slots: [sorted], berserk }
export function ownedWeapons(events, tic) {
  const slots = new Set([0, 1]);
  let berserk = false;
  for (const e of events ?? []) {
    if (e.tic > tic || e.type !== 'pickup') continue;   // a pickup on the tic itself counts (a fight that starts on it)
    const t = e.detail?.thing;
    if (PICKUP_SLOT[t] != null) slots.add(PICKUP_SLOT[t]);
    if (t === 'PSTR') berserk = true;
  }
  return { slots: [...slots].sort((a, b) => a - b), berserk };
}

// fight: { kills: [{ id, thing, weapon }], attacks: { slot: n }, ammo: { entry, pickedUp }, owned: { slots, berserk },
//          weaponAtStart, monsters?: [{ id, health }] (stateIn.monsters), landed?: { slot: damage } }
// game:  { switchTics, weapons: { id: { hits, heldCycle, ammo, ammoPerAttack } }, kills: { id: { monster: { mean, health } } },
//          damage?: { id: { values, mean } | rocket { contact, splashOnTarget } | bfg { ball } }, sprites: { sprite: name } }
export function compareFightWeapons(fight, game, { minSaving = 35 } = {}) {
  const idOf = slot => (slot === 0 && fight.owned?.berserk ? 'berserk' : SLOT_TO_ID[slot]);
  const perCycle = w => Math.max(1, w.hits?.length ?? 1);
  const startHealth = new Map((fight.monsters ?? []).map(m => [m.id, m.health]));
  const splashMean = (m) => game.damage?.rocket?.splashOnTarget?.[m]?.average?.mean ?? 0;
  // the damage rolls of one hit on monster m (null without damage data)
  const rolls = (id, m) => {
    const d = game.damage?.[id];
    if (!d) return null;
    if (id === 'rocket') return d.contact?.values?.map(([v, p]) => [v + Math.round(splashMean(m)), p]) ?? null;
    if (id === 'bfg') return d.ball?.values ?? null;
    return d.values ?? null;
  };
  const cache = new Map();
  // average hits for weapon id to kill monster m from health h (null: full health)
  const hitsToKill = (id, m, h) => {
    const full = game.kills[id]?.[m];
    if (!full) return null;
    if (h == null || full.health == null || h >= full.health) return full.mean;
    const key = `${id}|${m}|${h}`;
    if (!cache.has(key)) {
      const r = rolls(id, m);
      cache.set(key, r ? killDistribution(r, Math.max(1, h)).mean : full.mean * h / full.health);
    }
    return cache.get(key);
  };
  const healthOf = k => (k.id != null && startHealth.has(k.id) ? startHealth.get(k.id) : null);

  const monsters = [], unknown = [];
  for (const k of fight.kills ?? []) {
    const name = game.sprites[k.thing];
    if (name) monsters.push({ name, health: healthOf(k) }); else unknown.push(k.thing);
  }
  // the mean damage of one attack (a cycle, every shot in it) with weapon id on this fight's kills
  const meanPerHit = id => {
    const d = game.damage?.[id];
    if (!d) return null;
    if (id === 'rocket') {
      const s = monsters.length ? monsters.reduce((a, m) => a + splashMean(m.name), 0) / monsters.length : 0;
      return (d.contact?.mean ?? 0) + s;
    }
    if (id === 'bfg') return d.ball?.mean ?? null;
    return d.mean ?? null;
  };
  const byWeapon = Object.entries(fight.attacks ?? {}).map(([slot, n]) => {
    const id = idOf(Number(slot)), w = game.weapons[id];
    const row = { slot: Number(slot), weapon: id, attacks: n, tics: w ? n * w.heldCycle : null };
    const mph = w ? meanPerHit(id) : null;
    if (fight.landed && mph != null) { row.landed = fight.landed[slot] ?? 0; row.possible = n * perCycle(w) * mph; }
    return row;
  }).sort((a, b) => a.slot - b.slot);
  const actual = { tics: byWeapon.reduce((a, b) => a + (b.tics ?? 0), 0), byWeapon };

  // what you did with every attack hitting: each kill by the weapon that did most of its damage (k.weapon)
  const timeFor = (id, m, h) => {
    const w = game.weapons[id], hits = hitsToKill(id, m, h);
    return w && hits != null ? hits / perCycle(w) * w.heldCycle : null;
  };
  // splash weapons count blasts, not kills (user, 2026-12-06): with the fight's blasts known, the rocket kills cost the
  // blasts that touched them, each landing (a blast that killed two is one attack); every other kill stays per kill
  const ROCKET_SLOT = 4;
  const rocketKills = new Set((fight.kills ?? []).filter(k => k.weapon === ROCKET_SLOT && k.id != null).map(k => String(k.id)));
  const byBlasts = fight.blasts != null && rocketKills.size > 0 && game.weapons.rocket;
  let modelTics = 0, modelled = 0, blastsUsed = null;
  if (byBlasts) {
    blastsUsed = fight.blasts.filter(b => b.ids.some(id => rocketKills.has(String(id)))).length;
    const w = game.weapons.rocket;
    modelTics += blastsUsed / perCycle(w) * w.heldCycle;
    modelled += rocketKills.size;
  }
  for (const k of fight.kills ?? []) {
    if (byBlasts && rocketKills.has(String(k.id))) continue;
    const m = game.sprites[k.thing], t = m && k.weapon != null ? timeFor(idOf(k.weapon), m, healthOf(k)) : null;
    if (t != null) { modelTics += t; modelled++; }
  }
  const model = { tics: modelTics, kills: modelled, ...(byBlasts ? { blasts: { used: blastsUsed, kills: rocketKills.size } } : {}) };
  const measured = byWeapon.filter(w => w.possible != null);
  const possible = measured.reduce((a, w) => a + w.possible, 0);
  const efficiency = measured.length && possible > 0 ? measured.reduce((a, w) => a + w.landed, 0) / possible
    : actual.tics > 0 && modelled ? modelTics / actual.tics : null;
  const alternatives = [];
  for (const slot of fight.owned?.slots ?? []) {
    const id = idOf(slot), w = game.weapons[id], table = game.kills[id];
    if (!w || !table) continue;
    let attacks = 0, tics = 0;
    for (const m of monsters) {
      const hits = hitsToKill(id, m.name, m.health);
      if (hits == null) continue;
      attacks += hits;
      tics += hits / perCycle(w) * w.heldCycle;
    }
    const switchTics = slot === fight.weaponAtStart ? 0 : game.switchTics ?? 32;
    tics += switchTics;
    const ammoNeeded = w.ammo ? attacks * (w.ammoPerAttack ?? 1) : 0;
    const ammoAvailable = w.ammo ? (fight.ammo?.entry?.[w.ammo] ?? 0) + (fight.ammo?.pickedUp?.[w.ammo] ?? 0) : null;
    const feasible = !w.ammo || ammoAvailable >= ammoNeeded;
    alternatives.push({ slot, weapon: id, attacks, tics, switchTics, ammo: w.ammo, ammoNeeded, ammoAvailable, feasible,
      saving: model.tics - tics, singleTarget: SINGLE_TARGET.has(id) });
  }
  alternatives.sort((a, b) => a.tics - b.tics);
  const flags = model.kills ? alternatives.filter(a => a.feasible && a.saving >= minSaving) : [];
  return { actual, model, efficiency, alternatives, flags, unknown };
}
