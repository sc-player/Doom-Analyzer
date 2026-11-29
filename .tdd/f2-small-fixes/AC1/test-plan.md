# f2-small-fixes test plan: AC1 (BL2), AC2 (BL3), AC3 (BL4)

One plan for the three small ACs (fast mode, one commit). Source of the decisions: `../interview.md`.
Engine reference (read-only): submodule `dsda-doom/prboom2/src` (`p_spec.c`, `p_switch.c`, `p_setup.c`, `p_floor.c`),
the same tree the existing `engineSource` / `engineDefines` helpers read. Nothing under `C:\Users\phili\source\repos\dsda-doom`
is read or written by the tests.

Baseline: `npm test` = 647 pass, 0 fail (2026-11-29).

## Current behaviour (probed from the scratchpad)

- `parseTrace('')` and `parseTrace('\r\n')` throw `Cannot read properties of undefined (reading 'split')`;
  `parseTrace(header only)` already returns `[]`.
- `checkTrace([], ctx)` throws `Cannot read properties of undefined (reading 'kills')` (`ev.at(-1)` is undefined).
- prepare-map with a header-only `--trace` therefore crashes with a TypeError and exit 1 **before** writing any map
  file (the trace is parsed before the writes). A crash already exits 1, so "exit 1" alone is not a valid RED; the
  tests below fail on the missing files / missing check instead.
- prepare-map already prints every check as `  [ok|FAIL] <name> — <detail>` on stdout, but always exits 0.
- `applyDehacked` starts from `engine.entries.map(e => ({ ...e, dehName: null, dehModified: false }))`, so every
  call wipes names and the modified flag of an earlier patch; it also re-derives every spawn sprite from
  `engine.states` unless *this* patch has a Frame override, so an earlier patch's Frame sprite is lost too. prepare-map
  calls it once per DEH source with `{ ...engine, entries }` (entries = previous result): stats survive, names don't.
- `describeSpecial(n)` returns `category 'unknown'`, trigger `'?'` for 78, 85 and every number 142-272.
- Engine handling of 142-272 (extracted from the source, see helpers below): 130 numbers handled; **270 is the only
  number in 142-272 the engine ignores** (stays unknown). Outside the range the same extraction also finds 78 (SR),
  48/85 (static scrollers) and 1024-1026 (MBF21 tagged scrollers, not in this AC; stay unknown).
  - W1 (p_spec.c "Extended walk once triggers" .. "end of added W1 linedef types"): 142-146, 153, 199, 200, 207, 219,
    227, 231, 235, 239, 243, 262, 264, 266, 268
  - WR ("Extended walk many retriggerable" .. "end of added WR linedef types"): 147-152, 154-157, 201, 202, 208, 212,
    220, 228, 232, 236, 240, 244, 256, 257, 263, 265, 267, 269
  - G1 ("added new gun linedefs here" .. "end addition of new gun linedefs"): 197, 198
  - S1 (p_switch.c first "added linedef types to fill all functions out so that" .. "end of added S1 linedef types"):
    158-175, 189, 203, 204, 209, 221, 229, 233, 237, 241
  - SR ("end of added S1 linedef types" .. "end of added SR linedef types"): 78, 176-188, 190-196, 205, 206, 210, 211,
    222, 230, 234, 238, 258, 259
  - static, `-` (`P_SpawnCompatibleExtra` 213 242 261 271 272; `P_SpawnCompatibleScroller` 48 85 250-255 plus the
    `245..249` and `214..218` range ifs; `P_SpawnCompatibleFriction` 223; `P_SpawnCompatiblePusher` 224-226;
    `P_PostProcessCompatibleLineSpecial` in p_setup.c 260)
- STRG MAP04 (`data/strg/strg04/map/validation.json`): `unknownSpecials: []`, one DEH source (`STRG.wad:DEHACKED`).
  So none of the fixes should change its map data; no regeneration expected (the integration trace test guards it).

## Interfaces assumed (contract for the code planner)

