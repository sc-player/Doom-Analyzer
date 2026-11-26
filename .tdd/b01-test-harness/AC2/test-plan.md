# AC2 — Config module with environment overrides

Test plan. Tier: unit. Runner: `node:test` + `node:assert/strict`, no dependencies, Node 24.
Single file: `node --test test/unit/config.test.mjs`.

## Findings that shape the plan (checked on this machine, Node 24.19.0)
- Today's locations: `PATHS` in `scripts/lib/dsda.mjs` (lines 13-18: `userExe`, `userWadDir`
  literals; `traceExe = join(repo, 'dsda-doom', 'build', 'Release', 'dsda-doom.exe')`;
  `dataDir = join(repo, 'data')`), `DEFAULT_WAD_DIR` literal in `scripts/prepare-map.mjs:23`, and
  `prepare-map` building `wadDataDir = join(repo, 'data', wadKey)` (line 41). `scripts/demo.mjs`
  has no literal; it reads `PATHS.dataDir`, `PATHS.userWadDir`, `PATHS.traceExe`.
- Demos folder (CLAUDE.md, output scripts): `C:\Users\phili\source\repos\dsda-doom\build\Release\demos`.
- `scripts/demo.mjs` and `scripts/prepare-map.mjs` run on import, so they are tested by spawning
  `node <script>` (feature-plan decision). Both have a cheap failure path that runs **before** any
  file is written or any exe is launched, and whose message names the configured location:
  - `prepare-map --iwad <missing> --map MAP01` throws
    `not found: <name> (looked in cwd, <dataDir>\<wadKey>\wads, <wad-dir>)` at top level, exit 1,
    nothing written (resolveFile runs before every mkdir/write).
  - `demo.mjs trace <demo> --out <csv>` throws `trace build not found: <traceExe>` (exit 1) when
    the trace exe is missing, before `mkdirSync(out)`.
- `playDemo` has two observable paths that need no real files:
  - non-absolute `iwad` not found → `r.message = "WAD not found: <name> (looked in <dirs>)"`, thrown
    before spawn (verified: today names the hard-coded user wads dir).
  - `iwad` = an absolute existing file + a missing exe → `r.message =
    "exit -1: Error: spawn <exe> ENOENT"` (verified with `opts.exe`).
- `process.env.X = ''` reads back `''` on Windows (so an empty override is observable).
- Danger avoided: the submodule trace exe exists (`dsda-doom/build/Release/dsda-doom.exe`) and the
  user exe exists. No test may reach a spawn of either. See guards in the consumer cases.
- `node:test` runs the tests inside one file sequentially, so mutating `process.env` per test is
  safe as long as every test restores it.

## Cases

All in `test/unit/config.test.mjs`.

File-level setup:
- `repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')`.
- `KEYS = { DRA_DATA_DIR: 'dataDir', DRA_DSDA_EXE: 'dsdaExe', DRA_TRACE_EXE: 'traceExe',
  DRA_WAD_DIR: 'wadDir', DRA_DEMO_DIR: 'demoDir' }`.
- `USER_RELEASE = 'C:\\Users\\phili\\source\\repos\\dsda-doom\\build\\Release'` and
  `DEFAULTS = { dataDir: join(repo, 'data'), traceExe: join(repo, 'dsda-doom', 'build', 'Release',
  'dsda-doom.exe'), dsdaExe: join(USER_RELEASE, 'dsda-doom.exe'), wadDir: join(USER_RELEASE,
  'wads'), demoDir: join(USER_RELEASE, 'demos') }`. (The test file pins today's values; it is
  excluded from the hard-coded-path scan, which only covers the three production files.)
- `loadConfig = () => import('../../scripts/lib/config.mjs')` — imported **dynamically inside each
  test**, so a missing module fails each config test with its own `ERR_MODULE_NOT_FOUND` and the
  scan / consumer tests still show their specific RED instead of the whole file failing to load.
