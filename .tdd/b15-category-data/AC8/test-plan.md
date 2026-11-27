# Test plan — AC8-AC12 (pure functions in `scripts/lib/category.mjs`)

Batch 2 of B-15 (fast mode, one commit). Covers AC8 attemptSummary/attemptRow, AC9 runFolderName/runJson,
AC10 pickPb, AC11 progressRows, AC12 reportLine. Nothing here does I/O, reads a clock or the env.
Test command: `npm test` (single file: `node --test test/unit/category.test.mjs`). Baseline: 444 pass, 0 fail.

## Files
- **Extend** `test/unit/category.test.mjs` with five new `describe`s: `attemptSummary (AC8)`,
  `runFolderName / runJson (AC9)`, `pickPb (AC10)`, `progressRows (AC11)`, `reportLine (AC12)`.
- Add the new names to the existing destructuring from the `category` namespace:
  `ATTEMPT_COLUMNS, RUN_KEYS, PROGRESS_COLUMNS, attemptSummary, attemptRow, runFolderName, runJson, pickPb,
  progressRows, reportLine`.
  **Rule:** none of these may be used at module top level (only inside `test` bodies), so before the code exists
  the AC1-AC7 tests keep passing and each new test fails on its own.
- **Reuse** from the file: `row(over)` (index row with every `INDEX_COLUMNS` key as `''`), `STRG04M_CATEGORY`,
  `toCsv`/`parseCsv`. Import `formatTics` from `scripts/lib/demo.mjs` (add to the existing import).
- **No new helper files.** Local helpers placed just above the AC8 describe:
  - `TRACE_HEADER = 'tic,type,x,y,z,angle,speed,sector,health,armor,weapon,kills,items,secrets,fwd,side,turn,buttons,detail'`
    (the fork header, copied from the real trace `data/strg/strg04/strg04m/runs/0610.17_00189/trace.csv` and
    `test/unit/trace.test.mjs`).
  - `traceLine({ tic, type = 'tic', sector = 0, health = 100, kills = 0, items = 0, secrets = 0, detail = '' })`
    → `` `${tic},${type},0.00,0.00,0.00,90.00,0.000,${sector},${health},0,1,${kills},${items},${secrets},0,0,0,0,${detail}` ``
  - `trace(lines, eol = '\n')` → `[TRACE_HEADER, ...lines].join(eol) + eol`
  - `done(over)` → `row({ finished: 'true', category: 'UV Max', tics: '13331', ...over })` (finished index row);
    `open(over)` → `row({ finished: 'false', ...over })` (unfinished index row).
- The tests never read `data/`: the real trace's last four lines are pasted as string literals (case 9).

## Interfaces assumed (contract for the code planner)
All exported from `scripts/lib/category.mjs`. Pure.

