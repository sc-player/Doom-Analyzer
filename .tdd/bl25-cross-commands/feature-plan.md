# BL25 cross commands between the query groups — feature plan

Source: `interview.md` (confirmed 2026-12-14).

## Summary
Four new `query.mjs` commands fill empty cells of the group table: `map pickups` (placed items per region and kind, no runs),
`stats pickups` (per placed pickup, how many of the owner's finished runs took it and when), `stats ammo` (ammo spent / picked
up / held per region and ammo type across the owner's runs) and `routes deaths` (per catalogue route: finished, attempts,
finish rate, deaths, top region and killer). Each reuses existing pure helpers; the new pure code goes in three small
`scripts/lib/` modules, the commands stay thin I/O in `scripts/query.mjs`.

## Assumptions (design choices made here)
- New pure modules: `scripts/lib/pickups.mjs` (`placedPickups`, `pickupStats`), `scripts/lib/ammostats.mjs` (`ammoStats`),
  `scripts/lib/routedeaths.mjs` (`routeDeaths`). Reused unchanged: `ammoByVisit`/`ammoLabels`/`AMMO_TYPES` (ammo.mjs),
  `regionRoute`, `deathsByRegion` (timeline.mjs), `catalogueRoutes`/`pickRoute` (routecatalogue.mjs), `followsRoute`/`matchRoutes` (routetree.mjs), `median` (as used by `deathsByRegion`).
- "Placed" = a row of `map/things.json` whose `category` is weapon, ammo, health, armor, powerup or key (monsters, markers,
  decorations excluded) and that spawns in the category's skill (`flags`, as `mapWeapons` filters monsters; the same skill rule is reused). Its region comes from its `sector` through `region-map.json` `sectorRegions` (same lookup `regions.at` uses). Counts per region and kind can also be read from `regions[].things`; a unit test pins that both agree on STRG-like data.
- A secret placed item = one whose sector is a secret sector in the map data; if the map data does not carry this, `secret` is
  false for all and the output says nothing (see open question 1).
- A run "took" a placed pickup when it has a `pickup` event with the same `thing@tx,ty` key (the key `pickupDiff` uses); dropped items are not placed and ignored. Time taken = the event's tic.
- `stats pickups` and `stats ammo` use the owner's finished runs of the category only (attempts excluded), the user's by default, `--owner` for a player; no pooling. No finished run: the `noPb`-style note, exit 0.
- `stats ammo` per run uses `ammoByVisit(traceRows(r), regionRoute(r.regionByTic))` and sums the visits per region name and ammo key (visits to one region add). PB value = the PB run's number (the owner's pbRun), best = lowest spent, median over runs, runs = runs that visited the region. The ammo keys are the generic clip/shell/misl/cell, labelled per WAD.
- `routes deaths`: for each catalogue route of the category (`--cat`, default UV Speed, route `cat`), finished = finished runs following it exactly, attempts = attempt rows that follow it by prefix (`followsRoute` with `attempt: true`), finish rate = finished / (finished + attempts), deaths = attempts with `cause=death`, top region and top killer from `deathsByRegion` over those attempts. An attempt that prefix-matches several routes counts on each (as `stats attempts` does). Counts are of the `--owner` player's (or the user's) rows. `--route R` limits to one route (`pickRoute`).
- Group rules: `map pickups` is map-level, so it goes in `OWNER_REFUSED` ("not for map pickups, the listing is map-level"); `stats pickups`, `stats ammo` and `routes deaths` go in `OWNER_RULES`.

## Acceptance criteria
Built in order; each depends only on earlier ones.

### AC1 — placedPickups lists the placed items by region and kind
- **Given** things rows (weapon, ammo, health, armor, powerup, key, plus a monster and a marker), a sector-to-region map and a set of secret sectors
- **When** `placedPickups(things, regionOfSector, secretSectors)` is called
- **Then** it returns one row per item (id, name, kind, x, y, region, secret), leaving out monsters and markers, sorted by region then kind, and a counts view per region and kind (secret items counted apart)
- Tier: unit
- Touches: `scripts/lib/pickups.mjs`, `test/unit/pickups.test.mjs`
- Depends on: —

