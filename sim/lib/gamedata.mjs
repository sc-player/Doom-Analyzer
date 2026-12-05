// Game data (data/game/<source>/): engine facts read from the dsda-doom submodule source and exact damage / attacks-to-kill
// distributions for both RNG models. Pure apart from readEngine(), which reads the source files.
//   weapons:  per weapon the frames' hit tics, held cycle (A_ReFire starts the next attack at once), released cycle (the
//             A_ReFire frame plays out), ammo per attack (P_SubtractAmmo), pellets, projectile; the weapon switch
//   monsters: per counted monster (and the lost soul) health, pain chance, speed, size, pain length, attack frames
//   damage:   per RNG model and weapon, the distribution of damage per attack
//   kills:    per RNG model, weapon and monster, the distribution of attacks to kill (every attack hits)
// Rockets carry their splash on the target and on neighbours; the BFG its tracers. A WAD's DEHACKED is applied to the
// engine model first (patchEngine), and everything follows from the patched frames, things, weapons and ammo.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { RNDTABLE, blastDamage } from './engine.mjs';
import { parseDehacked, dehInt } from '../../scripts/lib/wad/dehacked.mjs';
import { parseSpriteNames, parseMobjFlags } from '../../scripts/lib/wad/engine-info.mjs';

export const ENGINE_SRC = fileURLToPath(new URL('../../dsda-doom/prboom2/src/', import.meta.url));
export const WEAPON_IDS = ['fist', 'berserk', 'chainsaw', 'pistol', 'shotgun', 'ssg', 'chaingun', 'rocket', 'plasma', 'bfg'];
export const MODELS = ['vanilla', 'boom'];

const stripComments = s => s.replace(/\/\*[\s\S]*?\*\//g, '');
const num = v => { const m = String(v).match(/^-?\d+/); return m ? Number(m[0]) : null; };

export function readEngine(src = ENGINE_SRC) {
  const read = f => readFileSync(join(src, f), 'utf8').replace(/\r\n/g, '\n');
  return { info: read('info.c'), items: read('d_items.c'), pspr: read('p_pspr.c'), enemy: read('p_enemy.c'),
    global: read(join('dsda', 'global.c')), maph: read('p_map.h'), inter: read('p_inter.c'), mobjh: read('p_mobj.h') };
}

// The engine model the game data is built from (parsed once per engine object): frames (state name -> { sprite, tics,
// action, next }, in the engine's order), things (MT name -> fields, in order), weaponinfo, action code, sprite names,
// ammo caps and pickups (p_inter.c maxammo / clipammo, order am_clip, am_shell, am_cell, am_misl), BFG cells per shot.
const AMMO_ORDER = ['clip', 'shell', 'cell', 'misl'];
export function engineModel(eng) {
  if (eng.model) return eng.model;
  const arr = n => (eng.inter?.match(new RegExp(`int ${n}\\[NUMAMMO\\]\\s*=\\s*\\{([^}]*)\\}`))?.[1] ?? '').split(',').map(s => Number(s.trim()));
  const max = arr('maxammo'), clip = arr('clipammo');
  eng.model = { states: parseStates(eng.info), mobjs: parseMobjs(eng.info), weaponInfo: parseWeaponInfo(eng.items),
    bodies: functionBodies(eng.pspr), sprites: parseSpriteNames(eng.info),
    ammo: Object.fromEntries(AMMO_ORDER.map((k, i) => [k, { max: max[i], perClip: clip[i] }])),
    bfgcells: Number(eng.inter?.match(/int bfgcells = (\d+);/)?.[1] ?? 40) };
  return eng.model;
}

// A WAD's DEHACKED (text or parseDehacked output) applied to a copy of the engine model; the rest of the game data reads
// the model, so it follows. Frames, things and weapons are numbered in the engine's order; a Pointer gives a frame the
// original action of its Codep Frame (d_deh.c deh_procPointer), BEX [CODEPTR] an action by name.
const DEH_THING = { 'id #': 'doomednum', 'initial frame': 'spawnstate', 'hit points': 'spawnhealth', 'first moving frame': 'seestate',
  'alert sound': 'seesound', 'reaction time': 'reactiontime', 'attack sound': 'attacksound', 'injury frame': 'painstate',
  'pain chance': 'painchance', 'pain sound': 'painsound', 'close attack frame': 'meleestate', 'far attack frame': 'missilestate',
  'death frame': 'deathstate', 'exploding frame': 'xdeathstate', 'death sound': 'deathsound', speed: 'speed', width: 'radius',
  height: 'height', mass: 'mass', 'missile damage': 'damage', 'action sound': 'activesound', bits: 'flags', 'respawn frame': 'raisestate' };
const STATE_FIELDS = new Set(['spawnstate', 'seestate', 'painstate', 'meleestate', 'missilestate', 'deathstate', 'xdeathstate', 'raisestate']);
const AMMO_ENUM = { 0: 'am_clip', 1: 'am_shell', 2: 'am_cell', 3: 'am_misl', 5: 'am_noammo' };
const WEAPON_STATES = ['upstate', 'downstate', 'readystate', 'atkstate', 'flashstate'];
export function patchEngine(eng, patch) {
  const p = typeof patch === 'string' ? parseDehacked(patch) : patch;
  const base = engineModel(eng);
  const states = new Map([...base.states].map(([k, v]) => [k, { ...v }]));
  const mobjs = new Map([...base.mobjs].map(([k, v]) => [k, { ...v }]));
  const weaponInfo = base.weaponInfo.map(w => ({ ...w }));
  const ammo = Object.fromEntries(Object.entries(base.ammo).map(([k, v]) => [k, { ...v }]));
  const names = [...base.states.keys()], originalAction = names.map(n => base.states.get(n).action);
  const stateName = i => names[i] ?? null;
  for (const [i, f] of p.frames ?? []) {
    const s = states.get(names[i]);
    if (!s) continue;
    if (f.duration != null) s.tics = f.duration;
    if (f.next != null) s.next = stateName(f.next) ?? s.next;
    if (f.sprite != null && base.sprites[f.sprite]) s.sprite = base.sprites[f.sprite];
  }
  for (const [i, src] of p.pointers ?? []) { const s = states.get(names[i]); if (s && originalAction[src] != null) s.action = originalAction[src]; }
  for (const [i, action] of p.codeptrs ?? []) { const s = states.get(names[i]); if (s) s.action = action; }
  const flagBits = eng.mobjh ? parseMobjFlags(eng.mobjh) : {};
  const flagNames = value => /^\s*[+-]?\d/.test(value)
    ? Object.entries(flagBits).filter(([, b]) => (BigInt(dehInt(value)) & b) === b && b).map(([n]) => n).join('|')
    : value.split(/[+|,\s]+/).filter(Boolean).map(f => `MF_${f.toUpperCase().replace(/^MF_/, '')}`).join('|');
  const mtNames = [...base.mobjs.keys()];
  for (const [n, t] of p.things ?? []) {
    const m = mobjs.get(mtNames[n - 1]);
    if (!m) continue;
    for (const [key, value] of Object.entries(t.all ?? {})) {
      const field = DEH_THING[key];
      if (!field) continue;
      const v = dehInt(value);
      if (STATE_FIELDS.has(field)) m[field] = stateName(v) ?? m[field];
      else if (field === 'radius' || field === 'height') m[field] = String(v / 65536);
      else if (field === 'speed') m[field] = String(v >= 65536 ? v / 65536 : v);   // missiles use fixed point
      else if (field === 'flags') m[field] = flagNames(value);
      else m[field] = String(v);
    }
  }
  for (const [n, w] of p.weapons ?? []) {
    const wi = weaponInfo[n];
    if (!wi) continue;
    if (w.ammo != null && AMMO_ENUM[w.ammo]) wi.ammo = AMMO_ENUM[w.ammo];
    for (const k of WEAPON_STATES) if (w[k] != null) wi[k] = stateName(w[k]) ?? wi[k];
  }
  for (const [n, a] of p.ammo ?? []) {
    const k = AMMO_ORDER[n];
    if (!k) continue;
    if (a.max != null) ammo[k].max = a.max;
    if (a.per != null) ammo[k].perClip = a.per;
  }
  const bfgcells = p.misc?.['bfg cells/shot'] ?? base.bfgcells;
  return { ...eng, model: { ...base, states, mobjs, weaponInfo, ammo, bfgcells }, patched: true };
}

// state name -> { sprite, tics, action, next }
export function parseStates(info) {
  const start = info.indexOf('state_t doom_states');
  const body = info.slice(start, info.indexOf('};', start));
  const states = new Map();
  for (const m of body.matchAll(/\{\s*SPR_(\w+)\s*,\s*[^,]+,\s*(-?\d+)\s*,\s*(\w+)\s*,\s*(\w+)[^}]*\}\s*,?\s*\/\/\s*(S_\w+)/g)) {
    states.set(m[5], { sprite: m[1], tics: Number(m[2]), action: m[3], next: m[4] });
  }
  return states;
}

