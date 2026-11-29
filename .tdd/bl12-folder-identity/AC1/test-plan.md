# BL12 batches 1-2 test plan (AC1-AC7): intent from the name, the name is the identifier

Covers AC1-AC2 (`intendedCode`), AC3 (run folder from the name as written), AC4 (any name indexed, intent `?`),
AC5 (unknown intent counted nowhere), AC6 (no `number`, recording-time order, PB ties), AC7 (index keyed by file).
One plan for both batches; the user commits batches 1-2 as one commit, so RED/GREEN may span ACs. Baseline before
this work: `npm test` = 666 pass, 0 fail.

Batch 3 (AC8-AC11) is not covered: `resolveMap`, `mapDemos`, the file-name fallback in `inspect` and the
`Success/` listing stay as they are, and their tests are unchanged here.

## Interfaces assumed (contract for the code planner)

All in `scripts/lib/category.mjs` unless noted.

### Tables
```js
INDEX_COLUMNS   = ['file', 'intended', 'source', 'sha1', 'recorded', 'tics', 'finished', 'time', 'timeTics',
                   'kills', 'items', 'secrets', 'category', 'satisfied', 'error'];          // AC4 (no number)
ATTEMPT_COLUMNS = ['file', 'intended', 'sha1', 'endTic', 'endTime', 'endSector', 'health', 'cause',
                   'kills', 'items', 'secrets'];                                           // AC6
RUN_KEYS        = ['source', 'file', 'intended', 'sha1', 'recorded', 'time', 'timeTics', 'kills', 'items',
                   'secrets', 'category', 'satisfied', 'analysis', 'port', 'traceBuild', 'tags'];  // AC6
```
`CATEGORY_KEYS`, `PROGRESS_COLUMNS` and `CODE_ORDER` are unchanged.

