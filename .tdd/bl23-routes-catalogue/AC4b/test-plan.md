# AC4b test plan: autoNames(routes, { milestoneName, regionOf })

Tier: unit. File: `test/unit/routecatalogue.test.mjs` (append `describe('autoNames (BL23 AC4b)', ...)`, `catalogue.` namespace calls).

## Interface (fixed)
```
autoNames(routes, { milestoneName, regionOf } = {}) -> Map<id, name>
```
- `routes`: catalogue routes as `catalogueRoutes` returns them, at least `{ id, cat, units: [key], finished, name?, autoName?, hasName? }`.
  Mixed categories allowed: each category is named on its own (names unique within a category, equal names across categories are fine).
- `milestoneName(key) -> string | undefined`: the readable name of one unit key (merged keys `'a+b'` are passed whole). Optional.
  `regionOf(key) -> string | undefined`: the region the unit is in, used when `milestoneName` gives nothing. Optional.
  The label of a unit = `milestoneName(key) ?? regionOf(key) ?? key`.
- Result: a Map with an entry for every route that is allowed a new name: a route with no name, or with `autoName: true`
  (recomputed even when it has a stale auto name). A route with a name and no `autoName` (typed by the user) gets NO entry
  (the caller keeps its name); its name still counts for the uniqueness of the others in its category.
- Names: non-empty strings; unique within a category (also against typed names); deterministic: the same routes give the same
  names, whatever the input order (ties broken by `id`); no counts or times are used; routes of another category never change them.
- Wording the tests pin (only these two cases, the rest only by property):
  - a route that takes the chaingun before the SSG switch among otherwise similar routes is named `chaingun first`;
  - a lone route in its category: finished -> `to exit`; unfinished -> `to <label of its last unit>` (e.g. `to chaingun`).
  Other wording the implementation may choose (suggested: `skips <x>`, `adds <x>`, `<x> before <y>`, `<x> first`, a suffix ` 2` on a clash).

## Fixtures
Milestone names (real keys, as in `fights.json` `milestones`):
`'got:rocket launcher+got:shotgun+secret:73' -> 'opening grab'`, `'got:chaingun' -> 'chaingun'`, `'tag:8' -> 'SSG switch'`,
`'got:super shotgun' -> 'SSG'`, `'key:blue-card' -> 'blue key'`, `'exit' -> 'exit'`; `milestoneName = k => NAMES[k]`.
- `RL = 'got:rocket launcher+got:shotgun+secret:73'`, `CG = 'got:chaingun'`, `SW = 'tag:8'`, `SSG = 'got:super shotgun'`, `BLUE = 'key:blue-card'`.
- Example set E (cat `'m'`, all finished): `A = [RL, CG, SW, SSG, exit]`, `B = [RL, SW, SSG, CG, exit]`, `C = [RL, SW, SSG, exit]`
  (ids `'A'`, `'B'`, `'C'`). A's closest relative is B (same first unit, then the most shared units: 5 against C's 4); the first difference
  (index 1) is the chaingun, which B reaches later: `chaingun first`.
- `rt(id, cat, units, extra)` -> `{ id, cat, units, finished: units.at(-1) === 'exit', ...extra }`.

