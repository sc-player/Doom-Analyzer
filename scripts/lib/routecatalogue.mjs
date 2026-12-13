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
