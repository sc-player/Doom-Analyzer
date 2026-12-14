# AC4 test plan: `stats pickups`

## Interface assumed (CLI)
`node scripts/query.mjs <map> stats pickups [--cat c] [--owner p] [--json | --csv]`
- Registered: `GROUPS.stats.pickups = 'stats-pickups'` (or any internal name), a `stats pickups` line in `USAGE`, `'stats pickups'` in `OWNER_RULES`.
- Placed items: same source as `map pickups` (things.json, sectors.json, region-map.json; `placedPickups`). No region-map.json: exit 1,
  stderr `no regions for this map: run node scripts/regions.mjs <map path> first`, nothing on stdout (same as map pickups).
- Runs: the owner's finished runs of the category only (`load()` `.runs`; attempts never read). Owner = user, or `--owner p`.
  The player's rows never change the user's output and the reverse. Pickup events matched by `pickupStats(placed, runs.map(r => ({ name: r.name, events: r.events })))`.
- Rows sorted as `placedPickups` items (region, kind, id; null region last). Not sorted by took.
- Text table, columns in order: `id name kind region secret took median`
  (`secret` = `yes` or empty; `took` = `<took>/<runs>`, e.g. `2/3`; `median` = `formatTics(medianTic)` e.g. `0:01.28`, `-` when null; region null prints `-`).
- `--json`: `{ runs: <finished run count>, items: [ { id, name, kind, x, y, region, secret, took, runs, medianTic, firstTic, lastTic } ] }` (region null stays null).
- `--csv`: header `id,name,kind,region,secret,took,runs,medianTic,firstTic,lastTic`; one row per item; secret `true`/`false`; nulls empty (toCsv).
- No finished run of the owner: exit 0, the `noPb` note. User: `no PB of yours in this category: pickups has nothing to show; for a player's use --owner <player>`;
  with `--owner p`: `no finished run of p in this category: pickups has nothing to show`. JSON: `{ note, runs: 0, items: [] }`; CSV prints the note (as other noPb commands).

