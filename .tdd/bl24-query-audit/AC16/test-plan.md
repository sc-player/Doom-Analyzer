# AC16 test plan: F4, `stats groups` is one row per run and group

## Decisions (final names, AC18 will not rename them)
1. `stats groups` JSON `{ rows }` (no extras), CSV the same rows. One row per run AND per configured group (dense, groups in
   `regionGroups` order, runs in today's order = fastest first):
   `{ run, time, timeTics, group, firstTic, tics }`.
   - `run`, `time` (display string, already there today, stays), `timeTics` (new: the run's time in tics, same name as `map runs` / herding's `runs`).
   - `group` = the group name (a value, no longer an object key).
   - `firstTic` = tic of the first entry into the group (was `first`; ends in Tic = a position; same name as `stats pickups` `firstTic`).
   - `tics` = total tics in the group over all its spans (duration; keeps the name `tics` that `run route` / `run groups` / visits already use. AC18: `tics`
     is already the duration name everywhere, leave it).
   - A group the run never entered: row present, `firstTic: null`, `tics: 0` (CSV: empty cell, `0`). Dense, so a consumer never has to guess a missing row;
     the text keeps `-` for both.
2. CSV header: `run,time,timeTics,group,firstTic,tics` (long form; before: the wide display columns `outside in,outside time,...`). The text table
   (one line per run, a pair of columns per group) is unchanged and must be byte-identical.
3. `run groups <run>` rows: `{ group, enter, leave, tics }` becomes `{ group, enterTic, leaveTic, tics }` (final names; `enter`/`leave` are positions).
   Its CSV stays the display rows (`group,enter,leave,time` as text); not changed.
4. New pure helper `groupTotals(spans, groups)` in `scripts/lib/groups.mjs` (the sum over spans moves out of query.mjs so it can be unit tested);
   `groupSpans` keeps `{group, enter, leave, tics}` (lib internal, AC18 may rename; the query maps to `enterTic/leaveTic`).

## Cases
### test/unit/groups.test.mjs (extend; existing `visits`/`groups` consts)
| test | action | assertion (hand-checked from the spans listed in the existing test: outside 0-100 and 150-180; ground floor 0-180; building 100-150 and 180-200) |
|---|---|---|
| `groupTotals sums every span of a group and gives the first entry` | `groupTotals(groupSpans(visits, groups), groups)` | `[{group:'outside',firstTic:0,tics:130},{group:'building',firstTic:100,tics:70},{group:'ground floor',firstTic:0,tics:180}]` (groups order, not time order) |
| `groupTotals gives firstTic null and tics 0 for a group never entered` | `groupTotals([], groups)` and spans of only the outside group | every group `{group, firstTic:null, tics:0}`; with the outside spans only: building and ground floor null/0 |
| `groupTotals with no groups is empty` | `groupTotals(spans, [])` | `[]` |

### test/unit/query-cli.test.mjs
| test | setup | action | assertion |
|---|---|---|---|
| `stats groups --json is one row per run and group` (replaces the `r239.groups.building` asserts in the BL20 test at l.240-256) | `setup`, `withRegions`, `regionGroups` (outside=[yard], building=[hall,exit]) | `stats groups --cat m --json` | `assertShape(out, {gone:['groups']})`; rows deepEqual (hand-checked from the current output): 189 `time '0:02.86', timeTics 100`: outside `0,20`, building `20,81`; 300 `'0:03.14', 110`: `0,25`, `25,86`; 239 `'0:03.43', 120`: `0,30`, `30,91`; row order run by run, outside before building; each row's keys sorted = `['firstTic','group','run','time','timeTics','tics']`; no row has a `groups` key |
| `stats groups --csv is the same rows in long form` | same | `--csv` | stdout lines equal `run,time,timeTics,group,firstTic,tics` then the 6 rows `strg04m-00189,0:02.86,100,outside,0,20` ... `strg04m-00239,0:03.43,120,building,30,91`; `parseCsv` gives 6 rows, `group` values only outside/building |
| `stats groups text is unchanged` | same | no flag | stdout equals exactly the current text (header `run            time     outside in  outside time  building in  building time`, 3 rows `strg04m-00189  0:02.86  0:00.00     0.57          0:00.57      2.31`, `...00300 ... 0.71 ... 0:00.71 2.46`, `...00239 ... 0.86 ... 0:00.86 2.60`, trailing newline); golden string copied from the pre-change run |
| `stats groups: a group a run never enters is a row with firstTic null and tics 0, text shows -` | add a third group `nowhere: []` to region-map.json `regionGroups` | `--json`, text | 9 rows; the 3 `nowhere` rows `firstTic null, tics 0`; text row cells `-` and `-` for `nowhere in`/`nowhere time` |
| `run groups --json rows are group, enterTic, leaveTic, tics` (edit of the l.246 deepEqual) | `withRegions` + groups | `run groups 239 --json` | `[{group:'outside',enterTic:0,leaveTic:30,tics:30},{group:'building',enterTic:30,leaveTic:121,tics:91}]`; text regex `^building\s+0:00\.86\s+0:03\.46\s+2\.60` unchanged |

## Existing tests that change
| file / test | change |
|---|---|
| query-cli l.240 `groups <run>...` | run groups deepEqual to `enterTic/leaveTic`; the `r239.groups.*` asserts replaced by the two row asserts above (rows `run==='strg04m-00239' && group==='building'` equals `{firstTic:30,tics:91}`) |
| query-cli l.1025 `groups --owner someplayer` | no change (`runNames(rows)` reads string values: `run` still a value) |
| query-cli l.1230 `groups someplayer/st04m603` | `data[0].enter` -> `enterTic`, `.leave` -> `leaveTic`; `tics === leaveTic - enterTic` |
| query-cli l.2447 shape `stats groups` (query-stats-json-shape comment says checked there) | key check becomes `['firstTic','group','run','time','timeTics','tics']`; `assertShape(out, {gone:['groups']})` |
| query-cli l.2580 `run groups` shape | add `Object.keys(rows[0]).sort() = ['enterTic','group','leaveTic','tics']` |
| query-cli l.682 STATS / l.772 / l.2074 describe (usage errors, --owner) | no change (only parse JSON / status) |
| integration, slow, query-attempts-as-runs, query-groups.test.mjs (command table only), herding.test.mjs | no reads of groups JSON: no change |

## Expected RED
- groupTotals tests: `groupTotals is not a function` (import is `undefined`: SyntaxError for a missing named export under ESM, whole file fails: put the three tests in a new `describe` and import with `import * as G` and call `G.groupTotals`, so only these three fail with `TypeError: G.groupTotals is not a function`, the existing groupSpans tests stay green).
- stats groups JSON: `expected 'groups' key absent`: deepEqual diff, rows are 3 objects with `groups` instead of 6 rows. CSV: header `run,time,outside in,...` vs `run,time,timeTics,group,firstTic,tics`. never-enters: rows 3 not 9.
- run groups: keys `enter`/`leave` vs `enterTic`/`leaveTic`.
- Text golden test passes already (pin, not RED).

## Interfaces assumed
`groupTotals(spans, groups) -> [{group, firstTic|null, tics}]` (scripts/lib/groups.mjs, groups order, dense); CLI output names above. No new flags.

## Ambiguities
- `tics` kept lowercase as the duration name; if AC18 insists on a `...Tics` suffix it renames `tics` everywhere in one pass (not a groups matter).
- Dense rows (null/0) chosen over sparse; one line to flip if the user prefers sparse.
