# AC12 test plan: F3 for the `routes` group (`{ rows, ...extras }`)

Same global contract and helper (`assertShape` in `test/helpers/json-shape.mjs`, created in AC11) as AC11. `routes build` is a report, not a table, and `routes fights` without
`--propose` (`--build`, `--describe`) is AC13's fight data: neither is touched.

## Producers in scripts/query.mjs (current -> new)
| command | producer | now | new |
|---|---|---|---|
| routes list | `case 'routes'`, `tree = { routes, branches, none, noUnits }` printed by `out(tree, ...)` | | `{ rows: routes, branches, none, noUnits }` |
| routes list, no catalogue | same case, `{ note, routes: [], branches: [], none: [], noUnits: [] }` | | `{ note, rows: [], branches: [], none: [], noUnits: [] }` |
| routes list, no PB | `noPb('routes', { routes: [], branches: [], none: [] })` | | `{ note, rows: [], branches: [], none: [] }` (no `noUnits`, as today; keys unchanged apart from the rename) |
| routes list --match | `out({ run, units, routes: entries })` | | `{ rows: entries, run, units }` |
| routes regions | `case 'routes-regions'`, `out(g, ...)`, g = `{ routes, blocks }` | | `{ rows: routes, blocks }`; no PB: `noPb('routes regions', { rows: [], blocks: [] })` -> `{ note, rows: [], blocks: [] }` |
| routes fights --propose | `out(doc)` with `doc = { map, reference, fights }`; the `--route` fill variant `out({ map, reference, fights: part })` | | `{ rows: fights, map, reference }` in both |
| routes deaths | `out({ routes: data, total })` | | `{ rows: data, total }`; no catalogue `{ note, rows: [] }` (still no `total`) |

## Cases
| test (name after behaviour) | file | setup | action | assertion |
|---|---|---|---|---|
| `routes group --json: every table command is { rows, ...extras } and the old names are gone` (table-driven, subtests) | new `test/unit/query-routes-json-shape.test.mjs` using `setup` from `test/helpers/route-sandbox.mjs` (user + others, record2 not needed; has fights.json with `record`, `attempts-only`) and regions via the same fixture routes-deaths uses (`fixture(t)` in query-routes-deaths.test.mjs: move/duplicate its few lines into the new file or export it from the helper) | one sandbox | the 5 commands below `--json` | see next 5 rows |
| ... routes list | | | `routes list --cat m --json` | `assertShape(out, { extras: ['branches','none','noUnits'], gone: ['routes'] })`; `rows.map(id)` equals `['record','attempts-only']` (existing expectation, l.65 of query-routes-list) |
| ... routes list --match | | | `routes list --cat m --match someplayer/st04m604 --json` | `assertShape(out, { extras: ['run','units'], gone: ['routes'] })`; `out.run` is the matched run name |
| ... routes regions | | | `routes regions --cat m --json` | `assertShape(out, { extras: ['blocks'], gone: ['routes'] })` (needs `region-map.json`; the fixture of query-cli 'routes and deaths by region' describe: so put this row in query-cli.test.mjs, same describe as l.353, instead) |
| ... routes fights --propose | | | `routes fights --propose st04m602 --cat m --json` | `assertShape(out, { extras: ['map','reference'], gone: ['fights'] })` |
| ... routes fights --propose --route fill | | | `--propose st04m608 --route short --cat m --json` (the fill case of query-propose-route l.126) | same shape, `rows.length` 1: put in query-propose-route.test.mjs as an added assertion on the existing test, not a new test |
| ... routes deaths | | | `routes deaths --cat m --json` | `assertShape(out, { extras: ['total'], gone: ['routes'] })` |
| `routes list --json with no PB is { note, rows: [], branches, none }` | query-routes-list.test.mjs, extends existing 'the no-PB note still comes first' | `setup(t, { user: false, fights: null })` | as existing | `deepEqual(Object.keys(d).sort(), ['branches','none','note','rows'])`, `d.rows` `[]` |
| `routes regions --json with no PB is { note, rows: [], blocks: [] }` | query-cli.test.mjs (`routes regions` needs-PB case; add if no test pins the empty JSON: grep found none) | user without PB (as 'sections, routes, bursts and regions with no user PB' l.778 setup) | `routes regions --cat m --json` | `{ note, rows: [], blocks: [] }` keys exact; note matches /PB/ |

New tests: 1 table test (5 subtests: list, match, regions, propose, deaths; propose-fill and the two empty-note checks are assertions added to existing tests) + 1 new routes-regions no-PB test = 2 new tests. The two "empty" pins for routes list/deaths are the existing tests, updated.

