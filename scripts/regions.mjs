// Regions (BL5): split a prepared map into regions by passability, named by landmark seeds.
//   node scripts/regions.mjs <map path> [--describe] [--openings] [--check-runs]   e.g. strg/strg04 (the map's folder under data/)
// --openings lists the open passages that are the only way between two parts of a region (narrowest first): where a
// regions.json cut would split it, with each side's size and landmarks.
// --describe prints each region's description (landmarks, textures, heights, edges by direction, neighbours) for naming.
// Only playable areas get a region: those reachable from the player start on foot or by a jump across a lower sector,
// plus the sectors regions.json lists as `reached`. Regions come from the map alone (user, 2026-12-06): runs never change
// them. --check-runs is a side command: it lists the areas the map's runs and attempts entered that the map calls
// unreachable (runs/*/trace.csv, attempts/*.csv.gz) and writes nothing; one that is real goes in `reached`.
// Regions are passability sections (passabilitySections in lib/regions.mjs): everything two-way starts joined; doors,
// teleports, one-way passages and lifts or jumps between levels cut, and so do the cuts (sector pairs) listed in regions.json.
// Landmark seeds (start, keys, weapons, big items, secrets, S1 switches, exit) name the section they are in.
// Reads data/<map path>/map/{map,lines,things,sectors}.json (from prepare-map) and data/<map path>/regions.json.
// regions.json is created from the auto seeds when missing; afterwards it decides (names, seed order, own seeds by sector
// to name a section, exclude, sector pins to move a sector into a seed's region, cuts) and is only appended to (new auto
// seeds). Writes map/region-map.json (regions, area and sector assignment, trigger table) and map/regions.html (the map
// filled by region). Warnings go to stderr; an unreadable regions.json stops without writing anything.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { join } from 'node:path';

import { getConfig } from './lib/config.mjs';
import { parseRunFolder } from './lib/category.mjs';
import {
  sectorGraph, placeThings, triggerTable, autoSeeds, createRegionsConfig, resolveRegionsConfig,
  reachable, areaAt, pressArea, passabilitySections, regionsFromSections, regionOpenings,
} from './lib/regions.mjs';
import { ticPositions } from './lib/timeline.mjs';
import { accessGraph, reachableWith } from './lib/access.mjs';
import { resolveGroups } from './lib/groups.mjs';
import { regionContext, sectorAreas, regionEdges, describeRegion } from './lib/textures.mjs';
import { regionRelations, sectorCentroids } from './lib/relations.mjs';

