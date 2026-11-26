#!/usr/bin/env node
// Pipeline step 0: one-time map preparation.
//
//   node scripts/prepare-map.mjs --iwad DOOM2.WAD --pwad STRG.wad --map MAP04 \
//     [--wad-dir <dir>] [--skill 4] [--out data/strg/strg04/map] [--trace trace.csv]
//
// Writes map.json (geometry), things.json, lines.json, sectors.json and validation.json.
// --trace: a dsda-doom -trace CSV of a run on this map, cross-checked against the map data.
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname, resolve, basename, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { readWad, findMap, parseDoomMap, buildSectorLocator, spawnsOnSkill, LINE_FLAGS } from './lib/wad/wad.mjs';
import { readMobjInfo, readSpriteNames } from './lib/wad/engine-info.mjs';
import { parseDehacked, applyDehacked } from './lib/wad/dehacked.mjs';
import { buildThingTable } from './lib/wad/things.mjs';
import { describeSpecial, usesTag } from './lib/wad/linespecials.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..');
const SRC = join(repo, 'dsda-doom', 'prboom2', 'src');
const DEFAULT_WAD_DIR = 'C:\\Users\\phili\\source\\repos\\dsda-doom\\build\\Release\\wads';

const { values: args } = parseArgs({
  options: {
    iwad: { type: 'string', default: 'DOOM2.WAD' },
    pwad: { type: 'string', multiple: true, default: [] },
    deh: { type: 'string', multiple: true, default: [] },
    map: { type: 'string' },
    'wad-dir': { type: 'string', default: DEFAULT_WAD_DIR },
    skill: { type: 'string', default: '4' },
    out: { type: 'string' },
    trace: { type: 'string' },
  },
});
if (!args.map) { console.error('--map is required'); process.exit(2); }

// data/<wad>/<wad><map#>/map — wad = last PWAD's base name (or the IWAD's), lowercase
const wadKey = basename(args.pwad.at(-1) || args.iwad, extname(args.pwad.at(-1) || args.iwad)).toLowerCase();
const wadDataDir = join(repo, 'data', wadKey);

function resolveFile(name) {
  if (existsSync(name)) return resolve(name);
  for (const dir of [join(wadDataDir, 'wads'), args['wad-dir']]) {
    if (!existsSync(dir)) continue;
    const hit = readdirSync(dir).find(f => f.toLowerCase() === basename(name).toLowerCase());
    if (hit) return join(dir, hit);
  }
  throw new Error(`not found: ${name} (looked in cwd, ${join(wadDataDir, 'wads')}, ${args['wad-dir']})`);
}

const skill = Number(args.skill);
const wads = [args.iwad, ...args.pwad].map(f => readWad(resolveFile(f)));
const map = findMap(wads, args.map);
const geo = parseDoomMap(map);
const mapName = args.map.toUpperCase();
const mapNum = /^MAP(\d+)$/.test(mapName) ? mapName.slice(3) : mapName.toLowerCase();
const outDir = resolve(args.out || join(wadDataDir, `${wadKey}${mapNum}`, 'map'));
mkdirSync(outDir, { recursive: true });

// wad.json: which files make up this WAD set (IWAD by path + SHA1, PWADs copied under wads/)
mkdirSync(wadDataDir, { recursive: true });
writeFileSync(join(wadDataDir, 'wad.json'), JSON.stringify({
  wad: wadKey,
  iwad: { file: wads[0].file, path: wads[0].path, sha1: wads[0].sha1 },
  pwads: wads.slice(1).map(w => ({ file: w.file, path: w.path, sha1: w.sha1 })),
  dehacked: wads.filter(w => w.find('DEHACKED')).map(w => `${w.file}:DEHACKED`),
}, null, 1));

// ---- thing definitions: engine defaults + DEHACKED (lumps in load order, then --deh files)
const engine = readMobjInfo(SRC);
const spriteNames = readSpriteNames(SRC);
let entries = engine.entries;
const dehSources = [];
for (const wad of wads) {
  const lump = wad.find('DEHACKED');
  if (lump) dehSources.push({ from: `${wad.file}:DEHACKED`, text: wad.text(lump) });
}
for (const f of args.deh) dehSources.push({ from: basename(f), text: readFileSync(resolveFile(f), 'latin1') });
for (const d of dehSources) {
  entries = applyDehacked({ ...engine, entries }, parseDehacked(d.text), spriteNames);
}
const thingTable = buildThingTable(entries, engine.flags);

