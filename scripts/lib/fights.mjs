// Fights (user, 2026-12-04): a route is milestones and fights. A fight is the stretch between two milestones where the
// killing happens: declared per map (data/runs/<wad>/<map>/fights.json: { fights: [{ id, name, from, to }] }, hand-edited
// from a proposal), not a fixed list of monsters, so every run is measured on the same fights (the span between its two
// milestones in that run) whatever it killed there. UV Max first. Pure: timeline / parseTrace data in, data out.
import { milestones, WEAPON_SPRITES } from './timeline.mjs';
import { ammoStretch } from './ammo.mjs';
import { readExplosions } from './explosions.mjs';

// The timeline's milestones (keys, secrets, line triggers, exit) plus the first pickup of each weapon (got:<weapon>,
// as in routeIds), in tic order (file order on ties). -> [{ id, tic, kind, label }]
export function routeMilestones(tl, lines) {
  const out = milestones(tl, lines);
  const got = new Set();
  for (const e of tl.events ?? []) {
    if (e.type !== 'pickup') continue;
    const w = WEAPON_SPRITES[e.detail?.thing];
    if (!w || got.has(w)) continue;
    got.add(w);
    out.push({ id: `got:${w}`, tic: e.tic, kind: 'weapon', label: `got ${w}` });
  }
  return out.sort((a, b) => a.tic - b.tic);
}

const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// Milestones grouped into units: one less than `within` tics (default 2 s) after the previous joins its unit (chained),
// e.g. a switch and the secret it opens. -> [{ ids, start, end }] (start/end: first/last milestone tic)
export function milestoneUnits(ms, { within = 70 } = {}) {
  const units = [];
  for (const m of ms ?? []) {
    const u = units.at(-1);
    if (u && m.tic - u.end < within) { u.ids.push(m.id); u.end = m.tic; } else units.push({ ids: [m.id], start: m.tic, end: m.tic });
  }
  return units;
}

// Cut points inside a stretch [a, b): at each pause of `pause` tics or more between kills, the first region entered in
// the pause that the stretch has not been in yet (none: no cut); pieces with fewer than minKills kills or shorter than
// minTics merge into the previous piece (the first into the next). -> [{ start, end, startAt?, kills: [tic] }]
function splitStretch(a, b, kills, visits, { pause, minKills, minTics }) {
  const k = kills.filter(t => t >= a && t < b);
  const seen = new Set();
  const at = visits.filter(v => v.enter <= a).at(-1);
  if (at) seen.add(at.region);
  let pieces = [{ start: a }];
  let vi = 0;
  const inStretch = visits.filter(v => v.enter > a && v.enter < b);
  for (let j = 0; j + 1 < k.length; j++) {
    while (vi < inStretch.length && inStretch[vi].enter <= k[j]) seen.add(inStretch[vi++].region);
    if (k[j + 1] - k[j] < pause) continue;
    const cut = inStretch.find(v => v.enter > k[j] && v.enter < k[j + 1] && !seen.has(v.region));
    if (cut) pieces.push({ start: cut.enter, startAt: cut.region });
  }
  pieces = pieces.map((p, i) => ({ ...p, end: pieces[i + 1]?.start ?? b }));
  const small = p => k.filter(t => t >= p.start && t < p.end).length < minKills || p.end - p.start < minTics;
  for (let i; pieces.length > 1 && (i = pieces.findIndex(small)) >= 0;) {
    if (i === 0) { const { start } = pieces[0]; pieces.splice(0, 1); pieces[0].start = start; delete pieces[0].startAt; }
    else { pieces[i - 1].end = pieces[i].end; pieces.splice(i, 1); }
  }
  return pieces.map(p => ({ ...p, kills: k.filter(t => t >= p.start && t < p.end) }));
}