// MT name -> { field: raw value } (values as written in info.c, e.g. "20*FRACUNIT", "MF_SOLID|MF_SHOOTABLE"); fields are
// positional (a line can carry extra comments, e.g. the imp's flags), in mobjinfo_t order
const MOBJ_FIELDS = ['doomednum', 'spawnstate', 'spawnhealth', 'seestate', 'seesound', 'reactiontime', 'attacksound',
  'painstate', 'painchance', 'painsound', 'meleestate', 'missilestate', 'deathstate', 'xdeathstate', 'deathsound',
  'speed', 'radius', 'height', 'mass', 'damage', 'activesound', 'flags', 'raisestate'];
const NO_STATE = new Set(['S_NULL', '0', undefined]);
export function parseMobjs(info) {
  const start = info.indexOf('doom_mobjinfo_t doom_mobjinfo');
  const body = stripComments(info.slice(start, info.indexOf('\n};', start)));
  const out = new Map();
  for (const m of body.matchAll(/\{\s*\/\/\s*(MT_\w+)([\s\S]*?)\n\s*\}/g)) {
    const values = m[2].split('\n').map(l => l.split('//')[0].trim().replace(/,$/, '').trim()).filter(Boolean);
    out.set(m[1], Object.fromEntries(MOBJ_FIELDS.map((k, i) => [k, values[i]])));
  }
  return out;
}

// weaponinfo entries in order: { comment name, ammo, upstate, downstate, readystate, atkstate, flashstate, flags }
export function parseWeaponInfo(items) {
  const start = items.indexOf('weaponinfo_t doom_weaponinfo');
  const body = items.slice(start, items.indexOf('\n};', start));
  return [...body.matchAll(/\{\s*\/\/\s*([^\n]+)\n([\s\S]*?)\n\s*\}/g)].map(m => {
    const v = m[2].split('\n').map(s => s.trim().replace(/,$/, '')).filter(Boolean);
    const [ammo, upstate, downstate, readystate, atkstate, holdatkstate, flashstate, ammopershot, intflags, flags] = v;
    return { name: m[1].trim(), ammo, upstate, downstate, readystate, atkstate, holdatkstate, flashstate, ammopershot, intflags, flags };
  });
}

// function name -> body text (p_pspr.c)
function functionBodies(pspr) {
  const out = new Map();
  for (const m of pspr.matchAll(/^void (A_\w+)\s*\([^)]*\)\s*\{([\s\S]*?)^\}/gm)) out.set(m[1], m[2]);
  return out;
}

const DAMAGE_ACTIONS = new Set(['A_Punch', 'A_Saw', 'A_FirePistol', 'A_FireShotgun', 'A_FireShotgun2', 'A_FireCGun',
  'A_FireMissile', 'A_FirePlasma', 'A_FireBFG']);
const WEAPON_BY_NAME = { 'missile launcher': 'rocket', 'bfg 9000': 'bfg', fist: 'fist', pistol: 'pistol', shotgun: 'shotgun', chaingun: 'chaingun', 'plasma rifle': 'plasma',
  chainsaw: 'chainsaw', 'super shotgun': 'ssg' };
const AMMO = { am_clip: 'clip', am_shell: 'shell', am_cell: 'cell', am_misl: 'misl', am_noammo: null };
// vanilla P_Random calls between one pellet's damage roll and the next (damage, spread, P_SpawnBlood 4, pain roll)
// (by pellet count, so a WAD that swaps the blast still gets the right walk)
const STRIDE_BY_PELLETS = { 7: 8, 20: 10 };