// ---- annotate things
const sectorAt = buildSectorLocator(map, geo);
const things = geo.things.map(t => {
  const def = thingTable.get(t.type);
  return {
    id: t.id, x: t.x, y: t.y, angle: t.angle, type: t.type, flags: t.flags,
    name: def ? def.name : `Unknown type ${t.type}`,
    category: def ? def.category : 'unknown',
    mtIndex: def ? def.mtIndex : null,
    spawns: spawnsOnSkill(t, skill),
    ambush: !!(t.flags & 8),
    countKill: !!def?.countKill, countItem: !!def?.countItem,
    key: def?.key || null,
    sector: sectorAt(t.x, t.y),
  };
});

// ---- annotate sectors
const sectorsByTag = new Map();
for (const s of geo.sectors) {
  if (!s.tag) continue;
  if (!sectorsByTag.has(s.tag)) sectorsByTag.set(s.tag, []);
  sectorsByTag.get(s.tag).push(s.id);
}
const sectors = geo.sectors.map(s => ({
  ...s,
  secret: s.special === 9,
  damaging: [4, 5, 7, 11, 16].includes(s.special),
}));

// ---- annotate special lines
const teleDestBySector = new Map();
for (const t of things) if (t.type === 14) teleDestBySector.set(t.sector, t);
const lines = geo.lines.filter(l => l.special).map(l => {
  const def = describeSpecial(l.special);
  const tagged = usesTag(def) ? (sectorsByTag.get(l.tag) || []) : [];
  const out = {
    id: l.id, special: l.special, tag: l.tag,
    trigger: def.trigger, category: def.category, action: def.action,
    key: def.key || null, monstersOnly: !!def.monstersOnly,
    frontSector: l.frontSector, backSector: l.backSector,
    secretLine: !!(l.flags & LINE_FLAGS.SECRET),
    affects: def.trigger.startsWith('D') ? (l.backSector != null ? [l.backSector] : []) : tagged,
    v1: geo.vertices[l.v1], v2: geo.vertices[l.v2],
  };
  if (def.category === 'teleport') {
    const dest = tagged.map(s => teleDestBySector.get(s)).find(Boolean);
    out.destination = dest ? { x: dest.x, y: dest.y, sector: dest.sector } : null;
  }
  return out;
});

// ---- stats + validation
const uv = things.filter(t => t.spawns);
const stats = {
  map: mapName, source: map.wad.file, format: map.format, skill,
  vertices: geo.vertices.length, lines: geo.lines.length, sectors: geo.sectors.length,
  things: geo.things.length, thingsOnSkill: uv.length,
  totalKills: uv.filter(t => t.countKill).length,
  totalItems: uv.filter(t => t.countItem).length,
  totalSecrets: sectors.filter(s => s.secret).length,
  specialLines: lines.length,
  dehacked: dehSources.map(d => d.from),
  unknownThingTypes: [...new Set(things.filter(t => t.category === 'unknown').map(t => t.type))],
  unknownSpecials: [...new Set(lines.filter(l => l.category === 'unknown').map(l => l.special))],
  thingsWithoutSector: things.filter(t => t.sector == null).length,
};
const monstersByName = {};
for (const t of uv.filter(t => t.category === 'monster')) monstersByName[t.name] = (monstersByName[t.name] || 0) + 1;
stats.monsters = Object.fromEntries(Object.entries(monstersByName).sort((a, b) => b[1] - a[1]));

const validation = { stats, checks: [] };
const check = (name, ok, detail) => validation.checks.push({ name, ok, detail });

