# AC22 test plan: review nits, herding CSV and ids, runs byRegion/end, loadPlaced ids, out() without the hidden branch

Five fixes (decisions are the user's; text output of every command stays byte-identical).

## Decisions (the contract the tests pin)
1. `stats herding --csv` and `run herding --csv` print the shared fight rows (the JSON `rows`), header
   `run,fight,region,regionName,startTic,endTic,regions,regionNames,kills,strays`. `toCsv` writes an array as `String(v)` (comma-joined, then
   quoted), which is ambiguous, so the command maps the two array columns itself: `regions` and `regionNames` joined with `;`
   (`exit;hall`, `exit room;hall`; one entry = the plain value). Text unchanged. `strayKills` stays JSON-only (and in the run text).
2. Kill rows (`run herding` `strayKills`, `stats herding --things` rows; `killOut`): `from`/`to` (names) are replaced by
   `fromRegion`, `fromRegionName`, `toRegion`, `toRegionName` (`spawn.region` / `death.region` ids, `null` when none, the name `null` then too:
   `regions.name(null)`). `spawn`/`death` objects keep their `region` id (unchanged). A thing never killed keeps its row without the four
   keys (as it has no `from`/`to` today). The text tables still show names (`from`, `to` columns from the `...Name` fields).
3. `stats herding` `runs[]` = `{ run, time, timeTics, end, strays, fights, byRegion }`: `end` = the run's `end` (`'exit'` for a finished run,
   `'death'`/`'reset'` for an attempt; same values as `map runs`), `byRegion` = strays per fight region keyed by region ID, zero-filled over
   every id in the `regions` extra (insertion order = `regions` order). `herdingAcross` already returns `byRegion` per run; `end` is passed
   through from the results (the old shape had `byRegion` only; `end` was never in it, it is the user's request to carry it).
4. `loadPlaced`: each item's `regions` = `rm.sectorRegions[sector] ?? []` (ids, in order); `region` = that id when there is exactly one, else
   `null`; `regionName` = the names joined with ` / ` (unchanged), `null` for none. No name -> id lookup. Items (`map pickups` `items`, `stats
   pickups` `rows`) get the `regions` array; JSON only (CSV columns unchanged). `map pickups` counts rows keep their keys; they are grouped by name as
   today (two regions with one name give one row, by the project rule that a shared name is on purpose), and `region` of a count row =
   the id its items share when all agree on one id, else `null`.
5. `out()` loses the branch that rewrote `regionName` -> `region` when `text` is null. Callers that passed no text and have `regionName` in
   `cols`: `run milestones` (~l.965, `rc`), `stats bursts` (~l.1188, `rc`), `run pickups` (~l.1200, `rc`). Each passes its text rows explicitly
   (`table(rows.map(r => 'regionName' in r ? { ...r, region: r.regionName } : r), cols minus regionName)`, a local helper). Checked
   by hand: every other `out(` with `regionName` in cols passes text (`stats pickups`, `stats ammo`, `run sectors`, `run route`, `run ammo`,
   `map deaths`, `stats regions`) or has none (`map pickups` prints itself).

## Cases

### A. test/unit/query-cli.test.mjs, in `describe('scripts/query.mjs herding (BL14)')` (uses `herdingSb`, `herdCli`, ROW189, ROW239)
| test | setup | action | assertion (hand-checked from ROW189 / ROW239) |
|---|---|---|---|
| `stats herding --csv is the fight rows` | `herdingSb` | `stats herding --cat m --csv` | stdout lines exactly: `run,fight,region,regionName,startTic,endTic,regions,regionNames,kills,strays`, `strg04m-00189,1,exit,exit room,80,85,exit,exit room,6,6`, `strg04m-00239,1,yard,yard,10,15,yard,yard,6,0` (300 has no fight: no row); trailing newline |
| `run herding --csv is the fight row, regions joined with a semicolon` | `herdingSb` + the existing edit that moves kills 5 and 6 to the hall (copy of the l.762 setup) | `run herding 189 --cat m --csv` | 2 lines: same header; row `strg04m-00189,1,exit,exit room,80,85,exit;hall,exit room;hall,6,6` (the 6 strays still count: the rewrite only moves the death x; recompute from the JSON `strays` of the same run if the count differs) |
| `herding --csv rows equal the --json rows` | `herdingSb` | both commands, `--csv` and `--json` | for `run herding 189` and `stats herding`: `parseCsv(csv)` rows deepEqual the JSON `rows` with `regions`/`regionNames` joined by `;` and numbers as strings (guards a column added to one side only) |
| `run herding strayKills carry region ids and names` | `herdingSb`, then rename regions in `region-map.json`: yard -> `front yard`, exit -> `exit room` stays, hall -> `main hall` (name differs from id for `yard`, so a name/id mix-up fails) | `run herding 189 --json` | each of the 6 `strayKills`: `[fromRegion, fromRegionName, toRegion, toRegionName]` = `['yard','front yard','exit','exit room']`; `'from' in s` and `'to' in s` false; `s.spawn.region === 'yard'`, `s.death.region === 'exit'` |
| `stats herding --things rows carry region ids and names` | same renamed sandbox | `stats herding --things 1,2 --json` | 189's two rows `[id, fromRegion, fromRegionName, toRegion, toRegionName]` = `[1,'yard','front yard','exit','exit room']`, `[2, ...]`; 239's rows (killed in the yard, tx 40) `['yard','front yard','yard','front yard']`; no row has `from`/`to` |
| `stats herding runs carry end and byRegion keyed by region id, zero-filled` | `herdingSb` | `stats herding --json` | `x.runs` deepEqual `[{run:'strg04m-00189',time:'0:02.86',timeTics:100,end:'exit',strays:6,fights:1,byRegion:{exit:6}}, {run:'strg04m-00300',...,timeTics:110,end:'exit',strays:0,fights:0,byRegion:{exit:0}}, {run:'strg04m-00239',...,timeTics:120,end:'exit',strays:0,fights:1,byRegion:{exit:0}}]`; keys of each `byRegion` equal `x.regions.map(r => r.region)` |
| `stats herding byRegion has an entry for every region with strays, sorted as regions` | `herdingSb` + the hall edit (kills 5 and 6 die in the hall) | `stats herding --json` | the fight's region stays `exit` (most kills), so `byRegion` = `{exit:6}` only; `regions` = `[{region:'exit',...}]`. Use instead a second run with a fight in the yard that has strays: skip if no hand-checkable fixture (see Ambiguities) |

### B. test/unit/query-attempts-as-runs.test.mjs, extend `herding --all has a row per run, attempts included`
| test | setup | action | assertion |
|---|---|---|---|
| (same test, extra assert) | existing `setup` + `withRegions` | `stats herding --cat m --json` | `runs.map(r => r.end)` = `['exit','exit',X,Y]` where X, Y are the `end` of attempts 00001 and 00002 as `map attempts --json` reports their `cause`/end (read from the fixture: coder fills in, hand-check against `attempts.csv` rows `death`/`reset`); no `end` is `undefined` |

### C. test/unit/query-map-pickups.test.mjs (new tests in the existing describe; helpers `setup(t, { sectorRegions })`, `fixture`, `regionMapOf`, `thing`, `json`)
| test | setup | action | assertion |
|---|---|---|---|
| `items carry the ids of every region of their sector` | `setup(t, { sectorRegions: { ...SECTOR_REGIONS, 2: ['hall', 'yard'] } })` | `map pickups --json` | item 4 (sector 2): `regions ['hall','yard']`, `region null`, `regionName 'hall / yard'`; item 1 (sector 0): `regions ['yard']`, `region 'yard'`; item 6 (sector 3): `['exit']`; every item's `regions` is an array; `out.rows` deepEqual the counts of the existing two-region test (unchanged keys: no `regions` key in count rows) |
| `a sector in no region has an empty regions list` | `setup` with `things: [...THINGS, thing(11,'ammo',4)]` (as the existing no-region test) | `--json` | item 11: `regions []`, `region null`, `regionName null` |
| `a region named like two joined regions does not take their items` | `sectorRegions {0:['a','b'], 1:['c'], 2:['a'], 3:['b']}`; after `fixture`, rewrite `region-map.json` regions `[{id:'a',name:'north'},{id:'b',name:'south'},{id:'c',name:'north / south'}]` (3 things: ammo in sector 0, 1, 2) | `--json` | item in sector 0: `region null`, `regionName 'north / south'`, `regions ['a','b']`; item in sector 1: `region 'c'`, `regionName 'north / south'`, `regions ['c']`; item in sector 2: `region 'a'` |
| `two regions with one name keep their own ids on the items` | regions `[{id:'r1',name:'cave'},{id:'r2',name:'cave'}]`, `sectorRegions {0:['r1'],1:['r2']}`; things: ammo in sector 0 and 1 (ids 1, 2) | `--json` | item 1 `region 'r1'`, item 2 `region 'r2'` (both `regionName 'cave'`); `rows` is one row `{region:null, regionName:'cave', kind:'ammo', count:2, secret:0}` (grouped by name; ids disagree so null); text shows `cave  ammo  2  0` |

### D. test/unit/query-stats-pickups.test.mjs
| test | setup | action | assertion |
|---|---|---|---|
| `rows carry regions: the ids of the sector's regions` | `fixture` default, and a variant with `2: ['hall','yard']` | `stats pickups --json` | default: item 4 deepEqual (existing l.138 object) plus `regions:['hall']`; variant: item 4 `region null, regionName 'hall / yard', regions ['hall','yard']`; a no-region item `regions []` (the existing l.236 setup) |
| `a region named like two joined regions does not take their items` | same regions as the map pickups case, stats fixture with 3 placed items | `--json` | same three asserts on `region`, `regionName`, `regions` as above |

### E. text goldens for the `out()` change (pass before and after: golden pins), new `describe('out() prints region names without a hidden rewrite (BL24 AC22)')` at the end of query-cli.test.mjs
| test | setup | action | assertion |
|---|---|---|---|
| `run milestones, stats bursts and run pickups text show the region name in the region column` | `setup`, `withRegions`, `names(sb)` (front yard / main hall / exit room), `placed(sb)`, `withAttempts` (the AC15 `regionSb` helper, reuse it: move it above or call it from the same describe) | the three commands as text, `--cat m` (bursts `--n 3`, milestones/pickups of 239) | stdout of each equals the golden string captured BEFORE the change by running the test with `console.log` (writer captures the three strings from the pre-change code and pastes them); each contains the name `exit room` or `main hall` and never the id alone in the region column |
| `out has no region-name rewrite and the three callers pass their text` | none | read `scripts/query.mjs` source | no line matches `/'regionName' in r \? \{ \.\.\.r, region: r\.regionName \}/` inside `const out =`'s body; `out`'s last text line is `else console.log(table(rows, cols))` (this is the only RED for fix 5: a refactor has no other behaviour to fail) |

## Existing tests that change (by file and content)
| file / test | change |
|---|---|
| query-cli l.674 `run herding --json rows are fight rows` | the `strayKills.map(s => [s.fight, s.id, s.name, s.from, s.to, ...])` reads `s.fromRegionName`, `s.toRegionName` (values `'yard'`, `'exit room'`: same) |
| query-cli l.694 `stats herding --json rows are the same fight rows` | the `x.runs` deepEqual gets `end:'exit'` and `byRegion` per run (see A); `gone:['byRegion']` stays (top level) and the per-row `'byRegion' in r` loop stays (fight rows) |
| query-cli l.727 `stats herding --things adds fight number...` | `k.to` -> `k.toRegionName` (values unchanged) |
| query-cli l.754 `herding text is unchanged`, l.762 `a fight whose death regions differ`, l.777 and l.789 text tests | no change: golden text pins (the strays table, `also` column, run table, things table) |
| query-cli l.2247 BL24 AC18 bare tic names | no change (new keys are not tic names) |
| query-cli AC15 describe: ENTRIES `map pickups (items)` key list at ~l.2860 `Object.keys(i).sort()` | add `'regions'` to the expected keys |
| query-cli AC15 `every command ... region id or null` table | no change (it reads `region`/`regionName` only; items satisfy it; `regions` is ignored) |
| query-stats-pickups l.138 (`by(4)` deepEqual) | add `regions: ['hall']` |
| query-map-pickups l.74 `--json carries rows and items`, l.98 shape, l.120 `a sector in two regions names both` | no change (they read keys that stay); the COUNTS deepEqual stays |
| query-map-pickups / query-stats-pickups `--csv` header tests | no change: golden (CSV has no `regions` column) |
| test/integration/query.test.mjs l.169-176 (BL14 real data) | `caco(..).from` -> `.fromRegionName`; the loop `s.from && s.to && s.from !== s.to` -> `s.fromRegion && s.toRegion && s.fromRegion !== s.toRegion` |
| test/integration/query.test.mjs l.183-185 | `k.to` -> `k.toRegionName` |
| test/slow/query-cross.test.mjs l.129 (`region` is null or an id) | no change: the new keys are `fromRegion`/`toRegion`, not `region`; `byRegion` keys are ids (not read) |
| query-attempts-as-runs l.186 | extra `end` assert (B) |
| test/unit/herding.test.mjs, pickups.test.mjs, query-stats-json-shape, query-field-names, query-options, query-docs | no change (libs unchanged: `herdingAcross` already returns `byRegion`; `placedPickups` unchanged) |

Golden text tests (must be identical before and after): the four herding text tests above, `stats groups text is unchanged`, the map/stats pickups text tests (`^id\s+name...` l.114, `-\s+ammo` l.~113), test E. Whole-output reference for a manual diff: re-run `output/bl24-baseline/after.sh <dir>` and `diff -r output/bl24-baseline/after6 <dir>` for the text files 01-35: must be empty (the JSON/CSV files 36-69 change for 18, 19, 29, 53, 54, 62, 63 on purpose: 53/54 from/to and runs, 62/63 `regions`, and the CSV of 18/19 is not in the list because the list's text/JSON only).

## Expected RED
- A `stats herding --csv`: header today `run,time,strays,exit room` vs the fight-row header; `run herding --csv`: header `fight,at,monster,...` (stray table). `rows equal --json` fails the same way.
- A strayKills / things: `s.fromRegion` is `undefined` (deepEqual `[undefined,...]` vs `['yard','front yard',...]`); `'from' in s` true.
- A `runs`: deepEqual diff, `end` and `byRegion` missing. byRegion keys test: `Object.keys(undefined)` TypeError.
- B: `end` undefined for every run (`['exit','exit',X,Y]` vs `[undefined x4]`).
- C `ids of every region`: `item.regions` undefined (`deepEqual undefined vs ['hall','yard']`); `no region`: undefined vs `[]`. `named like two joined regions`: item in sector 0 has `region 'c'` (idOfName hit) instead of `null`. `one name`: both items `region 'r2'` (Map keeps the last id) instead of `'r1'`.
- D: `regions` undefined; same collision failures.
- E golden: passes already (golden text pin, not RED). Source test: fails while the rewrite line is in `out`.
- Fix 5 has no behaviour RED: the source test plus the golden are the evidence.

## Interfaces assumed
CLI/JSON names above only: CSV header `run,fight,region,regionName,startTic,endTic,regions,regionNames,kills,strays` (arrays `;`-joined); kill rows
`fromRegion,fromRegionName,toRegion,toRegionName`; `runs[]` `end`, `byRegion`; item `regions`. No new flags, no library signature changes (`herdingAcross`, `fightRows`, `placedPickups` untouched; `runs[].end` read from `results[].end`).

## Ambiguities
- `;` as the array separator in the CSV (the user said `' / '` or `;`): `;` chosen because `' / '` is already the two-regions joiner in `regionName` of pickups; a one-line change.
- `end` in `runs[]`: the pre-AC17 shape had no `end` (only `byRegion`, and `herdingAcross` sorted by `end` internally); I plan it as `'exit' | 'death' | 'reset'` per `map runs`. If the user means something else (e.g. only death/reset, finished = null), the B assert changes.
- Count rows of `map pickups` when two regions share a name: one merged row, `region null` (new rule in decision 4); the user may prefer one row per id.
- The `byRegion` non-trivial fixture (a run with strays in two fight regions) needs a new trace in `withHerding`; the plan keeps the hand-checkable `{exit:6}`/zeros case and leaves the 2-region fixture to the coder if cheap.
- The golden strings in test E and in the two-region CSV test must be captured from the code before the change.
