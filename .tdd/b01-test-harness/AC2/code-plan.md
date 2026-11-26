# AC2 — Config module with environment overrides — code plan

Spec: `test/unit/config.test.mjs` (14 tests, RED). Test plan: `AC2/test-plan.md`.
GREEN target: `node --test test/unit/config.test.mjs` 14/14, `npm test` 35/35.

## Changes

### 1. `scripts/lib/config.mjs` (new)
The only file that may contain the user's `C:\Users\...` literal.

```js
// External locations (dsda-doom exes, WADs, demos, data dir) with DRA_* environment overrides.
// Read at call time so tests (and sandboxes) can repoint config without re-importing modules.
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
// the user's own dsda-doom build (what demos are recorded with), its WADs and demos
const USER_RELEASE = 'C:\\Users\\phili\\source\\repos\\dsda-doom\\build\\Release';

const DEFAULTS = {
  dataDir: join(repo, 'data'),
  dsdaExe: join(USER_RELEASE, 'dsda-doom.exe'),
  // the analyzer's trace build (submodule)
  traceExe: join(repo, 'dsda-doom', 'build', 'Release', 'dsda-doom.exe'),
  wadDir: join(USER_RELEASE, 'wads'),
  demoDir: join(USER_RELEASE, 'demos'),
};
const ENV = { dataDir: 'DRA_DATA_DIR', dsdaExe: 'DRA_DSDA_EXE', traceExe: 'DRA_TRACE_EXE',
  wadDir: 'DRA_WAD_DIR', demoDir: 'DRA_DEMO_DIR' };

// Returns { dataDir, dsdaExe, traceExe, wadDir, demoDir }; an unset or empty DRA_* means default.
export function getConfig() {
  return Object.fromEntries(Object.entries(DEFAULTS).map(([k, def]) => [k, process.env[ENV[k]] || def]));
}
```

- Override values are returned verbatim (no `resolve()`/`normalize()`); tests compare
  `cfg.x === v` for single overrides, so verbatim is the safe choice.
- `|| def` implements "empty = unset" (pinned by a test).
- Optionally export `ENV` (name map) for AC5's sandbox helper; not required by tests. Leave it
  unexported for now (minimal).

### 2. `scripts/lib/dsda.mjs`
- `import { getConfig } from './config.mjs';`
- Remove the `repo` constant and the `fileURLToPath` / `dirname` imports if they become unused
  (`dirname` is unused elsewhere; `fileURLToPath` only served `repo`). Keep `join`, `resolve`,
  `basename`, `isAbsolute`.
- Replace the `PATHS` literal object with a thin live view over config, so the existing
  `output/analysis/` scripts (`playback-candidates.mjs`, `trace-strg04m.mjs`, which read
  `PATHS.dataDir`, `PATHS.userWadDir`, `PATHS.traceExe`) and `scripts/demo.mjs` keep working
  unchanged in behaviour:
  ```js
  // Deprecated view over getConfig() kept for output/analysis/ one-off scripts.
  export const PATHS = {
    get userExe() { return getConfig().dsdaExe; },
    get userWadDir() { return getConfig().wadDir; },
    get traceExe() { return getConfig().traceExe; },
    get dataDir() { return getConfig().dataDir; },
  };
  ```
- `playDemo`: read config at call time:
  ```js
  const cfg = getConfig();
  const exe = opts.exe || cfg.dsdaExe;
  const wadDirs = opts.wadDirs || [cfg.wadDir];
  ```
- Comments must not contain `dsda-doom/build`, `dsda-doom\\build`, `C:\`, or `/Users/` (the scan
  reads comments too). The comment above `traceExe` moves to config.mjs.
- Do NOT add the `.mjs` → `process.execPath` launch rule (`resolveCommand`); that is AC6.

### 3. `scripts/demo.mjs`
- Import: `import { playDemo, mapPool } from './lib/dsda.mjs';` and
  `import { getConfig } from './lib/config.mjs';` (stop using `PATHS` in production code).
- `wadDirs()`: `const { dataDir, wadDir } = getConfig();` then use `dataDir` in place of
  `PATHS.dataDir` and return `[...dirs, wadDir]`. Update its comment to "then the configured wads
  folder" (wording only).
- trace branch:
  ```js
  const { traceExe } = getConfig();
  if (!existsSync(traceExe)) throw new Error(`trace build not found: ${traceExe}`);
  mkdirSync(...);                      // unchanged, still after the check
  const r = await playDemo(positionals[0], { exe: traceExe, wadDirs: wadDirs(), traceTo: resolve(opt.out) });
  ```
  The top-level `main().catch` already prints `e.message` to stderr and sets exit 1, which is what
  the test asserts. Playback keeps passing `wadDirs: dirs` and no `exe`, so `playDemo` defaults
  to `getConfig().dsdaExe` (same value as today when unset).

### 4. `scripts/prepare-map.mjs`
- `import { getConfig } from './lib/config.mjs';`
- Delete `DEFAULT_WAD_DIR` (line 23). Keep `here`, `repo`, `SRC` (repo-relative submodule source,
  allowed: `'dsda-doom', 'prboom2'` does not match the scan).
- Add `const config = getConfig();` before `parseArgs`, and set
  `'wad-dir': { type: 'string', default: config.wadDir }` (flag still overrides).
- `const wadDataDir = join(config.dataDir, wadKey);` (line 41). Everything downstream (resolveFile
  search list, error message, default `outDir`, `wad.json` location) already derives from
  `wadDataDir`, so `wad.json` now lands under the configured data dir, also when `--out` is given.
- Update the header usage comment only if it names a path that trips the scan (it does not today).

### 5. `CHANGELOG.md`
Under `[Unreleased]` → `### Added` (above or extending the B-01 harness entry):

