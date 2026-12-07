# BL19 AC3 — A demo's identity is its owner and its file name: test plan

Source: `feature-plan.md` AC3. Depends on AC1 (`splitOwner`, done) and AC2 (`owner` column, done).

## Current code (read 2026-12-07)
- `demoKey(file)` (`scripts/lib/category.mjs`): lower-case base name, no owner. Used by `mergeIndex`, `applyIntent`, and in
  `scripts/lib/category-run.mjs`: `processDemos` (`seen` map and `indexed` check, ~lines 275-290), the retrace `fresh` set
  and `byKey` (~347-353), `writeMap` (`byFile`/`rows` for attempts ~215-220, `pbs`/`hits` ~375-378).
- `inspect()` still takes the group from the demo's folder (AC5 changes this). So a demo under `others/someplayer/`
  is a separate group with its own `index.csv` today. This matters for the processDemos tests (see Expected RED).

## Identity helper
- `identityOf(row)` in `scripts/lib/category.mjs`, exported: `` `${row.owner ?? ''}/${baseName(row.file).toLowerCase()}` ``.
  The owner is already lower case ([a-z0-9-]+, AC1), so no owner case handling. The user's `st04m602.lmp` is `/st04m602.lmp`;
  someplayer's is `someplayer/st04m602.lmp`.
- `demoKey` stays exported for the callers that need the file name alone: `applyIntent` (intent lines name files, AC11
  owner-qualifies them later) and the `pbs`/`hits` lines (pb.json names a file, user runs only). Decision 2 below.
- Switch to `identityOf` in: `mergeIndex`, `processDemos` (`seen`, `indexed`, the retrace `fresh`/`byKey` in `writeMap`).
  `writeMap`'s attempts `byFile`/`rows` are AC8's; use `identityOf` there too once the row lookup is by identity (decision 3).

## Cases

### scripts/lib/category.mjs: `test/unit/category.test.mjs`, new `describe('identity of a demo: owner and file name (BL19 AC3)')`

| Test name | Setup | Action | Assertion |
|---|---|---|---|
| `identityOf keys a demo by its owner and lower-case file name` | rows `{owner:'someplayer', file:'St04M602.LMP'}`, `{owner:'', file:'st04m602.lmp'}` | `identityOf` on each | `'someplayer/st04m602.lmp'`, `'/st04m602.lmp'` |
| `identityOf keeps the user's and a player's demo with one file name apart` | the two rows above | `identityOf` on both | results differ |
| `mergeIndex keeps the user's and a player's demo with the same file name` | index: user row (`owner ''`, `file st04m602.lmp`, `sha1 'aa'`, recorded R1). new: player row (`owner someplayer`, same file, `sha1 'bb'`, recorded R2) | `mergeIndex(index, newRows)` | 2 rows; owners `['', 'someplayer']` in recorded order; each sha1 kept |
| `mergeIndex keeps both rows whichever owner is merged first` | same two rows, swapped between index and new | `mergeIndex` both ways | both calls return the same two rows (as a set of owner+sha1) |
| `mergeIndex keeps one row for the same owner and file name in any case` (guard) | index: `owner someplayer, file St04M602.lmp, sha1 'aa'`; new: `owner someplayer, file st04m602.lmp, sha1 'bb'` | `mergeIndex` | 1 row, `sha1 'aa'` (existing wins) |

The existing test `mergeIndex keeps one row per file and the existing row wins` (owner `''` throughout) must stay as it is.

### scripts/lib/category-run.mjs: `test/unit/category-run.test.mjs`, new `describe('processDemos: identity of a demo (BL19 AC3)')`

Setup: `setup(t, { [F189]: { buf: userBuf } })` for the user's demo in the map folder (`DIR`). The player's row is seeded
in the map's `index.csv` (`mapDir(ctx.sb)`, written with `toCsv(rows, INDEX_COLUMNS)`; create the folder first), with
`source: 'strg/strg04/others/someplayer/strg04m-00189.lmp'`, `owner: 'someplayer'`, `finished: 'false'`. Both rows use
`idxRow({...})`. `useFake(t, ctx.sb, { [F189]: FINISH() })`. Seeding the player's row in the map's index (not running
their demo) keeps these tests off the group split in AC5.

