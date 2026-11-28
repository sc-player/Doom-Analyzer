# Map-level demo index; categories as views — interview

## From the backlog
**BL11** (Analysis loop, M; absorbs BL10). Store demos per map, each row with the category its file name intends and,
for finished runs, every category it satisfies; category folders become views (category.json, pb.json, progress.csv)
filtered from the map index; `update <map>` covers the whole map folder. Restructures B-15.

## Why (user, 2026-11-27)
"A run counts for all categories it satisfies." Splitting demos by category isn't normalized to the real world: the
demo folder is per map, each demo is replayed once whatever it counts for, and e.g. UV Speed analysis must include
UV Max runs. Tyson/Pacifist/Stroller counting for Max is unlikely but should follow the same rule.

## Satisfied categories (from dsda-doom's analysis.txt flags)
dsda-doom's `-analysis` writes flags (skill, nomonsters, respawn, fast, pacifist, stroller, 100k, 100s,
missed_monsters, missed_secrets, tyson_weapons, turbo, solo_net, coop_spawns, reality, ...) and returns only the most
specific category (`dsda/analysis.c` dsda_DetectCategory: Max > Tyson > Stroller > Pacifist > Speed on skill 4; NoMo /
NoMo 100S; UV Fast, UV Respawn; NM Speed / NM 100S on skill 5; "Other" for turbo, coop_spawns, solo_net, reborn, ExCmd).
The analyzer computes the full set from the same flags without the early returns, e.g. a UV Max run also satisfies
UV Speed (and UV Tyson if tyson_weapons); NoMo 100S also NoMo; NM 100S also NM Speed; UV Fast/UV Respawn separate.
Engine predicates that use values not printed (any_secrets, any_counted_monsters, any_monsters) are approximated from
the printed flags; document where.

## Done looks like
- `data/<wad>/<wad><map#>/`: map-level `index.csv` (every demo on the map, any category; columns add the file name,
  intended category, satisfied categories), `runs/<m><ss.cc>_<file stem>/` (e.g. `0610.17_strg04m-00189`),
  `attempts/attempts.csv`; next to the existing `map/`.
- Category views `data/<wad>/<wad><map#>/<wad><map#><cat>/`: category.json, analysis/pb.json, analysis/progress.csv.
  A view exists for every category seen on the map: intended by a file name, or satisfied by a finished run.
  Finishes = finished runs satisfying the category; attempts = unfinished runs whose file name intends it (≥ attemptMinTics)
  plus its finishes. PB = fastest run satisfying it.
- `add <demo...>` unchanged for the user; `update <map>` (e.g. strg04) processes the map folder (+ Success subfolders);
  `update <category>` still works and means its map. Every add/update recomputes all views of the touched maps.
- Migration: the existing strg04m data (22 run folders, run.json tags, notes.md) moves to the map level; re-running
  `update strg04` rebuilds the index and picks up the other strg04 categories.
- Unchanged guarantees: one replay per demo, incremental (rerun writes nothing), still-recording/incomplete handling,
  fork only, user folder read-only, lower-case names.

## Decisions
- Fast mode, commit per AC batch.
- Run folders `<m><ss.cc>_<file stem>`; views for every category seen; update takes a map or a category.
- BL2 (separate feature): prepare-map writes files and exits 1 on a failed check; header-only trace → failed check.

## Additions (user, 2026-11-27)
- Layout printed and agreed; `attempts.csv` is flat at the map level, next to `index.csv` (no attempts/ folder).
- Categories are written as DSDA letter codes everywhere in the data (m, t, p, str, f, r, o, os, n, s), not names
  ("UV Max"); full names only for display, later.
- UV Speed has no letter and is never written: "any demo would satisfy uv speed, so uv speed is just assumed".
  Rule: a finished run on skill 4 without -nomonsters/-fast/-respawn that dsda-doom does not call "Other" counts for
  UV Speed implicitly. `satisfied` lists only lettered codes (e.g. "m;t"; empty = UV Speed only); NoMo/NM/Fast/Respawn
  runs list their codes and do not count for speed; an "Other" run satisfies nothing (recorded so it can be told apart).
- UV Speed view folder: following the <wad><map#><code> rule with no code gives data/strg/strg04/strg04/ (a view
  folder inside the map folder, named like the demos strg04-NNNNN). Consistent but easy to confuse; the plan states it
  and the user can rename it at approval.
- Anything else: nothing further ("Real quick before we start" → layout; then proceed).
