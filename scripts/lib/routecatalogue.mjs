// BL23 routes catalogue (see .tdd/bl23-routes-catalogue/feature-plan.md). Pure functions, no I/O.
import { createHash } from 'node:crypto';
import { routeTree, mergeUnits, followsRoute, attemptsByRoute } from './routetree.mjs';

// Stable route id: 8 lower case hex characters, sha1 of the JSON of [category, ordered unit keys].
// JSON keeps boundaries between the category and the keys unambiguous.
export function routeId(cat, units) {
  return createHash('sha1').update(JSON.stringify([cat, units])).digest('hex').slice(0, 8);
}

// One category's routes as catalogue entries: the route tree's routes, each with its id and the owners ('' = the user)
// of the runs and attempts on it. runs: [{ name, end, units, owner? }]. Pure.
export function buildRoutes(runs, { cat } = {}) {
  const category = cat ?? '';
  const ownerOf = new Map(runs.map(r => [r.name, r.owner ?? '']));
  const input = runs.map(({ name, end, units }) => ({ name, end, units }));
  return routeTree(input).routes.map(route => {
    const owners = [...new Set([...route.runs, ...route.attempts].map(n => ownerOf.get(n)))].sort();
    return {
      id: routeId(category, route.units), cat: category, units: route.units,
      finished: route.finished, furthest: route.units.at(-1), owners,
    };
  });
}

// Merge built routes into a fights.json doc (pure; inputs are not changed). Routes match on cat + exact units. Routes of
// the authoritative cats (default: the cats in `built`) that no built route supports are removed when they have no real
// name (none, or autoName) and no fights, else kept with owners cleared. Routes without units are left alone. A route with no
// cat is UV Speed (''). Prefix identity: see the adopt step below.
// Returns { doc, added, removed, kept, changed } (route ids).
export function mergeRoutes(doc, built, { cats } = {}) {
  const auth = new Set(cats ?? built.map(b => b.cat));
  const key = (cat, units) => JSON.stringify([cat ?? '', units]);
  const byKey = new Map(built.map(b => [key(b.cat, b.units), b]));
  const used = new Set();
  // prefix identity: a built route that properly extends (same cat) a stored unfinished route with fights or a typed name that no built route equals adopts it
  const equalled = new Set((doc.routes ?? []).filter(o => Array.isArray(o.units)).map(o => key(o.cat, o.units)));
  const adopt = new Map();
  for (const b of built) {
    if (equalled.has(key(b.cat, b.units))) continue;
    const old = (doc.routes ?? []).find(o => Array.isArray(o.units) && !adopt.has(o) && o.finished !== true && (o.fights?.length || (o.name !== undefined && o.autoName !== true)) && (o.cat ?? '') === b.cat
      && !byKey.has(key(o.cat, o.units)) && o.units.length < b.units.length && o.units.every((u, i) => u === b.units[i]));
    if (old) adopt.set(old, b);
  }
  const routes = [];
  const removed = [];
  const kept = [];
  const changed = [];
  for (const old of doc.routes ?? []) {
    if (!Array.isArray(old.units)) { routes.push(structuredClone(old)); kept.push(old.id); continue; }
    const b = byKey.get(key(old.cat, old.units));
    let next;
    if (adopt.has(old)) {
      const a = adopt.get(old);
      used.add(a);
      next = { ...structuredClone(old), units: [...a.units], finished: a.finished, furthest: a.furthest, owners: [...a.owners] };
    } else if (b) {
      used.add(b);
      next = { ...structuredClone(old), finished: b.finished, furthest: b.furthest, owners: [...b.owners] };
    } else if (auth.has(old.cat ?? '')) {
      const named = old.name !== undefined && old.autoName !== true;
      if (!named && !(old.fights?.length)) { removed.push(old.id); continue; }
      next = { ...structuredClone(old), owners: [] };
    } else { routes.push(structuredClone(old)); kept.push(old.id); continue; }
    routes.push(next);
    kept.push(old.id);
    if (['units', 'finished', 'furthest', 'owners'].some(k => JSON.stringify(old[k]) !== JSON.stringify(next[k]))) changed.push(old.id);
  }
  const added = [];
  for (const b of built) {
    if (used.has(b)) continue;
    routes.push({ ...structuredClone(b), fights: [] });
    added.push(b.id);
  }
  return { doc: { ...structuredClone({ ...doc, routes: undefined }), routes }, added, removed, kept, changed };
}

