# AC5 test plan: `query.mjs <map> routes build [--cat c]`

File: `test/unit/query-routes-build.test.mjs` (new). CLI through `spawnSync(process.execPath, [CLI, 'strg/strg04', ...args])`
against a sandbox (`withSandbox`, children inherit `process.env`, so `DRA_DATA_DIR` is set). In-memory fixtures only (unit tier).

## Helpers (local to the test file, nothing added to test/helpers)
- `setup(t, { user = true, others = true, fights })`: `sb = withSandbox(t, {})`, `mapWithOthers(sb, { user, others })`
  (existing helper in `test/helpers/others-fixture.mjs`), then `fights`: `null` removes `fights.json`; an object replaces it
  (`JSON.stringify(doc, null, 1) + '\n'`); `undefined` keeps the fixture's own (routes `record` and `attempts-only`).
  Returns `{ sb, md (= <sb.paths.runs>/strg/strg04), q, doc, bytes }`.
- `q(...args)` = spawn with the map `strg/strg04` first and NO `--cat` appended (the existing files append `--cat m`; here
  `--cat` is under test). Returns `{ status, stdout, stderr }`.
- `doc()` = `JSON.parse(readFileSync(md/fights.json))`; `bytes()` = `readFileSync(md/fights.json)` (Buffer).
- `addOAttempt(sb)`: appends the row `st04o01.lmp,o,300,0:08.57,death` to `<md>/attempts.csv` (the user's, written by the fixture:
  header `file,intended,endTic,endTime,cause`) and writes `attempts/st04o01.csv.gz` = `gzipSync(simpleTrace({ t3: 20, t4: 95, end: 300 }))`
  (`simpleTrace` is exported by others-fixture). This is a UV-Max-less category: category `o` has an attempt and no finished run.
- `byUnits(doc, units)` = the route of `doc.routes` whose `units` deep-equal `units`.
- Constants: `REC = ['tag:3', 'exit+line:12+tag:4']` (the user's finished route, and the player's st04m602), `ONLY = ['tag:3', 'tag:4']`
  (the player's attempt st04m604), `P603 = ['exit+line:12+tag:3']` (the player's st04m603). Verified with `buildRoutes` on these
  runs: all owners give exactly these three routes in category `m`; the user's early-reset attempt st04m601 gives none.
  `routeId` imported from `scripts/lib/routecatalogue.mjs`.

