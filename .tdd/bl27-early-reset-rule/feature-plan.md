# BL27: one early-reset rule for every command — feature plan

Source: `interview.md` (confirmed 2026-12-14).

## Summary
An attempt with no completed milestone unit is on no route in every command. `fightData` stops putting it on the finished
routes (or on all routes), so `stats attempts` and the stored `fight-data.json` agree with `routes list` and `routes deaths`
(where it is already in `none`). The docs say so, and a slow cross check ties `stats attempts` to `routes list` on the real
STRG MAP04 data.

## What the code does now and after (read from the code)
The change is one deletion: the `else if (!keys.length)` branch in `fightData` (`scripts/lib/fightdata.mjs` l.57-60). The
`else` branch that follows already gives `[]` for such an attempt, because `attemptsByRoute` (`routetree.mjs` l.163) puts an
attempt with `units.length === 0` in `none`. (`keys` is empty exactly when `r.units` is empty.) Nothing else needs a code
change; `attemptsByRoute`, `routes list` and `routes deaths` are untouched.

For an attempt with no completed unit (an early reset or a death before the first milestone unit):

| field | before | after |
|-------|--------|-------|
| `attempts[].routes` | every finished route (every route when none is finished) | `[]` |
| `attempts[].endedIn` | set (`endedIn` is only set `when on.length`): the first fight of those routes, or `undecided` when the routes' first fights differ, or `pastRoute` | `null` (the existing code path for `on = []`) |
| `attempts[].through` | `[]` (no fight completed) | `[]`, with one exception below |
| `summary` | `onRoutes` +1 | `noRoute` +1 instead; `undecided` -1 where it was undecided; `attempts` unchanged |
| `routes[].attempts` (and `stats attempts` "route X: N attempts") | listed on each of those routes | not listed |
| route item `start` milestone (`reached`, `median`) | counts it (tic 0) | does not |
| route fight item of the first stretch (from `start`) | `entered`, and `died` or `reset`, +1 per route; its start state enters `stateIn.median` | none of it |
| catalogue `fights[]` for the first-stretch fight | `entered`, `died` / `reset` (or `undecided`) +1, once | none of it |
| catalogue `milestones[]` | unchanged (counted over every run's `ms`, not through `on`) | unchanged |
| `routes list` / `routes deaths` | already `none` | unchanged |

The exception: an attempt whose milestones were reached but whose first unit was left out as possibly incomplete (units
empty, `ms` not) used to get `through` filled from `attemptProgress` over `r.ms` (it could be "through" the first fight).
After the change it has no progress at all, so that fight is not credited as got through either. That is consistent with the
rule (an incomplete unit counts as not reached, as `routes list` already treats it), but it is a second small loss.

Real-data effect, estimated read-only from the stored `fight-data.json` (a rough filter: on routes, nothing got through,
ended at the start of the first fight; the exact numbers need a recompute, which is a user-approved step): strg04m about 1
attempt (ends in `opening-grab`, was on 2 routes), strg04o about 4 attempts (`start-to-the-blue-key`, each on 5 routes),
strg04 and strg04os none, strg04p none. `noRoute` in strg04m goes from 2 to about 3, strg04o from 0 to about 4.

Information lost: that the attempt died or reset in the opening stretch is no longer in the fight's `died` / `reset` /
`entered` counts. It stays visible as `summary.noRoute` and, per attempt, in `endTic` and `end`. `map deaths` still counts it
by region (that reads `attempts.csv`, not the fight data). What is gone is the per-fight split of opening-stretch resets
(few attempts on this map, but any category with many instant resets would show it).

## Acceptance criteria
Built in order; each depends only on earlier ones.

### AC1 — fightData puts an attempt with no completed unit on no route
- **Given** a doc with routes (finished and unfinished) whose first fight runs from `start`, and an attempt that died or reset
  before completing any unit (`units: []`, with and without milestones in `ms`)
- **When** `fightData` runs
- **Then** the attempt's `routes` is `[]`, `through` is `[]` and `endedIn` is `null`; it is in no route's `attempts`; it adds
  to `summary.noRoute` and not to `onRoutes` / `undecided` / `pastRoute`; the first fight's catalogue and route counts
  (`entered`, `died`, `reset`, `undecided`) and the `start` milestone item no longer count it; attempts with a completed unit
  and runs are unchanged
- Tier: unit
- Touches: `scripts/lib/fightdata.mjs` (delete the branch; fix the header comment and the "finished routes first" wording),
  `test/unit/fightdata.test.mjs`. Existing pins to change: the shared `runs()` fixture attempt `d0` (expects `routes ['rb','rc']`,
  `endedIn` in `f0`, `summary` `onRoutes 4 / noRoute 1`, `f0` catalogue `[6,5,1,0]`, route `rb.attempts ['d0','d1','d2']`,
  `f0` item `[4,3,1]`): after the change `routes []`, `endedIn null`, `onRoutes 3 / noRoute 2`, `f0` `[5,5,0,0]`, `rb.attempts
  ['d1','d2']`, `f0` item `[3,3,0]`. New tests: an attempt with units empty but `ms` set (not through the fight); an unfinished-only
  doc (no finished route) gets `[]` too.
- Depends on: —

### AC2 — stats attempts and the CLI tests agree with routes list and routes deaths
- **Given** the CLI fixtures where an attempt completes no unit (st04m601 in `query-routes-deaths`, `query-attempts-as-runs`,
  `query-route-select`, `query-fights*`)
- **When** `stats attempts` (text and `--json`) and `stats fights --build` run
- **Then** that attempt is on no route in them (the same as `routes list` `none`); per route its attempts equal `routes list`
  and `routes deaths` attempts (no "plus the early resets" exception); the text summary counts it under "fit no route"
- Tier: integration (CLI fixtures, `test/unit/query-*.test.mjs` as they are written)
- Touches: `test/unit/query-routes-deaths.test.mjs` (test at l.199 "stats attempts adds the early resets to the finished routes":
  rename and expect `record` = 2, equal to `routes list`; delete the comment about the fight data's rule), the other query tests
  only if the run shows they pin the old rule (`query-route-select` l.45 and l.116 name st04m601 on `attempts-only`: check
  whether it completes a unit there; no change expected), `query-attempts-as-runs` l.308 summary (no change expected: that
  fixture has no unit-less attempt on a route). No `query.mjs` change expected.
- Depends on: AC1

### AC3 — slow cross check on the real STRG MAP04 data
- **Given** the real `data/runs/strg/strg04` data and its fights.json, computed live (`--build` is not run, nothing written)
- **When** `stats attempts --cat m` and `routes list --cat m` run (JSON), for the user and (if the data has them) `--owner`
- **Then** for every route in both, the attempt names on it in `stats attempts` (`routes[].attempts` is a count there, so use
  the `attempts[]` rows' `routes` lists) equal `routes list`'s `attempts`, and the attempts in no route in `stats attempts`
  (`attempts[].routes` empty) equal `routes list` `none`
- Tier: integration (slow, `test/slow/query-cross.test.mjs`, reads real data, skips when missing)
- Touches: `test/slow/query-cross.test.mjs`. Note: `stats attempts` reads the stored `fight-data.json` or recomputes? Check in
  `query.mjs` l.1580-1595 before writing the test; if it reads the stored file, the check only passes after the approved
  regeneration, so the test must compute from the same source `routes list` uses or run after the regeneration.
- Depends on: AC1

### AC4 — docs, changelog, backlog
- **Given** the rule is implemented
- **When** the docs are updated
- **Then** `scripts/CLAUDE.md` loses "except for an attempt with no completed unit ... (BL27 asks whether to align it)" (l.253-255)
  and the fight-data paragraph says an attempt with no completed unit is on no route (`endedIn` null, counted in `noRoute`);
  `CHANGELOG.md` has an `[Unreleased]` entry citing BL27 (Changed: stats attempts / fight-data.json; the counts it moves);
  `docs/backlog.html` has BL27 removed (republish the artifact); `docs/query-audit.html` l.45 and l.50 follow-up wording is
  checked (it names BL27 as open and says `stats attempts` counts by the old rule; update or add a dated note, republish)
- Tier: none (docs; a grep check that no doc still says "finished routes only" for the fight data)
- Touches: `scripts/CLAUDE.md`, `CHANGELOG.md`, `docs/backlog.html`, `docs/query-audit.html`, `.tdd/bl27-early-reset-rule/state.json`
- Depends on: AC1, AC2

## Out of scope
- `attemptsByRoute`, `routes list`, `routes deaths` (already `none`), other BL items.
- Regenerating the real `fight-data.json` files (every view of `data/runs/strg/strg04` and the players'): a user-approved
  step after the code is done (`category.mjs update`), not an AC. The slow cross check (AC3) must not depend on it unless
  the open question below says it reads the stored file.

## Risks
- Stored `fight-data.json` files are stale until regenerated: `stats attempts` shows the old rule on real data until then →
  ask the user to approve the regeneration at the end; mention it in the changelog entry.
- A test that pins the old rule is missed → grep `st04m601`, `noRoute`, `onRoutes` after AC1 and run `npm test`.
- Attempts with `ms` but no complete unit lose a "got through" credit (see above) → stated in the changelog.

## Open questions
- Alternative worth proposing: keep `routes` empty but record the attempt in a "before the first milestone" bucket
  (e.g. `endedIn: { fight: null, beforeFirstUnit: true, tic, cause }`, and a `summary.beforeFirstUnit` count), without putting it
  on any route or in any fight's counts. This keeps the cause and tic per attempt in the data (today a `noRoute` attempt has
  `endedIn: null`, the same as an attempt on no route that matches nothing) and costs one field and one summary count. It
  would not change `routes list` / `routes deaths` or any per-fight counts. The decision stands as written (on no route,
  `endedIn` null); the bucket is optional and should be proposed to the user as a follow-up, not built here.
- Does `stats attempts` read the stored `fight-data.json` or compute from the traces? (affects AC3, see above; the planner
  did not trace `query.mjs` `stats attempts` fully.)
- The exact count of attempts changed on real data comes only from a recompute; approve a read-only dry run into `output/`
  (not `data/`) to give the user exact numbers before the regeneration?
