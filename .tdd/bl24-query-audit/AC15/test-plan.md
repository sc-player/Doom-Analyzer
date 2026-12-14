# AC15 test plan: F2, `region` is the region id, `regionName` the display name

## Decisions (the contract the tests pin)
1. `region` = what `regions.at()` returns = the `id` of `map regions`; `regionName` = `regions.name(id)` = the `name` of `map regions`. In JSON rows and CSV columns, `regionName` directly after `region`.
2. `name` meaning the region's name is renamed `regionName` (stats regions, stats ammo, map deaths, run route, run ammo). `name` stays where it is something else: a pickup's name (map pickups items, stats pickups, run pickups).
3. A row with no region: `region: null`, `regionName: null` (CSV: two empty cells). Without `map/region-map.json` the commands that print region only when available (milestones, sectors, bursts, run pickups) carry neither key (as today).
4. Sector in two regions (map pickups / stats pickups; `region-map.json` `sectorRegions[s]` has 2 ids): `region: null`, `regionName` = the names joined with ` / ` in `sectorRegions` order (as today). Why: `region` must be one real id so a join on it never misses silently; the first id would hide the second; a joined id would match nothing in `map regions`. The names stay exact in `regionName`. Counts rows in `map pickups` stay one row per (joined names, kind): distinguishable by `regionName`, so two-region rows are never merged with the "no region" row (`regionName: null`).
5. `map regions` keeps `id`, `name` (its row IS the region, and it is the oracle of the tests). Its CSV lacks `id` today: not changed here (noted as follow-up).
6. `routes deaths`: `topRegion` (a name today) becomes the id and `topRegionName` the name (it is a region field: found by grep, not in the AC list). Text column `topRegion` keeps showing the name.
7. Not touched (AC17 owns herding: `region`/`regionName` on fight rows, `fight` field, `regions` extra; `map brief` key `region` strings; `run compare --by regions`, `routes regions` blocks, `stats sections`: from/to labels in display text, no region field).
8. Text tables unchanged (names, `-` for none, `(no region)` in map deaths).

