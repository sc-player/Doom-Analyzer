# AC5 code plan: A player's demo is replayed and indexed under its owner

Production files: `scripts/lib/category.mjs`, `scripts/lib/category-run.mjs`, plus one caller in `scripts/query.mjs`.
No test file is changed. The user's names (run folder, run.json, attempts file) must not change: every new piece is
gated on a non-empty owner.

## Changes

### 1. `scripts/lib/category.mjs`

**`runFolderName(time, stemOrFile, owner = '')`** (replaces line ~373)
```js
export function runFolderName(time, stemOrFile, owner = '') {
  const [m, s] = String(time).split(':');
  if (owner && !/^[a-z0-9-]+$/.test(owner)) throw new Error(`owner ${owner} is not [a-z0-9-]+`);
  return `${owner ? `${owner}_` : ''}${m.padStart(2, '0')}${s.padStart(5, '0')}_${fileStem(stemOrFile)}`;
}
```
- The check uses the raw value (no lower-casing), so `Some_Player` throws. `''`, `undefined` (default) and `null` give no prefix.
- Comment above it: add "an owner (a player, [a-z0-9-]) goes first: `<owner>_<mmss.cc>_<stem>`".

**`runJson(row, play, opts)`** (line ~381)
- After building `out`: `if (row.owner) out.owner = row.owner;` (player runs only; user runs keep RUN_KEYS exactly).
- In the existing-file loop, skip `owner` too:
  `if (!RUN_KEYS.includes(k) && k !== 'number' && k !== 'owner') out[k] = ...`
  so the fresh owner is never overwritten by an old value.
- `RUN_KEYS` unchanged.

**`pickPb(index, view)`** (line ~429): `pb: \`runs/${runFolderName(best.time, best.file, best.owner)}\``.
Passing the owner keeps the path right when a player's run is the view's fastest. See choice A in the report: whether a
player's run should ever be the PB at all (`pickPb` does not filter owners today).

**`reportLine(outcome)`** (line ~485): the file part becomes
`${o.owner ? `${o.owner}/` : ''}${baseName(o.file)}`. User outcomes are unchanged (no owner, or `''`), so the existing
report-line tests stay as they are.

### 2. `scripts/lib/category-run.mjs`

**Step 4, `base`** (in `processDemos`, after `row` is built): `const base = { ...it.base, dir: g.dir, owner: row.owner };`
- Every outcome for a demo of the map gets `owner` (`''` for the user's). Outcomes from `inspect` (recording, error
  outside the folder) have no owner key; fine.

**`writeRun(dir, job, traceBuild)`**: `const folder = join(dir, 'runs', runFolderName(play.time, row.file, row.owner));`
- `row` is `job.row`, merged by `byKey`, so it has `owner`.

**Finished outcome** (step 6, `g.finished` loop): `run: \`runs/${runFolderName(play.time, row.file, row.owner)}\``.

**`syncRunIntents(dir, merged)`**: `runFolderName(r.time, r.file, r.owner)`. Without this, a player's row would read the
user's `run.json` and write the player's intent into it.

**Attempt traces, `writeMap`**: replace the `attTrace` / `attDetail` helpers with row-based ones:
```js
const attName = row => `${row.owner ? `${row.owner}_` : ''}${stemOf(row.file)}`;
const attTrace = row => join(attDir, `${attName(row)}.csv.gz`);
const attDetail = row => join(attDir, `${attName(row)}.detail.csv.gz`);
```
and pass `job.row` at every call (the write loop over `g.unfinished` and the cleanup loop over
`[...g.finished, ...g.unfinished.filter(...)]`). The user's file name stays `attempts/<stem>.csv.gz`.

**`removeStaleRuns(dir, g)`**: needed in AC5, not only AC7. Today the keep key is the bare stem, so after the change a
retraced player demo `someplayer/st04m602` would set keep `st04m602` and delete the user's folder `0610.17_st04m602`
(its stem matches and it differs from the kept name). Fix with a parse that gives an identity `owner/stem` from a
folder name:
```js
// folder name -> 'owner/stem' ('' owner for a user's folder); null for a name that is not a run folder
const RUN_NAME = /^(?:([a-z0-9-]+)_)?\d+\.\d{2}_(.+)$/;
const runKey = name => { const m = RUN_NAME.exec(name); return m ? `${m[1] ?? ''}/${m[2]}` : null; };
```
- keep: `keep.set(runKey(runFolderName('0:00.00', r.file, r.owner)), r.time ? runFolderName(r.time, r.file, r.owner) : null);`
- loop: `const key = runKey(name); if (key !== null && keep.has(key) && keep.get(key) !== name) rmSync(...)`.
- `'0:00.00'` pads to `0000.00`, which the regex accepts. For user names the key is `/<stem>`, the same stem match as
  before. Hyphen-only owners keep the parse exact; an owner with `_` is impossible (charset).
- Note: `RUN_NAME` is a module const in category-run.mjs (not exported).

