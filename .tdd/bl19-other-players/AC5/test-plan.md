# AC5 test plan: A player's demo is replayed and indexed under its owner

Scope (this AC only): processDemos replays a player's demo (`<map>/others/<player>/`) next to the user's demo of the
same file name; the run folder is `<player>_<mmss.cc>_<stem>`; the user's run folder does not change; the player's trace
files are kept under the owner; a rerun replays nothing. Not here: the attempts.csv layout (AC8), retrace and intent
removal of owner folders (AC7), the `update` one-level rule (AC9), the unknown-check error path (AC6).

## Current code (read 2026-12-07)
- Map group: `inspect()` takes the success-path `dir` from `demoTarget()`, which is already `strg/strg04` for an `others/`
  demo (AC2). So the group is right today; the AC5 test asserts it and expects it to stay green.
- Owner on the index row: `indexRow()` takes it from `splitOwner()` (AC1/AC2). Also already right.
- Replay: both demos are replayed today (identity is `owner/stem`, AC3).
- Wrong today: `writeRun` names the folder with `runFolderName(play.time, row.file)` (no owner), so a player's run lands
  in the user's folder `0610.17_st04m602/` and overwrites its `demo.lmp` / `run.json`. `outcome.run` has the same
  missing prefix. `runJson` has no `owner` key (`RUN_KEYS` has none). Attempt traces are keyed by the bare stem
  (`attempts/<stem>.csv.gz`), so a player's trace overwrites the user's.

## Cases

Unit file: `test/unit/category.test.mjs` (new describe next to `runFolderName / runJson (BL11 AC8)`, title
`runFolderName: a player's run folder (BL19 AC5)`).

| Test name | Setup | Action | Assertion |
|---|---|---|---|
| `runFolderName puts a player's name before the time` | none | `runFolderName('6:10.17', 'strg04m-00189.lmp', 'someplayer')` | equals `someplayer_0610.17_strg04m-00189` |
| `runFolderName takes a hyphenated player name and lower-cases the stem` | none | `runFolderName('6:10.17', 'STRG04M-00189.LMP', 'some-player')` | equals `some-player_0610.17_strg04m-00189` |
| `runFolderName refuses a player name outside [a-z0-9-]` (optional, see choice 5) | none | `runFolderName('6:10.17', 'x.lmp', 'Some_Player')` | throws (`assert.throws`) |

No new test for "no owner gives the user's name": the existing tests at category.test.mjs:1071-1090 already pin it (GREEN guard).

Run test file: `test/unit/category-run.test.mjs`, new describe
`processDemos: a player's demo is replayed and indexed under its owner (BL19 AC5)`. Helpers from the file: `setup`,
`useFake`, `run`, `FINISH`, `ATTEMPT`, `demoBuf`, `mapDir`, `walk`, `snapshot`, `only`, `sameFiles`, `lsSorted`,
`readCsv`, `readJson`, `F189` (`strg04m-00189.lmp`), `A100` (`strg04m-00100.lmp`). Local: `PDIR = owner =>
` + "`${DIR}/others/${owner}`". The user's path is listed first in every batch. The player is `someplayer`.

