# AC13 test plan: F3 for the `stats` group (`{ rows, ...extras }`)

Same global contract and helper (`assertShape` in `test/helpers/json-shape.mjs`, `min` defaults to 1, pass `min: 0` for empty) as AC11/AC12. Not touched: `stats fights --build` (text report, `category.mjs` reads it), `stats fights --describe` (`{ milestones, fights }`, not table JSON), `stats ammo` (already `{ runs, skipped, labels, rows }`, only pinned).

## Producers in scripts/query.mjs (current -> new)
| command | producer | now | new |
|---|---|---|---|
| stats regions | `case 'regions'` `out(rows, ...)`; no PB `noPb('regions', { regions: [] })` | bare array | `{ rows }`; no PB `{ note, rows: [] }` |
| stats sections | `case 'sections'` `out(t, ...)`, t = `{ sections, pbRoute }` (all sections, as today, not only `onPbRoute`); no PB `noPb('sections', { sections: [] })` | | `{ rows: t.sections, pbRoute }`; no PB `{ note, rows: [] }` |
| stats sections --route | `sectionsOnRoute` `out({ route, reference, sections, total })`; none: `{ note, sections: [] }` | | `{ rows: sections, route, reference, total }`; none `{ note, rows: [] }` |
| stats bursts | `case 'bursts'` `out(b, ...)`; no PB `noPb('bursts', { bursts: [] })` | bare array | `{ rows: b }`; no PB `{ note, rows: [] }` |
| stats herding (all runs) | `out(data)`, data = `{ regions, runs[, things] }` | | `{ rows: runs, regions[, things] }` (shape redesign is AC17). `run herding <run>` (`{ run, time, params, summary, fights }`) is AC14: unchanged |
| stats groups | `out(data)`, data = runs array | bare array | `{ rows: data }` (per-run objects with `groups`, as today; AC16 changes them). `run groups` bare array: AC14, unchanged |
| stats weapons | `case 'weapons'` `out(data)`, data = `{ runs, gameData, ammo, weapons, monsters, notes }`; no runs: same with empty values | | `{ rows: weapons, runs, gameData, ammo, monsters, notes }` (same as `map weapons` since AC11). **`case 'weapons'` is shared with `run weapons`: it changes in the same step, so the run-weapons tests below are updated now and AC14 only pins it** |
| stats pickups | `case 'stats-pickups'` `out({ runs, items })`; no runs `noPb('pickups', { runs: 0, items: [] })` | | `{ runs, rows: items }`; none `{ note, runs: 0, rows: [] }` |
| stats ammo | `case 'stats-ammo'` | `{ runs, skipped, labels, rows }` | unchanged (pin only) |
| stats fights (PB view) | `case 'fights'` last `out(spans, ...)`; no PB `noPb('fights', { spans: [] })`; `--route` with no fights: stderr note + stdout `[]` | bare array | `{ rows: spans }`; no PB `{ note, rows: [] }`; `--route` no fights `{ note, rows: [] }` on stdout (the stderr copy is dropped: see Ambiguities 1) |
| stats attempts | `case 'attempts'` `out(data)`, data = `{ routes, fights, attempts, summary, noTrace }` | | `{ rows: fights, routes, attempts, summary, noTrace }`; `--route` the same |
| stats brief | `brief()` `{ categories, cat }`, also with `cat: null` | | `{ rows: categories, cat }`. `map brief` (`{ map }`) untouched |

## Cases
Shape tests go in two places (each needs its own fixture): the route-sandbox ones in the new `test/unit/query-stats-json-shape.test.mjs` (`setup` from `test/helpers/route-sandbox.mjs`, `record2: true` plus `addAttempt(s.sb,'st04m607',{t3:20,t4:95,end:165})` as in query-sections-route `fixture`), the rest in a new describe at the end of `query-cli.test.mjs` ('stats group --json shape (BL24 AC13)': local `setup`, `withRegions`, `withHerding`, `put239`/`ammoTrace`, region groups as in the l.239-243 test). pickups/ammo shape asserts are added to their own files.

