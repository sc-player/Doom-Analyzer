# AC4 test plan: one attempt-counting function

## Decisions
- Shared function lives in `scripts/lib/routetree.mjs` next to `followsRoute` (routecatalogue.mjs and routedeaths.mjs already import
  from it; fightdata.mjs too): `attemptsByRoute(routes, attempts)`.
- FINDING: `stats attempts` does NOT use the prefix rule today. Its per-route attempts come from `fightData` (`scripts/lib/fightdata.mjs`
  lines 49-54: `on = finished matches, else unfinished matches`, global `mergeUnits`). So AC4 also changes `fightData` (attempt branch of
  `matched`; the run branch stays exact-length). This moves `fight-data.json` `routes[].attempts`, per-route fight instances, and
  `summary.onRoutes/undecided/pastRoute` for attempts that match a finished AND an unfinished route (an unfinished route's progress now
  also counts). Fixtures with only finished routes are unaffected. Flagged for the user; implementer must review every failing
  query-fights*/fightdata test, not blindly update.
- `none` in `routes list` = attempts matching no route (no units, or no prefix match). Same definition as before (an old attempt was in
  none exactly when no finished and no unfinished route started with its units), so `none` and `branches` (routeTree over the rows) do not
  change. Only the per-route `attempts` lists and the header line change.
- Header line (text, `routes list`) changes because "N on a finished route, M on attempts-only routes" now overlaps (an attempt can be in both):
  new wording `<n> attempt(s): <k> on a route, <m> early resets` (k = distinct attempts on any route, m = none). The second header line
  `(an attempt counts on every route its milestones so far match)` stays. JSON shape unchanged (AC12 reshapes later).
- Known difference: listRoutes/fightData merge units with a global known-set; `followsRoute` merges per route. The shared function uses
  `followsRoute` (per route). Test case "merged where the route joins" covers it.

