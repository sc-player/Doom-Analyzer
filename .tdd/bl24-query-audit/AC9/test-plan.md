# BL24 AC9 test plan: `map runs` reads the stored count, falls back to the trace

## Can the trace load really be skipped?
Yes. `map runs` prints `name, time, timeTics, end, milestones, pb` and nothing else. Where each comes from today and without a trace:
| field | today | without the trace |
|-------|-------|-------------------|
| name | `qualify(owner, stem(file))` | same, from `index.csv` `file`/`owner`, `attempts.csv` `file` |
| time, timeTics (finished) | index.csv `time`, `timeTics` | same row (already so) |
| end (finished) | `'exit'` constant | same |
| time, timeTics (attempt) | attempts.csv `endTime` (or formatted `endTic`), `endTic` | same row |
| end (attempt) | attempts.csv `cause` or `'reset'` | same row |
| pb | `<view>/analysis/pb.json` `file` equals the row's file (user only; a player has none) | same file |
| milestones | `milestones(tl, lines).length` from the trace | the stored `milestones` column |
| which rows are listed | finished: index row with `time`, `countsFor(code)`, AND a `runs/<folder>/trace.csv` that exists; attempts: `intended === code` AND a kept `attempts/<stem>.csv.gz` that exists | same: only the file-exists checks (no read) |
| sort | runs by `timeTics` then name; attempts by name | same |
So the trace is read only for the count. `load()` also builds `lines`, `regions`, `things`, per-run `tl`/regionByTic: none needed here. A row without a stored count still needs
its trace (and `lines.json` for `milestoneCount`). `--detail` makes `load()` read `trace-detail.csv.gz` / `.detail.csv.gz`; a count does not depend on which trace is read, so the
listing never reads either when the count is stored; the existence check (and the `no detail trace ... --retrace` error) is kept so the output and errors do not depend on the count.
Shape for the code planner: a listing function before `load()` (like `map-weapons`), or `load()` with lazy traces; the tests only fix behaviour.

