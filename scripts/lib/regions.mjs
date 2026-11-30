// Map structure (BL5): sector connectivity graph, trigger table, landmark seeds and regions. Pure functions over the
// prepared map data (map.json geometry, lines.json special lines, things.json, sectors.json); scripts/regions.mjs does
// the I/O.

const MAX_STEP = 24;   // highest climbable floor rise
const MIN_GAP = 56;    // player height: the smallest opening the player fits through
const TELEPORT_COST = 64;
const ML_BLOCKING = 1;

// link kinds, most passable first: decides a pair's kind when several walls join it
const KIND_ORDER = ['open', 'door', 'keyed-door', 'lift', 'moving', 'step', 'low', 'blocked'];

// Sector centroids: the mean of the distinct vertices of each sector's walls.
function centroids(map) {
  const pts = map.sectors.map(() => new Set());
  for (const l of map.lines) for (const s of [l.frontSector, l.backSector]) if (s != null) { pts[s].add(l.v1); pts[s].add(l.v2); }
  return pts.map(set => {
    if (!set.size) return { x: 0, y: 0 };
    let x = 0, y = 0;
    for (const i of set) { x += map.vertices[i].x; y += map.vertices[i].y; }
    return { x: x / set.size, y: y / set.size };
  });
}

// Sector connectivity (map: map.json; lines: lines.json special lines).
// links: one per sector pair joined by two-sided walls ({ a < b, kind, ab, ba, lines }), plus one per player teleport line
// ({ a: its front sector, b: the destination sector, kind 'teleport', ab: true, ba: false }). Kinds: blocked (impassable
// flag), door / keyed-door (a door sector on either side), lift, moving (a sector some other trigger moves), low (opening
// under 56), step (a climb over 24 one way), open. Door, lift and moving sectors are passable whatever their current
// height (they move). edges[s]: passable directed edges { to, kind, cost } (cost: centroid distance; teleports 64).
// -> { centroids, links, edges }
export function sectorGraph(map, lines) {
  const S = map.sectors;
  const cent = centroids(map);
  const door = new Map(), lift = new Set(), moving = new Set();
  for (const l of lines) {
    if (l.category === 'door') {
      const secs = [...(l.affects ?? [])];
      if (['DR', 'D1'].includes(l.trigger) && l.backSector != null) secs.push(l.backSector);
      for (const s of secs) door.set(s, door.get(s) || !!l.key);
    } else if (l.category === 'lift') for (const s of l.affects ?? []) lift.add(s);
    else if (l.category !== 'teleport' && l.trigger !== '-' && !String(l.trigger).startsWith('D')) {
      for (const s of l.affects ?? []) moving.add(s);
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
  for (const l of map.lines) {
    if (l.backSector == null || l.frontSector == null || l.frontSector === l.backSector) continue;
    const lo = Math.min(l.frontSector, l.backSector), hi = Math.max(l.frontSector, l.backSector);
    const c = classify(l, S[lo], S[hi]);
    const key = `${lo},${hi}`;
    const p = pairs.get(key);
    if (!p) pairs.set(key, { a: lo, b: hi, kind: c.kind, ab: c.ab, ba: c.ba, lines: [l.id] });
    else {
      p.lines.push(l.id);
      p.ab ||= c.ab; p.ba ||= c.ba;
      if (KIND_ORDER.indexOf(c.kind) < KIND_ORDER.indexOf(p.kind)) p.kind = c.kind;
    }
  }
  const links = [...pairs.values()].map(p => ({ ...p, lines: p.lines.sort((x, y) => x - y) }));
  for (const l of lines) {
    if (l.category !== 'teleport' || l.monstersOnly || l.frontSector == null || l.destination?.sector == null) continue;
    links.push({ a: l.frontSector, b: l.destination.sector, kind: 'teleport', ab: true, ba: false, lines: [l.id] });
  }
  const edges = S.map(() => []);
  const dist = (a, b) => Math.hypot(cent[a].x - cent[b].x, cent[a].y - cent[b].y);
  for (const l of links) {
    const cost = l.kind === 'teleport' ? TELEPORT_COST : dist(l.a, l.b);
    if (l.ab) edges[l.a].push({ to: l.b, kind: l.kind, cost });
    if (l.ba) edges[l.b].push({ to: l.a, kind: l.kind, cost });
  }
  return { centroids: cent, links, edges };
}
