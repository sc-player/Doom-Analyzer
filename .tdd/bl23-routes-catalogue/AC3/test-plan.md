# AC3 test plan: mergeRoutes(doc, built, opts)

Tier: unit. File: `test/unit/routecatalogue.test.mjs` (append `describe('mergeRoutes (BL23 AC3)', ...)`; same `catalogue`
namespace import as AC2, so the file loads in RED).

## Interface (fixed)
```
mergeRoutes(doc, built, { cats } = {}) -> { doc, added, removed, kept, changed }
```
- `doc`: a fights.json object `{ map?, milestones?, fights?, routes?: [route], ...other keys }`; `routes` may be missing.
  A stored route: `{ id, name?, autoName?, cat?, units?: [key], reference?, fights?: [id], finished?, furthest?, owners? }`.
  A missing `cat` counts as `''`.
- `built`: the `buildRoutes` output (`{ id, cat, units, finished, furthest, owners }`, may span several cats).
- `opts.cats`: the categories this merge is authoritative for (routes of these cats may be refreshed/removed). Default = the
  distinct `cat`s in `built`. Routes of any other cat are untouched.
- Returns a NEW doc (inputs never changed; a deep copy of untouched parts is fine) and four arrays of route ids:
  - `added`: new routes, in `built` order; each stored as `{ ...builtEntry, fights: [] }` (no name), appended after the existing routes.
  - `removed`: routes taken out, in file order.
  - `kept`: every pre-existing route that is still in the doc (matched, untouched, kept named), file order.
  - `changed`: the subset of `kept` whose `finished`, `furthest` or `owners` value was set to a different value.
- Rules:
  1. A built route whose `units` (same list, same order) and `cat` equal an existing route's is that route: its `id`, `name`,
     `autoName`, `reference`, `fights`, other keys and file position stay; `finished`, `furthest`, `owners` are set from `built`.
  2. Other built routes are added.
  3. An existing route in an authoritative cat, with `units`, supported by no built route:
     - removed when it has no real name (no `name`, or `autoName: true`) AND no fights (`fights` missing or empty);
     - otherwise kept; its `owners` become `[]`, `finished` and every other key stay.
  4. A route without `units` is always untouched (and counted in `kept`).
  5. `fights`, `milestones`, `map` and any other top-level key survive; key order of the doc is kept (`routes` appended last if new).
  6. Idempotent: merging the same `built` into the result changes nothing.

## Fixture helpers (test file)
- `mk(cat, units, extra)` -> built entry `{ id: routeId(cat, units), cat, units, finished: units.at(-1) === 'exit', furthest: units.at(-1), owners: [''], ...extra }`.
- `stored(id, cat, units, extra)` -> `{ id, cat, units, ...extra }`.
- Real-shape pre-BL23 routes (copied inline from `data/runs/strg/strg04/fights.json`, three of them): `record`
  (`cat 'm'`, 13 units ending `exit`, `reference 'strg04m-01114'`, `fights` a few ids), `old-cg-before-ssg` (cat `'m'`, 12 units,
  no `exit`) and `speed-rl-first` (cat `''`, 4 units). No `finished`, `furthest` or `owners`. The unit strings include `+` keys
  such as `got:rocket launcher+got:shotgun+secret:73`.

