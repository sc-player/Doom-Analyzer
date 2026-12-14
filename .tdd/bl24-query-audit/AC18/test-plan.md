# AC18 test plan: F10, tic columns end in Tic / Tics (JSON and CSV; text unchanged)

Order: AC18 first, then AC19 (AC19 reuses the helper and adds `stats ammo` / ammo names; AC18's walker deliberately skips `stats ammo`, whose `pb/best/median` are ammo until AC19).

## The rule (stated once, final)
A tic value is named `...Tic` (a position: a tic number in the run) or `...Tics` (a duration or count of tics). Also accepted as they are, because earlier ACs fixed them and they are unambiguous: exactly `tic` (a position, one per event row), exactly `tics` (a duration), and `time`/`timeTics` pairs, `ticsPerAttack`, `weaponTics`, `runTics`, `pbTics`. Display strings (`time`, `endTime`, CSV seconds columns) keep their names, are never renamed, and are strings so the bare-name check below does not touch them. Positions relative to a milestone (`run sectors`) are `...Tic` too.
Check, per command: no key from BARE (`start end enter leave best median pb loss gain delta cumulative pbFirst pbLoss medianEnd sumOfBest furthest reference a b`) holds a number (or null in a column that is a number elsewhere) anywhere in the JSON; objects, booleans and strings under those names are fine (`pb: true`, `best: {run,...}`, `furthest: 'tag:4'`, `best: '14.89'` in `stats brief`).

## Inventory (real STRG MAP04 run of every command with --json, plus lib producers read)
`new` = name after AC18. `csv` = the CSV carries the raw field (renamed too); `disp` = the CSV column is a seconds/time display string (name kept, pinned). Where the lib owns the shape (timeline, ammostats) rename in the lib; for fights.mjs, fightdata.mjs, routetree/routecatalogue (shared with text, fights.json, fight-data.json) renaming at the JSON boundary in query.mjs is the smaller change: the plan only fixes the JSON and CSV names.

| command | path | old | meaning | new | csv |
|---|---|---|---|---|---|
| map deaths | rows[] | medianEnd | position (median tic attempts ended) | medianEndTic | yes |
| routes list | rows[] | best | duration (best finished run) | bestTics | disp (`best` seconds) |
| routes list | rows[] | furthest | duration to the route's last unit (null if none); `furthestUnit` is the unit | furthestTics | disp (`furthest` is the unit text) |
| routes list | branches[].sides[] | best | duration | bestTics | n/a |
| routes list --match | rows[] | furthest | a unit key (string) | unchanged (string; flagged) | |
| routes regions | rows[] | best, sumOfBest | durations | bestTics, sumOfBestTics | disp |
| routes regions | blocks[].variants[] | best, median | durations (`pb` is a boolean, `runs[].tics` already ok) | bestTics, medianTics | n/a |
| stats regions | rows[] | pbFirst | position | pbFirstTic | yes |
| stats regions | rows[] | pb, best, median, loss | durations in the region | pbTics, bestTics, medianTics, lossTics | yes |
| stats sections | rows[] | pb, best, median, pbLoss | durations | pbTics, bestTics, medianTics, pbLossTics | disp (`pbS ...`) |
| stats sections | pbRoute | pb, sumOfBest, loss | durations | pbTics, sumOfBestTics, lossTics | n/a |
| stats sections --route | rows[], total | rows as above; total.reference, sumOfBest, loss | durations | referenceTics, sumOfBestTics, lossTics (`reference.tics` unchanged, `route.furthest` is a unit: unchanged) | disp |
| stats bursts | rows[].best, rows[].pb | start | position | startTic (`tics` unchanged) | disp |
| stats bursts | rows[] | gain | duration | gainTics | disp |
| stats fights (and `<run>`) | rows[] | start, end | positions (null when the run has no span) | startTic, endTic | disp (`start` is m:ss) |
| stats attempts | rows[], routes[].fights[] | best, median | durations | bestTics, medianTics | disp |
| stats attempts | attempts[].through[] | start, end | positions | startTic, endTic | n/a |
| stats attempts | attempts[].endedIn | start | position (`tic`, `tics` stay) | startTic | n/a |
| run compare | rows[].a, rows[].b | start, end | positions (`tics` stays) | startTic, endTic | n/a |
| run compare | rows[] | delta, cumulative | durations (signed) | deltaTics, cumulativeTics | disp |
| run compare | total | a, b, delta | durations | aTics, bTics, deltaTics | n/a |
| run compare --by regions | same four rows above | | | same names | disp |
| run sectors | rows[] | a, b | positions relative to --from | aTic, bTic | yes |
| run sectors | rows[] | delta | duration (signed) | deltaTics | yes |
| run route | rows[] (visit rows) | enter | position | enterTic (`tic`, `tics` stay) | disp |
| run ammo | rows[] | enter, end | positions | enterTic, endTic | disp |
| run outline | rows[] (fight rows) | start, end | positions (`tic`, `tics` stay) | startTic, endTic | n/a |
Unchanged, checked by the walker only (already final or no tic field): map runs (`timeTics`, `time` string), map attempts (`endTic`, `deathTic`, `endTime` strings from attempts.csv), map regions/weapons/pickups/brief, routes deaths, routes fights --propose, stats groups / run groups (`enterTic leaveTic firstTic tics`), stats herding / run herding (`startTic endTic timeTics`, `strayKills[].tic`), stats pickups (`medianTic firstTic lastTic`), run pickups (`tic runTics pbTics`), run milestones (`tic`), stats weapons / run weapons / `engine.ticsPerAttack`, stats fights --describe (`tics` means), stats brief (all display strings: `routes[].best '6:02.94'`, `fights[].best/median '14.89'`, `pbGroups enter/leave`; flagged).

## Files
- `test/helpers/field-names.mjs` (new): `RENAMES` (the single table, shape `{ '<command key>': { where: 'sandbox' | 'cli' | 'attempts-as-runs', renames: [{ at: 'rows[]', from: 'medianEnd', to: 'medianEndTic', csv?: true }] } }`, entries = the table above, one object per row), `BARE`, `walk(json) -> [{ path, key, value }]`, `assertNoBareTicNames(out, label)`, `assertRenamed(out, label, entry)` (every object at `at` has `to` and not `from`; at least one object found). Deviation: the table is in a helper, not a test file, so the three test files that own the awkward fixtures can import it.
- `test/unit/query-field-names.test.mjs` (new): table-driven tests below on the route-sandbox fixture.
- Extended (use the helper on their own fixtures): `query-cli.test.mjs` (`stats bursts`, `routes regions` blocks, `map deaths`, `stats regions`, walker on `run herding`, `stats herding`, `stats groups`, `run groups`), `query-attempts-as-runs.test.mjs` (`stats attempts` endedIn.start).
- Fixture of the new file: `setup(t, { record2: true })` (route-sandbox) + `addAttempt(s.sb,'st04m607',{t3:20,t4:95,end:165})`, then `writeFileSync` the user's `runs/0002.86_st04m602/trace.csv` with `runTrace({t3:20,t4:95,end:100,medi:true,kills:[10,12,14,16,18],damage:[[30,5]]})` and the player's `runs/someplayer_0002.00_st04m602/trace.csv` with `runTrace({t3:20,t4:95,end:160,kills:[10,11,12,13,14]})`. Checked by running every command on it: rows for map runs 3, map deaths 1, map attempts 2, routes list 3 (1 branch), routes regions 1 (no blocks), routes deaths 3, stats regions 3, stats sections 4, stats sections --route record 2, stats fights 1, stats attempts 1 (through, endedIn.fight null), run milestones 4, run compare 4 and by regions 3, run sectors 3, run route 3, run outline 6, run groups 1, stats groups 1. No rows: stats bursts, stats pickups, stats ammo, stats weapons, run pickups, run herding, stats herding (covered in query-cli / query-stats-ammo fixtures: `where: 'cli'`). A second sandbox `mapWithOthers(sb,{ammo:true})` gives `run ammo someplayer/st04m603` (2 rows, all-zero spent) for the `enter`/`end` rename.

## Cases (test/unit/query-field-names.test.mjs)
| test | setup / action | assertion |
|---|---|---|
| `every renamed tic field appears under its new name and the old name is gone` (subtest per command with where 'sandbox') | run the command with --json (args: `map deaths`; `routes list`; `stats regions`; `stats sections`; `stats sections --route record`; `stats fights`; `stats attempts`; `run compare 602 someplayer/st04m602`; same `--by regions`; `run sectors 602 someplayer/st04m602`; `run route 602`; `run outline 602`; `run ammo someplayer/st04m603` on the second sandbox) | `assertRenamed` for each entry; every `to` matches `/(Tic|Tics)$/` |
| `no field with a tic-like bare name holds a number in any command's JSON` (subtest per command, all commands above plus map runs, map attempts, routes deaths, routes regions, stats groups, run groups) | same outputs | `assertNoBareTicNames` (BARE keys with a number value, at any depth, fail; strings/objects/booleans pass) |
| `the run compare totals are aTics, bTics and deltaTics` | `run compare 602 someplayer/st04m602` | `total` deepEqual `{ aTics: 100, bTics: 160, deltaTics: 60 }`, `rows[0].a` keys sorted `['endTic','ids','startTic','tics']` (values `{startTic:0,endTic:20,tics:20}`), `rows[0]` has `deltaTics`, `cumulativeTics`, no `delta` (values hand-checked: 602 ends 100, the player's 160, 20/95 milestones the same) |
| `stats sections pbRoute is pbTics, sumOfBestTics, lossTics` | `stats sections` | `pbRoute` deepEqual `{ pbTics: 100, sumOfBestTics: 100, lossTics: 0 }` (checked on the fixture) |
| `csv columns holding raw tics use the new names` | `map deaths --csv`, `stats regions --csv`, `run sectors 602 someplayer/st04m602 --csv` | headers: `region,regionName,attempts,deaths,resets,medianEndTic`; `region,regionName,pbFirstTic,pbTics,bestTics,bestRun,pbKills,bestKills,medianTics,runs,lossTics,deaths,resets,context`; `sector,region,regionName,aTic,bTic,deltaTics` |
| `csv columns holding seconds keep their names` | `--csv` of routes list, routes regions, stats sections, stats fights, stats attempts, run compare, run route, run ammo | first line equals the current header: `route,id,finished,attempts,best,furthest,fastest,owners,units`; `route,runs,best,sumOfBest,fastest,members`; `from,to,runs,pbS,bestS,bestRun,kills pb/best,medianS,lossS,deaths,resets`; `route,id,name,from,to,start,time`; `route,fight,entered,through,died,reset,best,median`; `kind,from,to,st04m602,someplayer/st04m602,delta,cumulative,route`; `at,region,regionName,step,time`; `at,region,regionName,time,bullets,shells,40mm,.223,weapons` (pins; green before the code, kept as the "text/CSV unchanged" guard) |
| `text output headers still use the old display names` | text of stats regions (`name pbFirstT pbS bestS bestRun kills pb/best medianS runs lossS deaths resets context`), map deaths (`medianEndT`), stats attempts (`best median`) | table header line unchanged (pin, green before the code) |

In existing files (`where: 'cli'` / `'attempts-as-runs'`):
| file / test | add | assertion |
|---|---|---|
| query-cli l.130 `stats bursts` | `assertRenamed(b, 'stats bursts', RENAMES['stats bursts'])` | `best.startTic`, `pb.startTic`, `gainTics`; no `gain`, no `best.start` |
| query-cli l.438 `routes regions` | same | `rows[].bestTics/sumOfBestTics`; `blocks[].variants[].bestTics/medianTics` (blocks exist: 00300 swaps the route) |
| query-cli walker test (new, in the AC17 describe) | `run herding 189`, `stats herding --things 1`, `stats groups`, `run groups 189` through `assertNoBareTicNames` | passes already (final since AC16/17): pin that no later change reintroduces `start`/`end` |
| query-attempts-as-runs l.163 area | `stats attempts` with an attempt that ended in fight f2 | `attempts[i].endedIn.startTic === 25`, no `endedIn.start`; `through[].startTic/endTic` |

## Expected RED
Each rename test fails on the first missing path with a message from the helper, e.g. `map deaths rows[]: missing medianEndTic (has medianEnd)`; the walker fails with `stats regions rows[0].pb: number under a bare tic name`. CLI-level, none of them fails for an unrelated reason (all commands exit 0 today). Expected failing: the first two tests (one subtest per command that has a rename; subtests of commands without a rename and with only strings pass), the compare totals, pbRoute and the raw CSV header test. The seconds-CSV and text-header pins pass now on purpose (they exist to catch a leak of the new names into display columns).

## Existing tests whose reads change (old -> new)
By file (names inside `--json` results; lines as of HEAD):
- `test/unit/query-cli.test.mjs`
  - l.116, 1481, 2687 `c.total` `{a,b,delta}` -> `{aTics,bTics,deltaTics}` (values unchanged: `{aTics:120,bTics:100,deltaTics:-20}`)
  - l.117, 515 `s.delta` -> `s.deltaTics`; l.629-631 area `s.a.ammo` is AC19 (not here)
  - l.128 `s.pbRoute` `{pb,sumOfBest,loss}` -> `{pbTics,sumOfBestTics,lossTics}`
  - l.135 `x.best.tics, x.pb.tics, x.gain` -> `x.gain` -> `x.gainTics`
  - l.148 `r.a, r.b, r.delta` (run sectors) -> `r.aTic, r.bTic, r.deltaTics`
  - l.193-195 stats regions rows: `pbFirst,pb,best,median,loss` -> `pbFirstTic,pbTics,bestTics,medianTics,lossTics`
  - l.234-235, 2917 `run route` visit rows `enter` -> `enterTic`; l.1368 `s.enter` -> `s.enterTic`
  - l.438, 1579 `routes regions` `x.best, x.sumOfBest` -> `x.bestTics, x.sumOfBestTics` (CSV header l.1610 unchanged)
  - l.454-455, 2919 `map deaths` `medianEnd` -> `medianEndTic`
  - l.587, 2917 `run ammo` `v.enter`, `v.end` -> `enterTic`, `endTic` (also the `end` in the field list of the l.587 map)
  - l.1407 `stats fights` rows `{start:0,end:40}` -> `{startTic:0,endTic:40}`
  - l.2685-2687 `out.a/out.b` `{name}` unchanged
  - strings unchanged: l.909, 2150 `c.routes[0].best '0:02.86'` (stats brief), l.83/92 `r.pb`, l.1218 `c.pb` (booleans/objects)
- `test/unit/query-sections-route.test.mjs`: l.40, 237 `d.pbRoute`/`t.pbRoute` -> `pbTics,sumOfBestTics,lossTics`; l.72-85, 110-116, 191-209, 239-245 rows `a.pb,a.best,a.median,a.pbLoss` -> `pbTics,bestTics,medianTics,pbLossTics` (`b.*` the same); l.94, 118 `d.total` -> `{referenceTics,sumOfBestTics,lossTics}`; l.133 `d.total.loss` -> `lossTics`; l.93, 117 `d.reference` (`tics`, `pb` boolean) unchanged; l.92 `d.route.furthest` unchanged (unit string); text asserts (l.32, 56, 106) unchanged.
- `test/unit/query-routes-list.test.mjs`: l.73, 79, 94, 142, 216, 248, 265 `.best` -> `.bestTics`; l.74, 80, 95, 214, 251 `.furthest` -> `.furthestTics`; `furthestUnit`, `furthestRun`, COLS l.59 and CSV header l.120 unchanged (display).
- `test/unit/query-route-match.test.mjs`: no change (`furthest` there is the unit string).
- `test/unit/query-attempts-as-runs.test.mjs`: l.108, 126, 135 `.best`, `.median` of `stats sections` rows -> `bestTics, medianTics`; l.126 `first.best` likewise; l.163 `last.start,last.end` (run outline fight row) -> `startTic, endTic`; l.232-233 compare `x.a.tics`, `c.total` -> `{aTics:25,bTics:20,deltaTics:-5}`; l.304 `first.tics` (stats groups) unchanged; l.211-214 map runs unchanged.
- `test/unit/query-fights.test.mjs` l.113, 548 `f.start, f.end` -> `startTic, endTic`; l.308 `f.best` (stats attempts routes[].fights) -> `bestTics`; l.311 `a2.endedIn.tics` unchanged; l.172-176 `weapons.actual.tics` unchanged.
- `test/unit/query-fights-route.test.mjs` l.38-39, 46, 102-103 `start,end` -> `startTic,endTic`.
- `test/unit/query-stats-json-shape.test.mjs` l.30-ish `Object.keys(out.rows[0]).sort()` for stats fights `['end','from','id','name','route','start','to']` -> `['endTic','from','id','name','route','startTic','to']`; the attempts/sections shape subtests that list row keys the same way (grep `Object.keys(` there).
- `test/unit/timeline.test.mjs` (lib, if `timeline.mjs` is renamed in the lib as planned): l.191-198 compareRuns segments (`a:{start,end,..}` -> `startTic,endTic`; `delta,cumulative` -> `deltaTics,cumulativeTics`; `total` -> `{aTics,bTics,deltaTics}`); l.211-213 `r.delta`; l.224-237 `s.delta, s.cumulative, c.total`; l.254-277 sectionTable rows and `pbRoute`; l.302-303 routeGroups variants `best, median` (`pb` boolean stays); l.314-315, 455 `routes[].best, sumOfBest` -> `bestTics, sumOfBestTics`; l.354-380 killBursts `{best:{start},pb:{start},gain}` -> `startTic`, `gainTics`; sectorDeltas rows (grep `sectorDeltas`) `a,b,delta` -> `aTic,bTic,deltaTics`; regionTimes rows (`pbFirst,pb,best,median,loss`); l.478-479 deathsByRegion `medianEnd` -> `medianEndTic`.
- `test/unit/routedeaths.test.mjs`, `groups.test.mjs`, `herding.test.mjs`, `attempts.test.mjs`, `fights.test.mjs`, `fightdata.test.mjs`, `routecatalogue.test.mjs`: no change if fights.mjs, fightdata.mjs, attempts.mjs, routecatalogue/routetree keep their shapes and query.mjs renames at the boundary (recommended; their `start/end/best/median/furthest` are also stored in fight-data.json and fights.json).
- `test/integration/query.test.mjs`: l.57-58 `s.delta`, `c.total` -> `deltaTics`, `{aTics,bTics,deltaTics}`; l.64 `s.pbRoute.pb` -> `pbTics`; l.66-67 `sec.pb, sec.best` -> `pbTics, bestTics`; l.100-101 `mine.best, mine.sumOfBest` -> `bestTics, sumOfBestTics`; l.139 `a.rows[i-1].end, a.rows[i].enter` (run ammo) -> `endTic, enterTic`.
- `test/slow/query-cross.test.mjs`: l.56-59 are stats ammo `best/median` (AC19, not here). Nothing else in AC18.
- no change: query-options, query-docs (checks usage text), query-groups, query-map-pickups, query-stats-pickups, query-routes-deaths, query-routes-build (fights.json `furthest` is a stored unit string), query-routes-regression, query-propose-route, query-outline-route, query-fights-intersection, query-route-select, query-routes-json-shape.

## Interfaces assumed
- JSON field names exactly as in the inventory table; CSV headers as in the CSV cases.
- No new flags. `query.mjs` text output unchanged (the txt builders keep their own keys: `pbS`, `medianEndT`, ...).
- fights.json and fight-data.json formats unchanged.

## Ambiguities (flag to the orchestrator)
1. `furthest` means a duration in `routes list` rows but a unit key in `routes list --match`, in fights.json and in `stats sections --route`'s `route.furthest`. Plan renames only the numeric one (`furthestTics`); `--match`'s `furthest` is left as a unit (it would be tidier as `furthestUnit`, like the list rows: not in the AC, say if wanted).
2. `stats brief` JSON carries display strings under `best`, `median`, `enter`, `leave` (documents for Claude). The bare-name check exempts strings, so they stay; the alternative (`bestTime`, ...) is a scope increase.
3. The CSV is mixed: raw tics in map deaths, stats regions, run sectors (renamed) but seconds under `best`/`median`/`delta` in routes list, routes regions, stats attempts, run compare (not renamed, `Tic` would be a lie). The AC says "in --json and --csv": read as "wherever the CSV column is a tic value".
4. `ticsPerAttack`, `weaponTics` do not end in `Tic(s)`; accepted as is (already measured durations with their own meaning).
5. `tic` and `tics` bare names are accepted per the orchestrator's rule; the AC text lists `tic` among the names to rename, so say if `tic` should become `...Tic` everywhere (it would touch milestones, pickups, route steps, herding strays).
6. Rename at the lib vs at the JSON boundary is left to the code planner; only timeline.mjs / ammostats.mjs lib tests are listed as changing, on the assumption the Touches list holds.
