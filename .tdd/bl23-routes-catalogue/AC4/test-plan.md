# AC4 test plan: catalogueRoutes(doc, cat)

Tier: unit. File: `test/unit/routecatalogue.test.mjs` (append `describe('catalogueRoutes (BL23 AC4)', ...)`; `catalogue.`
namespace calls as in AC2/AC3).

## Interface (fixed)
```
catalogueRoutes(doc, cat) -> [ route ]
```
- `doc`: a fights.json object (`routes` may be missing or `doc` `{}` -> `[]`). `cat`: category code (`''` = UV Speed);
  `undefined` = every category. Routes are selected by `(stored.cat ?? '') === cat`.
- Each result is a NEW object: all stored keys (`id`, `cat`, `units`, `reference`, `fights`, `autoName`, ...) copied through,
  plus these set by the function:
  - `cat`: `stored.cat ?? ''`
  - `units`: the stored array copy, `[]` when missing
  - `finished`: the stored boolean when present, else derived: the last unit key split on `+` contains `exit`
  - `furthest`: the stored string when present, else the last unit key (`null` when there are no units)
  - `owners`: the stored array copy, `[]` when missing (empty = unknown)
  - `fights`: stored array copy, `[]` when missing
  - `hasName`: `true` when the stored `name` is a non-empty string (typed or auto), else `false`
  - `name`: the stored name, else the `id`
  - `noUnits`: `true` only when the stored route has no `units` array (then `units: []`, `furthest: null`, `finished: false`); the key is absent/falsy otherwise
- Order = the file's order. Input not changed. No I/O.

## Cases
| # | Test name | Setup | Action | Assertion |
|---|-----------|-------|--------|-----------|
| 1 | a route written before BL23 gets finished, furthest and owners derived | stored `{ id:'record', cat:'m', units:[a, b, exit], reference:'r', fights:['f1'] }` | `catalogueRoutes(doc, 'm')` | `finished true`, `furthest 'exit'`, `owners []`, `name 'record'`, `hasName false` |
| 2 | a route whose last unit is not the exit is unfinished and furthest is that unit | units `[a, b, c]` | same | `finished false`, `furthest 'c'` |
| 3 | an exit merged into a unit key counts as the exit | last unit `'secret:591+exit'` (and `'exit+tag:30'`) | same | `finished true` |
| 4 | a unit key that only contains the letters of exit does not count | last unit `'got:exit door'` or `'exitless'` | same | `finished false` (split on `+` and compare whole parts) |
| 5 | stored finished, furthest and owners win over the derived values | stored `{ finished: false, furthest: 'b', owners: ['', 'player'], units: [a, b, exit] }` | same | values as stored |
| 6 | the name is the stored name, else the id; hasName tells which | `{ id:'x1', name:'record' }`, `{ id:'x2' }`, `{ id:'x3', name:'' }`, `{ id:'x4', name:'chaingun first', autoName:true }` (all with units) | same | names `['record','x2','x3','chaingun first']`; hasName `[true,false,false,true]`; the last keeps `autoName: true` |
| 7 | a route without units is returned flagged noUnits | `{ id:'old', cat:'m', name:'legacy' }` | same | `noUnits true`, `units []`, `furthest null`, `finished false`, `name 'legacy'`; the other routes have no `noUnits` (falsy) |
| 8 | the order is the file's order | five routes in a non-alphabetical, non-hash order with mixed finished/unfinished/no-units | same | ids equal the file order of that category |
| 9 | only the asked category is returned; the empty string is UV Speed | routes with `cat: 'm'`, `cat: 'o'`, `cat: ''` and one with no `cat` key | `(doc,'m')`, `(doc,'')`, `(doc,'x')` | `'m'` -> the m routes only; `''` -> the `''` route and the no-cat route (result `cat === ''`); `'x'` -> `[]` |
| 10 | with no category every route is returned in file order | same doc | `catalogueRoutes(doc)` | all routes, file order |
| 11 | reference, fights and unknown keys pass through | stored with `reference`, `fights: ['f1','f2']`, `extra: 1` | same | the result has them equal; a route with no `fights` has `fights []` |
| 12 | a doc with no routes gives an empty list | `{}`, `{ routes: [] }`, `{ map: 'x' }` | same | `[]` each |
| 13 | the result is a copy: changing it does not change the doc, and the doc is not changed | doc deep-frozen; push to `result[0].units` after a non-frozen build | same | no throw on the frozen doc; mutating the result leaves the doc deepEqual to a pre-copy |
| 14 | a route of the real file shape (two of them copied inline) reads back with its units unchanged | `record` and `speed` from `data/runs/strg/strg04/fights.json` (cat `'m'` and `''`) | same | `units` deepEqual the stored lists; `finished` true for both (both end with `exit`) |

14 tests.

## Files
Extend `test/unit/routecatalogue.test.mjs`. Inline fixtures only (nothing is read from `data/`).

## Expected RED
`catalogue.catalogueRoutes is not a function` in each test (AC1-AC3 results unaffected).

## Interfaces assumed
`catalogueRoutes(doc, cat)` and the route shape above. `hasName` and `noUnits` are additions the plan fixes so that AC4b
(`autoNames`) can tell a typed name from the id fallback, and the commands can list the routes they left out. If the
implementer wants other names for them, change this plan and AC4b together.

## Ambiguities
- AC wording "`owners` empty/unknown": plan = `[]` (no separate unknown marker).
- AC says "exit in it": plan = a `+`-separated part equal to `exit`.
- `finished` for a noUnits route is `false` (unknown), pinned only because commands print it; a later AC may change it.
