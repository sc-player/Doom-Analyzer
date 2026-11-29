# AC17-AC18 test plan: migration of an old per-category folder; integration test at the map level

Covers AC17 (one-off `scripts/migrate-map-index.mjs`) and AC18 (rewrite of `test/integration/category.test.mjs`).
Built on the AC6-AC16 contract (`.tdd/bl11-map-index/AC6/test-plan.md`, `.tdd/bl11-map-index/AC13/test-plan.md`) and
feature-plan "Approval" (unnumbered stem = `<name>-00000`; UV Speed view folder `strg/strg04/strg04/`; report line
`NEW PB: strg04m, strg04`).

## Interface assumed (contract for the code planner) - AC17

`node scripts/migrate-map-index.mjs <map dir>` (absolute or cwd-relative path of `<data>/<wad>/<mapFolder>/`).
- Old category folder = a direct subfolder of the map dir holding `index.csv` (B-15 columns: `number, source, sha1,
  recorded, tics, finished, time, timeTics, kills, items, secrets, category, error`) and/or `runs/`.
- Each `runs/<mmss.cc>_<nnnnn>/` is matched to the old index row by number (`Number(nnnnn) === Number(row.number)`);
  stem = base name of the row's `source`, `.lmp` stripped, lower case, an unnumbered name (no `-`) -> `<name>-00000`
  (same rule as `runFolderName`). Target `<map dir>/runs/<mmss.cc>_<stem>/`. The whole folder moves (every file, as
  bytes: demo.lmp, trace.csv, notes.md, run.json). run.json may be rewritten but keeps `tags`, user keys, `source`,
  `number`, `sha1`, `time`.
- After the moves the old `index.csv`, `attempts/` and `analysis/` are removed; `category.json` stays; an empty old
  `runs/` may be removed (tests only look at files).
- A run folder with no matching index row: named in the output (stdout or stderr), left in place with its files,
  exit 1; the other runs are still migrated.
- Nothing to migrate (second run): exit 0, no file created, changed or removed.
- No map dir argument: usage text (matches /usage/i) on stderr, exit 1.

## Files
- `test/unit/migrate-map-index.test.mjs` (new). Uses `makeSandbox` (`test/helpers/sandbox.mjs`) data files, spawns
  `node scripts/migrate-map-index.mjs <abs map dir>` with `spawnSync`.
- `test/integration/category.test.mjs` (rewritten for the map level).

## Cases - AC17 (describe 'migrate-map-index.mjs (BL11 AC17)')
Fixture `oldLayout(t)`: `data/strg/strg04/strg04m/` with category.json (B-15 text), index.csv (rows 2 unfinished,
79 source `strg/strg04/STRG04M-00079.LMP`, 0 source `strg/strg04/strg04m.lmp`, 189 `strg/strg04/strg04m-00189.lmp`),
attempts/attempts.csv, analysis/{pb.json, progress.csv}, runs/0610.17_00189/ (run.json tags `['best','route-b']` +
user key `comment`, notes.md, demo.lmp, trace.csv), runs/0630.60_00079/ (run.json, demo.lmp, trace.csv),
runs/0700.00_00000/ (run.json, demo.lmp, trace.csv). Also `data/strg/strg04/map/notes.txt` (unrelated, untouched).

| # | Test | Assertion |
|---|---|---|
| 1 | moves every run folder to <map>/runs/<mmss.cc>_<file stem> with all its files | exit 0; `readdirSync(<map>/runs)` = `['0610.17_strg04m-00189','0630.60_strg04m-00079','0700.00_strg04m-00000']`; every file byte-equal to the original (demo.lmp, trace.csv, notes.md) |
| 2 | keeps run.json tags, user keys and notes | 189 run.json `tags` = `['best','route-b']`, `comment` kept, `source`/`number`/`sha1`/`time` kept; notes.md byte-equal |
| 3 | removes old index.csv, attempts/ and analysis/, keeps category.json | files under strg04m/ = `['category.json']` (byte-equal); `map/notes.txt` unchanged |
| 4 | migrates every old category folder of the map | second folder `strg04os/` (index row 7, runs/0700.00_00007) -> `<map>/runs/0700.00_strg04os-00007`; both category.json kept |
| 5 | a second run changes nothing | second run exit 0; tree snapshot (path -> size, mtime, content hash) equal to after the first |
| 6 | a run folder without an index row is reported, left in place, exit 1 | extra runs/0500.00_00300 (run.json without source); others migrated; orphan folder and files still in strg04m/runs/; output names `0500.00_00300`; exit 1 |
| 7 | no map dir: usage, exit 1, nothing written | stderr /usage/i, exit 1, data tree unchanged |

Expected RED: the script does not exist; node exits 1 with "Cannot find module ...migrate-map-index.mjs". Each case
fails on its first assertion (exit code 0 expected, or the migrated runs folder missing / usage text missing). Case 6
checks the migrated runs before the exit code so a missing script cannot pass it.

## Cases - AC18 (describe 'category.mjs on a real strg04 subset at the map level (BL11 AC18)')
Sandbox (data dir with a copy of wads.json, own demo dir) with copies (mtime kept) of
`strg/strg04/strg04m-{00189,00079,00100,00002}.lmp` and `strg/strg04/Success/strg04o/strg04o-0137.lmp` (fixed;
exists in the user folder). Fork exe only (refuse when an exe is inside the user's dsda-doom folder). Steps:
`add <copy of 00189>`, `update strg04`, `update strg04`, `update strg04m` (`--jobs 2`).

| # | Test | Assertion |
|---|---|---|
| 1 | add writes runs/0610.17_strg04m-00189 and both pb.json, reports NEW PB: strg04m, strg04 | exit 0; stdout `['strg04m-00189.lmp  finished 6:10.17  NEW PB: strg04m, strg04']`; runs = `['0610.17_strg04m-00189']`; strg04m/ and strg04/ analysis/pb.json `pb` = `runs/0610.17_strg04m-00189` |
| 2 | first update indexes all five demos into strg/strg04/index.csv | exit 0; 5 stdout lines incl. `strg04m-00189.lmp  already indexed`; index `file` set = the five names |
| 3 | 00189 row: satisfied m, category UV Max, 6:10.17 | row values |
| 4 | runs include 0610.17_strg04m-00189 and a strg04o-0137 run | runs list |
| 5 | strg04m and strg04 (UV Speed) pb.json point at 00189; strg04o view exists | pb.json, strg04o/category.json + pb.json |
| 6 | attempts.csv holds 00002 and 00100 | `file` column of strg/strg04/attempts.csv |
| 7 | second update strg04 and update strg04m write nothing | exit 0; every line `already indexed`; data snapshots equal |
| 8 | user folder, sources, repo data/ untouched | snapshotUserDsda, source stats, repo data/ snapshot |
| 9 | regression: fork exe, never the user's build | as before |

Expected: AC18 runs against built code (AC13-AC16), so it should PASS (no RED); skipped when the real files are
missing.
