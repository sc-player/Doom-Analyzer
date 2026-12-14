# AC5 test plan: `routes deaths` de-duplicated total

## Decisions
- Interface: `routeDeathsTotal(routes, runs, attempts)` exported from `scripts/lib/routedeaths.mjs` (same inputs as `routeDeaths`; `routeDeaths`
  keeps returning the array, so no existing test changes). Returns `{ finished, attempts, finishRate, deaths, resets }`.
- The total covers the routes it is given (so `--route R` gives that route's total, `--cat` the category's routes). A finished run counts once
  if it follows at least one listed route; an attempt counts once if it is on at least one listed route (uses AC4 `attemptsByRoute`).
  Attempts on no listed route and runs on none are not in the total. finishRate = finished / (finished + attempts), null when 0.
  deaths = attempts with cause 'death'; resets = attempts - deaths.
- JSON: `{ routes: [...], total: {...} }` (key `total`, same field names as a row without id/route/top*). CSV: unchanged (rows only, no total row).
  Text: a row `total` in the same table (columns aligned, id empty, topRegion/topKiller `-`), then a note line
  `note: route rows are not additive: an attempt on several routes is in each row and once in the total`. Empty catalogue note: JSON keeps
  `{ note, routes: [] }` (no `total`).

## Cases
### test/unit/routedeaths.test.mjs (new tests; import `routeDeathsTotal` via `await import` inside the test so the file's other tests still run)
Shared fixture (R1 [a,b+exit], R2 [a,c] unfinished, R3 [z]; runs f1,f2 on R1, f3 [a,c+exit] on none; attempts A1,A2,A4 [a], A3 [a,c], A5 []).
| name | assertion |
|---|---|
| the total counts each attempt once though it is on several routes | total.attempts 4 (A1,A2,A3,A4; row sum 3+4 = 7), total.deaths 3, total.resets 1 |
| the total counts each finished run once | total.finished 2 (f3 follows no route and is left out); finishRate 2/6 within 1e-9 |
| a finished run that follows two routes counts once | two routes with identical units [a,b+exit] (ids x, y), one run: rows finished 1 and 1, total.finished 1 |
| a route list of one route gives that route's numbers | routeDeathsTotal([R1], ...) equals row R1 (finished 2, attempts 3, deaths 2, resets 1, rate 0.4) |
| nothing followed gives zeros and a null rate | routes [R3], runs/attempts of R1: {finished 0, attempts 0, finishRate null, deaths 0, resets 0}; routes with no usable units (noUnits) likewise |
Expected RED: `routeDeathsTotal is not a function`.

### test/unit/query-routes-deaths.test.mjs (CLI, existing `fixture(t)`)
Hand numbers, user fixture: finished 1 (st04m602 on `record`), attempts on a route: 611 (death), 612 (death), 613 (reset) = 3 (601 no unit, 614 no trace);
rows add up to 2 + 3 = 5. Total: finished 1, attempts 3, deaths 2, resets 1, finishRate 1/4.
| name | assertion |
|---|---|
| --json has a total counting each attempt once | `d.total` = {finished 1, attempts 3, deaths 2, resets 1}, finishRate 0.25; `d.routes` unchanged (attempts 2 and 3) |
| text prints a total row and the not-additive note | a line matching `^total\s+.*\b25%` ... with finished 1, attempts 3, deaths 2, resets 1; the line after the table contains `not additive`; the existing header text `an attempt counts on every route its units so far match` stays |
| --csv has no total row | lines.length still 3, header unchanged (existing test already guards; add an explicit `!/total/` check) |
| --route limits the total to that route | `--route record --json`: total {finished 1, attempts 2, deaths 1, resets 1}, rate 1/3 (611 death, 613 reset) |
| --owner total is the player's | `--owner someplayer --json`: total {finished 1, attempts 1, deaths 1, resets 0}, rate 0.5 (602 on record; 603 follows no catalogue route; 604 on attempts-only) |
| no catalogue keeps the note JSON without a total | existing no-catalogue tests unchanged; add `assert.equal(d.total, undefined)` to the JSON variant if one exists, else a new JSON check: `{ note, routes: [] }` |
Expected RED: `d.total` undefined (assertion: expected an object); text has no `total` line.

## Existing tests changed
None expected. `query-routes-deaths` `HEADER` (csv) and the `rowsOf` helper (reads `.routes`) stay; AC12 later wraps JSON as `rows` and keeps `total`.
Text assertions on exact output? Existing ones use `includes`/regex on cells, so the added total row does not break them; `expectUser`
reads JSON only.

## Files
Extend test/unit/routedeaths.test.mjs and test/unit/query-routes-deaths.test.mjs. No helpers.

## Interfaces assumed
- AC4: `attemptsByRoute` (routetree.mjs), used by `routeDeathsTotal`.
- `routeDeathsTotal(routes, runs, attempts) -> { finished, attempts, finishRate, deaths, resets }`.
- CLI: JSON key `total` beside `routes`; text row label `total`; note contains the words `not additive`.
