# Test plan — AC13-AC19 (core routine `processDemos` in `scripts/lib/category-run.mjs`)

Batch 3 of B-15 (fast mode, one commit). One test file covers AC13-AC19: the routine runs in-process in a
sandbox (`test/helpers/sandbox.mjs`), with the fake dsda (`test/helpers/fake-dsda.mjs`) as `DRA_TRACE_EXE`.
`DRA_DSDA_EXE` stays at the sandbox's missing exe, so a replay that does not use the trace exe fails.
Test command: `npm test` (single file: `node --test test/unit/category-run.test.mjs`). Baseline: 482 pass, 0 fail.

## Files
- **Create** `test/unit/category-run.test.mjs`, with one `describe` per AC: `processDemos: one finished demo
  (AC13)`, `… unfinished attempts (AC14)`, `… mixed categories (AC15)`, `… incremental (AC16)`,
  `… still recording (AC17)`, `… errors (AC18)`, `… safety (AC19)`.
  - Import the routine **inside each test** with `const loadRun = () => import('../../scripts/lib/category-run.mjs')`,
    so a missing module or export fails each test on its own (same pattern as `dsda.test.mjs`).
  - Static imports are fine for modules that already exist: `category.mjs` (`defaultCategory`, `demoTarget`,
    `pickPb`, `runJson`, `reportLine`, `INDEX_COLUMNS`, `ATTEMPT_COLUMNS`, `RUN_KEYS`, `PROGRESS_COLUMNS`),
    `demo.mjs` (`parseCsv`, `formatTics`, `parseTime`), `wads-registry.mjs` (`loadRegistry`),
    `build-demo.mjs` (`buildDemo`, `DEFAULT_PORT`), `sandbox.mjs` (`withSandbox`).
- **Extend the helper** `test/helpers/fake-dsda.mjs` (test code; it changes in the RED step together with the
  tests). Existing behaviour and existing scenarios stay as they are. Three optional scenario keys:
  - `byDemo: { "<base name>": { ...scenario keys } }`: the base name of the argument after `-fastdemo` picks
    an entry. The entry is merged **shallowly** over the top-level scenario (`{ ...top, ...entry }`; an entry's
    `files` replaces the top-level `files`, it is not merged). No match → the top-level scenario.
  - `argsDir`: each launch also writes `<argsDir>/<demo base>.<pid>.json` = `{ args, cwd, demo: <demo base> }`.
    This keeps parallel launches race-free and lets a test count launches per demo. `argsFile` keeps working.
  - `delayMs`: wait this long (setTimeout) after writing the files, before exiting. Used to make the first demo
    of a `jobs: 2` list finish last.
  - Update the header comment to list the new keys.
- **Extend** `test/unit/harness.test.mjs` with one infrastructure test for the fake (case 22). It is test
  infrastructure, so it is expected to pass at RED (see Expected RED).
