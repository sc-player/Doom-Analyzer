# AC11 test plan: `stats attempts` and `stats fights --build` on the catalogue, `--route`

## What the code does today (scripts/query.mjs, `fights` and `attempts` cases; scripts/lib/fightdata.mjs)
- Both commands read fights.json, keep the routes with `(r.cat ?? 'm') === o.cat` (finished or not; no finished check) and
  fail `fights.json has no routes for category <cat>` when none. Both pass `{ doc, runs }` to `fightData`.
- `fightData` takes each route's units from the stored `units`, decides `finished` itself (`isFinished`: an `exit` part in the
  last unit; the stored `finished` flag is not read), matches a run on a route when its (merged) unit keys EQUAL the
  route's (kind run) or are a PREFIX of them (kind attempt); an attempt is on every finished route it matches, else on the
  unfinished ones. Route entries carry `finished`. A route with `fights: []` gives milestone items only: no error.
- `stats fights --build` keeps only the routes the owner's runs/attempts follow (`followed`, AC6b, attempts counted with their
  last unit kept) and the catalogue fights those routes use; it writes `<owner or map>m/analysis/fight-data.json` and
  prints `wrote|unchanged <path>: <n> runs, <n> attempts (...)`.
- `stats attempts` has no owner intersection: every catalogue route of the category is listed (zero counts included), and the
  fights catalogue lists every fight of the doc.
- `--route` today: refused on `stats fights` by the usage error at query.mjs line ~683 (`stats fights shows the PB view; ...`),
  silently ignored by `stats attempts`.
- GUARDS: unfinished routes are already listed with `finished: false` by both commands, and routes without fights do not fail.
  The new work is `--route`.

## Decisions for the new behaviour
- `--route <id|name|unique id prefix>` resolves with `pickRoute(catalogueRoutes(doc), value)` over the whole catalogue (any category), then
  the doc passed to `fightData` has only that route (and only the catalogue fights that route lists; no `--route`: all as today).
  `--route` skips the category filter and the `no routes for category` failure.
- With `--route`, `stats fights --build` lists the chosen route even when the owner's rows do not follow it (zero runs, zero
  attempts, milestone items with null stats): the owner-intersection is for the all-routes build only.
- `stats fights --build --route R` writes the same `analysis/fight-data.json` (it then holds one route; a build without
  `--route` restores the full file); same `wrote|unchanged` rule and report line.
