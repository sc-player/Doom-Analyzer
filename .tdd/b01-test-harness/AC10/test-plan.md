# AC10 test plan: engine info from the submodule source, with its regressions

All unit tests. Tier: unit. One new file: `test/unit/wad/engine-info.test.mjs`. No helpers or fixtures
added. The real `info.c` / `p_mobj.h` are read from `dsda-doom/prboom2/src/`, resolved relative to the
test file, never written. Synthetic snippets are inline strings in the test file. They are not in
`test/fixtures/`, because line endings have to be controlled exactly and git `core.autocrlf=true` is
set on this machine.

## Findings from probing the current code (2026-11-26, submodule at 506ee5e58)

- `engine-info.mjs` mixes file I/O with parsing. `readMobjFlags(srcDir)`, `readSpriteNames(srcDir)` and
  `readMobjInfo(srcDir)` each call `readFileSync` and strip `\r` themselves, so none of their parsing
  can be given text. **A minimal split is needed** (see Interfaces). The `read*` functions stay as
  thin wrappers with the same results. `prepare-map.mjs` (their only caller) does not change.
- Run on the real source today, the current code gives the right answers: 145 entries, 19
  COUNTKILL entries, MT_POSSESSED = 3004 / 20 hp / flags 0x400006, MT_TROOP flags 0x400006.
  The two regressions are already fixed in the `read*` path: `\r` is stripped before parsing, and
  each flags line keeps the value before its first `//`. So every test below is a characterisation
  test. They are **RED only because the text-taking functions don't exist yet** (`... is not a
  function`). The regression tests then check that the fixes stay inside the new parse functions
  (the CRLF strip must move from the readers into `parse*`).
- The working copy of `info.c` is CRLF on this machine (autocrlf) but would be LF on a Linux
  checkout. So the CRLF test builds both variants itself from the real text
  (`lf = raw.replace(/\r\n/g, '\n')`, `crlf = lf.replace(/\n/g, '\r\n')`). It never relies on how the
  file was checked out.
- How the CRLF bug happens: with `\r` left in, `.replace(/\/\/.*$/, '')` (no `m` flag, and `.`
  doesn't match `\r`) never strips a `// field` comment. Every value becomes e.g. `"3001,   // doomednum"`,
  so `num()` returns 0 and the flags evaluate to 0n.
- The imp's real flags line is
  `MF_SOLID|MF_SHOOTABLE|MF_COUNTKILL, // killough |MF_TRANSLUCENT,   // flags     // phares`.

## Interfaces assumed (contract for the code planner)

In `scripts/lib/wad/engine-info.mjs`, alongside the existing exports:

| Function | Returns |
|---|---|
| `parseMobjFlags(text)` | `{ [MF_NAME]: BigInt }`. Same as `readMobjFlags` today. Accepts LF or CRLF. |
| `parseSpriteNames(text)` | `string[]` in SPR_ order, from an `info.c` text. Accepts LF or CRLF. |
| `parseMobjInfo(infoText, flags)` | `{ entries, flags, states }`. Same shape as `readMobjInfo` today. `flags` is a `parseMobjFlags` result (an MF_NAME → BigInt map). Accepts LF or CRLF. |

- `readMobjFlags(srcDir)`, `readSpriteNames(srcDir)` and `readMobjInfo(srcDir)` keep their signatures and
  results, and become `parse*(readFileSync(...))`.
- Entry shape (already exists): `{ mt, doomednum, health, speed, radius, height, mass, painchance,
  flags: BigInt, spawnstate: number|null, sprite: string|null }`. "Counts as a kill" means
  `(entry.flags & flags.MF_COUNTKILL) !== 0n`. No new `countsKill` field is assumed.
- Minimum synthetic `info.c` the parser must accept (the markers the current code searches for):
  `const char *doom_sprnames[] = { "TROO", ... };`, `state_t doom_states[N] = { ... };` with lines like
  `{SPR_TROO,0,10,{A_Look},S_TROO_STND2,0,0},  // S_TROO_STND`, and
  `doom_mobjinfo_t doom_mobjinfo[N] = {` followed by `{   // MT_NAME` blocks of 23 one-per-line values,
  closed by `\n};`.

## Test setup (shared)

