# AC12 test plan: line specials

Tier: unit. One new test file, two small additions to an existing helper. Engine facts come from the
dsda-doom submodule source (`dsda-doom/prboom2/src/p_spec.h`, `p_spec.c`, `p_switch.c`,
`p_doors.c`, `p_genlin.c`). The tests only read it. If the submodule is missing, every test that
needs it fails with the AC10 message `dsda-doom submodule not checked out (git submodule update --init)`.

## Findings from probing the current code (2026-11-27, submodule at 506ee5e58, suite 308/308 green)

Probe scripts:
`C:\Users\phili\AppData\Local\Temp\claude\4c9a46ba044311b1\959dbfa1-2453-4736-bcea-48c2e7a63b0b\scratchpad\probe12.mjs`
(describeSpecial/usesTag over all planned values) and
`C:\Users\phili\AppData\Local\Temp\claude\4c9a46ba044311b1\959dbfa1-2453-4736-bcea-48c2e7a63b0b\scratchpad\probe-engine.mjs`
(vanilla triggers 1-141 compared with the case labels in `P_UseSpecialLine`,
`P_CrossCompatibleSpecialLine` and `P_ShootCompatibleSpecialLine`).

- **Real bug 1: generalized locked doors don't decode the key.** Every special in
  0x3800-0x3BFF gets `key: 'locked'`. The engine (`p_spec.h` lines 193-199, `keykind_e` lines
  338-345, `P_CanUnlockGenDoor` in `p_spec.c` line 942) stores the key in bits 6-8
  (`LockedKey 0x01c0`, `LockedKeyShift 6`): 0 AnyKey, 1 RCard, 2 BCard, 3 YCard, 4 RSkull,
  5 BSkull, 6 YSkull, 7 AllKeys. Bit 9 (`LockedNKeys 0x0200`, "skulliscard") makes card and skull
  of a colour interchangeable. It does not change which colour is needed. Production change needed.
- **Real bug 2: specials at 0x8000 and above decode as generalized floors.** The engine stops at
  `GenEnd 0x8000` (`p_spec.h` line 99). In `P_CrossCompatibleSpecialLine` and `P_UseSpecialLine`,
  `special >= GenEnd` is "out of range" and does nothing. `wad.mjs` reads the linedef special as
  `readUInt16LE`, so 0x8000-0xFFFF can reach `describeSpecial`. Production change needed.
- Everything else the AC lists already works (characterisation, **green on arrival**, kept because
  the AC asks for it, as in AC9/AC11):
  - Spot checks: 11 = S1 exit, 26 = DR blue door, 126 = WR monster-only teleport.
  - Generalized trigger = `special & 7` in the order WalkOnce, WalkMany, SwitchOnce, SwitchMany,
    GunOnce, GunMany, PushOnce, PushMany (`p_spec.h` lines 108-109, enum lines 228-237) =
    W1 WR S1 SR G1 GR D1 DR.
  - Generalized category ranges match the `Gen*Base` defines (`p_spec.h` lines 100-106).
  - usesTag: D-trigger specials (vanilla and generalized) act on the line's back sector, not a
    tagged sector. Engine sources: vanilla manual doors are the `EV_VerticalDoor` group in
    `P_UseSpecialLine` (`p_switch.c` lines 609-622). Generalized push types use
    `FIND_GENLIN_SECTORS` (`p_genlin.c` line 47, back sector for PushOnce/PushMany), and
    `p_switch.c` exempts them from the tag requirement with `(line->special&6)!=6`. Exits and
    scrollers don't use tags (`P_CheckTag` zero-tag list, `p_spec.c` around line 1330).
- **VANILLA_SPECIALS sample checked against the engine.** All 141 entries' trigger letters agree
  with the engine's case labels. The probe flags four entries, and each was checked by hand: 24 and
  47 are G1 because `P_ShootCompatibleSpecialLine` calls `P_ChangeSwitchTexture(line,0)` (46 calls it
  with 1, so GR). 52 and 124 (walk exits) never clear the special, but the level ends, so W1 is the
  usual name. Keyed doors match `p_doors.c`: 26/32 blue, 27/34 yellow, 28/33 red (lines 629-659),
  99/133 blue, 134/135 red, 136/137 yellow (lines 465-489); 99/134/136 are SR and 133/135/137 S1
  (`p_switch.c`).
