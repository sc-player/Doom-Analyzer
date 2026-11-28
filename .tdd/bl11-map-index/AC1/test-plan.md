# AC1-AC5 test plan: satisfied categories and playDemo analysis flags

Covers AC1 (UV Max), AC2 (plain skill 4), AC3 (skill-4 modifiers), AC4 (skill 5, Other, missing flags, agreement
with the label) and AC5 (playDemo returns `analysis`). Build batch AC1-AC5, one commit.
Engine reference (read-only): `dsda-doom/prboom2/src/dsda/analysis.c` `dsda_DetectCategory`, `dsda.c` (lines ~352-357
`any_monsters` set on spawn of COUNTKILL / lost soul / boss brain; ~508-511 `100k`, `100s`, `any_counted_monsters`
= totalkills > 0, `any_secrets` = totalsecret > 0).

## Interfaces assumed (contract for the code planner)

In `scripts/lib/category.mjs` (pure, no I/O):

```js
export const CODE_ORDER = ['m', 't', 'str', 'p', 'f', 'r', 'o', 'os', 'n', 's'];
export function satisfiedCategories(flags, totals) // -> string[]
export function countsForSpeed(flags)              // -> boolean
```

- `flags`: the object `parseAnalysis(text)` returns (numbers as numbers: `skill 4`, `nomonsters 0`, `100k 1`,
  `missed_monsters 0`, ..., `category 'UV Max'`), or `null` / `undefined` / `{}` (analysis.txt missing). Flag values
  are read as truthy/falsy (0/1); `missed_monsters` compared `=== 0` after `Number()`.
- `totals`: `{ kills, secrets }`, each either a levelstat string `'<got>/<total>'` (as the playDemo result and
  index rows carry, e.g. `'224/224'`, `'3/3'`) or a plain number = the total. Only the total is used. Missing key,
  `''`, unparsable or `totals` undefined -> total 0.
- Derived (document in code): `anySecrets = secretTotal > 0` (exact for a single map), `anyCounted = killTotal > 0`
  (exact), `anyMonsters = anyCounted` (under-approximation: maps whose only monsters are uncounted).
