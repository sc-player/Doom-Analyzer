# AC9 code plan

The failing tests are L7, L8 and M5 in `test/unit/wad/wad.test.mjs`. The suite is 211 total, 208 pass, 3 fail.
Production changes go in `scripts/lib/wad/wad.mjs` only. Also add a CHANGELOG entry. Do not edit any tests.

## Changes

### scripts/lib/wad/wad.mjs

1. **New module-private `pointOnSide(x, y, node)`**. It is a literal port of dsda-doom
   `R_CompatiblePointOnSide` (`dsda-doom/prboom2/src/r_main.c:189`). Vanilla-format maps use this
   function: `map_format.c:548` selects it, and ZDoom nodes use `R_ZDoomPointOnSide` instead. The
   parameters are `x, y` in map units (they may be fractional) and
   `node = {x, y, dx, dy}`, which are the int16 map-unit values from NODES. It returns 0 for front
   (the right child, NODES offset 24) and 1 for back (the left child, offset 26).
   ```js
   const FRAC = 65536;
   const toFixed = v => Math.floor(v * FRAC) | 0;              // engine fixed_t (int32)
   const fixedMul = (a, b) => Math.floor((a * b) / FRAC);     // (int64)a*b >> 16; |a*b| < 2^47, exact in a double
   function pointOnSide(x, y, node) {
     if (!node.dx) return (x <= node.x ? node.dy > 0 : node.dy < 0) ? 1 : 0;
     if (!node.dy) return (y <= node.y ? node.dx < 0 : node.dx > 0) ? 1 : 0;
     const fx = (toFixed(x) - node.x * FRAC) | 0;             // x -= node->x (int32 wrap, as in C)
     const fy = (toFixed(y) - node.y * FRAC) | 0;
     const fdx = node.dx * FRAC | 0, fdy = node.dy * FRAC | 0;
     if ((fdy ^ fdx ^ fx ^ fy) < 0) return (fdy ^ fx) < 0 ? 1 : 0;   // sign-bit shortcut
     return fixedMul(fy, node.dx) >= fixedMul(node.dy, fx) ? 1 : 0;  // node->dx>>FRACBITS == int16 dx
   }
   ```
   The comparisons `x <= node.x` and `y <= node.y` on map units give the same result as comparing
   the fixed values, so no conversion is needed in the two axis-aligned branches.
2. **`buildSectorLocator` BSP loop**: replace lines 178–179 (`left`/`right` cross product) with
   `const child = nb.readUInt16LE(o + 24 + 2 * pointOnSide(x, y, { x: nx, y: ny, dx: ndx, dy: ndy }));`.
   Change nothing else. The `numNodes === 0` branch is now dead code because `vanillaNodes` requires
   at least 28 bytes. Leave it as it is.
3. **`parseDoomMap` missing lump**: change the `b` helper to
   ```js
   const b = n => {
     const lump = map.lumps[n];
     if (!lump) throw new Error(`${map.marker.name}: missing ${n} lump`);
     return map.wad.bytes(lump);
   };
   ```
   `findMap` always sets `marker` (`{name: 'MAP01', ...}`). The order of the lump reads stays as it is.
4. Update the `buildSectorLocator` comment: "side test = R_CompatiblePointOnSide".

### CHANGELOG.md

Under `[Unreleased]` → `### Fixed`, add a new bullet at the top:
- `buildSectorLocator` (B-01 AC9): the BSP side test is now a port of dsda-doom's
  `R_CompatiblePointOnSide`, including the `dx == 0`/`dy == 0` special cases and the sign-bit
  shortcut. Before, a point exactly on an axis-aligned partition (for example a thing on a
  grid-aligned split) could get the other sector than the engine. STRG MAP04: N things changed
  sector (fill in from the check below). `parseDoomMap` now throws `<MAP>: missing <LUMP> lump`
  instead of a bare TypeError when a required map lump is missing.

The test additions for AC9 (helper encoders and map fixtures, the parseDoomMap, spawnsOnSkill and
buildSectorLocator tests) belong under **Added**, if the test author has not logged them already.

## Minimal / deliberately left out

- No null result for points outside the map on the BSP path. That is a product decision (test-plan Ambiguity 1).
- No `R_ZDoomPointOnSide` and no ZNOD/XNOD node parsing. Those maps still use ray casting.
- Out-of-range sidedef or sector indices still resolve silently to null or undefined. They are not tested.
- No check on the self-referencing-sector divergence in ray casting.

## Risks

- **L1/L2 agreement tests**: the off-line points are unchanged. On the partition, (127.5,64) gives
  `dx==0`, `x<=128` and `dy<0`, so the result is 0 and sector 0. (128.5,64) gives 1 and sector 1.
  Both are still correct.
- **STRG MAP04 data**: things that lie exactly on a partition can change sector. That is the point
  of the fix. Things off a partition do not change, because the general path keeps the same sign as
  the old cross product except at the partition origin, and the fixed-point math is exact for integer
  coords. This can also change downstream fields: `teleDestBySector` (teleport `destination`) and the
  validation checks. Re-run the check below.
- **`validation.json` checks**: "every thing located in a sector" cannot regress, because the BSP
  always returns a subsector.

## Order

1. Write the `parseDoomMap` missing-lump error. Run `npm test`: M5 should be green (209/2).
2. Write `pointOnSide` and wire it into the BSP loop. Run `npm test`: 211/211.
3. Real-map check, before and after. Outputs go to temp dirs only, never `data/`:
   ```bash
   S="$SCRATCH"   # the session scratchpad
   # before: stash only wad.mjs, or run against `git show HEAD:scripts/lib/wad/wad.mjs` in a temp worktree
   DRA_DATA_DIR="$S/data-before" node scripts/prepare-map.mjs --pwad STRG.wad --map MAP04 --out "$S/before"
   DRA_DATA_DIR="$S/data-after"  node scripts/prepare-map.mjs --pwad STRG.wad --map MAP04 --out "$S/after"
   node -e "const r=f=>require(f);const a=r(process.argv[1]),b=r(process.argv[2]);
     const d=a.filter((t,i)=>t.sector!==b[i].sector);console.log(d.length,'of',a.length,'changed');
     d.forEach(t=>console.log(t.id,t.x,t.y,t.type,t.sector,'->',b[a.indexOf(t)].sector))" \
     "$S/before/things.json" "$S/after/things.json"
   diff "$S/before/validation.json" "$S/after/validation.json"; diff "$S/before/lines.json" "$S/after/lines.json"
   ```
   (Use `git worktree add "$S/wt" HEAD` for the "before" run so that the working tree is not touched.)
   Report the count and the list of changed things, and any validation or lines diff. If a thing
   moves to a sector that is clearly wrong, stop and report it. Expect only things with x or y equal
   to an axis-aligned node's x or y. The cached `data/strg/strg04/map/` is not regenerated in this AC
   unless the caller asks for it.
4. Add the CHANGELOG entry with the count from step 3.
