# AC7 test plan: retracing and intent changes touch only the owner's run folders

AC (feature-plan.md, AC7): the user's `runs/0612.34_st04m602/` and `runs/someplayer_0612.34_st04m602/` both finished. A
retrace (`--retrace`) of someplayer's demo to a new time, and a later intent change in `intent.csv`, touch only
`someplayer_*`. The user's folder, rows and intended codes do not change. Test tier: unit.

## What AC3 and AC5 already cover (not repeated here)

- AC3 (`category-run.test.mjs`, `describe 'processDemos: identity of a demo (BL19 AC3)'`): a retrace of the user's demo keeps
  the player's index row (`regression: a retrace of the user's demo keeps a player's row of the same file name`); a rerun
  replays nothing; changed user bytes are an error.
- AC5 (`describe "processDemos: a player's demo is replayed and indexed under its owner (BL19 AC5)"`): the player's run
  folder name and `run.json` owner; a later processing of the player's demo leaves the user's run folder unchanged
  (`...processed later`, first-time processing only, no retrace); the trace under the owner's name.
- `category.test.mjs`: `identityOf`, `mergeIndex` keep both owners' rows (AC3). `runKey`/`removeStaleRuns` are private; no
  test calls them directly.
- Existing user-only retrace tests (`describe 'processDemos retrace (BL1 AC5)'` and `'retrace regressions (BL1 review)'`)
  pin the user's time change, no-finish removal and failed replay. They stay as they are.

## Code facts (read 2026-12-07)

- `category-run.mjs` `removeStaleRuns` (162-176) keys folders by `runKey` (`owner/stem`). Only the owners of retraced rows
  (`g.retraced`) are candidates, so a retrace of a player's demo removes `someplayer_*` folders and not the user's. The user's
  folder can only be removed by a user's retrace. This is already right: the retrace tests below are GREEN guards.
- `syncRunIntents` (180-190) writes `run.json` only when `intended` differs. A player's row keeps `intendedCode(file)`, so
  an intent change for the user's file does not write the player's `run.json`.
- `writeRun` (143-156) writes only under `runs/<runFolderName(time, file, owner)>`.
- **Gap 1 (RED):** `applyIntent` (`category.mjs` 282-299) builds `demoKey(file)` with `baseName`, which splits on `/`.
  The owner-qualified line `someplayer/strg04m-00189` therefore becomes `strg04m-00189.lmp`, matches the user's row and
  sets the user's `intended` to `o`, with no warning. Checked by running `applyIntent` on the repo code: the user's row got
  `intended: "o"`, `warnings: []`.
- **Gap 2 (RED):** `writeMap` (`category-run.mjs` 224-228) keys `attempts.csv` by `demoKey(file)` (file name only).
  `for (const r of g.newRows) byFile.delete(demoKey(r.file))` deletes the user's attempts row when a player's demo of the same
  file name is replayed. A retrace of that player's demo does this on every run. Overlaps AC8 (`attempts-<player>.csv`), see
  choice 1.

## Cases

### File 1: `test/unit/category-run.test.mjs`

New `describe("processDemos: a player's demo leaves the user's run folders and rows alone (BL19 AC7)")`, inserted before
`describe('regression: an old demo without an end marker ...')` (after the AC6 block). Reuses `setup`, `useFake`, `run`,
`demoBuf`, `FINISH`, `ATTEMPT`, `readCsv`, `mapDir`, `lsSorted`, `snapshot`, `only`, `sameFiles`, `readJson`, and the
constants `F189`, `A100`, `DIR`, `MAP`. Local: `PLAYER = 'someplayer'`, `PDIR = owner => \`${DIR}/others/${owner}\``,
`USER_RUN = '0610.17_strg04m-00189'`, `PLAYER_RUN = 'someplayer_0610.17_strg04m-00189'`.

Shared setup `bothFinished(t)`: `setup(t, { [F189]: { buf: demoBuf({ tics: 400 }) } })`; `ctx.put(F189, { buf:
demoBuf({ tics: 402 }), dir: PDIR(PLAYER) })`; `useFake(t, ctx.sb, { [F189]: FINISH() })`; `run(ctx, [userPath, playerPath])`.
Result: `lsSorted(runs)` is `[PLAYER_RUN, USER_RUN]` sorted.