```js
const SRC = fileURLToPath(new URL('../../../dsda-doom/prboom2/src/', import.meta.url));
const infoRaw  = readFileSync(join(SRC, 'info.c'), 'latin1');
const mobjRaw  = readFileSync(join(SRC, 'p_mobj.h'), 'latin1');
```
Read once at module level, guarded. If either file is missing, every real-source test fails with
`dsda-doom submodule not checked out (git submodule update --init)`. It fails rather than skips:
the submodule is part of the repo (see Ambiguities). Wrap the functions the same way as `wad.test.mjs`
(namespace import + `const parseMobjInfo = (...a) => lib.parseMobjInfo(...a)`) so a missing export fails
only the tests that use it.

The synthetic imp snippet (`IMP_INFO`, LF-joined array of lines): a `doom_sprnames` with `"TROO"`, a
`doom_states` with two states (`S_TROO_STND`, `S_TROO_STND2`, both SPR_TROO), and a `doom_mobjinfo`
holding one `{   // MT_TROOP` block that copies the real imp entry line for line, including the
two-comment flags line. Flags passed in directly:
`{ MF_SOLID: 0x2n, MF_SHOOTABLE: 0x4n, MF_COUNTKILL: 0x400000n, MF_TRANSLUCENT: 0x80000000n }`.
MF_TRANSLUCENT is included on purpose: if the commented-out `|MF_TRANSLUCENT` gets parsed, the test
catches it.

## Cases

