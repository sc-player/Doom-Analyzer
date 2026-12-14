# AC1 test plan: placedPickups

## Interfaces assumed
`scripts/lib/pickups.mjs` exports `placedPickups(things, regionOfSector, secretSectors)`:
- `things`: rows of map/things.json (`id,x,y,type,name,category,sector,spawns`)
- `regionOfSector(sector) -> string | null` (region name; null = outside every region)
- `secretSectors`: `Set<number>` of secret sector ids
- returns `{ items, counts }`
  - `items`: `[{ id, name, kind, x, y, region, secret }]`; `kind` = the thing's `category`
  - `counts`: `[{ region, kind, count, secret }]`, `count` = all items of that region/kind, `secret` = how many of them are secret
- Kinds kept: weapon, ammo, health, armor, powerup, key. Dropped: monster, marker, any row with `spawns === false` (not in the skill; things.json already carries the skill filter as `spawns`, as `mapWeapons` and `regions.mjs` use it, so `flags` are not re-read).
- Order (both lists): region name ascending (`localeCompare`), null region last; then kind in the fixed order weapon, ammo, health, armor, powerup, key; items then by id.

## Cases (test/unit/pickups.test.mjs, describe `placedPickups (BL25 AC1)`)
Shared fixture `T(id, category, sector, extra)` builds rows. Regions: sector 0,1 -> 'yard', 2 -> 'hall', 3 -> 'exit room', others null. Secret: {3}.

| test | setup | action | assertion |
|---|---|---|---|
| keeps the six pickup kinds and leaves out monsters and markers | one row each of weapon, ammo, health, armor, powerup, key, plus a monster and a marker | placedPickups | `items.map(kind)` has exactly the six kinds; ids of monster and marker absent |
| an item carries id, name, kind, position, region and secret flag | weapon id 7 "Shotgun" at (10,20) sector 0; armor in sector 3 | placedPickups | deepEqual of those two rows: `{id:7,name:'Shotgun',kind:'weapon',x:10,y:20,region:'yard',secret:false}`, armor `region:'exit room', secret:true` |
| items are sorted by region, then kind, then id | rows given in shuffled order across yard/hall/exit room, kinds out of order, two same-kind ids reversed | placedPickups | order of `[region,kind,id]` equals the expected sorted list (exit room, hall, yard; weapon<ammo<health<armor<powerup<key; id asc) |
| an item in a sector outside every region has region null and sorts last | row in sector 99 | placedPickups | `region === null`, last in items and last in counts |
| counts give one row per region and kind with the secret ones counted apart | yard: 2 ammo (sector 0, 1) + 1 weapon; exit room (secret): 1 ammo + 1 armor; hall: health, key | placedPickups | `counts` deepEqual `[{exit room,ammo,1,1},{exit room,armor,1,1},{hall,health,1,0},{hall,key,1,0},{yard,weapon,1,0},{yard,ammo,2,0}]` |
| counts and items agree: counts total equals items length, secret total equals secret items | the shuffled fixture | sum counts | equal to `items.length` / `items.filter(secret).length` |
| a row with spawns false is not placed | health row `spawns:false` | placedPickups | absent from items and counts |
| no things gives empty items and counts | `[]` | placedPickups | `{items:[],counts:[]}` |
| a row with an unknown category is ignored (decorations) | category 'decoration' | placedPickups | not listed |
| input rows are not mutated and the result is reproducible | deep-freeze things | call twice | no throw, results deepEqual |

## Files
Create `test/unit/pickups.test.mjs` (AC3 extends it). No helpers; local `T` builder.

## Expected RED
`scripts/lib/pickups.mjs` does not exist: the import fails with ERR_MODULE_NOT_FOUND, so every test (the file) fails. Planning check: nothing passes already. After a stub export they would fail by assertion (undefined, not `{items,counts}`).

## Ambiguities
- "secret items counted apart" read as `count` total plus `secret` subset (not two exclusive buckets). The table in AC2 shows both.
- Skill filter: the feature plan says `flags`; things.json rows already carry the resolved `spawns`, so the plan uses it.
