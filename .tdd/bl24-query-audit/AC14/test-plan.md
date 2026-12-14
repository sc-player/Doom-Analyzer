# AC14 test plan: F3 for the `run` group (`{ rows, ...extras }`)

Same contract and helper as AC11..AC13 (`assertShape` in `test/helpers/json-shape.mjs`: exactly `rows` + `extras`, `gone` undefined, `min` default 1). Text and CSV do not change (`out(data, rows, cols, text)` keeps args 2-4). `run weapons` already is `{ rows, runs, gameData, ammo, monsters, notes }` (AC13, shared `case 'weapons'`): pinned only.

## Producers in scripts/query.mjs (current -> new)
| command | now | new |
|---|---|---|
| run milestones (`case 'milestones'`, `out(data, ...)`, data = milestones with region) | bare array | `{ rows: data }` |
| run compare, default `--by milestones` (`out({ a:{name}, b:{name}, ...c })`, c = `{ segments, total }`) | `{ a, b, segments, total }` | `{ rows: c.segments, a, b, total }` |
| run compare `--by regions` (`out(c, ...)`, c = `{ segments, total }`, segments carry `a`/`b` totals with kills, damage, ammo) | `{ segments, total }` | `{ rows: c.segments, total }` (no `a`/`b`, as today) |
| run pickups (`out(data)`, data = `{ onlyRun, onlyPb }`) | two tables | `{ rows }`: ONE table, `[...onlyRun.map(i => ({ who: a.name, ...i })), ...onlyPb.map(i => ({ who: b.name, ...i }))]` (the order of the text/CSV rows: run's first, PB's after); no `onlyRun`/`onlyPb` keys; `who` = the run name (qualified `someplayer/...` for a player's run, `a.name`/`b.name`) |
| run sectors (`out(rows, rows, ...)`) | bare array | `{ rows }` |
| run route (`out(data, txt, ...)`, data = visit rows `{region,name,enter,tics}` and item rows `{got,kind,tic}`) | bare array | `{ rows: data }` |
| run ammo (`out(data)`, data = `{ run, labels, visits, total }`) | | `{ rows: data.visits, run, labels, total }` |
| run outline (`console.log(JSON.stringify(...))`, not through `out`) | `steps`; with `--weapons` `{ gameData, model, complevel, steps }` | `{ rows: steps }`; with `--weapons` `{ rows: steps, gameData, model, complevel }`. `--route R` only picks the steps: same shapes. Note: the `no fights on ...` message stays on stderr (existing test, l.134-141 of query-outline-route) |
| run herding `<run>` (`out(data)`, data = `{ run, time, params, summary, fights }`) | | `{ rows: data.fights, run, time, params, summary }` (fight row fields untouched: AC17) |
| run groups `<run>` (`out(data, ...)`, span rows) | bare array | `{ rows: data }`. `stats groups` is `{ rows }` since AC13 (its non-run branch is not touched) |
| run weapons | AC13 | pin only |

## Cases
New describe at the END of `test/unit/query-cli.test.mjs`: 'run group --json shape (BL24 AC14)'. Fixture: local `setup`, `withRegions`, `withHerding`, region groups as in the l.239-243 test, `put239(sb, ammoTrace())`, `withBalance` (as the AC13 describe 'stats group --json shape'; reuse its fixture if it is a shared function, else copy). Outline subtests go in the existing `test/unit/query-stats-json-shape.test.mjs` (route sandbox: `record2: true`, `addAttempt(s.sb,'st04m607',{t3:20,t4:95,end:165})`, `withFights` as in query-outline-route.test.mjs l.10-13).

| test | file | setup | action | assertion |
|---|---|---|---|---|
| `run group --json: every table command is { rows, ...extras } and the old names are gone` (subtests) | query-cli | fixture above | the rows below | |
| ... run milestones | | | `run milestones 239 --cat m --json` | `assertShape(out, { min: 4 })`; `rows.map(m => m.id)` = `['tag:3','tag:4','line:12','exit']`; `rows[0].region` is `hall` (regions present) |
| ... run compare (milestones) | | | `run compare 239 pb --cat m --json` | `assertShape(out, { extras: ['a','b','total'], gone: ['segments'], min: 4 })`; `a` `{ name: 'strg04m-00239' }`, `b` `{ name: 'strg04m-00189' }`; `total` `{ a:120, b:100, delta:-20 }` |
| ... run compare --by regions | | | `run compare 239 pb --by regions --cat m --json` | `assertShape(out, { extras: ['total'], gone: ['segments','a','b'], min: 3 })`; `rows.map(s => [s.from,s.to])` = `[['start','yard'],['yard','hall'],['hall','exit']]`; `rows[0].a` has `ammo` key |
| ... run pickups | | | `run pickups 239 --cat m --json` (the l.138 fixture: PB takes a placed MEDI the run skips) | `assertShape(out, { gone: ['onlyRun','onlyPb'] })`; `rows` = one row, `who === 'strg04m-00189'`, `thing` `MEDI`, `placed` true |
| ... run sectors | | | `run sectors 239 pb --cat m --json` | `assertShape(out, { min: 3 })`; `rows.map(r => r.sector)` = `[1,2,3]` |
| ... run route | | | `run route 239 --cat m --json` | `assertShape(out, { min: 3 })`; `rows.map(r => r.region)` = `['yard','hall','exit']` |
| ... run ammo | | | `run ammo 239 --cat m --json` | `assertShape(out, { extras: ['run','labels','total'], gone: ['visits'], min: 3 })`; `run` = `strg04m-00239`; `rows.map(v => v.region)` = `['yard','hall','exit']` |
| ... run herding | | | `run herding 189 --cat m --json` (withHerding) | `assertShape(out, { extras: ['run','time','params','summary'], gone: ['fights'] })`; `rows.length` 1, `rows[0].region` `exit` |
| ... run herding, no big fight | | | `run herding 239 --cat m --json` | `assertShape(out, { min: 0, extras: [...same] })`, `rows` has the 1 fight with 0 strays as in the existing l.596 test (adjust min to what that test shows) |
| ... run groups | | | `run groups 239 --cat m --json` | `assertShape(out, { min: 2 })`; `rows.map(r => r.group)` = `['outside','building']` |
| ... run weapons (pin) | | | `run weapons 239 --cat m --json` | `assertShape(out, { extras: ['runs','gameData','ammo','monsters','notes'], gone: ['weapons'] })` (passes already: pin, not RED) |
| `run outline --json is { rows }` | query-stats-json-shape (new subtests in the AC13 table test or a second test) | route sandbox, withFights | `run outline st04m602 --cat m --json`; `run outline st04m607 --cat m --json`; `run outline st04m607 --route record2 --cat m --json` | each `assertShape(out, { min: 4 })`; `rows.filter(kind milestone).map(id)` = `['start','tag:3','tag:4', ...]` as in query-outline-route l.139 for st04m607; none has `steps`; the first also has a `fight` row (`rows.some(x => x.kind === 'fight')`) |
| `run outline --weapons --json is { rows, gameData, model, complevel }` | query-fights | existing 'complevel 9' test (l.153-158), add: | `assertShape(out, { extras: ['gameData','model','complevel'], gone: ['steps'] })` | `model`/`complevel` as asserted now |
| `run compare with a player's run: who of a pickups row is the qualified name` | query-cli | update of l.1223-1227 test | | see below |

New tests: 3 (one table test of 11 subtests, outline in route sandbox, outline --weapons shape as an added assertion). Everything else is an access-path update.

## Existing tests to update (deliberate: the read of a run command's JSON changes)
query-cli.test.mjs (names of run json reads; `runNames`/`bareNames` walkers need no change, `run herding`/`run ammo` still carry `run`)
- l.97-101 `ms.map`, `[0]` of `run milestones` -> `ms.rows.map`, `.rows[0]`; l.115-121, 1317-1318 compare: `c.total` unchanged, `c.segments` -> `c.rows` (l.117-118).
- l.140-142 `run pickups`: `d.onlyPb.map(...)` -> `d.rows.filter(i => i.who === 'strg04m-00189').map(...)`; `d.onlyRun` `[]` -> `d.rows.filter(i => i.who === 'strg04m-00239')` `[]`. l.411-412 same (`d.onlyPb.map(i => [i.thing, i.name])` -> filtered `rows`).
- l.147-149, 204-206, 1212-1218 `run sectors`: `rows.map`/`rows.find` -> `.rows`. l.202-203, 1312-1313 `ms.map` -> `ms.rows.map`.
- l.232-236 `deepEqual(json(run route), [...])` -> `deepEqual(json(...).rows, [...])`; l.1204-1205 `json(...).filter` -> `.rows.filter`.
- l.245-247 `deepEqual(json(run groups), [...])` -> `.rows`; l.1231-1236 `data.length`, `data[0]` -> `data.rows.length`, `data.rows[0]` (rename var `out`).
- l.431-432, 446-447, 548-549 compare --by regions `c.segments` -> `c.rows` (keep `.a.ammo`, `.a.kills` inside the rows).
- l.501-512 run ammo: `a.run`, `a.labels`, `a.total` unchanged; `a.visits` -> `a.rows` (l.504, 506, and `const [yard, hall, exit] = a.rows`).
- l.586-598 run herding: `h.run`, `h.time`, `h.params`, `h.summary` unchanged; `h.fights.length`, `h.fights[0]` -> `h.rows`; l.596-598 `none.fights[0]` -> `none.rows[0]`.
- l.654-666 and l.2346-2352 run weapons: already `.rows` (AC13), nothing.
- l.832-901 milestones (`ms.map`, `pb.map` at l.832, 839, 845, 851, 857, 877, 886, 901) -> `.rows.map`; l.892-895 only exit code. l.908-909, 983-984, 1096-1098, 1262-1264 compare: `c.a.name`, `c.b.name` unchanged; `JSON.stringify(c)` unchanged.
- l.1224-1226 pickups with a player's run: `d.onlyRun.some(i => i.tic === 5 && i.thing === 'MEDI')` -> `d.rows.some(i => i.who === 'someplayer/st04m603' && i.tic === 5 && i.thing === 'MEDI')`; `d.onlyPb` `[]` -> `d.rows.filter(i => i.who === 'st04m602')` `[]`.
- l.916-920 loop (`ANY_RUN`, matches stdout for the qualified name) unchanged; l.1043-1047 walkers unchanged.
- l.1269-1270 outline: `Array.isArray(d) && d.length > 0` -> `Array.isArray(d.rows) && d.rows.length > 0`.
- l.1303-1330 'run group' tests: only the two reads above (ms l.1312, c.total unchanged).
query-attempts-as-runs.test.mjs: l.161-163 `steps` of `run outline` -> `json(...).rows` (`steps.at(-1)` then works); l.192 `.find(m => ...)` -> `.rows.find`; l.226 `.map(...)` -> `.rows.map`; l.231-233 compare `c.segments` -> `c.rows` (`c.total` unchanged); l.254-256 already `.rows` (AC13); l.489-490 `ms.length` -> `ms.rows.length`; l.311 error only.
query-fights.test.mjs: l.127-132 `steps = JSON.parse(q('run','outline','pb','--json').stdout)` -> `.rows`; l.153-166, 199-205 `out.steps` -> `out.rows` (`out.model`, `out.complevel`, `out.gameData` unchanged); l.273 `.steps` -> `.rows`; l.401-405 `out.complevel`, `out.model` unchanged. l.220-262 run weapons already `.rows`.
query-outline-route.test.mjs: l.134-141 `steps = json(r)` -> `json(r).rows` (then `Array.isArray(steps)` stays true), title 'keeps the steps array' -> 'keeps the steps as rows'. All other tests read text.
test/integration/query.test.mjs (its `q` returns the parsed `--json` object): l.43-47 `ms.at(-1)`, `ms.some` -> `ms.rows.at(-1)`, `ms.rows.some`; l.54-58 `c.segments.find` -> `c.rows.find` (`c.total` unchanged); l.95-97 `r[0]`, `r.at(-1)` -> `r.rows[0]`, `r.rows.at(-1)`; l.135-147 `a.visits` -> `a.rows` (x5; `a.total` unchanged); l.153-155 `c.segments` -> `c.rows` (x2); l.169-180 `h.fights` -> `h.rows` (`h.summary` unchanged).
test/slow: `query-cross.test.mjs` reads `map pickups`, `stats pickups`, `stats ammo` only (no run command): unchanged. `bl19-end-to-end.test.mjs` l.118 `run compare` reads text: unchanged. No `test/unit/ammo*.test.mjs` (`ammo.test.mjs`, `ammostats.test.mjs`) read CLI JSON (library tests): unchanged. query-options, query-groups, query-docs, query-routes-list (l.289 stderr): exit codes/text only, unchanged.

## Expected RED
- every shape subtest: `assertShape` fails: bare-array commands (milestones, sectors, route, groups, outline) `expected object with rows, got array`; keyed ones `rows is not an array (keys: a,b,segments,total | segments,total | onlyRun,onlyPb | run,labels,visits,total | run,time,params,summary,fights | gameData,model,complevel,steps)`. Pickups: also the `who` check on `rows`. Pin run weapons passes now.
- updated reads: `TypeError: Cannot read properties of undefined (reading 'map'|'find'|'filter'|'length'|'at'|'some'|'0')`, or `deepEqual` of `{...}` vs the array for route/groups (l.232, 245).
- no test fails for an unrelated reason: every failure is the key rename.

## Files
- edit `test/unit/query-cli.test.mjs` (new describe + the reads above), `query-stats-json-shape.test.mjs` (outline), `query-fights.test.mjs`, `query-outline-route.test.mjs`, `query-attempts-as-runs.test.mjs`, `test/integration/query.test.mjs`; no new helper (reuse `assertShape`, `route-sandbox`).
- code (for the planner): `scripts/query.mjs` `case 'milestones'`, `'compare'` (both outs), `'pickups'` (build rows with `who` first, no onlyRun/onlyPb; the text row mapping then reads the same list), `'sectors'`, `'route'`, `'ammo'`, `'groups'` (run branch), `'herding'` (run branch), `'outline'` (the `o.json` print); docs (`scripts/CLAUDE.md`, header comment) where they name `segments`, `onlyRun`, `visits`, `steps`, `fights`.

## Interfaces assumed
CLI only: `--json` of the run commands prints the objects in the table. No new flags. `assertShape(out, { extras, gone, min })`.

## Ambiguities
1. `run pickups` JSON row fields: plan = the item fields as today plus `who` first (`{ who, ...i }`), not the text-only strings (`at`, `section`, `runS`, `pbS`), as every other command keeps raw values in JSON. If the user means the text rows verbatim, the asserted fields (`thing`, `placed`, `tic`) would not be there: the tests above would change.
2. `run compare --by regions` has no `a`/`b` extras today (names are in the text only); the plan does not add them (`gone` pins this). Adding `{a:{name},b:{name}}` would be a one-line change if wanted.
3. `run outline` JSON has no `run` extra today; none added.
4. `run compare` `c` may carry keys beyond `segments`/`total` (`asFarAsBoth`); `assertShape`'s exact-key check will show them at RED/GREEN: if any, they become extras.
5. `run herding` with no big fight: `rows` is `[]` or one fight? The l.596 test reads `none.fights[0].strays.length` so one fight exists; the `min` of that subtest follows it.