| test | file | setup | action | assertion |
|---|---|---|---|---|
| `stats group --json: every table command is { rows, ...extras } and the old names are gone` (subtests) | query-stats-json-shape | route sandbox as above, `withFights` as query-fights-route (fight-2 on attempts-only) | see next 7 rows | |
| ... stats fights | | | `stats fights --cat m --json` | `assertShape(out, { gone: [] })` i.e. exactly `['rows']`; `rows` is not the old bare array (`Array.isArray(out)` false); `rows[0]` keys `end from id name route start to` |
| ... stats fights --route | | | `stats fights --cat m --route attempts-only --json` | `assertShape(out)`, `rows.map(route/id)` = `['attempts-only/fight-2']` |
| ... stats attempts | | | `stats attempts --cat m --json` | `assertShape(out, { extras: ['routes','attempts','summary','noTrace'], gone: ['fights'] })`; `rows.map(f => f.id)` = fight ids of `routes.flatMap` catalogue (`['fight-1','fight-2']`); `out.routes[0]` has `fights` |
| ... stats attempts --route | | | `... --route attempts-only --json` | same shape; `rows.map(id)` = `['fight-2']`; `routes.map(id)` = `['attempts-only']` |
| ... stats sections | | | `stats sections --cat m --json` | `assertShape(out, { extras: ['pbRoute'], gone: ['sections'] })`; `rows.map(pair)` = the 4 sections of query-sections-route l.41 |
| ... stats sections --route | | | `--route attempts-only --json` | `assertShape(out, { extras: ['route','reference','total'], gone: ['sections'] })` |
| ... stats sections --route, owner never ran it | | | `--route record2 --json` (no run) | `deepEqual(out, { note, rows: [] })` (the existing l.164 pin, updated) |
| `stats fights --route R with no fights is { note, rows: [] } on stdout` | query-fights-route (updated test l.107-115) | `setup(t)` | `PB(s,'--route','attempts-only','--json')` | `deepEqual(JSON.parse(stdout), { note: msg, rows: [] })` with `msg` the existing string; text mode unchanged |
| `stats group --json with no PB is { note, rows: [] ...}` (extends the existing loop 'sections, routes, bursts and regions with no user PB', query-cli l.784-793, and l.1274-1280) | query-cli | `mapWithOthers(sb,{user:false})` | `stats sections / bursts / regions / fights --cat m --json` | each: `Array.isArray(out.rows)`, `rows` `[]`, `note` matches /PB/ and the old key (`sections`, `bursts`, `regions`, `spans`) undefined; `routes list` keeps its own check |
| `stats cli --json: regions, bursts, groups, herding, weapons, brief are { rows, ...extras }` (subtests) | query-cli new describe | local `setup` + `withRegions` + `withHerding` + groups + `put239(sb, ammoTrace())`+`withBalance` | see next 7 rows | |
| ... stats regions | | | `stats regions --cat m --json` | `assertShape(out, { min: 3 })`; `rows.map(region)` = `['yard','hall','exit']` |
| ... stats bursts | | | `stats bursts --cat m --n 3 --json` | `assertShape(out)`; `rows[0].best.run` = `strg04m-00239` |
| ... stats groups | | | `stats groups --cat m --json` | `assertShape(out)`; `rows` run objects `{ run, time, groups }` |
| ... stats herding | | | `stats herding --cat m --json` | `assertShape(out, { extras: ['regions'], gone: ['runs'] })`; `--things 1,2`: extras `['regions','things']` |
| ... stats weapons | | | `stats weapons --cat m --json` | `assertShape(out, { extras: ['runs','gameData','ammo','monsters','notes'], gone: ['weapons'] })` |
| ... run weapons (same shared shape) | | | `run weapons 239 --cat m --json` | the same `assertShape` call; keys equal those of `stats weapons` (`deepEqual(Object.keys(a).sort(), Object.keys(b).sort())`) |
| ... stats brief | | | `stats brief --json` and `--cat m --json` | `assertShape(out, { extras: ['cat'], gone: ['categories'] })`; `cat` null / `cat.code` `m`; `rows.find(code m)` has the keys `attempts code finished name pb pbRun` (existing l.1935 test, updated) |
| `stats weapons with no runs in the category is { rows: [] ... }` | query-cli (same describe) | `setup`, category with no runs | `stats weapons --cat o --json` (verify the fixture gives the 'no runs' branch; else use the user:false sandbox, `--finished`) | `assertShape(out, { min: 0, extras: ['runs','gameData','ammo','monsters','notes'] })`, `rows` `[]`, `runs` `[]` |
| `stats pickups --json has runs and rows` | query-stats-pickups | existing 'carries runs and the full item rows' | | `assertShape(out, { extras: ['runs'], gone: ['items'], min: 7 })`; no-runs case: `assertShape(out, { min: 0, extras: ['note','runs'] })`, `rows` `[]` |
| `stats ammo --json is pinned` | query-stats-ammo | existing l.121 test | | `assertShape(out, { extras: ['runs','skipped','labels'] })` (passes already: pin, not RED) |

