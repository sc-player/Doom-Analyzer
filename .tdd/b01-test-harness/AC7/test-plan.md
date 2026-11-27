# AC7 test plan: `scripts/demo.mjs` subcommands against the sandbox

Mostly characterisation of the CLI as it is today, run as child processes. Three RED tests cover
bugs I reproduced by hand (2026-11-26, Node 24.19):

- **CSV with 0 rows is not written.** `writeCsv` returns early when there are no rows, so
  `triage <folder> --filter <nothing matches> --csv out.csv` leaves an old `out.csv` from an
  earlier run in place. That stale file looks like the current result. Exit is 0 and stdout
  says `0 demos, 0 errors`.
- **A non-numeric `--min-tics` silently drops every demo.** `Number('abc')` is NaN and
  `tics >= NaN` is false, so the run prints `0 demos ... 0 finished, 0 errors` and exits 0.
- **A non-numeric `--jobs` silently skips every demo.** `mapPool` starts `Array.from({length: NaN})`
  = 0 workers, so it returns sparse holes. The run prints `1 demos in 0.0s with NaN jobs: 0 finished, 0 errors`
  and exits 0, even for a demo that should report an error.

## Files
- **New:** `test/unit/demo-cli.test.mjs`
- **Reused:** `test/helpers/sandbox.mjs` (`withSandbox`), `test/helpers/build-demo.mjs`
  (`buildDemo` with `footer: { cmdline }`), `test/helpers/fake-dsda.mjs` (the stub),
  `test/fixtures/levelstat-189.txt` and `analysis-189.txt`, and `parseCsv` from `scripts/lib/demo.mjs`
  for reading the CSVs.
- No new shared helpers. These go in the test file:
  - `DEMO_CLI = fileURLToPath(new URL('../../scripts/demo.mjs', import.meta.url))`,
    `FAKE = fileURLToPath(new URL('../helpers/fake-dsda.mjs', import.meta.url))`
  - `scenario(sb, obj)`: writes `sb.root/fake-dsda/scenario.json` as `{ argsFile: sb.root/fake-dsda/args.json, ...obj }`
    and returns `{ scenarioPath, argsFile }`. It does not change `process.env`.
  - `cli(sb, args, extraEnv = {})`: runs `spawnSync(process.execPath, [DEMO_CLI, ...args], { cwd: sb.root,
    env: { ...process.env, ...sb.env, ...extraEnv }, encoding: 'utf8', timeout: 20000 })` and returns
    `{ code: status, stdout, stderr }`. Pass the scenario as `extraEnv.DRA_FAKE_DSDA_SCENARIO`. Do not
    set it in `process.env`.
  - `demo(cmdline, tics)`: `buildDemo({ map: 4, tics, footer: { cmdline } })`
- All paths given on the command line are absolute and inside `sb.root`. `cwd` is `sb.root`. The
  real dsda-doom is never launched: the sandbox defaults both exes to a missing file, and only
  `DRA_DSDA_EXE` / `DRA_TRACE_EXE` = `FAKE` are set per test.
- **Parallel replays:** the stub scenario is one file per test, shared by every replay in that test.
  Every playback test that has more than one demo passes `--jobs 1`, and all its demos expect the
  same stub output. Tests that read `argsFile` replay exactly one demo.

## Cases

Standard WAD set for the playback and trace tests (`sbWith`): `wads: { 'DOOM2.WAD': '', 'Map.wad': '' }`. The
standard footer cmdline is `-iwad "DOOM2.WAD" -file "map.wad"`. The finished stub scenario is
`{ files: { 'levelstat.txt': LEVELSTAT, 'analysis.txt': ANALYSIS } }`.

