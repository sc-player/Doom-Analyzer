// Regions (BL5): group a prepared map's areas into regions grown from landmark seeds.
//   node scripts/regions.mjs <map path> [--no-runs]   e.g. strg/strg04 (the map's folder under data/)
// Only playable areas get a region: those reachable from the player start, plus areas the map's runs entered
// (runs/*/trace.csv; --no-runs leaves them out, as before any run). Areas joined by lines hidden from the automap are one
// room and stay in one region; hidden lines and unreachable areas are not drawn.
// Reads data/<map path>/map/{map,lines,things,sectors}.json (from prepare-map) and data/<map path>/regions.json.
// regions.json is created from the auto seeds when missing; afterwards it decides (names, seed order, own seeds by sector,
// exclude, sector pins, keep) and is only appended to (new auto seeds). Enclosed and small regions fold into a neighbour
// unless their seed is in keep (key, secret, exit and start regions never fold). Writes map/region-map.json (regions, area and sector
// assignment, trigger table) and map/regions.html (the map drawn as SVG, coloured and labelled by region).
// Warnings go to stderr; an unreadable regions.json stops without writing anything.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { getConfig } from './lib/config.mjs';
import {
  sectorGraph, placeThings, triggerTable, autoSeeds, assignRegions, foldRegions, createRegionsConfig, resolveRegionsConfig,
  reachable, roomsOf, areaAt, pressArea,
} from './lib/regions.mjs';
import { ticPositions } from './lib/timeline.mjs';

const fail = msg => { console.error(msg); process.exit(1); };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// runTraces: trace CSV texts of runs on this map (their areas count as playable).
export function regionMap(map, lines, things, sectors, config, { runTraces = [] } = {}) {
  const graph = sectorGraph(map, lines);
  const placed = placeThings(map, graph, things);
  const start = placed.find(t => t.type === 1 && t.spawns);
  const triggers = triggerTable(lines, placed, graph, start?.area ?? 0);
  const auto = autoSeeds(placed, lines, sectors, graph);
  const created = !config;
  const cfg = config ?? createRegionsConfig(auto);
  const resolved = resolveRegionsConfig(cfg, auto, map, graph);
  // playable: reachable from the start, plus every area a run entered (a gap run or trick the graph cannot see)
  const playable = reachable(graph, start?.area ?? 0);
  // regions grow only through areas reached on foot; jump-only and run-only areas join the nearest region by wall
  const walkable = reachable(graph, start?.area ?? 0, { jumps: false });
  const fromRuns = new Set();
  for (const text of runTraces) {
    for (const p of ticPositions(text)) {
      const a = areaAt(map, graph, p.sector, p.x, p.y);
      if (a != null && !playable.has(a)) fromRuns.add(a);
    }
  }
  for (const a of fromRuns) playable.add(a);
  // a switch (or exit switch) in an alcove the player never enters belongs where it is pressed from
  for (const s of resolved.seeds) {
    const m = /^(s1|exit):(\d+)$/.exec(s.id);
    if (m && !walkable.has(s.area)) { const a = pressArea(map, graph, Number(m[2]), walkable); if (a != null) s.area = a; }
  }
  const warnings = [...resolved.warnings];
  for (const s of resolved.seeds) if (!playable.has(s.area)) warnings.push(`seed ${s.id} (${s.label}) is where the player cannot reach (skipped)`);
  const assigned = assignRegions(graph, resolved.seeds,
    { pins: resolved.pins, triggers, playable, walkable, rooms: roomsOf(map, graph) });
  // enclosed and small regions join a neighbour (regions.json keep: [seed ids] stops that)
  const absorbed = assigned.absorbed ?? [];
  const { regions, areaRegion, folded } = foldRegions(map, graph, assigned, { keep: Array.isArray(cfg.keep) ? cfg.keep : [] });
  const monsters = new Map();
  for (const t of placed) if (t.spawns && t.category === 'monster' && areaRegion[t.area] != null) {
    monsters.set(areaRegion[t.area], (monsters.get(areaRegion[t.area]) ?? 0) + 1);
  }
  const links = new Map(regions.map(r => [r.id, new Map()]));
  for (const l of graph.links) {
    const ra = areaRegion[l.a], rb = areaRegion[l.b];
    if (ra == null || rb == null || ra === rb) continue;
    for (const [x, y] of [[ra, rb], [rb, ra]]) {
      const m = links.get(x);
      if (!m.has(y)) m.set(y, new Set());
      m.get(y).add(l.kind);
    }
  }
  const sectorRegions = {};
  graph.areas.forEach(a => {
    const r = areaRegion[a.id];
    if (r == null) return;
    (sectorRegions[a.sector] ??= []).includes(r) || sectorRegions[a.sector].push(r);
  });
  const out = {
    map: map.map,
    regions: regions.map(r => ({
      id: r.id, name: r.name, seeds: r.seeds, areas: r.areas,
      sectors: [...new Set(r.areas.map(a => graph.areas[a].sector))].sort((a, b) => a - b),
      monsters: monsters.get(r.id) ?? 0,
      links: [...links.get(r.id)].map(([to, kinds]) => ({ to, kinds: [...kinds].sort() })),
    })),
    areaRegion, sectorRegions, absorbed, folded,
    clipped: graph.areas.filter(a => !playable.has(a.id)).map(a => a.id),
    fromRuns: [...fromRuns].sort((a, b) => a - b),
    triggers,
  };
  return { out, graph, created, config: resolved.config, changed: created || resolved.changed, warnings };
}