| Test name | Setup | Action | Assertion |
|---|---|---|---|
| `processDemos replays the user's demo when a player's demo of the same name is indexed` | seeded player row `sha1 = sha1(playerBuf)` ≠ user's bytes | `run(ctx, [userDemo])` | outcome `finished`; 1 launch; index.csv has 2 rows: `owner ''` with the user's sha1, `owner someplayer` with the seeded sha1 |
| `processDemos does not index the user's demo as done because a player's same-bytes demo is indexed` | seeded player row `sha1 = sha1(userBuf)` (same bytes) | `run(ctx, [userDemo])` | outcome `finished` (replayed), 1 launch; index.csv has 2 rows |
| `regression: a retrace of the user's demo keeps a player's row of the same file name` | seeded user row (`sha1 = sha1(userBuf)`, `finished 'true'`, time 6:10.17) and seeded player row (other sha1) | `run(ctx, [userDemo], { retrace: true })` | index.csv has 2 rows; the player's row is unchanged (same sha1, owner, source); the user's row is replayed |
| `processDemos rerun of the user's demo replays nothing when a player's same-named row is indexed` | seeded rows in order: user row (`sha1 = sha1(userBuf)`), then player row (other sha1) | `run(ctx, [userDemo])` | outcome `indexed`, 0 launches |
| `processDemos reports changed user bytes as an error and keeps the player's row` (guard) | seeded rows in order: user row (`sha1 = aa`), player row (`sha1 = bb`); demo bytes `cc` | `run(ctx, [userDemo])` | outcome `error` with `changed since it was indexed`; index.csv still has both rows, user row sha1 `aa` |

Guard test (last row) passes today by the accident that `seen` keeps the last row; it must stay green, and it fixes the
owner-only error rule.

## Files
- `test/unit/category.test.mjs`: add `identityOf` to the destructured import (line ~13); add the `describe` above.
- `test/unit/category-run.test.mjs`: add the `describe` above; import `toCsv`/`INDEX_COLUMNS` only if not already
  imported (`INDEX_COLUMNS` is imported; `toCsv` is not in this file's imports today, add it from `scripts/lib/demo.mjs`).
- Helpers: reuse `setup`, `useFake`, `run`, `sha1hex`, `mapDir`, `readCsv`, `FINISH`, `idxRow`. Add one local helper
  `seedIndex(ctx, rows)` in the `describe` (mkdir + `writeFileSync(join(mapDir(sb), 'index.csv'), toCsv(rows, INDEX_COLUMNS))`).
  No fixture files.

## Expected RED (each test today)
- `identityOf keys a demo by its owner...`: `TypeError: identityOf is not a function` (not exported yet).
- `identityOf keeps ... apart`: same TypeError.
- `mergeIndex keeps the user's and a player's demo...`: `deepEqual` gets 1 row (owner `''`, the user's sha1 `aa`) — the second
  file is dropped because `demoKey` matches.
- `mergeIndex keeps both rows whichever owner is merged first`: the first call returns 1 row, so the equality fails.
- `mergeIndex keeps one row for the same owner and file name in any case` (guard): GREEN today; must stay GREEN.
- `processDemos replays the user's demo when a player's demo of the same name is indexed`: outcome `error` with
  `changed since it was indexed` (seen sha is the player's), expected `finished`.
- `... does not index the user's demo as done ...`: outcome `indexed`, expected `finished` (0 launches vs 1).
- `regression: a retrace ... keeps a player's row`: index.csv has 1 row (the `fresh` filter drops the player's row), expected 2.
- `processDemos rerun ... replays nothing when a player's same-named row is indexed`: outcome `error` if the player's row is
  last in `seen` (seeded order puts it last), expected `indexed`.
- `processDemos reports changed user bytes ...` (guard): GREEN today; must stay GREEN.

No test here is expected to fail because of the group split: the player's row is only seeded in the map's index, and the
user's demo is in the map folder.

## Existing tests to change
- None behaviourally. `mergeIndex keeps one row per file and the existing row wins` and the `processDemos` rerun / repeat tests
  use owner `''` rows only, so the identity is the same as the file name and they stay GREEN.
- Import line in `category.test.mjs` gets `identityOf` (edit to the import, not a behaviour change).

## Out of this AC (for later ACs)
- Two-batch test with the player's demo under `others/someplayer/` being seen on the second batch (the brief's
  "a second processDemos batch sees both files again"): it needs `inspect()` to group by map key (AC5). Write it in AC5, or
  move it there. Decision 1.
- Owner-qualified intent lines (AC11). Until then `applyIntent` matches a file name for every owner (see decision 2).
- The attempts file split and its `byFile` keys (AC8).

## Commands
- Red check, single files: `node --test test/unit/category.test.mjs` and `node --test test/unit/category-run.test.mjs`
  (expect the RED list above; the guard tests pass).
- Full unit: `npm test` (~2 s; baseline 1181 unit tests at AC2 end).
- After GREEN: `npm run test:integration` (uses the real STRG map rows through `mergeIndex`).

## Decisions for the user
1. The "second batch sees both files" check depends on AC5's group split. Put it in AC5 (planned that way here), or accept
   AC3 done without it.
2. `applyIntent`: a line `st04m602,m` in intent.csv currently sets the intent of every owner's row with that file name.
   Options: (a) leave it until AC11 (planned); (b) restrict intent lines to owner `''` now. Which?
3. `writeMap` attempts (`byFile`, `rows`): today a player's attempt with the user's file name would overwrite the user's
   attempt row. Fixing it belongs to AC8 (`attempts-<player>.csv`); confirm that is acceptable for now.