### AC1 — `scripts/lib/trace.mjs`, `scripts/prepare-map.mjs`
- `parseTrace(text)`: empty text, whitespace/newlines only, or a header with no rows -> `[]`. Never throws for those.
- `checkTrace(ev, ctx)`: when `ev` is empty it returns exactly
  `[{ name: 'trace has events', ok: false, detail: '0 events' }]` and does not touch `ctx`. When `ev` is non-empty it
  returns the existing six checks unchanged (no 'trace has events' entry; keeps the unit test `NAMES`, prepare-map's
  9 checks and the integration test's 9 checks valid).
- prepare-map: always writes `map.json`, `things.json`, `lines.json`, `sectors.json`, `validation.json` (and
  `wad.json`); prints every check as today (`[FAIL] <name>` on stdout for failures); then exits **1** if any check in
  `validation.checks` has `ok !== true`, else 0 (use `process.exitCode = 1` after the writes). No stack trace for a
  header-only or empty trace. Usage errors keep exit 2.

### AC2 — `scripts/lib/wad/dehacked.mjs`
- `applyDehacked(engine, patch, spriteNames)` signature unchanged. `engine.entries` may be the result of an earlier
  `applyDehacked`; the result:
  - keeps an entry's earlier `dehName`, `dehModified` and field values unless this patch sets them;
  - a Thing block with a `(name)` replaces `dehName`; a Thing block without a name leaves `dehName` as it was;
  - keeps the entry's current `sprite` unless this patch overrides the Frame of its spawnstate or sets its
    `Initial frame` (then: Frame override sprite, else `engine.states[spawnstate].sprite`, as today);
  - on vanilla engine entries (no `dehName` field) untouched entries still get `dehName: null, dehModified: false`;
  - never mutates `engine.entries` or its objects.
- prepare-map keeps applying the DEH sources in load order (WAD lumps, then `--deh` files) by feeding each result
  into the next call; no change needed there beyond what applyDehacked guarantees.

### AC3 — `scripts/lib/wad/linespecials.mjs`
- `describeSpecial(n)` returns `{ special, trigger, category, action, ...extra }` for 78, 85 and the 130 handled
  numbers in 142-272 (`extra` as today: `key`, `monsters`, `monstersOnly`). 270 and 1024-1026 stay
  `{ trigger: '?', category: 'unknown', action: 'Special N (not in table)' }`; 0x2F7F, 0x8000 (GenEnd), 0xFFFF stay
  unknown.
- `usesTag(def)` = "acts on the sectors carrying the line's tag" (feeds `affects` in prepare-map). True for the
  static sector-tag specials listed below even though their trigger is `-`; false for line-to-line teleports, 254/249/218
  (tag names lines), 260, 255, 85, exits.
- 78 and 85 may go into `VANILLA_SPECIALS`; 142-272 must **not** (the existing test "every vanilla special that ignores
  its tag is one the engine allows with tag 0" iterates `VANILLA_SPECIALS`, and 243/244/262-267 are not in
  `P_CheckTag`'s list). A separate table (e.g. exported `BOOM_SPECIALS`) is the code planner's choice; tests only use
  `describeSpecial` / `usesTag` / `VANILLA_SPECIALS`.
- New categories: `texture` (change texture/type only), `transfer` (242, 271, 272), `friction` (223), `pusher`
  (224-226), `translucent` (260). Elevators use `lift`; 213/261 use `light`; scrollers use `scroll`.

Proposed table (tests pin the starred columns for a sample and every trigger; wording of non-twin actions is free):

| Numbers | Trigger* | Category* | Action (twin = same text as vanilla) | Tag* |
|---|---|---|---|---|
| 142 W1, 147 WR, 178 SR | | floor | twin 140 | yes |
| 143 W1, 148 WR | | floor | twin 66 | yes |
| 144 W1, 149 WR | | floor | twin 67 | yes |
| 145 W1, 152 WR | | ceiling | twin 41 | yes |
| 146 W1, 155 WR, 191 SR | | floor | twin 9 (Donut) | yes |
| 150 WR, 165 S1, 185 SR | | crusher | twin 141 | yes |
| 151 WR, 166 S1, 186 SR | | ceiling | Ceiling raise to highest adjacent, floor lower to lowest adjacent | yes |
| 153 W1, 154 WR, 189 S1, 190 SR | | texture | Change floor texture/type (trigger model) | yes |
| 239 W1, 240 WR, 241 S1, **78 SR** | | texture | Change floor texture/type (numeric model) | yes |
| 156 WR, 172 S1, 193 SR | | light | twin 17 | yes |
| 157 WR, 173 S1, 194 SR | | light | twin 104 | yes |
| 158 S1, 176 SR | | floor | twin 30 | yes |
| 159 S1, 177 SR | | floor | twin 37 | yes |
| 160 S1, 179 SR | | floor | twin 59 | yes |
| 161 S1, 180 SR | | floor | twin 58 | yes |
| 162 S1, 181 SR / 163 S1, 182 SR | | lift | twin 53 / twin 54 | yes |
| 164 S1, 183 SR / 184 SR | | crusher | twin 6 / twin 25 | yes |
| 167 S1, 187 SR | | ceiling | twin 44 | yes |
| 168 S1, 188 SR | | crusher | twin 57 | yes |
| 169 S1, 192 SR / 170 S1 / 171 S1 | | light | twin 12 / 35 / 13 | yes |
| 174 S1, 195 SR | | teleport | twin 39, `monsters: true` | yes |
| 175 S1, 196 SR | | door | twin 16 | yes |
| 197 G1 / 198 G1 | | exit | Exit level / Secret exit | no |
| 199 W1, 201 WR, 203 S1, 205 SR | | ceiling | Ceiling lower to lowest adjacent ceiling | yes |
| 200 W1, 202 WR, 204 S1, 206 SR | | ceiling | Ceiling lower to highest adjacent floor | yes |
| 207 W1, 208 WR, 209 S1, 210 SR | | teleport | Teleport (silent), `monsters: true` | yes |
| 211 SR, 212 WR | | floor | Floor toggle between floor and ceiling (instant) | yes |
| 219 W1, 220 WR, 221 S1, 222 SR | | floor | Floor lower to next lower adjacent | yes |
| 227-230 (W1 WR S1 SR) | | lift | Elevator raise to next higher floor | yes |
| 231-234 | | lift | Elevator lower to next lower floor | yes |
| 235-238 | | lift | Elevator to the line's front-sector floor | yes |
| 243 W1, 244 WR | | teleport | Teleport to line with same tag (silent), `monsters: true` | no |
| 262 W1, 263 WR | | teleport | same, reversed, `monsters: true` | no |
| 264 W1, 265 WR / 266 W1, 267 WR | | teleport | line teleport reversed / normal, `monstersOnly: true` | no |
| 268 W1, 269 WR | | teleport | Teleport (silent, monsters only), `monstersOnly: true` | yes |
| 256 WR, 258 SR / 257 WR, 259 SR | | stairs | twin 8 / twin 100 | yes |
| **85** | - | scroll | Scroll wall right | no |
| 250 / 251 / 252 / 253 | - | scroll | Scroll ceiling / floor / carry objects / floor + carry (tagged sectors) | yes |
| 254 | - | scroll | Scroll walls with the same tag as this line | no |
| 255 | - | scroll | Scroll wall by sidedef offsets | no |
| 245-249, 214-218 | - | scroll | as 250-254, displacement / accelerative | as 250-254 |
| 213 / 261 | - | light | Floor / ceiling light from this sector to tagged sectors | yes |
| 242 | - | transfer | Heights (deep water) / colormaps to tagged sectors | yes |
| 271 / 272 | - | transfer | Sky from this line's upper texture to tagged sectors (272 flipped) | yes |
| 223 | - | friction | Friction in tagged sectors | yes |
| 224 / 225 / 226 | - | pusher | Wind / current / point push-pull in tagged sectors | yes |
| 260 | - | translucent | Translucent middle texture | no |

## Files

- `test/unit/trace.test.mjs` — extend (AC1, 2 tests).
- `test/unit/prepare-map.test.mjs` — extend (AC1, 3 tests; AC2, 1 test). Helper change: `prepare(sb, extraArgs = [],
  { trace = traceCsv(), pwads = ['Synth.wad'] } = {})`; `trace: null` omits `--trace`; `pwads` replaces the
  `--pwad Synth.wad` pair (existing callers unchanged). New in-file fixtures: `UNKNOWN_PWAD` (SYNTH_THINGS plus
  `{ x: 64, y: 32, type: 7777, flags: 7 }`, sector 0), `RENAME_PWAD` / `TWEAK_PWAD` (DEHACKED-only PWADs, below).
- `test/unit/wad/dehacked.test.mjs` — extend (AC2, 4 tests). Helper: `patchedTwice(textA, textB)` applying B on
  `{ ...engine, entries: A }` (the way prepare-map chains sources) and returning `{ engine, first, entries, byMt }`.
- `test/unit/wad/things.test.mjs` — extend (AC2, 1 test).
- `test/unit/wad/linespecials.test.mjs` — extend (AC3, 8 tests). Helpers added in the file (reusing `between`,
  `caseNumbers`, `engineSource`):
  - `functionBody(src, signature)`: from `signature` to the first `\r?\n}\r?\n` after it (sources are CRLF).
  - `engineTriggers()`: `Map<number, 'W1'|'WR'|'G1'|'S1'|'SR'|'-'>` built from the markers listed under "Current
    behaviour" (static: case numbers of the five functions, plus 245-249 / 214-218 when the scroller body contains
    `special >= 245 && special <= 249` / `special >= 214 && special <= 218`, plus 223 when the friction body contains
    `l->special == 223`). Throws naming a marker that is missing.
  - `engineCalls(n)`: comment-stripped bodies of `P_CrossCompatibleSpecialLine`, `P_ShootCompatibleSpecialLine`
    (p_spec.c) and `P_UseSpecialLine` (p_switch.c, up to `Heretic_P_UseSpecialLine`); for the first `case n:` whose
    body (up to the next `case N:` / `default:` / `break;` / `return <value>;`) has calls, the `EV_*(...)` /
    `ev_teleport(...)` calls with whitespace removed, joined by a space. Probed: all twin pairs in the table match
    (e.g. 142 and 140 -> `EV_DoFloor(line,raiseFloor512)`), and a wrong pair (153 vs 37) differs.
- No new helper files, no fixtures on disk.

## Cases

### AC1 (BL2) — empty traces and the exit code

| Test | Setup | Action | Assertion |
|---|---|---|---|
| `parseTrace returns no events for an empty or header-only trace` | texts `''`, `'\r\n'`, `HEADER`, `HEADER + '\r\n\r\n'` | `parseTrace(t)` each | each deep-equals `[]` (no throw) |
| `checkTrace reports a failed 'trace has events' check for a trace without events` | `ctx()` | `checkTrace([], ctx())` | deep-equals `[{ name: 'trace has events', ok: false, detail: '0 events' }]` (no throw) |
| `prepare-map writes the map files and a failed 'trace has events' check for a header-only trace, and exits 1` | `withSandbox(t, { wads: WADS })`, `out = <sb>/out` | `prepare(sb, ['--out', out], { trace: TRACE_HEADER + '\r\n' })` | `existsSync(out)`; `listDir(out)` = `MAP_FILES`; validation check `trace has events` exists with `ok === false`; the three map checks are ok; stdout contains `[FAIL] trace has events`; stderr does not match `/TypeError\|\n\s+at /`; `code === 1` |
| `prepare-map treats an empty trace file like a header-only one` | as above | `prepare(..., { trace: '' })` | `listDir(out)` = `MAP_FILES`; check `trace has events` `ok === false`; `code === 1` |
| `prepare-map writes its files but exits 1 when a validation check fails` | sandbox with `{ 'DOOM2.WAD': IWAD, 'Unknown.wad': UNKNOWN_PWAD }` | `prepare(sb, ['--out', out], { trace: null, pwads: ['Unknown.wad'] })` | `listDir(out)` = `MAP_FILES`; check `no unknown thing types` `ok === false` with detail `'7777'`; stdout contains `[FAIL] no unknown thing types`; `code === 1`, stderr without a stack |

All-ok exits 0: already covered by the existing prepare-map tests (`assert.equal(run.code, 0, ...)` with a consistent
trace, and the registry tests); they must stay green.

### AC2 (BL3) — DEHACKED patches accumulate

Patches used (inline strings): `A1 = 'Thing 15 (Spectrocaco)\nHit points = 999\n'`,
`B1 = 'Thing 2 (Trooper)\nHit points = 30\n'`, `A2 = 'Thing 12 (Fast Imp)\nHit points = 100\nSpeed = 20\n'`,
`B2 = 'Thing 12\nHit points = 200\n'`, `A3 = 'Thing 12 (Fast Imp)\nThing 15 (Spectrocaco)\n'`,
`B3 = 'Thing 12 (Slow Imp)\n'`, `A4 = 'Frame 502\nSprite number = 42\n'`.
Preconditions reuse the existing ones (DEH Thing 12 = MT_TROOP, 15 = MT_HEAD, MT_HEAD spawnstate 502 sprite HEAD,
sprite 42 = BOSS).

| Test | Setup | Action | Assertion |
|---|---|---|---|
| `regression: a later DEH patch dropped the thing names of an earlier one` | `patchedTwice(A1, B1)` | — | MT_HEAD `dehName === 'Spectrocaco'`, `health === 999`, `dehModified === true`; MT_POSSESSED `health === 30`; `first` (A's result) MT_HEAD `dehName` still `'Spectrocaco'` (not mutated) |
| `a later patch overrides only the fields it sets and keeps the earlier name` | `patchedTwice(A2, B2)` | — | MT_TROOP `health === 200`, `speed === 20`, `dehName === 'Fast Imp'`, `dehModified === true` |
| `a later rename replaces only that thing's name` | `patchedTwice(A3, B3)` | — | MT_TROOP `dehName === 'Slow Imp'`; MT_HEAD `dehName === 'Spectrocaco'` |
| `a Frame sprite override survives a later patch that does not touch the frame` | `patchedTwice(A4, B1)` | — | MT_HEAD `sprite === 'BOSS'`; MT_POSSESSED `sprite === 'POSS'` |
| (things.test) `a DEH rename from an earlier patch is still the thing name after a later patch` | `applyDehacked` A1 then B1 (chained), `buildThingTable(entries, engine.flags)` | `table.get(3005)` | `name === 'Spectrocaco'`; `table.get(3004).name === 'Zombieman'` (default label "Trooper" still ignored) |
| (prepare-map) `regression: prepare-map lost thing names from an earlier DEHACKED lump` | sandbox `{ ...WADS, 'Rename.wad': RENAME_PWAD, 'Tweak.wad': TWEAK_PWAD }`; `RENAME_PWAD` = DEHACKED `'Patch File for DeHackEd v3.0\nThing 2 (Rifleman)\n'`, `TWEAK_PWAD` = DEHACKED `'Patch File for DeHackEd v3.0\nThing 3\nHit points = 50\n'` | `prepare(sb, ['--out', out], { pwads: ['Synth.wad', 'Rename.wad', 'Tweak.wad'] })` | `code === 0`; `validation.stats.dehacked` deep-equals `['Rename.wad:DEHACKED', 'Tweak.wad:DEHACKED']` (precondition); `things.json` names = `['Player 1 start', 'Clip', 'Rifleman', 'Shotgun guy', 'Chaingunner']` |

### AC3 (BL4) — 78, 85 and Boom extended specials

| Test | Setup | Action | Assertion |
|---|---|---|---|
| `special 78 is a repeatable switch that changes texture/type of tagged sectors` | — | `d(78)` | `trigger 'SR'`, `category 'texture'`, `usesTag === true`; `78` is in `engineTriggers()` as `SR` |
| `special 85 scrolls its wall right and ignores its tag` | — | `d(85)` | `trigger '-'`, `category 'scroll'`, `action` contains `'right'`, `usesTag` false; 85 in `P_CheckTag`'s zero-tag list (same slice as the existing test) |
| `every special 142-272 the engine handles is described, the rest stay unknown` | `engineTriggers()` | for n in 142..272 | handled: `category !== 'unknown'`, non-empty `action`; unhandled (expected `[270]`, asserted) : `category === 'unknown'` |
| `Boom extended triggers match the engine dispatcher they sit in` | `engineTriggers()` | for each n in 142..272 plus 78, 85 | `d(n).trigger === engineTriggers().get(n)` (message names n and the expected source block) |
| `Boom specials doing the same engine call as a vanilla special share its category and action` | twin pairs from the table (142:140, 147:140, 178:140, 143:66, 148:66, 144:67, 149:67, 145:41, 152:41, 146:9, 155:9, 191:9, 150:141, 165:141, 185:141, 156:17, 172:17, 193:17, 157:104, 173:104, 194:104, 158:30, 176:30, 159:37, 177:37, 160:59, 179:59, 161:58, 180:58, 162:53, 181:53, 163:54, 182:54, 164:6, 183:6, 184:25, 167:44, 187:44, 168:57, 188:57, 169:12, 192:12, 170:35, 171:13, 174:39, 195:39, 175:16, 196:16, 256:8, 258:8, 257:100, 259:100) | each pair | precondition `engineCalls(n) === engineCalls(twin)` and non-null; then `category` and `action` equal the twin's |
| `Boom extended categories follow the table` | — | — | `category` of: 153 154 189 190 239 240 241 → `texture`; 199-206 → `ceiling`; 207-210, 243, 244, 262-269 → `teleport`; 211 212 219-222 → `floor`; 227-238 → `lift`; 197 198 → `exit`; 250-255, 245-249, 214-218 → `scroll`; 213 261 → `light`; 242 271 272 → `transfer`; 223 → `friction`; 224-226 → `pusher`; 260 → `translucent` |
| `Boom teleports that monsters can use are marked, monster-only ones too` | engine lists: cross `ok` list (slice `teleporters are blocked for boss actions` .. `ok = 1;`) and use list (slice `never open secret doors` .. `default:`) in p_switch.c, numbers >= 142 | — | `monstersOnly === true` exactly for 264-269 (the cases guarded by `!thing->player`); every other listed number (174 195 207-210 243 244 262 263) has `monsters === true` |
| `Boom specials use their tag when they act on tagged sectors` | — | `usesTag(d(n))` | true: 142 147 151 153 156 169 174 199 207 211 219 227 235 239 256 268 213 223 224 226 242 245 250 251 252 253 214 261 271 272; false: 197 198 243 244 262 263 264 265 266 267 249 254 218 255 260; and every triggered (non `-`) 142-272 special with `usesTag` false is in `P_CheckTag`'s zero-tag list or a line teleport (243 244 262-267) |

The existing unknown tests (0x2F7F, GenEnd 0x8000, 0xFFFF) and all generalized tests stay unchanged and must keep
passing; 270 stays unknown (asserted above).

## Expected RED

| Test | Fails before the code with |
|---|---|
| parseTrace empty | `TypeError: Cannot read properties of undefined (reading 'split')` on `''` |
| checkTrace empty | `TypeError: Cannot read properties of undefined (reading 'kills')` |
| prepare-map header-only | `existsSync(out)` false (crash before the writes; stderr holds the TypeError) |
| prepare-map empty file | `listDir(out)` throws ENOENT / missing out dir (parseTrace crash) |
| prepare-map failing check | files and FAIL line already right; `code` expected 1, got 0 |
| DEH names across patches | MT_HEAD `dehName`: expected `'Spectrocaco'`, got `null` |
| later patch overrides only its fields | MT_TROOP `dehName`: expected `'Fast Imp'`, got `null` (health/speed already right) |
| later rename only that thing | MT_HEAD `dehName`: expected `'Spectrocaco'`, got `null` |
| Frame sprite survives | MT_HEAD `sprite`: expected `'BOSS'`, got `'HEAD'` |
| things.test rename survives | `table.get(3005).name`: expected `'Spectrocaco'`, got `'Cacodemon'` |
| prepare-map DEH lumps | things names: `'Zombieman'` where `'Rifleman'` expected (dehacked precondition passes) |
| special 78 | `trigger` expected `'SR'`, got `'?'` |
| special 85 | `trigger` expected `'-'`, got `'?'` |
| 142-272 described | 142: `category` `'unknown'` |
| triggers match engine | 142: expected `'W1'`, got `'?'` |
| twin category/action | preconditions pass (probed); 142 category `'unknown'` vs `'floor'` |
| categories table | 153: `'unknown'` vs `'texture'` |
| monster teleports | 264 `monstersOnly`: expected true, got undefined |
| tag use | 142: `usesTag` false, expected true |

No new test can pass before the code; none fails for an unrelated reason (engine markers and twin pairs probed against
the submodule source on 2026-11-29).

## Notes / ambiguity

- 'trace has events' appears only when the trace is empty (keeps the six-check contract and the 9-check counts in
  the prepare-map unit test and the integration test). Alternative (always present, ok:true) would change three tests.
- Line-to-line teleports (243, 244, 262-267) and 254/260: their tag names lines, not sectors, so `usesTag` is false
  (otherwise `affects` would list unrelated sectors). The engine still requires a non-zero tag for them.
- Category names for the new effects (`texture`, `transfer`, `friction`, `pusher`, `translucent`; elevators as
  `lift`) are a choice made here, not by the user.
- Frame sprite accumulation is included under "a later patch overrides only what it sets"; a later patch that points a
  thing's Initial frame at a frame overridden by an *earlier* patch is not handled (needs cumulative frames; out of
  scope).
- 1024-1026 (MBF21 scrollers with tag control) are handled by the engine but outside 142-272; left unknown.
- STRG MAP04 uses none of the new specials and one DEH source: `data/strg/strg04/map` should stay byte-identical;
  check with `npm run test:integration` (compares the trace run against it) rather than a unit test.
- `feature-plan.md` does not exist in the state folder and `state.json` lists no ACs yet; AC ids here follow the
  caller's numbering (AC1 = BL2, AC2 = BL3, AC3 = BL4).

## Decisions at approval (orchestrator, fast mode)
All six as proposed.