// Walk a weapon's attack frames: hits (tics from the trigger to each damaging action), held cycle, released cycle. An
// attack ends at A_ReFire (held: the next attack starts there; released: that frame plays out) or, in a WAD whose frames
// skip it, on reaching the weapon's ready frame (A_WeaponReady fires again at once while the button is held): both cycles
// are then the time back to ready.
function walkAttack(states, atk, ready = null) {
  const hits = [], seen = new Set();
  let s = atk, t = 0;
  while (s && s !== 'S_NULL' && !seen.has(s)) {
    if (s === ready && seen.size) return { hits, heldCycle: t, releasedCycle: t, actions: [...seen], noRefire: true };
    seen.add(s);
    const x = states.get(s);
    if (DAMAGE_ACTIONS.has(x.action)) hits.push(t);
    if (x.action === 'A_ReFire') return { hits, heldCycle: t, releasedCycle: t + x.tics, actions: [...seen] };
    t += x.tics;
    s = x.next;
  }
  throw new Error(`no A_ReFire after ${atk}`);
}

export function weaponTiming(eng) {
  const model = engineModel(eng);
  const { states, mobjs, bodies } = model;
  const define = n => num(eng.pspr.match(new RegExp(`#define ${n}\\s+\\(FRACUNIT\\*(\\d+)\\)`))?.[1]);
  const travel = define('WEAPONBOTTOM') - define('WEAPONTOP');
  const sw = { lower: travel / define('LOWERSPEED'), raise: travel / define('RAISESPEED') };
  const weapons = {};
  for (const wi of model.weaponInfo) {
    const id = WEAPON_BY_NAME[wi.name];
    if (!id) continue;
    const walk = walkAttack(states, wi.atkstate, wi.readystate);
    const action = walk.actions.map(s => states.get(s).action).find(a => DAMAGE_ACTIONS.has(a));
    const body = bodies.get(action) ?? '';
    // the BFG takes BFGCELLS = bfgcells (p_inter.c; DEHACKED can change it)
    const ammoPerAttack = /P_SubtractAmmo\(player,\s*BFGCELLS\)/.test(body)
      ? model.bfgcells
      : Number(body.match(/P_SubtractAmmo\(player,\s*(\d+)\)/)?.[1] ?? 0);
    const pellets = Number(body.match(/for \(i=0; i<(\d+); i\+\+\)/)?.[1] ?? 1);
    const projectile = body.match(/P_SpawnPlayerMissile\(player->mo,\s*(MT_\w+)/)?.[1];
    const entry = { name: wi.name, ammo: AMMO[wi.ammo], ammoPerAttack, pellets, action, hits: walk.hits,
      heldCycle: walk.heldCycle, releasedCycle: walk.releasedCycle, readyFrameTics: states.get(wi.readystate).tics,
      noAutofire: /WPF_NOAUTOFIRE/.test(wi.flags ?? '') };
    if (STRIDE_BY_PELLETS[pellets]) entry.vanillaPelletStride = STRIDE_BY_PELLETS[pellets];
    if (projectile) {
      const p = mobjs.get(projectile);
      entry.projectile = { mobj: projectile, speed: num(p.speed), damage: num(p.damage), radius: num(p.radius) };
      if (id === 'bfg') entry.spray = bfgSpray(states, p, bodies.get('A_BFGSpray') ?? '');
    }
    weapons[id] = entry;
    if (id === 'fist') weapons.berserk = { ...entry, name: 'berserk fist', damageMultiplier: 10 };
  }
  return { source: 'dsda-doom submodule: info.c (frames, mobjinfo), d_items.c (weaponinfo), p_pspr.c (actions, switch)',
    switch: { ...sw, total: sw.lower + sw.raise }, ammo: Object.fromEntries(Object.entries(model.ammo).map(([k, v]) => [k, { ...v }])),
    weapons: Object.fromEntries(WEAPON_IDS.map(id => [id, weapons[id]])) };
}

const MONSTER_NAMES = { MT_POSSESSED: 'zombieman', MT_SHOTGUY: 'shotgun guy', MT_CHAINGUY: 'chaingunner', MT_TROOP: 'imp',
  MT_SERGEANT: 'demon', MT_SHADOWS: 'spectre', MT_SKULL: 'lost soul', MT_HEAD: 'cacodemon', MT_PAIN: 'pain elemental',
  MT_UNDEAD: 'revenant', MT_KNIGHT: 'hell knight', MT_BRUISER: 'baron of hell', MT_FATSO: 'mancubus', MT_BABY: 'arachnotron',
  MT_VILE: 'arch-vile', MT_SPIDER: 'spider mastermind', MT_CYBORG: 'cyberdemon', MT_WOLFSS: 'wolfenstein ss',
  MT_KEEN: 'commander keen', MT_BOSSBRAIN: 'boss brain' };
// actions that attack (damage, spawn a damaging missile or start the vile's fire)
const ATTACK_ACTIONS = new Set(['A_PosAttack', 'A_SPosAttack', 'A_CPosAttack', 'A_TroopAttack', 'A_SargAttack',
  'A_HeadAttack', 'A_BruisAttack', 'A_SkullAttack', 'A_SkelMissile', 'A_SkelFist', 'A_FatAttack1', 'A_FatAttack2',
  'A_FatAttack3', 'A_BspiAttack', 'A_CyberAttack', 'A_PainAttack', 'A_VileTarget', 'A_VileAttack']);

// walk frames: A_Chase, or a chase with a sound (A_BabyMetal, A_Metal, A_Hoof) or the vile's A_VileChase
const CHASE_ACTIONS = new Set(['A_Chase', 'A_BabyMetal', 'A_Metal', 'A_Hoof', 'A_VileChase']);
const firstChase = (states, see) => {
  const seen = new Set();
  for (let s = see; s && !NO_STATE.has(s) && !seen.has(s); s = states.get(s).next) {
    seen.add(s);
    if (CHASE_ACTIONS.has(states.get(s).action)) return s;
  }
  return null;
};

// frames from a state until the monster walks again (its seestate or any chase frame) or loops: actions with their tic,
// total tics
function walkFrames(states, start, until) {
  const actions = [], seen = new Set();
  let s = start, t = 0;
  while (s && s !== 'S_NULL' && s !== until && !seen.has(s) && !(s !== start && CHASE_ACTIONS.has(states.get(s)?.action))) {
    seen.add(s);
    const x = states.get(s);
    if (x.action !== 'NULL') actions.push({ at: t, action: x.action, state: s });
    if (x.tics < 0) break;
    t += x.tics;
    s = x.next;
  }
  return { actions, total: t };
}

// Monster attack actions (p_enemy.c), filled in monster by monster with the user (2026-11-30). spreadShift: the angle
// spread is (P_Random - P_Random) << shift, so at most 255 << shift of a full turn (2^32). The tests check each formula
// against the source text.
export const ATTACKS = {
  A_PosAttack: { kind: 'hitscan', shots: 1, damage: { formula: '(P_Random % 5 + 1) * 3', min: 3, max: 15 }, spreadShift: 20 },
  // melee-or-missile: range is checked on the attack tic (P_CheckMeleeRange); out of range it fires the projectile instead
  A_TroopAttack: { kind: 'melee-or-missile', damage: { formula: '(P_Random % 8 + 1) * 3', min: 3, max: 24 }, outOfRange: 'missile',
    projectile: 'MT_TROOPSHOT' },
  // hell knight and baron (both in projectile group PG_BARON, dsda/global.c: their fireballs never hurt each other)
  A_BruisAttack: { kind: 'melee-or-missile', damage: { formula: '(P_Random % 8 + 1) * 10', min: 10, max: 80 }, outOfRange: 'missile',
    projectile: 'MT_BRUISERSHOT' },
  A_HeadAttack: { kind: 'melee-or-missile', damage: { formula: '(P_Random % 6 + 1) * 10', min: 10, max: 60 }, outOfRange: 'missile',
    projectile: 'MT_HEADSHOT' },
  // spawn: A_PainShootSkull puts a lost soul ahead of it already charging (A_SkullAttack); it is killed at once if the spot
  // is blocked; with comp_pain no soul is spat while more than 20 exist (G_Compatibility: fix at boom_201 = 8, optional
  // from mbf = 11, option default 0)
  A_PainAttack: { kind: 'spawn', spawns: 'MT_SKULL', charging: true,
    limit: { souls: 20, when: 'comp_pain: complevels 0-7, or 11+ when the option is set (default off)' } },
  // missile: homing when A_Tracer (on each 2-tic missile frame) runs on tics divisible by 4 (boom_logictic & 3): set by
  // the launch tic's parity plus the first frame's length, 2 - (P_Random & 3) at least 1 (P_CheckMissileSpawn), so 2 tics a
  // quarter of the time; the revenant's own frames are all even, so its missiles lean about 75/25 one way until pain or a
  // resurrection (5-tic frames, started on any tic) shifts it
  A_SkelMissile: { kind: 'missile', projectile: 'MT_TRACER',
    homing: { action: 'A_Tracer', everyTics: 4, turnDegrees: 16.88, firstFrameTwoTics: { vanilla: 66 / 256, boom: 0.25 } } },
  A_SkelFist: { kind: 'melee', damage: { formula: '((P_Random % 10) + 1) * 6', min: 6, max: 60 }, outOfRange: 'miss' },
  // volleys: A_FatAttack1/2/3 each spawn two MT_FATSHOT aimed at the target (P_SpawnMissile) and turned by FATSPREAD
  // (ANG90/8 = 11.25 degrees): +0/+1, 0/-2, -1/2/+1/2 spreads; tics are where each action sits in the attack frames
  A_FatAttack1: { kind: 'volleys', projectile: 'MT_FATSHOT',
    volleys: [{ at: 20, degrees: [0, 11.25] }, { at: 40, degrees: [0, -22.5] }, { at: 60, degrees: [-5.625, 5.625] }] },
  // vile: A_VileTarget puts fire on the target at tic 10 (it follows each tic); A_VileAttack at tic 66 returns unless
  // P_CheckSight, else P_DamageMobj 20, target momz = 1000 / mass, the fire moved 24 units in front of the target (towards
  // the vile) and P_RadiusAttack 70. Knockback (P_DamageMobj, g_thrust_factor 100 for doom): damage * 100 / 8 / mass.
  // Vile jumps: the vertical launch plus that push; worth finding in traces (user, 2026-12-01)
  A_VileTarget: { kind: 'vile',
    blast: { action: 'A_VileAttack', at: 66, needsSight: true, direct: 20, radius: 70, firePlacedUnits: 24,
      launchMomz: '1000 / target mass (player: 10 units per tic up)' },
    knockback: 'damage * 100 / 8 / mass units per tic away from the inflictor (player mass 100: damage / 8)' },
  // cyberdemon: S_CYBER_ATK1 (6) then A_CyberAttack every 18 tics, three rockets, each aimed at the target of that tic;
  // rocket contact ((P_Random % 8) + 1) * 20, then P_RadiusAttack 128 (A_Explode)
  A_CyberAttack: { kind: 'volleys', projectile: 'MT_ROCKET', splash: { damage: 128, radius: 128 },
    volleys: [{ at: 6, degrees: [0] }, { at: 24, degrees: [0] }, { at: 42, degrees: [0] }] },
  // melee: range checked on the attack tic; out of range nothing happens (doom 1.2 complevel: a 64-unit line attack instead)
  A_SargAttack: { kind: 'melee', damage: { formula: '((P_Random % 10) + 1) * 4', min: 4, max: 40 }, outOfRange: 'miss' },
  A_SPosAttack: { kind: 'hitscan', shots: 3, damage: { formula: '((P_Random % 5) + 1) * 3', min: 3, max: 15 }, spreadShift: 20 },
  // S_CPOS_ATK2 (4, fire) -> ATK3 (4, fire) -> ATK4 (1, A_CPosRefire) -> ATK2 while the target is alive and in sight
  A_CPosAttack: { kind: 'hitscan', shots: 1, damage: { formula: '((P_Random % 5) + 1) * 3', min: 3, max: 15 }, spreadShift: 20,
    // A_CPosRefire: P_Random < 40 keeps firing without the sight check
    stream: { refireAction: 'A_CPosRefire', bulletsPerCycle: 2, cycleTics: 9, stopsWhen: 'out of sight or target dead', keepFiringChance: 40 / 256 } },
  // S_BSPI_ATK2 (4, fire) -> ATK3 (4) -> ATK4 (1, A_SpidRefire: P_Random < 10 keeps firing without the sight check) -> ATK2
  A_BspiAttack: { kind: 'missile', projectile: 'MT_ARACHPLAZ',
    stream: { refireAction: 'A_SpidRefire', shotsPerCycle: 1, cycleTics: 9, stopsWhen: 'out of sight or target dead', keepFiringChance: 10 / 256 } },
};
// per-monster additions where an action is shared (they win over the action's spec): the spider fires A_SPosAttack (the shotgun guy's blast) in a stream,
// S_SPID_ATK2 (4, blast) -> ATK3 (4, blast) -> ATK4 (1, A_SpidRefire) -> ATK2
const MONSTER_ATTACK = {
  // the SS fires the chaingunner's A_CPosAttack: ATK3 (4, fire) ATK4 (6) ATK5 (4, fire) ATK6 (1, A_CPosRefire) -> ATK2 (10)
  MT_WOLFSS: { stream: { refireAction: 'A_CPosRefire', bulletsPerCycle: 2, cycleTics: 25, stopsWhen: 'out of sight or target dead', keepFiringChance: 40 / 256 } },
  MT_SPIDER: { stream: { refireAction: 'A_SpidRefire', blastsPerCycle: 2, cycleTics: 9, stopsWhen: 'out of sight or target dead', keepFiringChance: 10 / 256 } },
};
const spreadDegrees = shift => Math.round(255 * 2 ** shift / 2 ** 32 * 360 * 100) / 100;

// per-monster tweaks dsda sets in dsda/global.c: dropped item, flags2 (range rules for the missile check and more)
function parseGlobalTweaks(global) {
  const drops = new Map(), flags2 = new Map();
  for (const m of global.matchAll(/mobjinfo\[(MT_\w+)\]\.droppeditem\s*=\s*(MT_\w+);/g)) drops.set(m[1], m[2]);
  for (const m of global.matchAll(/mobjinfo\[(MT_\w+)\]\.flags2\s*=\s*([^;]+);/g)) flags2.set(m[1], m[2].split('|').map(s => s.trim()));
  return { drops, flags2 };
}

export function monsterFacts(eng) {
  const { states, mobjs } = engineModel(eng);
  const tweaks = parseGlobalTweaks(eng.global ?? '');
  // reach against the player: meleerange (MELEERANGE by default) + player radius - 20 (P_CheckMeleeRange)
  const meleeRange = num(eng.maph?.match(/#define MELEERANGE\s+\((\d+)\*FRACUNIT\)/)?.[1]) + num(mobjs.get('MT_PLAYER').radius) - 20;
  // death frames: total tics, and any spawn on death (A_PainDie spits 3 souls: angle + 90, 180, 270)
  const DEATH_SPAWNS = { A_PainDie: 3 };
  const deathFacts = st => {
    if (NO_STATE.has(st)) return null;
    const w = walkFrames(states, st, null);
    const s = w.actions.find(x => DEATH_SPAWNS[x.action]);
    return { total: w.total, ...(s ? { spawns: { action: s.action, at: s.at, count: DEATH_SPAWNS[s.action] } } : {}) };
  };
  const withAttack = (a, mt) => {
    if (!a?.firstAction) return a;
    const spec = ATTACKS[a.firstAction.action];
    if (!spec) return a;
    const attack = { ...spec, ...(spec.spreadShift ? { spreadDegrees: spreadDegrees(spec.spreadShift) } : {}), ...(MONSTER_ATTACK[mt] ?? {}) };
    if (spec.projectile) {
      // missile contact damage is ((P_Random % 8) + 1) * the missile's info damage (p_map.c)
      const p = mobjs.get(spec.projectile), d = num(p.damage);
      attack.projectile = { mobj: spec.projectile, speed: num(p.speed), radius: num(p.radius),
        damage: { formula: `(P_Random % 8 + 1) * ${d}`, min: d, max: 8 * d } };
    }
    return { ...a, attack };
  };
  const monsters = {};
  for (const [mt, name] of Object.entries(MONSTER_NAMES)) {
    const f = mobjs.get(mt);
    if (!f) continue;
    const flags = (f.flags ?? '').split('|').map(s => s.trim()).filter(Boolean);
    const attack = st => {
      if (NO_STATE.has(st)) return null;
      const w = walkFrames(states, st, f.seestate);
      return { state: st, ...w, firstAction: w.actions.find(a => ATTACK_ACTIONS.has(a.action)) ?? null };
    };
    monsters[name] = {
      mobj: mt, doomednum: num(f.doomednum), sprite: states.get(f.spawnstate)?.sprite ?? null,
      health: num(f.spawnhealth), painchance: num(f.painchance), speed: num(f.speed), radius: num(f.radius),
      height: num(f.height), mass: num(f.mass), reactiontime: num(f.reactiontime), countKill: flags.includes('MF_COUNTKILL'),
      flags, painTics: NO_STATE.has(f.painstate) ? null : walkFrames(states, f.painstate, f.seestate).total,
      chaseTics: states.get(firstChase(states, f.seestate))?.tics ?? null,
      melee: withAttack(attack(f.meleestate), mt), missile: withAttack(attack(f.missilestate), mt),
      death: deathFacts(f.deathstate), flies: flags.includes('MF_FLOAT') && flags.includes('MF_NOGRAVITY'), meleeRange, drops: tweaks.drops.get(mt) ?? null, flags2: tweaks.flags2.get(mt) ?? [],
    };
  }
  return { source: 'dsda-doom submodule: info.c (mobjinfo, frames)', monsters };
}

// distribution helpers: Map damage -> probability
const fromRolls = (rolls, fn) => { const d = new Map(); for (const r of rolls) { const v = fn(r); d.set(v, (d.get(v) ?? 0) + 1 / rolls.length); } return d; };
const convolve = (a, b) => { const d = new Map(); for (const [x, p] of a) for (const [y, q] of b) d.set(x + y, (d.get(x + y) ?? 0) + p * q); return d; };
const BYTES = Array.from({ length: 256 }, (_, i) => i);

const ROLL = {
  fist: r => ((r % 10) + 1) * 2, berserk: r => ((r % 10) + 1) * 2 * 10, chainsaw: r => ((r % 10) + 1) * 2,
  pistol: r => 5 * ((r % 3) + 1), chaingun: r => 5 * ((r % 3) + 1), shotgun: r => 5 * ((r % 3) + 1),
  ssg: r => 5 * ((r % 3) + 1), plasma: r => ((r % 8) + 1) * 5, rocket: r => ((r % 8) + 1) * 20,   // rocket: contact only
  bfg: r => ((r % 8) + 1) * 100,   // the ball on contact; the tracers are bfgTracer
};
const PELLETS = { shotgun: 7, ssg: 20 };

// How one hit of a weapon rolls its damage: from its weapon entry (the action its frames run, pellets, its missile's
// damage; a WAD's DEHACKED can change all three) or, without one, the Doom II default for that weapon id.
// -> { roll: byte -> damage, pellets, walk: 'shotgun' | 'ssg' | null (the vanilla pellet walk, sim/lib/engine.mjs) }
function rollSpec(id, entry) {
  if (!entry) return { roll: ROLL[id], pellets: PELLETS[id] ?? 1, walk: PELLETS[id] ? id : null };
  const a = entry.action, d = entry.projectile?.damage;
  if (a === 'A_Punch') return { roll: id === 'berserk' ? ROLL.berserk : ROLL.fist, pellets: 1 };
  if (a === 'A_Saw') return { roll: ROLL.chainsaw, pellets: 1 };
  if (a === 'A_FireShotgun' || a === 'A_FireShotgun2') {
    const n = entry.pellets ?? (a === 'A_FireShotgun' ? 7 : 20);
    return { roll: ROLL.pistol, pellets: n, walk: n === 7 ? 'shotgun' : n === 20 ? 'ssg' : null };
  }
  if (a === 'A_FirePistol' || a === 'A_FireCGun') return { roll: ROLL.pistol, pellets: 1 };
  if (d != null) return { roll: r => ((r % 8) + 1) * d, pellets: 1 };
  return { roll: ROLL[id], pellets: PELLETS[id] ?? 1 };
}

// damage per attack (one hit: a punch, bullet, blast, rocket contact, BFG ball): { values: [[damage, probability]...],
// mean, min, max }; entry: the weapon's entry from weaponTiming (a patched one for a WAD), else Doom II defaults
export function damageDistribution(id, model, entry = null) {
  const spec = rollSpec(id, entry);
  let d;
  if (spec.walk && model === 'vanilla') d = fromRolls(BYTES, s => blastDamage(spec.walk, s));
  else {
    const one = fromRolls(model === 'vanilla' ? RNDTABLE : BYTES, spec.roll);
    d = one;
    for (let i = 1; i < spec.pellets; i++) d = convolve(d, one);
  }
  const values = [...d].sort((a, b) => a[0] - b[0]);
  return { values, mean: values.reduce((s, [v, p]) => s + v * p, 0), min: values[0][0], max: values.at(-1)[0] };
}

// attacks to kill from full health: { first: fewest attacks, p: [P(first), P(first+1), ...], mean }; attacks independent
export function attacksToKill(id, health, model, opts = {}) {
  return killDistribution(damageDistribution(id, model, opts.entry ?? null).values, health, opts);
}

// Rocket splash on the rocket's own target (user, 2026-12-04; checked against Billa's datadump). The rocket explodes where it
// was on the tic before the move that would touch the target (P_TryMove fails, P_ExplodeMissile), so along its path it stops
// k = 0..19 units short of touching: the gap the splash uses (larger of x, y distance minus the target's radius,
// PIT_RadiusAttack) is 11 + k * cos(angle) for the rocket's radius 11. On the tic the target takes a walking step toward
// the rocket (1 in its step tics) the gap shrinks by its speed. Splash = 128 - gap, gap floored and never below 0.
// Approach: 'head-on' (along an axis, the datadump's model) or 'average' (0-45 degrees, every degree equally likely).
// Targets with MF2_NORADIUSDMG or MF2_BOSS (spider, cyberdemon) take none. Returns [[splash, probability], ...].
export const ROCKET = { radius: 11, speed: 20, splash: 128 };
// rocket: { radius, speed } of the missile (a WAD's DEHACKED can change them; STRG's 40mm is 12 and 30)
export function rocketSplash(monster, approach = 'average', rocket = ROCKET) {
  const R = { ...ROCKET, ...rocket };
  if ((monster.flags2 ?? []).some(f => f === 'MF2_NORADIUSDMG' || f === 'MF2_BOSS')) return [[0, 1]];
  const angles = approach === 'head-on' ? [0] : Array.from({ length: 46 }, (_, i) => i);
  const step = monster.speed ?? 0, every = monster.chaseTics > 0 ? monster.chaseTics : Infinity;
  const pStep = every === Infinity ? 0 : 1 / every;
  const d = new Map();
  const add = (s, p) => d.set(s, (d.get(s) ?? 0) + p);
  for (const deg of angles) {
    const c = Math.cos(deg * Math.PI / 180);
    for (let k = 0; k < R.speed; k++) {
      for (const [closed, p] of [[0, 1 - pStep], [step, pStep]]) {
        if (!p) continue;
        const gap = Math.max(0, Math.floor(R.radius + (k - closed) * c + 1e-9));
        add(Math.max(0, R.splash - gap), p / R.speed / angles.length);
      }
    }
  }
  return [...d].sort((a, b) => a[0] - b[0]);
}

// Splash on anything else near the blast (rocket layer 2): 128 - gap, gap = floor(max(|dx|, |dy|) - radius), never below 0
// (PIT_RadiusAttack), for a thing whose centre is `dist` units from the blast at `deg` degrees off an axis (0 = along an
// axis, 45 = diagonal, where the square reaches furthest). Needs sight from the blast; height is ignored (unless the map
// turns on 3D explosions); spider and cyberdemon take none.
export function neighbourSplash(monster, dist, deg = 0) {
  if ((monster.flags2 ?? []).some(f => f === 'MF2_NORADIUSDMG' || f === 'MF2_BOSS')) return 0;
  const a = deg * Math.PI / 180;
  const maxAxis = dist * Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a)));
  const gap = Math.max(0, Math.floor(maxAxis - monster.radius + 1e-9));
  return Math.max(0, ROCKET.splash - gap);
}