- `beforeEach`: snapshot the five `DRA_*` values, then `delete` all five (so the developer's own
  shell env cannot leak into defaults). `afterEach`: restore each (assign if it was defined,
  `delete` if it was undefined).
- `childEnv(overrides)` = `{ ...process.env }` with the five `DRA_*` keys removed, then
  `overrides` applied. Children are run with `spawnSync(process.execPath, [script, ...args],
  { cwd, env, encoding: 'utf8', timeout: 30000 })`.
- `pick(cfg) = Object.fromEntries(Object.values(KEYS).map(k => [k, cfg[k]]))`.
- Override values are absolute paths that do not exist, e.g. `join(tmpdir(), 'dra-override',
  key)`; nothing is created at them.

### `describe('getConfig')`

| Test name | Setup | Action | Assertion |
|---|---|---|---|
| `getConfig returns today's paths when no DRA_* variable is set` | no `DRA_*` (beforeEach) | `pick(getConfig())` | `deepEqual` to `DEFAULTS` (each value compared after `path.normalize`) |
| `DRA_DATA_DIR overrides only dataDir` | set `DRA_DATA_DIR = v` | `getConfig()` | `.dataDir === v`; the other four equal `DEFAULTS` |
| `DRA_DSDA_EXE overrides only dsdaExe` | set `DRA_DSDA_EXE = v` (a `.exe` path) | same | `.dsdaExe === v`; others default |
| `DRA_TRACE_EXE overrides only traceExe` | set `DRA_TRACE_EXE = v` | same | `.traceExe === v`; others default |
| `DRA_WAD_DIR overrides only wadDir` | set `DRA_WAD_DIR = v` | same | `.wadDir === v`; others default |
| `DRA_DEMO_DIR overrides only demoDir` | set `DRA_DEMO_DIR = v` | same | `.demoDir === v`; others default |
| `getConfig applies all five overrides together` | set all five to distinct values | `pick(getConfig())` | `deepEqual` to the five set values |
| `getConfig reads the environment at call time, not at import` | import once; no env | `a = getConfig()`; set `DRA_DATA_DIR = v`; `b = getConfig()`; delete it; `c = getConfig()` | `a.dataDir === DEFAULTS.dataDir`; `b.dataDir === v`; `c.dataDir === DEFAULTS.dataDir` (same module instance throughout) |
| `getConfig treats an empty DRA_* value as unset` | set all five to `''` | `pick(getConfig())` | `deepEqual` to `DEFAULTS` |

The five single-override tests are generated from `KEYS` in a loop (one `test()` per variable,
named as above). Values are returned verbatim (test values are absolute, so a planner that
`resolve()`s them also passes). The `.mjs`/`.js` launch rule is AC6's; `DRA_DSDA_EXE` here is only
checked to be reported as given.

### `describe('no hard-coded user paths')`

| Test name | Setup | Action | Assertion |
|---|---|---|---|
| `dsda.mjs, demo.mjs and prepare-map.mjs contain no hard-coded user paths` | read `scripts/lib/dsda.mjs`, `scripts/demo.mjs`, `scripts/prepare-map.mjs` (utf8) | for each line, test the patterns below | collect `"<file>:<line>: <text>"` offenders; `deepEqual(offenders, [])` |

Patterns (applied to raw source lines, comments included):
- drive-letter path: `/(?<![A-Za-z])[A-Za-z]:(\\\\|\/)/` (matches `C:\\` as written in a JS
  string and `C:/`; not `https://`)
- user profile folder: `/[\\/]Users[\\/]/i`
- the sibling dsda-doom build tree: `/dsda-doom(\\\\|\/|['"]\s*,\s*['"])build/i` (matches
  `dsda-doom\\build`, `dsda-doom/build`, `'dsda-doom', 'build'`; not the comment text
  "dsda-doom build" and not `'dsda-doom', 'prboom2', 'src'`, which stays repo-relative)

`scripts/lib/config.mjs` and `output/analysis/` are deliberately not scanned.

### `describe('consumers take locations from config')`

