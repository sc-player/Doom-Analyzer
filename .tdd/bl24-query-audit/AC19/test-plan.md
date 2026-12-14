# AC19 test plan: F10, ammo columns Spent / PickedUp (stats ammo, run ammo, run compare --by regions)

Order: after AC18 (uses `test/helpers/field-names.mjs` from AC18; AC18's walker skips `stats ammo` because its `pb/best/median` are ammo, AC19 gives it its own check).

## The rule
A scalar ammo count is named `...Spent`, `...PickedUp` or `...Held` (`pbSpent`, `bestSpent`, `medianSpent`, `medianPickedUp`, `pbPickedUp`, `pbHeld`). A per-ammo-type object (`{clip,shell,misl,cell}`) is named `spent`, `pickedUp`, `ammoSpent`, `heldEntry`, `heldExit`. After AC19 no ammo count is named bare `pb`, `best`, `median`, `held` (numbers), so `stats regions` (`pbTics ...`) and `stats ammo` can never be mixed up. Per-type objects named `spent` / `pickedUp` stay (objects, the walker allows them, they already name their meaning).

## Inventory
| command | path | old | meaning | new | csv |
|---|---|---|---|---|---|
| stats ammo | rows[] | pb `{spent,pickedUp,held} or null` | the PB's totals | flattened: pbSpent, pbPickedUp, pbHeld (each null when the PB did not visit the region) | header already flat; `pb` -> `pbSpent` (cells: '' when null, as today) |
| stats ammo | rows[] | best | lowest spent over runs | bestSpent | `best` -> `bestSpent` |
| stats ammo | rows[] | median | median spent | medianSpent | `median` -> `medianSpent` |
| stats ammo | rows[] | pickedUp | median picked up | medianPickedUp | `pickedUp` -> `medianPickedUp` |
| stats ammo | rows[] | region, regionName, key, ammo (display label), runs | | unchanged | unchanged |
| run ammo | rows[], total | entry, exit | held ammo per type at entry / exit | heldEntry, heldExit (`spent`, `pickedUp`, `fires`, `weaponTics` unchanged; `enter`,`end` are AC18) | CSV is display (`42->66 +24`): unchanged |
| run compare --by regions | rows[].a, rows[].b | ammo | spent per type in the stretch (null without ammo columns) | ammoSpent (`kills`, `damage` unchanged) | CSV is display (`a ammo`): unchanged |
| run outline | rows[].stats.ammo | entry, exit | same lib struct as run ammo | heldEntry, heldExit for consistency (flagged; not in the AC) | n/a |
Text output of all four stays: stats ammo text columns `region ammo pb best median picked runs`, run ammo `bullets shells ...`, compare `a ammo b ammo`.
Lib: `ammoStats` (scripts/lib/ammostats.mjs) returns the new flat row `{ region, key, pbSpent, pbPickedUp, pbHeld, bestSpent, medianSpent, medianPickedUp, runs }` (sort by medianSpent as today). `ammoStretch`/`ammoByVisit` (ammo.mjs) keep `entry/exit/spent/pickedUp`: rename at the JSON boundary in query.mjs (a lib rename would touch ammo.test.mjs 19 reads, fights.test, fightweapons for no gain).

## Files
- `test/helpers/field-names.mjs`: add `AMMO_RENAMES` entries (same shape as AC18's) for stats ammo (where 'stats-ammo'), run ammo (sandbox), run compare --by regions (sandbox), run outline (attempts-as-runs fixture has stats); `AMMO_BARE` = `pb best median held spent pickedUp` as numbers; `assertNoBareAmmoNames(out, label)` (a number or null under those names at any depth fails; objects fine; `pb` booleans fine).
- `test/unit/ammostats.test.mjs` (lib), `test/unit/query-stats-ammo.test.mjs` (CLI, own fixture `setup`), `test/unit/query-field-names.test.mjs` (the AC18 file, run ammo and compare on the `mapWithOthers(sb,{ammo:true})` sandbox), `test/unit/query-cli.test.mjs` (the compare l.631 and run ammo l.580-595 tests).

## Cases
### test/unit/ammostats.test.mjs (rewrites; same fixtures)
| test | change | assertion |
|---|---|---|
| `ammoStats takes bestSpent as lowest spent and medianSpent as the median of spent` (l.45) | `.best/.median` -> `.bestSpent/.medianSpent` | yard 10 / 12, hall 5 / 6 |
| `ammoStats takes medianPickedUp as the median of per-run picked up, mean of two in an even count` (l.55) | `.pickedUp` -> `.medianPickedUp` | hall 1.5 |
| `ammoStats gives the PB run's spent, picked up and held at entry` (l.62) | `.pb` object -> `pbSpent, pbPickedUp, pbHeld` | yard clip 12/0/50, attic shell 6/0/10; second PB 10/10/40 |
| `ammoStats gives null pb fields where the PB run did not visit the region` (l.71) | `hall.pb === null` -> all three `pb*` null; `best/median` -> `bestSpent/medianSpent` 5 / 6, attic 6 | |
| `ammoStats gives null pb fields for every row when the PB name is unknown or missing` (l.83) | `r.pb === null` -> `r.pbSpent === null && r.pbPickedUp === null && r.pbHeld === null` | |
| l.41-42 first test (`r.best`, `r.pickedUp`), l.114-118 one-run test (`best, median, spent equal`) | -> `bestSpent`, `medianPickedUp`, `bestSpent`, `medianSpent` | 10 / 0 ; 12 / 12 |
| new `ammoStats rows have exactly the keys region, key, pbSpent, pbPickedUp, pbHeld, bestSpent, medianSpent, medianPickedUp, runs` | `Object.keys(rows[0]).sort()` | deepEqual the sorted list; no `pb`, `best`, `median`, `pickedUp` |
### test/unit/query-stats-ammo.test.mjs
| test | change | assertion |
|---|---|---|
| `the PB column is the PB run's number...` (l.108-116) | `exit.pb` -> `exit.pbSpent/pbPickedUp/pbHeld`; `exit.best` -> `bestSpent` | exit clip: 8 / 0 / 48, bestSpent 3 |
| `--json carries runs, skipped, labels and the rows` (l.120-132) | `rows[0]` deepEqual `{region:'hall',regionName:'hall',key:'clip',ammo:'bullets',pbSpent:6,pbPickedUp:10,pbHeld:44,bestSpent:6,medianSpent:8,medianPickedUp:6.5,runs:2}`; `shell.median` -> `medianSpent` 1 | |
| `--csv has the header and one row per line` (l.139) | header `region,regionName,key,ammo,pbSpent,pbPickedUp,pbHeld,bestSpent,medianSpent,medianPickedUp,runs`; the row cells for a region the PB did not visit: `pbSpent,pbPickedUp,pbHeld` empty (as today) | |
| l.153-154, 177 `.median` -> `.medianSpent`; l.201 `.pb` -> `pbSpent/pbPickedUp/pbHeld` `{10,0,50}` | | |
| new `stats ammo --json uses Spent/PickedUp names and no bare ammo count` | `assertNoBareAmmoNames(out,'stats ammo')` + `assertRenamed(out,'stats ammo',AMMO_RENAMES['stats ammo'])` | |
| new `stats ammo text is unchanged` | text header `region ammo pb best median picked runs` (pin, passes now) | |
### test/unit/query-field-names.test.mjs (extended)
| test | setup | assertion |
|---|---|---|
| `run ammo holds heldEntry and heldExit per type, rows and total` | `mapWithOthers(sb,{ammo:true})`, `run ammo someplayer/st04m603 --json` | `rows[0]` keys include `heldEntry:{clip:50,shell:0,misl:0,cell:0}`, `heldExit` same, `spent`, `pickedUp` (zeros), no `entry`/`exit`; `total.heldEntry/heldExit` present, no `total.entry` |
| `run compare --by regions names the spent ammo ammoSpent` | same sandbox, `run compare someplayer/st04m603 someplayer/st04m602 --by regions --json` | `rows[0].a.ammoSpent` = `{clip:0,shell:0,misl:0,cell:0}`, `rows[0].b.ammoSpent === null` (602 has no ammo columns; checked), no `ammo` key; `a.kills`, `a.damage` still there |
| `no ammo count carries a bare pb, best or median name` | every ammo command output (stats ammo from the stats-ammo fixture is in its own file) | `assertNoBareAmmoNames` on run ammo and compare by regions |
### test/unit/query-cli.test.mjs
| test | change |
|---|---|
| l.580-595 `ammo <run> --json` | `yard.entry, yard.exit` -> `heldEntry, heldExit` (the same deepEqual arrays: `A(..)` values), `a.total.entry/exit` -> `heldEntry/heldExit`; `spent, pickedUp, fires, weaponTics` unchanged |
| l.631 compare by regions | `s.a.ammo, s.b.ammo` -> `s.a.ammoSpent, s.b.ammoSpent` (same values); l.2694 `'ammo' in out.rows[0].a` -> `'ammoSpent' in` |
| l.2799-2802 ENTRIES `stats ammo`, `run ammo` | unchanged (they test region/regionName); the CSV header check there (`region`, `regionName` adjacency) still passes |
| query-attempts-as-runs / query-outline-route / query-stats-json-shape | grep `stats.ammo`, `entry`, `exit` in run outline asserts; rename to `heldEntry/heldExit` if present |
### Other tests that change
- `test/integration/query.test.mjs` l.154-155 `side.ammo` -> `side.ammoSpent` (keys `['clip','shell','misl','cell']`, `s.a.ammoSpent.clip > 100`).
- `test/slow/query-cross.test.mjs` l.56-59 `r.best, r.median` -> `r.bestSpent, r.medianSpent` (message text too: `best ${r.bestSpent} > median ${r.medianSpent}`; `last = r.medianSpent`; `r.ammo` stays the display label).
- `test/unit/ammo.test.mjs`, `fights.test.mjs`, `fightweapons.test.mjs`: no change (lib `ammoStretch` untouched).
- AC18's walker test for `stats ammo` stays excluded; its CSV pins do not include stats ammo.

## Expected RED
- ammostats: `expected undefined to equal 10` style (`r.bestSpent` is undefined; the old keys exist), keys test: deepEqual diff of key lists.
- stats ammo CLI: rows[0] deepEqual diff (`pb` object, `best`, `median`, `pickedUp` present, flat names missing); CSV header diff.
- run ammo / compare: `heldEntry` undefined; `ammoSpent` missing (`'ammo' in a`).
- The text pin passes now on purpose. All commands exit 0 today, so no failure for an unrelated reason.

## Interfaces assumed
- `ammoStats(perRun, pbName)` returns the flat row above; `scripts/query.mjs stats ammo` JSON = those rows plus `region`-name and `ammo` label (AC15's `regionName`), CSV header as above.
- `run ammo` JSON: `heldEntry`/`heldExit`; `run compare --by regions` JSON: `ammoSpent`.
- Helpers `assertNoBareAmmoNames`, `AMMO_RENAMES` exported from `test/helpers/field-names.mjs`.

## Ambiguities
1. The AC only names `stats ammo`; the `run ammo` `entry/exit` -> `heldEntry/heldExit` rename (and the same on `run outline` stats.ammo) is my reading of "run ammo" (otherwise run ammo has nothing to rename in AC19). Cheap to drop: remove those three rows and tests.
2. `stats ammo` `pb` flattening (nested -> `pbSpent/pbPickedUp/pbHeld`) goes beyond the AC's four names; it follows the CSV, which is already flat, and the rule that no bare `pb` stays.
3. The strict wording "names end in `Spent` or `PickedUp`" is met for scalars; per-type objects keep `spent`/`pickedUp` (do not end in capital-P `PickedUp`).
