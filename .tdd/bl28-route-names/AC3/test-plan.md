# BL28 AC3 test plan: the unnamed units are reported

Tier: unit (pure function + spawned-CLI unit tests on the sandbox fixtures). No real data.

## Design decisions the tests encode
- Unnamed = exactly what `autoNames` treats as unnamed: `unitNames[key]` is not a non-empty string AND `milestoneName(key)` (whole key)
  is not a non-empty string. So an unnamed single milestone counts too, not only joined ones.
- Row: `{ unit, parts, regions, routes }`. `unit` = the key; `parts` = one entry per `+` part: `milestoneName(part)` when non-empty, else
  plain text = `part.replace(/^([a-z]+):/, '$1 ')` (`tag:4` -> `tag 4`, `exit` -> `exit`); `regions` = `regionOf(part)` results (strings,
  de-duplicated, in part order) when `regionOf` is given, else `[]`; `routes` = ids of the given routes containing the unit, sorted. Rows sorted
  by `unit` (code-point order). Input order never matters. A unit is listed once however many routes hold it.
- Regions: no call site has a static milestone-to-region map (the region of a milestone comes from a trace tic, `run milestones`). So the pure
  function takes an optional `regionOf(part)`, the CLI passes none, and `regions` is `[]` there (text omits the regions part). Honest, and open
  for a later source.
- `buildCatalogue` returns `{ doc, categories, unnamed }`; `unnamed` = `unnamedUnits` over the routes of the built categories that have units
  (typed-name routes included: their unit is still unnamed), after the merge. Other categories' routes are not counted.
- Printing: only when non-empty (nothing otherwise, no key in JSON), exit 0. Text section header starts `units without a name`, then one line per
  row `- <unit>: <parts joined ' + '> (routes: id1, id2)`. JSON `unnamedUnits` is a top-level extra next to the existing keys.
  - `routes build`: after the per-category lines (before or after `wrote`; tests only check presence and line content). JSON adds `unnamedUnits`.
  - `routes list` (catalogue route rows of the category shown, i.e. those in `tree.routes`): section after the table; JSON extra `unnamedUnits`.
  - `stats brief --cat`: one line `- units without a name: N (<unit>, ...)` under the category section (JSON: `cat.unnamedUnits`, always an
    array in `cat`; the top level stays exactly `{rows, cat}`). `briefStatsText(categories, cat)` reads `cat.unnamedUnits` (absent or empty: no line).

## Cases

### A. Pure `unnamedUnits` (test/unit/routecatalogue.test.mjs, new `describe('unnamedUnits (BL28 AC3)')`)
Helper: `R(id, units)` = `{ id, cat: 'm', units }`; `mn = k => ({ 'tag:3': 'door', 'got:shotgun': 'shotgun' })[k]`.
| test | setup | action | assertion |
|---|---|---|---|
| lists a joined unit with no stored name, parts via milestoneName else plain text | route a: `['tag:3','got:shotgun+tag:7']`, mn | `unnamedUnits([a], {milestoneName: mn})` | one row `{ unit: 'got:shotgun+tag:7', parts: ['shotgun','tag 7'], regions: [], routes: ['a'] }` |
| a single milestone with a milestoneName is not listed | route `['tag:3','got:shotgun']` | same | `[]` |
| a unit with a unitNames entry is not listed | route `['tag:3','got:shotgun+tag:7']`, `unitNames: {'got:shotgun+tag:7': 'shotgun room'}` | | `[]` |
| unitNames beats a missing milestoneName for a single key | route `['tag:9']`, unitNames `{'tag:9':'x'}` | | `[]` |
| an empty-string unitNames entry counts as unnamed | `unitNames: {'got:shotgun+tag:7': ''}` | | one row for that unit (a non-empty milestoneName on the whole key would name it; none here) |
| an unnamed single milestone is listed with one part | route `['tag:9']`, mn | | row `{ unit: 'tag:9', parts: ['tag 9'], ... }` |
| a unit shared by several routes lists every route, sorted, once | routes `b:['x+y']`, `a:['x+y','tag:3']`, `c:['tag:3']` | | one row `x+y`, `routes: ['a','b']` |
| rows and routes are in a deterministic order independent of input order | 3 routes with 3 unnamed units, passed in two orders | | `deepEqual` of the two results; units ascending |
| regionOf fills regions per part, de-duplicated | `regionOf: p => ({ 'tag:7': 'hall', 'x': 'hall' })[p]` | route `['x+tag:7']` | `regions: ['hall']` (undefined results skipped) |
| works with no options object and with routes lacking units | `unnamedUnits([{id:'n', cat:'m'}])`, `unnamedUnits([])` | | `[]` and no throw (a route without `units` is skipped) |

