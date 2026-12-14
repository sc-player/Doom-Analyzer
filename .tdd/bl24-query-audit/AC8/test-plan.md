# BL24 AC8 test plan: the milestone count is stored at processing time

Decision (feature plan open question): the count goes in `index.csv` / `attempts.csv` (attempts have no `run.json`), as a column
APPENDED at the end of each list (index: after `check`; attempts: after `deathY`), so old readers and old rows line up. `run.json`
(`RUN_KEYS`) is unchanged. Empty = unknown (no `lines.json` when processed, or an old row); `0` = counted, nothing reached.

## The shared rule (pure)
`milestoneCount(traceText, lines)` in `scripts/lib/timeline.mjs` = `milestones(timeline(traceText), lines).length`. `query.mjs`
keeps `makeRun`'s `milestones(tl, lines)` (it needs the list), and AC9's fallback calls `milestoneCount`. One rule, two callers.

## Cases

Fixture: LINES = `[{id:10,tag:3,trigger:'S1',special:38}, {id:11,tag:4,trigger:'S1',special:103}]` (no `category`, so both count; ids
as in `query-attempts-as-runs.test.mjs`). Event rows: `line_use` with detail `line=10;special=38;tag=3` / `line=11;special=103;tag=4`;
`exit` row with detail `secret=0`.

### `test/unit/timeline.test.mjs` (new describe `milestoneCount (BL24 AC8)`)
| # | name | setup | action | assertion |
|---|------|-------|--------|-----------|
| T1 | milestoneCount is the length of milestones(timeline(text), lines) | trace: tic rows 0..100, line_use tag 3 at 20, tag 4 at 60, exit at 100 | `milestoneCount(text, LINES)` | `=== 3`, and `=== milestones(timeline(text), LINES).length` |
| T2 | milestoneCount counts only what needs no lines when lines is empty | same trace | `milestoneCount(text, [])` | `=== 1` (the exit) |
| T3 | milestoneCount takes the `{ lines }` form of lines.json | same trace | `milestoneCount(text, { lines: LINES })` | `=== 3` |
| T4 | milestoneCount of a trace with no events is 0 | header + tic rows only | `milestoneCount(text, LINES)` | `=== 0` |
| T5 | milestoneCount counts a tag once however many lines or times it fires | line_use tag 3 at 20 and again at 30 | `milestoneCount(text, LINES)` | `=== 1` |

### `test/unit/category.test.mjs`
| # | name | setup | action | assertion |
|---|------|-------|--------|-----------|
| C1 | INDEX_COLUMNS and ATTEMPT_COLUMNS end in milestones | - | read the lists | `INDEX_COLUMNS.at(-1) === 'milestones'`, `ATTEMPT_COLUMNS.at(-1) === 'milestones'`; `RUN_KEYS` has no `milestones` |
| C2 | attemptRow writes the summary's milestones as a string; a missing one is empty | `DEATH_SUMMARY` | `attemptRow(row, {...DEATH_SUMMARY, milestones: 3})`; `attemptRow(row, {...DEATH_SUMMARY})`; `..., milestones: null` | `'3'`; `''`; `''` |
| C3 | indexRow and withReplay leave milestones empty (category-run fills it) | existing `indexRow` / `withReplay` fixtures | `indexRow(...)`, `withReplay(row, PLAY_189)` | `r.milestones === ''` both |

### `test/unit/category-run.test.mjs` (new describe `BL24 AC8: the milestone count is stored`, in-process `run(ctx, paths, ...)`)
Helpers (add): `LINES`, `eventRow(tic, tag)` = `traceLine({tic, type:'line_use', detail:`line=${..};special=..;tag=${tag}`})`,
`putLines(sb)` writes `mapDir(sb)/map/lines.json`, `FINISH_MS` = `FINISH()` with `files['trace.csv'] = trace([...START_LINES, eventRow(1,3), eventRow(2,4), exit row at 2])`
(3 milestones: tag:3, tag:4, exit), `ATTEMPT_MS` = `ATTEMPT()` with trace `[...START_LINES, eventRow(1,3), last row tic 399 health 0]` (1 milestone: tag:3).
| # | name | setup | action | assertion |
|---|------|-------|--------|-----------|
| R1 | a finished run's index row gets the count of its trace | `givenMap`-style: F189 + A100 demos, `putLines`, fake: F189 = FINISH_MS, A100 = ATTEMPT_MS | `run(ctx, paths)` | index.csv row F189 `milestones === '3'`; row A100 (unfinished) `milestones === ''` (the index column is for finished rows) |
| R2 | an attempt's attempts.csv row gets the count of its trace | same | same | attempts.csv row A100 `milestones === '1'` |
| R3 | with no lines.json the column is empty, not 0 | same but no `putLines` | `run` | F189 index `milestones === ''`; A100 attempts `milestones === ''` |
| R4 | a trace with no milestone events counts 0 (attempt) and 1 (the exit, finished) when lines.json exists | `putLines`; F189 = plain `FINISH()` (exit only, no line events), A100 = plain `ATTEMPT()` | `run` | F189 `'1'`; A100 attempts `'0'` |
| R5 | the stored count is the count the query computes | R1 setup | `run`; then read `runs/<folder>/trace.csv` and `attempts/strg04m-00100.csv.gz` (gunzip) | `milestoneCount(text, LINES)` equals `Number(row.milestones)` for both (3 and 1) |
| R6 | rows already in the files keep their value when new demos are processed | seed index.csv with an old header (`INDEX_COLUMNS` without milestones): finished rows F200 (no column) and F201 (written with the column, `'7'`; see note); attempts.csv seeded with the old header and one old attempt row | `run` of F189 with `putLines` | header is the literal string ending `,check,milestones`; F200 `milestones === ''` (not recomputed), F201 `'7'` (not recomputed), F189 `'3'`; the old attempt row `milestones === ''` |
| R7 | a demo already indexed is counted only when retraced | run 1 without `putLines` (F189 `''`); then `putLines` | `run(ctx, paths)` (no retrace) then `run(ctx, paths, { retrace: true })` | after the plain run F189 still `''`; after `retrace` F189 `'3'` and attempts row of A100 (retraced) `'1'` |
| R8 | lines.json in the `{ lines: [...] }` form is read | `putLines` writing `{ lines: LINES }` | `run` | F189 `'3'` |

