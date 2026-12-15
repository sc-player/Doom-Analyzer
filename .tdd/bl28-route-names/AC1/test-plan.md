# BL28 AC1 test plan: a route with an unnamed unit gets no auto name, and never a raw key

Tier: unit. File: `test/unit/routecatalogue.test.mjs`, inside `describe('autoNames (BL23 AC4b)')` (shares its helpers `rt`, `NAMES`,
`opts`, `entries`, `vals`, `nonEmpty`, `mkE`, `deepFreezeAll`). No new helper files.

## Rule under test
A unit is named by `unitNames[key]` (own property, non-empty string), else `milestoneName(key)` called on the WHOLE key (never split
on `+`). A route with any unnamed unit is absent from the returned Map. Typed routes are never in the result. Relatives for the
base name are all routes of the category (named or not), by unit keys. `regionOf` no longer labels: autoNames ignores it.

New shared constants (add to the describe): `J = 'secret:591+tag:46'` (a joined key no stored name covers),
`RAW = /\b(got|key|secret|tag|line):/`.

## New cases

| Test name | Setup | Action | Assertion |
|---|---|---|---|
| a route with a unit no stored name covers is left out | `[rt('only','m',[RL,J,'exit'])]`, opts | autoNames | `names.has('only') === false`, `names.size === 0` |
| a joined key is not split: milestoneName knowing both parts does not name it | milestoneName = NAMES plus `'secret:591':'soulsphere secret'`, `'tag:46':'soulsphere switch'`; `[rt('only','m',[RL,J,'exit'])]` | autoNames | route omitted |
| a unit named in unitNames names a joined key | `unitNames {[J]:'soulsphere pair'}`; X `[RL,J,SSG,'exit']`, Y `[RL,SSG,'exit']`, opts | autoNames | X and Y named; X and Y both include `'soulsphere pair'`; no name matches RAW; names differ |
| unitNames wins over milestoneName | `unitNames {[BLUE]:'blue card'}`, milestoneName says `'blue key'`; X `[RL,BLUE,SSG,'exit']`, Y `[RL,SSG,'exit']` | autoNames | X and Y include `'blue card'`, neither includes `'blue key'` |
| unitNames alone can name every unit | no milestoneName; unitNames for RL, BLUE, SSG, exit; X, Y as above | autoNames | both routes named, no RAW |
| a unit absent from unitNames falls back to milestoneName | unitNames `{[J]:'soulsphere pair'}` only; X `[RL,J,BLUE,'exit']`, Y `[RL,J,'exit']`, opts | autoNames | both named; X includes `'blue key'` (milestoneName) |
| in a mixed set the routes with all units named still get names | A `[RL,SW,SSG,'exit']`, B `[RL,SW,CG,SSG,'exit']`, U `[RL,J,SSG,'exit']`, T typed (`name:'mine'`) `[RL,J,'exit']`, opts | autoNames | `has('U') === false`, `has('T') === false`; `get('A') === 'skips chaingun'`, `get('B') === 'adds chaingun'` (same as without U and T: relatives' names do not need U's label) |
| an unnamed route still counts as a relative for the others' base names | P `[RL,SW]` (unfinished), U `[RL,SW,J,'exit']`, opts | autoNames | `get('P') === 'stops at SSG switch'`; `has('U') === false` (P alone would be `to SSG switch`) |
| a route whose name would need an unnamed unit never shows its raw key | X `[RL,BLUE,SSG,'exit']` with BLUE unnamed (milestoneName hides it), Y `[RL,SSG,'exit']` | autoNames | `has('X') === false`; every returned name fails RAW (Y either absent or a name without a key; see ambiguity) |
| no returned name contains a raw kind: key | the 5-route `real` set of the existing "names say what sets the route apart" test but `milestoneName` knowing only single milestones and NOT J; plus one extra route using `'tag:99'` unnamed | autoNames | every value fails RAW; routes without J or tag:99 (`record-red-switch-first`) are named; routes with them are absent |
| unitNames do not name a route with another unit still unnamed | unitNames covers J only, route `[RL,J,'tag:99','exit']` | autoNames | omitted |

## Existing tests that must change
(fixtures use units no name covers, or rely on a raw key / region label showing)

