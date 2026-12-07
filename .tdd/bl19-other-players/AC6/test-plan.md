# AC6 test plan: a player's demo that fails its checks is indexed under its owner

AC (feature-plan.md): `others/someplayer/st04m602.lmp` whose footer names another map, processed → the outcome is
`error` naming the mismatch; its index row has `error` and `owner`; no run folder, no replay, no attempts row. The user's
rows, folders and attempts do not change. The user's failing demos behave as before.

## Code facts (read 2026-12-07)

- `scripts/lib/category-run.mjs` `inspect()` (lines 86-101): `key` (line 89) is `folderKey(dirname of the demo's path
  relative to the demo dir)`. For a player's demo that is the **owner folder** (`strg/strg04/others/someplayer`), not the
  map key. The folder-error branch (lines 96-98) then builds `{ dir: key, mapFolder: lastSegment(key) }` and the item
  goes into a group keyed by the owner folder. Result: the error row is written to
  `runs/strg/strg04/others/someplayer/index.csv` and the outcome's `dir` is the owner folder. This is the known AC2 issue.
- `demoTarget()` (category.mjs) already returns the right map key (`dir: 'strg/strg04'`) for a valid owner folder; the
  `demoChecks()` error for the mismatch is set on `target.error` (line 92-93). Only the group key in `inspect` is wrong.
- `processDemos` replay-failure path (line 326) uses `base.dir = g.dir` and `row.owner`, so a player's failed replay is
  already correct (guard, see T4).
- Owner folder errors (`splitOwner` in category.mjs lines 54-65): `others/some_player/` (not `[a-z0-9-]+`),
  `others/someplayer/sub/` (nested), and `strg04/others/` with no owner folder. `inspect` takes the same error branch
  for these, so the bogus key is `strg/strg04/others/some_player`, `.../others/someplayer/sub` and `strg/strg04/others`.
  `indexRow` sets the owner with `splitOwner(path).owner ?? ''`, so these rows get **owner `''`**, which is the user's
  identity. That collides with the user's demo of the same file name (see T5).

## Cases

File: `test/unit/category-run.test.mjs`. New `describe("processDemos: a player's failing demo is indexed under its owner (BL19 AC6)")`
placed after the AC5 describe. Constants: `PDIR`, `PLAYER = 'someplayer'`, `F189`, `DIR`, `MAP`. Fixture: the BL18 mismatch
is a demo named `strg04m-00189` (MAP04 by name) whose footer is MAP05 (the same fixture as the BL18 test at line ~1537).

| # | Test name | Setup | Action | Assertion |
|---|---|---|---|---|
| T1 | `processDemos indexes a player's demo that fails its checks with its error under its owner, in the map folder` | `setup(t, {})`; `ctx.put(F189, { buf: demoBuf({ tics: 400, map: 5 }), dir: PDIR(PLAYER) })`; `useFake(t, ctx.sb, {})` | `run(ctx, [ctx.demo(F189, PDIR(PLAYER))])` | outcome: `status 'error'`, `failed false`, `dir === MAP`, `owner === 'someplayer'`, message matches `/file name strg04m-00189 says MAP04, but the demo is on MAP05/`. `fake.launches()` is `[]`. `readCsv(mapDir/index.csv)` has one row: `file F189`, `owner 'someplayer'`, `source 'strg/strg04/others/someplayer/strg04m-00189.lmp'`, `error` matching the same message, `finished ''`. `readCsv(mapDir/attempts.csv)` is `[]`. `lsSorted(mapDir)` is `['attempts.csv', 'index.csv']` (no `runs`, no `others`). |
| T2 | `processDemos leaves the user's rows, run folders and attempts unchanged when a player's failing demo is processed` | `afterFirst(t)` (user's F189 finished, ATTEMPT on 100/002, the map is written). Then `g.put(F189, { buf: demoBuf({ tics: 402, map: 5 }), dir: PDIR(PLAYER), mtimeMs: NEW_MTIME })`. Snapshot `keep = k => k === 'attempts.csv' \|\| k.startsWith('runs/') \|\| k.includes('/analysis/')` before the run. | `run(g, [...g.paths, playerPath], { jobs: 2 })` | `sameFiles(before, after)` on the kept snapshot (user runs, attempts.csv, every view's pb.json and progress.csv). The row with owner `''` for F189 deep-equals its row before. The player's row (owner `someplayer`, `error` set) is in `mapDir/index.csv`, so the index has 1 user row plus 1 player row for F189 and the other user rows. |
| T3 | `processDemos gives a rerun of a player's failing demo the indexed status, launches nothing and keeps one row` | As T1, then `run` a second time with the same path. | second `run` | `status 'indexed'`, `failed false`, `fake.launches()` is `[]`, `mapDir/index.csv` has exactly one row with `owner 'someplayer'`. |
| T4 | `processDemos reports a player's failed replay with its owner and indexes nothing` (GUARD) | `setup(t, {})`; a player's demo with a valid footer (`demoBuf({ tics: 400 })`); `useFake(t, ctx.sb, { [F189]: FAIL })` | `run` | `status 'failed'`, `failed true`, `dir === MAP`, `owner 'someplayer'`, `message 'exit 3: boom: bad wad'`. `mapDir/index.csv` absent or has no row; no `runs` in `mapDir`. |
| T5 | `processDemos reports a player's demo in an owner folder that is not a valid owner as an error and gives it no user row` | `setup(t, {})`; two demos: `DIR/others/some_player/F189` (`'some_player'` is not `[a-z0-9-]+`) and `DIR/others/someplayer/sub/F189` (nested). `useFake(t, ctx.sb, {})`. | `run` with both | both outcomes `status 'error'`, `failed false`, messages match `/owner folder some_player is not \[a-z0-9-\]\+/` and `/demo nested below the owner folder/`. `fake.launches()` is `[]`. No `index.csv` under `runs/` has a row with `owner ''` for F189 (walk every `index.csv` under `runs`). No folder `runs/strg/strg04/others` and no folder `others/` under any map. |
| T6 | `regression: a demo placed directly in others/ made a map group named others` | `setup(t, {})`; demo `DIR/others/F189` (no owner folder). `useFake(t, ctx.sb, {})`. | `run` | outcome `status 'error'`, `failed false`, message `/no owner folder after others/`. `walk(runs)` has no path with an `others` segment. |

