# AC15 test plan: `run outline <run> [--route R]` on the catalogue routes

File: new `test/unit/query-outline-route.test.mjs` (CLI; `setup`, `addAttempt`, `json` from `test/helpers/route-sandbox.mjs`).
Helpers in the file: `O = (s, ...a) => s.q('run','outline', ...a, '--cat','m')`; `withFights(s)` = `s.edit` that adds the catalogue
fight `{ id:'fight-2', name:'fight 2', from:'tag:3', to:'tag:4' }` and sets `attempts-only.fights = ['fight-2']` (record keeps
`['fight-1']`, record2 stays `[]`); `lines = r => r.stdout.trimEnd().split('\n')`.

## What the command does today (probed on the route-sandbox fixture)
- `outline` (query.mjs `case 'outline'`): reads fights.json (`no fights.json for <map>: ...` when missing); `routes = routesOf(doc)`;
  `catRoutes` = routes with `(doc.routes[i].cat ?? 'm') === o.cat`; no `--route` and no catRoutes: `fights.json has no routes for category <cat>`.
  `--route` = exact id among ALL routes (any category), else `no route <id> in fights.json (routes: <ids>)`. Default fit =
  `bestRoute(catRoutes, attemptProgress over the route's FIGHTS)`: on-route before off-route, then most fights got through, then the earlier
  route. Units are never looked at, finished or unfinished is never looked at. A route with `fights: []` just gives milestones.
- Steps = `outline(ms, route.fights, visits)` = every milestone of the RUN (all, even past the route) plus a line per fight with a span;
  an attempt appends the fight it ended in (`died after 2.00 s`).
- Probed today: `run outline st04m607` (attempt on tag:3,tag:4; attempts-only has `fights ['fight-2']`) fits `record` (tie on 1 fight, earlier
  route wins) and prints `[fight 1]`, `tag:3`, `tag:4` only; `run outline st04m609 --route attempts-only` prints
  `[fight 2]  died after 2.00 s`; `run outline st04m602 --route attempts-only` prints every milestone including `line:12` and `exit`;
  `run outline someplayer/st04m603` fits `record` (fight-1) although its units are those of `record2`.
- Guards that exist and stay green: `query-fights.test.mjs` "regression: outline only uses the routes of the run's category" (~137), "the route as
  milestones and fights..." (~124), `query-attempts-as-runs.test.mjs` "outline <attempt> ends with the fight it ended in" (~137),
  `query-cli.test.mjs` "outline st04m602 --cat m --json works on a trace without ammo columns" (~1241), `query-routes-list.test.mjs`
  `run outline --route nope` (~289, message `(routes: record, attempts-only)` without names).

## Decisions fixed by this plan
1. Candidate set: the catalogue routes of the category (`(stored cat ?? 'm') === o.cat`, as today), routes with `units` only for the unit fit.
2. Default fit (no `--route`): the routes the run follows BY UNITS, as `listRoutes` / `fightData` match: the run's units (`unitsOf(r)`,
   merged where the route joins them) equal a route's units for a finished run (`end === 'exit'`), are a prefix of them for an attempt
   (`followsRoute`); finished routes first, and only when none follows, the unfinished ones. From that set `bestRoute` (fight progress) picks as
   today (earlier route on a tie). A run that follows no route by units, or a doc whose routes have no `units`: today's `bestRoute` over every
   category route (so old files and odd runs behave exactly as now). `fights.json has no routes for category <cat>` as today.
