# BL19 AC3: a demo's identity is its owner and its file name: code plan

Inputs: `AC3/test-plan.md`, the RED tests in `test/unit/category.test.mjs` (describe `identity of a demo: owner and file
name (BL19 AC3)`, line ~726) and `test/unit/category-run.test.mjs` (describe `processDemos: identity of a demo (BL19 AC3)`).
Production files: `scripts/lib/category.mjs`, `scripts/lib/category-run.mjs`. No other file changes.

## Changes

### 1. `scripts/lib/category.mjs`

**1a. New export `identityOf(row)`**, next to `demoKey` (line ~241):

```js
// Identity of a demo: its owner ('' for the user's demos) and its lower-case base name. Two players may own
// demos with one file name; the user's and a player's demo with one file name are two demos.
export const identityOf = row => `${str(row.owner)}/${demoKey(row.file)}`;
```

- `str` is the existing helper (already used in this file, e.g. `str(line.file)`); it maps undefined/null to `''`, so
  rows read from an index.csv written before the owner column existed give `/<file>`. Use `str(row.owner)`, not
  `row.owner ?? ''`, to match the file's style. (Equivalent result; `str` also covers null.)
- Owner is already lower case ([a-z0-9-]+ from `splitOwner`), so no case handling of the owner.
- `demoKey(row.file)` gives the lower-case base name, so `St04M602.LMP` and `st04m602.lmp` give the same identity.
- Expected: `identityOf({owner:'someplayer', file:'St04M602.LMP'})` = `'someplayer/st04m602.lmp'`;
  `identityOf({owner:'', file:'st04m602.lmp'})` = `'/st04m602.lmp'`.

**1b. `demoKey` stays exported, comment changed** to say it is the file name's key only (used by `applyIntent` and by
the pb/attempt lines in `category-run.mjs`). Its body does not change.

**1c. `mergeIndex(index, newRows)`** (line ~292): key by identity instead of file name.

```js
export function mergeIndex(index, newRows) {
  const byId = new Map();
  for (const r of [...index, ...newRows]) if (!byId.has(identityOf(r))) byId.set(identityOf(r), r);
  return [...byId.values()].sort(recordedOrder);
}
```

Existing row wins, sort unchanged. Same owner and file in any case still dedupe (identity lower-cases the file).

**1d. `applyIntent(index, intentRows)`** (line ~273): intent lines apply to the user's rows only (decision 2, approved
2026-12-07 as "intent restricted to user rows now"). Owner-qualified lines come in AC11.

Exact logic:

```js
export function applyIntent(index, intentRows) {
  const user = r => str(r.owner) === '';
  const keys = new Set(index.filter(user).map(r => demoKey(r.file)));
  const override = new Map(), warnings = [];
  for (const line of intentRows) {
    ...same parsing...
    const key = [demoKey(file), demoKey(file + '.lmp')].find(k => keys.has(k));
    if (key === undefined) { warnings.push(`no demo named ${file}`); continue; }
    ...same code check...
    override.set(key, code);
  }
  const out = index.map(r => {
    const k = demoKey(r.file);
    const o = user(r) && override.has(k);
    return { ...r, intended: o ? override.get(k) : intendedCode(r.file) ?? '?' };
  });
  return { index: out, warnings };
}
```

What changes, exactly:
- `keys` now holds only user rows' file names, so a line naming a file that exists only for a player gives the warning
  `no demo named <file>` (before, it set the override and gave no warning).
- Overrides are applied only to rows with owner `''`. Without the `user(r)` guard, a player's row with the same file name
  would take the user's override (`keys`/`override` are keyed by file name only).
- A player's row always gets `intendedCode(r.file) ?? '?'` (its name), until AC11 adds owner-qualified lines.
- Input rows are not mutated (same as before).

### 2. `scripts/lib/category-run.mjs`

Import (line 14-17): add `identityOf` to the import from `./category.mjs`. Keep `demoKey` in the import: it is still used in
`writeMap` (lines 215-220) and the pb lines (375-378), see 2c.

**2a. `processDemos`, step 4** (lines ~275-290): `seen` and `indexed` by identity.

```js
const seen = new Map(g.index.map(r => [identityOf(r), r.sha1]));
...
const key = identityOf(row);
const indexed = g.index.some(r => identityOf(r) === key && r.sha1 === row.sha1);
```

Rest of the block unchanged (`g.retraced` and `retraced.add(key)` now hold identities; they are only compared with `key`).

**2b. `processDemos`, step 6 retrace** (lines ~347-353):

```js
const fresh = new Set(g.newRows.map(identityOf));
const applied = applyIntent(mergeIndex(g.index.filter(r => !fresh.has(identityOf(r))), g.newRows), intentRows);
...
const byKey = new Map(g.merged.map(r => [identityOf(r), r]));
for (const job of [...g.finished, ...g.unfinished]) job.row = byKey.get(identityOf(job.row)) ?? job.row;
```

So a retrace of the user's demo removes only the user's old row and keeps the player's row with the same file name.

**2c. Not changed in this AC** (decision 3, AC8 owns them): `writeMap` attempts (`byFile`, `rows`, `keyed`, lines 215-220)
keep `demoKey`; the `pbs`/`hits` lines (375-378) keep `demoKey` (pb lines name a file and the view PB is user-only in
AC10). These are the remaining `demoKey` callers in `category-run.mjs`.

## Which RED test each change turns green

