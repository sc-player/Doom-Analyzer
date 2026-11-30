// Map structure (BL5): sector connectivity graph, trigger table, landmark seeds and regions. Pure functions over the
// prepared map data (map.json geometry, lines.json special lines, things.json, sectors.json); scripts/regions.mjs does
// the I/O.

const MAX_STEP = 24;   // highest climbable floor rise
const MIN_GAP = 56;    // player height: the smallest opening the player fits through
const TELEPORT_COST = 64;
const GAP_RANGE = 256; // jumps across a lower sector: generous on purpose (runners reach higher than walking rules allow)
const ML_BLOCKING = 1;
const ML_DONTDRAW = 0x80; // not shown on the automap

// link kinds, most passable first: decides a pair's kind when several walls join it
const KIND_ORDER = ['open', 'door', 'keyed-door', 'lift', 'moving', 'step', 'low', 'blocked'];

/// Even-odd point-in-polygon over a set of walls (map.json lines).
function inside(map, p, lines) {
  let c = false;
  for (const l of lines) {
    const a = map.vertices[l.v1], b = map.vertices[l.v2];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
}

// Areas: the disjoint pieces of each sector (walls joined by shared vertices; a loop lying inside another loop of the
// same sector, e.g. around a pillar, belongs to that loop's piece). Ordered by sector, then by the piece's lowest line id.
// -> { areas: [{ id, sector, lines: [line ids], idx: [line indexes] }], sectorAreas, front, back: area per line index }
function sectorPieces(map) {
  const bySector = map.sectors.map(() => []);
  map.lines.forEach((l, i) => {
    if (l.frontSector != null) bySector[l.frontSector].push(i);
    if (l.backSector != null && l.backSector !== l.frontSector) bySector[l.backSector].push(i);
  });
  const areas = [], sectorAreas = [], front = new Array(map.lines.length).fill(null), back = [...front];
  bySector.forEach((idx, s) => {
    const parent = new Map();
    const find = x => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
    for (const i of idx) {
      const l = map.lines[i];
      for (const v of [l.v1, l.v2]) if (!parent.has(v)) parent.set(v, v);
      parent.set(find(l.v1), find(l.v2));
    }
    const comps = new Map();
    for (const i of idx) {
      const r = find(map.lines[i].v1);
      if (!comps.has(r)) comps.set(r, []);
      comps.get(r).push(i);
    }
    const loops = [...comps.values()];
    // holes: a loop whose first vertex lies inside another loop of this sector joins that loop
    const holeOf = new Map();
    for (const c of loops) {
      const p = map.vertices[map.lines[c[0]].v1];
      const host = loops.find(o => o !== c && inside(map, p, o.map(i => map.lines[i])));
      if (host) holeOf.set(c, host);
    }
    const root = c => { const seen = new Set(); while (holeOf.has(c) && !seen.has(c)) { seen.add(c); c = holeOf.get(c); } return c; };
    const merged = new Map();
    for (const c of loops) {
      const r = root(c);
      if (!merged.has(r)) merged.set(r, []);
      merged.get(r).push(...c);
    }
    const pieces = [...merged.values()].map(c => c.sort((a, b) => map.lines[a].id - map.lines[b].id))
      .sort((a, b) => map.lines[a[0]].id - map.lines[b[0]].id);
    sectorAreas[s] = [];
    for (const c of pieces) {
      const id = areas.length;
      areas.push({ id, sector: s, lines: c.map(i => map.lines[i].id), idx: c });
      sectorAreas[s].push(id);
      for (const i of c) {
        if (map.lines[i].frontSector === s) front[i] = id;
        if (map.lines[i].backSector === s) back[i] = id;
      }
    }
  });
  return { areas, sectorAreas, front, back };
}

// walls of each area, per graph (built on first use)
const areaWalls = new WeakMap();

// The area of a sector containing point (x, y): its only area, else the piece containing the point, else its first.
export function areaAt(map, graph, sector, x, y) {
  const list = graph.sectorAreas[sector] ?? [];
  if (list.length <= 1) return list[0] ?? null;
  let walls = areaWalls.get(graph);
  if (!walls) {
    const byId = new Map(map.lines.map(l => [l.id, l]));
    walls = graph.areas.map(a => a.lines.map(id => byId.get(id)));
    areaWalls.set(graph, walls);
  }
  for (const a of list) if (inside(map, { x, y }, walls[a])) return a;
  return list[0];
}

// Floor and ceiling heights each sector ends at once the triggers that move it have run, as Doom computes them from the
// neighbouring sectors' starting heights (P_FindLowestFloorSurrounding and friends). known: sectors whose end height
// is computed; other movers (stairs builders, generalized types) keep their start height and stay 'moving'.
// -> { floors, ceilings, known: Set of sector ids }
export function endHeights(map, lines) {
  const S = map.sectors;
  const adj = S.map(() => new Set());
  for (const l of map.lines) {
    if (l.backSector == null || l.frontSector == null || l.frontSector === l.backSector) continue;
    adj[l.frontSector].add(l.backSector); adj[l.backSector].add(l.frontSector);
  }
  const floors = S.map(s => s.floor), ceilings = S.map(s => s.ceiling), known = new Set();
  const nf = s => [...adj[s]].map(o => S[o].floor), nc = s => [...adj[s]].map(o => S[o].ceiling);
  const rules = [
    [/^Floor lower to lowest adjacent/i, s => Math.min(S[s].floor, ...nf(s)), 'f'],
    [/^Floor lower to 8 above highest adjacent/i, s => (nf(s).length ? Math.max(...nf(s)) : S[s].floor - 8) + 8, 'f'],
    [/^Floor lower to highest adjacent/i, s => (nf(s).length ? Math.max(...nf(s)) : S[s].floor), 'f'],
    [/^Floor raise to next higher/i, s => { const up = nf(s).filter(h => h > S[s].floor); return up.length ? Math.min(...up) : S[s].floor; }, 'f'],
    [/^Floor raise to lowest adjacent ceiling/i, s => (nc(s).length ? Math.min(...nc(s)) : S[s].floor), 'f'],
    [/^Ceiling raise to highest adjacent/i, s => (nc(s).length ? Math.max(...nc(s)) : S[s].ceiling), 'c'],
  ];
  for (const l of lines) {
    if (!['floor', 'ceiling'].includes(l.category)) continue;
    const rule = rules.find(([re]) => re.test(l.action ?? ''));
    if (!rule) continue;
    for (const s of l.affects ?? []) {
      if (s == null || !S[s] || known.has(s)) continue; // the first trigger listed decides
      if (rule[2] === 'f') floors[s] = rule[1](s); else ceilings[s] = rule[1](s);
      known.add(s);
    }
  }
  return { floors, ceilings, known };
}

// Gap links: across a lower area Z, two of its neighbours whose walls with Z are less than GAP_RANGE apart, whatever their
// heights (a run or jump over a pit). Impassable walls never take part. Both ways; cost = the distance.
function gapLinks(map, areas, links, floors) {
  const floor = a => floors[areas[a].sector];
  const byId = new Map(map.lines.map(l => [l.id, l]));
  const around = new Map();
  for (const l of links) {
    if (l.kind === 'blocked') continue;
    for (const [z, o] of [[l.a, l.b], [l.b, l.a]]) {
      if (!around.has(z)) around.set(z, []);
      around.get(z).push({ o, lines: l.lines.filter(id => !(byId.get(id).flags & ML_BLOCKING)) });
    }
  }
  const direct = new Set(links.map(l => `${l.a},${l.b}`));
  const best = new Map();
  for (const [z, list] of around) {
    const higher = list.filter(n => floor(n.o) > floor(z) && n.lines.length);
    for (let i = 0; i < higher.length; i++) {
      for (let j = i + 1; j < higher.length; j++) {
        const p = higher[i], q = higher[j];
        if (p.o === q.o) continue;
        const a = Math.min(p.o, q.o), b = Math.max(p.o, q.o);
        if (direct.has(`${a},${b}`)) continue;
        let d = Infinity;
        for (const x of p.lines) for (const y of q.lines) {
          const lx = byId.get(x), ly = byId.get(y);
          d = Math.min(d, segDist(map.vertices[lx.v1], map.vertices[lx.v2], map.vertices[ly.v1], map.vertices[ly.v2]));
        }
        const key = `${a},${b}`;
        if (d < GAP_RANGE && d < (best.get(key)?.d ?? Infinity)) best.set(key, { a, b, d });
      }
    }
  }
  return [...best.values()].sort((x, y) => x.a - y.a || x.b - y.b)
    .map(({ a, b, d }) => ({ a, b, kind: 'gap', ab: floor(b) <= floor(a) + MAX_STEP, ba: floor(a) <= floor(b) + MAX_STEP, lines: [], cost: d }));
}

// Connectivity of the map's areas (map: map.json; lines: lines.json special lines). Nodes are areas (pieces of sectors,
// see sectorPieces); for a map whose sectors are all one piece, area id = sector id.
// links: one per area pair joined by two-sided walls ({ a < b, kind, ab, ba, lines }), plus one per player teleport line
// ({ a: the area in front of it, b: the destination's area, kind 'teleport', ab: true, ba: false }). Kinds: blocked
// (impassable flag), door / keyed-door (a door sector on either side), lift, moving (a sector some other trigger moves),
// low (opening under 56), step (a climb over 24 one way), open; gap (a jump across a lower area, see gapLinks). Door, lift and moving sectors are passable whatever their
// current height (they move). edges[area]: passable directed edges { to, kind, cost } (centroid distance; teleports 64).
// -> { areas: [{ id, sector, lines }], sectorAreas, centroids, links, edges }
export function sectorGraph(map, lines) {
  const S = map.sectors;
  const pieces = sectorPieces(map);
  const cent = pieces.areas.map(a => {
    const vs = new Set();
    for (const i of a.idx) { vs.add(map.lines[i].v1); vs.add(map.lines[i].v2); }
    let x = 0, y = 0;
    for (const v of vs) { x += map.vertices[v].x; y += map.vertices[v].y; }
    return vs.size ? { x: x / vs.size, y: y / vs.size } : { x: 0, y: 0 };
  });
  const ends = endHeights(map, lines);
  const S2 = S.map((s, i) => ({ ...s, floor: ends.floors[i], ceiling: ends.ceilings[i] }));
  const door = new Map(), lift = new Set(), moving = new Set();
  for (const l of lines) {
    if (l.category === 'door') {
      const secs = [...(l.affects ?? [])];
      if (['DR', 'D1'].includes(l.trigger) && l.backSector != null) secs.push(l.backSector);
      for (const s of secs) door.set(s, door.get(s) || !!l.key);
    } else if (l.category === 'lift') for (const s of l.affects ?? []) lift.add(s);
    else if (l.category !== 'teleport' && l.trigger !== '-' && !String(l.trigger).startsWith('D')) {
      // a mover whose end height is known is linked at that height; the rest (stairs builders, generalized) pass
      for (const s of l.affects ?? []) if (!ends.known.has(s)) moving.add(s);
    }
  }
  const classify = (l, a, b) => {
    if (l.flags & ML_BLOCKING) return { kind: 'blocked', ab: false, ba: false };
    if (door.has(a.id) || door.has(b.id)) {
      return { kind: door.get(a.id) || door.get(b.id) ? 'keyed-door' : 'door', ab: true, ba: true };
    }
    if (lift.has(a.id) || lift.has(b.id)) return { kind: 'lift', ab: true, ba: true };
    if (moving.has(a.id) || moving.has(b.id)) return { kind: 'moving', ab: true, ba: true };
    if (Math.min(a.ceiling, b.ceiling) - Math.max(a.floor, b.floor) < MIN_GAP) return { kind: 'low', ab: false, ba: false };
    const ab = b.floor - a.floor <= MAX_STEP, ba = a.floor - b.floor <= MAX_STEP;
    return { kind: ab && ba ? 'open' : 'step', ab, ba };
  };
  const pairs = new Map();
  map.lines.forEach((l, i) => {
    const fa = pieces.front[i], bk = pieces.back[i];
    if (fa == null || bk == null || fa === bk) return;
    const lo = Math.min(fa, bk), hi = Math.max(fa, bk);
    // classified from the lower area's side, so ab / ba match a / b
    const c = classify(l, S2[pieces.areas[lo].sector], S2[pieces.areas[hi].sector]);
    const key = `${lo},${hi}`;
    const p = pairs.get(key);
    if (!p) pairs.set(key, { a: lo, b: hi, kind: c.kind, ab: c.ab, ba: c.ba, lines: [l.id] });
    else {
      p.lines.push(l.id);
      p.ab ||= c.ab; p.ba ||= c.ba;
      if (KIND_ORDER.indexOf(c.kind) < KIND_ORDER.indexOf(p.kind)) p.kind = c.kind;
    }
  });
  const links = [...pairs.values()].map(p => ({ ...p, lines: p.lines.sort((x, y) => x - y) }));
  links.push(...gapLinks(map, pieces.areas, links, ends.floors));
  const graph = {
    areas: pieces.areas.map(({ id, sector, lines: ls }) => ({ id, sector, lines: ls })),
    sectorAreas: pieces.sectorAreas, centroids: cent, links, edges: null,
    floors: ends.floors, ceilings: ends.ceilings,
  };
  const lineIdx = new Map(map.lines.map((l, i) => [l.id, i]));
  for (const l of lines) {
    if (l.category !== 'teleport' || l.monstersOnly || l.destination?.sector == null) continue;
    const i = lineIdx.get(l.id);
    const from = i != null ? pieces.front[i] : (pieces.sectorAreas[l.frontSector]?.[0] ?? null);
    const to = areaAt(map, graph, l.destination.sector, l.destination.x, l.destination.y);
    if (from == null || to == null) continue;
    links.push({ a: from, b: to, kind: 'teleport', ab: true, ba: false, lines: [l.id] });
  }
  const edges = cent.map(() => []);
  const dist = (a, b) => Math.hypot(cent[a].x - cent[b].x, cent[a].y - cent[b].y);
  for (const l of links) {
    const cost = l.kind === 'teleport' ? TELEPORT_COST : l.kind === 'gap' ? l.cost : dist(l.a, l.b);
    if (l.ab) edges[l.a].push({ to: l.b, kind: l.kind, cost });
    if (l.ba) edges[l.b].push({ to: l.a, kind: l.kind, cost });
  }
  graph.edges = edges;
  return graph;
}

// Areas reachable from a start area over passable edges (opts.jumps false: gap links left out).
export function reachable(graph, start, { jumps = true } = {}) {
  const seen = new Set([start]), queue = [start];
  while (queue.length) {
    const s = queue.shift();
    for (const e of graph.edges[s] ?? []) if ((jumps || e.kind !== 'gap') && !seen.has(e.to)) { seen.add(e.to); queue.push(e.to); }
  }
  return seen;
}

// Neighbours over any geometric link (teleport links left out), as an adjacency list of areas.
function neighbours(graph) {
  const n = graph.edges.map(() => new Set());
  for (const l of graph.links) if (l.kind !== 'teleport' && l.kind !== 'gap') { n[l.a].add(l.b); n[l.b].add(l.a); }
  return n;
}

// Things (things.json) with the area they stand in.
export function placeThings(map, graph, things) {
  return things.map(t => ({ ...t, area: areaAt(map, graph, t.sector, t.x, t.y) }));
}

const isTrigger = l => l.category !== 'teleport' && l.trigger !== '-' && !String(l.trigger ?? '').startsWith('D');

// Each walk-over / switch / gun trigger (W1/WR/S1/SR/G1/GR; manual doors and teleports left out), in line order:
// sectors it moves; closets = areas the player cannot reach from the start area that border its areas (transitively);
// monsters placed (on this skill) in either; teleportsTo = destination areas of monster-only teleport lines in them.
// things may carry their area (placeThings); otherwise a thing is in its sector's first area.
// -> [{ line, special, trigger, action, tag, sectors, closets, monsters: [{ thing, name, sector }], teleportsTo }]
export function triggerTable(lines, things, graph, startArea) {
  const reach = reachable(graph, startArea);
  const nb = neighbours(graph);
  const areaOf = t => t.area ?? graph.sectorAreas[t.sector]?.[0] ?? null;
  const lineAreas = new Map();
  for (const a of graph.areas) for (const id of a.lines) {
    if (!lineAreas.has(id)) lineAreas.set(id, []);
    lineAreas.get(id).push(a.id);
  }
  const tpDest = new Map(graph.links.filter(l => l.kind === 'teleport').map(l => [l.lines[0], l.b]));
  const monsterTp = lines.filter(l => l.category === 'teleport' && l.monstersOnly && l.destination?.sector != null);
  return lines.filter(isTrigger).sort((a, b) => a.id - b.id).map(l => {
    const sectors = [...new Set(l.affects ?? [])].sort((a, b) => a - b);
    const own = new Set(sectors.flatMap(s => graph.sectorAreas[s] ?? []));
    const closet = new Set(), queue = [...own];
    while (queue.length) {
      const s = queue.shift();
      for (const n of nb[s] ?? []) {
        if (reach.has(n) || closet.has(n) || own.has(n)) continue;
        closet.add(n); queue.push(n);
      }
    }
    const inside = new Set([...own, ...closet]);
    const monsters = things.filter(t => t.spawns && t.category === 'monster' && inside.has(areaOf(t)))
      .map(t => ({ thing: t.id, name: t.name, sector: t.sector }));
    const teleportsTo = [...new Set(monsterTp
      .filter(t => (lineAreas.get(t.id) ?? graph.sectorAreas[t.frontSector] ?? []).some(a => inside.has(a)))
      .map(t => tpDest.get(t.id) ?? graph.sectorAreas[t.destination.sector]?.[0]))].filter(x => x != null).sort((a, b) => a - b);
    return { line: l.id, special: l.special, trigger: l.trigger, action: l.action, tag: l.tag, sectors,
      closets: [...closet].sort((a, b) => a - b), monsters, teleportsTo };
  });
}

const BIG_ITEMS = new Set([2013, 83, 8]); // soulsphere, megasphere, backpack
const SEED_ORDER = ['start', 'key', 'weapon', 'item', 'secret', 's1', 'exit'];

// Landmark seeds a region grows from (things carry their area, see placeThings):
//   start (player 1 start), key:<thing>, weapon:<thing>, item:<thing> (powerups, soulsphere, megasphere, backpack),
//   secret:<sector>, s1:<line> (the area in front of an S1 switch), exit:<line> (the exit switch or line).
// Only things placed on this skill. Ordered by kind, then id. -> [{ id, kind, area, sector, label }]
export function autoSeeds(things, lines, sectors, graph) {
  const out = [];
  const lower = s => String(s ?? '').toLowerCase();
  const areaOf = t => t.area ?? graph.sectorAreas[t.sector]?.[0] ?? null;
  for (const t of things) {
    if (!t.spawns) continue;
    let kind = null;
    if (t.type === 1) kind = 'start';
    else if (t.category === 'key') kind = 'key';
    else if (t.category === 'weapon') kind = 'weapon';
    else if (t.category === 'powerup' || BIG_ITEMS.has(t.type)) kind = 'item';
    if (!kind) continue;
    out.push({ id: kind === 'start' ? 'start' : `${kind}:${t.id}`, kind, area: areaOf(t), sector: t.sector,
      label: kind === 'start' ? 'start' : lower(t.name), n: t.id });
  }
  for (const s of sectors) {
    if (s.secret) out.push({ id: `secret:${s.id}`, kind: 'secret', area: graph.sectorAreas[s.id]?.[0] ?? null, sector: s.id,
      label: `secret (sector ${s.id})`, n: s.id });
  }
  const frontArea = l => graph.areas.find(a => a.sector === l.frontSector && a.lines.includes(l.id))?.id
    ?? graph.sectorAreas[l.frontSector]?.[0] ?? null;
  for (const l of lines) {
    if (l.category === 'exit') {
      out.push({ id: `exit:${l.id}`, kind: 'exit', area: frontArea(l), sector: l.frontSector, label: 'exit', n: l.id });
    } else if (l.trigger === 'S1') {
      out.push({ id: `s1:${l.id}`, kind: 's1', area: frontArea(l), sector: l.frontSector,
        label: `S1 ${lower(l.action)}${l.tag ? ` (tag ${l.tag})` : ''}`, n: l.id });
    }
  }
  return out.sort((a, b) => SEED_ORDER.indexOf(a.kind) - SEED_ORDER.indexOf(b.kind) || a.n - b.n)
    .map(({ n, ...s }) => s);
}

// Multi-source shortest paths: sources [[area, rank]], next(area) -> [{ to, cost }]. Returns best rank per area (lowest
// distance; equal distance: lowest rank). Only areas in `open` (a predicate) are entered.
function nearest(n, sources, next, open = () => true) {
  const dist = new Array(n).fill(Infinity), rank = new Array(n).fill(null);
  const heap = [];
  const push = (d, r, a) => { heap.push([d, r, a]); heap.sort((x, y) => x[0] - y[0] || x[1] - y[1]); };
  for (const [a, r] of sources) if (d0(a, r)) push(0, r, a);
  function d0(a, r) { if (dist[a] < 0 || (dist[a] === 0 && rank[a] <= r)) return false; dist[a] = 0; rank[a] = r; return true; }
  const done = new Set();
  while (heap.length) {
    const [d, r, a] = heap.shift();
    if (done.has(a)) continue;
    done.add(a);
    for (const e of next(a)) {
      if (!open(e.to)) continue;
      const nd = d + e.cost;
      if (nd < dist[e.to] || (nd === dist[e.to] && r < rank[e.to])) { dist[e.to] = nd; rank[e.to] = r; push(nd, r, e.to); }
    }
  }
  return rank;
}

// Regions from seeds ([{ id, area, label }], in priority order). Seeds sharing an area make one region (id: the first
// seed's; name: the seeds' labels joined). Every other area joins the region nearest by walking (passable edges;
// equal distance: the region listed first). opts.playable (a Set): only those areas get a region or are walked through
// (seeds elsewhere are dropped); opts.walkable (a Set): regions grow only through these, the other playable areas join
// the nearest region by wall afterwards; opts.rooms (room per area, roomsOf): a room is never split. opts.pins { area: regionId } overrides; opts.triggers (triggerTable): an
// area no seed reaches that is one of a trigger's closets joins the region of its first teleport destination, else of
// the trigger's own areas; any other leftover joins the region nearest over any wall (impassable ones too).
// A region whose seed's room went to another region is absorbed by it (its seeds move there).
// -> { regions: [{ id, name, seeds, areas }], areaRegion: [region id | null per area], absorbed: [{ id, into }] }
export function assignRegions(graph, seeds, opts = {}) {
  const { pins = {}, triggers = [], playable = null, rooms = null, walkable = null } = opts;
  const n = graph.edges.length;
  const open = a => !playable || playable.has(a);
  // regions grow only through walkable areas; other playable areas are placed afterwards by nearest wall
  const walk = a => open(a) && (!walkable || walkable.has(a));
  const regions = [];
  const byArea = new Map();
  for (const s of seeds) {
    if (s.area == null || !open(s.area)) continue;
    if (byArea.has(s.area)) {
      const r = byArea.get(s.area);
      r.seeds.push(s.id);
      if (!r.labels.includes(s.label)) r.labels.push(s.label);
    } else {
      const r = { id: s.id, seeds: [s.id], labels: [s.label], area: s.area };
      byArea.set(s.area, r);
      regions.push(r);
    }
  }
  // any seed id names its region (seeds merged into another seed's area name that region)
  const index = new Map(regions.flatMap((r, i) => r.seeds.map(id => [id, i])));
  // walking edges only: a jump (gap) decides what is playable, not which region a room belongs to
  const rank = nearest(n, regions.map((r, i) => [r.area, i]), a => graph.edges[a].filter(e => e.kind !== 'gap'), walk);
  const areaRegion = rank.map(r => (r == null ? null : regions[r].id));
  // closets: the region their trigger releases into
  for (const t of triggers) {
    const target = [...(t.teleportsTo ?? []), ...(t.sectors ?? []).flatMap(s => graph.sectorAreas[s] ?? [])]
      .map(a => areaRegion[a]).find(r => r != null);
    if (target == null) continue;
    for (const a of t.closets ?? []) if (areaRegion[a] == null && open(a)) areaRegion[a] = target;
  }
  // other leftovers: nearest over any wall
  if (areaRegion.some((r, a) => r == null && open(a))) {
    const nb = graph.edges.map(() => []);
    const c = graph.centroids, dist = (a, b) => Math.hypot(c[a].x - c[b].x, c[a].y - c[b].y);
    for (const l of graph.links) if (l.kind !== 'teleport' && l.kind !== 'gap') { nb[l.a].push({ to: l.b, cost: dist(l.a, l.b) }); nb[l.b].push({ to: l.a, cost: dist(l.a, l.b) }); }
    const fixed = areaRegion.map((r, a) => [a, r]).filter(([, r]) => r != null).map(([a, r]) => [a, index.get(r)]);
    const r2 = nearest(n, fixed, a => nb[a], open);
    areaRegion.forEach((r, a) => { if (r == null && open(a) && r2[a] != null) areaRegion[a] = regions[r2[a]].id; });
  }
  // rooms are never split: the region of a seed inside the room (the first listed), else the region most of it chose
  if (rooms) {
    const members = new Map();
    areaRegion.forEach((r, a) => { if (r != null) { const k = rooms[a]; if (!members.has(k)) members.set(k, []); members.get(k).push(a); } });
    const seedRoom = new Map();
    for (const r of regions) if (!seedRoom.has(rooms[r.area])) seedRoom.set(rooms[r.area], r.id);
    for (const [k, list] of members) {
      let pick = seedRoom.get(k);
      if (pick == null) {
        const count = new Map();
        for (const a of list) count.set(areaRegion[a], (count.get(areaRegion[a]) ?? 0) + 1);
        pick = [...count].sort((x, y) => y[1] - x[1] || index.get(x[0]) - index.get(y[0]))[0][0];
      }
      for (const a of list) areaRegion[a] = pick;
    }
  }
  // regions left without areas (their seed's room went to another region) are absorbed by that region
  const absorbed = [];
  for (const r of regions) {
    if (areaRegion.includes(r.id)) continue;
    const into = areaRegion[r.area];
    const target = regions.find(x => x.id === into);
    if (!target) continue;
    target.seeds.push(...r.seeds);
    r.gone = true;
    absorbed.push({ id: r.id, into });
  }
  for (const [a, r] of Object.entries(pins)) if (index.has(r) && Number(a) < n) areaRegion[Number(a)] = regions[index.get(r)].id;
  return {
    regions: regions.filter(r => !r.gone).map(r => ({ id: r.id, name: r.labels.join(' + '), seeds: r.seeds,
      areas: areaRegion.map((x, a) => (x === r.id ? a : -1)).filter(a => a >= 0) })),
    areaRegion, absorbed,
  };
}

// Names made unique in order: the second 'shotgun' becomes 'shotgun 2', the third 'shotgun 3'.
function numbered(names, taken = []) {
  const count = new Map();
  for (const n of taken) count.set(n, (count.get(n) ?? 0) + 1);
  return names.map(n => {
    const c = (count.get(n) ?? 0) + 1;
    count.set(n, c);
    return c === 1 ? n : `${n} ${c}`;
  });
}

// A new regions.json from the auto seeds: { seeds: [{ id, name }], exclude: [], sectors: {} }.
export function createRegionsConfig(auto) {
  const names = numbered(auto.map(s => s.label));
  return { seeds: auto.map((s, i) => ({ id: s.id, name: names[i] })), exclude: [], sectors: {} };
}

// regions.json -> the seeds and pins assignRegions uses. The file decides:
//   seeds: [{ id, name, sector?, x?, y? }] in priority order. Without a sector an entry names an auto seed (its area);
//     with one it is the user's own seed (the area of that sector containing x, y, or its first).
//   exclude: auto seed ids not to use. sectors: { sector: region (seed) id } pins every area of a sector.
// Auto seeds neither listed nor excluded are appended to the file (changed: true) with a warning. Problems are warned
// and skipped, never fatal; a file that is not an object with a seeds list throws.
// -> { seeds: [{ id, area, sector, label }], pins: { area: id }, warnings, config, changed }
export function resolveRegionsConfig(config, auto, map, graph) {
  if (!config || typeof config !== 'object' || Array.isArray(config) || !Array.isArray(config.seeds)) {
    throw new Error('regions.json must be an object with a "seeds" list');
  }
  const warnings = [];
  const autoById = new Map(auto.map(s => [s.id, s]));
  const exclude = new Set(Array.isArray(config.exclude) ? config.exclude : []);
  const seeds = [], seen = new Set();
  for (const e of config.seeds) {
    const id = e?.id;
    if (id == null) { warnings.push('a seed without an id (skipped)'); continue; }
    if (seen.has(id)) { warnings.push(`seed ${id}: listed twice (the first one counts)`); continue; }
    seen.add(id);
    if (e.sector != null) {
      const sec = Number(e.sector);
      if (!Number.isInteger(sec) || !graph.sectorAreas[sec]?.length) { warnings.push(`seed ${id}: no sector ${e.sector}`); continue; }
      const area = e.x != null && e.y != null ? areaAt(map, graph, sec, Number(e.x), Number(e.y)) : graph.sectorAreas[sec][0];
      seeds.push({ id, area, sector: sec, label: e.name ?? id });
    } else if (autoById.has(id)) {
      if (exclude.has(id)) continue;
      const a = autoById.get(id);
      seeds.push({ id, area: a.area, sector: a.sector, label: e.name ?? a.label });
    } else warnings.push(`seed ${id}: not on this map (kept in regions.json, skipped)`);
  }
  let out = config, changed = false;
  const fresh = auto.filter(s => !seen.has(s.id) && !exclude.has(s.id));
  if (fresh.length) {
    const names = numbered(fresh.map(s => s.label), config.seeds.map(e => e?.name).filter(Boolean)
      .map(n => n.replace(/ \d+$/, '')));
    out = { ...config, seeds: [...config.seeds, ...fresh.map((s, i) => ({ id: s.id, name: names[i] }))] };
    changed = true;
    fresh.forEach((s, i) => {
      seeds.push({ id: s.id, area: s.area, sector: s.sector, label: names[i] });
      warnings.push(`new seed ${s.id} (${names[i]}) added to regions.json`);
    });
  }
  const ids = new Set(seeds.map(s => s.id));
  const pins = {};
  for (const [k, v] of Object.entries(config.sectors && typeof config.sectors === 'object' ? config.sectors : {})) {
    if (!ids.has(v)) { warnings.push(`sectors.${k}: no region ${v}`); continue; }
    const list = graph.sectorAreas[Number(k)];
    if (!list?.length) { warnings.push(`sectors.${k}: no sector ${k}`); continue; }
    for (const a of list) pins[a] = v;
  }
  return { seeds, pins, warnings, config: out, changed };
}

const ENCLOSED_SHARE = 0.9;  // a region with this share of its boundary on one region is enclosed by it
const SMALL_PERIMETER = 768; // a region with a shorter boundary is small (a 256 x 128 room has 768)
const PROTECTED = /^(key|secret|exit):|^start$/;

// Each region's boundary: total wall length between it and anything else, the part that is solid wall (one-sided, or
// facing an unplaced area) and the length shared with each other region. -> Map(id -> { total, solid, by: Map })
function boundaries(map, graph, areaRegion) {
  const lineAreas = new Map();
  for (const a of graph.areas) for (const id of a.lines) {
    if (!lineAreas.has(id)) lineAreas.set(id, []);
    lineAreas.get(id).push(a.id);
  }
  const out = new Map();
  const at = id => { if (!out.has(id)) out.set(id, { total: 0, solid: 0, by: new Map() }); return out.get(id); };
  for (const l of map.lines) {
    const a = map.vertices[l.v1], b = map.vertices[l.v2];
    const len = Math.hypot(a.x - b.x, a.y - b.y);
    const rs = (lineAreas.get(l.id) ?? []).map(x => areaRegion[x]);
    if (l.backSector == null || rs.length < 2) {
      if (rs[0] != null) { at(rs[0]).total += len; at(rs[0]).solid += len; }
      continue;
    }
    const [x, y] = rs;
    if (x === y) continue;
    for (const [p, q] of [[x, y], [y, x]]) {
      if (p == null) continue;
      const s = at(p);
      s.total += len;
      if (q == null) s.solid += len; else s.by.set(q, (s.by.get(q) ?? 0) + len);
    }
  }
  return out;
}

// Folds regions into a neighbour, one at a time until none qualifies (assigned: assignRegions output):
//   enclosed: at least 90% of its boundary on one region -> into that region;
//   small: a boundary under 768 units -> into the neighbour it shares the most wall with (ties: the region listed first).
// Regions seeded by a key, secret, exit or the start, and regions with a seed in opts.keep, never fold. The region
// folded into keeps its id and name and gains the folded seeds and areas.
// -> { regions, areaRegion, folded: [{ id, into, reason }] }
export function foldRegions(map, graph, assigned, opts = {}) {
  const keep = new Set(opts.keep ?? []);
  let regions = assigned.regions.map(r => ({ ...r, seeds: [...r.seeds], areas: [...r.areas] }));
  const areaRegion = [...assigned.areaRegion];
  const folded = [];
  for (;;) {
    const order = new Map(regions.map((r, i) => [r.id, i]));
    const stats = boundaries(map, graph, areaRegion);
    let move = null;
    for (const r of regions) {
      if (r.seeds.some(s => PROTECTED.test(s) || keep.has(s))) continue;
      const s = stats.get(r.id);
      if (!s || !s.by.size) continue;
      const [top, len] = [...s.by].sort((a, b) => b[1] - a[1] || order.get(a[0]) - order.get(b[0]))[0];
      if (len >= ENCLOSED_SHARE * s.total) { move = { id: r.id, into: top, reason: 'enclosed' }; break; }
      if (s.total < SMALL_PERIMETER) { move = { id: r.id, into: top, reason: 'small' }; break; }
    }
    if (!move) break;
    const from = regions.find(r => r.id === move.id), into = regions.find(r => r.id === move.into);
    into.seeds.push(...from.seeds);
    into.areas = [...into.areas, ...from.areas].sort((a, b) => a - b);
    areaRegion.forEach((x, i) => { if (x === move.id) areaRegion[i] = move.into; });
    regions = regions.filter(r => r !== from);
    folded.push(move);
  }
  return { regions, areaRegion, folded };
}

// Rooms as the automap shows them: areas joined across two-sided lines hidden from the automap (ML_DONTDRAW), e.g. a
// floor-detail sector inside a room. -> room id (its lowest area id) per area
export function roomsOf(map, graph) {
  const flags = new Map(map.lines.map(l => [l.id, l.flags]));
  const parent = graph.areas.map((_, i) => i);
  const find = x => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  for (const l of graph.links) {
    if (l.kind === 'teleport' || l.kind === 'gap' || !l.lines.length || !l.lines.every(id => flags.get(id) & ML_DONTDRAW)) continue;
    const a = find(l.a), b = find(l.b);
    if (a !== b) parent[Math.max(a, b)] = Math.min(a, b);
  }
  return graph.areas.map(a => find(a.id));
}

const PRESS_RANGE = 128; // use range 64 + player radius 16, with slack for where the player stands

// distance between segments p1-p2 and q1-q2 (no intersection test needed for walls of one map)
function segDist(p1, p2, q1, q2) {
  const pt = (p, a, b) => {
    const dx = b.x - a.x, dy = b.y - a.y, len = dx * dx + dy * dy;
    const u = len ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len)) : 0;
    return Math.hypot(p.x - (a.x + u * dx), p.y - (a.y + u * dy));
  };
  return Math.min(pt(p1, q1, q2), pt(p2, q1, q2), pt(q1, p1, p2), pt(q2, p1, p2));
}

