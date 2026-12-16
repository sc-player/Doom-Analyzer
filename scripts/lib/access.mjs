// BL17 (user, 2026-12-06): region links that match what the player can pass. A layer over sectorGraph (regions.mjs) that
// leaves the graph, and so the regions, unchanged; reachability questions ("is X reachable without Y") use this instead.
//   - doors: a use line works only from its front side (P_UseSpecialLine), so a manual door (D-trigger) opens from the
//     sector its use lines face; a door opened by another line (switch S, walk-over W, shot G) is passable once that line
//     has been reached, and stays open (user: a map that needs it to close again would not be finishable); a keyed door
//     needs its key. Leaving a door sector is always possible (you are inside it, it is open).
//   - width: an opening narrower than the player (2 x radius 16 = 32) is not passable; exactly 32 is (a squeeze glide
//     gets in). A link's width is its widest run of connected, non-blocking two-sided lines.
//   - keys come from the key things' areas; triggers from the area in front of the trigger line (either side for W).
// Pure: map.json, lines.json, things.json and the sectorGraph in, data out.
import { areaAt } from './regions.mjs';

export const PLAYER_WIDTH = 32;
const ML_BLOCKING = 1;

// The widest run of connected lines among `ids` (map line ids), blocking lines left out; with `own`, only runs that hold one
// of those lines count.
function openingWidth(map, ids, byId, own = null) {
  const ls = ids.map(id => byId.get(id)).filter(l => l && !(l.flags & ML_BLOCKING));
  const len = l => Math.hypot(map.vertices[l.v2].x - map.vertices[l.v1].x, map.vertices[l.v2].y - map.vertices[l.v1].y);
  const seen = new Set();
  let best = 0;
  for (const l of ls) {
    if (seen.has(l.id)) continue;
    let sum = 0, mine = !own;
    const stack = [l];
    seen.add(l.id);
    while (stack.length) {
      const x = stack.pop();
      sum += len(x); if (own?.includes(x.id)) mine = true;
      for (const y of ls) if (!seen.has(y.id) && [y.v1, y.v2].some(v => v === x.v1 || v === x.v2)) { seen.add(y.id); stack.push(y); }
    }
    if (mine) best = Math.max(best, sum);
  }
  return best;
}

