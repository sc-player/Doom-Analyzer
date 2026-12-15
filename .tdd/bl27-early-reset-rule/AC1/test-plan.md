# BL27 AC1-AC3: test plan (one plan for the three ACs)

Method: the planner copied scripts, sim, test, data/game, docs and data/runs/strg to the scratchpad, deleted the
`else if (!keys.length)` branch there, and ran the unit suite and the slow cross check against it. Every number below was
read from that run, not only calculated. The repo itself is untouched.

## Interfaces assumed (no new ones)
- `fightData({ doc, runs })` as today; only its output changes for an attempt with `units: []`.
- CLI `stats attempts --cat m --json` -> `{ rows, routes, attempts, summary, noTrace }` and `routes list --cat m --json` ->
  `{ rows, branches, none, noUnits }` (rows[].attempts = names), as today. `stats attempts` computes from the traces
  (query.mjs l.1582-1613: `fightData` on `all()`), it never reads the stored `fight-data.json`, so AC3 needs no regeneration.
  Only `stats brief` reads the stored file.

## AC1: unit, `test/unit/fightdata.test.mjs` (CRLF file: keep line endings)
Fixture `runs()`: d0 = attempt, death at 60, `ms []`, `units []`.

| test | setup | assertion | expected RED now |
|------|-------|-----------|------------------|
| catalogue (existing, edit) | `runs()` | f0 `[entered, through, died, reset]` = `[5, 5, 0, 0]` (was 6,5,1,0); comment: d0 completed no unit | got `[6,5,1,0]` |
| routes (existing, edit) | `runs()` | `rb.attempts` = `['d1','d2']`; f0 item `[entered, through, died]` = `[3,3,0]` (was 4,3,1); new line: `rb` `start` milestone item `reached` = 3 (run1, d1, d2; was 4) | `['d0','d1','d2']`, `[4,3,1]`, 4 |
| attempts (existing, edit) | `runs()` | `[d0.routes, d0.through, d0.endedIn]` = `[[], [], null]` (replaces the `['rb','rc']` and `endedIn f0` lines); summary `{runs 2, attempts 5, onRoutes 3, noRoute 2, undecided 1, pastRoute 0}` (was 4 / 1) | `['rb','rc']`, endedIn f0, onRoutes 4 |
| milestones (existing) | | no change: `a.reached` 5 (milestones count over `ms`, not `on`) | passes before and after |
| NEW an attempt with milestones reached but no completed unit is on no route and credited with no fight | `doc`; run1, run2 and `m1` = `run('m1','attempt','death',150,[['a',100]])` with `m1.units = []` | `[routes, through, endedIn]` = `[[], [], null]`; `d.routes.map(r => r.attempts)` = `[[], []]`; f0 `[entered, through, died, reset, undecided]` = `[2,2,0,0,0]`; summary `{runs 2, attempts 1, onRoutes 0, noRoute 1, undecided 0, pastRoute 0}` | routes `['rb','rc']`, through `['f0']` (attemptProgress over `ms`), f0 `[3,3,0,0,0]`, onRoutes 1 |
| NEW with no finished route an attempt with no completed unit is on no route either | doc `{fights g0 start->a, g1 a->z; routes [rz units a,z]}`; `run('e','attempt','reset',30,[])` | `[routes, endedIn]` = `[[], null]`; `routes[0].attempts` = `[]`; g0 `[entered, died, reset]` = `[0,0,0]`; summary `{runs 0, attempts 1, onRoutes 0, noRoute 1, undecided 0, pastRoute 0}` | routes `['rz']` (the `fin.length ? fin : routes` fallback), endedIn set, g0 entered 1 |
| unchanged, run to confirm | BL24 AC4 test (`p` on `rf`/`ru`), x (units `q`), undecided-by-regions, pastRoute, merged-unit tests | no edit | pass before and after |

## AC2: CLI, existing test files edited (all pass after the code change; each fails now only where listed)
Found by running the suite on the changed code: 14 existing tests pin the old rule. The feature plan expected fewer (it said
`query-attempts-as-runs` l.308 and `query-route-select` need no change: both do).

1. `test/unit/query-routes-deaths.test.mjs` l.199-213 (CRLF file). Rename to `routes list, routes deaths and stats attempts give the same attempts per route; an attempt with no completed unit is on no route in all three (BL27)`.
   Delete the 2-line comment; `record` attempts `2 + 1` -> `2`. Add (st04m601 = tag 3 at 25, dies at 45: no completed unit):
   `early = a.attempts.find(x => x.name === 'st04m601')`; `[early.routes, early.through, early.endedIn]` = `[[], [], null]`;
   names of `a.attempts` with empty `routes` (sorted) equal `l.none` (sorted); `a.summary.noRoute === l.none.length`;
   text `stats attempts --cat m` matches `/1 fit no route/`. This is the CLI-level "unit-less attempt is on no route" test. RED now: `record` is 3, early.routes `['record']`.
