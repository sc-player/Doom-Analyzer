# AC8 code plan: each player has its own attempts file and trace folder

Status: draft for approval. No production code written.

## Changes

### 1. `scripts/lib/category.mjs`: add `attemptsFile(owner)`
Export next to `attemptRow` (pure, no I/O).

```js
// The attempts file of an owner, relative to the map folder: 'attempts.csv' for the user, 'attempts/<owner>/attempts.csv'
// for a player. A bad owner is refused (the same charset as runFolderName).
export function attemptsFile(owner) {
  const o = str(owner);
  if (o === '') return 'attempts.csv';
  if (!/^[a-z0-9-]+$/.test(o)) throw new Error(`owner ${o} is not [a-z0-9-]+`);
  return `attempts/${o}/attempts.csv`;
}
```

Forward slashes on purpose: the test compares the string. Callers split on '/' before `join`.

Tests turned green: `attemptsFile names the user's file ...`, `attemptsFile refuses an owner that is not [a-z0-9-]+` (both in `test/unit/category.test.mjs`, describe 'attemptsFile (BL19 AC8)').

### 2. `scripts/lib/category-run.mjs`

**2a. processDemos step 6 (around line 373-375).** Stop dropping player attempts. Replace
`if (isUserRun(row)) g.attempts.push(attemptRow(row, summary));` and its comment with
`g.attempts.push({ owner: str(row.owner), row: attemptRow(row, summary) });`.
`g.attempts` becomes a list of `{ owner, row }`. The owner must be carried here because `attemptRow` emits only
ATTEMPT_COLUMNS, which have no owner column. Also update the `mapGroup` init comment if needed (the init stays `[]`).

**2b. writeMap: traces per owner (lines ~204-219).**
- `attDirOf(owner) = owner ? join(attDir, owner) : attDir`.
- `attName` becomes `stemOf(row.file)` only (no owner prefix). `attTrace` / `attDetail` use `attDirOf(row.owner)`.
- Before `writeFile` on a trace, `mkdirSync(attDirOf(job.row.owner), { recursive: true })`. The existing
  `mkdirSync(attDir)` line is replaced by this per-owner one.
- Removal loop (finished/retraced, and unfinished-not-kept) is unchanged in logic; it now resolves the owner's folder.
- Result: the user's traces stay `attempts/<stem>.csv.gz` and `attempts/<stem>.detail.csv.gz`, byte for byte as before.
  A player's go to `attempts/<owner>/<stem>.csv.gz` and `.detail.csv.gz`.

**2c. writeMap: attempts files per owner (lines ~221-234).** Replace the single `attPath` block with a loop:

```js
const owners = new Set(['', ...g.merged.map(r => str(r.owner)), ...g.newRows.map(r => str(r.owner))]);
for (const o of owners) {
  // the user's file always exists; a player's only when that player has an error-free row in the map index
  if (o !== '' && !g.merged.some(r => str(r.owner) === o && r.error === '')) continue;
  const path = join(dir, ...attemptsFile(o).split('/'));
  mkdirSync(dirname(path), { recursive: true });
  const key = r => `${o}/${demoKey(r.file)}`;   // the file has no owner column: the owner is the folder
  const byFile = new Map(readCsvFile(path).map(r => [key(r), r]));
  for (const r of g.newRows) if (str(r.owner) === o) byFile.delete(key(r));
  for (const a of g.attempts) if (a.owner === o) byFile.set(key(a.row), a.row);
  const rows = new Map(g.merged.filter(r => str(r.owner) === o).map(r => [key(r), r]));
  // (keyed/sort/intended logic as today, using rows and key())
  writeFile(path, toCsv(keyed.sort(recordedOrder).map(k => k.r), ATTEMPT_COLUMNS));
}
```

Notes:
- `key` uses `demoKey(file)`, not `identityOf`, because a player's attempts file has no owner column (`identityOf` of a read
  row would give owner ''). The user's key is `/<file>`, the same grouping as today.
- The gate `r.error === ''`: an index row with an error is not an attempt (the AC7 rule for player rows).
- For the user (`o === ''`), this is the current code with the same inputs, so the output is identical.
- The `recordedOrder` sort and the `intended` override stay as they are. Use `rows.get(key(r))`.
- `dirname` needs importing from `node:path`, if not already imported.
- Only owners already in `g.merged` or this batch are written. A player with no error-free rows keeps any old file untouched.

