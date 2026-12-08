# AC9 test plan: `update` reads one level of `others/` and nothing deeper

Source: `feature-plan.md` AC9, plus the user's rules for this AC (2026-12-07 planning request):
- `category.mjs update <map folder>` reads the map folder's own `.lmp` files and each player folder directly under
  `others/` (one level only; a nested folder is not read).
- A player's demos go to processDemos with their path; the owner comes from the path (AC1, AC5), not from the listing.
- `update` on a map with no `others/` folder works as before.
- `update <map>/others/<player>` reads that player's demos only (not the map's own files).
- The user's own `.lmp` files are never re-read as player files.
- Out of scope here: the brief warning (AC17), aggregates ignoring `others/` (AC13).

## Current code facts
- `scripts/category.mjs` update branch: `paths = folderDemos(files(dir)).map(...)`, where `files()` keeps only regular
  files, so an `others/` directory is silently skipped today. `maps = [folderKey(parts.join('/'))]`, so for
  `update strg/strg04/others/alpha` the refresh key is `strg/strg04/others/alpha`, not the map.
- `processDemos` (`scripts/lib/category-run.mjs`) already takes the owner from the path (`inspect` → `splitOwner`, AC6).
  A `.lmp` directly in `others/` gives `splitOwner` an error ("no owner folder after others"), so it is reported
  with no index row if it reaches processDemos.
- `folderDemos(names)` (`scripts/lib/category.mjs`) keeps `.lmp` names of any case; it stays as it is.
- The processing of a player's demo (owner, run folder, index row) is already covered in `category-run.test.mjs`
  (`BL19 AC5`, `AC6`). AC9 adds only the listing and the CLI, so no new `category-run` test is planned (see Choices).

## Interface assumed (the code planner must meet this)
`scripts/lib/category.mjs`, new export:

    mapDemoFiles(list, folder = '') -> string[]

- `list(rel)` returns `[{ name, file }]` for a folder under the map folder: `rel` is `''` (the map folder),
  `'others'` or `'others/<player>'`. It is called only for those folders (never for a nested one). `file` is true for
  a regular file. The CLI builds `list` from `readdirSync` + `statSync`; the test passes a fake.
- `folder = ''`: the map's own `.lmp` files, then for each folder directly under `others` (name matched case-insensitively,
  as `splitOwner` does) its direct `.lmp` files. Returns paths relative to the map folder, `/` separators, in listing
  order (map files first, then players in listing order).
- `folder = 'others/<player>'`: that player's direct `.lmp` files only.
- A `.lmp` directly in `others/` is returned as `others/<name>` so that processDemos reports it as an error (open question 12).
- Uses `folderDemos` for the `.lmp` test (any case, as written).

`scripts/category.mjs` update branch: `paths` = `mapDemoFiles(list, rel).map(p => join(mapDirAbs, p))`, where `rel`
is the argument's path under the map folder (`''` for a map, `others/<p>` for a player folder). The refresh key for a
player folder is the map key (`splitOwner(rel).key`, `strg/strg04`), not the player folder.

## Cases

### A. `scripts/lib/category.mjs` (`test/unit/category.test.mjs`, new `describe('mapDemoFiles (BL19 AC9)')`)

