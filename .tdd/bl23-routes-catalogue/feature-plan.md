# BL23 routes in the catalogue — feature plan

Source: `interview.md` (confirmed 2026-12-13).

## Summary
`fights.json` becomes the one list of routes. `category.mjs add` / `update` build the routes from every owner's runs and
attempts and merge them into it (stable hash id, `finished` flag, owners). Every command that touches routes then reads
the catalogue, and routes, sections, outline, fights and fight data work on an unfinished route the same as on a finished
one. `--route <id>` selects any route.

## Stored route (decision 5)
`{ id, name?, cat, units: [key], finished, furthest, owners: [..], reference?, fights: [ids] }`. `furthest` = the last unit
key (the exit unit only when finished). No counts or times. Existing keys (`reference`, `fights`, `cat`, `units`, `name`) stay
as they are.

## Acceptance criteria
Built in order; each is committable on its own.

### AC1 — Route id from the ordered unit keys
- **Given** two unit-key lists
- **When** `routeId(cat, units)` is called
- **Then** the same list gives the same short hash id every time, a different order or a different list gives a different id,
  the id is lower case `[a-z0-9]`, and the id does not change when other routes exist.
- Tier: unit
- Touches: `scripts/lib/routecatalogue.mjs` (new, pure), `test/unit/routecatalogue.test.mjs`
- Depends on: —

### AC2 — Build routes from the runs (pure)
- **Given** one category's runs and attempts, each with owner, end and units (as `routeTree` takes them)
- **When** `buildRoutes(runs, { cat })` is called
- **Then** it returns one entry per `routeTree` route: `{ id, cat, units, finished, furthest, owners }`; `finished` is true
  only for a route some run exited on; `furthest` is the last unit key; `owners` lists each owner ('' = the user) that
  finished or got an attempt onto it, sorted; the exit unit is in `units` only for a finished route; counts, times and run
  names are not in the entry.
- Tier: unit
- Touches: `scripts/lib/routecatalogue.mjs`, `scripts/lib/routetree.mjs` (read only)
- Depends on: AC1

### AC3 — Merge built routes into the catalogue (pure)
- **Given** a fights.json doc (maybe with routes written by hand, with or without `units`) and built routes
- **When** `mergeRoutes(doc, built)` is called
- **Then** it returns `{ doc, added, removed, kept, changed }` where: a built route whose units (and cat) equal an existing
  route is that route (existing id and name kept; `finished`, `furthest`, `owners` refreshed); other built routes are added
  with `fights: []`; an unnamed route with no fights that no run supports any more is removed; a route with a name or with
  fights is never removed; a route without `units` is left untouched; an unfinished route that a run later finishes becomes
  a new finished route and the old attempts-only one goes (when unnamed and without fights); `fights`, `milestones` and every
  other top-level key survive; the input is not changed.
- Tier: unit
- Touches: `scripts/lib/routecatalogue.mjs`
- Depends on: AC2

### AC4 — Read a catalogue route tolerantly
- **Given** catalogue routes written before BL23 (no `finished`, `furthest`, `owners`, maybe no `units`)
- **When** `catalogueRoutes(doc, cat)` is called
- **Then** each route comes back with `finished` derived from its last unit (`exit` in it), `furthest` the last unit,
  `owners` empty/unknown, `name` = name or id; routes without `units` are returned flagged `noUnits` so each command can say
  it left them out; the order is the file's.
- Tier: unit
- Touches: `scripts/lib/routecatalogue.mjs`
- Depends on: AC3

### AC4b — Auto name for a route (pure; user, 2026-12-13)
- **Given** the catalogue routes of a category (units, and the milestone names in `fights.json` `milestones` when there are any)
- **When** `autoNames(routes, { milestoneName, regionOf })` is called
- **Then** each route gets a short name built from what sets it apart from the rest of the catalogue, not from the whole route:
  it is compared with the closest other route (the one sharing the longest start, then the most units); the first difference is
  named, with the milestone names (the unit key, readable, when a milestone has no name): "chaingun first" when a unit the other
  route reaches later comes first, "skips <x>" / "adds <x>" when a unit is missing / extra, "<x> before <y>" for a swap further
  on; when a route differs from several in different places the first difference from its closest relative is used. A unit
  names its region when the milestone has none. Names are unique within a category (a clash gets the next difference or a
  numeric suffix). A map's only route gets a very short descriptive name ("<first unit> to <last unit>", "<n> units",
  "to exit" / "to <last unit>" when unfinished). It need not be perfect: the user renames as names come in.
  Naming is deterministic (same catalogue, same names) and uses no counts or times.
