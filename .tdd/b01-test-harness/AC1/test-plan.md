# AC1 — Harness runs: `npm test` executes unit tests (time and demo-number helpers)

Test plan. Tier: unit. Runner: `node:test` + `node:assert/strict`, no dependencies, Node 24.

## Findings that shape the plan (checked on this machine, Node 24.19.0 / npm 11.17.0)
- npm runs scripts through `cmd.exe` here (`script-shell` unset). `node --test` expands globs
  itself (no shell globbing needed).
- **Single-quoted globs are a silent trap on Windows**: `node --test 'test/unit/**/*.test.mjs'`
  under cmd.exe passes the quotes through literally, matches nothing, reports `tests 0` and
  **exits 0**. The unit tier would "pass" without running anything.
- **Double-quoted globs** (`\"test/unit/**/*.test.mjs\"` in JSON) work under cmd.exe and under a
  POSIX shell (where an unquoted `**` would be expanded by the shell without globstar and miss
  top-level files). Unquoted also works under cmd.exe, but is not portable. Use double quotes.
- A glob matching no files (including a missing `test/integration/` directory, which git cannot
  track while empty) gives `tests 0`, exit 0. So `npm run test:integration` passes with an empty
  tier without any placeholder file. No placeholder is planned.
- A failing test gives exit 1 through `npm run`, so failures propagate.
- `npm test` today: `npm error enoent Could not read package.json` (no package.json in the repo
  or any parent dir).
- Existing functions already give the expected values: `formatTics(12956)` = `6:10.17`,
  `formatTics(0)` = `0:00.00`, `formatTics(2100)` = `1:00.00`, `formatTics(2099)` = `0:59.97`,
  `formatTics(22771)` = `10:50.60`, `formatTics(126000)` = `60:00.00`;
  `parseTime(formatTics(t)) === t` for every t in 0..50000; `demoNumber` as in the cases below.

## Cases

### `test/unit/harness.test.mjs` — the harness contract (this is what makes RED meaningful)
Setup for all: `pkgPath = fileURLToPath(new URL('../../package.json', import.meta.url))`; read and
`JSON.parse` it inside each test (or a small `readPackage()` local helper) so a missing file fails
each test with a clear message rather than crashing the file at import time.
Helper (local to the file): `globsOf(script)` = the list of double-quoted arguments in a script
string, e.g. `[...script.matchAll(/"([^"]+)"/g)].map(m => m[1])`.

| Test name | Setup | Action | Assertion |
|---|---|---|---|
| `package.json exists at the repo root and is valid JSON` | — | `existsSync(pkgPath)`, `JSON.parse(readFileSync(pkgPath, 'utf8'))` | `assert.ok(existsSync(pkgPath), 'package.json missing at repo root')`; parse does not throw; result is an object |
| `package.json declares an ES module package for Node 24 or newer` | read pkg | read `type`, `engines.node` | `pkg.type === 'module'`; `pkg.engines.node` matches `/^>=\s*24(\.0){0,2}$/` |
| `npm test runs only the unit tier` | read pkg | `s = pkg.scripts.test` | `s` starts with `node --test`; `globsOf(s)` deep-equals `['test/unit/**/*.test.mjs']` |
| `npm run test:integration runs only the integration tier` | read pkg | `s = pkg.scripts['test:integration']` | starts with `node --test`; `globsOf(s)` deep-equals `['test/integration/**/*.test.mjs']` |
| `npm run test:all runs the unit and integration tiers together` | read pkg | `s = pkg.scripts['test:all']` | starts with `node --test`; `globsOf(s)` deep-equals `['test/unit/**/*.test.mjs', 'test/integration/**/*.test.mjs']` |
| `test globs are double-quoted so they work under cmd.exe` | read pkg | for each of `test`, `test:integration`, `test:all` | script contains no `'` (single quote); every token containing `*` is inside double quotes (i.e. `s.replace(/"[^"]*"/g, '')` contains no `*`) |

Not tested by spawning npm on purpose: a unit test that runs `npm test` would recurse, and one
that runs the integration glob would start executing real-file tests inside the unit tier once
AC14 adds them. The run-level behaviour is checked by the verification commands below.

### `test/unit/demo.test.mjs` — time and demo-number helpers (`scripts/lib/demo.mjs`)
Import: `import { formatTics, parseTime, demoNumber, TICRATE } from '../../scripts/lib/demo.mjs'`.
Group with `describe('formatTics')`, `describe('parseTime')`, `describe('demoNumber')` so later
ACs (AC3, AC4) can add their own `describe` blocks to the same file.