2. `test/unit/query-fights.test.mjs` (`t01m` fixture: 00002 dies in fight-2 with a unit, 00003 resets at tic 50 with no unit)
   l.304-318: `d.routes` `[['route', 1, 1]]` (was 2); route fights `[['fight-1', 2, 2, 0, 0, 800], ['fight-2', 2, 1, 1, 0, 600]]` (was fight-1 `3,2,0,1`); catalogue `rows` `[['fight-1', 2, 2, 0, 0], ['fight-2', 2, 1, 1, 0]]`; text `route route \(t01m-00001\): 1 attempts, 1 finished runs` (was 2); `/2 attempts and 1 finished runs; 1 on a route, 1 fit no route/` (was `2 on a route, 0 fit no route`). Same file l.445: `[rec2.runs, rec2.attempts]` = `[[], []]` (was `['st04m601']`; fix the comment).
3. `test/unit/query-route-select.test.mjs`: l.46 replace the loop with `d.attempts.map(a => [a.name, a.routes]).sort()` = `[['st04m601', []], ['st04m607', ['attempts-only']]]` (names list on l.45 stays: the attempts list is not route-scoped); l.116 `d.routes[0].attempts` = `[]`; l.137 `fight.through` = 1 (was 2: st04m601 reached tag 3 but its unit is incomplete).
4. `test/unit/query-fights-intersection.test.mjs` l.75: `f.through` = 1; comment "the run alone; st04m601 completed no unit".
5. `test/unit/query-attempts-as-runs.test.mjs`:
   - l.308 summary `{ runs: 2, attempts: 3, onRoutes: 1, noRoute: 2, undecided: 0, pastRoute: 0 }` (00002 reset at 15, 00005 died 30 tics after tag 3: both no unit); the `--build` line `(1 on a route, 2 on none, 0 undecided, 0 past their route)`; `--describe` `[first.runs, first.tics]` = `[3, 110]` (00005 no longer credited with the start fight; fix the comment: 00001 only).
   - outline test (l.~145-175, BL24 AC18 `endedIn.startTic` check): 00001 dies 20 tics after tag 3, so it now has no `endedIn`. Add `units: ['tag:3','tag:4','exit+line:12']` to the fixture route, append attempt `strg04m-00006` (row in attempts.csv `strg04m-00006.lmp,m,200,0:05.71,death` and `trace({ t3: 25, t4: 999, end: 200, finished: false })`) before the `stats attempts` call; assert `ended.name === 'strg04m-00006'`, `ended.endedIn.startTic === 25`, and 00001 has `routes []`, `endedIn null`. Verified green (adding units did not change the outline assertions). Use `String.fromCharCode(10)` for the csv newline in a heredoc-written edit, or write it normally in the file.
6. `test/unit/query-field-names.test.mjs` `fixture()`: add `addAttempt(s.sb, 'st04m608', { t3: 20, end: 120 });` after the st04m607 line. Reason: `stats attempts attempts[].through[]` needs one attempt through a fight to check the `startTic`/`endTic` renames, and the only one was st04m601 (the "through without a unit" case). Verified: the file passes (46) with it.
7. Run to confirm no change needed: `query-routes-regression`, `query-cli`, `query-docs`, `query-routes-list`, `query-routes-build`, `routecatalogue`, `routedeaths`, `routetree`, `brief`, `category-cli`, `attempts`: all pass on the changed code.

## AC3: slow, `test/slow/query-cross.test.mjs` (new describe at the end; read only; reuses `q`, `ready`, `MAP`)
Test `stats attempts and routes list agree per route and on the attempts on no route, for every category and owner`.
Skip unless `map/region-map.json` and `fights.json` exist. For `cat` in `m, o, os`: `list = q(routes list --cat)`,
`sa = q(stats attempts --cat)`; assert: same route ids (sorted); per `list.rows` route, names in `sa.attempts` whose `routes` include the id (sorted) deep-equal `r.attempts` (sorted), and `sa.routes[id].attempts === r.attempts.length`; names in `sa.attempts` with empty `routes` (sorted) deep-equal `list.none` (sorted) and `sa.summary.noRoute === list.none.length`. Then repeat with `--owner <p>` for each non-empty `owners` entry of `list.rows` (none on the current data: all `['']`). The routes appear in different orders in the two commands, so match by id.
Measured: green on the changed code (m: 11 routes, 6 none; o: 5 routes, 4 none; os: 8 routes, 0 none), RED on the old rule (`o`: stats noRoute 0 vs none 4). Runtime about 15 s; the whole slow file about 2 min.

## Files
Edit: `test/unit/fightdata.test.mjs`, `query-routes-deaths`, `query-fights`, `query-route-select`, `query-fights-intersection`, `query-attempts-as-runs`, `query-field-names` (all `.test.mjs` in `test/unit/`), `test/slow/query-cross.test.mjs`. No new files or helpers. Note most edited files use CRLF.

## Order for RED
Write all test edits first; with the old code the tests above fail as listed (the 14 existing plus 2 new fightdata plus the slow one); then AC1's code change turns them green. AC2 and AC3 add no code, so their RED is shared with AC1's.
