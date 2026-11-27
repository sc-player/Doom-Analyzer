# Test plan — AC1-AC7 (pure functions in `scripts/lib/category.mjs`)

Batch 1 of B-15 (fast mode, one commit). Covers AC1 demoTarget, AC2 groupByCategory, AC3 defaultCategory, AC4
categoryDemos, AC5 indexRow/withReplay, AC6 newDemos/mergeIndex, AC7 stillRecording. Nothing here does I/O.
Test command: `npm test` (single file: `node --test test/unit/category.test.mjs`). Baseline: 391 pass, 0 fail.

## Files
- **Create** `test/unit/category.test.mjs`: one `describe` per AC (`demoTarget (AC1)`, …).
- **Reuse** `test/helpers/build-demo.mjs` (`buildDemo`, footer `{ cmdline }`), `loadRegistry` from
  `scripts/lib/wads-registry.mjs`, `toCsv`/`parseCsv` from `scripts/lib/demo.mjs`, `node:crypto` `createHash`
  (expected SHA1s are computed in the test from the same buffer).
- **No new helper files.** Local helpers at the top of the test file:
  - `REG = loadRegistry({ wads: { strg: { files: ['strg.wad'], aliases: ['strg_v1.wad'] }, e1pwad: { files: ['e1pwad.wad'] }, scythe2: { files: ['scythe2.wad'] } }, cosmetic: ['music.wad'] })`
  - `demo({ cmdline = '-iwad "DOOM2.WAD" -file "STRG.wad" ', map = 4, episode = 1, tics = 40, marker = true, footer = true })`
    → `buildDemo({ version: 109, skill: 3, episode, map, tics, marker, footer: footer ? { cmdline } : undefined })`
  - `STRG04M = { number: 189, wad: 'strg', mapFolder: 'strg04', map: 'MAP04', code: 'm', name: 'strg04m', dir: 'strg/strg04/strg04m' }`
  - `row(over)` → `{ ...Object.fromEntries(INDEX_COLUMNS.map(c => [c, ''])), ...over }` (index row with all columns)
  - `STRG04M_CATEGORY` = the category.json object below.
- Import style: a static `import { … } from '../../scripts/lib/category.mjs'`.

## Interfaces assumed (contract for the code planner)
All exported from `scripts/lib/category.mjs`. Pure: no fs, no clock, no env.

