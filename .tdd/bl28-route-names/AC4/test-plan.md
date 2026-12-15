# BL28 AC4 test plan: colliding auto names are extended, a number only as the last resort

Tier: unit. File: `test/unit/routecatalogue.test.mjs`, inside `describe('autoNames (BL23 AC4b)')`, after the existing
"a user-typed name is not taken by an auto name" test. Reuses that describe's `rt`, `opts`, `NAMES`, `RL CG SW SSG BLUE`,
`perms`, `entries`, `vals`, `RAW`, `nonEmpty`. Labels: RL 'opening grab', CG 'chaingun', SW 'SSG switch', SSG 'SSG',
BLUE 'blue key', exit 'exit'. No new helpers; one local `mkCollide(kind)` fixture builder (below).

## Extension algorithm the tests pin (the contract for the code planner)
For a route r with base name `b` (from the existing `baseName`) whose name is taken (typed name in the category, or the
same candidate as another auto route), candidates are tried in order, per colliding route:
1. next difference: remove from r and from its closest relative o the unit(s) the base phrase names (adds X: X; skips Y: Y;
   `X before Y` / `X first`: both X and Y), recompute the first difference with the same rules and phrase it with the same
   phrases (`adds`, `skips`, `X before Y` / `X first`, `stops at`). Name = `<b>, then <phrase>`. No further difference ->
   no candidate at this step.
2. where it stops: suffix ` (to exit)` when finished, else ` (stops at <label of last unit>)`, appended to the longest form so
   far (step 1's name if it exists, else b). Applied only when it resolves at least one collision (the name becomes untaken
   or different from the other candidates); if every colliding route would get the same suffix it is not applied.
