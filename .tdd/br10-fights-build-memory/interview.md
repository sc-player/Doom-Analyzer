# BR10: `stats fights --build` memory

From the backlog: not listed there; found 2026-12-17 on Holy Hell MAP01 (2,176 demos): the build that closes `category.mjs update` ran out of
memory (4 GB heap) and the fight data was not built.

Cowboy mode (user): no per-step approvals.

## Cause (measured)
- `fights --build` loaded every attempt in full (timeline, region per tic, state rows) through `all()`, twice: once for the
  records it feeds `fightData`, once more to work out which routes each run follows (`reach`). 3.98 GB held at once.
- `stateFromTrace` kept one object per state row.

## Decisions
- Each attempt is read once, reduced to the small record `fightData` needs (milestones, units, region visits, kills, state
  lookup) and dropped (`eachAttempt` in `load`). The route-following units (`unitsKept`) are computed in the same pass.
- The state lookup keeps rows compactly: a row that repeats the state before is dropped, the rest are Int32 columns.
- Output identical to before (checked: Holy Hell MAP01's fight-data.json byte-identical).
- `stats attempts` and `stats fights --describe` take the same path (user, 2026-12-17: fix them too); their output is unchanged (STRG MAP04, old code against new).

## Tests
- `test/unit/query-fights-memory.test.mjs`: 24 attempts of 40,000 tics built under a 150 MB heap (RED: heap out of memory).
