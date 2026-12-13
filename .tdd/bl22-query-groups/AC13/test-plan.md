# AC13 test plan: `map weapons`

File: `test/unit/query-cli.test.mjs` (new describe at the end; reuses `setup`, `mapWithOthers`, `cli`, `json`).

Where the WAD comes from: the first segment of the map path (`strg` in `strg/strg04`), the same source `load()` uses
for `wad: parts[0]`. No map.json field and no run row is needed. Its files: `data/runs/<wad>/balance.json` (names, ammo
worth, advice), `data/game/<wad|doom2>/` (weapons.json, kills.json, monsters.json: copied from `data/game/doom2` as
query-fights.test.mjs does), and the map's `map/things.json` (monster placements, counted). Map data = `map/things.json`.

Fixture: things.json with 3 imps (3001), 2 shotgun guys (9) and a medikit, category-tagged like the real file;
balance.json renames the shotgun "boomstick" and misl to 40mm worth 10.

Cases (all through the CLI):
1. `--json`: gameData 'doom2', ammo names/worth/max (misl 40mm worth 10; shell worth 4; clip max 200 from game data),
   weapons list (pistol, boomstick, chaingun: ammo type; engine numbers incl. chaingun 2 shots), monsters of the map with
   counts, health, use and advice 'doom2', in count order; notes is an array.
2. text: weapons table, ammo table, monsters table lines (loose column order).
3. no measured column: no `dps`, `attacks`, `damagePerAttack` in JSON keys or text.
4. no runs: only `map/things.json` (no index.csv, no runs, no PB); garbage traces are never read; only another
   player's runs; no game data at all (gameData null, exit 0).
5. WAD with its own game data and no advice of its own: text marks `[Doom II advice]`, JSON advice 'doom2', gameData 'strg'.
6. no `map/things.json`: the 'no map data' error. `--owner`: usage error naming --owner. `map` alone lists weapons.
7. flat `weapons` still works (LEGACY_FLAT).

Expected RED: the new `map weapons` tests fail with `unknown command: map weapons (map commands: ...)` (exit 1 instead of
0); the `--owner` test fails because the error is "unknown command", not --owner; the no-map-data and flat tests may
pass for the right/wrong reason: no-map-data asserts the message `no map data`, so it is RED too. Flat weapons passes.
