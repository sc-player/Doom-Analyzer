# AC16 test plan: `stats fights` (PB view) and `stats fights --describe` on the catalogue's routes

File: new `test/unit/query-fights-route.test.mjs` (CLI; `setup`, `addAttempt`, `json` from `test/helpers/route-sandbox.mjs`).
Helpers in the file: `PB = (s, ...a) => s.q('stats','fights','--cat','m', ...a)`; `D = (s, ...a) => s.q('stats','fights','--describe','--cat','m', ...a)`;
`withFights(s)` = `s.edit` adding the catalogue fight `{ id:'fight-2', name:'fight 2', from:'tag:3', to:'tag:4' }` and `attempts-only.fights = ['fight-2']`
(unfinished route with a fight; `record` keeps `['fight-1']`); `NOMO` = `{ id:'nomo', cat:'o', units:['tag:3','tag:4'], fights:['fight-2'] }`.

## What the commands do today (probed, fixture `setup(t,{record2:true})` + `withFights` + `NOMO` pushed, user attempt st04m607 added)
- PB view (`stats fights [<run>]`, query.mjs `case 'fights'` last block): reads fights.json (`no fights.json for <map>: ...`), no PB and no run: note
  via `noPb('fights', { spans: [] })` (exit 0); else `spans = routesOf(doc).flatMap(route => fightSpans(ms, route.fights, visits))` over EVERY route in the
  file, any category, finished or not (no cat filter). Rows: JSON array of `{route,id,name,from,to,start,end}`, text columns
  `route id name from to start time`. Probed text:
```
route          id       name     from   to     start    time
record         fight-1  fight 1  start  tag:3  0:00.00  0.57
attempts-only  fight-2  fight 2  tag:3  tag:4  0:00.57  2.14
nomo           fight-2  fight 2  tag:3  tag:4  0:00.57  2.14
```
  The category filter is missing: `nomo` (cat `o`) is listed under `--cat m`. `--route` is a usage error without `--build` (guard line in query.mjs
  ~683: `stats fights shows the PB view; drafting is ...`).
