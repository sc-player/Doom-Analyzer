# AC5 test plan: sandbox helper; resolveWad, footerWads, mapPool

`resolveWad`, `footerWads` and `mapPool` already exist in `scripts/lib/dsda.mjs`, and a probe
(2026-11-26) showed they behave as the AC asks. So the tests for those three describe existing
behaviour. The only new code is `test/helpers/sandbox.mjs`. RED comes from the missing helper.
The pure tests (footerWads, mapPool) pass straight away. That is fine here, as it was in AC4.

## Interfaces assumed (contract for the code planner, and for AC6/AC7/AC13)

`test/helpers/sandbox.mjs`. Everything is synchronous, so `await` is optional:

```js
export function makeSandbox(spec = {}) -> Sandbox
export function withSandbox(t, spec = {}) -> Sandbox   // makeSandbox + t.after(() => sb.cleanup())

spec = {
  wads:  { 'DOOM2.WAD': '' | string | Buffer, ... },    // written into <root>/wads/
  demos: { 'run.lmp': Buffer, ... },                    // written into <root>/demos/
  data:  { 'strg/wads/STRG.wad': '', ... },             // relative paths under <root>/data/, parent dirs created
  dsdaExe, traceExe,                                    // optional; AC6/AC7 pass the fake-dsda.mjs path here
  env: { NAME: 'value' },                               // optional extra env vars (e.g. DRA_FAKE_DSDA_SCENARIO)
}

Sandbox = {
  root,                                // mkdtemp under os.tmpdir(), prefix 'dra-sandbox-'
  paths: { root, data, wads, demos },  // absolute; the three dirs always exist, even when empty
  env,                                 // { DRA_DATA_DIR, DRA_WAD_DIR, DRA_DEMO_DIR, DRA_DSDA_EXE, DRA_TRACE_EXE, ...spec.env }
                                       //   for children use { ...process.env, ...sb.env }
  write(relPath, content) -> absPath,  // writes a file under root (parent dirs created), e.g. for AC6 scenarios
  cleanup(),                           // rm -rf root and restore each env var it set (delete if it was unset); safe to call twice
}
```
- `makeSandbox` also copies `sb.env` into `process.env`, so `getConfig()` in the same process
  points at the sandbox.
- Safe default: if `dsdaExe`/`traceExe` are not given, `DRA_DSDA_EXE`/`DRA_TRACE_EXE` point at
  `<root>/no-dsda-doom.exe`, which does not exist. A sandboxed test can then never launch a real
  dsda-doom.
- Sandboxes nest LIFO: cleanup restores the values that were there before.
- Nothing changes in `scripts/lib/dsda.mjs`. The existing signatures are the contract:
  `resolveWad(name, dirs)`, `footerWads(buf) -> { iwad, files, deh, complevel } | null`,
  `mapPool(items, jobs, fn(item, i), onDone?(done, total, result)) -> Promise<results[]>`.

## Files
- **New** `test/helpers/sandbox.mjs` (above).
- **New** `test/unit/sandbox.test.mjs`: the helper's own tests (S1-S6).
- **Extend** `test/unit/dsda.test.mjs`: add `describe('resolveWad')`, `describe('footerWads')` and
  `describe('mapPool')`. Leave the R1 `replayArgs` test and its `beforeEach`/`afterEach` as they
  are. Load the helper lazily with `const loadSandbox = () => import('../helpers/sandbox.mjs')`
  inside each test, the same way as `loadDsda`, so a missing helper fails only the new tests.
  Use `withSandbox(t, ...)`.
- Reuse `buildDemo` from `test/helpers/build-demo.mjs` (its `footer: { cmdline }` option, plus
  `marker`, `players`, `version`, `cmd`).

## Cases

### test/unit/sandbox.test.mjs
| # | Test | Setup | Action | Assertion |
|---|---|---|---|---|
| S1 | `makeSandbox creates data, wads and demos with the given files` | spec with `wads: {'DOOM2.WAD':''}`, `demos: {'a.lmp': Buffer.from([1,2])}`, `data: {'strg/wads/X.wad':'x'}` | `makeSandbox(spec)` | the three dirs exist under `root`; the files exist with their content (Buffer equal); `root` is inside `os.tmpdir()`; cleanup is in `finally` |
| S2 | `sandbox points getConfig at the temp tree` | `makeSandbox()` | `getConfig()` | `dataDir/wadDir/demoDir` equal `paths.data/wads/demos`; `dsdaExe` and `traceExe` are inside `root` and do not exist |
| S3 | `cleanup removes the tree and restores the environment` | set `process.env.DRA_WAD_DIR='keep-me'`, delete `DRA_DATA_DIR` | make the sandbox, then `cleanup()` twice | `root` is gone; `DRA_WAD_DIR === 'keep-me'`; `'DRA_DATA_DIR' in process.env === false`; the second cleanup does not throw. Restore the original env in `finally` |
| S4 | `sandbox never touches the real data folder` | before: record whether `<repo>/data` exists and its top-level listing | make the sandbox, write a file into `paths.data`, clean up | `root` is not inside the repo; `getConfig().dataDir` was not `<repo>/data` while the sandbox was active; `<repo>/data` exists/lists the same as before |
| S5 | `withSandbox cleans up after the test` | outer test runs `await t.test('inner', t2 => { sb = withSandbox(t2); root = sb.root })` | after the inner test finishes | `existsSync(root) === false`; the `DRA_*` vars are back to their earlier values |
| S6 | `sandbox env reaches child processes` | `makeSandbox()` | `spawnSync(process.execPath, ['--input-type=module', '-e', <import config by file URL; print JSON getConfig()>], { env: { ...process.env, ...sb.env } })` | exit 0; the printed `dataDir/wadDir/demoDir` equal the sandbox paths |

