# AC11 test plan: intent.csv applies to the user's demos; owner-qualified lines name a player's demo

Decision assumed (feature-plan open question 5, recommended option): an owner-qualified line `someplayer/<file>,<code>`
sets that player's row; a plain line stays the user's only; a line naming a file that exists for no owner (or for that
owner) stays a warning.

## Cases

Unit tier, `test/unit/category.test.mjs`, new describe `applyIntent: an owner-qualified line names a player's demo (BL19 AC11)`.
Fixtures use the existing `row()` helper. `applyIntent` recomputes `intended` from the file name, so the expectations
below are the overrides; the name-derived default is only the starting point.

| Test name | Setup | Action | Assertion |
|---|---|---|---|
| an owner-qualified intent line sets that player's row and the plain line still sets the user's | user `strg04m-00189.lmp` (owner ''), player `strg04m-00189.lmp` (owner `someplayer`) | lines `strg04m-00189,o` and `someplayer/strg04m-00189,os` | user intended `o`; player intended `os`; warnings `[]` |
| an owner-qualified line sets only the named owner's row in either row order | same two rows, player row first, then user row | one line `someplayer/strg04m-00189,o` (run twice, rows reversed) | player `o`, user unchanged (`m`) both times |
| an owner-qualified line matches the owner and the file case-insensitively, with or without `.lmp` | player row `strg04m-00189.lmp` | line `SomePlayer/STRG04M-00189.LMP,o` | player intended `o`, no warnings |
| an owner-qualified line for a file the named owner lacks warns and changes no row | user `strg04m-00189.lmp`; player `someplayer` has only `strg04m-00190.lmp` | line `someplayer/strg04m-00189,o` | warnings `['no demo named someplayer/strg04m-00189']`; both rows unchanged |
| an owner-qualified line for a file that exists for no owner warns and changes no row | only user `strg04m-00189.lmp` | line `nobody/strg04m-00189,o` | warnings `['no demo named nobody/strg04m-00189']`; user row unchanged |
| an owner-qualified line with an unknown code warns and changes no row | player row `strg04m-00189.lmp` | line `someplayer/strg04m-00189,zz` | warnings `['unknown category code "zz" for someplayer/strg04m-00189 (ignored)']`; player row unchanged |
| a malformed owner-qualified line warns and changes no row | user and player rows as above | lines `a/b/strg04m-00189,o` and `/strg04m-00189,o` | warnings `['no demo named a/b/strg04m-00189', 'no demo named /strg04m-00189']`; no row changed |

Run-level tier, `test/unit/category-run.test.mjs`, new `test(...)` inside the AC7 describe
`processDemos: a player's demo leaves the user's run folders and rows alone (BL19 AC7)`, in a new sub-describe
`an owner-qualified intent line names a player's demo (BL19 AC11)` (reuses `bothFinished`, `intentFor`, `run`, `MAP`, `PLAYER`):

| Test name | Setup | Action | Assertion |
|---|---|---|---|
| an owner-qualified intent line sets the player's index row and run.json and leaves the user's run.json | `bothFinished`, first run (both rows `m`) | `intentFor(ctx, 'file,code\nsomeplayer/strg04m-00189,o\n')`, `run(ctx, [], { maps: [MAP] })` | player index row `o`; `PLAYER_RUN/run.json` intended `o`; `USER_RUN/run.json` intended `m`; `r.warnings` `[]`; `fake.launches().length` still 2 |

## Files

- Edit `test/unit/category.test.mjs`: add the new describe after the AC7 describe (line ~1905). No helper needed.
- Edit `test/unit/category-run.test.mjs`: add one sub-describe inside the AC7 describe (after line ~1591). No helper needed.
- No source file touched in planning.

## Existing tests (checked, no edit)

- `category.test.mjs` 1882 `regression: an owner-qualified intent line does not change the user's row with the same file name`:
  still GREEN (asserts only the user's row, which the line does not touch). Keep it: it guards the AC11 rule that the
  owner line never reaches the user's row.
- `category.test.mjs` 1893 `an intent line for a file only a player has warns and changes no row` (plain line): GREEN
  guard. Plain lines stay user-only, so its warning `no demo named c.lmp` is unchanged.
- `category.test.mjs` 1901 (plain line with a player row first): GREEN guard, unchanged.
- `category-run.test.mjs` 1564 (plain line for the user's file leaves the player's run.json): GREEN guard, unchanged.
- `category-run.test.mjs` 1579 `regression: an owner-qualified intent line for a player's file changes neither the user's intended nor run.json`:
  still GREEN. It asserts only the user's index row, the user's run.json and the user's folder. The player's run.json
  now changes, which this test does not check. No edit needed; the new run-level test covers the player side.
- No existing test asserts the message `owner-qualified intent line not applied yet` (grep of `test/`), so no AC7 test
  must change because the warning goes away.

## Expected RED

- Row cases 1, 2, 3 (`category.test.mjs`): assertion on the player's intended fails, e.g. `expected 'os', got 'm'`.
  (The current code warns `owner-qualified intent line not applied yet` and changes no row.)
- Warning cases 4, 5, 6, 7: assertion on `warnings` fails, got `owner-qualified intent line not applied yet: ...`
  instead of `no demo named ...` / `unknown category code ...`. (The message is the only difference; rows already unchanged.)
  Note: case 7 expects both entries; the current code yields two "not applied yet" entries.
- Run-level test: `expected 'o', got 'm'` on the player's `run.json`; `r.warnings` also contains the "not applied yet" text.

GREEN guard set: existing AC7 tests above plus `npm test`.

## Interfaces assumed

- `applyIntent(index, intentRows) -> { index, warnings }`: signature unchanged (`scripts/lib/category.mjs`).
- Intent line `file` is `<owner>/<file>` (exactly one `/`, non-empty owner) or `<file>`. Owner matched to `row.owner`
  case-insensitively (rows store lower case); file matched as today (`demoKey`, with or without `.lmp`).
- Warning texts: `no demo named <owner>/<file>` (unknown for that owner), `unknown category code "<c>" for <owner>/<file> (ignored)`,
  and a malformed owner part warns as `no demo named <raw line file>`.
- `category-run.mjs` call site unchanged (it already passes `intentRows` and prints warnings).

## Commands

- `node --test test/unit/category.test.mjs`
- `node --test test/unit/category-run.test.mjs`
- `npm test`

## Choices for the user

- The warning wording: this plan uses `no demo named <owner>/<file>` (same as plain lines) instead of keeping the
  "not applied yet" text. The "not applied yet" wording is removed with the code.
- Malformed owner parts (`a/b/x`, `/x`) warn rather than fall back to the user's row.