New tests: 1 file with 1 subtest-table test (7 subtests) + 1 test of the no-fights note (updated) ; query-cli 2 new tests (table of 7 subtests, weapons-empty). Everything else is an assertion added to an existing test or an access-path update below. Pin-only assertions that already pass (stats ammo, `routes` etc.) are marked.

## Existing tests to update (deliberate: the read of a stats command's JSON changes)
Do NOT touch `s.edit(d => d.routes...)`, `s.doc().routes`, `doc.fights`, `data.routes`/`data.fights`/`data.summary`/`data.attempts` read from `fight-data.json` (stats fights --build output), nor `--describe` reads (`d.fights`, `d.milestones`). `runNames`/`bareNames`/`strings` walkers need no change.

query-fights.test.mjs (stats commands only; `routes fights --propose` reads `p.rows` already; `run outline` and `--build` reads unchanged)
- l.111-112, 332-333, 545-546 `list.map(...)` of `stats fights --json` -> `list.rows.map(...)`.
- l.304-312 `stats attempts --json`: `d.routes.map/[0]` unchanged; `d.attempts.find` unchanged; l.311 `d.fights.map(...)` -> `d.rows.map(...)`; `d.noTrace` unchanged. l.335-337: `d.routes` unchanged, l.337 `d.fights.map` -> `d.rows.map`.
- l.220-262 (run weapons JSON, shared case): l.226 `w.weapons.find` -> `w.rows.find` (also l.243, 249, 258); `w.gameData`, `w.ammo`, `w.monsters` unchanged.
- l.202, 273 (`run outline`), l.363-371, 420-455 (fight-data.json files): unchanged.
query-fights-route.test.mjs: l.15 helper `rows = d => d.map(...)` -> `d => d.rows.map(...)` (covers l.70, 77, 78, 85, 93); l.33-38 'PB view JSON keeps its keys': `d` -> `d.rows` for `length`, `[0]`; l.45, 54, 99-103 (`d.map(...)`, `d.length`, `d[0]`) -> `d.rows...`; l.114-115 as in the Cases table. `--describe` tests (l.141-193) unchanged.
query-sections-route.test.mjs: l.19 helper `d.sections.find` -> `d.rows.find`; l.41, 63, 119, 133, 224-227 `d.sections.` / `all.sections.` / `plain.sections` -> `.rows`; l.40 `d.pbRoute` unchanged; l.42 `for (k of ['route','reference','total']) !(k in d)` stays (and the test title 'keeps sections and pbRoute' -> 'keeps rows and pbRoute'); l.164 `{ note, sections: [] }` -> `{ note, rows: [] }`. l.237-243 (`sectionTable` library) unchanged.
query-route-select.test.mjs (`stats attempts`): l.9 `ids = d => d.routes.map`, l.24-35, 43-46, 60-61, 78 `d.routes`/`d.attempts` unchanged (extras keep names); l.53-54 `.fights` -> `.rows`; l.85 `d.fights.map` -> `d.rows.map`. l.88-196 are `--build` / fight-data.json: unchanged.
query-attempts-as-runs.test.mjs: l.106, 111, 125 `s.sections` / `.sections[0]` -> `.rows`; l.132-133 `rows.find` of `stats regions` -> `.rows.find` (rename var `out`); l.179 `stats herding ... .runs.map(r => r.name)` -> `.rows.map`; l.171, 173 `stats weapons ... .runs` unchanged; l.254-256 `run weapons` `w.weapons.map` -> `w.rows.map`; l.337 `.categories.find` -> `.rows.find`; l.344-363 `.attempts`, `.noTrace` unchanged (`stats attempts` extras); l.324-330 (text equality) unchanged.
query-routes-deaths.test.mjs: l.184-188 `a.routes.find` (`stats attempts`) unchanged (extra keeps its name). Nothing to change in this file.
query-routes-regression.test.mjs, query-fights-intersection.test.mjs, query-options.test.mjs, query-groups.test.mjs, query-docs.test.mjs, brief.test.mjs, category-cli.test.mjs: text / exit-code / `--build` only (`stats ... --json` in query-options l.2048/2110 pairs only `JSON.parse`): unchanged.
query-stats-pickups.test.mjs: `out.items` -> `out.rows` at l.134-135, 154-157, 162-163, 176-178 (`by`), 207 (`deepEqual(out.rows, [])`), 237 (`json(j).items` -> `.rows`) and l.167-168 (`json(...).items` x2 -> `.rows`); `out.runs`, `out.note` unchanged.
query-stats-ammo.test.mjs: no change besides the added pin.
query-cli.test.mjs (stats / run weapons / brief)
- l.127-137 'sections, routes, bursts': `s.pbRoute` unchanged; l.135 `b.map(...)` -> `b.rows.map(...)`.
- l.191-197 `stats regions` `deepEqual(rows, [...])` -> `deepEqual(json(...).rows, [...])`; l.1839-1841 `rows.map` -> `.rows.map`; l.1857-1861 `Array.isArray(theirs)` -> `theirs.rows`, `theirs.map` -> `theirs.rows.map` (`notDeepEqual(theirs, mine)` unchanged); l.1867-1869 (note only) unchanged.
- l.251-252 `all.find` (stats groups) -> `all.rows.find`; `r239.groups` unchanged.
- l.285, 745, 1244-1252 `.cat` unchanged; l.740, 751-752, 779, 808, 1048, 1995-1996 `.categories` -> `.rows`; l.1935-1953 and 1977 (brief shape test: keys `['cat','categories']` -> `['cat','rows']`, `j.categories` -> `j.rows`); statsBriefJson comment l.696 -> `{ rows, cat }`.
- l.399-401 `b[0].best...` -> `b.rows[0]`; l.1008 `runNames(rows)` unchanged.
- l.617-624 stats herding: `x.regions` unchanged, `x.runs.map` -> `x.rows.map`; `th.things` unchanged.
- l.656 `w.weapons.map` (run weapons) -> `w.rows.map`; l.2344 `w.weapons[0]` -> `w.rows[0]`; l.2385 `Array.isArray(JSON.parse(a.stdout).weapons)` -> `.rows`; `w.runs`, `w.ammo`, `w.monsters` unchanged.
- l.777-778 `at.attempts` unchanged; l.771-775 only exit codes; l.986 `.sections` -> `.rows`; l.1235-1236 `json(stats fights ...).map(...)` -> `.rows.map(...)`; l.1277-1279 no-PB sections: `d.sections` `[]` -> `d.rows` `[]`.
- l.784-793 loop: add the key assertion (Cases table). l.1075-1080 (`stats herding --json` strings walk) unchanged.
test/integration/query.test.mjs: l.65 `s.sections.find` -> `s.rows.find` (`s.pbRoute.pb` unchanged); l.183-189 `x.runs[0].name` -> `x.rows[0].name` (`x.things`, `x.regions` unchanged); stats regions l.107-110 reads only stderr.
test/slow/query-cross.test.mjs: l.42-44 `out.items` of `stats pickups` -> `out.rows` (l.33-35, 41 are `map pickups`, which stays `items` + `rows`); `out.runs` unchanged; l.52-55 `stats ammo` unchanged.
test/slow/bl19-end-to-end.test.mjs: `stats fights --build`: unchanged.

