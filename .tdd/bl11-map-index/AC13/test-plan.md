# AC13-AC16 test plan: processDemos at the map level, views, unchanged guarantees, CLI update <map|category>

Covers AC13 (processDemos writes the map level), AC14 (every view of a touched map recomputed), AC15 (unchanged
guarantees), AC16 (CLI `update <map|category>`, `add` unchanged; `categoryDemos` -> `mapDemos`). Built on the AC6-AC12
contract (`.tdd/bl11-map-index/AC6/test-plan.md` "Interfaces assumed", incl. "Decisions at approval": unnumbered stem
= `<name>-00000`) and feature-plan "Approval" 1-7 plus the revised cutoff. Same build batch as AC6-AC12 (committed
together, AC6-AC16).

These tests REPLACE the B-15 tests in `test/unit/category-run.test.mjs` and `test/unit/category-cli.test.mjs` (both
rewritten) and the `categoryDemos (AC4)` describe in `test/unit/category.test.mjs`.

## Interfaces assumed (contract for the code planner)

### `scripts/lib/category-run.mjs`
- `processDemos(paths, { now, jobs, traceBuild, registry, timeZone, tmpDir })` -> `{ outcomes, maps, failed }`
  (options unchanged). `maps` = map dirs (`'strg/strg04'`) that got new index rows, in first-seen order (replaces
  `categories`). `outcomes` one per path, input order. `sourceOf(abs, demoDir)` stays exported, unchanged.
- Grouping: `groupByMap` on `demoTarget` results (`dir = '<wad>/<mapFolder>'`). `groupByCategory` and `categoryDemos`
  are no longer imported by anything and may be deleted.
- Unplaceable demo (not retryable): fallback name = base name lower-cased, `.lmp` stripped, part before the first `-`;
  `resolveMap(name, { folderExists: rel => <demoDir>/<rel> is a folder })`. Success -> indexed on that map with its
  error (never replayed); failure -> outcome `error`, `failed: false`, message `<demo error> (<resolveMap error>)`,
  nothing written.
- Outcome base: `{ file: <base name>, path: <abs>, dir: <map dir> }` (`dir` only once placed). Statuses unchanged
  (`finished attempt short indexed recording incomplete error failed`).
  - `finished`: `{ status, failed: false, time, timeTics, category (dsda label), intended, counts, newPb, run, sha1 }`.
    `counts` = view codes the row counts for (`countsFor`), view code order (`['', ...CODE_ORDER]`).
    `newPb` = view names (`mapFolder + code`) where this demo is the PB after the batch and the PB's sha1 changed
    (before = old map index), ordered: intended view first, then view code order. `[]` when none.
    `run` = `'runs/' + runFolderName(time, row.file)`.
  - Unfinished replay: always traced (`attemptSummary`); a summary error -> `failed` (no row, retried, as B-15). Else
    an attempts.csv row is written for EVERY unfinished demo; outcome `attempt` (`...summary`) when
    `Number(tics) >= attemptCutoff(mergedMapIndex, intendedView)`, else `short` (`time: formatTics(tics)`).
    `intendedView` = the intended view's category.json (existing file as written, else `defaultCategory`).
- Data written per touched map, `<data>/<wad>/<mapFolder>/`:
  - `index.csv` = `mergeIndex(old, new)`, header `INDEX_COLUMNS`.
  - `attempts.csv` (flat; no `attempts/` folder): always present once the map is written (header only when empty);
    rewritten only when there are new attempt rows; old rows kept (dedup by sha1); sorted by intended (view code
    order), number (numeric), file. Header `ATTEMPT_COLUMNS`.
  - `runs/<runFolderName(time, file)>/` (`demo.lmp`, `run.json` via `runJson(row, play, { existing })`, `trace.csv`)
    for each NEW finished replay only (old run folders untouched). Any finished run, whatever it counts for.
  - For every code in `mapViews(mergedIndex)`: view folder `<mapFolder><code>/` (UV Speed = `<mapFolder>/`):
    `category.json` used as written when present, else written once as
    `JSON.stringify(defaultCategory({ wad, mapFolder, map, code }), null, 2) + '\n'`; `analysis/pb.json` =
    `JSON.stringify(pickPb(index, view), null, 2) + '\n'`; `analysis/progress.csv` = `progressRows(index, view,
    { timeZone })` with header `PROGRESS_COLUMNS`. Folders with a category.json for a code NOT in mapViews are left
    alone. Nothing is ever written to `<view>/runs`, `<view>/index.csv`, `<view>/attempts/`.
  - Maps without new rows are not touched (so a rerun writes nothing).
- Lower-case names: map/view folders from the registry id + map; run folder via `runFolderName` (lower-cases the stem).

### `scripts/lib/category.mjs` (AC16)
- `mapDemos(map, { source = [], success = {} } = {})` -> paths relative to the demo dir, `/` separators.
  `map` = a resolveMap result (reads `mapFolder`, `dir`; `code` ignored). `source` = base names in `<demoDir>/<dir>/`;
  `success` = `{ <folder name>: [base names] }` for every subfolder of `<demoDir>/<dir>/Success/`.
  - A file is kept when its base name matches, case-insensitively, `<mapFolder><code>-*.lmp` or `<mapFolder><code>.lmp`
    with `code` a view code (`''` or `CODE_ORDER`; `col`, `mx`, `zz` rejected). A Success folder is used when its name
    is `<mapFolder><code>` (case-insensitive, view code); files in it follow the same file rule (any code of the map).
  - Paths: `<dir>/<file>` and `<dir>/Success/<folder>/<file>`, names as written.
  - Sort: files with a number (`-<digits>.lmp`, or no `-` at all = 0) first, by code (view code order), number,
    source before Success, then path; files without a number (`strg04m-final.lmp`) last by base name, then source
    before Success.
- `categoryDemos` removed (not referenced by tests).

