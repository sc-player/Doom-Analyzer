# AC14 test plan: `stats sections --route <id|name|prefix>`

File: new `test/unit/query-sections-route.test.mjs` (CLI tests with `setup`, `addAttempt`, `json` from
`test/helpers/route-sandbox.mjs`; one `describe`). Helper in the file: `SEC = (s, ...a) => s.q('stats','sections','--cat','m', ...a)`.

## What the command does today (probed on the route-sandbox fixture, record2 + user attempt st04m607)
- `stats sections` (query.mjs `case 'sections'`): needs `pbRun` (the user's PB: pb.json flag; with `--owner` the owner's fastest
  finished run), else `noPb('sections', { sections: [] })` = note `no PB of yours in this category: sections has nothing to show;
  for a player's use --owner <player>` (`no finished run of <owner> in this category: ...` with --owner), exit 0.
- `sectionTable(all(), pbRun.name)` over the owner's runs and attempts; a section is a pair of consecutive MILESTONES (not
  units); the PB's pairs first (`onPbRoute`), `--all` adds the rest. Per section: runs, pb, best, bestRun, median, pbLoss, deaths,
  resets (attempts count where they ended), pbKills, bestKills. Output ends `PB <t>  sum of best <t>  loss <t>` and a footnote.
- `--route` is parsed but IGNORED by sections (`stats sections --route record` prints the same output as without it;
  `--route nope` exits 0). `--route` is validated only by routeScope in `stats attempts` / `stats fights`.
- Probed output, fixture = `setup(t,{record2:true})` + `addAttempt(sb,'st04m607',{t3:20,t4:95,end:165})` (user's run st04m602
  tag:3@20, tag:4@95, line:12 and exit @100; attempts st04m601 (tag:3@25, died 45) and st04m607):
```
from     to       runs  pbS   bestS  bestRun   kills pb/best  medianS  lossS  deaths  resets
start    tag:3    3     0.57  0.57   st04m602  0/0            0.57     0.00   0       0
tag:3    tag:4    2     2.14  2.14   st04m602  0/0            2.14     0.00   1       0
tag:4    line:12  1     0.14  0.14   st04m602  0/0            0.14     0.00   1       0
line:12  exit     1     0.00  0.00   st04m602  0/0            0.00     0.00   0       0
PB 2.86  sum of best 2.86  loss 0.00
runs include attempts (--finished: finished runs only); a best may do less work than the PB (see the kills): judge comparability case by case
```
- Existing guards elsewhere (stay green, unchanged): `query-cli.test.mjs` "sections with a user who has runs but no PB prints the PB
  note and exits 0" (~line 1255), "sections, routes, bursts with no user PB print no player's numbers" (~776),
  `query-attempts-as-runs.test.mjs` sections tests (deaths/resets, kills), `query-cli.test.mjs` "sections --owner someplayer names
  the best run ... someplayer/<stem>". No existing test passes `--route` to sections.

## Decisions fixed by this plan (new behaviour, only with `--route`)
1. `--route R` resolves with `pickRoute(catalogueRoutes(readFights(dir)), R)` (id, exact name, unique id prefix of 3+; any category,
   finished or not). Unknown: `fail(e.message)`: exit 1, stderr `no route nope in fights.json (routes: record, attempts-only, record2)`,
   stdout empty. No fights.json: the usual `no fights.json for <map>: ...` failure.
2. Sections are the stretches between the route's UNITS: pairs of `['start', ...route.units]` in route order, keys are the unit keys
   (so `tag:3 > exit+line:12+tag:4`, not per milestone). Each run of the owner (finished runs and attempts, `--finished` honoured) is
   turned into a stand-in `{ name, kind, end, endTic, events, milestones: unitsOf(r).map(u => ({ id: u.key, tic: u.end })) }` and fed to
   `sectionTable(standIns, reference.name)`; only the route's pairs are listed (a unit boundary is the tic the unit was complete, so the
   stretches of a finished run add up to its finish time). `endedIn` (deaths/resets), `pbKills`/`bestKills` run on the same stand-ins
   (an attempt's last kept unit decides the stretch it ended in; none when it ended past the route's last unit). `--all` appends the
   other pairs after the route's.
3. Reference = `referenceFor(route, owner's runs)` (AC13). `pb` flag passed as `r.pb || r === pbRun`. The stretch times in `pb` / `pbS`
   are the reference's.