### test/unit/dsda.test.mjs: describe('resolveWad')
| # | Test | Setup | Action | Assertion |
|---|---|---|---|---|
| R1 | `resolveWad matches names case-insensitively` | `wads: {'DOOM2.WAD':''}` | `resolveWad('doom2.wad', [paths.wads])` | `=== join(paths.wads, 'DOOM2.WAD')` (keeps the on-disk case) |
| R2 | `resolveWad returns the first folder that has the WAD` | `STRG.wad` in both `data/strg/wads/` and `wads/` | call with `[dataWads, wads]`, then with `[wads, dataWads]` | first call returns the dataWads path; second returns the wads path |
| R3 | `resolveWad skips missing and empty folder entries` | `wads: {'map.wad':''}` | `resolveWad('MAP.WAD', [join(root,'nope'), undefined, '', paths.wads])` | returns the wads path |
| R4 | `resolveWad returns an existing absolute path as is` | file in `wads/` | `resolveWad(absPath, [])` | `=== absPath` |
| R5 | `resolveWad error names the WAD and every folder searched` | empty sandbox | `resolveWad('missing.wad', [paths.data, paths.wads])` | throws; the message matches `/WAD not found: missing\.wad/` and includes both folder paths |

### describe('footerWads'): pure, builds buffers with buildDemo
`CL = '-iwad "DOOM2.WAD" -file "a b.wad" c.wad -deh "x.deh"'`

| # | Test | Setup | Assertion |
|---|---|---|---|
| F1 | `footerWads returns IWAD, PWADs and DEH from the footer` | `buildDemo({ tics: 5, footer: { cmdline: CL } })` | deepEqual `{ iwad: 'DOOM2.WAD', files: ['a b.wad','c.wad'], deh: ['x.deh'], complevel: null }` |
| F2 | `footerWads steps over 0x80 bytes inside tics` | `buildDemo({ players: 2, tics: 3, cmd: [0,0x80,0,0], footer: { cmdline: CL } })` and `buildDemo({ version: 111, tics: 3, cmd: [0,0x80,0,0,0x80], footer: { cmdline: CL } })` | both give the F1 result |
| F3 | `footerWads returns null without a footer` | `buildDemo({ tics: 5 })` (marker only), `buildDemo({ tics: 5, marker: false })` | both `null` |
| F4 | `footerWads returns null when the footer has no CMDLINE` | `buildDemo({ footer: { cmdline: null } })` | `null` |
| F5 | `footerWads returns null for a buffer that is not a demo` | `Buffer.alloc(0)`, `Buffer.from([1,2,3])` | `null`, no throw |

### describe('mapPool'): pure, short timers (at most 10 ms)
| # | Test | Setup / action | Assertion |
|---|---|---|---|
| M1 | `mapPool keeps input order when items finish out of order` | items `[10,6,3,0]` (delays in ms), jobs 4, fn waits `item` ms and returns `item + '@' + i` | result `['10@0','6@1','3@2','0@3']` |
| M2 | `mapPool never runs more than jobs at once` | 10 items, jobs 3; fn counts `inFlight++`, records the max, waits 2 ms, then `inFlight--` | `max === 3`; all 10 results present |
| M3 | `mapPool with more jobs than items runs each item once` | 2 items, jobs 8 | `max === 2`; fn called twice; results in order |
| M4 | `mapPool fires the progress callback once per item` | 5 items, jobs 2, onDone records `(done,total,result)` | 5 calls; `done` values are `1..5` in order; `total === 5` each time; the set of results equals the returned array |
| M5 | `mapPool on empty input resolves to an empty array` | `mapPool([], 4, fn, onDone)` | `[]`; fn and onDone never called |

## Expected RED
Run `node --test test/unit/sandbox.test.mjs test/unit/dsda.test.mjs`. The existing R1 replayArgs
test still passes.

| Tests | Before the code exists |
|---|---|
| S1-S6 | fail: `ERR_MODULE_NOT_FOUND ... test/helpers/sandbox.mjs` (lazy import inside each test) |
| R1-R5 | fail: same `ERR_MODULE_NOT_FOUND` (they need the sandbox) |
| F1-F5 | **pass** (they describe existing footerWads behaviour; probed) |
| M1-M5 | **pass** (they describe existing mapPool behaviour; probed) |

To check that the passing tests can fail, break the code by hand and revert, without committing:
make `mapPool` write `out.push` instead of `out[i]` and M1 fails; set `jobs+1` workers and M2 fails;
start the marker scan at stride 1 and F2 fails.

## Notes
- Duplication: `footerWads` repeats `parseDemo`'s marker scan (stride = ticSize x players, from
  headerSize). F1-F5 pin its behaviour, so the refactor step can safely make one helper (e.g.
  `findMarker(buf, header)` in `demo.mjs`). The refactor is optional.
- node:test runs each file in its own process, so changing env per file is safe. Tests in one
  file run one after another, which keeps env changes from overlapping.
- No real demos, no real `data/`, no dsda-doom launch. The only child process (S6) is
  `process.execPath`.
