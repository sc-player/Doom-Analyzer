# AC4: levelstat, analysis and CSV text parsing

Test plan. Tier: unit. Runner: `node:test` + `node:assert/strict`, no dependencies, Node 24.
Single file: `node --test test/unit/demo.test.mjs`. Full suite: `npm test` (83 passing before this AC).

## Findings that shape the plan
Checked on this machine against `scripts/lib/demo.mjs` and the dsda-doom submodule. The probe
scripts live in the session scratchpad. No repo files were touched.

- **The levelstat format is defined by** `prboom2/src/e6y.c` `e6y_WriteStats`. The file is opened
  `"wb"` and every line ends in an explicit `\r\n`. The line format is
  `"%s - %Nd:%05.2f (%Md:%02d)  K: %Ad/%-Bd%Cs  I: %Dd/%-Ed%Fs  S: %Gd/%-Hd %Is\r\n"`.
  - The widths N..H come from the number of digits in the **largest value across all levels**.
    In a multi-level file the minutes are right-aligned (` 0:41.20`), kill counts are
    right-aligned (`K:   7/9`), and totals are left-aligned and padded (`9  `).
  - `%Cs`/`%Fs`/`%Is` hold the per-player breakdown, written only with 2 or more players
    (` (100+124)`). There is always a trailing space after the secrets total.
  - Minutes have no upper limit (`60:00.00`, `125:03.40`). The seconds can never print as
    `60.00`: the maximum is 2099/35 = 59.97.
  - The map name is `dsda_MapLumpName`, with `s` appended on a secret exit (`MAP15s`).
    Lines appear in the order the levels were completed. A demo that ends before any exit gives
    an empty file.
  - The per-player kill count is `killcount - maxkilldiscount` (e6y.c:491).
    `dsda_WatchResurrection` (dsda.c:321) adds 1 to `maxkilldiscount` for every resurrection of a
    counted monster, as long as the player has `killcount > 0`, **even if the monster died by
    infighting**. So a single-player run can legitimately print a **negative kill count**
    (`K: -1/224`).
- **The analysis format is defined by** `dsda/analysis.c` `dsda_WriteAnalysis`. The file is opened
  `"w"`, which is text mode, so it has CRLF on Windows. It always has the same 20 lines,
  `key value`, in a fixed order. Every value is an int except `category`, which is one of
  `UV Max`, `UV Speed`, `UV Tyson`, `UV Fast`, `UV Respawn`, `NM Speed`, `NM 100S`, `NoMo`,
  `NoMo 100S`, `Stroller`, `Pacifist` or `Other` (values with spaces). One key starts with a
  digit (`100k`, `100s`).
- **Consumers.**
  - `lib/dsda.mjs` `playDemo` reads both files as latin1. When `parseLevelstat` returns null,
    the result is `finished: false` with the message `unparsed levelstat`.
  - `toCsv` writes the triage CSV in `scripts/demo.mjs`. Its `cmdline` column contains quotes
    and spaces. The `output/analysis/*.mjs` scratch scripts also use `toCsv`.
  - `parseCsv` is used by the `output/analysis/*.mjs` scratch scripts, which read with
    `readFileSync(..., 'utf8')`. That call does **not** strip a BOM.
- **Probed current behaviour.** These cases are already correct:
  - the 189 line with or without CRLF or a final newline;
  - padded multi-level lines;
  - the last line of a multi-level file;
  - times of an hour or more (`60:00.00` gives 126000, `125:03.40` gives 262619);
  - the coop breakdown (the totals are taken);
  - the `MAP15s` map name;
  - kills above the total (`230/224`);
  - empty text, blank-only text and garbage, which all give null;
  - analysis with CRLF or LF, values with spaces, trailing spaces, a key with no value
    (ignored), and empty text (`{}`);
  - CSV round trip of commas, quotes, LF and CRLF inside fields, and leading/trailing spaces;
  - CRLF input, lone-CR input, and a quoted CRLF inside a CRLF file;
  - an empty trailing field, missing fields (filled with `''`) and extra fields (dropped);
  - no final newline and blank lines (both skipped);
  - `toCsv` with Date (ISO), null/undefined (empty), 0/false (`0`/`false`), a column subset and
    order, and no rows.