## Text/CSV
No change. `out(data, rows, cols, text)` keeps its second and third argument for every command. The CSV of `stats attempts` stays the per-route flat rows, of `stats herding --things` the run rows. Diff against `output/bl24-baseline` (text and CSV only).

## Expected RED
- every new shape subtest: `assertShape` fails with `rows is not an array (keys: ...)` for the bare-array commands (regions, bursts, groups, fights), `expected object with rows, got array`; for keyed ones `rows is not an array (keys: sections,pbRoute)` etc.
- no-PB loop: `rows` undefined (`Array.isArray` false) with the old `sections|bursts|regions|spans` still present. `stats fights` no-PB gets its first test here (the old key was `spans`).
- run weapons vs stats weapons keys test: fails with the shape assertion (still `weapons`), not on the equality.
- `--route` no-fights: stdout `[]` vs `{ note, rows: [] }`.
- updated existing tests: `TypeError: Cannot read properties of undefined (reading 'map'|'find'|'length'|'0')` on the new `.rows` read; `deepEqual` of brief keys (`categories` vs `rows`); sections-route l.164 `deepEqual` (`sections: []` vs `rows: []`).
- Pins that pass now (marked): stats ammo `assertShape`. No other test passes before the code; none fails for an unrelated reason (all failures are the key rename).

