# AC6-AC12 test plan: map placement, map-level rows, views, PB/progress, resolveMap, reportLine

Covers AC6 (demo placed on its map), AC7 (index rows), AC8 (run folder + run.json), AC9 (attempt rows), AC10 (views,
countsFor), AC11 (pickPb / progressRows / per-view cutoff), AC12 (resolveMap, view category.json) and the finished
`reportLine` format that AC14 prints. All pure functions in `scripts/lib/category.mjs` (no fs, no clock, no env) plus
the `col` removal in `scripts/lib/demo.mjs` `demoCategory`. Build batch AC6-AC12 (see "Batch boundary" at the end).
Approval decisions used: feature-plan.md "Approval" 1-7 and the revised cutoff.

## Interfaces assumed (contract for the code planner)

All in `scripts/lib/category.mjs` unless noted. Codes: `''` = UV Speed, lettered codes = `CODE_ORDER`
(`m t str p f r o os n s`). "View code order" = `['', ...CODE_ORDER]`.

### Tables
```js
CATEGORIES        // as today minus `col` (11 entries: '' m f r t p n s o os str)
INDEX_COLUMNS = ['number', 'file', 'intended', 'source', 'sha1', 'recorded', 'tics', 'finished', 'time', 'timeTics',
  'kills', 'items', 'secrets', 'category', 'satisfied', 'error'];
ATTEMPT_COLUMNS = ['number', 'file', 'intended', 'sha1', 'endTic', 'endTime', 'endSector', 'health', 'cause',
  'kills', 'items', 'secrets'];
RUN_KEYS = ['source', 'file', 'intended', 'number', 'sha1', 'recorded', 'time', 'timeTics', 'kills', 'items',
  'secrets', 'category', 'satisfied', 'analysis', 'port', 'traceBuild', 'tags'];
CATEGORY_KEYS = ['name', 'wad', 'mapFolder', 'map', 'category', 'categoryName', 'skill', 'source', 'attemptMinTics'];
PROGRESS_COLUMNS  // unchanged
```
`pattern` leaves category.json (a view has no demo pattern; `update` lists the whole map folder, AC16).

### `scripts/lib/demo.mjs`
- `demoCategory`: `col` no longer accepted (`CATEGORY_RE` without `col`), so `map01col-00001.lmp` -> `null`.
  `demoNumber` is unchanged (triage still reports `null` for `strg04m.lmp`).

### Placement (AC6)
- `demoTarget(fileName, buf, registry)` -> `{ wad, mapFolder, map, intended, stem, number, dir }` or
  `{ error, retry }` (error cases and messages unchanged). `intended` = `demoCategory(file)` (must be a key of
  `CATEGORIES`, else `unsupported category in file name ...`); `stem` = base name without `.lmp`, lower case;
  `dir = '<wad>/<mapFolder>'`. `code` and `name` keys are gone.
- **Number rule** (category.mjs only, internal helper): `-<digits>.lmp` -> that number; a base name with no `-` at all
  (`strg04m.lmp`, `strg04.lmp`) -> `0`; anything else (`strg04m-final.lmp`) -> no number (error as today).
  The stem of an unnumbered file is its real stem (`strg04m`), giving run folder `<mmss.cc>_strg04m` (approval 5).
- `groupByMap(items)` -> `{ groups: [{ dir, demos }], errors }`: same algorithm as `groupByCategory` (first-seen order,
  items kept by reference), keyed by the map `dir`. `groupByCategory` is not referenced by these tests; it goes when
  category-run.mjs stops importing it (AC13).

### Index rows (AC7)
- `indexRow({ path, buf, mtime })`: adds `file` = base name as written (case kept), `intended` = `demoCategory(file)`,
  `number` per the number rule (`'0'` for unnumbered). If `demoCategory` is `null` (or not in `CATEGORIES`):
  `intended ''` and, when there is no other error, `error = 'unsupported category in file name'`.
  `satisfied ''`.
