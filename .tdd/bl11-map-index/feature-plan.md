# Map-level demo index; categories as views — feature plan

Source: `interview.md` (confirmed 2026-11-27, incl. "Additions"). Backlog BL11 (absorbs BL10). Restructures B-15
(`.tdd/b15-category-data/`).

## Summary
Demos are stored per map: `data/<wad>/<wad><map#>/` holds one `index.csv` (every demo on the map, any category, with
its file name, intended code and satisfied codes), `runs/<m><ss.cc>_<file stem>/` and a flat `attempts.csv`, next to
`map/`. Category folders `<wad><map#><code>/` become views (category.json, analysis/pb.json, analysis/progress.csv)
recomputed from the map index whenever a map gets new rows. A finished run counts for every category it satisfies,
worked out from the flags in dsda-doom's `analysis.txt`; UV Speed is implicit (no letter). `update` takes a map or a
category; the existing strg04m data is migrated to the map level and `update strg04` rebuilds the whole map.

## Target layout (as agreed)
```
data/strg/strg04/
  map/                         unchanged (prepare-map)
  index.csv                    every demo on the map
  attempts.csv                 unfinished runs >= attemptMinTics of the intended view (flat, no attempts/ folder)
  runs/0610.17_strg04m-00189/  demo.lmp, run.json, trace.csv (+ user notes.md); every finished run on the map
  strg04/                      UV Speed view (no code: <wad><map#> + '' — named like the map folder; user may rename at approval)
  strg04m/  strg04o/  strg04os/  ...   views: category.json, analysis/pb.json, analysis/progress.csv
```

## Rules this plan fixes (from the interview; details left to test plans)
- Codes everywhere in data: `m t p str f r o os n s` (+ `col` only as an intended code, see open questions). UV Speed
  is never written.
- `satisfied` (index column, run.json): lettered codes in a fixed order (`m;t;str;p;f;r;o;os;n;s` order), `;`-joined;
  empty for unfinished runs, for "UV Speed only" and for "Other" runs.
- Satisfied set, mirroring `dsda_DetectCategory` (prboom2/src/dsda/analysis.c) without the early returns:
  - Other (nothing): printed `category` is `Other`, or any of turbo, coop_spawns, solo_net, reborn (ExCmd demos are
    only visible through the printed `Other`); skill other than 4/5; skill 5 with nomonsters; skill 4 with more than
    one of nomonsters/fast/respawn; skill-4 respawn not meeting the respawn rule; skill-4 fast not meeting the max rule.
  - Skill 4, nomonsters only: `o`; plus `os` if anySecrets and 100s.
  - Skill 4, respawn only: `r` if 100s and 100k and anyMonsters and (anySecrets or anyCounted).
  - Skill 4, fast only: `f` if max rule (missed_monsters 0 and 100s and (anySecrets or anyCounted)).
  - Skill 4, none of the three: `m` if max rule; `t` if missed_monsters 0 and tyson_weapons and anyCounted; `str` if
    anyMonsters and stroller; `p` if anyMonsters and pacifist (stroller is printed after the engine clears it when not
    pacifist, so `str` implies `p`). UV Speed implicitly.
  - Skill 5: `n`; plus `s` if anySecrets and 100s.
  - Approximations of unprinted engine values, from the levelstat totals of the finished map: anySecrets = secret
    total > 0, anyCounted = kill total > 0, anyMonsters ~ anyCounted (under-approximates maps whose only monsters are
    uncounted). Documented in code and data-layout.html.
- Counts for UV Speed: finished, printed category not empty/`Other`, and satisfied contains none of `o os f r n s`
  (equivalent to "skill 4, no -nomonsters/-fast/-respawn, not Other" given the rules above; no extra column needed).
- Views that exist: every code intended by a file name on the map (including '' = UV Speed), plus every code satisfied
  by a finished run, plus UV Speed if any finished run counts for it.
- Per view: finishes = finished runs counting for it; attempts = unfinished runs whose file intends it with
  tics >= attemptMinTics, plus its finishes; PB = fastest run counting for it (tie: lower demo number, then file).
  pb.json `pb` path is relative to the map folder (`runs/<folder>`) and carries `file`.

## Acceptance criteria
Built in order; each depends only on earlier ones.

