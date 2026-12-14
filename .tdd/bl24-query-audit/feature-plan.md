# Audit the query command surface (BL24) — feature plan

Source: `interview.md` (confirmed 2026-12-14); findings F1..F10 in `docs/query-audit.html`.

## Summary
`scripts/query.mjs` gets one declared option table (an option a command does not take is a usage error), one shared
attempt-counting rule, its own `routes regions` command, a stored milestone count so `map runs` stops replaying traces, and a
uniform JSON surface: `{ rows, ...extras }` everywhere, `region` always the id beside `regionName`, `stats groups` and the
herding fights as plain rows, tic/ammo columns named by unit. Text tables keep their look (names, seconds) except where a
count changes (F1).

## What was checked (facts the ACs rely on)
- `query.mjs` is one 1,638-line file; `main()` parses options with `parseArgs` (defaults: `cat ''`, `by 'milestones'`, `n '5'`, `from 'start'`);
  `OWNER_RULES`/`OWNER_REFUSED` are the existing per-command table (only `--owner`). `--cat` given explicitly is detected via
  `process.argv` (routes build does it already), because the default is `''`.
- Attempt counting: `listRoutes` (`scripts/lib/routecatalogue.mjs`) puts an attempt on the finished routes it starts, else on the
  unfinished ones; `routeDeaths` (`scripts/lib/routedeaths.mjs`) uses `followsRoute(..., {attempt:true})` (prefix match on every route).
  `stats attempts` uses the prefix rule too.
- `map runs` (`case 'runs'`) calls `all()`, i.e. loads every run and attempt trace, only to print `r.milestones.length`.
  Tracked in git: `data/runs/**/index.csv`, `attempts.csv`, each run's `run.json`, `pb.json`. Not tracked: traces, `analysis/fight-data.json`.
  `run.json` has fixed keys (`RUN_KEYS`, `scripts/lib/category.mjs`) and exists only for finished runs; attempts have no `run.json`, only an
  `attempts.csv` row (`ATTEMPT_COLUMNS`). `map runs` lists finished runs AND attempts, so the count must be stored for both.
  `milestones(tl, lines)` needs the map's `map/lines.json`, which exists once `prepare-map` ran (before demos are processed in `workflow.md`), so the
  writer can compute it at processing time; a missing `lines.json` leaves the field empty (fallback covers it).
- Consumers of `query.mjs` JSON: none in `scripts/`. `category.mjs` only spawns `routes build` and `stats fights --build --cat <c> [--owner p]`
  and reads their text/exit code; `--cat ''` is passed explicitly there (must stay accepted by `stats fights`). `scripts/lib/brief.mjs` only names
  commands in text (`routes list`, `stats attempts`, ...): unaffected unless `--by regions` is mentioned (it is not).
- Tests that assert JSON shapes or option behaviour and will need deliberate updates (per AC below):
  `test/unit/query-cli.test.mjs` (21 JSON reads; runs, milestones, compare, sections/routes/bursts, sectors, regions, route, groups, brief, routes --by regions, deaths, ammo, herding, weapons),
  `query-fights.test.mjs` (30; stats fights, --describe, --build), `query-attempts-as-runs.test.mjs`, `query-fights-intersection.test.mjs`,
  `query-fights-route.test.mjs`, `query-routes-list.test.mjs`, `query-routes-regression.test.mjs`, `query-routes-build.test.mjs`, `query-route-select.test.mjs`,
  `query-propose-route.test.mjs`, `query-map-pickups.test.mjs`, `query-stats-pickups.test.mjs`, `query-stats-ammo.test.mjs`, `query-routes-deaths.test.mjs`,
  `query-route-match.test.mjs`, `query-sections-route.test.mjs`, `query-outline-route.test.mjs`, `query-groups.test.mjs`, `query-docs.test.mjs` (doc patterns),
  `test/unit/routecatalogue.test.mjs`, `routedeaths.test.mjs`, `category.test.mjs` / `category-run.test.mjs` (columns), `test/integration/query.test.mjs`,
  `test/slow/query-cross.test.mjs`.
- Pre-step (not an AC, do before AC1): capture `output/bl24-baseline/before` with every command's text, `--json` and `--csv` output on STRG MAP04
  (copy `output/bl22-baseline/run.sh`/`after.sh`, add the new commands and `--json`), so AC11+ can diff before/after. `output/` is untracked scratch.