- Tier: unit
- Touches: `scripts/lib/routecatalogue.mjs`
- Depends on: AC4

### AC5 — `routes build` writes the catalogue
- **Given** a processed map (any mix of owners; with or without a fights.json)
- **When** `query.mjs <map> routes build [--cat c]` runs
- **Then** every category with runs or attempts is built (`--cat`: one), the routes are merged into `fights.json` (created
  with `{ map, fights: [], routes }` when missing), other content is untouched, a report line names what was added, removed
  and kept per category, an unnamed route gets its auto name (AC4b) stored as `name` with `autoName: true`; a name the user typed (no `autoName`) is never overwritten, an auto name is recomputed when the catalogue changes, and a second run changes nothing (file bytes identical, report says unchanged).
- Tier: integration (a sandboxed map folder, traces from the test helpers)
- Touches: `scripts/query.mjs`, `scripts/lib/routecatalogue.mjs`, usage text
- Depends on: AC3, AC4

### AC6 — `category.mjs add` / `update` build the catalogue
- **Given** a map written by `category.mjs add` or `update` (also `update <map>/others/<player>`)
- **When** processing ends
- **Then** `routes build` has run for the map before the fight data is built, its report is printed with the demo lines,
  a failure is a warning (exit code unchanged), `buildFightData` no longer skips a map for lacking a fights.json (the build
  just made it), and the fight data of a category is built when the catalogue has routes for it.
- Tier: integration
- Touches: `scripts/category.mjs`
- Depends on: AC5

### AC7 — A route selector for any route
- **Given** the catalogue routes of a map
- **When** `pickRoute(routes, id)` resolves `--route <id>`
- **Then** it returns that route finished or not, in any category; an unknown id fails listing the ids (name beside the id);
  no id returns null so the caller keeps its PB-route default.
- Tier: unit
- Touches: `scripts/lib/routecatalogue.mjs`, `scripts/query.mjs`
- Depends on: AC4

### AC8 — `routes list` reads the catalogue
- **Given** a map with a catalogue
- **When** `routes list [--cat c]` runs
- **Then** one row per catalogue route of the category (id, name, finished, furthest unit, owners, units), in the same
  order rule as today; per route the runs, attempts, best and fastest run are computed live from the runs with the same
  matching as today (finished routes: attempts that match, else attempts-only routes); nothing is pooled; the tree is not
  rebuilt for the route list.
- Tier: integration
- Touches: `scripts/query.mjs` (`routes` case), `scripts/lib/routecatalogue.mjs`
- Depends on: AC7

### AC9 — `routes list` with no catalogue, and `--owner`
- **Given** (a) a map with no fights.json or none with routes for the category; (b) `--owner <player>`
- **When** `routes list` runs
- **Then** (a) it prints that there is no catalogue and names `query.mjs <map> routes build` (and `category.mjs update`),
  does not build on the fly, exits 0; (b) counts and best come from that owner's rows only, routes nobody of that owner
  followed show 0 (see open question 3), and the user's numbers are unchanged by the player's demos.
- Tier: integration
- Touches: `scripts/query.mjs`
- Depends on: AC8

### AC10 — Branch points and `--match` on the catalogue
- **Given** a catalogue with finished and unfinished routes
- **When** `routes list` prints its branch table and `routes list --match <run>` runs
- **Then** the branch table is read from the catalogue's units (the same table as today for the same routes);
  `--match` matches unfinished routes as well, shows the `finished` flag, and still names routes without units as left out.
- Tier: integration
- Touches: `scripts/query.mjs`, `scripts/lib/routetree.mjs` (a branches-from-routes helper)
- Depends on: AC8

