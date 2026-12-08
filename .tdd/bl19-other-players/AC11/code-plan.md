# AC11 code plan: an owner-qualified intent line names a player's demo

Test plan: `AC11/test-plan.md`. RED: 7 `applyIntent` tests in `test/unit/category.test.mjs` (describe
`applyIntent: an owner-qualified line names a player's demo (BL19 AC11)`) and 1 run-level test in
`test/unit/category-run.test.mjs` (sub-describe `an owner-qualified intent line names a player's demo (BL19 AC11)`).

## Changes

### `scripts/lib/category.mjs`: `applyIntent(index, intentRows)` (signature unchanged, line ~308)

Replace the body. Each intent line is split at its first `/`:

- no `/`: owner `''` (the user), file = the trimmed line file.
- one `/`: owner = the part before it, trimmed and lower-cased; file = the part after it, trimmed.

Exact logic per line (`raw` = trimmed `line.file`, `code` = trimmed lower-case `line.code`):

1. Malformed owner: if there is a `/` and (owner is `''`, or file contains `/`), push
   `no demo named ${raw}` and `continue`. This must come before any lookup. Without it `/strg04m-00189` would
   fall through to `demoKey` (basename) and hit the user's row, and `a/b/strg04m-00189` would match `x` by basename.
2. Keys of the named owner: `keys = new Set(index.filter(r => str(r.owner) === owner).map(r => demoKey(r.file)))`.
   Rows store lower-case owners (splitOwner), so the compare is direct.
3. `key = [demoKey(file), demoKey(file + '.lmp')].find(k => keys.has(k))`. If undefined, push
   `no demo named ${raw}` and `continue` (the same text as the plain line today, now with the owner prefix as written).
4. `!isCategory(code)`: push `unknown category code "${code}" for ${raw} (ignored)` and `continue`.
5. `override.set(`${owner}|${key}`, code)`. Last valid line per owner and file wins.

Output rows: `k = `${str(r.owner)}|${demoKey(r.file)}``; `intended = override.has(k) ? override.get(k) : (intendedCode(r.file) ?? '?')`.
A player's line therefore never reaches the user's row (owner is part of the key), and a plain line (owner `''`)
reaches only the user's rows, as before.

Remove the `owner-qualified intent line not applied yet` branch and its comment, and the comment "intent lines
apply to the user's rows only (owner-qualified lines come later)". Replace with a comment naming the rule.

Warning texts after the change: `no demo named <raw>`, `unknown category code "<c>" for <raw> (ignored)`.
For plain lines they are byte-identical to today.

### `scripts/lib/category-run.mjs`: no change

The call at line ~405 already passes `intentRows` and prefixes each warning with `${g.dir}/intent.csv: `. The
run.json follows the row: `syncRunIntents` (line ~186) writes `intended` from `g.merged` into each finished run's
`run.json` (player folders are `<owner>_<time>_<stem>`, via `runFolderName`), and writeMap runs for the refreshed
map (`maps: [MAP]`). So the run-level RED test should turn green from `applyIntent` alone.

### Docs (at commit, not in the test step)

- `CHANGELOG.md` `[Unreleased]`: entry for BL19 AC11. The line 16 entry says owner-qualified lines are "skipped with a
  warning until BL19 AC11", which becomes stale and should be reworded in the new entry (not edited in place).
- `scripts/CLAUDE.md` (intent.csv rules, near line 119): document `someplayer/<file>,<code>`.
- `docs/data-layout.html` line ~84 and ~109 mention intent.csv: add the owner-qualified form if it lists the syntax.
- `docs/backlog.html`: BL19 is still in progress, so no backlog removal in this AC.

## Minimal

- Only `applyIntent` changes. Not in this AC: any new column, any change to `intendedCode`, `demoKey`, `identityOf`,
  `runFolderName`, `syncRunIntents`, or the replay path.
- No change to how an owner's intent affects views or attempts beyond what `intended` already drives (BL19 AC10).

## RED tests turned green

- `category.test.mjs`: rows (1) both lines sets user `o` and player `os`, warnings `[]`; (2) either row order;
  (3) case-insensitive and `.lmp`. Warnings (4) owner lacks file, (5) no owner has file, (6) unknown code,
  (7) malformed `a/b/x` and `/x`.
- `category-run.test.mjs`: the player's index row, the player's run.json `o`, the user's run.json `m`, `warnings` `[]`.

## Guards (GREEN before and after, must stay GREEN)

- `category.test.mjs` 1882 (owner line does not change the user's row, same file name), 1893 (plain line warns
  `no demo named c.lmp`, rows unchanged), 1901 (plain line, player row first, user `o`, warnings `[]`).
- `category-run.test.mjs` 1564 (plain line leaves the player's run.json), 1579 (owner line for a player's file
  asserts only the user's intended and run.json; still true).
- No test asserts the text `not applied yet` (grep of `test/`), so removing it breaks nothing.

## Risks

- Mismatched owner case in rows: if a row ever stores an upper-case owner, the direct compare misses it. splitOwner
  lower-cases, so this is not expected; a guard would be `str(r.owner).toLowerCase()`. Not added (keep it simple).
- Malformed lines with an empty file (`someplayer/`) warn `no demo named someplayer/`; no row matches an empty key.
- A player whose demo is listed in intent.csv with a plain line still gets only the warning (user-only rule kept).
- Warning order: the malformed check comes first, so `a/b/x` never reaches the code check.

## Order

1. Edit `applyIntent` in `scripts/lib/category.mjs` (steps 1-5 above, and the key of `override`).
2. `node --test test/unit/category.test.mjs`: expect the 7 AC11 tests and the AC7 guards to pass.
3. `node --test test/unit/category-run.test.mjs`: expect the new run-level test to pass; 1564 and 1579 stay green.
4. `npm test`.
5. Docs and CHANGELOG at commit time (see Docs).

## Choices for the user

- Warning wording for a player's missing file: the plan uses `no demo named someplayer/<file>` (the test fixes it).
- Owner match is case-insensitive (the test fixes it, and rows store lower case).