### B. `buildCatalogue` return (same file, new describe `buildCatalogue unnamed (BL28 AC3)`, reusing the AC2 `fin`/`att`/`J` style fixtures)
| test | setup | assertion |
|---|---|---|
| returns `unnamed` for the built categories' routes | groups cat 'm' (fin `['tag:3', J]`, att `['tag:3','tag:4']`), `doc.unitNames` only `{'tag:3':'door','tag:4':'lift'}` | `r.unnamed` deepEqual `[{ unit: J, parts: ['exit','line 12','tag 4'], regions: [], routes: [id of fin's route] }]`; the fin route has no name; the att route is named (`to lift`) |
| `unnamed` is empty when every unit is named, and counts only built categories | doc already holds a cat 'o' route with an unnamed unit and typed name; build only cat 'm' with all named | `r.unnamed` is `[]` (the 'o' route not counted); a typed route in the built cat with an unnamed unit IS counted (second assertion in a second test) |
| the document and `categories` are unchanged by the new return | same as the AC2 "output keeps" case | `Object.keys(r)` sorted = `['categories','doc','unnamed']` |

### C. `routes build` CLI (test/unit/query-routes-build.test.mjs, new describe `routes build reports unnamed units (BL28 AC3)`)
Fixture: `setup(t, { user: true, others: false, fights: { map: MAP, fights: [], milestones: { 'tag:3': 'door' }, routes: [] } })`; the only route is `REC = ['tag:3','exit+line:12+tag:4']`, whose joined unit is unnamed.
| test | action | assertion |
|---|---|---|
| text lists the unnamed unit with its parts and route | `routes build` | status 0; stdout matches `/^units without a name/m`, a line `- exit+line:12+tag:4: exit + line 12 + tag 4 (routes: <routeId('m', REC)>)`; `tag:3` not listed; fights.json still written and the route has no `name` |
| `--json` has `unnamedUnits` and the old keys unchanged | `routes build --json` | keys are `map,file,written,categories,unnamedUnits`; `unnamedUnits` deepEqual one row as above; `categories` exactly as in the BL23 json test |
| nothing is printed when all are named | `fights: NAMED` (existing const); text and `--json` | status 0; text has no `units without a name`; JSON has no `unnamedUnits` key |
| a second build still reports (it is state, not a change) | run twice | second run: `unchanged` line and the section is still there, status 0 |

### D. `routes list` CLI (test/unit/query-routes-list.test.mjs, new describe `routes list reports unnamed units (BL28 AC3)`)
Fixture: default `setup(t)` (fights.json from the fixture: routes `record` `['tag:3','exit+line:12+tag:4']`, `attempts-only` `['tag:3','tag:4']`, no milestones/unitNames) with `s.edit` to add `milestones: { 'tag:3': 'door' }` where wanted.
| test | action | assertion |
|---|---|---|
| text lists the units no name covers, after the table, with their routes | `routes list --cat m`, milestones `{tag:3:'door'}` | status 0; section `units without a name` lists `tag:4` (route `attempts-only`) and the joined unit (route `record`); the route table header/rows are as before |
| `--json` gets `unnamedUnits` beside `branches`, `none`, `noUnits`; rows unchanged | `--json` | `rows` ids `['record','attempts-only']`; `unnamedUnits` rows sorted by unit (`exit+line:12+tag:4`, then `tag:4`); `parts`, `routes` as specified |
| nothing when every unit is named | edit `unitNames` for all three keys; text and `--json` | no section; no `unnamedUnits` key; exit 0 |

### E. `stats brief` (test/unit/brief.test.mjs for the text, test/unit/query-cli.test.mjs for the CLI)
| test | setup | assertion |
|---|---|---|
| `briefStatsText` prints one line for the unnamed units under the category | `{...CAT, unnamedUnits: [{unit:'a+b',parts:['a','b'],regions:[],routes:['r1']}, {unit:'tag:9',parts:['tag 9'],regions:[],routes:['r1','r2']}]}` | exactly one line matching `/^- 2 units without a name: a\+b, tag:9/m` |
| `briefStatsText` prints nothing for none or an absent field | `CAT` (existing, no field) and `unnamedUnits: []` | `doesNotMatch(/without a name/)` |
| `stats brief --cat m` lists them in text and `cat.unnamedUnits` in JSON | query-cli `setup(t); withRegions(sb)` (its fights.json has unnamed units) | status 0; text has the line; `--json`: top-level keys still exactly `['cat','rows']`; `j.cat.unnamedUnits` is an array containing unit `exit+line:12+tag:4` with `routes` including `record` |
| `stats brief` without `--cat` is unchanged | existing tests (`{rows, cat: null}`) | no new case; must keep passing |

### F. Existing tests to update (they fail after the code for a good reason)
- `test/unit/query-routes-json-shape.test.mjs` `routes list`: `assertShape` demands the exact key set; the fixture has unnamed units, so extras become `['branches','none','noUnits','unnamedUnits']`. Edited in the RED step, so it is a failing test now (key missing).
- `routes list --match`, `routes deaths`, `routes regions`: unchanged (the section and key are in `routes list` / `routes build` only; `--match` path never prints it). Add one assertion in the list test file: `routes list --match ... --json` has no `unnamedUnits`.

## Files
- Extend `test/unit/routecatalogue.test.mjs` (A, B), `test/unit/query-routes-build.test.mjs` (C), `test/unit/query-routes-list.test.mjs` (D), `test/unit/brief.test.mjs` and `test/unit/query-cli.test.mjs` (E), `test/unit/query-routes-json-shape.test.mjs` (F).
- No new helpers or fixtures: reuse `setup`/`NAMED`/`UNIT_NAMES`, `others-fixture`, `route-sandbox`.

## Expected RED
- A: `catalogue.unnamedUnits is not a function` (TypeError, function not exported) for every case. Call it as `catalogue.unnamedUnits(...)` so the file still loads and each test fails on its own.
- B: `r.unnamed` is `undefined`: `deepEqual(undefined, [...])` fails; the key-set test fails with `['categories','doc']` vs `[..., 'unnamed']`. "Empty when all named" and "other categories not counted" fail the same way (undefined is not `[]`).
- C: text tests fail on a missing `units without a name` match; JSON test on missing key `unnamedUnits`; the all-named test passes already for the text part, so it must assert the positive side too: pair it with the same setup minus one name in one test (`it lists after removing the name`) or fold it into one test that first asserts the section exists with the name missing and then adds the name and re-runs (that keeps it RED). Plan: one test, two runs.
- D: same: missing section / key. The all-named list test is folded the same way (first run with a missing name must show it, then add names, rerun: gone).
- E: `briefStatsText` line absent (regex no match); CLI: `j.cat.unnamedUnits` undefined. The two "prints nothing" brief cases would pass now, so they are folded into the positive test (the same test first asserts the line, then calls again with `[]`).
- F: shape test fails with `top-level keys` diff (missing `unnamedUnits`).
- Existing build/list/brief tests must stay green throughout (their fixtures just gain a printed section; `cells()` and the key-prefixed row lookups are unaffected; verify no test compares whole stdout of `routes list` / `routes build`).

## Interfaces assumed
- `unnamedUnits(routes, { milestoneName, unitNames, regionOf } = {})` exported from `scripts/lib/routecatalogue.mjs` -> `[{ unit, parts, regions, routes }]`.
- `buildCatalogue(...)` returns `{ doc, categories, unnamed }`.
- `routes build` / `routes list`: text section starting `units without a name`, lines `- <unit>: <parts joined ' + '> (routes: <ids joined ', '>)`; JSON top-level `unnamedUnits` only when non-empty.
- `briefStatsText(categories, cat)` reads `cat.unnamedUnits`; line `- N units without a name: <unit>, <unit>` (N singular/plural untested beyond 2); `stats brief --cat --json` has `cat.unnamedUnits` (array).
- Milestone names for the CLI come from `fights.json` `milestones` and `unitNames` (as AC2); no new flags.