- **Gaps outside this AC (not tested here, proposed as a follow-up):** 78 (SR change texture
  only) and 85 (scroll right) are Boom specials inside 1-141 that the table leaves out. Boom extended
  142-272 are not described either, although the file header says describeSpecial decodes them. All
  of these come back as `unknown` today. The unknown-special tests therefore use values the engine
  really doesn't define (0x2F7F, 0x8000, 0xFFFF), not 78/85/142, so a later fix can't break them.

## Files

- **Create** `test/unit/wad/linespecials.test.mjs`. Use namespace import + wrappers, as in
  `things.test.mjs`: `import * as ls from '../../../scripts/lib/wad/linespecials.mjs'`,
  `const describeSpecial = (...a) => ls.describeSpecial(...a)`, same for `usesTag`, and
  `ls.VANILLA_SPECIALS` read inside the tests.
- **Extend** `test/helpers/engine-src.mjs` with two exports (reuse `SRC` and `MISSING`):
  - `engineSource(file) -> string`: reads `SRC/<file>` as latin1 and throws `new Error(MISSING)` if
    the file is missing. Cache it per file.
  - `engineDefines(file) -> Record<string, number>`: every `#define NAME <int>` line
    (hex `0x..` or decimal) in that file, as numbers. Other `#define`s are skipped.
- A local helper in the test file: `caseNumbers(text) -> number[]`, the `N` of every `case N:`
  in `text`. Plus `between(src, startMarker, endMarker)`, a string slice used to scope it.
- Generalized test values are **built from the engine defines** so they follow `p_spec.h`, not
  hand-written hex: `const G = engineDefines('p_spec.h')`. The enum orders are copied as constants
  in the test, with a comment citing their `p_spec.h` lines:
  `TRIG = ['W1','WR','S1','SR','G1','GR','D1','DR']` (triggertype_e) and
  `KEYKIND = { AnyKey:0, RCard:1, BCard:2, YCard:3, RSkull:4, BSkull:5, YSkull:6, AllKeys:7 }`
  (keykind_e). Expected hex values appear in comments and assertion messages so failures stay
  readable.
- No fixtures, no WADs, no I/O except reading the submodule source.

## Cases

`d(n)` = `describeSpecial(n)`. `G.X` = define from `p_spec.h`.