| # | Test name | Setup | Action | Assertion |
|---|-----------|-------|--------|-----------|
| T1 | `triage prints the demo and error count and writes the triage CSV` | Sandbox `demos/`: `strg04m-00189.lmp` = `demo('-iwad "DOOM2.WAD" -file "STRG.wad"', 30)`, `strg04-00257.lmp` = same with 20 tics, `kditd-01367.lmp` = `Buffer.from([99, 0, 0, 0])` (unsupported version) | `triage <demos> --csv <root>/out/triage.csv` | exit 0. stdout has a line `3 demos, 1 errors`. The CSV header is exactly `file,number,bytes,recorded,format,version,skill,map,category,wad,players,tics,time,port,cmdline,features,error`. There are 3 rows sorted by path (kditd, strg04-, strg04m-). The strg04m row has number `189`, map `MAP04`, category `m`, wad `strg`, tics `30`, skill `UV`, bytes = buffer length, and `recorded` matches an ISO timestamp. The strg04 row has category `''`. The kditd row has category `?`, number `1367`, and error `unsupported demo version 99`. |
| T2 | `triage applies --filter to folder entries` | `demos/`: `strg04m-00001.lmp`, `STRG04M-00002.LMP`, `other-00003.lmp` (all valid demos), `notes.txt` | `triage <demos> --filter "strg04m-*.lmp" --csv <csv>` | stdout `2 demos, 0 errors`. The CSV `file` column is `['STRG04M-00002.LMP', 'strg04m-00001.lmp']`, sorted by path, and the match is case-insensitive. |
| T3 | `regression: triage with no matching demos still writes the CSV, replacing an old one` | `demos/a-00001.lmp`. Pre-write `<csv>` = `stale\n` | `triage <demos> --filter "zzz*.lmp" --csv <csv>` | exit 0. stdout `0 demos, 0 errors`. The `<csv>` content equals the triage header line + `\n`. |
| T4 | `playback --min-tics skips demos shorter than the limit and keeps those at it` | sbWith plus `dsdaExe: FAKE`. `demos/`: `r-00099.lmp` (99 tics), `r-00100.lmp` (100), `r-00101.lmp` (101), all with the standard cmdline. Finished scenario | `playback <demos> --min-tics 100 --jobs 1 --csv <csv>` | exit 0. stdout starts with `2 demos in` and contains `2 finished, 0 errors`. The CSV `file` column is `['r-00100.lmp', 'r-00101.lmp']`. stdout has a line containing `r-00100.lmp`, `6:10.17`, `K 224/224` and `UV Max`. |
| T5 | `playback finds WADs in data/<wad>/wads before the configured wads dir` | sbWith plus `data: { 'strg/wads/STRG.wad': '' }`, `wads: { 'DOOM2.WAD': '', 'STRG.wad': '' }`, and `dsdaExe: FAKE`. One demo `s-00001.lmp` with cmdline `-iwad "DOOM2.WAD" -file "STRG.wad"`. Finished scenario | `playback <demo file>` | exit 0 and `1 finished`. From `argsFile`, the value after `-file` is inside `sb.paths.data` (`data/strg/wads/STRG.wad`). The value after `-iwad` is inside `sb.paths.wads`, because nothing in data has it and the run falls back to the configured dir. |
| T6 | `playback reports finished runs and errors per demo` | sbWith plus `dsdaExe: FAKE`. `good-00001.lmp` (standard cmdline) and `bad-00002.lmp` (cmdline `-iwad "DOOM2.WAD" -file "missing.wad"`). Finished scenario | `playback <demos> --jobs 1` | exit 0. stdout contains `2 demos`, `1 finished, 1 errors`, a finished line for `good-00001.lmp` with `6:10.17`, and a line `  ! bad-00002.lmp: WAD not found: missing.wad` (prefix match, because the dirs listed after it vary). |
| T7 | `regression: playback rejects a non-numeric --min-tics instead of skipping every demo` | sbWith plus `dsdaExe: FAKE`. One standard demo. Finished scenario | `playback <demos> --min-tics abc` | exit 1. stderr matches `/--min-tics/` and `/abc/`. `argsFile` does not exist. |
| T8 | `regression: playback rejects a non-numeric --jobs instead of replaying nothing` | Same as T7 | `playback <demos> --jobs abc` | exit 1. stderr matches `/--jobs/` and `/abc/`. `argsFile` does not exist. |
| T9 | `trace writes the trace CSV via the configured trace exe` | sbWith with `traceExe: FAKE` (dsdaExe stays the missing default). One standard demo. Scenario files levelstat, analysis and `'trace.csv': 'tic,x\n0,1\n'` | `trace <demo> --out <root>/out/sub/t.csv` (the dir does not exist yet) | exit 0. `<out>` content is `tic,x\n0,1\n`. stdout contains `finished 6:10.17` and `trace → <out>`. In `argsFile`, the value after `-trace` is `trace.csv`. |
| T10 | `trace fails with a clear message when the trace exe is missing` | Default sandbox (traceExe = missing file). One standard demo | `trace <demo> --out <root>/t.csv` | exit 1. stderr contains `trace build not found: ` + `sb.env.DRA_TRACE_EXE`. `<out>` does not exist. |
| T11 | `trace exits non-zero when the exe writes no trace` | Same as T9, but the scenario has only levelstat and analysis | `trace <demo> --out <out>` | exit 1. stdout contains `! no trace written (is this the trace build?)`. `<out>` does not exist. |
| T12 | `an unknown or missing subcommand prints usage with exit code 2` | Default sandbox | `cli(sb, ['frobnicate'])` and `cli(sb, [])` | both exit 2. stderr matches the regex in the note below. stdout is `''`. |

Note for T12: the stderr regex is `/usage: node scripts\/demo\.mjs <triage\|playback\|trace>/`.

12 tests, each spawning 1 to 3 Node processes. Expect about 1 to 2 s for the file, which runs in parallel
with the other unit files.

