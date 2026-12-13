# AC16 test plan: `routes --match <player>/<run>` (and `<run>`) marks the user's route the run matches

Group G2 (planned 2026-12-08, with AC13 to AC15). No tests or production code written. Feature plan: AC16 and the
`matchRoutes` contract of AC12 (`scripts/lib/routetree.mjs`, tested in `test/unit/routetree.test.mjs`, "matchRoutes (BL19 AC12)").

## Design this plan tests

- `routes --match <name>` takes one run (`<player>/<run>` through `pickAny`, or a bare user run or attempt) and asks
  `matchRoutes(routes, unitsOf(run))` which of the user's routes it follows.
- Each route row gets a match answer: `yes` for the route the run's units equal, `-` otherwise. For a non-matching
  route, the first differing position (`at`, the route's unit, the run's unit) is shown.
- When no route matches, the run is on none of the user's routes (`none` in the spec's wording; see Choices 1).
- `routes` without `--match` prints exactly as before (GREEN guard).
- `--match` with `--by regions` is a usage error (open question 7 of the feature plan).

## What the code does now (scripts/query.mjs)

- `routes` (the `case 'routes'` branch, ~line 613) has no `--match` option. `parseArgs` is strict (default), so
  `--match` throws, the `catch` calls `usage(e.message)` and the exit is 1 (`fail`/`usage` both exit 1).
- `routes` JSON already has a key `none`: the list of early-reset attempts (`tree.none`). The text row
  "early resets" uses `tree.none.length`. A boolean `none` for "no route matches" would collide with it (Choices 1).
- The `!pbRun` guard at the top of `routes` prints the PB note and exits 0 when the user has no PB (Choices 2).
- `matchRoutes` is exported from `scripts/lib/routetree.mjs` (line 116) and tested; it returns
  `{ routes: [{ route, match, at, routeUnit, runUnit }], none }` where `none` is a boolean here.
- `tree.routes[i]` carries `units` (lbl-formatted in text) and `finished`, `attempts`; the match result is per route
  in the same order.

## Fixture facts used below (test/helpers/others-fixture.mjs, mapWithOthers)

- The user's `st04m602` (finished, trace `t3=20, t4=95, end=100`) and the player's `someplayer/st04m602` (same units,
  `end=160`): both give the route `record`. So `--match someplayer/st04m602` matches it: `yes`.
- The player's `someplayer/st04m603` (`tag:3` at 40, exit at 88, no tag 4) follows no user route: `none`. Its units are
  `['tag:3', 'exit+line:12']`, so against every user route the first difference is at position 1 (`runUnit`
  `exit+line:12`). Route unit at 1: the record route's second key (`tag:4`, or the merged key if routeTree merges it
  with the exit; read the route's units from `routeTree` before writing the assertion) and `null` for the attempts-only route.
- The user's attempt `st04m601` (`t3=25`, dies at 45) gives an attempts-only route with units `['tag:3']`.

## Cases

Files: `test/unit/query-cli.test.mjs`, new describe `query CLI: routes --match <run> (BL19 AC16)`.

