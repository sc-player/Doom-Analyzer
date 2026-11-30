// Readable thing names for query output (BL15). The fork's trace logs things by sprite (kill, pickup, damage source and
// inflictor, death killer); kill and pickup rows also carry the mobj type index (= things.json mtIndex). Names come from
// the map's own thing data (things.json, built from the engine table plus the WAD's DEHACKED, so renames show), with
// vanilla Doom / Doom II names as the fallback. Pure: data in, names out.

// Vanilla mobj type index -> MT name (checked against the engine source in the unit tests) and its name.
export const VANILLA_MT = {
  1: 'MT_POSSESSED', 2: 'MT_SHOTGUY', 3: 'MT_VILE', 5: 'MT_UNDEAD', 8: 'MT_FATSO', 10: 'MT_CHAINGUY', 11: 'MT_TROOP',
  12: 'MT_SERGEANT', 13: 'MT_SHADOWS', 14: 'MT_HEAD', 15: 'MT_BRUISER', 17: 'MT_KNIGHT', 18: 'MT_SKULL', 19: 'MT_SPIDER',
  20: 'MT_BABY', 21: 'MT_CYBORG', 22: 'MT_PAIN', 23: 'MT_WOLFSS', 24: 'MT_KEEN', 25: 'MT_BOSSBRAIN', 30: 'MT_BARREL',
};
export const VANILLA_TYPE_NAMES = {
  1: 'zombieman', 2: 'shotgun guy', 3: 'arch-vile', 5: 'revenant', 8: 'mancubus', 10: 'chaingunner', 11: 'imp',
  12: 'demon', 13: 'spectre', 14: 'cacodemon', 15: 'baron of hell', 17: 'hell knight', 18: 'lost soul',
  19: 'spider mastermind', 20: 'arachnotron', 21: 'cyberdemon', 22: 'pain elemental', 23: 'wolfenstein ss',
  24: 'commander keen', 25: 'boss brain', 30: 'barrel',
};
// Vanilla sprite -> name: monsters (spawn sprites; SARG is the demon's and the spectre's) and the projectiles and
// explosions that show up as damage inflictors.
export const VANILLA_SPRITE_NAMES = {
  POSS: 'zombieman', SPOS: 'shotgun guy', VILE: 'arch-vile', SKEL: 'revenant', FATT: 'mancubus', CPOS: 'chaingunner',
  TROO: 'imp', SARG: 'demon', HEAD: 'cacodemon', BOSS: 'baron of hell', BOS2: 'hell knight', SKUL: 'lost soul',
  SPID: 'spider mastermind', BSPI: 'arachnotron', CYBR: 'cyberdemon', PAIN: 'pain elemental', SSWV: 'wolfenstein ss',
  KEEN: 'commander keen', BBRN: 'boss brain', BAR1: 'barrel',
  BAL1: 'imp fireball', BAL2: 'cacodemon fireball', BAL7: 'baron fireball', FATB: 'revenant rocket',
  MANF: 'mancubus fireball', APLS: 'arachnotron plasma', FIRE: 'arch-vile fire', MISL: 'rocket', PLSS: 'plasma',
  BFS1: 'bfg ball', BEXP: 'barrel explosion', BOSF: 'spawn cube',
};
// trace values that are not things: the player's own attack (e.g. a rocket splash) and the environment (no source)
const SPECIAL = { player: 'own attack', none: 'environment' };

// things: things.json rows ({ name, mtIndex }); events: trace events (kill and pickup rows pair a sprite with a type
// index).
// -> { type(index, sprite?) -> name, sprite(code) -> name }. A sprite several types share (STRG's spectrocaco uses
// the cacodemon sprite) lists their names joined with ' or ', in type order. Unknown values come back as given.
export function thingNamer({ things = [], events = [] } = {}) {
  const typeNames = new Map();
  for (const t of things) {
    if (t?.mtIndex == null || !t.name || typeNames.has(Number(t.mtIndex))) continue;
    typeNames.set(Number(t.mtIndex), String(t.name).toLowerCase());
  }
  const spriteTypes = new Map();
  for (const e of events) {
    if ((e?.type !== 'kill' && e?.type !== 'pickup') || !e.detail?.thing || e.detail.type == null || e.detail.type === '') continue;
    if (!spriteTypes.has(e.detail.thing)) spriteTypes.set(e.detail.thing, new Set());
    spriteTypes.get(e.detail.thing).add(Number(e.detail.type));
  }
  const nameOfType = i => typeNames.get(i) ?? VANILLA_TYPE_NAMES[i] ?? null;
  const sprite = code => {
    if (code == null || code === '') return '';
    if (SPECIAL[code]) return SPECIAL[code];
    const types = spriteTypes.get(code);
    if (types) {
      const names = [...new Set([...types].sort((a, b) => a - b).map(nameOfType).filter(Boolean))];
      if (names.length) return names.join(' or ');
    }
    return VANILLA_SPRITE_NAMES[code] ?? code;
  };
  const type = (index, spriteCode) => {
    const i = index == null || index === '' ? NaN : Number(index);
    return (Number.isInteger(i) ? nameOfType(i) : null) ?? (spriteCode ? sprite(spriteCode) : String(index ?? ''));
  };
  return { type, sprite };
}
