# Changelog

All notable changes to doom-run-analyzer. Newest first. Format based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/): each entry is grouped under
**Added**, **Changed**, **Fixed** or **Removed**, with the commit where there is one.
Changes to the trace build (`dsda-doom/` submodule, branch `run-trace`) are listed here too.

## [Unreleased]
- `regions.mjs --unvisited [--write]` and regions.json `outside` (user, 2026-12-16): runs inform the regions. `--unvisited` lists the regions no run or attempt entered; `--write` takes the ones with no monsters out of play (`outside`), the other direction of `--check-runs`. Holy Hell MAP01: 129 regions down to 53 (76 never-entered ones with no monsters removed; the monster pens stay).
- A map can declare the kills and secrets it makes impossible (`data/runs/<wad>/<map>/unreachable.json`, user, 2026-12-16): a max-style run (UV Max, Fast, Tyson, Respawn, NoMo 100S) may miss that many; stored rows are judged again from the analysis in run.json on the next `add` / `update`, no replay. Holy Hell MAP01 needs it (24 sealed barons, thing ids 2982 to 3005 in sector 747; its one secret is only reachable from MAP02 and MAP05). No file means no change.
- `run compare` and `run milestones` print milestone names (`SSG platform switch`, `hell knight switch`) instead of tag ids when fights.json names them (user, 2026-12-16); JSON and CSV keep the ids and add `name` / `fromName` / `toName`. Also: the STRG MAP04 fight data was regenerated for the BL27 rule, and sapphics' 6:07.20 (`others/sapphics`) was added.
- BR3: `npm run coverage` fails below 100% of lines (`--test-coverage-lines=100`); it was 99.1%. The gaps were tests, not dead code: 25 new tests (the shortest-walk heap moved to `scripts/lib/minheap.mjs`; `pointOnSide` exported to test the slanted-node case; `sim/test/cli.test.mjs` runs both sim command lines; `test/helpers/hold-open.mjs` shared). Branches (91.2%) and functions (97.4%) fail below 91% and 97%, the level reached (user: set them where we are).
- BR2: the `exeCommand` test also pins the negatives (`dsda-mjs`, `fakemjs`, `fake.mjs.exe`, `fake.jsx` run directly); the code already needed the dot.
- BR1: `demo.mjs triage --min-tics N` leaves out demos shorter than N tics (it was accepted and ignored); an unreadable demo stays so its error shows, and a non-numeric value is an error, as for `playback`.
- BR5: `category.mjs add` / `update` check every existing output file of a map (index.csv, attempts.csv, each view's progress.csv and pb.json) before replaying: one held open by another program (Excel) stops the run with `close <file> and run again` (exit 1, nothing written, no stack trace).
- BR4: a `run.json` that no longer parses is copied to `run.json.bak` (then `.bak2`, ...) with a warning before the run folder is rebuilt, so a hand-edited file's keys and tags are not lost.
- BB3: a replay's time limit scales with the demo's length (`replayTimeoutMs`: 120 s at least, else 60 s plus 10 ms a tic) instead of a fixed 120 s; `timeoutMs` still overrides.
- BL30: `map regions --csv` has an `id` column first; `map runs` no longer prints the outside-every-region note (it reads the stored milestone count and loads no regions; every command that loads regions still prints it). Dropped from the backlog (user, 2026-12-15): BL31 (an attempt that completed no unit stays on no route; it is not worth extra data) and BL32 (a number stays the last resort, and `routes build` lists those routes to type a name for).
- BL28: auto route names never show a raw milestone key or a bare number (user, 2026-12-15). A unit is named by `fights.json` `unitNames` (written by Claude from `--describe` and the region data, corrected by the user) or by `milestones` on the whole key; a route with an unnamed unit gets no auto name, and `routes build`, `routes list` and `stats brief --cat` list the unnamed units (JSON `unnamedUnits`). A colliding name gets one difference (the next difference, else where the route stops, chosen per group; both together and a number only as last resorts). STRG MAP04: the 7 joined units carry plain region labels and three routes are named by hand. `autoNames` lost its `regionOf` label; its `' 2'` suffix stays only as the last resort, and the routes that needed one are listed (`routes build` text, JSON `numberedRoutes`) so they can be named by hand. Fixed after review: a rebuild now clears an auto name that can no longer be given (it showed the old name, raw keys included); the unnamed-units heading is one shared constant.
- BL27: an attempt with no completed unit (an early reset) is on no route in `stats attempts` and the fight data too (it was on the finished routes), the rule `routes list` and `routes deaths` already had (user, 2026-12-14). Such an attempt counts in `noRoute`, no longer in the first fight's entered/died/reset or its start state, and one that reached a milestone but completed no unit no longer counts as through the first fight; its end stays in `map deaths`. Stored `fight-data.json` files change on the next `category.mjs update`/`stats fights --build`.
- BL29 (R8): applying `intent.csv` recomputes the category check of a row (`applyIntent`): a stale "does not satisfy <code>" note is dropped when the new intent is UV Speed or satisfied, and added when the new lettered intent is not satisfied; other check texts are kept. STRG MAP04: `strg04m-00079` (223/224 kills, not a UV-Max run) set to UV Speed in `intent.csv` (user, 2026-12-14).
- BL24: audit of the query command surface (`docs/query-audit.html`, findings F1-F10; user, 2026-12-14: no composition layer and no SQL, that is BS5; renames aim at the BS schema keys). Added: `routes regions [--all]` (was `routes list --by regions`); `OPTIONS` table, so an option a command does not take (`map regions --cat m`, `stats pickups --by regions`) and `--json` with `--csv` are usage errors (`<group> <command> takes no --<opt>`); `milestones` column in `index.csv` and every `attempts.csv`, stored at processing time (`category.mjs update --retrace` fills it; STRG MAP04 retraced), so `map runs` no longer loads every trace (falls back to the trace for an empty cell); `routes deaths` `total` row (each attempt once). Changed (breaking for anything reading the JSON): every `--json` is `{ rows, ...extras }` (`rows` = the table the text prints first; `{ note, rows: [] }` when empty; `map brief` stays `{ map }`, `stats brief` is `{ rows, cat }`), by group: map (`runs`, `deaths`, `attempts`, `regions`, `weapons`, `pickups`: `rows` replaces the bare array, `attempts`, `items`), routes (`list`, `--match`, `regions`, `fights --propose`, `deaths`: `rows` replaces `routes`/`fights`), stats (`regions`, `sections`, `bursts`, `fights`, `attempts`, `weapons`, `pickups`, `herding`, `groups`, `brief`), run (`milestones`, `compare`, `sectors`, `route`, `ammo`, `outline`, `groups`, `herding`, `weapons`; `run pickups` is one table with a `who` column instead of `onlyRun`/`onlyPb`); `region` is the id and `regionName` the name in the JSON and CSV of every command that names a region (`map pickups`, `stats pickups`, `run milestones`, `run sectors`, `stats bursts` had names in `region`); tic columns end in `Tic`/`Tics` (`pbTics`, `bestTics`, `medianTics`, `startTic`, `endTic`, `deltaTics`, ...), ammo columns in `Spent`/`PickedUp`/`Held` (`stats ammo`: `pbSpent`, `bestSpent`, `medianSpent`, `medianPickedUp`); `stats groups` is one row per run and group (long form); `stats herding` and `run herding` share one fight row (`run herding` adds `strayKills`); the herding `--csv` of both is those fight rows (`regions` and `regionNames` joined with `;`); kill rows (`strayKills`, `stats herding --things`) carry `fromRegion`, `fromRegionName`, `toRegion`, `toRegionName` instead of `from`/`to`; `stats herding` `runs[]` carry `end` (`exit`, `death` or `reset`) and `byRegion` (strays per fight region id, zero-filled); `map pickups` and `stats pickups` items carry `regions` (the ids of the sector's regions; `region` is the id only when there is exactly one; no name-to-id lookup); `routes list`, `routes deaths` and the fight data count an attempt on every route its completed units prefix-match (one function, `attemptsByRoute`), so `routes list` attempt counts change and now equal `routes deaths`; `stats attempts` differs only for an attempt with no completed unit (BL27). Not done: F7 (writers in read groups, left for BS3) and F9 (authoring tools stay). Follow-ups: BL27-BL30.
- BL26: `prepare-map` writes each thing's spawn `sprite` into `things.json` (engine `info.c` with DEHACKED applied); `map weapons` reads it and the hand-kept `MONSTER_SPRITE` table is gone, so a monster outside vanilla Doom II (an MBF dog, a custom monster) is counted, and a placed monster with no sprite is reported in a note instead of skipped. `data/runs/strg/strg04/map/things.json` regenerated (only the `sprite` field is new). STRG's DEHACKED gives type 58 (spectre) the cacodemon sprite, where the old table said demon: `map weapons` now counts them as cacodemons.
- BL25: four commands for the empty cells of the topic-by-group table (user, 2026-12-14; the other cells were judged not useful): `map pickups` (placed items by region and kind, secrets apart, no runs needed), `stats pickups` (per placed pickup, runs that took it and the median time), `stats ammo` (ammo spent and picked up per region and type across the owner's runs, PB vs best vs median), `routes deaths` (per catalogue route: finished, attempts by prefix, finish rate, deaths, top region and killer). New pure modules `pickups.mjs`, `ammostats.mjs`, `routedeaths.mjs`; the real-data checks are `test/slow/query-cross.test.mjs`.
- BL23: a catalogue route with no `cat` means UV Speed (`''`, the `--cat` default) in every command, reversing the review fix that read it as UV Max; an unfinished route that a later run extends keeps its id, name and fights (prefix identity in `mergeRoutes`). `routes list` still lists the catalogue when the user has runs on the map but none in the category.
- BL23 (review): `stats fights --build` no longer fails on a catalogue route with no `units` (it is left out); a route with no `cat` means UV Max in the catalogue code too, as everywhere else.
- BL23 (AC1-AC17): the routes are built during analysis and stored in the catalogue (`fights.json`), and every command reads them from there. New `routes build [--cat c]` (from every owner's runs and attempts; a route keeps a stable id from its category and ordered units; unfinished routes are in the same list with `finished: false`; the merge keeps typed names and routes with fights, drops unsupported unnamed routes, is idempotent); `category.mjs add` / `update` run it. Auto names say what sets a route apart from its closest relative ("chaingun first", "skips X"), and a typed name is never overwritten. `routes list` reads the catalogue (name, id, finished, owners; counts live per owner; no catalogue: says so and names `routes build`). `--route <id|name|prefix>` selects any route on `stats attempts`, `stats fights` (also the PB view and `--describe`), `stats sections`, `run outline` and `routes list --match`; `routes fights --propose <run> --route <id> --write` fills fights into an existing route (an attempts-only one too). Route and fight data work the same for unfinished routes (user, 2026-12-13): `stats sections --route` measures against the furthest run, `run outline` cuts an unfinished route after its last unit. Fight data is the intersection of the catalogue's routes and the owner's runs (a player's demo never changes the user's fight data) and is not rewritten when identical. `routes list --match` matches an attempt by prefix. `stats fights` (PB view) is limited to the category.
### Added
- BL22 (AC1-AC15): the query commands are grouped by data type: `query.mjs <map> <group> <command>` with groups `map` (runs, deaths, attempts rows, regions listing, brief, weapons reference), `routes` (list with --match and --by regions, fights --propose/--write/--route), `stats` (regions, brief, sections, bursts, herding, groups, fights, attempts, weapons: one owner's statistics, `--owner` filter) and `run` (milestones, compare, pickups, sectors, route, ammo, outline, herding, groups, weapons: one run, named `<player>/<run>`). The flat names are gone; each gives a usage error naming its new place. New: `map attempts` (the attempts.csv rows with a kept-trace flag), `map regions` (the region listing, needs no PB), `map weapons` (game data and balance only, reads no runs). Split: `brief` into `map brief` and `stats brief`, `regions` into `map regions` and `stats regions`, `fights` into `routes fights` and `stats fights`, `weapons` into `map weapons` and `stats weapons`/`run weapons`. `category.mjs` builds fight data through `stats fights --build`. Output of every command is unchanged (user, 2026-12-13). Data flow of the groups: https://claude.ai/artifact/YGBTsH3kgKhWdtAjj112dT
- BL22 (AC16): the docs (`scripts/CLAUDE.md`, `workflow.md`, `sim/CLAUDE.md`, `docs/handoff.html`) use the grouped syntax; a test keeps the old flat syntax out of them.
- BL19 (AC13): `--owner <player>` on brief, runs, attempts, deaths, sections, routes, bursts, weapons, herding, groups and `fights --build` reads that player's runs and attempts; the statistics are the user's alone and never pooled; a map with no demos of yours prints a note and exits 0 (user, 2026-12-13).
- BL19 (AC14): a player's run is named `<player>/<run>` (the user's stay bare); `<player>/pb` is the player's fastest finished run; the player name is case-insensitive; an ambiguous name lists the candidates; an unknown player says 'no player X on this map' (user, 2026-12-13).
- BL19 (AC15): `fights --propose` takes a reference run from the user's first, else a player's; each owner has its own `fight-data.json` of the same shape as the user's (user, 2026-12-13).
- BL19 (AC16): `routes --match <run>` says which catalogue route a run follows and where it differs ({at, routeUnit, runUnit}); `--owner` and `--by regions` with it are usage errors (user, 2026-12-13).
- BL19 (AC17): `brief` warns per player about demos not yet processed (`map.unprocessedOthers`); the warning never names the others/ folder (user, 2026-12-13).
- BL19 (AC18, AC19): end-to-end tests in `test/slow/` (a player's demo through update, query and fights) and the owner on every name a command prints (user, 2026-12-13).
- Docs: `docs/data-layout.html` and `scripts/CLAUDE.md` describe other players' demos.
- BL19 (AC3): a demo's identity is its owner and file name (`identityOf`): the user's and a player's demo of one file name are
  two rows; `intent.csv` lines apply to the user's demos only (user, 2026-12-07).
- BL19 (AC8): each player has their own attempts file, attempts/<player>/attempts.csv, and trace folder attempts/<player>/; the file is removed when a player has no error-free row; the user's attempts.csv is unchanged (user, 2026-12-07).
- BL19 (AC10): every owner gets its own views beside the user's (e.g. player4m beside strg04m), built only from that owner's runs; the user's views, pb, progress and attempts are unchanged by player demos; a player name that clashes with a map folder or view is an error; a map with no user runs still builds the player's views (user, 2026-12-07).
- BL19 (AC11, AC12): intent.csv lines with an owner (someplayer/st04m602,o) set that player's row; a line for a file the owner lacks warns 'no demo named <owner>/<file>'. matchRoutes(routes, units) says which route a run's milestone units match, with the first difference (user, 2026-12-07).
- BL19 (AC9): `category.mjs update` reads the map folder and each player folder directly under others/; a stray .lmp in others/ and a bad player folder name are refused as errors (user, 2026-12-07).
- BL19 (AC6): a failing player demo is an error under its owner, in the map folder; an invalid owner folder is an error with no row (user, 2026-12-07).
- BL19 (AC7): a retrace or intent change touches only the owner's folders: a player's same-named demo no longer removes the user's attempts row; owner-qualified intent lines are skipped with a warning until BL19 AC11 (user, 2026-12-07).
- BL19 (AC5): a player's demo is replayed and indexed under its owner: run folders <owner>_<mmss.cc>_<stem>, owner in run.json,
  attempt traces <owner>_<stem>; player runs never count as PBs, progress or bests (user, 2026-12-07).
- BL19 (AC4): the demo checks read a player's demo against its map folder, not its owner folder (user, 2026-12-07).
- BL19 (AC2): the index row carries an owner column (after file) and the map folder; `demoTarget` takes the demo's path
  relative to the demo dir; an absolute source gets owner '' (user, 2026-12-07).
- BL19 (AC1): `splitOwner` in `scripts/lib/category.mjs`: a demo's owner comes from its folder under `others/` (lower-case,
  [a-z0-9-]+); a demo nested below the owner folder is an error (user, 2026-12-07).
- `docs/handoff.html`: where the project stands after the STRG MAP04 sessions and how to carry on with the phase plan
  (2026-12-07).

### Changed
- Backlog: BL26 added (monster sprites from the map data, a follow-up of BL22); BL23 in progress (user, 2026-12-13).
- Backlog: BL22 done; BL25 (cross commands between the query groups) added (user, 2026-12-13).
- Backlog: BL19 done. BL21 is now BX2 (misc tools); new BL22 (query commands grouped by data type), BL23 (routes built during analysis, read from the catalogue) and BL24 (audit the query command surface) (user, 2026-12-13).
- BL19: other players' demos go in <map folder>/others/<player>/ (user, 2026-12-07). The build is not started: it
  touches the index, run folders, attempts, every view and the queries, so it goes in slices with approval.
- Backlog: new section Data editing (BF) with BF1-BF6, edit forms for what Claude now asks the user and then edits
  (regions, milestone and fight names, balance, texture labels, intent codes, WAD registry) (user, 2026-12-07).
- STRG MAP04 regions regenerated after BL21 (part): three named seeds (high south-east ledge, brick balcony above the
  terraces, tech ledge above the chaingunner loft) were reachable only by jumps that no run made, so they are removed from
  regions.json (seeds and region groups). 51 regions, 1 unnamed (section:102, 11 areas), 303 clipped. Map page to review.
- BL21 (part): gap links (jumps across a lower area) now follow Doom's movement (sources: prboom2 g_game.c, p_user.c, p_mobj.c,
  p_map.c): a jump needs the body to be within 24 of the landing floor when it arrives, leaving at up to ~21.4 units a tic
  (diagonal run) and falling 0.39 units a tic each tic (player mass 100). The line between the closest edges must run over the
  lower area (a corner does not count), and a jump is dropped when walking from take-off to landing is no longer than the jump. Walking
  costs go through the openings (centre -> opening -> centre), and the new `walkDistance` measures walks through them. On
  STRG MAP04: 160 gap links -> 50; 6 areas lost their jump-only access (303 clipped, was 297), 21 regions, 9 unnamed
  (regions not yet regenerated). Still open: the inlet jump (lines 645/389, areas 241 -> 831, 63 units at equal heights) stays
  since walking round through the openings costs 218; the user has to say what makes it wrong. Its regions and routes are
  not regenerated.
- Backlog: new section Traces (BT) with BT1, monster positions on demand (user, 2026-12-07), built around performance
  on maps with five-digit monster counts. Not phased.

### Fixed
- R10: the fight data merged every run's units with the joined units (`a+b`, milestones under 2 s apart) of the whole catalogue, so a finished run that kept two units apart lost its own route when an attempts-only route joined them: Holy Hell MAP01's 44:53 run was on no route (`routes: []`, 0 runs on the finished route) because another route has `got:BFG9000+got:shotgun`; it could also land on a different finished route. A run is now on the routes whose units it has exactly, and only when there are none are units joined where the run or the route in question joined them (`fightData`, user, 2026-12-17).
- BR10: `stats fights --build` ran out of memory on a map with thousands of attempts (Holy Hell MAP01, 2,176 demos: the 4 GB heap was exhausted and `category.mjs update` printed "fight data not built"). It loaded every attempt in full twice (the records, then the routes each run follows) and kept one object per state row. Each attempt is now read once, reduced to the small record the fight data needs and dropped (`eachAttempt`), and the state lookup is kept compactly. MAP01 builds in 500 MB in 60 s (was over 4 GB, 143 s), byte-identical output. `stats attempts` and `stats fights --describe` read attempts the same way (they held every attempt in full too); their output is unchanged (compared with the old code on STRG MAP04).
- R9: the access layer measured every 16-unit tile boundary on its own, so a floor made of tiles side by side at one height (Holy Hell MAP01's cross corridor) was impassable and everything past it (17 regions the runs enter) unreachable to `--reach`. A boundary between sectors at the same floor and ceiling is now measured with the other such boundaries of its two areas (the connected run that holds it); a lone tile between walls is still a slit (`accessGraph`, user, 2026-12-16).
- `outline` fitted a run to every category's routes, so UV Speed attempts that died early got UV Max fight names; it
  now uses the category's routes (2026-12-07). Note: `fights --propose --write` without `--cat` now writes cat '' (UV
  Speed, the query default) instead of leaving it unset (UV Max).
- `fights --propose --write --cat ''` dropped the category, so UV Speed routes were stored as UV Max (2026-12-07).

### Changed
- Backlog: new BL21, real jumps and real walking distances (user, 2026-12-06: the model suggested two river "jumps" on
  STRG MAP04 that don't cross the river; gap links don't check the line between the edges, and path costs use area centres).
  Phase 1.

### Added
- `query brief` warns when the map's demo folder has demos index.csv doesn't have ("warning: N demos in <folder> are not
  processed yet: run node scripts/category.mjs update <folder> first"; `map.unprocessed` in --json). User, 2026-12-06: 65
  STRG MAP04 demos were missed and the NoMo analysis started on stale data.

### Done
- **BL9 Map briefing** done, repurposed (user, 2026-12-06) as context for Claude rather than a page for the user:
  `query <map> brief [--cat <code>]` (`scripts/lib/brief.mjs`) condenses what exists (the map: WAD, complevel, game data and
  weapon names, regions by group, what each key is needed for, milestones; a line per category; with --cat: routes, the PB
  per region group, fights by deaths, the funnel) and names the notes to read next. Notes: `data/runs/<map>/notes.md` (map)
  and `<view>/notes.md` (category), written by Claude at the end of step 14 with a command and number behind each finding,
  corrected by the user; workflow.md step 14 starts with the brief and the notes. `summary.html` dropped; map visuals moved
  to a new BM9. Removed BL9 from the backlog.
- **BL20 Region groups** done (user, 2026-12-06): named areas made of regions in regions.json `regionGroups` (a region may
  be in several), resolved into region-map.json by regions.mjs (unknown names warned about), and `query <map> groups
  [<run>]` (`scripts/lib/groups.mjs`: `groupSpans`, `resolveGroups`): a run's stretches in each group, or every finished
  run's first entry and time per group. STRG MAP04 has its four groups (lower base, lower canyon, upper base, upper canyon;
  all 53 regions placed; the covered bridge starts the lower canyon). They reproduce the route analysis's base exits: PB
  2:08.86, 00189 2:11.09. Removed BL20 from the backlog.
- **BL18 Verify each demo against its names** done (user, 2026-12-06): processing checks what a demo's file name and
  folders say against what it records, from the widest setting down: complevel (the WAD's COMPLVL lump, else most of the
  map folder's demos), WAD (a name prefix or folder that is a known WAD's name), map (the file name's and map folder's map
  number), category (the file name's code against the header, and after replay against what the run satisfied). WAD or
  map mismatch: an error, indexed and never replayed. Complevel or category mismatch: a flag in the new `check` column of
  `index.csv`. `demoChecks` and `complevelCheck` in category.mjs; the COMPLVL reader moved to `scripts/lib/complevel.mjs`.
  A dry run over all 60,272 demos in the demo folder (read-only) finds 581 errors, all real: 238 `scythe226m` demos on
  MAP27, 150 `scythe26m` demos recorded with Scythe 2, 159 `Valiant…` names on AAliens and HR demos, 20 `lor02m` names on
  MSCP demos, 4 `lor26` names on Scythe demos, 4 LOR demos recorded without the LOR WAD or on another map, and the 6 BB1
  demos. `30uv` (D2ALL movie naming) is not read as MAP30. BL12's "replayed with a mismatch note" now applies only to
  demos whose names carry no map. Removed BL18 from the backlog.
- **BL17 Region links that match what the player can pass** done (user, 2026-12-06): `scripts/lib/access.mjs` (`accessGraph`,
  `reachableWith`), a layer over the sector graph that leaves the regions unchanged, and `regions.mjs <map> --reach <region>
  [--from <region>] [--without key:red,line:N]`. Manual doors open only from the piece of floor their use lines face (STRG
  MAP04's side stairs door: sector 372 lies on both sides of it); doors opened by another line open once that line is
  reached and stay open; keyed doors need their key; openings under 32 are not passable (exactly 32 is: squeeze glide);
  closed door posts inside an area split it where the gaps are under 32 (the bars: sector 406 with red key posts 220,
  16-wide gaps), joined once the posts can be opened. On STRG MAP04: the exit is reachable with everything allowed, no
  region lost; without the red key the soulsphere room, final arena and exit are not reachable; the side stairs are not
  reachable from the gorge side. 9 tests (`test/unit/access.test.mjs`, regions-cli). Removed BL17 from the backlog.
- **BL16 Ammo tracking and weapon efficiency** done (user, 2026-12-06): per-tic ammo and fire events, ammo per region and
  fight, weapon/monster data with WAD game data from DEHACKED, `query weapons` and `outline --weapons` on the game data,
  checked on STRG MAP04 (fight initial state, efficiency by damage, grenades per blast). STRG's own monster-weapon advice
  waits for the DEHACKED work (BD11); the simulator follow-ups are BE1-BE4. Removed BL16 from the backlog.
- **BB7, BB9, BB10** closed (backlog review, 2026-12-06): BB7, the tested Boom v203 MBF-signature demos parse (the LxDoom-signed
  v203 variant was not tested); BB9, out of scope (the only UDMF map found is NoSp2's ZDoom finale, with features dsda-doom
  doesn't have); BB10, advice from a knowledgeable source that it won't affect analysis.

### Changed
- Backlog review (2026-12-06, a handoff merged with the day's changes): the priority order is replaced by a phase plan
  (1 core analysis: BL17, BL18, BL9; 2 reliability: BR1-BR5, BB3; 3 Holy Hell validation; 4 targeted DEHACKED for the STRG
  MAP05 herding case, from BD1); later work stays unphased. BB6 becomes outcome-based (every valid demo readable, corrupt ones
  reported; version 255 read as MBF21). BB2 becomes a new group, Episode runs (BP1-BP5, sizes TBD). BL9 loses its old
  "Phase 5" label. CLAUDE.md lists the BP prefix.
- Backlog: new BL19, other players' demos for comparison (user, 2026-12-06): in `<map folder>/others/<player>/`, processed
  like yours, never counted as yours, comparable by name; Phase 1, after BL9.
- Backlog: new BL20, region groups (user, 2026-12-06): canonical named groups of regions per map in `regions.json` (STRG MAP04:
  lower base, lower canyon, upper base, upper canyon; a region can be in several), for splitting and comparing by area.
- Phase 1 finishes every open BL item, and BL items found along the way join it (user, 2026-12-06): BL17, BL18, BL20, BL9,
  BL19 (BL20 before BL9, which uses the groups).

### Added
- `docs/strg04-route-analysis.html` (https://claude.ai/artifact/SsNMDTRdhR8b7VUMPwmjL5): STRG MAP04 UV Max route analysis (workflow
  step 14): why the PB won, record vs old route by block, deaths and difficulty points, the funnel per route.
- `query weapons` reads the game data (BL16): the WAD's own (`data/game/<wad>`), else Doom II's with the DEHACKED
  warning, else none. Ammo caps and spawn health from it, and per weapon the engine's ammo and tics per attack (one
  cycle, every shot in it) next to the measured ones (`engine` in JSON, `engine ammo` / `engine tics` columns). Each
  monster's advice says whether it is the WAD's own or the Doom II defaults (`advice`; `[Doom II advice]` in text when
  the WAD has its own game data). `outline` names weapons and ammo from the WAD's balance (`9mm pistol`, `dual-wield`).
  On STRG MAP04's 24 finished runs measured and engine agree for all five weapons fired. `readWadBalance()` in balance.mjs.
- Fights get an initial state (BL16, user, 2026-12-06): `fightStats` returns `stateIn` (you: health, armour, weapon
  before the fight; every monster it touches at its health when the fight started, from the first hit's target_health)
  and `landed` (your damage per weapon, projectile hits for the last projectile weapon fired). Trace rows carry health
  and armour.

- `sim/lib/engine-api.mjs`, the simulator's public engine API (user, 2026-12-06): the one file `scripts/` may import from
  `sim/` (pure functions for case-by-case engine questions; base data stays in `data/game/`). `killDistribution` goes
  through it; `test/unit/boundary.test.mjs` enforces the boundary. Rule in CLAUDE.md and `sim/CLAUDE.md`.

- Splash weapons count blasts in the fight model (user, 2026-12-06): `fightStats` returns the fight's `blasts` from the
  explosion reader, and `compareFightWeapons` charges rocket/grenade kills the blasts that touched them (`model.blasts`;
  `outline` prints "grenade launcher: 21 blasts for 28 kills"). STRG MAP04 PB final fight: model 43.4 s against 45.9 s
  real (was 56 s, each splash kill charged its own grenade). The explosion reader moved from `sim/lib/` to
  `scripts/lib/explosions.mjs` (trace reading; engine API rule), tests to `test/unit/`; `node sim/explosions.mjs` unchanged.

### Fixed
- `outline --weapons` on real data (STRG MAP04 PB): kills counted every monster at full health, so damage carried in from
  an earlier fight made fights look over 100% efficient (chaingunner loft 123%: a hell knight at 270, a demon and a
  chaingunner at 2) and inflated the "faster" savings. Kills now count from the fight's start health (attacks to kill from
  the weapon's damage rolls, `killDistribution`), efficiency is damage landed / attacks x the mean damage per attack, and
  fights with no attacks get no weapon lines. The PB's fights now read 38-97%, apart from two explained cases: 113% on a
  lucky 3-blast cacodemon, and the final fight's model above the real time from grenade splash (counted per target).

### Done
- **BB1 Three complevel-3 Success demos that don't finish** closed, not a bug (user, 2026-12-06): the demos were
  misnamed resets. kditd `E1M2-0150` and `E1M2-0155` are E1M1 attempts (0:28.86, 0:06.26), tsoh `E1M1-0146-2` an E2M1
  attempt (1:05.77); the headers already said so. The item had taken the "Success" folder as a claim they finish.
  Removed BB1 from the backlog.

### Changed
- Backlog: new BL18, verify each demo against its folder at processing (WAD, map, category, complevel; user,
  2026-12-06), first in the priority order. BB4 stays as it is.
- Backlog: BL16 trimmed to what closes it (query weapons on the game data, outline --weapons on a real map; the DEHACKED
  game data was done); new section BE, weapon simulator (user, 2026-12-06): BE1 hit chance by distance, BE2 mixed rooms,
  BE3 "ready again", BE4 even-split blasts.
- `query.mjs attempts` reads the fight data (user, 2026-12-06): per route its fights' instances (an attempt counts on every
  route it matches, no longer only the first one that fits), then every fight once per attempt; an ending carries when
  it entered the fight, its time and kills there.
- STRG MAP04 fights.json named (user, 2026-12-06): 17 milestone names (switches by where they are pressed and what they
  do, e.g. hell knight switch; the two rocket launcher secrets by place) and 37 fight names by where the killing happens,
  told apart by where they start; ids follow the names.
- Backlog section BS, data storage (user, 2026-12-06): generated data into one SQLite database per map (BS1 schema and
  builder, BS2 fight data tables, BS3 build hooks, BS4 event tables, BS5 the query tool on the database, BS6 what stays
  files); definitions stay tracked JSON.
- Every milestone difference is a route (user, 2026-12-06); an attempts-only branch of one milestone is no route, its
  attempts are early resets. STRG MAP04 UV Max: 11 routes (2 finished, 9 from attempts).
- Attempts on routes (user, 2026-12-06): an attempt counts on every finished route its completed milestone units match
  (the stretch it died in does not count against it), else on the attempts-only routes it matches; `shared` is replaced by
  `none` (no unit completed). STRG MAP04 UV Max: 852 attempts on a finished route (record 238, old 718), 71 on
  attempts-only routes, 4 reached no milestone.
- Backlog BL17: region links that match what the player can pass (one-way manual doors, keyed doors, gaps narrower than
  the player).
- Routes come from attempts too (user, 2026-12-06): `routeTree` adds an attempts-only route for every place attempts went
  that no other run continued past (`finished: false`, `furthest`: the fastest time to its last unit), after the finished
  routes, most attempts first; `offRoute` is gone (every attempt is on a route or before routes part). STRG MAP04 UV
  Max: 12 routes, 2 finished, 10 from attempts only.
- The map page can draw positions as dots, one colour per run (`regionsHtml` `marks`), and close-ups of any spot
  (`zooms`), where two-sided impassable lines (fences) show red; used for the STRG MAP04 --check-runs spots.
- The map page can show flagged areas outside the regions, greyed out and see-through (`regionsHtml` `flagged`); used
  for the STRG MAP04 --check-runs areas (sectors 155, 217, 519, 520).
- Regions come from the map alone (user, 2026-12-06): `regions.mjs` no longer adds areas runs entered (`--no-runs` is
  gone); `reached` (sectors) in regions.json adds a place on purpose. Side command `regions.mjs <map> --check-runs`
  lists the unreachable areas finished runs and attempts entered, writing nothing; `query.mjs` notes when runs spend
  time outside every region. STRG MAP04: regions unchanged; 4 areas flagged, all from attempts.
- Rules sit next to their commands (user, 2026-12-06): `scripts/CLAUDE.md` and `sim/CLAUDE.md` have a section per
  command (options, output, and its rules: textures, region cuts and names, routes and fights, balance, analysis
  principles); the root CLAUDE.md says to read a command's section before using it, in the workflow or on its own, and
  drops its Pipeline and Analysis rules sections. `workflow.md` is the order of steps (command, who decides, what it
  writes). `docs/analysis-flow.html` is deleted.
- CLAUDE.md has an "Analysis rules" section (user: analysis rules are the project's and belong in source control;
  development preferences stay personal): the judgement rules for textures, region cuts, region names, weapons and ammo,
  routes and fights, and analysis principles (UV Max priority, case-by-case comparability, complevel per run). Backlog
  BD11: the DEHACKED ingest steps per WAD.
- STRG rebuilt from nothing through the workflow (user; backups in output/backups/): registered from its file, MAP04
  prepped and processed again (index.csv now with complevel), the 98 textures labelled again from the sheets (9 judged
  differently: PTBBIG and PTBBIGSK stone, BRONZE3 wood, the SW1 switches by what they are set in, ...), and a fresh cut
  review: 34 cuts, 53 regions named from --describe (the blue key plate is part of the north gorge: a texture patch is no
  place). CLAUDE.md lists the cut review rules. The old strg01-03 regions and MAP04 fights.json are gone until those
  steps are redone. The real-data herding test follows the new region names.
- The WAD registry holds identity only (user: complevel is per demo; a run at the wrong complevel can still be
  analysed): data/wads.json entries lost their complevel (one is now an error) and `wadComplevel` is gone. Triage flags a
  demo whose complevel differs from its WAD's COMPLVL lump (as dsda-doom reads it), else from the level most of that
  WAD's demos use (no flag on a tie or a single demo).
- Complevel per demo, not per WAD (user: a run at the wrong complevel may still be worth analysing): index.csv has a
  `complevel` column (the level the demo was recorded at); the weapon comparison picks vanilla or Boom numbers from the
  run's own complevel instead of data/wads.json.
- Both traces always (user: which trace is read is the choice): every replay writes the event log and the detail
  trace (fork `run-trace` 218cc5e: `-trace_detail <file>`); processing keeps `trace-detail.csv.gz` per run and
  `<stem>.detail.csv.gz` per attempt; `query ... --detail` reads them. STRG MAP04 retraced: all 22 query outputs the same
  from either trace (the detail ones about twice as slow); run and attempt traces 54 MB -> 142 MB.
- The trace is an event log by default (user: keep movement and inputs, behind a switch): the fork (`run-trace` 757d9e2)
  writes events plus `state` rows when the sector, weapon, ammo, health, armor, kills, items or secrets change, `teleport`
  and `end` rows; `-trace_detail` (`demo.mjs trace --detail`) adds the per-tic rows. The readers rebuild visits, positions,
  per-tic rows and attempt end states from it. STRG MAP04 retraced: traces 124 MB -> 54 MB, loading every UV Max run
  14.7 s -> 7.6 s, all 22 query outputs identical to before.
### Fixed
- `areaAt`: a point on (or just past) a piece's wall went to the sector's first piece, however far away; now the piece
  with the nearest wall (the event log puts the player where it entered a sector, 0.02 units from the wall in STRG
  sector 131).
- Attempts as runs, part 6: the `attempts` command reads the shared run set instead of loading attempt traces itself
  (same results on STRG MAP04: record 261 attempts, old 606, 60 on neither).
- A door cuts a region only when a use action opens it (user): pressed on the door (DR, D1, keyed) or a switch elsewhere
  (S1, SR), or a shot line (G1, GR; user). A door only a walk-over line opens (a monster closet's wall, a trap reveal) is part of the room. STRG MAP04:
  the switch cave closet, the green armor water cave and the catwalk above the chaingun room rejoin their rooms (57
  regions).
- Regions start joined and are cut down (user): every two-way passage joins, however narrow; only hard facts cut: doors
  (plain doors too now; the door sector goes to a room on one side), teleports, one-way drops and climbs, lifts, moving
  floors and jumps between floors more than 24 apart. The size and width rules are gone (openings under 128 or under 15%
  of an outline, small pieces, ledges joining the nearest height): they decided by arbitrary numbers. An open passage that
  should still divide two places is listed in regions.json `cuts` (sector pairs), decided per map. A ledge left only by
  drops stands alone. Real STRG MAP04 with no cuts: 26 regions (13 unnamed).

### Added
- `query.mjs fights --describe` (user, 2026-12-06): milestones with what the map says about them and where runs were when
  they happened, and each fight's profile over every run through it (regions in order with time and kills, what died,
  where most kills are), for naming. Milestone names in fights.json `milestones`; the fight data carries them. Naming
  rules in scripts/CLAUDE.md.
- Fight data (user, 2026-12-06): `query.mjs fights --build` writes `<view>/analysis/fight-data.json` from every run and
  attempt: catalogue milestones and fights with totals (an attempt counts once), routes as ordered milestone and fight
  items with per-route instance data (died here, times, kills, the state going in), and every attempt's routes, fights
  got through and ending (decided by regions when it died right after routes part, else undecided; past an
  attempts-only route's last milestone). `category.mjs add` / `update` rebuilds it for maps with a fights.json.
  `routeTree` routes give `furthestRun`; `addRoute` keeps a stretch's catalogue fights and matches stretches by unit.
  STRG MAP04 UV Max: 11 routes declared, 37 fights; 925 of 927 attempts on a route (903 in one fight, 12 undecided,
  10 past their route).
- `node scripts/demo.mjs register <wad file>` (user: the WAD ingest registers a WAD, from its file alone): adds the
  WAD to data/wads.json as an entry named after the file, or to the cosmetic list when it has no maps or gameplay lumps;
  already listed changes nothing; a file another entry owns is an error. `registerWad`, `formatRegistry` (the file's
  one-entry-per-line layout).
- Attempts as runs, part 5: `weapons` without a run and `herding --all` use every run, attempts included (`--finished`:
  finished only); herding lists finished runs fastest first, then the attempts. Loading every STRG MAP04 UV Max run takes
  about 15 s; the real-data herding test uses `--finished` to stay under its time limit.
- Attempts as runs, part 4: `outline <attempt>` ends with the fight it ended in ("died after 36.40 s, 20 kills, 114
  damage taken"), and fits the route by how the attempt really ended.
- Attempts as runs, part 3: `sections` and `regions` include attempts. A section counts once an attempt completed it;
  a region once it was done with it (reached the PB's next milestone after the PB's last tic there: region time includes
  revisits). Each attempt's end counts as a death or reset in the section and region it ended in. Every best shows the
  kills behind it (PB / best run) because a best may do less work (user: comparability is judged case by case, no rule;
  STRG: secret 73 -> tag 8 best 7.69 s with 7 kills against the PB's 41).
- Attempts as runs, part 2: `routes` is a route tree over every run, attempts included (`scripts/lib/routetree.mjs`):
  each run as its order of milestone units (weapons count, under 2 s apart one unit; an attempt's last unit within 2 s
  of its end is left out as maybe incomplete). Routes are the finished runs' orders, each with the attempts that got
  past where it parts from the others; branch points list every split with how many reached each side, finished, ended
  there and the best time to it, attempts-only sides included. A route that only splits a unit another finished run has
  merged is the same route. STRG MAP04 UV Max: 2 routes (record 3 finished + 134 attempts, old 21 + 614), 71 attempts
  off both (e.g. the chainsaw after the chaingun, 22).
- Attempts as runs, part 1 (user: attempts are full runs that end at a death): the query tool loads the category's
  attempts with a kept trace as runs ending in a death or reset (loaded on first use); `runs` lists them after the finished
  runs with an `end` column; every command that takes a run takes an attempt (`compare` stops where the attempt ended);
  `--finished` keeps the finished runs only. Gzipped attempt traces are read wherever a command reads a trace.
- STRG MAP04 data rebuilt from scratch (user): map prep, all 1,273 demos processed again (46 finished, 1,009 attempt
  traces, the same PBs; every tracked file came out identical) and a fresh fights.json on the new regions: routes record
  (01114, 16 fights) and old (00189, 17 fights) cover 867 of 927 UV Max attempts.
- STRG texture labels for EXITDOOR (tech), PTLGPIPE (metal), BRONZE2 (wood, not bronze) and FLATBRKB (brick): walls the
  redone region outlines now show, judged from the contact sheets. Found in a from-scratch strg04m run in a sandbox (map
  prep, processing 1,113 demos in 2 min, regions, fights, attempts); CLAUDE.md now has the texture review after a first
  regions pass (the sheets need region-map.json).
- regions.html (user): hovering a region on the map lights it up and shows its name; clicking it goes to its name in
  the table (selected, ready to rename); hovering a table row lights its region up.
- STRG MAP04 regions redone under the start-joined rules (user: done with MAP04, old data need not carry over): 39 cuts
  in regions.json taken from the reviewed layout with the user's corrections (arena antechamber apart from the final arena,
  the blue key side stairs on their own, the main hall's two sectors back from the central hall); doors and one-way drops
  split a few more places (the exit cave's spectre cave, the rock cave behind the switch cave, pillar tops). 60 regions,
  named by Claude from --describe; the old names were replaced.
- Openings to review for cuts: `node scripts/regions.mjs <map> --openings` (and region-map.json `openings`) lists each open
  passage that is the only way between two parts of a region, narrowest first, with its width, floors and each side's
  sectors and landmarks (`regionOpenings`).
- Regions compared with their neighbours (user): `scripts/lib/relations.mjs` (`regionRelations`, `sectorCentroids`)
  gives region-map.json `groups` (connected regions of the same openness) and per region `relations`: neighbours with
  direction and height difference, overlooks (64+ lower), rank in its group by floor height (upper / middle / lower),
  side of the group, role (hub, dead end, connector, ledge, chokepoint), entrances to other groups, the nearest region of
  another group and monster density against the group; `--describe` prints them. STRG MAP04 from scratch: base, canyon,
  back building, red key caves and final arena found as groups; canyon upper/lower and sides match the user's names.
- Region descriptions for naming (user: Claude names regions, no hard-coded place words): each region's `edges` by
  compass direction in region-map.json (walls with height, rises, drops, level openings; `regionEdges`) and its shape
  (area, outline, average width), and its placed things by kind (monsters by type, weapons, keys, powerups, health,
  armor, ammo, barrels, teleport landings); `node scripts/regions.mjs <map> --describe` prints one block per region. Tried on a
  from-scratch STRG MAP04 run: geometry named the bridge, trench, stairwells, flooded trap cave and sunken arena.
- Texture review from the pictures (user: names are not good enough; judge the picture, the name only a hint):
  `scripts/lib/wad/graphics.mjs` decodes the WAD stack's palette, flats, patches and TEXTURE1/2 (PWAD over IWAD, stock
  names a PWAD changes are flagged); `node scripts/textures.mjs <map>` draws the textures a map's regions use as numbered
  contact sheets (`scripts/lib/texsheet.mjs`, `scripts/lib/png.mjs`) with a legend; the labels from looking at them go
  in `data/runs/<wad>/textures.json` (material, or { material, liquid }) and beat the name keywords. STRG reviewed: 98
  textures (its SLIME01 is water; the canyon cliffs, PTSCRP, rock).
- Texture context (user: "go off its name for now"): `scripts/lib/textures.mjs` classifies wall textures and flats by
  name (rock, brick, stone, wood, tech, metal, flesh, liquid, trim; sky; water / slime / lava / blood) and sums a
  region's outline walls (one-sided and facing other regions, by visible area; user: region edges, not sector edges),
  floors (by sector area, from the linedefs), sky and heights into a label such as
  "outdoor, rock, slime floor, big height changes" ("mostly unknown textures" when half the walls have unknown names).
  `scripts/regions.mjs` writes it per region into region-map.json, with the WAD's own names from
  `data/runs/<wad>/textures.json` ({ NAME: material }, tracked); `query regions` shows it.
- Attempts on the route (user): processing keeps every attempt's trace gzipped (`attempts/<stem>.csv.gz`; short ones
  and finishes get none). `query <map> attempts` maps attempts and finished runs onto the declared fights
  (`scripts/lib/attempts.mjs`: fights got through, the fight it ended in by death or reset, time and kills there, off
  route) and prints per fight: entered, got through, died, reset, best and median time through.
- Routes in fights.json (user): a catalogue of every fight on the map plus routes that list fight ids in order (an
  entry may override boundaries). `fights --propose <run> --route <name> --write` adds a run's route, reusing catalogue
  fights with the same boundaries. `attempts` matches each attempt and run to the route it fits (on route, most fights
  got through) and prints the funnel per route plus the fights shared by routes; `outline` uses the route the run fits
  (or `--route`). STRG MAP04: routes record (01114) and old (00189); 141 of 951 attempts and runs fit neither.

### Changed
- Regions (user): a lift joins pieces into one region only within 24 units of height, like moving floors; otherwise it
  links two levels. STRG MAP04: the blue bridge (with its lift, sector 77) is no longer one region with the canyon floor
  and water below it, and the lift below the spiral stair entrance splits that region's two levels.
- Fights proposal (user): milestones under 2 s apart are one unit; every stretch between units is a fight (`--min-kills`
  now defaults to 0); with regions, a stretch splits at 5 s+ kill pauses at the first new region entered (pieces under 3
  kills or 8 s merge back), saved as `startAt`/`endAt` and resolved per run. STRG MAP04's record: 16 fights.
- Milestones (user): only deliberate actions: one-shot switches you press or shoot (S1, G1), keys, weapons, secrets and
  the exit. Walk-over lines (W1, WR) are passed through, not route steps (STRG MAP04's final trap fired 11 walk-overs in
  3 s, one 0.1 s section each); repeatable switches (SR, GR) are lifts and doors; exit lines are covered by the exit.

### Added
- DEHACKED game data (user): the reader now takes every Thing field, Frame durations and next frames, Pointer and BEX
  [CODEPTR], Weapon, Ammo and Misc blocks; the game data is built from an engine model the patch is applied to (damage follows
  each weapon's action, pellets and missile); `node sim/build-game-data.mjs <wad>` writes `data/game/<wad>/`, and
  `query outline --weapons` uses it. Weapons whose attack goes back to the ready frame without A_ReFire (STRG's dual 9mm) get
  their cycle from the time back to ready. STRG's data matches what its traces measured.
- Fights and the per-fight weapon comparison (user; BL16 step 4): `query fights [--propose] [--write]` and
  `query outline <run> [--weapons]` over `fights.json` (route sections between milestones, weapon pickups included); the
  comparison uses the Doom II game data, in trigger time, with efficiency and flags. Tested on made-up runs only.
- Fork trace (user): BFG sprays as `explode` rows (`kind=spray`), tracer hits `part=tracer`, linked to the ball's direct hit;
  every explode row has `kind` (fork local). `node sim/explosions.mjs` adds a BFG section per spray (ball hit, tracers that
  hit, split across targets, kills). Integration test on a Holyhell MAP01 attempt (skips without the demo).
### Fixed
- Jumps (gap links) need a real drop: across a dip within 24 units you walk, so it is no jump (STRG MAP04: a 16-unit dip
  counted as a jump joined the flooded trap cave to the canyon riverbed).
- BFG spray delay is 12-15 tics after the ball touches (P_ExplodeMissile shortens the first death frame by P_Random & 3 and the
  frame counts down on the explosion tic), not 16.
- BFG in the game data (user): timing (ball 30 tics in, 40 cells, tracers 16 tics after the ball touches), ball and tracer
  damage, the vanilla tracer walk (17 table entries per tracer; reproduces the datadump's 40-tracer range), full shots,
  balls and tracers to kill (all match the datadump), and tracers on a target by distance with kill chances.
- Explosion reader uses explode rows when a trace has them (exact grouping and direct hits by blast/part; only the
  player's rockets); older traces keep the per-tic grouping.
- Fork trace (user): `explode` rows for every radius attack, and `blast`/`part` on the direct and splash hits that belong to
  each, so a rocket's direct hit and its splash link exactly even when several explode on one tic (fork fbb3c263c, local).
  Integration test on strg04m-00189 (still 6:10.17; 65 explode rows). Query tests updated for the new strg04m PB (01114).
- Explosion reader (rocket layer 3, user): `node sim/explosions.mjs <trace.csv...> [--json]` (sim/lib/explosions.mjs, pure) reads
  what each of the player's Doom II rockets did from trace hit rows only: direct hit, things caught by splash, the gap
  from the blast each was at (128 - splash), kills, overkill and self damage; summarised per rocket and per thing type.
- Rocket splash on neighbours (rocket layer 2, user): `neighbourSplash` / `neighbourTable` in sim/lib/gamedata.mjs and
  damage.json `rocket.neighbours`: per monster and the player, reach along an axis and the diagonal, splash by distance,
  average splash within 64-192 units (packing), and the splash-only kill distance.
- Rockets in the game data (user): launcher timing (rocket 8 tics in, 20 per rocket), contact damage, and the splash on the
  rocket's own target from the explosion geometry (`rocketSplash`: gap 11 + 0..19 units, closed by the target's walking step;
  head-on or averaged over 0-45 degrees). Rockets-to-kill per monster match every rocket average in Billa's datadump (head-on).
- Monster data, monster by monster with the user: every Doom II monster's attack (hitscan, melee-or-missile, streams, volleys,
  homing, vile blast), projectiles, melee range, drops, death spawns and flags2 in monsters.json; behaviour.json notes for each
  (lost souls collated with the pain elemental) plus retarget and infighting rules. Corrected: the chaingunner's refire keeps
  firing 40/256 without sight.
- Game data, monster by monster (user): monsters.json gains each attack's details (`ATTACKS`, checked against p_enemy.c), the
  dropped item and flags2 (dsda/global.c); `data/game/doom2/behaviour.json` (hand-written) holds the user's speedrunning notes.
  Zombieman: one hitscan bullet, 3-15, spread 22.4 degrees, fires 10 tics in, drops a clip; low priority (user).
- Game data (user): `sim/lib/gamedata.mjs` reads the engine source (info.c frames and mobjinfo, d_items.c weaponinfo, p_pspr.c
  actions and switch speed) and computes exact damage and attacks-to-kill distributions per RNG model; `node sim/build-game-data.mjs`
  writes `data/game/doom2/{weapons,monsters,damage,kills}.json` (tracked). Weapons: fist, berserk, chainsaw, pistol, shotgun, SSG,
  chaingun, plasma (rockets and the BFG left out). Checked against hand-verified frames and every average in Billa's datadump.
- Weapon scenarios (user): a switch-cost table for the chaingun (same 32 + 32 tics as any weapon; at full efficiency); the switch-cost
  legend names the weapon.
- Weapon simulator, arch-vile with the chaingun (user): `windows` gap mode { gap, period 86, blastAt 66, painchance 10, painTics 10 }:
  keep firing, attacks due in the gap before each blast wait for it, a pain roll cancels the vile's attack. The arch-vile table adds the
  chaingun losing 2/4/6/8 bullets per blast; ranked cells show windows / blasts hidden.
- Weapon simulator, chaingun (user): `burstFire` in `simulate` (a pair every 9 tics: release on the tic A_ReFire runs, press again
  on the ready frame; every bullet exact) and `sim/scenarios/chaingun.json`: zombiemen, shotgun guys, imps and chaingunners 1-10,
  berserk 20/30/40% against the chaingun held (0/10/20%) and burst-fired.
- Berserk scenario (user, for context): hitscanners and demons mixed, 8 monsters (zombiemen and shotgun guys with 0-8 demons).
- Weapon simulator, more berserk scenarios (user): chaingunners, groups of 1-4 big monsters, switching to the fist for a big
  monster (and back), and the arch-vile by punches per window (1-4) at full efficiency: `windows` { punches, period 86, painchance
  10 } in `simulate` (A_VileAttack lands 66 tics into its attack and needs sight; a pain roll cancels the attack, so the punches
  go on; summaries report the windows waited out).
- Weapon simulator, imp scenarios (user): ready again (`ready`: the last attack plays out: punch 22, SSG 62, shotgun 44, chaingun
  8 per pair; chaingun bullets in pairs), weapon switching (`switchIn` / `switchBack`, `SWITCH_TICS` 32: A_Lower + A_Raise 16 each),
  mixed groups (`monsters`, scenario `groups`) with a penalty per monster. `sim/scenarios/berserk-imps.json`: B a row of imps,
  C punching efficiency 0-30%, D switching to the fist mid-fight, F mixing in demons; every cell shows last kill and ready again.
- Weapon simulator, RNG models (user): `model: 'vanilla' | 'boom'` in `summarize` / `runScenario` (`randomSources`), `complevelRng(complevel)`
  (below 7 vanilla, m_random.c demo_compatibility; 7 and up boom). The boom model reproduces the datadump's Boom numbers (SSG
  caco 2.47 blasts, shotgun imp one-shot 87%). `node sim/run.mjs <set>` writes both models; the page switches between them.
- Weapon simulator, vanilla pellet walk (user's runs are complevel 2): one shotgun / SSG blast reads rndtable in order with
  stride 8 / 10 (per pellet: damage, spread, P_SpawnBlood 4 calls, pain roll), `blastDamage()`; berserk unchanged. Reproduces
  Billa's Kill Chances Datadump (Doomworld 2024) vanilla tables exactly. `sim/reference/kill-chances.json` and `.html`: the
  whole datadump (damage per weapon, average hits per weapon and monster, vanilla and Boom, key chances, rocket splash),
  each claim marked verified against the engine source or not, minutiae left out, and what it means for our scenarios.
- Weapon scenarios (BL16, user): `scripts/lib/scenarios.mjs` simulates Doom II weapons (berserk fist, chaingun, shotgun,
  super shotgun) clearing groups of monsters with the engine's damage formulas, frame timings and random table (rndtable),
  multi-kill blasts spreading pellets over N lined-up monsters, and per-weapon efficiency penalties; `BERSERK_SCENARIOS`
  (imps, zombiemen, shotgun guys, demons, one big monster) with the user's penalties. `node scripts/scenarios.mjs berserk`
  writes output/scenarios/berserk.json and .html (clear time per group size and weapon, rank, range, clean multi-kills).
- Query: `weapons [<run>]` (BL16 step 3 b): weapons as measured over the category's runs (or one run): ammo, attacks,
  ammo and tics per attack, damage per attack, dps, damage per ammo and per ammo worth; monsters killed (lost souls left
  out) with health (measured from first hits) and the weapons that suit them, each with a reason; the WAD's notes.
  `data/strg/balance.json` (tracked, hand-written): STRG ammo names and worth (9mm 1, shells 5, 40mm 10, .223 1.1, from
  max ammo), weapon names from the DEHACKED pickup messages, grenades first for cacodemons, the user's notes.
- Weapon and monster data (BL16 step 3 a): `scripts/lib/balance.mjs` `weaponStats(runs)` measures each weapon from traces
  (attacks, the ammo type it spends, ammo and tics per attack, damage capped at the target's health, dps, damage per ammo;
  projectile hits count for the last projectile weapon fired, barrels for none), `monsterHealth(runs)` (spawn health per
  sprite from first hits), `DOOM2_BALANCE` (Doom II names, ammo worth, weapon/monster pairings with a reason each) and
  `mergeBalance` / `readBalance(dataDir, wad)` (a WAD's `data/<wad>/balance.json` over the defaults).
- BL16 step 2 done (ammo across the route; backlog text updated, BL16 stays for steps 3-4). Integration checks on 189:
  visits chain, every ammo type balances, all 737 fire rows and 12,956 tic rows counted once.
- Query: `compare <a> <b> --by regions` also shows ammo spent per stretch for both runs (BL16 step 2 c): text columns
  `a ammo`, `b ammo` (short WAD labels, non-zero types, `-` for a trace without ammo columns), `segments[].a/b.ammo`
  (`{ clip, shell, misl, cell }` or null) in --json.
- Query: `ammo <run> [--json]` (BL16 step 2 b): one row per region visit (entry time, region, time there, per ammo type
  `entry->exit -spent +picked` with WAD labels, top 3 weapons by time held with attacks started), then run totals and
  every weapon. Needs regions and a trace with ammo columns (else an error saying to retrace). --json: `{ run, labels,
  visits, total }` with generic ammo keys and weapon numbers.
- Ammo across a run (BL16 step 2 a): `scripts/lib/ammo.mjs` (pure) `ammoStretch(rows, start, end)` gives ammo held at entry
  and exit, spent and picked up per type (generic keys clip/shell/misl/cell; every drop or rise between consecutive trace
  rows, event rows included), fires per weapon (`fire` rows) and tics per weapon (`tic` rows); `ammoByVisit` per region
  visit (each visit runs to the next one's entry, so exit = next entry) plus run totals; `ammoLabels(wad)` (vanilla
  bullets/shells/rockets/cells, STRG bullets/shells/40mm/.223) and vanilla `WEAPON_NAMES`.
- BL14 done (monster herding analysis): removed from the backlog; `herding` documented in CLAUDE.md; integration
  checks on the real strg04 runs (189 herds both eastern trench cacos, 711 to the blue key path at 3:18.43 and 710 to
  the final fight at 5:38.94; 239 kills both in the trench about a second apart).
- Query (BL14 b): `herding <run>` lists a run's big fights (region, span, kills, strays) and each herded stray (where it
  spawned, how far it moved, killing blow, direct / splash / infighting share), with a summary; `herding --all` gives
  strays per run and fight region, fastest run first (text: top 6 regions + other), `--things 710,711` when, where and
  how those things died in each run. Region lookups without a sector find it from map.json (death points).
- Herding (BL14 a): `scripts/lib/herding.mjs` (pure): per counted kill (placed monsters, lost souls ignored) its spawn and
  death region, distance moved, damage split (direct player fire / player projectile or splash / infighting / other) and
  killing blow; big fights (kills no more than 3 s apart, 6+ kills); herded strays (died in a big fight away from a known
  spawn region, moved 256+, killing blow not direct and under half its damage direct); runs side by side. Thresholds are
  parameters (`HERDING_DEFAULTS`). `raycastSectorLocator` exported from `wad.mjs` (point -> sector from map.json).
- Trace build (BL13, fork 8e5597d13): kill rows carry the monster's thing id (`id=<THINGS lump index>`, the `id` in
  `map/things.json`; `id=-` for monsters spawned during play); new `hit` rows for damage dealt to anything but the player
  (target, id, amount, source, inflictor, target_health before the hit). 189: all 224 kills map to a placed monster of
  the same type; 1,691 hits. `checkTrace` adds the check "kill ids are placed monsters of the same type" when kills
  carry ids (prepare-map validation: 10 checks with a new trace).
- Trace build (BL16 step 1, same fork commit): `ammo_clip`, `ammo_shell`, `ammo_misl`, `ammo_cell` columns before
  `detail` on every row, and `fire` rows (one per attack started in `P_FireWeapon`: trigger pull or refire; `weapon`,
  `refire`). 189: 737 fires. `parseTrace` returns `weapon` and `ammo` (null for older traces). strg04 data retraced.
- Query: `compare <a> <b> --by regions` shows kills and damage taken per stretch for both runs (text columns `a kills`,
  `b kills`, `a dmg`, `b dmg`; `segments[].a/b.kills` and `.damage` in --json), from the trace's kill and damage rows
  between the stretch's start and end tics (`stretchTotals()`) (BL15 b).
- Query output names things instead of sprite codes (BL15 a): `bursts` (text column, `best.names` in --json), `deaths`
  killers (text) and `pickups` (`name` field). Names come from the map's things.json (DEHACKED renames included) by type
  index; sprites are paired with types by the runs' kill and pickup rows (a shared sprite lists every name, e.g. strg04's
  HEAD = "spectrocaco or cacodemon"), with vanilla names as the fallback; `player` = own attack, `none` = environment
  (`scripts/lib/names.mjs` `thingNamer()`).
- regions.html: region names are editable fields; focusing one highlights its region on the map; Save stores changed names in
  the published page's database (collection `names`), which Claude reads back into regions.json. Opened as a file, the
  highlight works and Save is off.
- Regions given the same name (case and outer spaces aside) merge into one region, adjacent or not.
- Region routes list every visit to a region, not only the first (visits under 0.5 s left out unless a region is only
  ever visited briefly; repeat visits are numbered region #2, #3 in route comparisons). 189: 65 visits over 39 regions.
- Routes include item steps: the first time each weapon is obtained and every key (`routeWithItems()`); route
  comparisons line them up as `got <item>`.
- Query: `compare <a> <b> --by regions` lines up two runs' region routes (visits and items) with per-step deltas and the
  running gap; `route` ends with the run time.
- Floors and ceilings that triggers move are linked at the height they end at (lower to lowest/highest adjacent, 8 above
  highest, raise to next higher, raise to lowest ceiling, ceiling raise to highest), not as passable at any height; only
  stairs builders and generalized movers stay wildcards. Jumps land at most 24 above takeoff. strg04: the rock ledges and
  pillars the user flagged (unnamed 20, 22, 24, 32) are now unreachable; 297 areas clipped, 43 regions.

### Changed
- Data layout (user): run data moved from `data/<wad>/` to `data/runs/<wad>/` (STRG data moved; `data/wads.json` and `data/reports/`
  stay at the top). Next to it: `data/game/` (game data per source, generated by sim/) and `data/profile/` (player data, later).
  Config: `runsDir`, `gameDir`, `profileDir` under `dataDir`; every per-WAD path uses `runsDir`; tests use the sandbox's `paths.runs`.
- Weapon scenarios (user): the chaingun column is in every punching table (demons, big monsters, pain elementals, both mixes),
  not the arch-vile (punch windows) or switch-cost tables.
- Scenario set renamed (user): `sim/scenarios/berserk.json` -> `weapons.json` ("Weapon scenarios"), output `output/sim/weapons.*`;
  `node sim/run.mjs` runs it by default.
- Berserk scenarios (user): the chaingun (held, no penalty) is a column in the zombiemen, shotgun guys, imps and chaingunners tables;
  the separate chaingun set is gone (burst fire stays in the engine).
- Berserk scenarios (user): one switch-cost table over every monster type (kind `switch-cost` in `runScenario`) replaces the
  six switching tables: per monster and group size (1-8, big monsters 1-4), ready again with the fist out against switching in
  and back, and the 64-tic switch's share of the fight at 20% and 40% (shaded under 20%). Per weapon later (user).
- Berserk scenarios (user): one table per big monster (revenants, cacodemons, hell knights, barons, pain elementals), groups of 1-4,
  replacing the combined single and group tables; chaingunner note warns how dangerous punching them is.
- Weapon simulator, berserk only (user): `sim/scenarios/berserk.json` drops the other weapons and compares berserk efficiency 20-40%
  in 5% steps in every scenario (imps, zombiemen, shotgun guys, demons, big monsters, pain elemental, imps and demons mixed,
  switching to the fist for imps / demons, with and without switching back); `berserk-imps.json` folded in. Efficiency tables
  show the time lost against the first column instead of ranks; the weapon facts table lists only the weapons used.
- Weapon simulator moved to its own folder `sim/` (user): `sim/lib/engine.mjs`, scenario sets as data in
  `sim/scenarios/<set>.json`, `node sim/run.mjs <set>` writes `output/sim/`; `npm test`, `test:all` and `coverage` include
  `sim/test/`. Berserk set: new pain elemental scenario (1-2, berserk at full efficiency: a lost soul that cannot move into
  its spawn spot dies at once, `A_PainShootSkull`).
- Balance (BL16 step 3, user): weapon 0 is the berserk fist (20-200 a punch, 17 tics held; the plain fist is never used);
  demons list it after the super shotgun.
- Regions are now passability sections (worked out with the user on STRG MAP01-04): stretches you can move around in
  both directions, cut at one-way passages (drops, teleports, jumps up more than 24), keyed doors and narrow openings
  (under 128 units, or under 15% of the smaller side's outline). Stairs, plain doors and floor detail do not cut;
  hidden-line detail joins only within 24 units of height; small ledges join the neighbour nearest their height. Seeds
  only name the section they are in ('unnamed N' otherwise); seed growth and folding are no longer used. regions.html
  is filled by region (thin walls, hidden walls dashed, no labels). strg01-04: 21 / 34 / 48 / 52 regions.
- Regions (BL5 follow-up): enclosed regions (90%+ of their boundary on one region) and small ones (perimeter under 768)
  fold into a neighbour; key, secret, exit and start regions never fold; `keep: [seed ids]` in regions.json opts out.
  strg04: shotgun, backpack 2 and memories of specter folded, 24 regions.
- Regions only cover playable areas: reachable from the player start (no runs needed), plus areas runs entered
  (`--no-runs` for the pre-run view). Areas joined by automap-hidden lines (`ML_DONTDRAW`, e.g. floor detail) are one room
  and never split; a region whose seed shares a room with another is absorbed. S1 and exit seeds in an alcove the player
  never enters sit where the switch is pressed from (`pressArea`). Hidden lines and unreachable areas are not drawn.
  strg04: 303 of 1,080 areas clipped (304 before runs; sector 82 is reached by a gap run), 23 regions.
- Gap links: across a lower sector, areas whose walls are under 256 units apart are linked both ways whatever their
  heights (runs and jumps; generous on purpose). They make areas playable, but regions grow on foot only; jump-only
  areas join the nearest region by wall. strg04 before any run: 229 areas clipped, sector 82 playable, 23 regions.

### Fixed
- Arch-vile attack cycle is 94 tics, not 86 (66 to A_VileAttack, then its own 8 and 20 of recovery): the scenario windows use 94.
- Unit test run hung (no timeout) when the BL15 file-lock test's PowerShell helper exited without holding the file:
  `holdOpen` now also settles on exit (the test skips with PowerShell's message) and the test has a 60 s timeout.
- Trace build (fork 9ebd42942): `ammo_misl` and `ammo_cell` were swapped (written in header order from `player->ammo[0..3]`,
  but the engine order is clip, shell, cell, misl), so rockets / 40mm showed as cells / .223 and the reverse. strg04 retraced;
  integration test "regression: rocket launcher attacks spend ammo_misl, not ammo_cell" (found by the BL16 step 2 agent).
- Flaky test "processDemos rebuilds an existing run folder in place" (BL15 d): on Windows, replacing a file by rename
  fails with EPERM while another process (virus scanner, search indexer) holds it open for a moment after it was written,
  as the test's freshly written run folder invited. Reproduced by holding run.json open from another process; category
  runs now retry such renames (`renameRetry()`, about 5 s) and their folder removals (`rmSync` maxRetries).

### Removed
- Region code superseded by passability sections (BL15 c): `assignRegions()` (seed growth, with its `nearest()` helper),
  `foldRegions()` (with `boundaries()`) and `roomsOf()` in `scripts/lib/regions.mjs`, and their 16 unit tests.

### Done
- **BL15 Misc: readable query output, cleanup, flaky test** done: (a) query output names monsters and items,
  (b) `compare --by regions` kills and damage per stretch, (c) superseded region code removed, (d) the flaky run-folder
  rebuild test fixed (Windows rename retry). Removed BL15 from the backlog.
- **BL7 + BL8 Routes by region; deaths and resets per region** (`.tdd/bl7-bl8-routes-deaths/`, 6 ACs): attempts.csv gains
  `endX`, `endY`, `deathX`, `deathY` (strg04 retraced). `regionRoute()` (entry order; brief visits move to a later
  real visit), `regionRouteGroups()` (routes by region with sum of best; named regions only by default), `deathsByRegion()`.
  Query CLI: `route <run>`, `routes --by regions [--all]`, `deaths`.
  strg04m: 7 region routes over 21 runs (PB route group: sum of best 5:16.34); the shotgun 3 region ends 125 attempts
  (123 deaths: hell knights 52, revenants 48). Removed BL7 and BL8 from the backlog.
- **BL5 Triggers, connectivity graph, regions** (`.tdd/bl5-regions/`, 8 ACs): `scripts/lib/regions.mjs` `sectorGraph()` (sector
  links: open, step, low, blocked, door, keyed-door, lift, moving, teleport; passable edges with costs). Graph nodes are areas: the disjoint pieces of a sector (193 of MAP04's 598 sectors
  have several; sector 0 has 49, including the start and a 51-monster holding pen). `triggerTable()`: each trigger ->
  sectors it moves, closets behind them, monsters released, monster teleport destinations; `placeThings()`, `areaAt()`.
  `autoSeeds()` (start, keys, weapons, big items, secrets, S1 switches, exit) and `assignRegions()` (nearest seed by
  walking; pins; closets follow their trigger). MAP04: 30 seeds, 27 regions.
  `regions.json` (map level, tracked): created from the auto seeds, then the file decides (names, order, own seeds by
  sector, exclude, sector pins). CLI `node scripts/regions.mjs <map path>` writes `map/region-map.json` and
  `map/regions.html` (SVG by region).
  Query CLI: new `regions` command (time spent per region: PB, best, median, loss); milestones, sectors, bursts and
  pickups name the region when `region-map.json` exists.
  strg04: 27 regions (`data/strg/strg04/regions.json`); region map published as an artifact. Removed from the backlog.
- **BL6 Run timelines and comparison** (`.tdd/bl6-run-timelines/`, 8 ACs): `scripts/lib/timeline.mjs` `timeline()` (sector
  visits, events) and `milestones()` (keys, secrets, first activation of W1/S1/G1/WR/SR/GR lines keyed by tag, exit),
  `compareRuns()` (LCS-aligned segments: same section or route difference, deltas, running total),
  `sectionTable()` (per-section PB / best / median across runs, sum of best on the PB route),
  `routeGroups()` (route variants per differing block, whole-run routes),
  `killBursts()` (fastest n kills per section vs the PB) and `pickupDiff()` (items one run takes and the other skips).
  Query CLI `node scripts/query.mjs <map path> <command> [--cat <code>] [--json|--csv]`: runs, milestones, compare,
  sections, routes, bursts, pickups, sectors.
  Real-data check: from secret 2 to the blue key 239 is 13.46 s faster than 189 (same kills, 189 slower through one
  fight); sum of best on the PB route 5:00.37 vs 6:10.14. Removed from the backlog.
- **BL1 Player death event in the trace** (`.tdd/bl1-death-event/`, 6 ACs): the fork writes a `death` row
  (killer, inflictor, damage) when the player's health reaches 0, and `analysis.txt` prints `any_secrets`,
  `any_counted_monsters`, `any_monsters`. attempts.csv gains `deathTic`, `killer`, `inflictor`, `damage`; the cause
  comes from the event (health on the last tic stays the fallback for old traces); satisfied categories use the
  printed values. New `--retrace` on `category.mjs add|update`. Sync re-verified (189 = 6:10.17, 67-demo baseline).
  strg04 retraced. Removed from the backlog.
- **Fixed (BL1 review, R5-R7):** `--retrace` now drops the attempts row of a demo whose new replay gives no attempt
  and removes a run folder whose time changed or that no longer finishes; the first death row counts and detail values
  may contain `=`; the fork writes the death row from `P_KillMobj` (voodoo dolls). strg04 retraced again: unchanged.
- **BL12 Folder-based demo identity** (`.tdd/bl12-folder-identity/`, 23 ACs): the demo folder is the map, the file
  name is the identifier, intent from the letters after the map number with `intent.csv` fixes; BL11 review items folded
  in. strg04 rebuilt (926 demos incl. three Success demos the user copied into the map folder; PBs unchanged). Removed
  from the backlog.
- **Small fixes BL2, BL3, BL4** (`.tdd/f2-small-fixes/`): removed from the backlog.
- **BL11 Map-level demo index; categories as views** (`.tdd/bl11-map-index/`, 20 ACs; absorbs BL10): demos stored per
  map with every category they satisfy; category folders are views. strg04 rebuilt: 927 demos, views strg04 (UV Speed
  2:57.86), strg04m (6:10.17), strg04o (1:37.20), strg04os (1:48.40). Removed BL11 and BL10 from the backlog.
- Backlog reorganised into five sections with prefixed ids: BL analysis loop, BW watcher and launcher, BB breadth,
  BM maps and reports, BR reliability and tooling (old → new table at the end of `docs/backlog.html`). Closed B-09
  (superseded by B-15) and B-06 (the shared trace reader handles CRLF).
- **B-15 Category data files** (`.tdd/b15-category-data/`, 23 ACs): `node scripts/category.mjs add <demo...>` /
  `update <category>` keep `data/<wad>/<wad><map#>/<category>/` up to date from a list of demos (a new demo is a list of
  one). First full run on strg04m: 734 demos in 1 min 34 s, the same 22 run folders, PB 189 (6:10.17), 620 attempts; a
  rerun takes 0.4 s. Removed from the backlog.
- **B-02 Pass the whole footer command line to replays** (`.tdd/b02-footer-cmdline/`): rescoped. dsda-doom already
  applies the footer's -complevel/-set on playback, so B-02 delivered complevel per WAD and the triage mismatch check.
  The 3 unfinished complevel-3 Success demos moved to a new backlog item (B-41).
- **B-01 Test harness and unit tests** (`.tdd/b01-test-harness/`, 18 ACs): unit tier 352 tests (~2 s),
  integration 15 (~2 s), opt-in slow tier, coverage report (98.6% lines). Removed from the backlog; B-10 and
  B-05 rewritten to match what B-01 delivered. Follow-ups added as B-32 to B-40; movie runs folded into B-03.

### Added
- update <path> (BL12 AC19-AC21): `node scripts/category.mjs update strg/strg04` reads the .lmp files directly in that
  folder (no subfolders) and refreshes the map's views; clear errors for a bare name, '..', absolute paths and files.
  Name-based map resolution (resolveMap, mapDemos) removed.
- Folder as map, intent.csv, review fixes (BL12 AC8-AC18): a demo in the demo dir belongs to its folder (map key =
  relative path; data mirrors it); outside it, it is placed by its recorded WAD/map. index.csv gains recorded wad/map and
  a report-line flag when a demo's map differs from its folder's. data/<map>/intent.csv (file,code) overrides the intent
  from the name; views refresh without replays. Only error-free demos create views; one UV Speed rule; an invalid
  category.json is reported and the default used.
- Name as identifier (BL12 AC1-AC7): a demo's file name is its identity (run folders <mmss.cc>_<name as written>, no
  number column, rows ordered by recorded time); intended category = the letters after the map number (2 digits or
  ExMy), '?' when the name doesn't fit (attempt recorded, counted in no view); same file with new content is an error.
- Migration and real check (BL11 AC17-AC18): one-off `scripts/migrate-map-index.mjs <map dir>` moves B-15 per-category
  data to the map level (tags and notes kept); the real-file category test now checks the map level (00189 counts for
  strg04m and strg04, a strg04o view from a Success demo, second update writes nothing).
- Map-level demo index (BL11 AC6-AC16): demos are stored per map (`data/<wad>/<map>/index.csv`, `runs/<mmss.cc>_<stem>/`,
  flat `attempts.csv` with every unfinished demo), each row with its intended code and every category it satisfies;
  category folders are views (category.json, pb.json, progress.csv) recomputed for every view of a touched map, with a
  per-view attempt cutoff (min of 10 s and 25% of the PB, or of the longest demo without a PB). `update <map|category>`
  processes the whole map folder; a demo without a number is <name>-00000; `col` dropped.
- Satisfied categories (BL11 AC1-AC5): `satisfiedCategories(flags, totals)` works out every lettered DSDA category a
  run satisfies from dsda-doom's analysis.txt flags (mirror of dsda_DetectCategory without early returns; UV Speed
  implicit via `countsForSpeed`); `playDemo` returns the parsed flags as `analysis`.
- Category data, real check (B-15 AC22): `test/integration/category.test.mjs` copies strg04m 00189/00079/00100/00002 into
  a sandbox, runs add then update twice on the fork (PB 6:10.17, 79 finished but not UV Max, 100 an attempt, 2 index
  only, second update writes nothing) and checks the user's folder and the repo's data/ are untouched.
- Category data, part 4 (B-15 AC20-AC21): `node scripts/category.mjs add <demo...>` and `update <category>` [--jobs N]:
  one report line per demo, exit 1 when a demo failed; update writes a default category.json once and reads the
  category's folder plus Success/<category>/.
- Category data, part 3 (B-15 AC13-AC19): `scripts/lib/category-run.mjs` `processDemos(paths)`: one routine over a list of
  demos: places each in its category, skips ones already indexed or still being recorded, replays new ones with the trace
  build in parallel, writes index.csv, runs/, attempts.csv, pb.json and progress.csv per touched category. Incremental
  (a rerun writes nothing), keeps notes.md and run tags, never touches source demos. `playDemo` reports the exit
  message after a crashed trace replay.
- Category data, part 2 (B-15 AC8-AC12): attempt summary from a trace (end tic/time/sector/health, death vs reset),
  attempts.csv rows, run folder names and run.json (user tags and keys kept), PB pick and per-day progress counting only
  runs that met the category, one-line demo reports.
- Category data, part 1 (B-15 AC1-AC7): pure `scripts/lib/category.mjs`: a demo's category from the file itself
  (`demoTarget`), grouping a demo list by category, default `category.json`, a category's demos (source + Success),
  SHA1-keyed `index.csv` rows and merge, still-recording detection.
- WAD complevel (B-02 AC3-AC6): `data/wads.json` gives every WAD its complevel (2 strg/scythe/..., 3 doom, 4 plutonia,
  9 for the Boom-format WADs, 11 eviternity/valiant); `parseDemo` reports a demo's recorded complevel (Boom/MBF header
  level, else footer `-complevel`); triage's wadFlag notes `complevel N (<id>: M)` on a mismatch and the summary counts
  them (2 in the whole demo folder). Replays still pass only -iwad/-file/-deh: dsda-doom applies the footer's
  -complevel/-set itself.
- WAD complevel (B-02 AC1-AC2): registry entries take an optional `complevel` (validated); `wadComplevel(registry, id)`;
  IWAD-only runs are plain entries keyed by id (`"doom": {"files": [], "complevel": 3}`).
- Opt-in slow tier and coverage (B-01 AC16): `npm run test:slow` replays the 67 baseline strg04m demos on the
  fork against `test/fixtures/strg04m-playback-baseline.csv` (byte-identical to the earlier results);
  `npm run coverage` reports unit-tier coverage of `scripts/` (98.6% lines, no threshold).
- Integration trace tests (B-01 AC15): `test/integration/trace.test.mjs` traces strg04m-00189 on the fork
  (12,956 tic rows, 579 events, exit on tic 12,955), runs STRG MAP04 map prep with that trace (224/114/3,
  all 9 checks ok), compares the map output with the cached data, and adds the line-tag regression.
- Integration tests (B-01 AC14): `test/helpers/paths.mjs` (real paths from config, skip with a message
  naming what is missing, renamed-WAD guard, user-folder snapshot); triage of 6 fixed strg04m demos and of
  the live folder; playback of strg04m-00189 on the fork (6:10.17, 224/224, 43/114, 3/3, UV Max) with a check
  that the user's dsda-doom.cfg and dsda_doom_data are untouched.
- Trace check module (B-01 AC13): `scripts/lib/trace.mjs` (`parseTrace`, `checkTrace`), moved out of
  `prepare-map.mjs` unchanged; `prepare-map.test.mjs` runs it on a synthetic WAD in a sandbox (incl. the
  monster-drop regression) and `trace.test.mjs` covers each check.
- Line special tests (B-01 AC12): `linespecials.test.mjs`, checked against the engine source.
- DEHACKED tests (B-01 AC11): `test/fixtures/sample.deh`, `dehacked.test.mjs`, `things.test.mjs`.
- Engine info tests (B-01 AC10): `engine-info.mjs` now exposes text-taking `parseMobjFlags`, `parseSpriteNames`,
  `parseMobjInfo` (the `read*` functions are thin file wrappers). Tests pin 145 entries, 19 kill monsters,
  zombieman 3004/20 hp, and the CRLF and imp-flags-line regressions.
- WAD identity via a registry (B-01 AC18): new `scripts/lib/wads-registry.mjs` (`GAMEPLAY_LUMPS`,
  `isGameplayWad`, `loadRegistry`, `identifyWad`) and a tracked seed `data/wads.json` mapping
  footer `-file` sets to ids (multi-file sets such as `lor` and `btsx_e1`, aliases for renamed files
  `sod.wad` -> `sodfinal`, `mscp.wad` -> `mscp`, `sunder_old.wad` -> `sunder`, and cosmetic PWADs
  such as `Evit2_demo.wad`). Unlisted PWADs are inspected: one without gameplay lumps (maps,
  DEHACKED, MAPINFO variants, ...) is ignored as cosmetic. `parseDemo` returns `pwads` (every
  `-file` entry as written). `demo.mjs triage`: `wad` is now the registry id (fallback: first
  gameplay PWAD, else the IWAD) and a new `wadFlag` column after it is `unknown` for an
  unregistered set, naming any PWAD it could not find or read in the wads folders.
- Map-struct encoders in `test/helpers/build-wad.mjs` (`encodeVertexes`, `encodeLinedefs`,
  `encodeSidedefs`, `encodeSectors`, `encodeThings`, `encodeSegs`, `encodeSsectors`, `encodeNodes`,
  `ss`) and map fixtures `twoRoomMap` / `nestedRoomMap`; `parseDoomMap`, `spawnsOnSkill` and
  `buildSectorLocator` tests in `test/unit/wad/wad.test.mjs` (B-01 AC9).
- `parseWad(buffer, path)` in `scripts/lib/wad/wad.mjs` (`readWad` is now a thin wrapper);
  synthetic WAD builder `test/helpers/build-wad.mjs` (`buildWad`, `mapLumps`, `DOOM_MAP_LUMPS`,
  `dirEntryOffset`); `parseWad`/`readWad`/`findMap` tests in `test/unit/wad/wad.test.mjs` (B-01 AC8).
- `exeCommand(exe, args)` in `scripts/lib/dsda.mjs` (a `.mjs`/`.js` exe setting runs under the
  current node); fake dsda-doom test stub `test/helpers/fake-dsda.mjs` driven by
  `DRA_FAKE_DSDA_SCENARIO`; `playDemo` tests against it (B-01 AC6).
- Demo identity from file contents (B-01 AC17): `parseDemo` now returns `wad` (first `-file` PWAD,
  else the IWAD, base name in lower case; `null` without a footer command line) and names Doom 1
  maps `ExMy` when the footer IWAD is `doom`/`doom1`/`doomu`. New `demoCategory(fileName)` reads
  the DSDA category code from the file name (`''` = UV-Speed, `30uv` → `m`). `demo.mjs triage`
  output gains `category` (`?` = unknown) and `wad` columns.
- Test sandbox helper (`test/helpers/sandbox.mjs`): temp data/wads/demos tree with `DRA_*` env, no
  real exe; tests for `resolveWad`, `footerWads`, `mapPool` (B-01 AC5).

### Fixed
- prepare-map (BL2): an empty or header-only trace gives a failed "trace has events" check instead of a crash; a
  failed check still writes every file but exits 1.
- DEHACKED (BL3): thing names, stats and frame sprites from an earlier patch survive later patches (only what a later
  patch sets is replaced).
- Line specials (BL4): 78, 85 and the 130 Boom extended specials 142-272 the engine handles are described (270 stays
  unknown); usesTag is false for line-to-line teleports and true for static specials that act on tagged sectors.
- B-15 code review (R4): a readable demo without its end marker is reported `incomplete` and never indexed (picked up
  once complete); category and data folder names are always lower case (category.mjs, prepare-map); unfinished
  replays get no category label (cleared in the strg04m index); `update` stops when the source folder is missing;
  names starting with `..` stay relative.
- B-02 code review (R3): a vanilla demo without `-complevel` gets the level the engine infers (version + IWAD);
  `parseCmdline` reads the first `-complevel` and only its value, like the engine; the complevel check only compares
  WADs the registry owns; the triage CSV has a `complevel` column.
- B-01 code review (R2): DEHACKED block headers with a trailing comment (`Thing 12 (Imp) # x`) start their block
  again; freedoom1/chex IWADs name maps ExMy and unknown IWADs fall back to the header guess; a WAD lump that
  runs past the end of the file fails only when read; `prepare-map` files data under the registry id (as
  triage does; fallback first PWAD, was last PWAD); the replay tests' user-build guard and untouched-check
  use the fixed user folder (no longer derived from `DRA_WAD_DIR`) and also watch files next to an exe.
- Line specials (B-01 AC12): Boom generalized locked doors now report their key colour (was always
  `locked`); specials 0x8000 and above are unknown, not generalized floors (engine stops at GenEnd).
- DEHACKED (B-01 AC11): Frame `Sprite number` overrides were never applied (the line was taken for a
  `Sprite` block header); `ID # = N` was dropped (any `#` started a comment; the engine only skips lines
  starting with `#`); values are now read like the engine's `M_StrToInt` (0x hex, leading-0 octal,
  trailing text ignored).
- `buildSectorLocator` (B-01 AC9): the BSP side test is now a port of dsda-doom's
  `R_CompatiblePointOnSide`, including the `dx == 0`/`dy == 0` special cases and the sign-bit
  shortcut. Before, a point exactly on an axis-aligned partition (for example a thing on a
  grid-aligned split) could get the other sector than the engine. STRG MAP04: 7 of 867 things changed
  sector (all on a sector boundary line; teleport destinations and validation unchanged).
  `parseDoomMap` now throws `<MAP>: missing <LUMP> lump` instead of a bare TypeError when a
  required map lump is missing.
- `readWad`/`parseWad` (B-01 AC8): a truncated header, a directory past EOF, a negative lump
  count, or a lump with negative size or data past EOF now throws `<path>: truncated/corrupt ...`
  (naming the lump). Before, it was a bare `ERR_OUT_OF_RANGE` RangeError, or the WAD was accepted
  silently with truncated lump data or as empty. Zero-size markers are still accepted at any offset.
- `demo.mjs` (B-01 AC7, found by `test/unit/demo-cli.test.mjs`): `--csv` now always writes the
  file, header only when no demos match, so an old file is replaced. `playback` rejects a
  `--min-tics` that is not a non-negative integer, and a `--jobs` that is not a positive integer
  (`0` included), with exit 1 before any replay. An unknown option prints a one-line message and
  exits 2 instead of a stack trace. The header comment no longer advertises `--min-tics` for triage.
- `run()` in `scripts/lib/dsda.mjs`: a synchronous `spawn` throw (Windows EFTYPE/ENOENT) escaped
  the Promise executor's error handling; it is now reported as `exit -1: <error>` like an async
  spawn error (B-01 AC6).
- Levelstat and CSV parsing (B-01 AC4, found by `test/unit/demo.test.mjs`): `scripts/lib/demo.mjs`.
  (1) `parseLevelstat` returned null for a negative kill count (`K: -1/224`, possible when
  resurrections are discounted). (2) `parseLevelstat` and `parseCsv` misread text starting with a
  UTF-8 BOM. (3) `toCsv` did not quote column names containing `,` or `"`. (4) `toCsv` threw a
  `RangeError` on an invalid Date; it now writes an empty field. (5) `parseCsv` dropped a
  single-column row whose value was a quoted empty string (`""`).
- Demo parsing (B-01 AC3, found by the new unit tests in `test/unit/demo.test.mjs`): three bugs in
  `scripts/lib/demo.mjs`. (1) A dsda footer with a negative directory offset threw a `RangeError`
  out of `parseFooter`, and with it out of `parseDemo` and `footerWads`, which aborted a whole
  `demo.mjs triage` run. (2) A footer lump with a negative position was read from the demo bytes
  before the footer, so PORTNAME, CMDLINE or FEATURES could come back as garbage. (3) A file cut
  inside its header reported a negative tic count and time (e.g. `-2`, `-1:59.94`). It now reports
  0 tics. `parseFooter` now ignores any directory entry or lump outside the footer.
- R1: replays wrote the user's `dsda-doom.cfg` (and `dsda_doom_data` stats) next to the user's
  exe; parallel replays read half-written configs and reset the user's settings. Playback now uses
  the analyzer's fork (`dsda-doom/` submodule build) by default; the user's exe only via
  `DRA_DSDA_EXE`. Every replay gets its own `-config`, `-data` and `-save` inside its temporary
  work folder (new pure `replayArgs()` in `scripts/lib/dsda.mjs`). Tests: `regression:` cases in
  `test/unit/config.test.mjs` and `test/unit/dsda.test.mjs`.

### Changed
- `/tdd` now works from the backlog (`/tdd next`, `/tdd B-xx`): seeds the interview from the item,
  marks it In progress, closes it into this changelog, proposes follow-ups as new items. Backlog
  gained an "In progress" status; conventions in `CLAUDE.md`.
- Backlog B-05 resolved with the user: `sod.wad` and `MSCP.wad` / `mscp.wad` were renamed copies of
  SODfinal.wad and MSCP_v1a.wad. B-05 is now "WAD name sanity checks" (priority 6); those 229 demos
  are skipped in tests and analysis (`CLAUDE.md`, Testing). (`7c4c164`)

### Added
- Test harness (B-01, in progress): root `package.json` (ESM, Node >= 24, no dependencies) with
  `npm test` (unit tier, `test/unit/**/*.test.mjs`), `npm run test:integration` and
  `npm run test:all`; first unit tests for the time and demo-number helpers
  (`test/unit/demo.test.mjs`) and the harness contract (`test/unit/harness.test.mjs`).
- Config module `scripts/lib/config.mjs` (B-01, in progress): `getConfig()` returns the data dir,
  dsda-doom exe, trace exe, wads dir and demos dir, each overridable by an environment variable
  (`DRA_DATA_DIR`, `DRA_DSDA_EXE`, `DRA_TRACE_EXE`, `DRA_WAD_DIR`, `DRA_DEMO_DIR`; empty = unset),
  read at call time. `lib/dsda.mjs`, `scripts/demo.mjs` and `scripts/prepare-map.mjs` take their
  locations from it; no user path is hard-coded outside it. `prepare-map` writes `wad.json` under
  the configured data dir and its `--wad-dir` default is the configured wads dir. `PATHS` in
  `lib/dsda.mjs` stays as a live view over the config for the `output/analysis/` scripts.
  Unit tests: `test/unit/config.test.mjs`.
- `CHANGELOG.md` (this file) and the backlog doc `docs/backlog.html`
  ([artifact](https://claude.ai/artifact/WB9RmtgtKcL1oZQDDh7QXW)).
- Backlog: "Map visualization" section (B-26 automap-accurate lines, B-27 hide non-playable
  areas, B-28 thing layer, B-29 death heatmap, B-30 path styling, B-31 interactive viewer; B-13
  moved here) and an overall priority order for all items.
- First-look report over the whole demo folder: `data/reports/2026-11-26-first-look.html`
  ([artifact](https://claude.ai/artifact/AYqQyefW3xtDKbVzB81oYy)). Static triage of 59,272 demos,
  2,126 sample replays, all 624 strg04m attempts traced, analysis of why strg04m-00189 is the PB,
  and a review of the tooling's gaps. (`681b2e7`)
- `data/strg/strg04/strg04m/runs/`: the 22 finished strg04m runs, each with `demo.lmp`,
  `trace.csv` and `run.json` (built by one-off scripts in `output/analysis/`).

## 2026-11-26

### Added
- Testing conventions and the `/tdd` / `/regression` workflow in `CLAUDE.md`. (`5b62d9e`)
- Test plan doc `docs/test-plan.html`. (`f2d48e9`)
- `scripts/demo.mjs` with `triage`, `playback` and `trace` subcommands; shared code in
  `scripts/lib/demo.mjs` (parsing) and `scripts/lib/dsda.mjs` (headless runner, worker pool).
  Playback runs demos in parallel: 67 strg04m demos in 15.9 s instead of 98 s. (`3aac86d`)
- Full DSDA category and type-modifier code table. (`527c52d`, `416befb`, `9310f04`)
- `data/` layout: `data/<wad>/<wad><map#>/{map,<wad><map#><cat>}/`, PWAD copies in
  `data/<wad>/wads/`, `wad.json`; documented in `docs/data-layout.html`. (`ae348fd`)
- WAD analyzer phases 1, 2 and 6 (`scripts/prepare-map.mjs`): WAD/map parsing, BSP
  point-in-sector, thing table from the submodule's `info.c` with DEHACKED applied, vanilla and
  Boom line specials, validation against a trace. STRG MAP04 passes every check against
  strg04m-00189. (`82ba577`)
- Initial repo: static triage and headless playback scripts, the dsda-doom trace submodule,
  WAD analyzer plan. (`ca57f0f`)
- Trace build: `-trace <file.csv>` option in dsda-doom writing one row per tic plus kill,
  pickup, line cross/use/shoot, damage, secret, key and exit events. Verified in sync on
  strg04m-00189 (6:10.17). (submodule `506ee5e`)

### Changed
- Demo scripts ported from PowerShell to Node; WAD code moved to `scripts/lib/wad/`,
  `prepare-map.mjs` to `scripts/`. Output verified identical to the PowerShell version. (`3aac86d`)
- Docs converted from markdown to HTML and published as artifacts; `.vs` ignored. (`4e275be`)
- Map data moved from `maps/` to the `data/` layout. (`ae348fd`)

### Fixed
- Engine thing parser: Windows line endings in `info.c` broke comment stripping, and the imp's
  flags line (two `//` comments) parsed as 0. Fields are now read by position. (`82ba577`)
- Thing names: DeHackEd editor default labels ("Trooper", "Sargeant") no longer replace normal
  names; player starts are classified as markers. (`82ba577`)
- Trace validation: monster drops (clip, shotgun, chaingun) are no longer reported as
  unexplained pickups. (`82ba577`)

### Removed
- `scripts/migrate-map-index.mjs` and its test (BL11 one-off migration, run on strg04 and removed afterwards).
- `scripts/Get-DemoInfo.ps1` and `scripts/Invoke-DemoPlayback.ps1`, replaced by
  `scripts/demo.mjs`. (`3aac86d`)
