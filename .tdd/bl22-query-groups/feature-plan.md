# Query commands grouped by data type (BL22) — feature plan

Source: `interview.md` (confirmed 2026-12-13).

## Summary
`node scripts/query.mjs <map> <group> <command> [args] [options]` with four groups: `map` (the map's own data), `routes`
(the shared catalogue, fights.json), `stats` (one owner's statistics) and `run` (one run). The flat commands are removed
without aliases; an old flat command gives a usage error naming its new place. Text and JSON output are unchanged except
for four splits (brief, regions, fights, weapons). Tests, usage text, docs and `workflow.md` move with the commands.

## How the ACs stay green one at a time
- AC1 builds the dispatcher with a complete table `(group, command) -> internal handler` and a complete table of old flat
  name -> new place(s). While groups are being moved, the flat names of not yet moved commands keep working (a small
  `LEGACY_FLAT` list inside `query.mjs`); each AC deletes the names it moves from that list. The last code AC deletes the
  list itself. The `switch (command)` body stays; the dispatcher resolves `(group, command)` to the existing case name
  (split commands get internal names, e.g. `map-regions`, `stats-regions`).
- Every AC that moves commands also migrates the tests, `category.mjs` calls and docs lines that use them (command-word
  edits only; behaviour assertions stay).
- Each AC ends with `npm test` and `npm run test:integration` green; the slow test
  (`node --test test/slow/bl19-end-to-end.test.mjs`) is run at the end of ACs that touch commands it uses.

## Acceptance criteria
Built in order; each depends only on earlier ones.

### AC1 — Dispatcher and the `run` group
- **Given** a map with finished runs
- **When** the CLI is called as `query.mjs <map> run <command> ...` for `milestones`, `compare`, `pickups`, `sectors`,
  `route`, `ammo`, `outline`
- **Then** each prints exactly what the flat command printed (text, `--json`, `--csv`); `<map> <unknown group>` and
  `<map> run <unknown command>` are usage errors listing the valid groups/commands; `<map> <group>` with no command is a
  usage error; the flat names of these seven commands (`query.mjs <map> milestones`) are a usage error saying where they
  went (e.g. `milestones moved: query.mjs <map> run milestones <run>`); `--owner` with the `run` group is a usage error
  (a run is named `<player>/<run>`); the usage text lists the four groups and the `run` commands.
- Tier: unit (CLI in a sandbox, as `query-cli.test.mjs`)
- Touches: `scripts/query.mjs` (arg parsing in `main()`, `USAGE`, OWNER check), `test/unit/query-cli.test.mjs`,
  `test/unit/query-attempts-as-runs.test.mjs`, `test/integration/query.test.mjs`, `test/helpers/others-fixture.mjs` (where they call these seven)
- Depends on: —

### AC2 — The `routes` group: listing, `--match`, `--by regions`
- **Given** a map with runs (and, for `--match`, a fights.json)
- **When** `query.mjs <map> routes routes`, `routes routes --match <run>` (also `<player>/<run>`), `routes routes --by regions`
- **Then** output equals today's flat `routes`, `routes --match`, `routes --by regions` (`--match` still needs no PB of the
  user's, still rejects `--by regions`); `--owner` anywhere in the `routes` group is a usage error; the flat `routes`
  gives the moved error.
- Tier: unit
- Touches: `scripts/query.mjs`, `test/unit/query-cli.test.mjs`, `test/unit/query-attempts-as-runs.test.mjs` (the `routes --owner` cases), `test/integration/query.test.mjs`
- Depends on: AC1

### AC3 — `routes fights`: `--propose`, `--write`, `--route`
- **Given** a map with runs
- **When** `query.mjs <map> routes fights --propose [<run>] [--write] [--route <name>] [--min-kills N]`
- **Then** the draft, the fights.json written and the route added are identical to flat `fights --propose ...` (a player's
  `<player>/<run>` reference rule unchanged); `routes fights` without `--propose` is a usage error saying the PB view is
  `stats fights`; `--owner` is a usage error; flat `fights --propose|--write|--route` gives the moved error.
- Tier: unit
- Touches: `scripts/query.mjs`, `test/unit/query-fights.test.mjs`, `test/integration/query.test.mjs`, `test/slow/bl19-end-to-end.test.mjs`, `workflow.md` step 12
- Depends on: AC1

### AC4 — `map` group: `runs`, `deaths`, and the `attempts` rows listing
- **Given** a map with finished runs and attempts (user's and a player's)
- **When** `query.mjs <map> map runs`, `map deaths`, `map attempts` with `--cat`, `--owner`, `--json|--csv`
- **Then** `runs` and `deaths` print what the flat commands printed (`--owner` filters as today); `map attempts` is new
  and lists the category's attempts.csv rows for the owner (name, end, whether a kept trace exists), including those without
  a kept trace, reading no fights.json and needing no PB; flat `runs` and `deaths` give the moved error.
- Tier: unit
- Touches: `scripts/query.mjs`, `test/unit/query-cli.test.mjs`, `test/unit/query-attempts-as-runs.test.mjs`, `test/slow/bl19-end-to-end.test.mjs`
- Depends on: AC1

### AC5 — `map regions`: the region listing without a PB
- **Given** a map with `region-map.json`, including a map with no demos of the user's
- **When** `query.mjs <map> map regions` (`--json|--csv`)
- **Then** it lists every region (id, name, group(s), context, size/links as the region map holds; no run data) without
  needing a PB or any run; a map with no region-map.json fails with the existing "run regions.mjs first" message; `--owner` handling: see Open questions.
- Tier: unit
- Touches: `scripts/query.mjs`, `test/unit/query-cli.test.mjs`
- Depends on: AC1

### AC6 — `stats regions`: time per region (flat `regions` removed)
- **Given** a map with regions and a PB
- **When** `query.mjs <map> stats regions [--owner p]`
- **Then** output is today's flat `regions` table, the no-PB note unchanged (reworded to name `stats regions`; JSON `note`
  key kept); `--owner` is now accepted (a player's PB, the same rule as `sections`); the flat `regions` gives a moved error
  naming both `map regions` and `stats regions`.
- Tier: unit
- Touches: `scripts/query.mjs` (`noPb`, OWNER list), `test/unit/query-cli.test.mjs`, `test/integration/query.test.mjs`
- Depends on: AC1, AC5

### AC7 — `map brief` and `stats brief`: the split
- **Given** a processed map (and a `--cat`)
- **When** `query.mjs <map> map brief` and `query.mjs <map> stats brief --cat <code> [--owner p]`
- **Then** `map brief` prints the map part (WAD, complevel, regions by group, keys, milestone names, groups, notes pointers,
  unprocessed-demo warnings) and `stats brief` prints the category part (PB, finished, attempts, routes, PB per group,
  deaths by fight, funnel, notes paths); `--json` of each carries its part with the same field shapes as `map` / `cat` in
  today's brief; no data is lost between the two; `map brief` accepts `--owner` (the player lines) and `stats brief`
  defaults to the user; flat `brief` gives the moved error. (JSON envelope: Open questions.)
- Tier: unit
- Touches: `scripts/query.mjs` (`brief()`), `scripts/lib/brief.mjs` (`briefText` split into a map text and a stats text), `test/unit/brief.test.mjs`, `test/unit/query-cli.test.mjs`, `workflow.md` step 14, `docs/handoff.html`
- Depends on: AC1

### AC8 — `stats sections` and `stats bursts`
- **Given** a map with a PB (or only a player's runs)
- **When** `query.mjs <map> stats sections [--all]` and `stats bursts [--n N]` with `--owner`
- **Then** output equals the flat commands (the no-PB notes and exit 0 included); flat `sections` and `bursts` give the
  moved error.
- Tier: unit
- Touches: `scripts/query.mjs`, `test/unit/query-cli.test.mjs`, `test/unit/query-attempts-as-runs.test.mjs`, `test/slow/bl19-end-to-end.test.mjs`
- Depends on: AC1

### AC9 — `stats herding` / `stats groups` (all runs) and `run herding <run>` / `run groups <run>`
- **Given** a map with runs
- **When** `stats herding [--things a,b]`, `stats groups`, `run herding <run>`, `run groups <run>`
- **Then** the first two print today's `herding --all [--things]` and `groups` (no run); the run ones print today's
  `herding <run>` and `groups <run>` (a player's run `<player>/<run>` works); `run herding` without a run, and `stats herding`
  with a run, are usage errors; `--owner` works on the stats ones only; flat `herding` and `groups` (any form) give the
  moved error naming both places.
- Tier: unit
- Touches: `scripts/query.mjs`, `test/unit/query-cli.test.mjs`
- Depends on: AC1

### AC10 — `stats fights`: the PB view and `--describe`
- **Given** a map with fights.json and a PB
- **When** `query.mjs <map> stats fights` and `stats fights --describe`
- **Then** output equals today's flat `fights` (no `--propose`) and `fights --describe`; `--propose|--write|--route` on
  `stats fights` is a usage error pointing to `routes fights`; flat `fights` gives the moved error.
- Tier: unit
- Touches: `scripts/query.mjs`, `test/unit/query-fights.test.mjs`
- Depends on: AC3

### AC11 — `stats fights --build` and the `category.mjs` caller
- **Given** a map with fights.json, user and player views
- **When** `query.mjs <map> stats fights --build --cat c [--owner p]`, and `category.mjs add|update` after processing
- **Then** the same `fight-data.json` is written as before and the same one-line report printed (`--owner` allowed; it is the
  only `stats fights` form besides the plain view that takes it); `category.mjs`'s `buildFightData` calls the new form
  and its warning text still shows the failure.
- Tier: unit (CLI) and integration (category update path)
- Touches: `scripts/query.mjs`, `scripts/category.mjs` (`buildFightData`), `test/unit/query-fights.test.mjs`, `test/unit/category-*.test.mjs` / integration tests that fake or spawn query, `test/slow/bl19-end-to-end.test.mjs`
- Depends on: AC10

### AC12 — `stats attempts`: per-fight counts
- **Given** a map with fights.json and attempts
- **When** `query.mjs <map> stats attempts [--owner p]`
- **Then** it prints today's flat `attempts` output (per route, per fight, summary, the without-kept-trace count line);
  flat `attempts` gives the moved error naming `map attempts` and `stats attempts`.
- Tier: unit
- Touches: `scripts/query.mjs`, `test/unit/query-cli.test.mjs`, `test/slow/bl19-end-to-end.test.mjs`
- Depends on: AC4, AC1

### AC13 — `map weapons`: game data and balance only
- **Given** a WAD with game data (`data/game/<wad>/`) or Doom II defaults, and optional `balance.json`
- **When** `query.mjs <map> map weapons`
- **Then** it prints the weapons' names, ammo worth, ammo caps, engine numbers (`engine ammo`, `engine tics`), monster health
  for the map's monsters and the advice with reasons and notes (`[Doom II advice]` marking and the DEHACKED warning kept),
  reading no runs (works on a map with no demos, no PB); no measured column appears.
- Tier: unit
- Touches: `scripts/query.mjs`, `scripts/lib/balance.mjs` (if the reference part needs its own builder), `test/unit/balance*.test.mjs`, `test/unit/query-cli.test.mjs`
- Depends on: AC1

### AC14 — `stats weapons` and `run weapons <run>`: measured, engine columns kept; flat `weapons` removed
- **Given** a map with runs
- **When** `stats weapons [--owner p]` and `run weapons <run>`
- **Then** both print today's `weapons` and `weapons <run>` output (measured per-weapon table with engine columns,
  monsters killed with suited weapons, advice and reasons); flat `weapons` gives the moved error naming all three places.
- Tier: unit
- Touches: `scripts/query.mjs`, `test/unit/query-cli.test.mjs`, `test/integration/query.test.mjs`
- Depends on: AC13

### AC15 — Flat commands gone: remove the temporary list; the moved errors are complete
- **Given** the dispatcher after AC1-AC14
- **When** each of the 20 old flat names (brief, runs, milestones, compare, sections, routes, bursts, pickups, sectors, regions,
  route, groups, deaths, ammo, herding, weapons, fights, outline, attempts) is used flat
- **Then** every one is a usage error that names its new place(s) (no flat name still runs); the `LEGACY_FLAT` list is deleted;
  a table-driven test checks every `(group, command)` in the usage text resolves and every flat name has a message; `--owner`
  is accepted exactly on `map runs|attempts|deaths|brief|regions?`, `stats *` (and `stats fights --build`) and is a usage
  error on `routes` and `run`.
- Tier: unit
- Touches: `scripts/query.mjs`, `test/unit/query-cli.test.mjs`
- Depends on: AC2-AC14

### AC16 — Docs and documentation of the commands
- **Given** the finished CLI
- **When** the docs are read
- **Then** `scripts/CLAUDE.md` (the query.mjs section: group syntax, commands listed by group, the BL19 notes, the weapons /
  fights / brief / regions splits), `workflow.md` (steps 11-14), the usage comment at the top of `scripts/query.mjs`,
  `CLAUDE.md` (entry point line), `sim/CLAUDE.md` (`query.mjs weapons` -> `stats weapons`), `docs/handoff.html`
  (republished) and any `docs/*.html` naming a query command use the new syntax; `docs/backlog.html` has BL22 removed and
  republished; `CHANGELOG.md` has an entry under `[Unreleased]` citing BL22. A grep of the repo (excluding CHANGELOG, `.tdd/`
  history and backlog entries of other items) finds no flat `query.mjs <map> <old command>` left.
- Tier: integration (a doc check test that greps `scripts/CLAUDE.md`, `workflow.md` for the old flat syntax)
- Touches: `scripts/CLAUDE.md`, `workflow.md`, `CLAUDE.md`, `sim/CLAUDE.md`, `docs/handoff.html`, `docs/backlog.html`, `CHANGELOG.md`, `scripts/query.mjs` header, `test/integration/`
- Depends on: AC15

### AC17 — Full suite and end-to-end pass on the real map
- **Given** the migrated tests
- **When** `npm test`, `npm run test:integration` and `node --test test/slow/bl19-end-to-end.test.mjs` run
- **Then** all pass; the STRG MAP04 integration outputs of every moved command (one per command of the 4 groups) equal
  the outputs recorded before the change (compare saved outputs of the flat commands taken before AC1, except for the
  four splits); no remaining test calls a flat command.
- Tier: integration
- Touches: `test/integration/query.test.mjs`, `test/slow/bl19-end-to-end.test.mjs`, `test/helpers/others-fixture.mjs`
- Depends on: AC16

## Out of scope
- New cross commands (BL25), the audit (BL24), the routes listing from the catalogue (BL23), nested player folders.
- Aliases for the old flat names.
- Any change to output of the unsplit commands.

## Risks
- Splits lose data when separated (brief, weapons) -> AC7 and AC13/14 assert the union of the two parts holds every field
  of the old output; AC17 compares against outputs saved before the change.
- `category.mjs` spawns `query.mjs fights --build`; a missed caller silently becomes a "fight data not built" warning ->
  AC11 covers it with a test that the spawned form works; grep for other `spawnSync` callers of query.mjs (only
  `buildFightData` found).
- The `routes --owner` form exists today (BL19 AC13) and the interview makes `--owner` a usage error in the `routes` group;
  tests and any user habit on `routes --owner` change (see Open questions).
- Tests calling flat commands are spread over six files plus the slow test; the full-suite-green rule per AC means each AC
  must also migrate the slow test lines it touches, but the slow test is not in `npm test` -> run it at the end of every AC
  that touches its commands (AC3, 4, 8, 11, 12).
- `workflow.md` and other docs mention commands between ACs; they would be wrong in between -> each AC fixes the lines of
  the commands it moves; AC16 is the sweep.
- `query.mjs` is one 1,170-line `main()` with a large switch; splitting commands (regions, fights, weapons, brief) inside it
  risks regressions -> only extract what each split needs, no wider refactor.

## Open questions
- `routes routes` reads oddly (group and command are both `routes`); the interview lists the commands as `routes`,
  `routes --match`, `routes --by regions`. Keep `routes routes`, or let the group alone (`query.mjs <map> routes [--match ..]`) be
  the listing?
- `--owner` on `routes` listing: allowed today (BL19 AC13, per-owner route tree); the interview says usage error on the
  `routes` group. Confirm the listing loses `--owner` (the user's runs only), or keep it on the listing.
- `map regions`: does it take `--owner` (no run data, so nothing to filter)? Plan assumes it does not, and the interview's
  "`--owner` filters" for map commands is read as runs, attempts, deaths, brief only.
- `stats regions` accepting `--owner`: not allowed today ("not `regions`"); plan allows it because it is a stats command with a PB.
  Confirm.
- JSON envelope of the brief split: `map brief --json` as `{ "map": ... }` and `stats brief --json` as `{ "cat": ... }`, or
  both keep `{ map, cat }` with the other part null?
- `map attempts` content: the interview says "the 'no kept trace' list". Is it the rows of attempts.csv with a trace flag
  (plan) or only the rows without a kept trace? And does `stats attempts` keep its trailing "N attempts without a kept
  trace" note and `noTrace` JSON field (plan: yes, unchanged)?
- `stats brief` without `--cat`: today's brief without `--cat` prints only the map part plus the line per category. Is the
  per-category line list (PB, finished, attempts) in `stats brief` without `--cat`, i.e. does `stats brief` work without
  `--cat`?
- `map weapons` scope: monster health "for the map's monsters" (from things.json) or the whole game table? Plan assumes the
  map's monsters when region/things data exists, else the WAD's table.
- Error text of the moved errors: one line naming the new place with the full command form (plan) vs. a pointer to the usage.

## Decisions on the open questions (user, 2026-12-13)
These override the plan text above where they differ.
1. The listing is `routes list [--match <run>|--by regions]` (not `routes routes`); the catalogue is `routes fights`.
2. `routes list` keeps `--owner` until BL23 (the listing is still built from runs); `routes fights` refuses it.
3. `map regions` takes no `--owner`.
4. `stats regions` takes `--owner`.
5. `map brief` prints/returns `{map}`, `stats brief` returns `{cat}`, each with its own text.
6. `map attempts` lists every attempts.csv row with a trace flag; `stats attempts` keeps its noTrace note and field.
7. `stats brief` without `--cat` prints the categories overview.
8. `map weapons` shows the map's own monsters (things.json) only.
9. Moved-to errors give the full new command form when there is one place, a short list when it splits.
Build mode: no step approvals; before-outputs of the real STRG map saved in output/bl22-baseline/before (run.sh) for AC17.
