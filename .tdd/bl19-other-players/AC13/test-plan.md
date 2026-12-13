# AC13 test plan (rewrite for the owner-split design): the user's aggregates ignore other players' rows, and every owner gets the same aggregates from its own rows

Group G2 (AC13 + AC14 + AC15 are replanned together; one RED/GREEN cycle for the group). Rewritten 2026-12-08 after the
user's design decisions (state.json decisions, 2026-12-08 05:38 and 08:44). No tests or production code written.

## Design this plan tests

- Attempt and run data is split by owner: index `owner` column, run folders `<owner>_<mm>ss.cc_<stem>`, attempts in
  `attempts.csv` (user) and `attempts/<owner>/attempts.csv` (player), view folders `<owner><code>` (`strg04m` user,
  `someplayerm` player), per-owner `analysis/fight-data.json`.
- Aggregates of the user (PB, progress, counts, brief, deaths, attempts) come only from the user's rows. Each owner gets
  the same aggregates from its own rows in its own folder. Nothing mixes owners.
- Routes, sections (fights) and `fights.json` are map-level catalogues. A run (user or player) links to the route(s) it
  followed. Route-level PB and counts for the user stay in the user's view. Per player, stats per route sit in that
  player's own fight-data.json, same shape. Zero-user maps work.
- How an owner's aggregates are asked for (choice 1 below): the plan assumes `--owner <player>` on the aggregate commands
  (`brief`, `runs`, `attempts`, `deaths`, `sections`, `routes`, `bursts`, `weapons`, `herding`, `groups`). Without it the
  command reads the user's rows. `regions` stays map-level (no owner).

## What the code does now (scripts/query.mjs, read 2026-12-08)

- `load(mapPath, code, { owner })` (line ~94) already filters `runs` by owner and reads `attempts()` from
  `attemptsFile(owner)`. `runs`, `attempts`, `all()` and the per-run commands are user-only today. Their output with and
  without the others' rows should not change (GREEN guards).
- `--owner` is accepted only by `fights --build` (line ~401 usage check). The aggregate commands have no owner option yet.
- `main()` fails with `no finished runs for category` when the user has no runs (line ~427), before any command runs.
- `brief()` counts player rows in `finished`, `complevels`, `most()`, `timeOf` (keyed by file stem, so a player's
  `st04m602` overwrites the user's) and `unprocessed` (folders of every row's `source`).
- `sections`, `routes`, `bursts`, `regions` fail with `no PB for this category` when the user has no PB (lines ~491,
  ~529, ~578, ~1002).
- `deaths` fails with `no attempts.csv for this map` when the user has no `attempts.csv` (line ~672).
- Corrections to the old plan: `fights --build` writes `<view>/analysis/fight-data.json` (view = owner + code); the file
  `fights --propose --write` writes is `fights.json`. The player's attempts file is `attempts/<player>/attempts.csv`.

## Shared fixture (`test/helpers/others-fixture.mjs`, extended)

