# AC12 test plan: matching a run to the user's routes (pure)

## Cases

Unit tier, `test/unit/routetree.test.mjs`, new describe `matchRoutes (BL19 AC12)`, loading the module the same way as the
existing tests (`const load = () => import('../../scripts/lib/routetree.mjs')`, `const { matchRoutes } = await load()`).
Routes are plain objects `{ units: [key...] }` (only `units` is read; other route fields pass through by reference).

Result shape assumed: `{ routes: [{ route, match, at, routeUnit, runUnit }], none }`, `routes` in input order, `route`
is the input object, `none` is true when no entry has `match: true`.

| Test name | Input (routes / units) | Expected |
|---|---|---|
| a route with the run's exact unit sequence matches, with no position | `[['a','b','c']]` / `['a','b','c']` | match true, at null, routeUnit null, runUnit null, none false |
| a run that differs from a route in the middle does not match, at the first differing unit | `[['a','b','c']]` / `['a','x','c']` | match false, at 1, routeUnit 'b', runUnit 'x' |
| a run that stops short of a route does not match, at the route's next unit | `[['a','b']]` / `['a']` | match false, at 1, routeUnit 'b', runUnit null |
| a run that goes past the end of a route does not match, at the run's extra unit | `[['a']]` / `['a','b']` | match false, at 1, routeUnit null, runUnit 'b' |
| a run that differs from the route's first unit does not match at position 0 | `[['a','b']]` / `['z','b']` | match false, at 0, routeUnit 'a', runUnit 'z' |
| an empty run matches only an empty route | `[[]]` / `[]` → match true; `[['a']]` / `[]` → at 0, routeUnit 'a', runUnit null | both asserted |
| unit keys compare as whole strings (a prefix key or other case is a difference) | `[['a+b']]` / `['a']` → at 0; `[['A']]` / `['a']` → at 0 | match false |
| no route matches: none is true and each route gives its own first difference | `[['a','b'],['a','c']]` / `['a','d']` | both match false; at 1 for both (routeUnit 'b' then 'c', runUnit 'd'); none true |
| a matching route makes none false and the others still report their difference | `[['a','b'],['a','c']]` / `['a','c']` | routes[0] match false, at 1, routeUnit 'b', runUnit 'c'; routes[1] match true; none false |
| route order is kept whichever route matches | `[['z'],['a'],['m']]` / `['a']` | `routes.map(e => e.route)` identical (same objects, same order) to the input |
| an empty route list gives no routes and none | `[]` / `['a']` | routes `[]`, none true |
| matchRoutes does not change its inputs | any non-empty case | routes and units deep-equal a snapshot taken before the call |
| a route routeTree built from a finished run matches that run's units | `routeTree([{ name:'r1', end:'exit', units:[{key:'a',tic:10},{key:'b',tic:20}] }]).routes` / `['a','b']` | the route entry match true, at null |

## Files

- Edit `test/unit/routetree.test.mjs`: add one describe at the end (the existing `routeTree` describe is kept as is).
- Edit `scripts/lib/routetree.mjs` (production, next step, not this plan): add `export function matchRoutes(routes, units)`,
  exact sequence comparison (`routes[i].units.length === units.length && every equal`), first difference by index.
- No helper or fixture needed.

## Existing exports (checked, no duplicate)

- `routetree.mjs` exports only `mergeUnits` and `routeTree`. No match helper is exported.
- Inside `routeTree` (line ~92) there is an unexported `matches` that is a prefix test (attempts on a route),
  not exact equality. `matchRoutes` must not reuse it (different rule); leave it alone in this AC.
- `query.mjs` imports only `routeTree`; the `routes --match` option is AC14, not here.

## Expected RED

- Every test in the describe: `matchRoutes is not a function` (the export does not exist yet, as with AC1's
  `splitOwner is not a function`). The integration-style case fails the same way.
- Expected GREEN guard: the 8 existing `routeTree` tests stay GREEN (run `npm test` after GREEN).
- No test is expected to pass before the code exists; if one does, the plan is wrong.

## Interfaces assumed

- `matchRoutes(routes, units) -> { routes: [{ route, match, at, routeUnit, runUnit }], none }`
  - `routes`: array of objects with `units: string[]` (as `routeTree(...).routes` gives them).
  - `units`: string[] (the run's unit keys in order).
  - `match` true only for an identical sequence; then `at`, `routeUnit`, `runUnit` are null.
  - otherwise `at` is the first differing index; `routeUnit` is `route.units[at]` or null past the route's end;
    `runUnit` is `units[at]` or null past the run's end.
  - `none` is true when no entry matches (also for an empty route list).
  - Pure: no I/O, inputs not mutated.

## Commands

- `node --test test/unit/routetree.test.mjs`
- `npm test`

## Choices for the user

- Return shape: this plan wraps the list in `{ routes, none }` and returns the input route object as `route`. An
  alternative is a bare array plus a separate `none`; the query output (AC14) follows whichever is chosen.
- Whether `at` is `null` on a match (plan: yes) or the route length.