- **Real gaps found (these drive this AC's genuine RED):**
  1. **A negative kill count makes a finished run look unfinished.** `parseLevelstat` matches
     `K: *(\d+\/\d+)`, so `K: -1/224` does not match. It returns null, and `playDemo` reports
     `unparsed levelstat` / not finished for a run that exited the level. This is rare, but dsda
     really writes it (see above).
  2. **`toCsv` does not escape column names.** The header is `columns.join(',')`, so a column
     named `a,b` or `say "x"` breaks the header. `parseCsv(toCsv(rows))` then gives the wrong
     keys (probe: `{a:'1', b:'2', c:''}` for columns `a,b` and `c`). Values are escaped but
     names are not, which is inconsistent. Today's column names are plain identifiers, so this
     is latent.
  3. **`parseCsv` keeps a UTF-8 BOM in the first header name.** `'﻿a,b\n1,2'` gives
     `{'﻿a': '1', b: '2'}`, so `row.a` is undefined. A CSV saved by Excel as "CSV UTF-8"
     starts with a BOM, and the analysis scripts read with `'utf8'`, which does not strip it.
- **Noticed, deliberately not planned.** I'd raise these with the user rather than test them now:
  - (a) In a **single-column** CSV, a row whose value is empty is dropped:
    `parseCsv(toCsv([{a:''},{a:'x'}]))` gives `[{a:'x'}]`. This happens because blank-line
    skipping cannot tell the two apart. None of our CSVs has a single column.
  - (b) `toCsv` throws `RangeError: Invalid time value` on an invalid `Date`. The only Date
    source today is `fs.Stats.mtime`, which is always valid.
  - (c) `parseAnalysis` and `parseLevelstat` don't strip a BOM. dsda never writes one.
  - (d) An unquoted field containing a `"` (not RFC 4180, and never produced by `toCsv`)
    switches into quoted mode.

## Multi-level demos: current behaviour only
The user decided (AC17 discussion) that multi-level demos are a separate concern. AC4 pins
**"parseLevelstat returns the last level"** as current behaviour. Backlog **B-03** later changes
this to keep every line. To make that change cheap:
- the multi-level test is self-contained (one `test(...)`), and its name says it is current
  behaviour and points at B-03;
- the fixture `levelstat-multi.txt` holds three distinct levels with distinct values, so B-03 can
  assert all three rows from the same file without a new fixture;
- the single-line tests don't depend on "last line" semantics, and B-03 shouldn't have to touch
  them.

## Fixtures (new, `test/fixtures/`)
These are small text files with dsda's exact bytes (CRLF, padding, trailing space). The test
writer creates them in the RED step.

| File | Bytes (`\r\n` = CRLF) |
|---|---|
| `levelstat-189.txt` | `MAP04 - 6:10.17 (6:10)  K: 224/224  I: 43/114  S: 3/3 \r\n` |
| `levelstat-multi.txt` | `MAP01 -  0:41.20 ( 0:41)  K:  45/45   I: 12/12  S: 2/2 \r\n`<br>`MAP02 - 12:03.00 (12:44)  K: 105/120  I:  3/80  S: 0/5 \r\n`<br>`MAP03 -  1:05.71 (13:50)  K:   7/9    I:  0/2   S: 1/1 \r\n` |
| `analysis-189.txt` | 20 lines in `dsda_WriteAnalysis` order, each ending `\r\n`: `skill 4`, `nomonsters 0`, `respawn 0`, `fast 0`, `pacifist 0`, `stroller 0`, `reality 0`, `almost_reality 0`, `reborn 0`, `100k 1`, `100s 1`, `missed_monsters 0`, `missed_secrets 0`, `weapon_collector 0`, `tyson_weapons 0`, `turbo 0`, `solo_net 0`, `coop_spawns 0`, `category UV Max`, `signature 1` |

How the multi-level padding was derived:
- The widths come from e6y_WriteStats over the three levels: minutes max 12 (2 digits), total
  minutes max 13 (2), kills max 105 (3) and 120 (3), items max 12 (2) and 80 (2), secrets max 2
  (1) and 5 (1).
- I checked these three lines with the current parser: they give MAP01 0:41.20/1442, MAP02
  12:03.00/25305 and MAP03 1:05.71/2300.

`analysis-189.txt` is reconstructed from `dsda_WriteAnalysis` and the known 189 result. No real
analysis.txt was found on disk. The `100k`/`100s` values of 1 match "UV Max", which requires
both. If a real one turns up from a 189 replay, it can replace this file as long as `skill`,
`category` and `signature` still read 4 / `UV Max` / 1. The deepEqual in case P1 would then need
the real values.

**Line endings and git.**
- The repo has `core.autocrlf=true` and no `.gitattributes`. Git would store these files with LF
  and check them out as CRLF on this machine only.
- Add `.gitattributes` with `test/fixtures/** -text` so the committed bytes are dsda's real
  bytes. This also suits AC11's DEHACKED fixture.
- The tests must still **not depend on** the line endings of the files on disk:
  - fixture-based assertions check parsed values only;
  - every assertion where line endings matter builds the CRLF or LF text in code from the
    fixture: `t.replace(/\r?\n/g, '\r\n')` and `t.replace(/\r\n/g, '\n')`.

Read fixtures with
`readFileSync(new URL('../fixtures/<name>', import.meta.url), 'latin1')`. That is the encoding
`playDemo` uses. Only repo files are read; no real demos and nothing from `data/`.

## Cases

All tests go in `test/unit/demo.test.mjs`, in four new `describe` blocks after the existing
ones. Existing tests and imports stay as they are. Add:
```js
import { readFileSync } from 'node:fs';
import { parseLevelstat, parseAnalysis, toCsv, parseCsv } from '../../scripts/lib/demo.mjs';
const fixture = name => readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'latin1');
const crlf = t => t.replace(/\r?\n/g, '\r\n');
const lf = t => t.replace(/\r\n/g, '\n');
```

`S189` = `{ map: 'MAP04', time: '6:10.17', timeTics: 12956, kills: '224/224', items: '43/114', secrets: '3/3' }`.

### `describe('parseLevelstat')`
| # | Test name | Setup | Action | Assertion |
|---|---|---|---|---|
| L1 | parseLevelstat reads the strg04m-00189 sample | `fixture('levelstat-189.txt')` | parseLevelstat | deepEqual `S189` |
| L2 | parseLevelstat gives the same result for CRLF and LF text | fixture 189 | parse `crlf(t)` and `lf(t)` | both deepEqual `S189` |
| L3 | parseLevelstat reads a line without a trailing newline | `'MAP04 - 6:10.17 (6:10)  K: 224/224  I: 43/114  S: 3/3 '` | parse | deepEqual `S189` |
| L4 | parseLevelstat returns the last level of a multi-level file (current behaviour; B-03 will keep every level) | `fixture('levelstat-multi.txt')` | parse | deepEqual `{ map:'MAP03', time:'1:05.71', timeTics:2300, kills:'7/9', items:'0/2', secrets:'1/1' }` |
| L5 | parseLevelstat reads padded columns from a multi-level file | first line of the multi fixture: `lf(t).split('\n')[0]` | parse | deepEqual `{ map:'MAP01', time:'0:41.20', timeTics:1442, kills:'45/45', items:'12/12', secrets:'2/2' }` |
| L6 | parseLevelstat ignores trailing blank lines | `crlf` 189 text + `'\r\n\r\n'` | parse | deepEqual `S189` |
| L7 | parseLevelstat reads level times of an hour or more | `'MAP01 - 60:00.00 (60:00)  K: 1/1  I: 0/0  S: 0/0 \r\n'` and `'MAP01 - 125:03.40 (125:03)  K: 1/1  I: 0/0  S: 0/0 \r\n'` | parse each | time `'60:00.00'` with timeTics 126000; time `'125:03.40'` with timeTics 262619 |
| L8 | parseLevelstat takes the totals from a coop line, not the per-player breakdown | `'MAP04 - 6:10.17 (6:10)  K: 224/224 (100+124)  I: 43/114 (20+23)  S: 3/3  (1+2)\r\n'` | parse | deepEqual `S189` |
| L9 | parseLevelstat keeps the secret-exit suffix in the map name | `'MAP15s - 1:00.00 (1:00)  K: 1/1  I: 0/0  S: 0/0 \r\n'` | parse | `map === 'MAP15s'`, timeTics 2100 |
| L10 | parseLevelstat reads a kill count above the total | `'MAP01 - 1:00.00 (1:00)  K: 230/224  I: 0/0  S: 0/0 \r\n'` | parse | `kills === '230/224'` |
| L11 | parseLevelstat reads a negative kill count (resurrections discounted below zero) | `'MAP01 - 1:00.00 (1:00)  K: -1/224  I: 0/0  S: 0/0 \r\n'` | parse | deepEqual `{ map:'MAP01', time:'1:00.00', timeTics:2100, kills:'-1/224', items:'0/0', secrets:'0/0' }` **(bug 1)** |
| L12 | parseLevelstat returns null for an empty file, blank lines or an unrecognised line | `''`, `'\r\n\r\n'`, `'hello\r\n'` | parse each | each `=== null` |

### `describe('parseAnalysis')`
| # | Test name | Setup | Action | Assertion |
|---|---|---|---|---|
| P1 | parseAnalysis reads the strg04m-00189 sample | `fixture('analysis-189.txt')` | parseAnalysis | deepEqual the full 20-key object: `skill:4`, the 0/1 flags as numbers (`'100k':1`, `'100s':1`, the rest 0), `category:'UV Max'`, `signature:1` |
| P2 | parseAnalysis gives the same result for CRLF and LF text | analysis fixture | parse `crlf(t)` and `lf(t)` | deepEqual each other, and `category === 'UV Max'` |
| P3 | parseAnalysis keeps spaces inside a value | `'category NM 100S\n'`, `'category NoMo 100S\r\n'`, `'category UV Tyson'` | parse each | category `'NM 100S'`, `'NoMo 100S'`, `'UV Tyson'` |
| P4 | parseAnalysis trims trailing whitespace from a value | `'category UV Max   \r\n'` | parse | deepEqual `{ category: 'UV Max' }` |
| P5 | parseAnalysis converts integers, including negative ones, and leaves other values as text | `'skill 4\nmissed_monsters -1\nratio 1.5\n'` | parse | deepEqual `{ skill:4, missed_monsters:-1, ratio:'1.5' }` |
| P6 | parseAnalysis ignores blank lines and keys without a value | `''` and `'\r\ncategory\r\n\r\nskill 4\r\n'` | parse each | `{}` and `{ skill: 4 }` |

### `describe('toCsv')`
| # | Test name | Setup | Action | Assertion |
|---|---|---|---|---|
| W1 | toCsv writes a header from the first row's keys and one line per row | `[{a:1,b:'x'},{a:2,b:'y'}]` | toCsv | `=== 'a,b\n1,x\n2,y\n'` |
| W2 | toCsv writes only the given columns, in the given order | `[{a:1,b:2,c:3}]`, columns `['c','a']` | toCsv | `=== 'c,a\n3,1\n'` |
| W3 | toCsv quotes fields containing commas, quotes, LF or CR and doubles inner quotes | `[{a:'x,y', b:'say "hi"', c:'l1\nl2', d:'l1\r\nl2', e:'plain'}]` | toCsv | `=== 'a,b,c,d,e\n"x,y","say ""hi""","l1\nl2","l1\r\nl2",plain\n'` |
| W4 | toCsv writes null and undefined as empty, a Date as ISO text, 0 and false as text | `[{d:new Date(Date.UTC(2026,10,26,1,2,3)), n:null, u:undefined, z:0, f:false}]` | toCsv | `=== 'd,n,u,z,f\n2026-11-26T01:02:03.000Z,,,0,false\n'` |
| W5 | toCsv with no rows writes just the header line | `[]`, then `[]` with `['a','b']` | toCsv | `'\n'` and `'a,b\n'` |
| W6 | toCsv quotes column names that contain commas or quotes | `[{'a,b':1, 'say "x"':2, c:3}]` | toCsv | first line `=== '"a,b","say ""x""",c'`; `parseCsv(out)` deepEqual `[{'a,b':'1','say "x"':'2',c:'3'}]` **(bug 2)** |

### `describe('parseCsv')`
| # | Test name | Setup | Action | Assertion |
|---|---|---|---|---|
| C1 | parseCsv round-trips commas, quotes, newlines, spaces and empty fields written by toCsv | rows (all string values): `{a:'x,y', b:'say "hi"', c:'l1\nl2', d:'l1\r\nl2', e:' pad ', f:''}` plus a second plain row `{a:'1',b:'2',c:'3',d:'4',e:'5',f:'6'}` | `parseCsv(toCsv(rows))` | deepEqual rows |
| C2 | parseCsv round-trips a footer command line with quoted paths | `[{file:'strg04m-00189.lmp', cmdline:'-iwad "DOOM2.WAD" -file "STRG.wad" "My Wads/x y.wad" -complevel 2'}]` | `parseCsv(toCsv(rows))` | deepEqual rows |
| C3 | parseCsv reads CRLF input the same as LF input | `'a,b\r\n1,2\r\n3,4\r\n'` and its `lf()` form | parse each | both deepEqual `[{a:'1',b:'2'},{a:'3',b:'4'}]` |
| C4 | parseCsv keeps a CRLF inside a quoted field of a CRLF file | `'a,b\r\n"x\r\ny",2\r\n'` | parse | deepEqual `[{a:'x\r\ny', b:'2'}]` |
| C5 | parseCsv reads an empty trailing field, fills missing fields and drops extra ones | `'a,b\n1,\n2\n3,4,5\n'` | parse | deepEqual `[{a:'1',b:''},{a:'2',b:''},{a:'3',b:'4'}]` |
| C6 | parseCsv reads a last line without a newline and lone-CR line endings | `'a,b\n1,2'` and `'a,b\r1,2\r'` | parse each | both deepEqual `[{a:'1',b:'2'}]` |
| C7 | parseCsv skips blank lines and returns no rows for empty or header-only text | `'a,b\n1,2\n\n3,4\n'`; `''`; `'a,b\r\n'` | parse each | `[{a:'1',b:'2'},{a:'3',b:'4'}]`; `[]`; `[]` |
| C8 | parseCsv returns every value as text | `toCsv([{n:12956, f:false}])` | parse | deepEqual `[{n:'12956', f:'false'}]` |
| C9 | parseCsv ignores a UTF-8 byte order mark before the header | `'﻿a,b\r\n1,2\r\n'` | parse | deepEqual `[{a:'1',b:'2'}]` **(bug 3)** |

Total: **33 new tests**: 12 parseLevelstat, 6 parseAnalysis, 6 toCsv, 9 parseCsv.

## Files
- **Extend** `test/unit/demo.test.mjs`: the new imports, three small helpers (`fixture`, `crlf`,
  `lf`) and four `describe` blocks. Existing tests are unchanged.
- **Create** `test/fixtures/levelstat-189.txt`, `test/fixtures/levelstat-multi.txt` and
  `test/fixtures/analysis-189.txt` with the exact bytes above (CRLF, trailing spaces kept).
  Writing them from a script, e.g. `fs.writeFileSync` with explicit `\r\n`, avoids editors
  changing them.
- **Create** `.gitattributes` with `test/fixtures/** -text`. This keeps the committed fixture
  bytes as written. The tests pass with or without it.
- No new helpers in `test/helpers/`. AC6's fake-dsda can reuse the same fixtures for its
  levelstat+analysis scenario.

## Expected RED
Run `node --test test/unit/demo.test.mjs`. The 83 existing tests still pass.

| Test | Before the code change |
|---|---|
| L1-L10, L12 | **pass** (they characterise existing behaviour, as probed) |
| **L11** | fails: `AssertionError: Expected values to be strictly deep-equal: + actual null - expected { map: 'MAP01', ... kills: '-1/224' ... }` |
| P1-P6 | **pass** |
| W1-W5 | **pass** |
| **W6** | fails on the header line: `+ actual 'a,b,say "x",c'  - expected '"a,b","say ""x""",c'` |
| C1-C8 | **pass** |
| **C9** | fails: `+ actual [{ '﻿a': '1', b: '2' }]  - expected [{ a: '1', b: '2' }]` |

The suite should show 116 tests: **113 pass, 3 fail**.
- A missing-fixture `ENOENT` in L1/L2/L4/L5/P1/P2 means the fixtures were not created. That is
  not a valid RED.
- Any other failure among the characterisation tests is a probe mismatch. Stop and re-check
  before writing code.
- If the user declines a bug, delete its test (and the fix) rather than invert the assertion.

## Interfaces assumed
These are the existing signatures in `scripts/lib/demo.mjs`; none of them changes:
- `parseLevelstat(text: string) → { map, time, timeTics, kills, items, secrets } | null`. It
  reads the last non-blank line. `kills`/`items`/`secrets` are `'<n>/<total>'` strings and
  `time` is the text exactly as written.
- `parseAnalysis(text: string) → Record<string, number|string>`. Integer-looking values become
  numbers.
- `toCsv(rows: object[], columns?: string[]) → string`. The output is LF-terminated with a
  trailing `\n`. The default columns are `Object.keys(rows[0])`.
- `parseCsv(text: string) → Record<string,string>[]`. The keys come from the header row.

Behaviour contract for the code step (the only changes needed):
1. `parseLevelstat` accepts an optional leading `-` on the kill count (`K: *(-?\d+\/\d+)`). It
   is fine to allow it on items and secrets too, but no test requires that.
2. `toCsv` escapes column names with the same rule as values.
3. `parseCsv` drops one leading `﻿` from the text before parsing.

Nothing else should change. In particular, keep the "last line" semantics (B-03 owns that) and
the blank-line skipping.

## Ambiguities / notes
- **Bug 1 depends on a rare case.** I've seen no real demo with a negative kill count, but the
  dsda source allows one (infighting deaths resurrected by an arch-vile while the player has
  killcount > 0). The user may want to confirm it is in scope; the fix is a one-character regex
  change.
- **Bug 2 is latent.** No current column name contains `,` or `"`. It is included because "CSV
  round-trips" should hold for the header too, and the fix is trivial.
- **Bug 3 matters only for CSVs edited in Excel** and read back by the `output/analysis` scripts.
- **Bug names.** AC3 named its bug tests by behaviour, not `regression:` (`regression:` is used
  for bugs from the regression table). These three follow AC3.
- **`analysis-189.txt` is reconstructed, not captured** (see Fixtures).
- "Takes the last line" is pinned only by L4. When B-03 lands, rewrite L4 against the same
  fixture; L1-L3 and L5-L12 should not need changes.

## Added by the user at approval (2026-11-26): three more cases, also RED
- **C10** `parseCsv keeps a single-column row whose value is empty`: `'a\n\nx\n'` → wait, blank lines are
  separators; use a quoted empty value: `'a\n""\nx\n'` → `[{a: ''}, {a: 'x'}]`. Today the `""` row is dropped.
- **W7** `toCsv writes an invalid Date as an empty field instead of throwing`: `toCsv([{d: new Date('x')}])`
  → `'d\n\n'`... i.e. the data row is an empty field. Today it throws RangeError (toISOString).
- **L13 / P7** `parseLevelstat and parseAnalysis ignore a leading BOM`: fixture text prefixed with `﻿`
  parses to the same result as without it. Today parseLevelstat returns map `'﻿MAP04'` (or null) and
  parseAnalysis gets key `'﻿skill'`.
Expected RED therefore: 3 (original) + 4 (these) failing.
