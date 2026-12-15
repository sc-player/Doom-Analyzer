# BL28 Route names: no raw milestone keys, no numbered duplicates — feature plan

Source: `interview.md` (confirmed 2026-12-15). Revised 2026-12-15: units must be named by Claude; a gap is reported, not guessed.

## Summary
A unit is named when fights.json `unitNames` has an entry for its key (Claude-written, user-corrected) or it is one milestone
with a name in `milestones`. A route whose units are all named gets an auto name built from the unit labels; a route with an
unnamed unit gets no auto name (it shows its id). `routes build`, `routes list` and `stats brief` report the unnamed units
(key, milestone names, regions, routes). A colliding name is extended with the route's next difference and where it stops,
never a number. Typed names are untouched. A report, not a failure (user, 2026-12-15).

## Findings from the code
- `autoNames` (scripts/lib/routecatalogue.mjs:110) is called only by `buildCatalogue` (line 172), which is called only by
  `routes build` (scripts/query.mjs:749). `category.mjs` runs `routes build`. `routes list` shows the stored `name`.
- `label(k)` looks up the whole unit key, so joined keys (`a+b`) print raw. Duplicates get ` 2` in the loop at line 128.
- `mergeRoutes`/`buildCatalogue` spread the doc, so a new top-level `unitNames` survives rebuilds; only a test is needed.
- Existing autoNames tests (test/unit/routecatalogue.test.mjs:641-840) use whole-key names via `milestoneName`; keep them green.
- A route with no name shows its id (`catalogueRoutes`: name = id when unnamed).

## Acceptance criteria
Built in order. None writes real data (data/runs/strg/strg04/fights.json is only read).

### AC1: A route with an unnamed unit gets no auto name, and never a raw key
- Given routes whose units include joined keys no stored name covers, and a milestoneName that knows single milestones
- When autoNames names them
- Then a unit is named by a `unitNames` entry, else by milestoneName on the whole key (a single milestone); a route that has an
  unnamed unit is left out of the result (typed names unaffected); no returned name contains a raw key (kind: prefix)
- Tier: unit. Touches: scripts/lib/routecatalogue.mjs, test/unit/routecatalogue.test.mjs. Depends on: none

### AC2: Stored unit names win and survive rebuilds
- Given a doc with unitNames and milestones, and runs that build routes
- When buildCatalogue rebuilds (twice)
- Then unitNames are read from the doc (before milestones), the output keeps unitNames and milestones, routes whose units are
  all named get names built from the labels, typed names stay, a second build changes nothing; routes build needs no new input
- Tier: unit. Touches: scripts/lib/routecatalogue.mjs, test/unit/routecatalogue.test.mjs. Depends on: AC1

### AC3: The unnamed units are reported
- Given a catalogue with unnamed units
- When routes build, routes list or stats brief runs
- Then each lists the unnamed units: key, the parts' milestone names, the regions where known, and the routes that contain it
  (JSON: `unnamedUnits` extra, `rows` unchanged); nothing when all are named; exit 0; `buildCatalogue` returns the list
  (`unnamed`)
- Tier: unit (pure list) + CLI unit tests. Touches: routecatalogue.mjs, scripts/query.mjs, scripts/lib/brief.mjs, tests
- Depends on: AC2

### AC4: Colliding names are made unique by the next difference, then where the route stops, never a bare number
- Given routes of one category with equal base names (or equal to a typed name)
- When autoNames names them
- Then the base is extended with the route's next difference, else `stops at <x>`; a number only if still not unique; names are
  unique per category, deterministic, independent of input order; the ` 2` suffix is gone where extension resolves it
- Tier: unit. Touches: routecatalogue.mjs, test (replace tests asserting ` 2`). Depends on: AC1

### AC5: STRG MAP04 read-only check
- Given the real fights.json (read only, skip when missing)
- When buildCatalogue runs in memory on a copy, with and without unitNames
- Then no auto name has a kind: key or ends in a bare number, names are unique per category, and the unnamed list holds exactly
  the joined units with no unitNames entry
- Tier: integration. Touches: test/integration (new). Depends on: AC1-AC4

### AC6: Docs, changelog and backlog
- Given AC1-AC5 green
- When docs are updated
- Then scripts/CLAUDE.md (auto names, unitNames schema and naming rule, unnamed report, duplicate rule), CHANGELOG [Unreleased]
  citing BL28, docs/backlog.html (BL28 removed, republished; follow-ups added)
- Tier: docs. Depends on: AC5

## Out of scope
- Renaming fights, region names, typed route names.
- Naming the real units: after the code I write unitNames into STRG MAP04's fights.json and rerun routes build (with the user's
  approval, judgement work reviewed together); not an AC.