### `scripts/category.mjs` (CLI)
- Usage text names `update <map|category>`; both lines (`add`, `update`) printed on usage errors (exit 1).
- `update <name>`: exactly one name, else usage/exit 1. `resolveMap(name, { folderExists })` against the demo dir;
  on error print the error (it contains the name or the tried folder) to stderr, exit 1, write nothing. Else list
  `mapDemos(map, { source, success })` and call `processDemos`. The CLI writes no category.json itself and never
  reads one for the demo list. `update <map>` and `update <category of that map>` process the same list.
- `add`: unchanged (paths resolved against cwd; one report line per demo; exit 1 when any outcome failed).

## Files

- `test/unit/category-run.test.mjs`: rewritten. Kept helpers: `setup`, `useFake` (byDemo / argsDir / top exit 98;
  every scenario sets `exitCode: 0` or its own), trace builders, `walk`, `snapshot`, `sameFiles`, `ageAll`, `inside`,
  `valueAfter`, `run`, `sha1hex`, `firstLine`. Changed / added:
  ```js
  import { parseAnalysis, parseCsv, formatTics } from '../../scripts/lib/demo.mjs';
  import { defaultCategory, runJson, reportLine, INDEX_COLUMNS, ATTEMPT_COLUMNS, RUN_KEYS, PROGRESS_COLUMNS }
    from '../../scripts/lib/category.mjs';
  const MAP = 'strg/strg04';
  const ANALYSIS_189 = readFileSync(new URL('../fixtures/analysis-189.txt', import.meta.url), 'latin1');
  // analysis.txt with some flags replaced: analysisText({ nomonsters: 1, category: 'NoMo 100S' })
  const analysisText = (over = {}) => ANALYSIS_189.split(/\r?\n/).filter(Boolean)
    .map(l => { const k = l.split(' ')[0]; return Object.hasOwn(over, k) ? `${k} ${over[k]}` : l; }).join('\n') + '\n';
  const NOMO_100S = { nomonsters: 1, category: 'NoMo 100S' };                       // -> o;os
  const NOMO = { nomonsters: 1, '100s': 0, missed_secrets: 3, category: 'NoMo' };   // -> o
  const TYSON = { tyson_weapons: 1 };                                               // -> m;t (label UV Max)
  const SPEED_ONLY = { missed_monsters: 3, '100k': 0, category: 'UV Speed' };       // -> '' (speed only)
  const OTHER = { turbo: 1, category: 'Other' };                                    // -> counts for nothing
  const FINISH = ({ time = '6:10.17', kills = '224/224', items = '43/114', secrets = '3/3', analysis = {}, delayMs } = {})
    => ({ exitCode: 0, files: { 'levelstat.txt': <as B-15>, 'analysis.txt': analysisText(analysis), 'trace.csv': FINISH_TRACE },
          ...(delayMs ? { delayMs } : {}) });
  const mapDir = (sb, mapFolder = 'strg04') => join(sb.paths.data, 'strg', mapFolder);
  const viewDir = (sb, name, mapFolder = 'strg04') => join(mapDir(sb, mapFolder), name);
  const defaultText = (code, mapFolder = 'strg04') => JSON.stringify(defaultCategory({ wad: 'strg', mapFolder,
    map: 'MAP' + mapFolder.slice(4), code }), null, 2) + '\n';
  const day = (attempts, finishes, finishRate, bestTime, pbSoFar) =>
    ({ date: '2026-11-20', attempts, finishes, finishRate, bestTime, pbSoFar });
  // readCsv / readJson assert the file exists first (a missing file is an AssertionError naming it, not ENOENT)
  ```
  `givenMap(t)` (the AC13 sandbox): demos in `strg/strg04/`, mtime `T0 - HOUR`: `F189 = strg04m-00189.lmp`
  (`demoBuf({ tics: 400 })`), `A100 = strg04m-00100.lmp` (401), `O007 = strg04os-00007.lmp` (402),
  `S002 = strg04m-00002.lmp` (100). Fake: `F189: FINISH({ delayMs: 300 })`, `A100: ATTEMPT()`,
  `O007: FINISH({ time: '7:00.00', kills: '0/0', analysis: NOMO_100S })`, `S002: ATTEMPT({ health: 50, lastTic: 99 })`.
  `paths = [F189, A100, O007, S002]` (absolute), run with `jobs: 2`. `afterFirst(t)` = givenMap + one run +
  `fake.clear()` + `ageAll(data, T0 - DAY)`.
  Expected PBs: `PB189 = { pb: 'runs/0610.17_strg04m-00189', file: F189, number: 189, sha1, time: '6:10.17',
  timeTics: 12956 }`, `PB007 = { pb: 'runs/0700.00_strg04os-00007', file: O007, number: 7, sha1, time: '7:00.00',
  timeTics: 14700 }`.
- `test/unit/category-cli.test.mjs`: rewritten. Kept: `setup` (data has `wads.json`), `fake`, `cli`, trace builders,
  `outLines`, `walk`, `nothingWritten`, `numbers`, `sources`. Same `analysisText` / `FINISH({ analysis })` as above
  (copied; no new helper module). `mapDir = sb => join(sb.paths.data, 'strg', 'strg04')`.
  `NEW_PB_189 = 'strg04m-00189.lmp  finished 6:10.17  NEW PB: strg04m, strg04'`.
  `mapFolderSandbox(t)` (AC16 listing fixture), all under `demos/strg/strg04/`:
  | file | bytes | fake |
  |---|---|---|
  | `strg04m-00189.lmp` | `demoBuf({ tics: 400 })` | `FINISH({ delayMs: 300 })` |
  | `strg04-00012.lmp` | 401 | `ATTEMPT()` |
  | `strg04m.lmp` | 100 | `SHORT()` |
  | `strg04o-00003.lmp` | 402 | `FINISH({ time: '7:00.00', kills: '0/0', secrets: '0/3', analysis: NOMO })` |
  | `Success/strg04/strg04-00012.lmp` | same bytes as `strg04-00012.lmp` | - |
  | `Success/strg04o/strg04o-00009.lmp` | 405 | `FINISH({ time: '6:50.00', kills: '0/0', secrets: '0/3', analysis: NOMO })` |
  | `notes.txt`, `strg04mx-00004.lmp` (403), `strg04col-00005.lmp` (404), `strg05m-00001.lmp` (406), `Success/other/strg04m-00500.lmp` (407), `Success/strg04m-00600.lmp` (408) | | not listed (top-level exit 98 would fail them) |
  `LISTING_STDOUT = ['strg04-00012.lmp  attempt  ended 0:11.43  sector 12  hp 0  death', 'strg04-00012.lmp  already
  indexed', 'strg04m.lmp  short 0:02.86', NEW_PB_189, 'strg04o-00003.lmp  finished 7:00.00',
  'strg04o-00009.lmp  finished 6:50.00  NEW PB: strg04o']`.
