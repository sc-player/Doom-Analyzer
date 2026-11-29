# BL12 batches 3-5 test plan (AC8-AC18): the folder is the map, BL11 review items, intent.csv

Covers batch 3 (AC8-AC11: map key from the folder, placement inside/outside the demo dir, `wad`/`map` columns and the
folder reference, the mismatch flag), batch 4 (AC12-AC15: views only from error-free rows, one UV Speed rule,
`checkCategory`, invalid category.json warnings) and batch 5 (AC16-AC18: `applyIntent`, intent.csv on every write,
`processDemos([], { maps })`). Baseline: `npm test` = 676 pass, 0 fail (after batches 1-2).

Commits: batch 3 is one commit (AC9 together with the integration fixture change). AC12, AC13, AC14 and AC15 each
commit alone, and so do AC16, AC17 and AC18. Each "Existing tests that change" entry names the AC whose commit
carries it.

Out of scope here: AC19+ (`update <path>`, removal of `resolveMap`/`mapDemos`/`splitName`). `resolveMap` and `mapDemos`
stay exported and their unit tests stay unchanged. The CLI `update <map>` still lists through `mapDemos`, so its
expected output changes with AC9 (see the CLI section).

## Interfaces assumed (contract for the code planner)

All in `scripts/lib/category.mjs` unless noted.

### `demoTarget(fileName, buf, registry, { folder } = {})` (AC8)
- `folder`: the demo's folder relative to the demo dir, as found on disk (`Strg/Strg04`, `Strg\Strg04\`, `strg/strg04/Success/strg04o`).
  `undefined`, `null` or `''` mean "no folder". That covers a demo outside the demo dir, and a demo directly in the
  demo dir: both are placed by the recorded WAD/map, as today.
- With a non-empty folder:
  - `dir` = the folder lower case, `\` turned into `/`, with no leading or trailing `/`. `mapFolder` = the last segment of `dir`.
  - `wad` = the identified id, lower case: the registry id when known, else the unknown footer WAD's base name
    (`identifyWad(...).id`, already lower case). `map` = the recorded map (`MAP05`). `intended` and `stem` are as today.
  - An unknown WAD is **not** an error. There is no `error` key and no `retry` key.
  - Every other failure (version, truncated, no footer, footer names no WAD) is still `{ error, retry: false }`.
- Without a folder: unchanged (an unknown WAD is still `{ error, retry: true }`).
- The success shape is unchanged: `{ wad, mapFolder, map, intended, stem, dir }`.

### Placement in `processDemos` (scripts/lib/category-run.mjs, AC9)
- `inspect` computes `sourceOf(abs, demoDir)`. When that is relative (inside the demo dir), the folder is its directory
  part (`'strg/strg04/Success/strg04o'`, or `''` for a file in the demo dir itself). `inspect` passes `{ folder }` to
  `demoTarget`.
- Inside, with a non-empty folder:
  - when `demoTarget` succeeds, the item goes to `target.dir`;
  - when it fails (unreadable, no footer, no WAD), the item still goes to the folder's key. Its `map` is `{ dir: key,
    mapFolder: last segment, wad: '', map: '' }` and `problem` is the error. It is indexed with that error and never
    replayed, as today's fallback rows are.
- Outside (or directly in the demo dir): `demoTarget` without a folder. An unknown WAD gives `{ status: 'error', failed: true }`
  (retryable), as today. Any other error gives `{ status: 'error', failed: false, message: target.error }` with
  **exactly** the demoTarget message. Nothing is indexed and no data folder is created.
- The `resolveMap` fallback in `inspect` is removed. `resolveMap` stays exported (CLI `update` uses it until AC19).
- `res.maps` lists map keys in first-seen order (`'strg/strg04'`, `'strg/strg04/success/strg04o'`). Data goes to
  `<dataDir>/<key split on '/'>`.

### `INDEX_COLUMNS` and `indexRow` (AC10)
```js
INDEX_COLUMNS = ['file', 'intended', 'source', 'sha1', 'recorded', 'wad', 'map', 'tics', 'finished', 'time',
                 'timeTics', 'kills', 'items', 'secrets', 'category', 'satisfied', 'error'];
```
- `indexRow({ path, buf, mtime, wad = '', map = '' })`: `wad`/`map` are copied as given (strings). `processDemos` passes
  the demoTarget's `wad`/`map`. A row placed with a problem gets `''` for both.

### `folderReference(rows)` (new export, AC10)
- Considers rows with `error === ''` and non-empty `wad` and `map`. Counts each `(wad, map)` pair. The pair with the
  highest count wins. A tie goes to the pair whose earliest `recorded` (ISO string comparison) is earliest. Input order
  never matters.
- Returns `{ wad, map }`, or `null` when no row qualifies. Does not mutate.

### `mismatchOf(row, reference)` (new export, AC10)
- Returns `''` when `reference` is null, when the row has an error, when its `wad` or `map` is empty, or when both
  equal the reference (plain string equality).
- Otherwise it returns `'recorded <row.wad> <row.map>; folder is <ref.wad> <ref.map>'`, e.g.
  `'recorded strg MAP05; folder is strg MAP04'`.

### `defaultCategory({ wad, mapFolder, map, code, dir })` (AC10)
- `source = dir ?? \`${wad}/${mapFolder}\``. Everything else is unchanged: `name = mapFolder + code`, so the o view of
  `strg/strg04/success/strg04o` is `strg04oo`.
- In `processDemos` a new view's default takes `wad`/`map` from `folderReference(merged)`. It falls back to the first
  demo's target when the reference is null. `mapFolder` is the last segment of the key and `dir` is the key.

### Mismatch outcome and `reportLine` (AC11)
- `finished`, `attempt` and `short` outcomes of demos indexed in this batch carry `mismatch: mismatchOf(row,
  folderReference(merged))` when it is non-empty. The key is absent otherwise. `indexed` and `error` outcomes never
  carry it.