// A unit key ends the route when one of its `+`-joined parts is exactly `exit`.
const isExitUnit = (key) => typeof key === 'string' && key.split('+').includes('exit');

// The catalogue's routes of one category (cat '' = UV Speed; undefined = every category) read from a fights.json doc, in the
// file's order. New objects: stored keys pass through; finished, furthest and owners come from the file when present, else
// are derived (owners [] = unknown). name = stored name else id; hasName tells which; noUnits flags a route without units.
export function catalogueRoutes(doc, cat) {
  const out = [];
  for (const stored of doc?.routes ?? []) {
    const c = stored.cat ?? '';
    if (cat !== undefined && c !== cat) continue;
    const hasUnits = Array.isArray(stored.units);
    const units = hasUnits ? [...stored.units] : [];
    const hasName = typeof stored.name === 'string' && stored.name !== '';
    const r = {
      ...structuredClone(stored), cat: c, units,
      finished: typeof stored.finished === 'boolean' ? stored.finished : isExitUnit(units.at(-1)),
      furthest: typeof stored.furthest === 'string' ? stored.furthest : (units.at(-1) ?? null),
      owners: Array.isArray(stored.owners) ? [...stored.owners] : [],
      fights: Array.isArray(stored.fights) ? [...stored.fights] : [],
      hasName, name: hasName ? stored.name : stored.id,
    };
    if (!hasUnits) r.noUnits = true;
    out.push(r);
  }
  return out;
}