- **No new helper files.** Local helpers at the top of `category-run.test.mjs`:
  - `FAKE = fileURLToPath(new URL('../helpers/fake-dsda.mjs', import.meta.url))`
  - `REG = loadRegistry({ wads: { strg: { files: ['strg.wad'] } } })`; `REG_MYSTERY` = the same plus
    `mystery: { files: ['mystery.wad'] }`
  - `T0 = Date.parse('2026-11-20T12:00:00.000Z')` (the injected `now`); demo mtimes are set relative to it with
    `utimesSync(path, sec, sec)` where `sec = ms / 1000`.
  - `CMD = '-iwad "DOOM2.WAD" -file "STRG.wad" '`
  - `demoBuf({ tics = 400, marker = true, footer = true, cmdline = CMD })` →
    `buildDemo({ version: 109, skill: 3, episode: 1, map: 4, tics, marker, footer: footer ? { cmdline } : undefined })`
    (MAP04 of DOOM2 + STRG.wad, PORTNAME = `DEFAULT_PORT`)
  - `setup(t, demos)`: `demos` = `{ '<file name>': { buf, mtimeMs = T0 - 3600_000, dir = 'strg/strg04' } }`.
    It calls `withSandbox(t, { traceExe: FAKE, wads: { 'DOOM2.WAD': '', 'STRG.wad': '' } })`, writes each demo to
    `<sb.paths.demos>/<dir>/<file>`, sets its mtime, and creates an empty `tmp = join(sb.root, 'tmp')`.
    It returns `{ sb, tmp, demo: name => absolute path, catDir: name => join(sb.paths.data, 'strg', 'strg04', name) }`.
  - `useFake(t, sb, byDemo, top = { exitCode: 98, stderr: 'fake-dsda: no scenario for this demo\n' })`: writes
    `<sb.root>/fake-dsda/scenario.json` = `{ argsDir: <sb.root>/fake-dsda/args, ...top, byDemo }`. It sets
    `process.env.DRA_FAKE_DSDA_SCENARIO` and restores it in `t.after` (same pattern as `dsda.test.mjs`
    `useScenario`). It returns `{ launches(), clear(), set(byDemo) }`:
    - `launches()` lists the JSON objects in argsDir (`[]` when the folder is missing).
    - `clear()` empties argsDir.
    - `set(byDemo)` rewrites the scenario file.

    An unmatched demo makes the fake exit 98, so an unplanned replay shows up as a failure.
  - Scenario builders:
    - `FINISH({ time = '6:10.17', kills = '224/224', items = '43/114', secrets = '3/3', category = 'UV Max', delayMs })`
      → `{ files: { 'levelstat.txt': `MAP04 - ${time} (${time.slice(0, -3)})  K: ${kills}  I: ${items}  S: ${secrets} \n`,
      'analysis.txt': `category ${category}\n`, 'trace.csv': FINISH_TRACE }, delayMs }`
    - `ATTEMPT({ health = 0, sector = 12, lastTic = 399 })` → `{ files: { 'trace.csv': trace([...tic rows 0..2,
      tic row lastTic with that sector/health, kills 5, items 2, secrets 1]) } }` (no levelstat = not finished)
    - `FAIL` → `{ exitCode: 3, stderr: 'boom: bad wad\n' }`
    - The trace text uses the fork header and `traceLine(...)` exactly as in the AC8 plan
      (`TRACE_HEADER = 'tic,type,x,y,z,angle,speed,sector,health,armor,weapon,kills,items,secrets,fwd,side,turn,buttons,detail'`).
      `FINISH_TRACE` = header + 3 tic rows + one `exit` event row.
  - `run(sbCtx, paths, extra = {})` →
    `(await loadRun()).processDemos(paths, { now: T0, jobs: 1, traceBuild: 'run-trace abc1234', registry: REG,
    timeZone: 'UTC', tmpDir: sbCtx.tmp, ...extra })`
  - `readCsv(p)` = `parseCsv(readFileSync(p, 'utf8'))`; `readJson(p)`; `sha1hex(buf)`.
  - `snapshot(dir)` → `Map(relPath → { sha1, mtimeMs })` of every file under dir, recursively ('/' separators).
  - `sameFiles(before, after)` asserts the two snapshots are deepEqual, and prints the differing paths on failure.
  - `ageAll(dir, ms)` sets the mtime of every file under dir to `ms` (used to prove that files are not rewritten).
- Determinism:
  - All clocks are injected (`now`) or set (`utimesSync`). `timeZone: 'UTC'`.
  - The fake's outputs are fixed strings.
  - Nothing outside the sandbox and `os.tmpdir()` is touched (the fake dsda only runs inside its work dir).
  - ~20 tests × 1-4 fake launches (~60 ms each). The file should stay under ~4 s, and `npm test` runs files in
    parallel.

## Interfaces assumed (contract for the code planner)

```js
// scripts/lib/category-run.mjs
export async function processDemos(paths, opts = {})
  // paths: demo file paths (absolute, or relative to process.cwd()), any categories, any order.
  // opts (all optional):
  //   now       ms epoch for the still-recording check       default Date.now()
  //   jobs      max replays in flight (mapPool)               default 1
  //   traceBuild string written to run.json                   default ''
  //   registry  loadRegistry result                           default readRegistryFile(getConfig().dataDir)
  //   timeZone  IANA zone for progress.csv days               default the system zone
  //   tmpDir    where the routine keeps its own temp files (e.g. traceTo); it must be left as found
  //             (anything created there is removed)           default os.tmpdir()
  // getConfig() is read at call time: dataDir (output root), demoDir (fallback category, below),
  // wadDir (via playDemo), traceExe (the exe passed to playDemo as opts.exe; dsdaExe is never used).
  // → { outcomes, categories, failed }
  //   outcomes:   one per input path, in input order
  //   categories: dirs ('<id>/<id><map#>/<name>', '/' separators) whose files were written in this call,
  //               first-seen order; [] when nothing new was recorded
  //   failed:     outcomes.some(o => o.failed)
```

**Outcome** (an object `reportLine` accepts; extra keys are allowed):
`{ file: <base name>, path: <resolved absolute path>, status, failed: boolean, dir?, message?, ... }`

