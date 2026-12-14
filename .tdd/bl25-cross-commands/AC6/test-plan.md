# AC6 test plan: `query stats ammo`

## Files
- New `test/unit/query-stats-ammo.test.mjs` (CLI sandbox, same scaffolding as `test/unit/query-stats-pickups.test.mjs`: `cli`, `json`, `lines`, `baseDir`, `addUserRun`-style cloning of the first finished user row, `mapWithOthers`, `runTrace` imported from `../helpers/others-fixture.mjs`). No new shared helper; local helpers below.
- Edit `test/unit/query-groups.test.mjs`:
  - line 17 (`TABLES.stats`): append `'ammo'` (after `'pickups'`). This also drives the "every pair is known" test (line 60) and the "usage lists every pair / group lists exactly its commands" test (line 95).
  - line 76 (the `accepted` list, `--owner` taken): add `['stats', 'ammo']` next to `['stats', 'pickups']`.
  - Do not touch the `refused` list (line 84), `OLD_FLAT` (line 37) or `MOVED`.
- Code later: `scripts/query.mjs` `GROUPS.stats.ammo = 'stats-ammo'`, `OWNER_RULES` + `'stats ammo'`, `USAGE` line `stats ammo [--owner <player>]`, and (as `stats-pickups`) exempt `stats-ammo` from the `!L.hasRuns()` failure at line 826 so a category with no runs prints the note.