| # | Test name | Setup | Action | Assertion |
|---|-----------|-------|--------|-----------|
| 1 | `special 11 is a switch-once level exit that ignores its tag` | none | `d(11)`, `usesTag(d(11))` | `special 11`, `trigger 'S1'`, `category 'exit'`, `usesTag` falsy |
| 2 | `special 26 is a repeatable blue-key door opened on the line itself` | none | `d(26)` | `trigger 'DR'`, `category 'door'`, `key 'blue'`, `usesTag` falsy |
| 3 | `special 126 is a repeatable monster-only teleport that uses its tag` | none | `d(126)` | `trigger 'WR'`, `category 'teleport'`, `monstersOnly === true`, `usesTag` true |
| 4 | `vanilla keyed doors need the colour the engine checks` | expected map {26 blue, 27 yellow, 28 red, 32 blue, 33 red, 34 yellow, 99 blue, 133 blue, 134 red, 135 red, 136 yellow, 137 yellow} (comment: p_doors.c 465-489, 629-659) | `d(n).key` for each; plus `d(1)`, `d(31)`, `d(29)`, `d(117)` | each key equals the map entry (message names n); the four unkeyed doors have `key === undefined` |
| 5 | `manual doors don't use tags` | list 1, 26, 27, 28, 31, 32, 33, 34, 117, 118 | `usesTag(d(n))` | falsy for each, and `trigger` starts with `D` |
| 6 | `doors triggered from elsewhere use their tag` | 2 (W1), 29 (S1), 46 (GR), 63 (SR), 99 (SR blue), 133 (S1 blue) | `usesTag(d(n))` | true for each |
| 7 | `vanilla manual specials are exactly the engine's EV_VerticalDoor cases` | `src = engineSource('p_switch.c')`; `caseNumbers(between(src, 'Dispatch to handler according to linedef type', 'EV_VerticalDoor'))` | keys of `VANILLA_SPECIALS` whose trigger starts with `D` | sorted lists deepEqual (`[1,26,27,28,31,32,33,34,117,118]`) |
| 8 | `every vanilla special that ignores its tag is one the engine allows with tag 0` | `body = between(engineSource('p_spec.c'), 'int P_CheckTag(line_t *line)', 'zero tag not allowed')`; `allowed = new Set(caseNumbers(body))` | vanilla numbers with `!usesTag(d(n))` | every one is in `allowed` (message lists the missing ones); the list is non-empty and includes 11, 26, 48, 52 |
| 9 | `vanilla triggers match the engine for a sample` | {7 S1, 10 W1, 24 G1, 46 GR, 47 G1, 51 S1, 52 W1, 62 SR, 88 WR, 124 W1, 141 W1} (comment: checked against p_switch.c / p_spec.c case labels) | `d(n).trigger` | equals expected, message names n |
| 10 | `generalized trigger is the low three bits` | for each base in `G.GenCrusherBase, GenStairsBase, GenLiftBase, GenLockedBase, GenDoorBase, GenCeilingBase, GenFloorBase` and t = 0..7 | `d(base + t).trigger` | `TRIG[t]` |
| 11 | `generalized category follows the engine ranges, first and last value of each` | pairs from defines: [GenCrusherBase, GenStairsBase-1] crusher; [GenStairsBase, GenLiftBase-1] stairs; [GenLiftBase, GenLockedBase-1] lift; [GenLockedBase, GenDoorBase-1] door; [GenDoorBase, GenCeilingBase-1] door; [GenCeilingBase, GenFloorBase-1] ceiling; [GenFloorBase, GenEnd-1] floor | `d(lo).category`, `d(hi).category` | equal the named category (hex in message) |
| 12 | `generalized locked door needs the key colour it encodes` | `lock(kind, trig, nkeys=0) = G.GenLockedBase + (nkeys << G.LockedNKeysShift) + (kind << G.LockedKeyShift) + trig`; BCard/S1 (0x3882), RCard/W1, YCard/G1, RSkull/DR (0x3907), BSkull/SR, YSkull/WR | `d(...)` | `category 'door'`, `key` is blue, red, yellow, red, blue, yellow; trigger is the one encoded |
| 13 | `generalized locked door with skull-is-card set keeps its colour` | `lock(YCard, D1, 1)` (0x3AC6), `lock(RSkull, S1, 1)` | `d(...)` | `key 'yellow'` / `key 'red'`; trigger `D1` / `S1` |
| 14 | `generalized locked door can open with any key or need all keys` | `lock(AnyKey, WR)` (0x3801), `lock(AllKeys, SR)` (0x39C3), `G.GenDoorBase - 1` (0x3BFF: AllKeys, nkeys, DR) | `d(...)` | key `'any'`, `'all'`, `'all'` |
| 15 | `generalized specials other than locked doors carry no key` | GenDoorBase, GenDoorBase+7, GenFloorBase, GenCeilingBase+2, GenLiftBase+4, GenStairsBase, GenCrusherBase | `d(n).key` | `undefined` |
| 16 | `generalized push specials act on the line itself, the rest use their tag` | each Gen*Base as in 10, t = 0..7 | `usesTag(d(base+t))` | falsy for t = 6, 7 (D1, DR); true for t = 0..5 |
| 17 | `an unknown special has category unknown` | 0x2F7F (just below GenCrusherBase) | `d(0x2F7F)` | `special 0x2F7F`, `category 'unknown'`, `action` is a non-empty string |
| 18 | `regression: specials past the generalized range are unknown, not floors` | `G.GenEnd` (0x8000), 0xFFFF | `d(n).category` | `'unknown'` for both |
| 19 | `special 0 has no description and no tag use` | none | `d(0)`, `usesTag(null)`, `usesTag(undefined)` | `d(0) === null`; both usesTag results falsy |

