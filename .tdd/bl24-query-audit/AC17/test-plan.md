# AC17 test plan: F4, `stats herding` and `run herding` share the fight row

## Proposed final shapes (names final, AC18 will not rename them)
Shared FIGHT ROW (the rows of both commands):
`{ run, fight, region, regionName, startTic, endTic, regions, regionNames, kills, strays }`
- `run` run name; `fight` 1-based number within the run (the text's `fight` column); `region` id | null, `regionName` (AC15) = the region most kills died in;
  `startTic`/`endTic` (were `start`/`end`; positions); `regions` ids of every death region in the fight in order reached, `regionNames` their names (the text's
  `also` column is built from these; `regions` was names before); `kills` count; `strays` COUNT (number).
- `fightRows(name, h)` in `scripts/lib/herding.mjs` builds the id-only row (without `regionName`/`regionNames`) from a `herding()` result; query.mjs adds the names. Both commands use it, so the fields cannot drift.

`run herding <run> --json`: `{ rows: fight rows of that run, run, time, params, summary, strayKills }`
- `strayKills`: the stray table (second text table) as rows: today's nested `fights[].strays[]` objects (`tic,id,name,thing,from,to,moved,spawn,death,blow,damage,share`) plus `fight` (the number, joins to `rows`). `name` stays the monster's name, `from`/`to` stay region names (text-aligned). Why: `strays` must mean the same thing (a count) in both commands; the detail moves to its own flat table instead of nesting in a row.

`stats herding --json`: `{ rows: fight rows of every run (runs fastest first, as the text, then fight order), runs, regions, [things] }`
- `runs`: `[{ run, time, timeTics, strays, fights }]` one per run in the text's order (finished fastest first, attempts after), including runs with no big fight (they have no row in `rows`); replaces the old per-run `rows` (`name,time,timeTics,strays`); `byRegion` is dropped (sum `rows` by `region`).
- `regions`: `[{ region, regionName }]` the regions with strays, most strays first = the text's columns (was `{region, name}`).
- `things` (with `--things`): rows as today (`run,time,id,tic,name,thing,from,to,moved,spawn,death,blow,damage,share,stray`) except `fight` (was the fight's region NAME) becomes `fight` (the fight number or null) + `fightRegion` (id|null) + `fightRegionName` (name|null); `(run, fight)` joins to `rows`. A thing not killed: `tic:null, stray:false, fight:null, fightRegion:null, fightRegionName:null`.
Why per fight, not per run and region: the fight is what `run herding` already has; a run and region pair would merge fights and could not carry `startTic`/`kills`. The text's per-region columns are derived (sum of `strays` by `region`), so the text stays identical.
CSV: unchanged for both (display rows: stats herding wide per-region table, run herding the stray table); noted for AC18/the user.

## Cases
Fixture: `setup`, `withRegions`, `withHerding` (query-cli). Hand-checked from current output: 189 has one fight (ticks 80-85, exit room, 6 imps from yard all strays); 239 has one fight (tics 10-15, yard, 6 kills, 0 strays); 300 has none.
### test/unit/herding.test.mjs (extend)
| test | action | assertion |
|---|---|---|
| `fightRows names the run, numbers fights from 1 and counts kills and strays` | `herding(events, ctx)` on two big fights (reuse the existing herding() fixture in this file; one with strays, one without) -> `fightRows('r', h)` | rows `[{run:'r',fight:1,region,regions,startTic,endTic,kills:n,strays:s},{fight:2,...}]`; `kills`/`strays` numbers (not arrays), `startTic === h.fights[i].start`; keys sorted = `['endTic','fight','kills','region','regions','run','startTic','strays']` (no `regionName`: lib knows ids only) |
| `fightRows of a run with no big fight is empty` | `fightRows('r', herding([], ctx))` | `[]` |
| `herdingAcross is unchanged` | existing test at l.164 | passes untouched (pin) |
### test/unit/query-cli.test.mjs
| test | action | assertion |
|---|---|---|
| `run herding --json rows are fight rows` (rewrites l.583) | `run herding 189 --json` | `assertShape(out,{extras:['run','time','params','summary','strayKills'],gone:['fights']})`; rows deepEqual `[{run:'strg04m-00189',fight:1,region:'exit',regionName:'exit room',startTic:80,endTic:85,regions:['exit'],regionNames:['exit room'],kills:6,strays:6}]`; `strayKills.map(s=>[s.fight,s.id,s.name,s.from,s.to,s.moved,s.blow.kind])` = 6 x `[1,id,'imp','yard','exit room',418,'projectile']`; `summary` unchanged `{kills:6,bigFights:1,inBigFights:6,strays:6,byBlow:{projectile:6,infight:0,other:0}}`; `run`, `time '0:02.86'`, `params.minFightKills 6` |
| `run herding with a fight without strays` (rewrites l.597) | `run herding 239 --json` | rows `[{run:'strg04m-00239',fight:1,region:'yard',regionName:'yard',startTic:10,endTic:15,regions:['yard'],regionNames:['yard'],kills:6,strays:0}]`, `strayKills: []`, `summary.strays 0` |
| `stats herding --json rows are the same fight rows, one per run and fight` | `stats herding --cat m --json` | `assertShape(out,{extras:['runs','regions'],gone:['byRegion']})`; rows = 189's row above then 239's row above (300 has none); `runs` deepEqual `[{run:'strg04m-00189',time:'0:02.86',timeTics:100,strays:6,fights:1},{run:'strg04m-00300',time:'0:03.14',timeTics:110,strays:0,fights:0},{run:'strg04m-00239',time:'0:03.43',timeTics:120,strays:0,fights:1}]`; `regions` deepEqual `[{region:'exit',regionName:'exit room'}]`; no row has `byRegion` or `name` |
| `the two commands give identical fight rows for a run` | `run herding 189` vs the `strg04m-00189` rows of `stats herding` | `deepEqual` the row arrays (the AC's core: same fields, same values) |
| `stats herding rows sum to the text` | `stats herding --json` + text | for each run, `runs[i].strays === sum of rows.strays for that run`, and the text row (`strg04m-00189  0:02.86  6  6`) matches |
| `stats herding --things adds fight number and fightRegion` (rewrites l.614 things asserts) | `--things 1,2 --json` | 189 things: `[id,tic,to,stray,fight,fightRegion,fightRegionName]` = `[1,80,'exit room',true,1,'exit','exit room']`, `[2,81,...]`; 239: `[1,'yard',false,1,'yard','yard']`; each `(run,fight)` of a things row finds a row in `rows` with that `region`; `assertShape(th,{extras:['runs','regions','things']})` |
| `a thing never killed has fight null` | `--things 999 --json` | rows for each run `{run,time,id:999,tic:null,stray:false,fight:null,fightRegion:null,fightRegionName:null}` |
| `herding text is unchanged` | `run herding 189` and `stats herding --things 1` text | golden strings copied from the pre-change run (fight table `1      exit room  0:02.29  0:02.43  6      6       ` with the `also` column empty, the stray table, the summary line; stats table with the `exit room` column) |
| `a fight whose death regions differ keeps them in regions/regionNames, and the text's also column` | edit of `withHerding`: 189's last two kills at tx 200 (hall) | rows[0].regions `['exit','hall']`, `regionNames ['exit room','hall']`; text `also` cell `hall`; (4 kills exit, 2 hall: region exit) |

## Existing tests that change
| file / test | change |
|---|---|
| query-cli l.583 `herding <run> --json` | rewritten as above (`f.name`->`regionName`, `f.start/end`->`startTic/endTic`, `f.strays.map`->`strayKills`) |
| query-cli l.602 text, l.633 needs regions | no change |
| query-cli l.614 `herding --all` | rewritten: `x.regions` `[{region,regionName}]`; `x.rows.map(r=>[r.name,...byRegion])` -> `x.runs.map(r=>[r.run,r.time,r.strays])` = `[['strg04m-00189','0:02.86',6],['strg04m-00300','0:03.14',0],['strg04m-00239','0:03.43',0]]`; things asserts add the fight fields; text asserts unchanged |
| query-cli l.1041 `herding --owner someplayer` | no change: `runNames` reads string values, `runs` and `run` carry the names even with no fight rows (mapWithOthers has no big fight); `run herding` extra `run` carries the name |
| query-cli l.1083 (user outputs keep bare names) | no change |
| query-cli l.2455 shape `stats herding` | `extras:['runs','regions'], gone:['byRegion']` (was `['regions']`, gone `['runs']` inverted: `runs` is now an extra); `--things` variant `extras:['runs','regions','things']` |
| query-cli l.2565-2578 shape `run herding` | extras gain `strayKills`; 239 case: `rows[0].strays === 0` (was `.strays.length`), `rows[0].region 'exit'` stays |
| query-attempts-as-runs l.176 | `rows.map(r=>r.name)` -> `runs.map(r=>r.run)` (same four names: `189, 239, 00001, 00002`; runs without a fight are only in `runs`) |
| integration/query.test.mjs l.169 | `h.rows.flatMap(f=>f.strays.map(s=>({...s,fight:f.name})))` -> `h.strayKills` with `fightName = h.rows[s.fight-1].regionName`; same expected values (`north gorge`, `final arena`) |
| integration l.183 | `x.rows[0].name` -> `x.runs[0].run` (`strg04m-01114`); `x.things` asserts `k.to`, `k.stray` unchanged; `x.regions.length > 6` unchanged; text header check unchanged |
| herding.test.mjs `herdingAcross` | unchanged (lib untouched), new `fightRows` tests added |
| test/slow, query-fights*, query-docs, query-groups, query-options | no reads of herding JSON: no change |

## Expected RED
- fightRows: `G.fightRows is not a function` (import `* as H` so only these two fail; same trick as AC16).
- run herding: rows[0] has `start,end,name,regions:['exit room'],strays:[...]` -> deepEqual diff; `strayKills` undefined (`assertShape` keys differ: `strayKills` missing).
- stats herding: rows are `{name,time,timeTics,strays,byRegion}` -> deepEqual diff; `out.runs` undefined; `regions[0]` has `name` not `regionName`. Identity test: `run herding` rows vs `stats herding` rows differ.
- things: `fight` is `'exit room'` not `1`; `fightRegion` undefined.
- attempts-as-runs / integration: `r.run` undefined / `x.runs` undefined (they are edited to the new shape, so RED until the code exists).
- Text golden tests, needs-regions, usage tests pass already (pins).
- Each new test fails on shape, not on missing fixtures: `withHerding` already makes 189 and 239 fights (checked by running the current CLI).

## Interfaces assumed
`fightRows(name, h) -> [{run, fight, region, regions, startTic, endTic, kills, strays}]` (scripts/lib/herding.mjs; `h` = `herding()` result; ids only). `herding`, `herdingAcross`, `monsterKills`, `killFights` unchanged. CLI shapes above; no new flags.

## Ambiguities
- `strayKills` (flat extra) vs nested `strays` array in run herding rows: chosen so `strays` is a count in both; the user may prefer nesting (then `stats herding` rows would need a count under another name).
- Dense `runs` extra exists because per-fight rows drop runs without a big fight (needed by the attempts-as-runs and --owner tests and by the text's run list).
- CSV for herding left as display rows (not specified by the AC).
- `from`/`to` in stray rows stay region names (nested kill descriptors; `spawn.region`/`death.region` ids are there); say if they should become `fromRegion/...`.