// The playable area a switch line is pressed from: the playable area with a wall closest to the line, less than 128
// units away (a switch in an alcove the player never enters is pressed from the floor outside). null when none.
export function pressArea(map, graph, lineId, playable) {
  const line = map.lines.find(l => l.id === lineId);
  if (!line) return null;
  const V = map.vertices, a1 = V[line.v1], a2 = V[line.v2];
  const byId = new Map(map.lines.map(l => [l.id, l]));
  let best = null, bestD = PRESS_RANGE;
  for (const ar of graph.areas) {
    if (!playable.has(ar.id)) continue;
    for (const id of ar.lines) {
      const l = byId.get(id);
      const d = segDist(a1, a2, V[l.v1], V[l.v2]);
      if (d < bestD || (d === bestD && best != null && ar.id < best)) { bestD = d; best = ar.id; }
    }
  }
  return best;
}

// ---- passability sections (BL5 rework) ----
const OPEN_MIN = 128;      // an opening narrower than this always separates sections
const OPEN_RATIO = 0.15;   // ... and so does one narrower than this share of the smaller side's outline
const SMALL_OUTLINE = 768; // a piece with a shorter outline is small (a leftover or a ledge)
const PASSAGE_KINDS = new Set(['open', 'door', 'lift', 'moving', 'gap']);