- `reportLine`: when `o.mismatch` is a non-empty string, append `'  (' + o.mismatch + ')'` at the very end of the line,
  after `NEW PB: ...`. Nothing else changes.

### `mapViews(index)` (AC12)
- Only rows with `error === ''` contribute (their intended code, satisfied codes, UV Speed).

### One UV Speed rule (AC13)
- `countsForSpeed` is no longer exported or defined. The string `countsForSpeed` appears nowhere in `scripts/`
  (comments included). `countsFor(row, '')` is unchanged.

### `checkCategory(obj, code)` (new export, AC14)
Returns an array of strings, `[]` when valid. The checks run in this order:
1. `obj` is not a plain object (null, an array, a string ...): return `['must be a JSON object']` and stop.
2. `obj.category !== code`: `category must be "<code>" (got <JSON.stringify(obj.category)>)`, e.g.
   `category must be "m" (got "o")`.
3. Each key not in `CATEGORY_KEYS`, in the object's key order: `unknown key "<key>"`.
4. `attemptMinTics` that is neither `null` nor an integer >= 0:
   `attemptMinTics must be null or a whole number >= 0 (got <JSON.stringify(value)>)`. So it reads `(got -1)`,
   `(got "350")` or `(got 1.5)`. A missing `attemptMinTics` is allowed (it means automatic).
- Missing keys are not reported. Values of `name`, `wad`, `mapFolder`, `map`, `categoryName`, `skill` and `source` are not checked.
- Does not mutate `obj`.

### Warnings from `processDemos` (AC15, AC17)
- The result is always `{ outcomes, maps, failed, warnings }`, and `warnings` is an array of strings (`[]` when there
  are none).
- `loadView`: a category.json that is not valid JSON gives one warning starting
  `'<key>/<view>/category.json: not valid JSON'` (the parse message may follow). A parsed one with problems gives one
  warning per `checkCategory` problem: `'<key>/<view>/category.json: <problem>'`, e.g.
  `'strg/strg04/strg04m/category.json: category must be "m" (got "o")'`. In both cases the view is computed with
  `defaultCategory(...)`, and the file is left untouched (not rewritten, same mtime). Each view is checked once per run.
- `scripts/category.mjs` prints each warning on stderr as `warning: <text>`. Warnings do not change the exit code.

### `applyIntent(index, intentRows)` (new export, AC16)
- `intentRows`: parsed intent.csv rows `{ file, code }`. Both values are trimmed. `code` is compared lower case, and
  `''` means UV Speed.
- Returns `{ index, warnings }`. In the returned `index`, every row's `intended` is **recomputed from its file name**
  (`intendedCode(file) ?? '?'`) and then overridden by the last valid intent line for that file. That way, removing a
  line restores the name's intent. A line matches a row when `demoKey(line.file)` equals `demoKey(row.file)`, or
  `demoKey(line.file + '.lmp')` equals it (case-insensitive, with or without `.lmp`).
- Warnings, in intent-row order:
  - a file matching no row: `no demo named <file as written>`;
  - a code not in `CATEGORIES`: `unknown category code "<code>" for <file as written> (ignored)` (the line is skipped).
- Inputs are not mutated. Other columns are kept as they are.

### intent.csv in `processDemos` (AC17)
- `data/<key>/intent.csv` (columns `file,code`) is read whenever a map is written. A missing file means no intent rows.
- `g.merged = applyIntent(mergeIndex(index, newRows), intentRows).index`. Each warning is reported as
  `'<key>/intent.csv: <warning>'`.
- Unfinished new demos are classified with the applied intent (the attempt cutoff uses that view). Outcomes carry the
  applied `intended`, and the finished counts note uses it too.
- attempts.csv: every row's `intended` equals the merged index's `intended` for that file.
- run.json: a run folder (`runs/<runFolderName(time, file)>/run.json`) whose `intended` differs from the merged row is
  rewritten with the new `intended`. Every other key, and the key order, is kept. A missing run folder is skipped.
- Nothing is replayed because of intent.csv. intent.csv itself is never written.

### `processDemos(paths, { maps })` (AC18)
- `maps`: map keys (`'strg/strg04'`, lower case, `/`). After the demos are processed, each listed key whose
  `data/<key>/index.csv` exists, and which was not already written in this run, is **refreshed**. That means the same
  merge, intent and view computation as a write, with no new rows and no replay. A key without index.csv is skipped
  silently and nothing is created for it.
- `res.maps` = written and refreshed keys, in first-seen order (demo groups first, then `maps`).
- **No unchanged file is rewritten.** writeMap (and the refresh) skips a file whose new content equals the bytes on disk,
  so mtimes stay as they were. This applies to index.csv, attempts.csv, run.json, pb.json and progress.csv.
- `processDemos([])` and `processDemos([], {})` return `{ outcomes: [], maps: [], failed: false, warnings: [] }`.

## Cases

Helpers referenced below already exist unless marked NEW. In `category.test.mjs`: `demo()`, `REG`, `row()`, `fin()`,
`unf()`, `STRG04M`, `STRG04M_VIEW`, `COLUMNS`, `VIEW_CODES`, `FLAGS_189`. In `category-run.test.mjs`: `setup`
(`put(name, { buf, mtimeMs, dir })`), `useFake`, `run`, `demoBuf({ tics, footer, cmdline, map })`, `FINISH`, `ATTEMPT`,
`NOMO_100S`, `readCsv`, `readJson`, `files`, `pbJson`, `progress`, `lsSorted`, `mapDir`, `viewDir`, `defaultText`,
`day`, `snapshot`, `sameFiles`, `ageAll`, `setMtime`, `sortedBy`, `T0`, `HOUR`, `DAY`, `REG`, `REG_MYSTERY`.

