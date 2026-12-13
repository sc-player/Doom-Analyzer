# AC1 test plan: routeId(cat, units)

Tier: unit. File: `test/unit/routecatalogue.test.mjs` (new; header comment cites BL23, style as `test/unit/groups.test.mjs`:
`node:test`, `node:assert/strict`, one import line `import { routeId } from '../../scripts/lib/routecatalogue.mjs';`).
No helpers or fixtures needed; unit keys are plain strings (e.g. `'blue key'`, `'chaingun'`, `'region:yard+hall'`, as
routeTree keys look, `+` included).

Shared constants in the file: `const units = ['chaingun', 'blue key', 'yellow key', 'rocket launcher'];`

## Cases

| # | Test name | Setup | Action | Assertion |
|---|-----------|-------|--------|-----------|
| 1 | routeId is 8 lower case hex characters | `units` | `routeId('uvmax', units)` | `typeof` string; matches `/^[0-9a-f]{8}$/` (decision 4; this is inside the AC's `[a-z0-9]`) |
| 2 | the same category and units give the same id every time | `units`, a deep copy `[...units]` | call twice on `units`, once on the copy | all three equal (copy proves identity of the array does not matter) |
| 3 | a different unit order gives a different id | `units` and the same keys with two swapped | both calls | `notEqual` |
| 4 | a different unit list gives a different id | `units`; one with a unit dropped; one with a unit appended; one with a unit replaced | compare ids | all four ids pairwise different (`new Set(ids).size === 4`) |
| 5 | the same units in another category give a different id | `units` | `routeId('uv', units)` vs `routeId('uvmax', units)` | `notEqual` (decision 4: cat is part of the hash) |
| 6 | unit boundaries matter: splitting or joining keys changes the id | `['ab','c']`, `['a','bc']`, `['a','b','c']`, `['abc']` (a naive `join('')`/`join(',')` hash collides on some) | ids | `new Set(ids).size === 4`; also `routeId('a', ['b'])` vs `routeId('ab', [])`, and `['x+y']` vs `['x','y']` (a `+` inside a key is not a separator) |
| 7 | an empty unit list still gives a valid id | `[]` | `routeId('uvmax', [])` | matches the 8-hex regex; differs from `routeId('uvmax', ['chaingun'])`; same on repeat |
| 8 | the id depends only on its own category and units, not on any other route | compute `routeId('uvmax', units)`; then call `routeId` for ten other lists and cats (including a prefix of `units` and `units` plus one more) | recompute the first | equals the first value (no hidden module state, no counter, no collision handling that depends on call history) |
| 9 | routeId does not change its input | `units` frozen with `Object.freeze` (a mutation would throw in strict mode); also a copy compared with `deepEqual` after the call | call | no throw; `deepEqual(units, copy)` |
| 10 | a prefix route and its extension get different ids | `units.slice(0, 2)` vs `units` | ids | `notEqual` (the unfinished-route-then-finished case in AC3 relies on it) |

10 tests, one `test(...)` each (4 and 6 use several assertions, each commented with what it distinguishes).

Not planned: a golden value ("same id across releases"). The expected string cannot be known before the code exists, and
a made-up constant would fail RED for the wrong reason. Stability across sessions is covered by case 2 and 8 (pure function
of its arguments) and by the choice of a fixed hash. The implementer may add a golden test in the GREEN step if they want
to pin the algorithm; the test planner does not require it.

## Files
- Create `test/unit/routecatalogue.test.mjs` (later ACs 2, 3, 4, 7, 13 extend it).
- No new helpers. Nothing under `data/`, no real demos or WADs.

## Expected RED
`scripts/lib/routecatalogue.mjs` does not exist. Every test file run fails at the static import, before any test runs:
`Error [ERR_MODULE_NOT_FOUND]: Cannot find module '.../scripts/lib/routecatalogue.mjs' imported from .../test/unit/routecatalogue.test.mjs`
(node:test reports the file as one failed test, 0 of 10 run). This is the right reason: the module is missing, not a
typo in the test.

Second RED stage, to check the tests are not vacuous: when the module exists as a stub with no `routeId` export, the import
fails with `SyntaxError: The requested module ... does not provide an export named 'routeId'`. With a stub
`export const routeId = () => undefined;` every test fails on its own assertion (case 1: regex mismatch on `undefined`;
cases 2, 8, 9, 10 would pass only on the equal checks, and fail on case 1, 3, 4, 5, 6, 7, 10 through `notEqual` or
the regex). Note: with a constant-returning stub, case 2, 8, 9 pass trivially; they are guarded by 1 and 3-7, so the file
as a whole cannot go GREEN with a bad stub. No test passes before the module exists.

## Interfaces assumed
- `scripts/lib/routecatalogue.mjs` (new, pure, ESM) exports `routeId(cat, units)`:
  - `cat`: string (category code as used by routes, e.g. `'uvmax'`, `'uv'`), `units`: array of strings (ordered unit keys, raw, `+` allowed).
  - returns a string of 8 lower case hex characters.
  - pure: same arguments same result, no module state, does not mutate `units` (must work on a frozen array).
  - the hash input must be unambiguous (e.g. `createHash('sha1').update(JSON.stringify([cat, units])).digest('hex').slice(0, 8)`), so key boundaries and `cat`/unit boundaries cannot collide (case 6).

## Notes for the implementer
- No control characters (NUL, tab, unit separators) in regex literals or string literals in source or test; write
  escapes (`\u0000`) if one is ever needed, and prefer `JSON.stringify` as the hash input so none is.
- Use `node:crypto` `createHash` (already used in `scripts/lib/category.mjs`); no dependency.

## Ambiguities
- AC text says "lower case `[a-z0-9]`", decision 4 says 8 hex. The plan follows the decision (8 hex, which satisfies both).
- Input validation (non-array units, non-string cat) is not specified; not tested. Callers pass what `routeTree` gives.
