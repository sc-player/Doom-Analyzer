# Folder-based demo identity (BL12) — feature plan

Source: `interview.md` (confirmed 2026-11-29). Backlog BL12. Changes the BL11 map-level code (`.tdd/bl11-map-index/`).

## Summary
The demo folder is the map: a demo's map key is its folder relative to the demo dir (`strg/strg04`), its data lives at
`data/<key>/`, and `update <path>` reads only the `.lmp` files directly in that folder. A demo outside the demo dir is
still placed by the WAD/map recorded in it. The recorded WAD/map is now only a check (a mismatch is flagged). The file
name (lower case, without `.lmp`) identifies the demo: run folders `<mmss.cc>_<name>`, index/attempts keyed by file,
ordered by recording time. No demo number is parsed for identity. The intended category is read from the letters after
the map number. If the name doesn't fit that pattern, the intent is unknown and the demo doesn't count toward any view's
attempts. A tracked `intent.csv` can override the intent. Also folded in: three BL11 review items, the strg04 rebuild
and the docs.

## Decisions this plan makes (change at approval if wrong)
- **Number column: removed.** `number` is dropped from `index.csv`, `attempts.csv`, `run.json` and `pb.json`.
  Ordering uses `recorded` (mtime, ISO string) and then `file`: index rows, attempts rows and PB ties (faster time, then
  earlier recorded, then file). `demoNumber`/`demoCategory` in `scripts/lib/demo.mjs` stay because triage
  (`scripts/demo.mjs`) still prints them. They are no longer used by category code.
- **Unknown intent in data is written `?`** (`''` already means UV Speed). That matches triage's `?`.
- **Map keys are lower case.** The relative path uses `/` separators: `strg/strg04`, `strg/strg04/success/strg04o`.
  This matches the existing rule that data folder names are lower case.
- **View folder name = last segment of the key + code** (`strg04m` under `strg/strg04`). category.json keeps
  `mapFolder` = that last segment and `source` = the key. `wad`/`map` come from the folder's reference recorded WAD/map
  (see AC10).
- **Reference WAD/map of a folder** = the most common recorded (wad, map) among the folder's error-free rows, with ties
  going to the earliest recorded. A row that differs is flagged. That requires two new index columns, `wad` and `map`.
- **Inside the demo dir an unknown WAD no longer blocks a demo.** Replays take `-iwad`/`-file` from the footer, not the
  registry. The registry is used only for the check (the id as identified, known or not). Outside the demo dir an
  unknown WAD is still the retryable error, as today.
- **One UV Speed rule:** drop `countsForSpeed`. `countsFor(row, '')` (label not empty/`Other`, satisfied has none of
  `o os f r n s`) is the only rule. Index rows carry no analysis flags, so the flag-based twin cannot be applied to
  them. The BL11 plan already proved the two equivalent.