3. `--route <id|name|prefix>` = `pickRoute(catalogueRoutes(doc), R)` (any category), message on failure `no route nope in fights.json (routes: <id>[ (<name>)], ...)`
   (as today's when no route has a name), exit 1.
4. Unfinished route (`finished: false`): steps are cut after the last milestone whose id is in the union of the route's unit keys split on `+`
   (milestones the run reached after the route's last unit, and fights, are not shown). Finished routes: no cut (today's output).
   An attempt still appends the fight it ended in when `attemptProgress` over the route's fights finds one.
5. A route with no fights (`route.fights` empty), finished or not: after the steps, before `end <time>`, one line exactly
   `no fights on <id>: routes fights --propose <run> --route <id> --write` with `<run>` = the run as named on the command (`r.name`: `st04m607`,
   `someplayer/st04m604`). In `--json` mode stdout stays the steps array (shape unchanged) and the same text goes to stderr.
   Exit 0.

## Cases (fixture: `setup(t,{record2:true})` unless said; "607" = `addAttempt(s.sb,'st04m607',{t3:20,t4:95,end:165})`,
"609" = `addAttempt(s.sb,'st04m609',{t3:20,end:90})`)
| # | Test name | Setup | Action | Assertion |
|---|-----------|-------|--------|-----------|
| 1 | `a finished run follows its named route as before` GUARD | default | `O(s,'st04m602')` | stdout lines: `start`, `[fight 1]  0.57 s, 0 kills, 0 damage taken`, `tag:3`, `tag:4`, `line:12`, `exit`, then `end 0:02.86` (the probed output); no `no fights on` text |
| 2 | `an attempt on an attempts-only route fits that route, not a finished route it merely shares a start with` | 607, `withFights` (attempts-only fights `['fight-2']`) | `O(s,'st04m607')` | no line contains `[fight 1]`; a line matches `/\[fight 2\]\s+2\.14 s, 0 kills, 0 damage taken/`; the milestone lines `tag:3` and `tag:4` present; no `no fights on` line |
| 3 | `an attempt on an attempts-only route with no fights says how to propose them` | 607 (attempts-only keeps `fights: []`) | `O(s,'st04m607')` | exit 0; lines in order: `start`, `tag:3`, `tag:4`, `no fights on attempts-only: routes fights --propose st04m607 --route attempts-only --write`, `end 0:05.71`; no `[fight` line |
| 4 | `a player's attempt names the player in the propose command` | default | `O(s,'someplayer/st04m604')` | stdout contains exactly the line `no fights on attempts-only: routes fights --propose someplayer/st04m604 --route attempts-only --write` |
| 5 | `a finished run on a route with no fights says so too` | default | `O(s,'someplayer/st04m603')` | the run's units are `tag:3`, `exit+line:12` = record2: the line `no fights on record2: routes fights --propose someplayer/st04m603 --route record2 --write` is present and no `[fight 1]` line |
| 6 | `--route takes any route: an unfinished route cut after its last unit for a finished run` | `withFights` | `O(s,'st04m602','--route','attempts-only')` | lines `start`, `tag:3`, `[fight 2]  2.14 s ...`, `tag:4`, then `end 0:02.86`; no `line:12`, no `exit` line |
| 7 | `an attempt that ended inside an unfinished route's fight gets that fight with died after` | 609, `withFights` | `O(s,'st04m609','--route','attempts-only')` | a line matches `/\[fight 2\]\s+died after 2\.00 s, 0 kills, 0 damage taken/`; it is the last line before `end` (a probed-today GUARD; keep green) |
| 8 | `--route takes a name and a unique id prefix` | 607, `withFights`, `s.edit` name attempts-only = `side branch` | `O(s,'st04m607','--route','side branch')`, `...,'--route','att'` | identical stdout, equal to case 2's stdout |
| 9 | `--route nope fails listing the routes with their names` | `s.edit` name = `side branch` | `O(s,'st04m602','--route','nope')` | exit 1; stderr first line `no route nope in fights.json (routes: record, attempts-only (side branch), record2)`; stdout empty (without a name the list is today's `record, attempts-only, record2`: GUARD in query-routes-list ~289) |
| 10 | `--route reaches a route of another category` | `s.edit`: push `{id:'nomo',cat:'o',units:['tag:3','tag:4'],fights:[]}` | `O(s,'st04m607','--route','nomo')` | exit 0; contains `no fights on nomo: routes fights --propose st04m607 --route nomo --write` |
| 11 | `the default fit only looks at the run's category` | 607; `s.edit`: unshift the same nomo route (cat 'o') in front of the others | `O(s,'st04m607')` | contains `no fights on attempts-only:` and not `nomo` |
| 12 | `--json keeps the steps array and puts the propose message on stderr` | 607 | `O(s,'st04m607','--json')` | `JSON.parse(stdout)` is an array whose `kind:'milestone'` ids are `['start','tag:3','tag:4']` and has no `kind:'fight'`; stderr contains the exact `no fights on attempts-only: routes fights --propose st04m607 --route attempts-only --write`; exit 0 |
| 13 | `a finished run that follows no route by units falls back to the fight fit` GUARD | `addAttempt(s.sb,'st04m610',{t3:95,t4:20,end:170})` (units tag:4 then tag:3: a prefix of no route) | `O(s,'st04m610')` | exit 0; the run fits `record` as today: a `[fight 1]` line, no `no fights on` line |
| 14 | `a catalogue with no units on its routes fits by fights as before` GUARD | `s.edit`: delete `units` from every route | `O(s,'st04m602')` | same stdout as case 1 |
| 15 | `a finished run on a finished route ranks before unfinished ones` GUARD | `withFights`; the run is st04m602 | `O(s,'st04m602')` (no --route) | `[fight 1]` present (record), no `[fight 2]` |
| 16 | `an early attempt that is a prefix of every route fits the finished route with the most fights` GUARD | default | `O(s,'st04m601')` | `[fight 1]  0.71 s` line, `tag:3`, no `no fights on`; matches today's probed output |
| 17 | `no routes for the category` GUARD | `s.edit`: every route gets `cat = 'o'` (not `--cat o`: the map has no runs of that category, which fails earlier) | `O(s,'st04m602')` | exit 1; stderr `fights.json has no routes for category m` |


## Expected RED
- 2: today the attempt fits `record` (tie 1 fight each, earlier route) and prints `[fight 1]`: assertion `no line contains [fight 1]` fails.
- 3, 4, 5, 10, 12: no `no fights on` text exists today (and 5 fits `record`).
- 6: today the output has `line:12` and `exit` lines (and `[fight 2]` appears: fights unchanged).
- 8: `--route "side branch"` today fails `no route side branch in fights.json` (status 1 vs 0).
- 9: today's stderr is `... (routes: record, attempts-only, record2)` without the name: message differs.
- 11: today `record` is chosen (`no fights on attempts-only` absent).
- 1, 7, 13, 14, 15, 16, 17: GUARD (pass today, must stay green); 9's no-name variant is guarded by `query-routes-list.test.mjs`.

## Files and tests needing deliberate attention
- New `test/unit/query-outline-route.test.mjs`. No helper changes (uses `setup`, `addAttempt`, `json`).
- Existing tests to re-run (expected unchanged): `query-fights.test.mjs` outline tests and the category regression (fixtures come from
  `routes fights --propose --write`, routes carry `units`, so the run follows by units the same route), `query-attempts-as-runs.test.mjs` ~137,
  `query-cli.test.mjs` ~1241, `query-routes-list.test.mjs` ~289. If one breaks the unit fit picked a different route than the fight fit: that is
  the deliberate change; update the expectation, do not add a special case.
- A finished run on a route with no fights now prints the extra `no fights on ...` line (decision 5): any existing test asserting the exact
  stdout of such an outline needs the line added (none found by grep).

## Interfaces assumed
`run outline <run> [--route <id|name|prefix>]`; strings `no fights on <id>: routes fights --propose <run> --route <id> --write`; `pickRoute`,
`catalogueRoutes`, `followsRoute` (existing); no new pure function required (the fit may be a small helper in query.mjs or routecatalogue.mjs).
