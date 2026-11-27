# AC6 code plan: exeCommand + run() launch fix

Tests (spec): `test/unit/dsda.test.mjs` describes `exeCommand` (E1, E2) and
`playDemo with fake dsda-doom` (P1-P8). The stub `test/helpers/fake-dsda.mjs` already exists
(written in RED). Never edit the tests or the stub.

## Changes

### `scripts/lib/dsda.mjs`
1. Add, above `run()`:
   ```js
   // How to launch an exe setting: a .mjs/.js script runs under the current node (used by the
   // test stub); anything else is spawned directly. No shell, no command-string parsing.
   export function exeCommand(exe, args) {
     return /\.(mjs|js)$/i.test(exe)
       ? { command: process.execPath, args: [exe, ...args] }
       : { command: exe, args };
   }
   ```
   Return a fresh object; `args` for the direct case may be the same array (E2 uses deepEqual).
2. Change `run(exe, args, cwd, timeoutMs)`:
   ```js
   function run(exe, args, cwd, timeoutMs) {
     return new Promise((resolvePromise) => {
       const cmd = exeCommand(exe, args);
       let child;
       try {
         child = spawn(cmd.command, cmd.args, { cwd, windowsHide: true });
       } catch (err) {
         // spawn can throw synchronously (e.g. EFTYPE/ENOENT on Windows); report it like 'error'.
         resolvePromise({ code: -1, stdout: '', stderr: String(err) });
         return;
       }
       ... rest unchanged (stdout/stderr collection, timer, 'close', 'error') ...
     });
   }
   ```
   No `shell` option. Env is inherited (default), which is how `DRA_FAKE_DSDA_SCENARIO` reaches
   the stub. Keep the timeout text `timeout after Ns` (P8 matches `/timeout/`).
3. `playDemo`: no change. Signature, result shape and messages (`exit <code>: <stderr>`,
   `no trace written ...`, `no footer CMDLINE ...`, timeout) stay as they are.

### `CHANGELOG.md` (under `## [Unreleased]`)
- **Added**: `exeCommand(exe, args)` in `scripts/lib/dsda.mjs` (a `.mjs`/`.js` exe setting runs
  under the current node); fake dsda-doom test stub `test/helpers/fake-dsda.mjs` driven by
  `DRA_FAKE_DSDA_SCENARIO`; `playDemo` tests against it (B-01 AC6).
- **Fixed**: `run()` in `scripts/lib/dsda.mjs`: a synchronous `spawn` throw (Windows
  EFTYPE/ENOENT) escaped the Promise executor's error handling; it is now reported as
  `exit -1: <error>` like an async spawn error (B-01 AC6).

## Minimal
Only `exeCommand` + the launch/try-catch in `run()`. Left out (not in AC6): message tidying for
the timeout (`exit null: ... timeout after 0.3s` is acceptable), `keepWorkDir`, deh resolution,
`unparsed levelstat`, explicit `opts.iwad/pwads` tests.

## Risks
- Real dsda-doom (`.exe`) path unchanged: `exeCommand` returns exe/args as-is (E2).
- Double resolve (`error` then `close`) is harmless: a Promise settles once. Same as today.
- Timeout on Windows: `child.kill()` on the direct `node` child ends it and `close` fires (no
  shell wrapper, so no orphan). P8 asserts < 5 s and the work dir is removed by `finally`.
- Existing replayArgs/resolveWad/footerWads/mapPool tests do not touch `run()`.

## Order
1. Add `exeCommand` -> `node --test test/unit/dsda.test.mjs`: E1, E2 green.
2. Use it in `run()` with the try/catch -> P1-P8 green.
3. CHANGELOG entry -> `npm test` (expect 162/162).