### AC11 — `--route` on `stats attempts` and `stats fights --build`
- **Given** a catalogue with unfinished routes
- **When** `stats attempts` and `stats fights --build` run (with `--cat`, and `--route <id>`)
- **Then** both use the category's catalogue routes (finished or not); `--route` limits to that route; fight data lists
  unfinished routes with `finished: false` and attempts matched to them (a route that ends at its last unit is complete
  there); the fights.json-declared fights of a route without fights are an empty list, not an error.
- Tier: integration
- Touches: `scripts/query.mjs`, `scripts/lib/fightdata.mjs` (only if a gap shows)
- Depends on: AC7, AC8

### AC12 — Fight proposal for a catalogue route, finished or not
- **Given** a catalogue route (e.g. an auto-built attempts-only route) and a run or attempt on it
- **When** `routes fights --propose <run> --route <id> [--write]` runs
- **Then** the fights are proposed from the run's milestones (an attempt gives the stretches up to its last unit, no exit
  stretch), `--write` fills that route's `fights` and reference in place (the catalogue gets the new fights, keeps the
  route's id, name, units, owners), and the reference-run rule (`referenceOf`) is used; a route id that does not exist and
  is not new is an error naming `--route`.
- Tier: integration (+ unit on the changed `addRoute` / a new `setRouteFights`)
- Touches: `scripts/query.mjs`, `scripts/lib/fights.mjs`
- Depends on: AC7

### AC13 — Reference run of a route (pure)
- **Given** a route and the runs on it
- **When** `referenceFor(route, runs)` is called
- **Then** for an unfinished route the run that got furthest (most units, then the fastest time to its last unit) is the
  reference; for a finished route the user's PB on it where one exists, else the fastest finished run; ties the first in
  the owner order (user first).
- Tier: unit
- Touches: `scripts/lib/routecatalogue.mjs`
- Depends on: AC4

### AC14 — `stats sections --route <id>`
- **Given** a map with a catalogue and an unfinished route (and a finished one)
- **When** `stats sections --route <id>` runs, and without `--route`
- **Then** with `--route` the sections are the stretches between that route's units, measured against AC13's reference run,
  for a finished or an unfinished route alike (no exit stretch for the unfinished one; no PB loss line when the reference is
  not a PB, said in the output); without `--route` the PB route output is unchanged byte for byte.
- Tier: integration (unit on `sectionTable` if its reference may be an attempt)
- Touches: `scripts/query.mjs`, `scripts/lib/timeline.mjs` (`sectionTable`)
- Depends on: AC13

### AC15 — `run outline` on catalogue routes, unfinished included
- **Given** a catalogue with unfinished routes, and a finished run or an attempt
- **When** `run outline <run>` (with or without `--route <id>`) runs
- **Then** the default fit chooses among the category's catalogue routes (finished first, as today; an attempt on an
  attempts-only route fits it), `--route` takes any route, and an unfinished route gives milestones and fights up to its last
  unit and the attempt's ending fight, with the same per-fight stats; a route with no fights yet says
  `no fights on <id>: routes fights --propose <run> --route <id> --write` (open question 2).
- Tier: integration
- Touches: `scripts/query.mjs` (`outline`), `scripts/lib/attempts.mjs` (`bestRoute` use)
- Depends on: AC12

### AC16 — `stats fights` (PB view and `--describe`) on the catalogue
- **Given** a catalogue with routes with fights, finished or not
- **When** `stats fights [<run>]`, `stats fights --describe` run
- **Then** spans and the description cover the category's catalogue routes (unfinished included, `--route` limits); the
  existing named routes give the same rows as before.
- Tier: integration
- Touches: `scripts/query.mjs`, `scripts/lib/fightdescribe.mjs` (only if a gap shows)
- Depends on: AC11, AC12

