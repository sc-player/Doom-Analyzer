# AC9 test plan: map parsing, skill filter and point-in-sector

All unit tests, in memory. Maps are built with new struct encoders in `test/helpers/build-wad.mjs`,
wrapped with `mapLumps('MAP01', …)` + `buildWad`, then loaded with `parseWad` + `findMap`. No real WADs.

`parseDoomMap`, `spawnsOnSkill` and `buildSectorLocator` already exist in `scripts/lib/wad/wad.mjs`
(used by `prepare-map.mjs`). Most tests here are characterisation tests. They are RED only because the
helper encoders don't exist yet. `spawnsOnSkill` tests use no helper and are GREEN on arrival (see Ambiguities).

## Gaps checked by hand (2026-11-26, against the current wad.mjs and dsda-doom `r_main.c`)

- **Real bug: the BSP side test gives a different answer from the engine for a point exactly on an
  axis-aligned partition.** `R_CompatiblePointOnSide` special-cases `dx == 0`
  (`x <= node.x ? dy > 0 : dy < 0`) and `dy == 0` (`y <= node.y ? dx < 0 : dx > 0`). The JS uses only
  the general cross product, which returns side 1 whenever the product is 0. So the answer is wrong
  when `dx == 0, dy < 0, x == node.x` and when `dy == 0, dx > 0, y == node.y`. The two-room map's own
  partition (`x=128, dy=-128`) hits this: the engine puts (128, 64) in sector 0 and the JS puts it in
  sector 1. Things placed on a partition line (common on grid-aligned maps) get the wrong sector.
  There is a second, smaller divergence: at the partition origin, when the signs of dx and dy differ,
  the engine's sign-bit shortcut returns `dy < 0` and the JS returns 1. Porting `R_CompatiblePointOnSide`
  literally fixes all of these. Only the two axis-aligned cases get tests. A diagonal-node fixture
  would cost too much for this AC.
- **Real bug (lesser): `parseDoomMap` crashes with a bare TypeError when a required lump is missing.**
  `map.wad.bytes(undefined)` throws `Cannot read properties of undefined (reading 'pos')`. This happens
  because `findMap` stops at the first non-map lump, so a truncated or odd map reaches this code. That
  matches the AC8 "clear error" theme.
- Sidedef index `0xFFFF`: handled (`left: null`, `backSector: null`). Characterisation test only.
- Self-referencing lines in ray casting: the `front === back` skip is redundant. The line is pushed
  twice for the same sector and toggles parity twice. It's harmless, so there is no RED test. The engine
  divergence for a fully self-referencing sector is listed under Ambiguities.
- Ray casting on a point exactly on a shared line is deterministic (half-open rule). The engine
  contract for that case is the BSP, so no test pins the ray-cast answer there. The agreement samples
  avoid lines.
- An out-of-range sidedef index (not 0xFFFF, `>= sides.length`) is silently treated as "no side".
  This is not a RED test. It's noted for the code planner.

## Files

- **Extend helper** `test/helpers/build-wad.mjs`: struct encoders, `ss()`, and two map fixtures.
- **Extend tests** `test/unit/wad/wad.test.mjs`: new `describe('parseDoomMap')`, `describe('spawnsOnSkill')`,
  `describe('buildSectorLocator')`.
  - **Important:** import the helper as a namespace (`import * as wadBuild from '../../helpers/build-wad.mjs'`),
    or add lazy wrappers, for the new helper exports. A named import of a missing export fails the whole
    module. That would kill the 194 existing tests and give the wrong RED. Do the same for the lib
    functions, e.g. `const parseDoomMap = (...a) => wadLib.parseDoomMap(...a)`, as the file already does.
  - Local test function: `loadMap(lumps) => findMap([parseWad(buildWad({ lumps: mapLumps('MAP01', lumps) }), P)], 'MAP01')`.
- **Production** `scripts/lib/wad/wad.mjs`: port the engine side test (`pointOnSide(x, y, node)`)
  and add the missing-lump error in `parseDoomMap`.

## Interfaces assumed