```js
export const ATTEMPT_COLUMNS = ['number', 'sha1', 'endTic', 'endTime', 'endSector', 'health', 'cause',
                                'kills', 'items', 'secrets'];            // attempts/attempts.csv, in order
export const RUN_KEYS = ['source', 'number', 'sha1', 'recorded', 'time', 'timeTics', 'kills', 'items',
                         'secrets', 'category', 'port', 'traceBuild', 'tags'];   // run.json key order
export const PROGRESS_COLUMNS = ['date', 'attempts', 'finishes', 'finishRate', 'bestTime', 'pbSoFar'];
                                                                          // analysis/progress.csv, in order

attemptSummary(traceText)
  // Fork -trace CSV text (LF or CRLF, blank lines skipped). Columns found by HEADER NAME (tic, type, sector,
  // health, kills, items, secrets), never by position. End state = the LAST row whose type is 'tic'
  // (event rows are ignored, even ones after it).
  // → { endTic, endTime, endSector, health, cause, kills, items, secrets }
  //   endTic: Number (tic field of that row); endTime: formatTics(endTic + 1)  (time at the end of that tic:
  //   the 189 trace's last tic row is 12955 and its finish time 6:10.17 = 12956 tics);
  //   endSector, health, kills, items, secrets: Number; cause: 'death' if health <= 0 else 'reset'.
  // → { error: string }  when there is no tic row (empty text, header only, events only); message matches /no tic rows/i
  //   (no other keys)
attemptRow(row, summary)
  // row: index row (strings); summary: attemptSummary result
  // → object with exactly ATTEMPT_COLUMNS keys, in order, every value a string:
  //   number/sha1 from row, the rest String(summary[k])
runFolderName(time, number)
  // time: 'm:ss.cc' (minutes may exceed 59); number: Number or numeric string
  // → `${m.padStart(2,'0')}${ss.cc.padStart(5,'0')}_${String(number).padStart(5,'0')}`, never truncated
runJson(row, play, { traceBuild, port = '', existing } = {})
  // row: index row (strings); play: playDemo result (timeTics Number, K/I/S strings, category string)
  // → new object, keys: RUN_KEYS in order, then the existing file's other (user) keys in their original order.
  //   source, sha1, recorded: from row; number: Number(row.number);
  //   time, timeTics, kills, items, secrets, category: from play; port: opts.port; traceBuild: opts.traceBuild;
  //   tags: existing.tags if it is an array, else [].
  //   Standard keys from `existing` are replaced by the new values (e.g. an old traceBuild). Inputs not mutated.
  //   (port comes from parseDemo(buf).port in the routine: neither the index row nor playDemo carries it.)
pickPb(rows, category)
  // rows: index rows (strings); category: category.json object
  // candidates: finished === 'true' && category === category.categoryName && timeTics !== ''
  // fastest by Number(timeTics), tie → lower Number(number)
  // → { pb: 'runs/' + runFolderName(time, number), number: Number, sha1, time, timeTics: Number }  (this key order)
  // → { pb: null }
progressRows(rows, category, { timeZone } = {})
  // rows: index rows (strings); timeZone: IANA name, default = the system zone
  // date = local calendar day 'YYYY-MM-DD' of row.recorded in timeZone
  // counted rows: error === '' AND (finished === 'true' OR Number(tics) >= category.attemptMinTics)
  //   (rows with tics '' and not finished are not counted)
  // per day with >= 1 counted row, ascending by date (days with none are omitted):
  //   attempts = counted rows; finishes = counted rows with finished === 'true' (any replay category);
  //   finishRate = (finishes / attempts).toFixed(3);
  //   bestTime = time of the fastest (Number(timeTics)) finish that day whose category === categoryName, else '';
  //   pbSoFar = same over this day and all earlier days, else ''
  // → [{ date, attempts, finishes, finishRate, bestTime, pbSoFar }]  keys = PROGRESS_COLUMNS, all strings
reportLine(outcome)
  // outcome: { file, status, ...fields }; file may be a path (only the base name is printed)
  // → one line (no '\n' or '\r'; newlines inside a message become a space), base name + two spaces + text:
  //   status 'finished'  { time, newPb }                          → `finished ${time}` + (newPb ? '  NEW PB' : '')
  //   status 'attempt'   { endTime, endSector, health, cause }    → `attempt  ended ${endTime}  sector ${endSector}  hp ${health}  ${cause}`
  //   status 'short'     { time }   (unfinished, under 10 s)      → `short ${time}`
  //   status 'indexed'                                           → `already indexed`
  //   status 'recording'                                         → `still recording`
  //   status 'error'     { message }                             → `error: ${message}`
  //   status 'failed'    { message }                             → `replay failed: ${message}`
```

## Cases