### AC17 — Docs, changelog and real-map comparison
- **Given** AC1 to AC16 done
- **When** the docs are updated and the old and new outputs on `data/runs/strg/strg04` are compared (as BL22 AC17)
- **Then** `scripts/CLAUDE.md` (query `routes` rows, route and fight rules, category.mjs, the finished-agnostic rule),
  `workflow.md`, `CHANGELOG.md` and the backlog (BL23 removed, republished) are updated; a doc-grep test fails on the old
  "built from the runs, not stored" wording; on STRG MAP04 the outputs of `routes list`, `stats sections`, `run outline`
  (strg04m-00189, one attempt), `stats attempts` and the rebuilt `fight-data.json` equal the old ones for the existing named
  routes, and differ only by the added unfinished/new routes, listed in the report (slow test or recorded diff).
- Tier: integration (+ slow comparison)
- Touches: `scripts/CLAUDE.md`, `workflow.md`, `CHANGELOG.md`, `docs/backlog.html`, `test/slow/`
- Depends on: AC1..AC16

## Out of scope
- Pooling counts or times across owners; storing counts or times in the catalogue.
- Renaming routes automatically (a name is given by the user later).
- `--by regions` routes (unchanged).
- Region-route groups from `regionRouteGroups`.

## Risks
- Compatibility of existing routes: STRG's 16 hand-written routes (`record`, `old`, ...) have `reference`, `fights`, `cat`
  and `units` but no `finished` or `owners`; they must keep id, fights and order, and match built routes by units (not
  by hash). Two of them could share units or differ from the auto-built keys because `routeTree` merges split units
  (`mergeUnits`) while the catalogue stores raw keys, so a stored route might not equal any built one; those would be added as
  duplicates. Mitigate: AC3 compares after the same merge and a test uses the real 16 routes; check before AC3 merges.
- `fight-data.json`: the route list grows by every auto route (hash ids, empty `fights`), the per-attempt `routes` and
  summary counts (`onRoutes`, `noRoute`, `pastRoute`) change because attempts now match unfinished routes too, and
  `isFinished` in `fightdata.mjs` uses the last unit having `exit` (consistent with the new `finished` flag, but two
  sources of truth). Consumers of `fight-data.json` (stats attempts, describe) must tolerate routes without fights. AC11 and
  AC17 pin this. The file is not tracked, so it is rebuilt.
- `stats sections` is built on the PB run as reference; an attempt as reference may break assumptions in `sectionTable`
  (`pbRoute`, loss). AC14 may need a timeline change.
- `category.mjs` currently skips fight data for maps without fights.json; now every map gets one. Maps written by `update` of
  a player folder only (`onlyOwner`) must not remove routes of other owners (owners are merged, not replaced, on a partial
  run); see open question 5.
- Run time: build during `update` adds a full read of every run's units on top of the fight data build.

## Decisions on the open questions (user, 2026-12-13: "your answers look good")
1. `routes build`, called by category.mjs. 2. Fights stay empty until `routes fights --propose --route <id> --write`. 3. `routes list --owner`: only routes that owner followed. 4. Hash of units plus cat, 8 hex; an unnamed route shows its id (now: its auto name). 5. A build always reads every owner. 6. A named route no run supports: kept, owners cleared, finished kept. 7. An attempt counts for the category `load` gives it today; `?` counts for none. 8. Branch table live. 9. Stored unit keys merged with `+` as the file has now; check against the real file in AC5. 10. `stats sections --route` works without a PB of the user.

## Open questions
1. Name of the build command and where it lives: `query.mjs <map> routes build` (assumed here, called by `category.mjs`) or
   a `category.mjs` option? The interview only says the message "names the build command".
2. Fights of an auto route: stored routes have `fights: []` until `routes fights --propose ... --route <id> --write` is run
   (assumed, AC12). Or must the build also propose fights (from the reference run, AC13) so sections/outline/fights work
   with no extra step? Decision 7 says "fights are the stretches between its units", which could mean derived on the fly.
3. `routes list --owner <player>`: show only routes that owner followed (the `owners` field), or all routes with zeros?
4. Hash id input: units only, or units plus `cat`? The same unit order in two categories (UV Speed vs UV Max) are two routes
   today; and the hash length (6 or 8 chars) and whether the id shows as the name when no name is given.
5. A partial update (`update <map>/others/<player>`): build from that owner's rows only and merge (owners of other players kept,
   no removals), or build from all owners every time? "Unnamed routes no run supports any more are removed" needs all owners.