// average splash on a thing whose centre is anywhere within `within` units of the blast, every spot equally likely
export function averageNeighbourSplash(monster, within, steps = 240) {
  let sum = 0, weight = 0;
  for (let i = 0; i < steps; i++) {
    const r = (i + 0.5) / steps * within;
    for (let deg = 0; deg <= 45; deg++) { sum += r * neighbourSplash(monster, r, deg); weight += r; }
  }
  return sum / weight;
}

// per thing: reach (last distance with any splash) along an axis and on the diagonal, a table by distance, averages within
// packing distances, and for things with at most 128 health the distance along an axis inside which the splash alone kills
export const PACKING = [64, 96, 128, 160, 192];
export function neighbourTable(monster, health = monster.health) {
  const reach = deg => { let d = 0; while (neighbourSplash(monster, d + 1, deg) > 0) d++; return d; };
  const kill = health > 0 && health <= ROCKET.splash && neighbourSplash(monster, 0) >= health ? (() => {
    let d = 0; while (neighbourSplash(monster, d + 1) >= health) d++; return d; })() : null;
  return { radius: monster.radius, reachAxis: reach(0), reachDiagonal: reach(45),
    byDistance: Array.from({ length: 38 }, (_, i) => [i * 8, neighbourSplash(monster, i * 8), neighbourSplash(monster, i * 8, 45)]),
    averageWithin: Object.fromEntries(PACKING.map(p => [p, Math.round(averageNeighbourSplash(monster, p) * 10) / 10])),
    killedBySplashWithinAxis: kill };
}