### AC8 — attemptSummary / attemptRow
| # | Test name | Setup | Action | Assertion |
|---|---|---|---|---|
| 1 | attemptSummary reports a death from the last tic row | `trace([tic 0 h100 s0, tic 1 h100, tic 498 h12 sector 410 kills 6, tic 499 h0 sector 412 kills 7 items 3 secrets 1])` | `attemptSummary(t)` | deepEqual `{ endTic: 499, endTime: '0:14.29', endSector: 412, health: 0, cause: 'death', kills: 7, items: 3, secrets: 1 }` |
| 2 | attemptSummary treats negative health as a death | last tic row `tic 120 health -20 sector 5` | same | `health === -20`, `cause === 'death'`, `endTic === 120` |
| 3 | attemptSummary reports a reset when health is above 0 | last tic row `tic 4157 health 37 sector 88 kills 50 items 10 secrets 2`; second variant with health 1 | same | first: deepEqual `{ endTic: 4157, endTime: '1:58.80', endSector: 88, health: 37, cause: 'reset', kills: 50, items: 10, secrets: 2 }`; health 1 → `cause 'reset'` |
| 4 | attemptSummary ignores event rows after the last tic row | tic rows 299, 300 (h50, sector 20, kills 4, items 2), then `301,damage` (sector 21, h -5, kills 4, detail `source=MT_SHOTGUY;amount=55`) and `301,kill` (kills 5) | same | `endTic 300`, `health 50`, `cause 'reset'`, `endSector 20`, `kills 4`, `items 2` |
| 5 | attemptSummary finds columns by header name | header with `health` and `sector` swapped and `secrets` before `kills` (lines built by hand to match), last tic `tic 10 sector 7 health 0 kills 3 secrets 1` | same | `endSector 7`, `health 0`, `cause 'death'`, `kills 3`, `secrets 1` |
| 6 | attemptSummary reads CRLF traces with blank lines | case 1 lines with `eol = '\r\n'` plus an extra `'\r\n\r\n'` at the end | same | deepEqual the case 1 result |
| 7 | attemptSummary returns an error for a trace without tic rows | (a) `trace([])` (header only), (b) header + one `line_use` row, (c) `''` | same | each: `error` matches `/no tic rows/i`; `Object.keys(r)` deepEqual `['error']` |
| 8 | attemptSummary ends at the real 189 trace's last tic | header + the four real last lines (literal): `12954,tic,…,566,124,145,8,224,43,3,14,-40,7424,0,` / `12955,line_use,…,line=5874;special=11;tag=0` / `12955,exit,…,secret=0` / `12955,tic,-2399.73,2509.99,-264.00,215.16,6.667,566,124,145,8,224,43,3,9,-40,3584,2,` | same | `endTic 12955`, `endTime '6:10.17'` (= the known finish time), `endSector 566`, `health 124`, `kills 224`, `items 43`, `secrets 3` |
| 9 | attemptRow builds an attempts.csv row of strings | `row({ number: '100', sha1: 'ab12', … })`, case 1 summary (literal object) | `attemptRow(r, s)` | `Object.keys` deepEqual `ATTEMPT_COLUMNS`; deepEqual `{ number: '100', sha1: 'ab12', endTic: '499', endTime: '0:14.29', endSector: '412', health: '0', cause: 'death', kills: '7', items: '3', secrets: '1' }`; `parseCsv(toCsv([x], ATTEMPT_COLUMNS))` deepEqual `[x]`; `ATTEMPT_COLUMNS` deepEqual the literal list |

### AC9 — runFolderName / runJson
`R = row({ number: '189', source: 'strg/strg04/strg04m-00189.lmp', sha1: 'c0ffee', recorded: '2026-11-23T23:37:24.656Z', tics: '13331' })`,
`P = { file: 'strg04m-00189.lmp', finished: true, map: 'MAP04', time: '6:10.17', timeTics: 12956, kills: '224/224', items: '43/114', secrets: '3/3', category: 'UV Max', message: '' }`.