6. A named route that no run supports any more is kept: what are its `owners` and `finished` (keep the old values, or clear)?
7. Which category does an attempt count for when building (its intended code, as `--cat` filters today)? And attempts with
   no intended code ('?') ?
8. The branch-point table in `routes list`: stays computed live from the runs (assumed AC10), or is it dropped/derived from
   the catalogue only?
9. Unit keys differing by `mergeUnits` (see Risks): store the merged keys (assumed) or the raw keys the old `--propose --write`
   stores? The catalogue stores raw keys and `--match` uses raw keys; the two must agree.
10. `stats sections` with no PB of the user's but with a catalogue (a player-only map): still the "no PB" note, or fall back to
    AC13's reference when `--route` is given? (assumed: `--route` works without a PB.)

```json
{"acceptanceCriteria": [
 {"id":"AC1","title":"Route id from the ordered unit keys","given":"two unit-key lists","when":"routeId(cat, units) is called","then":"same list same short hash id, different order or list different id, stable as other routes change","tier":"unit","dependsOn":[],"touches":["scripts/lib/routecatalogue.mjs"]},
 {"id":"AC2","title":"Build routes from the runs (pure)","given":"a category's runs and attempts with owners","when":"buildRoutes is called","then":"one entry per routeTree route with id, cat, units, finished, furthest, owners; no counts or times","tier":"unit","dependsOn":["AC1"],"touches":["scripts/lib/routecatalogue.mjs","scripts/lib/routetree.mjs"]},
 {"id":"AC3","title":"Merge built routes into the catalogue (pure)","given":"a fights.json doc and built routes","when":"mergeRoutes is called","then":"existing routes matched by units keep id and name; new ones added with no fights; unnamed unsupported routes removed; named or fight-carrying never dropped; other keys survive","tier":"unit","dependsOn":["AC2"],"touches":["scripts/lib/routecatalogue.mjs"]},
 {"id":"AC4","title":"Read a catalogue route tolerantly","given":"routes written before BL23","when":"catalogueRoutes(doc, cat) is called","then":"finished and furthest derived from the units, routes without units flagged","tier":"unit","dependsOn":["AC3"],"touches":["scripts/lib/routecatalogue.mjs"]},
 {"id":"AC5","title":"routes build writes the catalogue","given":"a processed map","when":"query.mjs routes build runs","then":"routes merged into fights.json, report of added/removed/kept, second run changes nothing","tier":"integration","dependsOn":["AC3","AC4"],"touches":["scripts/query.mjs","scripts/lib/routecatalogue.mjs"]},
 {"id":"AC6","title":"category.mjs add/update build the catalogue","given":"a map written by add or update","when":"processing ends","then":"routes build runs before fight data, report printed, failure a warning, maps without fights.json no longer skipped","tier":"integration","dependsOn":["AC5"],"touches":["scripts/category.mjs"]},
 {"id":"AC7","title":"A route selector for any route","given":"the catalogue routes","when":"pickRoute resolves --route <id>","then":"returns any route finished or not; unknown id fails listing ids; no id returns null","tier":"unit","dependsOn":["AC4"],"touches":["scripts/lib/routecatalogue.mjs","scripts/query.mjs"]},
 {"id":"AC8","title":"routes list reads the catalogue","given":"a map with a catalogue","when":"routes list runs","then":"one row per catalogue route with finished, furthest, owners; counts and best computed live per owner with the same matching as today","tier":"integration","dependsOn":["AC7"],"touches":["scripts/query.mjs","scripts/lib/routecatalogue.mjs"]},
 {"id":"AC9","title":"routes list with no catalogue, and --owner","given":"no catalogue, or --owner player","when":"routes list runs","then":"says there is no catalogue and names the build command, exits 0; with --owner counts come from that owner's rows only","tier":"integration","dependsOn":["AC8"],"touches":["scripts/query.mjs"]},
 {"id":"AC10","title":"Branch points and --match on the catalogue","given":"a catalogue with finished and unfinished routes","when":"routes list prints branches and --match runs","then":"branch table from catalogue units, --match covers unfinished routes and shows the finished flag","tier":"integration","dependsOn":["AC8"],"touches":["scripts/query.mjs","scripts/lib/routetree.mjs"]},
 {"id":"AC11","title":"--route on stats attempts and stats fights --build","given":"a catalogue with unfinished routes","when":"stats attempts and stats fights --build run","then":"both use the category's catalogue routes, --route limits to one, fight data lists unfinished routes with finished:false, routes without fights are not an error","tier":"integration","dependsOn":["AC7","AC8"],"touches":["scripts/query.mjs","scripts/lib/fightdata.mjs"]},
 {"id":"AC12","title":"Fight proposal for a catalogue route, finished or not","given":"a catalogue route and a run or attempt on it","when":"routes fights --propose <run> --route <id> --write runs","then":"fights proposed up to the run's last unit and stored on that route in place, id, name, units, owners kept","tier":"integration","dependsOn":["AC7"],"touches":["scripts/query.mjs","scripts/lib/fights.mjs"]},
 {"id":"AC13","title":"Reference run of a route (pure)","given":"a route and the runs on it","when":"referenceFor is called","then":"unfinished route: furthest run then fastest; finished route: user's PB where one exists, else fastest finished run","tier":"unit","dependsOn":["AC4"],"touches":["scripts/lib/routecatalogue.mjs"]},
 {"id":"AC14","title":"stats sections --route <id>","given":"a catalogue with an unfinished route","when":"stats sections --route <id> runs, and without --route","then":"sections are the stretches between the route's units against the AC13 reference, no exit stretch for unfinished; without --route output unchanged","tier":"integration","dependsOn":["AC13"],"touches":["scripts/query.mjs","scripts/lib/timeline.mjs"]},
 {"id":"AC15","title":"run outline on catalogue routes, unfinished included","given":"a catalogue with unfinished routes and a run or attempt","when":"run outline runs with or without --route","then":"default fit among the category's catalogue routes, --route any route, unfinished route gives milestones, fights and stats up to its last unit; no fights yet gives a message naming the propose command","tier":"integration","dependsOn":["AC12"],"touches":["scripts/query.mjs","scripts/lib/attempts.mjs"]},
 {"id":"AC16","title":"stats fights PB view and --describe on the catalogue","given":"catalogue routes with fights, finished or not","when":"stats fights and stats fights --describe run","then":"cover the category's catalogue routes incl. unfinished, existing named routes give the same rows","tier":"integration","dependsOn":["AC11","AC12"],"touches":["scripts/query.mjs","scripts/lib/fightdescribe.mjs"]},
 {"id":"AC17","title":"Docs, changelog and real-map comparison","given":"AC1-AC16 done","when":"docs updated and old/new outputs on strg04 compared","then":"docs, workflow, changelog, backlog updated; doc-grep test; outputs equal for existing named routes and differ only by added routes","tier":"integration","dependsOn":["AC1","AC2","AC3","AC4","AC5","AC6","AC7","AC8","AC9","AC10","AC11","AC12","AC13","AC14","AC15","AC16"],"touches":["scripts/CLAUDE.md","workflow.md","CHANGELOG.md","docs/backlog.html","test/slow/"]}
],
 "openQuestions": [
 "Name and home of the build command: query.mjs <map> routes build called by category.mjs (assumed), or a category.mjs option?",
 "Fights of an auto route: empty until routes fights --propose --route <id> --write (assumed), or proposed during the build, or derived on the fly as the stretches between units?",
 "routes list --owner: only routes that owner followed, or all routes with zero counts?",
 "Hash id input: units only or units plus cat; hash length; show the id as the name when unnamed?",
 "Partial update (update <map>/others/<player>): build from that owner only and merge without removals, or always from all owners?",
 "Named route no run supports any more: what are its owners and finished (keep or clear)?",
 "Which category does an attempt count for when building (intended code), and attempts with intended '?'",
 "Branch-point table in routes list: stays live from the runs, or from the catalogue only?",
 "Stored unit keys: merged by mergeUnits (assumed) or raw as routes fights --write stores today; --match uses raw keys",
 "stats sections with --route but no user PB (player-only map): works via AC13 reference (assumed) or keeps the no-PB note?"
]}
```