```js
// test/helpers/build-wad.mjs (all return Buffers in little-endian vanilla Doom layout)
export function encodeVertexes(vs)  // [{x, y}] -> 4 bytes each (int16 x, int16 y)
export function encodeLinedefs(ls)  // [{v1, v2, flags=0, special=0, tag=0, right, left=null}] -> 14 bytes
                                    //   right/left: sidedef index, or null -> 0xFFFF
export function encodeSidedefs(ss)  // [{xOfs=0, yOfs=0, upper='-', lower='-', middle='-', sector}] -> 30 bytes
export function encodeSectors(ss)   // [{floor=0, ceiling=128, floorTex='FLOOR4_8', ceilingTex='CEIL3_5',
                                    //   light=160, special=0, tag=0}] -> 26 bytes
export function encodeThings(ts)    // [{x, y, angle=0, type, flags=7}] -> 10 bytes
export function encodeSegs(ss)      // [{v1, v2, angle=0, line, side=0, offset=0}] -> 12 bytes (side = direction)
export function encodeSsectors(ss)  // [{count, first}] -> 4 bytes (uint16 numsegs, uint16 firstseg)
export function encodeNodes(ns)     // [{x, y, dx, dy, rightBox=[0,0,0,0], leftBox=[0,0,0,0], right, left}] -> 28 bytes
                                    //   boxes are [top, bottom, left, right]. right/left: child (node index, or ss(n))
export const ss = (n) => 0x8000 | n // subsector child reference
// Texture names are encoded like lump names (latin1, NUL-padded to 8).

export function twoRoomMap({ split = 'vertical', nodes = true } = {})
//   -> { THINGS, LINEDEFS, SIDEDEFS, VERTEXES, SEGS?, SSECTORS?, NODES?, SECTORS } for mapLumps()
//   nodes:false leaves out SEGS/SSECTORS/NODES.
export function nestedRoomMap()     // -> same shape, no SEGS/SSECTORS/NODES (ray casting only)
```

```js
// scripts/lib/wad/wad.mjs (existing; contracts these tests pin)
parseDoomMap(map) -> { vertices:[{x,y}], sectors:[{id,floor,ceiling,floorTex,ceilingTex,light,special,tag}],
  sides:[{xOfs,yOfs,upper,lower,middle,sector}],
  lines:[{id,v1,v2,flags,special,tag,right,left,frontSector,backSector}], things:[{id,x,y,angle,type,flags}] }
  // new: missing VERTEXES/LINEDEFS/SIDEDEFS/SECTORS/THINGS -> Error whose message contains the
  // marker name and the lump name, e.g. "MAP01: missing SECTORS lump"
spawnsOnSkill(thing, skill, { multiplayer = false } = {}) -> boolean
buildSectorLocator(map, geo) -> (x, y) => sectorIndex | null
  // BSP when NODES is vanilla (non-empty, multiple of 28, no XNOD/ZNOD/XGLN… signature) and SEGS + SSECTORS
  // exist. Otherwise ray casting, which returns null outside every sector.
  // BSP side test must equal R_CompatiblePointOnSide, including the dx==0 / dy==0 special cases.
```

## Fixtures

**twoRoomMap, split 'vertical'** (the default). Room A = sector 0, x 0..128, y 0..128. Room B = sector 1,
x 128..256, y 0..128.
- Vertices: v0(0,0) v1(128,0) v2(256,0) v3(256,128) v4(128,128) v5(0,128).
- Lines (front = right of v1→v2):

| line | v1→v2 | right/left | flags | special/tag |
|---|---|---|---|---|
| L0 | 0→5 | s0 / – | 1 | 0/0 |
| L1 | 5→4 | s1 / – | 1 | 0/0 |
| L2 | 4→1 | s2 / s3 | 4 (TWOSIDED) | 0/0 |
| L3 | 1→0 | s4 / – | 1 | 0/0 |
| L4 | 4→3 | s5 / – | 1 | 97/7 |
| L5 | 3→2 | s6 / – | 1 | 0/0 |
| L6 | 2→1 | s7 / – | 1 | 0/0 |

- Sides: s0, s1, s2, s4 → sector 0. s3, s5, s6, s7 → sector 1. s2 = `{xOfs:16, yOfs:-8, upper:'STARTAN3', lower:'STEP1', middle:'-', sector:0}`. The rest use `middle:'STARTAN3'`.
- Sectors: S0 = defaults (`0,128,'FLOOR4_8','CEIL3_5',160,0,0`). S1 = `{floor:-16, ceiling:96, floorTex:'NUKAGE1', ceilingTex:'F_SKY1', light:255, special:9, tag:7}`.
- Things: t0 `{x:64,y:64,angle:90,type:1,flags:7}`, t1 `{x:192,y:64,angle:180,type:3001,flags:4}`,
  t2 `{x:192,y:96,angle:0,type:9,flags:0x17}`, t3 `{x:-32,y:-48,angle:270,type:2015,flags:0x0F}` (negative coords, to check signedness).