const fail = msg => { console.error(msg); process.exit(1); };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// runTraces: trace CSV texts of runs on this map (their areas count as playable). textureNames: the WAD's own texture
// names ({ NAME: material }, data/runs/<wad>/textures.json) for each region's texture context.
export function regionMap(map, lines, things, sectors, config, { textureNames = null } = {}) {
  const graph = sectorGraph(map, lines);
  const placed = placeThings(map, graph, things);
  const start = placed.find(t => t.type === 1 && t.spawns);
  const triggers = triggerTable(lines, placed, graph, start?.area ?? 0);
  const auto = autoSeeds(placed, lines, sectors, graph);
  const created = !config;
  const cfg = config ?? createRegionsConfig(auto);
  const resolved = resolveRegionsConfig(cfg, auto, map, graph);
  // playable: reachable from the start (on foot or by a jump), plus the sectors regions.json lists as reached
  const playable = reachable(graph, start?.area ?? 0);
  const walkable = reachable(graph, start?.area ?? 0, { jumps: false });
  for (const s of Array.isArray(cfg.reached) ? cfg.reached : []) for (const a of graph.sectorAreas[s] ?? []) playable.add(a);
  // outside: sectors the runs never enter and that hold no monsters (--unvisited --write; user, 2026-12-16): not playable
  for (const s of Array.isArray(cfg.outside) ? cfg.outside : []) for (const a of graph.sectorAreas[s] ?? []) playable.delete(a);
  // a switch (or exit switch) in an alcove the player never enters belongs where it is pressed from
  for (const s of resolved.seeds) {
    const m = /^(s1|exit):(\d+)$/.exec(s.id);
    if (m && !walkable.has(s.area)) { const a = pressArea(map, graph, Number(m[2]), walkable); if (a != null) s.area = a; }
  }
  const warnings = [...resolved.warnings];
  for (const s of resolved.seeds) if (!playable.has(s.area)) warnings.push(`seed ${s.id} (${s.label}) is where the player cannot reach (skipped)`);
  const sectionOf = passabilitySections(map, graph, { playable, cuts: resolved.cuts });
  const { regions, areaRegion } = regionsFromSections(sectionOf, resolved.seeds, { pins: resolved.pins });
  const monsters = new Map();
  for (const t of placed) if (t.spawns && t.category === 'monster' && areaRegion[t.area] != null) {
    monsters.set(areaRegion[t.area], (monsters.get(areaRegion[t.area]) ?? 0) + 1);
  }
  // things per region by kind and name (spawning on this skill; markers, decorations and obstacles left out, teleport
  // destinations kept as 'teleport landing': where monsters or the player arrive)
  const thingsIn = new Map(regions.map(r => [r.id, {}]));
  for (const t of placed) {
    const rid = areaRegion[t.area];
    if (!t.spawns || rid == null) continue;
    const kind = t.category === 'marker' ? (/teleport/i.test(t.name) ? 'teleport landing' : null)
      : ['decoration', 'obstacle'].includes(t.category) ? null : t.category;
    if (!kind) continue;
    const o = thingsIn.get(rid);
    (o[kind] ??= {})[t.name] = (o[kind][t.name] ?? 0) + 1;
  }
  const links = new Map(regions.map(r => [r.id, new Map()]));
  for (const l of graph.links) {
    const ra = areaRegion[l.a], rb = areaRegion[l.b];
    if (ra == null || rb == null || ra === rb) continue;
    for (const [x, y, ok] of [[ra, rb, l.ab], [rb, ra, l.ba]]) {
      if (!ok) continue; // a link is listed from the side you can pass from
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
  const areasBySector = sectorAreas(map);
  const out = {
    map: map.map,
    regions: regions.map(r => ({
      id: r.id, name: r.name, seeds: r.seeds, areas: r.areas,
      sectors: [...new Set(r.areas.map(a => graph.areas[a].sector))].sort((a, b) => a - b),
      monsters: monsters.get(r.id) ?? 0,
      things: thingsIn.get(r.id) ?? {},
      links: [...links.get(r.id)].map(([to, kinds]) => ({ to, kinds: [...kinds].sort() })),
      context: regionContext(map, [...new Set(r.areas.map(a => graph.areas[a].sector))], areasBySector, textureNames),
      edges: regionEdges(map, new Set(r.areas.map(a => graph.areas[a].sector))),
    })),
    groups: [],
    areaRegion, sectorRegions,
    clipped: graph.areas.filter(a => !playable.has(a.id)).map(a => a.id),
    triggers,
    openings: [],
  };
  // open passages that are the only way between two parts of a region: where a cut (regions.json) would split it
  const nameOfId = new Map(regions.map(r => [r.id, r.name]));
  out.openings = regionOpenings(map, graph, sectionOf).map(o => ({
    region: nameOfId.get(areaRegion[o.sides[0].areas[0]]) ?? null, sectors: o.sectors, width: o.width, floors: o.floors, lines: o.lines,
    sides: o.sides.map(sd => ({ sectors: sd.sectors, seeds: resolved.seeds.filter(x => sd.areas.includes(x.area)).map(x => x.label) })),
  }));
  // regions compared with their neighbours: area-weighted centre and floor of each region, then regionRelations
  const cents = sectorCentroids(map);
  const rel = regionRelations(out.regions.map(r => {
    let A = 0, x = 0, y = 0, f = 0;
    for (const s of r.sectors) {
      const a = areasBySector[s] ?? 0, c = cents[s];
      if (!c || !a) continue;
      A += a; x += a * c.x; y += a * c.y; f += a * map.sectors[s].floor;
    }
    return { id: r.id, centroid: { x: A ? x / A : 0, y: A ? y / A : 0 }, area: A, floor: A ? f / A : 0,
      outdoor: r.context?.outdoor ?? 0, monsters: r.monsters, links: r.links };
  }));
  out.groups = rel.groups;
  out.regions.forEach((r, i) => { r.relations = rel.regions[i]; });
  // BL20: the named region groups of regions.json (regionGroups: { name: [region names] }), as region ids
  const rg = resolveGroups(resolved.config, out.regions);
  out.regionGroups = rg.groups;
  warnings.push(...rg.warnings);
  return { out, graph, created, config: resolved.config, changed: created || resolved.changed, warnings };
}

// Page script of regions.html: focusing a name highlights its region on the map; hovering a region lights it up and
// shows its name, clicking it goes to its name; Save stores changed names in the
// artifact's db (collection 'names', one doc per region: { region, name }), where Claude reads them back into regions.json.
// Opened as a plain file (no db), the fields and the highlight work and Save stays off.
const NAMES_SCRIPT = `
(() => {
  const data = JSON.parse(document.getElementById('regions-data').textContent);
  const svg = document.querySelector('.map svg');
  const inputs = [...document.querySelectorAll('input.nm')];
  const save = document.getElementById('save');
  const status = document.getElementById('status');
  const saved = data.regions.map(r => r.name);
  const docId = id => String(id).replace(/[^A-Za-z0-9_-]/g, '_');
  let db = null, busy = false;
  const say = s => { status.textContent = s; };
  const changed = () => inputs.filter((el, i) => el.value.trim() !== saved[i]);
  const refresh = () => {
    for (const [i, el] of inputs.entries()) el.classList.toggle('changed', el.value.trim() !== saved[i]);
    save.disabled = !db || busy || !changed().length;
  };
  const light = r => {
    svg.classList.toggle('focus', r != null);
    for (const p of svg.querySelectorAll('path.f')) p.classList.toggle('on', p.dataset.r === String(r));
    for (const tr of document.querySelectorAll('tr[data-r]')) tr.classList.toggle('on', tr.dataset.r === String(r));
  };
  let focused = null;
  for (const el of inputs) {
    el.addEventListener('focus', () => { focused = el.dataset.r; light(focused); });
    el.addEventListener('blur', () => { focused = null; light(null); });
    el.addEventListener('input', refresh);
    el.addEventListener('keydown', e => { if (e.key === 'Enter') el.blur(); });
  }
  // the map: hovering a region lights it up and shows its name; clicking it goes to its name in the table
  const hint = document.getElementById('hint');
  const hintText = hint.textContent;
  const regionOf = e => e.target.closest && e.target.closest('path.f');
  svg.addEventListener('pointerover', e => {
    const x = e.target.closest && e.target.closest('path.x');
    for (const q of svg.querySelectorAll('path.x')) q.classList.toggle('on', q === x);
    if (x) { light(null); hint.textContent = x.dataset.label; return; }
    const p = regionOf(e);
    if (!p) return;
    light(p.dataset.r);
    hint.textContent = inputs[Number(p.dataset.r)].value;
  });
  svg.addEventListener('pointerleave', () => { for (const q of svg.querySelectorAll('path.x')) q.classList.remove('on'); light(focused); hint.textContent = hintText; });
  svg.addEventListener('click', e => {
    const p = regionOf(e);
    if (!p) return;
    const el = inputs[Number(p.dataset.r)];
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.closest('tr').scrollIntoView({ block: 'center', behavior: still ? 'auto' : 'smooth' });
    el.focus({ preventScroll: true });
    el.select();
  });
  // the table: hovering a row lights its region up (unless a name is being edited)
  for (const tr of document.querySelectorAll('tr[data-r]')) {
    tr.addEventListener('pointerenter', () => { if (focused == null) light(tr.dataset.r); });
    tr.addEventListener('pointerleave', () => { if (focused == null) light(null); });
  }
  save.addEventListener('click', async () => {
    const todo = changed();
    if (!db || !todo.length) return;
    busy = true; refresh(); say('Saving...');
    let done = 0;
    try {
      for (const el of todo) {
        const i = Number(el.dataset.r), name = el.value.trim();
        await db.collection('names').doc(docId(data.regions[i].id)).set({ region: data.regions[i].id, name });
        saved[i] = name; el.value = name; done++;
      }
      say('Saved ' + done + ' name' + (done === 1 ? '' : 's') + '. Ask Claude to read them into regions.json.');
    } catch (e) {
      say('Saved ' + done + ', then the save failed (' + (e && e.code ? e.code : 'error') + '). Your edits are still here: try Save again.');
    } finally { busy = false; refresh(); }
  });
  refresh();
  (async () => {
    const cap = window.claude && window.claude.use ? await window.claude.use('db') : null;
    if (!cap) { say('Saving is off here (open the published page to save names). Highlighting works.'); return; }
    db = cap;
    const timer = setTimeout(() => say('Still loading saved names...'), 10000);
    try {
      const snap = await db.collection('names').get();
      clearTimeout(timer);
      const byId = new Map(snap.docs.map(d => [d.data() && d.data().region, d.data() && d.data().name]));
      let n = 0;
      for (const [i, r] of data.regions.entries()) {
        const v = byId.get(r.id);
        if (typeof v === 'string' && v.trim()) { saved[i] = v.trim(); inputs[i].value = v.trim(); n++; }
      }
      say(n ? n + ' saved name' + (n === 1 ? '' : 's') + ' loaded. Click a name to rename it.' : 'Click a name to rename it; its region lights up on the map.');
    } catch (e) {
      clearTimeout(timer);
      say('Could not load saved names (' + (e && e.code ? e.code : 'error') + '). You can still rename and save.');
    }
    refresh();
  })();
})();
`;

// One area's walls as closed loops for an even-odd fill (X, Y: map -> SVG coordinates).
function areaPath(map, byId, area, X, Y) {
  const V = map.vertices;
  const segs = area.lines.map(id => byId.get(id)).map(l => [l.v1, l.v2]);
  const used = new Array(segs.length).fill(false);
  const at = new Map();
  segs.forEach(([a, b], i) => { for (const v of [a, b]) { if (!at.has(v)) at.set(v, []); at.get(v).push(i); } });
  let d = '';
  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue;
    used[i] = true;
    const [first, second] = segs[i];
    let cur = second;
    d += `M${X(V[first].x)} ${Y(V[first].y)}L${X(V[cur].x)} ${Y(V[cur].y)}`;
    for (let guard = 0; guard < segs.length && cur !== first; guard++) {
      const next = (at.get(cur) ?? []).find(j => !used[j]);
      if (next === undefined) break;
      used[next] = true;
      cur = segs[next][0] === cur ? segs[next][1] : segs[next][0];
      d += `L${X(V[cur].x)} ${Y(V[cur].y)}`;
    }
    d += 'Z';
  }
  return d;
}

// The map filled by region (thin walls on top, walls hidden from the automap dashed, unreachable areas left out), with a
// table of the regions below. No labels on the map: the table's swatches say which colour is which.
// flagged: areas outside the regions to show anyway (greyed out, see-through), e.g. what --check-runs found.
// marks: positions to draw as dots, one colour per run ([{ x, y, run }]); zooms: close-up views of the same drawing
// ([{ title, box: { minX, minY, maxX, maxY } }] in map units), each listing the runs with dots in it and their tic counts.
export function regionsHtml(map, graph, rm, { flagged = [], marks = [], zooms = [] } = {}) {
  const clipped = new Set(rm.clipped ?? []);
  const byId = new Map(map.lines.map(l => [l.id, l]));
  const pts = [];
  for (const a of graph.areas) if (!clipped.has(a.id) || flagged.includes(a.id)) for (const id of a.lines) { const l = byId.get(id); pts.push(map.vertices[l.v1], map.vertices[l.v2]); }
  const src = pts.length ? pts : map.vertices;
  const minX = Math.min(...src.map(v => v.x)), maxX = Math.max(...src.map(v => v.x));
  const minY = Math.min(...src.map(v => v.y)), maxY = Math.max(...src.map(v => v.y));
  const pad = 64, W = Math.round(maxX - minX + 2 * pad), H = Math.round(maxY - minY + 2 * pad);
  const X = x => (x - minX + pad).toFixed(0), Y = y => (maxY - y + pad).toFixed(0);
  const u = Math.max(W, H) / 160;
  const colour = new Map(rm.regions.map((r, i) => [r.id, `hsl(${(i * 137.5) % 360} 62% 62%)`]));
  const index = new Map(rm.regions.map((r, i) => [r.id, i]));
  const fills = graph.areas.filter(a => !clipped.has(a.id) && rm.areaRegion[a.id] != null)
    .map(a => `<path class="f" data-r="${index.get(rm.areaRegion[a.id])}" d="${areaPath(map, byId, a, X, Y)}" fill="${colour.get(rm.areaRegion[a.id])}" fill-rule="evenodd"/>`).join('');
  const shown = new Set();
  for (const a of graph.areas) if (!clipped.has(a.id)) for (const id of a.lines) shown.add(id);
  const marked = graph.areas.filter(a => flagged.includes(a.id))
    .map(a => `<path class="x" data-label="sector ${a.sector} (area ${a.id}): outside the regions, runs entered it" d="${areaPath(map, byId, a, X, Y)}" fill="var(--muted)" fill-opacity="0.35" fill-rule="evenodd"><title>area ${a.id} (sector ${a.sector}): outside the regions</title></path>`).join('');
  for (const a of graph.areas) if (flagged.includes(a.id)) for (const id of a.lines) shown.add(id);
  const walls = map.lines.filter(l => shown.has(l.id)).map(l => {
    const a = map.vertices[l.v1], b = map.vertices[l.v2];
    const w = l.backSector == null ? u * 0.35 : u * 0.12;
    const dash = l.flags & 0x80 ? ` stroke-dasharray="${(u * 1.2).toFixed(1)} ${(u * 0.8).toFixed(1)}"` : '';
    const imp = l.backSector != null && l.flags & 1 ? ' class="imp"' : '';   // two-sided but impassable (a fence)
    return `<line${imp} x1="${X(a.x)}" y1="${Y(a.y)}" x2="${X(b.x)}" y2="${Y(b.y)}" stroke="var(--wall)" stroke-width="${w.toFixed(1)}"${dash}/>`;
  }).join('');
  const runIds = [...new Set(marks.map(m => m.run))];
  const runColour = new Map(runIds.map((r, i) => [r, `hsl(${(i * 137.5 + 15) % 360} 80% 40%)`]));
  const dots = marks.map(m => `<circle cx="${X(m.x)}" cy="${Y(m.y)}" r="4" data-run="${esc(m.run)}" fill="${runColour.get(m.run)}" fill-opacity="0.8"/>`).join('');
  const zoomHtml = zooms.map(z => {
    const b = z.box, inBox = marks.filter(m => m.x >= b.minX && m.x <= b.maxX && m.y >= b.minY && m.y <= b.maxY);
    const counts = new Map();
    for (const m of inBox) counts.set(m.run, (counts.get(m.run) ?? 0) + 1);
    const list = [...counts].map(([r, n]) => `<li><span class="sw" style="background:${runColour.get(r)}"></span><code>${esc(r)}</code> ${n} tic${n === 1 ? '' : 's'}</li>`).join('');
    return `<h2>${esc(z.title)}</h2>
<div class="map"><svg class="zoom" viewBox="${X(b.minX)} ${Y(b.maxY)} ${b.maxX - b.minX} ${b.maxY - b.minY}" role="img" aria-label="${esc(z.title)}, close up">${fills}${marked}${walls}${dots}</svg></div>
<ul class="runs">${list}</ul>
`;
  }).join('');
  const names = new Map(rm.regions.map(r => [r.id, r.name]));
  const rows = rm.regions.map((r, i) => `<tr data-r="${i}"><td><span class="sw" style="background:${colour.get(r.id)}"></span>` +
    `<input class="nm" id="name-${i}" data-r="${i}" value="${esc(r.name)}" aria-label="Name of region ${esc(r.id)}" spellcheck="false"></td>` +
    `<td><code>${esc(r.id)}</code></td><td>${r.sectors.length}</td><td>${r.monsters}</td>` +
    `<td>${r.links.map(l => esc(names.get(l.to) ?? l.to)).join(', ')}</td></tr>`).join('\n');
  return `<title>${esc(rm.map)} regions</title>
<meta name="claude:viewport-fit-sides" content="cover">
<style>
  /* layout: one column, the map full width, region table below */
  :root { --fg: #1c1d22; --muted: #5d6070; --bg: #f6f6f4; --line: #d9dad6; --paper: #ffffff; --wall: #26272b; --accent: #2f6fd1; --hl: #e6eefb; }
  @media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { --fg: #e6e7ec; --muted: #a2a5b4; --bg: #141519; --line: #30323a; --paper: #1d1e22; --wall: #0e0f11; --accent: #5b8fe6; --hl: #23304a; color-scheme: dark; } }
  :root[data-theme="dark"] { --fg: #e6e7ec; --muted: #a2a5b4; --bg: #141519; --line: #30323a; --paper: #1d1e22; --wall: #0e0f11; --accent: #5b8fe6; --hl: #23304a; color-scheme: dark; }
  body { background: var(--bg); color: var(--fg); font: 15px/1.5 system-ui, sans-serif; }
  main { max-width: 1200px; margin: 0 auto; padding-block: 24px;
    padding-left: max(16px, env(safe-area-inset-left, 0px)); padding-right: max(16px, env(safe-area-inset-right, 0px)); }
  h1 { font-size: 22px; margin: 0 0 4px; text-wrap: balance; } p { color: var(--muted); margin: 0 0 16px; max-width: 70ch; }
  .map { background: var(--paper); border: 1px solid var(--line); border-radius: 8px; overflow-x: auto; padding: 8px; }
  svg { width: 100%; min-width: 560px; height: auto; display: block; }
  .tbl { overflow-x: auto; margin-top: 20px; }
  table { border-collapse: collapse; width: 100%; font-size: 14px; font-variant-numeric: tabular-nums; }
  th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--line); vertical-align: top; }
  th { color: var(--muted); font-weight: 600; }
  .sw { display: inline-block; width: 12px; height: 12px; border-radius: 3px; margin-right: 8px; vertical-align: -1px; }
  .nm { font: inherit; color: var(--fg); background: transparent; border: 1px solid transparent; border-radius: 4px; padding: 2px 6px;
    width: calc(100% - 28px); min-width: 12ch; }
  .nm:hover { border-color: var(--line); }
  .nm:focus { outline: none; border-color: var(--accent); background: var(--paper); }
  .nm.changed { font-style: italic; }
  tr.on td { background: var(--hl); }
  svg path.f { transition: opacity .12s; cursor: pointer; }
  svg.focus path.f { opacity: .14; }
  svg.focus path.f.on { opacity: 1; }
  path.x { cursor: help; } path.x.on { fill-opacity: 0.7; }
  h2 { font-size: 17px; margin: 24px 0 8px; }
  svg.zoom { min-width: 0; } svg.zoom line { stroke-width: 1.5px; vector-effect: non-scaling-stroke; }
  svg.zoom line.imp { stroke: #c4372b; stroke-width: 3px; }
  .runs { list-style: none; padding: 0; margin: 8px 0 0; display: flex; flex-wrap: wrap; gap: 4px 16px; font-size: 14px; }
  @media (prefers-reduced-motion: reduce) { svg path.f { transition: none; } }
  .bar { position: sticky; top: env(safe-area-inset-top, 0px); z-index: 2; display: flex; flex-wrap: wrap; gap: 12px; align-items: center;
    background: var(--bg); padding-block: 10px; margin-top: 16px; }
  .bar button { font: inherit; font-weight: 600; color: #fff; background: var(--accent); border: 0; border-radius: 6px; padding: 7px 16px; cursor: pointer; }
  .bar button:disabled { opacity: .45; cursor: default; }
  .bar button:focus-visible { outline: 2px solid var(--fg); outline-offset: 2px; }
  #status { color: var(--muted); font-size: 14px; }
  code { font-size: 12px; }
  .maphead { font-weight: 600; min-height: 1.5em; margin-bottom: 6px; overflow-wrap: anywhere; }
</style>
<main>
<h1>${esc(rm.map)}: ${rm.regions.length} regions</h1>
<p>Each colour is a region you can move around in both directions; regions are cut at doors, one-way passages, teleports,
lifts between levels and the cuts listed in regions.json. Thin lines are walls, dashed walls are hidden from the automap, unreachable areas are left out. Rename regions in the
table below and press Save; Claude reads the saved names into <code>regions.json</code>.</p>
${flagged.length ? `<p>Grey see-through areas are outside the regions (the map says the player cannot reach them), but runs entered them (<code>regions.mjs --check-runs</code>). Hover one for its sector.</p>
` : ''}<div class="maphead" id="hint" aria-live="polite">Hover a region to see its name; click it to go to its name below.</div>
<div class="map"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(rm.map)} filled by region">${fills}${marked}${walls}${dots}</svg></div>
${zoomHtml}
<div class="bar"><button type="button" id="save" disabled>Save names</button><span id="status" role="status">Click a name to rename it; its region lights up on the map.</span></div>
<div class="tbl"><table><thead><tr><th>Region</th><th>Id</th><th>Sectors</th><th>Monsters</th><th>Leads to</th></tr></thead>
<tbody>
${rows}
</tbody></table></div>
</main>
<script type="application/json" id="regions-data">${JSON.stringify({ map: rm.map, regions: rm.regions.map(r => ({ id: r.id, name: r.name })) }).replace(/</g, '\\u003c')}</script>
<script>${NAMES_SCRIPT}</script>
`;
}

// The areas runs entered that the map calls unreachable (user, 2026-12-06: a side check, regions never change by it).
// runs: [{ name, text }] -> [{ area, sector, runs: [{ name, tic }] }] by area, each run once (its first tic there).
export function checkRuns(map, graph, clipped, runs) {
  const out = new Set(clipped);
  const byArea = new Map();
  for (const r of runs) {
    const seen = new Set();
    for (const p of ticPositions(r.text)) {
      const a = areaAt(map, graph, p.sector, p.x, p.y);
      if (a == null || !out.has(a) || seen.has(a)) continue;
      seen.add(a);
      if (!byArea.has(a)) byArea.set(a, []);
      byArea.get(a).push({ name: r.name, tic: p.tic });
    }
  }
  return [...byArea].sort((x, y) => x[0] - y[0]).map(([area, rs]) => ({ area, sector: graph.areas[area].sector, runs: rs }));
}

// The regions no run entered (user, 2026-12-16: runs inform the regions). runs: [{ name, text }] as for checkRuns.
// -> [{ id, name, sectors, monsters }] in region order.
export function unvisitedRegions(map, graph, out, runs) {
  const visited = new Set();
  for (const r of runs) for (const p of ticPositions(r.text)) {
    const a = areaAt(map, graph, p.sector, p.x, p.y);
    if (a != null && out.areaRegion[a] != null) visited.add(out.areaRegion[a]);
  }
  return out.regions.filter(r => !visited.has(r.id)).map(r => ({ id: r.id, name: r.name, sectors: r.sectors, monsters: r.monsters }));
}

// Every finished run's trace and every attempt's, as { name, text } (a player's labelled with the owner: BL19 AC10).
function loadRuns(dir) {
  const runsDir = join(dir, 'runs'), attDir = join(dir, 'attempts');
  const finished = !existsSync(runsDir) ? [] : readdirSync(runsDir).filter(r => existsSync(join(runsDir, r, 'trace.csv')))
    .map(r => {
      const p = parseRunFolder(r);
      const name = p?.owner ? `${p.owner}/${r}` : p ? p.stem : r.replace(/^[^_]*_/, '');
      return { name, text: readFileSync(join(runsDir, r, 'trace.csv'), 'utf8') };
    });
  const attemptsIn = (d, prefix) => readdirSync(d, { withFileTypes: true })
    .filter(e => e.isFile() && /.csv.gz$/.test(e.name) && !/.detail.csv.gz$/.test(e.name))
    .map(e => ({ name: prefix + e.name.replace(/.csv.gz$/, ''), text: gunzipSync(readFileSync(join(d, e.name))).toString('utf8') }));
  const attempts = !existsSync(attDir) ? [] : [
    ...attemptsIn(attDir, ''),
    ...readdirSync(attDir, { withFileTypes: true }).filter(e => e.isDirectory())
      .flatMap(e => attemptsIn(join(attDir, e.name), `${e.name}/`)),
  ];
  return { finished, attempts };
}

function main() {
  const args = process.argv.slice(2);
  const check = args.includes('--check-runs');
  const unvisited = args.includes('--unvisited');
  const write = args.includes('--write');
  const describe = args.includes('--describe');
  const openings = args.includes('--openings');
  const mapPath = args.find(a => !a.startsWith('--'));
  if (!mapPath) fail('usage: node scripts/regions.mjs <map path> [--describe] [--openings] [--check-runs] [--unvisited [--write]] [--reach <region> [--from <region>] [--without key:red,line:N]]   (e.g. strg/strg04)');
  const dir = join(getConfig().runsDir, ...mapPath.split(/[\\/]+/).filter(Boolean));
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
  const tj = join(getConfig().runsDir, mapPath.split(/[\\/]+/).filter(Boolean)[0], 'textures.json');
  let textureNames = null;
  if (existsSync(tj)) {
    try { textureNames = JSON.parse(readFileSync(tj, 'utf8')); } catch (e) { fail(`${tj}: not valid JSON (${e.message}); nothing written`); }
  }
  try { res = regionMap(map, lines, things, sectors, config, { textureNames }); } catch (e) { fail(`${rj}: ${e.message}`); }
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  // BL17: is a region reachable (from the start, or --from a region), with keys and triggers picked up on the way and
  // the ones --without names never used. Doors open from the side they can be opened from; openings must fit the player.
  const opt = f => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : null; };
  if (opt('--reach') != null) {
    const regionNamed = n => res.out.regions.find(r => r.name === n) ?? fail(`no region named "${n}" (regions: ${res.out.regions.map(r => r.name).join(', ')})`);
    const target = regionNamed(opt('--reach'));
    const startThing = things.find(t => t.type === 1);
    const fromRegion = opt('--from') != null ? regionNamed(opt('--from'))
      : res.out.regions.find(r => r.sectors.includes(startThing?.sector)) ?? fail('no player start on the map: pass --from <region>');
    const without = (opt('--without') ?? '').split(',').map(s => s.trim()).filter(Boolean);
    const acc = accessGraph(map, lines, things, res.graph);
    const got = reachableWith(acc, fromRegion.areas[0], { without });
    const yes = target.areas.some(a => got.has(a));
    const used = [...got.keys].map(k => `key:${k}`).concat([...got.triggered].map(id => `line:${id}`));
    console.log(`${target.name}: ${yes ? 'reachable' : 'not reachable'} from ${fromRegion.name}` +
      (without.length ? ` (without ${without.join(', ')})` : '') + (yes && used.length ? `; picked up on the way: ${used.join(', ')}` : ''));
    return;
  }
  if (unvisited) {
    const { finished, attempts } = loadRuns(dir);
    if (!finished.length && !attempts.length) fail('no runs on this map to judge by: process its demos first (category.mjs)');
    const list = unvisitedRegions(map, res.graph, res.out, [...finished, ...attempts]);
    const free = list.filter(r => r.monsters === 0);
    console.log(`${plural(finished.length + attempts.length, 'run')} checked (${finished.length} finished, ${plural(attempts.length, 'attempt')})`);
    console.log(`${plural(list.length, 'region')} no run entered (${free.length} without monsters)`);
    for (const r of list) console.log(`${r.name}: ${plural(r.sectors.length, 'sector')}, ${plural(r.monsters, 'monster')}`);
    if (!write) { console.log('--write adds the sectors of the ones without monsters to "outside" in regions.json (monsters need a region, so those stay)'); return; }
    const have = new Set(Array.isArray(res.config.outside) ? res.config.outside.map(Number) : []);
    const added = [...new Set(free.flatMap(r => r.sectors))].filter(x => !have.has(x));
    if (!added.length) { console.log('nothing new to add to outside'); return; }
    const config = { ...res.config, outside: [...have, ...added].sort((x, y) => x - y) };
    try { res = regionMap(map, lines, things, sectors, config, { textureNames }); } catch (e) { fail(`${rj}: ${e.message}`); }
    writeFileSync(rj, JSON.stringify(res.config, null, 2) + '\n');
    console.log(`added ${plural(added.length, 'sector')} to outside`);
  }
  if (check) {
    const { finished, attempts } = loadRuns(dir);
    const found = checkRuns(map, res.graph, res.out.clipped, [...finished, ...attempts]);
    console.log(`${plural(finished.length + attempts.length, 'run')} checked (${finished.length} finished, ${plural(attempts.length, 'attempt')})`);
    if (!found.length) console.log('no run entered an area outside the regions');
    for (const f of found) {
      const shown = f.runs.slice(0, 5).map(r => `${r.name} at tic ${r.tic}`).join(', ');
      console.log(`area ${f.area} (sector ${f.sector}): ${plural(f.runs.length, 'run')}: ${shown}${f.runs.length > 5 ? ', ...' : ''}`);
    }
    if (found.length) console.log('a real one: add its sector to "reached" in regions.json and rerun regions.mjs');
    return;
  }
  if (res.changed) writeFileSync(rj, JSON.stringify(res.config, null, 2) + '\n');
  writeFileSync(join(md, 'region-map.json'), JSON.stringify(res.out, null, 1));
  writeFileSync(join(md, 'regions.html'), regionsHtml(map, res.graph, res.out));
  for (const w of res.warnings) console.error(`warning: ${w}`);
  const clippedN = res.out.clipped.length;
  const unnamed = res.out.regions.filter(r => !r.seeds.length).length;
  console.log(`${plural(clippedN, 'area')} clipped (the player cannot reach them)`);
  console.log(`${res.out.regions.length} regions (${unnamed} unnamed)` +
    `${res.created ? `; created ${rj}` : ''} -> ${join(md, 'region-map.json')}, ${join(md, 'regions.html')}`);
  if (describe) {
    const nameOf = new Map(res.out.regions.map(r => [r.id, r.name]));
    console.log('');
    const groupsById = new Map(res.out.groups.map(g => [g.id, g]));
    for (const r of res.out.regions) console.log(describeRegion(r, id => nameOf.get(id) ?? id, groupsById), String.fromCharCode(10));
  }
  if (openings) {
    console.log('');
    const side = sd => `${plural(sd.sectors.length, 'sector')}${sd.seeds.length ? ` (${sd.seeds.join(', ')})` : ''}`;
    for (const o of res.out.openings) {
      console.log(`${String(o.width).padStart(5)}  sectors ${o.sectors[0]} | ${o.sectors[1]} (floors ${o.floors[0]} / ${o.floors[1]})  in ${o.region}: ${side(o.sides[0])} | ${side(o.sides[1])}`);
    }
  }
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) main();
