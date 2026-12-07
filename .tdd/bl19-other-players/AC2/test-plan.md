# BL19 AC2 test plan: the index row carries the owner and the map's folder

Tier: unit. Files: `test/unit/category.test.mjs` only (edits to existing tests, plus one new describe block after
`splitOwner (BL19 AC1)`). `category-run.test.mjs` needs no edit (its header checks use `INDEX_COLUMNS` dynamically).

## Design the tests pin down
- `demoTarget(fileName, buf, registry, { folder })`: `folder` becomes the demo's path relative to the demo dir, file name
  included ('' outside the demo dir). It runs `splitOwner(folder)` and uses its `key` as the map key. An `{ error }` from
  `splitOwner` becomes `fail(error)`. The return shape does not change (no `owner` key), so the existing `deepEqual`
  expectations for user demos stay as they are.
- `indexRow({ path, ... })` sets `owner` = `splitOwner(path).owner` (`''` for a user demo, and `''` when `splitOwner`
  errors). `path` is already the demo-dir-relative source, so no new argument is needed.
- `INDEX_COLUMNS` = `['file', 'owner', 'intended', 'source', 'sha1', ...]`.

## Cases (new describe `demoTarget and indexRow with an owner (BL19 AC2)`)

| Test name | Setup | Action | Assertion |
|---|---|---|---|
| demoTarget places a player's demo on the map folder, not on the player's folder | `demo()` (footer STRG, MAP04) | `demoTarget('strg04m-00189.lmp', buf, REG, { folder: 'strg/strg04/others/someplayer/strg04m-00189.lmp' })` | deepEqual `STRG04M` (`dir` `strg/strg04`, `mapFolder` `strg04`, `map` `MAP04`, `intended` `m`, `stem` `strg04m-00189`) |
| demoTarget rejects an owner folder outside [a-z0-9-] | `demo()` | same with folder `strg/strg04/others/some_player/strg04m-00189.lmp` | `error` matches `/some_player/`; `retry` is `false` |
| indexRow records the owner of a player's demo | `demo()`, mtime `new Date('2026-11-23T23:37:24.656Z')` | `indexRow({ path: 'strg/strg04/others/someplayer/strg04m-00189.lmp', buf, mtime })` | deepEqual `row({ file: 'strg04m-00189.lmp', owner: 'someplayer', intended: 'm', source: <that path>, sha1, recorded })` (complevel/tics as the fixture gives: assert via `indexRow` of the same buf for those fields, or compare `owner`, `file`, `source` only) |
| indexRow leaves the owner empty for the user's demo | same buf | `indexRow({ path: 'strg/strg04/strg04m-00189.lmp', buf, mtime })` | `r.owner === ''` |
| INDEX_COLUMNS puts owner directly after file | none | read `INDEX_COLUMNS` | `INDEX_COLUMNS.slice(0, 2)` deepEqual `['file', 'owner']` |

Simplest precise form for the indexRow row test: `assert.equal(r.owner, 'someplayer'); assert.equal(r.file, 'strg04m-00189.lmp'); assert.equal(r.source, path);`
(the full row is already covered by the existing indexRow tests).

## Existing tests to edit (and why)
1. `INDEX_COLUMNS lists the index.csv columns in order` (`category.test.mjs` line 44, the local `COLUMNS` array):
   insert `'owner'` after `'file'`. Otherwise the deepEqual against `INDEX_COLUMNS` fails once the column exists.
2. `demoTarget takes the map key from the folder, even for an unknown WAD on another map` (line ~210): folder
   `'Strg/Strg04'` becomes `'Strg/Strg04/strg04m-00189.lmp'`. Without the file name, `splitOwner` would take `Strg04` as the file.
3. `demoTarget lower-cases a backslash folder, uses the registry id, and falls back without a folder` (line ~220):
   folder `'Strg\\Strg04\\Success\\Strg04o\\'` becomes `'Strg\\Strg04\\Success\\Strg04o\\strg04o-00009.lmp'`. Same reason.
   Line ~227 `folder: 'strg/strg04'` becomes `'strg/strg04/strg04m-00189.lmp'`. Same reason.
   Line ~225 `folder: ''` and line ~226 (no folder) stay unchanged.
Existing `indexRow` tests build expected rows with `row()`, which fills every column with `''`, so `owner: ''` matches
the user paths they use. No change needed there.

## Production change (for the code plan, not written here)
- `scripts/lib/category.mjs`: `demoTarget` calls `splitOwner(folder)`, uses `key`, returns `fail(error)` on error;
  `indexRow` adds `owner`; `INDEX_COLUMNS` gets `'owner'` after `'file'`.
- `scripts/lib/category-run.mjs` line 89: pass the relative path, `{ folder: source === abs ? '' : source }`, instead of
  `key`. Keep the `key` line (88) for `demoChecks` and the folder-error path: AC4 and AC6 change those.

## Expected RED (before the code exists)
- demoTarget places a player's demo...: `mapFolder` is `strg04m-00189.lmp`, `dir` is `strg/strg04/others/someplayer/strg04m-00189.lmp`
  (the old code takes the whole folder as the key); deepEqual fails.
- demoTarget rejects an owner folder...: `error` is undefined, so `assert.match` throws a TypeError on undefined input
  (the old code returns a target).
- indexRow records the owner...: `r.owner` is undefined (no such column yet); expected `'someplayer'`.
- indexRow leaves the owner empty...: `r.owner` is undefined; expected `''`.
- INDEX_COLUMNS puts owner directly after file: `slice(0, 2)` is `['file', 'intended']`; expected `['file', 'owner']`.
- The edited existing tests (INDEX_COLUMNS order, the three folder tests) also must fail or pass as follows: the
  `COLUMNS` edit fails before the column is added; the folder-argument edits pass before and after, because the old code
  takes the whole folder as the key only when no `others` is present. They are not RED tests; they keep the old
  behaviour under the new contract.

## Commands
- `node --test test/unit/category.test.mjs` (the file; expect the new tests RED before the code, all green after).
- `node --test test/unit/category-run.test.mjs` (must stay green: the caller change).
- `npm test` (full unit suite; 1176 tests at AC1 close, so the count should rise by 5 and stay all green).

## Ambiguities
- The owner on a splitOwner error row is `''` (the error is reported by `demoTarget`, so the row never reaches the
  replay); AC6 decides whether an error row keeps its owner. Flagged, not tested here.
- `demoChecks` still receives the folder key from `category-run.mjs` line 88, so for an others demo it checks the
  player's folder until AC4. Out of AC2's tests.
