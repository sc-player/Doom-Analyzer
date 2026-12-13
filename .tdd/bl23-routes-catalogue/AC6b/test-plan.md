# AC6b test plan: fight data is the intersection of the catalogue's routes and the owner's runs

File: test/unit/query-fights-intersection.test.mjs (CLI via spawnSync, mapWithOthers sandbox; fights.json gets an extra
route `ghost` that nobody follows).

Expected RED: the build lists every catalogue route of the category (attempts-only, ghost, ...), and rewrites an identical file.

1. user build omits a route only a player followed (attempts-only) - RED: listed.
2. user build omits a catalogue route with none of the user's runs (ghost) - RED: listed.
3. `--owner someplayer` build lists record, record2, attempts-only, not ghost - RED: ghost listed.
4. a route with fights lists its fights from the catalogue with the owner's run data (fight-1 on record, through by st04m602) - passes today (neighbour).
5. an auto route with no `fights` key and no fights builds without error, milestone items only - passes today (neighbour).
6. identical rebuild: bytes and mtime unchanged (utimes to an old mtime first), output says unchanged - RED: rewritten.
7. adding a player's attempt and route leaves the user's fight-data.json bytes identical - RED: new route listed.