```js
export const CATEGORIES      // { '': { name: 'UV Speed', skill: 4 }, m: { name: 'UV Max', skill: 4 }, f: { 'UV Fast', 4 },
                             //   r: { 'UV Respawn', 4 }, t: { 'UV Tyson', 4 }, p: { 'Pacifist', 4 }, n: { 'NM Speed', 5 },
                             //   s: { 'NM 100S', 5 }, o: { 'NoMo', 4 }, os: { 'NoMo 100S', 4 }, str: { 'Stroller', 4 },
                             //   col: { 'Collector', 4 } }   (docs/data-layout.html table; no type modifiers)
export const INDEX_COLUMNS = ['number', 'source', 'sha1', 'recorded', 'tics', 'finished', 'time', 'timeTics',
                              'kills', 'items', 'secrets', 'category', 'error'];
export const CATEGORY_KEYS = ['name', 'wad', 'mapFolder', 'map', 'category', 'categoryName', 'skill',
                              'source', 'pattern', 'attemptMinTics'];   // category.json key order

demoTarget(fileName, buf, registry)
  // fileName: base name or path (only the base name is read). registry: loadRegistry(...) result.
  // → { number, wad, mapFolder, map, code, name, dir }      number: Number; dir uses '/'
  // → { error: string, retry: boolean }                     retry is true only for an unknown WAD
groupByCategory(items)
  // items: objects that have either .error or .dir (other keys, e.g. path, are kept)
  // → { groups: [{ dir, demos: [item, ...] }], errors: [item, ...] }   first-seen order; same object references
defaultCategory(target)                       // AC1 target
defaultCategory(name, { folderExists })       // name: 'strg04m'; folderExists(relPath '<wad>/<wad><map#>') → boolean
  // → category.json object, keys in CATEGORY_KEYS order:
  //   { name, wad, mapFolder, map, category: code, categoryName, skill, source: '<wad>/<mapFolder>',
  //     pattern: '<name>-*.lmp', attemptMinTics: 350 }
  // → { error: string }  (no folder found: message names every '<wad>/<wad><map#>' tried; unknown code; bad name)
categoryDemos(category, { source = [], success = [] })
  // source / success: base file names in '<demoDir>/<category.source>/' and '<…>/Success/<category.name>/'
  // → relative paths (from demoDir, '/' separators): '<source>/<f>' and '<source>/Success/<name>/<f>'
  //   kept when the base name matches category.pattern (glob '*' only, case-insensitive) AND
  //   demoCategory(f) === category.category; sorted by demoNumber ascending, ties source-before-Success then
  //   name; files without a number last (by name)
indexRow({ path, buf, mtime })        // mtime: Date
  // → row with exactly INDEX_COLUMNS keys, in order, every value a string (CSV-native):
  //   number: String(demoNumber(basename)) or '', source: path as given, sha1: hex SHA1 of buf,
  //   recorded: mtime.toISOString(), tics: String(parseDemo(buf).tics) or '' when unparseable,
  //   finished/time/timeTics/kills/items/secrets/category: '',
  //   error: parseDemo error, else 'no demo number in file name' when number is missing, else ''
withReplay(row, play)                 // play: playDemo result
  // → new row (input not mutated): finished: 'true'|'false', time, timeTics (String, '' for null),
  //   kills, items, secrets, category from play ('' for null/undefined); other columns unchanged
newDemos(candidates, index)           // rows with .sha1
  // → candidates whose sha1 is not in index, input order, first of any repeated sha1 only
mergeIndex(index, newRows)
  // → new array: one row per sha1 (index row wins, then first new row), sorted by Number(number) ascending,
  //   then source (plain string compare); rows with number '' last. Inputs not mutated.
stillRecording({ buf, mtimeMs, now, graceMs = 60000 })
  // → true iff (now - mtimeMs) < graceMs AND the demo has no end marker:
  //   parseHeader(buf) is valid and findEndMarker(buf, h) === -1, or buf is empty / shorter than 13 bytes
  //   (header not written yet). Unsupported version → false.
```

Map folder rule: `MAPxx` → `<id>xx`, `ExMy` → `<id>exmy` (lower case). Name = mapFolder + code. Category code from
`demoCategory`; must be a key of `CATEGORIES` (so `mx`, TAS etc. are errors for now). WAD id from
`identifyWad({ iwad, pwads }, registry)` with `iwad`/`files` from `parseCmdline(parseDemo(buf).cmdline)` (never the
`parseDemo().wad` base name; no `inspect`, so no file I/O).

Name split for `defaultCategory(name)`: code = trailing letters; the rest must end in two digits (`MAPxx`) or
`e<d>m<d>` (`ExMy`); wad = what is before. Each candidate split is checked with `folderExists`; first that exists wins.

## Cases