## Acceptance criteria
Built in order; each depends only on earlier ones. Unit tier = tests that run the CLI against a sandbox map (`test/helpers/sandbox.mjs`, `route-sandbox.mjs`).

### AC1 — Declared options for the map and run groups
- **Given** a table in `query.mjs` that names, per `<group> <command>`, the options it takes (`--cat --by --finished --detail --owner --all --n --things --from --to --route --match --propose --write --build --describe --weapons --min-kills`, plus `--json/--csv` for all) for the `map` and `run` commands
- **When** a command is run with an option outside its set (e.g. `map regions --cat m`, `map brief --finished`, `map pickups --by regions`, `run milestones <r> --by regions`)
- **Then** it exits 1 with `<group> <command> takes no --<opt>` followed by the usage text; options it does take behave as before; an explicit `--cat ''` counts as given
- Tier: unit
- Touches: `scripts/query.mjs` (`main()`, new `OPTIONS` table)
- Depends on: —
- Churn: medium. Existing tests that pass a harmless but undeclared option (e.g. `--cat m` on `map regions`/`map weapons`) break and must be corrected deliberately; `category.mjs` calls are unaffected.

### AC2 — Declared options for the routes and stats groups
- **Given** the table of AC1 extended to `routes` and `stats`
- **When** an undeclared option is passed (e.g. `stats pickups --by regions`, `routes deaths --finished`, `stats sections --n 3`, `routes build --owner x`)
- **Then** the same usage error; `stats fights` takes `--build/--describe/--owner/--cat` as now and `--cat ''` (as `category.mjs` passes it) still works; existing cross-option errors (`--propose` on `stats fights`, `--owner` with `--match`) keep their messages
- Tier: unit
- Touches: `scripts/query.mjs`
- Depends on: AC1
- Churn: medium (same as AC1; `--by` stays accepted on `routes list` until AC7).

### AC3 — `--owner` and `--json/--csv` live in the same table
- **Given** `OWNER_RULES`/`OWNER_REFUSED` and the ad-hoc `--owner` checks in `main()`
- **When** `--owner` is passed to a command that does not take it (map-level commands, `routes fights`, `routes build`, any `run` command), or `--json` and `--csv` together
- **Then** the usage error is the single mechanism of AC1/AC2 and its text keeps the existing reasons ("the listing is map-level", "a run is named <player>/<run>", "the catalogue is built from every owner"); `--json` with `--csv` is a usage error; `OWNER_RULES` is gone
- Tier: unit
- Touches: `scripts/query.mjs`
- Depends on: AC2
- Churn: low (message wording is kept; the existing owner tests in `query-cli.test.mjs` must still pass unchanged).

### AC4 — One shared attempt-counting function; `routes list` uses the prefix rule
- **Given** a catalogue and rows (finished runs and attempts with their unit keys)
- **When** attempts are counted per route (by `listRoutes`, `routeDeaths` and `stats attempts` alike)
- **Then** all three use one exported function (an attempt counts on every route its completed units prefix-match; an attempt with no units, or matching none, is in `none`); `routes list` per-route `attempts` now equal `routes deaths` `attempts` for the same route; the `routes list` header text no longer says attempts are put on "the finished routes it starts"
- Tier: unit
- Touches: `scripts/lib/routecatalogue.mjs` (new function, `listRoutes`), `scripts/lib/routedeaths.mjs`, `scripts/lib/attempts.mjs` or the `stats attempts` call site in `scripts/query.mjs`, `scripts/lib/routetree.mjs` (`followsRoute`)
- Depends on: —
- Churn: medium, the only visible-number change of F1. Tests: `routecatalogue.test.mjs`, `query-routes-list.test.mjs`, `query-routes-regression.test.mjs`, `query-routes-deaths.test.mjs`. Real data: none written (output only); the before/after diff of `routes list --cat m` is reviewed.