**2d. `removeStaleRuns`, `syncRunIntents`, run folders, `pickPb`, `progressRows`:** no change (AC5 to AC7 already owner-aware).

### 3. Imports
`category-run.mjs` imports `attemptsFile` from `./category.mjs` (add to the existing import list at line 16), `demoKey`
(already imported), `str` (check it is imported; the file uses `str(...)` already at line 288 area, so it is), and `dirname`
from `node:path` (check).

## Which RED tests each change turns green

`test/unit/category.test.mjs` (describe 'attemptsFile (BL19 AC8)'): 2 tests. Change 1.

`test/unit/category-run.test.mjs` (describe "processDemos: a player's attempts go to their own file and trace folder (BL19 AC8)"):
- writes a player's attempt past the cutoff to attempts/<player>/attempts.csv, not to attempts.csv: 2a, 2c.
- short unfinished demo: a row in the player's file, no trace folder files (`lsSorted(playerDir) == ['attempts.csv']`): 2a, 2b (no trace kept), 2c.
- keeps the trace in attempts/<player>/<stem>.csv.gz and .detail.csv.gz, no `someplayer_` prefix: 2b.
- user's and player's attempt of the same file name in separate files and traces: 2b, 2c (key by owner).
- player with only finished runs gets a file holding its header: 2c gate passes because the finished F189 row is error-free.
- rerun replays nothing and keeps bytes: 2b, 2c (writeFile skips unchanged bytes).
- retrace rewrites only the player's file and trace: 2c, 2b (other folders untouched).
- retrace that finishes drops the player's row and trace, keeps the user's: 2c (newRows delete per owner), 2b (removal).
- user's attempts.csv bytes unchanged when a player's attempt is added: 2c (`o === ''` path unchanged).

## Risks

- **User's pinned tests and files.** The user's branch is the same code path with the same inputs. Pinned: the user's
  `attempts.csv` format (no owner column, `ATTEMPT_COLUMNS` untouched), the user's `attempts/<stem>.csv.gz` names, and the
  user's run folders. The regression test "an old incomplete demo ..." (line 1744+) reads `join(md, 'attempts.csv')`: still
  the user's file, still right.
- **Identity in the player file.** Rows read from `attempts/<owner>/attempts.csv` have no owner. Keying by `identityOf` would
  collide with the user's rows. Plan keys by owner folder plus `demoKey`, inside the loop only.
- **`g.attempts` shape change.** It becomes `{owner, row}`. Only `writeMap` reads it (checked: no other caller in `scripts/`
  uses `g.attempts`). Check with a grep on `attempts` in `category-run.mjs` before the change.
- **Existing player trace files at `attempts/<owner>_<stem>.csv.gz`** from the earlier AC7 build (if any were written in a
  real run) are left behind, not moved or deleted. Risk is only for data written before this AC; the user's data folder
  `data/runs/strg/strg04` may have some. Suggest a one-off cleanup or a note, not in this AC (see choice below).
- **Stale player file** for a player whose error-free rows vanish: left untouched by the gate. Harmless; mention in the choice.
- **Windows paths:** `attemptsFile` returns forward slashes; always `split('/')` before `join`. Tests compare the string form.
- **Directory creation:** `writeFile` does not create directories, so `mkdirSync` for `attempts/<owner>/` must happen before
  each write, including the trace folder.

## Order

1. Add `attemptsFile` to `category.mjs`. Run `node --test test/unit/category.test.mjs`: the 2 attemptsFile tests pass.
2. Change `g.attempts` push in processDemos step 6 to `{owner, row}`. Run `node --test test/unit/category-run.test.mjs`:
   expect the user's tests to still pass (the push is only read in step 3).
3. Change writeMap traces to per-owner folders (2b). Run the category-run file. Expected green: the trace test, the
   short-demo test.
4. Change writeMap attempts files to the per-owner loop (2c). Run the file: all AC8 tests should pass.
5. Run `npm test` (full unit suite) and `npm run test:integration`. The integration tests use the real strg04 map and must
   keep the user's files unchanged (the 22-query check is unaffected).
6. Refactor if needed (e.g. one helper for the owner's paths). Keep the test file unchanged.

## Choices for the user

1. **Old player trace files** from before this AC (`attempts/<owner>_<stem>.csv.gz`): leave them, or delete them in a one-off step?
2. **Player file after its error-free rows vanish**: leave the old file (current plan) or remove it?
