# Test plan — AC20-AC21 (CLI `scripts/category.mjs add | update`)

Batch 4 of B-15 (fast mode, one commit). One new test file covers both ACs. The CLI runs as a child process
(`spawnSync(process.execPath, [CLI, ...args])`) against a sandbox (`test/helpers/sandbox.mjs`), with the fake
dsda (`test/helpers/fake-dsda.mjs`) as `DRA_TRACE_EXE`, exactly like `test/unit/demo-cli.test.mjs`. The real
dsda-doom is never launched: `DRA_DSDA_EXE` stays at the sandbox's missing exe.
Test command: `npm test` (single file: `node --test test/unit/category-cli.test.mjs`). Baseline: 507 pass, 0 fail.

The CLI is thin: everything about indexing, replays, run folders, PB and progress is already tested in-process
(`category-run.test.mjs`, AC13-AC19). These tests only cover what the CLI adds: argument parsing, the demo list
for `update`, the category.json lookup/default, `traceBuild`, stdout report lines and the exit code. Assertions
on written files are limited to what proves the right demos were passed with the right options.

## Files
- **Create** `test/unit/category-cli.test.mjs` with two `describe`s: `scripts/category.mjs add (AC20)` and
  `scripts/category.mjs update (AC21)`.
- **No helper changes.** `fake-dsda.mjs` already has `byDemo`, `argsDir`, `delayMs`. Local helpers at the top of
  the file (copied in spirit from `category-run.test.mjs` / `demo-cli.test.mjs`; not shared, both are small):
  - `CLI = fileURLToPath(new URL('../../scripts/category.mjs', import.meta.url))`,
    `FAKE = fileURLToPath(new URL('../helpers/fake-dsda.mjs', import.meta.url))`,
    `REPO = fileURLToPath(new URL('../..', import.meta.url))`.
  - `T_OLD = Date.parse('2026-11-20T12:00:00.000Z')`: every demo's mtime (well over 60 s before the real clock,
    so still-recording never triggers; all demos have end markers anyway).
  - `CMD = '-iwad "DOOM2.WAD" -file "STRG.wad" '`;
    `demoBuf({ tics = 400 } = {})` → `buildDemo({ version: 109, skill: 3, episode: 1, map: 4, tics, marker: true, footer: { cmdline: CMD } })`.
    Different demos must have different bytes (different SHA1), so each demo gets a distinct `tics` (400, 401,
    402 …; all ≥ 350 except the short one), as the Cases column says.
  - `REGISTRY_JSON = JSON.stringify({ wads: { strg: { files: ['strg.wad'] } } })`.
  - `setup(t, demos)`: `withSandbox(t, { traceExe: FAKE, wads: { 'DOOM2.WAD': '', 'STRG.wad': '' }, data: { 'wads.json': REGISTRY_JSON } })`.
    `demos` = `{ '<rel path under demos/>': buf }`; each is written and its mtime set to `T_OLD`.
    Returns `{ sb, demo: rel => absolute path, catDir: join(sb.paths.data, 'strg', 'strg04', 'strg04m') }`.
  - `fake(sb, byDemo)`: writes `<sb.root>/fake-dsda/scenario.json` =
    `{ argsDir, exitCode: 98, stderr: 'fake-dsda: no scenario for this demo\n', byDemo }` and returns
    `{ scenarioPath, launches() }` (`launches()` = sorted `demo` names from argsDir, `[]` if missing).
    An unplanned replay therefore fails loudly (exit 98 → `replay failed` → CLI exit 1).
  - Scenario builders (entries carry `exitCode: 0` because the top level sets 98):
    - `FINISH({ time = '6:10.17', category = 'UV Max', delayMs })` → levelstat `MAP04 - ${time} (${time.slice(0,-3)})  K: 224/224  I: 43/114  S: 3/3 \n`,
      `analysis.txt` `category ${category}\n`, `trace.csv` = fork header + 3 tic rows + exit row (same text as
      `FINISH_TRACE` in `category-run.test.mjs`).
    - `ATTEMPT()` → trace only, last tic row tic 399, sector 12, health 0.
    - `FAIL` → `{ exitCode: 3, stderr: 'boom: bad wad\n' }`.
  - `cli(sb, args, { env = {}, scenarioPath, cwd = sb.root })` → `spawnSync` with
    `env: { ...process.env, ...sb.env, DRA_FAKE_DSDA_SCENARIO: scenarioPath, DRA_TRACE_BUILD: 'run-trace abc1234', ...env }`,
    `encoding: 'utf8'`, `timeout: 30000`. Returns `{ code, stdout, stderr }`. A key set to `undefined` in `env`
    is deleted from the child env (used for the default-traceBuild test).
  - `outLines(s)` = `s.split(/\r?\n/).filter(l => l !== '')`.
  - `walk(dir)` = sorted relative file list ('/' separators), as in `category-run.test.mjs`.
  - `readCsv`, `readJson` as in `category-run.test.mjs`.