// A first draft of a map's fights from one run (usually the PB). The route model (user, 2026-12-05): cut at milestones,
// with milestones under 2 s apart as one unit (no fight between them); every stretch between units (from the start)
// with at least minKills kills (default 0: every stretch) is a fight. With visits ([{ region, enter }], the run's region
// visits) a stretch is split further at pauses in killing (see splitStretch); a piece's boundary is the region it
// starts in: startAt / endAt (resolved per run by fightSpans). Named after the region of the middle kill (the middle
// tic without kills; '<region> fight', repeats numbered) or 'fight <n>' without regions.
// -> [{ id, name, from, to, startAt?, endAt? }]
export function proposeFights(ms, events, { minKills = 0, regionAt = null, visits = null, pause = 175, pieceKills = 3,
  pieceTics = 280, within = 70 } = {}) {
  const units = [{ ids: ['start'], start: 0, end: 0 }, ...milestoneUnits(ms, { within })];
  const kills = (events ?? []).filter(e => e.type === 'kill').map(e => e.tic).sort((x, y) => x - y);
  const out = [], used = new Map();
  for (let i = 0; i + 1 < units.length; i++) {
    const from = units[i].ids.at(-1), to = units[i + 1].ids[0], a = units[i].end, b = units[i + 1].start;
    const pieces = visits ? splitStretch(a, b, kills, visits, { pause, minKills: pieceKills, minTics: pieceTics })
      : [{ start: a, end: b, kills: kills.filter(t => t >= a && t < b) }];
    pieces.forEach((p, x) => {
      if (p.kills.length < minKills) return;
      const mid = p.kills.length ? p.kills[Math.floor(p.kills.length / 2)] : Math.floor((p.start + p.end) / 2);
      let name = regionAt ? `${regionAt(mid) ?? 'unnamed'} fight` : `fight ${out.length + 1}`;
      const n = (used.get(name) ?? 0) + 1;
      used.set(name, n);
      if (n > 1) name = `${name} ${n}`;
      const f = { id: slug(name), name, from, to };
      if (p.startAt) f.startAt = p.startAt;
      if (pieces[x + 1]?.startAt) f.endAt = pieces[x + 1].startAt;
      out.push(f);
    });
  }
  return out;
}

// Each fight's span in one run: from its 'from' milestone to its 'to' milestone ('start' = tic 0); a piece's startAt /
// endAt (region names) move its ends to the first entry into that region between the two (visits: [{ region, enter }]).
// null when the run misses a milestone or region or hits them in the other order. -> [{ ...fight, start, end }]
export function fightSpans(ms, fights, visits = []) {
  const at = new Map([['start', 0], ...ms.map(m => [m.id, m.tic])]);
  return (fights ?? []).map(f => {
    let s = at.get(f.from), e = at.get(f.to);
    if (s != null && e != null) {
      const entry = r => visits.find(v => v.region === r && v.enter >= at.get(f.from) && v.enter < at.get(f.to))?.enter ?? null;
      if (f.startAt) s = entry(f.startAt);
      if (f.endAt) e = entry(f.endAt);
    }
    return s != null && e != null && s < e ? { ...f, start: s, end: e } : { ...f, start: null, end: null };
  });
}

// What happened in a span (rows: parseTrace rows in file order; start <= tic < end): kills (id, thing) and by type,
// damage taken, attacks and tics per weapon, ammo (entry, exit, spent, pickedUp).
// A kill's weapon: the one that did most of its damage in the span, from your hit rows; null if you did none (infighting,
// crushers). A hit's weapon: the one in your hand (weapon column) for hitscan and melee (inflictor = player); for a
// projectile's hit the last projectile weapon fired (PROJECTILE_SLOTS); barrel explosions (BEXP) count for none.
// The initial state (user, 2026-12-06): stateIn.player { health, armor, weapon } from the last tic row before the span;
// stateIn.monsters [{ id, thing, health, killed }] for every monster hit or killed in the span, at the health it had when
// the span started (a hit row's target_health is the health before that hit, so the first hit in the span gives it; any
// source counts); null when it was killed with no hit in the span. landed { slot: damage }: your damage per weapon,
// overkill included (how much of what you fired landed, not what the kills needed).
export const PROJECTILE_SLOTS = [4, 5, 6];
export function fightStats(rows, { start, end }) {
  const kills = [], killsByType = {};
  const dealt = new Map();      // id -> { slot: damage }
  const monsters = new Map();   // id -> { id, thing, health, killed }
  const landed = {};
  let damage = 0, lastProjectile = null, before = null;
  const monster = (id, thing) => monsters.get(id) ?? monsters.set(id, { id, thing, health: null, killed: false }).get(id);
  for (const r of rows ?? []) {
    if (r.tic >= end) break;
    if (r.type === 'fire') {
      const w = Number(r.detail?.weapon ?? r.weapon);
      if (PROJECTILE_SLOTS.includes(w)) lastProjectile = w;
    }
    if (r.tic < start) { if (r.type === 'tic') before = r; continue; }
    if (r.type === 'hit') {
      const id = r.detail?.id;
      const m = monster(id, r.detail?.target ?? null);
      if (m.health == null && !m.hit && r.detail?.target_health != null) m.health = Number(r.detail.target_health);
      m.hit = true;
      if (r.detail?.source !== 'player' || r.detail?.inflictor === 'BEXP') continue;
      const slot = r.detail?.inflictor === 'player' || r.detail?.inflictor == null ? r.weapon : lastProjectile;
      if (slot == null) continue;
      const amount = Number(r.detail.amount) || 0;
      landed[slot] = (landed[slot] ?? 0) + amount;
      const d = dealt.get(id) ?? {};
      d[slot] = (d[slot] ?? 0) + amount;
      dealt.set(id, d);
    } else if (r.type === 'kill') {
      const d = Object.entries(dealt.get(r.detail?.id) ?? {}).sort((a, b) => b[1] - a[1]);
      kills.push({ id: r.detail?.id ?? null, thing: r.detail?.thing ?? null, tic: r.tic, weapon: d.length ? Number(d[0][0]) : null });
      killsByType[r.detail?.thing] = (killsByType[r.detail?.thing] ?? 0) + 1;
      monster(r.detail?.id ?? null, r.detail?.thing ?? null).killed = true;
    } else if (r.type === 'damage') damage += Number(r.detail?.amount) || 0;
  }
  const a = ammoStretch(rows, start, end);
  // your blasts in the span (rockets / STRG's grenades; the explosion reader): the monsters each touched and its kills
  const span = (rows ?? []).filter(x => x.tic >= start && x.tic < end && ['hit', 'kill', 'damage', 'explode'].includes(x.type))
    .map(x => ({ tic: x.tic, type: x.type, ...x.detail, target: x.detail?.target ?? x.detail?.thing, targetHealth: x.detail?.target_health }));
  const blasts = readExplosions(span, () => null).map(b => ({ tic: b.tic,
    ids: [...new Set([...(b.contact ? [b.contact.id] : []), ...b.caught.map(c => c.id)])], kills: b.kills }));
  const stateIn = {
    player: { health: before?.health ?? null, armor: before?.armor ?? null, weapon: before?.weapon ?? null },
    monsters: [...monsters.values()].map(({ hit, ...m }) => m),
  };
  return { tics: end - start, kills, killsByType, damage, attacks: a.fires, weaponTics: a.weaponTics, landed, stateIn, blasts,
    ammo: { entry: a.entry, exit: a.exit, spent: a.spent, pickedUp: a.pickedUp } };
}

