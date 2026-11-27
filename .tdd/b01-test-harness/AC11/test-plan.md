# AC11 test plan: DEHACKED and the thing table, with their regressions

Tier: unit. Two new test files, one new fixture, one small new helper. The engine table comes from
the real submodule source (`dsda-doom/prboom2/src/info.c`, `p_mobj.h`), read through the AC10 parse
functions, never written. A missing submodule fails every test that needs it with the AC10 message
`dsda-doom submodule not checked out (git submodule update --init)` (AC10 decision 1).

## Findings from probing the current code (2026-11-27, submodule at 506ee5e58, suite 277/277 green)

Probe script: `C:\Users\phili\AppData\Local\Temp\claude\4c9a46ba044311b1\959dbfa1-2453-4736-bcea-48c2e7a63b0b\scratchpad\probe11.mjs`.

- **Real bug 1: Frame "Sprite number" overrides never apply.** `parseDehacked` treats any line
  starting with one of `Pointer|Sound|Ammo|Weapon|Cheat|Misc|Text|Sprite|Patch|Doom` as a new block
  header (`/^(...)\b/`). The Frame field `Sprite number = 42` starts with `Sprite`, so it ends the
  Frame block before it is read. `frames.get(502)` is `{}` and the spawn sprite stays the engine one.
  (The engine matches block names by prefix too, but its block procedures consume their own field
  lines up to a blank line, so it never sees `Sprite number` as a header.) Production change needed.
- **Real bug 2: `ID # = N` is never read.** `line.replace(/#.*$/, '')` strips from any `#`, so
  `ID # = 3333` becomes `ID`, which has no `=`, and the doomednum change is lost even though
  `THING_FIELDS` lists `'id #'`. The engine (`d_deh.c` line 1738) only treats a line whose *first
  character* is `#` as a comment. Production change needed if case D3 is kept (user decision 1).
- Everything else the AC lists already works: names, numeric Bits, named Bits (`+`, `|`, spaces,
  any case), fixed-point Width/Height, comments as whole lines, unknown blocks (Pointer, Sound,
  Ammo, Weapon, Cheat, Misc, Text, Sprite, [CODEPTR], [STRINGS]) ending the Thing block, all the
  categories, the default-label regression ("Trooper"/"Sargeant" are in `DEH_DEFAULT_LABELS`) and
  the player-start regression (`MARKERS` seeds 1-4, 11, 14, 87, 89). Those tests are
  **green on arrival** (characterisation), kept because the AC asks for them, as in AC9.
- Facts from the real table used below: DEH Thing 2 = MT_POSSESSED (3004), Thing 3 = MT_SHOTGUY
  (9), Thing 12 = MT_TROOP (3001), Thing 15 = MT_HEAD (3005, radius 31, height 56, flags 0x404206,
  spawnstate 502, sprite HEAD), Thing 31 = MT_BARREL (2035). Sprite index 42 = `BOSS`.
  MF_NOGRAVITY = 0x200, MF_FLOAT = 0x4000.
- `things.mjs` needs no change.

## Fixture: `test/fixtures/sample.deh` (new, synthetic, LF)

`test/fixtures/** -text` keeps it byte-for-byte. Tests never rely on its line endings (case D11
builds CRLF in memory). Exact content:

```
Patch File for DeHackEd v3.0
# Synthetic sample patch for the unit tests, written by hand (not from a real WAD).
# Thing 99 (Ghost) sits in a comment and must be ignored.
Doom version = 21
Patch format = 6

Thing 2 (Trooper)
Hit points = 30

Thing 3 (Sargeant)
Bits = SOLID+SHOOTABLE+COUNTKILL | NOGRAVITY

Thing 15 (Spectrocaco)
Width = 1966080
Height = 4194304
Bits = 4194310
#Hit points = 1

Thing 31
Hit points = 40

Frame 502
Sprite number = 42
Duration = 10

Pointer 0 (Frame 1)
Codep Frame = 2

Text 4 4
TROOSARG

[CODEPTR]
FRAME 1 = Look
```

The `ID #` case (D3) is an inline string, not in the fixture, so dropping it leaves the fixture alone.