// -> { edges: [[{ to, kind, door }]] (door: the door sector entered, or null), doors: { sector: { manual: [{ from (area), key }],
//    remote: [lineId] } }, keysAt: [[colour]], triggersAt: [[lineId]], narrow: [[a, b, width]] }
export function accessGraph(map, lines, things, graph) {
  const byId = new Map(map.lines.map(l => [l.id, l]));
  const areasOf = s => graph.sectorAreas[s] ?? [];
  // the area(s) on one side of a line: the pieces of that side's sector the line bounds (a sector can lie on both sides
  // of a door, e.g. STRG MAP04's side stairs: only the piece the line faces counts)
  const sideAreas = (l, s) => { const all = areasOf(s); const on = all.filter(a => graph.areas[a].lines.includes(l.id)); return on.length ? on : all; };
  const doors = {};
  const door = s => (doors[s] ??= { manual: [], remote: [] });
  const triggersAt = graph.areas.map(() => []);
  for (const l of lines) {
    if (l.category !== 'door' || l.monstersOnly) continue;
    if (String(l.trigger).startsWith('D')) {
      const secs = new Set([...(l.affects ?? []), ...(l.backSector != null ? [l.backSector] : [])]);
      if (l.frontSector == null) continue;
      for (const s of secs) for (const a of sideAreas(l, l.frontSector)) door(s).manual.push({ from: a, key: l.key ?? null });
    } else {
      for (const s of l.affects ?? []) door(s).remote.push(l.id);
      const sides = String(l.trigger).startsWith('W') ? [l.frontSector, l.backSector] : [l.frontSector];
      for (const s of sides) if (s != null) for (const a of sideAreas(l, s)) triggersAt[a].push(l.id);
    }
  }
  const keysAt = graph.areas.map(() => []);
  for (const t of things ?? []) {
    if (t.category !== 'key' || !t.key || t.sector == null) continue;
    const a = t.x != null && t.y != null ? areaAt(map, graph, t.sector, t.x, t.y) : areasOf(t.sector)[0];
    if (a != null) keysAt[a].push(t.key);
  }
  // Areas split by closed islands (door posts, pillars shut at map start): each piece the player fits through becomes its
  // own node; pieces join once the islands' doors open (edge.posts). Nodes past the last area are those extra pieces.
  const nodeArea = graph.areas.map(a => a.id);
  const pieceOf = new Map();   // area -> { at(x, y) -> node, linkNodes: Map(link -> [node]), joins: [[node, node, posts]] }
  for (const s of splitAreas(map, graph, doors)) {
    const nodes = s.comps.map((_, i) => (i === 0 ? s.area : nodeArea.push(s.area) - 1));
    pieceOf.set(s.area, { ...s, node: c => nodes[c] });
  }
  const edges = nodeArea.map(() => []);
  for (const [a, ks] of keysAt.entries()) if (pieceOf.has(a)) {
    const t = (things ?? []).filter(x => x.category === 'key' && ks.includes(x.key) && x.x != null && areaAt(map, graph, x.sector, x.x, x.y) === a);
    keysAt[a] = []; for (const x of t) { const p = pieceOf.get(a); (keysAt[p.node(p.compAt(x.x, x.y))] ??= []).push(x.key); }
  }
  while (keysAt.length < nodeArea.length) keysAt.push([]);
  while (triggersAt.length < nodeArea.length) triggersAt.push([]);
  const narrow = [];
  const secOf = a => graph.areas[a].sector;
  // the node(s) of area a on link l: the pieces with room for the player next to it (none: the link can't be used from
  // inside the area); gaps, teleports and the area's own islands reach every piece
  const ends = (a, l) => { const p = pieceOf.get(a); if (!p) return [a]; const c = p.linkComps.get(l); return (c ?? p.comps.map((_, i) => i)).map(p.node); };
  // Boundaries between sectors at one floor and ceiling have no wall of their own: tiles side by side (Holy Hell MAP01's
  // cross corridor: 16x16 floor tiles) make one opening, so such a link is measured with every other flat link of its two
  // areas (the widest connected run); a lone tile between walls stays a slit.
  const flat = l => l.kind === 'open' && l.ab && l.ba && l.lines.length
    && graph.floors[secOf(l.a)] === graph.floors[secOf(l.b)] && graph.ceilings[secOf(l.a)] === graph.ceilings[secOf(l.b)];
  const flatLines = new Map();
  for (const l of graph.links) if (flat(l)) for (const x of [l.a, l.b]) flatLines.set(x, [...(flatLines.get(x) ?? []), ...l.lines]);
  for (const l of graph.links) {
    if (l.kind !== 'gap' && l.kind !== 'teleport' && l.lines.length) {
      const w = openingWidth(map, flat(l) ? [...new Set([...flatLines.get(l.a), ...flatLines.get(l.b)])] : l.lines, byId, l.lines);
      if (w < PLAYER_WIDTH) { narrow.push([l.a, l.b, w]); continue; }
    }
    const add = (from, to) => { for (const f of ends(from, l)) for (const t of ends(to, l))
      edges[f].push({ to: t, kind: l.kind, door: doors[secOf(to)] && l.kind !== 'teleport' ? secOf(to) : null }); };
    if (l.ab) add(l.a, l.b);
    if (l.ba) add(l.b, l.a);
  }
  for (const p of pieceOf.values()) for (const [i, j, posts] of p.joins) {
    edges[p.node(i)].push({ to: p.node(j), kind: 'posts', door: null, posts });
    edges[p.node(j)].push({ to: p.node(i), kind: 'posts', door: null, posts });
  }
  return { edges, doors, keysAt, triggersAt, narrow, nodeArea, sectorOf: nodeArea.map(a => graph.areas[a].sector) };
}

