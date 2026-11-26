# AC1 — Code plan: `npm test` runs the unit tier

Tests (the spec): `test/unit/harness.test.mjs` (6, RED: no `package.json`),
`test/unit/demo.test.mjs` (15, already pass — characterisation of `scripts/lib/demo.mjs`).

## Changes

### `package.json` (new, repo root)
Exactly the contract in `test-plan.md` "Interfaces assumed":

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

- Globs double-quoted (JSON-escaped `\"`), never single quotes (cmd.exe passes `'` through and
  `node --test` then reports `tests 0`, exit 0).
- `test:all` is one `node --test` with both globs, in that order (the test checks the order).
- No `dependencies` / `devDependencies`, no `version`, no `main`. No reporter flags.
- 2-space indent, trailing newline. No `package-lock.json` is needed (no dependencies); do not run
  `npm install`.

### `CHANGELOG.md`
Required by CLAUDE.md for every change. Under `## [Unreleased]` → `### Added` (add as the first
bullet of the existing `### Added` group):

```
- Test harness (B-01, in progress): root `package.json` (ESM, Node >= 24, no dependencies) with
  `npm test` (unit tier, `test/unit/**/*.test.mjs`), `npm run test:integration` and
  `npm run test:all`; first unit tests for the time and demo-number helpers
  (`test/unit/demo.test.mjs`) and the harness contract (`test/unit/harness.test.mjs`).
```

Do not cite B-01 as done and do not touch `docs/backlog.html` — that happens when the whole
feature closes.

### Nothing else
- No source change: `formatTics`, `parseTime`, `demoNumber`, `TICRATE` already behave as tested.
- No `test/integration/` directory or placeholder: the empty glob gives `tests 0`, exit 0
  (verified).
- `.gitignore`: no change. `node_modules/` is already ignored; there is nothing else to ignore
  (no lockfile with zero deps; coverage output belongs to AC16).
- `CLAUDE.md` Testing section ("Harness not built yet") — leave for the feature's close / the
  AC that finishes the setup, unless the user wants it updated now. Not required by any test.

## Minimal — deliberately left for later ACs
- `test:slow` and `coverage` scripts (AC16).
- `scripts/lib/config.mjs`, `test/helpers/`, `test/fixtures/`, integration tests (later ACs).

## Risks
- **`"type": "module"` affecting existing code**: none. Every script in the repo is `.mjs`
  (`scripts/*.mjs`, `scripts/lib/**`, `output/analysis/*.mjs`, tests); `.mjs` is always ESM
  regardless of `type`. There are no `.js` / `.cjs` files outside the `dsda-doom/` submodule, and
  none inside it either. Checked: with the planned `package.json` in a copy of the repo,
  `node scripts/demo.mjs` still prints its usage line.
- **Silent zero-test pass**: covered by the harness test (double quotes, no `'`) and by the
  GREEN check below requiring `tests 21`, not just exit 0.
- **Recursion / scope**: the unit glob does not reach `test/integration/`; no test spawns npm.

## Order
1. Create `package.json` as above.
2. `node --test test/unit/harness.test.mjs` → 6/6 pass.
3. `npm test` → `tests 21`, `pass 21`, `fail 0`, exit 0.
4. `npm run test:integration` → `tests 0`, `fail 0`, exit 0.
5. `npm run test:all` → `tests 21`, `pass 21`, exit 0.
6. Add the `CHANGELOG.md` entry.

Steps 3–5 were dry-run in a scratch copy of the repo with this exact `package.json`
(Node 24.19.0, npm via cmd.exe): results as stated.

## Tests believed wrong
None. The harness tests match the feature plan and test plan.