### AC1 — Satisfied set of a UV Max run (smallest slice)
- **Given** the flags of `test/fixtures/analysis-189.txt` (skill 4, 100k, 100s, no missed, tyson_weapons 0, category UV Max) and totals K 224, S 3
- **When** `satisfiedCategories(flags, totals)` is called
- **Then** it returns `['m']` and `countsForSpeed`-style result true (UV Speed implicit, not listed); with tyson_weapons 1 it returns `['m','t']`
- Tier: unit
- Touches: scripts/lib/category.mjs (new pure function + CODE_ORDER), test/unit/category.test.mjs
- Depends on: —

### AC2 — Skill-4 plain runs: Tyson, Stroller, Pacifist, Speed-only
- **Given** skill-4 flags without nomonsters/fast/respawn
- **When** satisfiedCategories is called for: missed monsters with tyson/pacifist/stroller variations; no monsters on the map (kill total 0)
- **Then** `t` needs missed 0 + tyson_weapons + kill total > 0; `str` (with `p`) and `p` need kill total > 0; a run with missed monsters and no special flags returns `[]` (UV Speed only)
- Tier: unit
- Touches: scripts/lib/category.mjs, test/unit/category.test.mjs
- Depends on: AC1

### AC3 — Skill-4 modifiers: NoMo / NoMo 100S, UV Fast, UV Respawn, combinations
- **Given** skill-4 flags with nomonsters, fast or respawn set
- **When** satisfiedCategories is called
- **Then** nomo gives `o` (+`os` with secrets > 0 and 100s, not with secret total 0); fast gives `f` only under the max rule; respawn gives `r` only under the respawn rule; two or more modifiers, or a failed fast/respawn rule, give `[]` and do not count for UV Speed
- Tier: unit
- Touches: scripts/lib/category.mjs, test/unit/category.test.mjs
- Depends on: AC2

### AC4 — Skill 5, Other, missing flags; agreement with dsda-doom's label
- **Given** skill-5 flags, flags with turbo/coop_spawns/solo_net/reborn or category `Other`, skill 1-3, and no flags at all (analysis.txt missing)
- **When** satisfiedCategories is called
- **Then** skill 5 gives `n` (+`s`), skill 5 + nomonsters gives `[]`; every Other case and missing flags give `[]` and do not count for UV Speed; for every case in AC1-AC4 whose printed label is a lettered category, its code is in the returned set
- Tier: unit
- Touches: scripts/lib/category.mjs, test/unit/category.test.mjs
- Depends on: AC3

### AC5 — playDemo returns the analysis flags
- **Given** the fake dsda-doom writing `analysis.txt` (content of analysis-189.txt) and a levelstat
- **When** playDemo replays a demo
- **Then** the result has `analysis` = the parsed flags object (numbers as numbers) and `category` unchanged ('UV Max'); without analysis.txt `analysis` is null and nothing else changes
- Tier: unit
- Touches: scripts/lib/dsda.mjs, test/unit/dsda.test.mjs
- Depends on: —

### AC6 — A demo is placed on its map with its intended code
- **Given** a demo buffer and file name (e.g. `strg04m-00189.lmp`, `strg04-00012.lmp`, `strg04os-00007.lmp`)
- **When** `demoTarget` is called and results are grouped
- **Then** it returns `{ wad, mapFolder, map, intended, stem, number, dir: 'strg/strg04' }` (intended '' for UV Speed, stem lower-case); `groupByMap` (replaces groupByCategory) puts strg04/strg04m/strg04os demos in one group; error cases (no number, unsupported code, unknown WAD retryable) are unchanged
- Tier: unit
- Touches: scripts/lib/category.mjs (demoTarget changes, groupByCategory → groupByMap), test/unit/category.test.mjs
- Depends on: —

### AC7 — Map-level index rows with file, intended and satisfied
- **Given** a demo file and a playDemo result (finished with flags; unfinished)
- **When** `indexRow` then `withReplay` build the row and `mergeIndex` merges rows of several categories
- **Then** columns are INDEX_COLUMNS with `file`, `intended`, `satisfied` added (category = dsda label); finished UV Max 189 has satisfied `m`; unfinished rows have empty category and satisfied; strg04m-00189 and strg04o-00189 both stay (SHA1 dedup only) and sort deterministically (by intended code, number, source)
- Tier: unit
- Touches: scripts/lib/category.mjs (INDEX_COLUMNS, indexRow, withReplay, mergeIndex), test/unit/category.test.mjs
- Depends on: AC4, AC6

