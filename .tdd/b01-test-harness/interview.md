# Test harness and unit tests — interview

Confirmed by the user on 2026-11-26 ("we can go with what we have and move forward").

## From the backlog
**B-01 — Test harness and unit tests** (Foundations, size L, priority 1).
First `/tdd` feature: `package.json` scripts, synthetic demo/WAD builders, unit tests for
`scripts/lib/`, integration tests against the known strg04m answers. Everything below lands with tests.

Detailed design already agreed in `docs/test-plan.html`
(https://claude.ai/artifact/M9jZM3pTDBVRi9jcMKyqzH) and the Testing section of `CLAUDE.md`:
Node's built-in `node:test` + `node:assert/strict`, no test dependencies; unit tier on synthetic
data, integration tier on real files that skips when they're missing; per-module cases for
`lib/demo.mjs`, `lib/dsda.mjs`, `lib/wad/*`; named regression tests; integration known answers.

## Problem
The analyzer has no tests. Parsing bugs were found by hand during development (CRLF in
`info.c`, the imp's flags line, DeHackEd default labels, player starts, monster drops, trace
CRLF). Every later backlog item should land with tests, so the harness and coverage of existing
code come first.

## Done looks like
- `npm test` runs the unit tier in well under a second on any machine (no real demos/WADs/exe).
- `npm run test:integration` checks real results: triage of strg04m = 708 demos, 0 errors;
  strg04m-00189 replays to 6:10.17, K 224/224, I 43/114, S 3/3, UV Max; trace build stays in sync
  (12,956 tic rows, 579 events, exit on tic 12,955); prepare-map STRG MAP04 passes every
  validation check. Skips with a clear message when a real file is missing.
- `npm run test:all` runs both; `npm run test:slow` runs the opt-in batch check;
  `npm run coverage` prints a report.
- Each bug listed in the test plan's regression table has a test named `regression: <what broke>`.

## Scope
- In: the whole test plan — harness (`package.json`, helpers, fixtures), unit tests for every
  `scripts/lib/` module, regression tests, integration tests, opt-in slow test, coverage script.
- In: the config/mocking work below, since tests depend on it.
- Out: one-off scripts in `output/analysis/` (not tested); the dsda-doom C code (covered only
  indirectly by the trace-sync integration test); CI (no remote yet).
- Deferred: coverage threshold enforcement.

## Inputs and outputs
- Test layout: `test/unit/**` mirroring `scripts/lib/`, `test/integration/`, `test/helpers/`,
  `test/fixtures/` (small text samples only).
- `package.json`: `"type": "module"`, scripts `test`, `test:integration`, `test:all`, `test:slow`,
  `coverage`; `engines.node >= 24`.

## Isolation and mocking (decided)
- **Config module** `scripts/lib/config.mjs` holds every external location (data dir, user's
  dsda-doom exe, trace exe, user wads dir, demos dir). Defaults are today's paths; environment
  variables override them (`DRA_DATA_DIR`, `DRA_DSDA_EXE`, `DRA_TRACE_EXE`, `DRA_WAD_DIR`,
  `DRA_DEMO_DIR`). No other module hard-codes a path. `prepare-map` writes `wad.json` under the
  configured data dir (today it always writes `data/<wad>/wad.json`, even with `--out`).
- **Sandbox helper**: creates a temporary mock tree per test (`data/`, `wads/`, `demos/`) with
  synthetic WADs and demos, points config at it, removes it afterwards.
- **Fake dsda-doom**: a small Node stub standing in for the game exe. Driven by the test, it writes
  chosen `levelstat.txt` / `analysis.txt` / `trace.csv`, exits with an error, or hangs (to test
  timeouts). Lets `playDemo`, `mapPool` and the `demo.mjs` subcommands be unit-tested.
- **Real-game integration tests** read the user's real exe, WADs and demos read-only, with the
  data dir pointed at a sandbox so `data/` is never modified.

## Edge cases and errors
- Integration tests skip (not fail) when an exe, WAD or demo is missing, naming what's missing.
- Demos whose footer names a renamed WAD (`sod.wad`, `MSCP.wad`, `mscp.wad`) are excluded from
  tests (CLAUDE.md, backlog B-05).

## Constraints
- Production changes are allowed only where a test needs them (split I/O from parsing, config
  module), keeping existing command behaviour identical; the integration tests confirm that.
- Unit tests must not read the user's demo folder, `data/`, or real WADs; reading the dsda-doom
  submodule source (`info.c`, `p_mobj.h`) is allowed.

## Testing
This feature is the tests. Unit tier runs on every change; integration tier on demand.

## Decisions made during the interview
- Commit after each finished AC → yes.
- Scope → whole test plan in this feature.
- Production changes for testability → yes, minimal.
- Coverage → report only.
- Isolation → env overrides plus mockable directories (sandbox + fake dsda exe).
- Slow 67-demo check → opt-in `npm run test:slow`.
- Anything else → nothing further.
- (During AC3) Identity → the WAD and map come from the demo file (header + footer); only the
  category comes from the file name. Folder names are ignored. Added as AC17.
- (After AC17) WAD identity → registry `data/wads.json` mapping gameplay-PWAD sets (order independent) to
  canonical ids named as the user names them (demo folder names: `lor`, not `id1`); aliases for renamed files;
  cosmetic PWADs (sounds/graphics/HUD, allowed by DSDA if they don't desync) are ignored for identity, either listed
  in the registry or detected by having no gameplay lumps. Added as AC18.
