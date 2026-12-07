# BL19 AC2 code plan: the index row carries the owner and the map's folder

Files: `scripts/lib/category.mjs`, `scripts/lib/category-run.mjs`. No test edits (the RED tests and the three folder
tests are already edited in `test/unit/category.test.mjs`).

## Changes

1. `scripts/lib/category.mjs`, `INDEX_COLUMNS` (lines 16-17): insert `'owner'` after `'file'`.
   Result starts `['file', 'owner', 'intended', 'source', 'sha1', ...]`.

2. `scripts/lib/category.mjs`, `demoTarget` (lines 69-88). Signature unchanged. Replace line
   `const key = folderKey(folder);` with:
   ```js
   const split = splitOwner(folder ?? '');
   if (split.error) return fail(split.error);
   const key = split.key;
   ```
   Keep the `if (key) { return { ..., mapFolder: key.split('/').pop(), ..., dir: key }; }` block as it is: `key` is now the
   map key (owner folder removed), so `mapFolder` is its last segment. `folder` now means the demo's path relative to the demo
   dir, file name included; `''` outside the demo dir falls through to the registry path (key `''`).
   The `fail` default `retry = false` gives `retry: false` for the owner-folder error.
   Placement is after the footer/WAD checks (where `key` is computed today), so the diff stays minimal. A bad owner folder
   is reported only once the footer reads, which is fine for AC2.

3. `scripts/lib/category.mjs`, `indexRow` (lines 127-137). In the `Object.assign(row, {...})` add
   `owner: splitOwner(path).owner ?? ''` (the `?? ''` covers the `{ error }` branch, where `owner` is undefined). Place it after
   `file`. No new argument.

4. `scripts/lib/category-run.mjs`, line 89. Replace
   `const target = demoTarget(abs, buf, registry, { folder: key });` with
   `const target = demoTarget(abs, buf, registry, { folder: source === abs ? '' : source });`
   `source` (line 86, `sourceOf(abs, cfg.demoDir)`) is already the demo-dir-relative path with the file name, which is the new
   contract. Keep line 88 (`key`) as it is: `demoChecks` (line 90) and the folder-error path (line 93-96) still use the folder
   key, which AC4/AC6 change.

No other production callers: `demoTarget` is called only in `category-run.mjs` (line 89) and tests; `indexRow` in
`category-run.mjs` (line 276, path = `sourceOf(...)`, already relative) and tests.

## Tests each change makes pass

- Change 1: `INDEX_COLUMNS puts owner directly after file`; `category.test.mjs` `INDEX_COLUMNS lists the index.csv columns in order`
  (deepEqual against the local `COLUMNS`, which already has `owner`).
- Change 2: `demoTarget places a player's demo on the map folder...` (dir `strg/strg04`, mapFolder `strg04`);
  `demoTarget rejects an owner folder outside [a-z0-9-]` (error matches `some_player`, retry false). The three edited
  folder tests (lines 208-230) stay green: their folders now carry the file name, so splitOwner gives the same key as the old
  folder did.
- Change 3: `indexRow records the owner of a player's demo` (owner `someplayer`); `indexRow leaves the owner empty for the user's demo`.
- Change 4: no unit test (category-run tests use `INDEX_COLUMNS` dynamically). It keeps the owner demo path correct end to end.

## Risks

- `demoChecks` still gets the folder key (line 88), so for an others demo its folder is `strg/strg04/others/<player>`. Its
  map check uses the last segment (`<player>`), which can flag or error an owner demo. This is a real regression risk for a
  real run, not for the unit tests. AC4 should fix it. If AC2 ships first, an owner demo may be indexed with an error.
  Option for the user (see below): use `splitOwner(...).key` for `demoChecks` now.
- `indexRow` gets an absolute path for a demo outside the demo dir (`sourceOf` returns `abs`). If that absolute path has an
  `others` segment (e.g. `C:\demos\others\x\y.lmp`), `owner` becomes `x` (or `''` on error) for a user demo. The row's
  owner is then wrong. The contract has no argument to prevent it. Fix would be `owner: ''` when the path is absolute, or a
  `folder` argument; not done here (the contract says no new argument).
- Existing `data/runs/**/index.csv` files have no `owner` column. Readers that index by name are fine; readers that
  rely on column position break. Not checked here; the next `category.mjs update` rewrites the header. Confirm the readers
  (`query`, `mergeIndex`) use names.
- `category-run.test.mjs` header checks use `INDEX_COLUMNS` dynamically, so they stay green. Other tests that build rows
  with `Object.fromEntries(INDEX_COLUMNS...)` are unaffected.
- `folderKey` is still used by `demoChecks` and the folder-error path; it is not removed.

## Order

1. Change 1 (`INDEX_COLUMNS`). Run `node --test test/unit/category.test.mjs`: the column-order test passes.
2. Change 2 (`demoTarget`). Run the same file: the two demoTarget owner tests and the three folder tests pass.
3. Change 3 (`indexRow`). Run the same file: the two indexRow owner tests and the column-order test pass.
4. Change 4 (`category-run.mjs` line 89). Run `node --test test/unit/category-run.test.mjs`, then `npm test`
   (expect 1176 + 5 = 1181 tests, all green).
