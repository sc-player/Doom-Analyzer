# BL19 AC6 code plan: a player's failing demo is an error under its owner

## Current state (RED run, 2026-12-07)
`node --test --test-name-pattern="BL19 AC6" test/unit/category-run.test.mjs`: 1 pass, 5 fail.
- Passes already: "reports a player's failed replay with its owner and indexes nothing".
- Fails: the map-folder error test (o.dir is `strg/strg04/others/someplayer`), the user-rows test (no player row in
  the map index), the rerun test (no `runs/strg/strg04/index.csv`), the invalid-owner test, and the `others/` regression
  (all because the key of the group is the owner folder or `others`).

## Root cause
`scripts/lib/category-run.mjs` `inspect()` line 89: `key = folderKey(relative.split('/').slice(0, -1).join('/'))` takes
the folder of the demo, i.e. `strg/strg04/others/someplayer` for a player's demo. `splitOwner` is never consulted for the
key here. `demoTarget` does call `splitOwner` (category.mjs line 83) and returns its error, but `inspect` only uses the
error for `if (key)`, so for an invalid or nested owner it still builds a group under `others/...` (the `others/` regression).

## Changes

### 1. `scripts/lib/category-run.mjs`, `inspect()` (only file changed)
Replace lines 86-89 (the source/relative/key computation) with:

```js
  // inside the demo dir the demo's folder is its map ('' directly in the demo dir: placed like one outside); a player's
  // demo (<map>/others/<player>/) belongs to the map folder before 'others' (BL19 AC6: splitOwner gives that key)
  const source = sourceOf(abs, cfg.demoDir);
  const relative = source === abs ? '' : source;
  const split = relative ? splitOwner(relative) : { key: '', owner: '' };
  // an owner folder that is not valid, 'others' with no folder after it, or a demo nested below the owner folder: an
  // error with no index row and no group (never owner '', never a group named others)
  if (split.error) return { outcome: { ...base, status: 'error', failed: false, message: split.error } };
  const key = split.key;
```

Then keep the rest of `inspect` as is:
- `demoTarget(abs, buf, registry, { folder: relative })` is unchanged (it re-runs splitOwner; it cannot fail on split now).
- `demoChecks(abs, buf, registry, { folder: key })` now receives the map key (no `others` segment). AC4's
  `findLastIndex('others')` logic in `demoChecks` still gives the same map segments, so AC4 stays green.
- The `if (key)` branch (lines 96-99) gives `dir: key` = the map folder, so a player's failing demo joins the map's group.
  `owner` comes from `indexRow` (`splitOwner(path).owner`), so the row and outcome carry the owner.

Add `splitOwner` to the import from `./category.mjs` (line 14-19).

No change in `category.mjs`, `demoTarget`, `demoChecks`, `indexRow` or the outcome shapes.

Ordering choice: the split check sits in step 3 (placement), after the recording and incomplete checks, as the existing
code does. So a still-recording demo in a bad owner folder reports `recording` first. Say if you want the error first.

## RED tests and what turns them green
- "indexes a player's demo that fails its checks ... in the map folder": `dir` is now the map key, owner from `indexRow`,
  the row goes in `strg/strg04/index.csv` with `owner` and `source`. Green.
- "leaves the user's rows ... unchanged when a player's failing demo is processed": the player row lands in the map's
  `index.csv` (group is the map). Green.
- "rerun ... indexed status ... keeps one row": the rerun sees the owner's row by identity (file + owner) and `sha1`,
  and the map's `runs/strg/strg04/index.csv` is written. Green.
- "reports a player's demo in an owner folder that is not a valid owner ... gives it no user row": split error gives an
  error outcome, no item, no group. `some_player` gives `owner folder some_player is not [a-z0-9-]+`; `others/someplayer/sub`
  gives `demo nested below the owner folder`. No `others` path is written. Green.
- "regression: a demo placed directly in others/ ...": `splitOwner('strg/strg04/others/<file>')` gives `no owner folder
  after others`, so an error outcome, no group named `others`. Green.
- "reports a player's failed replay ..." (already green): unchanged, since its key is the map key already (its folder is valid).

## Risks
- Pinned user-demo behaviour: for a demo without `others`, `splitOwner` returns `key = folderKey(parts before the file)`,
  the same as the old `folderKey(dirname)` (the `folderKey` lowercases and normalizes separators). A user's demo in
  `strg/strg04/` or a sub folder without `others` keeps its group key. Demos directly in the demo dir keep key `''`
  (placed by WAD and map, as before). Check the user-demo tests of `test/unit/category-run.test.mjs` (the processDemos
  describes before line 1209, and the retrace describe at line 1845) still pass in the full file run.
- A user demo whose path contains an `others` segment that is not a player folder (e.g. `strg/strg04/others/` with a
  file directly in it) is now an error rather than a group `others`. That is the intended behaviour (regression test).
- Demos whose folder is `others/<player>/` directly under the demo dir (no map folder): `splitOwner` gives key `''`, no error,
  so they are placed by WAD and map (outside branch), with the owner from `indexRow`. Unchanged from AC5 behaviour.
- `demoTarget` still returns errors for footer problems with a valid folder; those keep the `if (key)` item path (indexed
  with an error under the owner). Unchanged.
- Inconsistency guard: `indexRow` uses `splitOwner(path).owner ?? ''`. Replay items now always have a valid split, so no
  `''` owner is created for a bad owner folder.

## Callers
- `inspect` is internal (called only from `processDemos` in category-run.mjs line 270). `processDemos` output
  (`outcomes`, `warnings`) keeps its shape: error outcomes keep `status`, `failed`, `message` and `file`/`path`;
  no `dir` or `owner` is set on the split-error outcome (the tests do not check them).
- `scripts/category.mjs` and `scripts/lib/category.mjs` callers of `demoTarget` and `demoChecks`: no signature change.
- `reportLine` (category.mjs line 493) reads `status`/`message`: unchanged.

## Order
1. Edit the import list in `scripts/lib/category-run.mjs` (add `splitOwner`).
2. Replace the key computation in `inspect` (lines 86-89) with the split code above.
3. Run `node --test test/unit/category-run.test.mjs`. Expect the 5 AC6 failures to pass and the AC4/AC5 and user tests
   to stay green.
4. Run `node --test test/unit/category.test.mjs` and `npm test`.
5. Run `npm run test:integration` only if the category path is used there (it reads the strg04 demos).
6. Update the `inspect` comment (lines 68 and 86-88) to the new logic, and the CHANGELOG under `[Unreleased]` at
   the commit step (not this AC's plan).

## Open point for the user
- The order in step 3 (recording and incomplete checks before the owner check, so a still-recording demo in a bad owner
  folder is 'recording'). Either order passes the tests.
