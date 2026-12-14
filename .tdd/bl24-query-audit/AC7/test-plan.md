# BL24 AC7 test plan: `--by` leaves `routes list`

After AC6 (`routes regions` exists and the moved tests use it). AC7: `routes list` takes no `--by`, whatever the value or form;
the error is `routes list takes no --by: use routes regions` (then the usage text, exit 1, stdout empty). `--by` is then taken only
by `run compare`.

## Cases (all in `test/unit/query-cli.test.mjs` unless noted; helpers as in AC6)

| # | name | setup | action | assertion |
|---|------|-------|--------|-----------|
| A1 | routes list --by regions is a usage error pointing at routes regions | setup + withRegions | `routes list --by regions --cat m` | exit 1; stdout ''; stderr starts `routes list takes no --by: use routes regions`; stderr contains `usage: node scripts/query.mjs` |
| A2 | routes list refuses --by in every form and value | setup | `routes list --by milestones`, `routes list --by=regions`, `routes list --by sectors --cat m` | each: exit 1, stdout '', stderr starts `routes list takes no --by: use routes regions` (an invalid value no longer reaches `--by must be`; the explicit default `milestones` is refused too) |
| A3 | routes list --by is refused before any data is read | `withSandbox(t, {})`, no map | `nowad/nomap99 routes list --by regions` | exit 1; stderr starts `routes list takes no --by`; not `no map data` |
| A4 | routes list --match with --by gives the same --by error (the old `drop --by regions` text is gone) | mapWithOthers | `routes list --match someplayer/st04m602 --by regions --cat m` | exit 1; stderr matches `/routes list takes no --by: use routes regions/`; stderr does not match `/drop --by regions/` |
| A5 | routes list without --by still lists, and run compare still takes --by | setup + withRegions | `routes list --cat m`; `run compare 239 pb --by regions --cat m` | `routes list` stderr has no `takes no --by`; `run compare` exit 0, stdout non-empty (existing compare tests also cover it) |
| A6 | run compare keeps its --by validation | setup + withRegions | `run compare 239 pb --by sectors --cat m` | exit 1; stderr `/--by must be regions or milestones/` (this is M2's moved block, listed here once; do not duplicate) |
| A7 | routes list refuses --all (it only ever belonged to the regions listing) | setup | `routes list --all --cat m` | exit 1; stderr starts `routes list takes no --all`. DECISION NEEDED, see ambiguities; drop A7 if --all stays |

## Moved / updated existing tests (deliberate)

| # | file : line | today | becomes |
|---|-------------|-------|---------|
| U1 | query-cli.test.mjs:1141 `routes --match with --by regions is a usage error` | stderr `/--match[^\n]*--by regions|--by regions[^\n]*--match/` | folded into A4: assert `/routes list takes no --by: use routes regions/`; rename `routes list --match with --by is the takes-no-by usage error` (keep exit 1) |
| U2 | query-options.test.mjs:28 OPTIONS `routes list` | `[...RUNLOAD,'by','all','owner','route','match']` | `[...RUNLOAD,'owner','route','match']` (plus `'all'` removed if A7 is accepted, else `[...RUNLOAD,'all','owner','route','match']`) |
| U3 | query-options.test.mjs:96 VARIANTS `routes list` | `[['cat','by','all','finished','detail','owner'], [...]]` | `[['cat','finished','detail','owner'], ['cat','match','route','finished','detail']]` (add `'all'` to the first only if it stays) |
| U4 | query-options.test.mjs:255 | `msg(['routes','list','--match','x','--by','regions'], /drop --by regions/)` | `/routes list takes no --by: use routes regions/`, with notRe `/drop --by regions/` |
| U5 | query-options.test.mjs:260-266 `a bad value is still its own error` | `routes list --by x --cat m` expects `/--by must be/` | `run compare st04m601 --by x --cat m` expects `/--by must be/` (RUN const is `st04m601`); the sibling `--n` check stays |
| U6 | query-options.test.mjs new case in 'each AC2 example' list (line 190-199) | none | add `[['routes','list','--by','regions'], 'routes','list','by']`; `refuse()` already asserts the `takes no --by` prefix and usage; the `: use routes regions` tail is asserted by A1 |
| U7 | query-route-match.test.mjs:223 `routes list --match still refuses --by regions and --owner` | only status 1 for both | keep both status asserts; add `assert.match(stderr, /routes list takes no --by/)` for the first (needs the helper's result object; use `const r = s.q(...)`) and rename `routes list --match refuses --by and --owner` |
| U8 | query-cli.test.mjs:1432 flat forms | `routes --by regions --cat m` expects `/\blist\b/` | unchanged (group needs a command; the listing now also names `regions`); optionally add `assert.match(r.stderr, /\bregions\b/)` |
| U9 | query-options.test.mjs:236 | `stats fights --by` refused | unchanged |

Moves already made in AC6 (not repeated): query-cli 350, 369, 981, 1384, integration query.test.mjs:98, query-groups, TABLES/OPTIONS for `routes regions`.

## Expected RED

- A1, A2, A3, A4, U6, U1, U7: `routes list --by ...` currently succeeds or fails with other text (exit 0 and a listing, or `--by must be regions or milestones`, or `routes --match takes the milestone routes only: drop --by regions`): fail at `assert.equal(r.code, 1)` (expected 1, got 0) or the stderr-start assert (got `--by must be ...`). A3 currently fails with `no map data`-style text, not `takes no --by` (the OPTIONS check runs first today only for undeclared options, and `by` is declared).
- A2 `=regions`/`milestones` forms: code 0 today.
- U4: current text is `drop --by regions`; the new regex fails.
- U5: passes before AND after (already `run compare --by x` gives the message); it is a moved test, not RED. Same for A5 and A6 (guards, green at once; A6 duplicates M2, so list it once in the file).
- U2/U3: 'routes and stats commands take their declared options' still passes (smaller sets are accepted); the RED is U6 plus the table-based 'refuse' tests are unchanged. The OPTIONS table here is the test copy: it is compared with `scripts/query.mjs` only by key (`'routes list'` present), so U2/U3 do not fail by themselves; A1/A2/U6 carry the RED.
- A7: today `routes list --all` exits 0.

## Interfaces assumed

- Error text exactly `routes list takes no --by: use routes regions` (the existing generic `<key> takes no --<opt>` plus a reason, like `OWNER_REASON`; a `BY_REASON`-style table keyed `'routes list'` works).
- Detection by option token (`parsed.tokens`), not by `o.by`, since `by` keeps its `default: 'milestones'` for `run compare`. So `--by milestones` and `--by=regions` are refused.
- `'by'` removed from `OPTIONS['routes list']`; stays in `OPTIONS['run compare']`; the `--match`+`--by regions` branch in the `routes` case becomes dead and can be removed.

## Ambiguities

- `--all` on `routes list`: it only changes the regions listing (`o.all` is read only in the `--by regions` branch). After AC7 it would be accepted and ignored, which BL24 forbids. A7/U2/U3 assume it is refused with the generic message `routes list takes no --all`; the AC text does not say. Decide before the code plan.
- Should `routes list --by` with no `--cat` also be tested? Not needed: the option check precedes data loading (A3).