| # | Test name | Setup | Action | Assertion |
|---|---|---|---|---|
| 1 | `parseMobjFlags reads MF_ bit values from p_mobj.h, including bits above 32` | real `p_mobj.h` text | `parseMobjFlags(mobjRaw)` | `MF_SOLID === 0x2n`, `MF_SHOOTABLE === 0x4n`, `MF_COUNTKILL === 0x400000n`, `MF_TOUCHY === 0x100000000n` (needs BigInt). The commented `// this is free 0x...` line adds no key (no key contains `free`). |
| 2 | `parseSpriteNames lists sprites in SPR_ order` | real `info.c` text | `parseSpriteNames(infoRaw)` | `[0] === 'TROO'`, `[29] === 'POSS'`, `length === 245` |
| 3 | `parseMobjInfo builds 145 entries from the real info.c` | real texts | `parseMobjInfo(infoRaw, parseMobjFlags(mobjRaw))` | `entries.length === 145`, `entries[0].mt === 'MT_PLAYER'`, `entries.at(-1).mt === 'MT_MUSICSOURCE'` |
| 4 | `zombieman is doomednum 3004 with 20 hp and counts as a kill` | as 3 | find `mt === 'MT_POSSESSED'` | `doomednum 3004`, `health 20`, `radius 20`, `height 56`, `sprite 'POSS'`, `(flags & MF_COUNTKILL) !== 0n` |
| 5 | `all 19 kill-counting monsters are found` | as 3 | filter entries by MF_COUNTKILL | sorted `mt` list deepEquals the 19 names: MT_POSSESSED, MT_SHOTGUY, MT_VILE, MT_UNDEAD, MT_FATSO, MT_CHAINGUY, MT_TROOP, MT_SERGEANT, MT_SHADOWS, MT_HEAD, MT_BRUISER, MT_KNIGHT, MT_SPIDER, MT_BABY, MT_CYBORG, MT_PAIN, MT_WOLFSS, MT_KEEN, MT_DOGS. Boundary: MT_SKULL (lost soul), MT_BOSSBRAIN and MT_PLAYER are not in it. |
| 6 | `readMobjInfo and readSpriteNames give the same result as the parse functions` | real src dir | `readMobjInfo(SRC)` vs `parseMobjInfo(infoRaw, parseMobjFlags(mobjRaw))`; `readSpriteNames(SRC)` vs `parseSpriteNames(infoRaw)` | `deepEqual` for both (checks the wrappers stay thin and `prepare-map` sees the same table) |
| 7 | `regression: CRLF info.c broke comment stripping` | `lf` and `crlf` built from the real `info.c` (see Findings). Flags from `parseMobjFlags` on CRLF `p_mobj.h` | `parseMobjInfo(crlf, flags)` and `parseMobjInfo(lf, flags)`; `parseSpriteNames` on both | `deepEqual(crlfResult, lfResult)` for the whole `{entries, flags, states}` and for the sprite names. Also, as a direct check on the CRLF result: MT_POSSESSED `health === 20`, `doomednum === 3004` (a deepEqual of two broken tables can't hide the bug), and `parseMobjFlags(crlf p_mobj.h)` deepEquals `parseMobjFlags(lf p_mobj.h)` |
| 8 | `regression: CRLF info.c broke comment stripping (synthetic entry)` | `IMP_INFO` joined with `\r\n` | `parseMobjInfo(crlfImp, IMP_FLAGS)` | `entries[0]` deepEquals the LF result from case 9 (doomednum 3001, health 60, flags 0x400006n) |
| 9 | `regression: imp flags line with two // comments parsed as 0` | `IMP_INFO` (LF), `IMP_FLAGS` | `parseMobjInfo(IMP_INFO, IMP_FLAGS).entries[0]` | `flags === 0x400006n` (not 0n, and not including `MF_TRANSLUCENT`). Positional fields still line up around the trailing comments: `mt 'MT_TROOP'`, `doomednum 3001`, `health 60`, `painchance 200`, `speed 8`, `radius 20`, `height 56`, `mass 100`, `spawnstate 0`, `sprite 'TROO'` |
| 10 | `the real imp counts as a kill` (part of the imp regression, `describe('regression: imp flags line ...')`) | as 3 | find `MT_TROOP` | `doomednum 3001`, `health 60`, `flags === MF_SOLID\|MF_SHOOTABLE\|MF_COUNTKILL` (0x400006n) |

10 tests, grouped as `describe('parseMobjFlags')`, `describe('parseSpriteNames')`,
`describe('parseMobjInfo on the real info.c')` (3–6), `describe('regressions')` (7–10).
The names of tests 7 and 9 are exactly the regression names in the AC. Case 8 reuses 7's name with a
suffix. Case 10 sits in a `describe` named after the imp regression, so the regression runs against
the real source too.

Deterministic: no temp files, no env, no network. The real files are about 170 KB and parsed a few
times, well under 100 ms in total.

## Expected RED

| # | Expected failure before the change |
|---|---|
| 1 | `TypeError: lib.parseMobjFlags is not a function` |
| 2 | `TypeError: lib.parseSpriteNames is not a function` |
| 3, 4, 5, 10 | `TypeError: lib.parseMobjFlags is not a function` (called first in setup) |
| 6 | `TypeError: lib.parseMobjFlags is not a function` (the readers exist, but the comparison side doesn't) |
| 7 | `TypeError: lib.parseMobjFlags is not a function` |
| 8, 9 | `TypeError: lib.parseMobjInfo is not a function` |

Watch during GREEN: if the code planner adds `parse*` but leaves the `\r` stripping in the `read*`
wrappers, cases 7 and 8 fail on assertions (`health` expected 20 got 0, flags `0x400006n` vs `0n`).
That is the regression being guarded. If the value-before-first-`//` rule is changed (e.g. to strip
from the last `//`), case 9 fails with flags `0n` or with `MF_TRANSLUCENT` included.

## Files

- Create `test/unit/wad/engine-info.test.mjs`.
- Change `scripts/lib/wad/engine-info.mjs` (allowed, because the tests need the text-taking API):
  add the three `parse*` exports with `\r` stripping inside them, and turn the `read*` functions into
  wrappers. (Optional cleanup: remove the unused `text` / `void text`. It isn't required by any test.)
- No new helpers or fixtures. The AC1 harness (`npm test` glob) already picks up `test/unit/wad/*.test.mjs`.

## Ambiguities / for the user to decide

1. **Submodule missing: fail or skip?** The plan fails with a clear message. The submodule is part of
   the repo, and the AC wording ("may be read by unit tests") treats it as always present. A fresh clone
   without `--recurse-submodules` would then fail `npm test`. AC13 has the same question, so whatever
   is chosen should apply to both.
2. **The counts are tied to the submodule commit.** 145 entries, 19 kill monsters and 245 sprites are
   true for the fork at 506ee5e58 (branch `run-trace`). A submodule bump that adds mobj types would
   change them. That is intended: the test should flag it.
3. "Counts as a kill" is expressed as the MF_COUNTKILL bit. No `countsKill` field is added to entries.
   MT_DOGS (MBF helper dog, 888) is one of the 19, and the lost soul is not. Both match the engine source.

## Decisions at approval (orchestrator, fast mode, 2026-11-26)
1. Missing submodule: fail with the clear message (the submodule is part of the repo; same for AC13).
2. Counts pinned to the submodule commit: intended.
3. MT_DOGS counted as a kill: matches the engine; keep.