## Report format (the contract the code planner meets)
One line per built category, view-code order (`''` first, then `m`, ..., `o`): `routes <name> [<code>]: ...` where name =
`CATEGORIES[code].name` (UV Speed `routes UV Speed []:`).
- changed: `routes UV Max [m]: <a> added, <r> removed, <k> kept, <c> changed`
- nothing to do (added = removed = changed = 0): `routes UV Max [m]: unchanged (<n> route|routes)`, n = routes of that category in the file.
- then, only when the file was written: `wrote <path to fights.json>` (last line). No `wrote` line on an unchanged run.
- A report line counts only the routes of its own category (ids of other categories' routes kept by `mergeRoutes` are not in it).
- `changed` = ids of kept routes whose `finished`, `furthest`, `owners`, `name` or `autoName` changed; a route newly added is not changed.
- File format: `JSON.stringify(doc, null, 2) + '\n'`, written only when the document differs.
- `--json` prints `{ map, file, written, categories: [{ cat, name, added, removed, kept, changed, routes }] }` (id arrays, `routes` = count).
- Categories built: every code with a finished run or a kept-trace attempt of any owner (`mapViews` over every owner, plus the
  `intended` codes of the attempts files). `--cat <c>` (explicit, also `--cat ""` = UV Speed) builds only that one.
- Errors (exit 1, stderr): no runs/attempts in the map or the asked category: `no processed runs for strg/strg04 to build routes from`
  / `no processed runs for category 'p' in strg/strg04`; invalid fights.json: `<path>: not valid JSON (...)`;
  `routes build <run>`: `routes build takes no run: it builds from every run`;
  `--owner`: `--owner: not for routes build, the catalogue is built from every owner`.

## Cases
| # | test name | setup | action | assertion |
|---|-----------|-------|--------|-----------|
| 1 | routes build creates fights.json when the map has none | `user:true, others:false, fights:null` | `routes build` | status 0; stdout matches `/^routes UV Max \[m\]: 1 added, 0 removed, 0 kept, 0 changed$/m` and `/^wrote .*fights\.json$/m`; doc `.map === 'strg/strg04'`, `.fights` deep `[]`, `.routes.length === 1`; route deep-equals `{ id: routeId('m', REC), cat: 'm', units: REC, finished: true, furthest: 'exit+line:12+tag:4', owners: [''], fights: [], name: 'to exit', autoName: true }` |
| 2 | a second routes build changes nothing and says unchanged | as 1, run twice | second `routes build` | status 0; `bytes()` equal (`Buffer.equals`) to the bytes after the first run; stdout matches `/^routes UV Max \[m\]: unchanged \(1 route\)$/m`; stdout has no `wrote` |
| 3 | routes build reads every owner's runs and attempts | `others:true, fights:null` | `routes build` | status 0; 3 routes in `m`; `byUnits(REC)`: finished true, owners `['', 'someplayer']`; `byUnits(ONLY)`: finished false, furthest `'tag:4'`, owners `['someplayer']`; `byUnits(P603)`: finished true, owners `['someplayer']`; every id equals `routeId('m', units)`; stdout matches `/3 added, 0 removed, 0 kept, 0 changed/` |
| 4 | every unnamed route gets a unique auto name | as 3 | read doc | each route has `autoName === true`, a non-empty string `name`, names pairwise different |
| 5 | routes build works for a map with no runs of the user's | `user:false, others:true, fights:null` | `routes build` | status 0; 3 routes; no route has `''` in `owners` |
| 6 | routes build merges into an existing fights.json: matched routes keep id and fights, unsupported unnamed ones go | `user:true, others:false`, the fixture's fights.json (`record` with units REC and fights `['fight-1']`, `attempts-only` with units ONLY, no fights; top-level `reference`, `fights`) | `routes build` | status 0; stdout matches `/^routes UV Max \[m\]: 0 added, 1 removed, 1 kept, 1 changed$/m`; doc.routes has one route, id `record`, fights `['fight-1']`, finished true, owners `['']`, furthest `'exit+line:12+tag:4'`, `name: 'to exit'`, `autoName: true`; `doc.reference === 'st04m602'` and `doc.fights` deep-equal the fixture's `[{ id: 'fight-1', name: 'fight 1', from: 'start', to: 'tag:3' }]` |
| 7 | a route without units and a typed name is left as it is | fights.json with one route `{ id: 'legacy', cat: 'm', name: 'old one', fights: [] }` (no units) next to `[]` fights; `others:false` | `routes build` | status 0; doc.routes has `legacy` deep-equal to the input route (no `finished`, no `autoName`), plus the added built route; stdout matches `/1 added, 0 removed, 1 kept, 0 changed/` |
| 8 | a name the user typed is never overwritten and an auto name is recomputed | `others:true, fights:null`; run `routes build`; then edit the file: `byUnits(REC).name = 'my route'` and delete its `autoName`; `byUnits(P603).name = 'stale'` (keeps `autoName: true`); write back | `routes build` again | status 0; REC route: name `'my route'`, no `autoName` key; P603 route: `autoName === true` and name is not `'stale'`; no other route is named `'my route'`; stdout matches `/0 added, 0 removed, 3 kept, 1 changed/` |
| 9 | auto names use the milestone names in fights.json | see Case 9 below | `routes build --cat o` | name `to door switch` |
| 10 | --cat builds one category and leaves the others' routes alone | `user:true, others:false, fights:null`, `addOAttempt(sb)` | see Case 10 below | one route of cat `o` after `--cat o`; the `m` route is added by a later `--cat m` and the `o` route is unchanged |
| 11 | without --cat every category with runs or attempts is built, in view-code order | as 10 | `routes build` | status 0; stdout lines in order: a line matching `/^routes UV Max \[m\]: 1 added/` before one matching `/^routes NoMo \[o\]: 1 added/`; doc has routes of cat `m` and `o` |
| 12 | --cat with a category that has no runs or attempts is an error and writes nothing | `user:true, others:false`, fixture's fights.json, bytes saved | `routes build --cat p` | status 1; stderr matches `/no processed runs for category 'p' in strg\/strg04/`; `bytes()` unchanged |
| 13 | an explicit empty --cat means UV Speed, not every category | as 12 | `routes build --cat ""` (args `'--cat', ''`) | status 1; stderr matches `/no processed runs for category '' in strg\/strg04/`; file bytes unchanged (a run without `--cat` builds `m`, so this proves `''` is not the default) |
| 14 | routes build with no runs or attempts at all is an error and leaves the file alone | `user:false, others:false` (fixture still writes fights.json), bytes saved | `routes build` | status 1; stderr matches `/no processed runs for strg\/strg04 to build routes from/`; bytes unchanged |
| 15 | --json gives the report | `others:false, fights:null` | `routes build --json`, then again | first: parsed `{ map: 'strg/strg04', written: true, categories: [{ cat: 'm', name: 'UV Max', added: [routeId('m', REC)], removed: [], kept: [], changed: [], routes: 1 }] }` (`file` ends with `fights.json`); second: `written: false`, `added/removed/changed` all `[]`, `kept` `[routeId('m', REC)]` |
| 16 | routes build refuses --owner | any | `routes build --owner someplayer` | status 1; stderr matches `/--owner: not for routes build/`; fights.json bytes unchanged (use `fights:null` and `existsSync` false) |
| 17 | routes build takes no run argument | any | `routes build st04m602` | status 1; stderr matches `/routes build takes no run/`; no fights.json written (`fights:null`) |
| 18 | an invalid fights.json is an error naming the file, and is not overwritten | fights.json = `{not json` | `routes build` | status 1; stderr matches `/fights\.json: not valid JSON/`; bytes unchanged |
| 19 | routes build is listed in the usage and the routes commands | any | `routes` (no command) | status 1; stderr matches `/routes needs a command: list, fights, build/` and `/routes build \[--cat <code>\]/` |

### Case 9 (spelled out)
`milestone names reach the auto name`: `user:true, others:false`, `addOAttempt(sb)`, fights.json
`{ map: 'strg/strg04', fights: [], milestones: { 'tag:4': 'door switch' }, routes: [] }`; `routes build --cat o`.
Category `o` has the single unfinished route ONLY, so its auto name is `to <label of last unit>` (AC4b): the route is named
`'to door switch'`, `autoName: true`. Second sub-case in the same test: delete `milestones`, remove the route, rebuild
`--cat o`: name `'to tag:4'` (unit key when a milestone has no name). The `milestones` object itself survives the build
(deep-equal to the input in the first sub-case).

### Case 10 (spelled out)
`routes build --cat o` then `routes build --cat m`. After the first: status 0, stdout matches `/^routes NoMo \[o\]: 1 added, 0 removed, 0 kept, 0 changed$/m`;
`assert.doesNotMatch(stdout, /\[m\]/)`; one route of cat `'o'`; after the second command stdout matches `/^routes UV Max [m]: 1 added, 0 removed, 0 kept, 0 changed$/m` (a report line counts the ids of its own category only) and the `o` route is deep-equal to its earlier self.

## Expected RED
Before the code exists `routes build` is rejected by the group dispatcher: stderr is
`unknown command: routes build (routes commands: list, fights)` plus the usage, status 1.
- Cases 1 to 11, 15: fail on `assert.equal(r.status, 0, r.stderr)` (status is 1, message above).
- Cases 12, 13, 14, 16, 17, 18: status is 1 already, so each asserts the stderr regex first; fails with "the input did not match
  the regular expression" against the unknown-command text. (Case 16: `--owner` is refused by `OWNER_REFUSED['routes build']`, which is
  `undefined`, so today the message is `--owner: undefined`; the regex `/not for routes build/` fails.)
