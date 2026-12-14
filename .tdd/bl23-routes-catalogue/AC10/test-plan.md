# AC10 test plan: `routes list --match` on the catalogue; the branch table stays live

## What the code does today (read from scripts/query.mjs, `routes` case)
- `--match <run>` already reads the catalogue (`fights.json` routes of the category, finished or not). It does not check
  `finished`. So the unfinished routes are matched today; the gap is only the output: no finished flag, no furthest.
- Rule today (`matchRoutes`, scripts/lib/routetree.mjs): a route matches when the run's ordered unit keys EQUAL the
  route's units (raw keys, no merge), for runs and attempts alike. There is no prefix rule in `--match`: an attempt that
  stopped short of a route does not match it, and `differs` says `{ at: <attempt length>, routeUnit: <next unit>, runUnit: null }`.
  (The prefix rule lives in `listRoutes` and `fightData`, not here.) An attempt's units are `unitsOf(r)`: its last unit is
  dropped when the attempt ended less than 70 tics after it.
- Category filter in `--match` is `(x.cat ?? 'm') === o.cat`, while `routes list` (`catalogueRoutes`) reads a missing cat as ''.
  Same for routes without `cat` only; every built route has a cat. See ambiguities.
- Routes without `units` are left out with the note `N route(s) without units left out (re-propose them to keep their units)`.
- Text columns today: `route units match differs`. JSON entry: `{ id, name, units, match, differs }`.
- The branch table of the plain `routes list` is `routeTree(input).branches` over the runs: already live (AC8 guard test
  `the branch table is still computed live from the runs` in query-routes-list.test.mjs).

## Decisions for the new output
- JSON entry gains `finished` (bool; stored flag, else derived from an `exit` in the last unit) and `furthest` (the route's
  last unit key; `exit...` unit when finished). Entry key order: `id, name, units, finished, furthest, match, differs`.
- Text columns become `route units finished furthest match differs`; `finished` is `yes` / `no`; `furthest` is `exit` for a
  finished route, else the last unit as `lbl` prints it (`tag:4`). CSV has the same columns.
- Unchanged: file order of rows, `match` `yes` / `-`, `differs` text `at <i>: <route unit> vs <run unit>`, head line
  `<run>: <n> units` (+ `no route matches <run>`), usage errors with `--by regions` / `--owner`.
- New: `--route <id|name|unique id prefix>` with `--match` limits the table to that route through `pickRoute(catalogueRoutes(doc), id)`
  (any category, finished or not). Unknown id: error `no route <id> in fights.json (routes: ...)`, exit 1.
  `--route` without `--match` on `routes list` stays ignored (AC10 does not touch the listing).

## Files
- New `test/unit/query-route-match.test.mjs`.
- New helper `test/helpers/route-sandbox.mjs` (shared by AC10, AC11, AC12): exports `setup(t, { user, others, record2, fights })`
  (copy of `setup` in query-routes-list.test.mjs: sandbox + `mapWithOthers` + `q(...args)` spawning `scripts/query.mjs strg/strg04`,
  `doc()`, `edit(fn)`, `bytes()`, `md`, `file`), `addAttempt(sb, stem, { t3, t4 = null, end })` (user attempt: appends
  `<stem>.lmp,m,<end>,0:05.71,death` to attempts.csv, writes `attempts/<stem>.csv.gz` from `simpleTrace`) and `json(r)`.
  Reuse `mapWithOthers`, `simpleTrace`, `withSandbox`, `routeId` as the routes-list tests do. Do not edit existing test files.

## Fixture facts (mapWithOthers, default; `--cat m`)
- fights.json routes: `record` (units `tag:3`, `exit+line:12+tag:4`, fights `[fight-1]`), `attempts-only` (`tag:3`, `tag:4`, fights `[]`).
- Run unit keys: user st04m602 and someplayer/st04m602: `[tag:3, exit+line:12+tag:4]`; someplayer/st04m603: `[exit+line:12+tag:3]`;
  someplayer/st04m604 (attempt): `[tag:3, tag:4]`; user attempt st04m601: `[]`.