4. Output, text:
   - first line: `route <id>[ "<name>" when name differs from id] (finished|unfinished): reference <name> (<how>)` with `<how>` one of
     `PB` (reference is the owner's PB), `finished run, not a PB`, `attempt, not a PB`;
   - then the table. Reference is a PB: columns exactly as today (`from to runs pbS bestS bestRun kills pb/best medianS lossS deaths
     resets`). Not a PB: `from to runs refS bestS bestRun kills ref/best medianS deaths resets` (no loss column);
   - then `PB <t>  sum of best <t>  loss <t>` (PB reference), or `reference <t>  sum of best <t>  (no loss: the reference is not a PB)`
     (otherwise); `<t>` = `sec(tics)`;
   - then the footnote line as today.
5. JSON with `--route`: `{ route: { id, name, finished, furthest }, reference: { name, kind: 'run'|'attempt', pb, tics }, sections: [...],
   total: { reference, sumOfBest, loss } }`; `reference.tics` = the reference's last unit's end tic; `loss` null when `pb` is false; each
   section has today's keys (`from,to,runs,pb,best,bestRun,median,pbLoss,onPbRoute,deaths,resets,pbKills,bestKills`; `pb` = the
   reference's time, `pbLoss` null when the reference is not a PB). Without `--route` the JSON is today's (`{ sections, pbRoute }`, no
   `route`, `reference` or `total` key).
6. No usable reference (owner has no run on a finished route, or no attempt on the prefix of an unfinished one; also `--finished` with
   an unfinished route): note `no run of yours on route <id>: sections has nothing to show` (`of <owner>` with --owner), exit 0; JSON
   `{ note, sections: [] }`. A user with runs but no pb.json, or a map with no user rows at all, works through the reference rule; it
   never prints the PB note when `--route` is given.
7. Without `--route`: nothing changes (pinned by cases 1-2).

## Fixture notes
`setup(t, { record2: true })`, then `addAttempt(s.sb, 'st04m607', { t3: 20, t4: 95, end: 165 })` (units tag:3@20, tag:4@95; kept: 165-95 = 70 is
not under 70 tics). st04m601's single unit is dropped (45-25 = 20 < 70), so it has no unit. Seconds: 20 tics 0.57, 75 tics 2.14, 80 tics 2.29,
95 tics 2.71, 100 tics 2.86. Player rows (`--owner someplayer`): finished runs st04m602 (trace: tag:3@20, exit+line:12+tag:4@95..100) and st04m603 (tag:3@40, exit+line:12@88), attempt st04m604 (tag:3@20, tag:4@95, ends 165, kept). Run order is fastest finished first (st04m602, st04m603), then attempts.

## Cases
| # | Test name | Setup | Action | Assertion |
|---|-----------|-------|--------|-----------|
| 1 | `without --route the PB route output is unchanged` GUARD | fixture above | `SEC(s)`, lines `trimEnd()`-ed | deepEqual to the 7 probed lines above (header, 4 sections, `PB 2.86  sum of best 2.86  loss 0.00`, footnote) |
| 2 | `without --route the JSON keeps sections and pbRoute and has no route keys` GUARD | same | `SEC(s,'--json')` | `pbRoute` = `{pb:100,sumOfBest:100,loss:0}`; `sections.map(from>to)` = `start>tag:3, tag:3>tag:4, tag:4>line:12, line:12>exit`; no `route`, `reference`, `total` keys |
| 3 | `an unfinished route is measured against the attempt that got furthest and says it is not a PB` | same | `SEC(s,'--route','attempts-only')` | line 0 exactly `route attempts-only (unfinished): reference st04m607 (attempt, not a PB)`; header row has `refS`, has `kills ref/best`, has no `lossS` and no `pbS`; the line after the table is `reference 2.71  sum of best 2.71  (no loss: the reference is not a PB)`; no line starts with `PB ` |
| 4 | `an unfinished route has the stretches between its units and no exit stretch` | same | `SEC(s,'--route','attempts-only','--json')` | `sections.map(s => s.from+'>'+s.to)` = `['start>tag:3','tag:3>tag:4']`; none has `exit` in from/to |
| 5 | `the unfinished route's section numbers come from every run that hit the two units in a row` | same | same | `start>tag:3`: runs 2, pb 20, best 20, bestRun `st04m602` (tie: first run in input order, finished runs first), median 20, pbLoss null, deaths 1 (st04m601 ended there: its only unit was dropped), resets 0; `tag:3>tag:4`: runs 1, pb 75, best 75, bestRun `st04m607`, median 75, pbLoss null, deaths 0 |
| 6 | `--route JSON names the route, the reference and the totals` | same | same | `route` = `{id:'attempts-only',name:'attempts-only',finished:false,furthest:'tag:4'}`; `reference` = `{name:'st04m607',kind:'attempt',pb:false,tics:95}`; `total` = `{reference:95,sumOfBest:95,loss:null}` |
| 7 | `a finished route is measured against the user's PB and keeps the PB columns and loss line` | same | `SEC(s,'--route','record')` and `--json` | line 0 exactly `route record (finished): reference st04m602 (PB)`; header row has `pbS`, `lossS`, `kills pb/best`; a line `PB 2.86  sum of best 2.86  loss 0.00`; JSON sections `start>tag:3` (runs 2: st04m602 and the attempt st04m607, pb 20) and `tag:3>exit+line:12+tag:4` (runs 1, pb 80, best 80, bestRun st04m602, pbLoss 0); `reference` = `{name:'st04m602',kind:'run',pb:true,tics:100}`; `total` = `{reference:100,sumOfBest:100,loss:0}`; the last section's `to` is the exit unit |
| 8 | `with no PB of the user's --route still works and says the reference is not a PB` | `rmSync(<md>/strg04m/analysis/pb.json)` | `SEC(s,'--route','record')`, `--json` | exit 0; line 0 exactly `route record (finished): reference st04m602 (finished run, not a PB)`; no `lossS`; `reference.pb` false, `total.loss` null; `pbLoss` null on every section. Also `SEC(s)` (no route) still prints the PB note (GUARD, `no PB of yours in this category`) |
| 9 | `--route takes a route's name and a unique id prefix` | `s.edit` name of attempts-only = `side branch` | `--route "side branch"`, `--route att` | both exit 0 and line 0 starts `route attempts-only "side branch" (unfinished): reference st04m607` |
| 10 | `--route nope fails listing the route ids` | fixture | `SEC(s,'--route','nope')` | exit 1; stderr matches `/no route nope in fights\.json \(routes: record, attempts-only, record2\)/`; stdout empty |
| 11 | `a route the owner never ran says so and exits 0` | fixture | `SEC(s,'--route','record2')`; `--json` | exit 0; stdout `no run of yours on route record2: sections has nothing to show`; JSON `{note:<that text>, sections: []}` |
| 12 | `--finished leaves an unfinished route without a reference` | fixture | `SEC(s,'--route','attempts-only','--finished')` | exit 0; stdout `no run of yours on route attempts-only: sections has nothing to show` |
| 13 | `a map with no runs of the user's says there is no run of yours on the route` | `setup(t,{user:false})` | `SEC(s,'--route','attempts-only')` | exit 0; the same note shape (`no run of yours on route attempts-only: ...`), not the PB note |
| 14 | `--owner someplayer --route measures that player's runs, names qualified` | `setup(t,{record2:true})` | `SEC(s,'--owner','someplayer','--route','attempts-only','--json')` | `reference.name` = `someplayer/st04m604`, kind attempt, pb false; sections `start>tag:3` (runs 3, pb 20, best 20, bestRun `someplayer/st04m602`) and `tag:3>tag:4` (runs 1, pb 75, bestRun `someplayer/st04m604`); the user's numbers are not in it (a user-only run name never appears: no `st04m607` bare) |
| 15 | `of two attempts that both reach the last unit the faster is the reference` | fixture + `addAttempt(s.sb,'st04m608',{t3:20,t4:100,end:170})` | `SEC(s,'--route','attempts-only','--json')` | `reference.name` 'st04m607', `reference.tics` 95; `tag:3>tag:4`: runs 2, best 75, bestRun `st04m607` |
| 16 | `--route reaches a route of another category` | `s.edit`: push `{id:'nomo',cat:'o',units:['tag:3','tag:4'],fights:[]}` | `SEC(s,'--route','nomo')` | exit 0; line 0 `route nomo (unfinished): reference st04m607 (attempt, not a PB)` (the runs are the command's `--cat m` rows) |
| 17 | `--all adds the sections off the route after the route's` | fixture | `SEC(s,'--route','attempts-only','--all','--json')` | first two sections are `start>tag:3`, `tag:3>tag:4`; a later one `tag:3>exit+line:12+tag:4` exists; without `--all` it does not |
| 18 | `sectionTable accepts an attempt as the reference` GUARD (unit, same file) | import `sectionTable` from `scripts/lib/timeline.mjs`; runs `[{name:'a',milestones:[{id:'x',tic:10},{id:'y',tic:30}]},{name:'b',milestones:[{id:'x',tic:12}]}]` | `sectionTable(runs,'b')` | no throw; `pbRoute` = {pb 12, sumOfBest 10, loss 2}; section `start>x` pb 12 best 10 bestRun 'a' pbLoss 2; the section `x>y` is not on the reference's route (`onPbRoute` false, `pb` null) |

## Expected RED
- 1, 2, 18, and the PB-note half of 8: GUARD, pass today.
- 3, 4, 5, 6, 7, 8 (route half), 9, 14, 15, 16, 17: `--route` is ignored, so stdout is the PB-route output: line 0 is the table header,
  not `route ...` (assertion `expected 'route attempts-only (unfinished): ...', got 'from     to ...'`); JSON has no `route` key
  (`undefined` vs the object). Case 4 today lists the four milestone sections (length 4, not 2).
- 10: today exit 0 (`0 !== 1`).
- 11: today exit 0 but prints the PB table, not the note (assert on text fails).
- 12: same. 13: today prints `no PB of yours in this category: sections has nothing to show; ...`, not `no run of yours on route`.
No test fails for an unrelated reason: every fixture builds with today's helpers and `stats sections` exits 0 on them.

## Files
- New `test/unit/query-sections-route.test.mjs`. Helpers reused: `setup`, `addAttempt`, `json` (route-sandbox). `rmSync`, `join` for case 8.
- No fixture changes. Existing tests needing deliberate updates: none.

## Interfaces assumed
- `stats sections [--all] [--finished] [--owner p] --route <id|name|prefix>`; strings and JSON keys of decisions 4-6.
- `referenceFor` (AC13), `pickRoute` and `catalogueRoutes` (existing). `sectionTable` unchanged unless the code planner finds a gap.