### AC1 — demoTarget
| # | Test name | Setup | Action | Assertion |
|---|---|---|---|---|
| 1 | demoTarget resolves a PWAD demo to its category folder | `demo()` (DOOM2 + STRG.wad, MAP04) | `demoTarget('strg04m-00189.lmp', buf, REG)` | deepEqual `STRG04M` |
| 2 | demoTarget reads only the base name of a path | same buf | with `'C:\\demos\\strg\\strg04\\strg04m-00189.lmp'` and `'demos/strg/strg04/strg04m-00189.lmp'` | both deepEqual `STRG04M` |
| 3 | demoTarget uses the registry id, not the footer file name | cmdline `-iwad DOOM2.WAD -file STRG_v1.WAD` (alias) | `demoTarget('strg04m-00189.lmp', …)` | deepEqual `STRG04M` (wad `strg`, not `strg_v1`) |
| 4 | demoTarget ignores cosmetic PWADs | cmdline `-iwad DOOM2.WAD -file STRG.wad music.wad` | same | deepEqual `STRG04M` |
| 5 | demoTarget names E1M1 maps <id>e1m1 | cmdline `-iwad "DOOM.WAD" -file "e1pwad.wad"`, episode 1, map 1 | `demoTarget('e1pwade1m1-00012.lmp', …)` | `{ number: 12, wad: 'e1pwad', mapFolder: 'e1pwade1m1', map: 'E1M1', code: '', name: 'e1pwade1m1', dir: 'e1pwad/e1pwade1m1/e1pwade1m1' }` |
| 6 | demoTarget uses the IWAD id for an IWAD-only demo | cmdline `-iwad "DOOM2.WAD"`, map 1 | `demoTarget('doom201os-00007.lmp', …)` | `{ number: 7, wad: 'doom2', mapFolder: 'doom201', map: 'MAP01', code: 'os', name: 'doom201os', dir: 'doom2/doom201/doom201os' }` |
| 7 | demoTarget rejects an unsupported demo version | `demo()` then `buf[0] = 255` | demoTarget | `error` matches `/unsupported demo version 255/`, `retry === false`, no `dir` key |
| 8 | demoTarget rejects a truncated demo | `demo({ marker: false, footer: false })` | demoTarget | `error` matches `/no end marker/`, `retry === false` |
| 9 | demoTarget rejects a demo without a footer | `demo({ footer: false })` (marker present) | demoTarget | `error` matches `/footer/i`, `retry === false` |
| 10 | demoTarget rejects a footer that names no WAD | cmdline `-complevel 2` | demoTarget | `error` matches `/no WAD/i`, `retry === false` |
| 11 | demoTarget marks an unknown WAD as retryable | cmdline `-iwad DOOM2.WAD -file mystery.wad` | demoTarget | `error` includes `'mystery'`, `retry === true` |
| 12 | demoTarget rejects a category code outside the DSDA table | `demo()` | names `strg04zz-00001.lmp` (demoCategory null) and `strg04mx-00001.lmp` (modifier) | each: `error` matches `/category/i`, `retry === false` |
| 13 | demoTarget rejects a file name without a demo number | `demo()` | names `strg04m.lmp`, `strg04m-final.lmp` | each: `error` matches `/number/i`, `retry === false` |

### AC2 — groupByCategory
Items: `{ path: 'a/strg04m-00001.lmp', ...STRG04M, number: 1 }`, an `strg04os` target (`dir: 'strg/strg04/strg04os'`) …

| # | Test name | Setup | Action | Assertion |
|---|---|---|---|---|
| 14 | groupByCategory groups by dir in first-seen order | items m1, os2, m3, os4 | `groupByCategory(items)` | `groups.map(g => g.dir)` = `['strg/strg04/strg04m', 'strg/strg04/strg04os']`; demo numbers `[1, 3]`, `[2, 4]`; `errors` `[]` |
| 15 | groupByCategory returns errored demos separately | items os1, `{ path: 'x.lmp', error: 'bad', retry: false }`, m2, `{ path: 'y.lmp', error: 'u', retry: true }` | same | `errors` = the two error items in input order; no group contains them; groups os then m |
| 16 | groupByCategory keeps the items as given | items with extra `path` keys | same | `assert.equal(groups[0].demos[0], items[0])` (same reference), `path` intact |
| 17 | groupByCategory of an empty list is empty | `[]` | same | deepEqual `{ groups: [], errors: [] }` |

### AC3 — defaultCategory
`STRG04M_CATEGORY = { name: 'strg04m', wad: 'strg', mapFolder: 'strg04', map: 'MAP04', category: 'm', categoryName: 'UV Max', skill: 4, source: 'strg/strg04', pattern: 'strg04m-*.lmp', attemptMinTics: 350 }`.
`exists(...paths)` = a stub `folderExists` that returns true for the listed paths and records every call.