- `addAttempt(sb, 'st04m606', { t3: 20, end: 120 })` gives a user attempt with units `[tag:3]` (120 - 20 >= 70).

## Cases
M = `q('routes', 'list', '--cat', 'm', '--match', <run>, ...)`. "GUARD" = passes before the code change; the rest are RED.

| # | Test name | Setup | Action | Assertion |
|---|-----------|-------|--------|-----------|
| 1 | `--match gives an unfinished route it equals match true, finished false and its furthest unit` | default | M `someplayer/st04m604` `--json` | entry `attempts-only`: `match true`, `differs null`, `finished false`, `furthest 'tag:4'` |
| 2 | `--match gives a finished route finished true and furthest = its last unit` | default | M `st04m602` `--json` | `record`: `match true`, `finished true`, `furthest 'exit+line:12+tag:4'`; `attempts-only`: `match false`, `finished false` |
| 3 | `--match text has the columns route units finished furthest match differs` | default | M `someplayer/st04m604` (text) | header cells (split on 2+ spaces) = `['route','units','finished','furthest','match','differs']`; row `attempts-only` = `['attempts-only','tag:3 > tag:4','no','tag:4','yes']`; row `record` = `['record','tag:3 > exit + line:12 + tag:4','yes','exit','-','at 1: exit + line:12 + tag:4 vs tag:4']`; first line `someplayer/st04m604: 2 units` |
| 4 | `--match --csv has the same columns` | default | M `someplayer/st04m604` `--csv` | line 0 `route,units,finished,furthest,match,differs`; the `attempts-only` row starts `attempts-only,tag:3 > tag:4,no,tag:4,yes` |
| 5 | `--match: an attempt that stopped before a route's end matches no route (equality, not prefix)` GUARD for match/differs | `addAttempt st04m606 {t3:20,end:120}` | M `st04m606` `--json` | all `match false`; `attempts-only.differs = { at:1, routeUnit:'tag:4', runUnit:null }`; `record.differs = { at:1, routeUnit:'exit+line:12+tag:4', runUnit:null }`; text head has `no route matches st04m606` |
| 6 | `--match: a finished run against an unfinished route names where they differ` GUARD | default | M `st04m602` `--json` | `attempts-only.differs = { at:1, routeUnit:'tag:4', runUnit:'exit+line:12+tag:4' }` |
| 7 | `--match: an attempt equal to a shorter unfinished route matches it` | `addAttempt st04m606 {t3:20,end:120}`; `edit`: push `{ id:'first-unit', cat:'m', units:['tag:3'], fights:[] }` | M `st04m606` `--json` | `first-unit`: `match true`, `finished false`, `furthest 'tag:3'`; `attempts-only` and `record` false. File order of `routes` ids = `record, attempts-only, first-unit` |
| 8 | `--match on a built catalogue reads the stored name, finished flag and furthest` | `fights: null`; `q('routes','build','--cat','m')` exit 0 | M `someplayer/st04m604` `--json` | the route with `id === routeId('m', ['tag:3','tag:4'])`: `match true`, `finished false`, `furthest 'tag:4'`, `name` equals the name stored in fights.json for that id (non empty, not the id); the `routeId('m',['tag:3','exit+line:12+tag:4'])` route has `finished true` |
| 9 | `--match leaves out routes without units and says so` GUARD | `edit`: push `{ id:'old', cat:'m', fights:['fight-1'] }` | M `someplayer/st04m604` text and `--json` | `json.routes.map(id)` has no `old`; text contains `1 route without units left out (re-propose them to keep their units)` |
| 10 | `--match lists only the category's routes` GUARD | `edit`: push `{ id:'nomo', cat:'o', units:['tag:3','tag:4'], fights:[] }` | M `someplayer/st04m604` `--json` | ids = `['record','attempts-only']` |
| 11 | `--match --route limits the table to that route` | default | M `someplayer/st04m604 --route attempts-only --json` and text | `routes.length 1`, id `attempts-only`, `match true`; text has no `record` row; head `someplayer/st04m604: 2 units` |
| 12 | `--match --route takes a route's name` | `edit`: `attempts-only.name = 'side branch'` | M `... --route "side branch" --json` | one entry, id `attempts-only`, `name 'side branch'` |
| 13 | `--match --route takes a unique id prefix of 3+ characters` | default | M `... --route att --json` | one entry `attempts-only` |
| 14 | `--match --route works on a route of another category` | `edit`: push `nomo` as in 10 | M `someplayer/st04m604 --route nomo --json` | one entry `nomo`, `match true`, `finished false` |
| 15 | `--match --route says when the one route does not match` | default | M `someplayer/st04m602 --route attempts-only` text | exit 0; text contains `no route matches someplayer/st04m602`; one table row |
| 16 | `--match --route nope fails listing the route ids` | default | M `... --route nope` | exit 1; stderr matches `/no route nope in fights\.json \(routes: .*record.*attempts-only/` |
| 17 | `the branch table is computed from the runs, not the catalogue` GUARD | default; compare with a second sandbox where `edit` pushes `{ id:'ghost-unfinished', cat:'m', units:['tag:3','tag:9'], fights:[] }` | `routes list --cat m --json` in both | `branches` deep equal in both; no side with key `tag:9`; text of the second still contains `where runs split` |
| 18 | `the branch table shows the split of a run that is on no catalogue route` GUARD | `edit`: `routes = routes.filter(r => r.id === 'record')` | `routes list --cat m --json` | `branches[0].after = ['tag:3']`, side keys sorted = `['exit+line:12+tag:4','tag:4']` |
| 19 | `routes list --match still refuses --by regions and --owner` GUARD | default | the two usage errors | exit 1 each (as in query-cli.test.mjs lines 1141-1155; one short check, same messages) |