### `intendedCode(name)` (new export, AC1-AC2)
- `name`: a file name, stem or path (`/` or `\`). Take the base name, strip `.lmp` (any case), lower-case it, and keep
  the part before the first `-` (the whole name when there is none).
- The map number is the last two digits (`\d\d`) or ExMy (`e\dm\d`) followed only by letters up to the end of that
  part. Those letters are the code. Rule: `/(?:\d\d|e\dm\d)([a-z]*)$/` on the part.
- Returns the code when it is a key of `CATEGORIES` (`''` = UV Speed), else `null`. That covers no match, letters that
  are not a code (`xyz`), type modifiers (`x`, `mx`) and the legacy `col`. There is no `30uv` special case:
  `demoCategory` in `demo.mjs` keeps its own for triage.

### Unknown intent
- In data (index rows, `demoTarget`, attempt rows, outcomes) an unknown intent is the string `'?'`.
  `'?'` is never a view: `mapViews` never lists it, `viewOf('?')`/`loadView(..., '?')` is never called, it never counts
  in a view's `attempts` and is never in `attemptCutoff`'s "intended for the view".

### `runFolderName(time, stemOrFile)` (AC3)
- Returns `'<mmss.cc>_<stem>'`. The time padding is unchanged. The stem is the base name with `.lmp` (any case) stripped,
  lower case. The `-00000` rule is gone: `strg04m.lmp` gives `0610.17_strg04m`, and `my run.lmp` gives
  `0610.17_my run` (spaces kept).
- The internal `fileStem` follows the same rule, so `demoTarget(...).stem` is `'strg04m'` for `strg04m.lmp`.

### `demoTarget(fileName, buf, registry)` (AC4)
- Success: `{ wad, mapFolder, map, intended, stem, dir }`. There is no `number` key.
  `intended = intendedCode(file) ?? '?'`.
- The file name never causes an error: `no demo number in file name` and `unsupported category in file name` are gone.
  The other errors (version, truncated, no footer, no WAD, unknown WAD with `retry: true`) are unchanged.

### `indexRow({ path, buf, mtime })` (AC4)
- Keys = `INDEX_COLUMNS`. `intended = intendedCode(file) ?? '?'`. `error` comes from `parseDemo` only (no name errors).
  `file` stays as written.

### `mergeIndex(index, newRows)` (AC6, AC7)
- One row per **file**. The identity is the lower-case base name, so `a.lmp` and `A.LMP` are the same demo. An existing
  row wins, and so does the first row among new rows with the same file. Rows with the same SHA1 but different files
  are all kept.
- Sort: `recorded` (ISO string, so string comparison works), then `file` (plain code-unit `<` comparison, like the
  current `faster`). Intended code and source no longer affect the order. Inputs are not mutated.
- `newDemos` is removed (no caller in `scripts/`).

### `pickPb(index, view)` / `faster` (AC6)
- Tie order: `timeTics` (numeric), then `recorded` (earlier wins), then `file`. This also applies to `progressRows`'
  `bestTime`/`pbSoFar`.
- Returns `{ pb, file, sha1, time, timeTics }` in that key order (no `number`), or `{ pb: null }`.

### `attemptRow(row, summary)` (AC6)
- Keys = `ATTEMPT_COLUMNS` (no `number`).

### `runJson(row, play, opts)` (AC6)
- Keys `RUN_KEYS`, then the existing file's user keys. A legacy `number` key in `existing` is **dropped**: it was a
  standard key, not a user key. Without this, old run.json files would keep `number` as a user key.

### `reportLine(outcome)` (AC5)
- `attempt` with `intended === '?'`: the current text plus `'  (intended unknown: not counted)'`.
  `attempt` with any other or a missing `intended` is unchanged.
- `finished` with `intended === '?'`: the note is `'  (intended unknown, counts as <X>)'`. X uses the same wording as
  today: the lettered codes joined with `', '`, else `speed only` when only `''` counts, else `nothing`. The note is
  printed even when `counts` is missing or empty (`nothing`), and `NEW PB` follows it as today. A known intent is
  unchanged.

### `processDemos` (scripts/lib/category-run.mjs)
- AC4: a readable demo with any file name is placed by `demoTarget` and replayed. Nothing falls back to `resolveMap`
  because of the name. The fallback stays only for demos `demoTarget` cannot read (until AC9).
- AC5: an unfinished demo with intent `'?'` always gets `status: 'attempt'`, whatever its length (there is no
  cutoff). It still gets an attempts.csv row. **Every `attempt` outcome carries `intended`** (the row's intended code).
  Finished outcomes already carry `intended` and `counts`.
- AC6: index.csv rows come from `mergeIndex`. attempts.csv rows are ordered by the `recorded` of their index row (looked
  up by file in the merged index), then by `file`. attempts.csv has no `recorded` column.
- AC7: step 4's seen-set maps the file identity to its SHA1. It starts from index.csv and grows with each row accepted
  in this batch:
  - same file, same SHA1: `{ status: 'indexed', failed: false }`, as today;
  - same file, different SHA1: `{ status: 'error', failed: false, message: 'changed since it was indexed' }`. No row is
    added or changed and nothing is replayed;
  - a new file is processed normally, even when its SHA1 is already indexed under another name.
  - attempts.csv merge (writeMap) is keyed by file, not SHA1, so two names with the same bytes keep two attempt rows.
  - Recommended, not tested: compute newPb by file (`after.file !== before.file`, hits by `row.file`), because two
    names can share a SHA1.

## Cases

Helpers referenced below already exist unless marked NEW. In `category.test.mjs`: `demo()`, `REG`, `row()`, `fin()`,
`unf()`, `STRG04M`, `E1M1_TARGET`, `COLUMNS`. In `category-run.test.mjs`: `setup`, `useFake`, `run`, `demoBuf`,
`FINISH`, `ATTEMPT`, `readCsv`, `pbJson`, `progress`, `lsSorted`, `mapDir`, `day`, `T0`, `HOUR`.

### AC1: intended code, two-digit map number (category.test.mjs, NEW describe `intendedCode (BL12 AC1-AC2)`)

| Test | Setup | Action | Assertion |
|---|---|---|---|
| `intendedCode reads the letters after a two-digit map number` | names `strg04m-00189`, `anything04os-x`, `strg04-0257` | `intendedCode(n)` | `'m'`, `'os'`, `''` |
| `intendedCode reads a name without '-' to its end` | `strg04m`, `strg04` | `intendedCode` | `'m'`, `''` |
| `intendedCode accepts every DSDA code, including str` | `strg04str-1`, `strg04p-1`, `strg04s-1` | `intendedCode` | `'str'`, `'p'`, `'s'` |

### AC2: ExMy, case, unknown (same describe)

| Test | Setup | Action | Assertion |
|---|---|---|---|
| `intendedCode reads the letters after an ExMy map` | `doome1m1m-3`, `doome1m1-3` | `intendedCode` | `'m'`, `''` |
| `intendedCode ignores case, the .lmp extension and the folder` | `STRG04OS-1.lmp`, `C:\\demos\\strg\\strg04\\STRG04OS-1.LMP`, `demos/strg/strg04/strg04os-1.lmp` | `intendedCode` | `'os'` each |
| `intendedCode returns null for a name without a map number` | `mydemo`, `mydemo.lmp`, `x-strg04m` (map number after the first '-') | `intendedCode` | `null` each (`strictEqual`) |
| `intendedCode returns null for letters that are not a DSDA code` | `strg04xyz-1`, `strg04x-1`, `strg04mx-1`, `strg04col-1` | `intendedCode` | `null` each |
| `intendedCode returns null when digits follow the letters` | `strg04m2-1` | `intendedCode` | `null` |

### AC3: run folder from the name as written (category.test.mjs, `runFolderName / runJson` describe)

| Test | Setup | Action | Assertion |
|---|---|---|---|
| `runFolderName uses the name as written, lower case, without a number` (replaces `runFolderName of a demo without a number uses <name>-00000`) | — | `runFolderName('6:10.17', x)` for `strg04m-00189.lmp`, `C:\\x\\STRG04M.lmp`, `my run.lmp` | `0610.17_strg04m-00189`, `0610.17_strg04m`, `0610.17_my run` |

Existing tests rewritten under AC3 (after the rewrite they also need AC4/AC6's removal of `number`):
- category.test.mjs `demoTarget numbers a demo without a number 0` becomes `demoTarget keeps the stem of a demo without
  a number`. `strg04m.lmp` gives `{ ...STRG04M, stem: 'strg04m' }` and `strg04.lmp` gives
  `{ ...STRG04M, intended: '', stem: 'strg04' }` (STRG04M has no `number`, AC4).
- category.test.mjs `pickPb names the run folder of a demo without a number`: `pb.pb === 'runs/0610.17_strg04m'`,
  `pb.file === 'strg04m.lmp'`, and the `pb.number` assert is removed.
- category-run.test.mjs `processDemos names the run of a demo without a number <name>-00000` becomes `processDemos
  names the run of a demo without a number after its name`. Runs = `['0610.17_strg04m']`, the index row has no
  `number` key (`!('number' in rows[0])`), `pb.pb === 'runs/0610.17_strg04m'` with no `number` key, and
  `outcomes[0].run === 'runs/0610.17_strg04m'`.

### AC4: any file name is indexed, intent from `intendedCode` (category.test.mjs)

| Test | Setup | Action | Assertion |
|---|---|---|---|
| `INDEX_COLUMNS lists the index.csv columns in order` (existing; `COLUMNS` constant loses `number`) | — | — | `INDEX_COLUMNS` deep-equals the 15 columns above |
| `indexRow indexes any file name with the intent from intendedCode` (NEW) | `B = demo({ tics: 400 })` | `indexRow` for paths `strg/strg04/strg04m-00189.lmp`, `strg/strg04/mydemo.lmp`, `strg/strg04/strg04x-1.lmp` | intended `'m'`, `'?'`, `'?'`. Each `error === ''`, `Object.keys(r)` deep-equals `INDEX_COLUMNS`, and there is no `number` key |
| `demoTarget places a demo whatever its name, with unknown intent '?'` (NEW, replaces the three reject-name tests) | `demo()` | `demoTarget(n, buf, REG)` for `mydemo.lmp`, `strg04x-1.lmp`, `strg04zz-00001.lmp`, `strg04mx-00001.lmp`, `strg04col-00001.lmp` | each deep-equals `{ ...STRG04M, intended: '?', stem: <lower-case stem> }` (no `error`, no `number`) |
| `demoTarget places a numbered name without digits after '-'` (NEW, replaces `rejects a file name without a demo number`) | `demo()` | `demoTarget('strg04m-final.lmp', ...)` | `{ ...STRG04M, stem: 'strg04m-final' }` |
| `indexRow takes the intent of a non-numbered name` (replaces `indexRow flags a file name without a demo number` and `indexRow numbers a demo without a number 0`) | `B` | `indexRow` for `strg04m-final.lmp`, `strg/strg04/strg04m.lmp` | intended `'m'` both, `error ''`, no `number` key |
| `indexRow gives the legacy col code unknown intent and no error` (replaces `indexRow flags an unsupported category code`) | `B` | `indexRow({ path: 'strg/strg04/strg04col-00001.lmp' })` | `intended === '?'`, `error === ''` |

### AC5: unknown intent is indexed, recorded and counted nowhere

category.test.mjs, `reportLine` describe:

| Test | Setup | Action | Assertion |
|---|---|---|---|
| `reportLine notes an attempt with unknown intent as not counted` | `o = { file: 'mydemo.lmp', status: 'attempt', endTime: '1:58.80', endSector: 412, health: 0, cause: 'death', intended: '?' }` | `reportLine(o)`, and with `intended: 'm'` | `'mydemo.lmp  attempt  ended 1:58.80  sector 412  hp 0  death  (intended unknown: not counted)'`. With `'m'` the line has no note |
| `reportLine names what a finish with unknown intent counts as` | `{ file: 'other.lmp', status: 'finished', time: '6:10.17', intended: '?' }` | with `counts ['', 'm'], newPb ['strg04', 'strg04m']`, then `counts ['']`, then `counts []` | `'other.lmp  finished 6:10.17  (intended unknown, counts as m)  NEW PB: strg04, strg04m'`, `'... (intended unknown, counts as speed only)'`, `'... (intended unknown, counts as nothing)'` |

category-run.test.mjs, NEW describe `processDemos: unknown intent (BL12 AC5)`:

| Test | Setup | Action | Assertion |
|---|---|---|---|
| `a demo with unknown intent is indexed and its attempt recorded but counted in no view` | `setup` with, in `strg/strg04/`: `mydemo.lmp` = `demoBuf({ tics: 5000 })`, `other.lmp` = `demoBuf({ tics: 400 })`, `strg04o-00001.lmp` = `demoBuf({ tics: 200 })`, `tiny.lmp` = `demoBuf({ tics: 20 })` (all mtime T0-HOUR). Fake: `mydemo` `ATTEMPT()`, `other` `FINISH()`, `strg04o-00001` `ATTEMPT()`, `tiny` `ATTEMPT({ lastTic: 19 })` | `run(ctx, [mydemo, other, strg04o-00001, tiny])` | (1) index.csv `(file, intended)` pairs sorted by file: `mydemo.lmp ?`, `other.lmp ?`, `strg04o-00001.lmp o`, `tiny.lmp ?`, all `error ''`. (2) attempts.csv files sorted = `['mydemo.lmp', 'strg04o-00001.lmp', 'tiny.lmp']`, intended `?`/`o`/`?`. (3) `outcomes.map(o => o.status)` = `['attempt', 'finished', 'attempt', 'attempt']`, `outcomes[0].intended === '?'`. (4) `outcomes.map(reportLine)` = `'mydemo.lmp  attempt  ended 0:11.43  sector 12  hp 0  death  (intended unknown: not counted)'`, `'other.lmp  finished 6:10.17  (intended unknown, counts as m)  NEW PB: strg04, strg04m'`, `'strg04o-00001.lmp  attempt  ended 0:11.43  sector 12  hp 0  death'`, `'tiny.lmp  attempt  ended 0:00.57  sector 12  hp 0  death  (intended unknown: not counted)'`. (5) `lsSorted(mapDir)` = `['attempts.csv', 'index.csv', 'runs', 'strg04', 'strg04m', 'strg04o']` (no `?` view). (6) `progress(strg04)` and `progress(strg04m)` each = `[day('1', '1', '1.000', '6:10.17', '6:10.17')]` (only `other`). `progress(strg04o)` = `[day('1', '0', '0.000', '', '')]`: the o cutoff is 25% of 200 = 50, not raised by mydemo's 5000 tics, so strg04o-00001 is an attempt (shown in (3)). (7) `pbJson(strg04m)` = `{ pb: 'runs/0610.17_other', file: 'other.lmp', sha1: <sha of other>, time: '6:10.17', timeTics: 12956 }`, and runs = `['0610.17_other']` |

Order is asserted sorted here on purpose: the recorded-time order belongs to AC6.

### AC6: no number anywhere, recording-time order

category.test.mjs:

| Test | Setup | Action | Assertion |
|---|---|---|---|
| `mergeIndex orders rows by recorded time, then file` (NEW) | rows: `a.lmp` intended `''`, recorded `2026-11-20T11:00:00.000Z`; `b.lmp` intended `m`, recorded `2026-11-20T10:00:00.000Z`; `c.lmp` intended `o`, recorded `2026-11-20T10:00:00.000Z` (distinct sha1); existing index = `[a]`, new rows = `[c, b]` | `mergeIndex([a], [c, b])` | files `['b.lmp', 'c.lmp', 'a.lmp']` |
| `pickPb breaks a tie of equal times by the earlier recorded run, then file` (NEW) | `fin` rows with `timeTics '12956'`: `z.lmp` recorded `...T10:00Z`, `a.lmp` recorded `...T11:00Z`; then two rows with equal recorded, files `b.lmp`/`a.lmp` | `pickPb(rows, { category: 'm' })` | first: `file === 'z.lmp'`. Second: `file === 'a.lmp'` |
| `pickPb returns no number` (fold into the existing `pickPb picks the fastest run counting for the view…`, renamed `pickPb picks the fastest run counting for the view`) | `PB_ROWS` | `pickPb(PB_ROWS, { category: 'm' })` | deep-equals `{ pb: 'runs/0610.17_strg04m-00189', file: 'strg04m-00189.lmp', sha1: 'sm189', time: '6:10.17', timeTics: 12956 }`, keys `['pb', 'file', 'sha1', 'time', 'timeTics']` (M189 vs M250 tie: equal `recorded ''`, file decides) |
| `runJson drops the old number key of an existing run.json` (NEW) | `R` (no number), `P`, `existing = EXISTING()` (has `number: 189`) | `runJson(R, P, { traceBuild: 't', existing })` | `!('number' in j)`, keys = `[...RUN_KEYS, 'rating', 'comment']` |
| `ATTEMPT_COLUMNS and RUN_KEYS contain no number` (in the existing `attemptRow builds…` and `runJson builds…` literals) | — | — | literals as in Interfaces |

category-run.test.mjs, NEW describe `processDemos: recording-time order (BL12 AC6)`:

| Test | Setup | Action | Assertion |
|---|---|---|---|
| `index.csv and attempts.csv are ordered by recorded time, then file, with no number column` | `b.lmp` `demoBuf({ tics: 400 })` mtime T0-2h, `a.lmp` `demoBuf({ tics: 401 })` mtime T0-1h, fake `ATTEMPT()` for both | `run` with `[a, b]`; then `put('c.lmp', demoBuf({ tics: 402 }), mtime T0-3h)`, fake c `ATTEMPT()`, `run([a, b, c])` | after run 1: index files `['b.lmp', 'a.lmp']`, attempts files `['b.lmp', 'a.lmp']`, `firstLine(index.csv) === INDEX_COLUMNS.join(',')` and contains no `number`, `firstLine(attempts.csv) === ATTEMPT_COLUMNS.join(',')` with no `number`. After run 2: index `['c.lmp', 'b.lmp', 'a.lmp']`, attempts `['c.lmp', 'b.lmp', 'a.lmp']` |

### AC7: index keyed by file

category.test.mjs (rewrites the `newDemos / mergeIndex (AC6)` describe; the BL11 label is kept):

| Test | Setup | Action | Assertion |
|---|---|---|---|
| `mergeIndex keeps one row per file and the existing row wins` (replaces `mergeIndex keeps one row per SHA1 and the existing row wins`) | index `[a.lmp sha 'x' finished 'false' recorded R1]`; new `[a.lmp sha 'y' finished 'true', b.lmp sha 'x', A.LMP sha 'z']` (recorded R2 > R1) | `mergeIndex(I, newRows)` | files `['a.lmp', 'b.lmp']`. The a row has sha `'x'` and `finished 'false'`. Both inputs are unchanged (structuredClone compare) |

category-run.test.mjs, NEW describe `processDemos: identity by file (BL12 AC7)`:

| Test | Setup | Action | Assertion |
|---|---|---|---|
| `a demo is identified by its file: same bytes indexed, new bytes an error, another name its own row` | `X = demoBuf({ tics: 400 })`, `Y = demoBuf({ tics: 401 })`. `a.lmp` = X in `strg/strg04/`. Fake `a.lmp` and `b.lmp` `ATTEMPT()`. Run 1 `[a]`, then `fake.clear()`, then the index row of a is saved. Then `b.lmp` = X in `strg/strg04/` (mtime T0-30min), and `a.lmp` = Y **outside the demo dir** (`<sb.root>/elsewhere/a.lmp`, mtime T0-HOUR), so batch 3 still places it on strg/strg04 | run 2 `[demo(a), outsideA, demo(b)]` | statuses `['indexed', 'error', 'attempt']`. `outcomes[1].message === 'changed since it was indexed'`, `outcomes[1].failed === false`, `res.failed === false`. `reportLine(outcomes[1]) === 'a.lmp  error: changed since it was indexed'`. `fake.launches().map(l => l.demo)` = `['b.lmp']`. index files sorted `['a.lmp', 'b.lmp']`, and a's row deep-equals the saved row. attempts.csv files sorted `['a.lmp', 'b.lmp']` |

## Existing tests that must change

`n/c` = no change to the test text, but it passes only after the named AC.

### test/unit/category.test.mjs
Top of file:
- Import list: drop `newDemos` (AC7) and add `intendedCode` (AC1).
- `STRG04M`, `E1M1_TARGET`: drop `number` (AC4).
- `COLUMNS`: drop `'number'` (AC4).
- `fin`/`unf` helpers: stop setting `number`; `n` still names the file and sha1 (AC6). Otherwise every row carries a
  stray `number` key.

`demoTarget (BL11 AC6)`:
- `places a PWAD demo…`, `reads only the base name…`, `uses the registry id…`, `ignores cosmetic PWADs`,
  `names E1M1 maps…`, `lower-cases the stem`: n/c, need AC4 (constants without number).
- `uses the IWAD id for an IWAD-only demo`: drop `number: 7` (AC4).
- `places a UV Speed demo…`: drop `number: 12` (AC4).
- `places every category of a map…`: drop `number: 7` (AC4).
- `numbers a demo without a number 0`: rewritten (AC3, see above).
- `rejects a category code outside the DSDA table`, `rejects a file name without a demo number`,
  `rejects the legacy col code`: removed. They are replaced by the AC4 tests `places a demo whatever its name…` and
  `places a numbered name without digits after '-'`.
- The version, truncated, no-footer, no-WAD and unknown-WAD tests: n/c.

`regression: category names kept upper case…`: n/c (`stem` stays `strg04m-00189`).

`indexRow / withReplay / mergeIndex (BL11 AC7)`:
- `INDEX_COLUMNS lists…`: n/c, needs AC4 (`COLUMNS` changed).
- `indexRow builds a row from a readable demo`: drop `number: '189'` (AC4).
- `indexRow records the file and intended code of every category`: drop both `number` asserts (AC4).
- `indexRow keeps the file name as written`: drop the `number` assert (AC4).
- `indexRow numbers a demo without a number 0`, `indexRow flags a file name without a demo number`: replaced by
  `indexRow takes the intent of a non-numbered name` (AC4).
- `indexRow flags an unsupported category code`: replaced by `indexRow gives the legacy col code unknown intent…`
  (AC4).
- `indexRow records the error of an unreadable demo`: drop the `number` assert (AC4).
- `withReplay …` (five tests): n/c.
- `mergeIndex keeps one map's categories and sorts by intended code, number, source`: removed. It is replaced by AC6's
  `mergeIndex orders rows by recorded time, then file`.

`newDemos / mergeIndex (AC6)`:
- `newDemos returns only unseen SHA1s…`, `newDemos keeps the first…`, `newDemos with an empty index…`: removed (AC7,
  `newDemos` removed).
- `index()` helper: drop `number`, give each row a `file` (`strg04m-00189.lmp`, `strg04m-00100.lmp`) (AC7).
- `mergeIndex keeps one row per SHA1 and the existing row wins`: replaced (AC7, see above).
- `mergeIndex sorts by number, then source`: removed (AC6 replacement above).
- `mergeIndex output survives a CSV round trip`: drop `number: '1'` from the new row and give it a `file`. Otherwise
  the stray key is lost in toCsv and the round-trip deepEqual fails (AC4).

`attemptSummary (AC8)`:
- `attemptRow builds an attempts.csv row of strings`: drop `number` from the input row, the expected row and the
  `ATTEMPT_COLUMNS` literal (AC6).
- `attempt rows of different intents with the same number stay distinct`: rename to `attempt rows of different
  intents stay distinct` and drop the `number` assert (AC6).

`runFolderName / runJson (BL11 AC8)`:
- `R`: drop `number`. `EXISTING()` keeps `number: 189` on purpose (the legacy key).
- `runFolderName of a demo without a number uses <name>-00000`: replaced (AC3).
- `runJson builds a new run.json in key order`: drop `number: 189` from the expected object and from the `RUN_KEYS`
  literal (AC6).
- `runJson replaces stale standard fields from the existing file`: replace `assert.equal(j.number, 189)` with
  `assert.ok(!('number' in j))` (AC6).
- `runJson replaces stale file, intended…` and `runJson keeps the user's tags and extra keys`: n/c. Their key-order
  asserts need AC6's legacy-number drop.

`countsFor / mapViews (BL11 AC10)`: n/c. The `row({ …, number: '3' })` overrides are harmless; drop them as cleanup.

`pickPb / attemptCutoff (BL11 AC11)`:
- `ERR`: drop `number` (cleanup).
- `pickPb picks the fastest…, ties to the lower number`: renamed, with the expected object without `number` (AC6).
- `the UV Speed view's PB may be a UV Max run`: drop `assert.equal(pb.number, 189)` (AC6).
- `an Other or NoMo run is never a UV Speed PB`: replace `pb.number, 79` with `pb.file, 'strg04-00079.lmp'` (AC6).
- `pickPb compares times as numbers`: `pb.number, 3` becomes `pb.file, 'strg04m-00003.lmp'` (AC6).
- `pickPb skips finished rows without a time`: `pb.number, 2` becomes `pb.file, 'strg04m-00002.lmp'` (AC6).
- `pickPb breaks a tie of equal numbers by file`: rename to `pickPb breaks a tie of equal recorded times by file`
  (n/c otherwise).
- `pickPb names the run folder of a demo without a number`: rewritten (AC3).
- Cutoff tests: n/c.

`progressRows`, `reportLine`, `satisfiedCategories`: n/c, plus the AC5 additions.

### test/unit/category-run.test.mjs
- Helpers: replace `numbers = p => readCsv(p).map(r => r.number)` with `files = p => readCsv(p).map(r => r.file)`.
  givenMap's `PB189`/`PB007` drop `number`.
- `processDemos writes one map-level index.csv…`: drop `number` from all four expected rows. The order stays the same:
  every row has REC, and the file order is the old intended/number order (AC4).
- `processDemos builds run folders…`: drop `number: 189` from the expected run.json (AC6).
- `processDemos traces every unfinished demo…`: drop `number` from both expected attempt rows (AC6).
- `processDemos writes every view's…` and `processDemos reports what each finish counts for…`: n/c, need the PB
  constants without number (AC6).
- `processDemos names the run of a demo without a number <name>-00000`: rewritten (AC3).
- `a faster run satisfying m and t…`: `PB200` drops `number`. The rows assert becomes
  `rows.map(r => r.file)` deep-equal `[S002, A100, F189, O007, F200]`, because F200 is recorded later (AC6), and
  `rows.filter(r => r.file !== F200)` deep-equals `oldRows`.
- `a run that missed its intended category…`: `find(r => r.number === '79')` becomes
  `find(r => r.file === 'strg04m-00079.lmp')`.
- `a finished run that counts for nothing…`: `r.number === '90'` becomes `r.file === 'strg04m-00090.lmp'`.
- `processDemos recomputes every view…`: the attempts assert becomes
  `att.map(r => [r.intended, r.file])` = `[['m', S002], ['m', A100], ['o', 'strg04o-00100.lmp']]` (AC6).
- `an existing category.json is used as written…`: `numbers(attempts)` becomes `files(attempts)` = `[S002, A100]`.
- `only the batch's final PB…`: `pbJson(...).number, 200` becomes `pbJson(...).file, F200`.
- `processDemos picks up the demo once its recording has finished`: `rows.map(r => r.number)` becomes `files` =
  `[R300]`.
- `processDemos indexes an unreadable demo with its error on the map named by its file`: drop `number` from `KEYS` and
  from both expected objects. The order is unchanged (same recorded; `'STRG04-00051.LMP' < 'strg04m-00050.lmp'` in
  code units). N51's intended stays `''` from `intendedCode` (AC4).
- `processDemos reports a failed replay…`: `numbers` becomes `files` = `[F189]`, and `find(r => r.number === '8')`
  becomes `find(r => r.file === X008)`.
- `processDemos: safety`, `rebuilds an existing run folder in place…`: n/c. `OLD_RUN` keeps `number: 189` on purpose,
  and the `[...RUN_KEYS, 'note']` assert needs AC6's legacy-number drop.
- `regression: an old incomplete demo…`: `numbers(index)` becomes `files` = `[F189]` and then `[F189, T301]`. The
  attempts assert `att.map(r => r.number)` becomes `files` = `[T301]`.
- `regression: STRG04M-… and strg04m-…`: `numbers` becomes `files` = `[U750, L751]` / `[L751]`. The order is unchanged.
- All other tests: n/c. `replays a demo once when the list repeats it under another path` still passes under AC7
  (same file, same SHA1 gives `indexed`).

### test/unit/category-cli.test.mjs
- Helper: `numbers` becomes `files`.
- `add prints one report line…`: `files(index)` = `[S002, A100, F189]` (same mtime, file order).
- `add exits 1 when a replay fails…`, `add exits 1 for a missing demo file…`: `files(index)` = `[F189]`.
- `LISTING_SOURCES` (used by `update <map>…` and `update of a category or an upper-case name…`) is reordered by file
  (all `T_OLD`): `['strg/strg04/strg04-00012.lmp', 'strg/strg04/strg04m-00189.lmp', 'strg/strg04/strg04m.lmp',
  'strg/strg04/strg04o-00003.lmp', 'strg/strg04/Success/strg04o/strg04o-00009.lmp']`. `strg04m-00189` comes before
  `strg04m.lmp` because `'-' < '.'` (AC6). `LISTING_STDOUT` and `LISTING_LAUNCHES` are unchanged. The Success copy of
  strg04-00012 has the same file and SHA1, so it stays `already indexed` under AC7.
- `update <map> processes every category's demos…`: `pb.json .number, 9` becomes
  `.file, 'strg04o-00009.lmp'` (AC6).

### test/integration/category.test.mjs (`npm run test:integration`)
- `00189's index row is finished 6:10.17…`: drop `number` from both sides of the index-row deepEqual (AC4) and of the
  run.json deepEqual (AC6). Nothing else in that file reads `number`. Its five demos have distinct names, so AC7
  changes nothing there.

## Files
- `test/unit/category.test.mjs`: new describe `intendedCode (BL12 AC1-AC2)`, plus the AC3-AC7 tests and rewrites listed
  above.
- `test/unit/category-run.test.mjs`: three new describes (`processDemos: unknown intent (BL12 AC5)`,
  `processDemos: recording-time order (BL12 AC6)`, `processDemos: identity by file (BL12 AC7)`), plus the rewrites. The
  existing `setup`/`put`/`useFake` helpers are enough. An outside-the-demo-dir file is written as in
  `records an absolute source for a demo outside the demo dir`.
- `test/unit/category-cli.test.mjs`, `test/integration/category.test.mjs`: the edits listed.
- No new helper files or fixtures.

## Expected RED (before the code; each test fails on its own)
- AC1/AC2 (all 8): `TypeError: intendedCode is not a function`. It is destructured from the module namespace, so the
  value is `undefined`.
- AC3 `runFolderName uses the name as written…`: assertion, expected `'0610.17_strg04m'`, got
  `'0610.17_strg04m-00000'`. Rewritten demoTarget/pickPb/processDemos tests: the same `-00000` mismatch.
- AC4:
  - `INDEX_COLUMNS…`: deepEqual fails (actual has `'number'` first).
  - `indexRow indexes any file name…`: for mydemo, expected intended `'?'`, got `''` (and error
    `'unsupported category in file name'`).
  - `demoTarget places a demo whatever its name…`: got `{ error: 'unsupported category in file name mydemo.lmp',
    retry: false }`.
  - `demoTarget places a numbered name without digits after '-'`: got `{ error: 'no demo number in file name …' }`.
  - `indexRow takes the intent of a non-numbered name`: error `'no demo number in file name'` is not `''`.
  - `indexRow gives the legacy col code…`: intended `''`, not `'?'`.
- AC5:
  - reportLine attempt: the actual line lacks `'  (intended unknown: not counted)'`.
  - reportLine finished: got `'(recorded as ?, counts as m)'`.
  - processDemos: mydemo/other/tiny end as `status 'error'` (demoTarget rejects the name and resolveMap finds no folder
    for `mydemo`), so the index-pairs assert fails first. With AC4 alone: tiny is `'short'`, attempt outcomes have no
    `intended`, and the report notes are missing.
- AC6:
  - mergeIndex order: got `['a.lmp', 'b.lmp', 'c.lmp']` (old intended-rank sort).
  - pickPb tie: expected `'z.lmp'`, got `'a.lmp'` (the old tie-break ignores `recorded`).
  - pickPb keys: `number` is present.
  - runJson legacy drop: `'number' in j` is true (kept as a user key once RUN_KEYS loses it), or `number: NaN` before.
  - processDemos order: before AC4, a/b/c are not indexed at all (name errors). With AC4 alone: index `['a.lmp',
    'b.lmp']` (the old sort falls back to source), attempts `['a.lmp', 'b.lmp']`, and the index header starts with
    `number`.
- AC7:
  - mergeIndex by file: length 3, not 2 (SHA1 dedup keeps `a.lmp` y and `A.LMP` z, and drops `b.lmp` x).
  - processDemos: statuses `['indexed', 'finished' | 'attempt', 'indexed']`. The changed a.lmp is replayed, and b.lmp
    is skipped as a known SHA1. Launches `['a.lmp']`, not `['b.lmp']`.
- Changed existing tests fail with `number`-key deepEqual mismatches or `undefined` lookups (`find(r => r.number …)`
  becomes `find(r => r.file …)`, which passes today; the rewrites are needed only once the column is gone). None of
  them fails for an unrelated reason.

## Ambiguities / decisions taken in this plan
1. `intendedCode` has no `30uv` special case and accepts only codes in `CATEGORIES`, so `col` is `null`. The ExMy rule
   uses single digits (`e\dm\d`).
2. Identity is the lower-case base name (`a.lmp` = `A.LMP`). The file order compares the name as written in code units
   (upper case sorts before lower case).
3. A legacy `number` in an existing run.json is dropped rather than kept as a user key. Needed for the unchanged
   safety test, and for AC22.
4. attempts.csv is ordered via the index's `recorded` (no new column).
5. Every attempt outcome carries `intended`. An unknown-intent unfinished demo is always `attempt`, never `short`.
6. `newDemos` is removed.
7. AC4 says "`fileNumber` removed", but `mapDemos` (kept until AC19, tests unchanged) still sorts by demo number
   (`includes an unnumbered <map><code>.lmp as number 0`, `lists files without a demo number last`). The code planner
   must keep that sort inside `mapDemos` (e.g. a local helper) until AC19.
8. AC7's "changed" check also applies inside one batch: a second file with the same identity and different bytes in the
   same list gets the same error. This is not tested; the plan's processDemos test puts the clash against the stored
   index.

## Decisions at approval (orchestrator, fast mode, 2026-11-29)
- 1-6 as proposed. `30uv` (the user's D2ALL UV-Max movie name) gets no special case here: movie runs are backlog BB2,
  which should handle intent for multi-map demos (noted there).
- PB detection in processDemos compares by file, not SHA1 (two names can share a SHA1): implement it; a test is welcome
  but not required.