### AC5 — `routes deaths` has a de-duplicated total row
- **Given** attempts that match more than one route
- **When** `routes deaths` runs
- **Then** the JSON carries a `total` (finished runs counted once, attempts counted once, deaths, resets, finish rate over those) and the text prints a `total` row below the table with a note that the route rows are not additive
- Tier: unit
- Touches: `scripts/lib/routedeaths.mjs`, `scripts/query.mjs` (`routes-deaths`)
- Depends on: AC4
- Churn: low (adds a field; `total` stays an extra when AC13 wraps it).

### AC6 — `routes regions` command
- **Given** a map with `region-map.json` and runs
- **When** `routes regions [--all] [--owner p]` is run
- **Then** it prints what `routes list --by regions` printed (region routes, best, sum of best, where routes differ), with the same `--all` rule and the "needs regions" error; `routes regions` is in `GROUPS`, `USAGE` and the options table
- Tier: unit
- Touches: `scripts/query.mjs` (GROUPS, USAGE, new case split out of `case 'routes'`)
- Depends on: AC2
- Churn: low. Moves the code and the test `query-cli.test.mjs` "routes --by regions groups runs..." to the new name.

### AC7 — `--by` is dropped from `routes list`
- **Given** AC6
- **When** `routes list --by regions` (or any `--by`) is run
- **Then** usage error naming the new command ("routes list takes no --by: region routes are `routes regions`"); `--by` exists only on `run compare`; `routes list --match` no longer has the "drop --by regions" branch
- Tier: unit
- Touches: `scripts/query.mjs`, `MOVED`-style hint text
- Depends on: AC6
- Churn: low. `query-cli.test.mjs` ("route, routes --by regions and deaths need regions") is updated.

### AC8 — The milestone count is stored at processing time
- **Given** a map with `map/lines.json`, a finished replay and an attempt being processed by `category.mjs add/update`
- **When** the rows are written
- **Then** `index.csv` has a `milestones` column (finished rows) and `attempts.csv` / `attempts/<owner>/attempts.csv` a `milestones` column, each holding the count `query` would compute (`milestones(timeline(trace), lines).length`); the column is empty when `lines.json` is missing; existing rows with the column absent or empty are kept as they are
- Tier: unit
- Touches: `scripts/lib/category.mjs` (`INDEX_COLUMNS`, `ATTEMPT_COLUMNS`), `scripts/lib/category-run.mjs` (replay result handling and the index/attempt row builders)
- Depends on: —
- Churn: high on column lists (`category.test.mjs`, `category-run.test.mjs`, `category-cli.test.mjs`, any test comparing `index.csv` headers). Data: no existing file is rewritten by this AC; but the next `category.mjs update` of a real map rewrites `index.csv`/`attempts.csv` with the new header (tracked files, one-time diff of an empty column). Mention to the user before running `update` on real data.

### AC9 — `map runs` reads the stored count, falls back to the trace
- **Given** a map whose `index.csv`/`attempts.csv` rows have `milestones` for some runs and not for others
- **When** `map runs` runs (text, `--json`, `--csv`)
- **Then** rows with a stored count are listed without loading their trace (test: delete the trace of such a run, listing still works with the right count); a row without it loads its trace and counts as today; output is identical either way; no other command is affected
- Tier: unit
- Touches: `scripts/query.mjs` (`case 'runs'`, a cheap listing path next to `load()`), `scripts/lib/category.mjs` if a reader helper is shared
- Depends on: AC8
- Churn: medium (`load()` builds runs eagerly; the listing needs rows without traces, `--finished`, `--owner` and PB flag still correct).

### AC10 — Backfill of the real data (asks the user first)
- **Given** the real `data/runs/**` index/attempts files without the new column
- **When** the user agrees, a one-time backfill (extra option of `category.mjs update`, or a script) writes the counts
- **Then** `map runs --cat m` on STRG MAP04 takes about 1 s and lists the same rows; nothing else in `data/` changes
- Tier: integration
- Touches: `scripts/category.mjs` or a one-off in `scripts/lib/category-run.mjs`; tracked `data/runs/strg/strg04/{index.csv,attempts.csv}`
- Depends on: AC9
- Churn: REAL DATA CHANGE. Must be asked of the user; skip the AC (leave the fallback) if declined. This is the only AC that writes real data.