Note R6: seed the new-header row F201 by writing the file with `toCsv(rows, INDEX_COLUMNS)` where F201's `milestones: '7'`
(a value its trace would not give, to prove it is kept); F200 is seeded with the old header, so its field is absent. Both must be rows that
`mergeIndex` keeps (different demos from F189, not in the batch).

## Existing tests whose column lists change (update, deliberately)
| file : line | change |
|-------------|--------|
| `test/unit/category.test.mjs:44-45` `COLUMNS` | append `'milestones'` (test 475 `INDEX_COLUMNS lists the index.csv columns in order`) |
| `test/unit/category.test.mjs:1032-1036` attemptRow test | expected row gains `milestones: ''`; the `ATTEMPT_COLUMNS` literal list gains `'milestones'` |
| `test/unit/category-run.test.mjs:305,308` | attempts rows compared with literal keys: add `milestones: ''` (no lines.json in those tests) |
| `test/unit/category-run.test.mjs:256,301,463,1087,1089,1651,1702` | compare header to `INDEX_COLUMNS` / `ATTEMPT_COLUMNS`: no change |
| `test/unit/category-run.test.mjs` `idxRow(...)` rows | no change (every column defaults to `''`; none of these tests has a lines.json) |
| `test/unit/category-cli.test.mjs` | no hardcoded headers found (grep `deathY`, `check`): no change expected; re-run to confirm |
| `test/unit/query-cli.test.mjs:218` | hand-written attempts header (without the new column): still valid (old file); leave as the "old rows" case for AC9 |
| `test/helpers/others-fixture.mjs`, `query-attempts-as-runs.test.mjs` `idx()` | build rows from `INDEX_COLUMNS`: gain the column as `''`; no change |

## Expected RED
| test | fails before the code because |
|------|-------------------------------|
| T1-T5 | `milestoneCount` is not exported: `TypeError: milestoneCount is not a function` (import is namespace-style `import('...')` inside each test so each fails on its own) |
| C1 | assertion: expected 'milestones', got 'check' / 'deathY' |
| C2 | `x.milestones` is undefined, expected '3' |
| C3 | `r.milestones` is undefined, expected `''` |
| R1 | `row.milestones` undefined, expected '3' (column not in header) |
| R2 | undefined, expected '1' |
| R3 | `row.milestones` is undefined, expected '' (assert.equal, so RED until the column exists) |
| R4 | undefined, expected '1' / '0' |
| R5 | `Number(undefined)` NaN vs 3 |
| R6 | written header lacks `,milestones`; F189 undefined vs '3' |
| R7 | after retrace F189 undefined, expected '3' |
| R8 | undefined, expected '3' |
All RED reasons are "column / function missing", none unrelated.

## Files
- extend `test/unit/timeline.test.mjs`, `test/unit/category.test.mjs`, `test/unit/category-run.test.mjs` (helpers local to the new describe); no new helper files.

## Interfaces assumed
- `milestoneCount(traceText: string, lines: array | { lines: array }): number` exported from `scripts/lib/timeline.mjs`.
- `INDEX_COLUMNS` ends `..., 'check', 'milestones'`; `ATTEMPT_COLUMNS` ends `..., 'deathY', 'milestones'`.
- `attemptRow(row, summary)` takes `summary.milestones` (number | null | undefined -> string); `attemptSummary` itself is unchanged (category-run sets `job.summary.milestones`).
- `processDemos` reads `<runsDir>/<group dir>/map/lines.json` (array or `{ lines }`); the finished row's `milestones` is set after `withReplay`.

## Ambiguities
- Short attempts (not kept, `status: 'short'`) also get an attempts.csv row: the plan fills their count too (the trace text is in hand) but does not test it.
- Unreadable lines.json (bad JSON): not specified; plan: treated as missing (empty column). Untested; say so if you want a test.
- A re-prepared `lines.json` makes stored counts stale until `--retrace`; accepted by the feature (the AC10 backfill has the same limit).