| # | Test name | Setup | Action | Assertion |
|---|---|---|---|---|
| 18 | defaultCategory builds category.json from a target | `STRG04M` | `defaultCategory(STRG04M)` (no options) | deepEqual `STRG04M_CATEGORY`; `Object.keys(result)` deepEqual `CATEGORY_KEYS` |
| 19 | defaultCategory of an E1M1 speed target | AC1 case 5 target | `defaultCategory(t)` | `{ name: 'e1pwade1m1', wad: 'e1pwad', mapFolder: 'e1pwade1m1', map: 'E1M1', category: '', categoryName: 'UV Speed', skill: 4, source: 'e1pwad/e1pwade1m1', pattern: 'e1pwade1m1-*.lmp', attemptMinTics: 350 }` |
| 20 | defaultCategory takes names and skills from the DSDA table | for each code in `['', 'm', 'f', 'r', 't', 'p', 'n', 's', 'o', 'os', 'str', 'col']`: `{ ...STRG04M, code, name: 'strg04' + code, dir: … }` | `defaultCategory(t)` | categoryName/skill = UV Speed 4, UV Max 4, UV Fast 4, UV Respawn 4, UV Tyson 4, Pacifist 4, NM Speed 5, NM 100S 5, NoMo 4, NoMo 100S 4, Stroller 4, Collector 4; `CATEGORIES` deepEqual the same table |
| 21 | defaultCategory from a name matches the target form | `exists('strg/strg04')` | `defaultCategory('strg04m', { folderExists })` | deepEqual `STRG04M_CATEGORY`, keys in `CATEGORY_KEYS` order |
| 22 | defaultCategory splits a WAD id that ends in a digit | `exists('scythe2/scythe201')` | `defaultCategory('scythe201', …)` | wad `scythe2`, mapFolder `scythe201`, map `MAP01`, category `''`, categoryName `UV Speed`, source `scythe2/scythe201`, pattern `scythe201-*.lmp`; the stub was called with `'scythe2/scythe201'` |
| 23 | defaultCategory from a plain name | `exists('sunlust/sunlust03')` | `defaultCategory('sunlust03', …)` | wad `sunlust`, map `MAP03`, source `sunlust/sunlust03` |
| 24 | defaultCategory from an E1M1 name | `exists('doom/doome1m1')` | `defaultCategory('doome1m1m', …)` | wad `doom`, mapFolder `doome1m1`, map `E1M1`, category `m`, source `doom/doome1m1` |
| 25 | defaultCategory refuses a name with no demo folder | `exists()` (nothing) | `defaultCategory('strg05m', …)` | has `error` including `'strg/strg05'`; no `name` key |
| 26 | defaultCategory refuses a code outside the DSDA table | `exists('strg/strg04')` | names `strg04zz`, `strg04mx`; and target `{ ...STRG04M, code: 'zz', name: 'strg04zz' }` | each has `error` matching `/category/i` |
| 27 | defaultCategory refuses a name without a map number | `exists('strg/strg')` | names `strg`, `''` | each has `error` |

### AC4 — categoryDemos
| # | Test name | Setup | Action | Assertion |
|---|---|---|---|---|
| 28 | categoryDemos picks the category's lmp files in number order | source `['strg04m-01000.lmp', 'strg04-00005.lmp', 'strg04os-00003.lmp', 'strg04m-999.lmp', 'strg04m-00002.lmp', 'notes.txt', 'strg04m-00011.txt', 'strg04m-00012.lmp.bak']` | `categoryDemos(STRG04M_CATEGORY, { source })` | `['strg/strg04/strg04m-00002.lmp', 'strg/strg04/strg04m-999.lmp', 'strg/strg04/strg04m-01000.lmp']` (numeric, not lexical) |
| 29 | categoryDemos adds the Success subfolder | source `['strg04m-00002.lmp', 'strg04m-00100.lmp']`, success `['strg04m-00050.lmp', 'strg04m-00002.lmp', 'strg04os-00001.lmp', 'strg04-00009.lmp']` | `{ source, success }` | `['strg/strg04/strg04m-00002.lmp', 'strg/strg04/Success/strg04m/strg04m-00002.lmp', 'strg/strg04/Success/strg04m/strg04m-00050.lmp', 'strg/strg04/strg04m-00100.lmp']` |
| 30 | categoryDemos filters by category code beyond the pattern | category `{ ...STRG04M_CATEGORY, source: 'other/place', pattern: '*.lmp' }`, source `['strg04-00001.lmp', 'strg04m-00002.lmp', 'strg04os-00003.lmp', 'strg04mx-00004.lmp']` | same | `['other/place/strg04m-00002.lmp']` |
| 31 | categoryDemos matches the pattern case-insensitively | source `['STRG04M-00007.LMP']` | same | `['strg/strg04/STRG04M-00007.LMP']` |
| 32 | categoryDemos lists files without a demo number last | source `['strg04m-final.lmp', 'strg04m-00003.lmp']` | same | `['strg/strg04/strg04m-00003.lmp', 'strg/strg04/strg04m-final.lmp']` |
| 33 | categoryDemos works without a Success list | `{ source: ['strg04m-00001.lmp'] }` and `{ source: [...], success: [] }`; also `{}` | same | first two `['strg/strg04/strg04m-00001.lmp']`, `{}` → `[]` |