- `test/unit/category.test.mjs`: replace `describe('categoryDemos (AC4)')` with `describe('mapDemos (BL11 AC16)')`;
  remove `STRG04M_B15` and `categoryDemos` from the destructure, add `mapDemos`.
- No new helper files or fixtures (uses `buildDemo`, `analysis-189.txt`, `fake-dsda.mjs`, `sandbox.mjs`).

## Cases

### AC13 processDemos writes the map level (describe 'processDemos: map level (BL11 AC13)')
| # | Test | Setup / action | Assertion |
|---|---|---|---|
| 1 | processDemos writes one map-level index.csv for demos of every category | givenMap, one run | `walk(data)` deepEqual (sorted) exactly: `strg/strg04/{index.csv, attempts.csv}`, `runs/0610.17_strg04m-00189/{demo.lmp,run.json,trace.csv}`, `runs/0700.00_strg04os-00007/{...}`, and for each view `strg04`, `strg04m`, `strg04o`, `strg04os`: `category.json`, `analysis/pb.json`, `analysis/progress.csv` (20 files; so no `<view>/runs`, `<view>/index.csv`, `attempts/`). index.csv header = `INDEX_COLUMNS`; rows deepEqual in order: m 2 (`finished 'false'`, `tics '100'`, time/timeTics/kills/items/secrets/category/satisfied `''`), m 100 (`tics '401'`, same empties), m 189 `{ number:'189', file:F189, intended:'m', source:'strg/strg04/strg04m-00189.lmp', sha1, recorded:'2026-11-20T11:00:00.000Z', tics:'400', finished:'true', time:'6:10.17', timeTics:'12956', kills:'224/224', items:'43/114', secrets:'3/3', category:'UV Max', satisfied:'m', error:'' }`, os 7 (`kills '0/0'`, `category 'NoMo 100S'`, `satisfied 'o;os'`, `timeTics '14700'`) |
| 2 | processDemos builds run folders at the map level named by time and file stem | same | `readdirSync(runs).sort()` = `['0610.17_strg04m-00189', '0700.00_strg04os-00007']`; demo.lmp byte copies; 189 run.json deepEqual `{ source:'strg/strg04/strg04m-00189.lmp', file:F189, intended:'m', number:189, sha1, recorded, time:'6:10.17', timeTics:12956, kills, items, secrets, category:'UV Max', satisfied:['m'], analysis: parseAnalysis(ANALYSIS_189), port: DEFAULT_PORT, traceBuild:'run-trace abc1234', tags:[] }`, keys = RUN_KEYS; os run.json `intended 'os'`, `satisfied ['o','os']`, `analysis.nomonsters 1`; trace.csv = FINISH_TRACE |
| 3 | processDemos traces every unfinished demo into the flat attempts.csv | same | attempts.csv header = ATTEMPT_COLUMNS; rows = `[{ number:'2', file:S002, intended:'m', sha1, endTic:'99', endTime:'0:02.86', endSector:'12', health:'50', cause:'reset', kills:'5', items:'2', secrets:'1' }, { number:'100', file:A100, intended:'m', sha1, endTic:'399', endTime:'0:11.43', endSector:'12', health:'0', cause:'death', kills:'5', items:'2', secrets:'1' }]`; no `trace.csv` under `data/` outside `runs/`; `readdirSync(tmp)` empty |
| 4 | processDemos writes every view's category.json, pb.json and progress.csv | same | category.json text = `defaultText(code)` for `''`, m, o, os (folders strg04, strg04m, strg04o, strg04os); pb.json: strg04 and strg04m = PB189, strg04o and strg04os = PB007; progress.csv (header PROGRESS_COLUMNS): strg04 `[day('1','1','1.000','6:10.17','6:10.17')]`, strg04m `[day('2','1','0.500','6:10.17','6:10.17')]` (100 counted, 2 under the 350 cutoff), strg04o and strg04os `[day('1','1','1.000','7:00.00','7:00.00')]` |
| 5 | processDemos reports what each finish counts for and the views where it set a PB | same | `res.maps` = `['strg/strg04']`, `failed false`, 4 outcomes; 189: pick `{ file, path, dir:'strg/strg04', status:'finished', failed:false, time:'6:10.17', timeTics:12956, category:'UV Max', intended:'m', counts:['','m'], newPb:['strg04m','strg04'], run:'runs/0610.17_strg04m-00189', sha1 }`; O007: `intended 'os'`, `counts ['o','os']`, `newPb ['strg04os','strg04o']`; A100 `status 'attempt'`, `endTime '0:11.43'`, `endSector 12`, `health 0`, `cause 'death'`; S002 `status 'short'`, `time formatTics(100)`. reportLine: `'strg04m-00189.lmp  finished 6:10.17  NEW PB: strg04m, strg04'`, `'strg04os-00007.lmp  finished 7:00.00  NEW PB: strg04os, strg04o'`, `'strg04m-00100.lmp  attempt  ended 0:11.43  sector 12  hp 0  death'`, `'strg04m-00002.lmp  short 0:02.86'` |
| 6 | processDemos names the run of a demo without a number <name>-00000 | `strg04m.lmp` (400) FINISH() | runs = `['0610.17_strg04m-00000']`; index row `number '0'`, `file 'strg04m.lmp'`; strg04m pb.json `pb 'runs/0610.17_strg04m-00000'`, `file 'strg04m.lmp'`, `number 0`; outcome `run` same |
| 7 | processDemos lower-cases folder names of an upper-case demo file | `STRG04M-00189.LMP` (400) FINISH() (fake byDemo key as written) | `readdirSync(data)` `['strg']`, `readdirSync(data/strg)` `['strg04']`; runs `['0610.17_strg04m-00189']`; index row `file 'STRG04M-00189.LMP'`, `intended 'm'`; outcome `dir 'strg/strg04'` |
| 8 | processDemos writes each touched map and lists them in first-seen order | demos `strg/strg05/strg05-00001.lmp` (`demoBuf` map 5, tics 400) FINISH({ time:'5:00.00' }) and F189; premade `data/strg/strg03/{index.csv, strg03m/category.json}` aged `T0 - 2*DAY`; paths `[strg05 demo, F189]` | `res.maps` = `['strg/strg05','strg/strg04']`; strg03 snapshot unchanged; strg05: index.csv one row (`intended ''`, `satisfied 'm'`), attempts.csv header only, views `strg05/` and `strg05m/` (category.json = `defaultText('', 'strg05')` / `defaultText('m','strg05')`), runs `['0500.00_strg05-00001']`; strg05 outcome `newPb ['strg05','strg05m']` (intended view first) |
| 9 | processDemos replays with the trace build in its own work folder (guard, kept) | F189 only | one launch, `-trace`, `-fastdemo` = path, `-config/-data/-save` inside the removed `dra-play-` cwd; tmp empty |
| 10 | processDemos of an empty list returns no outcomes and no maps | `run(ctx, [])` on an empty sandbox | deepEqual `{ outcomes: [], maps: [], failed: false }`; data empty |