```
- Config module `scripts/lib/config.mjs` (B-01, in progress): `getConfig()` returns the data dir,
  dsda-doom exe, trace exe, wads dir and demos dir, each overridable by an environment variable
  (`DRA_DATA_DIR`, `DRA_DSDA_EXE`, `DRA_TRACE_EXE`, `DRA_WAD_DIR`, `DRA_DEMO_DIR`; empty = unset),
  read at call time. `lib/dsda.mjs`, `scripts/demo.mjs` and `scripts/prepare-map.mjs` take their
  locations from it; no user path is hard-coded outside it. `prepare-map` writes `wad.json` under
  the configured data dir and its `--wad-dir` default is the configured wads dir. `PATHS` in
  `lib/dsda.mjs` stays as a live view over the config for the `output/analysis/` scripts.
  Unit tests: `test/unit/config.test.mjs`.
```
(Could equally go under `### Changed`; one entry is enough. Do not mark B-01 done.)

## Minimal / deliberately left for later
- No `.mjs`/`.js` exe launch via `process.execPath` (AC6, `resolveCommand`).
- No sandbox helper or shared env snapshot code (AC5); test-local helpers stay in the test file.
- `demoDir` has no production consumer yet (first consumer: AC14 `test/helpers/paths.mjs`).
- `output/analysis/*.mjs` are not edited (out of scope per feature plan); they keep working via
  the `PATHS` getters. `build-report.mjs` uses its own `join(REPO, 'data', ...)` and does not import
  `PATHS`; unchanged.
- No relative-path resolution of overrides, no validation that override paths exist.
- No CLAUDE.md / docs changes required for this AC (an optional one-liner in CLAUDE.md
  Environment listing the `DRA_*` variables can wait for the feature's refactor/close step).

## Risks
- **Behaviour with no `DRA_*` set must be identical.** Every default equals the old literal or
  the old repo-derived path (string-identical: same `join` of the same segments), so playback,
  trace and prepare-map resolve the same files. `PATHS.*` getters return the same strings as the
  old properties.
- **`PATHS` becoming getters**: anything that spreads/serializes `PATHS` would now call getters;
  nothing does (grep: only property reads in `scripts/demo.mjs` (removed) and two
  `output/analysis/` scripts). Property names unchanged.
- **Scan matches comments**: when moving code, do not leave or add comments in the three files
  containing `C:\`, `/Users/`, or `dsda-doom` immediately followed by `/`, `\\` or `', 'build`.
- **Import cycles**: `config.mjs` imports only `node:` modules; no cycle.
- **prepare-map evaluates config once at module top** (it is a run-once CLI); fine, the test
  spawns a fresh process per case.
- **Tests never spawn real exes**: the playDemo-exe test has a guard that reads dsda.mjs for a
  `C:\\Users` literal; removing the literal from dsda.mjs is what unlocks it, and the default then
  points at the nonexistent `DRA_DSDA_EXE`, giving `exit -1: Error: spawn <E> ENOENT`.
- Existing 21 tests (harness, demo helpers) do not touch these files' paths; no impact.

## Order (run tests between steps)
1. Create `scripts/lib/config.mjs`. → `node --test test/unit/config.test.mjs`: the 9 `getConfig`
   tests pass; scan + 4 consumer tests still fail.
2. Edit `scripts/lib/dsda.mjs` (import config, `PATHS` getters, `playDemo` defaults, drop `repo`).
   → the 2 `playDemo` tests pass; scan now lists only `prepare-map.mjs:23`.
3. Edit `scripts/demo.mjs` (config in `wadDirs()` and trace). → trace test passes.
4. Edit `scripts/prepare-map.mjs` (remove `DEFAULT_WAD_DIR`, config `wadDir` / `dataDir`). → scan
   and prepare-map tests pass; file 14/14.
5. `npm test` → 35/35. Smoke check unchanged behaviour with no `DRA_*`:
   `node scripts/demo.mjs triage <some demo folder> --quiet` and
   `node -e "import('./scripts/lib/dsda.mjs').then(m=>console.log(m.PATHS.userExe, m.PATHS.dataDir))"`
   print the old paths. (Optional: `node output/analysis/playback-candidates.mjs` still imports.)
6. Add the `CHANGELOG.md` entry.

## Tests believed wrong
None. All 14 match the feature plan and the approved decisions.
