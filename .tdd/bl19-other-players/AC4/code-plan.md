# BL19 AC4 — The BL18 name checks read the map folder, not the player's folder: code plan

Source: `AC4/test-plan.md` (tests 1-7). Status: plan only, no production code written.

## Changes

### 1. `scripts/lib/category.mjs`, `demoChecks` (line ~184)
Only the map segments change. Signature, return shape and every other check stay as they are.

Replace
```js
const segments = folderKey(folder).split('/').filter(Boolean);
```
with
```js
// BL19 AC4: the map folder's segments are those before the nearest 'others' (the owner folder is never a claim);
// with no 'others' every segment is the map folder's, as before
const folderSegments = folderKey(folder).split('/').filter(Boolean);
const at = folderSegments.findLastIndex(s => s === 'others');
const segments = at < 0 ? folderSegments : folderSegments.slice(0, at);
```
Notes:
- `folderKey` lower-cases, so `others` compares lower case. `findLastIndex` matches `splitOwner` (nearest `others`).
- `wadClaims` (`folder <s>` per segment) and `mapClaims` (`last = segments.at(-1)`) both read the trimmed `segments`, so the
  owner folder drops out of both with no further edit. The file-name claims are unchanged.
- Add one sentence to the comment above `demoChecks` (lines 166-171): the folder means the map folder (segments before
  `others`); the owner folder names nothing.

### 2. `scripts/lib/category-run.mjs`: no change for AC4
`processDemos` / `inspect` already pass the demo's directory (`folder: key`, `key` = `folderKey(directory)`). demoChecks now
trims it itself, so the contract "folder is the demo's directory" holds.

### 3. Not in AC4, found while reading (for AC6): `inspect` error branch, category-run.mjs lines 89-98
`key` is the directory key, so for a player's demo that fails a check (`others/<player>/`) the `if (key)` branch writes
`dir: key` = `strg/strg04/others/someplayer` and `mapFolder: 'someplayer'`. That puts the error row (and AC6's "no run
folder" outcome) under the owner folder. AC4's tests do not reach it (tests 6/7 have no error). Proposed for AC6: take the
map key from `splitOwner(relative).key` in that branch.

## Which RED tests turn green
demo-checks.test.mjs, `demoChecks with an owner folder (BL19 AC4)`:
- test 1 (`others/player02`, MAP04 footer): error null. Green after change 1.
- test 2 (`others/scythe2`, STRG footer): error null. Green after change 1 (no `folder scythe2` WAD claim).
- test 3 (`strg/strg04/others/player04`, MAP01 footer): NOT green as written. See Ambiguity 1.
- test 4 (`others/player04`, SCYTHE2 footer): stays an error, without `player04`. Guard, stays green.
- test 5 (user folders `strg/strg02`, `scythe2/strg04`): guard, stays green (no `others`, segments unchanged).

category-run.test.mjs, `processDemos: a player's demo is checked against the map folder (BL19 AC4)`:
- test 6 (`others/player02`, MAP04 demo): finished, 1 launch, row owner `player02`, error ''. Green after change 1; the rest of
  the path already works (AC2/AC3 done).
- test 7 (`others/scythe2`, STRG demo, extra registry with scythe2): finished, 1 launch, owner `scythe2`. Green after change 1.

## Ambiguity 1 (the user weighs in before GREEN)
Test 3 fails after change 1. Its folder `strg/strg04/others/player04` has the map folder `strg04`, which claims MAP04, the same
as the file name. The rule's output is therefore
`file name strg04m-00189 says MAP04, but the demo is on MAP01; folder strg04 says MAP04, but the demo is on MAP01`.
Test 3 expects only the file-name clause (exact `assert.equal`). The test plan's RED message (`; folder player04 …`) came from
the old code. Options:
- (a) Recommended: test 3 expects both clauses. The point of the test is that the owner `player04` is absent: assert
  `doesNotMatch(/player04/)` and `match(/^file name strg04m-00189 says MAP04, but the demo is on MAP01/)`.
- (b) Move test 3 to a folder whose name claims no map, e.g. `strg/others/player04` (map folder `strg`), so only the
  file-name clause fires, and keep the exact string.
Either way the change is to the test, not the code. The code plan does not edit tests.

## Ambiguity 2 (answer to the orchestrator's question): the WAD test in processDemos
- `processDemos` takes `opts.registry` (category-run.mjs:256). The CLI path reads `readRegistryFile(cfg.dataDir)`, which gives
  the same `loadRegistry` shape. So the production check code runs unchanged; only the registry's source is injected, the
  seam every processDemos test already uses (`REG`, `REG_MYSTERY`).
- It is needed. The default `REG` (line 28) knows only `strg`, so `scythe2` is not a WAD and the folder makes no claim: the
  test would already pass without the fix and prove nothing. With the injected registry it is RED today and GREEN after
  change 1, so it is a real check of AC4, not a shortcut.
- `data/wads.json` does list `scythe2` (line 12), so the injected entry has the real shape. The unit test must not read `data/`.
- `processDemos` needs no change for this test.

## Risks
- User demos: a folder without `others` gives the same segments as before (the slice never runs). Tests 5 and every existing
  `demoChecks` test in demo-checks.test.mjs (`strg/strg04`, `kditd/success/e1m2`, `10x10`, `evit2/success`, `doom2/30uv`)
  are unchanged. `findLastIndex` with no match returns -1, which gives the full list.
- `demoTarget` (splitOwner) treats `others` the same way, so both stay consistent.
- `demoChecks` has no other caller (grep: only category-run.mjs:92). `add` and `update` both go through `inspect`, so both
  get the change.
- The map folder's WAD check: `strg/strg04/others/scythe2` now gives `last` = `strg04`, so the owner folder no longer makes a
  `folder scythe2 says …` claim (test 2).

## Commands
- `node --test test/unit/demo-checks.test.mjs`; `node --test test/unit/category-run.test.mjs`.
- `node --test --test-name-pattern "BL19 AC4" test/unit/demo-checks.test.mjs test/unit/category-run.test.mjs`.
- After GREEN: `npm test` (expect the AC3 total plus the 7 new tests, all passing once test 3 is settled) and
  `npm run test:integration` (66/66; no integration test uses an owner folder).

## Order
1. Settle test 3 (Ambiguity 1) with the user. No code before that.
2. Add the `others` trim in `demoChecks` (change 1) and the comment line.
3. Run the two AC4 files: expect tests 1, 2, 6, 7 green; guards 4 and 5 green; test 3 per the settled option.
4. `npm test`, then `npm run test:integration`.
5. Refactor: comment wording only. Change 3 (`inspect` error key) waits for AC6.