const MIN_HEIGHT = 56;
const dSeg = (p, a, b) => {
  const dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
};
const insideSegs = (p, segs) => {
  let c = false;
  for (const [a, b] of segs) if ((a.y > p.y) !== (b.y > p.y) && p.x < a.x + (p.y - a.y) * (b.x - a.x) / (b.y - a.y)) c = !c;
  return c;
};

// Areas with closed islands inside them (sectors entirely surrounded by the area and shut at map start: door posts, solid
// pillars). The area's free floor is laid on a grid (4 units, 8 for big areas) where the player fits (16 from every wall
// and closed island); its connected pieces with the islands shut, which links touch which piece, and which pieces join once
// the islands that are doors open. Areas the islands don't split are left out.
// -> [{ area, comps: [cells], linkComps: Map(link -> [comp]), joins: [[comp, comp, [door sectors]]], compAt(x, y) }]
function splitAreas(map, graph, doors) {
  const byId = new Map(map.lines.map(l => [l.id, l]));
  const seg = id => { const l = byId.get(id); return [map.vertices[l.v1], map.vertices[l.v2]]; };
  const linksOf = new Map();
  for (const l of graph.links) for (const a of [l.a, l.b]) { if (!linksOf.has(a)) linksOf.set(a, []); linksOf.get(a).push(l); }
  const out = [];
  for (const A of graph.areas) {
    const own = new Set(A.lines);
    const islands = (linksOf.get(A.id) ?? []).map(l => (l.a === A.id ? l.b : l.a))
      .filter((b, i, xs) => xs.indexOf(b) === i && graph.areas[b].lines.every(id => own.has(id)));
    const closed = islands.filter(b => { const s = map.sectors[graph.areas[b].sector]; return s.ceiling - s.floor < MIN_HEIGHT; });
    if (!closed.length) continue;
    const islandLines = new Set(closed.flatMap(b => graph.areas[b].lines));
    const openable = closed.filter(b => doors[graph.areas[b].sector]);
    const passLinks = (linksOf.get(A.id) ?? []).filter(l => l.lines.length && (l.ab || l.ba) && l.kind !== 'blocked' && l.kind !== 'low'
      && !closed.includes(l.a === A.id ? l.b : l.a));
    const passLines = new Set(passLinks.flatMap(l => l.lines));
    const areaSegs = A.lines.map(seg);
    const wallsShut = A.lines.filter(id => !passLines.has(id)).map(seg);
    const wallsOpen = A.lines.filter(id => !passLines.has(id) && !openable.some(b => graph.areas[b].lines.includes(id))).map(seg);
    const openSegs = openable.map(b => graph.areas[b].lines.map(seg));
    const xs = areaSegs.flat().map(p => p.x), ys = areaSegs.flat().map(p => p.y);
    const step = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) > 1024 ? 8 : 4;
    const R = PLAYER_WIDTH / 2 - 1e-6, band = PLAYER_WIDTH / 2 + step;
    // the grid reaches a player's width past the area: someone squeezing through a doorway stands partly outside it
    const minX = Math.min(...xs) - band, maxX = Math.max(...xs) + band, minY = Math.min(...ys) - band, maxY = Math.max(...ys) + band;
    const x0 = Math.ceil(minX / step) * step, y0 = Math.ceil(minY / step) * step;
    const nx = Math.floor((maxX - x0) / step) + 1, ny = Math.floor((maxY - y0) / step) + 1;
    const passSegs = [...passLines].map(seg);
    // just outside the area across an open link: within the band of the link line, projecting onto it
    const inBand = p => passSegs.some(([a, b]) => {
      const dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy;
      const t = L ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / L : 0;
      return t >= 0 && t <= 1 && dSeg(p, a, b) <= band;
    });
    const grid = state => {
      const walls = state === 'shut' ? wallsShut : wallsOpen;
      const free = new Uint8Array(nx * ny);
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        const p = { x: x0 + i * step, y: y0 + j * step };
        const inside = insideSegs(p, areaSegs) || (state === 'open' && openSegs.some(s => insideSegs(p, s))) || inBand(p);
        if (inside && walls.every(([a, b]) => dSeg(p, a, b) >= R)) free[j * nx + i] = 1;
      }
      const comp = new Int32Array(nx * ny).fill(-1);
      let n = 0;
      for (let k = 0; k < free.length; k++) {
        if (!free[k] || comp[k] >= 0) continue;
        const stack = [k]; comp[k] = n;
        while (stack.length) {
          const c = stack.pop(), ci = c % nx, cj = (c - ci) / nx;
          for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
            const i2 = ci + di, j2 = cj + dj, c2 = j2 * nx + i2;
            if (i2 >= 0 && j2 >= 0 && i2 < nx && j2 < ny && free[c2] && comp[c2] < 0) { comp[c2] = n; stack.push(c2); }
          }
        }
        n++;
      }
      return { comp, n };
    };
    const shut = grid('shut');
    if (shut.n < 2) continue;
    const near = (segs, d) => { const cs = new Set(); for (let k = 0; k < shut.comp.length; k++) if (shut.comp[k] >= 0) {
      const p = { x: x0 + (k % nx) * step, y: y0 + Math.floor(k / nx) * step };
      if (segs.some(([a, b]) => dSeg(p, a, b) <= d)) cs.add(shut.comp[k]); } return [...cs]; };
    const linkComps = new Map(passLinks.map(l => [l, near(l.lines.map(seg), band)]));
    const joins = [];
    if (openable.length) {
      const open = grid('open');
      const rep = new Map();
      for (let k = 0; k < shut.comp.length; k++) if (shut.comp[k] >= 0 && open.comp[k] >= 0) {
        const o = open.comp[k];
        if (!rep.has(o)) rep.set(o, shut.comp[k]);
        else if (rep.get(o) !== shut.comp[k]) {
          const a = rep.get(o), b = shut.comp[k];
          if (!joins.some(([x, y]) => (x === a && y === b) || (x === b && y === a))) joins.push([a, b, openable.map(o2 => graph.areas[o2].sector)]);
        }
      }
    }
    const compAt = (x, y) => { let best = 0, bd = Infinity; for (let k = 0; k < shut.comp.length; k++) if (shut.comp[k] >= 0) {
      const d = Math.hypot(x0 + (k % nx) * step - x, y0 + Math.floor(k / nx) * step - y); if (d < bd) { bd = d; best = shut.comp[k]; } } return best; };
    out.push({ area: A.id, comps: Array.from({ length: shut.n }, (_, i) => i), linkComps, joins, compAt });
  }
  return out;
}