// damage per rocket on its target: contact roll plus splash (independent), as [[damage, probability], ...]
// rocket: { radius, speed, damage } of the missile (Doom II: 11, 20, 20)
export function rocketDamage(monster, model, approach = 'average', rocket = { ...ROCKET, damage: 20 }) {
  const d = rocket.damage ?? 20;
  const contact = fromRolls(model === 'vanilla' ? RNDTABLE : BYTES, r => ((r % 8) + 1) * d);
  return [...convolve(contact, new Map(rocketSplash(monster, approach, rocket)))].sort((a, b) => a[0] - b[0]);
}
export const rocketsToKill = (monster, model, approach = 'average', opts = {}) =>
  killDistribution(rocketDamage(monster, model, approach, opts.rocket), monster.health, opts);

// attacks to kill a target of `health` with per-attack damage `dmg` ([[damage, probability], ...]), every attack hitting
export function killDistribution(dmg, health, { eps = 1e-12, maxAttacks = 10000 } = {}) {
  let alive = new Float64Array(health + 1);
  alive[health] = 1;
  const p = [];
  let mass = 1, mean = 0;
  for (let n = 1; n <= maxAttacks && mass > eps; n++) {
    const next = new Float64Array(health + 1);
    let killed = 0;
    for (let h = 1; h <= health; h++) {
      const a = alive[h];
      if (!a) continue;
      for (const [v, q] of dmg) { if (v >= h) killed += a * q; else next[h - v] += a * q; }
    }
    p.push(killed);
    mean += n * killed;
    mass -= killed;
    alive = next;
  }
  const first = p.findIndex(x => x > 0);
  let last = p.length - 1;
  while (last > first && p[last] < eps) last--;
  return { first: first + 1, p: p.slice(first, last + 1), mean };
}