- BSP: one node `{x:128, y:128, dx:0, dy:-128, rightBox:[128,0,0,128], leftBox:[128,0,128,256], right:ss(0), left:ss(1)}`.
  SSECTORS: `[{count:4, first:0}, {count:4, first:4}]`. SEGS: ss0 = L2 front (4→1, side 0), L0, L1, L3.
  ss1 starts with **L2 back** (1→4, side 1) so that the `backSector` path is used, then L4, L5, L6.

**twoRoomMap, split 'horizontal'**: the same idea, stacked. A = sector 0 is y 0..128 and B = sector 1 is
y 128..256, both x 0..128. The shared line runs (0,128)→(128,128), front A (south), back B. The node is
`{x:0, y:128, dx:128, dy:0, right:ss(0), left:ss(1)}`. Only the BSP regression and one agreement check use it.

**nestedRoomMap**: outer sector 0, square 0..256. Inner sector 1, square 96..160. The inner lines are
two-sided, front = inner (clockwise around the inner square) and back = outer. The outer walls are one-sided.
It also has one self-referencing two-sided line inside the outer ring, (16,16)→(16,64), with both sides
sector 0. No nodes. I'm not building a BSP here: the outer ring isn't convex and needs at least 4
partitions. It relies on ray casting, and the two-room map covers BSP.

## Cases