| # | Test name | Setup | Action | Assertion |
|---|---|---|---|---|
| 10 | runFolderName pads minutes, seconds and number | — | `runFolderName('6:10.17', 189)`, `('0:58.20', 7)` | `'0610.17_00189'`, `'0058.20_00007'` |
| 11 | runFolderName accepts the number as a string | — | `runFolderName('6:10.17', '189')`, `('6:10.17', '00189')` | both `'0610.17_00189'` |
| 12 | runFolderName never truncates long times or numbers | — | `('61:02.03', 5)`, `('6:10.17', 123456)` | `'6102.03_00005'`, `'0610.17_123456'` |
| 13 | runJson builds a new run.json in key order | R, P | `runJson(R, P, { traceBuild: 'run-trace abc1234', port: 'dsda-doom 0.29.4' })` | deepEqual `{ source: 'strg/strg04/strg04m-00189.lmp', number: 189, sha1: 'c0ffee', recorded: '2026-11-23T23:37:24.656Z', time: '6:10.17', timeTics: 12956, kills: '224/224', items: '43/114', secrets: '3/3', category: 'UV Max', port: 'dsda-doom 0.29.4', traceBuild: 'run-trace abc1234', tags: [] }`; `Object.keys` deepEqual `RUN_KEYS`; `RUN_KEYS` deepEqual the literal list |
| 14 | runJson keeps the user's tags and extra keys | `existing` = the scratch-era shape (no sha1, `traceBuild: 'run-trace 506ee5e'`, `tags: ['x']`) plus `{ rating: 5, comment: 'clean' }` after tags | `runJson(R, P, { traceBuild: 'run-trace abc1234', port: 'p', existing })` | `tags` deepEqual `['x']`; `rating 5`, `comment 'clean'`; `traceBuild 'run-trace abc1234'`; `sha1 'c0ffee'`; `Object.keys` deepEqual `[...RUN_KEYS, 'rating', 'comment']` |
| 15 | runJson replaces stale standard fields from the existing file | existing with `time: '9:99.99'`, `timeTics: 1`, `number: 1`, `category: 'old'` | same | time/timeTics/number/category from R and P |
| 16 | runJson does not mutate its inputs | deep copies (`structuredClone`) of R, P, existing | runJson, then mutate `result.tags.push('y')` | inputs deepEqual their copies (so `existing.tags` is still `['x']`) |
| 17 | runJson uses empty tags when the existing tags are not a list, and '' for a missing port | existing `{ tags: 'x' }`; opts without port | same | `tags` deepEqual `[]`; `port === ''` |

### AC10 — pickPb
`ROWS` (input order deliberately not sorted):
- `done({ number: '79', sha1: 's79', time: '5:00.00', timeTics: '10500', category: 'UV Speed' })` (fastest, wrong category)
- `done({ number: '250', sha1: 's250', time: '6:10.17', timeTics: '12956' })` (tie, higher number first)
- `done({ number: '189', sha1: 's189', time: '6:10.17', timeTics: '12956' })`
- `done({ number: '300', sha1: 's300', time: '6:20.00', timeTics: '13300' })`
- `open({ number: '5', sha1: 's5', tics: '9000' })`, `row({ number: '6', sha1: 's6', error: 'unsupported demo version 255' })`

| # | Test name | Setup | Action | Assertion |
|---|---|---|---|---|
| 18 | pickPb picks the fastest run of the category, ties to the lower number | ROWS | `pickPb(ROWS, STRG04M_CATEGORY)` | deepEqual `{ pb: 'runs/0610.17_00189', number: 189, sha1: 's189', time: '6:10.17', timeTics: 12956 }`; `Object.keys` = `['pb', 'number', 'sha1', 'time', 'timeTics']` |
| 19 | pickPb compares times as numbers | `done({ number: '2', time: '6:10.17', timeTics: '12956' })`, `done({ number: '3', time: '4:45.69', timeTics: '9999' })` | same | `number 3`, `pb 'runs/0445.69_00003'` (string compare would pick 12956) |
| 20 | pickPb uses the category's own name | ROWS | `pickPb(ROWS, { ...STRG04M_CATEGORY, category: '', categoryName: 'UV Speed', name: 'strg04' })` | `number 79`, `pb 'runs/0500.00_00079'` |
| 21 | pickPb returns null without a matching finished run | (a) `[]`, (b) only the UV Speed row + `open` + error row | `pickPb(rows, STRG04M_CATEGORY)` | each deepEqual `{ pb: null }` |
| 22 | pickPb skips finished rows without a time | `done({ number: '1', time: '', timeTics: '' })` + `done({ number: '2', time: '6:20.00', timeTics: '13300' })` | same | `number 2` |

### AC11 — progressRows
Zone `NY = 'America/New_York'` (UTC-5 in November). `DAYS` rows (given shuffled in the test, e.g. reversed):

