// Texture context (user, 2026-12-05: "go off its name for now, if anything wrong comes up we can revisit it"). Each wall
// texture and flat gets a rough class from its name; a region's context sums its sectors' walls (by visible area),
// floors (by area), sky ceilings and heights into shares and a short label. Pure: map.json data in, data out.
// Fallback if names mislead on some WAD: classify by appearance (decode the WAD's graphics), see memory notes.

// name keyword -> material, first match wins (trim: steps, door tracks, lights; not counted in material shares)
const MATERIALS = [
  ['trim', /^(STEP|DOORSTOP|DOORTRAK|LITE|TLITE|EXITSIGN|SW[12])/],
  ['flesh', /(SKIN|^SK_|FLESH|GORE|SP_FACE|MARBFAC|SKSNAKE|SKSPINE|SKULWAL|CRUCIFIX|FIREBLU|FIRELAV|FIREMAG|FIREWALL)/],
  ['rock', /(ROCK|ASH|GRASS|GRND|DIRT|CAVE|MUD|SAND|ZIMMER|^RROCK)/],
  ['brick', /(BRICK|BRIK|BRCK|BRIC)/],
  ['wood', /(WOOD|WOD)/],
  ['stone', /(STONE|MARB|GSTON|GSTVINE|GSTLION|GSTGARG|CEMENT|CONC|BLAKWAL)/],
  ['tech', /(COMP|TEK|TECH|STARTAN|STARG|STARBR|STARTAN|SHAWN|PANEL|PLANET|SPACEW)/],
  ['metal', /(METAL|SUPPORT|SUPPRT|PIPE|STEEL|SILVER|BRONZE|IRON|PLAT|GRATE|DOOR)/],
];
// name keyword -> liquid (animated flats, waterfalls)
const LIQUIDS = [
  ['water', /(WATER|WFALL)/],
  ['slime', /(NUKAGE|^NUKE|^SLIME0[1-8]$|SLIME)/],
  ['lava', /(LAVA|^RROCK0[5-8]$)/],
  ['blood', /(BLOOD|BFALL)/],
];

// names: the WAD's reviewed labels (data/runs/<wad>/textures.json: { NAME: material | { material, liquid? } }, any case),
// judged from the pictures (scripts/textures.mjs); they beat the name keywords, which are only a hint.
// -> { material: 'rock' | 'brick' | 'wood' | 'stone' | 'tech' | 'metal' | 'flesh' | 'liquid' | 'trim' | 'unknown' | 'none',
//      liquid?: 'water' | 'slime' | 'lava' | 'blood', sky?: true }
export function textureClass(name, names = null) {
  const n = String(name ?? '-').toUpperCase();
  if (n === '-' || n === '') return { material: 'none' };
  const sky = /^F_SKY/.test(n);
  // a reviewed label (judged from the picture): 'material' or { material, liquid? }; it decides the liquid too
  const own = names ? Object.entries(names).find(([k]) => k.toUpperCase() === n)?.[1] : null;
  if (own) {
    const out = typeof own === 'string' ? { material: own } : { material: own.material ?? 'unknown', ...(own.liquid ? { liquid: own.liquid } : {}) };
    if (sky) out.sky = true;
    return out;
  }
  // the name as a hint. Doom II's SLIME09-12 are lava-coloured, SLIME13-16 a static tech floor
  const out = { material: MATERIALS.find(([, re]) => re.test(n))?.[0] ?? 'unknown' };
  const liquid = /^SLIME(09|1[0-2])$/.test(n) ? 'lava' : /^SLIME1[3-6]$/.test(n) ? null : LIQUIDS.find(([, re]) => re.test(n))?.[0];
  if (liquid) { out.liquid = liquid; if (out.material === 'unknown') out.material = 'liquid'; }
  if (/^SLIME1[3-6]$/.test(n)) out.material = 'tech';
  if (sky) out.sky = true;
  return out;
}

