# BL16 step 2 — ammo across the route: interview (decided by the agent, cowboy mode, 2026-11-30)

No user interview: the orchestrator delegated every design decision. Questions and the answers chosen:

- Where does the code live? A new pure module `scripts/lib/ammo.mjs` (timeline.mjs is already long); it works on
  `parseTrace` rows (scripts/lib/trace.mjs), which carry `weapon` and `ammo` on every row.
- How is ammo spent / picked up measured? From the ammo columns of every row in file order (tic rows and event rows):
  each drop between consecutive rows is spent, each rise is picked up. Event rows make the steps finer than tic rows,
  so a pickup and a shot in the same tic rarely cancel. Fire rows show ammo before the shot; that is fine because the
  next row shows the drop.
- Which rows belong to a stretch [start, end)? Rows whose tic is in it. Held at entry = the ammo on the last row
  before the stretch (the first row's ammo when there is none: the start ammo). Held at exit = the last row inside it.
  So entry + picked up - spent = exit, per type.
- What is a region visit's stretch? regionRoute drops brief visits and joins repeats, so visits do not tile the run.
  Visit i covers [enter_i, enter_{i+1}) (the last one to the end), so every row counts in exactly one visit and a
  visit's exit equals the next one's entry. The visit's `tics` (time in the region) stay as regionRoute gives them.
- Time on each weapon: tic rows' `weapon` column (the ready weapon), counted per stretch. Fire count: `fire` rows,
  by `detail.weapon` (the weapon column as fallback).
- Ammo keys stay generic in data (clip, shell, misl, cell); text output labels them per WAD (`ammoLabels(wad)`):
  vanilla bullets/shells/rockets/cells, STRG bullets/shells/40mm/.223 (short forms for narrow columns). Weapon names
  are vanilla (fist, pistol, shotgun, ...) until step 3 brings per-WAD weapon data.
- CLI: `query.mjs <map> ammo <run> [--json]` (needs regions, like `route`). Text: one row per visit (at, region, time,
  one column per ammo type `entry->exit -spent +picked`, main weapons with time and fire count), then run totals.
- compare --by regions: `ammo` (spent per type) on each side of each segment in --json; text columns `a ammo`,
  `b ammo` (short labels, non-zero types only).
- The WAD for labels: the run's `wad` column in index.csv, else the map path's first part.
