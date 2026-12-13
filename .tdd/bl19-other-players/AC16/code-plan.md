# AC16 code plan: `routes --match <run>` marks the routes (fights.json catalogue) the run follows

Planned 2026-12-09 by the code-planner. Read-only; no production code written. Tests: `test/unit/query-cli.test.mjs`
(describe `query CLI: routes --match <run> (BL19 AC16)`, lines ~1020-1105). `matchRoutes` is already in
`scripts/lib/routetree.mjs` (AC12, tested in `test/unit/routetree.test.mjs`); it is reused, not changed.

## Current code (facts this plan relies on)

- `scripts/query.mjs` `case 'routes'` (~line 618): first line is `if (!pbRun) { noPb(...); break; }`, then the `--by`
  check, then `routeTree(list.map(r => ({ name, end, units: unitsOf(r) })))`. No `--match` option exists.
- parseArgs (~line 451): `options` has `by` (default `'milestones'`), `route`, `write`, ...; strict, so `--match`
  currently throws and `usage()` exits 1.
- `unitsOf(r)` (~line 509): `milestoneUnits(...)` mapped to `{ key: [...ids].sort().join('+'), tic, end }`, and an
  attempt's incomplete last unit is dropped. Keys are sorted, e.g. `exit+line:12+tag:4`.
- `pickAny(name)` (~line 478): resolves `<player>/<run>` or a bare user run/attempt; errors for an unknown player or run.
- `readFights(dir)` (~line 183): reads `fights.json` or returns null.
- `addRoute` (`scripts/lib/fights.mjs` ~203) stores each route as `{ id, name?, reference, category, units, fights }`,
  with `units` = the keys of `unitsOf(r)` as they were at propose time (raw, not run through `mergeUnits`).
- `routesOf(doc)` (`fights.mjs` ~185) drops `units` (it keeps `id, name, reference, fights`). So the match must read
  `doc.routes` directly, not `routesOf`.
- `routeTree` (`routetree.mjs`) merges units with `mergeUnits` (a `known` set from finished runs). That merge must NOT
  be applied to the match: the catalogue stores raw keys.
- `table(rows, cols)` (~line 86) pads each column to its widest cell; header and cells align by position.

## Design decision to confirm (see Choices): what the match is run against

The approved design (fights.json catalogue) and the RED tests disagree. Feature plan AC16 and AC12 and the tests
(M1, M2, and line ~1073) say the routes are the `routeTree` routes built from the user's runs (including
attempts-only routes). This plan follows the approved design: the catalogue. Consequences in the tests are listed under
Risks and Order step 3.

## Changes

1. `scripts/query.mjs` parseArgs options: add `match: { type: 'string' }` (no default). Update the usage text
   (line ~75-78): `routes [--match <run>]`.

2. `scripts/query.mjs` `case 'routes'`: a new branch at the top, before the `!pbRun` guard:
   ```
   if (o.match !== undefined) { ... break; }
   ```
   Inside, in order:
   - `if (o.by === 'regions') fail('routes --match takes the milestone routes only: drop --by regions');`
     (the `--by` default is `milestones`, so only an explicit `regions` triggers it).
   - `const r = pickAny(o.match);` (player error and unknown-run messages come from `pickAny`, exit 1).
   - `const keys = unitsOf(r).map(u => u.key);` (raw keys, no `mergeUnits`).
   - `const doc = readFights(dir) ?? fail(\`no fights.json for ${mapPath}: make one with node scripts/query.mjs ${mapPath} fights --propose --write\`);`
   - `const cands = (doc.routes ?? []).filter(x => (x.cat ?? 'm') === o.cat && Array.isArray(x.units))`
     (a route written without `units` is left out; the text says how many were left out).
   - `const res = matchRoutes(cands.map(x => ({ id: x.id, name: x.name ?? x.id, units: x.units })), keys);`
     `matchRoutes` is imported from `./lib/routetree.mjs` (add it to the existing import at line 65).
   - Each entry gets `differs` = `match ? null : { at, routeUnit, runUnit }` (the `matchRoutes` fields, renamed; `at`
     is `null` when matched). Do NOT copy `res.none` into the JSON (no `matchNone` key).
   - JSON: `out({ run: r.name, units: keys, routes: entries.map(e => ({ id, name, units, match, differs })) }, ...)`.
     Use the existing `out(obj, rows, cols, text)` helper so `--json` and text share one code path.
   - Text: a head line `${r.name}: ${keys.length} units` and, when `res.none`, the line `no route matches ${r.name}`.
     Then `table` with columns `route` (name), `units` (lbl-formatted, as the listing does), `match` (`yes` or `-`),
     `differs` (`at <n>: <route unit or -> vs <run unit or ->` or empty). When some candidates had no `units`, a
     note line says how many were skipped.

3. `scripts/query.mjs` `case 'routes'` without `--match`: NO change. The whole existing body stays as is, after the new
   branch. `none` keeps meaning the early-reset list.

