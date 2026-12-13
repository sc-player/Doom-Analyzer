# AC15 test plan (new for the owner-split design): every per-run analysis accepts `<player>/<run>`, and routes keep a reference run and each player's own route stats

Group G2 (AC13, AC14, AC15, replanned 2026-12-08 after the owner-split design decisions). No tests or production code
written. Written here because the feature plan's AC15 (every per-run command takes `<player>/<run>`) now also carries the
route rules of the 2026-12-08 decisions (state.json, 05:38 and 08:44).

## Design this plan tests

- Every per-run command (`compare`, `milestones`, `route`, `sectors`, `pickups`, `groups <run>`, `ammo <run>`,
  `herding <run>`, `weapons <run>`, `fights --propose <run>`, `fights <run>`, `outline <run>`) takes `<player>/<run>`,
  prints it under its qualified name, and reads that player's trace.
- Routes, sections and `fights.json` are map-level catalogues. Each run links to the route(s) it followed (AC12
  `matchRoutes`). A route keeps a reference run: the user's run first, else a player's run when only players used it.
  `fights --propose <player>/<run>` may use a player's run as the reference (reference-only use).
- Route-level PB and counts for the user stay in the user's view. For each player who used a route, that player's stats
  for it sit in their own `<player><code>/analysis/fight-data.json`, same shape as the user's.
- Zero-user rule: a map with no user runs works from the player's fight-data.json alone.

## What the code does now (scripts/query.mjs)

- Per-run commands call `pickAny(args[0])`, which is `pick(runs, pbRun, name, attempts)` over the user's list only.
  `<player>/<run>` fails with `no run matching`. Commands that read the user's PB (`compare`, `fights --propose`) fail
  the same way for a player's run.
- `fights --propose <run>` writes `{ reference: r.name, ... }` (line ~825) and `addRoute(..., { reference: r.name })`
  (line ~830). `r.name` is the bare stem today, so a player's reference would not be qualified.
- `fights --build --owner <player>` writes `<player><code>/analysis/fight-data.json` (line ~897, AC10, done). The test
  for the user's file being untouched exists (query-fights.test.mjs, "fights --build --owner player4 reads that player's
  runs only", GREEN guard).
- The fixture's traces carry no ammo columns, so `ammo <run>` exits with its "needs a trace with ammo columns" error. The
  `ammo` case needs an ammo-column trace (see Files).