- Static imports (all exist): `buildDemo` (build-demo.mjs), `withSandbox`, `parseCsv`, `formatTics` (demo.mjs),
  `defaultCategory`, `CATEGORY_KEYS` (category.mjs).
- Determinism: fixed mtimes, fixed fake outputs, no time-zone dependent assertions (progress.csv is not checked),
  `--jobs 2/3` order checks use `delayMs` on the first demo so it finishes last. About 16 child processes plus
  ~20 fake launches; the file should stay under ~5 s.

## Cases

Shorthand: `F189` = `strg/strg04/strg04m-00189.lmp`, `A100` = `strg04m-00100`, `S002` = `strg04m-00002`,
`F200` = `strg04m-00200`, `F201` = `strg04m-00201`. "Nothing written" = `walk(sb.paths.data)` deepEquals `['wads.json']`.

### AC20 — `add <demo...> [--jobs N]`

| # | Test name | Setup | Action | Assertion |
|---|---|---|---|---|
| 1 | `add prints one report line per demo in input order and exits 0` | F189 (tics 400), A100 (tics 401), S002 (tics 100); byDemo F189 = `FINISH({ delayMs: 300 })`, A100 = `ATTEMPT()`, S002 = `FINISH`-less `{ exitCode: 0, files: { 'trace.csv': <3 tic rows> } }` | `add <F189> <A100> <S002> --jobs 3` (absolute paths) | code 0; `outLines(stdout)` has exactly 3 lines: `[0] === 'strg04m-00189.lmp  finished 6:10.17  NEW PB'`, `[1]` matches `/^strg04m-00100\.lmp  attempt  ended \S+  sector 12  hp 0  death$/`, `[2] === 'strg04m-00002.lmp  short ' + formatTics(100)`; `launches()` = the 3 demos; `index.csv` numbers `['2','100','189']` |
| 2 | `add exits 1 when a replay fails, after recording the demos that worked` | F189 FINISH, F200 FAIL | `add <F189> <F200>` | code 1; lines: `[0] === 'strg04m-00189.lmp  finished 6:10.17  NEW PB'`, `[1]` starts with `'strg04m-00200.lmp  replay failed: '`; index.csv numbers `['189']` |
| 3 | `add exits 1 for a missing demo file and still records the others` | F189 FINISH; `strg04m-00999.lmp` not created | `add <demos/strg/strg04/strg04m-00999.lmp abs> <F189>` | code 1; `[0]` starts with `'strg04m-00999.lmp  error: '`; `[1] === 'strg04m-00189.lmp  finished 6:10.17  NEW PB'`; index.csv numbers `['189']` |
| 4 | `add exits 0 when every demo is already indexed` | F189 FINISH | `add <F189>` twice | second run: code 0, lines `['strg04m-00189.lmp  already indexed']`; `launches()` still length 1 |
| 5 | `add resolves relative paths against the working directory` | F189 FINISH | `add demos/strg/strg04/strg04m-00189.lmp`, cwd = `sb.root` | code 0; index.csv `source` = `'strg/strg04/strg04m-00189.lmp'` (relative to demo dir, proving the file was found) |
| 6 | `add writes DRA_TRACE_BUILD into run.json as traceBuild` | F189 FINISH | `add <F189>` with `DRA_TRACE_BUILD='run-trace test999'` | code 0; `readJson(catDir/runs/0610.17_00189/run.json).traceBuild === 'run-trace test999'` |
| 7 | `add without DRA_TRACE_BUILD records run-trace and the dsda-doom submodule's short HEAD` | F189 FINISH; `expected = 'run-trace ' + git -C <REPO>/dsda-doom rev-parse --short=7 HEAD` computed in the test (`t.skip('dsda-doom submodule not checked out')` if git fails) | `add <F189>` with `DRA_TRACE_BUILD` removed from the env, cwd = `sb.root` (not the repo) | code 0; run.json `traceBuild === expected` (also matches `/^run-trace [0-9a-f]{7}$/`) |
| 8 | `add with no demo files prints usage and exits 1` | sandbox, fake (no byDemo) | `add` and `add --jobs 2` | each: code 1; stderr matches `/usage/i` and contains `add` and `update`; stdout `''`; `launches()` `[]`; nothing written |
| 9 | `an unknown or missing subcommand prints usage and exits 1` | F189 present | `[]`, `['remove', <F189>]`, `['update']`, `['update', 'strg04m', 'strg04os']` | each: code 1; stderr matches `/usage/i`; stdout `''`; `launches()` `[]`; nothing written |
| 10 | `add rejects a --jobs value that is not a positive integer` | F189 FINISH | `add <F189> --jobs 0`, `add <F189> --jobs abc` | each: code 1; stderr contains `--jobs`; stdout `''`; `launches()` `[]`; nothing written |