### AC8 — Run folder name from the file stem; run.json carries the codes
- **Given** time `6:10.17` and file `strg04m-00189.lmp`, and an existing run.json with tags and user keys
- **When** `runFolderName` and `runJson` are called
- **Then** the folder is `0610.17_strg04m-00189` (minutes padded, stem lower-case); run.json adds `file`, `intended`, `satisfied` in RUN_KEYS order, keeps tags and user keys as before
- Tier: unit
- Touches: scripts/lib/category.mjs (runFolderName signature, RUN_KEYS, runJson), test/unit/category.test.mjs
- Depends on: AC7

### AC9 — Flat map-level attempts.csv rows
- **Given** unfinished index rows from different intended categories and their trace summaries
- **When** `attemptRow` builds rows
- **Then** ATTEMPT_COLUMNS gain `file` and `intended`; rows of different categories with the same number are distinct
- Tier: unit
- Touches: scripts/lib/category.mjs (ATTEMPT_COLUMNS, attemptRow), test/unit/category.test.mjs
- Depends on: AC7

### AC10 — Which views exist and what counts for each
- **Given** a map index with rows intending '', m, o and a finished m-intended run satisfying `m;t`, and an Other run
- **When** `countsFor(row, code)` and `mapViews(index)` are called
- **Then** views are '', m, o, t (sorted in code order); countsFor('') follows the UV Speed rule; the Other run counts for nothing and creates no view on its own beyond its intended code
- Tier: unit
- Touches: scripts/lib/category.mjs (new), test/unit/category.test.mjs
- Depends on: AC7

### AC11 — PB and progress per view
- **Given** a map index (as AC10, with finishes on several days, and unfinished runs of several intended codes)
- **When** `pickPb(index, view)` and `progressRows(index, view, { timeZone })` are called
- **Then** the UV Speed view's PB may be a UV Max run; pb.json has `pb: 'runs/<folder>'` relative to the map folder plus file/number/sha1/time/timeTics; progress attempts = unfinished runs intending the view with tics >= attemptMinTics plus its finishes; a finished m-intended run that satisfies only speed is a finish in the speed view and not counted in the m view
- Tier: unit
- Touches: scripts/lib/category.mjs (pickPb, progressRows; isFinish replaced by countsFor), test/unit/category.test.mjs
- Depends on: AC10

### AC12 — Resolve a map or category name; view category.json
- **Given** names `strg04`, `strg04m`, `STRG04OS`, `doome1m1m`, `scythe201` with folder-existence callbacks
- **When** `resolveMap(name)` and `defaultCategory({ wad, mapFolder, map, code })` are called
- **Then** each name resolves to its map (`strg/strg04`, ...) with the same disambiguation as before; an unsupported code is an error; the UV Speed view's category.json is named `strg04` with category '' and folder `strg/strg04/strg04`
- Tier: unit
- Touches: scripts/lib/category.mjs (defaultCategory/splitName reused; new resolveMap), test/unit/category.test.mjs
- Depends on: AC6

### AC13 — processDemos writes the map level
- **Given** a sandbox with the fake dsda-doom and demos strg04m-00189 (finished), strg04m-00100 (attempt), strg04os-00007 (finished), strg04m-00002 (short)
- **When** processDemos runs once
- **Then** `data/strg/strg04/index.csv` holds all four rows, `runs/` holds `0610.17_strg04m-00189` and the os run, `attempts.csv` (flat, map level) holds 00100; nothing is written under any `<view>/runs`, `<view>/index.csv` or `attempts/`; the result lists the touched map dirs
- Tier: unit
- Touches: scripts/lib/category-run.mjs (groups by map, writeRun, map writer), test/unit/category-run.test.mjs
- Depends on: AC5, AC8, AC9, AC12

### AC14 — processDemos recomputes every view of a touched map
- **Given** the AC13 sandbox, plus a view folder with a hand-edited category.json (attemptMinTics changed)
- **When** processDemos adds one more demo to the map
- **Then** every view from `mapViews` has category.json (an existing one is used as written, a missing one is written once), analysis/pb.json and analysis/progress.csv recomputed from the whole map index; the finished outcome names each view where it became the new PB, and reportLine prints that (format: see open questions)
- Tier: unit
- Touches: scripts/lib/category-run.mjs, scripts/lib/category.mjs (reportLine), test/unit/category-run.test.mjs, test/unit/category.test.mjs
- Depends on: AC11, AC13