Notes on T5/T6: the AC names the mismatch case only. These cases use the same branch and the same wrong key, and the
owner-`''` row collides with the user's identity, so they are in scope as a regression guard. See choice 2 below.

## Files

- Edit: none. Add one new `describe` block (T1-T6) to `test/unit/category-run.test.mjs`, reusing `setup`, `useFake`,
  `run`, `demoBuf`, `FINISH`, `FAIL`, `afterFirst`, `givenMap`, `snapshot`, `only`, `sameFiles`, `walk`, `lsSorted`,
  `readCsv`, `mapDir`, `PDIR`, `NEW_MTIME`. No new helper, no fixture file. Imports unchanged.

## Expected RED (before the code change)

- T1: `o.dir` is `'strg/strg04/others/someplayer'`, expected `'strg/strg04'` (the owner folder is the group key). Assertion
  order puts this first. The index read after it would fail with `missing …/strg/strg04/index.csv`.
- T2: the user-side assertions (`sameFiles`, user row) already pass. Fails on the player row: `readCsv` of the map index
  returns 1 row, expected 2 (the player's row is in `runs/strg/strg04/others/someplayer/index.csv`).
- T3: `status` is `'indexed'` already (the rerun finds the row in the bogus group). Fails on the single-row check in
  `mapDir/index.csv`: `missing …/strg/strg04/index.csv`.
- T4: GREEN now. Passes before and after. Kept because the AC names replay failures.
- T5: the messages match already. Fails on `walk` of `runs`: `others/someplayer/…/index.csv` (or the `some_player` folder)
  exists and holds a row with `owner ''`.
- T6: the message matches already. Fails on the no-`others` check: `runs/strg/strg04/others/index.csv` exists.

## Interfaces assumed

None new. `processDemos(paths, opts)` as today. Outcome fields used: `status`, `failed`, `dir`, `owner`, `message`.
Index columns used: `file`, `owner`, `source`, `error`, `finished`. Demo sources are `strg/strg04/others/<owner>/<file>`
(relative to the demo dir).

## GREEN guards (must stay green)

- Every existing test in `test/unit/category-run.test.mjs` (75 at baseline, run 2026-12-07, all pass). In particular these
  pin the user's error behaviour and must not be edited:
  - line ~753 `processDemos indexes an unreadable demo with its error in its folder` (`dir === MAP`, row error);
  - line ~787 `processDemos reports an unknown WAD outside the demo dir as failed and retries it`;
  - line ~812 `processDemos reports a failed replay, keeps the good demo and retries the failure`;
  - line ~1447 `a demo in the demo dir goes to its folder, one outside or at the top by its recorded WAD/map`;
  - line ~1497 `an unreadable demo outside the demo dir is an error and is not placed by its file name`;
  - line ~1519 `a new view takes wad and map from the folder reference, not the first demo` (BL18 N1 row error);
  - line ~1537 `a demo recorded on another map stays in its folder and its line names the mismatch` (`outcomes[4].dir === MAP`);
  - lines ~1209-1237 BL19 AC4 owner-folder tests (`player02`, `scythe2`).
- `test/unit/category.test.mjs` (demoTarget, splitOwner, demoChecks): unchanged, no edits.
- Expected production change (for the code plan, not written here): in `inspect()`, take the map key from
  `splitOwner(relative)` instead of `folderKey(dirname)`; if `splitOwner` gives an error, return an outcome (no item,
  as the outside branch does). For a user's demo `splitOwner(...).key === folderKey(dir)`, so user behaviour is unchanged.
- Full unit suite and integration suite still pass.

## Commands

- RED: `node --test --test-name-pattern="BL19 AC6" test/unit/category-run.test.mjs`
- Single file: `node --test test/unit/category-run.test.mjs` (baseline 75/75, about 23 s)
- Unit: `npm test`
- Integration: `npm run test:integration`

## Choices and ambiguities for the user

1. Fixture: the AC says `E1M1`. With the DOOM2 footer the helper `demoBuf` gives `MAP<n>` only, so the plan uses
   `map: 5` (MAP05), the same mismatch as the BL18 folder test. An E1M1 footer needs an episode-1 WAD command line.
2. Owner folder errors (T5, T6) go beyond the literal AC. Recommended: an error outcome with no index row and no folder
   (the demo is retried once its folder is fixed). The alternative, an index row with the raw folder name as owner, gives an
   identity that is not `[a-z0-9-]+`. Either way the owner must not be `''`.
3. T4 (failed replay) passes before the change. It is a characterization guard, not RED. Drop it if you prefer only RED
   tests in the AC's plan.
