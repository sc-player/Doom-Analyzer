// Thing classification on top of the (DEH-patched) mobjinfo table.

const KEYS = { 5: 'blue', 40: 'blue', 6: 'yellow', 39: 'yellow', 13: 'red', 38: 'red' };
const WEAPONS = new Set([2001, 2002, 2003, 2004, 2005, 2006, 82]);
const AMMO = new Set([2007, 2008, 2010, 2046, 2047, 2048, 2049, 17, 8]);
const HEALTH = new Set([2011, 2012, 2013, 2014, 83]);
const ARMOR = new Set([2015, 2018, 2019]);
const POWERUPS = new Set([2022, 2023, 2024, 2025, 2026, 2045]);
const MARKERS = { 1: 'Player 1 start', 2: 'Player 2 start', 3: 'Player 3 start', 4: 'Player 4 start',
  11: 'Deathmatch start', 14: 'Teleport destination', 87: 'Boss spawn target', 89: 'Boss spawner' };

const FRIENDLY = {
  MT_POSSESSED: 'Zombieman', MT_SHOTGUY: 'Shotgun guy', MT_VILE: 'Arch-vile', MT_UNDEAD: 'Revenant',
  MT_FATSO: 'Mancubus', MT_CHAINGUY: 'Chaingunner', MT_TROOP: 'Imp', MT_SERGEANT: 'Demon',
  MT_SHADOWS: 'Spectre', MT_HEAD: 'Cacodemon', MT_BRUISER: 'Baron of Hell', MT_KNIGHT: 'Hell knight',
  MT_SKULL: 'Lost soul', MT_SPIDER: 'Spider Mastermind', MT_BABY: 'Arachnotron',
  MT_CYBORG: 'Cyberdemon', MT_PAIN: 'Pain elemental', MT_WOLFSS: 'Wolfenstein SS',
  MT_KEEN: 'Commander Keen', MT_BOSSBRAIN: 'Boss brain', MT_BARREL: 'Barrel', MT_DOGS: 'Dog',
  MT_MISC0: 'Green armor', MT_MISC1: 'Blue armor', MT_MISC2: 'Health bonus', MT_MISC3: 'Armor bonus',
  MT_MISC4: 'Blue keycard', MT_MISC5: 'Red keycard', MT_MISC6: 'Yellow keycard',
  MT_MISC7: 'Yellow skull key', MT_MISC8: 'Red skull key', MT_MISC9: 'Blue skull key',
  MT_MISC10: 'Stimpack', MT_MISC11: 'Medikit', MT_MISC12: 'Soulsphere', MT_INV: 'Invulnerability',
  MT_MISC13: 'Berserk', MT_INS: 'Partial invisibility', MT_MISC14: 'Radiation suit',
  MT_MISC15: 'Computer map', MT_MISC16: 'Light amplification', MT_MEGA: 'Megasphere',
  MT_CLIP: 'Clip', MT_MISC17: 'Box of bullets', MT_MISC18: 'Rocket', MT_MISC19: 'Box of rockets',
  MT_MISC20: 'Cell', MT_MISC21: 'Cell pack', MT_MISC22: 'Shells', MT_MISC23: 'Box of shells',
  MT_MISC24: 'Backpack', MT_MISC25: 'BFG9000', MT_CHAINGUN: 'Chaingun', MT_MISC26: 'Chainsaw',
  MT_MISC27: 'Rocket launcher', MT_MISC28: 'Plasma rifle', MT_SHOTGUN: 'Shotgun',
  MT_SUPERSHOTGUN: 'Super shotgun', MT_TELEPORTMAN: 'Teleport destination',
};

// Labels the DeHackEd editors give every slot by default; seeing one of these in a patch is
// not an author rename, so the normal name is used instead.
const DEH_DEFAULT_LABELS = new Set(['player', 'trooper', 'sargeant', 'sergeant', 'archvile',
  'archvile attack', 'revenant', 'revenant fireball', 'revenant fireball trail', 'mancubus',
  'mancubus fireball', 'chaingun sargeant', 'chaingun sergeant', 'imp', 'demon', 'spectre',
  'cacodemon', 'baron of hell', 'baron fireball', 'hell knight', 'lost soul', 'spiderdemon',
  'spider mastermind', 'arachnotron', 'cyberdemon', 'pain elemental', 'wolf ss', 'ss nazi',
  'commander keen', 'big brain', 'boss brain', 'demon spawner', 'demon spawn spot',
  'demon spawn cube', 'demon spawn fire', 'barrel', 'imp fireball', 'caco fireball',
  'rocket in flight', 'plasma projectile', 'bfg projectile', 'arachnotron projectile',
  'bullet puff', 'blood splat', 'teleport flash', 'item respawn fog', 'teleport exit',
  'bfg impact']);

export function buildThingTable(entries, engineFlags) {
  const F = engineFlags;
  const byDoomednum = new Map();
  for (const [num, name] of Object.entries(MARKERS)) {
    byDoomednum.set(Number(num), { doomednum: Number(num), mtIndex: null, mt: null, name,
      vanillaName: name, category: 'marker', key: null, countKill: false, countItem: false });
  }
  entries.forEach((e, index) => {
    if (e.doomednum <= 0) return;
    const has = f => (e.flags & F[f]) !== 0n;
    let category;
    if (MARKERS[e.doomednum]) category = 'marker';
    else if (has('MF_COUNTKILL')) category = 'monster';
    else if (has('MF_SPECIAL')) {
      category = KEYS[e.doomednum] ? 'key' : WEAPONS.has(e.doomednum) ? 'weapon'
        : AMMO.has(e.doomednum) ? 'ammo' : HEALTH.has(e.doomednum) ? 'health'
        : ARMOR.has(e.doomednum) ? 'armor' : POWERUPS.has(e.doomednum) ? 'powerup' : 'pickup';
    } else if (e.doomednum === 2035) category = 'barrel';
    else if (has('MF_SHOOTABLE')) category = 'monster_uncounted';
    else if (has('MF_SOLID')) category = 'obstacle';
    else category = 'decoration';

    const vanillaName = FRIENDLY[e.mt] || e.mt.replace(/^MT_/, '');
    const renamed = e.dehName && !DEH_DEFAULT_LABELS.has(e.dehName.toLowerCase());
    byDoomednum.set(e.doomednum, {
      doomednum: e.doomednum, mtIndex: index, mt: e.mt,
      name: MARKERS[e.doomednum] || (renamed ? e.dehName : vanillaName),
      vanillaName, category, key: KEYS[e.doomednum] || null,
      health: e.health, speed: e.speed, radius: e.radius, height: e.height,
      countKill: has('MF_COUNTKILL'), countItem: has('MF_COUNTITEM'),
      sprite: e.sprite, dehModified: e.dehModified,
    });
  });
  return byDoomednum;
}