// BFG spray facts from the source: tics from the ball touching to A_BFGSpray (its death frames; P_ExplodeMissile
// shortens the first by P_Random & 3, at least 1 tic, and P_MobjThinker already counts that frame down on the
// explosion tic, after the move: 1 less; so a range), tracer count, fan, range (A_BFGSpray: for i < 40, angle - ANG90/2 + ANG90/40 * i, P_AimLineAttack 16*64)
function bfgSpray(states, ball, body) {
  let s = ball.deathstate, t = 0, first = null;
  for (let i = 0; i < 16 && s && !NO_STATE.has(s) && states.get(s).action !== 'A_BFGSpray'; i++) {
    if (first === null) first = states.get(s).tics;
    t += states.get(s).tics; s = states.get(s).next;
  }
  const cut = first === null ? 0 : first - Math.max(1, first - 3);
  const tracers = Number(body.match(/for \(i=0 ; i<(\d+) ; i\+\+\)/)?.[1] ?? 40);
  const range = (body.match(/(\d+)\*(\d+)\*FRACUNIT/) ?? []).slice(1).reduce((a, b) => a * Number(b), 1);
  return { delayTics: { min: t - cut - 1, max: t - 1 }, tracers, fanDegrees: 90, range };
}

// One tracer's damage, 15 x ((P_Random & 7) + 1). Vanilla: 15 consecutive table entries from any of 256 starts;
// boom: 15 independent rolls. [[damage, probability], ...]
const sortD = d => [...d].sort((a, b) => a[0] - b[0]);
const tracerFrom = s => { let d = 0; for (let j = 0; j < 15; j++) d += (RNDTABLE[(s + j) & 255] & 7) + 1; return d; };
export function bfgTracer(model) {
  if (model === 'vanilla') return sortD(fromRolls(BYTES, tracerFrom));
  const one = fromRolls(BYTES, r => (r & 7) + 1);
  let d = one;
  for (let i = 1; i < 15; i++) d = convolve(d, one);
  return sortD(d);
}
// N tracers on one target in one spray. Vanilla: a walk through the table, 17 entries per tracer that hits (flash
// spawn, 15 damage, pain or death roll; reproduces the datadump's 40-tracer range 2628-2759); boom: independent.
export const BFG_TRACER_STRIDE = 17;
const tracersCache = new Map();
export function bfgTracers(n, model) {
  const key = `${model}:${n}`;
  if (tracersCache.has(key)) return tracersCache.get(key);
  let d;
  if (n === 0) d = [[0, 1]];
  else if (model === 'vanilla') d = sortD(fromRolls(BYTES, s => { let t = 0; for (let k = 0; k < n; k++) t += tracerFrom(s + k * BFG_TRACER_STRIDE); return t; }));
  else d = sortD(convolve(new Map(bfgTracers(n - 1, model)), new Map(bfgTracer(model))));
  tracersCache.set(key, d);
  return d;
}
// the datadump's tracers-to-kill: every tracer an independent draw
export const bfgTracersToKill = (monster, model) => killDistribution(bfgTracer(model), monster.health);
// full shots (ball + 40 tracers on the one target) to kill, shots independent: the datadump's "full bfg shot"
// ball: the BFG ball's missile damage (Doom II 100; a WAD's DEHACKED can change it)
const ballRoll = (model, ball = 100) => fromRolls(model === 'vanilla' ? RNDTABLE : BYTES, r => ((r % 8) + 1) * ball);
export const bfgFullShots = (monster, model, ball = 100) =>
  killDistribution(sortD(convolve(ballRoll(model, ball), new Map(bfgTracers(40, model)))), monster.health);