NEW helper in category-run.test.mjs (top level, near `mapDir`):
`const keyDir = (sb, key) => join(sb.paths.data, ...key.split('/'));` and
`const outsideDemo = (ctx, name, buf, mtimeMs = T0 - HOUR) => { const p = join(ctx.sb.root, 'elsewhere', name); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, buf); setMtime(p, mtimeMs); return p; };`
(the AC7 test and `records an absolute source…` can keep their inline code).

### AC8: map key from the folder (category.test.mjs, NEW describe `demoTarget with a folder (BL12 AC8)`)

| Test | Setup | Action | Assertion |
|---|---|---|---|
| `demoTarget takes the map key from the folder, even for an unknown WAD on another map` | `buf = demo({ cmdline: '-iwad DOOM2.WAD -file Mystery.WAD', map: 5 })` | `demoTarget('strg04m-00189.lmp', buf, REG, { folder: 'Strg/Strg04' })` | deep-equals `{ wad: 'mystery', mapFolder: 'strg04', map: 'MAP05', intended: 'm', stem: 'strg04m-00189', dir: 'strg/strg04' }`; `!('error' in r)`, `!('retry' in r)` |
| `demoTarget lower-cases a backslash folder, uses the registry id, and falls back without a folder` | `demo({ cmdline: '-iwad DOOM2.WAD -file STRG_v1.WAD' })`; `demo({ footer: false })` | `demoTarget('strg04o-00009.lmp', buf, REG, { folder: 'Strg\\Strg04\\Success\\Strg04o\\' })`; then the same buf with `{ folder: '' }` and with no options; then the no-footer buf with `{ folder: 'strg/strg04' }` | first: `{ wad: 'strg', mapFolder: 'strg04o', map: 'MAP04', intended: 'o', stem: 'strg04o-00009', dir: 'strg/strg04/success/strg04o' }`. With `''` and without options: `{ ...STRG04M, intended: 'o', stem: 'strg04o-00009' }` (recorded placement). No-footer with folder: `r.error` matches `/footer/i` and `r.retry === false` |

### AC9: placement in processDemos (category-run.test.mjs, NEW describe `processDemos: the folder is the map (BL12 AC9)`)