| # | Test name | Setup | Action | Assertion |
|---|---|---|---|---|
| M1 | `parseDoomMap reads vertices, sectors and sidedefs` | `loadMap(twoRoomMap())` | `parseDoomMap(m)` | `vertices` deepEqual the 6 points. `sectors` deepEqual `[{id:0,…defaults}, {id:1,floor:-16,ceiling:96,floorTex:'NUKAGE1',ceilingTex:'F_SKY1',light:255,special:9,tag:7}]`. `sides.length===8`. `sides[2]` deepEqual `{xOfs:16,yOfs:-8,upper:'STARTAN3',lower:'STEP1',middle:'-',sector:0}`. `sides[3].sector===1` |
| M2 | `parseDoomMap resolves a two-sided line to front and back sectors` | same | parse | `lines[2]` deepEqual `{id:2,v1:4,v2:1,flags:4,special:0,tag:0,right:2,left:3,frontSector:0,backSector:1}`. `lines[4]` has `special 97, tag 7, frontSector 1` |
| M3 | `parseDoomMap gives one-sided lines no back side or back sector` | same | parse | for L0, L1, L3–L6: `left===null`, `backSector===null`. `lines[0].right===0`, `frontSector===0` |
| M4 | `parseDoomMap reads thing fields, including negative coordinates` | same | parse | `things` deepEqual the 4 things with `id` 0..3. t3 has `x -32, y -48` |
| M5 | `regression: parseDoomMap names a missing map lump` | `const l = twoRoomMap(); delete l.SECTORS; loadMap(l)` | `parseDoomMap(m)` | throws an Error that is not a TypeError, with a message matching `/MAP01/` and `/SECTORS/` |
| S1 | `spawnsOnSkill maps easy, normal and hard bits to skills 1-5` | things `{flags:1}`, `{flags:2}`, `{flags:4}` | `spawnsOnSkill(t, s)` for s=1..5 | EASY: `[T,T,F,F,F]`. NORMAL: `[F,F,T,F,F]`. HARD: `[F,F,F,T,T]` |
| S2 | `spawnsOnSkill excludes multiplayer-only things in single player` | `{flags:0x17}` | skills 1..5, with default options and with `{multiplayer:true}` | all false by default, all true with multiplayer |
| S3 | `spawnsOnSkill ignores the ambush and not-in-dm/coop bits in single player` | `{flags:0x07\|0x08\|0x20\|0x40}` | skills 1..5 | all true |
| S4 | `spawnsOnSkill uses the flags of things from parseDoomMap` | twoRoomMap, parse | skill 4 on each thing | `[true, true, false, true]` (t2 is multiplayer-only) |
| L1 | `buildSectorLocator BSP and ray casting agree across the two-room map` | `bsp = locator(loadMap(twoRoomMap()))`, `ray = locator(loadMap(twoRoomMap({nodes:false})))` | grid x = 8, 24, …, 248 and y = 8, 24, …, 120 (128 points), plus (127.5, 64) and (128.5, 64) | for every point `bsp(p) === ray(p)` and `=== (x < 128 ? 0 : 1)`. The assert message names the point |
| L2 | `buildSectorLocator BSP and ray casting agree on the horizontally split map` | same, with `split:'horizontal'` | grid x = 8..120 and y = 8..248, step 16 | agree, `=== (y < 128 ? 0 : 1)` |
| L3 | `buildSectorLocator resolves a point in a room inside a room to the inner sector` | `loadMap(nestedRoomMap())` | (128,128), (100,150), (150,100) | all `1` |
| L4 | `buildSectorLocator puts points in the outer ring, beside a self-referencing line, in the outer sector` | nested | (32,32), (200,200), (128,40), (8,40), (24,40) (the last two are either side of the self-ref line) | all `0` |
| L5 | `buildSectorLocator returns null outside every sector when ray casting` | nested; also `twoRoomMap({nodes:false})` | (-10,50), (300,128), (128,-1); (300,64) | all `null` |
| L6 | `buildSectorLocator falls back to ray casting without usable nodes` | 4 variants of `twoRoomMap()`: (a) delete NODES, (b) `NODES: Buffer.alloc(0)`, (c) NODES = 28 bytes starting `'ZNOD'` with bytes 24..27 = `ss(0), ss(0)`, (d) the same with `'XNOD'`, (e) valid NODES but SSECTORS deleted | `loc(200,64)`, `loc(300,64)` | `1` and `null` in every variant. If (c) or (d) were read as vanilla nodes, they would return sector 0 for (200,64) and never null |
| L7 | `regression: BSP lookup matches the engine for a point on a vertical partition` | `twoRoomMap()` (node dx 0, dy −128) | `loc(128,64)`, `loc(128,8)` | `0` (engine: `x <= node.x` and `dy < 0` → front → ss0 → sector 0) |
| L8 | `regression: BSP lookup matches the engine for a point on a horizontal partition` | `twoRoomMap({split:'horizontal'})` (node dx 128, dy 0) | `loc(64,128)` | `0` (engine: `y <= node.y` and `dx > 0` → front → sector 0) |

(`locator(m) = buildSectorLocator(m, parseDoomMap(m))`.)

## Expected RED

- M1–M4, S4, L1–L6: `TypeError: wadBuild.twoRoomMap is not a function` (or `nestedRoomMap`).
  Once the helper exists, they pass with no production change. If one fails then, the fixture is
  wrong. Check the fixture before touching wad.mjs.
- M5: before the helper, the same TypeError. After the helper:
  `TypeError: Cannot read properties of undefined (reading 'pos')`. That fails the not-a-TypeError /
  message assertion. It is real RED.
- S1–S3: **GREEN on arrival** (no helper used, and `spawnsOnSkill` is already right). They are kept as
  characterisation tests because the AC asks for them explicitly.
- L7: after the helper, `AssertionError: expected 0, actual 1` (the general cross product gives 0 ≥ 0 → back child → ss1).
- L8: after the helper, `AssertionError: expected 0, actual 1`.

## Ambiguities / notes for the code planner

1. **"Outside any sector → null"** is only true on the ray-cast path. The BSP always returns a
   subsector, as the engine does. No test asserts what the BSP does outside the map. If the feature wants
   null there too, it needs an extra containment check. That is a product decision, not part of this AC.
2. **Self-referencing sectors** (every line with both sides = sector X, e.g. deep water). The engine BSP
   reports X. Ray casting ignores those lines, so it reports the surrounding sector. This only matters on
   ZNOD/XNOD maps. It isn't tested, but it should be logged if the fallback matters later.
3. Out-of-range sidedef / sector indices are silently turned into null or undefined. Not tested.
4. A NODES lump with 0 nodes (a single-subsector map) falls back to ray casting. That gives the same
   answer inside, so it's fine.