### AC14 views (describe 'processDemos: views of a touched map (BL11 AC14)')
All start from `afterFirst(t)`; a new demo is put at mtime `T0 - 30*60_000` (same UTC day) and the second run gets
`[...paths, new]`.
| # | Test | Setup / action | Assertion |
|---|---|---|---|
| 11 | a faster run satisfying m and t becomes the PB of m, speed and the new t view | `F200 = strg04m-00200.lmp` (403) `FINISH({ time:'6:05.00', analysis: TYSON })` | launches `[F200]`; first 4 outcomes `indexed`; F200 `counts ['','m','t']`, `newPb ['strg04m','strg04','strg04t']`, reportLine `'strg04m-00200.lmp  finished 6:05.00  NEW PB: strg04m, strg04, strg04t'`; `readdirSync(mapDir).sort()` = `['attempts.csv','index.csv','runs','strg04','strg04m','strg04o','strg04os','strg04t']`; `strg04t/category.json` = `defaultText('t')`; pb.json of strg04, strg04m, strg04t = `{ pb:'runs/0605.00_strg04m-00200', file:F200, number:200, sha1, time:'6:05.00', timeTics:12775 }`; strg04o/strg04os pb.json = PB007; index numbers by intended `[m2, m100, m189, m200, os7]`, old rows deepEqual the first run's; progress strg04m `[day('3','2','0.667','6:05.00','6:05.00')]`, strg04 `[day('2','2','1.000','6:05.00','6:05.00')]`, strg04t `[day('1','1','1.000','6:05.00','6:05.00')]`; unchanged (sha1 + mtime): both old run folders, attempts.csv, the four old category.json files; `res.maps ['strg/strg04']` |
| 12 | a run that missed its intended category counts as speed only | `strg04m-00079.lmp` (404) `FINISH({ time:'6:00.00', kills:'221/224', analysis: SPEED_ONLY })` | outcome `counts ['']`, `newPb ['strg04']`, reportLine `'strg04m-00079.lmp  finished 6:00.00  (recorded as m, counts as speed only)  NEW PB: strg04'`; row `category 'UV Speed'`, `satisfied ''`; runs include `0600.00_strg04m-00079`; strg04 pb.json `pb 'runs/0600.00_strg04m-00079'`; strg04m pb.json = PB189; progress strg04m `[day('3','1','0.333','6:10.17','6:10.17')]` (a finished m-intended demo is an m attempt), strg04 `[day('2','2','1.000','6:00.00','6:00.00')]`; views unchanged (`strg04 strg04m strg04o strg04os`) |
| 13 | a finished run that counts for nothing gets its run folder and sets no PB | `strg04m-00090.lmp` (405) `FINISH({ time:'5:00.00', analysis: OTHER })` | outcome `counts []`, `newPb []`, reportLine `'strg04m-00090.lmp  finished 5:00.00  (recorded as m, counts as nothing)'`; runs include `0500.00_strg04m-00090`; row `category 'Other'`, `satisfied ''`; pb.json of all four views unchanged values (PB189 / PB007); views unchanged; progress strg04m `[day('3','1','0.333','6:10.17','6:10.17')]` |
| 14 | processDemos recomputes every view of the touched map from the whole index | after the first run overwrite `strg04o/analysis/pb.json` with `{"pb":null}\n`, `strg04o/analysis/progress.csv` and `strg04m/analysis/pb.json` with header-only / `{}`; add `strg04o-00100.lmp` (406) `ATTEMPT()` | strg04o pb.json = PB007, progress strg04o `[day('2','1','0.500','7:00.00','7:00.00')]`; strg04m pb.json = PB189; strg04os progress `[day('1','1','1.000','7:00.00','7:00.00')]`; attempts.csv rows `[m 2, m 100, o 100]` (files `strg04m-00002.lmp`, `strg04m-00100.lmp`, `strg04o-00100.lmp`), first two deepEqual the first run's rows; outcome `attempt`; new view `strg04o` not duplicated (views unchanged) |
| 15 | an existing category.json is used as written and a missing one is written once | before the first run: `strg04m/category.json` = `JSON.stringify({ ...defaultCategory({wad:'strg',mapFolder:'strg04',map:'MAP04',code:'m'}), attemptMinTics: 1000, note: 'hand-edited' }, null, 4) + '\n'` and `strg04p/category.json` = `defaultText('p')`, both aged `T0 - 2*DAY`; run givenMap's paths; then age data, add `strg04m-00101.lmp` (407) `ATTEMPT()` and run again | run 1: strg04m/category.json bytes and mtime unchanged; A100 outcome `short` with `time formatTics(401)`; attempts.csv still holds 2 and 100; progress strg04m `[day('1','1','1.000','6:10.17','6:10.17')]`; `walk(strg04p)` = `['category.json']` unchanged; strg04/strg04o/strg04os category.json = defaultText. Run 2: A101 outcome `short`; every `*/category.json` under the map unchanged (sha1 + mtime) |
| 16 | only the batch's final PB is reported as a new PB | fresh sandbox: `strg04m-00201.lmp` (410) `FINISH({ time:'6:20.00' })`, `F200` (403) `FINISH({ time:'6:05.00' })`, one run `[F201, F200]`, jobs 2 | F201 `newPb []`, reportLine `'strg04m-00201.lmp  finished 6:20.00'`; F200 `newPb ['strg04m','strg04']`; strg04m pb.json `number 200` |