| Test | Setup | Action | Assertion |
|---|---|---|---|
| `a demo in the demo dir goes to its folder, one outside or at the top by its recorded WAD/map` | `setup(t)`. Put `x.lmp` = `demoBuf({ tics: 400 })` in `strg/strg04`, `y.lmp` = `demoBuf({ tics: 401 })` in `strg/strg04/Success/strg04o`, `bad.lmp` = `demoBuf({ tics: 402, footer: false })` in `strg/strg04`, `top.lmp` = `demoBuf({ tics: 404 })` directly in the demo dir (`dir: ''` won't work with `put`, so write `join(sb.paths.demos, 'top.lmp')` and setMtime), and `z = outsideDemo(ctx, 'z.lmp', demoBuf({ tics: 403 }))`. Fake: `ATTEMPT()` for x, y, z, top | `run(ctx, [x, y, bad, z, top])` | (1) statuses `['attempt', 'attempt', 'error', 'attempt', 'attempt']`. (2) `outcomes.map(o => o.dir)` = `['strg/strg04', 'strg/strg04/success/strg04o', 'strg/strg04', 'strg/strg04', 'strg/strg04']`. (3) `outcomes[2]`: `failed false`, `message === 'no dsda-doom footer (cannot tell the WAD)'`. (4) `res.maps` = `['strg/strg04', 'strg/strg04/success/strg04o']`. (5) `sortedBy(readCsv(<strg/strg04>/index.csv), 'file')` maps to `[file, error]`: `[['bad.lmp', 'no dsda-doom footer (cannot tell the WAD)'], ['top.lmp', ''], ['x.lmp', ''], ['z.lmp', '']]`. The bad row's source is `'strg/strg04/bad.lmp'`, top's is `'top.lmp'`. (6) `readCsv(keyDir(sb, 'strg/strg04/success/strg04o') + '/index.csv')` files `['y.lmp']`, source `'strg/strg04/Success/strg04o/y.lmp'`; its attempts.csv files `['y.lmp']`. (7) `fake.launches().map(l => l.demo).sort()` = `['top.lmp', 'x.lmp', 'y.lmp', 'z.lmp']` (bad never replayed). (8) `readdirSync(<data>/strg/strg04).sort()` = `['attempts.csv', 'index.csv', 'success']` (lower case; no views, since every intent is `?`) |
| `a demo with an unknown WAD in the demo dir is replayed and indexed in its folder` | `setup(t, { 'strg04m-00060.lmp': { buf: demoBuf({ cmdline: '-iwad "DOOM2.WAD" -file "mystery.wad" ' }) } }, { wads: { 'mystery.wad': '' } })`, fake `FINISH({ time: '5:00.00' })` | `run(ctx, [demo])` (registry `REG`, no mystery) | `outcomes[0].status === 'finished'`, `failed false`, `dir 'strg/strg04'`, `res.failed false`, one launch, `lsSorted(mapDir/runs)` = `['0500.00_strg04m-00060']`, `readdirSync(sb.paths.data)` = `['strg']` (no `mystery/`) |
| `an unreadable demo outside the demo dir is an error and is not placed by its file name` (replaces `reports an unreadable demo with no matching demo folder…`) | `setup(t)`, `mkdirSync(<demos>/strg/strg04)`, and also put a readable `strg04m-00002.lmp` there (not run). `out = outsideDemo(ctx, 'strg04m-00001.lmp', buf)` with `buf[0] = 255`. Fake `{}` | `run(ctx, [out])` twice | each run: `status 'error'`, `failed false`, `message === 'unsupported demo version 255'` (exact, no `(cannot …)` suffix), `readdirSync(data)` = `[]`, `res.maps` = `[]`, no launches |

### AC10: `wad`/`map` columns and the folder reference

category.test.mjs (NEW describe `folderReference / mismatchOf (BL12 AC10)`, plus additions as noted):

| Test | Setup | Action | Assertion |
|---|---|---|---|
| `INDEX_COLUMNS lists the index.csv columns in order` (existing; `COLUMNS` gains `'wad', 'map'` after `'recorded'`) | — | — | deep-equals the 17 columns above |
| `indexRow records the recorded WAD and map it is given` (in `indexRow / withReplay / mergeIndex`) | `B`, `P`, `mtime` | `indexRow({ path: P, buf: B, mtime, wad: 'strg', map: 'MAP04' })` and without wad/map | first: `r.wad === 'strg'`, `r.map === 'MAP04'`, keys = `INDEX_COLUMNS`. Second: both `''` |
| `folderReference is the most common recorded WAD/map among error-free rows` | R(n) = `2026-11-20T1n:00:00.000Z`. Rows: `(strg, MAP05)` recorded R(0); `(strg, MAP04)` at R(1), R(2), R(3); two error rows `(strg, MAP05, error 'x')` at R(4) and R(5); one legacy row with `wad ''`, `map ''` | `folderReference(rows)`, and on the rows reversed | `{ wad: 'strg', map: 'MAP04' }` both times (the error rows would tie MAP05 at 3 and win the tie on R(0)); input unchanged (structuredClone compare) |
| `folderReference breaks a tie by the earliest recorded and is null without usable rows` | `[(strg, MAP04) at R(1), (strg, MAP05) at R(0)]`; `[]`; `[(strg, MAP04, error 'x')]` | `folderReference` | `{ wad: 'strg', map: 'MAP05' }`, `null`, `null` |
| `mismatchOf flags only an error-free row recorded elsewhere` | `ref = { wad: 'strg', map: 'MAP04' }` | `mismatchOf` on rows (strg, MAP04), (strg, MAP05), (mystery, MAP04), (strg, MAP05, error 'x'), (`''`, `''`); and (strg, MAP05) with ref `null` | `''`, `'recorded strg MAP05; folder is strg MAP04'`, `'recorded mystery MAP04; folder is strg MAP04'`, `''`, `''`, `''` |
| `defaultCategory takes its source from the map key` (in `defaultCategory`) | — | `defaultCategory({ wad: 'strg', mapFolder: 'strg04o', map: 'MAP04', code: 'o', dir: 'strg/strg04/success/strg04o' })` | deep-equals `{ name: 'strg04oo', wad: 'strg', mapFolder: 'strg04o', map: 'MAP04', category: 'o', categoryName: 'NoMo', skill: 4, source: 'strg/strg04/success/strg04o', attemptMinTics: null }` |

category-run.test.mjs (NEW describe `processDemos: recorded WAD/map (BL12 AC10-AC11)`):

| Test | Setup | Action | Assertion |
|---|---|---|---|
| `a new view takes wad and map from the folder reference, not the first demo` | in `strg/strg04`: `strg04m-00001.lmp` = `demoBuf({ tics: 409, map: 5 })`, `strg04m-00002.lmp` = `demoBuf({ tics: 410 })`, `strg04m-00003.lmp` = `demoBuf({ tics: 411 })`. Fake: 00001 `FINISH({ time: '6:30.00', map: 'MAP05' })`, 00002 and 00003 `ATTEMPT()` | `run(ctx, [00001, 00002, 00003])` | `res.maps` = `['strg/strg04']`; `readdirSync(data/strg)` = `['strg04']`; `strg04m/category.json` text === `defaultText('m')` and `strg04/category.json` === `defaultText('')` (map `MAP04`); index rows `[file, wad, map]` sorted by file = `[[00001, 'strg', 'MAP05'], [00002, 'strg', 'MAP04'], [00003, 'strg', 'MAP04']]` |

### AC11: mismatch flagged in the report line

category.test.mjs, `reportLine` describe:

| Test | Setup | Action | Assertion |
|---|---|---|---|
| `reportLine ends the line with a recorded WAD/map mismatch` | `M = 'recorded strg MAP05; folder is strg MAP04'` | `reportLine({ ...F189, intended: 'm', counts: ['', 'm'], newPb: ['strg04m'], mismatch: M })`; `reportLine({ file: 'x.lmp', status: 'attempt', endTime: '0:11.43', endSector: 12, health: 0, cause: 'death', intended: 'm', mismatch: M })`; same finished with `mismatch: ''` | `'strg04m-00189.lmp  finished 6:10.17  NEW PB: strg04m  (recorded strg MAP05; folder is strg MAP04)'`; `'x.lmp  attempt  ended 0:11.43  sector 12  hp 0  death  (recorded strg MAP05; folder is strg MAP04)'`; `'strg04m-00189.lmp  finished 6:10.17  NEW PB: strg04m'` |

category-run.test.mjs (same new describe as AC10):

| Test | Setup | Action | Assertion |
|---|---|---|---|
| `a demo recorded on another map stays in its folder and its line names the mismatch` | `afterFirst(t)` (strg/strg04 with F189, A100, O007, S002, all MAP04). Then put `strg04m-00500.lmp` = `demoBuf({ tics: 412, map: 5 })` and `strg04m-00501.lmp` = `demoBuf({ tics: 413 })` (mtime `NEW_MTIME`). Fake: 00500 `FINISH({ time: '6:30.00', map: 'MAP05' })`, 00501 `ATTEMPT()` | `run(g, [...g.paths, p500, p501], { jobs: 2 })` | `res.outcomes.map(reportLine)` = four `'… already indexed'` lines, then `'strg04m-00500.lmp  finished 6:30.00  (recorded strg MAP05; folder is strg MAP04)'` and `'strg04m-00501.lmp  attempt  ended 0:11.43  sector 12  hp 0  death'`. `outcomes[4].mismatch` is that text and `!('mismatch' in outcomes[5])`. `outcomes[4].dir === 'strg/strg04'`; `readdirSync(data/strg)` = `['strg04']`; the 00500 index row has `wad 'strg'`, `map 'MAP05'`; `lsSorted(mapDir/runs)` includes `'0630.00_strg04m-00500'` |

### AC12: only error-free demos create views (category.test.mjs, `countsFor / mapViews`)

| Test | Setup | Action | Assertion |
|---|---|---|---|
| `mapViews ignores rows with an error, even finished ones` | `[unf({ n: 1 }), row({ file: 'strg04o-00002.lmp', intended: 'o', sha1: 'e2', finished: 'true', category: 'NoMo 100S', satisfied: 'o;os', error: 'unsupported demo version 255' })]` | `mapViews` | `['m']` |

### AC13: one UV Speed rule (category.test.mjs; the describe is renamed `satisfiedCategories (BL11 AC1-AC4)`)

| Test | Setup | Action | Assertion |
|---|---|---|---|
| `countsForSpeed is gone: countsFor(row, '') is the only UV Speed rule` | read `scripts/lib/category.mjs` and `scripts/lib/category-run.mjs` (`readFileSync(new URL('../../scripts/lib/…', import.meta.url), 'utf8')`) | — | `category.countsForSpeed === undefined`; neither source text contains `'countsForSpeed'` |
| CASES loop (existing, rewritten) | NEW local `speedOf = c => countsFor(row({ finished: 'true', category: c.flags?.category ?? '', satisfied: satisfiedCategories(c.flags, c.totals).join(';') }), '')` | `if (c.speed !== undefined) assert.equal(speedOf(c), c.speed)` | every existing `speed` value holds under the row rule, except `flags without a category line…`: drop its `speed: true` (a row without dsda-doom's label counts for nothing; `countsFor`'s own test `a finished run without dsda-doom's label…` covers that) |
| `every lettered label printed by dsda-doom is in the satisfied set` (existing) | — | replace both `countsForSpeed(c.flags)` calls with `speedOf(c)` | unchanged expectations |

### AC14: `checkCategory` (category.test.mjs, NEW describe `checkCategory (BL12 AC14)`; add `checkCategory` to the destructured imports)

`V = defaultCategory({ wad: 'strg', mapFolder: 'strg04', map: 'MAP04', code: 'm' })`.

| Test | Setup | Action | Assertion |
|---|---|---|---|
| `checkCategory accepts a valid view, including user edits` | `{ ...V, name: 'my max', attemptMinTics: 200 }`, `V`, `{ ...V, attemptMinTics: 0 }`, `defaultCategory({ …, code: '' })` with code `''`; also `{ ...V }` without `attemptMinTics` | `checkCategory(obj, 'm' or '')` | `[]` each; inputs unchanged (structuredClone compare) |
| `checkCategory reports a category that is not the view's code` | `{ ...V, category: 'o' }` | `checkCategory(obj, 'm')` | `['category must be "m" (got "o")']` |
| `checkCategory reports each unknown key` | `{ ...V, pattern: 'x', note: 'y' }` | `checkCategory(obj, 'm')` | `['unknown key "pattern"', 'unknown key "note"']` |
| `checkCategory reports an attemptMinTics that is not a whole number >= 0` | `attemptMinTics` = `-1`, `'350'`, `1.5` | `checkCategory({ ...V, attemptMinTics: v }, 'm')` | `['attemptMinTics must be null or a whole number >= 0 (got -1)']`, `(got "350")`, `(got 1.5)` |
| `checkCategory lists several faults in check order` | `{ ...V, attemptMinTics: -1, category: 'o', pattern: 1 }` | `checkCategory(obj, 'm')` | `['category must be "m" (got "o")', 'unknown key "pattern"', 'attemptMinTics must be null or a whole number >= 0 (got -1)']` |
| `checkCategory refuses a value that is not an object` | `null`, `[]`, `'m'` | `checkCategory(v, 'm')` | `['must be a JSON object']` each |

### AC15: invalid category.json is reported, not used

category-run.test.mjs (NEW describe `processDemos: category.json check (BL12 AC15)`):

| Test | Setup | Action | Assertion |
|---|---|---|---|
| `a category.json with problems is reported, left as written, and the view uses the default` | `givenMap(t)`. Write `strg04m/category.json` = `JSON.stringify({ ...defaultCategory(m), category: 'o', attemptMinTics: -1 }, null, 2) + '\n'`, `ageAll(data, T0 - 2 * DAY)`, then take a snapshot of that file | `run(g, g.paths, { jobs: 2 })` | `res.warnings` = `['strg/strg04/strg04m/category.json: category must be "m" (got "o")', 'strg/strg04/strg04m/category.json: attemptMinTics must be null or a whole number >= 0 (got -1)']`; `pbJson(strg04m)` = `g.PB189` (not the o PB); `outcomes[3].status === 'short'` (S002 under the default cutoff 350, not -1); `progress(strg04m)` = `[day('2', '1', '0.500', '6:10.17', '6:10.17')]`; the file is unchanged (sha1 and mtime); `res.failed === false` |
| `a category.json that is not valid JSON is reported and the view uses the default` | `givenMap(t)`, `strg04m/category.json` = `'{ not json\n'` | `run(g, g.paths, { jobs: 2 })` | resolves (today it throws); `res.warnings.length === 1` and it matches `/^strg\/strg04\/strg04m\/category\.json: not valid JSON/`; `pbJson(strg04m)` = `g.PB189`; the file text is still `'{ not json\n'` |

category-cli.test.mjs (NEW describe `scripts/category.mjs warnings (BL12 AC15)`):

| Test | Setup | Action | Assertion |
|---|---|---|---|
| `add prints a category.json warning on stderr and exits 0` | `setup(t, { [DIR/F189]: demoBuf() })`; write `data/strg/strg04/strg04m/category.json` = `{ ...defaultCategory(m), attemptMinTics: '350' }` (2-space JSON) | `cli(sb, ['add', demo(DIR/F189)])` | `code 0`; stdout lines `[NEW_PB_189]`; `outLines(r.stderr)` includes `'warning: strg/strg04/strg04m/category.json: attemptMinTics must be null or a whole number >= 0 (got "350")'`; the file text is unchanged |

### AC16: `applyIntent` (category.test.mjs, NEW describe `applyIntent (BL12 AC16)`; add `applyIntent` to the imports)

`IDX = [row({ file: 'a.lmp', intended: '?', sha1: 'a1' }), row({ file: 'strg04m-00002.lmp', intended: 'm', sha1: 'b2' }), row({ file: 'c2.lmp', intended: 'o', sha1: 'c3' })]`. The c2 row carries a stale override; its name gives `?`.

| Test | Setup | Action | Assertion |
|---|---|---|---|
| `applyIntent overrides intents by file name and warns about unknown files and codes` | intent rows `[{ file: 'A.LMP', code: 'o' }, { file: 'STRG04M-00002', code: '' }, { file: 'c.lmp', code: 'm' }, { file: 'a.lmp', code: 'zz' }]` | `applyIntent(IDX, rows)` | `index.map(r => r.intended)` = `['o', '', '?']`; `warnings` = `['no demo named c.lmp', 'unknown category code "zz" for a.lmp (ignored)']`; every other column equals IDX's; IDX and rows are unchanged (structuredClone compare) |
| `applyIntent without intent rows restores every intent from the file name` | — | `applyIntent(IDX, [])` | intents `['?', 'm', '?']`, `warnings []` |
| `the last valid intent line for a file wins` | rows `[{ file: 'a', code: 'o' }, { file: 'a.lmp', code: 'm' }]` | `applyIntent(IDX, rows)` | `index[0].intended === 'm'`, `warnings []` |

### AC17: intent.csv drives views on update (category-run.test.mjs, NEW describe `processDemos: intent.csv (BL12 AC17-AC18)`)

| Test | Setup | Action | Assertion |
|---|---|---|---|
| `intent.csv sets the intent of index, attempts, run.json and views, and removing a line restores it` | `setup` with `mydemo.lmp` = `demoBuf({ tics: 5000 })`, `other.lmp` = `demoBuf({ tics: 400 })` in strg/strg04. Fake mydemo `ATTEMPT()`, other `FINISH()`. Write `<mapDir>/intent.csv` = `'file,code\nmydemo.lmp,m\nOTHER,m\n'` | run 1 `[mydemo, other]`. Then `fake.clear()`, rewrite intent.csv to `'file,code\n'`, put `c.lmp` = `demoBuf({ tics: 402 })` (mtime `T0 - 30 min`), fake c `ATTEMPT()`, run 2 `[mydemo, other, c]` | Run 1: index intents by file `{ mydemo: 'm', other: 'm' }`; attempts.csv mydemo intended `'m'`; `outcomes.map(reportLine)` = `['mydemo.lmp  attempt  ended 0:11.43  sector 12  hp 0  death', 'other.lmp  finished 6:10.17  NEW PB: strg04m, strg04']`; `progress(strg04m)` = `[day('2', '1', '0.500', '6:10.17', '6:10.17')]`; `readJson(runs/0610.17_other/run.json).intended === 'm'`; `lsSorted(md)` = `['attempts.csv', 'index.csv', 'intent.csv', 'runs', 'strg04', 'strg04m']`; intent.csv text unchanged; `res.warnings` = `[]`. Run 2: launches `['c.lmp']`; statuses `['indexed', 'indexed', 'attempt']`; index intents `{ mydemo: '?', other: '?', c: '?' }`; attempts mydemo intended `'?'`; `progress(strg04m)` = `[day('1', '1', '1.000', '6:10.17', '6:10.17')]`; run.json intended `'?'`, its other keys unchanged (compare to run 1's object minus `intended`); `pbJson(strg04m).file === 'other.lmp'` |
| `intent.csv warnings are reported with the map key` | `mydemo.lmp` (5000, `ATTEMPT()`), intent.csv = `'file,code\nghost.lmp,m\nmydemo.lmp,zz\n'` | `run(ctx, [mydemo])` | `res.warnings` = `['strg/strg04/intent.csv: no demo named ghost.lmp', 'strg/strg04/intent.csv: unknown category code "zz" for mydemo.lmp (ignored)']`; the index intended for mydemo is `'?'`; `res.failed === false` |

### AC18: views recomputed without new demos (same describe)

| Test | Setup | Action | Assertion |
|---|---|---|---|
| `processDemos([], { maps }) recomputes a map from intent.csv without replays, and changes nothing when nothing changed` | run 1 as in AC17 but without intent.csv (`mydemo` 5000 `ATTEMPT()`, `other` `FINISH()`): views strg04, strg04m. `fake.clear()`, `ageAll(data, T0 - DAY)`. Write intent.csv `'file,code\nmydemo.lmp,o\nother.lmp,m\n'` | `r2 = run(ctx, [], { maps: ['strg/strg04', 'strg/strg09'] })`; then `snap = snapshot(data)`, `r3 = run(ctx, [], { maps: ['strg/strg04'] })` | r2: `outcomes []`, `maps ['strg/strg04']`, `failed false`, `warnings []`, no launches; index intents `{ mydemo: 'o', other: 'm' }`; attempts mydemo `'o'`; `lsSorted(md)` = `['attempts.csv', 'index.csv', 'intent.csv', 'runs', 'strg04', 'strg04m', 'strg04o']`; `strg04o/category.json` === `defaultText('o')`; `pbJson(strg04o)` = `{ pb: null }`; `progress(strg04o)` = `[day('1', '0', '0.000', '', '')]`; `run.json(other).intended === 'm'`; `existsSync(data/strg/strg09) === false`. r3: `outcomes []`, `maps ['strg/strg04']`, no launches, `sameFiles(snap, snapshot(data))` (sha1 **and** mtime) |

## Existing tests that change

`n/c` = no text change, but the test passes only after the named AC.

### test/unit/category.test.mjs
- Imports: add `checkCategory` (AC14), `applyIntent` (AC16), `folderReference`, `mismatchOf` (AC10). Drop
  `countsForSpeed` (AC13). Add `readFileSync` (it is already imported).
- `COLUMNS`: insert `'wad', 'map'` after `'recorded'` (AC10). `INDEX_COLUMNS lists…` then fails until AC10.
- `demoTarget (BL11 AC6)`: n/c. The no-option calls keep today's behaviour.
- `defaultCategory`: n/c (no `dir`, so `source` is still `${wad}/${mapFolder}`).
- `countsFor / mapViews`, `mapViews of unfinished and error rows lists their intended codes only` (AC12): rename to
  `mapViews of unfinished rows lists their intended codes; error rows add nothing`, expected `['m', 'os']` (the error
  row's `s` goes).
- `satisfiedCategories / countsForSpeed` (AC13): renamed and rewritten as above.
- `indexRow …` tests: n/c (`row()` fills `wad`/`map` with `''`, and so does `indexRow` without them).

### test/unit/category-run.test.mjs
- NEW helpers `keyDir`, `outsideDemo` (AC9).
- `processDemos writes one map-level index.csv…` (AC10): add `wad: 'strg', map: 'MAP04'` to all four expected rows
  (the two `idxRow` rows and the two literal rows).
- `processDemos of an empty list…` (AC15): expected `{ outcomes: [], maps: [], failed: false, warnings: [] }`.
- `an existing category.json is used as written…` (AC15): remove `note: 'hand-edited'` from `own` (an unknown key is now
  a warning, and the view would fall back to the default cutoff). Add `name: 'my max'` instead, to keep a user edit.
  Add `assert.deepEqual(res1.warnings, [])` and `assert.deepEqual(res2.warnings, [])`.
- `processDemos replays a demo once when the list repeats it under another path` (AC9): the second path is no longer
  `Success/strg04m/` (that is now its own map). Use `outsideDemo(ctx, F189, buf)`, which is placed on strg/strg04 by its
  footer. Statuses stay `['finished', 'indexed']` with one launch.
- `processDemos indexes an unreadable demo with its error on the map named by its file`: rename it to `…with its error
  in its folder` (AC9, otherwise n/c). With AC12, the error rows create no views: the expected walk becomes
  `['attempts.csv', 'index.csv'].map(f => \`${MAP}/${f}\`)` and the `pbJson`/`progress` loop is removed.
- `processDemos reports an unreadable demo with no matching demo folder and indexes nothing` (AC9): replaced by the AC9
  test `an unreadable demo outside the demo dir…`. In its folder the old demo would now be indexed.
- `processDemos reports an unknown WAD as failed and retries it` (AC9): rename to `…an unknown WAD outside the demo dir
  as failed…`. U060 is written with `outsideDemo` (not in strg/strg04). Everything else is unchanged: res2 with
  `REG_MYSTERY` goes to `mystery/mystery04` by its recorded WAD/map.
- `regression: STRG04M-… and strg04m-…`: n/c (U750 is now placed by its folder, not its name; same result). Update the
  comment `unplaceable: falls back to its file name` to `unreadable: indexed in its folder`.
- All other tests: n/c. `records an absolute source for a demo outside the demo dir` and AC7's outside `a.lmp` still go
  to strg/strg04 by their footer. `processDemos writes each touched map…` puts N5 in `strg/strg05`, which is its folder.

### test/unit/category-cli.test.mjs (AC9; mapDemos still lists Success folders until AC19)
- `update <map> processes every category's demos…`: rename it to `…; its Success folders are maps of their own`.
  Expectations:
  - `LISTING_STDOUT` = `['strg04-00012.lmp  attempt  ended 0:11.43  sector 12  hp 0  death',
    'strg04-00012.lmp  attempt  ended 0:11.43  sector 12  hp 0  death', 'strg04m.lmp  short 0:02.86', NEW_PB_189,
    'strg04o-00003.lmp  finished 7:00.00  NEW PB: strg04o', 'strg04o-00009.lmp  finished 6:50.00  NEW PB: strg04oo']`.
    The Success copy of 00012 is a new file in `strg/strg04/success/strg04`, where the only `''` demo makes the cutoff
    100. 00009 is alone in `strg/strg04/success/strg04o`, whose o view is `strg04oo`.
  - `LISTING_LAUNCHES` = `['strg04-00012.lmp', 'strg04-00012.lmp', 'strg04m-00189.lmp', 'strg04m.lmp',
    'strg04o-00003.lmp', 'strg04o-00009.lmp']`.
  - `LISTING_SOURCES` = `['strg/strg04/strg04-00012.lmp', 'strg/strg04/strg04m-00189.lmp', 'strg/strg04/strg04m.lmp',
    'strg/strg04/strg04o-00003.lmp']`.
  - The map dir listing is `['attempts.csv', 'index.csv', 'runs', 'strg04', 'strg04m', 'strg04o', 'success']`, and
    `strg04o/analysis/pb.json` `.file === 'strg04o-00003.lmp'`.
- `update of a category or an upper-case name…`: n/c (it shares the constants).
- `update ignores a view's category.json…`: n/c. Its hand-edited file has unknown keys (`pattern`, `note`), so from
  AC15 on stderr carries two warnings. The test checks only stdout, the exit code and the file.

### test/integration/category.test.mjs (AC9 commit)
- `O_DEMO = 'strg04o-00141.lmp'`, read from `p.demo(O_DEMO)` (the user's `demos/strg/strg04/`, the copy of
  Success/strg04o-0141 made at approval). It is copied to the sandbox map folder root like the m demos. `O_REL` is
  removed, and `src`/`copy` treat it like `M_DEMOS`.
- The run regexes `/^\d{4}\.\d{2}_strg04o-0137$/` (two places) become `/^\d{4}\.\d{2}_strg04o-00141$/`. Test names and
  the header comment change `strg04o-0137` / "Success demo" to `strg04o-00141` in the map folder.
- Line counts stay at 5 (`update strg04` lists the five root demos through mapDemos). The pb.json, attempts and
  unchanged-data checks stay as they are.

## Files
- `test/unit/category.test.mjs`: new describes `demoTarget with a folder (BL12 AC8)`, `folderReference / mismatchOf (BL12
  AC10)`, `checkCategory (BL12 AC14)`, `applyIntent (BL12 AC16)`, plus additions in the `indexRow…`, `defaultCategory`,
  `reportLine` and `countsFor / mapViews` describes and the AC13 rewrite.
- `test/unit/category-run.test.mjs`: new helpers `keyDir`, `outsideDemo`; new describes `processDemos: the folder is
  the map (BL12 AC9)`, `processDemos: recorded WAD/map (BL12 AC10-AC11)`, `processDemos: category.json check (BL12
  AC15)` and `processDemos: intent.csv (BL12 AC17-AC18)`, plus the rewrites.
- `test/unit/category-cli.test.mjs`: the AC9 listing constants and a new AC15 describe.
- `test/integration/category.test.mjs`: the AC9 fixture move.
- No new helper files or fixtures. intent.csv and category.json files are written inline in sandboxes.

## Expected RED (before each AC's code)
- AC8: test 1: got `{ error: 'unknown WAD mystery (add it to data/wads.json)', retry: true }`. Test 2: `dir` is
  `'strg/strg04'`, not `'strg/strg04/success/strg04o'` (the options argument is ignored).
- AC9:
  - folder test: `outcomes[1].dir` is `'strg/strg04'` (y is placed by its recorded map). Before that, bad's outcome is
    `error` with message `'no dsda-doom footer (cannot tell the WAD) (cannot read a map number from 'bad')'` and no
    index row, so the statuses pass but the dirs assert fails first.
  - unknown WAD inside: `status 'error'`, `failed true`.
  - unreadable outside: resolveMap finds `strg/strg04`, so the demo is indexed there: `readdirSync(data)` is `['strg']`,
    and the message has no exact match.
- AC10: `INDEX_COLUMNS` deepEqual fails (no `wad`/`map`). `indexRow records the recorded WAD…`: `r.wad` is
  `undefined`. folderReference/mismatchOf: `TypeError: folderReference is not a function` (destructured from the
  namespace, so `undefined`). defaultCategory: `source` is `'strg/strg04o'`. processDemos reference test:
  category.json has `"map": "MAP05"` (the first demo's target). processDemos index.csv test: rows lack `wad`/`map`.
- AC11: reportLine: the actual lines lack the `(recorded …)` suffix. processDemos: `outcomes[4].mismatch` is
  `undefined` and the line has no suffix.
- AC12: `mapViews` returns `['m', 'o', 'os']`, and the error-rows test returns `['m', 'os', 's']`. The renamed
  unreadable-demo test finds the six extra view files in the walk.
- AC13: `category.countsForSpeed` is a function, and the source text contains `countsForSpeed`. The rewritten CASES
  pass already (same values). They are a rewrite of existing tests, not new behaviour.
- AC14: `TypeError: checkCategory is not a function` in each test.
- AC15: test 1: `res.warnings` is `undefined`, and `pbJson(strg04m)` is the o PB (`PB007`) because category `'o'` is used
  as written. Test 2: the promise rejects with a `SyntaxError` from `JSON.parse`. CLI: no `warning:` line on stderr.
  The empty-list test: deepEqual fails on the missing `warnings`.
- AC16: `TypeError: applyIntent is not a function`.
- AC17: test 1: index intended mydemo is `'?'` (intent.csv is ignored), and the report line has `(intended unknown: not
  counted)`. Test 2: `res.warnings` is `undefined` (or `[]` after AC15).
- AC18: r2's `maps` is `[]` and the intents are still `?`/`?` (there is no `maps` option). The no-change half would pass
  alone, so it is deliberately in the same test.
- Changed existing tests fail for the stated reason only: AC9's listing constants (Success copies now replayed into
  their own maps), AC10's rows, AC12's walk and AC15's `warnings` key.

## Decisions taken in this plan (beyond the feature plan)
1. `wad`/`map` sit after `recorded` in `INDEX_COLUMNS`. indexRow takes them as optional arguments (it has no
   registry).
2. Inside the demo dir, a demo that demoTarget cannot read is still indexed in its folder with its error. A file directly
   in the demo dir (folder `''`) is treated like one outside (placed by its recorded WAD/map), so it never maps to the
   data root.
3. "Footer names no WAD" stays an error even inside a folder. Without a WAD the replay cannot run, so the demo is
   indexed with its error.
4. Mismatch is computed against `folderReference(merged index)`, so the first demo of a new folder is its own
   reference. Only finished, attempt and short outcomes carry it. `mismatchOf` returns the note text (`''` = no
   mismatch), not a structure.
5. Warnings are prefixed with the data-relative path (`strg/strg04/strg04m/category.json: …`), not just
   `strg04m/category.json`, because one `add` can touch several maps. The text after the prefix is the plan's
   `<problem>`. `processDemos` always returns `warnings`.
6. `checkCategory` checks only the category code, unknown keys and `attemptMinTics`. Missing keys are allowed.
7. `applyIntent` recomputes every row's intent from the file name before applying overrides. That is what lets removing a
   line restore `?`. The last valid line for a file wins. Codes are trimmed and lower-cased, and files are trimmed.
8. Unchanged files are never rewritten (AC18). The integration tests' mtime snapshots (today's, and AC21's "second
   update changes nothing") rely on this once `update` refreshes the map.
9. `maps` entries without an index.csv are skipped silently. Path validation belongs to the CLI (AC20).
10. In the AC9 CLI expectations the Success folders become their own maps, with odd view names (`strg04oo`). That is
    correct for the interim state and goes away with AC19, when `update` stops reading subfolders.

## Decisions at approval (orchestrator, fast mode)
All six as proposed. The transient strg04oo view name in the CLI test is accepted (it disappears with AC19). Batches 3-5 are built together and committed as one commit.
