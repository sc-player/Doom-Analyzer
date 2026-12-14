# BL24 AC10 notes: backfill of the real data (not tested now, must be asked of the user)

Not planned as unit tests. It writes the tracked `data/runs/strg/strg04/{index.csv,attempts.csv}` (and other maps' / players' attempts files), so the user is asked first;
if declined, AC10 is skipped and the AC9 fallback (the trace) stays.

## How it would run (options, for the code planner and the user)
1. `category.mjs update <path> --retrace`: replays every demo again (about 920 STRG demos with the trace build, minutes to tens of minutes) and rewrites run folders, traces and the new column. Heavy, rewrites traces; not a backfill.
2. A new option `category.mjs update <path> --counts` (name open): no replay, no demo list. For each finished index row read `runs/<folder>/trace.csv`, for each attempts row the kept `attempts/<stem>.csv.gz`,
   call `milestoneCount(text, lines)` (AC8's function), fill ONLY rows whose `milestones` is empty, write the two CSVs with the new header. Rows with no kept trace stay empty. Idempotent, a few seconds to a minute (it is the cost `map runs` pays today, once).
   Preferred: it lives in `category-run.mjs` next to the writers, is unit-testable in a sandbox (seed old rows + traces, run, compare), and shares the one count function.
3. A one-off script outside the repo flow: rejected (an untested script writing tracked data; the rule is "no one-off in `scripts/`").
Tests when it is built (not now): `--counts` fills empty cells only (a stored `7` is kept), leaves rows without a kept trace empty, changes no other column or file (byte compare of the rest), is idempotent (second run no diff); integration (opt-in, real STRG data, skips when missing): `map runs --cat m` on STRG MAP04 equals the output before the backfill and runs in about 1 s.

## What must be asked of the user
- Permission to rewrite the tracked `data/runs/strg/strg04/index.csv` and `attempts.csv` (and any other map / player attempts files): a one-time diff, a new last column only, no other value touched.
- That the next ordinary `category.mjs update` of a real map also rewrites the header (new empty column) even without a backfill (AC8): a one-time diff in tracked files.
- Which option name / form they prefer (option 2 above, or `--retrace`).
- Commit the backfill separately from the code, so the data diff is reviewable.