### AC15 unchanged guarantees (describe 'processDemos: unchanged guarantees (BL11 AC15)' + regressions)
| # | Test | Setup / action | Assertion |
|---|---|---|---|
| 17 | processDemos rerun on the same list replays nothing and rewrites nothing | afterFirst; snapshot data; run again | snapshot before `has('strg/strg04/index.csv')` and `has('strg/strg04/strg04m/analysis/pb.json')` (first run wrote the map level); 4 outcomes `indexed`, `failed false`, reportLine ends `already indexed`; launches `[]`; `res.maps []`; snapshot equal |
| 18 | processDemos replays a demo once when the list repeats it under another path | F189 in `strg/strg04/` and a copy in `strg/strg04/Success/strg04m/` | 1 launch; statuses `['finished','indexed']`; map index one row, `source 'strg/strg04/strg04m-00189.lmp'`; runs `['0610.17_strg04m-00189']` |
| 19 | processDemos records an absolute source for a demo outside the demo dir | as B-15 (`demos/strg/strg04` exists, demo in `<root>/elsewhere/`) | outcome finished; map index row `source` = the absolute path; `runs/0610.17_strg04m-00189/run.json` `source` absolute |
| 20 | processDemos skips a demo that is still being recorded and reports an old truncated one incomplete | as B-15 (R300 mtime `T0 - 10_000`, no marker; T301 old, no marker) | launches `[]`; statuses `recording`, `incomplete`, `failed false`; `readdirSync(data)` `[]`; `res.maps []`; `failed false` |
| 21 | processDemos picks up the demo once its recording has finished | as B-15 | launches `[R300]`; statuses `['finished','incomplete']`; map index numbers `['300']`; `runs/0620.00_strg04m-00300` exists |
| 22 | processDemos indexes an unreadable demo with its error on the map named by its file | `strg04m-00050.lmp` and `STRG04-00051.LMP`, both `buf[0] = 255` | launches `[]`; both outcomes `error`, `failed false`, message `'unsupported demo version 255'`, `dir 'strg/strg04'`; `walk(data)` = `strg/strg04/{attempts.csv, index.csv}` + `strg04/` and `strg04m/` view files (3 each); index rows `[{ intended:'', number:'51', file:'STRG04-00051.LMP', tics:'', error:'unsupported demo version 255', ... }, { intended:'m', number:'50', sha1, ... }]`; attempts.csv header only; both pb.json `{ pb: null }`, both progress.csv header only; second run: statuses `indexed`, no launches |
| 23 | processDemos reports an unreadable demo with no matching demo folder and indexes nothing | `strg05m-00001.lmp`, v255, put under `strg/strg04/` (no `demos/strg/strg05` folder) | twice: `error`, `failed false`, message matches `/unsupported demo version 255/`; data empty; `res.maps []`; no launches |
| 24 | processDemos reports an unknown WAD as failed and retries it | as B-15 (U060 with mystery.wad) | run 1: `error`, `failed true`, message names mystery, `res.maps []`, data empty; run 2 with REG_MYSTERY: `finished`, 1 launch, `data/mystery/mystery04/runs/0500.00_strg04m-00060/run.json` exists, `data/mystery/mystery04/index.csv` one row, `res.maps ['mystery/mystery04']` |
| 25 | processDemos reports a failed replay, keeps the good demo and retries the failure | X008 = `strg04os-00008.lmp` FAIL, F189 FINISH(); then X008 `FINISH({ time:'7:10.00', kills:'0/0', analysis: NOMO_100S })` | run 1: X008 `failed`, message `'exit 3: boom: bad wad'`, reportLine as B-15; `res.failed true`; map index numbers `['189']`; runs `['0610.17_strg04m-00189']`; `readdirSync(mapDir).sort()` = `['attempts.csv','index.csv','runs','strg04','strg04m']` (no os view yet); `res.maps ['strg/strg04']`. Run 2: launches `[X008]`; statuses `['finished','indexed']`; row 8 finished; views now include `strg04o`, `strg04os`; `failed false` |
| 26 | processDemos reports a missing WAD file as a failed replay without launching | as B-15 | `failed`, `/WAD not found: STRG\.wad/i`; no launches; `readdirSync(data)` `[]`; `res.maps []` |
| 27 | processDemos reports a missing or unreadable path as failed and indexes nothing | as B-15 | both `error`, `failed true`; `res.maps []`; data empty; no launches |
| 28 | processDemos rebuilds an existing run folder in place and keeps the user's notes and tags | premade `data/strg/strg04/runs/0610.17_strg04m-00189/` (demo.lmp 'old', trace 'old trace', notes.md, run.json = OLD_RUN + `file`, `intended`, `satisfied`, `analysis` stale values, tags `['x']`, `note: 'user key'`), aged | runs `['0610.17_strg04m-00189']`; demo.lmp = source bytes; trace = FINISH_TRACE; run.json deepEqual `runJson(row, { time, timeTics:12956, kills, items, secrets, category:'UV Max', analysis: parseAnalysis(ANALYSIS_189) }, { traceBuild, port: DEFAULT_PORT, existing: OLD_RUN })`; `tags ['x']`, `note 'user key'`, keys `[...RUN_KEYS, 'note']`; notes.md bytes and mtime unchanged |
| 29 | processDemos writes nothing outside the map folder and never touches the source demo | as B-15, own prefix `data/strg/strg04/` | source bytes/mtime unchanged; files outside the prefix unchanged and none added; added files include `data/strg/strg04/runs/0610.17_strg04m-00189/run.json` and `data/strg/strg04/strg04m/analysis/pb.json`; tmp empty; work dirs removed |
| 30 | regression: an old incomplete demo got an index row and was never picked up again (adapted) | as B-15 (F189 + T301 no marker; then completed, 410 tics) | run 1: T301 `incomplete`; map index numbers `['189']`, no row with T301's sha1; attempts.csv rows `[]`. Run 2: launches `[T301]`; `['indexed','attempt']`; index numbers `['189','301']`; attempts.csv numbers `['301']`, file `'strg04m-00301.lmp'` |
| 31 | regression: an unsupported-version demo must still be indexed with its error (adapted) | V050 v255 | no launches; `error`; map index (`data/strg/strg04/index.csv`) one row, error `'unsupported demo version 255'`, `intended 'm'` |
| 32 | regression: reportLine had no text for an incomplete demo (guard, unchanged) | | as B-15 |
| 33 | regression: STRG04M-... and strg04m-... demos were written as two groups, one overwriting the other (adapted) | U750 = `STRG04M-00750.lmp` v255, L751 = `strg04m-00751.lmp` (100 tics) `ATTEMPT({ lastTic: 99 })` | statuses `['error','short']`; dirs `['strg/strg04','strg/strg04']`; `res.maps ['strg/strg04']`; readdir data `['strg']`, strg `['strg04']`, `readdirSync(mapDir).sort()` = `['attempts.csv','index.csv','strg04m']`; index numbers `['750','751']`; attempts.csv numbers `['751']` |
| 34 | regression: sourceOf treated a name starting with '..' as outside the demo dir (guard, unchanged) | | as B-15 |
| 35 | regression: sourceOf must keep a path outside the demo dir absolute (guard, unchanged) | | as B-15 |

