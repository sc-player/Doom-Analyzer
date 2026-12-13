# Other players' demos for comparison — feature plan

Source: `interview.md` (confirmed 2026-12-07).

## Summary
When this is done, a demo from another player can sit in `<demo folder>/<map>/others/<player>/`. `category.mjs update`
replays, traces and indexes it with an `owner` column; its runs go to owner-prefixed run folders and its attempts to
`attempts/<player>/attempts.csv`. Every statistic (PB, progress, views, attempts, routes, fights, funnel, brief) is computed from the
user's rows only, so the user's outputs do not change. `query.mjs` takes a player's run as `<player>/<run>` in every per-run
analysis, and `routes --match <player>/<run>` shows which of the user's routes that run matches.

## Code facts the ACs rely on (read 2026-12-07)
- `category-run.mjs` `inspect()` takes the group key from the demo's folder. Today that is the map folder, so a demo under
  `others/<player>/` would create a separate group. It must be split into map key and owner.
- `category.mjs` `demoTarget()` sets `mapFolder` from the last path segment (the player's name for an `others/` demo), and
  `demoChecks()` treats every folder segment, including the last one, as a claim (a player called `player04` would claim MAP04).
- `demoKey(file)` (base name only) is the identity used by `mergeIndex`, `processDemos` (`seen`, `indexed`), `writeMap`
  (`byFile`, `attempts`) and `applyIntent`. Two demos with the same name from different owners collide today.
- `runFolderName(time, file)` has no owner; `removeStaleRuns` strips the prefix with `name.indexOf('_')`, and `syncRunIntents`
  rebuilds folder names without an owner. Both break for a prefixed folder.
- `writeMap` writes one `attempts.csv`, and it sits in the map folder (`data/runs/strg/strg04/attempts.csv`), not in `runs/`.
  Attempt traces are `attempts/<stem>.csv.gz` (also keyed by stem).
- `scripts/category.mjs update` lists only the `.lmp` files directly in the map folder (`files(dir)`).
- `query.mjs` `load()` builds `runs` from every index row that `countsFor` accepts, so other players' finished runs would
  join the user's list. It marks `pb` by file name, takes complevel by file name, and reads `attempts.csv` and
  `attempts/<stem>` for attempts. `pick()` matches names only within those lists.
- Aggregate commands use `all()` (user runs plus attempts): `runs`, `routes`, `sections`, `bursts`, `deaths`, `groups`,
  `regions`, `weapons` / `herding` / `fights` with no run argument, `fights --write`, `attempts`. `brief` counts attempts from
  `attempts.csv`, and its unprocessed-demo check (query.mjs) reads each indexed `source`'s folder, which would name
  `others/<player>` as the folder to update.
- Per-run commands that call `pickAny`: `milestones`, `compare`, `pickups`, `sectors`, `route`, `groups <run>`, `ammo`,
  `herding <run>`, `fights --propose <run>` and `fights <run>`, `outline`, `weapons <run>`. `regions` takes no run argument.

## Layout (proposed; see Open questions 2-4)
- Demo files: `<demo dir>/strg/strg04/others/<player>/*.lmp` (the dsda-doom demos folder, `demos\strg\strg04\others\<player>\`).
  The data folder stays `data/runs/strg/strg04/`.
- `index.csv`: `owner` column after `file`, `''` for the user. Only the header and the owner column change for the user's rows.
- `runs/`: the user's runs stay `runs/mmss.cc_<stem>/`. A player's run is `runs/<player>_mmss.cc_<stem>/`. Its `run.json`
  carries `"owner": "<player>"`; the user's `run.json` gets no new key.
- Attempts: the user keeps `attempts.csv` (unchanged). A player's attempts go to `attempts/<player>/attempts.csv` beside it, with the
  same columns. Their traces go to `attempts/<player>/<stem>.csv.gz` (+ `.detail.csv.gz`).
- Player names: lower-case, `[a-z0-9-]+` (no `_`, which the run folder prefix uses, and no `.`, `/` or space). Open question 4.
- Identity: a row is `owner` + lower-case base name.
- Query names: `<player>/<run>`, e.g. `someplayer/st04m602`. A partial name is matched within that player's runs.

## Acceptance criteria
Built in order; each depends only on earlier ones.

### AC1 — A demo's owner comes from its folder
- **Given** the demo path relative to the demo dir: `strg/strg04/others/SomePlayer/st04m602.lmp`
- **When** the path is split into map key and owner
- **Then** the map key is `strg/strg04` and the owner is `someplayer`. A path `strg/strg04/st04m602.lmp` has owner `''`.
  An owner folder that is not `[a-z0-9-]+` (e.g. `some_player`, `some player`) gives an error naming the folder. Such a demo
  is not replayed. (Charset: open question 4.)
- Tier: unit
- Touches: `scripts/lib/category.mjs` (new pure split, e.g. `ownerOf`/`splitOwner`), `test/unit/category.test.mjs`
- Depends on: —

### AC2 — The index row carries the owner and the map's folder
- **Given** a demo under `others/someplayer/` whose footer names MAP04 of STRG
- **When** `demoTarget` and `indexRow` build its row (and a user demo's row)
- **Then** the target's `dir` is `strg/strg04`, its `mapFolder` is `strg04` (not `someplayer`), and the row's `owner` is
  `someplayer`. The user's row has `owner` `''`. `INDEX_COLUMNS` has `owner` after `file`.
- Tier: unit
- Touches: `scripts/lib/category.mjs` (`demoTarget`, `indexRow`, `INDEX_COLUMNS`), `test/unit/category.test.mjs`
- Depends on: AC1

### AC3 — A demo's identity is its owner and its file name
- **Given** the user's `st04m602.lmp` and someplayer's `st04m602.lmp` (different bytes) in one map's rows
- **When** `mergeIndex` merges them, and a second `processDemos` batch sees both files again
- **Then** both rows are kept, each with its owner. Repeating the same owner and file is one row (indexed, not replayed again).
  A repeat with new bytes is the error "changed since it was indexed" for that owner's row only.
- Tier: unit
- Touches: `scripts/lib/category.mjs` (`mergeIndex`, `demoKey` → an identity helper), `scripts/lib/category-run.mjs`
  (`seen`, `indexed`, `byFile`), `test/unit/category.test.mjs`, `test/unit/category-run.test.mjs`
- Depends on: AC2

### AC4 — The BL18 name checks read the map folder, not the player's folder
- **Given** `strg/strg04/others/player04/st04m602.lmp` whose footer names MAP04 of STRG
- **When** `demoChecks` runs on it
- **Then** there is no error: the player folder `player04` does not claim MAP04. The same folder with a footer on E1M1 gives
  the map error (the file name is the claim: `file name ... says MAP04, but the demo is on E1M1`). A WAD that differs from
  the footer is still an error.
- Tier: unit
- Touches: `scripts/lib/category.mjs` (`demoChecks`: segments are those before `others`, not the last one), `test/unit/category.test.mjs`
- Depends on: AC1

### AC5 — A player's demo is replayed and indexed under its owner
- **Given** a sandbox demo dir with `strg/strg04/others/someplayer/st04m602.lmp` (footer matching STRG MAP04), a fake dsda-doom
  (`test/helpers/fake-dsda.mjs`) and no user demo for that map
- **When** `processDemos` runs on that path (and `category.mjs update strg/strg04` the same way)
- **Then** the map group is `strg/strg04` (no group at `strg/strg04/others/someplayer`); the index row has `owner`
  `someplayer` and `source` `strg/strg04/others/someplayer/st04m602.lmp`; the run folder is
  `runs/someplayer_<mmss.cc>_st04m602/` with `demo.lmp`, `trace.csv` and `run.json` holding `"owner": "someplayer"`; the
  outcome is `finished` and its report line names the owner. The user's `index.csv` has no someplayer row.
- Tier: unit
- Touches: `scripts/lib/category-run.mjs` (`inspect`, `writeRun`, `processDemos`, `reportLine` in `category.mjs`),
  `scripts/lib/category.mjs` (`runFolderName` with an owner, `runJson`, `RUN_KEYS`), `test/unit/category-run.test.mjs`
- Depends on: AC2, AC3

### AC6 — A player's demo that fails its checks is indexed with its error and never replayed
- **Given** `others/someplayer/st04m602.lmp` whose footer names E1M1 (the folder is STRG MAP04)
- **When** it is processed
- **Then** the outcome is `error` naming the mismatch, its index row has the `error` and `owner`, there is no run folder, no
  replay and no attempts row.
- Tier: unit
- Touches: `scripts/lib/category-run.mjs` (`inspect`, the folder-error path)
- Depends on: AC5

### AC7 — Retracing and intent changes touch only the owner's run folders
- **Given** the user's `runs/0612.34_st04m602/` and `runs/someplayer_0612.34_st04m602/` both finished
- **When** someplayer's demo is retraced (`--retrace`) to a new time, and later its intent changes in `intent.csv`
- **Then** only `someplayer_0612.34_st04m602/` is removed or replaced; the user's folder is untouched; the new run folder
  is named with the new time; `syncRunIntents` finds the owner's `run.json` and updates its `intended`.
- Tier: unit
- Touches: `scripts/lib/category-run.mjs` (`removeStaleRuns` owner-aware stem, `syncRunIntents` folder name),
  `scripts/lib/category.mjs` (`runFolderName`), `test/unit/category-run.test.mjs`
- Depends on: AC5

### AC8 — A player's attempts go to their own file and trace folder
- **Given** someplayer's unfinished demo `st04m602-attempt.lmp` lasting past the view's cutoff, plus a short one, and the
  user's `attempts.csv` already holding the user's rows
- **When** the map is written
- **Then** the attempt row is in `attempts/someplayer/attempts.csv` (the `ATTEMPT_COLUMNS` of the user's file, no owner column);
  its trace is `attempts/someplayer/st04m602-attempt.csv.gz`; the short one keeps no trace; `attempts.csv` has no someplayer
  row and its bytes are unchanged. A player with no error-free row has no `attempts/<player>/attempts.csv` (the file is removed, user,
  2026-12-07: no empty files left around; open question 13 answered).
- Tier: unit
- Touches: `scripts/lib/category-run.mjs` (`writeMap`: split `attempts`, `byFile`, trace paths by owner),
  `test/unit/category-run.test.mjs`
- Depends on: AC5

### AC9 — `update` reads one level of `others/` and nothing deeper
- **Given** a map folder with `.lmp` files directly in it, `others/alpha/` with two demos, `others/beta/` with none, and
  `others/alpha/sub/` with a demo
- **When** `category.mjs update strg/strg04` lists its demos
- **Then** the map's files and alpha's two demos are processed; beta (no `.lmp`) adds nothing and gives no error; the demo
  in `others/alpha/sub/` is not read. A `.lmp` directly in `others/` is reported as an error and not replayed (open question 12).
- Tier: unit
- Touches: `scripts/category.mjs` (`files`, the update branch), `scripts/lib/category.mjs` (a pure listing helper next to
  `folderDemos`), `test/unit/category-cli.test.mjs`
- Depends on: AC5

### AC10 — No player's demo changes a view's PB, progress, attempts, cutoff, complevel or set of views
- **Given** the user's runs and attempts already processed (`pb.json`, `progress.csv`, `category.json` and `attempts.csv`
  recorded), then someplayer's faster finished run and an unfinished demo intended for code `o` are added
- **When** the map is processed again
- **Then** the user's views' `pb.json`, `progress.csv` and `attempts.csv` are byte-identical; no `strg04o/` view appears
  because of the `o` demo; `attemptCutoff`, `folderReference`, the complevel expectation (`complevelCheck`) and
  `mapViews` read only the rows with an empty owner; `countsFor` gives no someplayer row a count.
- Tier: unit
- Touches: `scripts/lib/category.mjs` (`countsFor`, `mapViews`, `pickPb`, `attemptCutoff`, `progressRows`,
  `folderReference`, `complevelCheck`), `scripts/lib/category-run.mjs` (`groupLump`/`writeMap` view loop),
  `test/unit/category-run.test.mjs`
- Depends on: AC5, AC8

### AC11 — intent.csv applies to the user's demos; owner-qualified lines name a player's demo
- **Given** `intent.csv` with `st04m602,m` and a line `someplayer/st04m602,o`, with both owners' `st04m602.lmp` indexed
- **When** the map is processed
- **Then** the user's row is intended `m`; someplayer's row is intended `o`; a line naming a file that exists for no owner is
  a warning as today. (Conditional on open question 5; if the answer is "intent never applies to others", the second line
  is a warning instead.)
- Tier: unit
- Touches: `scripts/lib/category.mjs` (`applyIntent`), `scripts/lib/category-run.mjs` (its call), `test/unit/category.test.mjs`
- Depends on: AC3, AC5

### AC12 — Matching a run to the user's routes (pure)
- **Given** routes as `routeTree` builds them (each with its milestone unit keys in order) and a run's unit keys
- **When** `matchRoutes(routes, units)` runs
- **Then** each route gives `match` true only when the run's unit sequence is identical to the route's, else false with the
  first differing position (`at`, the route's unit and the run's unit, or `null` past the end). With no match the result says
  none. Route order is kept.
- Tier: unit
- Touches: `scripts/lib/routetree.mjs` (new export), `test/unit/routetree.test.mjs`
- Depends on: —

### AC13 — Every statistic and aggregate command ignores other players' runs
- **Given** a fixture map (`index.csv` rows with owners, traces, `attempts.csv`, `attempts/<player>/attempts.csv`, `pb.json`, `fights.json`)
  built once with and once without the others' rows
- **When** `query.mjs` runs `runs --json`, `routes --json`, `sections --json`, `bursts --json`, `deaths --json`, `attempts --json`,
  `weapons --json`, `herding --json`, `fights --json`, `fights --write` (fight-data.json), `groups --json`, `regions --json`
  and `brief` (text and `--json`)
- **Then** every output is identical in both fixtures. `load()` keeps only empty-owner rows as `runs` and as the attempts
  list; the `brief` attempt count reads only `attempts.csv`.
- Tier: unit
- Touches: `scripts/query.mjs` (`load`, `attempts`, `all`, `brief`, the `fights` input), `test/unit/query-cli.test.mjs`,
  `test/unit/query-attempts-as-runs.test.mjs`, `test/helpers/sandbox.mjs` (fixture builder)
- Depends on: AC2, AC8

### AC14 — A player's run is named `<player>/<run>` and resolved only among that player's runs
- **Given** the user's `st04m602` and someplayer's `st04m602` and `st04m603` (finished), plus someplayer's attempt `st04m604`
- **When** a command gets `milestones someplayer/st04m60`, `milestones st04m602` and `milestones nobody/st04m602`
- **Then** `someplayer/st04m60` is ambiguous (naming both candidates as `someplayer/...`); `someplayer/st04m603` resolves to
  their run and `someplayer/st04m604` to their attempt; `st04m602` resolves to the user's run only; `nobody/...` is an error
  naming the player. An unknown run for a known player is an error naming player and run (`no run matching someplayer/zz`).
  Their run is never `pb: true` and its complevel comes from its own row.
- Tier: unit
- Touches: `scripts/query.mjs` (`load` returns the owner's runs and attempts, `pick`), `test/unit/query-cli.test.mjs`,
  `test/unit/query-attempts-as-runs.test.mjs`
- Depends on: AC13

### AC15 — Every per-run analysis accepts `<player>/<run>`
- **Given** the fixture from AC14 with someplayer's `st04m603` finished
- **When** each of `compare st04m602 someplayer/st04m603`, `milestones`, `route`, `sectors`, `pickups`, `groups <run>`,
  `ammo <run>`, `herding <run>`, `weapons <run>`, `fights --propose <run>`, `fights <run>` and `outline <run>` gets the player's run
- **Then** each prints the player's run under its qualified name (the same shape as for the user's run), and `compare`
  takes the user's and the player's run side by side. `regions` (no run argument) is unchanged.
- Tier: unit
- Touches: `scripts/query.mjs` (the per-run `case` branches through `pickAny`), `test/unit/query-cli.test.mjs`
- Depends on: AC14

### AC16 — `routes --match <player>/<run>` marks the user's route the run matches
- **Given** the user's finished routes and attempts-only routes for STRG MAP04 and someplayer's `st04m603`
- **When** `query.mjs strg/strg04 routes --cat m --match someplayer/st04m603` runs
- **Then** every route row has a `match` column (`yes` for the one the run matches, `-` otherwise, `none` when no route
  matches) and, for the others, the first differing milestone units; `routes` without `--match` prints exactly as before;
  `--match` with `--by regions` is a usage error (open question 7).
- Tier: unit
- Touches: `scripts/query.mjs` (`routes` case), `scripts/lib/routetree.mjs` (uses `matchRoutes` from AC12),
  `test/unit/query-cli.test.mjs`
- Depends on: AC12, AC14

### AC17 — `brief` warns about another player's demos that are not processed
- **Given** a map folder with `others/alpha/st04m602.lmp` and no index row for it
- **When** `query.mjs strg/strg04 brief` runs
- **Then** the warning names the map folder (`strg/strg04`) and the command `category.mjs update strg/strg04` (not
  `strg/strg04/others/alpha`); processed demos give no warning.
- Tier: unit
- Touches: `scripts/query.mjs` (`brief`: the unprocessed folder rule), `scripts/lib/brief.mjs` (warning text),
  `test/unit/brief.test.mjs`, `test/unit/query-cli.test.mjs`
- Depends on: AC9, AC13

### AC18 — End to end on STRG MAP04: the user's outputs do not change
- **Given** the real STRG MAP04 demos (`test/helpers/paths.mjs`; the known answer strg04m-00189 = 6:10.17), processed into a
  sandbox data folder, and one strg04m demo copied to a sandbox `others/someplayer/` folder
- **When** `category.mjs update strg/strg04` runs, then `query.mjs strg/strg04 compare pb someplayer/st04m602 --cat m`
- **Then** the user's `pb.json`, `progress.csv`, `attempts.csv`, `category.json` and `fights.json`-based output are identical to
  the run without the copy (the index's values are identical; only its `owner` column is new); the compare prints both runs and
  a total. The test skips with a clear message when the files are missing. Nothing is written in the user's dsda-doom folder.
- Tier: integration
- Touches: `test/integration/category.test.mjs` (new describe), `test/integration/query.test.mjs`, `test/helpers/paths.mjs`
- Depends on: AC1–AC17

### AC19 — A player's run is named `someplayer/<stem>` in every output; fight data stays bare
- **Given** the user's `st04m602` and someplayer's `st04m602`, `st04m603` (finished) and attempt `st04m604` on STRG MAP04
- **When** a command runs under `--owner someplayer` (runs, attempts, sections, routes, bursts, groups, weapons, herding,
  brief), or `compare` and `ammo` get `someplayer/<run>`
- **Then** every run or attempt name in the output, the text and the JSON, is `someplayer/<stem>` (stem lower-cased), including
  `brief`'s PB (`pbRun` and `pb.file`), the stderr notes that name a run (ambiguous run, no detail trace, no ammo columns) and
  the attempts `noTrace` list. The user's runs (no `--owner`) keep bare names. `fight-data.json` records stay bare (the owner is
  the folder `someplayerm/analysis/`). A `<player>/<run>` or a bare name given under `--owner` resolves once, never
  `someplayer/someplayer/`.
- Tier: unit
- Touches: `scripts/query.mjs` (`load()` names), `scripts/lib/fightdata.mjs` (bare names kept), `scripts/lib/brief.mjs` (PB
  names), `test/unit/query-cli.test.mjs`, `test/unit/query-attempts-as-runs.test.mjs`, `test/unit/query-fights.test.mjs`
- Depends on: AC13, AC14, AC15
- Choices (user, 2026-12-09): `brief --owner` qualifies both the pb file name (`someplayer/st04m602.lmp`) and `pbRun`;
  `compare` names are qualified only through `<player>/<run>` (no `--owner` on compare); the "outside every region" warning is
  not covered; attempts `noTrace` names are qualified too.

## Out of scope
- The brief and notes for a map: they describe the user's play. Nothing about other players goes into `notes.md`,
  `regions.json` or the region work.
- A player list per map (`query.mjs ... players`): deferred in the interview.
- Any change to `sim/`, the trace format, the views' folder names or BL12 folder identity.
- Route matching in `--by regions` mode (open question 7).
- Docs at the closing step, not as ACs: `CHANGELOG.md`, `docs/data-layout.html` (republish), `docs/backlog.html` (remove
  BL19 and republish), and the owner rules in `scripts/CLAUDE.md`.

## Risks
- Run folder and stem parsing (`indexOf('_')`) breaks silently for prefixed folders → AC7 pins both directions; player names
  without `_` (AC1).
- Identity by file name spreads through many functions → AC3 plus AC10 check that user outputs are unchanged.
- Windows folders are case-insensitive: `others/SomePlayer` and `others/someplayer` are one folder → owner lower-cased (AC1).
- A player's folder named like a map (`player04`) would trip BL18 (AC4) and any code that reads the last segment.
- The user's `index.csv` gets a new header once (values unchanged). Mention in the commit.

## Open questions
1. Path wording in the confirmed interview: its "Done looks like" and "Inputs" say `data/runs/<map>/others/<player>/`.
   The plan puts the demo files in the dsda-doom demos folder (`demos\strg\strg04\others\<player>\`, the folder
   `category.mjs update` reads) and the data in `data/runs/strg/strg04/`. Please confirm.
2. Attempts file location. The interview says the other player's file sits "in the map's runs/ folder", but the user's
   `attempts.csv` is in the map folder (`data/runs/strg/strg04/attempts.csv`), not in `runs/`. Options:
   (a) recommended: `attempts/<player>/attempts.csv` beside `attempts.csv` in the map folder (one name pattern; `query.mjs` already reads
   `join(dir, 'attempts.csv')`, so only the name changes); (b) `others/<player>/attempts.csv` under the data folder (player data
   together, but a second layout beside `runs/`).
3. Attempt traces: recommended `attempts/<player>/<stem>.csv.gz` (a folder per player: no stem collisions); alternative
   `attempts/<player>_<stem>.csv.gz`.
4. Player name charset: recommended `[a-z0-9-]+`. Excluding `_` keeps the run folder prefix and the query `<player>/<run>`
   unambiguous; excluding `.` keeps folder names apart from the time prefix. Confirm, or allow `_` and change the stem parse.
5. intent.csv for others: recommended, owner-qualified lines (`someplayer/st04m602,o`); a plain line applies to the user's demo
   only. Alternative: intent never applies to others (their code comes from their file name only).
6. Query output scope: `runs` lists the user's runs only (recommended), with `runs --owner <player>` to list one player's
   runs in a later step? Also `<player>/pb` as their fastest finished run in the category (recommended yes; `pb` alone stays
   the user's PB).
7. `routes --match`: recommended match = the run's unit sequence identical to a route's (finished or attempts-only route); a
   run matching none is `none`. Show the first differing unit per route. Reject `--match` with `--by regions` for now.
8. `regions` has no run argument today. The interview's "regions" for a run is read as `route <run>` / `groups <run>`, so
   `regions` stays map-level. Confirm.
9. Views: recommended, a player's demo never creates a view folder or category.json (its intended code counts for nothing).
10. `run.json` owner key only for a player's run (recommended: the user's bytes are unchanged), not for every run.
11. `index.csv` gains `owner` after `file` for every row: a one-time header change for the user's index. Acceptable?
12. A `.lmp` directly in `others/` (no player folder): recommended, an error reported and not replayed. Deeper folders: ignored.
13. A player's `attempts/<player>/attempts.csv`: answered (user, 2026-12-07): it exists only while the player has an error-free
    row; the file and the player's trace folder are removed otherwise.