### AC15 — Unchanged guarantees at the map level
- **Given** the sandbox after AC14
- **When** processDemos runs again with the same demos, with a still-recording demo, an incomplete demo, a failed replay and an unreadable demo placed by file name
- **Then** a rerun writes nothing (tree snapshot equal); still-recording/incomplete are reported and not indexed; a failed replay gets no row and is retried; the unreadable demo is indexed with its error on the map from its file name; source demos are never modified
- Tier: unit
- Touches: scripts/lib/category-run.mjs, test/unit/category-run.test.mjs
- Depends on: AC14

### AC16 — CLI: update <map|category>, add unchanged
- **Given** a sandbox demo folder `strg/strg04/` with strg04-, strg04m-, strg04o- demos, unnumbered `strg04m.lmp`, and `Success/strg04/`, `Success/strg04o/` copies
- **When** `category.mjs update strg04`, `update strg04m` and `add <demo>` run
- **Then** `update strg04` and `update strg04m` process the same list: every `<mapFolder><code>-*.lmp` in the folder and in every `Success/<mapFolder><code>/` (sorted by code, number, source before Success); unknown names fail with exit 1 and a message; `add` output and exit codes are as before
- Tier: unit
- Touches: scripts/category.mjs (loadCategory → map resolution), scripts/lib/category.mjs (categoryDemos → mapDemos), test/unit/category-cli.test.mjs
- Depends on: AC15