Deleted B-15 tests (requirement changed): "writes category.json and one index row", "builds the run folder",
"sets the first finish as the PB" (-> 1-5); "records an unfinished demo of 10 s or more", "keeps a short unfinished demo
in index.csv only", "counts only attempts of 10 s or more" (-> 3, 4: every unfinished demo is now traced and kept);
"uses an existing category.json as written" (-> 15); "sends each demo to its own category folder", "leaves an untouched
category alone" (-> 1, 8); "adds a faster finish and moves the PB" (-> 11).

### AC16 mapDemos (category.test.mjs, describe 'mapDemos (BL11 AC16)')
`M = { wad:'strg', mapFolder:'strg04', map:'MAP04', code:'m', dir:'strg/strg04' }`; `p = f => 'strg/strg04/' + f`.
| # | Test | Action | Assertion |
|---|---|---|---|
| 36 | mapDemos lists every category of the map in code, then number order | source `['strg04m-01000.lmp','strg04-00005.lmp','strg04os-00003.lmp','strg04m-999.lmp','strg04m-00002.lmp','strg04o-00003.lmp','strg04str-00001.lmp','strg04t-00004.lmp']` | `[p('strg04-00005.lmp'), p('strg04m-00002.lmp'), p('strg04m-999.lmp'), p('strg04m-01000.lmp'), p('strg04t-00004.lmp'), p('strg04str-00001.lmp'), p('strg04o-00003.lmp'), p('strg04os-00003.lmp')]` |
| 37 | mapDemos includes an unnumbered <map><code>.lmp as number 0 | `['strg04m-00001.lmp','strg04m.lmp','strg04.lmp','strg04os.lmp']` | `[p('strg04.lmp'), p('strg04m.lmp'), p('strg04m-00001.lmp'), p('strg04os.lmp')]` |
| 38 | mapDemos adds every Success folder of the map's categories, source copy first | source `['strg04m-00002.lmp','strg04m-00100.lmp']`; success `{ strg04m: ['strg04m-00050.lmp','strg04m-00002.lmp','strg04o-00008.lmp'], strg04: ['strg04-00009.lmp'], strg04os: ['strg04os-00001.lmp'] }` | `[p('Success/strg04/strg04-00009.lmp'), p('strg04m-00002.lmp'), p('Success/strg04m/strg04m-00002.lmp'), p('Success/strg04m/strg04m-00050.lmp'), p('strg04m-00100.lmp'), p('Success/strg04m/strg04o-00008.lmp'), p('Success/strg04os/strg04os-00001.lmp')]` |
| 39 | mapDemos ignores other maps, unsupported codes, other files and other folders | source `['strg05m-00001.lmp','strg040-00001.lmp','strg04mx-00004.lmp','strg04zz-00005.lmp','strg04col-00006.lmp','notes.txt','strg04m-00011.txt','strg04m-00012.lmp.bak','xstrg04m-00013.lmp']`; success `{ other: ['strg04m-00500.lmp'], strg05m: ['strg04m-00002.lmp'], strg04zz: ['strg04m-00003.lmp'], strg04col: ['strg04m-00004.lmp'] }` | `[]` |
| 40 | mapDemos matches names case-insensitively and keeps them as written | source `['STRG04M-00007.LMP','Strg04-00003.lmp']`; success `{ STRG04M: ['strg04m-00001.lmp'] }` | `[p('Strg04-00003.lmp'), p('Success/STRG04M/strg04m-00001.lmp'), p('STRG04M-00007.LMP')]` |
| 41 | mapDemos lists files without a demo number last | `['strg04m-final.lmp','strg04m-00003.lmp','strg04-final.lmp']` | `[p('strg04m-00003.lmp'), p('strg04-final.lmp'), p('strg04m-final.lmp')]` |
| 42 | mapDemos works without lists | `(M, { source:['strg04m-00001.lmp'] })`, `(M, { source:['strg04m-00001.lmp'], success:{} })`, `(M, {})`, `(M)` | `[p('strg04m-00001.lmp')]` x2, `[]`, `[]` |
| 43 | mapDemos gives a map and its category names the same list | `{ ...M, code:'' }` and `{ ...M, code:'os' }` with the 38 lists | both deepEqual the 38 result |