## Interface assumed
`node scripts/query.mjs strg/strg04 stats ammo [--cat m] [--owner p] [--json|--csv]`.
- Runs counted: the owner's finished runs of the category only (user's by default; no attempts, no pooling). Regions from the region map (`needRegions()`: no map file fails with `no regions for this map: run node scripts/regions.mjs <map path> first`, exit 1, empty stdout).
- Per run: `ammoByVisit(rows, regionRoute(r.regionByTic))` over `parseTrace` rows when the trace has ammo columns (`ammoRows(r)`); runs whose trace has none are skipped and counted in `skipped`. Visits go to `ammoStats(perRun, pbRun?.name)`; the PB is the owner's `pbRun`.
- Region shown by its name (`regions.name(id)`); ammo shown by `ammoLabels(wad).long` (STRG: bullets, shells, 40mm, .223).
- Text: a table with columns `region ammo pb best median picked runs` (header on the first line, then one row per `ammoStats` row in its order; `pb` = the PB run's spent, `-` when `pb` is null; numbers as plain JS numbers: `5.5`, `6.5`), then, when `skipped > 0`, a last line `N run(s) without ammo columns left out (retrace: node scripts/category.mjs update <map path> --retrace)` (`1 run without ...`, `2 runs without ...`).
- `--json`: `{ runs, skipped, labels, rows }` with `labels` = `{clip,shell,misl,cell}` long names and `rows` = `[{ region, name, key, ammo, pb, best, median, pickedUp, runs }]`, `region` the id, `name` the region name, `ammo` the label, `pb` = `{ spent, pickedUp, held }` or `null`.
- `--csv`: header `region,name,key,ammo,pb,pbPickedUp,pbHeld,best,median,pickedUp,runs`; one line per row; `pb*` empty when pb is null.
- No finished run: `noPb('ammo', { runs: 0, skipped: 0, rows: [] })` (text `no PB of yours in this category: ammo has nothing to show; for a player's use --owner <player>`, or `no finished run of <p> in this category: ammo has nothing to show`), exit 0; JSON carries `note`.
- Finished runs but none with ammo columns: exit 0; JSON `{ note, runs: 0, skipped: N, rows: [] }`; text note contains `no ammo columns` and `--retrace`.

## Fixture (all numbers hand-checked)
Map: `mapWithOthers(sb)` (regions yard = sectors 0,1; hall = sector 2; exit room = sector 3; user finished run `st04m602`, index time 0:02.86, the PB; player `someplayer` runs `st04m602` 0:02.00 and `st04m603` 0:02.50; user attempt `st04m601`). Local helper `ammoTrace(text, f)`: takes a trace text from `runTrace` and inserts four columns after column 17 (before `detail`, as `withAmmo` in others-fixture does) using `f(tic) -> [clip, shell, misl, cell]` for each row's tic; header `,detail` -> `,ammo_clip,ammo_shell,ammo_misl,ammo_cell,detail`. Rows of one tic share the ammo, so no event row creates a delta.

User runs (trace files written over/next to `runs/0002.86_st04m602/trace.csv`; R2 and R3 added by cloning the first finished user row in index.csv as in `addUserRun` of the pickups test: `st04m606.lmp` 0:03.00 105 tics, `st04m607.lmp` 0:03.50 123 tics):

- R1 = st04m602 (PB), `runTrace({t3:20,t4:95,end:100})`: yard tics 0-19, hall 20-94, exit room 95-100. `f`: clip 50 (t<10), 44 (10-29), 38 (30-59), 48 (60-95), 40 (t>=96); shell 0 (t<50), 8 (50-96), 6 (t>=97); misl, cell 0.
  - yard clip: entry 50, spent 6, picked 0. hall clip: entry 44, spent 6 (t30), picked 10 (t60). exit clip: entry 48, spent 8 (t96), picked 0.
  - hall shell: entry 0, spent 0, picked 8 (t50). exit shell: entry 8, spent 2 (t97), picked 0.
- R2 = st04m606, `runTrace({t3:25,t4:98,end:105})`: yard 0-24, hall 25-97, exit room 98-105. `f`: clip 50 (t<5), 40 (5-39), 30 (40-69), 33 (70-98), 30 (t>=99); shell 0 always.
  - yard clip: entry 50, spent 10, picked 0. hall clip: entry 40, spent 10 (t40), picked 3 (t70). exit clip: entry 33, spent 3 (t99), picked 0. Shell rows all 0.
- R3 = st04m607, `runTrace({t3:20,t4:100,end:123})`, written with no ammo columns (skipped).
- User attempt `attempts/st04m601.csv.gz`: a gzip of `ammoTrace(simpleTrace({t3:25,end:45}), t => [t < 5 ? 50 : 10, 0, 0, 0])` (spends 40 clip in the yard: if it leaked in, yard clip would show runs 3 and median 10, so assert on `runs` and `median`).
- Player `someplayer` st04m602 (trace overwritten, `runTrace({t3:20,t4:95,end:160})`): yard 0-19, hall 20-94, exit room 95-160. `f`: clip 50 (t<10), 40 (10-29), 35 (30-99), 30 (t>=100); other 0. yard clip entry 50 spent 10; hall clip entry 40 spent 5; exit clip entry 35 spent 5. Player `st04m603`: left without ammo columns (skipped). The player's PB (0:02.00) is st04m602.

Expected user table (runs R1, R2; PB R1; `skipped` 1):

| region name | key (label) | pb | best | median | picked | runs | pb detail |
|---|---|---|---|---|---|---|---|
| hall | clip (bullets) | 6 | 6 | 8 | 6.5 | 2 | {6, 10, 44}; spent [6,10], picked [10,3] |
| yard | clip (bullets) | 6 | 6 | 8 | 0 | 2 | {6, 0, 50}; spent [6,10] |
| exit room | clip (bullets) | 8 | 3 | 5.5 | 0 | 2 | {8, 0, 48}; spent [8,3]; the PB is not the best |
| exit room | shell (shells) | 2 | 0 | 1 | 0 | 2 | {2, 0, 8}; spent [2,0] |
| hall | shell (shells) | 0 | 0 | 0 | 4 | 2 | {0, 8, 0}; picked [8,0] |

Order: median spent descending; hall and yard tie at 8 and `ammoStats` orders ties by region id ascending (`hall` < `yard`). Left out: every yard shell, and all misl/cell rows (all zero).
Text rows (columns separated by whitespace): `hall bullets 6 6 8 6.5 2`; `yard bullets 6 6 8 0 2`; `exit room bullets 8 3 5.5 0 2`; `exit room shells 2 0 1 0 2`; `hall shells 0 0 0 4 2`; then the last line `1 run without ammo columns left out (retrace: ...)`.
Owner table (`--owner someplayer`, runs 1, skipped 1): `yard bullets 10 10 10 0 1`, `exit room bullets 5 5 5 0 1`, `hall bullets 5 5 5 0 1` in that order (median 10, then 5/5 tie: region ids `exit` < `hall`).

## Cases
| test | setup | action | assertion |
|---|---|---|---|
| the table has a row per region and ammo type with PB, best, median, picked and runs, most spent first | `setup(t)` | `stats ammo --cat m` | exit 0; `ls[0]` matches `/^region\s+ammo\s+pb\s+best\s+median\s+picked\s+runs$/`; the five rows above in order (regex per row, e.g. `/^hall\s+bullets\s+6\s+6\s+8\s+6\.5\s+2$/`, `/^exit room\s+bullets\s+8\s+3\s+5\.5\s+0\s+2$/`); 7 lines with the skipped note |
| ammo types are labelled per WAD | same | text | rows say `bullets` and `shells`, never `clip`/`shell` as labels |
| the PB column is the PB run's number and can differ from the best | same, `--json` | exit room clip row | `pb` deepEqual `{spent:8, pickedUp:0, held:48}`, `best` 3 |
| --json carries runs, skipped, labels and the rows | same, `--json` | | `runs` 2; `skipped` 1; `labels` deepEqual `{clip:'bullets',shell:'shells',misl:'40mm',cell:'.223'}`; `rows.length` 5; first row deepEqual `{region:'hall',name:'hall',key:'clip',ammo:'bullets',pb:{spent:6,pickedUp:10,held:44},best:6,median:8,pickedUp:6.5,runs:2}`; the exit room shell row has `region:'exit'`, `name:'exit room'`, `median:1` |
| --csv has the header and one row per line | same, `--csv` | | first line `region,name,key,ammo,pb,pbPickedUp,pbHeld,best,median,pickedUp,runs`; 6 lines; contains `hall,hall,clip,bullets,6,10,44,6,8,6.5,2` and `exit,exit room,clip,bullets,8,0,48,3,5.5,0,2` |
| a run whose trace has no ammo columns is left out with a note naming how many | same | text and json | text contains `/1 run without ammo columns left out/` and `--retrace`; json `skipped` 1 and `runs` 2 (R3 not counted); with R3 present the numbers are identical to the table (no effect on medians) |
| every finished run without ammo columns prints a note and exits 0 | `setup(t, { ammoRuns: false })` (R1 and R2 written plain, like R3) | text and `--json` | exit 0; text matches `/no ammo columns/` and `/--retrace/`; no table header; json `rows` `[]`, `runs` 0, `skipped` 3, string `note` |
| attempts do not count | same as main | json | yard clip `runs` 2 and `median` 8 (not 3 runs) |
| a player's runs never change the user's rows | `setup(t)` vs `setup(t, { others: false })` | `--json` rows | deepEqual (also `runs`, `skipped`) |
| --owner counts only that player's finished runs | `setup(t)` | `--owner someplayer` text and json | text rows as the owner table above plus the note `1 run without ammo columns left out`; json `runs` 1, `skipped` 1; yard clip `pb` `{spent:10,pickedUp:0,held:50}` |
| no finished run of the user prints the note and exits 0 | `setup(t, { user: false })` | `stats ammo --cat m` | exit 0; `/no PB of yours.*ammo has nothing to show/`; no table header |
| no finished run, --json carries the note | same | `--json` | `typeof note === 'string'`, `runs` 0, `rows` `[]` |
| a player with no finished run: the owner note | `setup(t, { others: false })` | `--owner someplayer` | exit 0; `/no finished run of someplayer in this category/` |
| a category with no runs prints the note | `setup(t)` | `--cat o` | exit 0; `/no PB of yours.*ammo has nothing to show/` |
| no region-map is the regions.mjs error | `setup(t)`, `rmSync(region-map.json)` | | exit 1; stderr `/no regions for this map.*scripts\/regions\.mjs/`; stdout `''` |
| usage text lists stats ammo | `setup(t)` | `cli(sb, [])` | output includes `stats ammo` |
| --owner refuses a bad player name | `setup(t)` | `--owner Bad_Name` | exit 1; stderr `/--owner: a player name/`; stdout `''` |
| query-groups: `stats ammo` is a known pair, in the group list, in the usage, accepts `--owner` | edits above | existing tests | pass |

`setup(t, { user, others, ammoRuns = true })`: `withSandbox` + `mapWithOthers(sb, { user, others })`, then write the traces above (R1 over the existing file; `addUserRun`-style rows for R2/R3 when `user`; the user's attempt; the player's `st04m602` overwritten when `others`). `ammoRuns: false` writes R1/R2/R3 plain (`runTrace` only).

## Expected RED
- Before any code, `stats ammo` is an unknown command: every case that asserts exit 0 and output fails (`expected 0, got 1`), including the no-run notes and the owner cases (all go through the same dispatch).
- No-region-map case: stderr is the unknown-command message, so `/no regions for this map/` does not match.
- Bad `--owner` and usage cases: stderr lacks `--owner: a player name` / the text lacks `stats ammo`.
- `query-groups.test.mjs`: with `'ammo'` added to `TABLES.stats` but no code, "every pair is known" fails (`unknown command`), "a group lists exactly its commands" fails (stats list lacks `ammo`), the usage test fails, and the `--owner` accepted test fails (`stats ammo` is rejected as unknown).
- "the player's runs never change the user's rows": would fail on exit/JSON parse, not pass vacuously.

## Risks for the code planner
- The sandbox regions resolve from `sector` (rows have x=y=0); the existing `run ammo`/`stats regions` fixtures rely on the same `withRegions` map, but the first GREEN run should confirm the three visits (yard, hall, exit) appear before blaming the aggregation.
- The PB run (`pbRun`) can be a run without ammo columns: then every `pb` is null (text `-`).