| status | when | extra keys | failed |
|---|---|---|---|
| `finished` | replay has a levelstat | `time`, `timeTics` (Number), `category` (dsda -analysis), `categoryName` (category.json), `newPb` (bool), `run: 'runs/<folder>'` | false |
| `attempt` | unfinished, static tics ≥ `attemptMinTics` | `endTic`, `endTime`, `endSector`, `health`, `cause`, `kills`, `items`, `secrets` (attemptSummary) | false |
| `short` | unfinished, static tics < `attemptMinTics` | `time` = `formatTics(static tics)` | false |
| `indexed` | SHA1 already in the category's index.csv, or a repeat of an earlier SHA1 in the same list | — | false |
| `recording` | `stillRecording({ buf, mtimeMs, now })` | — | false |
| `error` | unknown WAD (demoTarget `retry: true`) | `message` | **true** |
| `error` | unreadable demo, indexed under its file-name category (rule below) | `message` (the parse error) | false |
| `error` | unreadable demo, no category can be found | `message` | false |
| `failed` | `playDemo` returned a non-empty `message` (exit ≠ 0, WAD not found, timeout, no trace, unparsed levelstat), or the attempt trace has no tic rows | `message` | **true** |

`newPb` is true for exactly the demo that `pickPb` names after this call, when `pickPb` named a different SHA1
(or none) before this call. So there is at most one NEW PB per category per call.

**Order per demo:**
1. Read the file and stat it.
2. `stillRecording` → `recording`.
3. `demoTarget(path, buf, registry)`:
   - Error with `retry` → `error` with failed true.
   - Other error → fallback rule.
4. Group by category; read `<dataDir>/<dir>/index.csv` (missing = empty). SHA1 already there → `indexed`.
5. Replay the new readable demos with `playDemo(path, { exe: getConfig().traceExe, traceTo: <file under tmpDir> })`
   through `mapPool(jobs)`.
6. Write each category that has at least one new index row. Then recompute pb.json and progress.csv for it.

**Fallback rule for demos that cannot be placed** (decision; demoTarget error with `retry: false`, e.g. v255,
truncated with no footer, no footer):
- Take the stem of the file name before the first `-` (`strg04m-00050.lmp` → `strg04m`).
- Call `defaultCategory(stem, { folderExists: rel => existsSync(join(getConfig().demoDir, rel)) })`.
- If that resolves, the demo gets an `indexRow` (with its `error`) in `<category.wad>/<category.mapFolder>/<category.name>/`
  and is never replayed. The category is written like any other (category.json if missing, pb/progress
  recomputed).
- Otherwise the outcome is `error` with failed false. Nothing is indexed or written, and the demo is reported
  again on every call (retrying cannot help, so it does not fail the run).

**Files under `<dataDir>/<dir>/`** (written only for a category that gets ≥ 1 new index row; a category with
no new rows is not rewritten at all, so its mtimes stay the same):
- `category.json`:
  - Written only when missing: `defaultCategory(target)` (or the fallback category), as
    `JSON.stringify(obj, null, 2) + '\n'`, keys in `CATEGORY_KEYS` order.
  - An existing file is read and used (`attemptMinTics`, `categoryName`) and never rewritten.
- `index.csv`: `toCsv(mergeIndex(old, new), INDEX_COLUMNS)`. Rows come from `indexRow({ path: <resolved absolute
  path>, buf, mtime: stat.mtime })`, plus `withReplay(row, play)` for replayed demos.
- `runs/<runFolderName(time, number)>/` for each finished replay:
  - `demo.lmp`: a byte copy of the source.
  - `run.json`: `runJson(row, play, { traceBuild, port: parseDemo(buf).port, existing })` where `existing` = the
    folder's old run.json if there is one, written with `JSON.stringify(..., null, 2) + '\n'`.
  - `trace.csv`: the replay's trace. Existing files in the folder (e.g. `notes.md`) are left alone.
- `attempts/attempts.csv`:
  - `toCsv(rows, ATTEMPT_COLUMNS)`: old rows plus the new `attemptRow(row, attemptSummary(trace))`, one per
    SHA1, sorted by number.
  - Whether the file exists when a category has no attempts is not tested (left to the code planner).
- `analysis/pb.json`: `JSON.stringify(pickPb(index, category), null, 2) + '\n'` (`{ "pb": null }` when no
  matching finish).
- `analysis/progress.csv`: `toCsv(progressRows(index, category, { timeZone }), PROGRESS_COLUMNS)`.
- Temp traces are removed. An unfinished demo never leaves a trace file anywhere. playDemo removes its own
  `dra-play-*` work dir.

## Cases
Common demos (in `demos/strg/strg04/`, mtime `T0 - 1 h` unless stated):
- `F189` = `strg04m-00189.lmp`, `demoBuf()` with fake `FINISH()`.
- `A100` = `strg04m-00100.lmp`, `demoBuf({ tics: 400 })` with fake `ATTEMPT()`.
- `S002` = `strg04m-00002.lmp`, `demoBuf({ tics: 100 })` with fake `ATTEMPT({ health: 50, lastTic: 99 })`.

