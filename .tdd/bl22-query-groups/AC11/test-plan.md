# BL22 AC11 test plan: stats fights --build (the flat fights is gone)

Files: test/unit/query-fights.test.mjs (migrations + new describe at the end), test/unit/query-cli.test.mjs,
test/unit/query-attempts-as-runs.test.mjs, test/unit/category-cli.test.mjs, test/slow/bl19-end-to-end.test.mjs.

## Migration (command word only, assertions unchanged)
Every flat `fights --build [--owner p] [--cat c]` became `stats fights --build ...` (13 places in the five files above).
No test in test/integration or test/helpers used it.

## New
query-fights.test.mjs, describe "stats fights --build (BL22 AC11)":
1. `stats fights --build --cat m`: exit 0, one-line report `wrote ...fight-data.json: N runs, M attempts (...)`, file written.
2. `stats fights --build --owner someplayer --cat m` writes someplayerm/analysis/fight-data.json (report names it).
3. Flat `fights`, `fights --build`, `fights --build --cat m`, `fights --build --owner someplayer --cat m`, `fights --describe`:
   exit 1, "moved", names `stats fights` and `routes fights`, stdout empty, user's fight-data.json unchanged.
   (`--owner` without --build stays covered by the AC10 test.)

category-cli.test.mjs:
4. `add spawns query.mjs with stats fights --build, once per owner and category`: a NODE_OPTIONS `--import` preload logs the
   argv of each query.mjs child; expects exactly `[strg/strg04, stats, fights, --build, --cat, m]` and the `fight data: wrote` line.
5. `a failing fight data build is a warning with the reason, and add still exits 0` (route naming a missing fight): stderr
   `warning: fight data for strg/strg04 (m) not built: ...`, exit 0. Passes before and after (guard).
Already covering category.mjs end to end after migration (they go red only once flat --build is removed, so green now):
`add rebuilds the fight data of a map with a fights.json`, `update of a player's folder builds the player's fight data ...`,
`update of a map with only a player's demos builds the player's fight data`.

## Expected RED
Migrated tests and tests 1-2 fail with the AC10 usage error "stats fights has no --build yet"; test 3 (--build forms) fails
because flat --build still works; test 4 fails (argv lacks `stats`); the bl19 slow test fails on its `stats fights --build`.
