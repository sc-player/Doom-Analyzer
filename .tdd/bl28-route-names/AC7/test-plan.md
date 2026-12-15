# BL28 AC7 test plan: a collision adds one difference, not a chain

Tier: unit. File: `test/unit/routecatalogue.test.mjs`, in `describe('autoNames (BL23 AC4b)')` after the AC4 tests. Reuses
`rt opts NAMES RL CG SW SSG BLUE perms entries vals asObj unique mkCollide NEXT STOPS`. No new helper but one fixture builder.
User decision 2026-12-15: names must be simpler; one difference, the most important, not a chain.

## Rule the tests pin (contract for the code planner)
Groups: per category, the auto routes (named, no unnamed unit) whose base name (from `baseName`) is shared by 2+ auto routes or equals
a typed name in the category. A group = one base name. Groups are resolved in base-name order; "taken" = typed names + current
names of every route outside the group (including groups already resolved). The strategy is chosen per GROUP, never per route:
1. next difference: each member with a next difference (existing computation) becomes `<base>, then <phrase>`; a member with none
   keeps the base. Succeeds only if all resulting names in the group are distinct and not taken.
2. stops-at alone: every member gets the suffix on the BASE (` (to exit)` finished, else ` (stops at <label of last unit>)`), no
   next difference. Succeeds if all distinct and not taken.
3. cumulative, last resort: members with a next difference get `<base>, then <phrase><suffix>`; members with none keep the base.
   Succeeds under the same distinct/not-taken test.
4. number: no strategy succeeded -> every member keeps its base and the number goes on in id order (first by id unnumbered).
Strategies never mix inside a group (a group never has one member on step 2 and another on step 1). Routes with no extension
keep the base (step 1/3) so the result is independent of input order (ids order the number only). A missing label (unnamed
unit) in a route's phrase omits that route as in AC4; typed names unchanged.

## Cases (new)
Fixture `mkSameNext()` (cat m; verified against the current code, bases computed there): a=[RL,CG,SW,SSG,BLUE] (unfinished);
b=[CG,BLUE,SW] (unfinished); c=[BLUE,CG,'exit']. Bases: a 'adds opening grab', b and c 'skips opening grab'; b and c have the
same next difference 'blue key first'. (STRG analogue: 'skips backpack nook switch' + same next, ends differ.)

| # | test name | setup | assertion |
|---|-----------|-------|-----------|
| N1 | `routes with the same base and the same next difference are told apart by where they stop, alone` | mkSameNext() | exactly `{ a: 'adds opening grab', b: 'skips opening grab (stops at SSG switch)', c: 'skips opening grab (to exit)' }`; no name contains `then`; unique |
| N2 | `a collision name carries one difference: never a next difference and a stop together unless nothing else separates` | mkSameNext() and mkCollide('next'), mkCollide('stops') | no value matches `/, then .*\((to exit|stops at)/` |
| N3 | `the stops-at name is skipped when a typed name already has it: the cumulative form is the last resort` | mkSameNext() + typed d=rt('d','m',[RL,SW],{name:'skips opening grab (to exit)'}) | `has('d') === false`; b 'skips opening grab, then blue key first (stops at SSG switch)'; c 'skips opening grab, then blue key first (to exit)'; a 'adds chaingun' (d becomes a's relative); unique |
| N4 | `the strategy is chosen per group, not per route, whatever the input order` | all 6 perms of mkSameNext(), all 24 of mkCollide('next'), 'stops', 'number', and the N3 set (24) | `entries(autoNames(perm))` deep-equals the natural-order result; N1/N3/NEXT/STOPS strings as the reference |
| N5 | `a group the next difference only partly separates keeps the base on the route with none` (guard, GREEN today) | mkCollide('next') | `p: 'skips chaingun, then skips SSG'`, `s: 'skips chaingun'` (s has no next difference and keeps the base), same for q/r; no stops suffix anywhere |

## Existing AC4 tests: which change
I recomputed every AC4 fixture by the new rule: NONE of their expected strings change (the AC4 chain form appeared in no
assertion except case 4, which is now the last-resort path and yields the same string):
- `a base name taken by a typed route ...next difference` -> 'adds chaingun, then adds blue key': step 1 succeeds. Unchanged.
- `two auto routes ... both extended by their next difference` and `NEXT` (p 'skips chaingun, then skips SSG', q 'adds chaingun, then adds SSG', r 'adds chaingun', s 'skips chaingun'): groups {p,s} and {q,r}; step 1 gives one extension and one base, distinct. Unchanged. Only the test title (says "both") is now inaccurate: rename to `...are told apart by the next difference of the route that has one, no number`.
- `...no next difference are told apart by where they stop` and `STOPS`: step 1 gives nobody an extension -> fails; step 2 gives the strings in `STOPS` (distinct per group). Unchanged.
- `a typed name equal to an extended name pushes the route on to where it stops`: group {q,r}, base 'adds chaingun'; step 1: q equals the typed name -> fail; step 2: q and r both '(to exit)' -> fail; step 3: q 'adds chaingun, then adds SSG (to exit)', r keeps 'adds chaingun'. Same strings. Rename to `...the cumulative form is the last resort`.
- `a number is the last resort` (p,q,r,s all finished, no next differences, every suffix '(to exit)'): steps 1-3 fail, number -> `{ p: 'skips chaingun', q: 'adds chaingun', r: 'adds chaingun 2', s: 'skips chaingun 2' }`. Unchanged.
- `an extension never uses an unnamed unit's label: the route is omitted`: B's next phrase needs the label of unnamed BLUE: B omitted as before (not demoted to stops-at). Unchanged.
- `extended names do not depend on the input order`, `extended names are unique per category`, mk24 uniqueness / `a number is only added when the unnumbered name is also used`, mkE determinism: unchanged (mk24: the number step keeps the first by id unnumbered, so every stem exists).
Edits to existing tests: only the two renames above (no assertion text changes). Source comment and `scripts/CLAUDE.md` / `docs` wording of the collision rule are for the code step.

## Expected RED
Current code chains next difference and stops (step 1 then step 2 cumulatively for all colliding routes).
- N1: expected 'skips opening grab (stops at SSG switch)', got 'skips opening grab, then blue key first (stops at SSG switch)' (c likewise, '... (to exit)').
- N2: fails on the mkSameNext chain (regex matches 'then ... (stops at'), the AC4 fixtures already pass.
- N3: b expected 'skips opening grab, then blue key first (stops at SSG switch)': the current code already yields exactly this and c's '(to exit)' string, so N3 passes today. Not a planning error: it is a guard that the cumulative form survives; it fails only if the code planner drops step 3.
- N4: fails on the N1 reference (same reason), permutation equality already holds.
- N5: passes today (guard).
So RED = N1, N2, N4; N3 and N5 are guards.

## Files / interfaces
`test/unit/routecatalogue.test.mjs` only (extend). Interface unchanged: `autoNames(routes, { milestoneName, unitNames })` -> `Map<id, name>`. Unit tier, no I/O.

## Ambiguities
- Step 4: when no strategy separates a group, the group keeps bases and is numbered (no partial next difference is kept, unlike AC4). Pinned by the 'number' test; say if partial extension plus number is preferred.
- The unnamed-label case omits the route rather than falling back to stops-at alone.
- Step 3 members without a next difference keep the base (no suffix), as in AC4 case 4.
