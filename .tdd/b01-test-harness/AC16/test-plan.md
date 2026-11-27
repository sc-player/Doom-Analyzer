# AC16 test plan: opt-in slow batch check and coverage report

Builds on AC14/AC15 (`test/helpers/paths.mjs`, `test/helpers/sandbox.mjs`). Planned 2026-11-27.

## What I checked (read-only, 2026-11-27)

- **The old results.** `output/strg04m-playback.csv` (untracked, 2026-11-26 04:46) has 67 rows in the
  playback columns `file,finished,map,time,timeTics,kills,items,secrets,category,message`, 22 of them
  finished. The 67 files are exactly the strg04m demos with at least 8,406 triage tics in
  `output/strg04m-triage.csv` (708 demos then): the 67th longest is `strg04m-00632` (8,406), the 68th
  is `strg04m-00351` (8,333). `data/strg/strg04/strg04m/runs/` has 22 `run.json` files, one per
  finished run.
- **The demo folder today.** It holds 713 `strg04m-*.lmp` files (it grows). No demo outside the 67 has
  8,406 tics or more. All 67 exist. None of the 67, and in fact none of the 713, has a renamed WAD
  (`sod.wad` / `mscp.wad`) in its footer (`excludedFooterWad`).
- **Fresh batch with the fork.** I ran
  `DRA_DATA_DIR=<scratch>/data node scripts/demo.mjs playback <the 67 paths> --jobs 8 --csv <scratch>/fork-playback.csv`
  with the default exe (the fork `dsda-doom/build/Release/dsda-doom.exe`) and a scratch data dir that
  holds a copy of `data/wads.json`. Results:
  - It took 12.8 s and exited 0. Stdout started `67 demos in 12.7s with 8 jobs: 22 finished, 0 errors`.
  - The CSV is **byte-identical** to `output/strg04m-playback.csv`. Both use LF line endings.
  - All 22 finished rows agree with the matching `runs/*/run.json` on time, timeTics, K/I/S and category.
  - `snapshotUserDsda([userDsdaDir, forkDir])` was the same before and after.
  - **No differences between the old results and the fork.** The 45 unfinished rows have
    `finished=false`, empty map/time/K/I/S, and `category=UV Speed`. The category comes from
    `analysis.txt`, which the fork also writes for unfinished demos.
  - The fresh CSV is kept at
    `C:\Users\phili\AppData\Local\Temp\claude\4c9a46ba044311b1\959dbfa1-2453-4736-bcea-48c2e7a63b0b\scratchpad\fork-playback.csv`.
- **Coverage flags (Node v24.19.0).** `node --help` lists `--experimental-test-coverage`,
  `--test-coverage-include=`, `--test-coverage-exclude=` and the threshold flags
  `--test-coverage-lines|branches|functions=`. I ran
  `node --test --experimental-test-coverage --test-coverage-include="scripts/**" "test/unit/**/*.test.mjs"`:
  - It took 2.3 s and exited 0.
  - It printed `start of coverage report` … `end of coverage report`, with only `scripts/` files.
    Overall: lines 98.54 %, branches 92.00 %, funcs 92.70 %.
  - The spawned CLI children (`scripts/demo.mjs`, `scripts/prepare-map.mjs`) are counted, because
    they inherit `NODE_V8_COVERAGE`.
  - `git status` stayed clean.

## Decisions

- **D1: the baseline is a copy of the fork's batch CSV.** It goes in
  `test/fixtures/strg04m-playback-baseline.csv`, byte-for-byte the scratch `fork-playback.csv`
  above (identical to `output/strg04m-playback.csv`). It has the same 10 playback columns and 67 rows,
  sorted by file. `test/fixtures/** -text` is already in `.gitattributes`, so the LF line endings stay.
  The demo set is the baseline's `file` column, so it is fixed by name. The test never globs the folder.
- **D2: no update script and no `--update` flag.** `node --test` would treat `--update` as a node
  option, and an env flag would make a test write a tracked file. Instead, when the comparison fails,
  the test writes the fresh CSV to `output/test-slow/strg04m-playback.csv` (untracked scratch). The
  failure message names that file and says: "if the change is intended, copy it over
  test/fixtures/strg04m-playback-baseline.csv". To regenerate, run `npm run test:slow` and copy the
  file. That costs one `writeFileSync` and nothing new to maintain.
- **D3: if any file is missing, the whole batch skips.** That means the exe, DOOM2.WAD, STRG.wad, or
  any of the 67 demos. One `t.skip` names everything that is missing. A partial batch would compare a
  different set, so it is not run.
- **D4: refuse the user build**, as in AC14/AC15 D7. If `p.exe` is inside `userDsdaDir`, `before`
  returns early and the replay tests skip with `refusing to replay with the user build: <exe>`. The
  regression test that the exe is the fork already exists in AC14, so it is not repeated here.