## Expected RED
- **T1, T2, T4, T5, T6, T9, T10, T11, T12: pass today (characterisation).** I checked each
  against the code: `TRIAGE_COLS`, `demoPaths` (filter is case-insensitive, entries sorted),
  `demoCategory ?? '?'`, the `>= min` filter, `wadDirs()` putting data dirs first,
  `resolveWad`'s message, the trace exe check, the `r.message → exitCode 1` path, and the usage
  branch. To confirm each one can fail, the test writer should temporarily break the matching line
  (for example `>` instead of `>=`, or swap the order in `wadDirs`) and watch it go RED.
- **T3: RED.** Assertion failure. Expected the content to be the header line, got `stale\n`, because
  `writeCsv` returns early when `!rows.length`.
- **T7: RED.** Assertion failure on the exit code. Expected 1, got 0. Today stdout says
  `0 demos ... 0 finished, 0 errors`. The `argsFile` assertion passes either way.
- **T8: RED.** Assertion failure on the exit code. Expected 1, got 0. Today stdout says
  `1 demos in 0.0s with NaN jobs: 0 finished, 0 errors`.

## Interfaces assumed (contract for the code planner)
These are all existing CLI behaviour, except the three changes marked NEW.
- `node scripts/demo.mjs triage <folder|file>... [--filter glob] [--csv path]`:
  - stdout line `<n> demos, <e> errors`
  - CSV columns are exactly `TRIAGE_COLS`, in the order above
  - category is `''` for UV-Speed and `?` for unknown
- **NEW, from T3:** when `--csv` is given, the CSV is always written, even with 0 rows (header line only).
  This applies to triage and playback alike, through the shared `writeCsv`.
- `playback <demo|folder>... [--filter] [--min-tics N] [--jobs N] [--csv]`:
  - summary on stdout: `<n> demos in <s>s with <j> jobs: <f> finished, <e> errors`
  - one finished line per run, showing time, `K`, `I`, `S` and category
  - one line per error: `  ! <file>: <message>`
  - exit 0 even when some demos error
- **NEW, from T7/T8:** `--min-tics` must be a non-negative integer and `--jobs` a positive integer.
  Otherwise the command writes a message naming the option and the value to stderr and exits 1,
  before any replay starts. Suggested messages: `--min-tics must be a non-negative integer, got 'abc'`
  and `--jobs must be a positive integer, got 'abc'`.
- WAD search order: every `<DRA_DATA_DIR>/<wad>/wads`, then `DRA_WAD_DIR`.
- `trace <demo> --out <path>`:
  - uses `DRA_TRACE_EXE`, never `DRA_DSDA_EXE`
  - creates the `--out` parent dir
  - success prints `trace → <out>`
  - a missing exe gives stderr `trace build not found: <exe>` and exit 1
  - an exe that writes no `trace.csv` gives `! no trace written (is this the trace build?)` and exit 1
- Unknown or missing subcommand: usage on stderr, exit 2.
- A `.mjs` exe runs under `process.execPath` (from AC6). The stub's scenario comes from the
  child env `DRA_FAKE_DSDA_SCENARIO`.

## Ambiguities / noted, not tested here
- **0-row CSV (T3) is a behaviour change.** If the user prefers "no CSV when nothing matched", T3
  should instead check that an existing file is deleted, or T3 should be dropped.
- **`--min-tics 0`** is valid. Negative values are rejected by the NEW contract, but there is no test
  for them. Decide whether `--jobs 0` should keep clamping to 1 (today's behaviour) or be rejected.
  The contract above says reject, but no test pins it.
- **Unknown options crash.** `parseArgs` runs at module top level, so an unknown option (for example
  `frobnicate --zzz`, or `triage x --bogus`) throws an uncaught `ERR_PARSE_ARGS_UNKNOWN_OPTION` stack
  trace with exit 1, before the usage branch runs. The AC only covers unknown subcommands. Candidate
  follow-up.
- **`triage` ignores `--min-tics`.** The header comment (line 4) advertises it for triage, but triage
  never uses it. Either drop it from the comment or implement it. Not part of this AC.
- **Playback exit code.** Playback exits 0 when some demos error (T6 pins this). Confirm that this is the
  intended batch behaviour.

## Decisions at approval (orchestrator, fast mode; user can override)
- T3: with --csv, always write the CSV (header only when 0 rows), triage and playback.
- --jobs 0 is rejected like other non-positive values (add it to T8's cases).
- Playback exits 0 when some demos error (T6 stays as is): batch behaviour, errors are listed.
- **T13 (new, RED):** an unknown option (e.g. `triage <dir> --bogus`) prints a one-line message naming the option
  on stderr (no stack trace) and exits 2. Today: uncaught ERR_PARSE_ARGS_UNKNOWN_OPTION, exit 1.
- Fix the header comment of scripts/demo.mjs: --min-tics applies to playback only.