| Test name | Setup (fake `list`) | Action | Assertion |
|---|---|---|---|
| `mapDemoFiles lists the map's own .lmp files and each player folder's, one level deep` | `''`: `strg04m-00189.lmp`, `notes.txt`, dir `others`. `others`: dirs `alpha`, `beta`. `others/alpha`: `a.lmp`, `b.lmp`, dir `sub`. `others/beta`: `notes.txt`. `others/alpha/sub`: `x.lmp` (never asked for) | `mapDemoFiles(list)` | equals `['strg04m-00189.lmp', 'others/alpha/a.lmp', 'others/alpha/b.lmp']` |
| `mapDemoFiles never lists a folder nested below a player folder` | as above; a spy on `list` | same | `list` never called with `others/alpha/sub`; no `sub/x.lmp` in the result |
| `mapDemoFiles gives a map with no others folder its own .lmp files, as folderDemos did` | `''`: `a.lmp`, `B.LMP`, `notes.txt`, dir `Success` (with `x.lmp` never listed) | same | equals `['a.lmp', 'B.LMP']`, and equals `folderDemos` of the map's file names |
| `mapDemoFiles finds the others folder in any case` | `''`: dir `Others`; `Others`: dir `alpha`; `Others/alpha`: `a.lmp` | same | equals `['Others/alpha/a.lmp']` |
| `mapDemoFiles reports a .lmp directly in others as others/<name>, for processDemos to refuse` | `''`: none. `others`: `stray.lmp` (file), dir `alpha` (empty) | same | equals `['others/stray.lmp']` |
| `mapDemoFiles of a player folder gives that player's .lmp files and no map file` | `''`: `a.lmp`. `others/alpha`: `b.lmp`, `sub` dir | `mapDemoFiles(list, 'others/alpha')` | equals `['others/alpha/b.lmp']`; `list` never called with `''` |
| `mapDemoFiles of a player folder with no .lmp files gives an empty list` | `others/beta`: `notes.txt` | `mapDemoFiles(list, 'others/beta')` | `[]` |