### AC21 — `update <category> [--jobs N]`

| # | Test name | Setup | Action | Assertion |
|---|---|---|---|---|
| 11 | `update with no category.json writes the default and records the demos from the source and Success folders` | demos: `strg/strg04/strg04m-00189.lmp` (buf B, tics 400), `strg/strg04/strg04-00257.lmp`, `strg/strg04/strg04os-00007.lmp`, `strg/strg04/notes.txt`, `strg/strg04/Success/strg04m/strg04m-00189.lmp` (same bytes B), `strg/strg04/Success/strg04m/strg04m-00201.lmp` (tics 402). byDemo: 00189 = `FINISH({ delayMs: 300 })`, 00201 = `FINISH({ time: '6:20.00' })`; the other files have no entry (a replay of them would exit 98) | `update strg04m --jobs 2` | code 0; lines `['strg04m-00189.lmp  finished 6:10.17  NEW PB', 'strg04m-00189.lmp  already indexed', 'strg04m-00201.lmp  finished 6:20.00']`; `launches()` = `['strg04m-00189.lmp', 'strg04m-00201.lmp']` (one each: the Success copy is not replayed); `catDir/category.json` text === `JSON.stringify(<defaultCategory('strg04m', { folderExists: () => true }) in CATEGORY_KEYS order>, null, 2) + '\n'`; index.csv sources `['strg/strg04/strg04m-00189.lmp', 'strg/strg04/Success/strg04m/strg04m-00201.lmp']`; `readdirSync(data/strg/strg04)` = `['strg04m']` (no other category created) |
| 12 | `update with no category.json and no matching demos writes only the default category.json` | demos: `strg/strg04/strg04-00257.lmp` only; no Success folder | `update strg04m` | code 0; stdout `''`; `walk(sb.paths.data)` = `['strg/strg04/strg04m/category.json', 'wads.json']` with the default text as in #11; `launches()` `[]` |
| 13 | `update uses a hand-edited category.json as written and leaves it untouched` | data `strg/strg04/strg04m/category.json` = hand text: 4-space indent, default keys except `source: 'custom/place'`, `pattern: 'strg04m-001*.lmp'`, plus `"note": "hand-edited"`; mtime set to `T_OLD`. Demos: `custom/place/strg04m-00101.lmp` (tics 400), `custom/place/strg04m-00189.lmp` (excluded by pattern), `custom/place/Success/strg04m/strg04m-00150.lmp` (tics 401). No `demos/strg/` folder at all. byDemo: 00101 = `FINISH({ time: '6:30.00' })`, 00150 = `FINISH()` | `update strg04m` | code 0; lines `['strg04m-00101.lmp  finished 6:30.00', 'strg04m-00150.lmp  finished 6:10.17  NEW PB']`; `launches()` = `['strg04m-00101.lmp', 'strg04m-00150.lmp']`; category.json bytes and mtimeMs unchanged; index.csv sources `['custom/place/strg04m-00101.lmp', 'custom/place/Success/strg04m/strg04m-00150.lmp']` |
| 14 | `update of an unknown category exits 1 naming the folder it looked for and creates nothing` | demos: `strg/strg04/strg04m-00189.lmp` | `update nosuch04m` | code 1; stderr matches `/nosuch[\\/]nosuch04/`; stdout `''`; `launches()` `[]`; nothing written |
| 15 | `update of a name without a DSDA category code exits 1 and creates nothing` | demos: `strg/strg04/strg04m-00189.lmp` (so the folder exists) | `update strg04q` | code 1; stderr contains `strg04q`; stdout `''`; `launches()` `[]`; nothing written |

Not covered here (owned elsewhere): PB/progress/attempt file contents, incremental byte-identity, still-recording,
unknown-WAD/v255 handling (AC13-AC19, in-process); real exe and strg04m (AC22).

## Expected RED
`scripts/category.mjs` does not exist. Every spawn exits 1 with
`Error: Cannot find module '…\scripts\category.mjs'` on stderr and empty stdout.
- #1-#7, #11-#13 (expect code 0): `assert.equal(code, 0)` fails: `1 !== 0` (stderr shows the module error).
- #2, #3 (expect code 1): code matches, but the line assertion fails: `outLines(stdout)[0]` is `undefined`, not the
  report line. Assert the stdout lines **before** the exit code in these two so the failure message is the
  meaningful one.
- #8, #9: code 1 matches; `stderr` does not match `/usage/i` → fails.
- #10: code 1 matches; `stderr` does not contain `--jobs` → fails.
- #14: code 1 matches; `stderr` does not match `/nosuch[\\/]nosuch04/` → fails.
- #15: code 1 matches; `stderr` does not contain `strg04q` (the module error does not echo argv) → fails.
- #7 may report **skipped** instead of failed if git or the submodule is unavailable on the machine running RED;
  on this machine `git -C dsda-doom rev-parse --short=7 HEAD` gives `506ee5e`, so it fails with `1 !== 0`.