// The route as milestones and fights: start, every milestone, and each fight (with a span in this run) right after its
// 'from' milestone (pieces in tic order; visits as in fightSpans).
// -> [{ kind: 'milestone', id, tic, label } | { kind: 'fight', id, name, from, to, start, end }]
export function outline(ms, fights, visits = []) {
  const steps = [{ kind: 'milestone', id: 'start', tic: 0, label: 'start', order: 0 },
    ...ms.map(m => ({ kind: 'milestone', id: m.id, tic: m.tic, label: m.label, order: 0 }))];
  for (const f of fightSpans(ms, fights, visits)) if (f.start != null) steps.push({ kind: 'fight', ...f, tic: f.start, order: 1 });
  return steps.sort((a, b) => a.tic - b.tic || a.order - b.order).map(({ order, ...s }) => s);
}

// fights.json (user, 2026-12-05): { fights: [catalogue: { id, name, from, to, startAt?, endAt? }], routes: [{ id, name?,
// reference, fights: [id | { fight: id, from?, to?, startAt?, endAt? }] }] }: every fight on the map once, and each
// route lists the fights it takes in order (an entry may override boundaries for that route, keeping the fight's id so
// it compares across routes). A file without routes is one route ('route') of all its fights.
// -> [{ id, name, reference, fights: [resolved fight] }]
export function routesOf(doc) {
  const cat = new Map((doc?.fights ?? []).map(f => [f.id, f]));
  const routes = doc?.routes?.length ? doc.routes
    : [{ id: 'route', reference: doc?.reference ?? null, fights: (doc?.fights ?? []).map(f => f.id) }];
  return routes.map(r => ({ id: r.id, name: r.name ?? r.id, reference: r.reference ?? null, fights: (r.fights ?? []).map(s => {
    const { fight, ...over } = typeof s === 'string' ? { fight: s } : s;
    const base = cat.get(fight);
    if (!base) throw new Error(`fights.json route ${r.id}: unknown fight ${fight}`);
    return { ...base, ...over };
  }) }));
}

const sameBounds = (a, b) => a.from === b.from && a.to === b.to && (a.startAt ?? null) === (b.startAt ?? null)
  && (a.endAt ?? null) === (b.endAt ?? null);

