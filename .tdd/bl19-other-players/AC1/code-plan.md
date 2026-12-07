# AC1 code plan: A demo's owner comes from its folder

Test plan: `.tdd/bl19-other-players/AC1/test-plan.md`. RED: 9 `splitOwner` tests in `test/unit/category.test.mjs`
(`describe('splitOwner (BL19 AC1)')`, lines 368-~415), all failing with `category.splitOwner is not a function`.

## Changes

### `scripts/lib/category.mjs`

Add one exported pure function, placed directly after `folderKey` (line 44). No new imports; it uses `folderKey`.

```js
// Owner of a demo from its path (relative to the demo dir, '/' or '\' separators). A demo under <map>/others/<player>/
// belongs to <player> (lower case, [a-z0-9-]+); its key is the folder before the nearest 'others' segment. A demo with no
// 'others' has owner '' and key = its folder. An owner folder outside the charset, or 'others' with no folder after it
// (the file name is never the owner), gives { error } and no key. -> { key, owner } | { error }
export function splitOwner(path) {
  const parts = String(path ?? '').replace(/\\/g, '/').split('/').filter(Boolean);
  const file = parts.length - 1;
  let at = -1;
  for (let i = file - 1; i >= 0 && at < 0; i--) if (parts[i].toLowerCase() === 'others') at = i;
  if (at < 0) return { key: folderKey(parts.slice(0, file).join('/')), owner: '' };
  if (at === file - 1) return { error: `no owner folder after others in ${path}` };
  const name = parts[at + 1];
  const owner = name.toLowerCase();
  if (!/^[a-z0-9-]+$/.test(owner)) return { error: `owner folder ${name} is not [a-z0-9-]+` };
  return { key: folderKey(parts.slice(0, at).join('/')), owner };
}
```

Notes on the body:
- `file` is the last segment (the file name). The loop searches only segments before it, so `x.lmp` is never an owner.
- `at === file - 1` covers `strg/strg04/others/x.lmp`: `others` directly before the file, no owner folder.
- The nearest `others` wins because the loop scans from the end (test 9).
- `folderKey` supplies the lower-casing and separator handling for the key; the owner is lower-cased directly.
- The error names the folder as written in the path (`some_player`), which is what the test checks.

No change to `demoTarget`, `demoChecks`, `indexRow`, or `category-run.mjs`. Those belong to AC2 and AC4.

## Minimal

Only the function and its export. Deliberately not done here:
- Using `splitOwner` in `demoTarget` (AC2). Today `demoTarget` takes only `folder` (the source's directory, passed from
  `category-run.mjs` line 88) and sets `mapFolder` from its last segment, so a player's demo gets `mapFolder` = player name.
  AC2 will need the demo's relative path (folder plus file name) passed in, so `demoTarget` can call `splitOwner`.
- `demoChecks` treating the player folder as a claim (AC4).
- `others/` listing (AC9), owner in index rows (AC2/AC3), `category-run.mjs` changes (AC5).
- Depth: a path like `others/someplayer/sub/x.lmp` gives owner `someplayer` (the nested `sub` is ignored). The test set
  does not cover it; AC9's one-level listing is what keeps nested folders out. See the choice below.

## Risks

- Existing tests: additive export only; no existing function changes. The `removed exports` test checks only
  `resolveMap` and `mapDemos`. No test enumerates the module's exports (grepped for `Object.keys(category`).
- `folderKey` on a path with backslashes: it already converts them, so the key matches the existing style
  (`Strg\Strg04\` gives `strg/strg04`, test 3).
- `split('/').filter(Boolean)` drops empty segments (leading slash or doubled separators). This matches what `folderKey`
  strips, so the key stays the same as `folderKey` gives today.
- Case-insensitive `others` match (`Others` counts). Windows folder names are case-insensitive, so this is intended.
  No test covers it.

## Expected results for the nine tests

| # | Input | Result | Test |
|---|---|---|---|
| 1 | `strg/strg04/others/SomePlayer/st04m602.lmp` | `{ key: 'strg/strg04', owner: 'someplayer' }` | pass |
| 2 | `strg/strg04/st04m602.lmp` | `{ key: 'strg/strg04', owner: '' }` | pass |
| 3 | `Strg\Strg04\others\SomePlayer\st04m602.lmp` | `{ key: 'strg/strg04', owner: 'someplayer' }` | pass |
| 4 | `others/SOMEPLAYER/...` and `others/someplayer/...` | owner `someplayer` for both | pass |
| 5 | `others/player-04/...` | owner `player-04` | pass |
| 6 | `others/player04/...` | `{ key: 'strg/strg04', owner: 'player04' }` | pass |
| 7 | `others/some_player`, `some player`, `some.player` | `error` contains each name; `key` undefined | pass |
| 8 | `strg/strg04/others/x.lmp` | `{ error }`; `key` and `owner` undefined | pass |
| 9 | `strg/others/strg04/others/someplayer/st04m602.lmp` | `{ key: 'strg/others/strg04', owner: 'someplayer' }` | pass |

## Order

1. Add `splitOwner` and its export to `scripts/lib/category.mjs`, after `folderKey`.
2. Run `node --test test/unit/category.test.mjs`. Expect 231 pass, 0 fail.
3. Run `npm test`. Expect 1175 pass, 0 fail (the 9 RED tests now pass; nothing else changes).
4. Do not add a CHANGELOG entry in this AC. The feature commit (after AC18) records the whole BL19 change.

## Choices for the user

- Nested folders under an owner (`others/someplayer/sub/x.lmp`): the plan accepts them with owner `someplayer` and
  ignores `sub`. The alternative is to return an error for any segment between the owner folder and the file. Either is
  consistent with AC9 (one level), but the error option stops a misplaced demo from being replayed silently. The tests
  do not decide this; I recommend the error (not replayed, named in the error), but it is a one-line change in step 1.
