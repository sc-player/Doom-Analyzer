# AC8 test plan: a player's attempts go to their own file and trace folder

Source: `feature-plan.md` AC8 (Given/When/Then), with the layout in its "Layout" section (trace folder `attempts/<player>/`).
Revised 2026-12-07 (user-approved): a player's attempts file is `attempts/<player>/attempts.csv` in the map folder, beside
the player's trace folder (was `attempts/<player>/attempts.csv` beside `attempts.csv`). Choices b (create the file only when the
player has an error-free row) and c (trace folder `attempts/<player>/`) are accepted. Interview: "each player has their own attempts file, the same columns
as the user's `attempts.csv`; traces kept under their owner's name in `attempts/`; no attempts file is shared".

## Current behaviour (read 2026-12-07)
- `category-run.mjs` `writeMap`: `g.attempts` holds the user's attempts only (`if (isUserRun(row))`). A player's unfinished
  demo gets no row anywhere (AC7 withheld it). Its trace is `attempts/<owner>_<stem>.csv.gz` (+ `.detail.csv.gz`), built by
  `attName(row)` at lines ~205-209. The comment at ~line 373 says "until BL19 AC8 writes attempts-<owner>.csv".
- The user's attempts file is `join(dir, 'attempts.csv')`, in the map folder (`data/runs/strg/strg04/attempts.csv`), not in
  `runs/`. The user's rows include short unfinished demos too (every unfinished demo is an attempts row; only the trace
  depends on the cutoff). A player's short demo therefore gets a row in its own file, and no trace.
- Cutoff for the fixtures: `ATTEMPT_MIN_TICS = 350`; with a user finished PB the cutoff is `min(350, floor(pbTics*0.25))` = 350.
  Use a user finished F189 (PB) in the fixture so tics 400 is an attempt and tics 100 is short (the `givenMap` convention).

## Cases

New describe in `test/unit/category-run.test.mjs`: `processDemos: a player's attempts go to their own file and trace folder (BL19 AC8)`.
Helpers as in the AC5 describe: `setup`, `useFake`, `FINISH`, `ATTEMPT`, `demoBuf`, `run`, `readCsv`, `firstLine`, `lsSorted`,
`snapshot`, `only`, `sameFiles`, `PDIR(owner)`, `mapDir`. Each test sets up the user's F189 as a finished PB (and the user's
A100 attempt where stated) in one batch, then the player's demo in a second batch, unless the test says otherwise.