## Files
- create `test/unit/query-stats-json-shape.test.mjs`; edit the files listed above; reuse `test/helpers/json-shape.mjs` and `route-sandbox.mjs` (no change).
- code (for the planner): `scripts/query.mjs` `case 'regions'`, `'sections'` and `sectionsOnRoute`, `'bursts'`, `'herding'` (all-runs `out(data)` only), `'groups'` (non-run branch only), `'weapons'` (both the empty and the full `out`), `'stats-pickups'`, `'fights'` (spans `out`, the `--route` no-fights note), `'attempts'`, `brief()` JSON print, the matching `noPb(...)` empties; the header comment at the top and `scripts/CLAUDE.md` where they name the old keys.

## Interfaces assumed
CLI only: `--json` of the commands above prints the objects in the table. No new flags. `assertShape(out, { extras, gone, min })` from AC11.

## Ambiguities
1. `stats fights --route R` without fights: today stdout `[]` and the note on stderr. Plan: `{ note, rows: [] }` on stdout and no stderr line (same as every other empty case). If the stderr line must stay, one assertion in query-fights-route changes (`j.stderr.includes(msg)` kept).
2. `stats attempts` rows = the catalogue fights (as you said), although the text prints the per-route tables first; `routes` stays an extra (per route: `id reference finished attempts runs fights`).
3. `stats sections` JSON rows are all sections (including those off the PB route), as today; only the text hides them without `--all`.
4. `case 'weapons'` is shared, so `run weapons` changes with `stats weapons` here (its tests are updated now; AC14 only adds the pin and `run` group other commands). If you want `run weapons` unchanged until AC14, the code must branch on `group`, and the 4 run-weapons reads stay `.weapons`; I recommend not splitting.
5. `stats weapons` with no runs: the fixture that reaches the 'no runs in this category' branch must be confirmed by the code planner (`--cat o` expected, not run).