| id | row | NY local day | counted |
|---|---|---|---|
| a1 | `open({ number: '1', tics: '400', recorded: '2026-11-23T23:30:00.000Z' })` | 11-23 18:30 | attempt |
| a2 | `done({ number: '2', time: '6:30.00', timeTics: '13650', recorded: '2026-11-24T01:00:00.000Z' })` | 11-23 20:00 (after UTC midnight) | finish |
| a3 | `open({ number: '3', tics: '200', recorded: '2026-11-24T02:00:00.000Z' })` | 11-23 | short, no |
| a4 | `row({ number: '4', tics: '5000', error: 'no end marker (truncated?)', recorded: '2026-11-24T03:00:00.000Z' })` | 11-23 | error, no |
| a5 | `open({ number: '5', tics: '350', recorded: '2026-11-24T04:59:59.000Z' })` | 11-23 23:59:59 | attempt (boundary 350) |
| b1 | `open({ number: '6', tics: '349', recorded: '2026-11-24T05:00:00.000Z' })` | 11-24 00:00 | short (349), no |
| b2 | `open({ number: '7', tics: '5000', recorded: '2026-11-24T15:00:00.000Z' })` | 11-24 | attempt |
| b3 | `open({ number: '8', tics: '1000', recorded: '2026-11-24T16:00:00.000Z' })` | 11-24 | attempt |
| d1 | `open({ number: '9', tics: '100', recorded: '2026-11-25T17:00:00.000Z' })` | 11-25 | short only → no row |
| c1 | `done({ number: '10', time: '6:00.00', timeTics: '12600', category: 'UV Speed', recorded: '2026-11-26T17:00:00.000Z' })` | 11-26 | finish (not UV Max) |
| c2 | `done({ number: '11', time: '6:10.17', timeTics: '12956', recorded: '2026-11-26T18:00:00.000Z' })` | 11-26 | finish, new PB |
| c3 | `done({ number: '12', time: '6:20.00', timeTics: '13300', recorded: '2026-11-26T19:00:00.000Z' })` | 11-26 | finish |
| c4 | `open({ number: '13', tics: '800', recorded: '2026-11-26T20:00:00.000Z' })` | 11-26 | attempt |

| # | Test name | Setup | Action | Assertion |
|---|---|---|---|---|
| 23 | progressRows gives one row per local day in date order | DAYS reversed | `progressRows(rows, STRG04M_CATEGORY, { timeZone: NY })` | deepEqual `[{ date: '2026-11-23', attempts: '3', finishes: '1', finishRate: '0.333', bestTime: '6:30.00', pbSoFar: '6:30.00' }, { date: '2026-11-24', attempts: '2', finishes: '0', finishRate: '0.000', bestTime: '', pbSoFar: '6:30.00' }, { date: '2026-11-26', attempts: '4', finishes: '3', finishRate: '0.750', bestTime: '6:10.17', pbSoFar: '6:10.17' }]`; each row's keys deepEqual `PROGRESS_COLUMNS`; `PROGRESS_COLUMNS` deepEqual the literal list |
| 24 | progressRows groups by the given time zone | same rows | `{ timeZone: 'UTC' }` | the `2026-11-23` row has `attempts '1'`, `finishes '0'` (only a1); the `2026-11-24` row has `attempts '4'` (a2, a5, b2, b3; not a3/a4/b1), `finishes '1'` |
| 25 | progressRows counts finished runs under the attempt minimum | `done({ number: '1', tics: '200', time: '0:05.00', timeTics: '175', recorded: '2026-11-23T17:00:00.000Z' })` | NY | `[{ date: '2026-11-23', attempts: '1', finishes: '1', finishRate: '1.000', bestTime: '0:05.00', pbSoFar: '0:05.00' }]` |
| 26 | progressRows honours the category's attemptMinTics | a1 (400 tics) + b2 (5000 tics) | category `{ ...STRG04M_CATEGORY, attemptMinTics: 1000 }`, NY | only b2 counted: deepEqual `[{ date: '2026-11-24', attempts: '1', finishes: '0', finishRate: '0.000', bestTime: '', pbSoFar: '' }]` |
| 27 | progressRows defaults to the system time zone | DAYS | no options vs `{ timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }` | deepEqual each other |
| 28 | progressRows of no countable rows is empty | (a) `[]`; (b) a3, a4, b1, d1 only | NY | each deepEqual `[]` |
| 29 | progressRows output survives a CSV round trip | case 23 result `out` | `parseCsv(toCsv(out, PROGRESS_COLUMNS))` | deepEqual `out` |

