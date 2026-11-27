# AC6 test plan: fake dsda-doom and `playDemo`

New: `test/helpers/fake-dsda.mjs` (stub) and a small launch helper in `scripts/lib/dsda.mjs`
(approved decision: an exe setting ending in `.mjs`/`.js` is run as `process.execPath <script> <args>`).
Today `playDemo` calls `spawn(exe, args)` directly, so the stub cannot start at all (Windows:
`spawn UNKNOWN`/`EFTYPE`; POSIX: `EACCES`; or ENOENT while the stub file is missing). `run()`
turns that into `code -1`, so every test that needs the stub is RED. P7 is a characterization
test that already passes (see Expected RED).

## Interfaces assumed (contract for the code planner)

### `scripts/lib/dsda.mjs`
```js
export function exeCommand(exe, args) -> { command, args }
// exe ends in .mjs or .js (extension matched case-insensitively) -> { command: process.execPath, args: [exe, ...args] }
// otherwise                                                    -> { command: exe, args }
```
`run()` (and so `playDemo`) spawns `command`/`args` from `exeCommand`. No shell, and no parsing
of command strings. The child inherits `process.env` as it does now, which is how the scenario
env var reaches the stub. `playDemo`'s signature, result shape and messages stay as they are.

### `test/helpers/fake-dsda.mjs` (a Node script; tests never import it)
- Reads JSON from the file named by `process.env.DRA_FAKE_DSDA_SCENARIO`. If the var is unset or
  the file is missing, it writes a message to stderr and exits 97.
- Scenario fields (all optional):
  ```js
  { argsFile: '<abs path>',   // stub writes JSON { args: process.argv.slice(2), cwd: process.cwd() } here
    files: { 'levelstat.txt': '...', 'analysis.txt': '...', 'trace.csv': '...' }, // written into cwd
    stdout: '', stderr: '',   // written as given
    exitCode: 0,              // default 0
    hang: false }             // true: never exits (e.g. setInterval), after recording args
  ```
- Order: record args first (always, so a hanging or failing run still leaves a record), then
  write files, then stdout/stderr, then hang or exit with `exitCode`. stderr must be flushed
  before exit: set `process.exitCode` and let the script end, rather than calling
  `process.exit()` straight after writing.
- No dependencies; works on Windows and POSIX.

### Test-local helpers (inside `test/unit/dsda.test.mjs`)
- `FAKE = fileURLToPath(new URL('../helpers/fake-dsda.mjs', import.meta.url))`
- `useScenario(t, sb, scenario) -> argsFile`: `argsFile = join(sb.root, 'fake-dsda', 'args.json')`;
  `sb.write('fake-dsda/scenario.json', JSON.stringify({ argsFile, ...scenario }))`; set
  `process.env.DRA_FAKE_DSDA_SCENARIO` to that path and restore the earlier value in `t.after`.
  (`spec.env` cannot hold this path because the sandbox root is only known after creation.)
- `readArgs(argsFile) -> { args, cwd }` (JSON.parse of the file).
- `stubSandbox(t, extra = {})` = `withSandbox(t, { dsdaExe: FAKE, wads: { 'DOOM2.WAD': '', 'Map.wad': '' },
  demos: { 'run.lmp': buildDemo({ tics: 5, footer: { cmdline: '-iwad "doom2.wad" -file "map.wad"' } }) }, ...extra })`.
  The footer names are lower case on purpose, so the `-iwad`/`-file` checks also show that names
  resolve case-insensitively.
- Reuse the existing `inside`, `valueAfter`, `loadDsda`, `loadSandbox` and `buildDemo`. Fixtures:
  `test/fixtures/levelstat-189.txt` (MAP04, 6:10.17, 12956 tics, K 224/224, I 43/114, S 3/3)
  and `test/fixtures/analysis-189.txt` (category `UV Max`). Read them with
  `readFileSync(new URL('../fixtures/...', import.meta.url), 'latin1')`.
- Call `playDemo` without `exe` and `wadDirs`, so the sandboxed `getConfig()` supplies both
  (dsdaExe = stub, wadDir = sandbox wads). The exception is P8, which passes `exe`.

## Files
- **New** `test/helpers/fake-dsda.mjs` (above).
- **Extend** `test/unit/dsda.test.mjs`: add `describe('exeCommand')` and
  `describe('playDemo with fake dsda-doom')`. Add imports as needed (`existsSync`, `readFileSync`,
  `fileURLToPath`, `basename`, `buildDemo`). Leave the existing describes and the file-level
  `beforeEach`/`afterEach` as they are. Update the header comment, which says the file never
  launches anything: it now launches the stub, but never the real dsda-doom.
- **Modify** `scripts/lib/dsda.mjs`: add `exeCommand` and use it in `run()`.
- `test/helpers/sandbox.mjs`: no change needed (`dsdaExe` and `write` already cover this).

## Cases

### describe('exeCommand'): pure
| # | Test | Action | Assertion |
|---|---|---|---|
| E1 | `exeCommand runs .mjs and .js scripts with the current node` | `exeCommand('/x/fake.mjs', ['-a','b'])`, `exeCommand('/x/f.JS', [])` | `{ command: process.execPath, args: ['/x/fake.mjs','-a','b'] }` and `{ command: process.execPath, args: ['/x/f.JS'] }` |
| E2 | `exeCommand runs other executables directly` | `exeCommand('C:/g/dsda-doom.exe', ['-iwad','d.wad'])` | `{ command: 'C:/g/dsda-doom.exe', args: ['-iwad','d.wad'] }` |