// Short auto names for catalogue routes (BL23 AC4b). Each route is named by its first difference from its closest relative
// in the same category (longest shared start, then most shared units, then id). Routes with no name or autoName: true get
// an entry; typed names are kept out of the result but reserve their name. Unique per category, deterministic, pure.
// A unit key is named by unitNames[key] (non-empty string), else milestoneName(key) on the whole key (never split, never a
// region, never the raw key). A route with an unnamed unit, or whose name would need an unnamed unit's label, is left out
// (BL28); unnamed routes still count as relatives for the others' names.
// A name taken by a typed route or shared by auto routes (a group: one base name) is told apart by one difference (BL28 AC7),
// one strategy for the whole group, the first that makes every name distinct and not taken: (1) '<base>, then <next difference>'
// (a route with none keeps the base), (2) where it stops on the base (' (to exit)' / ' (stops at <label>)'), (3) the next
// difference and where it stops together, (4) a number in id order. Never mixed inside a group; independent of input order.
// Returns Map<id, name>.
export function autoNames(routes, { milestoneName, unitNames } = {}) {
  const nameOf = (k) => {
    const u = unitNames?.[k];
    if (typeof u === 'string' && u !== '') return u;
    const m = milestoneName?.(k);
    return typeof m === 'string' && m !== '' ? m : undefined;
  };
  const MISSING = Symbol('missing');
  const label = (k) => nameOf(k) ?? (() => { throw MISSING; })();
  const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const isTyped = (r) => r.name && !r.autoName && r.hasName !== false;
  const out = new Map();
  const numbered = []; // ids whose name needed a number (the last resort): out.numbered
  const cats = new Map();
  for (const r of routes) {
    if (!cats.has(r.cat)) cats.set(r.cat, []);
    cats.get(r.cat).push(r);
  }
  for (const group of cats.values()) {
    group.sort(byId);
    const typedNames = new Set(group.filter(r => isTyped(r)).map(r => r.name));
    let autos = [];
    for (const r of group) {
      if (isTyped(r)) continue;
      if (r.units.some(u => nameOf(u) === undefined)) continue;
      const others = group.filter(o => o !== r);
      try {
        const o = relative(r, others);
        const d = o ? diffOf(r.units, o.units) : null;
        const base = d ? d.phrase : r.finished ? 'to exit' : `to ${label(r.units.at(-1))}`;
        autos.push({ r, o, d, cur: base, base });
      } catch (e) { if (e !== MISSING) throw e; }
    }
    // groups: auto routes sharing a base name, or whose base equals a typed name; resolved in base-name order
    const nextOf = (e) => {
      if (!e.d?.remove.length) return null;
      const ru = e.r.units.filter(u => !e.d.remove.includes(u));
      const ou = e.o.units.filter(u => !e.d.remove.includes(u));
      if (ru.length === ou.length && ru.every((u, i) => u === ou[i])) return null;
      return diffOf(ru, ou).phrase;
    };
    const count = new Map();
    for (const e of autos) count.set(e.base, (count.get(e.base) ?? 0) + 1);
    const bases = [...new Set(autos.filter(e => typedNames.has(e.base) || count.get(e.base) > 1).map(e => e.base))].sort();
    const drop = new Set();
    for (const base of bases) {
      const members = autos.filter(e => e.base === base);
      const nexts = new Map();
      for (const e of members) {
        try { nexts.set(e, nextOf(e)); } catch (x) { if (x !== MISSING) throw x; drop.add(e); }
      }
      const live = members.filter(e => !drop.has(e));
      const taken = new Set(typedNames);
      for (const e of autos) if (e.base !== base && !drop.has(e)) taken.add(e.cur);
      const stop = (e) => (e.r.finished ? ' (to exit)' : ` (stops at ${label(e.r.units.at(-1))})`);
      const strategies = [
        (e) => (nexts.get(e) ? `${base}, then ${nexts.get(e)}` : base),
        (e) => base + stop(e),
        (e) => (nexts.get(e) ? `${base}, then ${nexts.get(e)}${stop(e)}` : base),
      ];
      for (const name of strategies) {
        const names = live.map(name);
        if (new Set(names).size === names.length && names.every(n => !taken.has(n))) { live.forEach((e, i) => { e.cur = names[i]; }); break; }
      }
    }
    autos = autos.filter(e => !drop.has(e));
    // 4. a number, the last resort, in id order
    const seen = new Set(typedNames);
    for (const e of autos) {
      let name = e.cur;
      for (let n = 2; seen.has(name); n++) name = `${e.cur} ${n}`;
      if (name !== e.cur) numbered.push(e.r.id);
      seen.add(name);
      out.set(e.r.id, name);
    }
  }
  out.numbered = numbered;
  return out;

  // the closest relative: longest shared start, then most shared units, then id (others are in id order)
  function relative(r, others) {
    const prefixLen = (o) => { let i = 0; while (i < r.units.length && i < o.units.length && r.units[i] === o.units[i]) i++; return i; };
    const shared = (o) => r.units.filter(u => o.units.includes(u)).length;
    let best = null;
    for (const o of others) {
      const cand = { o, p: prefixLen(o), s: shared(o) };
      if (!best || cand.p > best.p || (cand.p === best.p && cand.s > best.s)) best = cand;
    }
    return best?.o ?? null;
  }

  // the first difference of unit sequence ru from ou: { phrase, remove (the units the phrase names) }
  function diffOf(ru, ou) {
    let p = 0;
    while (p < ru.length && p < ou.length && ru[p] === ou[p]) p++;
    const mine = ru[p];
    const theirs = ou[p];
    if (mine === undefined) return { phrase: `stops at ${label(ru.at(-1))}`, remove: [] };
    if (theirs === undefined) return { phrase: `adds ${label(mine)}`, remove: [mine] };
    if (!ru.includes(theirs)) return { phrase: `skips ${label(theirs)}`, remove: [theirs] };
    if (!ou.includes(mine)) return { phrase: `adds ${label(mine)}`, remove: [mine] };
    const before = `${label(mine)} before ${label(theirs)}`;
    return { phrase: p <= 1 || before.length > 40 ? `${label(mine)} first` : before, remove: [mine, theirs] };
  }
}