// chance one shot kills: n tracers on it, with or without the ball hitting it
export function bfgKillChance(monster, model, n, ball = true, ballDamage = 100) {
  const t = new Map(bfgTracers(n, model));
  const d = ball ? convolve(ballRoll(model, ballDamage), t) : t;
  let p = 0;
  for (const [v, q] of d) if (v >= monster.health) p += q;
  return Math.min(1, p);
}
// expected tracers on a target `distance` from the player (where the player stands when the spray fires), centred in
// the fan: the tracer must cross the target's bounding-box diagonal, so its half-width seen from the player is the
// radius along an axis ('axis') and 4/pi of it averaged over view angles ('average'); 2.25 degrees per tracer, at most
// 40; none past the 1024 range. Height (autoaim) and things in front are not modelled.
export function bfgTracersOn(monster, distance, view = 'average', range = 1024) {
  if (distance - monster.radius > range) return 0;
  const w = monster.radius * (view === 'axis' ? 1 : 4 / Math.PI);
  const deg = 2 * Math.atan2(w, distance) * 180 / Math.PI;
  return Math.min(40, Math.round(deg / 2.25 * 100) / 100);
}
export const BFG_DISTANCES = [64, 128, 192, 256, 384, 512, 768, 1024];
export function bfgByDistance(monster, model, ballDamage = 100) {
  const ballMean = fromRollsMean(model === 'vanilla' ? RNDTABLE : BYTES, r => ((r % 8) + 1) * ballDamage);
  const tracerMean = bfgTracer(model).reduce((a, [v, p]) => a + v * p, 0);
  const mix = (n, ball) => { const lo = Math.floor(n), f = n - lo;
    return (1 - f) * bfgKillChance(monster, model, lo, ball, ballDamage) + (f ? f * bfgKillChance(monster, model, lo + 1, ball, ballDamage) : 0); };
  return BFG_DISTANCES.map(distance => {
    const tracers = bfgTracersOn(monster, distance);
    return { distance, tracers, meanDamageWithBall: round(ballMean + tracers * tracerMean), meanDamageTracersOnly: round(tracers * tracerMean),
      killWithBall: round(mix(tracers, true)), killTracersOnly: round(mix(tracers, false)) };
  });
}
const fromRollsMean = (rolls, fn) => rolls.reduce((a, r) => a + fn(r), 0) / rolls.length;