| Test name | Setup | Action | Assertion |
|---|---|---|---|
| `playDemo looks up WADs in the configured wad dir by default` | `DRA_WAD_DIR = W` (nonexistent) | `await playDemo(join(repo, 'test', 'no-such.lmp'), { iwad: 'dra-config-missing.wad' })` (no `wadDirs`) | `r.finished === false`; `r.message === \`WAD not found: dra-config-missing.wad (looked in ${W})\`` |
| `playDemo launches the configured dsda-doom exe by default` | `DRA_DSDA_EXE = E = join(tmpdir(), 'dra-no-such-dir', 'dsda-doom.exe')`. **Guard first**: read `scripts/lib/dsda.mjs` and `assert.doesNotMatch(src, /[A-Za-z]:\\\\Users/i, 'dsda.mjs still hard-codes the user exe; not spawning')` | `await playDemo(join(repo, 'test', 'no-such.lmp'), { iwad: pkgJsonPath, pwads: [], timeoutMs: 5000 })` (no `exe`; `iwad` is the repo's absolute `package.json`, which `resolveWad` returns as-is) | `r.message` starts with `'exit -1:'` and includes `E` and `ENOENT` |
| `demo.mjs trace uses the configured trace exe` | `tmp = mkdtempSync(join(tmpdir(), 'dra-config-'))`; `T = join(tmp, 'no-such-trace', 'dsda-doom.exe')` | spawn `scripts/demo.mjs trace <tmp>/no-such.lmp --out <tmp>/out/trace.csv`, `cwd: tmp`, `env: childEnv({ DRA_TRACE_EXE: T })` | `status === 1`; `stderr` includes `` `trace build not found: ${T}` ``; `existsSync(join(tmp, 'out')) === false`; `finally` rm `tmp` |
| `prepare-map looks for WADs under the configured data dir and wad dir, and --wad-dir still overrides` | `tmp` as above; `D = join(tmp, 'data')`, `W = join(tmp, 'wads')`, `F = join(tmp, 'flag-wads')` (none created) | (a) spawn `scripts/prepare-map.mjs --iwad dra-config-missing.wad --map MAP01`, `cwd: tmp`, `env: childEnv({ DRA_DATA_DIR: D, DRA_WAD_DIR: W })`; (b) same plus `--wad-dir F` | (a) `status !== 0`; `stderr` includes `join(D, 'dra-config-missing', 'wads')` and `W`; (b) `stderr` includes `F` and does not include `` `, ${W})` ``; after both: `existsSync(D) === false` and `existsSync(join(repo, 'data', 'dra-config-missing')) === false`; `finally` rm `tmp` |

Light on purpose: these only prove each consumer reads its location from config at call time.
Real CLI behaviour (triage/playback/trace output, WAD search order, `wad.json` placement) belongs
to AC7 and AC13; the `.mjs` exe launch to AC6; the sandbox helper to AC5.

Totals: 9 getConfig + 1 scan + 4 consumer = **14 tests**.

## Files
- Create `test/unit/config.test.mjs` (all 14 tests; local helpers `loadConfig`, `childEnv`,
  `pick`, env snapshot/restore in `beforeEach`/`afterEach`).
- No shared helpers or fixtures in this AC. The env snapshot/restore and `childEnv` logic are the
  seed of AC5's `test/helpers/sandbox.mjs`; AC5 may move them there and import them back.
- Production (code step): create `scripts/lib/config.mjs`; edit `scripts/lib/dsda.mjs`,
  `scripts/demo.mjs`, `scripts/prepare-map.mjs`.

## Expected RED
Run `node --test test/unit/config.test.mjs` before `config.mjs` exists (file loads; config is
imported dynamically):

| Test | Expected failure |
|---|---|
| 9 `getConfig` tests | `ERR_MODULE_NOT_FOUND: Cannot find module '...\scripts\lib\config.mjs'` |
| scan test | `deepEqual` lists offenders: `scripts/lib/dsda.mjs:14` (userExe), `:15` (userWadDir), `:17` (`'dsda-doom', 'build'`), `scripts/prepare-map.mjs:23` (DEFAULT_WAD_DIR) |
| playDemo wad dir | assertion: message is `WAD not found: dra-config-missing.wad (looked in C:\Users\phili\source\repos\dsda-doom\build\Release\wads)`, expected `... (looked in <W>)` |
| playDemo exe | guard assertion: `dsda.mjs still hard-codes the user exe; not spawning` (the real exe is never launched) |
| demo.mjs trace | the real submodule trace exe exists, so the check passes; the child creates `<tmp>/out`, `playDemo` fails reading the missing demo, prints `! ENOENT ...` on stdout, exit 1. Fails on `stderr` includes `trace build not found: <T>` (stderr is empty). Temp dir removed in `finally`. |
| prepare-map | (a) stderr names `<repo>\data\dra-config-missing\wads` and the hard-coded user wads dir → fails on includes `join(D, ...)` |

`npm test` → 21 earlier tests pass, 14 fail, exit 1. No file is written in the repo; the real
`data/` is untouched; no dsda-doom exe is launched.

GREEN: `node --test test/unit/config.test.mjs` 14/14; `npm test` 35/35.

## Interfaces assumed
- `scripts/lib/config.mjs` exports `getConfig(): { dataDir, dsdaExe, traceExe, wadDir, demoDir }`
  (all strings). Reads `process.env` on every call. Mapping: `DRA_DATA_DIR → dataDir`,
  `DRA_DSDA_EXE → dsdaExe`, `DRA_TRACE_EXE → traceExe`, `DRA_WAD_DIR → wadDir`,
  `DRA_DEMO_DIR → demoDir`. Unset or empty → default. Defaults: `dataDir = <repo>\data`,
  `traceExe = <repo>\dsda-doom\build\Release\dsda-doom.exe` (both derived from the module's own
  location), `dsdaExe`, `wadDir`, `demoDir` = `dsda-doom.exe`, `wads`, `demos` under
  `C:\Users\phili\source\repos\dsda-doom\build\Release` (the only place this literal may live).
  Extra keys are allowed (not asserted).
- `scripts/lib/dsda.mjs`: `playDemo` defaults `exe` to `getConfig().dsdaExe` and `wadDirs` to
  `[getConfig().wadDir]` at call time; no user-path literal in the file. Whether `PATHS` stays (as
  getters over `getConfig()`) or is removed is the code planner's choice; tests don't use it.
- `scripts/demo.mjs`: trace uses `getConfig().traceExe` and keeps the message
  `trace build not found: <path>` on stderr, exit 1, before creating the `--out` folder; the WAD
  search uses config `dataDir` / `wadDir`.
- `scripts/prepare-map.mjs`: `wadDataDir = join(getConfig().dataDir, wadKey)`; `--wad-dir` default
  `getConfig().wadDir` (flag overrides); keeps the `not found: <name> (looked in cwd, <dataDir
  wads>, <wad-dir>)` message, thrown before anything is written.

## Ambiguities / notes for the code planner
- **Empty `DRA_*` = unset** is decided here (pinned by a test). Say if an empty value should
  instead be passed through.
- Override values are returned verbatim (no `resolve()`); tests use absolute values, so resolving
  would also pass. Relative values are not tested.
- The user-path defaults could be derived as the repo's sibling `..\dsda-doom\build\Release`
  instead of a literal; the tests compare strings, so both pass on this machine, but the literal
  in `config.mjs` matches "today's paths" exactly and is the simpler choice.
- `demo.mjs trace` with a missing trace exe overlaps AC7 ("fails clearly when it is missing"). Here
  it is used only to observe which path is checked; AC7 should still test the user-facing
  behaviour through the sandbox.
- The scan includes comments. None of the three files has a matching comment today.
- `demoDir` has no consumer in the three scripts today (only `output/analysis/` and docs); AC2
  only requires config to report it. AC14's `paths.mjs` will be its first consumer.
