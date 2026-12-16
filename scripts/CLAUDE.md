# Commands in scripts/

One section per command: what it does, its options, what it writes, and the rules for using it. Read a command's section
before running it, inside the workflow (`workflow.md`) or on its own. Rules marked with a date were settled with the user;
they are the project's rules for every WAD and map. When the user settles a new rule, add it under its command (with the
date) in the same commit as the work.

Shared code is in `scripts/lib/` (pure where possible: buffer/text in, data out; I/O stays in the commands).

## General rules (every command)
- Replays use the analyzer's fork only (submodule build); the user's exe only via `DRA_DSDA_EXE`. Each replay runs with
  its own `-config`/`-data`/`-save` in a temp work folder: never write the user's dsda-doom folder (or next to any exe).
- Lower-case names for everything the tools write (regions, fights, routes).
- Comparability is judged case by case (2026-12-05): no automatic fairness rule; every best shows the kills behind it,
  and a best that did less work than the PB is read as such.
- Each run is analysed at the complevel it was recorded at (2026-12-06), even when that complevel is invalid for the WAD.

## demo.mjs: register | triage | playback | trace
- `register <wad file>`: adds a WAD to `data/wads.json` from its file alone (the WAD ingest's first step): an entry named
  after the file, or the cosmetic list for a WAD without maps or gameplay lumps. The registry is identity only (user,
  2026-12-06): footer `-file` set, aliases for renamed files, no complevel (an entry with one is an error); IWAD-only runs
  are plain entries keyed by id (`"doom": {"files": []}`). Ids are returned as written; file names match
  case-insensitively without extension.
- `triage <folder> --filter ... [--min-tics N]`: static header + tic count; `--min-tics N` leaves out demos shorter than N tics (an unreadable demo stays, so its error shows; BR1). Discards runs too short to finish. Its wadFlag notes
  `complevel N (<id> COMPLVL: M)` when a demo differs from its WAD's COMPLVL lump, else `complevel N (most <id> demos: M)`
  when it differs from the most common level of the set. The complevel is per demo: its Boom/MBF header level, else its
  footer `-complevel`, else the vanilla level.
- `playback <folder> --min-tics N [--jobs]`: headless replay: finished? real level time, K/I/S, category. Replays pass only
  `-iwad`/`-file`/`-deh`: dsda-doom applies the footer's `-complevel`, `-set` and gameplay flags itself
  (`dsda/exdemo.c`), so passing them would change nothing (B-02).
- `trace <demo> --out <f> [--detail <f>]`: one traced replay (the event log, and the detail trace with `--detail`).
- Renamed WADs (`sod.wad`, `MSCP.wad`, `mscp.wad`) are identified through aliases but stay out of analysis (BB4).

## prepare-map.mjs: map prep
`node scripts/prepare-map.mjs`: parses geometry, things and line specials, resolves tag → sector effects, finds teleport
closets and their triggers, keys, secrets and the exit; every `things.json` row carries the thing's spawn `sprite` (from the engine's `info.c` with DEHACKED applied, `null` for markers and unknown types: BL26), which `map weapons` uses to find a monster's health and advice; writes `data/runs/<wad>/<wad><map#>/map/` and
`data/runs/<wad>/wad.json`. Once per map; redo only if the WAD changes. A change to its output means regenerating
`data/runs/strg/strg04/map` (the trace integration test compares it).

## textures.mjs: texture review
`node scripts/textures.mjs <map>` draws the textures the map's region outlines use as numbered contact sheets
(`output/textures/<wad>/`) with a legend. Look at them and write the labels to `data/runs/<wad>/textures.json` (tracked;
material or `{ material, liquid }`), then rerun `regions.mjs`. Once per WAD (new textures from later maps are added).
`scripts/lib/textures.mjs` (pure) turns the labels into each region's `context` in region-map.json (outline wall
materials by visible area, liquids and sky by floor area, height range, label).

Rules:
- Judge each texture from its picture; the name is only a hint (2026-12-05: STRG's SLIME01 is blue water, its PT* canyon
  walls say nothing by name). Where the look contradicts the name, the look wins (BRONZE2, BRONZE3: wood panels).
- Materials: rock, brick, stone, metal, tech, wood, trim, or liquid with its kind (water, slime, lava, blood).
- Trim: lights, light panels and strips, hazard stripes, door tracks and stops, step edges.
- A switch is labelled by the surface it is set in (stone, metal, tech), not as trim (2026-12-06).
- Animated "SLIME" flats that are not liquid (SLIME13-16 metal plates) get what they show.

