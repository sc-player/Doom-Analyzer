# AC12 test plan: `routes fights --propose <run> --route <id> --write` fills an existing catalogue route

## What the code does today (scripts/query.mjs `fights` case, `--propose`; scripts/lib/fights.mjs)
- `--propose [<run>]` picks the run (any owner, attempts included via `pickAny`), takes `routeMilestones`, proposes fights over
  EVERY milestone unit of the run (`proposeFights`: one fight per stretch between units, split at kill pauses; nothing after
  the last unit; the first stretch is `from: 'start'`), reference = `referenceFor(r)` (the user's run when the user ran the same units, else the player's `<player>/<stem>`).
- `--write` with `--route R`: `addRoute(old, { id: R, reference, category: o.cat, units: unitsOf(r) keys, fights })`, which throws
  `fights.json: route R already exists` for ANY existing id, finished or not, with fights or not. Stretches the catalogue
  already has (same `unit>unit` stretch on another route, else same bounds) reuse their fights; the others join the
  catalogue with a unique name. Output: `wrote <path>: route R (<n> fights from <run>, <k> new in the catalogue; rename, merge or drop them by hand)`.
- Without `--route` and an existing fights.json `--write` fails `already exists (add this run's route with --route <name>, ...)`.
- A run's units for a route key are `unitsOf(r)`: an attempt's last unit is dropped when it ended < 70 tics after it. But
  `proposeFights` runs on all milestones, so an attempt's dropped last unit still yields a stretch into it today.

## Decisions for the new behaviour
- An existing route = exact id, else exact name (one route), among `catalogueRoutes(doc)` (any category). Anything else is a NEW route
  name exactly as today (so `--route again` for a fresh name keeps working; no prefix matching here: a prefix could capture a new name).
- Existing route, `fights` empty or missing: fill it in place. Existing route with fights: refuse with the existing message
  `fights.json: route <id> already exists` (+ a hint that it has fights), exit 1, file bytes unchanged. Existing route without `units`: same refusal as today.
- The run must be on the route, by `fightData`'s rule: a finished run's merged unit keys equal the route's units, an attempt's complete
  units equal or are a prefix of them. Otherwise error `<run> does not follow route <id>` (+ where it first differs, like `--match`), exit 1, nothing written. A run
  with no complete unit (units `[]`) is an error `<run> has no complete milestone unit`.
- Fights are proposed from the run's milestones that belong to the route's units, up to the run's last (complete) unit: an
  attempt gives the stretches between its units, no stretch into the unit it was too early to complete, no exit stretch; a
  finished run on a finished route gives every stretch to the exit unit.