### AC5 — indexRow / withReplay
Buffer `B = demo({ tics: 400 })`, path `P = 'C:\\demos\\strg\\strg04\\strg04m-00189.lmp'`, mtime `new Date('2026-11-23T23:37:24.656Z')`.

| # | Test name | Setup | Action | Assertion |
|---|---|---|---|---|
| 34 | INDEX_COLUMNS lists the index.csv columns in order | — | read export | deepEqual the 13-name list above |
| 35 | indexRow builds a row from a readable demo | B, P, mtime | `indexRow({ path: P, buf: B, mtime })` | deepEqual `row({ number: '189', source: P, sha1: sha1hex(B), recorded: '2026-11-23T23:37:24.656Z', tics: '400' })`; `Object.keys` deepEqual `INDEX_COLUMNS` |
| 36 | indexRow records the error of an unreadable demo | B copy with `[0] = 255` | indexRow | `sha1` = sha1hex(copy), `number` `'189'`, `tics` `''`, `error` `'unsupported demo version 255'`, replay fields `''` |
| 37 | indexRow records a truncated demo with its tic count | `demo({ tics: 120, marker: false, footer: false })` | indexRow | `tics` `'120'`, `error` matches `/no end marker/` |
| 38 | indexRow flags a file name without a demo number | B, path `'strg04m-final.lmp'` | indexRow | `number` `''`, `error` matches `/number/i` |
| 39 | withReplay fills in a finished replay | row from case 35; play `{ file: 'strg04m-00189.lmp', finished: true, map: 'MAP04', time: '6:10.17', timeTics: 12956, kills: '224/224', items: '43/114', secrets: '3/3', category: 'UV Max', message: '' }` | `withReplay(row, play)` | equals row with `finished: 'true', time: '6:10.17', timeTics: '12956', kills: '224/224', items: '43/114', secrets: '3/3', category: 'UV Max'`; keys = `INDEX_COLUMNS`; original row unchanged (deepEqual a copy taken before) |
| 40 | withReplay records an unfinished replay | play `{ finished: false, time: '', timeTics: null, kills: '', items: '', secrets: '', category: 'UV Speed', message: '' }` | same | `finished: 'false'`, `time: ''`, `timeTics: ''`, `category: 'UV Speed'`, other columns as in row |

### AC6 — newDemos / mergeIndex
Index `I = [row({ number: '189', source: 'd/strg04m-00189.lmp', sha1: 'aa', finished: 'true' }), row({ number: '100', source: 'd/strg04m-00100.lmp', sha1: 'bb', finished: 'false' })]`.

| # | Test name | Setup | Action | Assertion |
|---|---|---|---|---|
| 41 | newDemos returns only unseen SHA1s in input order | candidates: `aa` same path, `bb` at `d/Success/strg04m/strg04m-00100.lmp`, `dd` (number 50), `cc` (number 7) | `newDemos(cands, I)` | deepEqual `[dd, cc]` |
| 42 | newDemos keeps the first of candidates sharing a SHA1 | candidates `cc` at source, `cc` at Success | `newDemos(cands, I)` | `[first cc]` |
| 43 | newDemos with an empty index returns every distinct SHA1 | candidates `aa`, `bb` | `newDemos(cands, [])` | both, input order |
| 44 | mergeIndex keeps one row per SHA1 and the existing row wins | I; newRows: `bb` at Success path with `finished: 'true'`, `cc` | `mergeIndex(I, newRows)` | 3 rows; the `bb` row is I's (source `d/strg04m-00100.lmp`, finished `'false'`); I and newRows deepEqual their copies taken before |
| 45 | mergeIndex sorts by number, then source | rows numbers `'1000'`, `'99'`, `'999'`, `'50'` (source `b/x.lmp`), `'50'` (source `a/x.lmp`), `''` (error row) | `mergeIndex([], rows)` | numbers `['50', '50', '99', '999', '1000', '']`, the two 50s with sources `a/…` then `b/…` |
| 46 | mergeIndex output survives a CSV round trip | merged rows incl. source `'C:\\demos, old\\strg04m-00001.lmp'` and error `'bad "header"'` | `toCsv(merged, INDEX_COLUMNS)` then `parseCsv` | first line = `INDEX_COLUMNS.join(',')`; `parseCsv(text)` deepEqual merged; `toCsv(parseCsv(text), INDEX_COLUMNS) === text` |