### AC16 CLI add (category-cli.test.mjs, describe 'scripts/category.mjs add (BL11 AC16)')
| # | Test | Assertion (changes from B-15 in bold-free words) |
|---|---|---|
| 44 | add prints one report line per demo in input order and exits 0 | as B-15 with `NEW_PB_189`; A100 (401) attempt line; S002 `short 0:02.86`; map index numbers `['2','100','189']` |
| 45 | add exits 1 when a replay fails, after recording the demos that worked | lines `[NEW_PB_189, 'strg04m-00200.lmp  replay failed: ...']`; code 1; map index `['189']` |
| 46 | add exits 1 for a missing demo file and still records the others | as B-15, NEW_PB_189, map index |
| 47 | add exits 0 when every demo is already indexed (guard) | as B-15 |
| 48 | add resolves relative paths against the working directory | stdout `[NEW_PB_189]`; map index sources `['strg/strg04/strg04m-00189.lmp']` |
| 49 | add writes DRA_TRACE_BUILD into run.json as traceBuild | stdout `[NEW_PB_189]`; `data/strg/strg04/runs/0610.17_strg04m-00189/run.json` exists (assert.ok) and `traceBuild 'run-trace test999'` |
| 50 | add without DRA_TRACE_BUILD records run-trace and the submodule's short HEAD | as B-15 with the new run path (skips without submodule) |
| 51 | add with no demo files prints usage and exits 1 (guard) | as B-15 |
| 52 | an unknown or missing subcommand prints usage naming update <map|category> and exits 1 | args `[]`, `['remove', f]`, `['update']`, `['update','strg04','strg04m']`: code 1, `/usage/i`, `stderr.includes('update <map|category>')`, stdout empty; no launches; nothing written |
| 53 | add rejects a --jobs value that is not a positive integer (guard) | as B-15 |

### AC16 CLI update (describe 'scripts/category.mjs update <map|category> (BL11 AC16)')
| # | Test | Setup / action | Assertion |
|---|---|---|---|
| 54 | update <map> processes every category's demos of the map folder and its Success folders | `mapFolderSandbox`, `update strg04 --jobs 2` | code 0; `outLines(stdout)` = LISTING_STDOUT; launches (sorted) = `['strg04-00012.lmp','strg04m-00189.lmp','strg04m.lmp','strg04o-00003.lmp','strg04o-00009.lmp']`; map index sources `['strg/strg04/strg04-00012.lmp','strg/strg04/strg04m.lmp','strg/strg04/strg04m-00189.lmp','strg/strg04/strg04o-00003.lmp','strg/strg04/Success/strg04o/strg04o-00009.lmp']`; `readdirSync(mapDir).sort()` = `['attempts.csv','index.csv','runs','strg04','strg04m','strg04o']`; strg04o pb.json `number 9` |
| 55 | update of a category or an upper-case name processes the same list as its map | two fresh `mapFolderSandbox`es: `update strg04m --jobs 2`, `update STRG04 --jobs 2` | each: code 0, stdout lines = LISTING_STDOUT, same launches and index sources as 54 |
| 56 | update of a map without demos prints nothing, exits 0 and writes nothing | `demos/strg/strg04/notes.txt` only; `update strg04m` | code 0; stdout `''`; `nothingWritten`; no launches |
| 57 | update ignores a view's category.json for the demo list and leaves it as written | F189 in `strg/strg04/`; `data/strg/strg04/strg04m/category.json` = default + `source:'custom/missing'`, `pattern:'strg04m-001*.lmp'`, `note`, 4-space JSON, aged; `update strg04m` | code 0; stdout `[NEW_PB_189]`; category.json bytes and mtime unchanged; map index sources `['strg/strg04/strg04m-00189.lmp']` |
| 58 | regression: update with a missing demo folder exited 0 as if the map had no demos (replaces the B-15 missing-source regression) | `data/strg/strg05/strg05m/category.json` (default for strg05 m, aged); no `demos/strg/strg05`; `update strg05m` | code 1; stderr matches `/strg[\\/]strg05/` and does not match `/category.json/` (the list comes from resolveMap, not a category.json source); stdout `''`; no launches; `walk(data)` = `['strg/strg05/strg05m/category.json','wads.json']`, file unchanged |
| 59 | update of an unknown map exits 1 naming the folder it looked for and creates nothing | `update nosuch04m` | code 1; stderr `/nosuch[\\/]nosuch04/`; stdout `''`; nothing written |
| 60 | update of a name without a DSDA category code exits 1 and creates nothing | `update strg04q`, `update strg04col` (folder `strg/strg04` exists) | each code 1; stderr includes the name; stdout `''`; nothing written; no launches |

Deleted B-15 CLI tests: "update with no category.json writes the default ..." (-> 54), "... no matching demos writes only
the default category.json" (-> 56: the CLI writes no category.json), "update uses a hand-edited category.json as
written" (-> 57: category.json no longer drives the list), the missing-source regression (-> 58).

60 tests: 10 (AC13) + 6 (AC14) + 19 (AC15) + 8 (mapDemos) + 17 (CLI).

## Expected RED