- **Name identity vs SHA1:** row identity is the file name. If a file is already indexed with the same SHA1, it is
  "already indexed". If it is indexed with a different SHA1, it is reported as an error ("changed since it was
  indexed") and not re-indexed. The same content under two names gives two rows.

## Acceptance criteria
Built in order; each depends only on earlier ones. Unit tests use the existing fake dsda-doom / sandbox helpers.
"Existing tests updated" means tests asserting the replaced BL11 rule are rewritten or removed in the same commit.

### Batch 1: intended code from the name (pure, additive; each AC commits alone)

### AC1 — Intended code: 2-digit map number
- **Given** names `strg04m-00189`, `anything04os-x`, `strg04-0257`, `strg04m` (no '-')
- **When** `intendedCode(name)` is called
- **Then** it returns `m`, `os`, `''` (UV Speed), `m`. The letters taken are those directly after the last 2-digit map
  number before the first '-' (or the end).
- Tier: unit
- Touches: scripts/lib/category.mjs (new `intendedCode`), test/unit/category.test.mjs
- Depends on: —

### AC2 — Intended code: ExMy, case, unknown
- **Given** `doome1m1m-3`, `STRG04OS-1.lmp` (case, extension, path), `mydemo`, `strg04xyz-1` (letters not a code),
  `strg04x-1` (modifier not supported), `strg04m2-1`
- **When** `intendedCode` is called
- **Then** it returns `m`, `os`, and `null` (unknown) for the other four.
- Tier: unit
- Touches: scripts/lib/category.mjs, test/unit/category.test.mjs
- Depends on: AC1

### Batch 2: the name is the identifier (AC4+AC5 must be committed together; AC3 and AC6 alone)

### AC3 — Run folder name from the name as written
- **Given** time `6:10.17` and `strg04m-00189.lmp`, `C:\x\STRG04M.lmp`, `my run.lmp`
- **When** `runFolderName` is called
- **Then** it returns `0610.17_strg04m-00189`, `0610.17_strg04m` (no `-00000`) and `0610.17_my run`.
- Tier: unit
- Touches: scripts/lib/category.mjs (`fileStem`, `runFolderName`), test/unit/category.test.mjs
- Depends on: —

### AC4 — Any file name is indexed; intent from `intendedCode`
- **Given** demos named `strg04m-00189.lmp`, `mydemo.lmp`, `strg04x-1.lmp`
- **When** `indexRow` / `demoTarget` handle them
- **Then** none of them is an error because of its name. `intended` is `m`, `?`, `?`. The index row has no `number`
  column. `demoTarget` no longer fails with "no demo number" or "unsupported category".
- Tier: unit
- Touches: scripts/lib/category.mjs (`indexRow`, `demoTarget`, `INDEX_COLUMNS`, `fileNumber` removed), tests
- Depends on: AC2

### AC5 — Unknown intent: indexed, attempt recorded, counted nowhere
- **Given** a map with an unfinished `mydemo.lmp` (long) and a finished UV Max `other.lmp`, both intent `?`
- **When** `processDemos` runs
- **Then** both are in index.csv. `mydemo` gets a row in attempts.csv and its report line reads
  `attempt ... (intended unknown: not counted)`. No `?` view is created. No view's progress.csv `attempts` counts
  `mydemo`, and `attemptCutoff` ignores it. `other` counts as a finish (and PB) for `m` and UV Speed, and its line
  reads `finished ... (intended unknown, counts as m)`.
- Tier: unit
- Touches: scripts/lib/category-run.mjs (`viewOf('?')` never called), scripts/lib/category.mjs (`reportLine`
  `countsNote`), test/unit/category-run.test.mjs, test/unit/category.test.mjs
- Depends on: AC4

### AC6 — No number anywhere; recording-time order
- **Given** rows recorded out of name order (`b.lmp` before `a.lmp`) and two runs with equal time
- **When** `mergeIndex`, `attemptRow`/attempts.csv, `runJson` and `pickPb` run
- **Then** index.csv and attempts.csv are ordered by `recorded`, then `file`. `ATTEMPT_COLUMNS`, `RUN_KEYS` and pb.json
  contain no `number`. A PB tie goes to the earlier recorded run, then the file name.
- Tier: unit
- Touches: scripts/lib/category.mjs (`mergeIndex`, `faster`, `ATTEMPT_COLUMNS`, `RUN_KEYS`, `runJson`, `pickPb`),
  scripts/lib/category-run.mjs (`attemptOrder`), tests
- Depends on: AC4

### AC7 — Index keyed by file
- **Given** an index holding `a.lmp` (sha X)
- **When** `processDemos` gets `a.lmp` with sha X, `a.lmp` with sha Y, and `b.lmp` with sha X
- **Then** the first is `already indexed`. The second is `error: changed since it was indexed` (no row change, no
  replay, not failed). `b.lmp` is indexed as its own row.
- Tier: unit
- Touches: scripts/lib/category-run.mjs (step 4 seen-set by file), scripts/lib/category.mjs (`mergeIndex` one row per
  file; `newDemos` removed or keyed by file), tests
- Depends on: AC6

### Batch 3: the folder is the map (AC9 must be committed with its integration-test fixture change)

### AC8 — Map key from the demo's folder
- **Given** a demo with folder `Strg/Strg04` relative to the demo dir, whose footer names a WAD unknown to the registry
  and whose recorded map is MAP05
- **When** `demoTarget(file, buf, registry, { folder })` is called
- **Then** it returns `dir: 'strg/strg04'`, `mapFolder: 'strg04'`, the recorded `wad` id (lower case) and `map: 'MAP05'`.
  There is no error and no retry.
- Tier: unit
- Touches: scripts/lib/category.mjs (`demoTarget` optional folder), test/unit/category.test.mjs
- Depends on: AC4

### AC9 — Placement in processDemos: folder inside, recorded WAD/map outside
- **Given** a sandbox demo dir with `strg/strg04/x.lmp`, `strg/strg04/Success/strg04o/y.lmp`, a no-footer
  `strg/strg04/bad.lmp`, and `z.lmp` outside the demo dir (STRG MAP04)
- **When** `processDemos` gets all four
- **Then** `x` goes to `data/strg/strg04/`, `y` to `data/strg/strg04/success/strg04o/` (its folder is its map) and `z`
  to `data/strg/strg04/` by its recorded WAD/map. `bad` is indexed in `strg/strg04` with its error and never replayed.
  The `resolveMap` fallback by file name is gone. An outside demo with an unknown WAD is still a retryable error.
- Tier: unit
- Touches: scripts/lib/category-run.mjs (`inspect`, `sourceOf` reuse for the key), test/unit/category-run.test.mjs,
  test/integration/category.test.mjs (copy the strg04o demo into the map folder root instead of `Success/strg04o/`)
- Depends on: AC8

### AC10 — Recorded WAD/map columns and the folder reference
- **Given** index rows with recorded (strg, MAP04) x3, (strg, MAP05) x1 and an error row
- **When** `folderReference(rows)` and `mismatchOf(row, reference)` are called
- **Then** the reference is (strg, MAP04) (most common among error-free rows, ties to the earliest recorded) and only
  the MAP05 row is a mismatch. index.csv gains `wad` and `map` columns, filled from `demoTarget`. A new view's default
  category.json takes `wad`/`map` from the reference.
- Tier: unit
- Touches: scripts/lib/category.mjs (`INDEX_COLUMNS`, `indexRow`, new pure functions, `defaultCategory`), tests
- Depends on: AC9

### AC11 — Mismatch flagged in the report line
- **Given** a folder whose indexed demos are STRG MAP04, and a new demo in it recorded on MAP05
- **When** `processDemos` runs and `reportLine` prints it
- **Then** the demo stays in that folder's data, and its line ends with `  (recorded strg MAP05; folder is strg MAP04)`.
  The other lines are unchanged.
- Tier: unit
- Touches: scripts/lib/category-run.mjs (outcome `mismatch`), scripts/lib/category.mjs (`reportLine`), tests
- Depends on: AC10

### Batch 4: BL11 review items (each AC commits alone)

### AC12 — Only error-free demos create views
- **Given** an index whose only `o` row has an error (and a `finished`/`satisfied` value)
- **When** `mapViews` is called
- **Then** no `o` view is returned. Error-free rows still create their intended and satisfied views.
- Tier: unit
- Touches: scripts/lib/category.mjs (`mapViews`), test/unit/category.test.mjs
- Depends on: AC5

### AC13 — One UV Speed rule
- **Given** the module exports
- **When** the tests import `scripts/lib/category.mjs`
- **Then** `countsForSpeed` is gone. `countsFor(row, '')` is the only UV Speed rule, its existing cases still pass, and
  the comments that point at `countsForSpeed` are fixed.
- Tier: unit
- Touches: scripts/lib/category.mjs, test/unit/category.test.mjs
- Depends on: —

### AC14 — category.json validity check (pure)
- **Given** view objects with a wrong `category`, an unknown key, `attemptMinTics` of `-1` / `"350"` / `1.5`, and a valid
  one (user-set `attemptMinTics: 200`, renamed `name`)
- **When** `checkCategory(obj, code)` is called
- **Then** it returns one readable problem per fault, and `[]` for the valid one.
- Tier: unit
- Touches: scripts/lib/category.mjs (new `checkCategory`), test/unit/category.test.mjs
- Depends on: —

### AC15 — Invalid category.json is reported, not silently used
- **Given** a map whose `strg04m/category.json` has a problem (from AC14) or is not valid JSON
- **When** `processDemos` / `category.mjs` run
- **Then** the result carries a warning `strg04m/category.json: <problem>`, which the CLI prints on stderr. The view is
  computed with the default category and the file is left untouched (see the open question).
- Tier: unit
- Touches: scripts/lib/category-run.mjs (`loadView`), scripts/category.mjs, test/unit/category-run.test.mjs,
  test/unit/category-cli.test.mjs
- Depends on: AC14

### Batch 5: intent.csv (each AC commits alone)

### AC16 — Apply intent overrides (pure)
- **Given** index rows `a.lmp` (intended `?`) and `b.lmp` (`m`), and intent rows `A.LMP,o` / `b,` /
  `c.lmp,m` / `a.lmp,zz`
- **When** `applyIntent(index, intentRows)` is called
- **Then** it matches by file name (case-insensitive, with or without `.lmp`): `a` is `o`, and `b` is `''`
  (UV Speed). Warnings come back for the file not in the index (`c.lmp`) and for the unknown code (`zz`, which is
  ignored). The input is not mutated.
- Tier: unit
- Touches: scripts/lib/category.mjs (new `applyIntent`), test/unit/category.test.mjs
- Depends on: AC7

### AC17 — intent.csv drives views on update
- **Given** `data/<key>/intent.csv` saying `mydemo.lmp,m` for an unfinished long demo with intent `?`
- **When** `processDemos` writes the map
- **Then** index.csv and attempts.csv show `intended` `m`, the `m` view exists and its progress counts the attempt.
  Removing the line later restores `?`. intent.csv warnings are reported like AC15's. Nothing is replayed.
- Tier: unit
- Touches: scripts/lib/category-run.mjs, test/unit/category-run.test.mjs
- Depends on: AC16, AC12

### AC18 — Views recomputed without new demos
- **Given** a fully indexed map whose intent.csv changed since the last update
- **When** `processDemos([], { maps: ['strg/strg04'] })` runs
- **Then** index.csv, attempts.csv and every view's pb.json/progress.csv reflect the new intents, there are zero
  replays, and outcomes is empty. With nothing changed the data files are byte-identical.
- Tier: unit
- Touches: scripts/lib/category-run.mjs (`maps` option; write a map even without new rows), tests
- Depends on: AC17

### Batch 6: CLI (AC19 must be committed with the integration-test change to `update strg/strg04`)

### AC19 — `update <path>` reads the folder's direct .lmp files only
- **Given** a demo dir with `strg/strg04/{a.lmp, B.LMP, notes.txt}` and `strg/strg04/Success/strg04o/c.lmp`
- **When** `category.mjs update strg/strg04` (also `strg\strg04`, `strg/strg04/`) runs
- **Then** exactly `a.lmp` and `B.LMP` are processed (no subfolders, no name filter) and the map is refreshed (AC18).
  `resolveMap`, `mapDemos` and `splitName` are removed. Usage text and file header comments are updated.
- Tier: unit
- Touches: scripts/category.mjs, scripts/lib/category.mjs (removals; small pure `folderDemos(names)`),
  test/unit/category-cli.test.mjs, test/integration/category.test.mjs
- Depends on: AC18

### AC20 — `update` path errors
- **Given** `update strg04` (not a folder), `update ../x`, an absolute path, and a path to a file
- **When** the CLI runs
- **Then** each exits 1 with a clear message (e.g. `no demo folder strg04 under <demo dir> (update takes a path such as
  strg/strg04)`), and nothing is written.
- Tier: unit
- Touches: scripts/category.mjs, test/unit/category-cli.test.mjs
- Depends on: AC19

### AC21 — Real strg04 subset under the new rules
- **Given** the sandbox from BL11 AC18 with the five fixed demos in `strg/strg04/`, plus a copy of
  `strg04m-00079.lmp` in `strg/strg04/Success/strg04m/`
- **When** `add <00189>`, then `update strg/strg04` twice run with the fork
- **Then** the BL11 known answers still hold (00189 6:10.17, NEW PB strg04m, strg04; run folder
  `0610.17_strg04m-00189`). index.csv has no `number` column, has `wad`=`strg`/`map`=`MAP04`, and is ordered by
  `recorded`. The Success copy is never indexed. The second update changes nothing.
- Tier: integration
- Touches: test/integration/category.test.mjs
- Depends on: AC20

### Batch 7: migration and docs (each commits alone)

### AC22 — strg04 rebuilt with the new rules (one-off task, no new script)
- **Given** the current `data/strg/strg04/` (922 rows, 43 runs, views strg04/m/o/os; no notes.md, all tags empty)
- **When** index.csv, attempts.csv, runs/ and the views' analysis/ are moved to `output/` (map/ and category.json
  kept), `intent.csv` is whitelisted in .gitignore, and `node scripts/category.mjs update strg/strg04` runs
