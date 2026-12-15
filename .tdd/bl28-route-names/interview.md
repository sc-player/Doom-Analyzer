# BL28 Route names: no raw milestone keys, no numbered duplicates — interview

Confirmed by the user on 2026-12-15.

## From the backlog
BL28 (S): Auto route names in fights.json: raw milestone keys and duplicates. BL23 follow-up, seen after the BL24 retrace of
STRG MAP04: some auto names (`autoNames`) contain raw milestone keys (`tag:4`, `secret:...`) instead of the milestone names,
and two routes can get the same name. Use the names from fights.json `milestones` where they exist, and make duplicates unique.

## Problem
A route's unit is one or more milestones under 2 s apart (key like `got:rocket launcher+got:shotgun+secret:73`).
`autoNames` looks up the whole key in `milestones`, finds nothing and prints it raw: 7 of 32 routes in STRG MAP04
(`skips got:shotgun+tag:7`). Name collisions get a ` 2` suffix, which the user finds ugly.

## Done looks like
No auto route name contains a raw key; no name ends in a bare number; every name in a category is unique. Names read as what the
user would say: memorable pickups and region names place a section for the reader.

## Decisions made during the interview
- Unit labels are stored in fights.json `unitNames` ({ unit key: label }), written by Claude from `stats fights --describe` like
  `milestones`, corrected by the user. Naming is open ended and driven by Claude's reasoning on the data we have: weigh which
  milestone in a unit matters most (a rocket launcher over a shotgun), whether the thing was already obtained earlier in the
  route (a repeat counts for less), and place it with region data ("central hall rocket launcher"). What places a section for the
  reader is memorable pickups and region names (user, 2026-12-15).
- No stored unit name → fallback: the unit's milestone names joined with " + " (each through `milestones`, else the region of a
  unit, else the key's plain text); a raw key with its `kind:` prefix never shows.
- Duplicates: no ` 2` suffix. A colliding base name is extended with the route's next difference from its relative, then where the
  route stops; a number only as a last resort.
- Typed route names stay untouched (as today).

## Scope
- In: `autoNames` (scripts/lib/routecatalogue.mjs) learns `unitNames` and the join fallback and the new uniqueness rule;
  `buildCatalogue`/`routes build` pass them; fights.json schema gets `unitNames`; docs (scripts/CLAUDE.md, CHANGELOG, backlog).
- Out: renaming fights (already named by Claude), region names.
- Deferred / to do with the user after the code: write `unitNames` for STRG MAP04 into fights.json (real data: needs approval),
  then rebuild names (`routes build`).
- Assumption to confirm: "sections" in the user's last answer = these units/routes' stretches; fights keep their own names.

## Testing
Unit tests on `autoNames` / `buildCatalogue` with in-memory routes; one slow/integration check on STRG MAP04 that no name has a
raw key or trailing number.
