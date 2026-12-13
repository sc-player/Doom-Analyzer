# AC2 test plan: buildRoutes(runs, { cat })

Tier: unit. File: `test/unit/routecatalogue.test.mjs` (extend; append `describe('buildRoutes (BL23 AC2)', ...)`).

## Import note (keeps AC1 green during RED)
Do NOT add `buildRoutes` to the existing named import line: a missing named export fails the whole file at link time and would
turn the 10 AC1 tests red. Add one more line `import * as catalogue from '../../scripts/lib/routecatalogue.mjs';` and call
`catalogue.buildRoutes(...)` in the AC2 tests (also `describe` is added to the `node:test` import). After GREEN the implementer
may merge the imports.

## Interface (fixed)
```
buildRoutes(runs, { cat }) -> [ { id, cat, units, finished, furthest, owners } ]
```
- `runs`: one category's runs AND attempts, the `routeTree` input plus owner and kind, as `query.mjs` builds it
  (`list.map(r => ({ name, end, units: unitsOf(r) }))`):
  `{ name: string (unique), end: 'exit' | 'death' | 'reset', units: [{ key, tic }], kind?: 'run' | 'attempt', owner?: string }`.
  `owner` absent / undefined / '' = the user. `kind` is not needed for the result (ignored).
  The caller has already filtered by category; `cat` is only stored on the entries.
- Result: exactly the `routeTree(runs-without-owner).routes` list, in its order (finished fastest first, then attempts-only,
  most attempts first), each mapped to:
  - `id = routeId(cat, units)`, `cat` (as given; `undefined` -> `''`), `units` = the route's unit keys (strings, after
    `mergeUnits`, so `'a+b'` keys as routeTree gives them),
  - `finished` = `route.finished`, `furthest` = `units.at(-1)`,
  - `owners` = sorted, de-duplicated array of the owners of the runs in `route.runs` and the attempts in `route.attempts`
    (user = `''`, so `''` sorts first).
  - exactly these six keys: no `runs`, `attempts`, `best`, `furthest` tic, counts or names (decision 5).
- No I/O, input not modified, deterministic. No runs -> `[]`.

## Fixture (helper in the test file)
`run(name, end, keys, { owner, kind, step = 100 } = {})` -> `{ name, end, kind, owner, units: keys.map((key, i) => ({ key, tic: (i + 1) * step })) }`.
Set R:
- `u1` exit `[a, b, exit]` (user), step 100 -> exit tic 300
- `u2` exit `[a, c, exit]` owner `player`, step 120 -> exit tic 360
- `att1` death `[a, b]` owner `player` (prefix of the finished route 1)
- `att3` death `[a, c]` owner `zed` (prefix of finished route 2)
- `att2` death `[a, d, e]` owner `zed` (goes where no finished run went)
- `att5` death `[a, d]` owner `ann` (prefix of the attempts-only route)
- `att4` reset `[x]` (a single unit no route has: an early reset, no route)

Expected routes (order as routeTree): 
1. `[a, b, exit]` finished, furthest `exit`, owners `['', 'player']`
2. `[a, c, exit]` finished, furthest `exit`, owners `['player', 'zed']`
3. `[a, d, e]` not finished, furthest `e`, owners `['ann', 'zed']`

## Cases
| # | Test name | Setup | Action | Assertion |
|---|-----------|-------|--------|-----------|
| 1 | buildRoutes returns one entry per route tree route, finished fastest first then attempts-only | R | `buildRoutes(R, { cat: 'm' })` | length 3; `units` of the entries deepEqual the three lists above in that order |
| 2 | an entry has exactly id, cat, units, finished, furthest and owners | R | build | `Object.keys(e).sort()` equals `['cat','finished','furthest','id','owners','units']` for every entry (no counts, times, run names) |
| 3 | the id is routeId of the category and the units | R, cat `'m'` | build | every `e.id === routeId('m', e.units)`; `e.cat === 'm'`; a build with cat `'o'` gives different ids for the same units |
| 4 | finished is true only for a route some run exited on | R | build | `finished` is `[true, true, false]`; an attempt that is a prefix of a finished route (att1) does not make anything else finished |
| 5 | furthest is the last unit key, the exit unit for a finished route | R | build | `furthest` = `['exit','exit','e']` |
| 6 | the exit unit is in units only for a finished route | R | build | finished entries' units end with `exit`; the unfinished entry's units do not contain `exit` |
| 7 | owners lists each owner that finished or got an attempt onto the route, sorted, user as the empty string | R | build | owners as the table above |
| 8 | owners do not depend on the input order | R reversed (and rotated) | build | `owners` per route equal those of case 7 (match routes by units); the entries (id, units, finished, furthest, owners) are identical as a set |
| 9 | an attempt that reached only a unit no route has is no route and no owner | R | build | no entry contains `x`; no entry's owners changed by att4 (case 7 already holds) |
| 10 | a run with no units or an early reset adds nothing | R plus `run('z','reset',[])` | build | same result as without `z` |
| 11 | no runs gives no routes | `[]` | build | `[]` |
| 12 | only attempts give attempts-only routes, none finished | `[att2, att5]` | build | one entry `[a, d, e]`, `finished false`, `furthest 'e'`, owners `['ann','zed']` |
| 13 | the same route split differently is one route (mergeUnits) | `m1` exit `[a, b+c, exit]`; `m2` exit `[a, b, c, exit]` (b, c as separate units) | build | one entry, units `[a, 'b+c', exit]`, owners per the runs (user) |
| 14 | the same input gives the same output, and the input is not changed | R deep-frozen (`Object.freeze` on runs, unit arrays and units) | build twice | no throw; the two results deepEqual; `R` deepEqual its pre-copy |
| 15 | a finished run's owner counts even when it is not the fastest on its route | two finished runs on `[a, b, exit]`, user at step 100, `player` at step 150 | build | one entry, owners `['', 'player']` (the routeTree `runs` list has both) |

15 tests. Case numbers 2, 3 and 14 hold several assertions, each commented.

## Files
- Extend `test/unit/routecatalogue.test.mjs` (imports: `describe`, `routeId` already imported, `* as catalogue`, plus
  `routeTree` is NOT imported: the tests state expected values explicitly instead of comparing to the unit under reuse).
- No new helper files, no data.

## Expected RED
`catalogue.buildRoutes` is not exported: every AC2 test fails with `TypeError: catalogue.buildRoutes is not a function`
(AC1 tests stay green). Case 14 calls build first, so it fails the same way, not by accident.

## Interfaces assumed
`buildRoutes(runs, { cat })` as above; `routeId(cat, units)` (AC1); `routeTree`/`mergeUnits` from
`scripts/lib/routetree.mjs` used inside (not called by the tests).

## Ambiguities / notes for the implementer
- Owner of an attempt on an attempts-only route: routeTree's `route.attempts` holds the attempt names that match it by prefix,
  so a short attempt (`att5`) is an owner too.
- An attempt that matches several finished routes (prefix of both) adds its owner to each of them (routeTree's rule).
- `cat` `undefined` -> `''` (UV Speed has `cat: ''` in the real file).