### AC12 — reportLine
| # | Test name | Setup | Action | Assertion |
|---|---|---|---|---|
| 30 | reportLine reports a finished run and a new PB | `{ file: 'strg04m-00189.lmp', status: 'finished', time: '6:10.17', newPb: true }`; same with `newPb: false` | `reportLine(o)` | `'strg04m-00189.lmp  finished 6:10.17  NEW PB'`; `'strg04m-00189.lmp  finished 6:10.17'` |
| 31 | reportLine reports an attempt's end | `{ file: 'strg04m-00100.lmp', status: 'attempt', endTime: '1:58.80', endSector: 412, health: 0, cause: 'death' }`; variant `health: -20` | same | `'strg04m-00100.lmp  attempt  ended 1:58.80  sector 412  hp 0  death'`; variant contains `'  hp -20  death'` |
| 32 | reportLine reports a short unfinished demo | `{ file: 'strg04m-00002.lmp', status: 'short', time: '0:05.46' }` | same | `'strg04m-00002.lmp  short 0:05.46'` |
| 33 | reportLine reports skipped demos | `status: 'indexed'`, `'recording'` | same | `'strg04m-00189.lmp  already indexed'`, `'strg04m-00500.lmp  still recording'` |
| 34 | reportLine reports errors and replay failures | `{ status: 'error', message: 'unsupported demo version 255' }`, `{ status: 'failed', message: 'exit 1: no IWAD' }` | same | `'x-00001.lmp  error: unsupported demo version 255'`, `'x-00002.lmp  replay failed: exit 1: no IWAD'` |
| 35 | reportLine prints the base name of a path | `file: 'C:\\demos\\strg\\strg04\\strg04m-00189.lmp'` and `'strg/strg04/Success/strg04m/strg04m-00189.lmp'`, status indexed | same | both `'strg04m-00189.lmp  already indexed'` |
| 36 | reportLine keeps a multi-line message on one line | `{ status: 'failed', message: 'exit 3: boom\r\nat line 2\nend' }` | same | no `\n`/`\r` in the result; equals `'x-00003.lmp  replay failed: exit 3: boom at line 2 end'` |

## Expected RED
The new names are read by destructuring from `import * as category`, so before the code exists each is
`undefined`, the module still loads and the 53 AC1-AC7 tests stay green (444 pass).
- Cases 1-8, 10-12, 13-17 (call first), 18-22, 23-29, 30-36: `TypeError: attemptSummary is not a function`
  (resp. `runFolderName`, `runJson`, `pickPb`, `progressRows`, `reportLine`).
- Case 9: `TypeError: attemptRow is not a function` (called before the `ATTEMPT_COLUMNS` asserts).
- Constants: the literal-list asserts on `ATTEMPT_COLUMNS` / `RUN_KEYS` / `PROGRESS_COLUMNS` sit after the
  function call in cases 9, 13 and 23, so those also fail with the TypeError first.
- Expected `npm test`: 444 pass, 36 fail, all 36 in `category.test.mjs`, every failure a "is not a function"
  TypeError. Any other failure (syntax error, an AC1-AC7 test failing, a file-level crash) means a helper used a
  new export at top level: fix the test file, not the code.

## Notes for the code planner
- `trace.mjs` does not need to change: `attemptSummary` can split the CSV itself. If `parseTrace` gains
  `health`, its tests in `test/unit/trace.test.mjs` must stay green.
- `formatTics` from `demo.mjs` gives `endTime`; date grouping can use
  `new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })`
  (gives `YYYY-MM-DD`; checked: `2026-11-24T04:59:59Z` → `2026-11-23`, `05:00:00Z` → `2026-11-24` in New York).
- `pickPb` can reuse `runFolderName`; `progressRows` can reuse the same candidate rule as `pickPb`.

## Decisions at approval (orchestrator, fast mode, 2026-11-27)
3. progress.csv `finishes` counts only runs that met the category (a "finish" in strg04m = a valid UV Max run);
   00079 (UV Speed) counts as an attempt but not a finish. bestTime/pbSoFar as proposed.
- The `finished` report line notes a finish in another category: `<file>  finished 6:30.60  (UV Speed, not UV Max)`.
- Unknown status in reportLine: `<file>  <status>`.
- Everything else as proposed. Follow-up: in a speed category, runs labelled with a stricter category (UV Max) should
  also count (DSDA category hierarchy).