### AC13 — one finished demo into a new category
| # | Test name | Setup | Action | Assertion |
|---|---|---|---|---|
| 1 | processDemos writes category.json and one index row for a finished demo | `setup` with F189; fake `{ [F189]: FINISH() }`; no `data/strg` | `run(ctx, [demo(F189)])` | `catDir('strg04m')/category.json` parsed deepEqual `defaultCategory(demoTarget(F189, buf, REG))`, and `Object.keys` = `CATEGORY_KEYS`. `index.csv` → exactly 1 row deepEqual `{ number: '189', source: demo(F189), sha1: sha1hex(buf), recorded: new Date(T0 - 3600_000).toISOString(), tics: '400', finished: 'true', time: '6:10.17', timeTics: '12956', kills: '224/224', items: '43/114', secrets: '3/3', category: 'UV Max', error: '' }`. The first line of the file is `INDEX_COLUMNS.join(',')` |
| 2 | processDemos builds the run folder of a finished demo | same | same | `runs/` lists exactly `['0610.17_00189']`. `demo.lmp` is equal (Buffer) to the source bytes. `run.json` deepEqual `{ source: demo(F189), number: 189, sha1, recorded, time: '6:10.17', timeTics: 12956, kills: '224/224', items: '43/114', secrets: '3/3', category: 'UV Max', port: DEFAULT_PORT, traceBuild: 'run-trace abc1234', tags: [] }`, and its keys = `RUN_KEYS`. `trace.csv` text === `FINISH_TRACE` |
| 3 | processDemos sets the first finish as the PB and reports NEW PB | same | same | `analysis/pb.json` deepEqual `{ pb: 'runs/0610.17_00189', number: 189, sha1, time: '6:10.17', timeTics: 12956 }`. `analysis/progress.csv` rows deepEqual `[{ date: '2026-11-20', attempts: '1', finishes: '1', finishRate: '1.000', bestTime: '6:10.17', pbSoFar: '6:10.17' }]`. The result deepEqual shape: `outcomes.length === 1`, `categories` deepEqual `['strg/strg04/strg04m']`, `failed === false`. `outcomes[0]` has `status: 'finished'`, `file: F189`, `dir: 'strg/strg04/strg04m'`, `newPb: true`, `run: 'runs/0610.17_00189'`, `failed: false`. `reportLine(outcomes[0])` === `'strg04m-00189.lmp  finished 6:10.17  NEW PB'`. Then `processDemos([], opts)` deepEqual `{ outcomes: [], categories: [], failed: false }` |
| 4 | processDemos replays with the trace build in its own work folder | same; `DRA_DSDA_EXE` left at the sandbox's missing exe | same | `launches()` has length 1, `demo === F189`. The args contain `-trace` and `-fastdemo` = `demo(F189)`. `-config`, `-data` and `-save` are inside `cwd`; `basename(cwd)` starts with `dra-play-`; `existsSync(cwd) === false`. `outcomes[0].status === 'finished'` (it could only finish through the trace exe). `readdirSync(tmp)` deepEqual `[]` |

### AC14 — unfinished attempts
| # | Test name | Setup | Action | Assertion |
|---|---|---|---|---|
| 5 | processDemos records an unfinished demo of 10 s or more in attempts.csv | `setup` with A100, S002; fake `{ [A100]: ATTEMPT(), [S002]: ATTEMPT({ health: 50, lastTic: 99 }) }` | `run(ctx, [demo(A100), demo(S002)])` | `attempts/attempts.csv` → exactly 1 row deepEqual `{ number: '100', sha1: sha1hex(A100 buf), endTic: '399', endTime: '0:11.43', endSector: '12', health: '0', cause: 'death', kills: '5', items: '2', secrets: '1' }`, and its first line is `ATTEMPT_COLUMNS.join(',')`. `outcomes[0]` has `status: 'attempt'`, `endTime: '0:11.43'`, `endSector: 12`, `health: 0`, `cause: 'death'`. `reportLine(outcomes[0])` === `'strg04m-00100.lmp  attempt  ended 0:11.43  sector 12  hp 0  death'` |
| 6 | processDemos keeps a short unfinished demo in index.csv only | same | same | `index.csv` has 2 rows: numbers `['2', '100']` (sorted), both `finished: 'false'`, `error: ''`. There is no `runs/` dir, or it is empty. `launches()` has one entry per demo: the short demo **is** replayed. `outcomes[1]` has `status: 'short'`, `time: formatTics(100)` (`'0:02.86'`). No file named `trace.csv` under `sb.root` other than in `fake-dsda/` (there is none at all here), and `readdirSync(tmp)` is `[]` |
| 7 | processDemos counts only attempts of 10 s or more in progress.csv | same | same | `progress.csv` rows deepEqual `[{ date: '2026-11-20', attempts: '1', finishes: '0', finishRate: '0.000', bestTime: '', pbSoFar: '' }]`. `pb.json` deepEqual `{ pb: null }`. `failed === false` |
| 8 | processDemos uses an existing category.json as written | `setup` with A100, plus `data/strg/strg04/strg04m/category.json` = the default with `attemptMinTics: 1000`, written as hand-formatted JSON (`JSON.stringify(obj)` on one line, no trailing newline); fake `{ [A100]: ATTEMPT() }` | `run(ctx, [demo(A100)])` | `category.json` bytes are unchanged. `outcomes[0].status === 'short'`. No attempts.csv rows (file missing, or header only). `progress.csv` has no rows (header only, or `parseCsv` → `[]`) |