RED: `mapDemoFiles` is not exported (`TypeError: mapDemoFiles is not a function`), so each test fails on the call.
The `Success` row is a GREEN-in-spirit guard (a map folder's subfolder is never read) but still fails today for the
missing function.

### B. `scripts/category.mjs` update (`test/unit/category-cli.test.mjs`, new `describe('scripts/category.mjs update reads one level of others/ (BL19 AC9)')`)

Uses `setup`, `fake`, `cli`, `FINISH`, `ATTEMPT`, `outLines`, `launches` already in the file. Demo names: `F189`,
`A100 = strg04m-00100.lmp`, `S002 = strg04m-00002.lmp`, `F200 = strg04m-00200.lmp`.

| Test name | Setup | Action | Assertion |
|---|---|---|---|
| `update strg/strg04 replays the map's own demos and each player's direct demos, and nothing deeper` | `DIR/F189` (user); `DIR/others/alpha/A100` (FINISH with another time) and `DIR/others/alpha/S002` (ATTEMPT); `DIR/others/beta/notes.txt`; `DIR/others/alpha/sub/F200` | `cli(['update','strg/strg04'])` | exit 0; `launches()` sorted = `[A100, F189, S002]` (no `F200`); index.csv sources include `DIR/others/alpha/A100` and `S002`, and no `F200`; A100 row has owner `alpha` (in the index) |
| `update strg/strg04 reads a player's demos under the same map as the user's, and a same-named player demo does not replace the user's` | as above, plus `DIR/others/alpha/F189` (a different tic count so different bytes) | same | `launches()` includes both `F189` copies (two launches); two index rows for `F189` (owner '' and `alpha`) |
| `update strg/strg04/others/alpha replays that player's demos only` | `DIR/F189` (user, FINISH); `DIR/others/alpha/A100` (FINISH with a time) | `cli(['update','strg/strg04/others/alpha'])` | exit 0; `launches()` = `[A100]`; stdout has one line, for A100 only; `DIR/F189` absent from index.csv |
| `update strg/strg04/others/alpha refreshes the map's views, not a folder named after the player` | a map already indexed (first `update strg/strg04` with F189 only); then `intent.csv` written to the map (`F189` → `m`) and no new player demos; `DIR/others/alpha/` has one already-indexed demo | `cli(['update','strg/strg04/others/alpha'])` | exit 0; `strg04m/category.json` exists under `runs/strg/strg04`; no directory `runs/strg/strg04/others` |
| `update strg/strg04/others/beta with no .lmp files prints nothing, exits 0 and writes nothing` | `DIR/others/beta/notes.txt`; `DIR/F189` | `cli(['update','strg/strg04/others/beta'])` | stdout `''`; exit 0; `nothingWritten(sb)`; `launches()` = `[]` |
| `update strg/strg04 refuses a .lmp directly in others/ as an error and replays nothing of it` | `DIR/others/stray.lmp`; `DIR/F189` | `cli(['update','strg/strg04'])` | exit 1; `launches()` = `[F189]`; stdout names `others/stray.lmp` with an error; the user's F189 is indexed |
| `update strg/strg04 reports a player folder whose name is not [a-z0-9-]+ as an error` | `DIR/others/some player/A100`; `DIR/F189` | same | exit 1; `launches()` = `[F189]`; stdout names `some player` with an error (AC6 rule) |
| `update strg/strg04 with no others folder works as before` | `DIR/F189`, `DIR/other/S002` (not `others`) | same | exit 0; `launches()` = `[F189]`; stdout as today |

RED reasons:
- `...replays the map's own demos and each player's direct demos`: `launches()` = `[F189]` only; expected
  `[A100, F189, S002]` (the `others` folder is skipped by `files()`).
- `...same-named player demo...`: one launch, expected two.
- `update strg/strg04/others/alpha replays that player's demos only`: today `A100` is launched and the owner is right,
  so this may pass; the RED is in the refresh assertion, see next row. Record whichever fails first; if it is GREEN,
  keep it as a guard for "the map's own files are not read".
- `...refreshes the map's views...`: `strg04m/category.json` not created; the refresh key is
  `strg/strg04/others/alpha`, which has no `index.csv`, so the map is not refreshed (RED: assertion on the file).
- `...beta with no .lmp files...`: GREEN today (guard: an empty player folder adds nothing and gives no error).
- `...refuses a .lmp directly in others/...`: today nothing is reported and exit is 0 (RED: exit code 0, expected 1).
- `...player folder whose name is not...`: today silently ignored, exit 0 (RED).
- `...with no others folder works as before`: GREEN guard (also covered by the existing test below).

## Existing tests
- `test/unit/category-cli.test.mjs`, `update strg/strg04 processes exactly the .lmp files directly in the folder`
  (and `update accepts backslashes and a trailing slash`, `update refreshes an indexed map without replaying`,
  `update of a folder without .lmp files...`): GREEN, no edit. Their `other/strg04m-00011.lmp` (`other`, not `others`)
  and `Success/...` subfolder stay unread, which is the guard for "no others folder, as before".
- `test/unit/category-cli.test.mjs` header comment says update reads "the .lmp files directly in the folder given":
  edit it to add "and each player folder's direct .lmp files under others/" (comment only).
- `test/unit/category.test.mjs`, `folderDemos keeps .lmp names of any case, as written`: unchanged (GREEN).
- No existing test is expected to change behaviour. If `checkFolderRun`'s `readdirSync(mapDir)` expectation breaks
  because the CLI now writes into `others/`, that is a bug, not an edit.

## Files
- `test/unit/category.test.mjs`: new `describe` for `mapDemoFiles` (7 tests above), import added.
- `test/unit/category-cli.test.mjs`: new `describe` (7 tests above), one header comment line.
- No new helper: `setup`, `fake`, `cli`, `FINISH`, `ATTEMPT`, `nothingWritten` in `category-cli.test.mjs` are reused.
  `category-run.test.mjs` is not edited.

## Commands
- `node --test test/unit/category.test.mjs`
- `node --test test/unit/category-cli.test.mjs`
- `npm test` (full unit suite before the GREEN is declared)

## Choices and open points
1. The user asked for a processDemos test in `category-run.test.mjs`. processDemos already gets owners from paths (AC5/AC6
   tests); the new behaviour is the listing in the CLI, so the end-to-end check is in `category-cli.test.mjs`. Plan: no
   new `category-run` test unless the user wants one.
2. Open question 12 (feature plan): a `.lmp` directly in `others/` is reported as an error and not replayed. Planned that way.
3. A player folder with a name outside `[a-z0-9-]+` is passed on and reported as an error (AC6 rule), not skipped
   silently. Planned that way; the user may prefer a silent skip.
4. `update <map>/others/<player>` refreshes the map key (`strg/strg04`), not the player folder. This is a fix to the
   current `maps = [folderKey(...)]` line and is in scope for AC9.
