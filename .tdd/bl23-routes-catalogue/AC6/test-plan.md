# AC6 test plan: `category.mjs add` / `update` run `routes build`

File: `test/unit/category-cli.test.mjs` (extend; a new describe `scripts/category.mjs builds the routes catalogue (BL23 AC6)`).
The file's helpers (`setup`, `fake`, `cli`, `FINISH`, `ATTEMPT`, `demoBuf`, `outLines`, `readFileSync`) are module-local, so a
second file would copy them; extending keeps one copy. Fake dsda-doom traces: `FINISH_TRACE` has one `exit` row, so a finished
run gives the single unit `exit` (key `'exit'`, as the existing tests' routes `units: ['exit']` assume; no `map/lines.json` needed);
`ATTEMPT` ends at tic 399 with no milestone (no unit, so it adds no route).

## Helpers to add (in the new describe)
- `spawnLog(sb)`: writes the preload used by the existing test at line 170 (logs the argv of every `query.mjs` child to
  `<sb.root>/query-spawns.jsonl`) and returns `{ env, spawns() }`; `spawns()` = parsed lines, `[]` when the file is missing.
  (Move the inline code of that test into this helper and reuse it there.)
- `routesDoc(mapDir)` = `JSON.parse(readFileSync(join(mapDir, 'fights.json')))`.
- `ROUTE_EXIT` = `{ id: routeId('m', ['exit']), cat: 'm', units: ['exit'], finished: true, furthest: 'exit', owners: [''], fights: [], name: 'to exit', autoName: true }`
  (`routeId` from `scripts/lib/routecatalogue.mjs`).
- Report line (from AC5): `routes UV Max [m]: <a> added, <r> removed, <k> kept, <c> changed`.

## Cases
| # | test name | setup | action | assertion |
|---|-----------|-------|--------|-----------|
| 1 | add builds the routes catalogue for a map that has no fights.json | `setup` with F189 and A100 demos, no fights.json, `fake` F189 `FINISH()`, A100 `ATTEMPT()` | `add F189 A100` | `r.code === 0`; `routesDoc(mapDir)` has `map: 'strg/strg04'`, `fights: []`, `routes` deep-equal `[ROUTE_EXIT]` |
| 2 | the routes report follows the demo lines | as 1 | `add F189 A100` | `outLines(r.stdout).slice(0, 3)` deep-equals `[NEW_PB_189, 'strg04m-00100.lmp  attempt  ended 0:11.43  sector 12  hp 0  death', 'routes UV Max [m]: 1 added, 0 removed, 0 kept, 0 changed']`; stdout also matches `/^wrote .*fights\.json$/m` |
| 3 | routes build runs once per map, before the fight data of each category | as 1, with `spawnLog` | `add F189 A100` | `spawns()` deep-equals `[['strg/strg04', 'routes', 'build'], ['strg/strg04', 'stats', 'fights', '--build', '--cat', 'm']]` (a map with no fights.json is no longer skipped; the build ran before the file was read) |
| 4 | the fight data is attempted for a map whose fights.json the build just made | as 3 | same | the `stats fights --build` spawn above is the proof; plus `assert.ok(/fight data: wrote .*fight-data\.json/.test(r.stdout) \|\| /warning: fight data for strg\/strg04 \(m\) not built: /.test(r.stderr))` (AC11 later decides which; routes without fights may not build yet) |
| 5 | add keeps the hand-written routes of an existing fights.json and merges the built ones into them | fights.json `{ fights: [{ id: 'all', name: 'all', from: 'start', to: 'exit' }], routes: [{ id: 'r', cat: 'm', units: ['exit'], fights: ['all'] }] }` (as the existing tests), same demos | `add F189 A100` | `routesDoc.routes` has one route: `id: 'r'`, `fights: ['all']`, `finished: true`, `owners: ['']`, `furthest: 'exit'`, `autoName: true`, `name: 'to exit'`; `doc.fights` deep-equals the input `fights`; stdout has `routes UV Max [m]: 0 added, 0 removed, 1 kept, 1 changed` |
| 6 | a routes build failure is a warning, the demos are still processed and the exit code is unchanged | fights.json = `{not json` | `add F189 A100` | `r.code === 0`; stderr matches `/warning: routes for strg\/strg04 not built: .*not valid JSON/`; stdout `outLines` starts with `NEW_PB_189`; `readFileSync(fights.json, 'utf8') === '{not json'`; index.csv has both demos |
| 7 | a failing demo still exits 1 and the catalogue is built from what worked | F189 `FINISH()`, A100 with the `FAIL` scenario | `add F189 A100` | `r.code === 1`; fights.json built with `[ROUTE_EXIT]` (so the build ran although a replay failed) |
| 8 | update of a map folder builds the catalogue from the map and every player folder | demos `DIR/F189` (user), `DIR/others/player4/F200`; fake `FINISH()` / `FINISH({ time: '5:00.00' })` | `update strg/strg04` | `r.code === 0`; one route, `units: ['exit']`, `owners: ['', 'player4']`; stdout has `routes UV Max [m]: 1 added, 0 removed, 0 kept, 0 changed` |
| 9 | update of a player's folder still builds from every owner and keeps the user's runs on the routes | first `add F189` (user), then `update strg/strg04/others/player4` with F200 `FINISH({ time: '5:00.00' })`, with `spawnLog` after the first command | second command | `r.code === 0`; route `owners` deep-equal `['', 'player4']`; stdout has `routes UV Max [m]: 0 added, 0 removed, 1 kept, 1 changed`; the spawns of the second command (clear the log between) deep-equal `[['strg/strg04', 'routes', 'build'], ['strg/strg04', 'stats', 'fights', '--build', '--cat', 'm', '--owner', 'player4']]` (the build has no `--owner`) |
| 10 | a second update leaves the catalogue untouched and says unchanged | as 8, run `update strg/strg04` twice | second command | `fights.json` bytes equal those after the first; stdout has `routes UV Max [m]: unchanged (1 route)` |
| 11 | nothing processed means no routes build | the existing no-`.lmp` folder setup | `update strg/strg04` | `r.stdout === ''`, `nothingWritten(sb)`, `spawns()` deep-equals `[]` (guards the new call against running for a map nothing was written for) |

## Changes to existing tests (they would break or go stale)
- `add spawns query.mjs with stats fights --build, once per owner and category` (line 170): the expected spawns become
  `[['strg/strg04', 'routes', 'build'], ['strg/strg04', 'stats', 'fights', '--build', '--cat', 'm']]`. Its fights.json carries route `r`; unchanged otherwise.
- `add rebuilds the fight data of a map with a fights.json; without one nothing is built` (line 155): the title drops the "without one
  nothing is built" claim (it never tested it, and it is no longer true): `add rebuilds the fight data of a map with a fights.json`.
- The tests at 188, 201 and 224 declare `routes: [{ id: 'r', ..., units: ['exit'], fights: [...] }]` and keep working: the build keeps
  `r` (matched on units, or kept for its fights). Case 6 at 188 keeps its `missing-fight` route, so its warning
  (`fight data for strg/strg04 (m) not built`) is still raised by `stats fights --build`; checked by the existing assertion.
- Tests asserting `stdout` exactly for a map whose demos are processed with a `fights.json`-less map now see a routes line; the only
  exact-stdout tests of processed maps are case 2's (new) and `add prints one report line per demo in input order and exits 0`
  (line 134). That one must change: its `outLines(r.stdout)` expectation gains a fourth line
  `'routes UV Max [m]: 1 added, 0 removed, 0 kept, 0 changed'` (F189 finishes, A100 attempt; `S002` is short). The fake `FINISH` run
  gives the route `exit`. Add it at the end of that deepEqual, and change the test title to mention the routes line.

## Expected RED
- Cases 1, 2, 5, 7, 8, 10: `routesDoc` fails with `missing fights.json` (cases 1, 2, 7, 8, 10: no file is made today; the helper asserts `existsSync`
  first) or, for case 5, `routes` deep-equal fails (`r` has no `finished`, `owners`, `name`). Case 2: stdout has only the two demo lines
  (3 lines expected, 2 present), and no `wrote` line.
- Case 3: `spawns()` is `[]` today (no fights.json, so the map is skipped): `[]` vs the two expected spawns. Case 9: the first command makes no
  fights.json today, so the second command spawns nothing either: `[]` vs the two expected spawns.
- Case 4: neither the stdout nor the stderr regex matches (no fight data attempted).
- Case 6: stderr has no `warning: routes for ...` (nothing runs; the existing `fight data not built` warning appears instead, which
  does not match the regex). The `{not json` bytes are unchanged today, so only the warning assertion fails.
- Case 11 passes today (nothing is spawned); it is a guard for the implementation, kept in the same commit as a regression guard,
  not RED. It is the one case that is intentionally green before the code exists.
- Modified existing tests: the spawn test fails with the missing first spawn; the stdout test with a 3-line vs 4-line mismatch.

## Interfaces assumed
- `category.mjs` calls `node scripts/query.mjs <map key> routes build` (argv exactly `[key, 'routes', 'build']`, no `--cat`,
  no `--owner`, even for `update <map>/others/<player>`) once per map in `result.maps`, before `buildFightData` reads
  `fights.json`; one run of the child per map.
- It prints the child's stdout (trimmed) as is (the report lines of AC5, `wrote ...` included); no prefix.
- A non-zero child status prints `warning: routes for <key> not built: <child stderr trimmed>` on stderr; the exit code is not
  affected; `buildFightData` then goes on with whatever `fights.json` exists (and skips a map that still has none, without
  another warning).
- `buildFightData` no longer needs `fights.json` to exist before the call; it reads it after the build.
- The report line format, file format and idempotence are those of `AC5/test-plan.md`.