// Sections: stretches of the map you can move around in both directions. Pieces join across two-way passages (open
// walls, plain doors, lifts; moving floors and jumps only within 24 units of height), widest opening first, unless the
// opening is under 128 units or under 15% of the smaller side's outline. One-way drops, teleports, keyed doors and
// impassable walls never join. Areas split only by lines hidden from the automap start joined (floors within 24). Then
// small pieces join a neighbour through a two-way passage (the one they share the most passage with), and small pieces
// left on their own (ledges reached by drops) join the neighbour closest to their height. opts.playable: the areas to
// cover. -> section id per area (numbered from 0 by lowest area id), null outside playable
export function passabilitySections(map, graph, opts = {}) {
  const { playable = new Set(graph.areas.map(a => a.id)) } = opts;
  const V = map.vertices;
  const byId = new Map(map.lines.map(l => [l.id, l]));
  const floor = a => (graph.floors ?? map.sectors.map(s => s.floor))[graph.areas[a].sector];
  const len = l => Math.hypot(V[l.v1].x - V[l.v2].x, V[l.v1].y - V[l.v2].y);
  const width = l => l.lines.filter(id => !(byId.get(id).flags & ML_BLOCKING)).reduce((s, id) => s + len(byId.get(id)), 0);
  const parent = graph.areas.map((_, i) => i);
  const find = x => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  const join = (a, b) => { a = find(a); b = find(b); if (a !== b) parent[Math.max(a, b)] = Math.min(a, b); };
  const both = l => playable.has(l.a) && playable.has(l.b);
  const passage = l => PASSAGE_KINDS.has(l.kind) && l.ab && l.ba && both(l)
    && ((l.kind !== 'gap' && l.kind !== 'moving') || Math.abs(floor(l.a) - floor(l.b)) <= MAX_STEP);

  // hidden-line rooms (a hidden ledge edge is still a drop: only floors within 24)
  for (const l of graph.links) {
    if (l.kind === 'teleport' || l.kind === 'gap' || !l.lines.length) continue;
    if (l.lines.every(id => byId.get(id).flags & ML_DONTDRAW) && Math.abs(floor(l.a) - floor(l.b)) <= MAX_STEP) join(l.a, l.b);
  }

  // agglomerate across passages, widest first, refusing narrow openings (absolute, and relative to the smaller side)
  const lineAreas = new Map();
  for (const a of graph.areas) for (const id of a.lines) {
    if (!lineAreas.has(id)) lineAreas.set(id, []);
    lineAreas.get(id).push(a.id);
  }
  const outline = new Map();
  for (const l of map.lines) for (const a of lineAreas.get(l.id) ?? []) outline.set(find(a), (outline.get(find(a)) ?? 0) + len(l));
  const pairWidth = new Map();
  for (const l of graph.links) {
    if (!passage(l)) continue;
    const a = find(l.a), b = find(l.b);
    if (a === b) continue;
    const k = a < b ? `${a},${b}` : `${b},${a}`;
    pairWidth.set(k, (pairWidth.get(k) ?? 0) + (l.kind === 'gap' ? OPEN_MIN : width(l)));
  }
  for (;;) {
    const cur = new Map();
    for (const [k, w] of pairWidth) {
      const [x, y] = k.split(',').map(Number);
      const a = find(x), b = find(y);
      if (a === b) continue;
      const kk = a < b ? `${a},${b}` : `${b},${a}`;
      cur.set(kk, (cur.get(kk) ?? 0) + w);
    }
    let best = null;
    for (const [k, w] of cur) {
      if (w < OPEN_MIN) continue;
      const [a, b] = k.split(',').map(Number);
      if (w < OPEN_RATIO * Math.min(outline.get(a) ?? 0, outline.get(b) ?? 0)) continue;
      if (!best || w > best[1]) best = [k, w];
    }
    if (!best) break;
    const [a, b] = best[0].split(',').map(Number);
    const total = (outline.get(a) ?? 0) + (outline.get(b) ?? 0) - 2 * best[1];
    join(a, b);
    outline.set(find(a), total);
  }

  // outlines of the current pieces: walls between a piece and anything else
  const pieceOutlines = () => {
    const per = new Map();
    for (const l of map.lines) {
      const as = (lineAreas.get(l.id) ?? []).filter(a => playable.has(a)).map(find);
      const uniq = [...new Set(as)];
      if (uniq.length === 1 && as.length === 2) continue;
      for (const r of uniq) per.set(r, (per.get(r) ?? 0) + len(l));
    }
    return per;
  };
  // small pieces join through two-way passages (preferring a neighbour that is not small)
  for (let round = 0; round < 3; round++) {
    const per = pieceOutlines();
    const small = r => (per.get(r) ?? 0) < SMALL_OUTLINE;
    const share = new Map();
    for (const l of graph.links) {
      if (!passage(l)) continue;
      const a = find(l.a), b = find(l.b);
      if (a === b) continue;
      const w = width(l) || 1;
      for (const [x, y] of [[a, b], [b, a]]) {
        if (!share.has(x)) share.set(x, new Map());
        share.get(x).set(y, (share.get(x).get(y) ?? 0) + w);
      }
    }
    const roots = [...new Set([...playable].map(find))];
    for (const r of roots) {
      if (!small(r) || !share.get(r)) continue;
      const nb = [...share.get(r)];
      const pick = nb.filter(([y]) => !small(y)).sort((x, y) => y[1] - x[1])[0] ?? nb.sort((x, y) => y[1] - x[1])[0];
      if (pick) join(r, pick[0]);
    }
  }
  // ledges: small pieces still on their own join the neighbour whose floor along the shared wall is closest in height
  for (let round = 0; round < 4; round++) {
    const per = pieceOutlines();
    const small = r => (per.get(r) ?? 0) < SMALL_OUTLINE;
    const best = new Map();
    for (const l of graph.links) {
      if (l.kind === 'teleport' || l.kind === 'gap' || l.kind === 'blocked' || !both(l)) continue;
      const a = find(l.a), b = find(l.b);
      if (a === b) continue;
      for (const [x, y, ax, ay] of [[a, b, l.a, l.b], [b, a, l.b, l.a]]) {
        if (!small(x)) continue;
        const d = Math.abs(floor(ax) - floor(ay)), w = width(l);
        const c = best.get(x);
        if (!c || d < c.d || (d === c.d && w > c.w)) best.set(x, { y, d, w });
      }
    }
    if (!best.size) break;
    for (const [x, { y }] of best) join(x, y);
  }
  const ids = new Map();
  return graph.areas.map(a => {
    if (!playable.has(a.id)) return null;
    const r = find(a.id);
    if (!ids.has(r)) ids.set(r, ids.size);
    return ids.get(r);
  });
}