3. number: ` 2`, ` 3`, ... in id order, the first by id keeps the unnumbered name.
All auto routes sharing a collision are extended symmetrically (no route keeps the base just because its id sorts first);
a route with no further candidate keeps its current name when no other candidate equals it. A typed name always keeps its
name. A label that no stored name covers (the relative's unit) -> route omitted, never a raw key.

Length (decision): the 40-character guard stays on base names (non-colliding routes are byte-identical to today, and the
existing 'names say what sets the route apart' test is untouched and must stay green). An extended name may exceed 40 only
because a collision forced it; the next phrase uses the same `X first` fallback when `X before Y` exceeds 40. New tests assert
only `length <= 80` on collision names (a sanity cap), not 40.

## Fixtures (cat 'm', ids sort p < q < r < s)
- `mkCollide('next')`: p=[RL,SW,exit]; q=[RL,CG,SW,SSG,exit]; r=[BLUE,CG,SW,exit]; s=[BLUE,SW,exit]
  (closest relatives: p<->q, r<->s). Bases: p 'skips chaingun', q 'adds chaingun', r 'adds chaingun', s 'skips chaingun'.
- `mkCollide('stops')`: p=[RL,SW,exit]; q=[RL,CG,SW,exit]; r=[BLUE,CG,SW] (unfinished); s=[BLUE,SW] (unfinished).
  Same bases as above; q minus CG equals p and r minus CG equals s, so no next difference exists for anyone.
- `mkCollide('number')`: as 'stops' but r=[BLUE,CG,SW,exit], s=[BLUE,SW,exit] (all finished: every suffix is ' (to exit)').

## Cases
| # | test name | setup | action | assertion |
|---|-----------|-------|--------|-----------|
| 1 | `a base name taken by a typed route is extended with the route's next difference` | A=rt('A','m',[RL,SW,SSG,exit],{name:'adds chaingun'}); B=rt('B','m',[RL,CG,SW,SSG,BLUE,exit]) | autoNames([A,B],opts) | `get('B') === 'adds chaingun, then adds blue key'`; `has('A') === false`; name does not end in a digit |
| 2 | `two auto routes with the same base are both extended by their next difference, no number` | mkCollide('next') | autoNames | exact: p 'skips chaingun, then skips SSG'; q 'adds chaingun, then adds SSG'; r 'adds chaingun'; s 'skips chaingun'; unique; no `/ \d+$/`; each length <= 80 |
| 3 | `routes that share a base and have no next difference are told apart by where they stop` | mkCollide('stops') | autoNames | exact: p 'skips chaingun (to exit)'; q 'adds chaingun (to exit)'; r 'adds chaingun (stops at SSG switch)'; s 'skips chaingun (stops at SSG switch)'; unique; no trailing digit |
| 4 | `a typed name equal to an extended name pushes the route on to where it stops` | mkCollide('next') with p replaced by `{...p, name:'adds chaingun, then adds SSG'}` | autoNames | q 'adds chaingun, then adds SSG (to exit)'; r 'adds chaingun'; s 'skips chaingun'; `has('p') === false` |
| 5 | `a number is the last resort: routes nothing else separates are numbered in id order` (guard, GREEN already) | mkCollide('number') | autoNames | p 'skips chaingun'; q 'adds chaingun'; r 'adds chaingun 2'; s 'skips chaingun 2'; unique |
| 6 | `an extension never uses an unnamed unit's label: the route is omitted instead` | A=rt('A','m',[RL,SW,SSG,BLUE,exit],{name:'adds chaingun'}); B=rt('B','m',[RL,CG,SW,SSG,exit]); milestoneName = k => k===BLUE ? undefined : NAMES[k]; A's BLUE is unnamed | autoNames([A,B], {milestoneName: mn}) | `has('B') === false`; no value matches RAW |
| 7 | `extended names do not depend on the input order` | mkCollide('next') and mkCollide('stops'); all 24 permutations (`perms`) of the 4 routes | `entries(autoNames(perm))` | deep-equal to the natural-order result for every permutation (and the exact strings of cases 2 and 3 for the reference) |
| 8 | `extended names are unique per category and a name free in another category is not extended` | mkCollide('next') plus a lone route z=rt('z','o',[RL,exit]) | autoNames | z 'to exit'; the four m names equal case 2's; z's name does not appear among them (extension runs per category) |
| 9 | `a number is only added when the unnumbered name is also used` (guard on existing mk24, GREEN already) | mk24() | autoNames | size 24, unique (the existing test stays as is); for every name matching `/^(.*) (\d+)$/` the stem `$1` is also a name in the set |

## Existing tests that change
- No existing test asserts a ` 2` suffix from `autoNames` (grep of `test/unit/routecatalogue.test.mjs`, `query-routes-build*`,
  `query-routes-list*`: none). The only ` 2` assertion near this area, `query-propose-route.test.mjs:280` (`'y 2'`), is a fight
  name from `setRouteFights`, a different function: unchanged. `query-routes-list.test.mjs:139` (`not /^route \d+$/`) is the typed
  fallback id name: unchanged.
- Nothing is replaced. 'names are unique among many similar routes' (mk24) and 'naming is deterministic ... input order' (mkE,
  mk24) stay as they are: mk24's 24 permutations of 4 finished routes cannot all be separated without a number (every stops
  suffix is ' (to exit)'), so uniqueness there still relies on the last-resort number; case 9 pins that it stays last.
  They must remain green after the change (watch: determinism over mk24 with the symmetric extension).
- 'names say what sets the route apart' (<= 40 chars on 5 uncolliding routes) is unaffected: no collision, names unchanged.

## Expected RED (before the code)
Current code appends ' 2' to the later id and never extends.
- 1: expected 'adds chaingun, then adds blue key', got 'adds chaingun 2'.
- 2: assertion on q: expected 'adds chaingun, then adds SSG', got 'adds chaingun' (q sorts first and keeps the base); r got 'adds chaingun 2'.
- 3: expected 'skips chaingun (to exit)', got 'skips chaingun'; r 'adds chaingun 2' vs 'adds chaingun (stops at SSG switch)'.
- 4: expected q 'adds chaingun, then adds SSG (to exit)', got 'adds chaingun'.
- 6: `has('B')` expected false, got true ('adds chaingun 2').
- 7: fails on the exact-string reference (same reason as 2/3); the permutation equality itself already holds today.
- 8: m names differ from case 2's expected strings (got the numbered ones); z assertion already holds.
- 5 and 9 pass today (they pin behaviour that must survive): expected GREEN at the RED step, not a planning error, they guard
  against over-extension and a number that stops being last.

## Interfaces assumed
No new exports. `autoNames(routes, { milestoneName, unitNames })` -> `Map<id, name>` unchanged; only the collision outcome
changes. Unit tier, no I/O.

## Ambiguities for the code planner
- Symmetric extension (case 2: q extended although it sorts first) and "suffix applied only when it resolves a collision".
- The 'then' step removes the named unit(s) from both sequences before recomputing; an alternative alignment would give other
  strings for case 2 (p, q).
