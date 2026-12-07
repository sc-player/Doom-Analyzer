# AC1 test plan: A demo's owner comes from its folder

Tier: unit. Feature plan: `.tdd/bl19-other-players/feature-plan.md` (AC1).

## Cases

New function in `scripts/lib/category.mjs`: `splitOwner(path)` (pure, string in, data out; no fs).
Tests call it through the namespace import (`category.splitOwner`), as the existing `folderDemos / removed exports`
test does, so a missing export fails one test, not the whole file.

| Test name | Setup | Action | Assertion |
|---|---|---|---|
| `splitOwner takes the map key and the owner from an others folder` | none | `splitOwner('strg/strg04/others/SomePlayer/st04m602.lmp')` | deepEqual `{ key: 'strg/strg04', owner: 'someplayer' }` |
| `splitOwner gives an empty owner for a demo in the map folder` | none | `splitOwner('strg/strg04/st04m602.lmp')` | deepEqual `{ key: 'strg/strg04', owner: '' }` |
| `splitOwner reads backslash separators and lower-cases the map key` | none | `splitOwner('Strg\\Strg04\\others\\SomePlayer\\st04m602.lmp')` | deepEqual `{ key: 'strg/strg04', owner: 'someplayer' }` |
| `splitOwner treats owner folders that differ only in case as one owner` | none | `splitOwner` on `others/SOMEPLAYER/...` and `others/someplayer/...` | both give owner `'someplayer'` |
| `splitOwner accepts digits and hyphens in an owner folder` | none | `splitOwner('strg/strg04/others/player-04/st04m602.lmp')` | owner `'player-04'` |
| `splitOwner keeps a player folder named like a map as an owner` | none | `splitOwner('strg/strg04/others/player04/st04m602.lmp')` | deepEqual `{ key: 'strg/strg04', owner: 'player04' }` (the key is not changed by the name; AC4 risk) |
| `splitOwner rejects an owner folder outside [a-z0-9-] and names the folder` | none | `splitOwner` on `strg/strg04/others/some_player/x.lmp`, `.../others/some player/x.lmp`, `.../others/some.player/x.lmp` | each result has `error` matching the folder name (`some_player`, `some player`, `some.player`) and `key` is `undefined` |

Not in this AC: the listing of `others/` (AC9), the index row (AC2), the BL18 checks (AC4). `splitOwner` does not
decide whether a demo is replayed; the caller stops on `error`.

## Files

- Extend `test/unit/category.test.mjs`: one new `describe('splitOwner (BL19 AC1)', ...)` block, placed after the
  `folderDemos / removed exports (BL12 AC19)` block. No new imports (uses the existing `category` namespace).
- No helper or fixture needed (pure strings). Do not read `data/` or any demo folder.
- Production change (code planner, not this step): export `splitOwner` from `scripts/lib/category.mjs`, reusing
  `folderKey` (separator and case normalisation) and a `/^[a-z0-9-]+$/` check on the segment after `others`.

## Interfaces assumed

- `splitOwner(path: string) -> { key: string, owner: string } | { error: string }`
  - `key`: `folderKey` of the path before the `others` segment (`''` when no map folder, not tested here).
  - `owner`: lower-case folder name after `others`, or `''` when the path has no `others` segment.
  - `error`: a message containing the offending folder name, returned instead of `key`/`owner`.
  - Keep it minimal: no other keys in the result (the tests use `deepEqual` on the success shape).

## Expected RED

Before the code exists, `category.splitOwner` is `undefined` (the export is missing), so every test calls
`category.splitOwner(...)` and fails with `TypeError: category.splitOwner is not a function`. Each test fails for that
reason only; none can pass before the code exists (the error test would fail the same way, not by passing).

## Command

`node --test test/unit/category.test.mjs`
(Full unit tier: `npm test`.)

## Ambiguities for the code planner

- A path with `others` but no folder after it (e.g. `strg/strg04/others/x.lmp` treats `x.lmp` as the owner folder?):
  not specified; the file name must never become an owner. Suggest: owner is the segment directly after `others`
  only when it is a folder (not the last segment); otherwise `error`. Not tested in AC1; raise with the user if it matters.
- Two `others` segments: the plan does not say. Suggest the last one before the owner folder; not tested.

## Added on user approval (2026-12-07): both ambiguous cases are tested

| Test name | Setup | Action | Assertion |
|---|---|---|---|
| `splitOwner rejects a path with others but no owner folder, and never takes the file name as the owner` | none | `splitOwner('strg/strg04/others/x.lmp')` | has `error`; `key` and `owner` are undefined |
| `splitOwner takes the owner from the others segment nearest the owner folder` | none | `splitOwner('strg/others/strg04/others/someplayer/st04m602.lmp')` | deepEqual `{ key: 'strg/others/strg04', owner: 'someplayer' }` |

Expected RED for both: `category.splitOwner is not a function` (same as the other seven).
