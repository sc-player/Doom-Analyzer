# BL5 — Triggers, connectivity graph, regions

Agreed 2026-11-29. Regions grow from landmark seeds; regions.json holds seeds, names, exclusions and sector pins (the
user's tweaking surface); the assignment is re-derived on every run. Pure logic in scripts/lib/regions.mjs; CLI
`node scripts/regions.mjs <map path>` reads data/<map path>/map/*.json (+ regions.json, optional traces) and writes
map/region-map.json and map/regions.html (SVG, published as an artifact).

- AC1 `sectorGraph(map, lines)`: sector links per pair from two-sided lines: open, step (one-way: climb > 24), low
  (headroom < 56), blocked (impassable flag), door / keyed-door (door sectors), lift, moving (sector changed by a trigger);
  player teleports as one-way links to the destination sector. Centroids; passable directed edges with costs.
- AC2 `triggerTable(lines, things, graph)`: each trigger line -> affected sectors -> monsters in them and in closets
  opened by them (unreachable neighbours), and where closet monsters teleport to (monster-only teleport lines).
- AC3 `autoSeeds(things, lines, sectors)`: placed weapons, keys, powerups (+ soulsphere, megasphere, backpack), secret
  sectors, S1 switch (front sector), exit line, player start; ids `weapon:<thing>`, `key:<thing>`, `s1:<line>`,
  `secret:<sector>`, `exit:<line>`, `start`; labels.
- AC4 `assignRegions(graph, seeds, { pins, triggers })`: seeds in one sector form one region; multi-source shortest
  walking path over passable edges; pins override; unreachable sectors -> the region their trigger releases into, else
  the nearest region over any link. Region names from seeds.
- AC5 regions.json: created from auto seeds when missing; afterwards authoritative (names, added seeds, exclude, sector
  pins); new auto seeds added with a warning; invalid entries warned and skipped.
- AC6 CLI scripts/regions.mjs + region-map.json (regions: id, name, seeds, sectors, monsters, links; sectorRegion) +
  regions.html (SVG map coloured and labelled by region) + trace notes (PB section where each region is first entered).
- AC7 query CLI uses regions: `region` for milestones, sectors rows, bursts, pickups; `regions` command.
- AC8 real data: strg04 regions, integration test, publish the region map, docs; follow-up: seed editor GUI at map ingest.