### AC15 — mixed-category list, parallel
Demos: `F189`, `strg04os-00007.lmp` (`O007`, fake `FINISH({ time: '7:00.00', category: 'NoMo 100S' })`) and
`A100`. `F189`'s scenario has `delayMs: 400`, so it finishes last.

| # | Test name | Setup | Action | Assertion |
|---|---|---|---|---|
| 9 | processDemos sends each demo to its own category folder | above | `run(ctx, [demo(F189), demo(O007), demo(A100)], { jobs: 2 })` | `outcomes.map(o => [o.file, o.status, o.dir])` deepEqual `[[F189, 'finished', 'strg/strg04/strg04m'], [O007, 'finished', 'strg/strg04/strg04os'], [A100, 'attempt', 'strg/strg04/strg04m']]` (input order, even though F189 finished last). `strg04m/index.csv` numbers `['100', '189']`; `strg04os/index.csv` numbers `['7']`. `strg04os/category.json` deepEqual the default for `strg04os` (`categoryName: 'NoMo 100S'`). `strg04os/analysis/pb.json` → `runs/0700.00_00007`; `strg04m/analysis/pb.json` → `runs/0610.17_00189`. Each category's progress.csv has 1 row (`strg04m` attempts `'2'`, finishes `'1'`; `strg04os` attempts `'1'`, finishes `'1'`). `strg04os/runs/` = `['0700.00_00007']` |
| 10 | processDemos leaves an untouched category alone | above, plus a pre-made `data/strg/strg04/strg04/` (UV Speed) holding `category.json` and `index.csv` (any content); snapshot it | same | the `strg04/` snapshot is unchanged (sha1 + mtime). `readdirSync(data/strg/strg04)` sorted deepEqual `['strg04', 'strg04m', 'strg04os']` (no other folder created). `categories` deepEqual `['strg/strg04/strg04m', 'strg/strg04/strg04os']` |

### AC16 — incremental
| # | Test name | Setup | Action | Assertion |
|---|---|---|---|---|
| 11 | processDemos rerun on the same list replays nothing and rewrites nothing | the AC15 demos and fake; run once (jobs 2). Then `clear()`, `ageAll(sb.paths.data, T0 - 86400_000)`, and `before = snapshot(sb.paths.data)` | the same `run` again | `launches()` deepEqual `[]`. Every outcome has `status: 'indexed'` and `failed: false`. Every `reportLine` ends in `already indexed`. `categories` deepEqual `[]`. `snapshot(sb.paths.data)` deepEqual `before` (bytes **and** mtimes) |
| 12 | processDemos adds a faster finish and moves the PB to it | after the first run of case 11, add `strg04m-00200.lmp` (`F200`, `demoBuf({ tics: 401 })` so its SHA1 differs, mtime `T0 - 30 min`) with fake `FINISH({ time: '6:05.00', items: '40/114' })`. `clear()`, `ageAll`, snapshot | `run(ctx, [demo(F189), demo(O007), demo(A100), demo(F200)], { jobs: 2 })` | `launches().map(l => l.demo)` deepEqual `[F200]`. Outcomes: the first three are `indexed`; the fourth is `finished`, `newPb: true`, and its line ends `finished 6:05.00  NEW PB`. `strg04m/analysis/pb.json` deepEqual `{ pb: 'runs/0605.00_00200', number: 200, sha1: sha1hex(F200 buf), time: '6:05.00', timeTics: 12775 }`. `strg04m/index.csv` numbers `['100', '189', '200']`, and the rows for 100 and 189 are deepEqual to before. `runs/` sorted = `['0605.00_00200', '0610.17_00189']`. Unchanged in snapshot (sha1 + mtime): every file under `runs/0610.17_00189/`, `attempts/attempts.csv` and the whole `strg04os/` folder. `progress.csv` rows deepEqual `[{ date: '2026-11-20', attempts: '3', finishes: '2', finishRate: '0.667', bestTime: '6:05.00', pbSoFar: '6:05.00' }]`. `categories` deepEqual `['strg/strg04/strg04m']` |
| 13 | processDemos replays a demo once when the list repeats it under another path | F189 in `strg/strg04/`, and the same bytes as `strg/strg04/Success/strg04m/strg04m-00189.lmp`; fake `{ [F189]: FINISH() }` | `run(ctx, [demo(F189), <Success copy>])` | `launches()` has length 1. Outcomes: `['finished', 'indexed']`. `index.csv` has 1 row with `source` = the first path |