- `withReplay(row, play)`: as today, plus `satisfied` = finished ? `satisfiedCategories(play.analysis, play).join(';')`
  : `''` (`play` carries `kills`/`secrets` as `'<got>/<total>'`, which AC1's totals accept).
- `mergeIndex(index, newRows)`: SHA1 dedup unchanged; sort: rows with `number ''` last; else by intended in view code
  order, then number (numeric), then source.
- **No speed column** (decision): "counts for UV Speed" is derived from the dsda label (`category`) plus `satisfied`
  (feature plan: finished, label not `''`/`Other`, satisfied has none of `o os f r n s`). An analysis without a label
  makes a finished run count for nothing (same as `countsForSpeed(null)`).

### Run folder and run.json (AC8)
- `runFolderName(time, stemOrFile)` -> `'mmss.cc_<stem>'`: time padded as today; second argument may be a stem, a file
  name or a path (`/` or `\`); base name taken, `.lmp` (any case) stripped, lower case.
- `runJson(row, play, { traceBuild, port = '', existing })`: keys in RUN_KEYS order, then existing user keys (as
  today). `file` = row.file, `intended` = row.intended, `satisfied` = `row.satisfied.split(';').filter(Boolean)`
  (an array; `[]` for speed only), `analysis` = deep copy of `play.analysis`, or `null` when missing.

### Attempt rows (AC9)
- `attemptRow(row, summary)`: `number`, `file`, `intended`, `sha1` from the row (strings), the rest from summary.
  (Tracing every unfinished demo regardless of length is processDemos behaviour: AC13.)

### Views (AC10)
- `countsFor(row, code)` -> boolean. False unless `row.finished === 'true'`. `code ''`: label `row.category` not `''`
  and not `'Other'`, and `row.satisfied` contains none of `o os f r n s`. Lettered code: `row.satisfied.split(';')`
  includes it. A code outside view code order (`'col'`, `'zz'`) -> false.
- `mapViews(index)` -> codes in view code order, no duplicates: every `intended` of any row (error rows included)
  that is a view code + every satisfied code of finished rows + `''` if any row `countsFor(row, '')`. Unknown codes
  (legacy `col`) ignored. Does not mutate.

### PB, cutoff, progress (AC11)
`view` = a category.json object; only `view.category` (the code) and `view.attemptMinTics` are read.
- `pickPb(index, view)` -> `{ pb: null }` or `{ pb: 'runs/<runFolderName(time, file)>', file, number, sha1, time,
  timeTics }` (keys in that order; `number`, `timeTics` numbers). Candidates: `countsFor(r, view.category)`,
  `timeTics !== ''`, `error === ''`. Order: timeTics, then number, then file (string compare).
- `attemptCutoff(index, view)` -> integer tics (exported):
  - `typeof view.attemptMinTics === 'number'` -> used as written (0 allowed); `null`/absent -> automatic.
  - reference = the view's PB `timeTics` (pickPb) when it has one, else the largest `tics` of rows with
    `intended === view.category`, `error === ''`, `tics !== ''` (finished or not), else 0.
  - cutoff = `Math.min(350, Math.floor(reference * 0.25))` (350 = 10 s at 35 tics/s).
- `progressRows(index, view, { timeZone })`: counted rows = rows with `error === ''` and either
  `countsFor(r, code)` (a finish; any intent) or `intended === code` and (`finished === 'true'` or
  `tics >= attemptCutoff(index, view)`). Per local day as today; `finishes` = rows with `countsFor`; `bestTime` /
  `pbSoFar` from finishes (faster = timeTics, then number). The cutoff is computed once from the whole index.
- `isFinish` (label equality) is removed.

### Names and view category.json (AC12)
- `resolveMap(name, { folderExists })` -> `{ wad, mapFolder, map, code, dir: '<wad>/<mapFolder>' }` or `{ error }`.
  Lower-cases the name, uses `splitName` candidates in the existing order, `folderExists('<wad>/<mapFolder>')`
  (lower case) as today. Errors: no map number; unsupported code (`/category/`, includes `col`); no demo folder
  (message lists the tried paths).
- `defaultCategory({ wad, mapFolder, map, code })` -> view category.json in CATEGORY_KEYS order:
  `{ name: mapFolder + code, wad, mapFolder, map, category: code, categoryName, skill, source: '<wad>/<mapFolder>',
  attemptMinTics: null }` (`null` = automatic per-view cutoff; a number written by the user overrides). Extra input
  keys (a resolveMap result's `dir`) are ignored. Unsupported code -> `{ error }` (`/category/`). Names go through
  `resolveMap` (the string form of defaultCategory is not tested any more; AC13/AC16 switch the callers).
  The view folder is `<wad>/<mapFolder>/<name>`, so UV Speed = `strg/strg04/strg04` (approval 1).

### reportLine (finished outcome, used by AC14)
Finished outcome: `{ file, status: 'finished', time, intended, counts, newPb }`:
- `counts`: view codes the run counts for (`''` = speed), e.g. `['', 'm']`.
- `newPb`: view names where the run became the PB, printed in the given order (AC14 supplies them; suggested: the
  intended view first, then view code order, matching approval 2's `strg04m, strg04`). `[]`/absent -> nothing.
- Line: `<file>  finished <time>[  (recorded as <X>, counts as <Y>)][  NEW PB: <a>, <b>]`.
  The note appears only when `counts` is an array and the intended code is not in it. `<X>` = intended code, `speed`
  for `''`. `<Y>` = lettered codes of `counts` joined `', '`; if none: `speed only` when `counts` has `''`, else
  `nothing`.
- Other statuses unchanged.

## Files

- `test/unit/category.test.mjs` (extend and update). Destructure adds `groupByMap, countsFor, mapViews,
  attemptCutoff, resolveMap` (missing exports are `undefined`, no load error). Builders added near the top, after
  `row`:
  ```js
  const pad = n => String(n).padStart(5, '0');
  const fileOf = (intended, n) => `strg04${intended}-${pad(n)}.lmp`;
  // finished / unfinished map-level rows (all strings); sha1 's<intended><n>'
  const fin = ({ intended = 'm', n, ...over }) => row({ number: String(n), file: fileOf(intended, n), intended,
    source: `strg/strg04/${fileOf(intended, n)}`, sha1: `s${intended}${n}`, finished: 'true', category: 'UV Max',
    satisfied: 'm', tics: '13331', ...over });
  const unf = ({ intended = 'm', n, ...over }) => row({ number: String(n), file: fileOf(intended, n), intended,
    source: `strg/strg04/${fileOf(intended, n)}`, sha1: `s${intended}${n}`, finished: 'false', ...over });
  const FLAGS_189 = parseAnalysis(readFileSync(new URL('../fixtures/analysis-189.txt', import.meta.url), 'latin1'));
  ```
  (FLAGS_189 moves from the satisfiedCategories describe to module level; that describe keeps using it.)
  Constants replaced: `STRG04M` (target), `E1M1_TARGET`, `STRG04M_CATEGORY` (-> `STRG04M_VIEW`), `COLUMNS`, `KEYS`.
  The B-15 `categoryDemos` tests keep their own copy of the old constant, renamed `STRG04M_B15` (with `pattern`),
  until AC16 replaces categoryDemos.
- `test/unit/demo.test.mjs`: update `demoCategory accepts every DSDA category code` (line 674) and add one test.
- No new helper files or fixtures (uses `buildDemo`, `analysis-189.txt`).

## Cases

Constants:
```js
const STRG04M = { wad: 'strg', mapFolder: 'strg04', map: 'MAP04', intended: 'm', stem: 'strg04m-00189', number: 189,
  dir: 'strg/strg04' };
const E1M1_TARGET = { wad: 'e1pwad', mapFolder: 'e1pwade1m1', map: 'E1M1', intended: '', stem: 'e1pwade1m1-00012',
  number: 12, dir: 'e1pwad/e1pwade1m1' };
const STRG04M_VIEW = { name: 'strg04m', wad: 'strg', mapFolder: 'strg04', map: 'MAP04', category: 'm',
  categoryName: 'UV Max', skill: 4, source: 'strg/strg04', attemptMinTics: null };
```

### AC6 demoTarget / groupByMap (describe 'demoTarget (BL11 AC6)', 'groupByMap (BL11 AC6)')
| # | Test | Setup / action | Assertion |
|---|---|---|---|
| 1 | demoTarget places a PWAD demo on its map with its intended code (was "resolves ... category folder") | `demoTarget('strg04m-00189.lmp', demo(), REG)` | deepEqual `STRG04M` |
| 2 | demoTarget reads only the base name of a path (updated constant) | Windows and posix paths | deepEqual `STRG04M` |
| 3 | demoTarget uses the registry id, not the footer file name (updated constant) | STRG_v1 alias | deepEqual `STRG04M` |
| 4 | demoTarget ignores cosmetic PWADs (updated constant) | music.wad | deepEqual `STRG04M` |
| 5 | demoTarget names E1M1 maps <id>e1m1 (updated constant) | e1pwade1m1-00012 | deepEqual `E1M1_TARGET` |
| 6 | demoTarget uses the IWAD id for an IWAD-only demo (updated expected) | `doom201os-00007.lmp` | `{ wad:'doom2', mapFolder:'doom201', map:'MAP01', intended:'os', stem:'doom201os-00007', number:7, dir:'doom2/doom201' }` |
| 7 | demoTarget places a UV Speed demo with an empty intended code | `strg04-00012.lmp` | `{ ...STRG04M, intended:'', stem:'strg04-00012', number:12 }` |
| 8 | demoTarget places every category of a map in the same map dir | `strg04os-00007.lmp` | `{ ...STRG04M, intended:'os', stem:'strg04os-00007', number:7 }`; `dir === 'strg/strg04'` |
| 9 | demoTarget lower-cases the stem | `'STRG04M-00189.LMP'` | deepEqual `STRG04M` |
| 10 | demoTarget numbers a demo without a number 0 | `strg04m.lmp`; `strg04.lmp` | `{ ...STRG04M, stem:'strg04m', number:0 }`; `{ ...STRG04M, intended:'', stem:'strg04', number:0 }` |
| 11 | demoTarget rejects a file name without a demo number (updated: only `strg04m-final.lmp`) | | `/number/i`, retry false (guard) |
| 12 | demoTarget rejects the legacy col code | `strg04col-00001.lmp` | `r.error` matches `/category/i`; `retry === false`; no `dir` |
| - | unchanged guards: unsupported version, truncated, no footer, no WAD, unknown WAD retryable, code outside table (`strg04zz`, `strg04mx`) | | as today |
| 13 | regression: demoTarget kept the case of a registry id with capitals (updated) | `STRG` id | `wad 'strg'`, `mapFolder 'strg04'`, `intended 'm'`, `stem 'strg04m-00189'`, `dir 'strg/strg04'`, `!('name' in r)` |
| 14 | groupByMap puts every category of a map in one group | items `at('m',1), at('os',2), at('',3), at('m',4)` (see below) | one group, `dir 'strg/strg04'`, demo numbers `[1,2,3,4]`, `errors []` |
| 15 | groupByMap keeps maps apart in first-seen order | `at('m',1,'strg05'), at('',2), at('o',3,'strg05')` | dirs `['strg/strg05','strg/strg04']`, numbers `[[1,3],[2]]` |
| 16 | groupByMap returns errored demos separately | as the old test, new items | errors identical refs, not in groups |
| 17 | groupByMap keeps the items as given | | `groups[0].demos[0] === items[0]` |
| 18 | groupByMap of an empty list is empty | `[]` | `{ groups: [], errors: [] }` |

`at(intended, n, mapFolder = 'strg04') = { path: \`a/${mapFolder}${intended}-${pad(n)}.lmp\`, wad: 'strg', mapFolder,
map: 'MAP' + mapFolder.slice(4), intended, stem: \`${mapFolder}${intended}-${pad(n)}\`, number: n, dir: \`strg/${mapFolder}\` }`.
The old `describe('groupByCategory (AC2)')` is deleted (replaced by 14-18).

### AC7 index rows (describe 'indexRow / withReplay / mergeIndex (BL11 AC7)'; old AC5 describe updated in place)
B = `demo({ tics: 400 })`, mtime `2026-11-23T23:37:24.656Z`.
| # | Test | Setup / action | Assertion |
|---|---|---|---|
| 19 | INDEX_COLUMNS lists the index.csv columns in order (updated `COLUMNS`) | | deepEqual the new list |
| 20 | indexRow builds a row from a readable demo (updated) | `P = 'C:\\demos\\strg\\strg04\\strg04m-00189.lmp'` | deepEqual `row({ number:'189', file:'strg04m-00189.lmp', intended:'m', source:P, sha1, recorded, tics:'400' })`; keys = INDEX_COLUMNS |
| 21 | indexRow records the file and intended code of every category | `strg/strg04/strg04os-00007.lmp`; `strg/strg04/strg04-00012.lmp` | `file`, `intended 'os'`, `number '7'`; `intended ''`, `number '12'`; `error ''` both |
| 22 | indexRow keeps the file name as written | `C:\\demos\\STRG04M-00189.LMP` | `file 'STRG04M-00189.LMP'`, `intended 'm'`, `number '189'` |
| 23 | indexRow numbers a demo without a number 0 | `strg/strg04/strg04m.lmp` | `number '0'`, `file 'strg04m.lmp'`, `intended 'm'`, `error ''` |
| 24 | indexRow flags an unsupported category code | `strg/strg04/strg04col-00001.lmp` | `intended ''`; `error` matches `/category/i`; `number '1'` |
| - | guards kept: unreadable demo error, truncated demo, `strg04m-final.lmp` without number, `withReplay fills in a finished replay` (no analysis -> satisfied `''`), unfinished replay, both regression tests on unfinished category | | as today |
| 25 | withReplay records the satisfied code of a finished UV Max replay | base `indexRow(P)`; play = 189 result + `analysis: FLAGS_189` | `satisfied 'm'`, `category 'UV Max'`, `finished 'true'`; keys = INDEX_COLUMNS; input not mutated |
| 26 | withReplay joins several satisfied codes with ';' | analysis `{...FLAGS_189, tyson_weapons:1}`; and `{...FLAGS_189, nomonsters:1, category:'NoMo 100S'}` with `kills:'0/0', secrets:'3/3'` | `'m;t'`; `'o;os'` |
| 27 | withReplay leaves satisfied empty for an unfinished, an Other and a flagless replay | base `indexRow(P)`; (a) `finished:false`, analysis FLAGS_189, category 'UV Max'; (b) finished, analysis `{...FLAGS_189, turbo:1, category:'Other'}`, category 'Other'; (c) finished, analysis `null` | (a) `satisfied ''`, `category ''`; (b) `satisfied ''`, `category 'Other'`; (c) `satisfied ''` |
| 28 | mergeIndex keeps one map's categories and sorts by intended code, number, source | rows (distinct sha1): `fin({intended:'o',n:189,category:'NoMo',satisfied:'o'})`, `fin({n:189})`, `unf({intended:'',n:12})`, `unf({n:5})`, `unf({intended:'os',n:7})`, `unf({n:0, file:'strg04m.lmp'})`, `row({number:'', file:'strg04m-final.lmp', intended:'m', sha1:'zz', error:'no demo number in file name'})`; given shuffled | `merged.map(r => [r.intended, r.number])` = `[['','12'],['m','0'],['m','5'],['m','189'],['o','189'],['os','7'],['m','']]`; both 189 rows kept |
| - | guards kept: mergeIndex one row per SHA1, sorts by number then source (all intended `''`), CSV round trip | | as today |

### AC8 run folder and run.json (old AC9 describe updated in place)
`R = row({ number:'189', file:'strg04m-00189.lmp', intended:'m', source:'strg/strg04/strg04m-00189.lmp', sha1:'c0ffee',
recorded:'2026-11-23T23:37:24.656Z', tics:'13331', satisfied:'m' })`; `P` = old P + `analysis: FLAGS_189`.
| # | Test | Setup / action | Assertion |
|---|---|---|---|
| 29 | runFolderName pads the time and appends the file stem (replaces "pads minutes, seconds and number") | `('6:10.17','strg04m-00189')`, `('0:58.20','strg04-00007')` | `'0610.17_strg04m-00189'`, `'0058.20_strg04-00007'` |
| 30 | runFolderName takes a file name or path and lower-cases the stem (replaces "accepts the number as a string") | `'STRG04M-00189.LMP'`, `'strg/strg04/Success/strg04m/strg04m-00189.lmp'`, `'C:\\demos\\strg04m-00189.lmp'` | each `'0610.17_strg04m-00189'` |
| 31 | runFolderName of a demo without a number uses its stem | `('6:10.17','strg04m.lmp')` | `'0610.17_strg04m'` |
| 32 | runFolderName never truncates long times (replaces old) | `('61:02.03','strg04m-00005')` | `'6102.03_strg04m-00005'` |
| 33 | runJson builds a new run.json in key order (updated) | `runJson(R, P, { traceBuild:'run-trace abc1234', port:'dsda-doom 0.29.4' })` | deepEqual `{ source, file:'strg04m-00189.lmp', intended:'m', number:189, sha1:'c0ffee', recorded, time:'6:10.17', timeTics:12956, kills:'224/224', items:'43/114', secrets:'3/3', category:'UV Max', satisfied:['m'], analysis:FLAGS_189, port, traceBuild, tags:[] }`; keys = RUN_KEYS = the new list |
| 34 | runJson stores satisfied as a list, empty for speed only | `{...R, satisfied:'m;t'}`; `{...R, satisfied:''}` | `['m','t']`; `[]` |
| 35 | runJson stores null analysis when the replay had none | P without `analysis`; P with `analysis: null` | `j.analysis === null` both |
| 36 | runJson replaces stale file, intended, satisfied and analysis from the existing file | existing = EXISTING() + `{ file:'old.lmp', intended:'x', satisfied:['zz'], analysis:{ skill:1 } }` | fresh values; keys = `[...RUN_KEYS, 'rating', 'comment']` |
| 37 | runJson does not mutate its inputs (updated) | as today, P has analysis; then `j.analysis.skill = 9` | inputs deepEqual their clones; `P.analysis.skill === 4` |
| - | guards kept: keeps user's tags and extra keys; replaces stale standard fields; non-list tags / missing port | | as today |

### AC9 attempt rows (old AC8 describe)
| # | Test | Setup / action | Assertion |
|---|---|---|---|
| 38 | attemptRow builds an attempts.csv row of strings (updated) | `row({ number:'100', file:'strg04m-00100.lmp', intended:'m', sha1:'ab12', ... })`, DEATH_SUMMARY | deepEqual `{ number:'100', file:'strg04m-00100.lmp', intended:'m', sha1:'ab12', endTic:'499', endTime:'0:14.29', endSector:'412', health:'0', cause:'death', kills:'7', items:'3', secrets:'1' }`; keys and ATTEMPT_COLUMNS = new list; CSV round trip |
| 39 | attempt rows of different intents with the same number stay distinct | `unf({n:100})`, `unf({intended:'o',n:100})`, `unf({intended:'',n:100})` + DEATH_SUMMARY | files `strg04m-00100.lmp`, `strg04o-00100.lmp`, `strg04-00100.lmp`; intended `'m','o',''`; all number `'100'`; CSV round trip of the three |

### AC10 countsFor / mapViews (new describe 'countsFor / mapViews (BL11 AC10)')
`VIEW_CODES = ['', ...CODE_ORDER]`; "only X" means `VIEW_CODES.filter(c => countsFor(r, c))` deepEquals X.
| # | Test | Row | Assertion |
|---|---|---|---|
| 40 | a finished UV Max run counts for UV Speed, m and its other codes | `fin({n:189, satisfied:'m;t'})` | only `['', 'm', 't']` |
| 41 | an unfinished run counts for nothing | `unf({n:100})` | only `[]` |
| 42 | a run that missed its intended category counts for speed only | `fin({n:79, category:'UV Speed', satisfied:''})` | only `['']` |
| 43 | a Pacifist run counts for speed and p | `fin({intended:'p', n:3, category:'Pacifist', satisfied:'p'})` | only `['', 'p']` |
| 44 | NoMo and nightmare runs count for their codes, not for speed | `fin({intended:'o', n:7, category:'NoMo 100S', satisfied:'o;os'})`; `fin({intended:'', n:8, category:'NM 100S', satisfied:'n;s'})`; `fin({intended:'f', n:9, category:'UV Fast', satisfied:'f'})` | only `['o','os']`; only `['n','s']`; only `['f']` |
| 45 | an Other run counts for nothing | `fin({n:5, category:'Other', satisfied:''})` | only `[]` |
| 46 | a finished run without dsda-doom's label counts for nothing | `fin({n:6, category:'', satisfied:''})` | only `[]` |
| 47 | countsFor is false for a code that is not a view | `fin({n:189, satisfied:'m'})` | `countsFor(r,'col') === false`, `'zz'` false, `'mx'` false |
| 48 | mapViews lists every intended code and every satisfied code of finished runs in code order | `[unf({intended:'',n:1}), unf({n:2}), unf({intended:'o',n:3}), fin({n:4, satisfied:'m;t'}), fin({intended:'r',n:5, category:'Other', satisfied:''})]` | `['', 'm', 't', 'r', 'o']` |
| 49 | a finished run counting for speed creates the speed view | `[unf({n:1}), fin({n:2})]` | `['', 'm']` |
| 50 | no speed view without a speed intent or a run counting for speed | `[unf({intended:'o',n:1}), fin({intended:'o',n:2, category:'NoMo 100S', satisfied:'o;os'})]` | `['o','os']` |
| 51 | an Other run adds only its intended code | `[fin({intended:'f',n:1, category:'Other', satisfied:''})]` | `['f']` |
| 52 | mapViews of unfinished and error rows lists their intended codes only | `[]`; `[unf({n:1}), unf({intended:'os',n:2}), row({intended:'s', number:'3', sha1:'e3', error:'unsupported demo version 255'})]` | `[]`; `['m','os','s']` |
| 53 | mapViews ignores unknown codes and does not mutate the index | `[unf({n:1}), row({intended:'col', number:'2', sha1:'c2'})]`, clone kept | `['m']`; index deepEqual clone |

### AC11 pickPb / attemptCutoff / progressRows (old AC10, AC11 describes replaced)
PB_ROWS:
| id | row |
|---|---|
| S79 | `fin({intended:'', n:79, category:'UV Speed', satisfied:'', time:'5:00.00', timeTics:'10500'})` |
| M250 | `fin({n:250, time:'6:10.17', timeTics:'12956'})` |
| M189 | `fin({n:189, time:'6:10.17', timeTics:'12956'})` |
| M300 | `fin({n:300, time:'6:20.00', timeTics:'13300'})` |
| O7 | `fin({intended:'o', n:7, category:'NoMo', satisfied:'o', time:'2:00.00', timeTics:'4200'})` |
| X5 | `fin({n:5, category:'Other', satisfied:'', time:'1:00.00', timeTics:'2100'})` |
| OPEN | `unf({n:6, tics:'9000'})` |
| ERR | `row({number:'8', file:'strg04m-00008.lmp', intended:'m', sha1:'e8', error:'unsupported demo version 255'})` |

| # | Test | Action | Assertion |
|---|---|---|---|
| 54 | pickPb picks the fastest run counting for the view, ties to the lower number | `pickPb(PB_ROWS, { category:'m' })` | deepEqual `{ pb:'runs/0610.17_strg04m-00189', file:'strg04m-00189.lmp', number:189, sha1:'sm189', time:'6:10.17', timeTics:12956 }`; keys `['pb','file','number','sha1','time','timeTics']` |
| 55 | the UV Speed view's PB may be a UV Max run | `pickPb([fin({intended:'',n:80, category:'UV Speed', satisfied:'', time:'6:30.00', timeTics:'13650'}), M189], { category:'' })` | `number 189`, `file 'strg04m-00189.lmp'`, `pb 'runs/0610.17_strg04m-00189'` |
| 56 | an Other or NoMo run is never a UV Speed PB | `pickPb(PB_ROWS, { category:'' })`; `pickPb([X5, OPEN, ERR], { category:'' })`; same with `'m'`; `pickPb([], { category:'m' })` | `pb 'runs/0500.00_strg04-00079'`, `number 79` (X5 and O7 are faster); then `{ pb:null }` x3 |
| 57 | a NoMo run is the PB of its own views only | `pickPb(PB_ROWS, {category:'o'})`; `{category:'os'}` | `file 'strg04o-00007.lmp'`, `pb 'runs/0200.00_strg04o-00007'`; `{ pb:null }` |
| 58 | pickPb compares times as numbers (updated) | `[fin({n:2,time:'6:10.17',timeTics:'12956'}), fin({n:3,time:'4:45.69',timeTics:'9999'})]`, view m | `number 3`, `pb 'runs/0445.69_strg04m-00003'` |
| 59 | pickPb skips finished rows without a time (updated) | `[fin({n:1,time:'',timeTics:''}), fin({n:2,time:'6:20.00',timeTics:'13300'})]`, view m | `number 2` |
| 60 | pickPb breaks a tie of equal numbers by file | `[fin({n:189,time:'6:10.17',timeTics:'12956'}), fin({intended:'',n:189,category:'UV Speed',satisfied:'',time:'6:10.17',timeTics:'12956'})]`, view `''` | `file 'strg04-00189.lmp'` |
| 61 | pickPb names the run folder of a demo without a number | `[fin({n:0, file:'strg04m.lmp', time:'6:10.17', timeTics:'12956'})]`, view m | `pb 'runs/0610.17_strg04m'`, `number 0`, `file 'strg04m.lmp'` |
| 62 | the cutoff is 10 s when the view's PB is long | `attemptCutoff(PB_ROWS, {category:'m'})` | `350` |
| 63 | the cutoff is 25% of a short PB, rounded down | one `fin({n:1, time:'0:28.57', timeTics:T})` per T = 1000, 1001, 1403, 1404 | `250, 250, 350, 350` |
| 64 | the cutoff uses the view's PB even when another intent set it | `[fin({n:1, time:'0:28.57', timeTics:'1000'}), unf({intended:'', n:2, tics:'9000'})]`, view `''` | `250` |
| 65 | without a PB the cutoff is 25% of the longest demo intended for the view | `[unf({n:1,tics:'800'}), unf({n:2,tics:'400'}), unf({intended:'',n:3,tics:'9000'}), unf({n:4,tics:'9000', error:'no end marker (truncated?)'})]`, view m; then add `fin({n:5, category:'UV Speed', satisfied:'', tics:'1000', time:'0:28.00', timeTics:'980'})` | `200`; then `250` (a finished run that missed m is still a demo intended for m) |
| 66 | without a PB the cutoff is capped at 10 s | `[unf({n:1,tics:'5000'})]`, view m | `350` |
| 67 | a view with no PB and no intended demo has cutoff 0 | `([], {category:'t'})`; `([unf({n:1,tics:'5000'})], {category:'t'})` | `0`, `0` |
| 68 | an explicit attemptMinTics in category.json overrides the cutoff | PB_ROWS with `{category:'m', attemptMinTics:1000}`, `0`, `null` | `1000`, `0`, `350` |

Progress fixture `DAYS()` (view codes in the `intended` column; NY = America/New_York, UTC-5 in November):
| id | row | recorded (UTC) | NY day |
|---|---|---|---|
| a1 | `unf({n:1, tics:'400'})` | 2026-11-23T23:30:00Z | 23 |
| a2 | `fin({n:2, time:'6:30.00', timeTics:'13650'})` | 2026-11-24T01:00:00Z | 23 |
| a3 | `unf({n:3, tics:'200'})` | 2026-11-24T02:00:00Z | 23 |
| a4 | `unf({n:4, tics:'5000', error:'no end marker (truncated?)'})` | 2026-11-24T03:00:00Z | 23 |
| a5 | `unf({n:5, tics:'350'})` | 2026-11-24T04:59:59Z | 23 |
| a6 | `unf({intended:'', n:6, tics:'5000'})` | 2026-11-23T20:00:00Z | 23 |
| a7 | `fin({intended:'', n:7, time:'6:40.00', timeTics:'14000'})` (UV Max, satisfied m) | 2026-11-23T21:00:00Z | 23 |
| b1 | `unf({n:8, tics:'349'})` | 2026-11-24T05:00:00Z | 24 |
| b2 | `unf({n:9, tics:'5000'})` | 2026-11-24T15:00:00Z | 24 |
| b3 | `unf({n:10, tics:'1000'})` | 2026-11-24T16:00:00Z | 24 |
| b4 | `fin({n:11, category:'UV Speed', satisfied:'', time:'6:00.00', timeTics:'12600'})` | 2026-11-24T17:00:00Z | 24 |
| d1 | `unf({n:12, tics:'100'})` | 2026-11-25T17:00:00Z | 25 |
| d2 | `unf({intended:'o', n:13, tics:'5000'})` | 2026-11-25T18:00:00Z | 25 |
| c2 | `fin({n:14, time:'6:10.17', timeTics:'12956'})` | 2026-11-26T18:00:00Z | 26 |
| c3 | `fin({n:15, time:'6:20.00', timeTics:'13300'})` | 2026-11-26T19:00:00Z | 26 |
| c4 | `unf({n:16, tics:'800'})` | 2026-11-26T20:00:00Z | 26 |
| c5 | `fin({n:17, category:'Other', satisfied:'', tics:'2200', time:'1:00.00', timeTics:'2100'})` | 2026-11-26T21:00:00Z | 26 |
`SHUFFLED() = DAYS().reverse()`. m view PB = c2 (cutoff 350); speed view PB = b4 (cutoff 350); o view no PB, longest
o demo 5000 (cutoff 350).

| # | Test | Action | Assertion |
|---|---|---|---|
| 69 | progressRows counts demos intended for the view plus finishes of other intents | `progressRows(SHUFFLED(), {category:'m'}, {timeZone:NY})` | `[{date:'2026-11-23',attempts:'4',finishes:'2',finishRate:'0.500',bestTime:'6:30.00',pbSoFar:'6:30.00'}, {date:'2026-11-24',attempts:'3',finishes:'0',finishRate:'0.000',bestTime:'',pbSoFar:'6:30.00'}, {date:'2026-11-26',attempts:'4',finishes:'2',finishRate:'0.500',bestTime:'6:10.17',pbSoFar:'6:10.17'}]` (23: a1 a2 a5 a7; 24: b2 b3 b4; 26: c2 c3 c4 c5); keys = PROGRESS_COLUMNS = unchanged list |
| 70 | in the speed view a missed-intent run is a finish and m attempts are not counted | same, `{category:''}` | `[{'2026-11-23','3','2','0.667','6:30.00','6:30.00'}, {'2026-11-24','1','1','1.000','6:00.00','6:00.00'}, {'2026-11-26','2','2','1.000','6:10.17','6:00.00'}]` (23: a6 a7 a2; 24: b4; 26: c2 c3) |
| 71 | a view without a PB counts its own intended demos | same, `{category:'o'}` | `[{date:'2026-11-25',attempts:'1',finishes:'0',finishRate:'0.000',bestTime:'',pbSoFar:''}]` |
| 72 | without a PB the attempt cutoff is 25% of the longest intended demo; nothing countable gives no rows | `[unf({intended:'os',n:20,tics:'800',recorded:'2026-11-23T17:00:00.000Z'}), unf({intended:'os',n:21,tics:'200',recorded:'…T18:00…'}), unf({intended:'os',n:22,tics:'199',recorded:'…T19:00…'})]`, `{category:'os'}`, NY; then `progressRows([], {category:'m'})`; then `[a4, d2]` with view m | `[{date:'2026-11-23',attempts:'2',finishes:'0',finishRate:'0.000',bestTime:'',pbSoFar:''}]`; `[]`; `[]` |
| 73 | progressRows honours an explicit attemptMinTics (updated) | `SHUFFLED()`, `{category:'m', attemptMinTics:1000}`, NY | `[{'2026-11-23','2','2','1.000','6:30.00','6:30.00'}, {'2026-11-24','3','0','0.000','','6:30.00'}, {'2026-11-26','3','2','0.667','6:10.17','6:10.17'}]` |
| 74 | finished runs count whatever the cutoff (replaces "counts finished runs under the attempt minimum") | `[fin({n:1, tics:'200', time:'0:05.00', timeTics:'175', recorded:'2026-11-23T17:00:00.000Z'}), fin({n:2, category:'UV Speed', satisfied:'', tics:'100', time:'0:02.50', timeTics:'88', recorded:'2026-11-23T18:00:00.000Z'})]`, `{category:'m', attemptMinTics:1000}`, NY | `[{date:'2026-11-23',attempts:'2',finishes:'1',finishRate:'0.500',bestTime:'0:05.00',pbSoFar:'0:05.00'}]` |
| 75 | progressRows groups by the given time zone (updated) | `SHUFFLED()`, view m, `UTC` | day 23: attempts `'2'`, finishes `'1'` (a1, a7); day 24: attempts `'5'`, finishes `'1'` (a2 a5 b2 b3 b4) |
| 76 | progressRows defaults to the system time zone (updated args, guard) | view m | equals the explicit-zone result |
| 77 | progressRows output survives a CSV round trip (updated args, guard) | view m | round trip equal |

The rows in 69-77 by date in the expected arrays above are `{date, attempts, finishes, finishRate, bestTime, pbSoFar}`
written positionally for brevity; the test writes full objects.

### AC12 resolveMap / defaultCategory (old AC3 describe and its regression replaced)
| # | Test | Action | Assertion |
|---|---|---|---|
| 78 | resolveMap resolves a map name | `resolveMap('strg04', { folderExists: exists('strg/strg04') })` | deepEqual `{ wad:'strg', mapFolder:'strg04', map:'MAP04', code:'', dir:'strg/strg04' }` |
| 79 | resolveMap resolves a category name to its map | `'strg04m'` | same with `code:'m'` |
| 80 | regression: resolveMap must lower-case an upper-case name (from the B-15 R4 regression) | `'STRG04OS'`, recording stub | `code 'os'`, `dir 'strg/strg04'`; every `folderExists` call lower case |
| 81 | resolveMap resolves an E1M1 name | `'doome1m1m'`, `exists('doom/doome1m1')` | `{ wad:'doom', mapFolder:'doome1m1', map:'E1M1', code:'m', dir:'doom/doome1m1' }` |
| 82 | resolveMap splits a WAD id that ends in a digit | `'scythe201'`, `exists('scythe2/scythe201')` | `{ wad:'scythe2', mapFolder:'scythe201', map:'MAP01', code:'', dir:'scythe2/scythe201' }`; stub called with `'scythe2/scythe201'` |
| 83 | resolveMap refuses a name with no demo folder | `'strg05m'`, `exists()` | `error` string including `'strg/strg05'`; no `dir` key |
| 84 | resolveMap refuses a code outside the DSDA table, including col | `'strg04zz'`, `'strg04mx'`, `'strg04col'` with `exists('strg/strg04')` | each `error` matches `/category/i` |
| 85 | resolveMap refuses a name without a map number | `'strg'`, `''` | non-empty `error` string |
| 86 | defaultCategory builds a view's category.json (replaces "from a target") | `defaultCategory({ wad:'strg', mapFolder:'strg04', map:'MAP04', code:'m' })` | deepEqual `STRG04M_VIEW`; keys = CATEGORY_KEYS = new list |
| 87 | the UV Speed view is named like the map folder | `defaultCategory({ ..., code:'' })` | `{ ...STRG04M_VIEW, name:'strg04', category:'', categoryName:'UV Speed' }`; `` `${r.wad}/${r.mapFolder}/${r.name}` === 'strg/strg04/strg04' `` |
| 88 | defaultCategory takes names and skills from the DSDA table (updated: no col) | loop TABLE (old table minus `col`) with view objects | categoryName/skill/category per code; `deepEqual(CATEGORIES, TABLE)` |
| 89 | defaultCategory of an E1M1 speed view (updated) | `{ wad:'e1pwad', mapFolder:'e1pwade1m1', map:'E1M1', code:'' }` | `{ name:'e1pwade1m1', wad:'e1pwad', mapFolder:'e1pwade1m1', map:'E1M1', category:'', categoryName:'UV Speed', skill:4, source:'e1pwad/e1pwade1m1', attemptMinTics:null }` |
| 90 | defaultCategory accepts a resolveMap result | `defaultCategory(resolveMap('strg04m', { folderExists: exists('strg/strg04') }))` | deepEqual `STRG04M_VIEW` (no `dir` key) |
| 91 | defaultCategory refuses a code outside the DSDA table, including col (updated) | codes `'zz'`, `'col'` | `error` matches `/category/i` |

Deleted (moved to resolveMap): "from a name matches the target form", "splits a WAD id that ends in a digit",
"from a plain name", "from an E1M1 name", "refuses a name with no demo folder", "refuses a name without a map number",
and the regression "defaultCategory kept the case of an upper-case name" (now 80).

### reportLine (old AC12 describe; finished cases updated)
| # | Test | Outcome | Line |
|---|---|---|---|
| 92 | reportLine names the views where a finished run set a new PB (replaces "reports a finished run and a new PB") | `{ file:'strg04m-00189.lmp', status:'finished', time:'6:10.17', intended:'m', counts:['','m'], newPb:['strg04m','strg04'] }` | `'strg04m-00189.lmp  finished 6:10.17  NEW PB: strg04m, strg04'` |
| 93 | reportLine prints no PB and no note when the run counts for its intent | same file, `newPb:[]`; `{..., intended:'', counts:['','m'], newPb:[]}`; `{..., intended:'m', counts:['','m','t'], newPb:[]}`; no `counts`/`newPb` keys | each `'strg04m-00189.lmp  finished 6:10.17'` |
| 94 | reportLine notes a run that missed its intent as speed only (replaces "notes a finish in another category") | `{ file:'strg04m-00079.lmp', status:'finished', time:'6:30.60', intended:'m', counts:[''], newPb:['strg04'] }` | `'strg04m-00079.lmp  finished 6:30.60  (recorded as m, counts as speed only)  NEW PB: strg04'` |
| 95 | reportLine lists what a missed-intent run counts as | `intended:'p', counts:['','m','t'], newPb:[]`; `intended:'', counts:['o','os']`; `intended:'m', counts:[]` | `'…  finished 6:30.60  (recorded as p, counts as m, t)'`; `'(recorded as speed, counts as o, os)'`; `'(recorded as m, counts as nothing)'` (full lines in the test) |
| - | guards kept: attempt, short, skipped, errors, base name, multi-line, unknown status | | as today |

### demo.test.mjs
| # | Test | Action | Assertion |
|---|---|---|---|
| 96 | demoCategory accepts every DSDA category code (updated: list without `col`) | `''` `m f r t p n s o os str` | as today (guard) |
| 97 | demoCategory rejects the legacy col code | `demoCategory('map01col-00001.lmp')`, `'strg04col-00001.lmp'` | `strictEqual(..., null)` |

## Expected RED

Run: `node --test test/unit/category.test.mjs test/unit/demo.test.mjs`.
- 1-10, 13 (deepEqual / field checks on demoTarget): `AssertionError ... deep-equal` — actual has `code`, `name`,
  `dir 'strg/strg04/strg04m'` and no `intended`/`stem`. 10: actual is `{ error: 'no demo number ...', retry: false }`.
  13: `dir` `'strg/strg04/strg04m' !== 'strg/strg04'` (or `intended undefined !== 'm'`, whichever is asserted first).
- 12: `col` is accepted today, so `r.error` is undefined: `assert.match` throws `AssertionError` ("The "string"
  argument must be of type string").
- 14-18: `TypeError: groupByMap is not a function`.
- 19: deep-equal of the old 13-column list vs the 16-column list. 20-23: `file`/`intended` missing (`undefined !==
  'strg04m-00189.lmp'`); 23: `number '' !== '0'` and error set. 24: `error '' ` does not match `/category/`.
- 25-27: `satisfied` is `undefined` on rows built by today's `indexRow` (`undefined !== 'm'` / `!== ''`).
- 28: order is by number today: actual `[['m','0'],['m','5'],['os','7'],['','12'],['m','189'],['o','189'],['m','']]`.
- 29-32: `runFolderName` does `Number(stem)` -> `'0610.17_00NaN'` (`!== '0610.17_strg04m-00189'`).
- 33-36: `file`, `intended`, `satisfied`, `analysis` missing; RUN_KEYS deep-equal fails. 37: `j.analysis` is
  undefined -> `TypeError: Cannot set properties of undefined (setting 'skill')`; write it as
  `assert.ok(j.analysis)` first so it is an assertion (`AssertionError: undefined == true`).
- 38-39: `file`/`intended` missing from attemptRow (`undefined !== 'strg04m-00100.lmp'`); ATTEMPT_COLUMNS deep-equal.
- 40-53: `TypeError: countsFor is not a function` / `mapViews is not a function`.
- 54-61: today's `pickPb` filters on `r.category === view.categoryName` (undefined) -> `{ pb: null }`, so deep-equal
  / `number undefined !== 189` fails. 56 fails on its first (non-null) assertion.
- 62-68: `TypeError: attemptCutoff is not a function`.
- 69-75: today's `progressRows` uses `view.attemptMinTics` (undefined, so only finished rows count) and label
  equality with `undefined` (no finishes): e.g. 69 actual day 23 `attempts '2', finishes '0'`; 71/72 actual `[]` vs one
  row (72 fails on its first assertion).
- 76-77: guards (compare the function with itself / round trip); pass before and after. Kept from B-15 with the new
  argument shape.
- 78-85, 90: `TypeError: resolveMap is not a function`.
- 86, 87, 89: actual has `pattern` and `attemptMinTics 350` (deep-equal). 88: `CATEGORIES` still has `col`.
  91: `col` accepted -> no `error` -> `assert.match` AssertionError.
- 92: actual `'... finished 6:10.17  NEW PB'`. 93: `newPb: []` is truthy today -> `'...  NEW PB'` appended.
  94-95: no note, `'  NEW PB'` instead of `'  NEW PB: strg04'`.
- 96: guard (passes before and after). 97: `'col' !== null`.
- Guards listed with "-" rows pass in RED by design (unchanged behaviour). Every other test above fails for the
  stated reason and for no load-time reason (namespace import; no new imports).

## Batch boundary (needs an orchestrator decision)

The AC6-AC12 code changes signatures that `scripts/lib/category-run.mjs` and `scripts/category.mjs` still use with the
B-15 shapes (`groupByCategory` named import, `defaultCategory(name)`, `target.code/name`, `runFolderName(time,
number)`, `pickPb`/`progressRows` with `categoryName`). After AC6-AC12 GREEN, `test/unit/category-run.test.mjs`
(about 37 tests), `test/unit/category-cli.test.mjs` (about 16) and `test/integration/category.test.mjs` fail (or fail
to load once `groupByCategory` is removed) until AC13-AC16 rewrite those callers. They belong to AC13-AC16 and are
not updated here. Options: (a) scope this batch's RED/GREEN to the two files above and commit AC6-AC16 as one batch,
or (b) commit AC6-AC12 with those two files known red (breaks "tests pass at every commit"). Recommended: (a).

## Decisions at approval (orchestrator, fast mode, 2026-11-27)
- Batch boundary: AC6-AC16 are committed together (keeps every commit green); this batch's RED/GREEN is checked on
  `node --test test/unit/category.test.mjs test/unit/demo.test.mjs` only.
- Decision 2 changed: an unnumbered demo is normalised to `<name>-00000` everywhere it gets a stem (user: "it basically
  just means strg04m-00000.lmp"): stem `strg04m-00000`, number 0, run folder `<mmss.cc>_strg04m-00000`; `file` keeps
  the real file name (`strg04m.lmp`).
- Decisions 1, 3-6 as proposed (new-PB order: intended view first, then code order).