## Helper: `test/helpers/engine-src.mjs` (new)

Shared by `dehacked.test.mjs`, `things.test.mjs` and later AC13. Same path and message as
`engine-info.test.mjs` (that file is left unchanged).

```js
export const SRC            // fileURLToPath of <repo>/dsda-doom/prboom2/src/
export const MISSING        // 'dsda-doom submodule not checked out (git submodule update --init)'
export function realEngine() // -> { engine: { entries, flags, states }, spriteNames }
```
`realEngine()` throws `new Error(MISSING)` if `info.c` or `p_mobj.h` is missing; otherwise reads both
once (latin1, cached) and returns `parseMobjInfo(info, parseMobjFlags(mobj))` plus
`parseSpriteNames(info)`. Callers must not mutate it (applyDehacked already copies entries).

Test files also read the fixture with `readFileSync(new URL('../../fixtures/sample.deh', import.meta.url), 'latin1')`
and use the namespace-import wrapper pattern from `engine-info.test.mjs`.

Shared setup in both files:
```js
const { engine, spriteNames } = realEngine();          // inside each test (so a missing submodule fails the test, not the file)
const patch   = parseDehacked(SAMPLE);
const entries = applyDehacked(engine, patch, spriteNames);
const table   = buildThingTable(entries, engine.flags);  // things.test.mjs only
const byMt = mt => entries.find(e => e.mt === mt);
```
Fixture preconditions asserted with a message where a test depends on them, e.g.
`engine.entries[14].mt === 'MT_HEAD'`, `engine.entries[14].spawnstate === 502`, `spriteNames[42] === 'BOSS'`
("sample.deh assumes ..."), so a submodule bump breaks loudly instead of silently.

## Cases: `test/unit/wad/dehacked.test.mjs`

| # | Test name | Setup | Action | Assertion |
|---|---|---|---|---|
| D1 | `parseDehacked reads thing numbers and names` | sample.deh | `parseDehacked` | `[...things.keys()].sort()` deepEquals `[2, 3, 15, 31]` (no Thing 99, nothing from Pointer/Text/[CODEPTR]); names `'Trooper'`, `'Sargeant'`, `'Spectrocaco'`; Thing 31 name `null` |
| D2 | `comment lines are ignored` | sample.deh, real engine | parse + apply | `things.has(99) === false`; MT_HEAD `health === 400` (the `#Hit points = 1` line inside Thing 15 is not applied) |
| D3 | `a # inside a line is not a comment (ID # sets the doomednum)` | inline `'Thing 12 (Imp)\nID # = 3333\n'`, real engine | parse + apply | MT_TROOP `doomednum === 3333` |
| D4 | `numeric Bits replace the flags` | sample.deh, real engine | parse + apply | MT_HEAD `flags === 0x400006n` (FLOAT and NOGRAVITY gone, was 0x404206n) |
| D5 | `named Bits combine names joined by + and \|` | sample.deh, real engine | parse + apply | MT_SHOTGUY `flags === engine.flags.MF_SOLID \| MF_SHOOTABLE \| MF_COUNTKILL \| MF_NOGRAVITY` (= 0x400206n) |
| D6 | `Width and Height are read as fixed point` | sample.deh, real engine | parse + apply | MT_HEAD `radius === 30`, `height === 64` |
| D7 | `a Frame block reads its sprite number` | sample.deh | `parseDehacked` | `[...frames.keys()]` deepEquals `[502]`; `frames.get(502).sprite === 42` |
| D8 | `a Frame sprite override changes the spawn sprite of things using that frame` | sample.deh, real engine | parse + apply | MT_HEAD `sprite === 'BOSS'`; MT_POSSESSED `sprite === 'POSS'` (unrelated frame untouched) |
| D9 | `<header> ends the Thing block` (one test per header: `Pointer 0 (Frame 1)`, `Sound 1`, `Ammo 0`, `Weapon 1`, `Cheat 0`, `Misc 0`, `Text 4 4`, `Sprite 3`, `[CODEPTR]`, `[STRINGS]`) | inline `` `Thing 2 (Trooper)\nHit points = 30\n\n${header}\nHit points = 999\nBits = 0\n` ``, real engine | parse + apply | MT_POSSESSED `health === 30`, `flags === 0x400006n` (the colliding fields in the unknown block are not applied) |
| D10 | `applyDehacked applies hit points and marks only patched things as modified` | sample.deh, real engine | parse + apply | MT_POSSESSED `health === 30`, `dehModified === true`; MT_BARREL `health === 40`; MT_TROOP `dehModified === false`; `engine.entries[1].health === 20` (input not mutated) |
| D11 | `a CRLF patch parses the same as LF` | sample.deh, LF-normalised and CRLF-converted in memory | `parseDehacked` on both | `deepEqual` of `{things, frames}` (Maps), plus the direct check `things.get(15).name === 'Spectrocaco'` on the CRLF result |