### AC2 — `map pickups` prints the placed items per region without runs
- **Given** a map with `map/things.json` and `map/region-map.json` and no runs (and a map with no regions file)
- **When** `query.mjs <map> map pickups` runs, with `--json` or `--csv`
- **Then** the table shows per region and kind the count (secret marked); `--json` carries `{ regions, items }`, `--csv` one row per region/kind; with no region-map it fails with the `regions.mjs` message; the command is in GROUPS and USAGE and `--owner` is refused with the map-level reason
- Tier: unit (CLI in a sandbox, like `query-groups.test.mjs`)
- Touches: `scripts/query.mjs` (GROUPS, USAGE, OWNER_REFUSED, a `mapPickups` function like `mapRegions`), `test/unit/query-map-pickups.test.mjs`, `test/unit/query-groups.test.mjs` (TABLES)
- Depends on: AC1

### AC3 — pickupStats counts, per placed pickup, the runs that took it and the median tic
- **Given** the placed items (AC1) and several finished runs' events (`pickup` events keyed `thing@tx,ty`), one item taken by every run, one by some, one by none, one taken twice by a run
- **When** `pickupStats(placed, runs)` is called
- **Then** each placed item has `took` (runs that took it, a repeat counts once), `runs` (total), `medianTic` (null when none took it) and `firstTic`/`lastTic`; items nobody took are included with `took: 0`
- Tier: unit
- Touches: `scripts/lib/pickups.mjs`, `test/unit/pickups.test.mjs`
- Depends on: AC1

### AC4 — `stats pickups` prints the owner's pickup table
- **Given** a sandbox map with the user's finished runs (and a player's under `others/`)
- **When** `query.mjs <map> stats pickups [--owner p] [--json|--csv]` runs
- **Then** one row per placed pickup: name, region, took/runs, median time, so skipped (took 0) and late pickups show; only the owner's finished runs count (the player's never change the user's rows); no finished run prints the note and exits 0 (JSON carries the note); registered in GROUPS, USAGE, OWNER_RULES
- Tier: unit (CLI sandbox)
- Touches: `scripts/query.mjs`, `test/unit/query-stats-pickups.test.mjs`
- Depends on: AC2, AC3