if (args.trace) {
  const rows = readFileSync(resolve(args.trace), 'latin1').split(/\r?\n/).filter(Boolean);
  const header = rows.shift().split(',');
  const col = Object.fromEntries(header.map((h, i) => [h, i]));
  const ev = rows.map(r => {
    const f = r.split(',');
    const detail = Object.fromEntries((f[col.detail] || '').split(';').filter(Boolean).map(kv => kv.split('=')));
    return { tic: +f[col.tic], type: f[col.type], sector: +f[col.sector], kills: +f[col.kills],
      items: +f[col.items], secrets: +f[col.secrets], detail };
  });
  const last = ev.at(-1);
  check('trace kills == map UV kill total', last.kills === stats.totalKills, `${last.kills} vs ${stats.totalKills}`);
  check('trace secrets <= map secret total', last.secrets <= stats.totalSecrets, `${last.secrets} vs ${stats.totalSecrets}`);

  const lineById = new Map(geo.lines.map(l => [l.id, l]));
  const lineEvents = ev.filter(e => e.type.startsWith('line_'));
  const badLines = lineEvents.filter(e => lineById.get(+e.detail.line)?.special !== +e.detail.special ||
    lineById.get(+e.detail.line)?.tag !== +e.detail.tag);
  check('every traced line exists with same special+tag', badLines.length === 0,
    `${lineEvents.length} line events, ${badLines.length} mismatches`);

  // kills by engine type vs monsters placed on the map
  const placedByMt = {};
  for (const t of uv.filter(t => t.countKill)) placedByMt[t.mtIndex] = (placedByMt[t.mtIndex] || 0) + 1;
  const killedByMt = {};
  for (const e of ev.filter(e => e.type === 'kill')) killedByMt[e.detail.type] = (killedByMt[e.detail.type] || 0) + 1;
  const killMismatch = Object.keys({ ...placedByMt, ...killedByMt })
    .filter(mt => (placedByMt[mt] || 0) !== (killedByMt[mt] || 0))
    .map(mt => `${entries[mt]?.mt}: placed ${placedByMt[mt] || 0}, killed ${killedByMt[mt] || 0}`);
  check('kills per monster type match placed monsters', killMismatch.length === 0, killMismatch.join('; ') || 'all match');

  // secrets entered: trace sector == map secret sector
  const secretEvents = ev.filter(e => e.type === 'secret');
  const notSecret = secretEvents.filter(e => !sectors[e.sector]?.secret);
  check('traced secret events happen in secret sectors', notSecret.length === 0,
    secretEvents.map(e => `tic ${e.tic} sector ${e.sector}`).join(', '));

  // pickups: each matches a placed thing, or is a monster drop (clip / shotgun / chaingun)
  const pickupEvents = ev.filter(e => e.type === 'pickup');
  const placedAt = new Set(things.filter(t => t.spawns).map(t => `${t.x},${t.y}`));
  const dropTypes = new Set(['MT_CLIP', 'MT_SHOTGUN', 'MT_CHAINGUN'].map(mt => String(entries.findIndex(e => e.mt === mt))));
  const unplaced = pickupEvents.filter(e => !placedAt.has(`${e.detail.tx},${e.detail.ty}`));
  const drops = unplaced.filter(e => dropTypes.has(e.detail.type));
  const unexplained = unplaced.filter(e => !dropTypes.has(e.detail.type));
  check('traced pickups match placed things or monster drops', unexplained.length === 0,
    `${pickupEvents.length} pickups: ${pickupEvents.length - unplaced.length} placed, ${drops.length} drops, ` +
    `${unexplained.length} unexplained${unexplained.length ? ' (' + unexplained.map(e => e.detail.thing).join(',') + ')' : ''}`);
}
check('no unknown thing types', stats.unknownThingTypes.length === 0, stats.unknownThingTypes.join(', ') || 'none');
check('no unknown line specials', stats.unknownSpecials.length === 0, stats.unknownSpecials.join(', ') || 'none');
check('every thing located in a sector', stats.thingsWithoutSector === 0, `${stats.thingsWithoutSector} unlocated`);

const write = (f, o) => writeFileSync(join(outDir, f), JSON.stringify(o, null, 1));
write('map.json', { map: mapName, source: map.wad.file, sha1: map.wad.sha1, vertices: geo.vertices,
  lines: geo.lines, sectors: geo.sectors, sides: geo.sides });
write('things.json', things);
write('lines.json', lines);
write('sectors.json', sectors);
write('validation.json', validation);

console.log(`${mapName} (${map.wad.file}, ${map.format}) → ${outDir}`);
console.log(`  ${stats.lines} lines, ${stats.sectors} sectors, ${stats.thingsOnSkill}/${stats.things} things on skill ${skill}`);
console.log(`  kills ${stats.totalKills}, items ${stats.totalItems}, secrets ${stats.totalSecrets}, special lines ${stats.specialLines}`);
console.log(`  DEHACKED: ${stats.dehacked.join(', ') || 'none'}`);
console.log('  monsters:', Object.entries(stats.monsters).map(([n, c]) => `${n} ${c}`).join(', '));
for (const c of validation.checks) console.log(`  [${c.ok ? 'ok' : 'FAIL'}] ${c.name} — ${c.detail}`);