// BL28 AC3: the unit keys of these routes that no stored name covers (the same test autoNames uses: unitNames[key] or
// milestoneName(whole key), non-empty). One row per unit, sorted by unit: { unit, parts (one per '+' part: its milestone name,
// else plain text 'tag:4' -> 'tag 4'), regions (regionOf(part) results, de-duplicated; [] without regionOf), routes (ids, sorted) }. Pure.
export function unnamedUnits(routes, { milestoneName, unitNames, regionOf } = {}) {
  const named = (k) => {
    const u = unitNames?.[k];
    if (typeof u === 'string' && u !== '') return true;
    const m = milestoneName?.(k);
    return typeof m === 'string' && m !== '';
  };
  const byUnit = new Map();
  for (const r of routes) {
    for (const u of r.units ?? []) {
      if (named(u)) continue;
      if (!byUnit.has(u)) byUnit.set(u, new Set());
      byUnit.get(u).add(r.id);
    }
  }
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  return [...byUnit.keys()].sort(cmp).map(unit => {
    const split = unit.split('+');
    const parts = split.map(p => {
      const m = milestoneName?.(p);
      return typeof m === 'string' && m !== '' ? m : p.replace(/^([a-z]+):/, '$1 ');
    });
    const regions = [...new Set(split.map(p => regionOf?.(p)).filter(x => typeof x === 'string'))];
    return { unit, parts, regions, routes: [...byUnit.get(unit)].sort(cmp) };
  });
}

// One text section for a list of unnamedUnits rows ('' for none).
export const UNNAMED_UNITS_HEADING = 'units without a name';
export const NUMBERED_ROUTES_HEADING = 'routes with a numbered name';
export function unnamedUnitsText(rows) {
  if (!rows?.length) return '';
  return [UNNAMED_UNITS_HEADING + ' (where each milestone happens: stats fights --describe; name them in fights.json milestones / unitNames)',
    ...rows.map(r => `- ${r.unit}: ${r.parts.join(' + ')}${r.regions?.length ? ` [${r.regions.join(', ')}]` : ''} (routes: ${r.routes.join(', ')})`)].join('\n');
}

// BL23 AC5: build the catalogue routes of several categories into a fights.json doc (pure; the doc is not changed).
// groups: [{ cat, runs }] in report order (runs as buildRoutes takes them, every owner's). Each category is built, merged
// (mergeRoutes, that category authoritative) and its unnamed routes get auto names (autoNames; typed names stay). Other
// categories' routes are left alone. Returns { doc, categories: [{ cat, added, removed, kept, changed, routes }] } (ids; routes
// = how many routes the category has in the result; a report line counts its own category's ids only).
export function buildCatalogue(doc, groups, { milestoneName } = {}) {
  const catOf = new Map((doc.routes ?? []).map(r => [r.id, r.cat ?? '']));
  const origById = new Map((doc.routes ?? []).map(r => [r.id, r]));
  let cur = doc;
  const reports = [];
  for (const { cat, runs } of groups) {
    const m = mergeRoutes(cur, buildRoutes(runs, { cat }), { cats: [cat] });
    cur = m.doc;
    reports.push({ cat, added: m.added, removed: m.removed, kept: m.kept.filter(id => catOf.get(id) === cat) });
  }
  const cats = new Set(groups.map(g => g.cat));
  const names = autoNames(catalogueRoutes(cur).filter(r => cats.has(r.cat) && !r.noUnits), { milestoneName, unitNames: cur.unitNames });
  // an auto-named route that can no longer be named drops its old name (it shows its id); typed names are never touched
  const routes = (cur.routes ?? []).map(r => {
    if (names.has(r.id)) return { ...r, name: names.get(r.id), autoName: true };
    if (r.autoName === true && cats.has(r.cat ?? '')) { const { name: _n, autoName: _a, ...rest } = r; return rest; }
    return r;
  });
  const final = { ...cur, routes };
  const finalById = new Map(routes.map(r => [r.id, r]));
  const same = (a, b) => ['units', 'finished', 'furthest', 'owners', 'name', 'autoName'].every(k => JSON.stringify(a?.[k]) === JSON.stringify(b?.[k]));
  const categories = reports.map(r => ({
    ...r,
    changed: r.kept.filter(id => !same(origById.get(id), finalById.get(id))),
    routes: routes.filter(x => (x.cat ?? '') === r.cat).length,
  }));
  const numbered = names.numbered.map(id => ({ id, name: names.get(id) }));
  const unnamed = unnamedUnits(catalogueRoutes(final).filter(r => cats.has(r.cat) && !r.noUnits), { milestoneName, unitNames: final.unitNames });
  return { doc: final, categories, unnamed, numbered };
}