### AC17 — demos still being recorded
| # | Test name | Setup | Action | Assertion |
|---|---|---|---|---|
| 14 | processDemos skips a demo that is still being recorded and indexes an old truncated one | `strg04m-00300.lmp` (`R300`) = `demoBuf({ marker: false, footer: false })`, mtime `T0 - 10 s`. `strg04m-00301.lmp` (`T301`) = the same kind of buffer with `tics: 410` (different SHA1), mtime `T0 - 1 h`. Fake `{}` (any launch exits 98) | `run(ctx, [demo(R300), demo(T301)])` | `launches()` deepEqual `[]`. `outcomes[0]` has `status: 'recording'`, `failed: false`, and its line ends `still recording`. `outcomes[1]` has `status: 'error'`, `failed: false`, `message` matching `/no end marker/`. `index.csv` has exactly 1 row: number `'301'`, `tics: '410'`, `finished: ''`, `error` matching `/no end marker/`. No row has sha1 = sha1hex(R300). `category.json` = default `strg04m` (found by the fallback rule from the file name). `result.failed === false` |
| 15 | processDemos picks up the demo once its recording has finished | after case 14: rewrite R300 with `demoBuf()` (complete), mtime `T0 + 100 s`. `set({ [R300]: FINISH({ time: '6:20.00' }) })`, `clear()` | `run(ctx, [demo(R300), demo(T301)], { now: T0 + 120_000 })` | `launches().map(l => l.demo)` deepEqual `[R300]`. Outcomes: `['finished', 'indexed']`. `index.csv` numbers `['300', '301']`, and the 300 row has `finished: 'true'`, `error: ''`. `runs/0620.00_00300/` exists |

### AC18 — unreadable demos, unknown WADs and replay failures
| # | Test name | Setup | Action | Assertion |
|---|---|---|---|---|
| 16 | processDemos indexes an unsupported-format demo with its error and never replays it | `strg04m-00050.lmp` (`V050`) = `demoBuf()` with byte 0 set to 255; fake `{}` | `run` twice on `[demo(V050)]` | 1st: `launches()` `[]`; outcome `status: 'error'`, `failed: false`, `message: 'unsupported demo version 255'`. `index.csv` has 1 row: number `'50'`, sha1, `tics: ''`, `error: 'unsupported demo version 255'`. `pb.json` deepEqual `{ pb: null }`. 2nd: `launches()` still `[]`; outcome `indexed` |
| 17 | processDemos reports an unknown WAD as failed and retries it | `strg04m-00060.lmp` (`U060`) with cmdline `-iwad "DOOM2.WAD" -file "mystery.wad" `; `mystery.wad` written to the sandbox wad dir. Fake `{ [U060]: FINISH({ time: '5:00.00' }) }` | `run(ctx, [demo(U060)])`, then `run(ctx, [demo(U060)], { registry: REG_MYSTERY })` | 1st: outcome `status: 'error'`, `failed: true`, `message` includes `'mystery'`; `result.failed === true`; `launches()` `[]`; `categories` `[]`; `readdirSync(sb.paths.data)` deepEqual `[]` (nothing written). 2nd: outcome `finished`; `launches()` length 1; `data/mystery/mystery04/mystery04m/runs/0500.00_00060/` exists; `result.failed === false` |
| 18 | processDemos reports a failed replay, keeps the good demo and retries the failure | F189 (fake `FINISH()`) and `strg04os-00008.lmp` (`X008`, fake `FAIL`) | `run(ctx, [demo(X008), demo(F189)])`; then `set({ [X008]: FINISH({ time: '7:10.00', category: 'NoMo 100S' }) })`, `clear()`, run again | 1st: `outcomes[0]` has `status: 'failed'`, `failed: true`, `message: 'exit 3: boom: bad wad'`, and its line is `'strg04os-00008.lmp  replay failed: exit 3: boom: bad wad'`. `result.failed === true`. `strg04m` index, runs and pb are written as in case 1-3. `existsSync(data/strg/strg04/strg04os) === false` (a category with no recorded demo gets no folder). `categories` deepEqual `['strg/strg04/strg04m']`. 2nd: `launches().map(l => l.demo)` deepEqual `[X008]`. Outcomes `['finished', 'indexed']`. `strg04os/index.csv` has row number `'8'` with `finished: 'true'`. `result.failed === false` |
| 19 | processDemos reports a missing WAD file as a failed replay without launching | F189, but the sandbox wad dir lacks `STRG.wad` (setup option or `rmSync` after setup); fake `{ [F189]: FINISH() }` | `run(ctx, [demo(F189)])` | outcome `status: 'failed'`, `failed: true`, `message` matching `/WAD not found: STRG\.wad/i`. `launches()` `[]`. `existsSync(catDir('strg04m')) === false` |
| 20 | processDemos reports an unreadable demo with no matching demo folder and indexes nothing | `strg05m-00001.lmp` = `demoBuf()` with byte 0 = 255, written under `demos/strg/strg04/` (no `demos/strg/strg05/` exists); fake `{}` | `run` twice on it | each run: outcome `status: 'error'`, `failed: false`, and `message` matches `/unsupported demo version 255/` (it may add the fallback reason). `readdirSync(sb.paths.data)` deepEqual `[]`. `result.failed === false`. `launches()` `[]` |