`mapWithOthers(sb, { user = true, others = true })` as it is now, with these changes:
- `someplayerm/analysis/fight-data.json` (when `others`): same shape as the user's, one route `record` with
  `runs: ['st04m602']` (the player's run, units tag3 > tag4 > exit identical to the route, so it links to `record`), and
  `attempts: ['st04m604']`.
- `fights.json` (map-level, unchanged): route `record` with its fights and units `['tag:3', 'tag:4', 'exit+line:12']`.
  The player's `st04m602` follows it, the user's `st04m602` too. The player's `st04m603` (tag3, line12 only) follows no
  route in the catalogue.
- Decision on who names the route reference when both the user and a player ran `record` (user first): tested in AC15.
- Fixture traces have no ammo columns; AC15 needs its own trace variant for `ammo`.
- The user's files stay byte-identical in both fixtures. `withoutSb` = `others: false`.
- Also needed: a zero-user variant (`user: false`) that has the player's rows and `someplayerm/analysis/fight-data.json`.

## Cases

Files: `test/unit/query-cli.test.mjs` (describe `query CLI: other players' runs (BL19 AC13)`, and a describe for the
zero-user and `--owner` cases), `test/unit/query-attempts-as-runs.test.mjs` (A3, B3, D2), `test/unit/query-fights.test.mjs`
(A2).

| # | Test name | Setup | Action | Assertion | Status |
|---|---|---|---|---|---|
| A1 | `the statistics commands print the same with and without another player's runs (--json)` | `mapWithOthers` with and without others | `runs`, `routes --cat m`, `sections --cat m`, `bursts --cat m`, `weapons`, `herding --all`, `groups --cat m` (all `--json`) | identical stdout (paths unrooted), exit 0 | KEEP, GREEN guard (identical now) |
| A2 | `fights --build produces the same files with and without the others' rows` | as A1, in query-fights.test.mjs | `fights --build --cat m` | the user's `strg04m/analysis/fight-data.json` and `fights.json` bytes equal across both | KEEP, GREEN guard. The player's rows must not change the user's fight data or the map catalogue |
| A3 | `attempts --json and deaths --json list the user's attempts only (the player's attempt is not in them)` | as A1 | `attempts --cat m --json`, `deaths --cat m --json` | equal with and without; no `st04m604` in stdout | KEEP, GREEN guard |
| A4 | `routes --json: a route only a player followed adds no count and no PB to the user's routes` | fixture with `st04m603` the player's route-only run (needs a second catalogue route in the fixture, `record2`, which only the player's `st04m603` follows) | `routes --cat m --json` | no `record2` in the user's output (or counts zero, whichever the existing `routes` already does for an unrun route; the test asserts the user's output equals the without-fixture output) | GREEN guard (rewritten from the pooled idea: no pooled fallback) |
| B1 | `brief (text and --json) ignores another player's runs` | as A1 | `brief --json`, `brief --cat m --json`, `brief` text | equal with and without; `complevels` is `['21']`; `m` `finished` is 1 in both | KEEP, RED: `finished` counts 2 and `complevels` is `['9','21']` today |
| B2 | `regression: brief's route best time is the user's run's time when a player's run has the same file name` | fixture (both `st04m602`, player faster) | `brief --cat m --json` | `cat.routes[0].best` is `0:02.86` | KEEP, RED: `timeOf` keyed by stem; the player's row wins (`0:02.00`) |
| B3 | `brief's attempts count reads only attempts.csv (a player's attempts file does not count)` | fixture | `brief --cat m --json` | `m.attempts` is 1 in both | KEEP, GREEN guard |
| B4 | `regression: brief's unprocessed warning ignores a player's demo folder` | fixture with `others/someplayer/st04m605.lmp` unindexed | `brief --json` | `map.unprocessed` null | DROP from AC13. Its assertion (no warning for a player's unprocessed demo) conflicts with AC17 ("brief warns about another player's demos that are not processed"). The AC17 test takes over: the warning names `strg/strg04` and `category.mjs update strg/strg04` |
| C1 | `user-level statistics print with no user runs on the map (zero-user map, no --owner): empty results, exit 0` | `mapWithOthers(sb, { user: false })`; no user index row, trace, `attempts.csv`, `pb.json`; regions and `fights.json` present | `runs`, `deaths --cat m`, `attempts --cat m`, `weapons`, `herding --all`, `groups --cat m`, `fights`, `brief` (all `--json`) | exit 0 each; `runs` prints `[]`; `deaths` and `attempts` print `[]`; `brief` `m.finished` 0 and `m.pb` null | REWRITE of the old C1 (which expected the user's `brief` to see the player's `complevels`). RED: `runs`, `attempts`, `weapons`, `herding`, `groups`, `fights` exit 1 with `no finished runs for category 'm'`; `deaths` exits 1 with `no attempts.csv`; `brief` `complevels` is `['9']` (a player's) |
| C2 | `sections, routes, bursts and regions with no user PB print no player's numbers: exit 0 and a note, no reference` | same fixture as C1 | `sections --cat m --json`, `routes --cat m --json`, `bursts --cat m --json`, `regions --cat m --json` | exit 0 each; JSON parses; stdout does not contain `someplayer`; the note says there is no PB of the user's in the category | REWRITE of the old C2. The old reference rule (fastest finished run of any owner) is withdrawn: "no pooled fallback". RED: exit 1 `no PB for this category` today. Choice 2 decides exit 0 with a note (plan) or exit 1 with a message |
| D1 | `brief --owner someplayer --cat m --json gives that player's own aggregates from their rows only` | fixture (user and others) | `brief --owner someplayer --cat m --json` | `m.finished` 2, `m.attempts` 1 (`st04m604`), `m.pb` is the player's `st04m602` at `0:02.00`, `complevels` `['9']`; the user's `brief --cat m --json` is unchanged (equal to the without-others value) | NEW, RED: `--owner` is refused on `brief` today (usage error) |
| D2 | `attempts --owner someplayer --cat m --json lists that player's attempts only` | fixture | `attempts --owner someplayer --cat m --json` | exactly `st04m604` (the player's attempts file); no user attempt (`st04m601`) | NEW, RED: `--owner` refused on `attempts` today |
| D3 | `runs --owner someplayer --json lists that player's finished runs and attempts, each with owner's own complevel` | fixture | `runs --owner someplayer --json` | the two player finished runs (`st04m602` 0:02.00, `st04m603` 0:02.50), with `st04m604` as an attempt; complevel 9; no user run | NEW, RED: `--owner` refused on `runs` |
| D4 | `brief --owner someplayer works on a map with no user runs` | `mapWithOthers(sb, { user: false })` | `brief --owner someplayer --cat m --json` | exit 0; `m.finished` 2, `m.pb` the player's | NEW, RED: `main()` guard `no finished runs` fires for the user's load before the owner is used, and `--owner` refused |

Notes:
- A1, A2, A3, B3 are GREEN guards by design. If one turns red during GREEN, a player row has leaked into a user number.
- B1 and B2 are the real gaps of the user's side (all in `brief`).
- C1 and C2 are the zero-user rule (no code path may require a user run). C2 no longer uses a pooled reference.
- D1 to D4 are the per-owner aggregates. They show "each owner gets the same aggregates from its own rows in its own folder"
  through the query CLI. Choice 1 decides whether `--owner` is the way to ask.

## Files
- `test/helpers/others-fixture.mjs`: `someplayerm/analysis/fight-data.json`, the `record2` route variant for A4, the zero-user
  variant (the helper already takes `user: false`).
- `test/unit/query-cli.test.mjs`: A1, B1, B2, C1, C2, D1, D3, D4.
- `test/unit/query-attempts-as-runs.test.mjs`: A3, B3, D2.
- `test/unit/query-fights.test.mjs`: A2.
- Dependencies: AC2 and AC8 (done). AC12 (`matchRoutes`, done) is used by AC15, not here.

## Commands
- `node --test test/unit/query-cli.test.mjs`
- `node --test test/unit/query-attempts-as-runs.test.mjs`
- `node --test test/unit/query-fights.test.mjs`
- `npm test` (the whole unit tier, must stay at 1300 existing plus the new ones, all green after GREEN)

Tests use only the sandbox (no real demo folder, no `data/`), as CLAUDE.md requires.

## Expected RED (summary)
- RED now: B1, B2, C1, C2, D1, D2, D3, D4 (8 tests).
- GREEN guards now: A1, A2, A3, A4, B3 (5 tests).
- Dropped: B4 (moves to AC17).

## Interfaces assumed
- CLI only: `node scripts/query.mjs <map> <command> [args] [--cat c] [--json] [--owner <player>]`.
  `--owner` accepted by `brief`, `runs`, `attempts`, `deaths`, `sections`, `routes`, `bursts`, `weapons`, `herding`,
  `groups`, `fights` (choice 1). Without it: the user's rows.
- `brief` text and JSON keep their shape. With `--owner`, `map.complevels`, `categories`, `pb` are that owner's.
- `brief`'s `m.pb` for a player is `{ file, time }` of that player's fastest finished run (same shape as the user's).
- The no-user-PB note on `sections`, `routes`, `bursts`, `regions`: text first line, JSON `note` key (exact text in code).
- Player layout (AC8): `attempts/<player>/attempts.csv`, `attempts/<player>/<stem>.csv.gz`, run folder
  `<player>_<mm>ss.cc_<stem>`, view folder `<player><code>`.

## Choices for the user
1. How an owner's aggregates are asked for: `--owner <player>` on the aggregate commands (plan), or only through the
   written views (`fights --build --owner` and a new per-owner brief file)? The plan assumes `--owner`.
2. Zero-user PB commands (C2): exit 0 with a note and no numbers (plan), or exit 1 with a message such as
   `no PB of yours in this category: use --owner <player>`?
3. B4 is dropped from AC13: it asserted no warning for a player's unprocessed demo, which AC17 says must warn. OK?
4. A4 needs a second catalogue route (`record2`) only a player followed. Keep it as a guard, or drop it?