// One text section for buildCatalogue's numbered routes ('' for none): routes the rule could not tell apart, to name by hand.
export function numberedRoutesText(rows) {
  if (!rows?.length) return '';
  return [NUMBERED_ROUTES_HEADING + ' (nothing tells them apart; type a name in fights.json routes)', ...rows.map(r => `- ${r.id}: ${r.name}`)].join('\n');
}

// A route as <id> or <id> (<name>) when the name differs, for messages.
const routeLabel = (r) => (r.name !== undefined && r.name !== r.id ? `${r.id} (${r.name})` : r.id);

// Select one catalogue route (BL23 AC7). id undefined or null: null (the caller keeps its default). Else the first hit of:
// exact id; exact name (one route only); unique id prefix of 3+ characters. Any category, finished or not. Throws Error
// when nothing matches or several do. Pure; returns the route object itself.
export function pickRoute(routes, id) {
  if (id === undefined || id === null) return null;
  const byId = routes.find((r) => r.id === id);
  if (byId) return byId;
  const ambiguous = (list) => new Error(`route ${id} is ambiguous: ${list.map(routeLabel).join(', ')}`);
  const named = routes.filter((r) => r.name === id);
  if (named.length === 1) return named[0];
  if (named.length > 1) throw ambiguous(named);
  if (id.length >= 3) {
    const pre = routes.filter((r) => typeof r.id === 'string' && r.id.startsWith(id));
    if (pre.length === 1) return pre[0];
    if (pre.length > 1) throw ambiguous(pre);
  }
  throw new Error(`no route ${id} in fights.json (routes: ${routes.length ? routes.map(routeLabel).join(', ') : 'none'})`);
}

// The routes list rows (BL23 AC8): each catalogue route with the runs and attempts of one owner's rows that follow it, counted
// live. routes: catalogueRoutes output; rows: [{ name, end: 'exit' | other, units: [{ key, tic }] }] in the order they are
// shown (finished runs fastest first). Routes without units go to noUnits. A finished run is on the route whose units equal
// its (merged) unit keys; an attempt on every finished route its units start, else on every unfinished route they start;
// the rest of the attempts are in none. onlyFollowed drops routes with no run and no attempt. Pure.
// Returns { routes (ordered: finished by best, then unfinished by attempts and units), none, noUnits }.
export function listRoutes(routes, rows, { onlyFollowed = false } = {}) {
  const noUnits = routes.filter((r) => r.noUnits).map((r) => r.id);
  const usable = routes.filter((r) => !r.noUnits);
  const known = new Set(usable.filter((r) => r.finished).flatMap((r) => r.units).filter((k) => k.includes('+')));
  const merged = rows.map((r) => ({ ...r, units: mergeUnits(r.units, known) }));
  const keysOf = (r) => r.units.map((u) => u.key);
  const same = (a, b) => a.length === b.length && a.every((k, i) => k === b[i]);
  const entries = usable.map((route) => ({ route, runs: [], attempts: [], best: null, furthest: null, furthestRun: null }));
  const lastTic = (r, n) => r.units[n - 1]?.tic ?? 0;
  for (const r of merged) {
    if (r.end !== 'exit') continue;
    const k = keysOf(r);
    for (const e of entries) {
      if (!e.route.finished || !same(e.route.units, k)) continue;
      e.runs.push(r.name);
      const t = lastTic(r, k.length);
      if (e.best === null || t < e.best) e.best = t;
    }
  }
  const atts = rows.filter((r) => r.end !== 'exit');
  const { byRoute, none } = attemptsByRoute(usable, atts);
  const attByName = new Map(merged.map((r) => [r.name, r]));
  for (const e of entries) {
    for (const name of byRoute.get(e.route.id)) {
      e.attempts.push(name);
      const r = attByName.get(name);
      const k = keysOf(r);
      if (!e.route.finished && same(e.route.units, k)) {
        const t = lastTic(r, k.length);
        if (e.furthest === null || t < e.furthest) { e.furthest = t; e.furthestRun = name; }
      }
    }
  }
  for (const e of entries) if (e.route.finished && e.best !== null) { e.furthest = e.best; e.furthestRun = e.runs[0] ?? null; }
  const rank = (e) => (e.route.finished ? 0 : 1);
  const shown = entries.filter((e) => !onlyFollowed || e.runs.length || e.attempts.length).sort((a, b) => {
    if (rank(a) !== rank(b)) return rank(a) - rank(b);
    if (a.route.finished) return (a.best === null) - (b.best === null) || (a.best ?? 0) - (b.best ?? 0);
    return b.attempts.length - a.attempts.length || b.route.units.length - a.route.units.length;
  });
  return {
    routes: shown.map(({ route, runs, attempts, best, furthest, furthestRun }) => {
      const { hasName, noUnits: _n, ...stored } = route;
      return { ...stored, furthestUnit: route.furthest, runs, attempts, best, furthest, furthestRun };
    }),
    none, noUnits,
  };
}