// Everything for data/game/doom2/: weapons, monsters, damage (per model, weapon), kills (per model, weapon, monster)
export function buildGameData(eng = readEngine()) {
  const weapons = weaponTiming(eng), monsters = monsterFacts(eng);
  const targets = Object.entries(monsters.monsters).filter(([, m]) => m.countKill || m.mobj === 'MT_SKULL');
  const stats = values => ({ min: values[0][0], max: values.at(-1)[0], mean: round(values.reduce((s, [v, p]) => s + v * p, 0)) });
  // each weapon's damage follows its (possibly patched) entry: action, pellets, its missile's numbers
  const W = weapons.weapons, entryOf = id => W[id] ?? null;
  const rp = W.rocket?.projectile, rocket = rp ? { radius: rp.radius, speed: rp.speed, damage: rp.damage } : undefined;
  const ball = W.bfg?.projectile?.damage ?? 100;
  const damage = Object.fromEntries(MODELS.map(model => [model, Object.fromEntries(WEAPON_IDS.map(id => {
    const d = damageDistribution(id, model, entryOf(id));
    const out = { ...d, values: d.values.map(([v, q]) => [v, round(q)]) };
    // rocket: `values` is the contact roll only; the splash on the target depends on the monster (rocketSplash)
    if (id === 'rocket') return [id, { contact: out, splashOnTarget: Object.fromEntries(targets.map(([name, m]) =>
      [name, { headOn: stats(rocketSplash(m, 'head-on', rocket)), average: stats(rocketSplash(m, 'average', rocket)) }])),
      neighbours: { ...Object.fromEntries(targets.map(([name, m]) => [name, neighbourTable(m)])),
        player: neighbourTable({ radius: num(engineModel(eng).mobjs.get('MT_PLAYER').radius) }, 100) } }];
    if (id === 'bfg') {
      const forty = bfgTracers(40, model);
      return [id, { ball: out, tracer: { ...stats(bfgTracer(model)), values: bfgTracer(model).map(([v, q]) => [v, round(q)]) },
        fortyTracers: stats(forty) }];
    }
    return [id, out];
  }))]));
  const kills = Object.fromEntries(MODELS.map(model => [model, Object.fromEntries(WEAPON_IDS.map(id => [id,
    Object.fromEntries(targets.map(([name, m]) => {
      const k = id === 'rocket' ? rocketsToKill(m, model, 'average', { rocket })
        : id === 'bfg' ? bfgFullShots(m, model, ball) : attacksToKill(id, m.health, model, { entry: entryOf(id) });
      const entry = { health: m.health, mean: round(k.mean), first: k.first, p: k.p.map(round) };
      if (id === 'rocket') entry.meanHeadOn = round(rocketsToKill(m, model, 'head-on', { rocket }).mean);
      if (id === 'bfg') Object.assign(entry, { balls: round(attacksToKill('bfg', m.health, model, { entry: entryOf('bfg') }).mean),
        tracersIndependent: round(bfgTracersToKill(m, model).mean), byDistance: bfgByDistance(m, model, ball) });
      return [name, entry];
    }))]))]));
  return { weapons, monsters, damage, kills };
}
const round = x => Math.round(x * 1e9) / 1e9;