## regions.mjs: regions, cuts and names
`node scripts/regions.mjs <map path> [--describe] [--openings] [--check-runs]` (`scripts/lib/regions.mjs`, pure; BL5).
`--reach <region> [--from <region>] [--without key:red,line:N]` (BL17, `scripts/lib/access.mjs`; writes nothing): can the
player get there. Reachability questions ("is X reachable without Y", skips, routes) use this, never the region links,
which stay two-way for sectioning. Rules (user, 2026-12-06): a use line works only from its front side, so a manual door
opens only from the piece of floor its use lines face (a sector can lie on both sides of a door); a door opened by another
line (switch, walk-over, shot) is open once that line's front side is reached, and stays open (a map that needs it to
close again would not be finishable); a keyed door needs its key, picked up where the key thing is; an opening narrower
than the player (32) is not passable, exactly 32 is (a squeeze glide gets in); closed door posts or pillars inside an
area split it where the gaps between them are under 32, and the pieces join once the posts can be opened (STRG MAP04's
bars: red key). Check after building a map's regions: the exit is reachable with everything allowed.
Graph nodes are areas (the disjoint pieces of a sector). Only playable areas count: reachable from the start on foot or
by a jump across a lower sector (gap links), plus the sectors regions.json lists as `reached`. Regions come from
the map alone (2026-12-06): runs never change them. Regions are passability sections: everything
two-way starts joined, and only hard facts cut: doors opened by a use action or a shot (on the door or a switch, keyed
too; the door sector goes to a room on one side; walk-over-opened doors such as monster closets do not cut), teleports,
one-way drops and climbs, and lifts, moving floors and jumps between floors more than 24 apart. No size or width rules.
A piece left only by drops stands alone. Landmark seeds (start, keys, weapons, big items, secrets, S1 switches, exit)
name the section they are in.
`data/runs/<map path>/regions.json` (tracked) is created from the auto seeds, then it decides: names, own seeds by sector
(to name a section), `exclude`, sector pins (`sectors`), `cuts` (sector pairs), `reached` (sectors). Writes `map/region-map.json` (+ trigger
table, `edges` by compass direction, `groups` and per region `relations` from `scripts/lib/relations.mjs`) and
`map/regions.html` (filled by region; hover highlights, click jumps to the name). Map pictures: filled sections, thin
walls, hidden walls dashed, no labels.
`--openings` lists the passages a cut would split a region at, narrowest first; `--describe` prints landmarks, monsters,
textures, floors, size, edges and neighbours per region (`describeRegion`) to cut and name from.
Order on a new map: a first pass (no cuts) for the texture sheets, texture review, then cuts and names, then the user
reviews the map page before routes and fights build on the regions.
Side command `--check-runs` (2026-12-06; use it when needed, not every time): lists the areas the map's runs and
attempts entered that the map calls unreachable (area, sector, which runs, first tic) and writes nothing. `query.mjs`
prints a note pointing at it when a run spends time outside every region (not `map runs`, which loads no regions). A real one (a place players do reach) goes
in `reached` after a look at how they got there; a glitch or a launch (an arch-vile throw, a corpse pushed) stays out.