## Cases
| # | Test name | Setup | Action | Assertion |
|---|-----------|-------|--------|-----------|
| 1 | a route that takes the chaingun before the SSG switch is named "chaingun first" | E, `milestoneName` | `autoNames(E, opts).get('A')` | equals exactly `'chaingun first'` |
| 2 | every route in the example set gets a name, and the names are different | E | names | A, B, C all have non-empty string names; `new Set(names).size === 3` |
| 3 | the names say what sets the route apart, not the whole route | five real routes copied inline from `fights.json` (`record`, `old`, `old-cg-before-ssg`, `record-chainsaw`, `record-red-switch-first`, cat `'m'`, with `milestones` from the real file) | names | every name non-empty and `<= 40` characters; unique; none contains `' > '` or more than three of the route's unit labels |
| 4 | a missing unit is named: the route that skips it and the route that has it each mention it | X `[RL, BLUE, SSG, exit]`, Y `[RL, SSG, exit]` | names | the names of X and Y both contain `'blue key'`; they differ |
| 5 | a swap further on is named by its units | P `[RL, CG, SW, SSG, exit]`, Q `[RL, CG, SSG, SW, exit]` | names | both names contain `'SSG'` or `'SSG switch'` (the swapped units), differ, no whole-route listing (`<= 40` chars) |
| 6 | a unit with no milestone name is shown with its region | X, Y of case 4 but `milestoneName` returns undefined for BLUE and `regionOf = k => (k === BLUE ? 'main hall' : undefined)` | names | X's and Y's names contain `'main hall'` |
| 7 | with no milestone name and no region the unit key is shown | same, no `regionOf`, `milestoneName` undefined for BLUE | names | names contain `'key:blue-card'` |
| 8 | with no options at all every route still gets a name | E, `autoNames(E)` and `autoNames(E, {})` | names | 3 non-empty, unique names (keys shown) |
| 9 | a map's only route gets a very short name: to exit | lone finished route `[RL, CG, exit]` | names | the name is exactly `'to exit'` |
| 10 | a lone unfinished route is named for its last unit | lone `[RL, CG]` unfinished | names | exactly `'to chaingun'` |
| 11 | a lone route with a long unit list stays short | lone route of 13 units | name | `<= 24` characters |
| 12 | each category is named on its own: a lone route per category is lone in its own category | routes `{ cat: 'm' }` lone finished and `{ cat: 'o' }` lone finished | names | both `'to exit'`; adding the `'o'` route to E does not change E's names (deepEqual with the E-only result) |
| 13 | names are unique among many similar routes | all 24 orderings of 4 units (`u1..u4`, then `exit`), cat `'m'`, `milestoneName` undefined | names | 24 entries; all non-empty; `new Set(names).size === 24` |
| 14 | naming is deterministic and does not depend on the input order | E (and the 24-set) as is, reversed and rotated | names per id | the id -> name entries are identical for every order; two calls on the same input give equal Maps |
| 15 | a name the user typed is not given a new name | E with `A` as `name: 'record'` (no `autoName`) | names | `has('A')` false; B and C still named |
| 16 | a user-typed name is not taken by an auto name | E with `B` typed `'chaingun first'` (no `autoName`) | names | `has('B')` false; `get('A')` is a non-empty string `!== 'chaingun first'` |
| 17 | an auto name is recomputed | E with `A` as `{ name: 'stale', autoName: true }` | names | `get('A') === 'chaingun first'` (no `'stale'`) |
| 18 | a route whose name is only the id fallback is named | `catalogueRoutes`-shaped route with `name: id`, `hasName: false` | names | has an entry |
| 19 | an unfinished route and a finished one it is a prefix of get different names | `P [RL, CG, SW, exit]`, `U [RL, CG]` unfinished | names | both non-empty and different |
| 20 | no routes, or only typed names, give an empty map | `[]`; one lone route with a typed name | names | `size 0` |
| 21 | autoNames does not change its input | E frozen deep (routes, unit arrays) | names | no throw; routes deepEqual a pre-copy |

21 tests; 1, 9, 10 pin wording; all others check properties (non-empty, unique, deterministic, contains the differing unit's label).

## Files
Extend `test/unit/routecatalogue.test.mjs`. Fixture builders inline; the five real routes of case 3 copied inline (unit tests
do not read `data/`).

## Expected RED
`TypeError: catalogue.autoNames is not a function` in every AC4b test; earlier ACs unaffected.

## Interfaces assumed
`autoNames(routes, { milestoneName, regionOf })` -> `Map<id, name>`; route fields `id`, `cat`, `units`, `finished`, `name`, `autoName`
(from `catalogueRoutes`, AC4). The caller stores the entries as `name` with `autoName: true` (AC5).

## Ambiguities
- The AC lists `"<first unit> to <last unit>"` and `"<n> units"` as lone-route forms next to `"to exit"` / `"to <last unit>"`;
  this plan pins only `to exit` and `to <last label>` (the AC says "when unfinished", but a finished lone route reads best as
  `to exit`). If the user wants another wording, change cases 9 and 10 only.
- "The closest other route" ties (equal start and shared units): broken by `id` ascending, so that case 14 holds.
- Case 3's "no more than three unit labels" is a loose guard against listing the whole route, not a wording rule.