### 3. `scripts/query.mjs` (line 129)
`const folder = join(dir, 'runs', runFolderName(r.time, r.file, r.owner));`
- Without it, `query` reads the user's folder (wrong `trace.csv`) for a player's row, because the query filter
  (`countsFor`) does not drop owner rows. One line; `r.owner` is `undefined` for index.csv files written before AC2,
  which the default `''` covers.

## Which RED tests turn green

`test/unit/category.test.mjs`, describe `runFolderName: a player's run folder (BL19 AC5)`:
- `runFolderName puts a player's name before the time`: change 1 (owner prefix).
- `runFolderName takes a hyphenated player name and lower-cases the stem`: change 1.
- `runFolderName refuses a player name outside [a-z0-9-]`: change 1 (throw).

`test/unit/category-run.test.mjs`, describe `processDemos: a player's demo is replayed and indexed under its owner (BL19 AC5)`:
- `replays the user's demo and a player's demo of the same file name`: `outcomes[1].run` (step 4 base not needed; the
  run key change 2 `run:` line).
- `names a player's run folder ... and gives its run.json the owner`: `writeRun` folder name + `runJson` owner.
- `leaves the user's run folder unchanged ...`: `writeRun` folder name (the player no longer writes into `0610.17_...`).
- `keeps a player's attempt trace under the owner's name ...`: `attName` in `writeMap`.
- `rerun of a user's demo and a player's demo replays nothing`: folder listing needs both folders (`writeRun`); the
  rerun path is the existing identity skip (no change).
- `names the owner in a player's outcome and in its report line`: `base.owner` + `reportLine`.

Guards (must stay green, unchanged): `RUN_KEYS` test, user `run.json` deepEqual test, all `reportLine` tests (user demos
only), `processDemos rerun ... replays nothing`, the retrace tests (keep key for user folders `/<stem>` is the same),
`pickPb` tests (user rows, owner `''` gives the same path).

## Risks
1. **User folder names and run.json change**: all changes are gated on `owner` (`''` gives the old string). `RUN_KEYS` is
   unchanged and `owner` is added to `out` only for players. Checked by the existing run.json deepEqual test.
2. **`owner` key from an old run.json overwriting the fresh value**: avoided by skipping `owner` in the existing-keys loop.
3. **`removeStaleRuns` deleting the user's folder on a player retrace**: avoided by the `owner/stem` keys (above). The
   retrace tests use user demos only, so the new key is checked by the existing test set, not a new one. A test for the
   player retrace belongs to AC7.
4. **`indexOf('_')` parse**: replaced by the regex; the old `slice(1)` logic is gone.
5. **Attempts.csv collision (interim, AC8)**: `writeMap` keys `attempts.csv` by `demoKey(file)`, so a player's unfinished
   row replaces the user's row of the same file name, and the reverse. Not changed in AC5 (the test plan does not assert
   `attempts.csv`); AC8 fixes it. Flagged in the report.
6. **`newPb` by file name**: `pbs` compares `demoKey(file)`, so a player's PB can flag the user's outcome of the same
   name as a new PB. Edge case, not tested; leave for the owner-aware PB work (choice A).
7. **`query.mjs` and `pb.json`**: covered by changes 1 and 3 above.

## Callers (all of `runFolderName`)
- `scripts/lib/category-run.mjs`: writeRun, removeStaleRuns (keep), syncRunIntents, processDemos finished outcome.
- `scripts/lib/category.mjs`: `pickPb` (pb path).
- `scripts/query.mjs:129`.
- Tests: all calls with two arguments keep working (default `owner = ''`).

## Order
1. `category.mjs`: `runFolderName` (owner param, throw). Run `node --test test/unit/category.test.mjs`: the 3 runFolderName tests green.
2. `category.mjs`: `runJson` (owner key, skip in existing loop), `pickPb`, `reportLine`. Run the same file and `category-run.test.mjs` (the runJson tests stay green).
3. `category-run.mjs`: `base.owner`, `writeRun`, finished `run:`, `syncRunIntents`. Run `category-run.test.mjs`:
   the folder, run.json, user-folder, and rerun tests should pass.
4. `category-run.mjs`: `attName`/`attTrace`/`attDetail` in `writeMap`. Run the attempt-trace test.
5. `category-run.mjs`: `runKey` and `removeStaleRuns`. Run the retrace tests (`category-run.test.mjs`, filter `retrace`).
6. `scripts/query.mjs:129`. Run `npm test` (unit, expect the same count plus the AC5 tests) and `npm run test:integration`
   (fixed demo list; the strg04 map output must not change for user demos).

## Choices for the user (see the report)
- A. A player's run as the PB: `pickPb` gets no owner filter here (only the path is fixed). Keep it that way until a
  later AC decides, or exclude owner rows from `pickPb` now?
- B. `attempts.csv` collision until AC8 (see Risk 5): acceptable as an interim state?
- C. The `query.mjs` line is outside `scripts/lib/`: include it in AC5 (recommended) or leave to AC8/AC10?