Baseline: AC6-AC12 GREEN (category.mjs at the AC6 contract, still exporting `groupByCategory` as an alias of
`groupByMap` and `categoryDemos`), B-15 `category-run.mjs` and `scripts/category.mjs` unchanged. Run
`node --test test/unit/category-run.test.mjs test/unit/category-cli.test.mjs test/unit/category.test.mjs`.

With that baseline the B-15 processDemos groups by the new map `dir`, calls `defaultCategory(target)` with no `code`
(-> `{ error }`, so category.json is written as `{}` at the map level and `attemptMinTics` is undefined, making every
unfinished demo `short` with no attempts row), names run folders `runFolderName(time, row.number)` ->
`0610.17_189`, writes `attempts/attempts.csv` and `analysis/` at the map level, writes no view folders, returns
`categories` (no `maps`), gives finished outcomes `newPb: true` and no `counts`/`intended`, and its file-name fallback
calls `defaultCategory('<stem>', ...)` (-> error, demo not indexed).
- 1: `walk(data)` deep-equal fails (actual has `strg/strg04/category.json`, `attempts/attempts.csv`, `analysis/*`,
  `runs/0610.17_189/*`, `runs/0700.00_7/*`; no view folders).
- 2: runs list `['0610.17_189','0700.00_7']` vs expected names.
- 3: readCsv assertion `missing strg/strg04/attempts.csv`.
- 4: `missing strg/strg04/strg04/category.json`.
- 5: `res.maps` `undefined` vs `['strg/strg04']`.
- 6: runs `['0610.17_0']` vs `['0610.17_strg04m-00000']`. 7: runs `['0610.17_189']`. 8: `res.maps undefined`.
- 9: guard (passes before and after; the replay path is unchanged).
- 10: actual `{ outcomes: [], categories: [], failed: false }` (deep-equal).
- 11-14, 16: `missing .../strg04m/analysis/pb.json` (or `.../strg04/category.json`) after the first run; 12/13 also
  `counts undefined`. 15: `missing strg/strg04/strg04m/analysis/progress.csv` (run 1 writes no view).
- 17: the "first run wrote the map level" assertion (`strg/strg04/strg04m/analysis/pb.json` not in the snapshot).
- 18, 19, 21: `runs/0610.17_strg04m-00189` / `0620.00_strg04m-00300` missing. 20, 23, 26, 27: `res.maps undefined`.
- 22, 31: outcome message is `'unsupported demo version 255 (unsupported category ...)'`, nothing indexed ->
  message / `missing strg/strg04/index.csv`. 33: U750 not indexed -> map listing / index numbers differ.
- 24: `mystery/mystery04/runs/0500.00_strg04m-00060/run.json` missing (actual `0500.00_60`). 25: runs list differs.
- 28: runs `['0610.17_189','0610.17_strg04m-00189']` (new folder beside the old one). 29: the added-file assertion.
- 30: run 1 attempts.csv missing at the map level; run 2 T301 is `short` (not `attempt`).
- 32, 34, 35: guards (unchanged pure behaviour).
- 36-43: `TypeError: mapDemos is not a function`.
- CLI (child process; `update` runs B-15 `loadCategory` -> `defaultCategory('<name>', ...)` -> `unsupported
  category 'undefined'`, exit 1): 54-57 code `1 !== 0`; 58: B-15 finds `data/strg/strg05/strg05m/category.json` and exits 1 with `no demo folder ... (category.json source 'strg/strg05')`, so the `/category.json/` doesNotMatch fails; 59: stderr is the category error, not `nosuch/nosuch04`;
  60: stderr `unsupported category 'undefined'` lacks `strg04q` / `strg04col`.
  44-46, 48, 49: `NEW_PB_189` line differs (actual `'... finished 6:10.17  (recorded as m, counts as nothing)'` or
  without `NEW PB: ...` since B-15 passes `newPb: true` and no `counts`); 44 also A100 `short`; 49/50 run path missing.
  52: usage text lacks `update <map|category>`. 47, 51, 53: guards.

If `groupByCategory` or `categoryDemos` has already been removed from category.mjs, every category-run test (and every
CLI test) fails with `SyntaxError: The requested module './category.mjs' does not provide an export named ...` instead
(guards included). That is acceptable for this batch only; the reasons above are the intended RED.

## Decisions and ambiguities (for the orchestrator)
1. Result key `maps` replaces `categories` (map dirs written, first-seen order).
2. `short` survives as a report status: an unfinished demo below its intended view's cutoff (computed on the merged
   map index, category.json override honoured). It is still traced and written to attempts.csv (approval 3).
3. An unfinished replay whose trace has no tic rows stays `failed` (retried), as B-15 did for attempts. Not tested.
   Risk: a real 0-tic demo would be retried forever; revisit if seen.
4. attempts.csv is sorted like the index (intended code, number, file) and rewritten only when new attempts arrive.
5. `newPb` names only the batch's final PB holder per view (test 16).
6. Views not in `mapViews` that have a hand-made folder are left alone (test 15, `strg04p`).
7. mapDemos: files in a Success folder may intend any code of the map (kept and sorted by their own code); Success
   folders not named `<mapFolder><code>` and loose files directly in `Success/` are ignored; `col` files are not
   listed (they would only produce an error line on every update).
8. The CLI no longer writes a category.json for `update`; processDemos writes view category.json files.
9. `test/integration/category.test.mjs` (B-15 layout) will fail after this batch until AC18 rewrites it; it is not
   part of `npm test`.

## Decisions at approval (orchestrator, fast mode, 2026-11-27)
- 1, 3-6 as proposed. Every unfinished demo goes into attempts.csv (00002 and 00100), per approval 3.
- 2 changed: an unfinished replay whose trace has no tic rows is indexed with error 'no tic rows in trace' and not
  retried (a real 0-tic demo would otherwise be retried forever). Add one test.

- Test 33: statuses [error, attempt] accepted (per the cutoff contract L751 is an attempt). No-tic-rows error text matched loosely (/no tic rows/).