- The user's `fight-data.json` route reference is set at propose time; the player's own view has no reference of its own
  (it reads the map's catalogue and the reference it was given).

## Cases

Files: `test/unit/query-cli.test.mjs` (T-cases and the route cases that need only the CLI), `test/unit/query-fights.test.mjs`
(the outline complevel, the fight-data shape and the route reference cases, which use the Doom II game data set-up).

| # | Test name | Setup | Action | Assertion | Status |
|---|---|---|---|---|---|
| P1 | `compare takes the user's run and a player's run side by side, the player's named someplayer/...` | shared fixture (AC14) | `compare st04m602 someplayer/st04m603 --cat m --json` | exit 0; `a.name` `st04m602`, `b.name` `someplayer/st04m603` | NEW, RED: `no run matching someplayer/st04m603` |
| P2 | `every per-run command takes <player>/<run> and names it in its output` | shared fixture; the ammo case uses the ammo-column trace (see Files) | for each of `milestones`, `route`, `sectors`, `pickups`, `groups`, `ammo`, `herding`, `weapons`, `outline`, `fights` (with `--cat m`, `--json`), run with `someplayer/st04m603` | exit 0 each; stdout contains `someplayer/st04m603` (the name in output) | NEW, RED: `no run matching` for each. `groups` and `herding` need the regions in the fixture (already there) |
| P3 | `regions (no run argument) is unchanged by the player's runs` | shared fixture | `regions --cat m --json` with and without others | equal stdout | GREEN guard (already in AC14 T9 as a `someplayer` absence check; this makes it an identity check) |
| P4 | `outline someplayer/st04m603 --weapons --json: the complevel is the player's own row (9), not the user's (21)` | query-fights.test.mjs: Doom II game data copied in (as the existing complevel test does), shared fixture | `outline someplayer/st04m603 --weapons --json --cat m` | exit 0; `complevel` 9 and `model` `boom` | MOVED from AC14 T8, RED: `no run matching someplayer/st04m603`. Text unchanged from the feature plan |
| P5 | `fights --propose someplayer/st04m603 names the player's run as the reference when the user never followed that route` | shared fixture (the player's `st04m603` units `tag:3 > line:12` match no route in the catalogue) | `fights --propose someplayer/st04m603 --cat m --json` | exit 0; `reference` is `someplayer/st04m603` | MOVED from AC14 T10, RED: `no run matching`. Reference-only use (decision 2, 2026-12-08 05:38): the refusal must go |
| P6 | `fights --propose keeps the user's run as the reference of a route the user ran, even when a player's run follows the same route` | shared fixture (the player's `st04m602` units equal route `record`, the user's `st04m602` too) | `fights --propose someplayer/st04m602 --cat m --json` | the route `record` reference is `st04m602` (the user's), not `someplayer/st04m602`; the player's run is listed as a run of the route (in its own view, not in the reference) | NEW, RED: `no run matching someplayer/st04m602` today |
| P7 | `a route only a player followed takes that player's run as its reference (zero-user map)` | `mapWithOthers(sb, { user: false })` | `fights --propose --write --cat m --json` (writes `fights.json`), then `fights --build --owner someplayer --cat m` | `fights.json` route `reference` is `someplayer/st04m602`; `someplayerm/analysis/fight-data.json` exists, exit 0; `strg04m/analysis/fight-data.json` is not written | NEW, RED: `fights --propose --write` with no user run: `no finished runs for category` (the guard in `main()`), before the owner rule applies |
| P8 | `fights --build --owner someplayer writes that player's fight-data with the same keys as the user's, and the player's stats for each route they used` | shared fixture | `fights --build --owner someplayer --cat m` then `fights --build --cat m` | `someplayerm/analysis/fight-data.json` has the same top-level and route keys as `strg04m/analysis/fight-data.json`; its route `record` lists `st04m602` (the player's) in `runs` and `st04m604` in `attempts`; the user's file has `st04m602` (the user's) and no `someplayer` string | NEW, GREEN or RED: the AC10 test covers the owner's folder; this adds the route section and the no-player-in-user-file check. Planned RED only if the route section is missing; run it on the current code to confirm before the code plan (a passing test here is a planning error and then becomes a guard) |
| P9 | `a route the user never followed has no user counts: the user's fight-data lists its route with zero runs and no reference from a player` | shared fixture plus `record2` (followed only by the player's `st04m603`) | `fights --build --cat m --json` (the user's view) | the user's file route `record2` has `runs: []` and `attempts: []`; no `someplayer` in the user's file | NEW, GREEN guard (the user's view is built from user rows; the map's routes are listed) |
| P10 | `the reference of a route is named the same way in fights.json and in every fight-data.json that uses it` | shared fixture | `fights --propose --write --cat m` then `fights --build` and `fights --build --owner someplayer` | the same `reference` string in `fights.json` and in both view files for route `record` | NEW, GREEN guard, or RED if the owner's file rewrites the reference. Run on the current code before the code plan to confirm |

Notes:
- P1, P2, P4, P5, P6 are the per-run and reference rules; their RED reason is `no run matching <player>/<run>` (the pool
  does not exist yet, see AC14). P7 needs the zero-user guard change from AC13 (C1).
- P3, P9, P10 are guards: they must stay green through GREEN.
- Route and reference rules (P5 to P7, P10) are the new design. The old feature-plan wording did not cover them.
  Their reference naming is choice 3.

## Files
- `test/helpers/others-fixture.mjs`: an ammo-column trace variant for `ammo` (P2), and the `record2` route (P9) if AC13 does
  not add it already.
- `test/unit/query-cli.test.mjs`: P1, P2, P3, P6, P7, P8 (route cases use the CLI only).
- `test/unit/query-fights.test.mjs`: P4 (Doom II game data set-up lives here), P5, P8, P9, P10 (the fight-data cases; the
  file already has `fights --build --owner` setup from AC10).
- `test/unit/query-attempts-as-runs.test.mjs`: none.

## Commands
- `node --test test/unit/query-cli.test.mjs`
- `node --test test/unit/query-fights.test.mjs`
- `npm test`

## Expected RED (summary)
- RED now: P1, P2, P4, P5, P6, P7; P8 if the route section is missing (confirm on the current code).
- GREEN guards now: P3, P9, P10 (confirm P10 and P8 on the current code before the code plan).

## Interfaces assumed
- CLI only. `<player>/<run>` for every per-run command. `compare A B` takes two names of any owner.
- A player's run in output is `someplayer/<stem>` (`compare`, `milestones`, `fights --propose --json` `reference`,
  `fights.json` route `reference` when a player's run is the reference).
- `fights.json` route: `{ id, cat, reference, units, fights }` (same as today, `reference` qualified when it is a player's).
- `<player><code>/analysis/fight-data.json`: same shape as `<code>/analysis/fight-data.json`. Its routes list that player's
  `runs` and `attempts` for each route; `reference` is copied from the map's catalogue.
- Output of `fights --propose --write` and `fights --build` unchanged in shape.

## Choices for the user
1. Reference-only use (P5): `fights --propose <player>/<run>` is allowed as a reference when no user run follows the route
   (plan, decision 2). It is not allowed to write the user's view with a player's stats.
2. Route section (P8): a player's stats for a route sit in their own fight-data.json (plan), not in the user's file.
   Confirm: no route section in the user's file for a player's runs.
3. Qualified reference (P6, P7, P10): a player's reference is named `someplayer/<stem>` everywhere (plan). A bare stem
   would be ambiguous once two players share a file name.
4. P4 (outline complevel) and P5 (fights --propose) moved here from AC14. The AC wording for AC14 no longer lists them.
5. Ammo (P2): the fixture needs an ammo-column trace. Without it, `ammo <player>/<run>` is tested by its error text
   instead. The plan chooses the ammo-column trace.

## Gap tests (2026-12-08 audit: per-run commands the `<player>/<run>` tests do not reach yet)

The test `every per-run command takes <player>/<run>` (query-cli.test.mjs, `ANY_RUN`) covers only `ammo`, `herding`,
`weapons` and `fights --propose`. `milestones`, `route`, `sectors`, `pickups`, `groups` and `fights <run>` (no `--propose`)
take `pickAny`, so `<player>/<run>` reaches them today. These cases pin that and check the player's own numbers. They are
GREEN guards on the current code: a value that only the player's run has (the player's tics differ from the user's).

| # | Test name | Setup | Action | Assertion | Status |
|---|---|---|---|---|---|
| G1 | `route someplayer/st04m603 gives the player's region visits, not the user's` | mapWithOthers (regions in the fixture) | `route someplayer/st04m603 --cat m --json` | the visits in order `[['yard',0],['hall',40],['exit',88]]` (the user's st04m602 has hall at 20) | GREEN guard (`pickAny`, query.mjs `route` case) |
| G2 | `sectors someplayer/st04m603 st04m602 takes the player's run as side a and uses its entries` | mapWithOthers | `sectors someplayer/st04m603 st04m602 --cat m --json` | exit 0; the sector 2 row's a-side entry is tic 40 (the user's st04m602 enters sector 2 at 20). Field names: read `sectorDeltas` (scripts/lib) before writing the assertion | GREEN guard (`pickAny` on both args) |
| G3 | `pickups someplayer/st04m603 st04m602 lists the medikit the player picked up` | mapWithOthers with a new `medi` option on the player's `simpleTrace` (MEDI at tic 5, default off, so no other output changes) | `pickups someplayer/st04m603 st04m602 --cat m --all --json` | exit 0; the medikit at tic 5 is on side a. Without the option the check is vacuous (both sides empty), so the option is part of this case | GREEN guard once the helper option exists |
| G4 | `groups someplayer/st04m603 gives the player's front span: entered at 0, left at the exit room` | mapWithOthers (region-map.json has group `front` = yard, hall) | `groups someplayer/st04m603 --cat m --json` | `[{group:'front', enter:0, leave:88, tics:88}]` (the user's st04m602 leaves at 95) | GREEN guard (`pickAny` in the `groups` case) |
| G5 | `fights someplayer/st04m603 (no --propose) gives the player's span of fight-1 on route record` | mapWithOthers (fights.json has `fight-1` from start to tag:3) | `fights someplayer/st04m603 --cat m --json` | `[{route:'record', id:'fight-1', from:'start', to:'tag:3', start:0, end:40}]` (the user's st04m602 ends it at 20) | GREEN guard (`pickAny` in the `fights` case, args[0] set) |

Notes:
- The name-in-output check (`ANY_RUN`) does not apply to G1 to G5, and not to `milestones` or `outline`: those commands
  print no run name today (see Choices 6). G1 to G5 assert the player's values instead.
- Suggested edit: move `milestones`, `route`, `sectors`, `pickups`, `groups` and `fights <run>` into the test list with a
  name check only where the command prints the name (a choice, not required for G1 to G5).

## Pinning tests (changed behaviour from the AC13 to AC15 work with no test yet)

Each reads the current code path and is GREEN (the behaviour exists; the test pins it). None is written yet.

| # | Test name | Setup | Action | Assertion | Status |
|---|---|---|---|---|---|
| PIN1 | `brief --cat m --json gives the user's PB as { file } and pbRun, and null with no pb.json` | mapWithOthers; a second case with `strg04m/analysis/pb.json` removed | `brief --cat m --json` | `cat.pb.file` is `st04m602.lmp` and `cat.pbRun` is `st04m602`; without pb.json, `cat.pb` and `cat.pbRun` are null. The fixture's pb.json has no `time`, so do not assert `time` (query.mjs ~389 to 395) | GREEN (pins query.mjs `categories` pb shape) |
| PIN2 | `compare st04m602 --cat m --json: with one run, b is the PB and both names are given` | mapWithOthers | `compare st04m602 --cat m --json` | `[c.a.name, c.b.name]` deep-equals `['st04m602', 'st04m602']` (b defaults to the PB, `pickAny(undefined)`). The two-argument case is already in the AC15 `compare` test (query-cli.test.mjs ~824) | GREEN (query.mjs `compare` case) |
| PIN3 | `outline st04m602 --cat m --json works on a trace without ammo columns` | mapWithOthers (no `ammo` option, so the user's trace has none) | `outline st04m602 --cat m --json` | exit 0; a non-empty array. `ammoRows` is null and the trace rows come from `parseTrace` (query.mjs ~1038) | GREEN |
| PIN4 | `deaths with no user attempts.csv still answers when a player has demos here` | mapWithOthers; then `attempts.csv` removed from the map folder | `deaths --cat m --json` | exit 0; `[]`. The "no attempts.csv" error stays for a map with no owners (query-cli.test.mjs ~321 covers that case) (query.mjs `deaths` case, `L.owners()`) | GREEN |
| PIN5 | `sections with a user who has runs but no PB prints the PB note and exits 0` | mapWithOthers; `strg04m/analysis/pb.json` removed (user rows kept) | `sections --cat m --json` | exit 0; `note` matches `/no PB of yours in this category/`; `sections` is `[]`. Differs from the AC13 test (no user rows at all, query-cli.test.mjs ~719) (`noPb`, query.mjs ~488) | GREEN |
| PIN6 | `--owner on a command that is not a statistics command is a usage error naming the allowed commands` | mapWithOthers | `milestones st04m602 --owner someplayer --cat m`; and `runs --owner Bad_Name --cat m` | both exit 1; stderr matches `/--owner: only the statistics commands and fights --build/` (the second with the name rule; query.mjs ~460) | GREEN |

## Pinning Files
- `test/unit/query-cli.test.mjs`: G1 to G5 and PIN1 to PIN6 (the AC15 describe block). G3 adds the `medi` option to the
  helper `simpleTrace` in `test/helpers/others-fixture.mjs` (default off).

## Pinning and gap expected RED
- RED: none. All G and PIN cases are GREEN on the current code by reading (not run). They are regression guards and
  must stay GREEN through the AC15 code change.

## Choices for the user (AC15 gap and pinning)
6. Name in output: `milestones`, `route`, `sectors`, `pickups`, `groups` and `outline` print no run name today (the
   `ANY_RUN` comment says so). The plan asserts the player's values, not the name. Confirm, or add a name field to these
   outputs (a change to the existing output shape).
7. G3 adds a `medi` option to the shared helper. It is default-off, so the other fixtures are unchanged. Confirm, or keep
   G3 out (pickups then only gets an exit-0 check, which is weak).