- Case 19: stderr says `routes needs a command: list, fights`; the regex for `list, fights, build` fails.
No test passes before the code and none fails for an unrelated reason: every test spawns `routes build` and every assertion
targets its output or the file it writes.

## Interfaces assumed
- CLI: `query.mjs <map> routes build [--cat <code>] [--json]`; GROUPS `routes: { list, fights, build }`; `OWNER_REFUSED['routes build']`
  = `'not for routes build, the catalogue is built from every owner'`; usage line `routes build [--cat <code>]`.
- It must tell an absent `--cat` from `--cat ""` (the parseArgs default is `''` today; use no default or inspect `process.argv`).
- It does not use the `hasRuns()` guard (a map with only attempts, or only players' runs, builds).
- Existing pure API: `routeId`, `buildRoutes(runs, { cat })` (runs `{ name, end, units: [{key,...}], owner }`), `mergeRoutes(doc, built, { cats })`,
  `catalogueRoutes`, `autoNames(routes, { milestoneName, regionOf })` (routes need `hasName` or `name`/`autoName` as `autoNames` reads them).
- Stored route keys written by the build: `id, cat, units, finished, furthest, owners, fights, name, autoName` (and nothing else:
  no `hasName`, no `noUnits`).
- Fixture facts relied on: `mapWithOthers` unit keys above; it writes `attempts.csv` for the user with the header `file,intended,endTic,endTime,cause`.

## Ambiguities (see the return note)
Exit status for "no processed runs" (planned: 1, like the other `fail` messages); UV Speed's stored `cat` is `''` while older
readers in query.mjs default a missing `cat` to `'m'`; `changed` counting renames.
