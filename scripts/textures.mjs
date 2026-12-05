// Texture review (user, 2026-12-05: textures are judged from their pictures, names only a hint).
//   node scripts/textures.mjs <map path> [--out dir] [--per 24]   e.g. strg/strg04
// Lists the wall textures (region outlines) and flats (floors, ceilings) a map's playable regions use, largest area
// first, and draws them as numbered contact sheets (PNG) for review. Each line of the legend: number, kind, name, share
// of the map's outline wall (or flat) area, where its art comes from (a PWAD replacing a stock name is flagged), and its
// current class: from data/runs/<wad>/textures.json (the review's labels) or the name keywords (a hint only).
// Reads data/runs/<wad>/wad.json (the WAD stack, read-only) and the map's map/map.json and map/region-map.json.
// Writes only the sheets (default output/textures/<wad>/<map folder>-<n>.png).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { getConfig } from './lib/config.mjs';
import { readWad } from './lib/wad/wad.mjs';
import { wadGraphics } from './lib/wad/graphics.mjs';
import { outlineWalls, sectorAreas, textureClass } from './lib/textures.mjs';
import { contactSheet } from './lib/texsheet.mjs';
import { encodePng } from './lib/png.mjs';

const fail = msg => { console.error(msg); process.exit(1); };
const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');

// the WAD stack of a WAD key (data/runs/<wad>/wad.json): IWAD first, then the PWADs in load order
export function wadStack(wad) {
  const { runsDir, wadDir } = getConfig();
  const manifest = join(runsDir, wad, 'wad.json');
  if (!existsSync(manifest)) fail(`no ${manifest}: prepare a map of ${wad} first (node scripts/prepare-map.mjs)`);
  const m = JSON.parse(readFileSync(manifest, 'utf8'));
  return [m.iwad, ...(m.pwads ?? [])].map(p => {
    const path = [p.path, join(runsDir, wad, 'wads', p.file), join(wadDir, p.file)].find(x => x && existsSync(x));
    if (!path) fail(`${wad}: cannot find ${p.file}`);
    return readWad(path);
  });
}

// texture areas over the playable regions: { walls: Map(name -> outline area), flats: Map(name -> floor + ceiling area) }
export function usedTextures(map, regionMap) {
  const walls = new Map(), flats = new Map();
  const areas = sectorAreas(map);
  for (const r of regionMap.regions) {
    const sectors = new Set(r.sectors ?? []);
    outlineWalls(map, sectors, (t, a) => { if (t && t !== '-') walls.set(t.toUpperCase(), (walls.get(t.toUpperCase()) ?? 0) + a); });
  }
  const playable = new Set(regionMap.regions.flatMap(r => r.sectors ?? []));
  for (const id of playable) {
    const s = map.sectors[id], a = areas[id] ?? 0;
    for (const t of [s.floorTex, s.ceilingTex]) flats.set(t.toUpperCase(), (flats.get(t.toUpperCase()) ?? 0) + a);
  }
  return { walls, flats };
}

function main() {
  const { values: o, positionals: [mapPath] } = parseArgs({ allowPositionals: true, options: {
    out: { type: 'string' }, per: { type: 'string', default: '24' } } });
  if (!mapPath) fail('usage: node scripts/textures.mjs <map path> [--out dir] [--per 24]   (e.g. strg/strg04)');
  const parts = mapPath.split(/[\\/]+/).filter(Boolean);
  const dir = join(getConfig().runsDir, ...parts);
  const need = f => { const p = join(dir, 'map', f); if (!existsSync(p)) fail(`no ${p}: run prepare-map and regions first`); return JSON.parse(readFileSync(p, 'utf8')); };
  const map = need('map.json'), rm = need('region-map.json');
  const g = wadGraphics(wadStack(parts[0]));
  const tj = join(getConfig().runsDir, parts[0], 'textures.json');
  const names = existsSync(tj) ? JSON.parse(readFileSync(tj, 'utf8')) : null;
  const { walls, flats } = usedTextures(map, rm);
  const total = m => [...m.values()].reduce((a, b) => a + b, 0);
  const list = [
    ...[...walls].sort((a, b) => b[1] - a[1]).map(([name, a]) => ({ kind: 'wall', name, share: a / total(walls), picture: g.texture(name) })),
    ...[...flats].filter(([n]) => !/^F_SKY/.test(n)).sort((a, b) => b[1] - a[1])
      .map(([name, a]) => ({ kind: 'flat', name, share: a / total(flats), picture: (f => f && { width: 64, height: 64, pixels: Int16Array.from(f) })(g.flat(name)) })),
  ].map((x, i) => ({ ...x, n: i + 1 }));
  const outDir = o.out ?? join(REPO, 'output', 'textures', parts[0]);
  mkdirSync(outDir, { recursive: true });
  const per = Number(o.per) || 24;
  for (let k = 0; k * per < list.length; k++) {
    const s = contactSheet(list.slice(k * per, (k + 1) * per), g.rgb);
    const p = join(outDir, `${parts.at(-1)}-${k + 1}.png`);
    writeFileSync(p, encodePng(s.width, s.height, s.rgb));
    console.log(`sheet ${k + 1}: ${p}`);
  }
  for (const x of list) {
    const orig = g.origin(x.kind === 'wall' ? 'texture' : 'flat', x.name);
    const own = names && Object.entries(names).find(([k]) => k.toUpperCase() === x.name)?.[1];
    const c = textureClass(x.name, names);
    const cls = own ? `reviewed: ${typeof own === 'string' ? own : JSON.stringify(own)}` : `name hint: ${c.material}${c.liquid ? ' ' + c.liquid : ''}`;
    console.log(`${String(x.n).padStart(3)}  ${x.kind}  ${x.name.padEnd(9)} ${(x.share * 100).toFixed(1).padStart(5)}%  ${orig ? orig.wad + (orig.replaced ? ' (replaces the stock one)' : '') : 'missing'}  ${cls}`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
