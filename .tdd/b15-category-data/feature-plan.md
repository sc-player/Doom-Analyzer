# Category data files (B-15) — feature plan

Source: `interview.md`, including the final section "Shape agreed after feature planning" (2026-11-27), which
overrides the earlier parts. This plan replaces the first version (single `update <category>` command).

## Summary
One core routine takes a **list of demo files** and records them in their category folders
(`data/<wad>/<wad><map#>/<wad><map#><cat>/`). For each demo it works out the category from the file itself:
WAD and map from the lmp (`parseDemo` footer + the registry id from `scripts/lib/wads-registry.mjs`), category
code from the file name (`demoCategory`). It then groups the list by category, skips demos already in that
category's `index.csv` (SHA1) and demos still being recorded, and replays + traces the new ones in parallel
with the fork. It writes `index.csv` rows, `runs/<m><ss.cc>_<number>/` (`demo.lmp`, `run.json`, `trace.csv`)
for finished runs and `attempts/attempts.csv` rows for unfinished attempts ≥ 10 s. Then it recomputes
`analysis/pb.json` and `analysis/progress.csv` once per touched category and prints one line per demo.

A new demo is a list of one. The CLI `scripts/category.mjs` is thin:
- `add <demo...>` passes the files it is given.
- `update <category>` lists the category's demos from its source folder and its `Success\<category>\`
  subfolder, then calls the same routine. SHA1 dedup skips the ones already seen.

Later the watcher (B-20) calls `add` after each demo ends.

Code layout:
- `scripts/lib/category.mjs` (new): pure functions (buffers, text, rows in; data out). Unit-tested on synthetic
  data.
- `scripts/lib/category-run.mjs` (new): the core routine `processDemos(paths, opts)`. It does the file I/O and
  calls `playDemo` / `mapPool`. Options can be injected: `now` (clock), `jobs`, `traceBuild` and `registry`.
- `scripts/category.mjs` (new): argument parsing, works out `traceBuild`, prints the report, sets the exit code.

Unit tests:
- `test/unit/category.test.mjs`: pure functions.
- `test/unit/category-run.test.mjs`: the routine, run in-process in a sandbox with the fake dsda.
- `test/unit/category-cli.test.mjs`: the CLI, run as a child process with the fake dsda.

The real check uses strg04m.

## Design decisions (from the interview's open-question answers, plus choices made here)
- **No separate init.** When a demo resolves to a category with no `category.json`, the routine writes a
  default one and carries on. An existing `category.json` is never rewritten. `update <name>` with no
  `category.json` works out the default from the name. It refuses (exit 1, nothing written) when no demo source
  folder matches the name, so a typo cannot leave junk folders behind.