### AC19 — existing run folders and the user's files are safe
Setup: F189 (fake `FINISH()`) plus a scratch run folder `data/strg/strg04/strg04m/runs/0610.17_00189/` with
these files, and no index.csv or category.json:
- `demo.lmp` = `'old'`
- `trace.csv` = `'old trace\n'`
- `notes.md` = `'my notes\r\n'`
- `run.json` = `{ source: 'C:\\old\\strg04m-00189.lmp', number: 189, recorded: '2026-01-01T00:00:00.000Z', time: '6:10.17', timeTics: 12956, kills: '224/224', items: '43/114', secrets: '3/3', category: 'UV Max', port: 'dsda-doom 0.29.4', traceBuild: 'run-trace 506ee5e', tags: ['x'], note: 'user key' }` (one-space indent, like the real scratch files)

`ageAll(sb.root, T0 - 2 days)`.

| # | Test name | Setup | Action | Assertion |
|---|---|---|---|---|
| 21 | processDemos rebuilds an existing run folder in place and keeps the user's notes and tags | above | `run(ctx, [demo(F189)])` | `runs/` still lists exactly `['0610.17_00189']`. `demo.lmp` equals the source bytes. `trace.csv` === `FINISH_TRACE`. `run.json` deepEqual `runJson(<index row from index.csv>, { time: '6:10.17', timeTics: 12956, kills: '224/224', items: '43/114', secrets: '3/3', category: 'UV Max' }, { traceBuild: 'run-trace abc1234', port: DEFAULT_PORT, existing: <old object> })`: in particular `tags` deepEqual `['x']`, `note === 'user key'`, `traceBuild === 'run-trace abc1234'`, `sha1` present, `source === demo(F189)`. Its keys are `[...RUN_KEYS, 'note']`. `notes.md` bytes and mtime are unchanged |
| 22 | processDemos writes nothing outside the category folder and never touches the source demo | above; `before = snapshot(sb.root)` taken after `ageAll`, minus `fake-dsda/` and `tmp/` | same | the source demo has the same bytes, the same `mtimeMs`, and still exists at its path. `after = snapshot(sb.root)` minus `fake-dsda/` and `tmp/`: every path in `before` that is not under `data/strg/strg04/strg04m/` has an identical entry in `after`, and every path new in `after` starts with `data/strg/strg04/strg04m/`. `readdirSync(tmp)` deepEqual `[]`. The work dir of every launch (`launches()[i].cwd`) no longer exists |

