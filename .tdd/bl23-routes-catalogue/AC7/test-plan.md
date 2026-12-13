# AC7 test plan: `pickRoute(routes, id)` selects any catalogue route

File: `test/unit/routecatalogue.test.mjs`, new `describe('pickRoute (BL23 AC7)', ...)` using the namespace import
(`catalogue.pickRoute`), so a missing export fails each test with "catalogue.pickRoute is not a function" instead of breaking
the file. Pure unit tests; no CLI.

## Contract
`pickRoute(routes, id)`: routes = `catalogueRoutes(...)` output (objects with at least `id`, `name`, `cat`, `finished`).
- `id` undefined or null: returns `null` (the caller keeps its PB-route default). Nothing else is checked.
- Else resolve in this order, first hit wins, returning the route object itself (same reference, input not changed):
  1. exact `id`;
  2. exact `name` (case-sensitive), only when exactly one route has that name;
  3. unique `id` prefix, only when `id` has 3 or more characters. Names are never prefix-matched.
- No match: throws `Error` with message `no route <id> in fights.json (routes: <list>)`, `<list>` = every route in the given
  order as `<id>` or `<id> (<name>)` when `name !== id`, joined by `, `; `none` when `routes` is empty. This equals today's
  `run outline --route` message when no route has a distinct name.
- Several matches in step 2 or 3: throws `Error` `route <id> is ambiguous: <list>` with `<list>` the matching routes in the same
  `<id>` / `<id> (<name>)` format.
- No category filter and no `finished` filter: an unfinished route and a route of another category are picked like any other.
- An empty string is an id (unknown), not "no id".

## Fixture (in the describe)
```
const R = (id, cat, finished, name) => ({ id, cat, finished, name: name ?? id, units: ['a'], furthest: 'a', owners: [], fights: [] });
const routes = [R('a1b2c3d4','m',true), R('a1ffee00','m',false,'chaingun first'), R('record','m',true), R('record2','m',true), R('0b0b0b0b','o',false,'skips key')];
```
deepFreeze the array and its routes before calls (input not changed).

## Cases
| # | name | action | assertion |
|---|------|--------|-----------|
| 1 | returns a finished route by its exact id | `pickRoute(routes,'a1b2c3d4')` | `strictEqual` to `routes[0]` |
| 2 | returns an unfinished route | `pickRoute(routes,'a1ffee00')` | `strictEqual` to `routes[1]`; `.finished === false` |
| 3 | returns a route of another category | `pickRoute(routes,'0b0b0b0b')` | `strictEqual` to `routes[4]` (cat 'o') |
| 4 | no id returns null | `pickRoute(routes, undefined)`, `(routes, null)`, `([], undefined)` | all `null` |
| 5 | an unknown id throws listing the ids with names beside them | `pickRoute(routes,'nope')` | throws Error, message exactly `no route nope in fights.json (routes: a1b2c3d4, a1ffee00 (chaingun first), record, record2, 0b0b0b0b (skips key))` |
| 6 | an unknown id with no routes says none | `pickRoute([],'nope')` | message exactly `no route nope in fights.json (routes: none)` |
| 7 | an exact id wins over a longer id sharing its start | `pickRoute(routes,'record')` | `routes[2]` (not ambiguous with `record2`) |
| 8 | a unique id prefix of 3 or more characters picks the route | `'a1b'`, `'a1f'`, `'record2'` | `routes[0]`, `routes[1]`, `routes[3]` |
| 9 | an ambiguous prefix throws naming the candidates | `pickRoute(routes2,'abc')` with routes2 = `[R('abc12345'), R('abc99999')]` | message exactly `route abc is ambiguous: abc12345, abc99999` |
| 10 | a prefix under 3 characters is not matched | `pickRoute(routes,'a1')` and `'re'` | throws the unknown-id message (not ambiguous, not a route) |
| 11 | a route is picked by its name | `pickRoute(routes,'chaingun first')` and `'skips key'` | `routes[1]`, `routes[4]` |
| 12 | a name is not prefix-matched and is case-sensitive | `'chaingun'`, `'Chaingun first'` | both throw unknown-id |
| 13 | a name shared by two routes is ambiguous | routes3 = `[R('id000001','m',true,'twin'), R('id000002','o',false,'twin')]`, `pickRoute(routes3,'twin')` | message exactly `route twin is ambiguous: id000001 (twin), id000002 (twin)`; each id still picks its route |
| 14 | an id beats another route's name | routes4 = `[R('xyz00001','m',true,'abc'), R('abc','m',true)]`, `pickRoute(routes4,'abc')` | `routes4[1]` (id match first) |
| 15 | an empty string is an unknown id, not "no id" | `pickRoute(routes,'')` | throws (message starts `no route  in fights.json`); does not return null |
| 16 | pickRoute does not change its input | frozen input, any pick | no TypeError from mutation; same `routes` content afterwards (`deepEqual` to a structuredClone taken before) |


## Expected RED
Every test: `TypeError: catalogue.pickRoute is not a function` (export missing). Tests expecting a throw use
`assert.throws(fn, { message: ... })`, which fails because the TypeError message differs; tests expecting a return value
or null fail by the TypeError itself. No test passes today, none fails for an unrelated reason.

## Files
- Extend `test/unit/routecatalogue.test.mjs` (append the describe; the `import * as catalogue` is already there).
- No helpers.

## CLI wiring (where `--route` exists today)
`--route` is already parsed (query.mjs `parseArgs`: `route: { type: 'string' }`) and read by `run outline` (exact id over
`routesOf(doc)`) and `routes fights --propose`. Moving them onto `pickRoute` belongs to AC11, AC12 and AC15, which consume the
selector; AC7 does not change query.mjs. One pinning CLI test is added in `test/unit/query-routes-list.test.mjs` (see AC8 plan,
test W1): `run outline st04m602 --route nope` fails listing the ids. It passes today and must keep the same text when
`outline` is later switched to `pickRoute` (hand routes have name equal to id).

## Interfaces assumed
`export function pickRoute(routes, id)` in `scripts/lib/routecatalogue.mjs`; returns a route object, `null`, or throws `Error`
(message formats above).

## Existing tests needing deliberate updates
None.

## Ambiguities
- 3-character minimum for prefixes and the name matching come from the request ("if you judge it safe"); an id prefix of a
  route that is also a full name of another route resolves to the name in step 2 (names before prefixes).
- Whether `--route ''` should mean "no id": planned as unknown id.
