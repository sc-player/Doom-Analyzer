# AC2 test plan: `map pickups`

## Interfaces assumed
- CLI `node scripts/query.mjs <map> map pickups [--json|--csv] [--cat c]` (cat accepted, ignored, as `map regions`).
- Reads `map/things.json`, `map/sectors.json` (`secret` flag per sector id), `map/region-map.json` (`regions[{id,name}]`, `sectorRegions: { "<sector>": [regionId...] }`). A sector in several regions: names joined with ' / ' (as query.mjs line ~1297). Missing region-map: `fail('no regions for this map: run node scripts/regions.mjs <map path> first')` (the `map regions` text). Missing things.json: error `no map data for ...`.
- Calls `placedPickups(things, regionOfSector, secretSectorSet)` (AC1).
- Text table columns `region kind count secret` (rows in `counts` order, region null shown as `-`). `--csv`: header `region,kind,count,secret`, one row per region/kind. `--json`: `{ regions: counts, items }` (AC1 shapes).
- GROUPS.map.pickups = 'map-pickups'; USAGE line mentions `map pickups`; OWNER_REFUSED['map pickups'] = 'not for map pickups, the listing is map-level' (not in OWNER_RULES).

## Cases
File `test/unit/query-map-pickups.test.mjs` (describe `map pickups (BL25 AC2)`). Helpers copied from query-cli: local `cli(sb,args)` (spawn CLI with sb.env, cwd sb.root), `json(r)`. Setup `withSandbox(t,{})` + `mapWithOthers(sb)` (gives the 4-sector region map: yard 0,1; hall 2; exit room 3), then a `fixture(sb)` overwrites in `<sb.paths.runs>/strg/strg04/map`:
- `things.json`: id1 weapon sector0; id2 ammo s0; id3 ammo s1; id4 health s2; id5 key s2; id6 armor s3; id7 ammo s3; id8 monster s0; id9 marker s0; id10 health s2 `spawns:false`.
- `sectors.json`: ids 0-3 with `secret:true` only for 3.
- `region-map.json`: existing content plus `sectorRegions {"0":["yard"],"1":["yard"],"2":["hall"],"3":["exit"]}`.

Expected counts: exit room ammo 1/secret 1, exit room armor 1/1, hall health 1/0, hall key 1/0, yard weapon 1/0, yard ammo 2/0. 8 placed items total.

| test | action | assertion |
|---|---|---|
| prints a table of region, kind, count and secret per region and kind | `map pickups` | exit 0; header matches /region.*kind.*count.*secret/; lines[1] matches /^exit room\s+ammo\s+1\s+1$/; last row `yard ammo 2 0`; 7 lines + header = 7 rows (6 counts rows + header = 7 non-empty lines) |
| --json carries regions and items | `--json` | `regions` deepEqual the 6 counts rows; `items.length === 8`; item id 6 has `secret:true, region:'exit room'`; no monster/marker/spawns-false id |
| --csv has a header and one row per region and kind | `--csv` | header `region,kind,count,secret`; 7 lines; `exit room,ammo,1,1` present |
| an item in a sector with no region is listed with region null | add id11 ammo sector 2 with sectorRegions entry removed for 2 only | `--json`: that count row has `region:null`, last; table shows `-` |
| a sector in two regions names both | sectorRegions "2":["hall","yard"] | item region `hall / yard` |
| works for a map with no runs of the user's and no PB | `mapWithOthers(sb,{user:false})` + fixture | exit 0, same counts |
| works with only map files, no index or runs | bare sandbox with the four map files | exit 0 |
| no region-map.json is the regions.mjs error | delete region-map.json | exit 1, stderr /no regions for this map.*scripts\/regions\.mjs/, no 'unknown command', stdout empty |
| no things.json fails clearly | delete things.json | exit 1, stderr /no map data/ |
| sectors.json missing: nothing is secret (no failure) | delete sectors.json | exit 0, all `secret` 0 (feature-plan Assumptions) |
| accepts --cat | `--cat o --json` | same regions as without |
| --owner is refused with the map-level reason | `map pickups --owner someplayer` | exit 1, stderr contains `not for map pickups, the listing is map-level`, stdout '' |
| usage text lists map pickups | no args | stdout+stderr includes `map pickups` |

Edit `test/unit/query-groups.test.mjs`: `TABLES.map` gets `'pickups'` (drives the known-pair test and the "needs a command lists exactly" and usage tests) and the `refused` list gets `['map','pickups']`. Add `pickups: ['map pickups', 'run pickups']`? No: OLD_FLAT `pickups` expects stderr naming 'run pickups' only; the MOVED text for flat `pickups` is left as is (flat name still moves to run pickups) so that entry stays unchanged.

## Expected RED
- New file: each CLI case exits 1 with stderr `unknown command: map pickups (map commands: ...)`; assertions on exit 0 fail ("1 !== 0"). The error cases (no region-map, no things, --owner refused) fail too: stderr is the unknown-command message, not the expected text (`--owner` case: exit is 1 but stderr lacks the reason; passes the exit check, fails the match). The "usage lists map pickups" case fails: text lacks it.
- query-groups: known-pair test fails (`unknown command` for map pickups), "needs a command" list test fails (listed set missing pickups), `--owner` refused loop fails (stderr is unknown command, so `doesNotMatch(/unknown command/)` fails).
- No test passes before the code. Tests depend on AC1's `placedPickups`; for RED order AC1 lands first, so these fail on the CLI missing, not the module.

## Ambiguities
- Region of a multi-region sector (joined names) and null region display `-` are chosen here; JSON keeps null.
- Missing `sectors.json` tolerated (no secrets) rather than an error; open question 1 resolved says sectors.json has the flag.
