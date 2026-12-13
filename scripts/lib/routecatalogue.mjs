// BL23 routes catalogue (see .tdd/bl23-routes-catalogue/feature-plan.md). Pure functions, no I/O.
import { createHash } from 'node:crypto';
import { routeTree } from './routetree.mjs';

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
// name (none, or autoName) and no fights, else kept with owners cleared. Routes without units are left alone.
// Returns { doc, added, removed, kept, changed } (route ids).
export function mergeRoutes(doc, built, { cats } = {}) {
  const auth = new Set(cats ?? built.map(b => b.cat));
  const key = (cat, units) => JSON.stringify([cat ?? '', units]);
  const byKey = new Map(built.map(b => [key(b.cat, b.units), b]));
  const used = new Set();
  const routes = [];
  const removed = [];
  const kept = [];
  const changed = [];
  for (const old of doc.routes ?? []) {
    if (!Array.isArray(old.units)) { routes.push(structuredClone(old)); kept.push(old.id); continue; }
    const b = byKey.get(key(old.cat, old.units));
    let next;
    if (b) {
      used.add(b);
      next = { ...structuredClone(old), finished: b.finished, furthest: b.furthest, owners: [...b.owners] };
    } else if (auth.has(old.cat ?? '')) {
      const named = old.name !== undefined && old.autoName !== true;
      if (!named && !(old.fights?.length)) { removed.push(old.id); continue; }
      next = { ...structuredClone(old), owners: [] };
    } else { routes.push(structuredClone(old)); kept.push(old.id); continue; }
    routes.push(next);
    kept.push(old.id);
    if (['finished', 'furthest', 'owners'].some(k => JSON.stringify(old[k]) !== JSON.stringify(next[k]))) changed.push(old.id);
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
// Returns Map<id, name>.
export function autoNames(routes, { milestoneName, regionOf } = {}) {
  const label = (k) => milestoneName?.(k) ?? regionOf?.(k) ?? k;
  const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const isTyped = (r) => r.name && !r.autoName && r.hasName !== false;
  const out = new Map();
  const cats = new Map();
  for (const r of routes) {
    if (!cats.has(r.cat)) cats.set(r.cat, []);
    cats.get(r.cat).push(r);
  }
  for (const group of cats.values()) {
    group.sort(byId);
    const taken = new Set(group.filter(r => isTyped(r)).map(r => r.name));
    for (const r of group) {
      if (isTyped(r)) continue;
      const others = group.filter(o => o !== r);
      const base = baseName(r, others);
      let name = base;
      for (let n = 2; taken.has(name); n++) name = `${base} ${n}`;
      taken.add(name);
      out.set(r.id, name);
    }
  }
  return out;

  function baseName(r, others) {
    if (!others.length) return r.finished ? 'to exit' : `to ${label(r.units.at(-1))}`;
    const prefixLen = (o) => { let i = 0; while (i < r.units.length && i < o.units.length && r.units[i] === o.units[i]) i++; return i; };
    const shared = (o) => r.units.filter(u => o.units.includes(u)).length;
    let best = null;
    for (const o of others) {
      const cand = { o, p: prefixLen(o), s: shared(o) };
      if (!best || cand.p > best.p || (cand.p === best.p && cand.s > best.s)) best = cand;
    }
    const { o, p } = best;
    const mine = r.units[p];
    const theirs = o.units[p];
    if (mine === undefined) return `stops at ${label(r.units.at(-1))}`;
    if (theirs === undefined) return `adds ${label(mine)}`;
    if (!r.units.includes(theirs)) return `skips ${label(theirs)}`;
    if (!o.units.includes(mine)) return `adds ${label(mine)}`;
    const before = `${label(mine)} before ${label(theirs)}`;
    return p <= 1 || before.length > 40 ? `${label(mine)} first` : before;
  }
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
  const names = autoNames(catalogueRoutes(cur).filter(r => cats.has(r.cat) && !r.noUnits), { milestoneName });
  const routes = (cur.routes ?? []).map(r => (names.has(r.id) ? { ...r, name: names.get(r.id), autoName: true } : r));
  const final = { ...cur, routes };
  const finalById = new Map(routes.map(r => [r.id, r]));
  const same = (a, b) => ['finished', 'furthest', 'owners', 'name', 'autoName'].every(k => JSON.stringify(a?.[k]) === JSON.stringify(b?.[k]));
  const categories = reports.map(r => ({
    ...r,
    changed: r.kept.filter(id => !same(origById.get(id), finalById.get(id))),
    routes: routes.filter(x => (x.cat ?? '') === r.cat).length,
  }));
  return { doc: final, categories };
}