The 507 existing tests stay green (no helper changes).

## Interfaces assumed (contract for the code planner)

```
node scripts/category.mjs add <demo...> [--jobs N]
node scripts/category.mjs update <name> [--jobs N]
```

- **Arguments**: `--jobs N` may appear anywhere after the subcommand; N must be a positive integer, else a
  one-line error containing `--jobs` on stderr and exit 1, before any replay. Default jobs: code planner's choice
  (e.g. `cpus().length` like `demo.mjs playback`). `update` takes exactly one name.
  Usage errors (no subcommand, unknown subcommand, `add` with no files, `update` with zero or several names):
  a usage text on **stderr** containing `usage`, `add` and `update`; stdout empty; exit 1; nothing written.
- **stdout**: exactly one line per outcome, `reportLine(outcome)` (category.mjs), in input order (for `update`,
  the `categoryDemos` order). Nothing else on stdout (warnings/progress go to stderr), so the watcher (B-20) can
  parse it.
- **Exit code**: `processDemos(...).failed ? 1 : 0`.
- **add**: paths are passed to `processDemos` as given (relative ones resolve against `process.cwd()`;
  processDemos already does `resolve`). A missing file is an outcome (`error`, failed), not a usage error.
- **processDemos options from the CLI**: `{ jobs, traceBuild }`; `now`, `registry`
  (`readRegistryFile(getConfig().dataDir)`), `timeZone`, `tmpDir` stay at the routine's defaults.
- **traceBuild**: `process.env.DRA_TRACE_BUILD` if set and non-empty; otherwise
  `'run-trace ' + (git -C <repo>/dsda-doom rev-parse --short=7 HEAD)`, where `<repo>` is found from the script's own
  location (not cwd). `--short=7` (not plain `--short`) so the value matches the existing `run-trace 506ee5e`
  run.json files; git's default abbreviation here is 9 chars (`506ee5e58`). If git fails: code planner's choice,
  suggested `'run-trace unknown'` plus a warning on stderr (not tested).
- **update <name>**:
  1. Find an existing category: the first `<dataDir>/<a>/<b>/<name>/category.json` (two directory levels under the
     data dir; the lookup must not need the standard demo folder to exist, #13). If found, parse it and use it
     as written; never rewrite it.
  2. Else `defaultCategory(name, { folderExists: rel => existsSync(join(getConfig().demoDir, rel)) })`.
     `{ error }` → print the error on stderr (it names the folder(s) tried, e.g. `tried nosuch/nosuch04`), exit 1,
     write nothing. Otherwise write it to `<dataDir>/<wad>/<mapFolder>/<name>/category.json` as
     `JSON.stringify(obj in CATEGORY_KEYS order, null, 2) + '\n'` (same bytes processDemos would write), even when
     no demo matches (#12).
  3. List the base names in `<demoDir>/<category.source>/` and `<demoDir>/<category.source>/Success/<name>/`
     (a missing folder = empty list; files only), pass them to `categoryDemos(category, { source, success })`, and
     join each returned relative path onto `demoDir`.
  4. `processDemos(absPaths, { jobs, traceBuild })`; print and exit as above. Zero demos → no lines, exit 0.
- Env vars used by the tests: `DRA_DATA_DIR`, `DRA_DEMO_DIR`, `DRA_WAD_DIR`, `DRA_TRACE_EXE`, `DRA_DSDA_EXE`
  (sandbox), `DRA_FAKE_DSDA_SCENARIO` (fake), and the new `DRA_TRACE_BUILD`.

## Ambiguities / decisions
- traceBuild override: env var `DRA_TRACE_BUILD` (not a flag), so the CLI surface stays `add|update` + `--jobs`.
- Short SHA length fixed at 7 (feature plan says `git rev-parse --short`, which gives 9 here and would not match
  the existing scratch run.json values).
- `update` writes the default category.json itself, before the routine, so a category with no demos yet still
  gets its definition (#12). If the user prefers "nothing written when nothing matched", drop #12.
- Finding an existing hand-edited category.json is by name under the data dir, not via the demo folder split, so
  a category whose `source` points elsewhere still works.

## Decisions at approval (orchestrator, fast mode, 2026-11-27)
1-4 as proposed (DRA_TRACE_BUILD override; 7-char short SHA; update writes the default category.json even with no
matching demos; existing category.json found by name under the data dir).
5. `--jobs` default = max(1, cpus - 1), as in demo.mjs playback. git failure → traceBuild 'run-trace unknown' and a
   warning on stderr (not tested).
