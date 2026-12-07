# BL19 AC4 — The BL18 name checks read the map folder, not the player's folder: test plan

Source: `feature-plan.md` AC4. Depends on AC1 (`splitOwner`, done) and AC2 (`demoTarget` takes the map key, done).

## Current code (read 2026-12-07)
- `demoChecks(fileName, buf, registry, { folder })` (`scripts/lib/category.mjs` ~174): `segments = folderKey(folder).split('/')`
  takes every folder, so the owner folder counts. Two claims come from it: `wadClaims` (`folder <s>` for every segment that
  is a WAD's name) and `mapClaims` (the last segment, when it reads as a map: `lm`).
- `processDemos` (`scripts/lib/category-run.mjs` ~89-92) passes `folder: key`, where `key` = the demo's **directory**
  (`folderKey(relative.split('/').slice(0, -1).join('/'))`, e.g. `strg/strg04/others/player04`), not the file path.
  `splitOwner` needs a file at the end, so the new code must take the map segments from the directory (see Interfaces).
- Probed today (node, the real `demoChecks`):
  - `strg04m-00189.lmp`, MAP04 footer, folder `strg/strg04/others/player04` → `error: null` (already passes, because
    `player04` claims MAP04 and the demo is MAP04).
  - same, folder `…/others/player02` → `folder player02 says MAP02, but the demo is on MAP04` (wrong).
  - same, MAP01 footer, folder `…/others/player04` → `file name strg04m-00189 says MAP04, but the demo is on MAP01; folder player04 says MAP04, but the demo is on MAP01` (the second clause is wrong).
  - folder `…/others/scythe2`, STRG footer → `folder scythe2 says scythe2, but the demo's footer names strg` (wrong).
- `st04m602.lmp` (the AC's example name) gives `file name st04m602 says MAP02, but the demo is on MAP04` even in
  `strg/strg04`, because the file name's last two digits are read as the map. See Ambiguities 1.

## Cases

Test file: `test/unit/demo-checks.test.mjs` (see Files). Helpers there: `REG`, `demo({ cmdline, map, episode })`, `check(file, folder, buf)`.
`MAP04` = `demo()` (DOOM2 + STRG.wad, map 4). `SCYTHE2` = `demo({ cmdline: '-iwad "DOOM2.WAD" -file "SCYTHE2.wad"' })`.

| # | Test name (behaviour) | Setup | Action | Assertion | RED today? |
|---|---|---|---|---|---|
| 1 | `a player's demo in an owner folder named like another map does not claim that map` | MAP04 footer, file `strg04m-00189.lmp` | `check('strg04m-00189.lmp', 'strg/strg04/others/player02')` | `error` is `null`, `flags` `[]` | RED: `folder player02 says MAP02, but the demo is on MAP04` |
| 2 | `a player's demo in an owner folder named like a WAD does not claim that WAD` | STRG footer, file `strg04m-00189.lmp` | `check('strg04m-00189.lmp', 'strg/strg04/others/scythe2')` | `error` is `null` | RED: `folder scythe2 says scythe2, but the demo's footer names strg` |
| 3 | `a player's demo on another map names only the file name's map` | MAP01 footer (`map: 1, episode: 1`), file `strg04m-00189.lmp` | `check('strg04m-00189.lmp', 'strg/strg04/others/player04')` | `error` is exactly `file name strg04m-00189 says MAP04, but the demo is on MAP01` | RED: the error also has `; folder player04 says MAP04, …` |
| 4 | `a player's demo whose WAD differs from the footer is still an error, named by the map folder` | SCYTHE2 footer, file `strg04m-00189.lmp` | `check('strg04m-00189.lmp', 'strg/strg04/others/player04', SCYTHE2)` | `error` matches `/folder strg says strg, but the demo's footer names scythe2/` and does not match `/player04/` | GREEN (pass-through: the AC requires the error to stay; see Ambiguities 3) |
| 5 | `GUARD: a user's demo keeps the claims of its own folders` | MAP04 footer, file `strg04m-00189.lmp` | (a) `check(…, 'strg/strg02')`; (b) `check(…, 'scythe2/strg04')` | (a) `error` is `folder strg02 says MAP02, but the demo is on MAP04`; (b) `error` is `folder scythe2 says scythe2, but the demo's footer names strg` | GREEN (must stay GREEN: user demos unchanged) |

Existing tests in `demo-checks.test.mjs` (all user-demo folders such as `strg/strg04`, `kditd/success/e1m2`, `10x10`,
`evit2/success`) have no `others` segment and must stay GREEN unchanged.

Test file: `test/unit/category-run.test.mjs`, new `describe('processDemos: a player's demo is checked against the map folder (BL19 AC4)')`.
Uses `setup`, `useFake`, `run`, `FINISH()`, `demoBuf`, `readCsv`, `mapDir`, `ctx.put`, `ctx.demo` as the AC3 block does
(its `PLAYER_SRC`-style constants). The demo is put under `${DIR}/others/<owner>/` with `ctx.put(F189, { buf, dir })`; no user demo is in the sandbox.

| # | Test name | Setup | Action | Assertion | RED today? |
|---|---|---|---|---|---|
| 6 | `processDemos replays a player's demo whose owner folder is named like another map` | MAP04 demo `strg04m-00189.lmp` in `strg/strg04/others/player02/`, `useFake` with `{ [F189]: FINISH() }` | `run(ctx, [ctx.demo(F189, PDIR)])` | `outcomes[0].status` is `finished`; `fake.launches().length` is 1; index row `file` F189 has `owner` `player02`, `error` `''` | RED: status `error`, message `folder player02 says MAP02…`, 0 launches |
| 7 | `processDemos replays a player's demo whose owner folder is named like a WAD` | STRG footer demo `strg04m-00189.lmp` in `strg/strg04/others/scythe2/` | same | `status` `finished`; 1 launch; row `owner` `scythe2`, `error` `''` | RED: status `error`, message `folder scythe2 says scythe2…`, 0 launches |

Not duplicated here: a player's demo with a WAD or map that does not match its map folder being indexed with its error and
never replayed (AC6), and the replay/index under the owner's row (AC5). Tests 6 and 7 only check that the owner folder
no longer blocks the replay.

## Files
- Extend `test/unit/demo-checks.test.mjs` with a new `describe('demoChecks with an owner folder (BL19 AC4)')` holding tests 1-5.
  (The `demoChecks` tests live there, not in `test/unit/category.test.mjs`; see Ambiguities 4.)
- Extend `test/unit/category-run.test.mjs` with the processDemos `describe` holding tests 6-7, placed after the AC3 block.
- No helpers or fixtures to add. No existing expectation changes.

## Expected RED (how each RED test must fail before the code change)
- 1: `assert.equal(r.error, null)` → got `'folder player02 says MAP02, but the demo is on MAP04'`.
- 2: got `'folder scythe2 says scythe2, but the demo\'s footer names strg'`.
- 3: `deepEqual`/`equal` on the exact string → got the string with `; folder player04 says MAP04, but the demo is on MAP01` appended.
- 6: `status` `'error'` ≠ `'finished'`, and `launches()` is `[]` (the fake was never called).
- 7: same as 6 with the WAD message.
- Before the change, tests 4 and 5 pass. They are guards and are expected to pass.

## Interfaces assumed
- `demoChecks(fileName, buf, registry, { folder })`: no signature change. `folder` is the demo's **directory** relative to
  the demo dir, `/` or `\`, any case (as `processDemos` passes it today). Map segments = the folder's segments before the
  nearest `others` segment, or all of them when there is none. The owner folder is never a claim. Returns `{ error, flags }`.
  The code planner may instead have `processDemos` pass the map key; the tests above pass only the directory and work either way.
- `processDemos(paths, opts)`: unchanged. Index rows carry `owner` (AC2/AC3, done).

## Commands
- RED/GREEN for one file: `node --test test/unit/demo-checks.test.mjs` and `node --test test/unit/category-run.test.mjs`.
- Before the change, run the new tests by name: `node --test --test-name-pattern "BL19 AC4" test/unit/demo-checks.test.mjs test/unit/category-run.test.mjs` (the describe names carry `BL19 AC4`; the processDemos describe must too).
- Full: `npm test` (currently ~1176 tests, ~2 s).

## Ambiguities (the user should weigh in)
1. **The AC's example name `st04m602.lmp` cannot pass.** Its file name reads map 02 (`602` → `02`), so the file-name claim
   errors whatever the folder is. The tests use `strg04m-00189.lmp` (file name MAP04). Alternatively use `st04m-602.lmp`
   (no claim from the name, folder claim only). Either way the AC's "no error" clause must name a MAP04 file name.
2. **The AC's E1M1 wording is not produced by the rule.** The map check compares only same-form names (`MAPxx` with a
   `MAPxx` demo, `ExMy` with `ExMy`), so a `MAP04` name on an E1M1 demo gives no error today (checked: DOOM.WAD E1M1 → `error: null`).
   The plan tests the MAP01 footer, which gives the message the AC describes. Should a `MAPxx` name be compared with an `ExMy` demo? That is a rule change, and it would also apply to user demos.
3. **Test 4 is a pass-through guard, not a RED.** The AC says a WAD mismatch stays an error, and it is an error today. It is
   the second non-RED test, next to the user guard (test 5) the feature asked for. Drop it if you want only one guard.
4. **Test file.** The AC names `test/unit/category.test.mjs`, but the `demoChecks` tests are in `test/unit/demo-checks.test.mjs`. The plan puts tests 1-5 there. Confirm.
5. **The AC's first clause (`player04` on MAP04 gives no error) already passes today.** It is covered by test 1 with `player02`, which is the case that fails. Say if you want the `player04` case kept as a separate test.