// Area of every sector from its lines: the front side is on the right of v1 -> v2, so a sector's boundary sums to minus
// twice its area (inner boundaries, holes, subtract themselves). -> { sectorId: area }
export function sectorAreas(map) {
  const sum = {};
  for (const l of map.lines) {
    const a = map.vertices[l.v1], b = map.vertices[l.v2];
    const cross = a.x * b.y - b.x * a.y;
    if (l.frontSector != null) sum[l.frontSector] = (sum[l.frontSector] ?? 0) + cross;
    if (l.backSector != null) sum[l.backSector] = (sum[l.backSector] ?? 0) - cross;
  }
  return Object.fromEntries(Object.entries(sum).map(([s, v]) => [s, Math.abs(v) / 2]));
}

const shares = (m, total) => Object.fromEntries([...m].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1])
  .map(([k, v]) => [k, Math.round((v / total) * 1000) / 1000]));

// The outline walls of a set of sectors (a region), calling add(texture name, visible area) for each visible part: one-sided
// lines (middle, ceiling to floor) and lines to a sector outside the set, seen from inside (upper / lower step).
export function outlineWalls(map, sectorSet, add) {
  const set = sectorSet instanceof Set ? sectorSet : new Set([...sectorSet].map(Number));
  for (const l of map.sides ? map.lines : []) {
    const a = map.vertices[l.v1], b = map.vertices[l.v2];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    for (const [sideId, mine, other] of [[l.right, l.frontSector, l.backSector], [l.left, l.backSector, l.frontSector]]) {
      if (sideId == null || mine == null || !set.has(mine)) continue;
      const side = map.sides[sideId], s = map.sectors[mine];
      if (other == null) { if (s.ceiling > s.floor) add(side.middle, len * (s.ceiling - s.floor)); continue; }
      if (set.has(other)) continue;        // inside the region: only its outline counts
      const o = map.sectors[other];
      if (s.ceiling > o.ceiling) add(side.upper, len * (s.ceiling - o.ceiling));
      if (o.floor > s.floor) add(side.lower, len * (o.floor - s.floor));
    }
  }
}

// The outline lines of a set of sectors: one-sided lines and lines to a sector outside the set (each once), calling
// add(length).
export function outlineLines(map, sectorSet, add) {
  const set = sectorSet instanceof Set ? sectorSet : new Set([...sectorSet].map(Number));
  for (const l of map.lines) {
    const f = l.frontSector != null && set.has(l.frontSector), b = l.backSector != null && set.has(l.backSector);
    if (f === b && !(f && l.backSector == null)) continue;
    const a = map.vertices[l.v1], c = map.vertices[l.v2];
    add(Math.hypot(c.x - a.x, c.y - a.y));
  }
}

const COMPASS = ['E', 'NE', 'N', 'NW', 'W', 'SW', 'S', 'SE'];
const STEP = 24;   // the highest step the player walks up

// A region's outline by compass direction (the way each edge faces out of the region; N = +y), for naming regions
// (user, 2026-12-05: Claude reads this and names the region, e.g. rock and big height changes on both sides = canyon).
// Per direction: wall (one-sided lines: length, height above the floor), rise (a neighbouring floor more than a step
// higher: length, height), drop (more than a step lower: length, depth), level (length within a step). Lengths and
// heights are rounded; heights are length-weighted means.
export function regionEdges(map, sectorIds) {
  const set = new Set([...sectorIds].map(Number));
  const acc = {};
  const add = (dir, kind, len, h) => {
    const d = (acc[dir] ??= {});
    const k = (d[kind] ??= { length: 0, sum: 0 });
    k.length += len; k.sum += len * h;
  };
  for (const l of map.lines) {
    const a = map.vertices[l.v1], b = map.vertices[l.v2];
    const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
    if (!len) continue;
    for (const [inside, other, nx, ny] of [[l.frontSector, l.backSector, -dy, dx], [l.backSector, l.frontSector, dy, -dx]]) {
      if (inside == null || !set.has(inside) || (other != null && set.has(other))) continue;
      const dir = COMPASS[((Math.round(Math.atan2(ny, nx) / (Math.PI / 4)) % 8) + 8) % 8];
      const s = map.sectors[inside];
      if (other == null) { add(dir, 'wall', len, s.ceiling - s.floor); continue; }
      const dz = map.sectors[other].floor - s.floor;
      if (dz > STEP) add(dir, 'rise', len, dz);
      else if (dz < -STEP) add(dir, 'drop', len, -dz);
      else add(dir, 'level', len, 0);
    }
  }
  const out = {};
  for (const dir of COMPASS) {
    const d = acc[dir];
    if (!d) continue;
    out[dir] = {};
    for (const [kind, v] of Object.entries(d)) {
      const length = Math.round(v.length), mean = Math.round(v.sum / v.length);
      out[dir][kind] = kind === 'level' ? length : kind === 'drop' ? { length, depth: mean } : { length, height: mean };
    }
  }
  return out;
}