| Test name | Setup | Action | Assertion |
|---|---|---|---|
| `processDemos replays the user's demo and a player's demo of the same file name` | `setup(t, {[F189]: user buf})`, `ctx.put(F189, {buf: player buf, dir: PDIR('someplayer')})`; `useFake` with `[F189]: FINISH()` | `run(ctx, [userPath, playerPath])` | `launches().length === 2`; `outcomes[0]` and `outcomes[1]` status `finished`; `outcomes[0].run === 'runs/0610.17_strg04m-00189'`; `outcomes[1].run === 'runs/someplayer_0610.17_strg04m-00189'`; index.csv has 2 rows, owners `''` and `someplayer`, the player's `source === 'strg/strg04/others/someplayer/<F189>'`; no path under `runs/` contains `others` (group is the map). **Expected to fail at `outcomes[1].run`** (the other asserts already hold). |
| `processDemos names a player's run folder <player>_<mmss.cc>_<stem> and gives its run.json the owner` | as above | `run(ctx, [userPath, playerPath])` | `lsSorted(runs)` equals `['0610.17_strg04m-00189', 'someplayer_0610.17_strg04m-00189']`; player folder has `demo.lmp` equal to the player's bytes, `trace.csv` equal to `FINISH_TRACE`, `trace-detail.csv.gz`; its run.json has `owner: 'someplayer'`, `file`, `source` (`strg/strg04/others/someplayer/<F189>`), `time: '6:10.17'`, `intended: 'm'`; the user's run.json has the keys `RUN_KEYS` exactly (no `owner`). **Expected to fail at the folder listing** (only one folder, `0610.17_strg04m-00189`). |
| `processDemos leaves the user's run folder unchanged when a player's demo of the same file name is processed later` | batch 1: user demo only (`FINISH()`), then `before = only(snapshot(runs), k => k.startsWith('0610.17_strg04m-00189/'))`; player demo put on disk; `fake.set` with same FINISH | batch 2: `run(ctx, [playerPath])` | `sameFiles(before, after-of-the-same-filter, 'user run folder')`; also `after` has `someplayer_0610.17_strg04m-00189/demo.lmp`. **Expected to fail**: `user run folder changed: 0610.17_strg04m-00189/demo.lmp, 0610.17_strg04m-00189/run.json` (the player's bytes overwrite them). |
| `processDemos keeps a player's attempt trace under the owner's name, not over the user's` | batch 1: user `A100` demo `ATTEMPT()` (tics 401). `sha` of `attempts/strg04m-00100.csv.gz` read. | batch 2: player `A100` demo (tics 401) with `fake.set({[A100]: ATTEMPT({ lastTic: 300 })})`, `run(ctx, [playerPath])` | user's `attempts/strg04m-00100.csv.gz` and `.detail.csv.gz` unchanged (sha1 same); `attempts/someplayer_strg04m-00100.csv.gz` and `attempts/someplayer_strg04m-00100.detail.csv.gz` exist; their gunzipped text differs from the user's. **Expected to fail**: user's trace sha changed (overwritten), and the player's `someplayer_...` file is missing. Does not assert `attempts.csv` (AC8). |
| `processDemos rerun of a user's demo and a player's demo replays nothing` | batch 1 as the second test (both demos, `FINISH()` / `ATTEMPT` not needed); assert the folder listing first | `fake.clear()`; `run(ctx, [userPath, playerPath])` again | the first assertion (folder listing) fails RED for the same reason as the second test. GREEN part: `outcomes.map(o => o.status)` equals `['indexed', 'indexed']`; `launches()` equals `[]`; `sameFiles(snapshot(mapDir), after)` (whole map folder, nothing rewritten). |
| `processDemos names the owner in a player's outcome and in its report line` | as the second test | `run(ctx, [userPath, playerPath])` | `outcomes[0].owner === ''`, `outcomes[1].owner === 'someplayer'`; `reportLine(outcomes[1])` matches `/someplayer/`. **Expected to fail** at `outcomes[1].owner` (`undefined`). Taken from the feature plan AC5 (not in the user's list): drop it if not wanted. |

The map-group assertion ("no group at `strg/strg04/others/someplayer`") and the index row owner/source assertions already
hold today. They sit inside the first and second tests after the RED assertion, so no test passes only because of them
(a test that already passes is not added on its own).

## Files
- `test/unit/category.test.mjs`: add the describe above (3 tests, or 2 without the optional throw). Add `runFolderName`
  already imported (line 14); no new import.
- `test/unit/category-run.test.mjs`: add the describe above after `processDemos: a player's demo is checked against the
  map folder (BL19 AC4)` (about line 1237). No new helper: `PDIR` is a local const, like the AC4 describe.
- No fixture, no helper file, no change to `test/helpers/`.

## Expected RED (summary)
- `runFolderName` tests: `AssertionError: 'someplayer_0610.17_strg04m-00189' !== '0610.17_strg04m-00189'` (the third
  argument is ignored). The throw test: "Missing expected exception".
- processDemos tests: as in the table. In short: the run folder listing has one folder not two; `outcomes[1].run` is
  the user's name; the user's `demo.lmp` changes in batch 2; the user's attempt trace changes and the player's is missing;
  `owner` is `undefined` on the outcome.

## Interfaces assumed (the contract for the code planner)
- `runFolderName(time, stemOrFile, owner = '')`: `owner` (may be `''`) is put first with an underscore:
  `<owner>_<mmss.cc>_<stem>`. Without an owner it is unchanged. Owner is lower case, `[a-z0-9-]` only (the value
  `splitOwner` gives).
- `processDemos` outcome: new `owner` key (`''` for the user's demos); `run` is `runs/<runFolderName(time, file, owner)>`.
- `run.json` of a player's run: an `owner` key (value = owner). For the user's runs no `owner` key is written, so `RUN_KEYS`
  and the existing run.json deepEqual tests stay as they are.
- Attempt traces of a player: `attempts/<owner>_<stem>.csv.gz` and `attempts/<owner>_<stem>.detail.csv.gz`. The user's
  stay `attempts/<stem>.csv.gz`.
- `reportLine(outcome)` includes the owner when it is set (test asserts only `/someplayer/`).
- Call sites to pass the owner (GREEN): `writeRun` (folder), outcome `run`, `attTrace`/`attDetail` (file name) and
  `syncRunIntents` (it looks up `runs/<name>/run.json` for every merged row; without the owner it would read the user's
  folder for a player's row, which is AC7's concern, but the owner must be passed for the player's own folder to be found).
  `removeStaleRuns` is not needed for AC5 (no retrace); AC7 owns it.

## Ambiguities and choices (for the user)
1. `owner` in run.json only for players (chosen here to keep the user's run.json unchanged) vs always (changes `RUN_KEYS`
   and every user run.json).
2. Attempt trace name `attempts/<owner>_<stem>` (mirrors the run folder; the interview says "under their owner's name in
   attempts/"). The attempts.csv layout is AC8.
3. Until AC8, a player's unfinished demo still adds its row to the user's `attempts.csv` (`writeMap`). AC5 does not assert
   that file, so the interim state is not pinned. Confirm that is acceptable.
4. The `category.mjs update` CLI does not list `others/` until AC9, so the "(and update the same way)" part of the AC is
   not tested at unit tier here; processDemos is the path.
5. Optional: `runFolderName` throws on an owner outside `[a-z0-9-]` (keeps the `indexOf('_')` parse in `removeStaleRuns`
   safe). The pipeline never passes one (`splitOwner` rejects it), so this is a guard only.
6. The `owner` on the outcome and in the report line are from the feature plan's AC5 text, not the user's list.

## Notes for the code planner (not tested in AC5)
- `removeStaleRuns` (`name.indexOf('_')`): for `someplayer_0610.17_st04m602` the stem it compares is
  `0610.17_st04m602`, never the keep key `st04m602`, so a retrace leaves a stale player folder (AC7). With an owner that
  had an underscore the stem would start in the wrong place; hyphen-only owners avoid that. The AC5 tests therefore use
  hyphens only (`some-player`) and `someplayer`.
- `query.mjs:129` calls `runFolderName(r.time, r.file)` without the owner, so `query.mjs` cannot find a player's run
  folder until the owner is passed there (AC8/AC10 territory).

## Commands
- `node --test test/unit/category.test.mjs`
- `node --test test/unit/category-run.test.mjs`
- `npm test` (full unit tier)

## GREEN guards (must stay green, not changed)
- `category-run.test.mjs`: `processDemos writes one map-level index.csv for demos of every category`,
  `processDemos builds run folders at the map level named by time and file stem` (user run.json deepEqual, no owner key),
  `processDemos rerun on the same list replays nothing and rewrites nothing`, the whole BL19 AC3 and AC4 describes.
- `category.test.mjs`: `runFolderName pads the time and appends the file stem`, `runFolderName takes a file name or path
  and lower-cases the stem`, `runFolderName uses the name as written, lower case, without a number`,
  `runFolderName never truncates long times`, the `RUN_KEYS` test (line ~1101), `identityOf keys a demo by its owner and
  lower-case file name`.
- Full `npm test` before and after the GREEN step has the same count plus the new tests only.

## Test file state
Test files are not changed by this plan; the RED step writes them. The file hashes are recorded after RED.
