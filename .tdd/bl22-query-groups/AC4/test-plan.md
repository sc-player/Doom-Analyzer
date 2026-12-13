# BL22 AC4 test plan: the `map` group (`runs`, `deaths`, `attempts`)

## Migration (command word only)
Every flat `runs` / `deaths` call becomes `map runs` / `map deaths` in `test/unit/query-cli.test.mjs` (incl. the STATS list,
zero-user, no-regions and owner tests), `test/unit/query-attempts-as-runs.test.mjs` (runs x2, the attempts/deaths loop),
`test/integration/query.test.mjs` (`q(['map','runs'...])`, deaths) and `test/slow/bl19-end-to-end.test.mjs` (2 runs calls).
Flat `attempts` calls untouched. The no-map-data test keeps `strg/strg09`.

## New tests (query-cli.test.mjs, describe "the map group (BL22 AC4)")
1. `map runs` text + `--finished --json`; 2. `map deaths` text + `--json`. 3. `map attempts --json`: user rows (bare file,
endTime, cause, killer, trace true/false: st04m601 kept trace, st04m606 none). 4. text table columns and yes/no.
5. `--cat o` filters on intended. 6. `--owner someplayer`: `someplayer/st04m604`, trace true; text too. 7. trace false when the
kept trace file is gone. 8. owner with no attempts file: empty list + note, exit 0. 9. no fights.json, PB or region-map: works.
10. bad `--owner`: usage error. 11. flat `runs` and `deaths`: exit 1, "moved", name `map runs` / `map deaths`. 12. flat
`attempts` still works.

## Expected RED
Migrated and new `map ...` tests fail with `unknown command: map ...` (usage error, exit 1); flat-moved tests fail (flat still
runs, exit 0); flat `attempts` test passes only if its setup passes (it does).
