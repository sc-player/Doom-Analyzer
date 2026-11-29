# Folder-based demo identity (BL12) — interview


Confirmed by the user on 2026-11-29 ("I think that's it thanks").
## From the backlog / user (2026-11-29)
"The name when submitted to dsda is <wadname, which could be anything><2 digit mapnumber><category code, if not uv
speed>-<time>. When I record, it just adds a rolling unique number in place of time so they don't overwrite. ... rely on
demos that are for the same map to have the same wadname/mapnumber combo, and we can rely on the category code unless
there's a mistake ... add a method to fix mistakenly named demos ... the real information is in the folder structure,
just treat all demos in the same folder as the same map/wad combo. Also, we don't pull anything from subfolders."
"users could name their demos whatever they want ... if we did add code specifically around my demo names, we should
remove that, and just treat the name as the identifying string."

## Done looks like
1. The folder is the map. Map key = the demo's folder path relative to the demo dir (e.g. `strg/strg04`); data lives at
   `data/<same path>/`. `update <path>` (path only, relative to the demo dir, e.g. `update strg/strg04`) reads only the
   .lmp files directly in that folder — no subfolders. `add <demo>` uses the demo's folder. A demo outside the demo dir
   is placed by the WAD/map recorded in it (registry id + map → data/<id>/<id><map#>/), as today.
   The WAD/map inside each demo are a check only: a demo whose recorded WAD/map differs from the folder's other demos
   is flagged in its report line (not moved).
2. The file name (without .lmp, lower case) is the identifier: run folders `<mmss.cc>_<name>`; index/attempts keyed by
   file; ordering by recording time (mtime), not a parsed number. Remove the number column's role in identity, the
   `-NNNNN` parsing for identity and the `-00000` rule.
3. Intended category = the letters right after the map number in the name (map number = 2 digits, or ExMy for Doom 1
   maps), up to the first '-' or the end: `strg04m-00189` → m, `anything04os-x` → os, `strg04-0257` → UV Speed ('').
   A name that doesn't fit → intended unknown: the demo is indexed and its attempts are recorded, but it isn't counted
   in any view's attempts. Finishes still count for every category they satisfy.
4. Fix misnamed demos: tracked `data/<map>/intent.csv` (columns file,code; code '' = UV Speed) overrides the intended
   category from the name; views are recomputed from it on every update (no replay needed).
5. Folded-in BL11 review items: only error-free demos create views; one UV Speed rule (countsFor('') uses
   countsForSpeed on the run's analysis flags, or drop countsForSpeed — one rule only); category.json validity check
   (a view's category.json with wrong code/unknown keys/invalid attemptMinTics is reported, not silently used).
   (Changelog "Removed" entry already done in 6d3d814.)
6. strg04 rebuilt with the new rules (one-off) and docs updated (data-layout, CLAUDE.md, backlog, changelog).

## Decisions
- `update` takes a path only (relative to the demo dir).
- `add` of a demo outside the demo dir: placed by its recorded WAD/map.
- Fast mode, commit per batch.
