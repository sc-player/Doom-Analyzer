# AC2 code plan
- `scripts/lib/routecatalogue.mjs`: add `buildRoutes(runs, { cat })`, pure. Strip owner/kind, call `routeTree`, map each route
  to `{ id: routeId(cat, units), cat ('' if undefined), units, finished, furthest: units.at(-1), owners }`.
- owners: names in `route.runs` + `route.attempts` mapped to their owner (absent = ''), de-duplicated, sorted (so '' first).
