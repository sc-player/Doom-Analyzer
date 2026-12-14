# AC8 test plan: `routes deaths`

## Interfaces assumed
`node scripts/query.mjs <map> routes deaths [--route R] [--owner p] [--cat c] [--json|--csv]`
- GROUPS `routes: { ..., deaths: 'routes-deaths' }` (internal name free), USAGE line, `OWNER_RULES` gets `'routes deaths'`. Not in OWNER_REFUSED. `--owner` + `--route` allowed together.
- Needs regions: no `map/region-map.json` -> exit 1, stderr `no regions for this map` (`needRegions()` first). Needs no PB of the user's.
- Catalogue: `catalogueRoutes(readFights(dir), o.cat)` (file order); `--route R` -> `pickRoute(catalogueRoutes(doc), R)` (any category), errors go through `fail(e.message)`. No routes: stdout note (JSON `{ note, routes: [] }`), exit 0, text `no routes catalogue for <cat name> [<cat>] in <map>: build it with node scripts/query.mjs <map> routes build ...` (same wording as `routes list`). With `--route` and no catalogue: `pickRoute` error (exit 1).
- Rows: finished runs of the owner's view (`runs`) as `{ name, units: unitsOf(r).map(u => u.key) }`; attempts = `loadAttempts()` (kept traces only) joined by file name (case-insensitive) to the owner's attempts.csv rows (`attemptsFile(o.owner)`), units likewise; passed to `routeDeaths(routes, runs, attempts, (s,x,y) => regions.at({sector:s,x,y}))`. Attempt rows without a kept trace are not counted. `--finished` is not given a meaning.
- Row (JSON `routes[]`, CSV rows): `route` (catalogue name), `id`, `finished`, `attempts`, `finishRate` (number or null; CSV null = empty cell), `deaths`, `resets`, `topRegion` (region name via `regions.name`, `(no region)` text only in the table; JSON null), `topKiller` (`names.sprite(killer)`, null when none).
  Table columns in this order: `route id finished attempts finishRate deaths resets topRegion topKiller`; the table prints `finishRate` as `Math.round(100*r)%` (`-` when null). JSON `{ routes: [rows] }` (plus `note` when empty). CSV header exactly `route,id,finished,attempts,finishRate,deaths,resets,topRegion,topKiller`.
- Header line of the text output ends with `an attempt counts on every route its units so far match`.
- Row order: catalogue file order.

## Files
Create `test/unit/query-routes-deaths.test.mjs`; uses `setup`, `json` from `test/helpers/route-sandbox.mjs` (`setup(t)` default fixture; `s.q(...)`, `s.sb`, `s.md`) and a local helper:
```
putAttempts(s, rows)   // overwrites <md>/attempts.csv with header ATTEMPT_COLUMNS (scripts/lib/category.mjs) via toCsv,
                       // rows { file, intended:'m', endTic, endSector, cause, killer, endX:'10', endY:'10', deathX, deathY } (rest '');
                       // writes attempts/<stem>.csv.gz = gzipSync(simpleTrace({ t3, t4, end })) for rows that carry `trace:{t3,t4,end}`
```
(`addAttempt` writes a 5-column row, no killer or sector, so it is not enough; a local helper is simplest; do not change route-sandbox.)
Edit `test/unit/query-groups.test.mjs`:
- line 16: `routes: ['list', 'fights', 'build'],` -> add `'deaths'`.
- line 76: add `['routes', 'deaths']` to `accepted` (e.g. after `['routes', 'list']` on line 74).
- `refused` (line 84) unchanged. No other edit.