4. `scripts/lib/routetree.mjs`: NO change. (`matchRoutes` already returns `{ routes, none }`.)

5. `CHANGELOG.md` and `docs/backlog.html`: done by the implementer at the end of AC16 (per the project rules), not in
   the code steps.

## Minimal

- Only the `routes` case, the option, and the import. No `routeTree` change, no `fights.mjs` change, no `matchNone`.
- Not in this AC: `--owner` with `--match` (the `OWNER_COMMANDS` gate already allows `routes`; with `--match` the run is
  qualified by `pickAny`, so `--owner` is ignored; reject it with a usage error only if the user asks), the regions
  variant, and per-route finished/attempt counts in the match table.

## Risks

- Existing `routes` output and JSON: unchanged, because the new branch returns before anything else runs and the
  default path is untouched. M9 (the GREEN guard) covers it.
- The `none` key: the match answer never writes `none`; `res.none` stays internal. Only the text uses it.
- Raw keys vs merged keys: the catalogue is raw, so the run's units must be raw too. Using `routeTree`'s merged units
  would make a run with split milestones miss its catalogue route. Plan: raw.
- `pickAny` before the catalogue read: an unknown player fails first (M6 expects exit 1 with `no player nobody on this map`).
- Catalogue routes without `units` (written before `units` existed): skipped and counted, not matched as empty.
- Test M1/M2 rows: they look up the row by `tag:4` and read the `match` column from a header matching
  `/^route\s+finished\b/`. The catalogue table has no `finished` column, so these tests must change (Order step 3).
- Test at line ~1073 (`st04m601` expects `differs { at: 0, routeUnit: 'tag:3', runUnit: null }`): under the catalogue,
  `st04m601` (units `['tag:3']`) against `record` (`['tag:3','exit+line:12+tag:4']`) gives `at: 1`,
  `routeUnit: 'exit+line:12+tag:4'`, `runUnit: null`. The `tag:3` attempts-only route it expects is not in fights.json
  (fixture: `attempts-only` is `['tag:3','tag:4']`, which gives `at: 1`, `routeUnit: 'tag:4'`). This test is wrong under the
  approved design (see Choices).
- Test M2 (`someplayer/st04m602` yes on `record`) depends on `unitsOf` merging the player's tag 4 and exit into
  `exit+line:12+tag:4` (within 70 tics). The test comment says so; verify in the first run of step 3.
- The `--by` check: `o.by` defaults to `milestones`, so the regions check must test `=== 'regions'`, not `!== 'milestones'`.

## Order (run after each step)

1. Option and usage: add `match` to parseArgs, update usage text. Run
   `node --test test/unit/query-cli.test.mjs`. Turns GREEN: `routes --match with --by regions is a usage error`
   (the branch fails before reading any run). M9 stays GREEN.
2. The match branch (steps 2 and the import): `routes --match someplayer/st04m602 --cat m --json` gives per-route
   `match`/`differs`, no `matchNone`. Turns GREEN after the test edits in step 3. Before editing tests, check:
   `routes --match nobody/st04m602` (exit 1, `no player nobody on this map`), `routes --match st04m602 --json`
   (record match true), and the no-PB case (`strg04m/analysis/pb.json` removed: no PB note, match column present).
   Turns GREEN: the bare-name test, `nobody` error, the no-PB test (`routes --match with no user PB still matches`),
   `routes --match someplayer/st04m603` `differs` (at 1, `exit+line:12+tag:4` vs `exit+line:12`) and no `matchNone`.
3. Test edits, which the implementer makes only after the user approves (they contradict the approved design):
   - M1/M2 text: the match table has no `finished` column; change `matchColumn` to find the header by `route` and `match`
     (and the row by the route name, e.g. `record`), not by `tag:4` and `finished`.
   - Line ~1073 (`st04m601`): expect `differs` `{ at: 1, routeUnit: 'exit+line:12+tag:4', runUnit: null }` on the `record`
     route (first candidate), or whatever the catalogue gives. Confirm the value after step 2.
   - Confirm the `record` row is `routes[0]` in JSON (catalogue order is fights.json order; the test assumes it).
4. Full check: `npm test`; `npm run test:integration` (the STRG fixtures do not touch the real map); confirm
   `routes --cat m --json` output (no `--match`) is byte-identical to before (diff with `git stash` output on the fixture).

## Choices for the user to weigh in on

1. Which routes the match is against: the approved catalogue (fights.json `units`, this plan), or the `routeTree`
   routes built from runs (feature plan AC12/AC16 and the current tests, which include attempts-only routes). The
   catalogue cannot match an attempts-only route that has no fights.json entry (for example `st04m601`), so those rows
   show no match. Decide before step 3.
2. The table rows: catalogue routes (this plan: route, units, match, differs; no finished/attempts columns) or the
   `routeTree` rows with a match column (keeps `finished`, `attempts`, `best`, which needs the match against
   `routeTree` routes, i.e. choice 1 the other way).
3. `--owner` with `--match`: ignore (plan) or usage error.
