# AC1 test plan: prepare-map writes `sprite` on every things.json row

## Cases (test/unit/prepare-map.test.mjs, describe 'scripts/prepare-map.mjs', shared `run`/`mapDir`)
| test | setup | action | assertion |
|---|---|---|---|
| prepare-map writes each thing's sprite from the thing table | existing SYNTH_THINGS run | read things.json | `things.map(x => x.sprite)` deepEqual `[null, 'CLIP', 'POSS', 'SPOS', 'CPOS']` (player 1 start has doomednum -1 in info.c, so it is a marker with no table sprite; MT_CLIP -> S_CLIP -> CLIP, matches the `thing=CLIP` in the synthetic trace) |
| every things.json row has a `sprite` key, null when the thing has none | same run | read things.json | `for each row: Object.hasOwn(row,'sprite')` (JSON.stringify drops undefined, so the writer must coerce with `?? null`); the player start's value is `null` (not missing) |
| prepare-map names a custom monster's sprite (dog, MBF doomednum 888) | NEW: `withSandbox(t,{wads:{ 'DOOM2.WAD':IWAD,'Dog.wad':PWAD2 }})`, PWAD2 = `buildWad({lumps: mapLumps('MAP01',{...twoRoomMap(), THINGS: encodeThings([{x:64,y:64,angle:90,type:1,flags:7},{x:200,y:32,type:888,flags:7}])})})`; `prepare(sb2, [], {trace:null, pwads:['Dog.wad']})` | read things.json from `sb2.paths.runs/dog/dog01/map` | row 1: `type 888`, `sprite 'DOGS'`, `category 'monster'` |
| prepare-map writes `sprite: null` for a type the table does not know | same dog sandbox, add `{type: 9999}` to THINGS (3 things) | read things.json | row `name 'Unknown type 9999'`, `sprite === null` |

(Put the last two in one extra sandbox/WAD: things = start, dog 888, unknown 9999; two tests share one run via `before`-style local variable or a single test with two asserts. Keep it one run.)

## Files
- Extend `test/unit/prepare-map.test.mjs`. No new helpers (buildWad/mapLumps/twoRoomMap/encodeThings, prepare, withSandbox exist). `prepare` already accepts `{trace:null, pwads}`.
- Existing assertions are unaffected: `names`, `sector`, `category`, `mtIndex`, `spawns`, `countKill` are checked per field, no row deepEqual in prepare-map.test.mjs. `thingsOnSkill` counts stay 5 because the new things live in their own WAD.

## Expected RED
- Test 1: `expected [null,'CLIP','POSS','SPOS','CPOS'], got [undefined x5]` (assertion failure on deepEqual).
- Test 2: `hasOwn(row,'sprite')` false (assertion).
- Dog test: `expected 'DOGS', got undefined` (assertion). Unknown-type test: `expected null, got undefined`.
No test passes today; none fails for an unrelated reason (the runs themselves exit 0, asserted first).

## Interfaces assumed
- things.json row gains `sprite: string | null`: the 4-letter name from the thing table entry (`def.sprite`, already DEH-patched), `null` for markers without a table sprite and unknown types.
- No change to the CLI or other row fields.

## Other readers / impact (note, do not change)
- `test/integration/trace.test.mjs` (line ~175) compares prepare-map output to `data/runs/strg/strg04/map/*.json` byte for byte: it goes red after AC1 until the real STRG MAP04 map data is regenerated (AC3, after the user agrees). Likewise `trace-monsters-ammo.test.mjs` only reads the file (no sprite use), unaffected.
- No other test deepEquals a whole prepare-map things row; unit fixtures elsewhere are hand-built.
