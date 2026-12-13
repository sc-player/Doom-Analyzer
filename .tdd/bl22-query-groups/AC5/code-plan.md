# AC5 code plan: map regions

- `GROUPS.map.regions = 'map-regions'` in scripts/query.mjs.
- New `mapRegions(mapPath, o)`: reads `map/region-map.json` directly (no `load()`, so no index.csv, runs or PB needed);
  missing file gives the existing 'no regions for this map: run node scripts/regions.mjs <map path> first'.
  Rows: id, name, group (the regionGroups entry holding the id, else blank), sectors (count), monsters.
  Text: columns region, group, sectors, monsters; `--csv`: name,group,sectors,monsters; `--json`: { regions, groups } with
  group regions as names. `--cat` is ignored.
- `main()` calls it before `load()`; `--owner` with `map regions` is a usage error (per-command check next to the group checks).
- Usage text updated. The flat `regions` case is untouched.