D9 is 10 tests generated in a loop inside `describe('unknown blocks are ignored')`. Total in this
file: 20 tests.

## Cases: `test/unit/wad/things.test.mjs`

Categories are checked on the unpatched engine table (`buildThingTable(engine.entries, engine.flags)`);
names on the sample-patched table.

| # | Test name | Setup | Action | Assertion |
|---|---|---|---|---|
| T1 | `keycards and skull keys are keys with their colour` | real engine | `buildThingTable` | 5/40 → `key 'blue'`, 6/39 → `'yellow'`, 13/38 → `'red'`; all `category 'key'` |
| T2 | `weapons get the weapon category` | real engine | as T1 | 2001, 2002, 2003, 2004, 2005, 2006, 82 → `category 'weapon'` |
| T3 | `ammo and the backpack get the ammo category` | real engine | as T1 | 2007, 2008, 2010, 2046, 2047, 2048, 2049, 17, 8 → `category 'ammo'` |
| T4 | `starts, teleport destinations and boss spots are markers` | real engine | as T1 | 11, 14, 87, 89 → `category 'marker'`, `countKill false`; 11 name `'Deathmatch start'`, 14 name `'Teleport destination'` |
| T5 | `the barrel is a barrel, not a monster` | real engine | as T1 | 2035 → `category 'barrel'`, `countKill false`, name `'Barrel'` |
| T6 | `a real DEH rename is kept` | sample-patched | `buildThingTable(entries, engine.flags)` | 3005 `name 'Spectrocaco'`, `vanillaName 'Cacodemon'`, `category 'monster'`; 2035 (patched, no name) `name 'Barrel'` |
| T7 | `regression: DeHackEd default labels shown as monster names` | sample-patched | as T6 | 3004 `name 'Zombieman'` (not `'Trooper'`), `health 30` (proves the patch applied); 9 `name 'Shotgun guy'` (not `'Sargeant'`) |
| T8 | `regression: player starts reported as unknown things` | unpatched and sample-patched tables | as T1 / T6 | for types 1-4 on both tables: present, `category 'marker'`, name `'Player N start'` |

8 tests. T7 and T8 names are exactly the regression names in the AC.

Grand total: **28 tests** (D1-D8, D10, D11 + 10 D9 tests + 8 T tests).

Deterministic: no temp files, env or network. Real source parsed once per file (cached), well under
100 ms.

## Expected RED

| # | Before the production change |
|---|---|
| D3 | `AssertionError: 3001 !== 3333` (`ID # = 3333` stripped to `ID` by the `#` comment rule) |
| D7 | `AssertionError: undefined !== 42` (`Sprite number` ends the Frame block); the keys check passes |
| D8 | `AssertionError: 'HEAD' !== 'BOSS'` |
| D1, D2, D4-D6, D9 (all 10), D10, D11 | **Green on arrival** (characterisation, required by the AC) |
| T1-T8 | **Green on arrival** (characterisation; both regressions are already fixed) |

So the RED step shows exactly 3 failing tests (2 if D3 is dropped). Any other failure in RED is a
planning error (most likely a wrong engine fact; check the fixture preconditions first).