### AC11 — F3 for the `map` group: `{ rows, ...extras }`
- **Given** `map runs | deaths | attempts | regions | weapons | pickups`
- **When** run with `--json`
- **Then** each returns an object with `rows` (the main table: runs, death regions, attempts rows, regions, the weapons, pickup rows); extras keep their names (`note`, `groups`, `ammo`, `monsters`, `notes`, `regions` for `map pickups`' other table); an empty result keeps `{ note, rows: [] }`; CSV and text unchanged. `map brief` stays `{ map }` (not a table; see open question)
- Tier: unit
- Touches: `scripts/query.mjs`, tests `query-map-pickups.test.mjs`, `query-attempts-as-runs.test.mjs`, `query-cli.test.mjs`
- Depends on: AC9
- Churn: medium. Pre-existing keys (`attempts`, `regions`/`items`) are replaced by `rows`; text/CSV diff must be empty (check against `output/bl24-baseline`).

### AC12 — F3 for the `routes` group
- **Given** `routes list | list --match | regions | fights --propose | deaths`
- **When** run with `--json`
- **Then** `rows` is the main table (`routes`, `routes`, the region routes, `fights`, the route rows); extras keep their names (`branches`, `none`, `noUnits`, `blocks`, `total`, `note`, `run`, `units`, `reference`, `map`); `routes list`'s empty/no-catalogue JSON keeps `note` plus `rows: []`
- Tier: unit
- Touches: `scripts/query.mjs`, tests `query-routes-list.test.mjs`, `query-route-match.test.mjs`, `query-route-select.test.mjs`, `query-propose-route.test.mjs`, `query-routes-deaths.test.mjs`, `query-routes-regression.test.mjs`, `query-cli.test.mjs`
- Depends on: AC5, AC7, AC11
- Churn: medium-high (many tests read `.routes`).

### AC13 — F3 for the `stats` group
- **Given** `stats regions | sections | bursts | herding | groups | fights | attempts | weapons | pickups | ammo | brief`
- **When** run with `--json`
- **Then** each has `rows` (sections: `sections`; fights: the fights; attempts: its main per-fight table, `routes`, `summary`, `noTrace` beside it; pickups: the items; ammo already `rows`; weapons: the weapons; herding: per-run rows with the region list in `regions`; brief: `categories` rows with `cat` beside); the `--route` variants of `stats sections`, `stats attempts` and `stats fights` follow; `stats fights --build` text output (consumed by `category.mjs`) is unchanged
- Tier: unit
- Touches: `scripts/query.mjs`, tests `query-fights.test.mjs`, `query-fights-intersection.test.mjs`, `query-fights-route.test.mjs`, `query-sections-route.test.mjs`, `query-stats-pickups.test.mjs`, `query-stats-ammo.test.mjs`, `query-cli.test.mjs`
- Depends on: AC11
- Churn: high (largest test churn; `stats weapons` and `run weapons` must stay one shared shape, so AC14 goes with the same helper).

### AC14 — F3 for the `run` group
- **Given** `run milestones | compare | pickups | sectors | route | ammo | outline | herding | groups | weapons`
- **When** run with `--json`
- **Then** `rows` is the main table (milestones, `segments`, the shared items, sector rows, region steps, `visits`, outline rows, the fights, the stretches, the weapons); extras (`a`, `b`, `total`, `run`, `labels`, `summary`, `params`, `onlyRun`/`onlyPb` for the second table) keep their names; `run weapons` matches `stats weapons`
- Tier: unit
- Touches: `scripts/query.mjs`, tests `query-cli.test.mjs`, `query-outline-route.test.mjs`, `query-attempts-as-runs.test.mjs`
- Depends on: AC13
- Churn: high. `run pickups` has two tables (`onlyRun`, `onlyPb`): see open question on which is `rows`.

### AC15 — F2: `region` is the id, `regionName` the display name
- **Given** `map pickups`, `stats pickups`, `run milestones`, `run sectors`, `stats bursts` (JSON and CSV)
- **When** a region is part of a row
- **Then** `region` holds the region id and `regionName` the name (CSV columns the same); the other commands that already have an id plus `name` (`stats regions`, `stats ammo`, `map deaths`, `map regions`, `run route`, `run ammo`) keep `region` as id and show the name as `regionName`/`name` consistently (pick one: `regionName`, with `name` kept only where it already exists beside `region`); text tables show names unchanged
- Tier: unit
- Touches: `scripts/query.mjs` (`regionOf`, `withRegion`, `visitsOf`, pickups/bursts/sectors/milestones cases), `scripts/lib/pickups.mjs`, `scripts/lib/ammostats.mjs`, `scripts/lib/timeline.mjs` (`killBursts`, `sectorDeltas`)
- Depends on: AC14
- Churn: medium. Without regions the field stays absent. A join on `region` across commands is tested in one cross-check (ids equal the `map regions` ids).

### AC16 — F4: `stats groups` rows with a `group` column
- **Given** region groups and several finished runs
- **When** `stats groups --json|--csv` runs
- **Then** one row per run and group (`run`, `group`, first entry tic, time in tics, plus the existing fields); no group names appear as object keys; text keeps one line per run
- Tier: unit
- Touches: `scripts/query.mjs` (`case 'groups'`), `scripts/lib/groups.mjs` if the shape is built there
- Depends on: AC15
- Churn: low-medium (`query-groups.test.mjs`, `query-cli.test.mjs` groups test).

### AC17 — F4: `stats herding` and `run herding` share the fight row fields
- **Given** `scripts/lib/herding.mjs` (`herding`, `herdingAcross`)
- **When** both commands run with `--json`
- **Then** the rows are fight rows with the same field names (`run`, `region`, `regionName`, start/end tics, kills, strays, ...); `stats herding` is one such row per run and fight rather than `byRegion` summaries, `run herding` the same rows for one run plus its `summary` and `params` extras; `stats herding --things` keeps its extra
- Tier: unit
- Touches: `scripts/lib/herding.mjs`, `scripts/query.mjs` (`case 'herding'`), `test/unit/herding.test.mjs`, `query-cli.test.mjs` herding tests
- Depends on: AC16
- Churn: medium-high (shape redesign; the herding text output must stay the same).

### AC18 — F10: tic columns end in `Tic`/`Tics`
- **Given** the JSON/CSV rows of all commands
- **When** a value is a tic count or a tic position (`tic`, `start`, `end`, `best`, `median`, `pb`, `medianTic`, `timeTics`, ...)
- **Then** it ends in `Tic` (a position) or `Tics` (a duration) (e.g. `pbTics`, `bestTics`, `medianTics`, `enterTic`); display strings (`time`, `endTime`) remain text-only and are not in JSON beside the tics except where they already are (`map runs` `time` stays as the display string, documented); one list of renames is kept in the test
- Tier: unit
- Touches: `scripts/query.mjs`, `scripts/lib/timeline.mjs`, `scripts/lib/routedeaths.mjs`, `scripts/lib/routesections.mjs`, `scripts/lib/groups.mjs`, `scripts/lib/herding.mjs`
- Depends on: AC17
- Churn: high (renames touch most JSON tests); text unchanged.

### AC19 — F10: ammo columns `Spent` / `PickedUp`
- **Given** `stats ammo`, `run ammo`, `run compare --by regions`
- **When** a value is an ammo count
- **Then** names end in `Spent` or `PickedUp` (`stats ammo`: `pbSpent`, `bestSpent`, `medianSpent`, `medianPickedUp` instead of `pb/best/median`), so `stats regions` `pb/best/median` (tics, `...Tics` after AC18) can no longer be confused with ammo
- Tier: unit
- Touches: `scripts/lib/ammostats.mjs`, `scripts/lib/ammo.mjs`, `scripts/query.mjs`
- Depends on: AC18
- Churn: medium (`ammostats.test.mjs`, `query-stats-ammo.test.mjs`, `query-cli.test.mjs` ammo).

### AC20 — Before/after diff and a real-data check
- **Given** `output/bl24-baseline/before` (pre-step) and the finished code
- **When** `after.sh` writes `output/bl24-baseline/after` and the outputs are diffed per command
- **Then** every text output is identical except `routes list` counts (F1), `routes deaths` total (F5), `routes list --by regions` (now `routes regions`), `stats groups`/`herding` shapes in JSON only; a slow test `test/slow/query-cross.test.mjs` (extended) asserts on real STRG MAP04 data: every `--json` command has `rows` (or `{note, rows:[]}`), `region` ids appear in `map regions`, `routes list` attempts equal `routes deaths` attempts per route, `map runs` equals the trace-derived count
- Tier: integration (slow tier)
- Touches: `test/slow/query-cross.test.mjs`, `test/integration/query.test.mjs`, `output/bl24-baseline/*`
- Depends on: AC19 (AC10 optional)
- Churn: none to code; read-only on `data/`.

### AC21 — Docs, changelog, backlog
- **Given** the finished feature
- **When** docs are updated
- **Then** `scripts/CLAUDE.md` (query section: options table rule, `routes regions`, attempt rule in `routes list`, `routes deaths` total, JSON `{rows,...}` rule and field naming rules, `map runs` stored count), `workflow.md` (any `routes list --by regions` or changed names), `docs/handoff.html` if it names a changed command or JSON shape, `docs/data-layout.html` (new `milestones` columns), the `query.mjs` header comment and `USAGE` all match; `test/unit/query-docs.test.mjs` still passes; `CHANGELOG.md` gets an `[Unreleased]` entry citing BL24 (Added: `routes regions`, option errors; Changed: JSON shapes, `routes list` counts; breaking noted); BL24 is removed from `docs/backlog.html` (and its row in the core-analysis table) and the backlog and edited docs are republished to their artifacts; `docs/query-audit.html` is kept as the record and its artifact republished with the decisions
- Tier: unit (docs test) plus manual check
- Touches: `scripts/CLAUDE.md`, `workflow.md`, `docs/*.html`, `CHANGELOG.md`, `scripts/query.mjs` header
- Depends on: AC20
- Churn: low.

## Out of scope
- F7 (writers in read groups) and F9 (`regions.mjs` tools), as the user decided; no composition layer, no joins, no database (BS5; the user does not want BS updated).
- Speed beyond `map runs` (the other seven slow commands wait for BS5).
- Rewriting `docs/query-audit.html` findings; `map brief` content.

## Risks
- Rejecting undeclared options breaks callers that pass harmless ones (tests, `category.mjs`) → options table is checked against `category.mjs`'s calls (`routes build`, `stats fights --build --cat '' [--owner]`) in a test; fix tests deliberately.
- JSON shape changes are breaking for anything outside the repo (user scripts, artifacts) → noted as breaking in the changelog; none inside `scripts/` reads query JSON.
- Many test files change shape in AC11-AC19 → one AC per group, run `npm test` after each; do the baseline diff after each AC from AC11 on, not only at the end.
- Adding `milestones` columns changes tracked CSV headers on the next real `update` → only ever done after asking the user (AC8 note, AC10).
- AC17 is a real redesign of `stats herding` JSON, more than a rename → keep it small: same fight fields, drop `byRegion`; stop and ask if the herding text needs a different grouping.
- AC18 rename lists are long → one renames table in the test as the single source.

## Real data changes (ask the user)
- AC10 only: backfilling `milestones` into `data/runs/strg/strg04/index.csv` and `attempts.csv` (tracked). AC8 also changes what the next real `category.mjs update` writes (new empty/filled column).
- No AC changes `fights.json`, `regions.json`, run folders or traces. Output-only changes: `routes list` counts (AC4), JSON shapes (AC11-AC19).

## Open questions
- `map brief` and `stats brief` without `--cat` are documents, not tables: leave `map brief` as `{ map }` (plan) and give `stats brief` `rows` = the categories with `cat` beside. Confirm.
- `run pickups` and `run compare` have two or more tables: plan is `rows` = the items one takes and the other skips as `{run, ...}` rows is not obvious; proposal: `rows` = items only in the named run, `onlyPb` beside (rename to `onlyOther`?). Decide at the AC14 test plan.
- AC8 stores the count in `index.csv` and `attempts.csv` (not `run.json`) because attempts have no `run.json` and `index.csv` is already read by `map runs`; confirm that is acceptable over a `run.json` key.

## Resolved (orchestrator, 2026-12-14)
- `map brief` stays `{ map }`; `stats brief` gets `rows` = the categories with `cat` beside it.
- `run pickups`: `rows` = both lists in one table with a `who` column (as its text and CSV already have), no onlyRun/onlyPb keys.
- The milestone count is stored in index.csv / attempts.csv (attempts have no run.json). AC10 (backfill of tracked real data) and the header change on the next real update are asked of the user before running.