// Regions from sections: a section takes its name from the seeds inside it (several: names joined, in seed order) and
// the first seed's id; a section with none is 'unnamed N' (id section:<its lowest area>). opts.pins { area: seed id }
// moves areas to that seed's region. Seeds in areas with no section are dropped. Regions with the same name (case and
// outer spaces aside) merge into the first, adjacent or not.
// -> { regions: [{ id, name, seeds, areas }], areaRegion }
export function regionsFromSections(sectionOf, seeds, opts = {}) {
  const { pins = {} } = opts;
  const bySection = new Map();
  for (const s of seeds) {
    const k = s.area == null ? null : sectionOf[s.area];
    if (k == null) continue;
    if (!bySection.has(k)) bySection.set(k, []);
    bySection.get(k).push(s);
  }
  const regionOf = new Map(), regions = [];
  let unnamed = 0;
  sectionOf.forEach((k, a) => {
    if (k == null || regionOf.has(k)) return;
    const ss = bySection.get(k) ?? [];
    const labels = [...new Set(ss.map(s => s.label))];
    const r = ss.length
      ? { id: ss[0].id, name: labels.join(' + '), seeds: ss.map(s => s.id), areas: [] }
      : { id: `section:${a}`, name: `unnamed ${++unnamed}`, seeds: [], areas: [] };
    regionOf.set(k, r);
    regions.push(r);
  });
  // regions given the same name (case and outer spaces aside) are one region, adjacent or not: the first keeps its id
  const byName = new Map();
  for (const r of regions) {
    if (!r.seeds.length) continue;
    const key = r.name.trim().toLowerCase();
    const first = byName.get(key);
    if (first) { first.seeds.push(...r.seeds); r.mergedInto = first; } else byName.set(key, r);
  }
  const live = r => r.mergedInto ?? r;
  const seedRegion = new Map(regions.filter(r => !r.mergedInto).flatMap(r => r.seeds.map(id => [id, r])));
  const areaRegion = sectionOf.map(k => (k == null ? null : live(regionOf.get(k)).id));
  for (const [a, id] of Object.entries(pins)) {
    const r = seedRegion.get(id);
    if (r && Number(a) < areaRegion.length) areaRegion[Number(a)] = r.id;
  }
  for (const r of regions) r.areas = areaRegion.map((x, a) => (x === r.id ? a : -1)).filter(a => a >= 0);
  return { regions: regions.filter(r => !r.mergedInto && (r.areas.length || r.seeds.length)), areaRegion };
}