Showing the green-on-arrival regressions can fail (optional, done in a scratch copy, never in
the repo): with `'trooper'` and `'sargeant'` removed from `DEH_DEFAULT_LABELS`, T7 fails
`'Trooper' !== 'Zombieman'`; without the `MARKERS` seeding loop in `buildThingTable`, T8 fails on
`table.get(1)` being undefined; with `#` handling reverted after GREEN, D3 fails again.

## Interfaces assumed (contract for the code planner)

Existing, unchanged signatures:

| Function | Contract used by the tests |
|---|---|
| `parseDehacked(text)` | `{ things: Map<dehThingNumber, { name: string\|null, fields }>, frames: Map<stateIndex, { sprite?: number }> }`. Tests read only `things` keys, `.name`, `frames` keys and `.sprite`. LF or CRLF. |
| `applyDehacked(engine, patch, spriteNames)` | `engine = { entries, flags, states }` from `parseMobjInfo`; returns a new entries array (input not mutated) with `health, radius, height, flags: BigInt, doomednum, sprite, dehName, dehModified` |
| `buildThingTable(entries, engineFlags)` | `Map<doomednum, { name, vanillaName, category, key, countKill, health, ... }>` |
| `parseMobjFlags`, `parseMobjInfo`, `parseSpriteNames` | from AC10, via `test/helpers/engine-src.mjs` |

DEH format rules the tests pin:
- A comment is a line whose first non-blank character is `#`. A `#` later in a line is data (`ID # = N`).
- A block header (Thing, Frame, Pointer, Sound, Ammo, Weapon, Sprite, Cheat, Misc, Text, `[...]`,
  plus the `Doom version` / `Patch format` header lines) ends the current block. A `key = value`
  line inside a block such as `Sprite number = 42` is a field, not a header. One possible fix: test
  for a field (`=`) before testing for a header, or require headers to be `Keyword <number>` / `[...]`.
  `Sprite 3` must still end a Thing block (D9).
- Width/Height are 16.16 fixed point (`/ 65536`). Numeric Bits are decimal; named Bits are flag names
  without `MF_`, joined by `+`, `|` or spaces.

Production changes: `scripts/lib/wad/dehacked.mjs` only (two rules above). `things.mjs` unchanged.
`prepare-map.mjs` unchanged.

## Ambiguities / for the user to decide

1. **Keep D3 (`ID #` bug)?** It isn't named in the AC, but the cause is the comment rule the AC
   covers, and the field is already in `THING_FIELDS`. Recommended: keep. Dropping it removes one
   test and the `#` change.
2. **Keep D11 (CRLF patch)?** Not named in the AC. DEHACKED lumps are often CRLF, and the CRLF
   `info.c` bug happened before. It's green on arrival and cheap. Recommended: keep.
3. **Trailing comments.** After the fix, `Hit points = 30 # note` gives `NaN` (today it gives 30).
   Real patches put comments on their own lines, so no test pins this either way. Say if it should
   be handled.
4. **Follow-up (not this AC): several DEH sources lose earlier names.** `applyDehacked` resets
   `dehName`/`dehModified` on every call, and `prepare-map.mjs` applies each DEHACKED lump and `--deh`
   file in turn, so a rename from an earlier patch is lost when a later patch runs (stats survive).
   Proposed as a new backlog item, or covered with AC13.
5. Categories T1-T5 use the unpatched table. That way a fixture change can't hide a category bug.

## Decisions at approval (orchestrator, fast mode, 2026-11-26)
1. Keep D3 (`ID #` bug) and D11 (CRLF patch).
2. Add D12 `parseDehacked reads only the leading number of a value, like the engine`: the engine's
   `M_StrToInt` (m_misc.c:971) is sscanf of " 0x%x" / " 0X%x" / " 0%o" / " %d", so trailing text is ignored.
   Inline cases (no fixture change): `Hit points = 30 # note` -> 30; `Speed = 0x10` -> 16; `Mass = 010` -> 8.
   Expected RED: NaN (or whatever the current value is) for the trailing-text case after... currently the `#`
   strip hides it, so the trailing-text case may pass today; the hex/octal cases decide RED. Record actual.
3. `applyDehacked` clearing renames between patches: follow-up (state.json followUps), not this AC.
