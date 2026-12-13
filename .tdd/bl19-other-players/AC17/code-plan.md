# AC17 code plan: brief warns about a player's unprocessed demos

## Changes
1. `scripts/query.mjs`, the brief builder (lines ~402-414, no new function):
   - Map folders: from index `source` (as now) minus the last segment; if the result has `/others/<player>`, cut it back to the part before `others`. `folders` becomes the set of map folders only.
   - `known` per owner: `Set` of `${(r.owner ?? '').toLowerCase()}\0${file.toLowerCase()}`.
   - User scan (same as now): for each map folder, `.lmp` files directly in it (`folderDemos`), not known under owner ''. Sets `unprocessed` exactly as before.
   - Player scan (new): for each map folder, `readdirSync(<abs>/others)` if it exists; each direct child directory is a player (one level, as `category.mjs update`; names not matching `[a-z0-9-]+` skipped, the same rule); `folderDemos` of its files, minus known under that owner. Count per owner; push `{ owner, count }` when count > 0, sorted by owner.
   - Add `unprocessedOthers` to `mapData` (array, `[]` when none). Not filtered by `--owner`, so `brief --owner x` shows the map-level warning too.
2. `scripts/lib/brief.mjs` `briefText`: after the user's line, `for (const u of map.unprocessedOthers ?? []) L.push(...)`: `warning: ${n} demo(s) of player ${owner} are not processed yet: run node scripts/category.mjs update ${map folder} first (workflow step 10)`. Use `1 demo` / `N demos`. The map folder is the new `map.unprocessedFolder`... to avoid another field, use `map.map` (the map path, `strg/strg04`, the same folder the demo dir uses). Update the header comment for the new field.
3. `test/helpers/others-fixture.mjs`: the `userSameName` option for test 5 (the tests' own helper change, already planned).

## Minimal
No change to `unprocessed`, its text, or the user's existing test. No `others/<player>` path in any output. No change to `category.mjs`.

## Risks
- The user's warning: the user folder set and the user's `known` set are unchanged in effect (owner '' only). Before, a player row added its folder to the scan; now it does not, so a user warning can no longer hold a player-folder count (the bug). Existing test 1 must stay green.
- Index rows with an absolute or missing `source` are still skipped; a map with only player rows still finds its folder (stripped back to the map).
- Missing `others/` folder: `existsSync` guard, no output.

## Order (run `node --test test/unit/query-cli.test.mjs test/unit/brief.test.mjs` after each)
1. brief.mjs text line: turns green `briefText names the owner of a player's unprocessed demos`.
2. query.mjs per-owner `known` + map folders + player scan + `unprocessedOthers`: turns green test 2 (counts under the owner), test 3 (player with no indexed demo), test 5 (regression same file name, with the fixture option). Test 4 and test 1 stay green (check them).
3. Run `npm test` for the whole unit tier.

## Choices for the user
None open; the approved choices are used (separate `unprocessedOthers`, `--owner` shows it, owner and map folder only).
