# AC13 test plan: `referenceFor(route, runs)` (pure)

File: `test/unit/routecatalogue.test.mjs`, new `describe('referenceFor (BL23 AC13)', ...)`, using the namespace import
(`catalogue.referenceFor`) as AC7 does, so a missing export fails every test with "catalogue.referenceFor is not a
function" instead of breaking the file. Pure; no CLI, no sandbox.

## What exists today
Nothing: `scripts/lib/routecatalogue.mjs` has no `referenceFor`. query.mjs has a local `referenceFor` (a closure for
`routes fights --propose`, line ~723) that is a different thing; the code plan must import the new function under another
name (e.g. `routeReference`) or rename the local one. No guard tests apply (pure new function).

## Contract (the shape query.mjs holds its runs in, reduced to what the rule needs)
`referenceFor(route, runs)`
- `route`: a catalogue route (`catalogueRoutes` output); used fields `units: [key]` and `finished`.
- `runs`: `[{ name, owner, end, pb, tics, units }]`, every run and attempt of the owners to choose among, in the order
  query.mjs holds them (finished runs fastest first, then attempts by name).
  - `owner`: `''` = the user, else the player name (`buildRoutes` / `listRows` use the same convention).
  - `end`: `'exit'` for a finished run, else `'death'` / `'reset'` (as `buildRoutes` and `listRoutes` rows).
  - `pb`: boolean, true for the owner's PB (query.mjs passes `r.pb || r === pbRun`, so a player's fastest run stands in
    as theirs, as `load()` already does).
  - `tics`: a finished run's finish time (`timeTics`); an attempt's `endTic`.
  - `units`: `[{ key, tic, end? }]` the run's raw milestone units (`unitsOf`: `tic` = unit start, `end` = unit end).
- Returns one element of `runs` (the same object, `strictEqual`) or `null`. Inputs are not changed.

Rules fixed by this plan:
1. A run's units are merged where the route joins them (`mergeUnits(units, known)`, `known` = the route's keys containing
   `+`), as `followsRoute` / `listRoutes` do.
2. Owner order: `''` first, then player names ascending. "First in owner order" = owner rank, then position in `runs`.
3. Unfinished route (`finished: false`): candidates = runs with `end !== 'exit'` whose merged keys are a non-empty prefix of
   `route.units`. Winner: most merged units; then the smallest time to its last merged unit (`end ?? tic` of that unit);
   then owner order. A finished run is never a candidate. (An attempt that stands on fewer units than the route has still
   counts: a named route no attempt completes any more.)
4. Finished route (`finished: true`): candidates = runs with `end === 'exit'` whose merged keys equal `route.units`.
   Winner: a candidate with `pb: true` (several: owner order); else the smallest `tics`; ties by owner order. Attempts are
   never candidates; a PB that is not on this route is not a candidate.
5. No candidate: `null`.

## Fixture (inside the describe)
```
const U = [{ id:'u', finished:false, units:['a','b','c'] }]      // unfinished
const F = { id:'f', finished:true,  units:['a','exit'] }
// R(name, { owner:'', end:'death', pb:false, tics, keys:[...], at:[...] }) builds units [{ key, tic: at[i] }], default at = 10,20,30..
```
`deepFreeze` the route and runs before each call (inputs not changed).

## Cases
| # | name | setup | assertion |
|---|------|-------|-----------|
| 1 | an unfinished route's reference is the attempt that got furthest, not a faster one that got less far | U; A1 keys a,b at 10,20 tics 30; A2 keys a,b,c at 50,100,150 tics 400 | `strictEqual(A2)` |
| 2 | among attempts equally far the fastest to the last unit wins | U; A1 a,b,c at 10,20,200 (tics 205); A2 a,b,c at 10,20,150 (tics 400, died long after) | A2 (unit time, not end tic) |
| 3 | time to the last unit uses the unit's end when it has one | U; A1 units `{key,tic:10,end:15}`.. last `{tic:100,end:190}`; A2 last `{tic:150,end:160}` (same length) | A2 |
| 4 | a tie goes to the user, even when a player's run is listed first | U; P (owner 'bob') and X (owner '') identical units/tics; `runs=[P, X]` | X |
| 5 | a tie between players goes to the first name in owner order | owners 'bob','alice', identical; `runs=[bob, alice]` | alice |
| 6 | a tie within one owner goes to the first listed | two user attempts identical | the first one (`strictEqual`) |
| 7 | an attempt that stops short of the route's last unit is the reference when no attempt got further | U; A1 keys a only | A1 |
| 8 | an attempt that leaves the route is no candidate | U; A1 keys a,c; A2 keys b | `null` |
| 9 | an attempt with no complete unit is no candidate | U; A with units [] | `null` |
| 10 | a finished run is never the reference of an unfinished route | U; run end 'exit' keys a,b,c | `null`; with an attempt a,b added to the list: that attempt |
| 11 | units the route joins are merged before comparing | route `{finished:false, units:['a','b+c']}`; A1 keys a (10); A2 keys a,b,c at 10,20,30 (merged `b+c`) | A2 (two units beat one) |
| 12 | a finished route's reference is the user's PB on it, even when another run is faster | F; PB (owner '', pb true, tics 300, keys a,exit); Q (owner 'bob', tics 250, keys a,exit) | PB |
| 13 | the PB wins over a faster non-PB run of the same owner | F; PB tics 300 pb true; N tics 280 pb false (both user) | PB |
| 14 | with no PB the fastest finished run on the route is the reference, any owner | F; user run tics 300; bob run tics 250 (none pb) | bob's |
| 15 | a PB that is not on this route is not the reference | F; PB keys a,z,exit (tics 100, pb true); other keys a,exit tics 300 | the other |
| 16 | a tie on the fastest finished run goes to the user, then to the first listed | F; `[bob 250, user 250]` -> user; `[user1 250, user2 250]` -> user1 | as stated |
| 17 | several PBs: owner order decides | F; user PB (pb true) tics 400, alice PB tics 200, both on F | the user's; with only alice and bob flagged: alice |
| 18 | finished route compares finish time `tics`, not the last unit's tic | F; X last unit tic 100 tics 300; Y last unit tic 200 tics 250 | Y |
| 19 | an attempt is never the reference of a finished route | F; only attempts with keys a | `null`; with a finished run added: the run |
| 20 | a finished run on another route is not a candidate | F; run keys a,b,exit | `null` |
| 21 | merged units equal the finished route | route `{finished:true, units:['a','b+c']}`; run keys a,b,c end exit | that run |
| 22 | no runs, or a route with no units, gives null | `([], U)`, `(a route with units [] and runs)` | `null` |
| 23 | the inputs are not changed and the result is one of the input objects | frozen inputs; any pick | no throw; `strictEqual` to the element |

## Expected RED
Every test: `TypeError: catalogue.referenceFor is not a function`. Tests expecting `null` also fail through the TypeError
(they must not use `assert.throws`). None passes today; none fails for another reason.

## Files
- Extend `test/unit/routecatalogue.test.mjs` only (append the describe). No helpers.

## Interfaces assumed
`export function referenceFor(route, runs)` in `scripts/lib/routecatalogue.mjs` (uses `mergeUnits` from routetree.mjs).
Shape of `runs` as above. Returns a member of `runs` or `null`.