| # | Test name | Setup | Action | Assertion | Status |
|---|---|---|---|---|---|
| R1 | `processDemos retrace of a player's demo rewrites only that player's run folder` | `bothFinished`. Snapshot `userSnap = only(snapshot(runs), k => k.startsWith(USER_RUN + '/'))`; user's index row (owner `''`). `fake.set({ [F189]: FINISH({ time: '6:10.20' }) })`. | `run(ctx, [playerPath], { retrace: true })` | `lsSorted(runs)` deep-equals `[USER_RUN, 'someplayer_0610.20_strg04m-00189']` (sorted). `sameFiles(userSnap, only(snapshot(runs), same filter))`. User's index row deep-equals before. `r.outcomes[0].run` is `runs/someplayer_0610.20_strg04m-00189`. | GREEN guard |
| R2 | `processDemos retrace of a player's demo that no longer finishes removes only that player's run folder` | `bothFinished`. `fake.set({ [F189]: ATTEMPT() })`. | `run(ctx, [playerPath], { retrace: true })` | `lsSorted(runs)` deep-equals `[USER_RUN]`. The user's run folder files equal the snapshot taken before (`sameFiles`). | GREEN guard |
| R3 | `a retrace of the user's demo leaves a player's run folder and run.json unchanged` | `bothFinished`. `playerSnap = only(snapshot(runs), k => k.startsWith(PLAYER_RUN + '/'))`. `fake.set({ [F189]: FINISH({ time: '6:10.20' }) })`. | `run(ctx, [userPath], { retrace: true })` | `lsSorted(runs)` is `['0610.20_strg04m-00189', PLAYER_RUN]` sorted. `sameFiles(playerSnap, ...)` (run.json, demo.lmp, trace.csv, trace-detail.csv.gz identical). The user's run folder is the new one. | GREEN guard |
| R4 | `regression: a retrace of a player's demo removes the user's attempts row and trace of the same file name` | `setup(t, {})`. `ctx.put(A100, { buf: demoBuf({ tics: 401 }), dir: PDIR(PLAYER) })`, `ctx.put(A100, { buf: demoBuf({ tics: 400 }) })` (user). `useFake(t, ctx.sb, { [A100]: FINISH() })`. Step 1: `run(ctx, [playerPath])` (player finishes; no attempts row). Step 2: `fake.set({ [A100]: ATTEMPT() })`; `run(ctx, [userPath])` (user attempt goes into `attempts.csv`). Record `attBytes = readFileSync(attempts.csv)`, and `userTrace = sha1 of attempts/strg04m-00100.csv.gz`. | Step 3: `fake.set({ [A100]: FINISH({ time: '6:10.20' }) })`; `run(ctx, [playerPath], { retrace: true })` | `rowOf(attempts.csv, A100)` is still the user's row: `readFileSync(attempts.csv)` equals `attBytes`. `attempts/strg04m-00100.csv.gz` still exists with `userTrace`. The player's new run folder exists. | RED |
| R5 | `an intent change for the user's file leaves a player's run folder and run.json unchanged` | `bothFinished`. Write `mapDir/intent.csv` = `file,code\nstrg04m-00189,o\n`. `playerSnap` as in R3. | `run(ctx, [], { maps: [MAP] })` (refresh, no replay) | Positive control: user's `run.json` `intended` is `'o'`. Player's `run.json` bytes and all files of `PLAYER_RUN` equal `playerSnap` (intended stays `'m'`). `r.warnings` is `[]`. `fake.launches()` has only the 2 launches from setup. | GREEN guard |
| R6 | `regression: an owner-qualified intent line for a player's file changes neither the user's intended nor run.json` | Same as R5 but `intent.csv` = `file,code\nsomeplayer/strg04m-00189,o\n`. | `run(ctx, [], { maps: [MAP] })` | User's index row `intended` is `'m'`. User's `run.json` `intended` is `'m'`, bytes of the user's run folder equal the snapshot taken before the intent change. Warnings are not asserted (AC11 decides them). | RED |

Notes: R1 and R3 use the same snapshot helper as the AC5 test `leaves the user's run folder unchanged...`. R5 must not
depend on the AC11 decision (applying an owner-qualified line to the player), so it asserts only the user's data and the
player's `run.json` for an unqualified line.

### File 2: `test/unit/category.test.mjs`