### Infrastructure (test/unit/harness.test.mjs)
| # | Test name | Setup | Action | Assertion |
|---|---|---|---|---|
| 23 | fake dsda-doom picks a per-demo scenario from -fastdemo and logs every launch | temp dir with a scenario `{ argsDir, files: { 'levelstat.txt': 'top' }, byDemo: { 'b.lmp': { files: { 'trace.csv': 'b' }, exitCode: 4 } } }`; two empty cwd dirs | `spawnSync(process.execPath, [FAKE, '-fastdemo', join('x', 'a.lmp'), '-nodraw'], { cwd: cwdA, env })` and the same with `b.lmp` in cwdB | a: exit 0, `cwdA/levelstat.txt` === `'top'`, no trace.csv. b: exit 4, `cwdB/trace.csv` === `'b'`, no levelstat.txt (the entry's `files` replaces the top level). argsDir holds 2 files, whose `demo` values sorted are `['a.lmp', 'b.lmp']`, and each has `args`/`cwd`. A run with `delayMs: 200` takes ≥ 150 ms |

## Expected RED
- `scripts/lib/category-run.mjs` does not exist. Each of cases 1-22 calls `loadRun()` inside the test body, so
  each fails on its own with `ERR_MODULE_NOT_FOUND` (`Cannot find module …/scripts/lib/category-run.mjs`).
  `setup`/`useFake` run before the import and must not throw. If one does, the failure is in the helpers: fix
  the test file.
- A useful extra check (the RED step's "stub check"): with a temporary stub
  `export async function processDemos() { return { outcomes: [], categories: [], failed: false } }`, every case
  1-22 must fail on an assertion (missing file / wrong length / wrong status). None may pass. Delete the stub
  afterwards. Case 3's empty-list assertion comes after its file assertions, so case 3 still fails.
- Case 23 (fake dsda infrastructure) passes at RED: it tests the helper changed in the same step, and it is not
  a feature test. If it fails, the helper change is wrong.
- Expected `npm test`: 483 pass (482 + case 23), 22 fail, all 22 in `category-run.test.mjs`. Any failure in
  another file (for example `dsda.test.mjs`, `demo-cli.test.mjs`, which use the fake) means the helper change
  broke an existing scenario: fix the helper.

## Notes for the code planner
- `playDemo` uses `opts.exe || cfg.dsdaExe`, so the routine must pass `exe: getConfig().traceExe`. The trace
  is written as `trace.csv` in the work dir and copied to `traceTo`. Put `traceTo` under `opts.tmpDir`
  (e.g. a `mkdtemp(join(tmpDir, 'dra-cat-'))` removed in `finally`).
- A replay counts as failed whenever `play.message !== ''`. That includes `no trace written`, `exit N: …`,
  `WAD not found: …` (thrown by `resolveWad` before launch), and timeouts.
- `demoTarget(path, …)` reads only the base name. The fallback uses `defaultCategory(stem, { folderExists })`
  against `getConfig().demoDir`.
- Write files via temp + rename where convenient (feature-plan risk note). This is not tested.
- `recorded` comes from `stat.mtime` (a Date). The tests set mtimes to whole milliseconds.

## Decisions (made while planning; for approval)
1. **Unplaceable demos:** the file-name category (`defaultCategory(stem, { folderExists })` on the configured
   demo dir).
   - If it resolves, the demo is indexed there with its error and never retried.
   - If it does not resolve, it is reported as `error` with **`failed: false`**. Nothing is written, and it is
     reported again on later calls. Retrying cannot help, so it does not make the CLI exit 1.
   - The truncated old file in AC17 goes through this same rule. It has no footer, so demoTarget cannot place it.
2. **Unknown WAD** → `status: 'error'`, `failed: true` (retryable), no fallback to the file name.
3. A category is created or written **only when it gets at least one new index row**:
   - A failed replay alone creates no folder.
   - A rerun with nothing new rewrites nothing (mtimes unchanged).
   - `categories` lists only the categories that were written.
4. `newPb`: at most one per category per call (the PB after the call, if it changed).
5. index.csv `source` = the resolved absolute path (matches the scratch run.json `source`). run.json `port` = the
   footer PORTNAME.
6. Two new optional options beyond the brief:
   - `timeZone`, so progress dates are deterministic.
   - `tmpDir`, so the "temp files removed" check does not depend on the shared OS temp folder.
7. The same SHA1 twice in one list is replayed once; the second copy is `indexed`.

## Ambiguities
- Whether `attempts/attempts.csv` should exist (header only) for a category with no attempts is left open.
- A path that does not exist or cannot be read is not covered. Suggested: `error` with `failed: true` and
  nothing indexed. Left to the CLI ACs if needed.
- The fallback category's `wad` comes from the file name / demo folder, not the registry. It can differ from the
  registry id when the user's demo folder is named differently (the feature plan's open question 2).

## Decisions at approval (orchestrator, fast mode, 2026-11-27)
1-4, 6 as proposed.
5. `index.csv` and `run.json` `source`: path relative to the configured demo dir with `/` separators when the demo is
   inside it (portable, no user home in tracked files); absolute only for demos outside it. port as proposed.
- A category that gets written always has `attempts/attempts.csv` (header only when there are no attempts).
- A path that doesn't exist or can't be read: `error`, `failed: true`, nothing indexed.