### describe('playDemo with fake dsda-doom')
| # | Test | Setup | Action | Assertion |
|---|---|---|---|---|
| P1 | `playDemo reports a finished run from levelstat and analysis` | `stubSandbox`; scenario `files: { 'levelstat.txt': <fixture>, 'analysis.txt': <fixture> }` | `playDemo(join(paths.demos,'run.lmp'))` | `finished === true`, `file 'run.lmp'`, `map 'MAP04'`, `time '6:10.17'`, `timeTics 12956`, `kills '224/224'`, `items '43/114'`, `secrets '3/3'`, `category 'UV Max'`, `message ''` |
| P2 | `playDemo passes the footer WADs and replay flags to dsda-doom` | as P1 | `playDemo(...)`, then `readArgs` | `-iwad` value `=== join(paths.wads,'DOOM2.WAD')`; the value after `-file` `=== join(paths.wads,'Map.wad')`; `-fastdemo` value is the demo path; `-nodraw -nosound -nomusic -levelstat -analysis` present; `-trace` absent; `-config`/`-data`/`-save` values each satisfy `inside(cwd, v)` |
| P3 | `playDemo removes its work dir afterwards` | as P1 | `playDemo(...)`, then `readArgs` | `basename(cwd)` starts with `dra-play-`; `existsSync(cwd) === false` |
| P4 | `playDemo copies the trace to traceTo` | scenario `files: { levelstat, 'trace.csv': 'tic,x\n1,2\n' }` | `playDemo(demo, { traceTo: join(sb.root,'out.csv') })` | args contain `-trace` followed by `trace.csv`; `r.trace === traceTo`; file content `=== 'tic,x\n1,2\n'`; `finished === true`; `message === ''` |
| P5 | `playDemo reports a missing trace` | scenario `files: { levelstat }` only | `playDemo(demo, { traceTo })` | **first** `existsSync(argsFile) === true` (the stub ran); `finished === true`; `message` matches `/no trace written/`; `'trace' in r === false`; `existsSync(traceTo) === false` |
| P6 | `playDemo reports a non-zero exit with stderr` | scenario `exitCode: 3, stderr: 'boom: bad wad\n'`, no files | `playDemo(demo)` | `finished === false`; `message === 'exit 3: boom: bad wad'` |
| P7 | `playDemo reports a demo without footer CMDLINE` | `stubSandbox(t, { demos: { 'bare.lmp': buildDemo({ tics: 5 }) } })`; empty scenario | `playDemo(join(paths.demos,'bare.lmp'))` | `finished === false`; `message` matches `/no footer CMDLINE/`; `existsSync(argsFile) === false` (stub never launched) |
| P8 | `playDemo kills a hanging dsda-doom and reports a timeout` | scenario `hang: true` | `t0 = Date.now(); playDemo(demo, { exe: FAKE, timeoutMs: 300 })` | `finished === false`; `message` matches `/timeout/`; `Date.now() - t0 < 5000`; argsFile exists (the stub really ran); `existsSync(readArgs(argsFile).cwd) === false` |

Each test has its own sandbox, so its own scenario and args file. Total: 10 tests.

## Expected RED
Run `node --test test/unit/dsda.test.mjs`. The existing replayArgs, resolveWad, footerWads and
mapPool tests keep passing.

| Test | Before the code exists |
|---|---|
| E1, E2 | `TypeError: exeCommand is not a function` (not exported) |
| P1 | `finished`: expected `true`, got `false` (message `exit -1: Error: spawn ...`) |
| P2, P3 | `readArgs` throws ENOENT: no args file, because the stub never started |
| P4 | `r.trace`: expected the traceTo path, got `undefined` |
| P5 | `existsSync(argsFile)`: expected `true`, got `false`. Without this guard P5 would pass for the wrong reason: today the "no trace written" message is set before the exit check |
| P6 | `message`: expected `'exit 3: boom: bad wad'`, got `'exit -1: Error: spawn ...'` |
| P7 | **already passes**: the footer check throws before any launch. It is a characterization test, kept because the AC lists it. To check it can fail, remove the `throw` in `playDemo` by hand: the test then fails |
| P8 | `message` does not match `/timeout/` (it is `exit -1: Error: spawn ...`), and argsFile is missing |

## Notes / ambiguities
- Timeout on Windows: `child.kill()` on a direct `node` child (no shell) ends it, and `close`
  fires. Today the message comes out as `exit null: timeout after 0.3s`. Only `/timeout/` is
  asserted, so the planner may tidy the wording, but it must keep the word "timeout".
- P8 passes `exe: FAKE` on purpose, so the `opts.exe` route is covered too. The other tests use
  the config route.
- Paths: compare `cwd` and the `-config/-data/-save` values with `inside()`, never with string
  equality. `inside()` uses `path.relative`, which is case-insensitive on Windows. The child's
  `process.cwd()` may be written differently from `tmpdir()`.
- Speed: each launch is one `node` startup (about 50-100 ms), and P8 waits 300 ms. The block
  adds about 1 s.
- Out of scope (not in the AC): `keepWorkDir`, `unparsed levelstat`, deh resolution, explicit
  `opts.iwad/pwads`.
