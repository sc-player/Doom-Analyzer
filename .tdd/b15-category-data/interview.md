# Category data files — interview

Confirmed by the user on 2026-11-27 ("I think we're good to move forward now").

## From the backlog
**B-15 — Category data files** (Run analysis, size M). `category.json`, `index.csv`, `attempts.csv`, `runs/`,
`pb.json`, `progress.csv` as the data layout describes (`docs/data-layout.html`, category level). The first-look
report built these by hand in scratch scripts (`output/analysis/trace-strg04m.mjs`, `build-report.mjs`).

## Goal
A persistent, incrementally updated record of every attempt in a category, so later analysis (B-16 sector
comparison, B-17 routes, B-19 deaths per region, map views, B-20 watcher) reads one place instead of re-scanning
demos with scratch scripts. No analysis itself.

## Reusable, not strg-specific
- Everything category-specific comes from the category's own `category.json` (source folder, filename pattern,
  category code, skill). The command takes the category as an argument (`update strg04m`, `update sunlust03`).
- WAD and map come from each demo file; the category from its file name (existing identity rules, registry ids).
- Unit tests use a synthetic category; the real-demo check uses strg04m (known answers: 189 = PB 6:10.17,
  22 finished runs).
- Limits for now: single-map categories only (episode/movie runs need B-03); MBF21/v255 demos unreadable (B-08).

## Done looks like
One incremental command, e.g. `node scripts/category.mjs update <category>`:
- Finds the category's demos, skips those already in `index.csv` (by SHA1), replays/traces only new ones.
- `index.csv` (tracked): every demo seen — number, source path, SHA1, recorded, tics, finished, time, K/I/S.
- `runs/<m><ss.cc>_<number>/` for finished runs: `demo.lmp` copy, `run.json` (source, SHA1, time, K/I/S, port,
  trace-build commit, tags), `trace.csv` (regenerable, git-ignored). Existing 22 folders are rebuilt in the same
  layout; a user's `notes.md` is never touched.
- `attempts/attempts.csv` (tracked): every unfinished attempt ≥ 10 s is traced → end tic, end sector, health, cause
  (death vs reset guessed from health until B-07), kills/secrets so far. Region comes with B-12. Shorter attempts are
  in index.csv only.
- `analysis/pb.json` (tracked): current PB → runs/<folder>.
- `analysis/progress.csv` (tracked): one row per session = calendar day in local time from the demo file time:
  attempts, finishes, finish rate, best time that day, PB so far.

## Constraints
- Replays/traces use the fork only, isolated -config/-data/-save; the user's dsda-doom folder is read-only
  (demos are copied out, never moved or changed).
- Long runs in the background; parallel jobs.

## Decisions
- Commit per AC, fast mode.
- One incremental update command (SHA1-keyed index.csv).
- Trace each attempt ≥ 10 s.
- progress.csv: one row per session (local calendar day).

## Shape agreed after feature planning (user, 2026-11-27)
- Use case: a process targeted at specific demo files, run after a demo concludes (later triggered by the watcher,
  B-20), side by side with dsda-doom. The existing recorded set is the same process applied to many demos.
- "Everything can take a list of demos": one core routine processes a list of demo files (identify → skip seen by
  SHA1 → replay+trace in parallel → record → recompute pb/progress once per touched category). A new demo is a list
  of one. `add <demo...>` passes files; `update <category>` lists the category's unseen demos and passes them.
- Category resolved from each demo file (WAD/map from the lmp, category from the name) → data/<wad>/<wad><map#>/
  <wad><map#><cat>/; a missing category.json is written with defaults (refuse when no matching demo folder for
  update-by-name). Demos of different categories in one list each go to their own category.
- A demo still being recorded (no end marker and modified within ~60 s) is skipped, not indexed, picked up later;
  an old file without an end marker is indexed with an error.
- Per-demo one-line report (finished time + new PB, or attempt end time/sector/hp/cause, or already indexed).
- Open-question answers (orchestrator recommendations, presented to the user): no separate init; run.json tracked
  (add to .gitignore whitelist); progress attempts = finishes + attempts >= 10 s; failed replays retried next time
  with exit 1; Success\<category>\ also a default source (SHA1 dedup); traceBuild = 'run-trace <short sha>'.
