# AC11 test plan: F3 for the `map` group (`{ rows, ...extras }`)

Global contract (AC11-AC14): JSON top level is an object with `rows`; one table -> `rows`; two tables -> the one the text prints first is `rows`;
every other former top-level key keeps its name. Text and CSV output do not change (see "Text/CSV" below).

## Producers in scripts/query.mjs (current -> new)
| command | producer | now | new |
|---|---|---|---|
| map runs | `case 'runs'` via `out(data, ...)` | top-level array of runs | `{ rows: runs }` |
| map deaths | `case 'deaths'` via `out(rows, ...)` | top-level array | `{ rows }` |
| map attempts | `case 'map-attempts'`: `out({ attempts: data })` and the empty case `{ note, attempts: [] }` | `{ attempts }` | `{ rows }`; empty `{ note, rows: [] }` |
| map regions | `mapRegions()` `{ regions: rows, groups }` | | `{ rows, groups }` |
| map weapons | `mapWeapons()` `data = { gameData, ammo, weapons, monsters, notes }` | | `{ rows: weapons, gameData, ammo, monsters, notes }` |
| map pickups | `mapPickups()` `{ regions: counts, items }` | | `{ rows: counts, items }` |
| map brief | `brief()` `{ map }` | | unchanged |

Empty cases: `map runs` / `map deaths` with nothing to list print `{ rows: [] }` (no note exists today; none is added). `map attempts` keeps its note.

## Cases
New shared helper `test/helpers/json-shape.mjs` (export `assertShape(out, { extras = [], gone = [], min = 1 }, label)`): fails unless
`out` is a plain object (not an array), `Array.isArray(out.rows)`, `out.rows.length >= min`, `Object.keys(out)` sorted equals `['rows', ...extras]` sorted
(exact key set: this also proves no second top-level array under the old name), and every name in `gone` is `undefined`.

| test (name after behaviour) | file / describe (uses its own setup) | action | assertion |
|---|---|---|---|
| `map runs, deaths and attempts --json are { rows } and the old names are gone` (table-driven, 3 subtests) | query-cli.test.mjs, 'groups: the map group (BL22 AC4)' (`mapWithOthers(sb); userAttempts(sb); withRegions(sb)`; `map deaths` needs `--cat m` and regions) | each command `--json` | `assertShape(out, {}, cmd)`; attempts also `gone: ['attempts']`; `out.rows[0]` still has the row fields (e.g. `name` for runs) |
| `map regions --json is { rows, groups }` | 'map regions (BL22 AC5)' (`setupMap`) | `map regions --json` | `assertShape(out, { extras: ['groups'], gone: ['regions'] })` |
| `map weapons --json is { rows, gameData, ammo, monsters, notes }` | 'map weapons (BL22 AC13)' (`bare`) | `[...MW, '--json']` | `assertShape(out, { extras: ['ammo','gameData','monsters','notes'], gone: ['weapons'] })` |
| `map pickups --json is { rows, items }` | query-map-pickups.test.mjs (`setup(t)`) | `map pickups --json` | `assertShape(out, { extras: ['items'], gone: ['regions'] })` |
| `map brief --json stays { map } with no rows` | query-cli.test.mjs, 'map brief and stats brief (BL22 AC7)' | `map brief --json` | `Object.keys(out)` equals `['map']`; `out.rows` undefined |

5 new tests (7 shape checks). The "empty" cases are not new tests: the existing empty tests are updated (below) and assert the whole object:
`map runs` / `map deaths` empty `deepEqual(out, { rows: [] })`; `map attempts` with no file keeps `{ note, rows: [] }` (`Object.keys(out).sort()` equals `['note','rows']`).