## Files
- New `test/unit/query-stats-pickups.test.mjs`, in the style of `query-map-pickups.test.mjs` (`cli`, `json`, `thing`, `SECTOR_REGIONS`, `SECTORS`, `fixture` copied; `setup` = `withSandbox` + `mapWithOthers(sb, opts)` + fixture, which overwrites things.json/sectors.json/region-map.json; `--cat m` on every call as the fixture's runs are UV Max).
- Fixture runs (all in the test file, no new helper file; uses `trace` from `others-fixture.mjs`):
  - `pickTrace(end, picks)`: `trace()` rows `0..end` in sector 1, one `pickup` row per `[tic, tx, ty]` with detail `thing=SHOT;type=27;counted=1;tx=<tx>;ty=<ty>`, then a `line_use`+`exit` pair at `end` (finished run).
  - The user has 1 finished run (st04m602) from `mapWithOthers`; `addUserRun(sb, file, time, timeTics, picks)` parses `index.csv` (`parseCsv`/`toCsv`, `INDEX_COLUMNS`), clones the user's row with the new file/time/timeTics, and writes `runs/<runFolderName(time,file)>/trace.csv`. Use it to make 3 user runs R1 (st04m602, replaced trace), R2 (st04m606, 0:03.00 / 105), R3 (st04m607, 0:03.50 / 123). R1 trace file is overwritten in place.
  - The player (someplayer) has st04m602 and st04m603 finished runs; overwrite their trace.csv files with pickTrace so they take only item 3 (and item 1 once).
  - The user's attempt st04m601 (`attempts/st04m601.csv.gz`, gzipped via `gzipSync`) is overwritten with a trace that takes item 3, to prove attempts are excluded.
- Placed items (THINGS as in map-pickups: x = id*10, y = id*20): 1 weapon s0 yard, 2 ammo s0 yard, 3 ammo s1 yard, 4 health s2 hall, 5 key s2 hall, 6 armor s3 exit room (secret), 7 ammo s3 exit room, plus monster 8, marker 9, 10 not spawning (excluded). Order: exit room ammo 7, armor 6; hall health 4, key 5; yard weapon 1, ammo 2, 3.
- User takes: item 1 in R1/R2/R3 at tics 10/20/30 (median 20); item 2 in R1 (12), R2 (18) -> 2/3, median 15; item 3 none (0/3, null);
  item 4 in R1 twice (40, 60) and R2 (50) -> 2/3, first 40, last 50, median 45; item 6 (secret) in R3 at 90 -> 1/3; item 5 and 7 none. A pickup at (999,999) in R1 (a drop).
- Edit `test/unit/query-groups.test.mjs`: line 17 `TABLES.stats` add `'pickups'`; the `accepted` list (lines 73-77) add `['stats', 'pickups']`. `refused` unchanged (stats pickups is not refused).

## Cases
| test | action | assertion |
|------|--------|-----------|
| the table has one row per placed pickup with took/runs and median time | `stats pickups --cat m` | header `id name kind region secret took median`; 7 rows in the order above; item 1 `3/3` and `formatTics(20)`; item 3 `0/3` and `-`; item 4 `2/3` and `formatTics(45)`; item 6 secret `yes` |
| skipped pickups show as took 0 and are not hidden | same | items 3, 5, 7 have `0/3` |
| --json carries runs and the full item rows | `--json` | `runs === 3`; items length 7; item 4 deepEqual `{id:4,name:'thing 4',kind:'health',x:40,y:80,region:'hall',secret:false,took:2,runs:3,medianTic:45,firstTic:40,lastTic:50}`; item 3 medianTic null; item 6 secret true |
| --csv has the header and one row per item | `--csv` | first line is the header above; 8 lines; contains `3,thing 3,ammo,yard,false,0,3,,,`; contains `4,thing 4,health,hall,false,2,3,45,40,50` |
| a drop at an unplaced position is not listed and does not change counts | R1 has pickup at (999,999) | no item with x 999; totals as above |
| attempts do not count | attempt st04m601 takes item 3 | item 3 took 0 (would be 1 if attempts leaked) |
| a player's runs never change the user's rows | player takes item 3; compare to a run with `others: false` | JSON `items` deepEqual in both setups |
| --owner counts only that player's finished runs | `--owner someplayer --json` | `runs === 2`; item 3 took 2/2; item 1 took 1; item 2 took 0; not the user's counts |
| --owner player table shows the player's denominators | `--owner someplayer` text | row item 3 `2/2` |
| no finished run of the user prints the note and exits 0 | `mapWithOthers(user:false)` | exit 0, stdout matches `/no PB of yours.*pickups has nothing to show/`, stdout has no table header |
| no finished run, --json carries the note | same with `--json` | `{ note: <string>, runs: 0, items: [] }`, exit 0 |
| a player with no finished run: owner note | `others:false` + `--owner someplayer` | exit 0 (expect the note `no finished run of someplayer in this category`) |
| a category with no runs prints the note | `--cat o` | exit 0, note |
| no region-map is the regions.mjs error | rm region-map.json | exit 1, stderr `/no regions for this map.*scripts\/regions\.mjs/`, stdout empty |
| a sector in no region lists region null | extra thing in sector 4 | json item region null, text row region `-`, sorted last |
| registered in usage | no args | output includes `stats pickups` |
| --owner accepted, bad name refused | `--owner Bad_Name` | exit 1, `--owner: a player name` (OWNER_RULES path) |

## Expected RED
Before code: `stats pickups` -> usage error `unknown command: stats pickups (stats commands: ...)`, exit 1, so
every functional test fails on `assert.equal(r.code, 0)` ("1 !== 0") and the note/refusal tests on their regex. The
region-map, usage and `Bad_Name` tests fail too (`unknown command` instead of the regions message / `--owner: a player name`;
for `Bad_Name` the check is after the unknown-command check, so it also fails). The updated `query-groups.test.mjs`
fails on `stats pickups` (never `unknown command` assertion, `needs a command` list, usage text list, and `accepted` list).
No test passes already.

## Ambiguities
- Position-only matching (see AC3): a dropped item on top of a placed one's position would count.
- Unknown `--owner` with no folder: the plan expects the noPb note (exit 0), because `load()` with an owner that has no rows yields no runs; the code planner should confirm and adjust that one test if `load` fails instead.