| # | Test name | Setup | Action | Assertion | Status |
|---|---|---|---|---|---|
| M1 | `routes --match someplayer/st04m602 marks the route the player's run follows as yes, the others as -` | mapWithOthers | `routes --match someplayer/st04m602 --cat m` (text) | exit 0; the `match` column is `yes` on the `record` row and `-` on the attempts-only row | RED: `--match` is an unknown option, exit 1 |
| M2 | `routes --match someplayer/st04m602 --json: the matched route's match is true and the others carry the first differing unit` | mapWithOthers | the same with `--json` | exit 0; `record` has `match: true`; the attempts-only route has `match: false` and `differs` `{ at: 1, routeUnit: null, runUnit: <the run's unit 1> }` | RED |
| M3 | `routes --match someplayer/st04m603 (a run on no user route) marks every route - and says it matches none` | mapWithOthers | `routes --match someplayer/st04m603 --cat m --json` | exit 0; every route `match: false`; the top-level match answer says none (`matchNone: true` in the plan's interface); each route's `differs.at` is 1 | RED |
| M4 | `routes --match st04m602 (a bare name) matches the user's own run against the same routes` | mapWithOthers | `routes --match st04m602 --cat m --json` | exit 0; `record` has `match: true` (the bare name is the user's run, `pickAny`) | RED |
| M5 | `routes --match st04m601 (the user's attempt) matches its own attempts-only route` | mapWithOthers | `routes --match st04m601 --cat m --json` | exit 0; the attempts-only route has `match: true`; `record` has `match: false` | RED |
| M6 | `routes --match nobody/st04m602 is the player error: no player nobody on this map` | mapWithOthers | `routes --match nobody/st04m602 --cat m` | exit 1; stderr matches `/no player nobody on this map/` (from `pickAny`) | RED |
| M7 | `routes --match with --by regions is a usage error` | mapWithOthers with regions | `routes --match someplayer/st04m602 --by regions --cat m` | exit 1; stderr matches `/--match/` and the usage text | RED |
| M8 | `routes --match with no user PB prints the PB note and exits 0, with no match column` | mapWithOthers with `strg04m/analysis/pb.json` removed | `routes --match someplayer/st04m602 --cat m` | exit 0; stdout matches `/no PB of yours in this category/`; no `match` column (Choices 2) | RED |
| M9 | `routes without --match prints the same columns as before: no match column, no differs, early resets as a list` | mapWithOthers | `routes --cat m --json` | exit 0; no route has a `match` or `differs` key; `none` is an array (the early-reset list) | GREEN guard: pins the existing shape so the new key cannot change it |

Notes:
- M1 to M5 are the match rule. M2 and M3 check `at`, `routeUnit` and `runUnit`, the `matchRoutes` fields, through the CLI.
- The `matchRoutes` unit rules (prefix, extra units, case, merged keys, order) stay in `test/unit/routetree.test.mjs`
  (AC12). They are not repeated here.
- M9 is the guard for "routes without --match prints exactly as before": it fails if the JSON gains a key on every
  route or if `none` changes type.

## Files
- `test/unit/query-cli.test.mjs`: M1 to M9 (new describe block). Shared fixture: `mapWithOthers` from
  `test/helpers/others-fixture.mjs`. No helper change.
- `test/unit/routetree.test.mjs`: none (AC12 covers `matchRoutes`).

## Commands
- `node --test test/unit/query-cli.test.mjs`
- `npm test`

## Expected RED (summary)
- RED now: M1 to M8 (all fail on the unknown `--match` option, exit 1, before any other check).
- GREEN guard now: M9.

## Interfaces assumed (the contract for the code planner; keep minimal)
- Flag: `--match <run>` on `routes` (string). `<run>` is `<player>/<run>` or a bare user run or attempt (`pickAny`).
- Text: a `match` column with `yes` or `-` on each route row; for a non-matching row, a `differs` text
  `at <n>: <route unit or -> vs <run unit>`; a line that says the run matches no route when none does.
- JSON, with `--match` only: each entry of `routes` gets `match: true|false` and `differs: { at, routeUnit, runUnit } | null`;
  the top level gets `matchNone: true|false`. Without `--match` the JSON is unchanged (M9).
- Errors: exit 1 with the usage (`--match` with `--by regions`), the `pickAny` messages (`no player ...`, `no run matching ...`).
- No new exports from `scripts/query.mjs` (it runs `main()` on import).

## Choices for the user
1. Key names. The spec says `none` when no route matches, but `routes --json` already has `none` (the early-reset list).
   The plan uses `matchNone` (JSON) and a note line (text), and leaves `none` unchanged. Alternative: rename the early
   resets key (a shape change to existing JSON). Confirm.
2. No user PB with `--match`: the PB note wins (exit 0, no match column), as `routes` does today, because the routes come
   from the user's runs. Alternative: match against the map's catalogue with no PB. Confirm.
3. Bare `<run>` (M4, M5): a bare name is the user's run or attempt, as everywhere else. A player's run needs `<player>/`.
4. The `match` value per row is `yes` or `-`, as the feature plan says; the "matches none" answer is the note line, not a
   value in every row. Confirm.
5. M3 expects `at` 1 for every route, which holds if the record route's second unit differs from `exit+line:12`. If
   `routeTree` merges the player's units differently, the plan's expected `at` changes; the code planner reads `routeTree`
   before the test is written.