## Cases (new describe `BL24 AC9: map runs reads the stored count` in `test/unit/query-attempts-as-runs.test.mjs`, which owns `setup`, `cli`, `json`)
Setup change: `idx(file, time, timeTics, milestones = '')` sets the column; `setup(t, { stored })` takes `{ [file]: count }` for index rows and for attempts rows,
and writes attempts.csv with the header `file,intended,endTic,endTime,cause,milestones` (empty cells where not stored). With no `stored` option the files are exactly today's
(the existing runs tests then double as the "old rows without the column" case: leave attempts.csv's old 5-column header in that default).
True counts (hand-checked, existing test): 00189 = 4, 00239 = 4, attempt 00001 = 1, attempt 00002 = 0. Sentinels use other numbers (9, 8, 7, 6) so the source shows.
| # | name | setup | action | assertion |
|---|------|-------|--------|-----------|
| S1 | a stored count is listed instead of the trace's | stored: 00189 = 9, 00239 = 8, 00001 = 7, 00002 = 6 | `strg/strg04 map runs --cat m --json` | milestones `[9, 8, 7, 6]` in the order 00189, 00239, 00001, 00002; time, timeTics, end, pb as in the existing runs test (`pb: true` for 00189) |
| S2 | a run with a stored count is listed without reading its trace | stored as S1 for 00189 and 00001; then overwrite `runs/0002.86_strg04m-00189/trace.csv` with `garbage` and `attempts/strg04m-00001.csv.gz` with the bytes of `garbage` (not gzip) | `map runs --cat m --json` | exit 0; 00189 `milestones: 9`, 00001 `milestones: 7` (a read would give 0 for the garbage text and a gunzip error for the attempt); the other rows listed as before |
| S3 | a row without a stored count loads its trace and counts as today | stored only 00189 = 9 and 00001 = 7; 00239 and 00002 have the empty cell | `map runs --cat m --json` | `[9, 4, 7, 0]`: 00239 = 4 and 00002 = 0 are counted from their traces |
| S4 | rows of files without the column (old files) are counted from the trace | default `setup` (index via INDEX_COLUMNS = empty cells, 5-column attempts header) with the index.csv rewritten with the OLD header (no milestones column) | `map runs --cat m --json` | `[4, 4, 1, 0]` (the existing test's answers) |
| S5 | the output is identical whether the counts are stored or counted | two sandboxes: default setup, and setup with stored 4, 4, 1, 0 (the true counts) | text, `--json`, `--csv` of `map runs --cat m` in both | stdout equal, per format (three assertions) |
| S6 | an empty stored count is not 0: it falls back | stored cell `''` for 00239 | `map runs --cat m --json` | 00239 `milestones: 4` (not 0 or NaN) |
| S7 | a stored count never lists a run whose trace is gone | stored all; remove `runs/0003.43_strg04m-00239/trace.csv` and `attempts/strg04m-00002.csv.gz` | `map runs --cat m --json` | names `[00189, 00001]` (as today, a run without a kept trace is not listed) |
| S8 | --finished lists the finished runs with stored counts and loads no attempt | stored; `attempts/strg04m-00001.csv.gz` overwritten with garbage | `map runs --cat m --finished --json` | exit 0; names `[00189, 00239]`; milestones as stored |
| S9 | --owner lists that player's rows with their stored counts | `mapWithOthers` fixture (`test/helpers/others-fixture.mjs`; index and attempts rows for a player written with a `milestones` cell for one run, empty for another) | `map runs --cat m --owner <player> --json` | the stored one as stored, the empty one counted from the trace; `pb: false` for all (player has no pb flag); names `<player>/<stem>` |
| S10 | --detail with a stored count still needs the detail trace to exist | stored all, no `trace-detail.csv.gz` | `map runs --cat m --detail` | exit 1, stderr `/no detail trace for strg04m-00189/` and `--retrace` (same as today; the error does not depend on the stored count) |
| S11 | with --detail and the detail traces present, the stored count is listed | stored all; write `runs/<folder>/trace-detail.csv.gz` and `attempts/<stem>.detail.csv.gz` (gzipped copies of the traces) | `map runs --cat m --detail --json` | same rows as S1 |
| S12 | no finished run for the category is still the same error | stored; `--cat o` | `map runs --cat o` | exit 1, stderr `/no finished runs for category 'o'/` (today's `hasRuns` message) |
| S13 | no other command is affected by the new column | stored with sentinels | `run milestones 00189 --cat m --json` | the real list (4 ids), not the sentinel; `map attempts --cat m --json` rows still carry their old keys (the new `milestones` key may appear: assert only `file`, `cause`) |

S5 is the identity test the AC names; S2 is the "does not load" test (deleting the trace file would drop the row, so the file is replaced by unreadable content).

## Expected RED
| test | today |
|------|-------|
| S1 | `milestones` `[4, 4, 1, 0]`, expected `[9, 8, 7, 6]` (stored values ignored) |
| S2 | milestones for 00189 is 0 (garbage trace counted) and 00001: the gunzip of garbage throws, exit 1 (`incorrect header check`); expected exit 0 and 9 / 7 |
| S3 | `[4, 4, 1, 0]` vs expected `[9, 4, 7, 0]` |
| S4 | passes today (it is the regression guard for old files: the default path). Not RED: it protects the fallback; it must stay green through the AC. Say so in the RED report |
| S5 | passes today (same inputs, same output). Guard test, green before and after; becomes meaningful with S1/S2 |
| S6 | passes today (stored ignored). Guard |
| S7 | passes today. Guard (the existence rule must survive the cheap path) |
| S8 | passes today (`--finished` never loads attempts). Guard |
| S9 | stored value ignored: expected the stored one, got the trace's count |
| S10 | passes today (error from `load()`). Guard |
| S11 | `[4, 4, 1, 0]` vs `[9, 8, 7, 6]` |
| S12 | passes today. Guard |
| S13 | passes today. Guard |
RED tests: S1, S2, S3, S9, S11 (the stored count is read). S4-S8, S10, S12, S13 are guards for behaviour the new path must keep; they pass now by design. Planning note: a guard
that passes before the code is not a planning error here because the AC says "output identical either way"; the RED run should still show S1, S2, S3, S9, S11 failing for the stated reason.

## Files
- extend `test/unit/query-attempts-as-runs.test.mjs` (`idx`, `setup` option, new describe); S9 uses `mapWithOthers` from `test/helpers/others-fixture.mjs` (extend its `idx`-built rows with an optional `milestones` field if needed; the helper builds rows from `INDEX_COLUMNS`, so the key already exists).
- existing tests that must stay green unchanged: `runs lists finished runs ... each with how it ended`, `--finished keeps the finished runs only`, `query-cli.test.mjs` runs tests.

## Interfaces assumed
- `index.csv` column `milestones`, `attempts.csv` / `attempts/<owner>/attempts.csv` column `milestones` (AC8); empty = absent.
- `map runs` options and output unchanged: `--cat`, `--finished`, `--owner`, `--detail`, `--json`, `--csv`; JSON is still a bare array of `{ name, time, timeTics, end, milestones, pb }` (AC11 changes the wrapper later).
- `milestoneCount` (AC8) is what the fallback uses.

## Ambiguities
- Under `--detail` the existence checks stay (S10); if the user would rather list from the stored count without the detail files, S10 flips.
- A stored count is trusted even when lines.json changed since (stale); only `--retrace` or the AC10 backfill refreshes it.