- **D5: the slow tier lives in `test/slow/`.** Script:
  `"test:slow": "node --test \"test/slow/**/*.test.mjs\""`. The existing harness tests already
  assert the exact glob lists of `test`, `test:integration` and `test:all`, so leaving `test/slow`
  out of them is enforced already (see "Not new").
- **D6: coverage is limited to production code with `--test-coverage-include="scripts/**"`.** It
  works the same as excluding `test/**`, and it also keeps anything else out (the submodule, temp
  files). Script:
  `"coverage": "node --test --experimental-test-coverage --test-coverage-include=\"scripts/**\" \"test/unit/**/*.test.mjs\""`.
  It uses no `--test-coverage-lines|branches|functions` flags, so it is report-only (the threshold is
  a follow-up).
- **D7: jobs.** Run `--jobs` `String(Math.max(1, Math.min(8, cpus().length - 1)))`. That takes about
  13 s on this machine (20 cores). The spawn timeout is 600 s.

## Files

- **Extend `test/unit/harness.test.mjs`** (unit tier):
  - add tests H1 and H2
  - add `'test:slow'` and `'coverage'` to the name list in the existing
    `test globs are double-quoted so they work under cmd.exe` test
- **New `test/slow/playback-batch.test.mjs`**: tests S1 to S4, in one `describe`, with one `before`
  that runs the batch once.
- **New fixture `test/fixtures/strg04m-playback-baseline.csv`**: copy the scratch file from D1.
- **`package.json`**: add the `test:slow` and `coverage` scripts.
- **Reused:**
  - from `paths.mjs`: `realPaths`, `realSandboxSpec`, `skipUnless`, `need`, `snapshotUserDsda`,
    `excludedFooterWad`
  - from `sandbox.mjs`: `makeSandbox`
  - from `scripts/lib/demo.mjs`: `parseCsv`
  - the local `cli(sb, args)` spawn helper, copied from `test/integration/playback.test.mjs`, with a
    600 s timeout
- No new helpers.
- **Docs (code planner):** the CLAUDE.md Testing section should list `npm run test:slow`. Also add
  a CHANGELOG entry.

## Shared setup (`describe('slow: batch playback of the 67 baseline strg04m demos with the fork')`)

At describe time:
1. `p = realPaths()`.
2. `baseline = parseCsv(readFileSync(BASELINE, 'utf8'))`. BASELINE is `test/fixtures/strg04m-playback-baseline.csv`, resolved via `import.meta.url`.
3. `demos = baseline.map(r => p.demo(r.file))`.
4. `needed = need({ exe: p.exe, iwad: p.wad('DOOM2.WAD'), pwad: p.wad('STRG.wad'), demos })`.

`before`:
1. Apply the refusal (D4).
2. If `skipUnless({ skip() {} }, needed)` is false, return.
3. Take `snapBefore` over `[p.userDsdaDir, dirname(p.exe)]`.
4. `sb = makeSandbox(realSandboxSpec())`.
5. Run `res = cli(sb, ['playback', ...demos, '--jobs', JOBS, '--csv', join(sb.root, 'pb.csv')])`.
6. Take `snapAfter`.
7. Read `pb.csv`: `csvText`, then `rows` = parseCsv. Use try/catch; on failure, `rows = []`.

`after` runs `sb?.cleanup()`. `ready(t)` works as in AC14.

## Cases

| # | Test name | Setup | Action | Assertion |
|---|---|---|---|---|
| H1 | `npm run test:slow runs only the slow tier` | read package.json | `scripts['test:slow']` | starts with `node --test`, and `globsOf(s)` deep-equals `['test/slow/**/*.test.mjs']` |
| H2 | `npm run coverage reports unit-tier coverage of scripts/ without a threshold` | read package.json | `scripts.coverage` | starts with `node --test`. Contains `--experimental-test-coverage` and `--test-coverage-include="scripts/**"`. `globsOf(s)` deep-equals `['scripts/**', 'test/unit/**/*.test.mjs']`. Does not match `/--test-coverage-(lines\|branches\|functions)/` |
| H0 (extended) | `test globs are double-quoted so they work under cmd.exe` | as today | loop also covers `test:slow` and `coverage` | as today: the script exists, has no single quotes and no unquoted `*` |
| S1 | `the slow baseline lists 67 strg04m demos by name, 22 of them finished` | baseline only (never skips) | inspect `baseline` | 67 rows. Files are unique and all match `/^strg04m-\d{5}\.lmp$/`. Columns equal the playback columns in order (header line equals `file,finished,map,time,timeTics,kills,items,secrets,category,message`). 22 rows have `finished === 'true'`. The 189 row has time `6:10.17` (an anchor tied to the known answer) |
| S2 | `the slow baseline contains no renamed-WAD demos` | `skipUnless(t, need({ demos }))` | `excludedFooterWad(readFileSync(d))` for each demo | every result is `null`. On failure the message lists `file: wad` pairs |
| S3 | `batch playback of the 67 baseline strg04m demos with the fork matches the baseline` | shared, `ready(t)` | compare `rows` with `baseline` | `res.code === 0` (msg: stderr). Stdout contains `67 demos in` and `22 finished, 0 errors`. `rows.map(r => r.file)` equals the baseline files. For each file the row deep-equals the baseline row (all 10 columns: finished, time, timeTics, K/I/S, category, message ''). If anything differs: first write `csvText` to `<repo>/output/test-slow/strg04m-playback.csv` (mkdir -p), then fail with a message listing up to 10 `file: expected <time/K/I/S/cat> got <...>` lines and the D2 copy hint |
| S4 | `batch playback never writes the user's dsda-doom config or data, nor the fork's` | shared, `ready(t)` | compare snapshots | `Object.keys(snapBefore).length > 1` and `assert.deepEqual(snapAfter, snapBefore)` |