- Unknown route: error `no route <id> in fights.json (routes: <id (name)>, ...)` (pickRoute's message), exit 1, nothing written.
- `stats fights --route R` without `--build` and `stats fights --describe --route R` stay the usage error (AC16 opens them):
  the check becomes `o.route !== undefined && !o.build`.

## Files
- New `test/unit/query-route-select.test.mjs`; helper `test/helpers/route-sandbox.mjs` (defined in AC10's plan: `setup`, `addAttempt`, `json`).
- Extra setup in the test file: `UNFIN = { id:'attempts-only', ... }` is the fixture's own route. `setup(t, { record2: true })`
  adds `record2` (units `tag:3`, `exit+line:12`, fights `[]`).

## Fixture facts (mapWithOthers record2:true, `--cat m`)
- Routes: `record` (fights `[fight-1]`, units `tag:3`,`exit+line:12+tag:4`), `attempts-only` (`tag:3`,`tag:4`, fights `[]`), `record2` (fights `[]`).
- User's rows: run st04m602 (on `record`); attempt st04m601 (units `[]` complete, but one unit kept for the build: `[tag:3]`).
  `addAttempt(sb, 'st04m607', { t3: 20, t4: 95, end: 165 })` adds a user attempt with units `[tag:3, tag:4]`: on `attempts-only`
  only (no finished route starts that way).
- Player: runs st04m602, st04m603; attempt st04m604 `[tag:3, tag:4]`.
- `stats attempts` (all categories' attempts of the user, units without the last incomplete one): st04m601 has `[]`, which is a
  prefix of every route, so it is on `record` and `record2` (finished first) and, when the choice is limited to one route
  of which it is a prefix, on that route.

## Cases
S = `q('stats','attempts','--cat','m',...)`; B = `q('stats','fights','--build','--cat','m',...)`; fight-data path
`<md>/strg04m/analysis/fight-data.json` (player: `someplayerm`).

| # | Test name | Setup | Action | Assertion |
|---|-----------|-------|--------|-----------|
| 1 | `stats attempts lists an unfinished route with finished false and its attempt` GUARD | record2, `addAttempt st04m607` | S `--json` | `routes` entries: `attempts-only` has `finished false`, `attempts 1`, `runs 0`; `record.finished true`; `record2.finished true` |
| 2 | `stats attempts: a route without fights lists no fights and is not an error` GUARD | same | S `--json` and text | exit 0; `attempts-only.fights` = `[]`; text has `route attempts-only: 1 attempts, 0 finished runs` and no failure |
| 3 | `stats attempts --route limits to one route` | record2, st04m607 | S `--route attempts-only --json` | `routes.map(id) = ['attempts-only']`; `attempts.map(name).sort() = ['st04m601','st04m607']` each with `routes = ['attempts-only']`; text has one `route ` header line |
| 4 | `stats attempts --route lists only the fights that route uses` | record2 | S `--route record2 --json`; S `--route record --json` | first: `d.fights = []`; second: `d.fights.map(id) = ['fight-1']` |
| 5 | `stats attempts --route takes a name and a unique id prefix` | `edit`: `attempts-only.name = 'side branch'` | S `--route "side branch" --json`; S `--route att --json` | both give `routes = ['attempts-only']` |
| 6 | `stats attempts --route nope fails listing the route ids` | default | S `--route nope` | exit 1; stderr `/no route nope in fights\.json \(routes: .*record.*attempts-only/`; stdout empty |
| 7 | `--route reaches a route of another category and skips the no-routes failure` | `edit`: `routes = [ { id:'nomo', cat:'o', units:['tag:3','tag:4'], fights:[] } ]` | S (no route); S `--route nomo --json` | first: exit 1, stderr `fights.json has no routes for category m` (GUARD); second: exit 0, `routes = ['nomo']` |
| 8 | `stats attempts without --route is unchanged` GUARD | record2, st04m607 | S `--json` | `routes.map(id)` = `['record','attempts-only','record2']` (file order); `d.fights.map(id) = ['fight-1']` |
| 9 | `stats fights --build lists an unfinished route the owner followed, finished false, milestones only` GUARD | record2, st04m607 | B | exit 0; `data('').routes.find(id==='attempts-only')`: `finished false`, `attempts ['st04m607']`, every item `kind === 'milestone'` |
| 10 | `stats fights --build --route limits the file to one route` | record2, st04m607 | B `--route attempts-only` | exit 0 (today: usage error, exit 1); `routes.map(id) = ['attempts-only']`; `fights = []`; stdout starts `wrote ` and ends with the usual `(... undecided, ... past their route)` |
| 11 | `--build --route lists the route even when the owner did not follow it` | record2 (no st04m607) | B `--route attempts-only` | `routes = ['attempts-only']`, its `runs = []`, `attempts = ['st04m601']` (the early reset, units `[]`, is a prefix of every route; no st04m607 here), items all milestones |
| 12 | `--build --route takes a name and a unique id prefix` | name `side branch` | B `--route "side branch"`; then rm file, B `--route att` | both write a file with `routes = ['attempts-only']` |
| 13 | `--build --route for a route with fights keeps its fight items` | record2 | B `--route record` | `routes = ['record']`; it has a `fight` item `fight-1` with `through 2`; `fights.map(id) = ['fight-1']` |
| 14 | `--build --route nope fails and writes nothing` | build once without route; keep bytes | B `--route nope` | exit 1; stderr `/no route nope in fights\.json/` and not `/usage/`; file bytes identical to the earlier build |
| 15 | `--build --route twice says unchanged and keeps the bytes` | record2, st04m607 | B `--route attempts-only` twice | second stdout `unchanged`, bytes identical |
| 16 | `--build --owner someplayer --route attempts-only` | record2 | B `--owner someplayer --route attempts-only` | exit 0; `data('someplayer')`: `routes = ['attempts-only']`, `attempts ['st04m604']`; the user's file untouched (not created) |
| 17 | `a full build after a --route build restores every route` | record2, st04m607 | B `--route attempts-only`, then B | `ids` = `['attempts-only','record','record2']` |
| 18 | `stats fights --describe --route R and stats fights --route R stay usage errors` GUARD | default | `q('stats','fights','--describe','--route','record')`, `q('stats','fights','--route','record')` | exit 1 each; stderr matches `/PB view/` |
| 19 | `an unfinished route is finished false in the fight data whatever the stored flag says` GUARD | record2, st04m607; `edit`: attempts-only gets `finished:false, furthest:'tag:4'`, record gets `finished:true` | B | `finished` false/true per route as in the units (pins that fightData and the stored flag agree) |

## Expected RED
- 3, 4 (record2 part), 5, 7 (second part), 11, 12, 13, 15, 16, 17 (first build): `stats attempts` ignores `--route`
  (3 routes, not 1: `deepEqual(['record','attempts-only','record2'], ['attempts-only'])`), `stats fights --build --route` is the
  usage error, exit 1 ("status 1 !== 0"), no file written.
- 6: today exit 0 (ignored); `0 !== 1`.
- 14: today exit 1 but stderr is the PB-view usage message; assert on `no route nope in fights.json` fails.
- 1, 2, 7 (first part), 8, 9, 18, 19: GUARD, pass before; must stay green.
- 4 first half and 10: `d.fights` is `[fight-1]` today for `--route record2`; limit makes it `[]`.

## Interfaces assumed
- CLI: `stats attempts --route R`; `stats fights --build --route R [--owner p]`.
- `pickRoute(routes, id)` and `catalogueRoutes(doc)` as they exist. `fightData({ doc, runs })` unchanged (its inputs are the filtered doc).
- Report/error strings: `no route <id> in fights.json (routes: ...)`; `wrote|unchanged <path>: ...` as today.

## Existing tests needing deliberate updates
None. query-fights.test.mjs lines 565-575 (`stats fights` with `--route again`, no `--build`) keeps the usage error
(the new condition is `--route` and not `--build`). query-fights-intersection.test.mjs is unaffected (no `--route`).

## Ambiguities
- Where `--build --route` writes: the plan uses the view's one `fight-data.json` (a partial file). Alternative: a separate file name or stdout only. A rebuild without `--route`, which `category.mjs` runs, always restores the full file.
- Whether `--route` ignores the owner intersection (plan: yes, case 11).
- Routes without `units` (old hand routes): both commands today keep them with `units: []`, so an early-reset attempt (no complete unit) is "on" them. The plan leaves that alone; `catalogueRoutes` flags them `noUnits` if the user wants them left out with a note.
- `fightData` derives `finished` from the units while the catalogue stores `finished`; they agree for built routes (case 19). No change planned in `fightdata.mjs`.
- Early resets (units `[]`) count as attempts on whichever route is selected (case 3: st04m601 is on `attempts-only`); that follows today's prefix rule.