## Existing tests to update (deliberate; the read of the JSON of a routes command changes `.routes`/`.fights` -> `.rows`)
Do NOT touch `s.edit(d => d.routes...)`, `s.doc().routes`, `data.routes` of fight-data.json: those are the fights.json / fight-data files, not command JSON.
query-routes-list.test.mjs (JSON `d` of `routes list`)
- l.58 `byId = (d, id) => d.routes.find(...)` -> `d.rows.find`; l.65-66, 89, 129, 131, 182-183, 193, 236, 246, 264-265: `d.routes.` -> `d.rows.`. `d.none`, `d.noUnits`, `d.branches` unchanged.
- l.329-332 `deepEqual(d, { note: NOTE_M, routes: [], branches: [], none: [], noUnits: [] })` -> `{ note: NOTE_M, rows: [], branches: [], none: [], noUnits: [] }`; test title 'gives an empty routes list' -> 'gives empty rows'.
- l.352 no-PB: keep `d.note` checks, add the keys assertion above.
query-route-match.test.mjs (`routes list --match` and `routes list`)
- l.18 `byId` -> `d.rows.find`; `d.routes.map/length/[0]` at l.111, 126, 140, 149, 155-157, 168-170, 176, 183-185 -> `d.rows`; l.208-219 `da`/`db` full deepEqual and `d.branches` unchanged (key names inside unchanged).
- l.130 `s.doc().routes`, and every `d.routes.push` / `d.routes.find ... .name =` inside `s.edit` unchanged.
query-routes-deaths.test.mjs
- l.43 `rowsOf = r => json(r).routes` -> `.rows`; l.162, 170, 243 `j.routes` -> `j.rows`; l.178 `l.routes.find` (routes list JSON) -> `l.rows.find`; l.200 `d.routes.map` -> `d.rows.map`; `d.total`, `j.total`, `l.none` unchanged. l.187-188 `a.routes.find` is `stats attempts` (AC13): unchanged.
query-routes-regression.test.mjs
- l.61 `listed = r => { const d = json(r); return Array.isArray(d) ? d : (d.routes ?? []); }` -> `json(r).rows`. IMPORTANT: the old `?? []` fallback would make the `!rows.some(...)` regressions (l.68-78, l.137) pass vacuously on a wrong shape: the new helper must be strict (throw when `rows` is not an array).
query-cli.test.mjs
- l.130-132 `r.routes.map(...)` -> `r.rows.map(...)`; `r.branches` unchanged; l.353-356 `g.routes.map` -> `g.rows.map`, `g.blocks` unchanged.
- l.1104-1105, 1113-1116, 1124, 1130-1131, 1505-1506: `d.routes[...]`/`d.routes.length`/`for (x of d.routes)` -> `d.rows`; l.1168-1169 `d.routes.every`, `d.none` -> `d.rows.every`, `d.none` unchanged; l.1381-1382, 1391-1394 likewise. Check each `d` is a routes JSON before editing (l.739 `c.routes[0]` is `stats brief`: AC13, unchanged).
- l.711-720 (`unrooted(...)` string compare), l.975-985 (`runNames` walks any shape), l.778 loop (note only): no change.
query-attempts-as-runs.test.mjs
- l.269-271 `r.routes.map(...)` -> `r.rows.map(...)`; `r.none` unchanged. l.238-240 (`f.reference`) unchanged; add `assert.equal(Array.isArray(f.rows), true)`.
query-propose-route.test.mjs
- l.126-128 `d.fights.length`, `d.fights[0].to` -> `d.rows.length`, `d.rows[0].to`; add the fill-variant shape check (`assertShape(d, { extras: ['map','reference'], gone: ['fights'] })`).
query-fights.test.mjs
- l.92-93, 101-102 and 488-489 `p.fights.map(...)` / `p.fights.map(...).slice(0, 3)` -> `p.rows.map(...)`; `p.reference` unchanged; l.411-413 `JSON.parse(r.stdout).reference` unchanged.
test/integration/query.test.mjs: l.68-69 `r.routes.some` -> `r.rows.some`; l.98-100 `g.routes.find` -> `g.rows.find`.
test/slow/query-cross.test.mjs: l.65-66 `.routes` -> `.rows` for both `routes deaths` and `routes list`; `r.id` reads unchanged.
Unchanged on purpose: query-route-select.test.mjs (`stats attempts` JSON: AC13), query-routes-build.test.mjs (build report), query-fights-route / query-fights-intersection / query-sections-route (`--route` of stats commands: AC13), query-options.test.mjs, test/helpers/*.

## Text/CSV
No existing text or CSV assertion changes (tests for `routes list`, `--csv` prints the note as text l.338-343, `routes regions --csv` query-cli l.1419, text tables). Also diff against `output/bl24-baseline`.

## Expected RED
- table subtests: `assertShape` fails with `rows is not an array` for each of the 5 (old keys `routes` / `fights`); deaths and list also note `routes` remains.
- no-PB routes regions test: keys `['blocks','note','routes']` vs expected `['blocks','note','rows']`.
- updated existing tests: `TypeError: Cannot read properties of undefined (reading 'map'|'find'|'length')` on `d.rows...`; the empty-note tests: deepEqual `routes: []` vs `rows: []`; routes-regression `listed` throws (strict helper) instead of silently returning [].
- no test here passes before the code, and none fails for an unrelated reason.

## Files
- create `test/unit/query-routes-json-shape.test.mjs` (the 5-subtest table); edit the files above; reuse `test/helpers/json-shape.mjs` (AC11) and `route-sandbox.mjs` (no change needed; `json()` is generic).
- code (for the planner): `scripts/query.mjs` `case 'routes'` (match, empty, tree), `noPb` call sites for `routes`/`routes regions`, `case 'routes-regions'`, `case 'routes-deaths'` (both prints), `case 'fights'` propose (both `out(...)`); header comment l.44-47 and `scripts/CLAUDE.md` where they name `routes`/`fights` JSON keys.

## Interfaces assumed
CLI only: `--json` of `routes list [--match <run>] | routes regions | routes fights --propose [<run>] [--route r] | routes deaths` prints the object above; no new flags.

## Ambiguities
1. `routes list` no-PB JSON lacks `noUnits` (the no-catalogue one has it). Plan keeps keys as today (rename only). Say if you want `noUnits: []` there too (a one-line change plus the keys assertion).
2. `routes list --match` has no `none` and `branches`: only `{ rows, run, units }`, as today.
3. `routes fights --propose` dropped no key; `rows` holds the full fight objects (the text prints a reduced `id name from to` table; CSV unchanged).
4. `routes regions` extras: only `blocks` (no `note` outside the no-PB case). The `--all` option does not change the shape.