## Existing tests to update (deliberate; access path change)
query-cli.test.mjs
- l.81 `rs.map(...)` -> `rs.rows.map(...)` (json result `.rows`); l.89-91 `rs.length`, `rs.filter` -> `rs.rows.length`, `rs.rows.filter`.
- l.363 `deepEqual(json(map deaths), [ {...}, {...} ])` -> `deepEqual(json(...).rows, [ ... ])`.
- l.754 `rs.map` -> `rs.rows.map`; l.948 `.map(r => r.name)` -> `.rows.map(...)`; l.1363 -> `rs.rows`.
- l.764-769 `deepEqual(json(map runs --json), [])` and the same for `map deaths` -> `deepEqual(..., { rows: [] })`; l.1251-1253 same for `map deaths` (`JSON.parse(r.stdout)` `{ rows: [] }`).
- l.1563 `rs` (map runs --finished) -> `.rows`; l.1572 `rows` (map deaths) -> `.rows`; check the lines after each for `rs.length`.
- l.1578-1581, 1600, 1606-1611, 1621-1623 `r.attempts` -> `r.rows`; l.1631 `JSON.parse(j.stdout).attempts` -> `.rows`; l.1644 `.attempts.length` -> `.rows.length`.
- l.1734-1736 `deepEqual(json(map regions), { regions: EXPECTED, groups: [...] })` -> `{ rows: EXPECTED, groups: [...] }`; l.1752, 1759, 1768, 1783 `.regions` -> `.rows`.
- l.2132, 2161, 2162 (`d.weapons`) -> `d.rows`; the other `d.monsters`/`d.ammo`/`d.notes`/`d.gameData` reads stay (extras). l.2290 `w.weapons` is `run weapons`: AC14, not touched.
- l.674 `STATS` (`['map','runs']`) and l.764 loop only compare stdout / exit code: no change.
query-attempts-as-runs.test.mjs
- l.210 `deepEqual(json(map runs --json), [ {..}, ... ])` -> `deepEqual(json(...).rows, [ ... ])`; l.220 `.map(r => r.name)` -> `.rows.map(...)`; l.374 helper `runs = (sb, ...extra) => json(...)` -> `json(...).rows` (one edit fixes `counts(runs(sb))` callers); l.393-395 `rows = JSON.parse(r.stdout)` -> `.rows`; l.452 `deepEqual(json(...), [..])` -> `.rows`; l.490-491 `a.attempts.find` -> `a.rows.find`.
query-map-pickups.test.mjs
- l.78 `out.regions` -> `out.rows` (COUNTS); `out.items` stays; l.100-101 `json(j).regions` -> `.rows`; l.153-155 `out.regions` -> `out.rows` (two uses); l.163 `json(r).regions` -> `.rows`; test titles 'carries regions and items' -> 'carries rows and items'. `json(r).items` (l.113-115, 120-123) stays.
Others
- test/integration/query.test.mjs `q` helper returns parsed JSON: l.41 `runs.filter` -> `runs.rows.filter`; l.116-121 `rows = q(['map','deaths',...])` -> `.rows`.
- test/slow/query-cross.test.mjs l.32-35 `out.regions.reduce` (map pickups) -> `out.rows.reduce` (two uses), `out.items` stays; l.41 `.items` stays.
- test/slow/bl19-end-to-end.test.mjs l.163, 168 `JSON.parse(runsUser.stdout).map(...)` -> `.rows.map(...)`.
- test/helpers/others-fixture.mjs, route-sandbox.mjs: no map-group JSON read; no change (`json()` is generic).
- query-options.test.mjs: exit codes only; no change. query-routes-*.test.mjs: none reads the map group.

## Text/CSV
Not rewritten: every existing text and CSV assertion for these six commands stays byte for byte (that is the proof it did not change). The caller also diffs the text/CSV
output against `output/bl24-baseline` (after.sh); JSON is not diffed (it changes by design).

## Expected RED (before the code change)
- shape tests: `assertShape` fails at `Array.isArray(out.rows)` for map runs/deaths (an array: "expected object with rows, got array"), map attempts (`rows` undefined, key `attempts`), map regions (`regions`), map weapons (`weapons`), map pickups (`regions`): assertion message `rows is not an array`.
- brief test: PASSES already (intended: it pins the exception, not a RED test; the other 4 new tests are RED).
- updated existing tests: `TypeError: Cannot read properties of undefined (reading 'map')` (`rs.rows`), or `deepEqual` array vs `{ rows: [] }` mismatch; for attempts "`undefined` is not iterable". These are RED for the stated reason (old shape), not unrelated.
- empty `{ rows: [] }` tests: actual `[]`, expected `{ rows: [] }`; attempts note test: actual keys `['attempts','note']`.

## Files
- create `test/helpers/json-shape.mjs` (`assertShape`); AC12 reuses it.
- edit query-cli.test.mjs, query-attempts-as-runs.test.mjs, query-map-pickups.test.mjs, test/integration/query.test.mjs, test/slow/query-cross.test.mjs, test/slow/bl19-end-to-end.test.mjs.
- code (for the planner): `scripts/query.mjs` `case 'runs'`, `case 'deaths'`, `case 'map-attempts'` (both JSON prints), `mapRegions`, `mapWeapons`, `mapPickups`; update the header comment l.58 and `docs`/CLAUDE.md JSON notes in `scripts/CLAUDE.md` if they name `attempts`/`regions`.

## Interfaces assumed
- CLI only: `query.mjs <map> map runs|deaths|attempts|regions|weapons|pickups --json` prints an object with the keys above; no new flags.
- helper `assertShape(out, { extras, gone, min }, label?)` in `test/helpers/json-shape.mjs`.

## Ambiguities
1. AC text says extras include "`regions` for `map pickups`' other table". In code `regions` is the counts table (the one the text prints) and `items` the other. Plan follows the global contract: `rows` = counts, `items` stays, `regions` disappears. Confirm.
2. `map weapons`: rows = weapons (the text prints weapons first). `ammo` is an object keyed by ammo type, not a table: stays an extra.
3. Empty `map runs`/`map deaths` carry no note today; plan keeps `{ rows: [] }` without inventing one.