## Interface (new)
`attemptsByRoute(routes, attempts)` -> `{ byRoute: Map<routeId, attemptName[]>, none: attemptName[] }`
- routes: `[{ id, units: [key], noUnits? }]`; routes with `noUnits` get no entry. Every other route has an entry (empty array when nobody).
- attempts: `[{ name, units: [{ key, ... }] }]`; names in input order in each list.
- An attempt is on every route for which `followsRoute(units, route.units, { attempt: true }).match`; none = on no route (incl. no units).
- Finished runs are not an input (listRoutes/routeDeaths keep their exact-follow rule for runs).
Callers: `listRoutes` (replaces the fin/unfinished split; `furthest` logic stays on `!route.finished && same(units,k)`), `routeDeaths`
(replaces the per-route filter; `mine` = names mapped back to rows), `fightData` (attempt rows' `on`).

## Cases

### test/unit/routetree.test.mjs (new `describe('attemptsByRoute')`, loaded with `await import(...)` so the file's other tests still run)
Routes: F1 [a, b, exit] finished; F2 [a, c, exit] finished; U1 [a, b]; U2 [z]; NU noUnits (id 'nu').
| name | attempts | assertion |
|---|---|---|
| an attempt is on every route its units are a prefix of | A [a], B [a,b], C [a,c], G [z] | F1 [A,B]; F2 [A,C]; U1 [A,B]; U2 [z-attempt G] |
| an attempt with no units or matching no route is in none | D [], E [q], H [a,b,x] (longer than every route) | none [D,E,H]; in no list |
| a route without units has no entry, other routes an empty list | no attempts | byRoute.has('nu') false; the four others -> [] |
| names keep input order | A, B, A2 [a] | F1 [A,B,A2] order as given |
| units are merged where the route joins them | route R [a+b, exit]; attempt [a,b] | R -> [attempt] |
| extra fields on units (tic) are ignored | units {key:'a', tic:5} | same as plain keys |
Expected RED: `attemptsByRoute is not a function` (not exported).

### test/unit/routecatalogue.test.mjs (new `describe('listRoutes attempts (BL24 AC4)')`; listRoutes has no unit tests today)
Routes (catalogueRoutes-shaped: id, units, finished, furthest, owners []): F [a, b, exit] finished; U [a, b] unfinished.
Rows: run r1 end exit units a@10,b@30,exit@50; attempts t0 units [] ; t1 [a@10]; t2 [a@10, b@30].
| name | assertion |
|---|---|
| an attempt is on a finished route and on an unfinished one it also starts | F.attempts [t1,t2]; U.attempts [t1,t2]; none [t0]. (old code: F [t1,t2], U [] since F matched.) Hand check: t1 prefix of both; t2 [a,b] prefix of F (len 2 <= 3) and equals U |
| furthest of an unfinished route is the attempt that reached its last unit | U.furthest 30, U.furthestRun 't2' (old: unreachable because t2 went to F only; RED) |
| none is unchanged: attempts with no units or matching nothing | none [t0] plus an attempt [q] -> none [t0, qname] |
| the per-route attempts equal routeDeaths attempts | same routes/rows through `routeDeaths` (runs from r1): for F and U `attempts` count equals `listed.routes[i].attempts.length` (3 and 2... F 2, U 2) |
Expected RED: U.attempts is [] (assertion: expected [ 't1','t2' ], got []); furthestRun null vs 't2'.

### test/unit/routedeaths.test.mjs
No expectation changes (routeDeaths already uses the prefix rule; shared fixture: r1 3, r2 4, r3 0). Existing tests act as the
guard that the refactor keeps the numbers. No new test except via the cross check below.

### test/unit/fightdata.test.mjs (new test)
| name | setup | assertion |
|---|---|---|
| an attempt is on an unfinished route as well as on the finished one it starts | doc: g0 start->a, g1 a->b, g2 b->exit; routes rf [a,b,exit] fights [g0,g1,g2], ru [a,b] fights [g0,g1]; runs: run1 exit (a,b,exit), attempt p death endTic 300 ms a@50,b@200 | `attempts.find(p).routes` = ['rf','ru']; `routes.find(ru).attempts` = ['p']; `summary.onRoutes` 1 |
Expected RED: routes ['rf'] only (finished-first rule). Existing fightdata tests keep passing (only finished routes, or one unfinished): d0 ['rb','rc'], summary {runs:2, attempts:5, onRoutes:4, noRoute:1, undecided:1, pastRoute:0}.

### test/unit/query-routes-deaths.test.mjs (CLI, uses the existing `fixture(t)`)
| name | assertion |
|---|---|
| routes list, routes deaths and stats attempts give the same attempts per route | `routes list --json`: record.attempts.length 2 (st04m611, st04m613), attempts-only 3 (611, 612, 613); `routes deaths --json` attempts 2 / 3; `stats attempts --json` `routes` entries record 2 / attempts-only 3 (key `attempts` is a count there). st04m601 (no complete unit) is in list `none`. |
Hand check: 611 [tag:3], 613 [tag:3] prefix of both routes? record [tag:3, exit+line:12+tag:4] yes, attempts-only [tag:3, tag:4] yes. 612 [tag:3, tag:4]: record no (tag:4 vs exit+line:12+tag:4), attempts-only yes. 614 has no trace. So record {611,613}, attempts-only {611,612,613}.
Expected RED: routes list record 2 / attempts-only 1? (old: 611, 613 on finished record only; 612 on attempts-only) -> attempts-only length 1, expected 3; stats attempts attempts-only 1 expected 3. Deaths already 2/3.

## Existing tests that change deliberately (new numbers hand-checked)
| file:test | old | new |
|---|---|---|
| query-routes-list "an attempt counts on every finished route it matches, else on the unfinished ones" (l.196) | record [606], record2 [606], attempts-only [] ; header `2 attempts: 1 on a finished route, 0 on attempts-only routes, 1 early resets` | attempts-only [606] too (606 = [tag:3] is a prefix of [tag:3,tag:4]); header `3 routes: 2 finished (1 finished run), 1 from attempts only; 2 attempts: 1 on a route, 1 early resets`; rename test to "an attempt counts on every route it starts, finished or not" |
| query-routes-list "prints the header line..." (l.106) | `1 attempt: 0 on a finished route, 0 on attempts-only routes, 1 early resets` | `1 attempt: 0 on a route, 1 early resets` (601 has no complete unit) |
| query-routes-list "--owner counts that owner's rows..." (l.255) | `1 attempt: 0 on a finished route, 1 on attempts-only routes, 0 early resets` | `1 attempt: 1 on a route, 0 early resets` (604 [tag:3,tag:4] matches attempts-only only: record/record2 differ at unit 2); route attempts unchanged |
| query-attempts-as-runs "routes: finished runs' milestone-unit orders..." (l.266) | `3 attempts: 1 on a finished route, 0 on attempts-only routes, 2 early resets` | `3 attempts: 1 on a route, 2 early resets`; route rows and `none` unchanged (one finished route only) |
| query-routes-list l.207 test (607, 608), l.62, 124, 179, 242, 259 | | unchanged numbers (hand-checked: none of those attempts is a prefix of a finished route that the old rule skipped). 607/608 [tag:3,tag:4] differ from record at unit 2. |
| query-routes-deaths "attempts without a kept trace..." / "an attempt on several routes counts on each" / expectUser / expectPlayer | | unchanged |
| query-routes-regression, query-route-match, routecatalogue.test (buildRoutes etc.), query-cli.test l.130/976 | | unchanged (ids, runs, `--match` use the catalogue/`matchRoutes`, not listRoutes' attempts) |
| test/slow/query-cross.test.mjs l.63 | asserts only finished counts and deaths+resets <= attempts | stays; AC20 adds attempts equality |
| query-fights.test.mjs, query-fights-route, query-fights-intersection, query-attempts-as-runs fight-data tests | | RISK: may shift where an attempt matches a finished and an unfinished route (fightData). Run and review each failure; update only with a hand-checked reason. |

## Files
Create/extend: routetree.test.mjs, routecatalogue.test.mjs, fightdata.test.mjs, query-routes-deaths.test.mjs; edit the four query tests above.
No new helpers.