// Areas reachable from `start`. Keys and trigger lines are picked up in the areas reached, and the walk repeats until
// nothing new opens. opts.without: ['key:red', 'line:4117', ...] never picked up.
// -> Set of areas, with .keys and .triggered (what was used)
export function reachableWith(access, start, { without = [] } = {}) {
  const banned = new Set(without);
  const keys = new Set(), triggered = new Set();
  const area = n => access.nodeArea?.[n] ?? n;
  const opens = (s, fromNode) => {
    const d = access.doors[s];
    if (d.remote.some(id => triggered.has(id))) return true;
    return d.manual.some(m => m.from === area(fromNode) && (m.key == null || keys.has(m.key)));
  };
  const canEnter = (e, fromNode) => {
    if (e.posts) return e.posts.every(s => opens(s, fromNode));
    return e.door == null || opens(e.door, fromNode);
  };
  let seen;
  for (;;) {
    seen = new Set([start]);
    const queue = [start];
    while (queue.length) {
      const a = queue.shift();
      for (const e of access.edges[a]) if (!seen.has(e.to) && canEnter(e, a)) { seen.add(e.to); queue.push(e.to); }
    }
    let grew = false;
    for (const a of seen) {
      for (const k of access.keysAt[a]) if (!keys.has(k) && !banned.has(`key:${k}`)) { keys.add(k); grew = true; }
      for (const id of access.triggersAt[a]) if (!triggered.has(id) && !banned.has(`line:${id}`)) { triggered.add(id); grew = true; }
    }
    if (!grew) break;
  }
  const areas = new Set([...seen].map(area));
  areas.nodes = seen;
  areas.keys = keys;
  areas.triggered = triggered;
  return areas;
}
