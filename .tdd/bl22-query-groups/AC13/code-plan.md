# AC13 code plan: `map weapons`

File: `scripts/query.mjs` only.
- `GROUPS.map.weapons = 'map-weapons'`; dispatched next to 'map-regions' before `load()` (no runs read). `--owner` is a usage error
  ("map-level"). Usage text and header comment updated. Flat `weapons` stays (LEGACY_FLAT) until AC14.
- New `mapWeapons(mapPath, o)`: WAD = first path segment; `map/things.json` (missing: 'no map data' error); complevel from
  map/map.json when it has one, else null.
- Extracted shared pieces used by both flat `weapons` and `map weapons` (flat output unchanged):
  `weaponReference(runsDir, wad, complevel)` -> { bal (caps from game data), wadBal, g, wname, engineOf };
  `monsterAdvice(bal, wadBal, wname, sprite)` -> { use, advice }.
- Monsters on the map: things.json rows with category monster counted by sprite through a small `MONSTER_SPRITE` doomednum table
  (needed with no game data at all). Health: game data, else balance.
- Note for AC15: the text-table building (the `[Doom II advice]` marking, dash helper, worths) is still duplicated between the two
  cases, small; `MONSTER_SPRITE` could be generated from game data monsters.json (`doomednum` + `sprite`) instead.