// The reference run of a catalogue route (BL23 AC13): the run the route's statistics are measured against. runs: [{ name,
// owner ('' = the user), end ('exit' | other), pb (boolean), tics (finish time / end tic), units: [{ key, tic, end? }] }] in the
// order the caller holds them. An unfinished route: the attempt that got furthest along it (most units, then the earliest
// last unit, then owner order: the user first, then names ascending). A finished route: the owner's PB on exactly this
// route (owner order), else the fastest finished run on it (ties: owner order). Returns an element of runs, or null. Pure.
export function referenceFor(route, runs) {
  if (!route?.units?.length) return null;
  const known = new Set(route.units.filter((k) => k.includes('+')));
  const owners = [...new Set(runs.map((r) => r.owner ?? ''))].sort((a, b) => (a === '' ? -1 : b === '' ? 1 : a < b ? -1 : a > b ? 1 : 0));
  const rank = new Map(owners.map((o, i) => [o, i]));
  const pos = new Map(runs.map((r, i) => [r, i]));
  const cands = runs.map((r) => ({ r, merged: mergeUnits(r.units ?? [], known) }));
  const keysOf = (c) => c.merged.map((u) => u.key);
  const byOwner = (a, b) => rank.get(a.r.owner ?? '') - rank.get(b.r.owner ?? '') || pos.get(a.r) - pos.get(b.r);
  const first = (list, cmp) => list.reduce((best, c) => (best === null || cmp(c, best) < 0 ? c : best), null)?.r ?? null;
  if (route.finished) {
    const on = cands.filter((c) => c.r.end === 'exit' && keysOf(c).length === route.units.length && keysOf(c).every((k, i) => k === route.units[i]));
    const pbs = on.filter((c) => c.r.pb);
    if (pbs.length) return first(pbs, byOwner);
    return first(on, (a, b) => a.r.tics - b.r.tics || byOwner(a, b));
  }
  const on = cands.filter((c) => c.r.end !== 'exit' && c.merged.length > 0 && c.merged.length <= route.units.length
    && keysOf(c).every((k, i) => k === route.units[i]));
  const lastT = (c) => { const u = c.merged.at(-1); return u.end ?? u.tic; };
  return first(on, (a, b) => b.merged.length - a.merged.length || lastT(a) - lastT(b) || byOwner(a, b));
}

// The catalogue routes a run follows by its units (BL23 AC15): routes with units whose units the run's complete units match
// (followsRoute: a finished run needs them all, an attempt a prefix). Finished routes first; only when none follows, the
// unfinished ones. routes: catalogueRoutes output; units: [{ key }]. Pure; returns route objects of `routes` (maybe none).
export function followedRoutes(routes, units, { attempt = false } = {}) {
  const fits = routes.filter((r) => !r.noUnits && followsRoute(units, r.units, { attempt }).match);
  const fin = fits.filter((r) => r.finished);
  return fin.length ? fin : fits.filter((r) => !r.finished);
}

// An unfinished route's outline stops at its last unit (BL23 AC15): steps (outline output) up to and including the last
// milestone whose id is one of the route's unit keys' parts; later milestones and fights are left out. Finished routes
// and routes without units keep every step. Pure.
export function cutAfterLastUnit(steps, route) {
  if (route.finished || route.noUnits || !route.units.length) return steps;
  const ids = new Set(route.units.flatMap((k) => k.split('+')));
  const last = steps.findLastIndex((s) => s.kind === 'milestone' && ids.has(s.id));
  return steps.slice(0, Math.max(last + 1, 1));
}
