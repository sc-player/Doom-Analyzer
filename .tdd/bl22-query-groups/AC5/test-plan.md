# BL22 AC5 test plan: `map regions` (the region listing, no run data)

Tests in `test/unit/query-cli.test.mjs`, describe "the map group: regions (BL22 AC5)". Fixture: `mapWithOthers` (its
region-map has regionGroups front = yard, hall) with a test-local region-map rewritten to the real shape (sectors array,
monsters number, things by kind) so counts are checkable: yard 3 sectors / 5 monsters, hall 1 / 0, exit room 2 / 7.

1. text: header columns region, group, sectors, monsters; rows in region-map order; yard/hall group `front`, exit room blank.
2. `--json`: `{ regions: [{id,name,group,sectors:<count>,monsters}], groups: [{name, regions:[names]}] }`, region-map order.
3. `--csv`: header + one row per region.
4. works with no user runs (others only) and with no PB (analysis folder removed).
5. works on a map with only map/region-map.json (no index.csv, no runs at all).
6. no region-map.json: exit 1, "no regions for this map ... scripts/regions.mjs".
7. `--cat o` accepted, same listing.
8. `--owner someplayer`: usage error mentioning --owner (not "unknown command").
9. flat `regions --json` still returns the time-per-region rows (needs PB).

## Expected RED
1-8 fail with `unknown command: map regions` (exit 1; for 6 and 8 the message assertions fail); 9 passes.
