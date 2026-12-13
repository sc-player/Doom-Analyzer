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
