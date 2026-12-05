// Regions compared with their neighbours (user, 2026-12-05), for naming them: relative height and direction, area
// groups with each region's height rank and side, its role in the layout, entrances between groups, the nearest region of
// another group, and monster density against its group. Pure: data in, data out.

const COMPASS = ['E', 'NE', 'N', 'NW', 'W', 'SW', 'S', 'SE'];
const compass = (dx, dy) => COMPASS[((Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) % 8) + 8) % 8];

// Centre of every sector from its lines (the polygon centroid; front side on the right of v1 -> v2, holes subtract).
// -> { sectorId: { x, y } }
export function sectorCentroids(map) {
  const acc = {};
  for (const l of map.lines) {
    const a = map.vertices[l.v1], b = map.vertices[l.v2];
    const c = a.x * b.y - b.x * a.y;
    for (const [s, sign] of [[l.frontSector, 1], [l.backSector, -1]]) {
      if (s == null) continue;
      const o = (acc[s] ??= { c: 0, x: 0, y: 0 });
      o.c += sign * c; o.x += sign * c * (a.x + b.x); o.y += sign * c * (a.y + b.y);
    }
  }
  return Object.fromEntries(Object.entries(acc).filter(([, o]) => o.c).map(([s, o]) => [s, { x: Math.round(o.x / (3 * o.c)), y: Math.round(o.y / (3 * o.c)) }]));
}

// articulation points of an undirected graph (Map id -> Set of ids)
function cutVertices(adj) {
  const disc = new Map(), low = new Map(), out = new Set();
  let t = 0;
  const visit = (u, parent) => {
    disc.set(u, t); low.set(u, t); t++;
    let children = 0;
    for (const v of adj.get(u)) {
      if (!disc.has(v)) {
        children++;
        visit(v, u);
        low.set(u, Math.min(low.get(u), low.get(v)));
        if (parent != null && low.get(v) >= disc.get(u)) out.add(u);
      } else if (v !== parent) low.set(u, Math.min(low.get(u), disc.get(v)));
    }
    if (parent == null && children > 1) out.add(u);
  };
  for (const u of adj.keys()) if (!disc.has(u)) visit(u, null);
  return out;
}

const median = xs => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : 0; };

// regions: [{ id, centroid: { x, y }, area, floor (area-weighted mean), outdoor (share under sky), monsters, links: [{ to,
// kinds }] }]. Groups: connected regions with the same openness (outdoor = half or more under sky).
// -> { groups: [{ id, outdoor, regions, centroid }], regions: [{ id, neighbours: [{ to, dir, dz, kinds }], overlooks: [id]
//      (neighbours 64+ lower), group, rank: 'upper' | 'middle' | 'lower' (floor height within the group), side (compass
//      from the group centre, 'centre' when near it), role: ['hub' | 'dead end' | 'connector' | 'ledge' | 'chokepoint'],
//      entranceTo: [group id], nearestOther: { id, distance } (nearest region of another group, centre to centre),
//      density (monsters per area against the group's) }] }
export function regionRelations(regions) {
  const byId = new Map(regions.map(r => [r.id, r]));
  const adj = new Map(regions.map(r => [r.id, new Set()]));
  for (const r of regions) for (const l of r.links ?? []) if (byId.has(l.to) && l.to !== r.id) { adj.get(r.id).add(l.to); adj.get(l.to).add(r.id); }
  const out = o => (o ?? 0) >= 0.5;
  // groups: same openness, connected
  const groupOf = new Map(), groups = [];
  for (const r of regions) {
    if (groupOf.has(r.id)) continue;
    const g = { id: `group ${groups.length + 1}`, outdoor: out(r.outdoor), regions: [] };
    const stack = [r.id];
    groupOf.set(r.id, g.id);
    while (stack.length) {
      const u = stack.pop();
      g.regions.push(u);
      for (const v of adj.get(u)) if (!groupOf.has(v) && out(byId.get(v).outdoor) === g.outdoor) { groupOf.set(v, g.id); stack.push(v); }
    }
    g.regions.sort((a, b) => regions.indexOf(byId.get(a)) - regions.indexOf(byId.get(b)));
    const area = g.regions.reduce((s, id) => s + byId.get(id).area, 0) || 1;
    g.centroid = { x: Math.round(g.regions.reduce((s, id) => s + byId.get(id).centroid.x * byId.get(id).area, 0) / area),
      y: Math.round(g.regions.reduce((s, id) => s + byId.get(id).centroid.y * byId.get(id).area, 0) / area) };
    g.area = area;
    g.monsters = g.regions.reduce((s, id) => s + (byId.get(id).monsters ?? 0), 0);
    groups.push(g);
  }
  const gById = new Map(groups.map(g => [g.id, g]));
  const cuts = cutVertices(adj);
  const res = regions.map(r => {
    const g = gById.get(groupOf.get(r.id));
    const neighbours = (r.links ?? []).filter(l => byId.has(l.to)).map(l => {
      const o = byId.get(l.to);
      return { to: l.to, dir: compass(o.centroid.x - r.centroid.x, o.centroid.y - r.centroid.y), dz: Math.round(o.floor - r.floor), kinds: l.kinds };
    });
    // rank: position of the floor within the group (ties share the mean position)
    const floors = g.regions.map(id => byId.get(id).floor).sort((a, b) => a - b);
    const n = floors.length;
    const first = floors.indexOf(r.floor), last = floors.lastIndexOf(r.floor);
    const pos = n > 1 ? ((first + last) / 2) / (n - 1) : 0.5;
    const rank = pos < 1 / 3 ? 'lower' : pos > 2 / 3 ? 'upper' : 'middle';
    const dx = r.centroid.x - g.centroid.x, dy = r.centroid.y - g.centroid.y;
    const side = Math.hypot(dx, dy) < Math.sqrt(g.area) / 6 ? 'centre' : compass(dx, dy);
    const degree = adj.get(r.id).size;
    const nbs = [...adj.get(r.id)].map(id => byId.get(id));
    const groupMedian = median(g.regions.map(id => byId.get(id).area));
    const role = [];
    if (degree >= 3 && r.area >= groupMedian) role.push('hub');
    if (degree === 1) role.push('dead end');
    if (degree === 2 && r.area < groupMedian / 2) role.push('connector');
    if (degree <= 2 && nbs.length && r.area < Math.max(...nbs.map(x => x.area)) / 4 && nbs.every(x => r.floor > x.floor + 32)) role.push('ledge');
    if (cuts.has(r.id)) role.push('chokepoint');
    const entranceTo = [...new Set(nbs.map(x => groupOf.get(x.id)).filter(id => id !== g.id))];
    let nearestOther = null;
    for (const o of regions) {
      if (groupOf.get(o.id) === g.id) continue;
      const d = Math.round(Math.hypot(o.centroid.x - r.centroid.x, o.centroid.y - r.centroid.y));
      if (!nearestOther || d < nearestOther.distance) nearestOther = { id: o.id, distance: d };
    }
    const groupDensity = g.monsters / g.area;
    const density = groupDensity ? Math.round(((r.monsters ?? 0) / (r.area || 1) / groupDensity) * 100) / 100 : 0;
    return { id: r.id, neighbours, overlooks: neighbours.filter(x => x.dz <= -64).map(x => x.to), group: g.id, rank, side, role,
      entranceTo, nearestOther, density };
  });
  return { groups: groups.map(({ id, outdoor, regions: rs, centroid }) => ({ id, outdoor, regions: rs, centroid })), regions: res };
}
