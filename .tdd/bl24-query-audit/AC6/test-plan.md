# BL24 AC6 test plan: `routes regions [--all] [--owner p]`

`routes regions` prints what `routes list --by regions` prints today (same text, same JSON, same needs-regions rule). AC6 only
ADDS the command; `routes list --by regions` still works after AC6 (it is removed in AC7), so AC6 keeps `routes list`'s
OPTIONS entry as it is (still has `by`, `all`).

## Cases

Files: `test/unit/query-cli.test.mjs` (helpers `setup`, `withRegions`, `cli`, `json` already there; fixture = 3 finished
UV-Max runs, region route yard > hall > exit, best 100 tics), `test/unit/query-options.test.mjs`, `test/unit/query-groups.test.mjs`,
`test/integration/query.test.mjs`.

New tests (query-cli.test.mjs, in the 'routes group' describe at ~line 1371):

| # | name | setup | action | assertion |
|---|------|-------|--------|-----------|
| N1 | routes regions prints the region routes in text: header, row, best and sum of best | setup + withRegions | `strg/strg04 routes regions --cat m` | exit 0; stdout matches `/1 region routes over 3 runs \(named regions only; --all for every region\); full routes in --json/`, `/route 1/`, `/strg04m-00189/`, and the row has best and sum of best `2.86` twice (`/route 1\s+3\s+2\.86\s+2\.86\s+strg04m-00189/`) |
| N2 | routes regions --all says every region | same | `routes regions --all --cat m` | exit 0; stdout matches `/1 region routes over 3 runs \(every region\)/` |
| N3 | routes regions --csv prints the route rows | same | `routes regions --cat m --csv` | exit 0; first line `route,runs,best,sumOfBest,fastest,members` (check `toCsv` header form in the existing csv tests; assert with the same pattern they use) |
| N4 | routes regions needs regions | setup, NO withRegions | `routes regions --cat m` | exit 1; stderr `/no regions for this map/` (this is the moved half of M2) |
| N5 | routes regions refuses options it does not take, with the usage text | setup | `routes regions --match x`, `--route r`, `--by regions`, `--n 3` (one run each) | exit 1, stdout '', stderr starts `routes regions takes no --<opt>` and contains `usage: node scripts/query.mjs` |
| N6 | routes list no longer lists its sibling: `routes` with no command names regions | setup | `routes` | exit 1; stderr `needs a command` line lists `regions` (done by the groups-table test G1, no separate test) |

Moved tests (deliberate updates; the old command `routes list --by regions` still exists in AC6, so these are moved now and
must stay green after AC7):

| # | file : line | today | becomes |
|---|-------------|-------|---------|
| M1 | query-cli.test.mjs:350 `routes --by regions groups runs by region route with best time and sum of best` | `['routes','list','--by','regions','--cat','m','--json']` | `['routes','regions','--cat','m','--json']`; rename `routes regions groups runs by region route ...`; same assertions |
| M2 | query-cli.test.mjs:369 `route, routes --by regions and deaths need regions...` | case `['routes','list','--by','regions']` in the no-regions loop; last block `routes list --by sectors` expecting `/--by must be regions or milestones/` | loop case becomes `['routes','regions']`; last block becomes `['run','compare','239','pb','--by','sectors','--cat','m']` with the same `/--by must be regions or milestones/` (that check lives in `compare`; after AC7 `routes list` no longer reaches it). Rename `route, routes regions and deaths need regions; ...; run compare --by takes regions or milestones` |
| M3 | query-cli.test.mjs:981 `routes --by regions --owner someplayer names fastest, members...` | `routes list --owner someplayer --cat m --by regions --json` | `routes regions --owner someplayer --cat m --json`; rename; same assertions |
| M5 | query-cli.test.mjs:1384 `routes list --by regions prints the region routes ...` (BL22 AC2) | `routes list --by regions` twice | `routes regions` twice (text exit 0 + json deepEqual); rename `routes regions prints ...`. N1 then covers the text content; M5 keeps its json assertions |
| M6 | integration/query.test.mjs:98 | `q(['routes','list','--by','regions','--cat','m'])` | `q(['routes','regions','--cat','m'])` (same asserts: best 12955, sumOfBest <= best) |
| M9 | query-groups.test.mjs:16 TABLES.routes and :74 accepted-owner list | `['list','fights','build','deaths']` | add `'regions'`; add `['routes','regions']` to the `--owner` accepted list (line 74) |
| M10 | query-options.test.mjs:56 TABLES.routes and :20-53 OPTIONS | no `routes regions` | TABLES.routes gains `'regions'`; OPTIONS gains `'routes regions': [...RUNLOAD, 'all', 'owner']`; `routes list` entry unchanged in AC6 |