- `--describe` (same case, `o.describe`): `routeScope(all_)` (the category's routes, `(r.cat ?? 'm') === o.cat`, fails `fights.json has no routes for
  category <cat>`; with `--route` it is `limitToRoute(all_, pickRoute(...).id)`, any category). Unfinished routes with fights are already described:
  probed: `fight-2 "fight 2": tag:3 > tag:4 | routes attempts-only | 1 through, ...`; `nomo` is left out. `--route` without `--build` never reaches it (usage error).
- Old docs: a fights.json with no `routes` key is one implicit route `route` (`routesOf`); the PB view works on it today.
- Existing tests that must stay green: `query-fights.test.mjs` "stats fights lists the declared fights" (~542, doc from `--propose --write`: routes carry `cat: ''`
  and the default `--cat` is `''`), `query-cli.test.mjs` ~1216 (`stats fights someplayer/st04m603 --cat m --json`), `query-attempts-as-runs.test.mjs` ~290
  (`--describe --json`, `--describe` text starts `milestones\n`), `query-fights.test.mjs` ~586 (`--describe` lists milestones and fights), usage errors
  `stats fights --propose|--write|--propose --write` and `--owner` without `--build` (~565-585).

## Decisions fixed by this plan
1. PB view limited to the category: `routeScope(all_)` is applied (routes with `(cat ?? 'm') === o.cat`; none: `fights.json has no routes for category <cat>`, exit 1,
   as `--describe` and `stats attempts` do). Exception: a doc with no `routes` array (or an empty one) is not filtered (today's implicit route).
   Deliberate change: a route of another category no longer appears in the PB view.
2. `--route <id|name|prefix>` limits both views to that one route (`pickRoute(catalogueRoutes(doc), R)`, any category, finished or not; the doc is
   `limitToRoute`; no category filter, no no-routes failure). The usage guard becomes: `stats fights` still refuses `--propose` and `--write`; `--route` is refused only
   with `--propose`/`--write` (those lines name `routes fights`), no longer without `--build`/`--describe`.
3. Unknown route: exit 1, stderr `no route nope in fights.json (routes: ...)` (pickRoute's text), nothing on stdout, no usage text.
4. PB view with `--route R` where R has no fights: text `no fights on <id>: routes fights --propose <run> --route <id> --write` with `<run>` = the run in use (`r.name`:
   `<run>` argument, else the PB), exit 0; with `--json` stdout `[]` and the same text on stderr. A route with fights lists its rows as today.
5. `--describe --route R`: the output of `--describe` for a doc limited to that route: milestones are those on that route's units, fights those the route uses. A route
   with no fights gives the milestones and an empty fights section (no extra message: there is no run to name). `--json` shape unchanged: `{ milestones, fights }`.
6. Named routes give the same rows as before (cases 1, 2, 9); unfinished routes with fights are listed like finished ones (case 3).

## Cases (fixture: `setup(t,{record2:true})`, 607 = `addAttempt(s.sb,'st04m607',{t3:20,t4:95,end:165})`)
| # | Test name | Setup | Action | Assertion |
|---|-----------|-------|--------|-----------|
| 1 | `PB view of the named routes is unchanged` GUARD | `setup(t)` (fixture routes record, attempts-only without fights) | `PB(s)` | stdout lines (`trimEnd`) exactly the probed two lines: header `route   id       name     from   to     start    time` and `record  fight-1  fight 1  start  tag:3  0:00.00  0.57` |
| 2 | `PB view JSON keeps its keys` GUARD | `setup(t)` | `PB(s,'--json')` | array of one object with keys `route,id,name,from,to,start,end`; `{route:'record',id:'fight-1',start:0,end:20}` |
| 3 | `an unfinished route with fights is in the PB view` GUARD | 607, `withFights` | `PB(s,'--json')` | rows `[record/fight-1 (0..20), attempts-only/fight-2 (20..95)]`: `route` and `id`, `start`, `end` exactly |
| 4 | `the PB view lists only the category's routes` | `withFights`, push `NOMO` | `PB(s,'--json')` | routes in rows = `['record','attempts-only']` (today `nomo` is also there) |
| 5 | `the PB view with no routes of the category fails like the other fight commands` | `s.edit`: every route gets `cat = 'o'` (the map has runs for `m` only, so the run guard passes) | `PB(s)` | exit 1; stderr contains `fights.json has no routes for category m`; stdout empty (today: exit 0 and the rows of every route) |
| 6 | `a fights.json without routes still has its PB view` GUARD | `setup(t)`, `s.edit`: `delete d.routes` (top-level `fights` stay, `reference` kept) | `PB(s,'--json')` | exit 0; rows are the implicit route `route` with `fight-1` (not the cat failure) |
| 7 | `--route limits the PB view to one route` | 607, `withFights` | `PB(s,'--route','attempts-only','--json')` | rows `[attempts-only/fight-2]` only; `PB(s,'--route','record','--json')` -> `[record/fight-1]` |
| 8 | `--route takes a name and a unique id prefix` | `withFights`, name attempts-only = `side branch` | `--route "side branch"`, `--route att` | both `[attempts-only/fight-2]` |
| 9 | `--route reaches a route of another category` | `withFights`, push `NOMO` | `PB(s,'--route','nomo','--json')` | `[nomo/fight-2]` |
| 10 | `a run's spans on an unfinished route` | 607, `withFights` | `PB(s,'st04m607','--route','attempts-only','--json')` | one row `fight-2`, `start` 20, `end` 95 |
| 11 | `--route R with no fights says how to propose them` | default | `PB(s,'--route','attempts-only')`; with `--json` | text: exact line `no fights on attempts-only: routes fights --propose st04m602 --route attempts-only --write`, exit 0; JSON: stdout parses to `[]`, same text on stderr |
| 12 | `--route nope fails listing the routes` | `setup(t,{record2:true})` | `PB(s,'--route','nope')` | exit 1; stderr first line matches `/no route nope in fights\.json \(routes: record, attempts-only, record2\)/`; not `/PB view/`; stdout empty |
| 13 | `--route with --propose or --write is still a usage error` GUARD | default | `PB(s,'--route','record','--propose')`, `PB(s,'--route','record','--write')` | exit 1 each; stderr contains `routes fights`; nothing written (`fights.json` bytes unchanged) |
| 14 | `--describe covers an unfinished route that has fights` GUARD | 607, `withFights` | `D(s,'--json')` | `fights.map(id)` = `['fight-1','fight-2']`; `fight-2.routes` = `['attempts-only']`; milestone ids (sorted) `['exit','line:12','tag:3','tag:4']` |
| 15 | `--describe leaves out the routes of another category` GUARD | `withFights`, push `NOMO` | `D(s,'--json')` | no fight has `nomo` in `routes`; `fight-2.routes` = `['attempts-only']` |
| 16 | `--describe --route limits milestones and fights to one route` | 607, `withFights` | `D(s,'--route','attempts-only','--json')`; `D(s,'--route','record','--json')` | first: fights `['fight-2']`, milestone ids (sorted) `['tag:3','tag:4']`; second: fights `['fight-1']`, milestone ids (sorted) `['exit','line:12','tag:3','tag:4']` |
| 17 | `--describe --route on a route with no fights gives milestones and no fights` | default | `D(s,'--route','attempts-only','--json')` | exit 0; `fights` = `[]`; `milestones.map(id)` = `['tag:3','tag:4']`; text mode starts `milestones` |
| 18 | `--describe --route takes a name and a prefix, and nope fails` | `withFights`, name | `--route "side branch"`, `--route att`, `--route nope` | first two: fights `['fight-2']`; third exit 1 with `no route nope in fights.json` |
| 19 | `--describe without --route keeps the named routes' output` GUARD | `setup(t)` | `D(s,'--json')` | `fights.map(id)` = `['fight-1']`; milestone ids (sorted) `['exit','line:12','tag:3','tag:4']` (every route's units); text begins `milestones` |
| 20 | `--owner without --build is still a usage error` GUARD | default | `PB(s,'--owner','someplayer')` | exit 1, stderr contains `--owner` |

Milestone lists are compared as sorted id sets: the order is whatever `fightData` produces (probed: tag:3, tag:4, line:12, exit), which is not part of this AC.

## Expected RED
- 4: `nomo` is in the rows today (`['record','attempts-only','nomo']`).
- 5: today exit 0 and prints rows (no category filter): `0 !== 1`.
- 7, 8, 9, 10, 11, 12, 16, 17, 18 (all `--route` uses): today `stats fights ... --route` is the usage error (exit 1, stderr `stats fights shows the PB view; drafting is ...`), so
  `status 1 !== 0`; case 12 asserts exit 1 but `not /PB view/` fails.
- 1, 2, 3, 6, 13, 14, 15, 19, 20: GUARD, pass today and must stay green.

## Existing tests needing deliberate updates (part of this AC's GREEN step)
- `test/unit/query-route-select.test.mjs` test `stats fights --describe --route R and stats fights --route R stay usage errors` (~180, from AC11): now `--describe --route record` and
  `--route record` succeed; replace with: `stats fights --propose --route record` still a usage error. (Its AC11 plan item 18 said "AC16 opens them".)
- `test/unit/query-fights.test.mjs` ~565: the loop `for (const flags of [['--propose'], ['--write'], ['--route','again'], ['--propose','--write']])` loses
  `['--route','again']` (it would now fail with `no fights.json` / `no route again`, not the usage text); `['--propose','--route','again']` can replace it.
  `~530` (`routes fights ... --route again`) is the `routes` group: untouched.
- If any test lists the PB view's rows with a route of another category: none found by grep.

## Files
- New `test/unit/query-fights-route.test.mjs`. No helper changes.

## Interfaces assumed
`stats fights [<run>] [--route R] [--describe]`; exact message `no fights on <id>: routes fights --propose <run> --route <id> --write`; `pickRoute`, `catalogueRoutes`,
`limitToRoute`, `routeScope` (existing, query.mjs). `fightdescribe.mjs` expected unchanged.