### AC5 — ammoStats aggregates the per-visit ammo by region and type across runs
- **Given** several runs' `ammoByVisit` results (visits for the same region summed within a run), one run being the PB
- **When** `ammoStats(perRun, pbName)` is called
- **Then** per region and ammo key it gives `pb` (the PB run's spent, picked up and held at entry), `best` (lowest spent), `median` (of spent), `pickedUp` median and `runs` (runs that visited the region); a region visited twice in a run is added up; a region no run visited is absent
- Tier: unit
- Touches: `scripts/lib/ammostats.mjs`, `test/unit/ammostats.test.mjs`
- Depends on: —

### AC6 — `stats ammo` prints where the owner spends ammo
- **Given** a sandbox map with regions and the user's finished runs that carry ammo columns (a trace from before BL16 has none)
- **When** `query.mjs <map> stats ammo [--owner p] [--json|--csv]` runs
- **Then** a row per region and ammo type (labelled per WAD) with PB, best, median spent, median picked up and runs, most spent first; runs without ammo columns are left out with a note naming how many; no regions fails with the usual message; no finished run prints the note, exit 0; registered in GROUPS, USAGE, OWNER_RULES
- Tier: unit (CLI sandbox)
- Touches: `scripts/query.mjs`, `test/unit/query-stats-ammo.test.mjs`
- Depends on: AC5

### AC7 — routeDeaths summarises each catalogue route's attempts
- **Given** catalogue routes (`catalogueRoutes` output), finished runs and attempts as unit-key lists with attempts.csv fields (cause, killer, endSector, deathX/Y), and a regionAt function
- **When** `routeDeaths(routes, runs, attempts, regionAt)` is called
- **Then** per route: `finished`, `attempts` (prefix match, an attempt on several routes counts on each), `finishRate` (null when neither), `deaths`, `resets`, `topRegion` and `topKiller` (from `deathsByRegion`; null when no deaths); a route nobody follows gives zeros
- Tier: unit
- Touches: `scripts/lib/routedeaths.mjs`, `test/unit/routedeaths.test.mjs`
- Depends on: —

### AC8 — `routes deaths` prints the route table
- **Given** a sandbox map with `fights.json` routes (finished and unfinished), the user's runs and attempts, and a player's under `others/`
- **When** `query.mjs <map> routes deaths [--route R] [--owner p] [--cat c] [--json|--csv]` runs
- **Then** one row per route of the category: route name, id, finished, attempts, finish rate, deaths, top region (named), top killer (sprite name); `--route` limits to one (`pickRoute` errors pass through); `--owner` counts only that player's rows; no catalogue prints the note naming `routes build`; no regions fails with the usual message; registered in GROUPS, USAGE, OWNER_RULES
- Tier: unit (CLI sandbox using `test/helpers/route-sandbox.mjs`: `setup`, `addAttempt`, `json`)
- Touches: `scripts/query.mjs`, `test/unit/query-routes-deaths.test.mjs`
- Depends on: AC7

### AC9 — the four commands on real STRG data
- **Given** the real STRG MAP04 data and strg04m demos (skips when missing)
- **When** the four commands run with `--json`
- **Then** `map pickups` totals equal the count of placed items in `things.json`; `stats pickups` has one row per placed pickup with took <= runs; `stats ammo` spent never exceeds what was held plus picked up per run; `routes deaths` finished + attempts per route match `routes list` counts
- Tier: integration
- Touches: `test/integration/query.test.mjs` (or a new `test/integration/query-cross.test.mjs`)
- Depends on: AC4, AC6, AC8

### AC10 — docs, changelog, backlog
- **Given** AC1-AC9 done
- **When** the docs are updated
- **Then** `scripts/CLAUDE.md` (group table and a bullet per command, with owner rules), `workflow.md` (only if it lists these commands), the top-of-file command list and USAGE text in `query.mjs`, `CHANGELOG.md` `[Unreleased]` (the four commands, the dropped table cells noted, BL25) are updated; BL25 removed from `docs/backlog.html` and republished; `test/unit/query-docs.test.mjs` passes
- Tier: unit (`query-docs.test.mjs` checks docs against GROUPS)
- Touches: `scripts/CLAUDE.md`, `workflow.md`, `CHANGELOG.md`, `docs/backlog.html`, `scripts/query.mjs` header, `test/unit/query-docs.test.mjs`
- Depends on: AC9

## Out of scope
- The other empty table cells, map milestones and keys commands, other map-level data in `map`.
- Pooling players' data; comparing a player's pickups or ammo against the user's.
- Attempts in `stats pickups` / `stats ammo`.

## Risks
- Old traces without ammo columns → AC6 skips them with a note.
- Dropped items share a thing type with placed ones → matched by position key, only placed positions listed.
- An attempt on several routes is counted on each → documented in the output header.

## Open questions
1. Does `map/things.json` or the map data mark secret sectors? Not seen in the thing rows (they carry `sector`, `key`, `countItem`); if sector specials are not in `map/`, AC1 needs the secret sector list from `region-map.json` seeds (`secret` seeds) or `prepare-map.mjs` output. The test planner should check `map/` files before AC1.

## Resolved (orchestrator, 2026-12-14)
Secret placed items: `map/sectors.json` has a `secret` flag per sector; a placed item is secret when its `sector` (in `things.json`) is a secret sector. `things.json` rows carry `category` (weapon, ammo, health, armor, powerup, key, monster, marker) and `name`.