Assertions use field-by-field `assert.equal` (not `deepEqual` on the whole object), because
`key: undefined` vs. absent must not matter and extra fields such as `action` or `monsters` are free.
Falsy checks use `assert.ok(!usesTag(x))`, because today `usesTag` returns `false`/`null`/`undefined`.

## Expected RED

| # | Before the change |
|---|-------------------|
| 1-11, 15-17, 19 | **Green on arrival** (characterisation). The probe confirms each value. They lock in behaviour the AC names, which the engine source backs up. |
| 12 | `AssertionError: expected 'blue', got 'locked'` (0x3882). The first failing assertion is the BCard key. |
| 13 | `expected 'yellow', got 'locked'` (0x3AC6). |
| 14 | `expected 'any', got 'locked'` (0x3801). |
| 18 | `expected 'unknown', got 'floor'` (0x8000). |

7 and 8 depend on the markers `Dispatch to handler according to linedef type`, `EV_VerticalDoor`,
`int P_CheckTag(line_t *line)` and `zero tag not allowed` (all present at 506ee5e58). If a marker is
missing, the test fails with a message naming the marker (`between` throws), not with an empty list.

## Interfaces assumed

From `scripts/lib/wad/linespecials.mjs` (all exist already; only behaviour changes):

- `describeSpecial(special: number) -> null | { special, trigger, category, action, key?, monstersOnly?, ... }`
  - `0` -> `null` (unchanged).
  - Generalized locked door (`0x3800 <= s < 0x3C00`): `key` is one of
    `'any' | 'red' | 'blue' | 'yellow' | 'all'`, picked by `(s & 0x1C0) >> 6` →
    `[any, red, blue, yellow, red, blue, yellow, all]`. Bit 0x200 does not change the colour.
    Category stays `'door'`.
  - Other generalized specials: no `key` (undefined).
  - `s >= 0x8000`: `{ special, trigger: '?', category: 'unknown', action }`, the same shape as
    other unknown specials.
- `usesTag(def) -> boolean-ish` (unchanged): falsy for D1/DR triggers, the `'-'` trigger and the
  `exit` category, and for a null/undefined def; truthy otherwise.
- `VANILLA_SPECIALS: Record<number, { trigger, category, action, key?, monstersOnly?, monsters? }>`
  (unchanged).

From `test/helpers/engine-src.mjs` (new): `engineSource(file)`, `engineDefines(file)` as above.

`prepare-map.mjs` already uses `def.key || null`, so it picks up the colour with no change.

## Decisions / ambiguities

1. **Key representation for generalized locks: colour only.** Card and skull of one colour both
   give `'red'`, etc. That matches the vanilla convention (26 accepts card or skull and is
   `'blue'`). The card/skull distinction when bit 9 is clear (exact key needed) is dropped. If
   routing ever needs it, a later field (e.g. `keyExact`) can add it without breaking these tests.
2. **"Door types don't use tags"** is read as manual/push doors (D1/DR, vanilla and generalized).
   Switch-, walk- and gun-triggered doors (2, 29, 46, 63, 99, 133, generalized S/W/G doors) use
   tags, as the engine does.
3. Unknown specials keep `usesTag` truthy (current behaviour, harmless: prepare-map finds the tagged
   sectors). Not asserted, so it stays open.
4. Follow-up proposal (not in AC12): describe Boom 78, 85 and the extended specials 142-272. Fix the
   linespecials.mjs header comment, which claims they are decoded.

## Decisions at approval (orchestrator, fast mode, 2026-11-26)
1-3 as proposed (lock key = colour only; only D1/DR doors ignore tags; usesTag truthy for unknown).
4. Boom 78/85 and extended 142-272 missing from the table: follow-up, not this AC.