- `--write` stores, in place: `fights` (ids), `reference` (`referenceFor(r)`: the user's run on the same unit sequence first); every other key of the route
  (id, name, autoName, cat, units, finished, furthest, owners) and every other route and top-level key (`milestones`) are kept; new fights join the catalogue as `addRoute` does (same reuse rules).
- Without `--write`: prints the draft (`{ map, reference, fights }`, `--json`) limited to the route's units; writes nothing.
- Message after `--write`: `wrote <path>: route <id> (<n> fights from <run>, <k> new in the catalogue; rename, merge or drop them by hand)`
  (`<id>` is the route's id even when selected by name). Same text shape as today.

## Files
- New `test/unit/query-propose-route.test.mjs`; helper `test/helpers/route-sandbox.mjs` (see AC10's plan).
- Pure unit tests for `setRouteFights` in the same file (dynamic `import()` inside each test, so a missing export fails that test only).

## Fixture facts (mapWithOthers record2:true; `--cat m`)
- `record`: units `tag:3`, `exit+line:12+tag:4`, fights `[fight-1]`; `fight-1` = `start > tag:3`. `attempts-only`: `tag:3`,`tag:4`, fights `[]`. `record2`: `tag:3`,`exit+line:12`, fights `[]`.
- Runs: user st04m602 finished on `record`; someplayer/st04m604 attempt `[tag:3, tag:4]` (death at 165); user attempt `addAttempt st04m607 {t3:20,t4:95,end:165}` = `[tag:3, tag:4]`;
  `addAttempt st04m608 {t3:20,t4:95,end:120}` = units `[tag:3]` (tag 4 at 95 is less than 70 tics before the end: dropped), milestones still have tag:4;
  `addAttempt st04m606 {t3:20,end:120}` = `[tag:3]`.
- Full-state `attempts-only` for the tests that need it: `edit` sets `name:'side branch', autoName:true, finished:false, furthest:'tag:4', owners:['someplayer']`; also set top-level `milestones: { 'tag:3': 'first switch' }`.

## Cases
P = `q('routes','fights','--propose',<run>,'--route',<R>,'--write','--cat','m')`; before = `s.doc()` before the call.

| # | Test name | Setup | Action | Assertion |
|---|-----------|-------|--------|-----------|
| 1 | `fills an attempts-only route from an attempt, keeping id, name, units and owners` | full-state attempts-only | P `someplayer/st04m604`, `attempts-only` | exit 0; route now `{...before, fights:[...], reference:...}`: deepEqual of every key except `fights`/`reference` with before's; `fights.length 2`; `doc().milestones` equals before's; `record` and `record2` deepEqual before's |
| 2 | `the filled route reuses a catalogue fight with the same stretch and adds the new ones` | same | same | route fights `[0] === 'fight-1'` (stretch `start>tag:3` is record's); `[1]` is a new id; `doc().fights.length === before + 1`; the new fight is `from 'tag:3', to 'tag:4'`; stdout matches `/route attempts-only \(2 fights from someplayer\/st04m604, 1 new in the catalogue/` |
| 3 | `the reference is the user's run on the same unit sequence, else the run itself` | same + `addAttempt st04m607`; second sandbox without it | P `someplayer/st04m604` | with st04m607: `reference === 'st04m607'`; without: `'someplayer/st04m604'` |
| 4 | `the user's own attempt is its own reference` | + `addAttempt st04m607` | P `st04m607` | `reference === 'st04m607'`; 2 fights |
| 5 | `an attempt gives the stretches up to its last unit, none into the unit it was too early to complete` | `edit`: push `{ id:'short', cat:'m', units:['tag:3'], finished:false, furthest:'tag:3', owners:[], fights:[] }`; `addAttempt st04m608` | P `st04m608`, `short` | `short.fights = ['fight-1']`; no new fight in the catalogue (`fights.length` unchanged); stdout `1 fights from st04m608, 0 new` |
| 6 | `an attempt shorter than its route fills the stretches it completed (prefix)` | `addAttempt st04m606` | P `st04m606`, `attempts-only` | one fight (`fight-1`); route `units` still 2 entries; no stretch into `tag:4` |
| 7 | `a finished run on a finished route proposes every stretch to the exit unit` | `edit`: `record.fights = []` | P `st04m602`, `record` | `fights.length 2`; the last stretch's `to` is the first id of the exit unit (`tag:4`), none after it; `fights[0]` is `fight-1` (same bounds as the catalogue's); `reference 'st04m602'`; `finished`, `furthest`, `owners` as before |
| 8 | `the route can be named by its name` | full-state | P `someplayer/st04m604`, `side branch` | exit 0; the route with id `attempts-only` has 2 fights; no route `side branch` added; stdout `route attempts-only (` |
| 9 | `without --write the draft is limited to the route's units and nothing is written` | `addAttempt st04m608`, route `short` | `q('routes','fights','--propose','st04m608','--route','short','--cat','m','--json')` | exit 0; `d.fights.length 1`, `d.fights[0].to === 'tag:3'`; `bytes()` equal to before |
| 10 | `a run that is not on the route is an error naming the route and writes nothing` | full-state | P `st04m602`, `attempts-only` | exit 1; stderr `/st04m602 does not follow route attempts-only/` and `/tag:4/`; `bytes()` unchanged |
| 11 | `an attempt that went another way is an error` | `addAttempt st04m606`; `edit`: push `{ id:'other', cat:'m', units:['tag:9'], fights:[] }` | P `st04m606`, `other` | exit 1; stderr `does not follow route other`; unchanged |
| 12 | `a run with no complete unit is an error` | default | P `st04m601`, `attempts-only` | exit 1; stderr `/st04m601 has no complete milestone unit/`; unchanged |
| 13 | `a route that already has fights is refused` GUARD (the message is today's) | default | P `st04m602`, `record` | exit 1; stderr `/route record already exists/`; `bytes()` unchanged |
| 14 | `a new route name is added as before` GUARD | default | P `st04m602`, `fresh` | exit 0; a route `fresh` with units and 2 fights is appended; `record`, `attempts-only` unchanged |
| 15 | `after the fill, stats fights --build lists the route's fights` | full-state, `addAttempt st04m607`; P `st04m607`, `attempts-only` | `q('stats','fights','--build','--cat','m')` then read the file | route `attempts-only` has 2 `fight` items; first id `fight-1`; `finished false` |
| 16 | `after the fill, stats attempts shows the fights of the unfinished route` | same | `q('stats','attempts','--cat','m','--json')` | `routes.find(attempts-only).fights.map(id)` = the 2 ids |
| 17 | `--write fills the fights only: a second fill of the same route is refused` | full-state | P twice | second exit 1, stderr `route attempts-only already exists`; first result unchanged |
| 18 | `--route without --write on an unknown name still proposes as before` GUARD | default | `--propose st04m602 --route zzz --json` | exit 0, draft only, bytes unchanged |

Unit tests on the pure function (`await import('../../scripts/lib/fights.mjs')`; docs built inline):

| # | Test name | Setup | Action | Assertion |
|---|-----------|-------|--------|-----------|
| U1 | `setRouteFights fills fights and reference of the route in place` | doc with fights `[a: start>tag:3]`, routes `[r1 (fights [a], units [tag:3,x]), r2 (name, autoName, owners, finished, furthest, units [tag:3,tag:4], fights [])]` | `setRouteFights(doc, 'r2', { reference: 'run', fights: [{id:'f',name:'f',from:'start',to:'tag:3'}, {id:'g',name:'g',from:'tag:3',to:'tag:4'}] })` | returns a new doc; `routes.map(id)` order same; r2 keeps every key, `reference 'run'`, `fights ['a', 'g']` (the `start>tag:3` stretch is r1's `a`); `doc.fights` = a + g |
| U2 | `setRouteFights does not change its input` | as U1 | deepEqual of the input to a structuredClone taken before | equal |
| U3 | `setRouteFights adds a fight with the same bounds as a catalogue fight as that fight` | catalogue fight `c: tag:3>tag:4` on no route | propose `{from:'tag:3', to:'tag:4'}` | route fights `['c']`, catalogue unchanged |
| U4 | `setRouteFights gives a new fight with a taken name a numbered unique one` | catalogue has fight id `y`, name `y`, other bounds | propose a fight named `y` with new bounds | new fight name `y 2`, id `y-2` |
| U5 | `setRouteFights rejects a route that has fights, an unknown id, and a route without units` | three docs | calls | throws `/route r1 already exists/`, `/no route nope/`, `/route r3 has no units/` |

## Expected RED
- Cases 1-9, 15, 16: today `--route <existing id>` hits `addRoute`: exit 1, stderr `fights.json: route attempts-only already exists`
  (assert `status 0` fails: `1 !== 0`). Case 9 (no `--write`) exits 0 today but proposes 2 fights from `st04m608` (the
  dropped tag:4 unit included): `assert.equal(d.fights.length, 1)` -> 2.
- 10, 11, 12: exit 1 today but stderr says `already exists` (11, 12) or the unit-less route is not an error; the regex on
  `does not follow route` / `no complete milestone unit` fails. 10 included.
- 17: first P fails today.
- 13, 14, 18: GUARD, pass before; they pin what must not change.
- U1-U5: `typeof setRouteFights === 'function'` fails: the export does not exist (`undefined`).

## Interfaces assumed
- CLI: `routes fights --propose <run> --route <id|name> [--write] [--json] [--cat c]` as above; errors `<run> does not follow route <id>`, `<run> has no complete milestone unit`, `fights.json: route <id> already exists`.
- New pure export in `scripts/lib/fights.mjs`: `setRouteFights(doc, routeId, { reference, fights })` -> new doc (same reuse rules as `addRoute`: stretch `unit>unit` known on other routes, then same bounds, else a new uniquely named catalogue fight); throws `fights.json: no route <id>`, `fights.json: route <id> already exists` when the route has fights, `fights.json: route <id> has no units` without units.
- Existing: `catalogueRoutes`, `referenceOf`, `proposeFights`, `routeMilestones`, `mergeUnits` (the run-on-route check uses `fightData`'s rule).

## Existing tests needing deliberate updates
None if "route with fights is refused" holds: query-fights.test.mjs line 331 (`--route again` again -> `/route again already exists/`) and
query-fights.test.mjs 321-341, query-cli.test.mjs 923, query-attempts-as-runs.test.mjs 280, query-fights.test.mjs 450 (all add a NEW route name) keep passing.
If the plan is changed to let a route with fights be refilled, line 331 is the one test to change.

## Ambiguities
- Re-filling: a route with fights is refused, so a fill from a short attempt (case 6) blocks a later fill from a longer run unless
  the user empties `fights` by hand. Alternative: allow `--write` to replace when the new proposal covers more units (changes test 331's sibling and case 13/17).
- The feature plan says "a route id that does not exist and is not new is an error naming `--route`"; the brief says no `--route` keeps today's behaviour. A
  non-existing `--route` name is a new route (today's meaning, cases 14, 18); the plan has no error for it.
- Selecting by prefix is not allowed (a new name could be a prefix of an id); `--match`/`--route` elsewhere allow it (AC7).
- `reference` is overwritten on fill (the route has none when built). A route whose `reference` was already set but with no fights is overwritten too.
- Filter of the proposal to the route's units: filtering `routeMilestones` to the ids of the route's units drops the stretch into the dropped last unit; milestones of a run's unit that are only partly in the route (a merged key) rely on `mergeUnits` as in `fightData`; no test pins that merge here.