| Change | Tests it turns green |
|---|---|
| 1a `identityOf` | `identityOf keys a demo by its owner and lower-case file name`; `identityOf keeps the user's and a player's demo with one file name apart` |
| 1c `mergeIndex` | `mergeIndex keeps the user's and a player's demo with the same file name`; `mergeIndex keeps both rows whichever owner is merged first` |
| 2a `seen` / `indexed` | `processDemos replays the user's demo when a player's demo of the same name is indexed` (outcome `finished`); `processDemos does not index the user's demo as done because a player's same-bytes demo is indexed`; `processDemos rerun of the user's demo replays nothing when a player's same-named row is indexed` (outcome `indexed`) |
| 2b retrace `fresh` / `byKey` | `regression: a retrace of the user's demo keeps a player's row of the same file name` |
| 1d `applyIntent` | no RED test (the planned intent check is in AC11). Existing `applyIntent (BL12 AC16)` tests use owner `''` rows (the `row` helper defaults owner to `''`), so they stay green. |

Guards that stay green (must not turn red): `mergeIndex keeps one row for the same owner and file name in any case` and
`processDemos reports changed user bytes as an error and keeps the player's row`, plus the existing
`mergeIndex keeps one row per file and the existing row wins`.

Expected: all 8 RED tests turn green (2 identityOf, 2 mergeIndex, 3 processDemos, 1 retrace); the 3 guards stay green.

## Minimal

- Not in this AC: the attempts file keys (`writeMap`, AC8); the owner-qualified intent lines (AC11); the group split
  of a player's folder in `inspect()` (AC5); the two-batch test with `others/someplayer/` (AC5, decision 1 in the test plan).
- No new parameters, no new columns, no change to `INDEX_COLUMNS`, `indexRow`, `demoTarget` or `splitOwner`.

## Risks

1. **Old index.csv without the owner column.** `r.owner` is `undefined`; `str(r.owner)` gives `''`, so these rows keep
   their identity as the user's. No failure.
2. **`applyIntent` now warns for a line naming a file that only a player has.** The existing tests do not cover this
   case (all rows have owner `''`). The warning text is the existing `no demo named <file>`. Intended behaviour (AC11 changes it).
3. **Attempts with a shared file name (AC8 not done).** `writeMap` still keys `byFile`/`rows` by file name. With both
   owners' rows in `g.merged`, `rows` keeps the last row per file name, so a user attempt can take the player's
   `intended`, and `g.newRows` deletes the user's attempt row when a player's demo with the same name is in the batch.
   The test plan accepts this until AC8 (decision 3). It is visible only in `attempts.csv` for a player's demo that has
   the user's file name; no RED test covers it.
4. **pb lines (`pbs`/`hits`, lines 375-378)** compare by file name. A player's row can now be in `g.merged` and
   `pickPb` ranks all rows (it does not filter by owner until AC10). So a player's demo can be named as a view's new PB
   in this batch's outcome until AC10. This is the AC10 gap, not an AC3 regression, but it is new in practice only once a
   player's row is indexed (AC5). Not reachable through AC3 tests.
5. **`g.retraced` and `seen` changed key type.** They are local to `processDemos`; no other reader.
6. **Existing tests.** The `row` helper in `category.test.mjs` defaults `owner` to `''`, and the category-run fixtures
   in the existing tests use owner `''` rows (AC2 edit), so their identity equals the old file-name key. Integration
   tests (`npm run test:integration`) use real STRG rows, all owner `''`, so `mergeIndex` results are unchanged.

## Callers

`demoKey` (exported, category.mjs line 241) after this change:
- `category.mjs` `applyIntent` (keys, lookups, override) — kept as file-name key; owner guard added (1d).
- `category-run.mjs` `writeMap` lines 215-220 (attempts `byFile`, `rows`, `keyed`) — unchanged, AC8.
- `category-run.mjs` `processDemos` lines 375-378 (`pbs`, `hits`) — unchanged, AC10.
- `category-run.mjs` import line 16 — stays because of the two lines above.
- Tests: no test imports `demoKey` directly.

`mergeIndex` (category.mjs line 292):
- `category-run.mjs` `processDemos` line 348 (the only production caller) — behaviour changes, see 2b.
- Tests: `test/unit/category.test.mjs` (existing and AC3 describe). No other scripts or `query.mjs` call it.

`identityOf` (new): `category.mjs` (`mergeIndex`, `applyIntent` not needed) and `category-run.mjs` (2a, 2b).

## Order

1. `scripts/lib/category.mjs`: add `identityOf` (1a) and export it. Run `node --test test/unit/category.test.mjs`:
   expect the 2 identityOf tests green.
2. `category.mjs`: `mergeIndex` (1c). Run the same file: the 2 mergeIndex tests green; the 2 mergeIndex guards still green.
3. `category.mjs`: `applyIntent` owner guard (1d). Run the same file: all `applyIntent (BL12 AC16)` tests still green.
4. `category-run.mjs`: import `identityOf`; `seen` and `indexed` (2a). Run `node --test test/unit/category-run.test.mjs`:
   the 3 processDemos tests green; the guard test still green.
5. `category-run.mjs`: retrace `fresh` and `byKey` (2b). Run the same file: the regression test green.
6. `npm test` (unit, expect 1181 + the new AC3 tests passing), then `npm run test:integration` (expect 66 passing).
7. Refactor check: `demoKey` comment updated; nothing else.

## Choices for the user to weigh in on

- Intent lines (1d): a plain line naming a file that only a player has now warns `no demo named …` and sets nothing.
  The alternative (keep the file-name match and let it hit all rows) would give the user's intent to a player's demo,
  which the approved plan rules out.
- Risk 3 (attempts with a shared file name) is accepted until AC8, as the approved plan says.