Runs inform the regions (user, 2026-12-16, Holy Hell MAP01: MAP01 to MAP04 hold the whole map's geometry but each plays one quarter, so most of it is never entered). The map alone still decides the regions, but regions.json `outside` (sectors) takes sectors out of play: they get no region and count as clipped, applied after `reached`. `--unvisited` lists the regions no finished run or attempt of the map entered (with their sectors and monsters) and writes nothing; `--unvisited --write` adds the sectors of those with no monsters to `outside` and rebuilds (a region with monsters stays: closet and pen monsters need a place). Run it once a map has enough demos processed (the finished UV Max run covers everything the category needs; attempts only add), look at the map page, then `--check-runs` is the way back: an area a later run enters that `outside` removed is listed there, and a real one is deleted from `outside` (it wins over `reached`). A place the model cannot see a way into (a jump) goes in `reached` as before.

Cut rules (2026-12-05/06, checked on STRG MAP04):
- A soft cut needs a change in how the player moves: walls, a doorway or a narrowing between two places. A texture or
  material patch on open ground is no place (STRG's blue key "alcove" was a metal plate on the gorge floor; its "walls"
  were the plate's 8-16 unit edges). Texture context is for naming, never for boundaries.
- A narrow passage or stair between two rooms is its own place (the blue key side stairs, the iron stairs to the
  chaingunner loft, the stairways cut into the canyon wall); a stair down into a room it serves may stay with it.
- An antechamber is apart from the room it opens onto; two halls joined by a wide opening can still be two halls.
- Wide-open parts of one space stay one region (the west rock cave and the hell knight switch cave).
- A drop-only spot stands alone by the one-way rule, decorative ones too (a waterfall tier, pillar tops).
- Read each joined region's shape (floors, two-way neighbours, the `--describe` block), not only `--openings`: passages
  inside loops never show there, so a place reached two ways needs both cut.
- Pieces of one sector cannot be cut apart: pin the sectors to one region; a seed in a sector of pieces needs x,y in the
  right piece (or a sector the region owns whole).

Naming rules:
- Named by Claude from `--describe` (landmarks, things, texture context, floors, edges, neighbours); never from a fixed
  word list (2026-12-05). A name says what the place is: its shape, material, role or landmark ("canyon terraces",
  "iron stairs up to the chaingunner loft", "spectre cave before the exit").
- Names are unique: two regions with the same name merge, so a shared name is only ever given on purpose (every seed of
  one region carries that region's name). Drop-only spots are named for what they are ("gorge pillar 1", "secret ledge
  above the central hall", "south canyon water pocket").

## category.mjs: demo data
`node scripts/category.mjs add <demo...>` / `update <path>` (B-15, BL11, BL12): one routine over a list of demos
(`scripts/lib/category-run.mjs` `processDemos`; pure logic in `scripts/lib/category.mjs`). Each demo belongs to its folder
(the folder is the map; outside the demo dir: by its recorded WAD/map), skipped if already in the map's `index.csv`
(SHA1), still being recorded or incomplete, else replayed once with the trace build → map-level `index.csv` (intended
code, complevel, every category it satisfies from dsda-doom's analysis flags), `runs/<m><ss.cc>_<file stem>/`
(`trace.csv` + `trace-detail.csv.gz`), flat `attempts.csv` and `attempts/<stem>.csv.gz` + `<stem>.detail.csv.gz`; then
every category view of the map (`<map><code>/`: category.json, analysis/pb.json, analysis/progress.csv) is recomputed.
Codes are DSDA letters; UV Speed has none and is implied. The file name is the identifier; the intended code is the
letters after the map number (`?` if none), fixable in `intent.csv`. `update strg/strg04` = the .lmp files directly in
that folder. Long runs (the whole folder) go in the background.
`index.csv` and every `attempts.csv` carry a `milestones` column (BL24: the milestone count `query` would compute, stored at
processing time from `map/lines.json`; empty when the map has none or the row predates the column). `map runs` reads it
without loading the trace and falls back to the trace for an empty cell; `update --retrace` fills it for every row.

Demo checks (BL18, user, 2026-12-06; `demoChecks`, `complevelCheck` in `scripts/lib/category.mjs`): what a demo's names
say against what it records, from the widest setting down. Complevel: the WAD's COMPLVL lump, else the level most of the
map folder's demos were recorded at (none on a tie); others get a flag. WAD: a file name prefix (before its map number) or
a folder that is a WAD's name (registry id, file or alias) must be the footer's WAD, checked only when that WAD is known
(an unregistered one may be another version: BB4). Map: the file name's map number and the map folder's must be the
header's map (MAPxx against MAPxx, ExMy against ExMy). A number counts only when the letters after it are a category code
or none (`30uv` is D2ALL, 30 maps UV, not MAP30). Category: the file name's code against the header (skill, one player,
-nomonsters / -fast / -respawn from a vanilla header or the footer's command line) and, after replay, against the
categories the finished run satisfied (only with dsda-doom's analysis). A WAD or map mismatch is an error: indexed with it
in `error`, never replayed. Complevel and category mismatches are flags in the `check` column; the demo is processed.
Names that carry nothing (no map number, no WAD's name) are not checked; neither are demos whose header can't be read (BB6).

Impossible kills and secrets (user, 2026-12-16; `unreachable.json`, `parseUnreachable` / `recomputeSatisfied` in `scripts/lib/category.mjs`): some maps
make kills or secrets unobtainable (Holy Hell MAP01: 24 barons in closets the mapper sealed, and a secret only MAP02 and MAP05
reach), so a max run there misses exactly that many while dsda-doom's flags count them as missed. A tracked
`data/runs/<wad>/<map>/unreachable.json` (`{ "kills": 24, "secrets": 1, "monsters": [thing ids], "note": "..." }`; `kills` and
`secrets` are counts, `monsters` the THINGS lump ids as a record, and when given must be `kills` long) lets UV Max, UV Fast, UV Tyson,
UV Respawn and NoMo 100S / NM 100S pass with up to that many kills or secrets missed. The count is the rule, so a run that missed
one more is not max. A map with no file is judged exactly as before; a file that is not valid JSON or has problems is a warning
and gives no allowance. `add` / `update` read it for every replay and judge the map's finished rows again from the analysis flags
kept in each `run.json` (no replay), updating `satisfied` in index.csv and run.json and dropping the category note a row no
longer earns. Items never count: UV Max is kills and secrets.

Other players' demos (BL19, user, 2026-12-07 to 2026-12-12; `scripts/lib/category.mjs`, `category-run.mjs`): a demo in
`<demo folder>/others/<player>/` belongs to that player (its owner: lower-case `[a-z0-9-]+`, `splitOwner`); a demo in the
folder itself is the user's. `update` reads the folder and each player folder directly under `others/` (one level; a
demo nested deeper is ignored, a stray `.lmp` in `others/` or a bad player name is an error). The owner is part of a demo's
identity (`identityOf`): the same file name under two owners is two rows. Player data is attempt and run data only, and it is
kept apart from the user's, so the user's statistics never change when a player's demos arrive:
- `index.csv` has an `owner` column after `file` ('' = the user). Run folders are `<owner>_<mmss.cc>_<stem>` and their
  `run.json` carries the owner; the user's names are unchanged. A player's attempts go to `attempts/<player>/attempts.csv`
  with traces `attempts/<player>/<stem>.csv.gz` (+ `.detail.csv.gz`), removed when the player has no error-free row.
- Each owner gets its own views beside the user's, `<owner><code>/` (e.g. `player4m` beside `strg04m`), with
  category.json, `analysis/pb.json`, `progress.csv` and `fight-data.json`, built only from that owner's rows. A player's
  name that clashes with a map folder or a view (e.g. `strg04m`) is an error. A map with no runs of the user's still builds
  the players' views.
- The demo checks read a player's demo against its map folder, not its owner folder. A failing player demo is an error under
  its owner. A retrace or an `intent.csv` change touches only the owner's folders; `intent.csv` lines are `file,code` for
  the user and `<owner>/<file>,code` for a player (a line for a file the owner lacks warns `no demo named <owner>/<file>`).
- Routes, sections and fights are map-level catalogues (`fights.json`), shared by every owner; a run links to the routes it
  follows through its unit sequence (`matchRoutes` in `scripts/lib/routetree.mjs`). A route's reference run is the user's
  first, else a player's, written `<player>/<stem>`.

## query.mjs: analysis
`node scripts/query.mjs <map path> <group> <command> [args] [--cat <code>] [--json|--csv] [--finished] [--detail]` answers questions
over a map's runs from their traces (`scripts/lib/timeline.mjs`, pure). Computed on the fly; nothing stored except
`fights --write`. With `map/region-map.json` the output names regions. Attempts are runs that end at a death or reset
(user, 2026-12-05): loaded lazily next to the finished runs; any run name may be an attempt; `--finished` = finished
runs only; `--detail` reads the detail traces (same answers, slower).

Command groups (BL22; user, 2026-12-13): the commands are grouped by what data they read. A command outside its group is a usage
error that says where it went (the old flat names are gone). `--owner <player>` is the filter on the bulk commands of `map` and `stats`.

| group | reads | commands |
|-------|-------|----------|
| `map` | the map's own data: runs, attempts, regions, game data | `runs`, `deaths`, `attempts` (the attempts.csv rows), `regions` (the listing, no PB needed), `brief` (the map part), `weapons` (game data and balance only, reads no runs), `pickups` (the placed items by region and kind, secrets marked; reads no runs) |
| `routes` | the shared catalogue (`fights.json`) | `build [--cat c]` (writes the routes into the catalogue), `list [--match <run>] [--route R]`, `regions [--all]` (region routes from the runs; was `list --by regions`), `fights --propose [<run>] [--write] [--route R]`, `deaths [--route R]` (per route: finished, attempts, finish rate, deaths, top region and killer) |
| `stats` | one owner's statistics (the user's unless `--owner`) | `regions` (time per region), `brief` (categories; `--cat`: that category), `sections`, `bursts`, `herding`, `groups`, `fights` (PB view, `--describe`, `--build`), `attempts` (per-fight counts), `weapons`, `pickups` (per placed pickup, how many runs took it and when), `ammo` (ammo spent and picked up per region and type) |
| `run` | one run (a player's is `<player>/<run>`, so no `--owner`) | `milestones`, `compare`, `pickups`, `sectors`, `route`, `ammo`, `outline`, `herding`, `groups`, `weapons` |

Options (BL24, user, 2026-12-14): `OPTIONS` in `query.mjs` declares, per `<group> <command>`, the options it takes. An undeclared
option is a usage error (`<group> <command> takes no --<opt>` plus the usage; an explicit `--cat ''` counts as given), as is
`--json` with `--csv`. `--by` exists only on `run compare`. `--owner` is refused through the same table, with its reason.

JSON contract (BL24; breaking, no script reads it but the tests): every command prints `{ rows, ...extras }`. `rows` is the
table the text prints first; extras keep their names (`total`, `notes`, `labels`, `note`, `summary`, `params`, a second table
beside it). An empty result is `{ note, rows: [] }`. `map brief` is `{ map }` (not a table); `stats brief` is
`{ rows: categories, cat }`. Field names (audit: `docs/query-audit.html`; names aimed at the BS schema keys, no composition
layer or SQL): `region` is always the region id and `regionName` the name (JSON and CSV; text tables show names); tic values end
in `Tic` (a position) or `Tics` (a duration), bare `tic` / `tics` accepted; ammo counts end in `Spent`, `PickedUp` or `Held`
(`stats ammo`: `pbSpent`, `bestSpent`, `medianSpent`, `medianPickedUp`); display strings (`time`, `endTime`, the seconds columns of
the CSV) stay text-only and are never tic fields. A bare `best`, `median`, `start` or `end` holding a number is a bug.

Data flow of the groups: https://claude.ai/artifact/YGBTsH3kgKhWdtAjj112dT. In the notes below a command is named by its group.

Other players (BL19; user, 2026-12-12): every statistic is computed from the user's rows only, so a player's runs never move
the user's PB, progress, counts or brief. A player's run is named `<player>/<run>` wherever a run is given or printed
(`pick`: case-insensitive player, `<player>/pb` = their fastest finished run; a bare name never matches a player's run; a
name with a player that has no demos on the map says `no player <name> on this map`; `<player>/<prefix>` that matches
several lists the candidates). `--owner <player>` on `map brief`, `map runs`, `map attempts`, `map deaths`, `routes list`, `stats brief`, `stats regions`, `stats sections`, `stats bursts`,
`stats herding`, `stats groups`, `stats attempts`, `stats weapons`, `stats pickups`, `stats ammo`, `routes deaths` and `stats fights --build` gives that player's own aggregates from their rows alone (not `map regions`, `map weapons`, `map pickups`, `routes fights` or the `run` commands;
`routes list --match` takes no `--owner`: name the run `<player>/<run>`). Nothing pools the two. A map with no runs of the user's
works from the players' alone: the commands that need the user's PB (`stats regions`, `stats sections`, `routes list`, `stats bursts`, `stats fights`) print a note
and exit 0. `routes fights --propose <player>/<run>` may take a player's run as a route's reference only when the user has no run
on that route (a player's `fight-data.json` has the same shape as the user's).

Commands:
- `run milestones <run>`: keys, secrets, first activation of one-shot switches S1 and shoot-switches G1 keyed by tag, exit. A milestone shows its catalogue name (fights.json `milestones`; its id when unnamed) in the text of `run milestones` and `run compare` (user, 2026-12-16: names, not tag ids); JSON and CSV keep `id` / `from` / `to` and add `name` / `fromName` / `toName` (and `routeNames` in the compare CSV), the BL24 id-and-name rule; a map with no milestone names has no `name` column.
  Walk-overs, repeatable switches and exit lines are not milestones ("a specific action you do").
- `run compare <a> [b] [--by regions]`, `stats sections` (PB/best/median, sum of best), `stats regions` (time per region), `run route <run>`,
  `routes regions [--all]` (named regions only unless `--all`), `stats bursts`, `run pickups` (one table, a `who` column says which run took the item; was two lists), `run sectors`, `map deaths` (where attempts
  end, per region: a full analysis of deaths by region, read from attempts.csv), `run outline <run> [--weapons]`, `stats attempts`, `map attempts` (the attempts.csv rows with a kept-trace flag).
- `map brief` and `stats brief [--cat <code>]` (BL9, split in two by BL22 AC7: `stats brief` without `--cat` prints the categories overview, JSON `{rows: categories, cat}`; `map brief` JSON `{map}`; the map part and the statistics part of one briefing, `scripts/lib/brief.mjs`; user, 2026-12-06): the briefing, Claude's context before an
  analysis (not a page for the user). Condenses what exists: the map (WAD, complevel, game data and weapon names, regions
  by group, what each key is needed for from the access layer, milestone names), a line per category (PB, finished,
  attempts); with --cat, that category's routes, the PB per region group, fights by deaths, the funnel per route. Ends with
  the notes to read next (map and category notes.md) and the commands for detail. Works without --cat on any processed map;
  parts with no data are left out. Read it first in step 14 (workflow.md), then the notes. It warns, under its title, when
  the map's demo folder (the folder its indexed demos came from) has .lmp files index.csv doesn't have: process them first
  (step 10) or the analysis runs on stale data (user, 2026-12-06). The demo folder is only read. A player's unprocessed
  demos get their own line naming the owner (JSON `map.unprocessedOthers`: `[{owner, count}]`; `map.unprocessed` is the
  user's folder only); the owner's folder is never named in the warning (BL19 AC17).
- `stats groups` / `run groups <run>` (BL20, `scripts/lib/groups.mjs`; user, 2026-12-06): region groups, named areas made of regions, kept in
  regions.json `regionGroups` ({ "group": [region names] }, a region may be in several; unknown names are warned about by
  regions.mjs) and resolved into region-map.json. `run groups <run>`: each stretch it spends in a group (enter, leave, time); `stats groups`:
  every finished run's first entry and total time per group (JSON/CSV: one row per run and group, `{run, time, timeTics, group,
  firstTic, tics}`, a group never entered has `firstTic: null, tics: 0`; `run groups` rows `{group, enterTic, leaveTic, tics}`;
  text unchanged: BL24). Groups are proposed by Claude from the map and corrected by the
  user, like region names. STRG MAP04: lower base, lower canyon, upper base, upper canyon (the covered bridge is the line
  between the lower base and the lower canyon). A region goes with the group it is reached from: one that can only be
  dropped out of into another group belongs to the group you get into it from (user, 2026-12-06: the trench walkway is
  upper base, a drop-off into the lower canyon that the canyon can't reach).
- `stats sections`, `stats regions`: attempts count for what they completed; deaths and resets per section and region; bests show
  the PB's and the best run's kills.
- `routes build [--cat c]` (BL23; user, 2026-12-13): builds the routes of every category from every owner's runs and attempts
  (`scripts/lib/routetree.mjs` through `buildRoutes`) and merges them into `fights.json` (the catalogue), `scripts/lib/routecatalogue.mjs`.
  A route stores `{ id, name?, autoName?, cat, units, finished, furthest, owners, reference?, fights }`: no counts or times
  (those are computed live per owner). `id` = 8 hex of the category and the ordered unit keys when the route is first built; a
  route that a later run extends (an unfinished route whose units are a proper prefix of a built route, same category, no
  built route equal to it) keeps its id, name and fights (adopted only when it has fights or a typed name; otherwise it is removed and the built route is added new), with the longer units (the first built route in built order adopts
  it; a finished route is never extended). A route with no `cat` is UV Speed (user, 2026-12-13). A route no finished run follows (attempts only) is in the same list, `finished: false`, `furthest` its last
  unit. The merge adds new routes, keeps every route with a name you typed or with fights (clearing `owners` when no run
  follows it any more), removes unnamed routes no run supports, and reports added/removed/kept/changed per category;
  a second run changes nothing. `category.mjs add` / `update` run it before the fight data. Auto names (`autoNames`): a route
  with no typed name is named from what sets it apart from its closest relative in the catalogue ("chaingun first", "skips
  <x>", "adds <x>", "<x> before <y>"), a map's only route "to exit" / "to <last>"; the names move when the catalogue changes
  and the user renames as they come (a typed name has no `autoName` flag and is never overwritten). Unit names (BL28, user, 2026-12-15): a unit (one or more milestones under 2 s apart, key `a+b`) is named in `fights.json` `unitNames` ({ unit key: label }), written by Claude from `stats fights --describe` and the region data and corrected by the user, like `milestones`; a single milestone is also named by `milestones`. Naming is open ended: weigh which milestone in a unit is the memorable one (a rocket launcher over a shotgun), count a pickup already obtained earlier in the route for less, and place it with a region name, because memorable pickups and region names are what place a section for the reader. A route with an unnamed unit gets no auto name (it shows its id) and a name that would show one is left out; `routes build`, `routes list` and `stats brief --cat` list the unnamed units (JSON `unnamedUnits`, `cat.unnamedUnits`; a report, exit 0; `category.mjs add` / `update` do not echo it). Unit labels are plain regions (`start room`, `west rock cave`; user, 2026-12-15: simple names, the pickup only where it is needed); a collision adds ONE difference, chosen per group of routes that share a base name: the next difference ("adds chaingun, then adds SSG"), else where it stops (" (to exit)", " (stops at <x>)") alone, the two together and then a number only as last resorts; `routes build` lists the routes that needed a number (JSON `numberedRoutes`), and a rebuild clears an auto name a route can no longer be given. A route the rule cannot name well gets a typed name (it does not move with the catalogue). `--route <id|name|prefix>`
  (`pickRoute`) selects any route, finished or not, on `stats attempts`, `stats fights`, `stats sections`, `run outline` and
  `routes list --match`. Route, fight and derived data work the same on an unfinished route as on a finished one (user,
  2026-12-13). Fight data (`stats fights --build`) is the intersection of the catalogue's routes and the owner's runs: only the
  routes that owner's own rows follow, each with the catalogue's fights; an auto route with no fights has milestone-level
  data only until `routes fights --propose <run> --route <id> --write` fills it. A rebuild with identical bytes is not rewritten.
- `routes list` (BL23): one row per catalogue route of the category: `route` (name), `id`, `finished` (count of finished runs),
  attempts, best, furthest, fastest, owners, units; counts and times computed live from the runs (the user's, or the
  `--owner` player's, who then sees only the routes their rows follow). With no catalogue it says so and names `routes build`.
  The branch table (where runs split) stays live from the runs (`scripts/lib/routetree.mjs`); attempts-only routes (how far
  and how fast they got; user, 2026-12-06) are routes too. Attempt prefix rule (BL24, user, 2026-12-14; one function,
  `attemptsByRoute` in `routetree.mjs`, used by `routes list`, `routes deaths` and the fight data): an attempt is on every route,
  finished or not, whose units its completed units prefix-match (the stretch it died in does not count against it), so one attempt
  can be on several routes and `routes list` attempts equal `routes deaths` attempts per route. Early resets (an attempt with no completed unit, BL27, user, 2026-12-14): on no route, in
  `routes list`, `routes deaths`, `stats attempts` and the stored fight data alike, so their counts and `none` agree; such an attempt
  counts in `noRoute` and in no fight (its end stays in `map deaths`).
- `routes list --match <run> [--route R]` (BL19 AC16, BL23; the run may be `<player>/<run>`): which routes in `fights.json` (the catalogue, not the
  routes built from the runs) the run's milestone units follow, in order: `finished`, `furthest` and `match` columns (yes / -) and, for a route it
  doesn't follow, where it first differs (an attempt follows a route when its completed units are a prefix of it) (`differs`: index, the route's unit and the run's unit). Needs no PB of the user's.
  `--owner` is a usage error with it. The `routes list` without `--match` reads the catalogue too (BL23).
- `run outline <run> [--weapons]`: per fight time, kills, damage, attacks, on the route the run fits among its category's
  routes (`--route <id>` picks any); `--weapons` compares, in trigger time (attack
  cycles x held cycle; the chaingun fires 2 bullets a cycle), what you did, the same kills with every attack hitting
  (efficiency) and every weapon owned used alone (game data by the run's complevel; rockets and the BFG per target),
  flagging feasible ones at least 1 s faster. Each fight has an initial state (`stats.stateIn`: your health, armour and
  weapon before it; every monster it touches at the health it had when it started, from the first hit's target_health).
  Kills count from that health, so damage carried in from an earlier fight is not counted twice. Efficiency is damage:
  landed (overkill included, projectile hits for the last projectile weapon fired) / attacks x shots x the mean damage
  per hit; over 100% means splash on several monsters or above-average rolls (a short fight can be lucky), under it
  misses or damage on monsters that die later. "faster" compares weapons with every attack hitting from the same start
  health (the choice of weapon, not aim). Fights with no attacks get no weapon lines. Splash weapons count blasts, not
  kills (2026-12-06): the fight's blasts come from the explosion reader (`stats.blasts`, `scripts/lib/explosions.mjs`),
  and the model charges the rocket/grenade kills the blasts that touched them, each landing (a blast that killed two is
  one attack; `model.blasts`). The alternatives still count rockets per target.
- `run ammo <run>` (BL16; `scripts/lib/ammo.mjs`): per region visit ammo held at entry/exit, spent, picked up, time and
  attacks per weapon; generic keys clip/shell/misl/cell, labelled per WAD in text.
- BL25 cross commands (user, 2026-12-14; the other empty cells of the topic-by-group table were judged not useful): `map pickups` (`scripts/lib/pickups.mjs`) lists every placed weapon, ammo, health, armor, powerup and key by region and kind, a secret sector's items counted apart (JSON `rows` = the items, `regions` = the per-region counts); `stats pickups [--cat c]` gives per placed pickup how many of the owner's finished runs took it and the median tic (first pickup per run; position match, as `run pickups`; items stacked at one position are taken one pickup each); `stats ammo [--cat c]` (`scripts/lib/ammostats.mjs`) gives per region and ammo type the PB run's spend, the best (least) and the median spent and the median picked up, across the owner's finished runs (runs without ammo columns are left out with a `--retrace` note); `routes deaths [--route R] [--cat c]` (`scripts/lib/routedeaths.mjs`) gives per catalogue route the finished runs, the attempts that follow it by prefix (an attempt counts on every route it matches), finish rate, deaths, resets and the region and killer with most deaths, then a de-duplicated `total` row (each attempt once; the route rows are not additive).
- `run herding <run>` / `stats herding [--things 710,711]` (BL14, `scripts/lib/herding.mjs`): big fights (6+ kills, gaps
  <= 3 s; lost souls and `id=-` kills ignored) and the herded strays each collected: killed away from a known spawn
  region (closet monsters never count), moved 256+, killing blow not the player's direct fire and under 50% of its damage
  direct. Thresholds: `HERDING_DEFAULTS`; decisions in `.tdd/bl14-herding/interview.md`. BL24: both commands' `rows` are the same
  fight row, `{run, fight, region, regionName, startTic, endTic, regions, regionNames, kills, strays}` (`strays` a count;
  `fightRows` in `herding.mjs`); `run herding` adds `summary`, `params` and `strayKills` (one row per stray, with `fight`);
  `stats herding` adds `runs` (one per run, also those with no big fight) and `regions`; `--things` rows carry `fight`,
  `fightRegion`, `fightRegionName`. BL24 AC22: `--csv` of both is the fight rows (`regions`, `regionNames` joined with `;`); kill rows (`strayKills`, `--things`) have `fromRegion`, `fromRegionName`, `toRegion`, `toRegionName` (ids, `null` when none) in place of `from`/`to`; `stats herding` `runs[]` = `{run, time, timeTics, end, strays, fights, byRegion}` (`end` = `exit`|`death`|`reset`; `byRegion` keyed by region id, zero-filled in `regions` order). `map pickups` / `stats pickups` items carry `regions` (ids); `region` is the id only for a sector in exactly one region, else `null`.
- `stats weapons` / `run weapons <run>` (BL16 step 3, `scripts/lib/balance.mjs`): each weapon measured from the traces (attacks, ammo type,
  ammo and tics per attack, damage per attack capped at the target's health, dps, damage per ammo and per ammo worth) and
  the monsters killed with suited weapons. Names, ammo worth and pairings: `DOOM2_BALANCE` with
  `data/runs/<wad>/balance.json` over it. Ammo caps, spawn health (when no hit measured it) and each weapon's engine
  numbers per attack (`engine ammo`, `engine tics`: one weapon cycle with every shot in it) come from the game data: the
  WAD's own (`data/game/<wad>/`), else Doom II's with a warning when the WAD has DEHACKED, else none (measured only).
  Measured and engine columns should agree; a gap means the trace or the game data is wrong. A WAD with its own game data
  whose balance has no advice for a monster shows the Doom II advice marked `[Doom II advice]` (`advice: 'doom2'` in
  JSON): its reasons talk about Doom II weapons and numbers, so weigh them, and draft the WAD's own for the user.
  `map weapons` prints the reference part alone (BL22 AC13: the weapons' engine numbers, ammo worth and caps, the map's own monsters with health and advice; reads no runs).
  `run outline` names weapons and ammo the same way (the WAD's balance).
- `stats fights --describe` (`scripts/lib/fightdescribe.mjs`; user, 2026-12-06): what naming needs. Every milestone on the
  category's routes with what the map says about it (a switch: where it is pressed, what it does, the sectors it moves
  and what sits on them; a secret, key or weapon: where it is) and where runs were when it happened; then every fight's
  profile over every run through it: the regions passed through in order with time and kills per run, what died, and
  where most kills are (a kill counts for the region you were in). Milestone names live in fights.json `milestones`
  ({ id: name }); the fight data carries them.
  Naming rules (user, 2026-12-06): milestones are named first, by Claude from `--describe`, the user corrects (a switch by
  where it is pressed and what it does, e.g. "hell knight switch" lowers the red key). A fight is named for where its
  killing happens (the region with the most kills, or a short path when it is spread over two or three); when two would
  share a name, the milestone that ends the fight tells them apart; a stretch with no real fight is named for the
  movement; pieces of a split stretch take their own regions. Lower case, unique, reviewed by the user. A boundary in the
  wrong place is fixed in the region map, not by the fight rule.
- `stats fights --build [--cat c] [--owner p]` (`scripts/lib/fightdata.mjs`; user, 2026-12-06): generates the view's fight data,
  `<view>/analysis/fight-data.json` (not tracked: rebuilt from the traces, which are not tracked either), from every run and attempt of the category and the routes fights.json
  declares for it (a route's `cat`, none = UV Speed). It is data for analysis, not analysis: `milestones` (reached, best,
  median), `fights` (the catalogue, each counted once per attempt: entered, through, died, reset, undecided, best,
  median, kills, cast), `routes` (ordered `items`: milestone, fight, milestone ... each instance with the runs on that
  route: entered, through, died here, reset here, times, kills, the state going in), `attempts` (routes matched, fights
  got through with start and end tic, where it ended). An attempt that died right after routes part is decided by the
  regions it went through after its last milestone (`decidedBy: 'regions'`), else undecided; one that died after the
  last milestone of an attempts-only route ended `pastRoute`. `category.mjs add` / `update` rebuilds it for every map
  written that has a fights.json; rebuild by hand after editing fights.json.
- `routes fights --propose <run> [--route <name>] [--write]` (`scripts/lib/fights.mjs`, `fightweapons.mjs`): drafts the map's
  `data/runs/<wad>/<map>/fights.json`: a catalogue of every fight (`fights`) + `routes` (id, `cat`, reference run, `units`:
  its milestone units in order, `fights`: fight ids in order); a stretch between two milestone units the catalogue already
  has keeps its fights when another route is added. Previously:
  (entries may override boundaries; `routesOf`, `addRoute`). `attempts` (user, 2026-12-06) shows the fight data's
  view: per route its fights' instances (an attempt on every route it matches), then the catalogue (each attempt once
  per fight, with the undecided), and attempts without a kept trace.

Route and fight rules:
- A route is its milestone-unit order: milestones under 2 s apart are one unit (`milestoneUnits`) (2026-12-05).
  Any difference in milestones is a different route (2026-12-06), finished or attempts-only: all are kept, since each
  can be compared (e.g. what adding the chainsaw at one point or another does). Two levels of granularity: the route
  (the milestone order) and the fights (the mechanics of each stretch between milestones). Routes
  come from every run, attempts included (2026-12-06: attempts-only routes are routes too); which ones get declared in
  fights.json (their own fights) is decided with the user.
- Every stretch between units is a fight; a stretch splits at kill pauses of 5 s+ at the first new region entered in
  the pause, pieces under 3 kills or 8 s merge back. A piece's region boundary is `startAt`/`endAt` in fights.json,
  resolved per run by `fightSpans`.
- Fights are named after the region they start in; that name is a draft, renamed with the user to what happens there
  (e.g. "final fight").
- In NoMo, where a "fight" is travel between milestones, stretches are named "<from> to the <to>" (e.g. "hell knight
  switch to the blue key") (user, 2026-12-06). A stretch with the same milestones as another category's but a different
  place (NoMo's opening runs to the hell knight cave; UV Max's to the shotgun) gets its own catalogue entry; one in the
  same place (the final switch to the exit) is shared.
- No fight types: whether kills were incidental (travel, an area not cleared) is judged in analysis (2026-12-05).
- The same fight on different routes is judged by place (the regions it covers) and cast (the monsters killed); the
  user confirms uncertain matches.

`balance.json` rules (per WAD with DEHACKED, hand-written, tracked):
- Names come from the WAD (DEHACKED pickup messages and renames); ammo worth reflects scarcity (the maximum carried and
  how much the maps give); the user confirms both.

Analysis principles:
- UV Max is an exercise in priority and overlapping tasks: moving while killing, pressing switches or opening doors while
  a weapon recovers. Time is saved by killing more while doing what the level forces anyway, so a fight is judged by how
  much killing overlaps the required movement and actions, not by kill speed or travel speed alone (2026-12-05).
- Attempts count for what they completed; where and how they ended is part of the fight's record.
- UV Speed is analysed with the map's NoMo findings: the user scouts UV Speed movement and routing in NoMo, so NoMo's
  paths, tricks and stretch times are the reference for the movement between fights (2026-12-06).
- A region link only says two regions touch somewhere, and a region is joined two-way somewhere, not everywhere. Before
  suggesting a shortcut, measure the path from where the run actually is, on foot (jumps separately: the model ignores
  momentum), and ask the user about the map (2026-12-06: the terraces touch the main hall entrance, but only on the far
  side of the south canyon river).