// The map as SVG: walls coloured by region (boundaries between regions dark), region names at their centres.
export function regionsHtml(map, graph, rm) {
  const xs = map.vertices.map(v => v.x), ys = map.vertices.map(v => v.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const pad = 64, W = maxX - minX + 2 * pad, H = maxY - minY + 2 * pad;
  const X = x => (x - minX + pad).toFixed(0), Y = y => (maxY - y + pad).toFixed(0);
  const colour = new Map(rm.regions.map((r, i) => [r.id, `hsl(${(i * 137.5) % 360} 70% 42%)`]));
  const lineRegions = new Map();
  for (const a of graph.areas) for (const id of a.lines) {
    if (!lineRegions.has(id)) lineRegions.set(id, new Set());
    lineRegions.get(id).add(rm.areaRegion[a.id]);
  }
  const fs = Math.max(W, H) / 110;
  const clipped = new Set(rm.clipped ?? []);
  const shown = new Set();
  for (const a of graph.areas) if (!clipped.has(a.id)) for (const id of a.lines) shown.add(id);
  const walls = map.lines.filter(l => !(l.flags & 0x80) && shown.has(l.id)).map(l => {
    const rs = [...(lineRegions.get(l.id) ?? [])].filter(r => r != null);
    const boundary = rs.length > 1;
    const c = boundary ? '#222' : (colour.get(rs[0]) ?? '#999');
    const w = boundary ? fs / 3 : l.backSector == null ? fs / 5 : fs / 12;
    const a = map.vertices[l.v1], b = map.vertices[l.v2];
    return `<line x1="${X(a.x)}" y1="${Y(a.y)}" x2="${X(b.x)}" y2="${Y(b.y)}" stroke="${c}" stroke-width="${w.toFixed(1)}"/>`;
  }).join('\n');
  const labels = rm.regions.map(r => {
    const pts = r.areas.map(a => graph.centroids[a]);
    const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length, cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
    return `<text x="${X(cx)}" y="${Y(cy)}" font-size="${fs.toFixed(0)}" fill="${colour.get(r.id)}">${esc(r.name)}</text>`;
  }).join('\n');
  const rows = rm.regions.map(r => `<tr><td><span class="sw" style="background:${colour.get(r.id)}"></span>${esc(r.name)}</td>` +
    `<td><code>${esc(r.id)}</code></td><td>${r.sectors.length}</td><td>${r.monsters}</td>` +
    `<td>${r.links.map(l => esc(rm.regions.find(x => x.id === l.to)?.name ?? l.to)).join(', ')}</td></tr>`).join('\n');
  return `<title>${esc(rm.map)} regions</title>
<meta name="claude:viewport-fit-sides" content="cover">
<style>
  /* layout: one column, the map full width on a fixed white drawing ground, region table below */
  :root { --fg: #1c1d22; --muted: #5d6070; --bg: #f6f6f8; --line: #d9dae0; --paper: #ffffff; }
  @media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { --fg: #e6e7ec; --muted: #a2a5b4; --bg: #141519; --line: #30323a; --paper: #ffffff; color-scheme: dark; } }
  :root[data-theme="dark"] { --fg: #e6e7ec; --muted: #a2a5b4; --bg: #141519; --line: #30323a; --paper: #ffffff; color-scheme: dark; }
  body { background: var(--bg); color: var(--fg); font: 15px/1.5 system-ui, sans-serif; }
  main { max-width: 1200px; margin: 0 auto; padding-block: 24px;
    padding-left: max(16px, env(safe-area-inset-left, 0px)); padding-right: max(16px, env(safe-area-inset-right, 0px)); }
  h1 { font-size: 22px; margin: 0 0 4px; text-wrap: balance; } p { color: var(--muted); margin: 0 0 16px; max-width: 70ch; }
  .map { background: var(--paper); border: 1px solid var(--line); border-radius: 8px; overflow-x: auto; }
  svg { width: 100%; min-width: 560px; height: auto; display: block; }
  text { font-family: system-ui, sans-serif; font-weight: 600; text-anchor: middle; dominant-baseline: middle;
    paint-order: stroke; stroke: #ffffff; stroke-width: ${(fs / 4).toFixed(1)}px; }
  .tbl { overflow-x: auto; margin-top: 20px; }
  table { border-collapse: collapse; width: 100%; font-size: 14px; font-variant-numeric: tabular-nums; }
  th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--line); vertical-align: top; }
  th { color: var(--muted); font-weight: 600; }
  .sw { display: inline-block; width: 10px; height: 10px; border-radius: 2px; margin-right: 8px; }
  code { font-size: 12px; }
</style>
<main>
<h1>${esc(rm.map)}: ${rm.regions.length} regions</h1>
<p>Walls take their region's colour; dark walls are boundaries between regions. Rename regions, add seeds (any sector),
exclude seeds or pin sectors in <code>regions.json</code>, then run <code>node scripts/regions.mjs</code> again.</p>
<div class="map"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(rm.map)} drawn by region, with region names">
${walls}
${labels}
</svg></div>
<div class="tbl"><table><thead><tr><th>Region</th><th>Id</th><th>Sectors</th><th>Monsters</th><th>Connects to</th></tr></thead>
<tbody>
${rows}
</tbody></table></div>
</main>
`;
}

function main() {
  const args = process.argv.slice(2);
  const noRuns = args.includes('--no-runs');
  const mapPath = args.find(a => !a.startsWith('--'));
  if (!mapPath) fail('usage: node scripts/regions.mjs <map path> [--no-runs]   (e.g. strg/strg04)');
  const dir = join(getConfig().dataDir, ...mapPath.split(/[\\/]+/).filter(Boolean));
  const md = join(dir, 'map');
  const files = ['map.json', 'lines.json', 'things.json', 'sectors.json'];
  const missing = files.filter(f => !existsSync(join(md, f)));
  if (missing.length) fail(`no prepared map for ${mapPath} (missing ${missing.map(f => join(md, f)).join(', ')}); run prepare-map first`);
  const [map, lines, things, sectors] = files.map(f => JSON.parse(readFileSync(join(md, f), 'utf8')));
  const rj = join(dir, 'regions.json');
  let config = null;
  if (existsSync(rj)) {
    try { config = JSON.parse(readFileSync(rj, 'utf8')); } catch (e) { fail(`${rj}: not valid JSON (${e.message}); nothing written`); }
  }
  let res;
  const runsDir = join(dir, 'runs');
  const runTraces = noRuns || !existsSync(runsDir) ? [] : readdirSync(runsDir)
    .map(r => join(runsDir, r, 'trace.csv')).filter(p => existsSync(p)).map(p => readFileSync(p, 'utf8'));
  try { res = regionMap(map, lines, things, sectors, config, { runTraces }); } catch (e) { fail(`${rj}: ${e.message}`); }
  if (res.changed) writeFileSync(rj, JSON.stringify(res.config, null, 2) + '\n');
  writeFileSync(join(md, 'region-map.json'), JSON.stringify(res.out, null, 1));
  writeFileSync(join(md, 'regions.html'), regionsHtml(map, res.graph, res.out));
  for (const w of res.warnings) console.error(`warning: ${w}`);
  const unplaced = res.out.areaRegion.filter(r => r == null).length;
  const names = new Map(res.out.regions.map(r => [r.id, r.name]));
  for (const x of res.out.absorbed) console.log(`${x.id} joined ${names.get(x.into) ?? x.into} (same room)`);
  for (const x of res.out.folded) console.log(`folded ${x.id} into ${names.get(x.into) ?? x.into} (${x.reason})`);
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const clippedN = res.out.clipped.length, runsN = res.out.fromRuns.length;
  console.log(`${plural(clippedN, 'area')} clipped (the player cannot reach them)` +
    (runsN ? `; ${plural(runsN, 'area')} added from runs` : ''));
  console.log(`${res.out.regions.length} regions${unplaced - clippedN > 0 ? `, ${unplaced - clippedN} unplaced areas` : ''}` +
    `${res.created ? `; created ${rj}` : ''} -> ${join(md, 'region-map.json')}, ${join(md, 'regions.html')}`);
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) main();
