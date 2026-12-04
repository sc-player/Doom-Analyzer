// Weapon comparison per fight (user, 2026-12-04; Doom II game data, data/game/doom2). Pure. Everything is trigger time =
// attack cycles x the weapon's held cycle: a fire row is one cycle (P_FireWeapon), 2 bullets for the chaingun (hits
// per cycle = the weapon's hits), while kills.json counts single hits (bullets, blasts, rockets, BFG shots).
//   actual       your fire rows per weapon x its held cycle
//   alternatives every weapon owned at the fight's start, used alone on the fight's kills: per monster the average
//                hits to kill (kills.json, every hit landing) / hits per cycle x held cycle, plus one switch if it is not
//                the weapon in hand; ammo (per hit x hits) against what you had going in plus picked up
//   model        what you did with every attack hitting: each kill by the weapon that did most of its damage
//   efficiency   model / actual trigger time (your hit rate in the fight)
//   flags        feasible alternatives at least minSaving tics faster than the model (the choice of weapon), fastest first
// Rockets and the BFG are counted per target (singleTarget): in a group their splash and tracers do better, which the
// explosion reader measures. Monsters damaged before the fight are counted at full health.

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

// fight: { kills: [{ thing }], attacks: { slot: n }, ammo: { entry, pickedUp }, owned: { slots, berserk }, weaponAtStart }
// game:  { switchTics, weapons: { id: { hits, heldCycle, ammo, ammoPerAttack } }, kills: { id: { monster: { mean } } },
//          sprites: { sprite: monster name } }
export function compareFightWeapons(fight, game, { minSaving = 35 } = {}) {
  const idOf = slot => (slot === 0 && fight.owned?.berserk ? 'berserk' : SLOT_TO_ID[slot]);
  const byWeapon = Object.entries(fight.attacks ?? {}).map(([slot, n]) => {
    const id = idOf(Number(slot)), w = game.weapons[id];
    return { slot: Number(slot), weapon: id, attacks: n, tics: w ? n * w.heldCycle : null };
  }).sort((a, b) => a.slot - b.slot);
  const actual = { tics: byWeapon.reduce((a, b) => a + (b.tics ?? 0), 0), byWeapon };

  const monsters = [], unknown = [];
  for (const k of fight.kills ?? []) {
    const name = game.sprites[k.thing];
    if (name) monsters.push(name); else unknown.push(k.thing);
  }
  // what you did with every attack hitting: each kill by the weapon that did most of its damage (k.weapon)
  const perCycle = w => Math.max(1, w.hits?.length ?? 1);
  const timeFor = (id, m) => {
    const w = game.weapons[id], mean = game.kills[id]?.[m]?.mean;
    return w && mean != null ? mean / perCycle(w) * w.heldCycle : null;
  };
  let modelTics = 0, modelled = 0;
  for (const k of fight.kills ?? []) {
    const m = game.sprites[k.thing], t = m && k.weapon != null ? timeFor(idOf(k.weapon), m) : null;
    if (t != null) { modelTics += t; modelled++; }
  }
  const model = { tics: modelTics, kills: modelled };
  const efficiency = actual.tics > 0 && modelled ? modelTics / actual.tics : null;
  const alternatives = [];
  for (const slot of fight.owned?.slots ?? []) {
    const id = idOf(slot), w = game.weapons[id], table = game.kills[id];
    if (!w || !table) continue;
    let attacks = 0, tics = 0;
    for (const m of monsters) {
      const mean = table[m]?.mean;
      if (mean == null) continue;
      attacks += mean;
      tics += mean / perCycle(w) * w.heldCycle;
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