// A new route from proposed fights (proposeFights): a proposed fight with the same boundaries as a catalogue fight is
// that fight; the others join the catalogue (name and id made unique: '<name> 2', ...). A file without routes first
// becomes its catalogue plus one route. -> the new doc (the input is not changed)
export function addRoute(doc, { id, name, reference, category, units, fights }) {
  const cat = [...(doc?.fights ?? [])];
  const routes = doc?.routes?.length ? [...doc.routes]
    : cat.length ? [{ id: 'route', reference: doc?.reference ?? null, fights: cat.map(f => f.id) }] : [];
  if (routes.some(r => r.id === id)) throw new Error(`fights.json: route ${id} already exists`);
  const ids = resolveFights(cat, routes, units, fights);
  const route = { id, ...(name && name !== id ? { name } : {}), reference: reference ?? null, ...(category != null ? { cat: category } : {}), ...(units ? { units } : {}), fights: ids };
  const { reference: _r, ...rest } = doc ?? {};
  return { ...rest, fights: cat, routes: [...routes, route] };
}

// The catalogue fight ids for proposed fights on a route with these units (cat, the catalogue array, gets the new fights).
function resolveFights(cat, routes, units, fights) {
  const ids = [];
  // the same start and end milestone is the same fight (user, 2026-12-06): a stretch the catalogue already has keeps
  // its fights, however this run split it
  // a stretch runs between milestone units: which milestone of a unit came first differs between runs, so ends are
  // compared by the unit they are in (a route without units: by milestone)
  const unitOf = (us, id) => (id === 'start' ? 'start' : (us ?? []).find(u => u.split('+').includes(id)) ?? id);
  const stretch = (us, x) => `${unitOf(us, x.from)}>${unitOf(us, x.to)}`;
  const known = new Map();
  for (const r of routes) for (const fid of r.fights ?? []) {
    const cf = cat.find(c => c.id === (typeof fid === 'string' ? fid : fid.fight));
    if (!cf) continue;
    const key = stretch(r.units, cf);
    if (!known.has(key)) known.set(key, []);
    if (!known.get(key).includes(cf.id)) known.get(key).push(cf.id);
  }
  const kept = new Set();
  for (const f of fights) {
    const key = stretch(units, f);
    if (known.has(key)) { if (!kept.has(key)) { kept.add(key); ids.push(...known.get(key)); } continue; }
    const hit = cat.find(c => sameBounds(c, f));
    if (hit) { ids.push(hit.id); continue; }
    let nm = f.name, n = 1;
    const base = f.name;
    while (cat.some(c => c.id === slug(nm) || c.name === nm)) nm = `${base} ${++n}`;
    const add = { ...f, id: slug(nm), name: nm };
    cat.push(add);
    ids.push(add.id);
  }
  return ids;
}

// BL23 AC12: fill the fights of an existing catalogue route that has none (pure; the input is not changed). Same reuse rules
// as addRoute. Keeps every other key of the route, the other routes and the top-level keys. Throws when the route is
// unknown, already has fights, or has no units.
export function setRouteFights(doc, routeId, { reference, fights }) {
  const routes = [...(doc?.routes ?? [])];
  const at = routes.findIndex(r => r.id === routeId);
  if (at < 0) throw new Error(`fights.json: no route ${routeId}`);
  const old = routes[at];
  if ((old.fights ?? []).length) throw new Error(`fights.json: route ${routeId} already exists (it has fights)`);
  if (!Array.isArray(old.units)) throw new Error(`fights.json: route ${routeId} has no units`);
  const cat = structuredClone(doc.fights ?? []);
  const ids = resolveFights(cat, routes, old.units, fights);
  routes[at] = { ...structuredClone(old), reference: reference ?? null, fights: ids };
  return { ...structuredClone({ ...doc, routes: undefined, fights: undefined }), fights: cat, routes: routes.map((r, i) => (i === at ? r : structuredClone(r))) };
}

// BL23 AC11: the doc limited to one route and the catalogue fights it uses (pure). Throws on an unknown id.
export function limitToRoute(doc, routeId) {
  const route = (doc?.routes ?? []).find(r => r.id === routeId);
  if (!route) throw new Error(`fights.json: no route ${routeId}`);
  const used = new Set((route.fights ?? []).map(s => (typeof s === 'string' ? s : s.fight)));
  return { ...doc, routes: [route], fights: (doc.fights ?? []).filter(f => used.has(f.id)) };
}

// BL19 AC15 (user, 2026-12-08): a route's reference run. The user's run when the user ran that route (equal milestone-unit
// keys, a finished run or an attempt), else the run itself; a user's run is its own reference. Pure: the caller passes
// the unit keys. run: { name, owner, units } (name qualified '<owner>/<stem>' for a player); userRuns: [{ name, units }].
export function referenceOf(run, userRuns) {
  if (!run.owner) return run.name;
  const same = userRuns.find(u => u.units.length === run.units.length && u.units.every((k, i) => k === run.units[i]));
  return same ? same.name : run.name;
}