New `describe("applyIntent: a player's rows and intent lines (BL19 AC7)")`, appended at the end of the file (after
`describe('applyIntent (BL12 AC16)')`). Uses `row` (the file's local builder) with `owner` set.

| # | Test name | Setup | Action | Assertion | Status |
|---|---|---|---|---|---|
| P1 | `regression: an owner-qualified intent line does not change the user's row with the same file name` | `user = row({ file: 'strg04m-00189.lmp', owner: '', intended: 'm', sha1: 'u' })`; `player = row({ file: 'strg04m-00189.lmp', owner: 'someplayer', intended: 'm', sha1: 'p' })` | `applyIntent([user, player], [{ file: 'someplayer/strg04m-00189', code: 'o' }])` | `index[0].intended === 'm'` (user's). The player's `intended` is not asserted (AC11). | RED (got `'o'`) |
| P2 | `an intent line for a file only a player has warns and changes no row` | `user = row({ file: 'a.lmp', intended: '?', sha1: 'a1' })`; `player = row({ file: 'c.lmp', owner: 'someplayer', intended: 'm', sha1: 'c1' })` | `applyIntent([user, player], [{ file: 'c.lmp', code: 'o' }])` | `warnings` deep-equals `['no demo named c.lmp']`. `index.map(r => r.intended)` is `['?', 'm']`. | GREEN guard |
| P3 | `a player's row with the same file name does not take an intent line meant for the user's` | `player` first, then `user`, both `file: 'strg04m-00189.lmp'`, `intended: 'm'` (player first in the array) | `applyIntent([player, user], [{ file: 'strg04m-00189', code: 'o' }])` | user's `intended` is `'o'`; player's `intended` is `'m'` (from its file name); `warnings` `[]`. | GREEN guard |

## Files

- Edit: none. Both suites get one new `describe` block. No new helper, no fixture file. No import change in
  `category-run.test.mjs` (`readFileSync`, `readJson`, `lsSorted`, `snapshot`, `only`, `sameFiles`, `ATTEMPT`, `FINISH` are
  already imported or defined; `ATTEMPT` and `FINISH` are module-level at lines ~119-130). `category.test.mjs`: `row`,
  `applyIntent` already imported.
- Not touched: anything under `scripts/`, the user's data, the dsda-doom folder.

## Expected RED

- R4: `attempts.csv` bytes differ, or the user's row is missing: `rowOf(attempts.csv, 'strg04m-00100.lmp')` is `undefined`
  after the player's retrace (`byFile.delete` in `writeMap`). The trace `attempts/strg04m-00100.csv.gz` is removed by the
  user's attempt-trace logic only if the row is removed, so its check may also fail.
- R6: user's `intended` is `'o'`, expected `'m'`. `run.json` of the user's folder then says `"intended": "o"`.
- P1: `applyIntent` returns `'o'` for the user's row, expected `'m'`. Verified on the repo code (no warning).
- R1, R2, R3, R5, P2, P3: GREEN now (the code already keys by owner). They pin the behaviour so the AC8 and AC11 changes
  do not break it.

## Interfaces assumed

None new. `processDemos(paths, { retrace, maps })` and `applyIntent(index, intentRows)` as today. Outcome fields used:
`status`, `run`, `warnings`. Index columns: `file`, `owner`, `intended`, `sha1`. `run.json` key: `intended`.

## Commands

- Red check: `node --test test/unit/category-run.test.mjs` (expect R4 and R6 to fail, the rest to pass).
- Red check: `node --test test/unit/category.test.mjs` (expect P1 to fail, P2 and P3 to pass).
- Full: `npm test` after GREEN (baseline on the current tree: `category-run.test.mjs` and `category.test.mjs` 326/326 pass).

## Choices for the user

1. R4 (the user's `attempts.csv` row is removed when a player's same-named demo is replayed or retraced). Keep it in AC7 with
   a minimal fix (key `byFile` and the `rows` lookup in `writeMap` by `identityOf`), or move it to AC8, where
   `attempts-<player>.csv` removes the shared file. The plan keeps it in AC7 because a retrace is this AC's subject.
2. P1/R6 (an owner-qualified intent line hits the user's row). The minimal AC7 fix is to skip owner-qualified lines for
   the user's rows and warn (e.g. `owner-qualified intent lines are not applied yet: someplayer/strg04m-00189`). AC11
   then applies them to the player's row. Alternative: skip silently until AC11. The plan assumes a warning.