// The context of a set of sectors (a region). Walls (user, 2026-12-05: the region's edges, not every sector's): one-sided
// lines and lines to a sector outside the set, seen from inside: the middle of a one-sided line (ceiling to floor), the
// upper / lower step to the other sector, weighted by length x height. Steps between the set's own sectors don't count. Floors by sector area.
// names: the WAD's own texture names (textureClass). Half or more unknown wall area: the label names no material.
// -> { walls: { material: share } (known materials only), unknown: share of wall area with an unknown name,
//      unknownNames, outdoor: share of floor area under sky, liquids: { liquid: share of floor area },
//      heights: { min, max, range } (floors), light (area-weighted), label }
export function regionContext(map, sectorIds, areas = sectorAreas(map), names = null) {
  const set = new Set(sectorIds.map(Number));
  const sec = id => map.sectors[id];
  const wall = new Map(), unknownNames = new Map();
  let wallTotal = 0, unknownArea = 0;
  const addWall = (tex, w) => {
    if (w <= 0) return;
    const c = textureClass(tex, names);
    if (c.material === 'none') return;
    wallTotal += w;
    if (c.material === 'unknown') { unknownArea += w; unknownNames.set(tex, (unknownNames.get(tex) ?? 0) + w); return; }
    if (c.material !== 'trim') wall.set(c.material, (wall.get(c.material) ?? 0) + w);
  };
  let outline = 0;
  outlineLines(map, set, len => { outline += len; });
  outlineWalls(map, set, addWall);
  let floorArea = 0, skyArea = 0, light = 0;
  const liquid = new Map();
  const floors = [];
  for (const id of set) {
    const s = sec(id), area = areas[id] ?? 0;
    floorArea += area;
    light += area * (s.light ?? 0);
    floors.push(s.floor);
    if (textureClass(s.ceilingTex, names).sky) skyArea += area;
    const lq = textureClass(s.floorTex, names).liquid;
    if (lq) liquid.set(lq, (liquid.get(lq) ?? 0) + area);
  }
  const knownWall = [...wall.values()].reduce((x, y) => x + y, 0);
  const walls = knownWall ? shares(wall, knownWall) : {};
  const liquids = floorArea ? shares(liquid, floorArea) : {};
  const outdoor = floorArea ? Math.round((skyArea / floorArea) * 1000) / 1000 : 0;
  const heights = floors.length ? { min: Math.min(...floors), max: Math.max(...floors), range: Math.max(...floors) - Math.min(...floors) }
    : { min: null, max: null, range: 0 };
  // label: openness, the main material (and a second one at 25%+), a liquid floor at 15%+, big height changes at 256+
  const parts = [outdoor >= 0.5 ? 'outdoor' : outdoor >= 0.2 ? 'partly outdoor' : 'indoor'];
  const mats = Object.entries(walls);
  const unknown = wallTotal ? unknownArea / wallTotal : 0;
  if (unknown >= 0.5) parts.push('mostly unknown textures');
  else if (mats[0] && mats[0][1] >= 0.4) parts.push(mats[1] && mats[1][1] >= 0.25 ? `${mats[0][0]} and ${mats[1][0]}` : mats[0][0]);
  else if (mats.length) parts.push('mixed');
  for (const [lq, sh] of Object.entries(liquids)) if (sh >= 0.15) parts.push(`${lq} floor`);
  if (heights.range >= 256) parts.push('big height changes');
  const shape = { area: Math.round(floorArea), outline: Math.round(outline), width: outline ? Math.round((2 * floorArea) / outline) : null };
  const ctx = { walls, unknown: wallTotal ? Math.round((unknownArea / wallTotal) * 1000) / 1000 : 0,
    unknownNames: [...unknownNames].sort((x, y) => y[1] - x[1]).map(([n]) => n), outdoor, liquids, heights,
    light: floorArea ? Math.round(light / floorArea) : null, label: parts.join(', '), shape };
  return ctx;
}

const DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

// One region as text for naming (Claude reads it and names the region): landmarks, monsters, sky, wall materials,
// liquids, floor heights, size, edges by direction, things by kind and neighbours. r: a region-map.json region (context, edges, links);
// nameOf(id): a neighbour's name.
export function describeRegion(r, nameOf = id => id, groupsById = new Map()) {
  const c = r.context ?? {};
  const pct = v => `${Math.round(v * 100)}%`;
  const list = o => Object.entries(o ?? {}).map(([k, v]) => `${k} ${pct(v)}`).join(', ');
  const head = `${r.id} "${r.name}"${r.seeds?.length ? `  landmarks: ${r.seeds.join(', ')}` : ''}  monsters ${r.monsters ?? 0}`;
  const facts = [`sky over ${pct(c.outdoor ?? 0)}`, `walls ${list(c.walls) || 'none known'}${c.unknown ? ` (unknown ${pct(c.unknown)})` : ''}`];
  if (Object.keys(c.liquids ?? {}).length) facts.push(`floor ${list(c.liquids)}`);
  if (c.heights) facts.push(`floors ${c.heights.min}..${c.heights.max}`);
  if (c.shape) facts.push(`area ${c.shape.area}, average width ${c.shape.width}`);
  const edge = d => {
    const e = r.edges?.[d];
    if (!e) return null;
    const p = [];
    if (e.wall) p.push(`wall ${e.wall.height} high (${e.wall.length})`);
    if (e.rise) p.push(`rise ${e.rise.height} (${e.rise.length})`);
    if (e.drop) p.push(`drop ${e.drop.depth} (${e.drop.length})`);
    if (e.level) p.push(`level ${e.level}`);
    return `${d}: ${p.join(', ')}`;
  };
  const lines = [head, `  ${facts.join(' | ')}`, `  ${DIRS.map(edge).filter(Boolean).join('; ')}`];
  const things = Object.entries(r.things ?? {}).map(([kind, names]) => `${kind} ${Object.entries(names)
    .sort((a, b) => b[1] - a[1]).map(([n, k]) => (k > 1 ? `${n} ${k}` : n)).join(', ')}`);
  if (things.length) lines.push(`  things: ${things.join(' | ')}`);
  const rel = r.relations;
  if (rel) {
    const g = groupsById.get(rel.group);
    const p = [`${rel.group}${g ? ` (${g.outdoor ? 'outdoor' : 'indoor'}, ${g.regions.length} regions)` : ''}, ${rel.rank}, ${rel.side === 'centre' ? 'centre' : `${rel.side} side`}`];
    if (rel.role.length) p.push(`role: ${rel.role.join(', ')}`);
    if (rel.overlooks.length) p.push(`overlooks: ${rel.overlooks.map(nameOf).join(', ')}`);
    if (rel.entranceTo.length) p.push(`entrance to ${rel.entranceTo.join(', ')}`);
    if (rel.nearestOther) p.push(`nearest other group: ${nameOf(rel.nearestOther.id)} (${rel.nearestOther.distance})`);
    p.push(`monster density x${rel.density}`);
    lines.push(`  ${p.join('; ')}`);
    if (rel.neighbours.length) lines.push(`  neighbours: ${rel.neighbours.map(x => `${nameOf(x.to)} (${x.kinds.join(', ')}, ${x.dir}, ${x.dz > 0 ? `+${x.dz}` : x.dz < 0 ? x.dz : 'level'})`).join('; ')}`);
  } else if (r.links?.length) lines.push(`  neighbours: ${r.links.map(l => `${nameOf(l.to)} (${l.kinds.join(', ')})`).join('; ')}`);
  return lines.join('\n');
}