## Cases
| # | Test name | Setup | Action | Assertion |
|---|-----------|-------|--------|-----------|
| 1 | merge into a doc with no routes adds every built route with empty fights | doc `{ map: 'x', fights: [F1] }`; built = two routes in cat `'m'` | merge | `doc.routes` = the two built entries each with `fights: []`, no `name`; `added` = their ids in order; `removed`, `kept`, `changed` empty |
| 2 | a built route with the same units and cat is the existing route: id, name and fights stay, state is refreshed | stored `r1` (name `record`, fights `[f1,f2]`, reference, `finished: false`, `owners: []`, units U with exit); built same U finished, owners `['', 'player']` | merge | `doc.routes` has one route; id `r1`, name, fights, reference unchanged; `finished true`, `furthest 'exit'`, `owners ['', 'player']`; `kept ['r1']`, `changed ['r1']`, `added []` |
| 3 | an existing route that already has the refreshed values is kept but not changed | same as 2 but stored already holds those values | merge | `kept ['r1']`, `changed []`, route deepEqual the input |
| 4 | the hand-written routes of the real file keep their id, order and fights and gain finished, furthest, owners | the three real-shape routes; built for `record` (finished, owners `['']`), `old-cg-before-ssg` units (attempts-only: `finished false`, `furthest` = its last unit, owners `['player']`), nothing for `speed-rl-first` | merge | ids/order/reference/fights equal the input; `record.finished true`, `old-cg-before-ssg.finished false` with furthest its last unit, owners as built; `speed-rl-first` (cat `''` not in built) untouched; `added []`, `removed []` |
| 5 | a built route with other units than any stored route is added after the existing routes | stored `r1` U1; built U1 and U2 (U2 = U1 with two units swapped) | merge | `routes` ids `[r1, built(U2).id]`; `added [id2]`; `kept [r1]` |
| 6 | the same units in another category are another route | stored `r1` cat `'m'` units U, named; built cat `''` with the same U | merge | `added [routeId('', U)]`; `r1` untouched (cat `'m'` not authoritative) |
| 7 | an unnamed route with no fights that no run supports is removed | stored `a` (unnamed, `fights: []`) and `b` (matches built) | merge | `a` gone; `removed ['a']`; `kept ['b']` |
| 8 | a route with an auto name and no fights that no run supports is removed | stored `a` with `name: 'chaingun first', autoName: true` | merge | removed |
| 9 | a route with a name the user typed is never removed, its owners are cleared and finished stays | stored `a` `{ name: 'old', finished: true, furthest: 'exit', owners: ['', 'player'] }`, nothing supports it | merge | `a` in `routes`, `owners []`, `finished true`, `furthest 'exit'`, name kept; `removed []`; `kept ['a']`; `changed ['a']` |
| 10 | a route with fights is never removed, named or not | stored `a` unnamed, `fights: ['f1']`; stored `b` autoName with fights | merge | both stay (owners cleared); `removed []` |
| 11 | a route without units is left untouched | stored `a` `{ id: 'a', name: 'x' }` and `{ id: 'b' }` (no name, no fights, no units), in a built cat | merge | both deepEqual the input, still in place; both in `kept`, neither in `changed` or `removed` |
| 12 | an unfinished route that a run later finishes: the attempts-only route goes and a new finished route is added | stored unnamed `[a, d, e]` (`finished false`); built only `[a, d, e, exit]` finished | merge | `removed [oldId]`, `added [newId]`, `newId !== oldId`, new route `finished true` |
| 13 | the same, when the attempts-only route has a name: it stays | stored `[a,d,e]` named `deep` | merge | old route stays with owners `[]`; the finished route added; `removed []` |
| 14 | routes of a category the build did not cover are untouched | stored `m` route (unnamed, no fights) and `''` route (unnamed, no fights); built only cat `'m'` (supporting nothing of `m`'s) | merge with default opts | the `''` route stays exactly; the unsupported `m` route removed |
| 15 | `cats` makes a category authoritative even when the build has no route in it | as 14 but opts `{ cats: ['m', ''] }` | merge | both unsupported routes removed (`removed` in file order) |
| 16 | fights, milestones, map and other keys survive and the key order is kept | doc `{ map, milestones, fights: [F1, F2], routes: [...], extra: { k: 1 } }` | merge | each other key deepEqual the input; `Object.keys(result.doc)` equals the input's key order; for a doc without `routes` the key is appended last |
| 17 | merging the same build twice changes nothing | result of case 1 or 4 | merge again with the same built | `added`, `removed`, `changed` empty; `kept` = all ids; `doc` deepEqual the first result |
| 18 | merge does not change its inputs and returns a new doc | doc and built deep-frozen | merge | no throw; the result `doc !== input doc`; `doc.routes !== input.routes` |
| 19 | existing routes keep their file order, added ones follow in built order | stored `r2`, `r1` (that order), both supported; built supports r1, r2 and adds `n1`, `n2` | merge | ids `[r2, r1, n1, n2]` |
| 20 | an empty built list removes only unnamed routes without fights, in the given cats | stored one removable, one named; built `[]`, opts `{ cats: ['m'] }` | merge | the unnamed is removed, the named stays with owners `[]`; with no `opts` and `built []` nothing is touched (no authoritative cat) |

20 tests. Assertions on the `added`/`removed`/`kept`/`changed` arrays use `deepEqual` (order matters as defined above).

## Files
- Extend `test/unit/routecatalogue.test.mjs`. Helpers `mk`, `stored`, a small `deepFreeze` live in the file. No data read.

## Expected RED
`catalogue.mergeRoutes is not a function` (`TypeError`) in every AC3 test; AC1/AC2 results unaffected. Tests that only
assert "nothing changes" (11, 17, 18, 20) call `mergeRoutes` first, so they fail the same way.

## Interfaces assumed
`mergeRoutes(doc, built, { cats })` and the return shape above; `routeId` (AC1); `built` shaped as `buildRoutes` returns (AC2).

## Ambiguities (decisions made in this plan, the caller may overrule)
- "Unnamed" for removal = no `name`, or `autoName: true` (AC5 stores auto names; they must not make a route permanent).
- Category scope is the new `opts.cats` (default: cats present in `built`), so a build of one category never removes routes of another.
- Matching is by exact stored unit keys (already `mergeUnits`-merged, decision 9); no re-merging of stored keys in the merge.
- `finished` for a named, no-longer-supported route stays; only `owners` is cleared (decision 6).
