# WAD analyzer (pipeline step 0: map prep)

One-time preparation per map. Turns the WAD into data the per-demo analysis joins against
(trace sector/line ids → meaning), plus a briefing and map images for humans and Claude.

```
node scripts/wad/prepare-map.mjs --iwad DOOM2.WAD --pwad STRG.wad --map MAP04
  → data/strg/strg04/map/   (layout: docs/data-layout.md)
```
Regenerated only when the WAD hash changes.

## Phases

1. **Read** — WAD lump directory; map lumps from the PWAD (IWAD fallback); parse VERTEXES,
   LINEDEFS, SIDEDEFS, SECTORS, THINGS → `map.json`. Doom format first (STRG); Hexen/UDMF later.
2. **Semantics**
   - Thing table: type → name, category (monster/weapon/ammo/health/armor/key/powerup),
     COUNTKILL/COUNTITEM. Filter to UV single-player spawns (flag 4 set, flag 16 clear).
   - Line special table: type → trigger (W1/WR/S1/SR/G1/GR/D1/DR), action, key requirement.
     Decode Boom generalized specials.
   - Resolve: tag → affected sectors; teleport → destination; keys, secret sectors (special 9),
     exits, player start.
3. **Derived structure**
   - Trigger table: each trigger line → sectors changed → monsters released/exposed
     (explains the monster-teleport closets, special 126 etc.).
   - Connectivity graph of sectors, edges tagged open / step too high / impassable / door /
     keyed door / lift / teleport.
   - Regions: auto-grouped sectors split at doors, keyed lines and teleports → `regions.json`.
     Claude proposes names, user corrects.
4. **Render** — SVG → PNG (`@resvg/resvg-js`). Layers: walls/steps, colour-coded specials,
   monsters by type, keys/secrets/exit, region labels; per-region close-ups. Same renderer later
   overlays trace paths.
5. **Briefing** — `summary.html` + `summary.json`: regions, connections, progression requirements, every trigger and
   what it releases, monsters per region, secrets. Loaded as context before analysing runs.
6. **Validation** — UV COUNTKILL total = 224, COUNTITEM = 114, secret sectors = 3; every line in
   the strg04m-00189 trace exists with the same special; spot-check triggers with the user.

Build order: 1, 2, 6 (prove parsing against known numbers) → 3 → 4 → 5.

## Decisions
- One npm dependency (`@resvg/resvg-js`) for PNG rendering — accepted.
- Regions: Claude proposes names, user corrects.
- Git: see docs/data-layout.md (regions.json tracked; generated data ignored).
- Reports/briefings are HTML, not markdown.