| Test name | Setup | Action | Assertion |
|---|---|---|---|
| `formatTics formats 12956 tics as 6:10.17` | — | `formatTics(12956)` | `=== '6:10.17'` |
| `formatTics formats 0 tics as 0:00.00` | — | `formatTics(0)` | `=== '0:00.00'` |
| `formatTics formats exactly one minute as 1:00.00` | — | `formatTics(60 * TICRATE)` (2100) | `=== '1:00.00'` |
| `formatTics pads seconds below ten and stays under the minute one tic before it` | — | `formatTics(2099)` | `=== '0:59.97'` |
| `formatTics formats runs over ten minutes with two-digit minutes` | — | `formatTics(22771)` | `=== '10:50.60'` |
| `formatTics keeps counting minutes past an hour` | — | `formatTics(126000)` | `=== '60:00.00'` |
| `parseTime converts 6:10.17 to 12956 tics` | — | `parseTime('6:10.17')` | `=== 12956` |
| `parseTime ignores surrounding whitespace` | — | `parseTime(' 6:10.17 \n')` | `=== 12956` |
| `parseTime accepts whole seconds` | — | `parseTime('6:10')` | `=== 12950` |
| `parseTime round-trips every formatted tic count` | — | for t in 0..50000: `parseTime(formatTics(t))` | `=== t` for all (collect mismatches, `deepEqual(mismatches, [])` so a failure lists them) |
| `parseTime returns null for text that is not m:ss` | — | `parseTime(x)` for `''`, `'abc'`, `'6:10.17x'`, `'-1:00'`, `'6'` | each `=== null` |
| `demoNumber reads the number from strg04m-00189.lmp` | — | `demoNumber('strg04m-00189.lmp')` | `=== 189` |
| `demoNumber is case-insensitive about the .lmp extension` | — | `demoNumber('STRG04M-00189.LMP')` | `=== 189` |
| `demoNumber works on a full path` | — | `demoNumber('C:/demos/strg04m-00007.lmp')` | `=== 7` |
| `demoNumber returns null for names without a number` | — | `demoNumber(x)` for `'strg04m.lmp'`, `'foo-.lmp'`, `'strg04m-00189'`, `'strg04m-00189.txt'` | each `=== null` |

The round-trip loop over 50,001 values runs in a few milliseconds; keep it (it is the strongest
form of "parseTime round-trips").

Totals: 6 harness tests + 15 helper tests = 21 tests.

## Files
- Create `package.json` (repo root) — owned by the code step, but its contract is fixed here (see
  Interfaces assumed).
- Create `test/unit/harness.test.mjs`.
- Create `test/unit/demo.test.mjs` (AC3 and AC4 extend it later).
- No helpers or fixtures in this AC (`test/helpers/`, `test/fixtures/` arrive in later ACs).
  Do not create `test/integration/`; an empty glob already passes.

## Expected RED
Run before `package.json` exists:

| Command | Expected result |
|---|---|
| `npm test` | Fails before running anything: `npm error enoent Could not read package.json: ... doom-run-analyzer\package.json`. This is the AC's main RED. |
| `npm run test:integration`, `npm run test:all` | Same npm ENOENT error. |
| `node --test test/unit/harness.test.mjs` | All 6 tests fail, exit 1. First test: `AssertionError: package.json missing at repo root`. The other 5 fail on reading it (`ENOENT: no such file or directory, open '...\package.json'`) — acceptable, same cause, and each names the missing file. |
| `node --test test/unit/demo.test.mjs` | **Passes (15/15)** — the functions already exist. These are characterisation tests of existing code, written test-first only in the sense that the harness does not yet exist. This is expected and not a planning error: the behaviour under test in this AC is "the harness runs them", and its RED is the two rows above. |

To confirm the helper tests are not vacuous, the RED step should briefly sanity-check one of
them fails when the expectation is wrong (e.g. temporarily run `node -e` with
`assert.equal(formatTics(12956), '6:10.18')`), without editing source files. Optional.

GREEN check (after `package.json` is added):
- `npm test` → `tests 21`, `pass 21`, `fail 0`, exit 0 (the count proves the glob reached both
  files; a `tests 0` result is a failure of this AC even with exit 0).
- `npm run test:integration` → `tests 0`, `fail 0`, exit 0.
- `npm run test:all` → `tests 21`, `pass 21`, exit 0.
- `node --test test/unit/demo.test.mjs` → `tests 15`, pass.

## Interfaces assumed
- `package.json` at the repo root, minimally:
  ```json
  {
    "name": "doom-run-analyzer",
    "private": true,
    "type": "module",
    "engines": { "node": ">=24" },
    "scripts": {
      "test": "node --test \"test/unit/**/*.test.mjs\"",
      "test:integration": "node --test \"test/integration/**/*.test.mjs\"",
      "test:all": "node --test \"test/unit/**/*.test.mjs\" \"test/integration/**/*.test.mjs\""
    }
  }
  ```
  Extra flags before the globs (e.g. a reporter) are allowed by the tests as long as the script
  starts with `node --test` and the double-quoted arguments are exactly the globs listed.
  `name` / `private` are recommended, not asserted. No `dependencies`/`devDependencies`.
  `test:slow` and `coverage` are AC16's.
- From `scripts/lib/demo.mjs` (existing, unchanged): `formatTics(tics: number): string`,
  `parseTime(text: string): number | null`, `demoNumber(fileName: string): number | null`,
  `TICRATE = 35`.

## Ambiguities / notes for the code planner
- "test:all runs both" — planned as one `node --test` with both globs (one summary, files run in
  parallel) rather than `npm test && npm run test:integration`. The harness test asserts the
  single-invocation form; change the test if the other form is preferred.
- `parseTime` rejecting negative / malformed input and `formatTics` past an hour are current
  behaviour, not stated in the AC; they are pinned here as boundary cases of the same functions.
- The harness test pins `engines.node` to `>=24` (optionally `>=24.0.0`); a looser range such as
  `>=22` would fail it, matching the AC.