query-options.test.mjs auto-coverage after M10 (no new test bodies needed): 'routes and stats commands take their declared options'
(accepts `--cat m --finished --detail --all --owner p` on routes regions: ARG has all of them; `all` is in BOOLEANS), 'refuse an
undeclared option' (`--n 3`), 'the table covers every GROUPS command' (SRC must hold `'routes regions'`), '--owner accepted exactly where
declared' (routes regions takes it), 'bad --owner name' loop, 'json and csv taken by every command'.
query-groups.test.mjs auto-coverage: every pair known, 'needs a command' line lists exactly TABLES.routes (so GROUPS.routes must
hold `regions`), usage text includes `routes regions`.

Unchanged in AC6 (still pass): query-cli 1141, query-options 255 and 264, query-route-match 223, 1432 (`routes --by regions` flat form: group
needs a command; it still matches `/\blist\b/`). These move in AC7.

## Expected RED (before the code)

- N1-N5, M1, M3, M5, M6: `routes regions` is `unknown command: routes regions (routes commands: list, fights, build, deaths)`, exit 1. N1/N2/N3/M1/M3/M5/M6 fail at `assert.equal(code, 0)` (expected 0, got 1) or JSON.parse of empty stdout. N4 fails because stderr is `unknown command...` not `/no regions for this map/`. N5 fails because stderr starts `unknown command`, not `routes regions takes no --match`.
- M2: first loop case fails on the stderr match (`unknown command` vs `no regions for this map`); the `run compare --by sectors` part already passes.
- M9: 'every (group, command) is known' fails at `unknown command` for `routes regions`; 'needs a command' list differs by `regions`; usage text lacks `routes regions`; the `--owner` accepted test fails (`unknown command`).
- M10: 'routes and stats commands take their declared options', 'refuse an undeclared option', '--owner accepted exactly where declared' fail on `unknown command` (accept() only forbids `takes no --`, so use of an unknown command... accept would PASS for `unknown command`; the failing ones are 'refuse' (stderr starts with `unknown command`, not `routes regions takes no --n`), 'the table covers every GROUPS command' (SRC lacks `'routes regions'`), and '--owner is refused on every command without it' ... passes) . Net RED here: 'refuse an undeclared option', 'table covers every GROUPS command', 'bad --owner name' (expects `--owner: a player name` but gets unknown command).
- Nothing in this plan passes already for an unrelated reason except where noted.

## Interfaces assumed

- CLI: `query.mjs <map> routes regions [--all] [--owner <p>] [--cat c] [--finished] [--detail] [--json|--csv]`.
- Output text and JSON (`{routes:[{regions,runs,best,sumOfBest,...}], blocks:[...]}`) identical to today's `routes list --by regions`; CSV columns `route,runs,best,sumOfBest,fastest,members`.
- `GROUPS.routes.regions` (internal name free, e.g. `routes-regions`), a USAGE line containing `routes regions`, `OPTIONS['routes regions'] = [...RUNLOAD, 'all', 'owner']`. `OWNER_REASON` not needed (owner is taken).
- No-PB behaviour of `routes regions` is not tested (see ambiguities).

## Ambiguities

- Today the shared `routes` case runs the "no PB: print a note, exit 0" check before `--by regions`, but lets a user with runs and a catalogue pass without a PB (then `regionRouteGroups(runs, pbRun.name)` would throw on a null `pbRun`). `routes regions` should say `noPb` whenever there is no PB; not tested here, flagged for the code planner.
- `noPb` label text for the new command (`routes` vs `routes regions`): untested.