| # | Test name | Setup | Action | Assertion | Expected |
|---|---|---|---|---|---|
| 1 | `processDemos writes a player's attempt past the cutoff to attempts/<player>/attempts.csv, not to attempts.csv` | user F189 finished; player's A100 with tics 400 (fake: ATTEMPT) | `processDemos` on the player's path | `attempts/someplayer/attempts.csv` exists; one row, `file` A100, `sha1` = the player's bytes' sha1; header line = `ATTEMPT_COLUMNS.join(',')` (no `owner` column); `attempts.csv` has no row with that file's sha1 | RED |
| 2 | `processDemos writes a player's short unfinished demo a row in attempts/<player>/attempts.csv but keeps no trace` | user F189 finished; player's S002 with tics 100 (fake: ATTEMPT health 50 lastTic 99) | `processDemos` | `attempts/someplayer/attempts.csv` has one row for S002 (status `short` in its outcome); `attempts/someplayer/` holds no trace (`lsSorted` is `['attempts.csv']`) | RED (the row is missing; the no-trace half is already true) |
| 3 | `processDemos keeps a player's attempt trace in attempts/<player>/<stem>.csv.gz and .detail.csv.gz` | as 1 | `processDemos` | `attempts/someplayer/strg04m-00100.csv.gz` and `.detail.csv.gz` exist; the gunzipped log starts with `tic,type,`; no file named `attempts/someplayer_*` | RED (`missing ...attempts/someplayer/strg04m-00100.csv.gz`) |
| 4 | `processDemos keeps a user's and a player's attempt of the same file name in separate files and traces` | user A100 attempt (ATTEMPT, tics 401), then player's A100 (ATTEMPT lastTic 300, tics 401) in a second batch | `processDemos` | `attempts.csv` has the user's row only, with its bytes unchanged from before batch 2; `attempts/someplayer/attempts.csv` has the player's row; the two `.csv.gz` traces differ and sit in `attempts/` and `attempts/someplayer/` | RED (the player's file and trace folder are missing) |
| 5 | `processDemos writes a player with only finished runs an attempts/<player>/attempts.csv holding just its header` | user F189 finished; player's F189 finished (fake: FINISH, time 6:10.20) | `processDemos` | `attempts/someplayer/attempts.csv` exists; `readCsv` gives `[]`; first line is `ATTEMPT_COLUMNS.join(',')` | RED (file missing) |
| 6 | `processDemos rerun of a player's attempt replays nothing and keeps its file and trace bytes` | as 1, then the same path again | second `processDemos`, `fake.launches()` cleared | status `indexed`; no launch; the bytes of `attempts/someplayer/attempts.csv` and `attempts/someplayer/*` unchanged | RED (first assertion on the file's existence fails before the rerun check) |
| 7 | `processDemos retrace of a player's attempt rewrites only that player's attempts file and trace` | as 4 (user A100 and player A100 attempts); then the player's A100 retraced (`retrace: true`) with ATTEMPT lastTic 300 | `processDemos` retrace | snapshot of the map folder minus `attempts/someplayer/attempts.csv` and `attempts/someplayer/*` is identical before and after (`sameFiles`), covering `attempts.csv`, `attempts/strg04m-00100*`, `runs/`, `analysis/`; `attempts/someplayer/attempts.csv` and its trace changed | RED (the player's file is missing before the retrace) |
| 8 | `processDemos drops a player's attempts row and trace when its retrace finishes, and keeps the user's` | as 4; the player's A100 retraced with FINISH | `processDemos` retrace | `attempts/someplayer/attempts.csv` has no row for A100 (header only); no `attempts/someplayer/strg04m-00100*` file; `attempts.csv` row and `attempts/strg04m-00100.csv.gz` of the user unchanged | RED (existence of the player's file fails first) |
| 9 | `processDemos leaves the user's attempts.csv bytes unchanged when a player's attempt is added` | user F189 finished, user A100 attempt; read `attempts.csv` bytes; then the player's A100 attempt in batch 2 | `processDemos` | `attempts.csv` bytes equal the earlier read (the round trip of the user's file is exact) | GREEN guard (passes today: the player's row is withheld; must stay green after the change) |

Notes on the cases:
- Row checks use `readCsv` on `join(mapDir(ctx.sb), 'attempts/someplayer/attempts.csv')` (the helper `shortPath` gives the message).
- Case 2 needs the player's demo to have `tics` below the cutoff: `demoBuf({ tics: 100 })`.
- Case 9 is a regression guard for the user's file: the writer rewrites `attempts.csv` from its rows on each map write, so
  the round trip (`parseCsv` then `toCsv`) must stay exact.

## Pure helper (`test/unit/category.test.mjs`)

The file name is needed by `writeMap` now and by `query.mjs` in AC13-AC14, so it becomes one pure export of `category.mjs`:
`attemptsFile(owner)` returns `attempts.csv` for `''` and `attempts/<owner>/attempts.csv` otherwise (relative to the map folder); it throws for an owner that is
not `[a-z0-9-]+`, as `runFolderName` does.

| # | Test name | Assertion | Expected |
|---|---|---|---|
| 10 | `attemptsFile names the user's file attempts.csv and a player's attempts/<player>/attempts.csv` | `attemptsFile('') === 'attempts.csv'`; `attemptsFile('someplayer') === 'attempts/someplayer/attempts.csv'` | RED (`attemptsFile is not a function`) |
| 11 | `attemptsFile refuses an owner that is not [a-z0-9-]+` | `assert.throws(() => attemptsFile('some_player'), /owner some_player is not \[a-z0-9-\]\+/)`; same for `some player` and `Some.Player` | RED (not a function) |

Trace folder: `attempts/<player>/` is built in `writeMap` (no helper). If the code planner wants one, it is a second pure export;
the plan does not require it.

## Existing tests to edit

1. `test/unit/category-run.test.mjs`, the AC5 describe, test `processDemos keeps a player's attempt trace under the owner's name,
   not over the user's` (about line 1304). Its assertions read `attempts/someplayer_strg04m-00100.csv.gz` and `.detail.csv.gz`.
   AC8 replaces that trace name with `attempts/someplayer/strg04m-00100.csv.gz` (the approved AC8 text). Edit: rename the test to
   `processDemos keeps a player's attempt trace in its own folder, not over the user's`, point `pGz` and `pDetail` at
   `join(attDir, PLAYER, 'strg04m-00100.csv.gz')` and `.detail.csv.gz`, and add that no `attempts/someplayer_*` file exists. The
   user's traces assertion stays. This test is RED after the edit and GREEN after AC8. It is the only existing test that
   changes. Nothing else in the suite asserts the owner-prefixed trace name (grep: only this test and the comment in
   `category-run.mjs` line ~205, which the code change updates).

No other existing test changes. In particular:
- AC6 test `processDemos indexes a player's demo that fails its checks ...` asserts `lsSorted(md)` is `['attempts.csv', 'index.csv']`.
  It stays green only with the rule in choice (b) below (no file for a player with only an error row). This is a decision the
  user should weigh in on.
- AC7 test `regression: a retrace of a player's demo removes the user's attempts row and trace` checks the user's file and
  trace only; it stays green.
- `regions.mjs` reads `attempts/*.csv.gz` with a `readdirSync` filter (`/.csv.gz$/`), so the `attempts/someplayer/` subfolder is
  skipped; no test changes for it. `query.mjs` reads `attempts/<stem>.csv.gz` by path; unchanged until AC13-AC14.

## Expected RED summary
- 11 new tests: 9 in `category-run.test.mjs` (cases 1-9), 2 in `category.test.mjs` (cases 10-11).
- RED: 10 (cases 1-8, 10, 11). GREEN guard: case 9.
- The edited AC5 test (existing) is RED after its edit.

## Interfaces assumed (contract for the code planner)
- `category.mjs` export `attemptsFile(owner)`: `'attempts.csv'` | `'attempts-<owner>.csv'`; throws on an owner outside `[a-z0-9-]+`.
- On disk, per map folder (`data/runs/<map>/`):
  - `attempts.csv`: the user's rows only (unchanged).
  - `attempts/<player>/attempts.csv`: one row per the player's unfinished demo (short ones included), `ATTEMPT_COLUMNS` header, no
    owner column, ordered by `recordedOrder`. Written when the player has a row without error in the map's index (see choice b).
  - `attempts/<stem>.csv.gz` + `.detail.csv.gz`: the user's traces (unchanged).
  - `attempts/<player>/<stem>.csv.gz` + `.detail.csv.gz`: a player's kept traces.
- `processDemos` outcome shapes unchanged (status `attempt` or `short`, plus the summary fields).

## Commands
- Single files: `node --test test/unit/category-run.test.mjs` and `node --test test/unit/category.test.mjs`.
- Suite: `npm test`.
- Not needed for AC8: `npm run test:integration` (AC18 covers the end to end).

## Choices for the user
a. Location of `attempts/<player>/attempts.csv`: the plan puts it beside `attempts.csv` in the map folder (`data/runs/strg/strg04/`),
   which is where the user's file is. The interview says "in the map's runs/ folder", which contradicts the user's current
   file location. The tests use the map folder. Confirm.
b. A player with no attempts: this plan creates `attempts/<player>/attempts.csv` (header only) only when the player has a row in the map's
   index with no error (cases 2, 5 hold; a player with only a failing demo gets no file, so the AC6 test is unchanged). The feature
   plan's open question 13 says "any processed demo"; a failing demo is indexed, so that wording would make AC6's `lsSorted` test
   change. Confirm which rule.
c. Trace folder name `attempts/<player>/`: the approved AC8 text, which does away with the owner-prefixed name (see the one edit above).