| Existing test | Why | Change |
|---|---|---|
| the names say what sets the route apart | `RL` and `'secret:591+tag:46'` are not in `MS` (MS has `'got:rocket launcher'`, not the whole RL key), so all 5 routes would be omitted | add `[RL]:'opening grab'` and `[J]:'soulsphere pair'` to `MS` (label() already reads MS); assertions unchanged (still 5 names, unique, <= 40, <= 3 labels shown) |
| a unit with no milestone name is shown with its region | regionOf no longer labels | rewrite as "a region is not a name: a unit with only a region is unnamed": same setup, assert `has('X') === false`, no returned name contains `'main hall'` or RAW |
| with no milestone name and no region the unit key is shown | raw key must never show | rewrite as the "never shows its raw key" case above (X omitted, no RAW); delete the `includes('key:blue-card')` asserts |
| with no options at all every route still gets a name | with no names no unit is named | assert `size === 0` for `autoNames(mkE())` and `autoNames(mkE(), {})` |
| a lone route with a long unit list stays short | `tag:1..13` unnamed in NAMES | pass `milestoneName: k => NAMES[k] ?? k.replace('tag:', 'switch ')`; assertion unchanged (`<= 24`, name `to switch 13`) |
| names are unique among many similar routes | `mk24` units `u1..u4` unnamed, called with `{}` | add `u1:'one', u2:'two', u3:'three', u4:'four'` to NAMES and call with `opts`; still 24 unique names |
| naming is deterministic ... input order | mk24 with opts would be vacuous (all omitted) once names are missing | the NAMES additions above make it real; unchanged otherwise |

Stay unchanged (all units named by NAMES, no regionOf): chaingun first, every route in the example set, a missing unit is named,
a swap further on, a map's only route (`to exit`), a lone unfinished route (`to chaingun`), each category on its own, a name the
user typed, a user-typed name is not taken, an auto name is recomputed, id-fallback name is named, unfinished prefix, no routes
or only typed, does not change its input.

## Expected RED (current code)
Current `label` returns the whole key raw when milestoneName has nothing, and regionOf/key fallback exists.
- omitted-route, joined-not-split, unnamed-last-unit tests: `has('only')` is true (name `to exit`), assertion "expected false".
- unitNames tests: option ignored, so X/Y names show `secret:591+tag:46` / `blue key` instead of `soulsphere pair` / `blue card`:
  `includes` assertion fails (for BLUE: "expected name to include 'blue card'", got `adds blue key`).
- unitNames-alone: no milestoneName, names contain raw keys (`adds key:blue-card`): RAW assertion fails.
- fallback-to-milestoneName test: X named now but with raw J nowhere... it fails on `has` only if J is part of the name; X vs Y differ at BLUE so it
  may already pass the `'blue key'` assertion. To make it RED also assert `names.get('Y')` has no `secret:` and add Y2 `[RL,'exit']`
  whose name is `skips soulsphere pair` (current: `skips secret:591+tag:46`).
- mixed set: `has('U')` true (raw-key name), fails; A/B names themselves already match.
- relative test: `has('U')` true (`adds secret:...`), fails; P already `stops at SSG switch` (this assertion is a guard, kept for the pairing).
- no-raw-key test: fails on RAW match for the routes with J / tag:99.
- Rewritten tests (region, key shown, no-options): fail "expected false / size 0, got true / 3".
- Edited fixtures (MS additions, tag:N names, u1..u4) keep their tests GREEN before and after: they are fixture repairs, not RED tests.

## Interfaces assumed
- `autoNames(routes, { milestoneName?, unitNames?, regionOf? })` returns `Map<id, name>`; `unitNames` a plain object `{ [unitKey]: label }`;
  `regionOf` accepted and ignored. Omitted route = no Map entry. Route objects as today (`id, cat, units, finished, name?, autoName?, hasName?`).

## Ambiguities
- A named route whose base-name phrase must mention an unnamed unit of a relative (`skips <unnamed>`, `adds <unnamed>`): the AC does
  not say. The plan pins only the invariant (no raw key). Suggest the code omit that route too (never guess a label), or fall back to
  a phrase without the unit; confirm with the user before AC4.
- Whether `unitNames[key] === ''` counts as named: plan treats empty as unnamed but has no test for it (add if wanted).
- `regionOf` removed as a label source is a decision: the BL28 interview's region fallback was superseded by the "report, not guess" revision.