### AC7 — stillRecording
`NOW = Date.parse('2026-11-27T22:00:00Z')`. Complete = `demo()`; open = `demo({ marker: false, footer: false, tics: 50 })`.

| # | Test name | Setup | Action | Assertion |
|---|---|---|---|---|
| 47 | stillRecording is true for an open demo modified 10 s ago | open, `mtimeMs: NOW - 10000` | `stillRecording({ buf, mtimeMs, now: NOW })` | `true` |
| 48 | stillRecording is false for an open demo modified an hour ago | open, `NOW - 3600000` | same | `false` |
| 49 | stillRecording is false for a complete demo of any age | complete, mtimes `NOW - 1000`, `NOW`, `NOW - 3600000` | same | all `false` |
| 50 | stillRecording uses a strict 60 s grace by default | open, `NOW - 59999` and `NOW - 60000` | same | `true`, `false` |
| 51 | stillRecording honours a custom grace | open, `NOW - 6000`, `NOW - 4000`, `graceMs: 5000` | same | `false`, `true` |
| 52 | stillRecording treats a file without a full header as open | `Buffer.alloc(0)` and `demo({ tics: 0, marker: false, footer: false }).subarray(0, 5)` at `NOW - 1000`; empty at `NOW - 3600000` | same | `true`, `true`, `false` |
| 53 | stillRecording is false for an unsupported version | open copy with `[0] = 255`, `NOW - 1000` | same | `false` |

53 tests.

## Expected RED
The module `scripts/lib/category.mjs` does not exist, so `node --test test/unit/category.test.mjs` fails at load:
`ERR_MODULE_NOT_FOUND: Cannot find module '…/scripts/lib/category.mjs' imported from …/test/unit/category.test.mjs`.
`npm test` reports this one file as failed; the other 391 tests stay green. No test can pass before the module
exists, and none fails for another reason (all inputs are built in memory; the helpers and imports from `demo.mjs`,
`wads-registry.mjs`, `build-demo.mjs` exist and were checked: e.g. the case 1 buffer parses to `MAP04` and
`identifyWad` gives `strg`; the alias, cosmetic, IWAD-only and E1M1 footers give `strg`, `strg`, `doom2`, `e1pwad`;
`-complevel 2` gives `id: null`).

If the module is first created with stubs that return `undefined`, each test fails on its first assertion
(e.g. case 1: `Expected values to be strictly deep-equal: + undefined - { number: 189, … }`; case 34:
`INDEX_COLUMNS` is undefined; cases 18/21: `Object.keys(undefined)` TypeError). That is the expected per-test RED.

## Decisions made here (beyond the feature plan)
- Index rows are **all strings** (CSV-native), so `parseCsv(toCsv(rows, INDEX_COLUMNS))` deepEquals the rows.
  `finished` is `'true'`/`'false'`/`''`. Later ACs (pickPb, progressRows) read numbers with `Number()`.
- `demoTarget` errors carry `retry` (true only for an unknown WAD) so the routine (AC18) can tell "index with
  error" from "report failed, retry". Errors pass `parseDemo`'s message through verbatim.
- Category codes are limited to the 12 base codes of the data-layout table; type modifiers (`mx`, `c`, `tu` …)
  are rejected in both demoTarget and defaultCategory for now.
- `demoTarget` does not check that the file name's map part matches the lmp (the lmp wins).
- `categoryDemos` paths are relative to the demo dir with `/` separators; Success is a subfolder of the source
  folder (`<source>/Success/<name>/`); same-number ties list the source copy first; pattern matching is
  case-insensitive; files without a number are kept (last) so they get an error row.
- `stillRecording` counts an empty or header-incomplete recent file as still recording.

## Ambiguities to flag
- **Where an unplaceable demo's error row goes.** AC17/AC18 say an old truncated demo and a v255 demo get an
  index row with `error`, but `demoTarget` returns `{ error }` for both (no footer → no WAD → no category dir).
  The routine needs a rule (e.g. for `update`, the category being updated; for `add`, a fallback from the file
  name + its folder, or report-only). To settle when planning AC17/AC18; AC1-AC7 do not depend on it.
- Whether type-modifier categories (TAS `x`, etc.) should be supported later (decision above rejects them).

## Decisions at approval (orchestrator, fast mode)
All as proposed. The placement of unplaceable demos (error rows) is decided when planning AC17/AC18.
