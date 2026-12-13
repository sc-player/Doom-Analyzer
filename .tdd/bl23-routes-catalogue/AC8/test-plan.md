# AC8 test plan: `routes list` reads the catalogue

File: new `test/unit/query-routes-list.test.mjs` (CLI through `spawnSync`, sandbox from `withSandbox` +
`mapWithOthers`, same `setup` shape as `query-routes-build.test.mjs`: `q(...args)`, `doc()`, `file`). AC9 tests go in the same
file (see AC9 plan). Neither AC changes `--match` or `--by regions`.

## Behaviour pinned (the contract for the code planner)

Scope: `routes list [--cat c] [--owner p]` without `--match` and without `--by regions`. The existing no-PB note (`noPb`) stays
first: no user PB (or, with `--owner`, no finished run of the owner) still prints the note and exits 0, before any
catalogue check.

Rows: `catalogueRoutes(doc, o.cat)` minus routes with no units. Routes without units are left out and named in a note line (below).
Per owner scope (the user's rows, or `--owner p` rows; `all()` as today), computed live with the same matching as today, but
against the catalogue's routes instead of a tree built from the runs:
- a finished run (end exit) is on the route whose `units` equal its unit keys (after `mergeUnits` with the `+` keys of the
  catalogue's finished routes as `known`); a run on no route is on no row;
- an attempt is on every finished route whose units start with its unit keys; if none, on every unfinished route that does;
  an attempt on no route, or with no units, is in `none`;
- per row: `runs` (finished run names, input order = fastest first, as today), `attempts` (names), `best` = the smallest tic of the
  route's last unit over its runs (null when no run), `furthest` = for a finished route its `best`, for an unfinished route the
  smallest tic of the last unit among attempts whose units equal the route's units (null when none), `furthestRun` its name.
- Names are the owner-qualified names as today (`someplayer/st04m602` under `--owner someplayer`).

Order: finished routes first, by `best` ascending, routes with no `best` after those; then unfinished routes by number of
attempts descending, then by number of units descending; remaining ties keep the file's order (stable).

Listing rule for `--owner p` (AC9) is in the AC9 plan; with no `--owner` every catalogue route of the category is listed (counts
are the user's: zero for a route only a player followed).

Branch table and `none`: `branches` stay `routeTree(<owner's runs and attempts>).branches` (decision 8), `none` as defined above.

### Exact text output
Header line (same wording as today, counts from the listed rows):
`<N> route(s): <F> finished (<R> finished run(s)), <A> from attempts only; <T> attempt(s): <a> on a finished route, <b> on attempts-only routes, <c> early resets`
with `plural` as today (`1 route`, `2 routes`, `1 finished run`, `1 attempt`), `F` = listed routes with `finished`, `R` = all
finished runs of the scope (not only matched ones), `A` = N - F, `T` = all attempts of the scope, `a` = attempts on any listed finished
route, `b` = attempts on listed unfinished routes only (as today: the set size of attempts on non-finished routes), `c` = `none.length`
(the literal word `resets` is always plural, as today: `1 early resets`).
Second line: `(an attempt counts on every route its milestones so far match)`. Then the table with columns, in order:
`route  id  finished  attempts  best  furthest  fastest  owners  units` (two spaces between padded cells, as `table()`).
Cells: `route` = the route's name (typed or auto name; its id when it has none), `id`, `finished` = number of finished runs (as
today, a count), `attempts` = count, `best` = seconds with 2 decimals (`(tic/35).toFixed(2)`) or `-`, `furthest` = `exit` for a
finished route, else `<seconds or -> (<n> units)`, `fastest` = first run name or `-`, `owners` = the route's `owners` with `''`
shown as `you`, joined by `, `, or `-` when empty, `units` = unit labels joined by ` > ` (labels as today: `+` parts joined by ` + `).
Then, when the branch table is not empty, a blank line and `where runs split ...` table exactly as today.
Last, when routes without units were left out: line `<n> route(s) without units left out (re-propose them to keep their units)` (the
`--match` wording; `1 route without units`, `2 routes without units`).

### Exact JSON
`{ routes: [...], branches: [...], none: [names], noUnits: [ids] }`. Each route, key order not tested:
`{ id, name, autoName?, cat, units, finished (catalogue flag, boolean), furthestUnit (catalogue `furthest`, unit key),
owners (catalogue, raw: '' = the user), fights (ids), runs, attempts, best (tic or null), furthest (tic or null), furthestRun
(name or null) }` plus the catalogue's other stored keys (`reference`, ...). `furthest` is the tic as today's tree route
(`runs`, `attempts`, `units`, `finished`, `best`, `furthest`, `furthestRun` keep their names and kinds so existing JSON consumers
work); `noUnits` is always present.
CSV: rows with the text columns above (`route,id,finished,attempts,best,furthest,fastest,owners,units`), header first.

## Fixtures
- A = `mapWithOthers(sb)` as is: fights.json hand routes `record` (units `['tag:3','exit+line:12+tag:4']`, fights `['fight-1']`) and
  `attempts-only` (`['tag:3','tag:4']`), no `finished`/`owners`. User: finished st04m602 (best tic 95), attempt st04m601 (no complete unit: early reset).
  Player `someplayer`: finished st04m602 (units as record, best 95), st04m603 (`['exit+line:12+tag:3']`, best 40), attempt st04m604 (`['tag:3','tag:4']`, last unit tic 95).
- `{ record2: true }` adds `record2` (`['tag:3','exit+line:12']`, followed by nobody).
- B = `mapWithOthers(sb)` with fights.json removed, then `q('routes','build','--cat','m')` (3 built routes: ids `routeId('m', REC)`, `routeId('m', P603)`, `routeId('m', ONLY)` with the unit lists of `query-routes-build.test.mjs`; owners `['', 'someplayer']`, `['someplayer']`, `['someplayer']`).
- helper `addAttempt(sb, stem, { t3, t4, end })`: append `<stem>.lmp,m,<end>,0:05.71,death` to `attempts.csv` and write `attempts/<stem>.csv.gz` = gzip(`simpleTrace({ t3, t4, end })`) (as `addOAttempt` in the build test).
- helper `cells(stdout, key)`: finds the table header line (starts with `route ` and contains ` units`), returns `{ header: [...], row: [...] }` by splitting trimmed lines on two or more spaces; the row is the first line starting with `key + '  '` (or equal to key + rest).
- helper `json(r)`: asserts status 0 then `JSON.parse(r.stdout)`.

## Cases (all with `--cat m`)
| id | test name | setup, action | assertion | expected RED |
|----|-----------|---------------|-----------|--------------|
| L1 | lists one row per catalogue route, finished route first | A; `routes list --json` | `routes.map(r => r.id)` = `['record','attempts-only']`; record: `name 'record'`, `finished true`, `furthestUnit 'exit+line:12+tag:4'`, `owners []`, `runs ['st04m602']`, `attempts []`, `best 95`, `furthest 95`; attempts-only: `finished false`, `furthestUnit 'tag:4'`, `runs []`, `attempts []`, `best null`, `furthest null`; `none` = `['st04m601']`; `noUnits []` | assertion: ids are `[undefined]` (tree route has no id; one route, expected two) |
| L2 | a catalogue route nobody of the owner followed is listed with zero counts, in file order after the finished ones with a time | A with record2, plus extra route `{id:'ghost',cat:'m',units:['tag:7','exit+line:12'],fights:[]}` appended to fights.json; `--json` | ids `['record','record2','ghost','attempts-only']`; record2 and ghost: `runs []`, `attempts []`, `best null`, `furthest null`, `furthestRun null`, `finished true` | ids `[undefined]` |
| L3 | prints the header line, the column header and the rows in the exact text | A; text | stdout contains line `2 routes: 1 finished (1 finished run), 1 from attempts only; 1 attempt: 0 on a finished route, 0 on attempts-only routes, 1 early resets` then line `(an attempt counts on every route its milestones so far match)`; header cells deepEqual `['route','id','finished','attempts','best','furthest','fastest','owners','units']`; record row cells `['record','record','1','0','2.71','exit','st04m602','-','tag:3 > exit + line:12 + tag:4']`; attempts-only row `['attempts-only','attempts-only','0','0','-','- (2 units)','-','-','tag:3 > tag:4']` | header line mismatch: today `1 route: 1 finished (1 finished run), 0 from attempts only; ...`, no `id` column, row name `route 1` |
| L4 | `--csv` has the same columns | A; `--csv` | first line `route,id,finished,attempts,best,furthest,fastest,owners,units`; second line starts `record,record,1,0,2.71,exit,st04m602,-,` | header line lacks `id` |
| L5 | built catalogue: names, ids and owners from the catalogue, counts live | B; `--json` | ids = `[routeId('m',REC), routeId('m',P603), routeId('m',ONLY)]` (finished with a time first, finished without, unfinished); `name` of each = `doc().routes` name (auto, non-empty, not the id, not `route N`); `owners` `['','someplayer']`, `['someplayer']`, `['someplayer']`; REC `runs ['st04m602']`, `best 95`; P603 and ONLY: no runs, no attempts (user scope); `furthestUnit` of ONLY `'tag:4'` | ids `[undefined]` |
| L6 | text shows the auto name in the route column and `you, someplayer` in owners | B; text | the row for REC has route cell = its auto name (from fights.json), id cell = its id, owners cell `you, someplayer`; P603's owners cell `someplayer` | route cell is `route 1` |
| L7 | a typed name is shown, an unnamed route shows its id | B; edit fights.json: REC `name 'my route'` with `autoName` deleted, P603 `name` and `autoName` deleted; `--json` | REC `name 'my route'`, P603 `name` equals its id; text route cells the same | ids undefined |
| L8 | the list is the catalogue, not the runs | fights.json replaced by `{map, fights: [], routes: [{id:'x',cat:'m',units:['tag:3','tag:4'],fights:[]}]}`; `--json` | ids `['x']`; `x.attempts []`; `none` `['st04m601']` (the user's finished st04m602 is on no row); header text line starts `1 route: 0 finished (1 finished run), 1 from attempts only;` | ids `[undefined]`, one route from the tree |
| L9 | other categories' routes are not listed | A plus route `{id:'nomo',cat:'o',units:['tag:3'],fights:[]}`; `--json` | ids exactly `['record','attempts-only']` | ids `[undefined]` (the exclusion alone would pass; the positive ids assertion is the RED) |
| L10 | an attempt counts on every finished route it matches, else on the unfinished ones | A with record2; `addAttempt(sb,'st04m606',{t3:20,end:200})` (units `['tag:3']`); `--json` | `record.attempts` `['st04m606']`, `record2.attempts` `['st04m606']`, `attempts-only.attempts []`; text header `3 routes: 2 finished (1 finished run), 1 from attempts only; 2 attempts: 1 on a finished route, 0 on attempts-only routes, 1 early resets` | ids undefined |
| L11 | an attempt with no finished match is on the unfinished routes it matches; furthest is the fastest tic to the route's last unit | A; `addAttempt` st04m607 `{t3:20,t4:95,end:200}` and st04m608 `{t3:20,t4:110,end:200}`; `--json` | `attempts-only.attempts` sorted `['st04m607','st04m608']`, `furthest 95`, `furthestRun 'st04m607'`, `best null`; text furthest cell `2.71 (2 units)`; `record.attempts []` | `attempts-only` row missing / ids undefined |
| L12 | the branch table is still computed live from the runs | A; `addAttempt` st04m607 as above; `--json` | `branches.length 1`, `branches[0].after` `['tag:3']`, side keys sorted `['exit+line:12+tag:4','tag:4']`; text contains `where runs split` | PASSES today (pins decision 8); guard, not RED |
| L13 | routes without units are left out and named in a note | A plus `{id:'legacy',cat:'m',name:'old one',fights:[]}`; `--json` and text | ids `['record','attempts-only']`, `noUnits ['legacy']`; text last line `1 route without units left out (re-propose them to keep their units)` | ids undefined, `noUnits` undefined |
| L14 | `routes list --owner someplayer` counts that owner's rows and lists only the routes the owner followed | A with record2 plus `ghost` (as L2); `--owner someplayer --json` | ids `['record','attempts-only']` (not record2, ghost); record `runs ['someplayer/st04m602']`, `best 95`; attempts-only `attempts ['someplayer/st04m604']`, `furthest 95`, `furthestRun 'someplayer/st04m604'`; `none []`; header text `2 routes: 1 finished (2 finished runs), 1 from attempts only; 1 attempt: 0 on a finished route, 1 on attempts-only routes, 0 early resets`; the player's st04m603 is on no row | ids `[undefined]` |
| L15 | the player's own route is listed for the player, with their best | B; `--owner someplayer --json` | ids `[routeId('m',P603), routeId('m',REC), routeId('m',ONLY)]` with `best` 40, 95, null; `runs` of P603 `['someplayer/st04m603']`; ONLY `attempts ['someplayer/st04m604']` | ids `[undefined]` |
| L16 | the user's listing is the same with or without the player's demos | two sandboxes, A with record2, one with `others:false`; `--json` each | `JSON.parse` outputs deepEqual | PASSES today (guard; the catalogue file is the same in both) |
| L17 | `--owner` text names runs qualified | A; `--owner someplayer` text | no bare `st04m60x` run name; `someplayer/st04m602` present in the record row's `fastest` cell | `fastest` cell wrong / row missing |
| W1 | `run outline <run> --route nope` fails listing the route ids | A; `q('run','outline','st04m602','--route','nope','--cat','m')` | status 1; stderr contains `no route nope in fights.json (routes: record, attempts-only)` | PASSES today (pins the existing message that AC15 keeps when `outline` moves to `pickRoute`); if the command fails earlier for another reason, drop the test and say so |

## Expected RED summary
L1-L11, L13-L15, L17: the CLI lists a tree built from the runs (one route, no `id`, `route N` names, no `owners`, no `noUnits`), so the first
assertion on `id`, name, count line or column header fails. L12, L16, W1 pass today and are kept as guards.

## Existing tests that need deliberate updates (these assert the on-the-fly listing and will break)
Neither is wrong; their sandbox has no catalogue (or only a route without units), so after this AC they would print the AC9 note.
1. `test/unit/query-cli.test.mjs` 'sections, routes, bursts give the library results as --json' (line ~124-134): `setup(t)` has no
   fights.json. Run `cli(sb, [..., 'routes', 'build', '--cat', 'm'])` before the `routes list` call (the expectation
   `routes.map(x => x.runs)` = `[['strg04m-00189','strg04m-00300','strg04m-00239']]` and `branches` `[]` stay).
2. `test/unit/query-cli.test.mjs` 'routes list prints the route listing ...' (line ~1371): same change; `/1 route/` and the
   `strg04m-00189` text match stay.
3. `test/unit/query-attempts-as-runs.test.mjs` 'routes: finished runs\' milestone-unit orders ...' (line ~249-266): its fights.json has
   one route without units and no `cat`. Run `routes build --cat m` after the traces are rewritten and before `routes list`; the
   expected `[units, runs, attempts]` `[[['tag:3','tag:4','exit+line:12'], ['strg04m-00189','strg04m-00239'], ['strg04m-00001']]]`,
   `none` and the header text regexp stay.
4. `test/integration/query.test.mjs` 'sections and routes include the PB route' (line ~68, real STRG data): needs a route in the real
   `fights.json` that strg04m-00189 follows; check at GREEN. If the old hand routes do not match 189's merged units, run
   `node scripts/query.mjs strg/strg04 routes build` on the real map (AC17 regenerates data).
Checked, expected to keep passing unchanged: `query-cli` 'routes --json: a route only a player followed adds no count' (~line 710), the
no-PB note test (~line 775, the note comes first), `routes list --owner someplayer` (~975, ~1403: run names qualified), `--match`
tests, `--by regions` tests, 'routes without --match keeps its shape' (~1164), `query-groups` owner-name tests.

## Interfaces assumed
- CLI only: `query.mjs strg/strg04 routes list [--cat c] [--owner p] [--json|--csv]` and `routes build` (existing).
- Used from the library: `routeId` (existing). Whether the code planner adds a pure `routeStats(routes, runs)` in
  `routecatalogue.mjs` is its choice; these tests do not call it.
- `noUnits` JSON key and the `id`, `owners` columns are new contract.

## Ambiguities
- The catalogue's `finished` flag is not a text column: the existing `finished` column keeps its meaning (count of finished runs),
  the flag shows through `furthest` (`exit`). JSON `finished` is the catalogue's boolean (the tree's was the same).
- JSON `furthest` stays the tic (tree compatible); the catalogue's unit key is `furthestUnit`.
- `cat` default: `catalogueRoutes` gives a route with no `cat` category `''`, while other code defaults it to `m`; not exercised
  here (all fixture routes carry `cat`).
- Sort ties among routes with no time follow the file order (stable sort), not the id.