## Expected RED
- 1, 2, 7 (finished/furthest part), 8, 3, 4: `assert.equal(entry.finished, true)` -> `undefined !== true`; text header
  lacks `finished`/`furthest` (cells differ); csv header is `route,units,match,differs`.
- 7: the `first-unit` entry itself is present today; RED only on the `finished`/`furthest` assertions.
- 11-15: today `--route` is ignored, so `routes.length` is 2 (assert 1) and the unknown route (16) exits 0.
- 16: `status 0 !== 1`.
- 5, 6, 9, 10, 17, 18, 19: GUARD, pass before the change (they pin today's equality rule, the left-out note, the category
  filter, the live branch table, the usage errors). They must keep passing after.

## Interfaces assumed
- CLI: `routes list --match <run> [--route <id|name|prefix>] [--cat c] [--json|--csv]`.
- JSON entry `{ id, name, units, finished, furthest, match, differs }`; text/CSV columns `route units finished furthest match differs`.
- Libraries only existing ones: `catalogueRoutes(doc, cat)`, `matchRoutes`, `pickRoute`. No new export. `routeId` is used by the test.

## Existing tests needing deliberate updates
None expected. query-cli.test.mjs `matchColumn`/`matchCell` locate `match` by `indexOf('match')` in the header and read the
first token from that offset, so an inserted `finished furthest` pair before `match` keeps them passing; the JSON tests read
`routes[0].match/differs` only. If an exact-table snapshot of `--match` text turns up, it changes to the new columns.

## Ambiguities
- Prefix rule: the lead's brief says an attempt matches when its completed units are a prefix or equal. Today's `--match`
  is equality only (prefix is in `listRoutes`/`fightData`). Plan keeps equality (case 5, 7 pin it). If prefix is wanted for
  attempts, cases 5 and 15 flip (the `st04m606` attempt would match `record` and `attempts-only`, differs null) and
  `matchRoutes` needs an `{ prefix: true }` option for attempts.
- Cat default: `--match` reads a route without `cat` as `m`; `routes list` as UV Speed (''). Using `catalogueRoutes` in `--match` aligns them (a cat-less route stops showing under `--cat m`). Not testable in this fixture (no UV Speed rows).
- The AC text says the branch table "is read from the catalogue's units"; the brief says it stays live. Plan: live (cases 17, 18 are guards).