## Fixture (default `setup(t)`, then `putAttempts`), category `m`
Catalogue (fixture's `fights.json`): `record` (finished, units `tag:3`, `exit+line:12+tag:4`), `attempts-only` (unfinished, `tag:3`, `tag:4`). Names equal ids (unnamed).
Regions: sector 0,1 = yard; 2 = hall ("hall"); 3 = "exit room" (names = ids in this fixture except exit).
User finished run st04m602 follows `record`. User attempts written by `putAttempts` (all `intended m`):
| file | trace | cause | killer | endSector | resulting units | on |
|---|---|---|---|---|---|---|
| st04m601 | t3 25, end 45 | death | '' | 1 | [] (last unit < 70 tics before end is dropped) | none |
| st04m611 | t3 20, end 100 | death | POSS | 1 | [tag:3] | record, attempts-only |
| st04m612 | t3 20, t4 95, end 165 | death | POSS | 1 | [tag:3, tag:4] | attempts-only |
| st04m613 | t3 20, end 100 | reset | '' | 2 | [tag:3] | record, attempts-only |
| st04m614 | no trace | death | POSS | 1 | (no kept trace) | none |
Player `someplayer` (unchanged fixture): finished st04m602 on `record`, st04m603 on no route, attempt st04m604 units [tag:3, tag:4] (its attempts.csv has no sector columns).

Hand-checked expected (`--cat m`, user): 
- record: finished 1, attempts 2 (611, 613), finishRate 1/3, deaths 1, resets 1, topRegion `yard`, topKiller `names.sprite('POSS')`.
- attempts-only: finished 0, attempts 3 (611, 612, 613), finishRate 0, deaths 2, resets 1, topRegion `yard`, topKiller sprite of POSS.
Player (`--owner someplayer --cat m`): record finished 1, attempts 0, finishRate 1, deaths 0, topRegion null, topKiller null; attempts-only finished 0, attempts 1 (604), finishRate 0, deaths 1 (do not assert its region).

## Cases
| test | setup / action | assertion |
|---|---|---|
| prints one row per route of the category with finished, attempts, finish rate, deaths, top region and killer | fixture, `routes deaths --cat m --json` | `routes` ids `['record','attempts-only']` in that order; user numbers above exactly (finishRate `Math.abs(x-1/3)<1e-9`, 0 for attempts-only); topRegion `'yard'`; topKiller equals `thingNamer().sprite('POSS')` |
| text table shows the columns and a rounded rate | same, no flag | exit 0; stdout contains the header `route id finished attempts finishRate deaths resets topRegion topKiller` (whitespace-separated tokens in order), a `33%` and a `0%` |
| --csv has the header and one row per route | same, `--csv` | first line is the exact header; row 1 cells: `record,record,1,2,<~0.333>,1,1,yard,<sprite>` |
| attempts without a kept trace and early resets count nowhere | fixture | record.attempts + attempts-only.attempts = 5 = 2 + 3 (601 and 614 never appear; adding up the per-route deaths: 1 + 2 = 3, 614 not among them) |
| an attempt on several routes counts on each | fixture | 611 and 613 are in both rows (record 2, attempts-only 3, five distinct matches from three attempts) |
| --route limits to one route | `--route attempts-only --json` | one row, id `attempts-only`; `--route rec` (id prefix >= 3 chars) gives `record` |
| an unknown --route is an error from pickRoute | `--route nope` | exit 1, stderr `no route nope in fights.json` |
| --owner counts only that player's rows and leaves the user's alone | `--owner someplayer --cat m --json`; then the user's again | player numbers above; the user's JSON after is byte-identical to before; the player's rows never add to the user's |
| a map with only the player's runs works from --owner | `setup(t, {user:false})`, `--owner someplayer --cat m --json` | exit 0, same player numbers |
| a category with no catalogue routes prints the note naming routes build | fixture, default cat (UV Speed; routes are `m`), text and `--json` | exit 0; text matches `/no routes catalogue/` and `routes build`; JSON `{ note, routes: [] }` with the same note |
| no fights.json prints the same note | `setup(t, { fights: null })`, `--cat m` | exit 0, note names `routes build` |
| no regions fails with the usual message | delete `<md>/map/region-map.json`, `--cat m` | exit 1, stderr `no regions for this map`, stdout empty |
| the command is registered | (in query-groups) | see Files |

## Expected RED
Before the code, `routes deaths` is an unknown command: exit 1 and stderr `unknown command: routes deaths (routes commands: list, fights, build)`. Every CLI test fails at its first status/JSON assertion (`json(r)` asserts `status 0`: "1 !== 0"); the failure tests (unknown --route, no regions) would accept exit 1 already, so they must also assert their specific stderr (`no route nope in fights.json`, `no regions for this map`) and `doesNotMatch(/unknown command/)`, which fails RED. `query-groups.test.mjs` edits: the TABLES tests fail (`routes` listing lacks `deaths`; usage text lacks `routes deaths`; `--owner someplayer` is refused with `--owner:` usage error).

## Notes / ambiguities
- Assumes attempt `units` from `unitsOf(r)` (drops a last unit reached under 70 tics before the end), the same as `routes list`.
- `--finished`: attempts() is empty, so every attempts count is 0; not tested.
- Player attempts.csv in the fixture lacks sector columns; do not assert their region.
- Coverage of the rate-null case (no finished and no attempts) is in AC7; in the CLI a catalogue route nobody follows would show `-`: not in this fixture (add `record2` route with `setup(t,{record2:true})` if wanted: units `tag:3`,`exit+line:12`, the user has none: finished 0, attempts 2 (611, 613 are a prefix), so not null either; skip).