### AC17 — Migration of an old per-category folder
- **Given** a sandbox data dir in the B-15 layout: `strg04m/` with category.json, index.csv, attempts/attempts.csv, analysis/, runs/<mmss.cc>_<nnnnn>/ (run.json with tags and a user key, notes.md, demo.lmp, trace.csv)
- **When** the one-off `node scripts/migrate-map-index.mjs <map dir>` runs (and runs again)
- **Then** each run folder moves to `<map>/runs/<mmss.cc>_<file stem>` (stem from the old index row's source, matched by number) with all its files; old index.csv, attempts/ and analysis/ are removed; category.json stays; a second run changes nothing; a run folder with no index row is reported and left in place (exit 1)
- Tier: unit
- Touches: scripts/migrate-map-index.mjs (new, one-off), test/unit/migrate-map-index.test.mjs
- Depends on: AC8

### AC18 — Integration test on real files, map level
- **Given** copies of strg04m 00189/00079/00100/00002 plus one real strg04o demo from `Success/strg04o/` (fixed list) in a sandbox, replayed with the fork
- **When** `add <00189>`, then `update strg04` twice (and `update strg04m` once)
- **Then** `strg/strg04/index.csv` has all five rows, 00189 has satisfied `m` and category UV Max; runs include `0610.17_strg04m-00189`; pb.json of both `strg04m/` and `strg04/` (UV Speed view) point at it; an `strg04o/` view exists; attempts.csv holds 00100; the second update writes nothing; user dsda folder, source demos and repo data/ untouched
- Tier: integration
- Touches: test/integration/category.test.mjs
- Depends on: AC16

### AC19 — One-off: migrate and rebuild the real strg04 map
- **Given** the committed `data/strg/strg04/strg04m/` (22 run folders, index 735 rows)
- **When** the migration script runs on `data/strg/strg04`, then `node scripts/category.mjs update strg04` (whole folder + Success subfolders; ~900 replays, run in background), then again
- **Then** the 22 runs live under `data/strg/strg04/runs/` with tags/user keys/notes kept; views `strg04`, `strg04m`, `strg04o`, `strg04os` exist; strg04m PB is still `runs/0610.17_strg04m-00189` (6:10.17); the second update reports every demo already indexed and writes nothing; the result is committed
- Tier: integration (operational task, verified by hand + `npm run test:all`)
- Touches: data/strg/strg04/** (no code)
- Depends on: AC17, AC18

### AC20 — Docs
- **Given** the feature is built
- **When** docs are updated
- **Then** docs/data-layout.html shows the map-level layout, codes, satisfied rules, approximations and the UV Speed view folder (republished to its artifact); CLAUDE.md (Layout, Pipeline step 3, Current focus: `update strg04`) updated; CHANGELOG `[Unreleased]` entry citing BL11 and BL10; BL11 and BL10 removed from docs/backlog.html (republished); .gitignore unchanged unless needed
- Tier: docs (no tests)
- Touches: docs/data-layout.html, CLAUDE.md, CHANGELOG.md, docs/backlog.html
- Depends on: AC19

## Reuse of B-15 code
- Kept as is: `newDemos`, `stillRecording`, `attemptSummary`, `sourceOf`, temp-file `writeFile`, `mapPool`, `splitName`, `globRe`, `parseAnalysis`.
- Changed: `demoTarget` (map dir + intended + stem), `groupByCategory` → `groupByMap`, `defaultCategory` (view by code; name → map via new `resolveMap`), `categoryDemos` → `mapDemos`, `INDEX_COLUMNS`/`indexRow`/`withReplay`/`mergeIndex` (file, intended, satisfied), `ATTEMPT_COLUMNS`/`attemptRow` (file, intended), `runFolderName(time, stem)`, `RUN_KEYS`/`runJson`, `pickPb`/`progressRows` (countsFor instead of label equality; new attempt definition), `reportLine` (finished line), `processDemos`/`writeCategory` (map writer + view writer), CLI `loadCategory`, `playDemo` (adds `analysis`).
- New: `satisfiedCategories`, `countsFor`, `mapViews`, `resolveMap`, migration script.

## Out of scope
- Type-modifier categories (BB8), multi-level demos (BB2), weapon-collector detection, Reality/Almost Reality.
- Display names in reports (codes only in data).
- BL2 (prepare-map failing checks), separate feature.
- Removing views that are no longer seen (the index only grows).

## Risks
- Rebuilding strg04 replays ~900 demos → run in background; one replay per demo still holds (fresh index after migration).
- Progress numbers of strg04m change (finished runs that are not UV Max no longer count as m attempts) → stated in CHANGELOG.
- Approximated anyMonsters/anySecrets could mislabel odd maps → documented; AC4 cross-check against dsda-doom's own label.
- Old run.json files lack the new keys until the rebuild rewrites them → the update rewrites each finished run's run.json (tags kept).
- `strg04/strg04/` view folder is easy to confuse with the map folder → stated here for the user to rename at approval.

## Open questions
- UV Speed view folder name: `data/strg/strg04/strg04/` per the naming rule; keep, or rename (e.g. `strg04_speed/`)?
- Finished-line format: proposed `strg04m-00189.lmp  finished 6:10.17  NEW PB strg04m strg04` (views where it set a PB), and keep the `(UV Speed, not UV Max)` note when a run does not count for its intended category?
- Attempts per view per the interview exclude a finished run that missed its intended category (e.g. an m-intended run that is only UV Speed is not an m attempt). Confirm, or count every finished run intending the view as an attempt (B-15 behaviour)?
- `col` (Collector) is a supported intended code but dsda-doom's analysis never yields it; keep it as intended-only?
- Unnumbered files (`strg04m.lmp`, `strg04.lmp` in the real folder) stay unsupported (not matched by `-*.lmp`); with stem-based run folders they could be indexed. Keep excluded?
- Migration script: keep it in `scripts/` after the one-off, or delete it in AC19's commit?
- run.json gains `file`, `intended`, `satisfied`; should it also store the raw analysis flags for later re-derivation (index stays codes only)?

## Approval (user, 2026-11-27)
1. UV Speed view folder stays `data/<wad>/<map>/<map>/` (e.g. strg/strg04/strg04/).
2. Report line: `<file>  finished 6:10.17  NEW PB: strg04m, strg04`; a run that missed its intended category notes
   `(recorded as m, counts as speed only)` (generally: recorded as X, counts as <satisfied list or speed only>).
3. Attempts per view: every demo intended for the view (finished or not) at or above the view's cutoff, plus finishes
   of other intents that satisfy it. **Cutoff per view:** no cutoff while the view has no PB; with a PB,
   min(10 s, 25% of the PB time); an explicit `attemptMinTics` in category.json is used as written. Finished runs always
   count. Every unfinished demo is traced and kept in the map-level attempts.csv (no 10 s filter at trace time), so
   views apply their own cutoff without replays.
4. `col` dropped from the accepted codes (legacy category).
5. A demo without a number is number 0 (`strg04m.lmp` = strg04m-00000; "the first demo recorded is always without the
   number"); included like any other; run folder `<mmss.cc>_strg04m`.
6. Migration script deleted after the one-off run (AC19 commit).
7. run.json of finished runs stores the raw analysis flags.
Build batches (fast mode, one commit each): AC1-AC5, AC6-AC12, AC13-AC16, AC17, AC18, AC19-AC20.
- **Cutoff revised (user, 2026-11-27):** "10 seconds or 25% of the PB OR longest time so far". Cutoff per view =
  min(10 s, 25% of the reference time); reference = the view's PB time when it has one, otherwise the longest demo
  intended for the view so far. An explicit `attemptMinTics` in category.json overrides; finished runs always count.
  (Replaces "no cutoff while the view has no PB".)
