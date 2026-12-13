# AC17 test plan: `brief` warns about another player's demos that are not processed

Planned 2026-12-09 (group G3: AC17, AC18). No tests or production code written. Feature plan: AC17 (`feature-plan.md`).
Tier: unit (`test/unit/brief.test.mjs`, `test/unit/query-cli.test.mjs`).

## What the code does now (read, not run)

- `scripts/query.mjs` ~line 404-413: `unprocessed` is built from the folders of the index rows' `source`, one per row:
  `source` minus its last segment. A user row gives `strg/strg04`; a player row gives `strg/strg04/others/someplayer`.
  The map keeps one `{ folder, count }`, so the last folder wins. This is the bug: a player's demo is reported under the
  player folder, and a player with no indexed row is never scanned (his folder is not in any `source`).
- `known` is the set of base names of every index row, whatever the owner. A player's demo whose name matches a user row
  counts as processed (identity is owner + file name, AC3).
- `scripts/lib/brief.mjs` line 18: the warning reads `warning: N demos in <folder> are not processed yet: run node
  scripts/category.mjs update <folder> first (workflow step 10)`. It has no owner.
- The user's test (`query-cli.test.mjs` ~287-299) asserts the text line and `map.unprocessed` deepEqual
  `{ folder: 'strg/strg04', count: 2 }`. It stays as it is.
- The dropped B4 test (AC13 plan, row B4, "brief's unprocessed warning ignores a player's demo folder") is not in the
  tree. Its opposite is test 2 below.

## Cases

| # | Test name (behaviour) | Setup | Action | Assertion |
|---|---|---|---|---|
| 1 | `brief warns about demos in the map's demo folder that are not processed; none: no warning` (existing, kept) | user demos in `strg/strg04` not in index | `brief` text and `--json` | warning names `strg/strg04` and `update strg/strg04`; JSON `map.unprocessed` = `{ folder: 'strg/strg04', count: 2 }` |
| 2 | `brief's unprocessed warning counts a player's unprocessed demo under the owner (replaces the dropped B4 test)` | `mapWithOthers(sb)`: `someplayer` has indexed 602/603; `others/someplayer/st04m605.lmp` not indexed | `brief` text and `--json` | text has one warning line that names `someplayer`, `1 demo`, and `update strg/strg04 first`; the line does not contain `update strg/strg04/others`; JSON `map.unprocessedOthers` deepEqual `[{ owner: 'someplayer', count: 1 }]`; `map.unprocessed` null |
| 3 | `brief warns about a player's unprocessed demo when that player has no indexed demo yet` (the AC17 Given) | user rows only (`mapWithOthers(sb, { others: false })`); create `others/alpha/st04m602.lmp`, no row | `brief` text | warning line names `alpha` and `update strg/strg04 first`; no line mentions `strg/strg04/others` |
| 4 | `a player folder with no unprocessed demos gives no warning` (guard) | `mapWithOthers(sb)`, then delete `others/someplayer/st04m605.lmp` | `brief` text and `--json` | no `not processed` line; `map.unprocessedOthers` absent or `[]` |
| 5 | `regression: a player's demo with the same file name as a user's indexed demo is still reported` | `mapWithOthers(sb)` plus a user row for `st04m605.lmp` (helper change, see Files) and the player's `st04m605.lmp` not indexed | `brief --json` | `map.unprocessedOthers` deepEqual `[{ owner: 'someplayer', count: 1 }]` |

Test 1 covers "processed demos give no warning" for the user's folder; test 4 for a player's folder. Test 4 counts
only the player's own unindexed files (not the user's rows), so it guards the owner split of the fix.

## Files

- `test/unit/query-cli.test.mjs`: tests 1-5 go in the `brief` section near the existing unprocessed test (~line 287),
  using `sandbox`/`cli`/`json` helpers already there, and `mapWithOthers` from `test/helpers/others-fixture.mjs`.
- `test/unit/brief.test.mjs`: one unit test on `briefText` with `map.unprocessedOthers: [{ owner: 'alpha', count: 1 }]`
  (the text line, no network of files). Name: `briefText names the owner of a player's unprocessed demos`. RED.
- `test/helpers/others-fixture.mjs`: test 5 needs a user row for `st04m605.lmp` (an `idx('st04m605.lmp', '', ...)` row,
  not written to `runs/`). Add it only when `mapWithOthers` gets a new option, e.g. `{ userSameName: true }`; the other
  callers keep their bytes.
- No new fixture file; nothing under `test/integration/`.

## Expected RED (before the code)

- Test 1: GREEN (existing, passes on the current code).
- Test 2: RED. Current output: `warning: 1 demos in strg/strg04/others/someplayer are not processed yet: ...`, so the
  text assertion fails on the folder (`expected a line naming someplayer and update strg/strg04, got ...others/someplayer`),
  and `map.unprocessedOthers` is undefined (the key does not exist yet).
- Test 3: RED. Current output: no warning line at all (`alpha` is not in any index `source`, so its folder is never
  scanned). Message: `expected a warning naming alpha, got none`.
- Test 4: GREEN on reading. Current code: the player's folder is found by the indexed row, its count is 0, and
  `unprocessed` stays null. This is a deliberate guard against a false positive in the fix; it is the one pass-now test
  in this AC (see Choices).
- Test 5: RED. Current code: `known` contains `st04m605.lmp` from the user's row, so the player's file is not counted.
  Message: `expected count 1 for someplayer, got no warning`.

## Interfaces assumed (contract for the code planner)

- `map.unprocessed` stays `{ folder, count } | null` for the user's folder only (existing test unchanged).
- New `map.unprocessedOthers: [{ owner, count }]` (absent or `[]` when none). The folder is always the map folder, so
  it is not repeated per owner.
- The scan covers the map folder's own `.lmp` files and each direct child of `others/` (one level, as AC9), not the
  folders of index sources. A file is processed when its (owner, file name) is an index row (AC3).
- Text, one line per owner, after the user's line:
  `warning: N demo(s) of player <owner> are not processed yet: run node scripts/category.mjs update <map folder> first (workflow step 10)`.
  The command names the map folder only.

## Choices for the user

1. JSON shape: a separate `unprocessedOthers` array (keeps the user's `unprocessed` key and its test as they are), or
   one array `unprocessed` for everyone (breaks the existing assertion at query-cli ~299).
2. Should `brief --owner <player>` show the map's warnings too? Plan: yes, because the warning is about the map folder,
   not about the player's runs. Say so if the warning should be hidden there.
3. Test 4 passes on the current code. It is kept as a guard against a false positive, not as a RED test.