- **category.json** (`source` is relative to `getConfig().demoDir`, so `DRA_DEMO_DIR` sandboxes work):
  ```json
  { "name": "strg04m", "wad": "strg", "mapFolder": "strg04", "map": "MAP04",
    "category": "m", "categoryName": "UV Max", "skill": 4,
    "source": "strg/strg04", "pattern": "strg04m-*.lmp", "attemptMinTics": 350 }
  ```
  `categoryName` and `skill` come from the DSDA code table in `docs/data-layout.html` (`m` → UV Max, 4).
  The map number is `04` for `MAP04` and `e1m1` for `E1M1` (the layout's E1M1 rule).
- **Category folder:** `data/<registry id>/<id><map#>/<id><map#><code>/`. A WAD the registry does not know
  (`identifyWad(...).known === false`) is a per-demo error. It is not indexed, so it is retried after
  `data/wads.json` gets the entry (same handling as a failed replay).
- **One replay per new demo**, with the trace build and `traceTo`. That one replay gives finished, time, K/I/S,
  the `-analysis` category and the trace. The trace is kept as `runs/<folder>/trace.csv` for finished runs. For
  unfinished demos with ≥ `attemptMinTics` (350 tics = 10 s) static tics it becomes an attempts.csv row and is
  then deleted. Unfinished demos under 10 s are in index.csv only. Short demos are still replayed, because on
  short maps a run can finish in under 10 s.
- **Still recording:** a demo with no end marker whose mtime is within 60 s of `now` is skipped. It is not
  indexed and not replayed, and a later `add`/`update` picks it up. A file without an end marker that is older
  than that gets an index row with `error` (truncated) and is never retried.
- **Errors:**
  - Unreadable demos (unsupported version such as v255, old truncated file, no demo number in the name) get an
    index row with `error` and are not retried.
  - Replay failures (WAD not found, timeout, no trace) are reported and **not** indexed, so they are retried
    next time. The routine reports them as failed and the CLI exits 1. Everything that worked is still written.
- **PB** = the fastest finished run whose dsda `-analysis` category equals `categoryName`. A tie goes to the
  lower demo number. strg04m has one finished run that is not UV Max (`0630.60_00079`, 223/224 kills,
  "UV Speed"). It keeps its run folder but is never the PB. `pb.json` is
  `{ "pb": "runs/<folder>", "number", "sha1", "time", "timeTics" }`, or `{ "pb": null }` when there is no PB.
- **Sessions** are local calendar days of `recorded` (the demo file mtime, in index.csv). The pure function takes
  an IANA time zone (default: the system zone). **Attempts per day = finished runs + unfinished demos ≥ 10 s.**
- **traceBuild** in run.json is `run-trace <short sha>` of the `dsda-doom/` submodule HEAD (matching the existing
  `run-trace 506ee5e`). The CLI works it out; the routine takes it as an option.
- **run.json is tracked:** add `!data/**/run.json` to `.gitignore` so the user's `tags` are kept in git.

## Acceptance criteria
Built in order; each depends only on earlier ones. "lib" = `scripts/lib/category.mjs`, "run" =
`scripts/lib/category-run.mjs`, "CLI" = `scripts/category.mjs`.

### AC1 — Demo → category target
- **Given** a demo file name, its buffer (build-demo helper, footer `-iwad doom2.wad -file strg.wad`, MAP04) and a
  synthetic registry
- **When** `demoTarget(fileName, buf, registry)` is called
- **Then** it returns `{ number, wad: "strg", mapFolder: "strg04", map: "MAP04", code: "m", name: "strg04m",
  dir: "strg/strg04/strg04m" }`. An E1M1 demo gives `<id>e1m1…`, and an IWAD-only demo uses the IWAD id. It
  returns `{ error }` for an unreadable header, a missing footer/WAD, an unknown WAD (`known: false`), an unknown
  category code, or no demo number in the name.
- Tier: unit
- Touches: lib (new); `parseDemo`, `demoCategory`, `demoNumber` (`scripts/lib/demo.mjs`); `identifyWad`,
  `loadRegistry` (`scripts/lib/wads-registry.mjs`)
- Depends on: —

### AC2 — Grouping a list by category
- **Given** a list of resolved demos from AC1 covering two categories (e.g. `strg04m`, `strg04os`), plus one
  with an error
- **When** `groupByCategory(targets)` is called
- **Then** it returns one group per category `dir`, in first-seen order, each keeping its demos in input order.
  The errored demos are returned separately and are not in any group.
- Tier: unit
- Touches: lib
- Depends on: AC1

### AC3 — Default category.json
- **Given** (a) a target from AC1 and (b) a bare category name such as `strg04m`, `sunlust03` or `scythe201`,
  together with a `folderExists` function
- **When** `defaultCategory(target)` and `defaultCategory(name, { folderExists })` are called
- **Then** both return the category.json object above. For a name, the wad/map split is the one whose
  `<wad>/<wad><map#>` demo folder exists (`scythe201` → `scythe2` + `01`). For a name with no existing split,
  or a code that is not a DSDA category, the call returns `{ error }`.
- Tier: unit
- Touches: lib
- Depends on: AC1

### AC4 — Picking a category's demo files (source + Success)
- **Given** a category.json and file lists for its source folder and its `Success\<name>\` subfolder. The lists
  mix categories (`strg04-…`, `strg04m-…`, `strg04os-…`) and include non-.lmp files.
- **When** `categoryDemos(category, { source, success })` is called
- **Then** it returns the relative paths of files that match `pattern` and whose `demoCategory` equals
  `category`, from both folders, sorted by demo number. `strg04m-*` does not pick up `strg04-*` or
  `strg04os-*`.
- Tier: unit
- Touches: lib
- Depends on: AC3

### AC5 — index.csv row from a demo buffer
- **Given** a synthetic demo buffer, its source path and its mtime
- **When** `indexRow({ path, buf, mtime })` and `withReplay(row, playResult)` are called
- **Then**:
  - `indexRow` returns number, source, SHA1 (hex of the buffer), recorded (ISO), static tics and error, with
    finished / time / timeTics / kills / items / secrets / category empty.
  - An unparseable buffer gives a row with SHA1 and `error` set.
  - `withReplay` fills in the replay fields.
- Tier: unit
- Touches: lib; `parseDemo`, `node:crypto`
- Depends on: —

### AC6 — New demos and index merge by SHA1
- **Given** an existing index and candidate rows: one already indexed, one indexed under a different path (same
  SHA1) and two new ones
- **When** `newDemos(candidates, index)` and `mergeIndex(index, newRows)` are called
- **Then**:
  - Only the unseen SHA1s come back as new.
  - The merged index has one row per SHA1; an existing row wins.
  - It is sorted by number, then source.
  - It survives `toCsv`/`parseCsv` round trips unchanged (fixed column order).
- Tier: unit
- Touches: lib; `toCsv`/`parseCsv`
- Depends on: AC5

### AC7 — Still-recording detection
- **Given** demo buffers with and without an end marker, mtimes and an injected `now`
- **When** `stillRecording({ buf, mtimeMs, now, graceMs = 60000 })` is called
- **Then** it is true only for a demo with no end marker modified less than `graceMs` before `now`. A complete
  demo is false whatever its age. An old file with no end marker is false (it gets indexed with an error).
- Tier: unit
- Touches: lib; `parseHeader`/`findEndMarker`
- Depends on: —

### AC8 — Attempt summary from a trace
- **Given** synthetic trace CSV text (fork header) for (a) a death (last tic row health ≤ 0), (b) a reset
  (health > 0), (c) event rows after the last tic row, (d) a header-only trace
- **When** `attemptSummary(traceText)` is called
- **Then** (a) and (b) return endTic, endTime, endSector, health, cause (`death` / `reset`), and kills, items and
  secrets from the last tic row. (c) uses tic rows only for the end state. (d) returns `{ error }`.
- Tier: unit
- Touches: lib (may add `health` to `parseTrace` in `scripts/lib/trace.mjs`, keeping its tests green)
- Depends on: —

### AC9 — Run folder name and run.json (user tags kept)
- **Given** a finished replay (time `6:10.17`, timeTics 12956, K/I/S, analysis category), its index row, a
  traceBuild and optionally an existing run.json with `tags: ["x"]` and an extra user key
- **When** `runFolderName(time, number)` and `runJson(row, play, { traceBuild, existing })` are called
- **Then**:
  - The folder is `0610.17_00189` (minutes padded to 2, seconds to 5, number to 5); `0:58.20` with number 7
    gives `0058.20_00007`.
  - run.json has source, number, sha1, recorded, time, timeTics, kills, items, secrets, category, port,
    traceBuild and tags (`[]` when new).
  - When there is an existing run.json, its `tags` and the keys the user added are kept.
- Tier: unit
- Touches: lib
- Depends on: AC5

### AC10 — PB pick (only runs that met the category)
- **Given** index rows with several finished runs: one faster run that is `UV Speed` in a UV Max category, two
  tied on timeTics, and some unfinished rows
- **When** `pickPb(rows, category)` is called
- **Then** it returns `{ pb: "runs/<folder>", number, sha1, time, timeTics }` for the fastest matching run, with
  ties going to the lower number. With no matching finished run it returns `{ pb: null }`.
- Tier: unit
- Touches: lib
- Depends on: AC9

### AC11 — Progress rows per local day
- **Given** index rows across three local days in a fixed time zone. They include a pair either side of UTC
  midnight on the same local day, a day without finishes, a day that sets a new PB, unfinished demos under and
  over 10 s, and an error row.
- **When** `progressRows(rows, category, { timeZone })` is called
- **Then** it returns one row per local day in date order with these columns:
  - date
  - attempts = finished + unfinished ≥ `attemptMinTics`
  - finishes
  - finishRate (3 decimals)
  - bestTime that day (empty if none)
  - pbSoFar (best matching-category time up to that day)

  Error rows and unfinished demos under 10 s are not counted.
- Tier: unit
- Touches: lib
- Depends on: AC10

### AC12 — One-line report per demo
- **Given** per-demo outcomes: finished (with and without a new PB), attempt (end time, sector, hp, cause),
  short unfinished, already indexed, still recording, unreadable (error), replay failed
- **When** `reportLine(outcome)` is called
- **Then** it returns one line starting with the demo file name, for example:
  - `strg04m-00189.lmp  finished 6:10.17  NEW PB`
  - `strg04m-00100.lmp  attempt  ended 1:58.80  sector 412  hp 0  death`
  - `… already indexed`, `… still recording`, `… error: <message>`, `… replay failed: <message>`

  The exact spacing is left to the test plan.
- Tier: unit
- Touches: lib
- Depends on: AC8, AC9

### AC13 — Routine: one finished demo into a new category
- **Given** a sandbox (`DRA_DATA_DIR`, `DRA_DEMO_DIR`, `DRA_TRACE_EXE` = fake dsda), one synthetic finishing demo
  and no category folder
- **When** `processDemos([demo], { now, jobs: 1, traceBuild: 'run-trace abc1234', registry })` runs
- **Then** it writes, under `data/<id>/<id><map#>/<name>/`:
  - `category.json` (AC3 default)
  - `index.csv` with one row
  - `runs/<folder>/` with `demo.lmp` (a byte copy of the source), `run.json` and `trace.csv`
  - `analysis/pb.json` → `runs/<folder>`
  - `analysis/progress.csv` with one row

  It returns one outcome per demo, and its report line says `NEW PB`. The replay used its own
  -config/-data/-save (existing `playDemo`).
- Tier: unit (in-process, sandbox + fake dsda)
- Touches: run (new); `test/helpers/fake-dsda.mjs` (optional per-demo scenario `byDemo: { "<file>": {...} }`,
  picked by the `-fastdemo` argument; existing scenarios unchanged); `scripts/lib/dsda.mjs` (`playDemo`,
  `mapPool`), `config.mjs`
- Depends on: AC1, AC3, AC5, AC6, AC9, AC10, AC11, AC12

### AC14 — Routine: unfinished attempts
- **Given** the AC13 sandbox plus one unfinished demo ≥ 10 s (fake trace ends with health 0) and one unfinished
  demo < 10 s
- **When** `processDemos` runs on both
- **Then**:
  - `attempts/attempts.csv` has exactly one row (the ≥ 10 s demo: number, sha1, endTic, endTime, endSector,
    health, cause, kills, items, secrets).
  - Both demos are in index.csv; neither gets a run folder, and no trace file is left behind.
  - progress.csv counts the ≥ 10 s attempt but not the short one.
  - The report shows end time, sector, hp and cause for the attempt.
- Tier: unit
- Touches: run
- Depends on: AC8, AC13

### AC15 — Routine: mixed-category list, parallel
- **Given** one list holding demos of two categories (e.g. `strg04m-…` and `strg04os-…`) and `jobs: 2`
- **When** `processDemos` runs
- **Then** each demo goes to its own category folder with its own category.json, index.csv and analysis files.
  pb.json and progress.csv are written once per touched category, and an untouched category folder is not
  created or changed. Outcomes come back in input order.
- Tier: unit
- Touches: run
- Depends on: AC2, AC14

### AC16 — Routine: incremental
- **Given** the category folders after AC15
- **When** `processDemos` runs again on the same list, and then on a list with one faster finishing demo added
- **Then**:
  - First rerun: no replay is launched (the fake's args file is never written), every outcome is
    `already indexed`, and every file is byte-identical.
  - Second rerun: only the new demo is replayed. Its index row and run folder are added and pb.json moves to
    it. Earlier rows, run folders and attempts rows stay as they were, and progress.csv is recomputed.
- Tier: unit
- Touches: run
- Depends on: AC15

### AC17 — Routine: demos still being recorded
- **Given** a demo with no end marker and mtime 10 s before the injected `now`, and another with no end marker
  and mtime one hour before `now`
- **When** `processDemos` runs, then runs again with `now` moved two minutes later after the first file has been
  completed (end marker written)
- **Then**:
  - First run: the recent file is reported `still recording`, gets no index row and is not replayed. The old
    file gets an index row with `error` (truncated) and is not replayed.
  - Second run: the completed file is indexed and replayed normally.
- Tier: unit
- Touches: run
- Depends on: AC7, AC16

### AC18 — Routine: unreadable demos, unknown WADs and replay failures
- **Given** a list with:
  - an unsupported-format demo (header byte 255)
  - a demo whose footer names a WAD missing from the registry
  - a demo whose replay fails (fake exits non-zero, no levelstat or trace)
  - one good demo
- **When** `processDemos` runs twice
- **Then**:
  - The v255 demo gets an index row with `error` and is never replayed.
  - The unknown-WAD demo and the failed replay get no index row, are reported (`error` / `replay failed`)
    with `failed: true` in the result, and are tried again on the second run.
  - The good demo's files are written.
- Tier: unit
- Touches: run, lib
- Depends on: AC16

### AC19 — Routine: existing run folders and the user's files are safe
- **Given** a category folder holding a scratch-built run folder for a finished demo (old run.json with
  `tags: ["x"]`, plus `notes.md`) but no index.csv, and the source demo
- **When** `processDemos` runs on that demo
- **Then**:
  - The run folder is rebuilt in place: demo.lmp, run.json with the new fields and the tags kept, trace.csv.
  - `notes.md` is byte-identical.
  - The source demo is unchanged (same bytes and mtime, still present).
  - A file listing of the sandbox before and after shows nothing written outside the category folder (temp
    replay folders are removed).
- Tier: unit
- Touches: run
- Depends on: AC16

### AC20 — CLI `add <demo...>`
- **Given** the sandbox and fake dsda from AC13, and demo paths on the command line
- **When** `node scripts/category.mjs add <demo...> [--jobs N]` runs (also with no files, and with an unknown
  subcommand)
- **Then**:
  - It calls the routine and prints one report line per demo.
  - It exits 0 when nothing failed, and 1 when any demo has `failed: true`.
  - With no files, or an unknown subcommand, it prints usage and exits 1.
  - The `traceBuild` written to run.json is `run-trace <short sha>` of the `dsda-doom/` submodule HEAD,
    read with `git rev-parse --short` (a test may override it via an env var or flag).
- Tier: unit (child process + fake dsda, like `test/unit/demo-cli.test.mjs`)
- Touches: CLI (new)
- Depends on: AC13–AC19

### AC21 — CLI `update <category>`
- **Given** a sandbox demo dir with the category's source folder (mixed categories) and a `Success\<name>\`
  subfolder holding one copy of an indexed demo and one new demo. Three variants of the setup:
  - (a) no category.json
  - (b) a hand-edited category.json with a custom `pattern` / `source`
  - (c) an unknown name with no matching source folder
- **When** `node scripts/category.mjs update <name>` runs
- **Then**:
  - (a) It writes the default category.json, lists the category's demos from both folders (AC4), passes them
    to the routine and prints the report. The Success copy of an indexed demo is reported `already indexed`.
  - (b) It uses the file as written and leaves it untouched.
  - (c) It exits 1 with a message naming the folder it looked for, and creates nothing under the data dir.
- Tier: unit (child process + fake dsda)
- Touches: CLI
- Depends on: AC4, AC20

### AC22 — Real strg04m subset: `add` one demo, then `update`
- **Given** the real fork exe, DOOM2.WAD, STRG.wad, and copies of fixed strg04m demos in a sandbox demo dir
  (`strg/strg04/`):
  - 00189: PB, 6:10.17 UV Max
  - 00079: finished 6:30.60, 223/224 kills, not UV Max
  - 00100: unfinished, 1:58.80 static
  - 00002: 0:05.46, under 10 s

  The data dir is sandboxed. The test skips with a clear message when anything is missing
  (`test/helpers/paths.mjs`).
- **When** `category.mjs add <copy of 00189>` runs, then `category.mjs update strg04m`, then `update strg04m`
  again
- **Then**:
  - After `add`: category.json is created, `runs/0610.17_00189` exists, and pb.json →
    `runs/0610.17_00189`.
  - After the first `update`:
    - index.csv has 4 rows, and 00189 is reported `already indexed`.
    - The run folders are exactly `0610.17_00189` and `0630.60_00079`.
    - 189's run.json has K 224/224, I 43/114, S 3/3, category UV Max; pb.json still →
      `runs/0610.17_00189`.
    - attempts.csv holds exactly 00100, and 00002 is in index.csv only.
  - The second `update` replays nothing.
  - The user's dsda-doom.cfg and dsda_doom_data are unchanged, and the repo's `data/` is untouched.
- Tier: integration (`test/integration/category.test.mjs`; four replays)
- Touches: new integration test; `test/helpers/paths.mjs` (add 00079 to `STRG04M_KNOWN`)
- Depends on: AC21

### AC23 — Task (not a test): one-off full update of the real strg04m
- **Given** the real `data/strg/strg04/strg04m/` with the 22 scratch-built run folders and ~714 strg04m demos
- **When**
  1. `.gitignore` gets `!data/**/run.json`.
  2. `node scripts/category.mjs update strg04m --jobs N` runs once in the background.
- **Then** check by hand:
  - The same 22 run folders are there (21 UV Max + 00079). Any difference in folder names means a desync, and
    the task stops.
  - pb.json → `runs/0610.17_00189` (6:10.17).
  - attempts.csv has about 600 rows (the scratch run had ~602 unfinished ≥ 10 s).
  - `notes.md` and tags are kept.
  - An immediate second run reports 0 new (every line `already indexed`).

  Then commit the tracked files (category.json, index.csv, attempts.csv, run.json files, pb.json,
  progress.csv). Update CLAUDE.md (Layout/Pipeline: `scripts/category.mjs add|update`), CHANGELOG (B-15), and
  the backlog (remove B-15 and republish). Mark `output/analysis/trace-strg04m.mjs` as superseded (a header
  comment pointing at `scripts/category.mjs`).
- Tier: task (manual run, recorded in state.json)
- Touches: `.gitignore`, `data/strg/strg04/strg04m/`, CLAUDE.md, CHANGELOG.md, docs/backlog.html,
  `output/analysis/trace-strg04m.mjs`
- Depends on: AC22

## Out of scope
- Episode / movie categories (B-03). MBF21 / v255 demos stay unreadable (B-08) and just get an `error` index
  row.
- Regions (B-12): no end region or furthest region yet; attempts.csv and index.csv get those columns later.
- Death vs reset from real events (B-07); for now health ≤ 0 means death.
- Rebuilding traces when traceBuild changes (the data-layout.html rule is a follow-up).
- Watching the demo folder (B-20). This feature only gives it `add <demo>`.
- Any analysis or report (B-16, B-17, B-19, maps).

## Risks
- The fake dsda gives one result per process today. The optional per-demo scenario (AC13) keeps existing
  tests working.
- Time zones could make session grouping flaky. progressRows is a pure function with an explicit `timeZone`,
  and tests pass a fixed zone.
- Clock-dependent still-recording logic. `now` is injected into the routine; the CLI uses `Date.now()`.
- Two `add` processes writing one category at once (the watcher plus a manual run) could interleave index.csv
  writes. Out of scope for now; writes go to a temp file and are renamed, to limit damage.
- Integration tier time (~2 s today). Only four demos, each replayed once; the full folder is the AC23 task.
- Run folder names change if a replay time differs from the scratch run. AC23 compares the 22 names and stops on
  a difference.
- Tests writing to the real `data/` or the user's folder. The routine writes only under
  `getConfig().dataDir`, tests always sandbox it, and AC19 and AC22 check that nothing else changed.

## Open questions
- `add` of a demo that lives outside `demos\<wad>\<wad><map#>\`: the default category.json still uses
  `source: "<id>/<id><map#>"` even if that folder does not exist. Should `add` instead record the demo's own
  folder, or refuse?
- Registry id vs demo folder name: the data folder uses the registry id (`strg`), and `update <name>` looks for
  `demos\<wad>\<wad><map#>\`. If the user's demo folder for a WAD is named differently from its registry id,
  should the default `source` follow the folder found on disk (current plan for `update`) and the data folder
  still use the registry id?
- Unknown WAD (not in `data/wads.json`): the plan treats it as a retryable failure (not indexed, exit 1). Should
  it instead be indexed under the footer's WAD name, or with an error?
- Still-recording grace period: 60 s fixed, or configurable per category.json?

## Approval (user, 2026-11-27: "Looks good")
Open questions answered as recommended: data under the registry id (`data/<id>/<id><map#>/<id><map#><code>/`, map part
`04` / `e1m1`); a demo whose WAD is not in data/wads.json is not indexed, reported as failed, retried; a demo outside the
usual demo folders is still processed into its category (update keeps using the standard source); still-recording
grace fixed at 60 s.
Build order (fast mode, one commit per batch): AC1-AC7, AC8-AC12, AC13-AC19, AC20-AC21, AC22, AC23.