That makes 2 new unit tests plus 1 extended unit test, and 4 slow tests (one batch replay, about 13 s).

## Expected RED

- **H1:** `scripts["test:slow"]` is undefined, so `s = ''`. Assertion: `scripts["test:slow"] should start with "node --test"`.
- **H2:** `scripts.coverage` is undefined. The same "should start with" assertion fails.
- **H0 (extended):** `scripts["test:slow"] missing` (expected string, got undefined).
- **S1 to S4:** `test/slow/` does not exist, so `npm run test:slow` fails as a missing script, or runs
  0 tests. Once the test file exists and the fixture is missing, S1 to S4 fail at module load with
  `ENOENT ... strg04m-playback-baseline.csv` (describe-time read). Once the fixture is in place, all
  four pass: they characterise the fork's current behaviour. The test writer proves that each one can
  fail by breaking it on purpose, then restores it. Never touch the fork, the user's folder or `data/`:
  - **S1:** expect 23 finished. Result: `expected 23, got 22`.
  - **S2:** add `'strg.wad'` to the excluded list locally in the test. All 67 then fail, and the message names them.
  - **S3:** edit one baseline value in a temp copy (for example, 189's time set to `6:10.18`) and
    point BASELINE at it. Result: the 189 diff line is listed, and `output/test-slow/strg04m-playback.csv`
    is written. Separately, drop one row from the copy: the file-list comparison fails.
  - **S4:** change one mtime in `snapBefore`. deepEqual fails.
- **Skip path:** `DRA_DEMO_DIR=<empty scratch dir> npm run test:slow`:
  - S2, S3 and S4 skip with `missing demo strg04m-00009.lmp: …, …` (all 67 named).
  - S1 passes.
  - With `DRA_DSDA_EXE=C:\nope.exe`, S3 and S4 skip naming the exe.
  - With `DRA_DSDA_EXE` pointing at the user's exe, S3 and S4 skip with the refusal, and nothing is replayed.
- **Not in the other tiers:** `npm run test:all` output contains no test name starting `batch playback`.
- **Coverage:** `npm run coverage` exits 0 and prints `start of coverage report`. No row starts with
  `test` or `helpers`. There is no "coverage threshold" error. Check this manually: running coverage
  from inside the unit tier would recurse.

## Interfaces assumed

- **`package.json` scripts:**
  - `test:slow` = `node --test "test/slow/**/*.test.mjs"`
  - `coverage` = `node --test --experimental-test-coverage --test-coverage-include="scripts/**" "test/unit/**/*.test.mjs"`
  - `test`, `test:integration` and `test:all` are unchanged.
- **Fixture `test/fixtures/strg04m-playback-baseline.csv`:** the header plus 67 rows in the
  `PLAYBACK_COLS` order, LF line endings, as written by `demo.mjs playback --csv`.
- **Existing CLI:** `node scripts/demo.mjs playback <paths>... --jobs N --csv <out>`.
  - Stdout: `<n> demos in <s>s with <j> jobs: <f> finished, <e> errors`.
  - It sandboxes `-config/-data/-save` per replay.
- **Existing helpers:** `paths.mjs`, `sandbox.mjs` and `parseCsv`, used as they stand. No new production code.

## Not new (already enforced)

- The `test` / `test:integration` / `test:all` exclusion of `test/slow` is covered by the existing harness
  tests, which deep-equal each script's glob list. A separate "not included" test would pass before
  any code exists, so it is not added.

## Ambiguities

- "The 67 longest" describes how the set was picked on 2026-11-26. The set is now fixed by name (the
  folder has 713 demos, and none of the newer ones is longer). The baseline does not record the
  8,406-tic threshold.
- "Same 22 finished runs and times" is read strictly: every column of all 67 rows must match,
  including the unfinished rows' `UV Speed` category. A deliberate fork change that alters
  `analysis.txt` for unfinished demos would need a baseline refresh (D2).
- "Partly with the user's build before R1": the old CSV and the fork's output are byte-identical, so
  the provenance makes no difference.

## Decisions at approval (orchestrator, fast mode, 2026-11-26)
All decisions as proposed. The package.json scripts, CLAUDE.md and CHANGELOG are the code step.
