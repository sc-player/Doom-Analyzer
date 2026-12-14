# AC5 test plan: ammoStats (pure)

## Files
- New `scripts/lib/ammostats.mjs` (code, later); new test `test/unit/ammostats.test.mjs`. Style as `test/unit/ammo.test.mjs`: `const load = () => import('../../scripts/lib/ammostats.mjs')`, `await load()` inside each test.
- No helpers. Fixture builder in the test file:
  `A = (clip=0, shell=0, misl=0, cell=0) => ({ clip, shell, misl, cell })`;
  `visit = (region, entry, spent, pickedUp) => ({ region, entry, spent, pickedUp })` (the other `ammoByVisit` visit fields are not read);
  `run = (name, visits) => ({ run: name, visits })`.

## Interface assumed
`ammoStats(perRun, pbName)`
- `perRun`: `[{ run: string, visits: [{ region: string|null, entry: {clip,shell,misl,cell}|null, spent: {...}, pickedUp: {...} }] }]` (`visits` = `ammoByVisit(...).visits`; the CLI passes only runs that have ammo, so `entry` is non-null here).
- `pbName`: a `run` name, or undefined/unknown (then every `pb` is null).
- Returns an array of rows `{ region, key, pb, best, median, pickedUp, runs }`:
  - `key` in `AMMO_TYPES` (clip, shell, misl, cell).
  - Per run and region: `spent` and `pickedUp` summed over all that run's visits to the region, `held` = `entry[key]` of the run's first visit to it.
  - `runs` = number of runs with a visit to the region (a region visited twice in one run counts once).
  - `best` = lowest per-run spent; `median` = median of per-run spent; `pickedUp` = median of per-run picked up. Median of an even count = mean of the middle two (as `median` in `scripts/lib/pickups.mjs`).
  - `pb` = `{ spent, pickedUp, held }` of the PB run in that region, `null` when the PB run did not visit it (or no PB).
  - A (region, key) row exists only when some run spent or picked up that key in the region (all-zero rows are left out); a region no run visited is absent.
  - Sort: `median` descending, then `region` ascending (`localeCompare`, null last), then `AMMO_TYPES` order.
- Input is not modified.

## Fixture (hand-checked)
Run `a` (the PB):
- yard: entry A(50), spent A(12), pickedUp A(0)
- hall: entry A(30), spent A(5), pickedUp A(0)
- attic: entry A(0, 10), spent A(0, 6), pickedUp A(0)

Run `b`:
- yard visit 1: entry A(40), spent A(4), pickedUp A(0)
- yard visit 2: entry A(36), spent A(6), pickedUp A(10)  (yard totals: spent 10, picked up 10, held 40)

Run `c`:
- yard: entry A(50, 8), spent A(24, 2), pickedUp A(0)
- hall: entry A(25), spent A(7), pickedUp A(3)

Per row (`runs`, per-run spent -> best/median, per-run picked up -> median):
| region | key | runs | spent a/b/c | best | median | pickedUp a/b/c | pickedUp median | pb (pbName 'a') |
|---|---|---|---|---|---|---|---|---|
| yard | clip | 3 | 12/10/24 | 10 | 12 | 0/10/0 | 0 | {spent 12, pickedUp 0, held 50} |
| attic | shell | 1 | 6 | 6 | 6 | 0 | 0 | {spent 6, pickedUp 0, held 10} |
| hall | clip | 2 | 5/-/7 | 5 | 6 | 0/-/3 | 1.5 | {spent 5, pickedUp 0, held 30} |
| yard | shell | 3 | 0/0/2 | 0 | 0 | 0/0/0 | 0 | {spent 0, pickedUp 0, held 0} |

Expected order: yard clip (12), attic shell (6), hall clip (6; tie with attic, attic < hall), yard shell (0). Left out: yard misl/cell, hall shell/misl/cell, attic clip/misl/cell (all zero). Run `b`'s yard shell entry is A(40) so shell held 0 for `b` (not used by pb).

## Cases
| test | setup | action | assertion |
|---|---|---|---|
| ammoStats gives one row per region and ammo key that saw any spending or pickup | fixture, pbName 'a' | rows | `rows.map(r => [r.region, r.key])` deepEqual `[['yard','clip'],['attic','shell'],['hall','clip'],['yard','shell']]` (also pins sort: median desc, region asc on ties, all-zero rows absent) |
| ammoStats adds a region visited twice in a run into one run | fixture | row yard/clip | `runs` 3; best 10 (run b's 4+6); `pickedUp` median 0 (b's 10 enters as one run value: [0,10,0]) |
| ammoStats takes best as lowest spent and median as the median of spent | fixture | yard/clip, hall/clip | yard: best 10, median 12; hall (two runs): best 5, median 6 |
| ammoStats takes median picked up as the median of per-run picked up, mean of two in an even count | fixture | hall/clip | `pickedUp` 1.5; `runs` 2 |
| ammoStats gives the PB run's spent, picked up and held at entry | fixture, 'a' | yard/clip, attic/shell | pb as in the table; held of a doubly visited region is its first entry (use pbName 'b': yard/clip pb `{spent 10, pickedUp 10, held 40}`) |
| ammoStats gives pb null where the PB run did not visit the region | pbName 'b' | hall/clip, attic/shell | both `pb === null`; the other fields unchanged |
| ammoStats gives pb null for every row when the PB name is unknown or missing | pbName 'zzz' and undefined | all rows | `pb === null` on every row |
| ammoStats leaves out a region no run visited and all-zero ammo types | fixture | regions set | set of regions is exactly {yard, attic, hall}; no row for `misl` or `cell` |
| ammoStats with no runs gives an empty list | `ammoStats([], 'a')` | | `[]` |
| ammoStats does not change its input | deep clone before, call | | input deepEqual the clone |
| ammoStats with one run gives best, median and spent equal | only run a | | yard/clip best 12, median 12, runs 1 |

## Expected RED
Module `scripts/lib/ammostats.mjs` does not exist: every test fails at `await load()` with `ERR_MODULE_NOT_FOUND`. Once the file exists with an empty or wrong export, the assertions above fail on values (e.g. "expected 12, got undefined"). All tests are meaningful only against the table; none can pass without the module.
