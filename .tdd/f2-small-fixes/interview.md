# Small fixes (BL2, BL3, BL4) — interview

## From the backlog
- **BL2** prepare-map: `--trace` with a header-only trace crashes, and failed validation checks still exit 0.
- **BL3** applyDehacked clears thing names on every call; prepare-map applies each DEH source in turn, so names from an
  earlier patch are lost (stats are kept).
- **BL4** 78 (SR change texture), 85 (scroll right) and Boom extended specials 142-272 come back as unknown, although
  linespecials.mjs's header says they are covered.

## Decisions (user, 2026-11-27)
- BL2: a failed validation check still writes the map files and validation.json, but prepare-map prints the failed
  checks and exits 1. A header-only (or empty) trace becomes a failed check ("trace has events") instead of a crash.
- BL3: names and stats accumulate across DEH sources in load order; a later patch overrides only what it sets.
- BL4: descriptions taken from the engine source (dsda-doom/prboom2/src: p_spec.c, p_switch.c, p_floor.c etc.), with
  trigger, category and tag use like the existing table; STRG MAP04 map data must stay byte-identical unless it uses one
  of these specials (then only that description changes).
- Fast mode, one commit for the feature (three small ACs).
