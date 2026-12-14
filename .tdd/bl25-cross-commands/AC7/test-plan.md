# AC7 test plan: routeDeaths (pure)

## Interfaces assumed
`scripts/lib/routedeaths.mjs`: `export function routeDeaths(routes, runs, attempts, regionAt)`
- `routes`: `catalogueRoutes` output (`{ id, name, units: [key], finished: bool, noUnits? }`). Routes with `noUnits` are left out of the result.
- `runs`: finished runs `[{ name, units: [key] }]` (unit keys as strings, in order). A run counts on a route when
  `followsRoute(units.map(key => ({ key })), route.units).match` (exact; merge/split as `followsRoute` does).
- `attempts`: `[{ name, units: [key], cause, killer, endSector, endX, endY, deathX, deathY, endTic }]` (units + attempts.csv fields, strings as read
  from csv). Counts on a route when `followsRoute(..., route.units, { attempt: true }).match`; on every route it matches (no finished-first rule). An
  attempt with no units matches no route.
- `regionAt(sector, x, y)` -> region id or null (as for `deathsByRegion`).
- Returns one object per route, in input order:
  `{ id, name, finished, attempts, finishRate, deaths, resets, topRegion, topRegionDeaths, topKiller, topKillerN }`
  - `finished`/`attempts`: counts; `finishRate = finished / (finished + attempts)`, `null` when both 0 (0 when finished 0, attempts > 0).
  - `deaths` = attempts with `cause === 'death'`, `resets` = the others.
  - `topRegion`: from `deathsByRegion(matchedAttempts, regionAt)`, the row with the most deaths (ties: the order `deathsByRegion` returns), only rows with deaths > 0; the region id (may be null for "no region"); `topRegionDeaths` its deaths. No deaths: `topRegion: null, topRegionDeaths: 0`.
  - `topKiller`: killer with most deaths summed over all rows' `killers` (ties: name ascending); `topKillerN` its count. None: `null`, 0.

## Files
Create `test/unit/routedeaths.test.mjs` (node:test, `describe('routeDeaths')`). Pure data, no helpers.

Shared data in the file:
```
routes: r1 {id:'r1',name:'r1',units:['a','b+exit'],finished:true}
        r2 {id:'r2',name:'r2',units:['a','c'],finished:false}
        r3 {id:'r3',name:'r3',units:['z'],finished:false}
regionAt = s => s === 1 ? 'yard' : s === 2 ? 'hall' : null   (arguments are numbers: Number(endSector))
attempt(name, units, cause, killer, endSector, endTic='100') -> { name, units, cause, killer, endSector: String(endSector), endX:'0', endY:'0', deathX:'', deathY:'', endTic }
```

## Cases
| test | setup | assertion |
|---|---|---|
| counts finished runs and prefix-matching attempts per route | runs f1,f2 units `['a','b+exit']`, f3 `['a','c+exit']`; attempts A1 `['a']` death POSS s1, A2 `['a']` death POSS s1, A3 `['a','c']` death TROO s2, A4 `['a']` reset s1, A5 `[]` reset s1 | r1: finished 2, attempts 3 (A1,A2,A4), finishRate 0.4, deaths 2, resets 1. r2: finished 0, attempts 4 (A1-A4), finishRate 0, deaths 3, resets 1. A5 (no units) and f3 count nowhere |
| an attempt that matches several routes counts on each | same data | A1 is in both r1 and r2 attempts (r1 3 + r2 4 = 7 > 5 attempts) |
| top region and top killer come from the deaths | same data | r1: topRegion `'yard'`, topRegionDeaths 2, topKiller `'POSS'`, topKillerN 2. r2: topRegion `'yard'` (2 deaths vs hall 1), topRegionDeaths 2, topKiller `'POSS'`, topKillerN 2 |
| a route nobody follows gives zeros | same data | r3: finished 0, attempts 0, finishRate `null`, deaths 0, resets 0, topRegion `null`, topRegionDeaths 0, topKiller `null`, topKillerN 0 |
| resets alone leave top region and killer null | route `['a']` unfinished, 2 resets in sector 1 | deaths 0, resets 2, topRegion null, topKiller null, finishRate 0 |
| ties go to the first region of deathsByRegion and the first killer by name | route `['a']`: deaths TROO s1, TROO s1, POSS s2, POSS s2 | topRegion `'hall'` (2 vs 2 deaths, equal attempts, id order), topKiller `'POSS'` (2 vs 2, name order) |
| the killer is summed over regions, the region by deaths | route `['a']`: deaths POSS s1; TROO s2; TROO s2 | topRegion `'hall'` (2), topKiller `'TROO'` (2) |
| a run split where the route joins units still follows it | route `['a+b','x+exit']` finished, run units `['a','b','x+exit']` | finished 1 |
| a finished route that no finished run follows has rate 0 only with attempts | route r1, no runs, one attempt `['a']` death | finished 0, attempts 1, finishRate 0; with no attempts either: finishRate null |
| routes without units are left out | routes `[{id:'n',name:'n',units:[],finished:false,noUnits:true}, r1]` | result has 1 entry, id `'r1'` |
| result keeps the input route order | routes `[r3, r1, r2]` | ids `['r3','r1','r2']` |
| a death in a place no region covers has a null top region with its deaths | route `['a']`, 1 death POSS endSector 9 (regionAt null) | topRegion `null`, topRegionDeaths 1, topKiller `'POSS'` |

(Split the table into about 10 tests; the first four share one fixture built in a `before`/helper function, not shared mutable state.)

## Expected RED
`scripts/lib/routedeaths.mjs` does not exist: every test file import fails with `ERR_MODULE_NOT_FOUND` (the whole file fails to load; that is the RED for a new module, acceptable). Once a stub exporting `routeDeaths` returning `[]` exists, each fails by assertion on an undefined entry or a wrong count.

## Notes
- `routes list` / `listRoutes` puts an attempt only on finished routes it starts when it starts any, else on unfinished ones. `routeDeaths` per the brief counts on each prefix-matching route (like `stats attempts`), so for the same data the two attempts counts differ on unfinished routes that share a start with a finished one. AC9 ("matches routes list counts") must compare finished only, or the attempt counts on routes that no finished route prefixes. Decide before AC9.