- **Then** run folder names are unchanged for every run still in the folder (they already are `<time>_<name>`; the
  only unnumbered files, `strg04.lmp`/`strg04m.lmp`/`strg04o.lmp`/`strg04os.lmp`, never finished, so no
  `-00000` folder exists). The strg04m PB is still 00189 at 6:10.17. Row and run counts are compared with the old data
  and any difference is explained (see the open question on the three `Success` demos).
- Tier: integration (manual check against known answers)
- Touches: data/strg/strg04/** (generated), .gitignore
- Depends on: AC21

### AC23 — Docs
- **Given** the new rules
- **When** docs are updated
- **Then** data-layout.html (map key = folder, no number, `wad`/`map` columns, `?` intent, intent.csv, ordering,
  mismatch flag, category.json check) and CLAUDE.md (pipeline step 3, `update strg/strg04`, current focus) are updated.
  data-layout is republished, BL12 is removed from backlog.html (republished), and CHANGELOG `[Unreleased]` cites BL12.
- Tier: — (docs; no tests)
- Touches: docs/data-layout.html, docs/backlog.html, CLAUDE.md, CHANGELOG.md
- Depends on: AC22

## Out of scope
- Triage's `number`/`category` columns in `scripts/demo.mjs` (not identity).
- Moving or renaming the user's demo files (never written to; see the open question).
- Category type modifiers (x, c, tu ...): still unknown intent.
- Exact any_monsters etc. (BL1).

## Risks
- Removing `number` breaks many BL11 tests at once → it is confined to AC6, and AC4+AC5 are committed together. Run
  the full unit suite before each commit.
- AC9 changes where Success demos land, and the BL11 integration test reads one from `Success/strg04o/` → that test's
  fixture is moved in the same commit.
- The rebuild loses data if run before the code is done → the old files are moved to `output/`, not deleted, and the
  counts are compared before committing.
- Lower-casing keys on a case-sensitive filesystem → data paths only. Demo paths are always read as found on disk.

## Open questions
- **The three Success demos are not copies.** `Success/strg04/strg04-0257.lmp` (2:57.86, current strg04 UV Speed PB),
  `Success/strg04o/strg04o-0141.lmp` and `Success/strg04os/strg04os-0148.lmp` (1:48.40, current strg04os PB) have no
  matching SHA1 in `strg/strg04/`. Only `strg04o-0137` duplicates `strg04o-00049`. With "no subfolders" the rebuild
  drops them, and both PBs change. Should the user move them into `strg/strg04/` before the rebuild? (They cannot be
  moved by the tools; the demo folder is never written.) Or should they be left out?
- An invalid category.json: compute the view with the default and warn (the plan's default), or skip that view
  entirely until it is fixed? Should either case make the exit code 1?
- Should run.json `intended` be rewritten when intent.csv changes it? The plan updates only index.csv and attempts.csv,
  since run.json is written at replay.
- Same file name with new content (AC7): is the plan's "report as an error, don't re-index" right, or should the row be
  replaced and the demo replayed?
- An unfinished demo with unknown intent prints `attempt ... (intended unknown: not counted)` regardless of length (no
  cutoff applies). OK?
- Mismatch message format, and whether `wad`/`map` in index.csv should be the registry id or the raw footer WAD name
  for unknown WADs (the plan uses the id as identified).

## Approval (user, 2026-11-29)
- Plan approved ("Yes").
- Success demos: the user asked to copy the three non-duplicate Success demos into the map folder with a new/missing
  number. Done 2026-11-29 (cp -p -n, original mtimes kept, nothing overwritten): strg04-0257 → strg04-00257.lmp,
  strg04os-0148 → strg04os-00148.lmp, strg04o-0141 → strg04o-00141.lmp. The AC22 rebuild keeps both PBs.
- Open questions answered as recommended: invalid category.json → warn and use the default for that view, exit 0;
  intent.csv changes also update run.json `intended`; same name with new content → error, row left alone; unknown-intent
  attempts always reported "not counted"; unknown WAD → index `wad` holds the footer WAD name (registry id when known).
  User note on 5: the tool/launcher will eventually register WADs before the first run (BW1).