- `satisfiedCategories` returns lettered codes only, no duplicates, sorted by `CODE_ORDER`, a new array; never `''`.
  It never mutates `flags` (the engine's "stroller cleared when not pacifist" is applied to a local value).
- Rules (no early returns; mirror of dsda_DetectCategory):
  - `[]` if flags missing, `category === 'Other'`, any of `turbo`, `coop_spawns`, `solo_net`, `reborn`, skill not 4/5.
  - Skill 4, more than one of nomonsters/fast/respawn -> `[]`.
  - Skill 4 nomonsters only: `o`; `os` if anySecrets and 100s.
  - Skill 4 respawn only: `r` if 100s and 100k and anyMonsters and (anySecrets or anyCounted); else `[]`.
  - Skill 4 fast only: `f` if max rule (missed_monsters 0 and 100s and (anySecrets or anyCounted)); else `[]`.
  - Skill 4 none: `m` if max rule; `t` if missed_monsters 0 and tyson_weapons and anyCounted; stroller is effective
    only with pacifist; `str` if anyMonsters and effective stroller; `p` if anyMonsters and pacifist.
  - Skill 5: nomonsters -> `[]`; else `n`, plus `s` if anySecrets and 100s (fast/respawn flags ignored, as the engine).
  - **Label union**: if the printed `category` is a lettered label, its code is added (the engine saw values we only
    approximate); a printed `Stroller` also adds `p` (stroller implies pacifist and any_monsters). Label -> code:
    UV Max m, UV Tyson t, Stroller str, Pacifist p, UV Fast f, UV Respawn r, NoMo o, NoMo 100S os, NM Speed n,
    NM 100S s; `UV Speed` adds nothing. Not applied when an Other condition above holds.
  - No `category` key (older output): judged from the flags alone.
- `countsForSpeed(flags)`: true iff flags present, `category` is not `'Other'` (an absent key is allowed), none of
  turbo/coop_spawns/solo_net/reborn, skill 4, and none of nomonsters/fast/respawn. (Equals "satisfied contains none of
  o os f r n s and not Other" of the feature plan; whether the run finished is the caller's concern, AC10.)

In `scripts/lib/dsda.mjs`:
- `playDemo(...)` result gains `analysis`: `parseAnalysis(text)` of the work dir's `analysis.txt` when that file
  exists (also for unfinished replays), else `null` (initialised `null`, so early failures such as a missing footer
  also return `null`). `category` keeps its current derivation. `scripts/demo.mjs` playback writes explicit
  `PLAYBACK_COLS`, so the new key does not leak into its CSV.

## Files

- `test/unit/category.test.mjs` (extend): add `satisfiedCategories`, `countsForSpeed`, `CODE_ORDER` to the existing
  destructure from the `category` namespace (a missing export is just `undefined`, no import error); add
  `parseAnalysis` to the `demo.mjs` import; add `readFileSync` from `node:fs`. New `describe('satisfiedCategories')`.
  Local builders (no new helper file):
  ```js
  const FLAGS_189 = parseAnalysis(readFileSync(new URL('../fixtures/analysis-189.txt', import.meta.url), 'latin1'));
  const F = (over = {}) => ({ ...FLAGS_189, ...over });          // 189 flags with overrides
  const T = (k, s) => ({ kills: `${k}/${k}`, secrets: `${s}/${s}` });
  const LABEL_CODE = { 'UV Max': 'm', 'UV Tyson': 't', Stroller: 'str', Pacifist: 'p', 'UV Fast': 'f',
    'UV Respawn': 'r', NoMo: 'o', 'NoMo 100S': 'os', 'NM Speed': 'n', 'NM 100S': 's' };   // test-local, not CATEGORIES
  ```
  Cases are one table `CASES = [{ name, flags, totals, want, speed }]` with a `test()` per row asserting
  `assert.deepEqual(satisfiedCategories(flags, totals), want)` and `assert.equal(countsForSpeed(flags), speed)`,
  plus the agreement test iterating the table. Every row's `category` is the label dsda-doom would print for those
  flags on such a map (checked against analysis.c when writing the row).
- `test/unit/dsda.test.mjs` (extend `describe('playDemo with fake dsda-doom')`): reuses `stubSandbox`,
  `useScenario`, `LEVELSTAT`, `ANALYSIS`; import `parseAnalysis` is not needed (expected object written literally).
- Fixtures: `test/fixtures/analysis-189.txt`, `levelstat-189.txt` (existing). No new helpers or fixtures.

## Cases

Defaults: `F()` = skill 4, no modifiers, pacifist 0, stroller 0, 100k 1, 100s 1, missed_monsters 0, tyson_weapons 0,
turbo/solo_net/coop_spawns/reborn 0, category 'UV Max'. "speed" = expected `countsForSpeed`.

### AC1 (category.test.mjs)
| # | Test name | Setup (flags / totals) | Assertion |
|---|---|---|---|
| 1 | CODE_ORDER lists the lettered codes in index order | - | `deepEqual(CODE_ORDER, ['m','t','str','p','f','r','o','os','n','s'])` |
| 2 | a UV Max run satisfies m and counts for UV Speed | `F()`, `T(224,3)` | `['m']`, speed true |
| 3 | a UV Max run with tyson weapons also satisfies t | `F({tyson_weapons:1})` (label UV Max), `T(224,3)` | `['m','t']`, speed true |
| 4 | totals may be given as plain numbers | `F()`, `{kills:224, secrets:3}` | `['m']` |

### AC2 (plain skill 4)
| # | Test name | Setup | Assertion |
|---|---|---|---|
| 5 | a run with missed monsters and no special flags is UV Speed only | `F({missed_monsters:5,'100k':0,tyson_weapons:1,category:'UV Speed'})`, `T(224,3)` | `[]`, speed true |
| 6 | tyson needs no missed monsters, tyson weapons and counted monsters, not 100s | `F({'100s':0,missed_secrets:1,tyson_weapons:1,category:'UV Tyson'})`, `{kills:'224/224',secrets:'2/3'}` | `['t']`, speed true |
| 7 | tyson is not satisfied on a map without counted monsters | `F({'100s':0,tyson_weapons:1,category:'UV Speed'})`, `T(0,0)` | `[]`, speed true |
| 8 | a pacifist run with missed monsters satisfies p | `F({pacifist:1,missed_monsters:3,'100k':0,category:'Pacifist'})`, `T(224,3)` | `['p']`, speed true |
| 9 | a stroller run satisfies str and p | `F({pacifist:1,stroller:1,missed_monsters:3,'100k':0,category:'Stroller'})`, `T(224,3)` | `['str','p']`, speed true |
| 10 | stroller without pacifist counts as nothing, as the engine clears it | `F({stroller:1,missed_monsters:3,'100k':0,category:'UV Speed'})`, `T(224,3)`; keep a `structuredClone` of flags | `[]`; flags `deepEqual` the clone (not mutated) |
| 11 | pacifist and stroller need monsters on the map | `F({pacifist:1,stroller:1,category:'UV Speed'})`, `T(0,0)` | `[]`, speed true |
| 12 | max, tyson, stroller and pacifist together are listed in code order | `F({tyson_weapons:1,pacifist:1,stroller:1})` (UV Max), `T(10,1)` | `['m','t','str','p']` |
| 13 | max is satisfied by secrets alone on a map without counted monsters | `F({pacifist:1})` (UV Max), `T(0,2)` | `['m']` (anyMonsters approximated false, so no p), speed true |
| 14 | max is satisfied by counted monsters alone on a map without secrets | `F()`, `T(224,0)` | `['m']` |
| 15 | max needs secrets or counted monsters | `F({category:'UV Speed'})`, `T(0,0)` | `[]`, speed true |
| 16 | the printed Stroller label adds str and p where monsters are uncounted | `F({pacifist:1,stroller:1,category:'Stroller'})`, `T(0,0)` | `['str','p']` |
| 17 | the printed Pacifist label adds p where monsters are uncounted | `F({pacifist:1,missed_monsters:2,'100k':1,category:'Pacifist'})`, `T(0,0)` | `['p']` |

### AC3 (skill-4 modifiers)
| # | Test name | Setup | Assertion |
|---|---|---|---|
| 18 | a nomonsters run with all secrets satisfies o and os, not UV Speed | `F({nomonsters:1,category:'NoMo 100S'})`, `T(0,3)` | `['o','os']`, speed false |
| 19 | a nomonsters run missing a secret satisfies o only | `F({nomonsters:1,'100s':0,missed_secrets:1,category:'NoMo'})`, `{kills:'0/0',secrets:'2/3'}` | `['o']`, speed false |
| 20 | nomonsters 100S needs secrets on the map | `F({nomonsters:1,category:'NoMo'})`, `T(0,0)` | `['o']` |
| 21 | a fast run under the max rule satisfies f only | `F({fast:1,tyson_weapons:1,category:'UV Fast'})`, `T(224,3)` | `['f']` (no m, no t), speed false |
| 22 | a fast run that misses monsters satisfies nothing | `F({fast:1,missed_monsters:2,'100k':0,category:'Other'})`, `T(224,3)` | `[]`, speed false |
| 23 | a respawn run under the respawn rule satisfies r only | `F({respawn:1,category:'UV Respawn'})`, `T(224,3)` | `['r']`, speed false |
| 24 | respawn allows missed monsters when every counted kill was made | `F({respawn:1,missed_monsters:4,category:'UV Respawn'})`, `T(224,3)` | `['r']` |
| 25 | a respawn run without 100k satisfies nothing | `F({respawn:1,'100k':0,missed_monsters:4,category:'Other'})`, `T(224,3)` | `[]`, speed false |
| 26 | a respawn run on a map without monsters satisfies nothing | `F({respawn:1,category:'Other'})`, `T(0,0)` | `[]`, speed false |
| 27 | the printed UV Respawn label adds r where monsters are uncounted | `F({respawn:1,category:'UV Respawn'})`, `T(0,2)` | `['r']` |
| 28 | nomonsters with fast satisfies nothing | `F({nomonsters:1,fast:1,category:'Other'})`, `T(0,3)` | `[]`, speed false |
| 29 | fast with respawn satisfies nothing | `F({fast:1,respawn:1,category:'Other'})`, `T(224,3)` | `[]`, speed false |
| 30 | nomonsters, fast and respawn together satisfy nothing | `F({nomonsters:1,fast:1,respawn:1,category:'Other'})`, `T(0,3)` | `[]`, speed false |

### AC4 (skill 5, Other, missing flags, label agreement)
| # | Test name | Setup | Assertion |
|---|---|---|---|
| 31 | a nightmare run with all secrets satisfies n and s | `F({skill:5,category:'NM 100S'})`, `T(224,3)` | `['n','s']`, speed false |
| 32 | a nightmare run missing a secret satisfies n only | `F({skill:5,'100s':0,missed_secrets:1,category:'NM Speed'})`, `{kills:'224/224',secrets:'2/3'}` | `['n']` |
| 33 | NM 100S needs secrets on the map | `F({skill:5,category:'NM Speed'})`, `T(224,0)` | `['n']` |
| 34 | nightmare ignores the fast and respawn flags | `F({skill:5,fast:1,respawn:1,category:'NM 100S'})`, `T(224,3)` | `['n','s']` |
| 35 | a nightmare run with nomonsters satisfies nothing | `F({skill:5,nomonsters:1,category:'Other'})`, `T(0,3)` | `[]`, speed false |
| 36-39 | a run with <turbo / coop_spawns / solo_net / reborn> satisfies nothing | `F({<flag>:1,category:'Other'})`, `T(224,3)` (4 rows) | `[]`, speed false |
| 40 | a run dsda-doom calls Other with clean flags satisfies nothing (ExCmd) | `F({category:'Other'})`, `T(224,3)` | `[]`, speed false |
| 41-43 | a skill <1 / 2 / 3> run satisfies nothing | `F({skill:N,category:'Other'})`, `T(224,3)` (3 rows) | `[]`, speed false |
| 44-46 | missing flags (<null / undefined / {}>) satisfy nothing | flags `null`, `undefined`, `{}`; `T(224,3)` | `[]`, speed false |
| 47 | flags without a category line are judged from the flags alone | `F()` minus `category`, `T(224,3)` | `['m']`, speed true |
| 48 | the printed label adds its code when totals are missing | `F()` (UV Max), totals `undefined` | `['m']` (max rule fails on totals 0, label union adds m), speed true |
| 49 | every lettered label printed by dsda-doom is in the satisfied set | loop over all CASES rows whose `flags?.category` is in `LABEL_CODE` | `satisfiedCategories(...)` includes `LABEL_CODE[label]`; rows labelled `UV Speed` have `countsForSpeed` true; rows labelled `Other` give `[]` and speed false. Message names the row. |

### AC5 (dsda.test.mjs, playDemo with fake dsda-doom)
| # | Test name | Setup | Action | Assertion |
|---|---|---|---|---|
| 50 | playDemo returns the parsed analysis flags | scenario files `levelstat.txt` = LEVELSTAT, `analysis.txt` = ANALYSIS | `playDemo(run.lmp)` | `deepEqual(r.analysis, { skill: 4, nomonsters: 0, respawn: 0, fast: 0, pacifist: 0, stroller: 0, reality: 0, almost_reality: 0, reborn: 0, '100k': 1, '100s': 1, missed_monsters: 0, missed_secrets: 0, weapon_collector: 0, tyson_weapons: 0, turbo: 0, solo_net: 0, coop_spawns: 0, category: 'UV Max', signature: 1 })`; `r.category === 'UV Max'`; `r.finished === true`; `r.message === ''` |
| 51 | playDemo without analysis.txt returns analysis null | files: levelstat only | `playDemo` | `r.analysis === null` (strict); `r.finished === true`; `r.category === ''`; `r.time === '6:10.17'`; `r.message === ''` |
| 52 | playDemo returns the analysis flags of an unfinished replay | files: analysis only | `playDemo` | `r.finished === false`; `r.analysis.skill === 4`; `r.analysis.category === 'UV Max'`; `r.category === 'UV Max'` (as today) |
| 53 | playDemo returns analysis null when dsda-doom is never launched | existing no-footer demo setup (`bare.lmp`) | `playDemo` | `r.analysis === null`; message matches `/no footer CMDLINE/` |

## Expected RED

- Tests 1-49 (category.test.mjs): `satisfiedCategories` / `countsForSpeed` / `CODE_ORDER` are not exported, so the
  destructured names are `undefined`. Test 1: `AssertionError: Expected values to be strictly deep-equal: undefined
  !== [ 'm', ... ]`. Tests 2-49: `TypeError: satisfiedCategories is not a function` (test 49:
  same TypeError on its first row). No other test in the file is affected (namespace import, no load error).
- Test 50: `AssertionError: Expected values to be strictly deep-equal: undefined !== { skill: 4, ... }` (the
  `r.category` / `finished` assertions come after and already hold; put the `analysis` assertion first).
- Test 51: `AssertionError: Expected values to be strictly equal: undefined !== null` (strict `equal`).
- Test 52: `TypeError: Cannot read properties of undefined (reading 'skill')` - acceptable; to get an assertion
  failure instead, first `assert.equal(typeof r.analysis, 'object')` + `assert.notEqual(r.analysis, null)`:
  `'undefined' !== 'object'`. Prefer the assertion form.
- Test 53: `undefined !== null`.
- Already-passing check: none of 1-53 can pass today (no export, no `analysis` key). The existing 534 tests stay green
  (`npm test` currently 534/534 pass).

## Edge cases and decisions (for the reviewer)

- **Totals shape**: levelstat strings or numbers; only totals matter (`got` is already in 100k/100s/missed flags).
  Lets AC7 pass the play result or index row directly: `satisfiedCategories(play.analysis, play)`.
- **Label union** (tests 16, 17, 27, 48, 49): makes "the printed lettered code is always in the set" true by
  construction where anyMonsters is under-approximated (lost-soul-only maps) or totals are missing; `Stroller`
  also adds `p`. It never adds anything to an Other case.
- **UV Speed helper** is `countsForSpeed(flags)` (flags only, no totals; finished-ness stays with AC10 `countsFor`).
  An absent `category` key does not block speed (test 47); `'Other'` does.
- `stroller` printed 1 with `pacifist` 0 cannot come from dsda-doom (cleared before printing) but is handled as the
  engine does (test 10), without mutating the input.
- Skill-5 `fast`/`respawn` flags are ignored, as in the engine (test 34).
- `weapon_collector`, `reality`, `almost_reality`, `signature` are ignored (col dropped; Reality out of scope).
- Unparsable totals (e.g. `'abc'`) count as 0; not separately tested (covered by the undefined-totals path, test 48).

## Decisions at approval (orchestrator, fast mode)
All as proposed (label union, flags-only countsForSpeed, engine-faithful skill 5 / respawn / stroller handling).