## Before / after (scripts/query.mjs; producers: `loadPlaced`/`regionOfSector`, `withRegion`/`regionOf`, `case 'stats-pickups'|'stats-ammo'|'bursts'|'pickups'|'sectors'|'route'|'ammo'|'deaths'|'regions'|'milestones'`, `routes-deaths`)
| command | JSON rows before | JSON rows after | CSV header after |
|---|---|---|---|
| map pickups | counts `{region: name\|joined\|null, kind, count, secret}`; items `{id,name,kind,x,y,region: name,secret}` | counts `{region: id\|null, regionName, kind, count, secret}`; items `{id,name,kind,x,y,region,regionName,secret}` | `region,regionName,kind,count,secret` |
| stats pickups | `{id,name,kind,region: name,secret,took,runs,medianTic,firstTic,lastTic}` | `region` id, `regionName` after it (`name` stays the pickup's) | `id,name,kind,region,regionName,secret,took,runs,medianTic,firstTic,lastTic` |
| run milestones | milestone + `region: name` | `region` id, `regionName` | `tic,time,id,region,regionName,label` |
| run sectors | `{sector,region: name,a,b,delta}` | `region` id, `regionName` | `sector,region,regionName,a,b,delta` |
| stats bursts | burst + `region: name` | `region` id, `regionName` | `section,region,regionName,run,start,best,pb,gain,things` |
| run pickups | item + `region: name` (+ `who`) | `region` id, `regionName` (`name` stays) | `who,name,thing,tx,ty,at,region,regionName,section,runS,pbS` |
| stats regions | `{region: id, name, ...}` | `{region: id, regionName, ...}` (no `name`) | `region,regionName,pbFirst,pb,best,bestRun,pbKills,bestKills,median,runs,loss,deaths,resets,context` |
| stats ammo | `{region: id, name, key, ...}` | `{region, regionName, key, ...}` | `region,regionName,key,ammo,pb,...` (the old `name` slot) |
| map deaths | `{region: id\|null, name, attempts, ...}` | `{region, regionName, ...}` | `region,regionName,attempts,deaths,resets,medianEnd` |
| run route | visits `{region: id, name, enter, tics}`; item rows `{got,kind,tic}` | visits `{region, regionName, enter, tics}`; item rows unchanged | CSV was the display rows (`at,step,time`): becomes `at,region,regionName,step,time` (item rows: both empty; `step` still the name) |
| run ammo | visits `{region: id, name, ...}` | `{region, regionName, ...}` | CSV was display rows with `region` = name: becomes `at,region,regionName,time,<ammo labels>,weapons` with `region` = id |
| routes deaths | `topRegion: name\|null` | `topRegion: id\|null`, `topRegionName` | `...,resets,topRegion,topRegionName,topKiller` |
| map regions | `{id,name,group,sectors,monsters}` | unchanged | unchanged |

## Cases

### A. Table test over every command (new `describe('region and regionName on every command (BL24 AC15)')` at the END of `test/unit/query-cli.test.mjs`)
Fixture (local helpers, same file: `setup`, `withRegions`, `withAttempts`, `put239`, `ammoTrace`, `cli`, `json`; add `parseCsv` import from `scripts/lib/demo.mjs` if not there):
- `names(sb)`: after `withRegions(sb)` rewrite `map/region-map.json` with region names `yard`->`front yard`, `hall`->`main hall`, `exit`->`exit room` (every name differs from its id, so an id/name mix-up cannot pass) and add `sectorRegions: {1:['yard'], 2:['hall'], 3:['exit'], 5:['hall','exit']}` (sector 4 absent = no region).
- `placed(sb)`: write `map/things.json` = 5 things `{id,x,y,type,name,category,sector,spawns:true}`: id1 Medikit (64,32) health sector 1 (the position run pickups already matches); id2 (200,40) ammo sector 2; id3 (330,40) armor sector 3; id4 (40,100) ammo sector 4; id5 (90,100) ammo sector 5. Write `map/sectors.json` = `[0..5].map(id => ({ id, secret: false }))`.
- Two sandboxes per entry: plain (`setup`, withRegions, names, placed, withAttempts) and `ammo: true` (same + `put239(sb, ammoTrace())`; used only by stats ammo and run ammo, because it changes 239's milestones).
- Oracle: `map regions --json` rows -> `ID_NAME = Map(id -> name)`; must equal `{yard:'front yard', hall:'main hall', exit:'exit room'}` (guards the fixture).

Entries (`args` after `strg/strg04`, all with `--cat m`; `minRegion` = rows whose region is not null, hand-counted; `noName` = rows must not have a `name` key):
| entry | args | minRegion (expected non-null regions) | noName |
|---|---|---|---|
| map pickups (rows) | `map pickups` | 3 (exit armor, yard health, hall ammo) | no |
| map pickups (items) | same, `items` | 3 | no |
| stats pickups | `stats pickups` | 3 | no |
| run milestones | `run milestones 239` | 4 (hall, exit, exit, exit) | no |
| run sectors | `run sectors 239 pb` | 3 (yard, hall, exit) | no |
| stats bursts | `stats bursts --n 3` | 1 (yard: the kills are in sector 1) | no |
| run pickups | `run pickups 239` | 1 (PB's MEDI at tic 5, yard) | no (`name` = pickup) |
| stats regions | `stats regions` | 3 | yes |
| stats ammo (ammo sandbox) | `stats ammo` | 1 | yes |
| map deaths | `map deaths` | 2 (hall, yard) | yes |
| run route | `run route 239` | 3 (visit rows; item rows lack the keys and are skipped) | yes |
| run ammo (ammo sandbox) | `run ammo 239` | 3 | yes |

For each entry, two subtests (`t.test`), one JSON and one CSV:
- JSON (`--json`, rows = `out.rows`, for map pickups also `out.items`): for every row that has a `region` key: `region === null || ID_NAME.has(region)`; `regionName === (region === null ? <row's expected joined/null name> : ID_NAME.get(region))`; `'regionName' in row`; if `noName`: `'name' in row === false`; the count of rows with `region !== null` is >= `minRegion`. Rows without a `region` key are only item rows of run route.
- CSV (`--csv`, `parseCsv`): header includes `region` and `regionName` with `indexOf(regionName) === indexOf(region) + 1`; for each row `region === '' || ID_NAME.has(region)` and `regionName === (region === '' ? any : ID_NAME.get(region))`; count of non-empty `region` >= `minRegion` (run route CSV: visit rows only).
The "two-region" item and the "no region" item (map pickups, stats pickups) are asserted separately in section B, not by the generic loop (their regionName is not an `ID_NAME` value).

### B. Specific tests
| test | file | setup | action | assertion |
|---|---|---|---|---|
| `map pickups: region is the id and regionName the name; a sector in two regions has region null and the names joined; no region has both null` | query-cli (describe above) | plain sandbox | `map pickups --json` | `rows` as a set (sorted by regionName then kind) deepEqual: `{region:'exit',regionName:'exit room',kind:'armor',count:1,secret:0}`, `{region:'yard',regionName:'front yard',kind:'health',count:1,secret:0}`, `{region:'hall',regionName:'main hall',kind:'ammo',count:1,secret:0}`, `{region:null,regionName:'main hall / exit room',kind:'ammo',count:1,secret:0}`, `{region:null,regionName:null,kind:'ammo',count:1,secret:0}`; items: id5 `region null, regionName 'main hall / exit room'`; id4 `null/null`; id3 `region:'exit', regionName:'exit room'`; every item has exactly keys `id,name,kind,x,y,region,regionName,secret` |
| `map pickups --csv header and empty cells` | same | same | `--csv` | header exactly `region,regionName,kind,count,secret`; lines include `exit,exit room,armor,1,0`, `,main hall / exit room,ammo,1,0`, `,,ammo,1,0` |
| `map pickups text still shows names` (pin) | same | same | text | lines match `/^front yard\s+health\s+1\s+0$/`, `/^main hall \/ exit room\s+ammo/`, `/^-\s+ammo\s+1\s+0$/`; no `yard,` ids column |
| `stats pickups: region id and regionName; name stays the pickup's` | same | plain | `stats pickups --json` | item id1: `name === 'Medikit'`, `region 'yard'`, `regionName 'front yard'`; item id5: `region null`, `regionName 'main hall / exit room'`; item id4 `null/null`; header of text unchanged `/^id\s+name\s+kind\s+region\s+secret\s+took\s+median$/` |
| `stats regions row has no name key; map deaths and run route likewise` (exact rows) | same | plain | `stats regions --json` row `exit` | `regionName 'exit room'`, `region 'exit'` (covered by the table; this test pins exact object for `exit` row of `run route 239`: `{region:'exit', regionName:'exit room', enter:70, tics:51}` and for `map deaths`: first row `{region:'hall', regionName:'main hall', attempts:2, deaths:2, resets:0, killers:[{killer:'SKEL',n:2}], medianEnd:600}`) |
| `without regions the commands carry neither region nor regionName` (pin, passes today for the absent keys) | query-cli | `setup` only (no withRegions) | `run milestones 239`, `run sectors 239 pb`, `run pickups 239`, `stats bursts --n 3` `--json` | no row has `'region' in row` nor `'regionName' in row` |
| `text tables keep the names` (pin) | query-cli | plain | text of `run milestones 239`, `run sectors 239 pb`, `stats regions`, `map deaths`, `run route 239` | each stdout matches `/main hall/` and `/exit room/`, and (for the 3 that print a region id-looking column) never prints `\bhall\b` as a standalone token: i.e. `!/(^|\s)hall(\s|$)/m.test(stdout)` (ids `hall`/`exit` never appear alone; `yard` is in `front yard`) |
| `routes deaths: topRegion is the id, topRegionName the name` | query-routes-deaths | `fixture(t)` then rewrite `s.md/map/region-map.json` setting names to `front yard`/`main hall`/`exit room` (read, map `regions[].name`, write) | `s.q('routes','deaths','--cat','m','--json')`, `--csv`, text | `rec.topRegion === 'yard'`, `rec.topRegionName === 'front yard'`, same for `ao`; the null row (player, no deaths): `topRegion null`, `topRegionName null`; CSV header `route,id,finished,attempts,finishRate,deaths,resets,topRegion,topRegionName,topKiller`; text row contains `front yard` |

New tests: table 12 entries x 2 subtests = 24 subtests in one `test` (async `t.test`, as AC13/14), + 7 specific tests (31 assertions groups, 8 `test` blocks counting the table).

## Existing tests whose reads change (update deliberately)
query-cli.test.mjs: l.193-195 stats regions deepEqual: `name:` -> `regionName:` (3 rows); l.203 milestone pairs -> `[['tag:3','hall'],['tag:4','exit'],['line:12','exit'],['exit','exit']]` (ids; fixture names unchanged there) and add a `regionName` pair check `'exit room'`; l.205 sectors -> `['yard','hall','exit']` ids; l.233-234 run route: `name:` -> `regionName:`; l.371-372 map deaths: `name:` -> `regionName:`; l.504 run ammo: `v.name` -> `v.regionName`. Unchanged: l.592-623 herding (AC17), l.1205, 1847, 1868, 2436, 2516 (`hall` is id = name), 2560, 2568; texts l.454, 1858.
query-map-pickups.test.mjs: l.54-59 COUNTS -> add `regionName` and use ids (`exit` for `exit room`; `hall`/`yard` same); l.83 `armor.region` `'exit room'` -> `'exit'` + `regionName 'exit room'`; l.92 header `region,regionName,kind,count,secret`; l.94 line `exit,exit room,ammo,1,1`; l.110 add `regionName null`; l.121 `region` null, `regionName 'hall / yard'`; l.128 COUNTS; text l.69-71, 114 unchanged.
query-stats-pickups.test.mjs: l.138 add `regionName: 'hall'`; l.148 header `id,name,kind,region,regionName,secret,took,runs,medianTic,firstTic,lastTic`; l.242 add `regionName null`; text header l.114 unchanged.
query-stats-ammo.test.mjs: l.128 `name: 'hall'` -> `regionName: 'hall'`; l.130 `shell.name` -> `shell.regionName`; l.139 header `region,regionName,key,ammo,pbSpent...` exactly as today with `name` -> `regionName` (`region,regionName,key,ammo,pb,pbPickedUp,pbHeld,best,median,pickedUp,runs`); l.81 rowOf unchanged.
query-routes-deaths.test.mjs: l.15 HEADER (CSV) -> `...,topRegion,topRegionName,topKiller`; l.55, 62 `topRegion` unchanged ids (`yard`; id = name there), l.72 null stays; text header l.91 unchanged.
query-attempts-as-runs.test.mjs l.133-139: reads `x.region` ids only: unchanged. query-stats-json-shape, query-groups, query-fights: no region reads. test/integration/query.test.mjs l.96-97 `.region` ids unchanged; l.120 `assert.ok(r.name, ...)` -> `r.regionName`. test/slow/query-cross.test.mjs: no region reads (pickups/ammo shape only): unchanged. test/unit/pickups.test.mjs, ammostats, timeline: unchanged if the library functions keep their signatures (the id/name split may be done in `scripts/query.mjs`; if the planner changes `placedPickups`, its 7 uses change).

## Files
- edit `test/unit/query-cli.test.mjs` (new describe at the end, the l.193-504 updates), `query-map-pickups`, `query-stats-pickups`, `query-stats-ammo`, `query-routes-deaths`, `test/integration/query.test.mjs`. No new helper file.
- code (for the planner): `scripts/query.mjs` (`loadPlaced`/`regionOfSector`: keep the joined name for grouping/sorting, add id (single id else null); `regionOf`/`withRegion` -> `{ region: id, regionName }`; stats-pickups/stats-ammo/regions/deaths/route/ammo/routes-deaths rows and CSV column lists; `bursts` CSV rows; `route`/`ammo` CSV rows with `region`+`regionName`), `scripts/CLAUDE.md` and the header comment (l.56) where they name `name`, docs `docs/query-audit.html`.

## Expected RED
- Table JSON subtests: `region` entries that hold a name (map pickups `exit room`, milestones/sectors/bursts/run pickups `front yard`...) -> `region 'front yard' is not an id of map regions`; entries with id already (stats regions, stats ammo, map deaths, run route, run ammo) -> `'regionName' in row` false: `expected true`. `routes deaths` and noName checks likewise (`'name' in row` true).
- Table CSV subtests: header lacks `regionName` (`indexOf` -1) for every entry; map pickups/stats pickups/milestones/sectors/bursts/run pickups additionally `region` cell not an id; run route/run ammo CSV lack the `region` column (route) or hold a name there (ammo).
- Specific tests: deepEqual diffs (`regionName` missing, `region` name vs id, `name` present); map pickups two-region item `region: 'main hall / exit room'` vs `null`; CSV header strings differ.
- Passes already (pins, not RED): without-regions, text-tables, `map regions` oracle guard.
- No test fails for an unrelated reason: stats ammo/run ammo sandboxes use `put239(ammoTrace())` as the existing ammo tests; if `stats bursts --n 3` or `stats ammo` produce no row on this fixture the `minRegion` check would fail for the wrong reason: the existing l.2441 bursts test and the 239 ammo trace show they do (verify at RED, adjust `minRegion` not the assertion).

## Interfaces assumed
CLI only (`--json`, `--csv`, text) of the 13 commands above; fields `region` (id|null), `regionName` (string|null), `topRegion`/`topRegionName`; `map regions --json` rows `{id,name}` as oracle; CSV via `parseCsv`. No new flags.

## Ambiguities
1. `run route` and `run ammo` CSV today are the display tables (names); making them carry `region` id + `regionName` is a CSV change beyond JSON (decision 1/CSV table). If the user prefers CSV unchanged there, drop those two CSV subtests.
2. `routes deaths` rename (`topRegion` -> id, `topRegionName`) is outside the AC's list; drop its test and the l.15 HEADER change if not wanted.
3. Two-region sector: `region: null` loses the ids in JSON (only the joined names remain). Alternative: add `regions: [ids]` to items (JSON only). Not planned.
4. `map regions` CSV has no `id` column (cannot join CSV region listing to other CSVs): not changed, suggest a follow-up item.
5. `stats herding` / `run herding` region fields are left to AC17 (they carry `region` id plus `name`, and `from`/`to`/`fight` names).
