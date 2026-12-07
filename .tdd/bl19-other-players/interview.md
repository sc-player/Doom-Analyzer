# Other players' demos for comparison — interview

Drafted 2026-12-07 for user confirmation.

## From the backlog
BL19 (docs/backlog.html, Phase 1 core analysis). User, 2026-12-06: compare against other players' demos without them ever
counting as the user's. The folder is decided (user, 2026-12-07): `<map folder>/others/<player>/`. Processing replays and
traces them like the user's (BL18 checks apply); `index.csv` gets an owner column. They never count toward PBs, progress,
attempts, routes, fight data or the funnel. Query commands take them by name, and an option lists which of the user's
routes theirs matches.

## Problem
A demo from another player is useful for comparison (how their run differs from the user's, where they are faster or
slower, how their route matches the user's), but the user's statistics must not change because of it. Today the tools
have no notion of whose demo a run is.

## Done looks like
- Put a demo in `data/runs/<map>/others/someplayer/` (the demo lives in the dsda-doom demos folder; the user's own
  `category.mjs update` picks it up) and run `category.mjs update`: it is replayed, traced and indexed with owner
  `someplayer`.
- `query.mjs strg/strg04 compare pb someplayer/st04m602 --cat m` shows their run next to the user's PB, using the same
  analysis as for the user's runs.
- Every per-run analysis (`outline`, `route`, `regions`, `milestones`, `ammo`, `herding`, `weapons` for a run, `compare`)
  accepts `someplayer/<run>`.
- `routes --match someplayer/st04m602` lists each of the user's routes and marks the one theirs matches (or "none"), with
  the milestone units that differ.
- The user's `pb.json`, `progress.csv`, `attempts.csv`, routes, fights and funnel are identical before and after their demos
  are added (checked by a test).

## Scope
- In: processing (`others/<player>/` read by `category.mjs add/update`; owner column in `index.csv`); player names in
  every per-run query; the route match option on `routes`; exclusion from every statistic.
- Out: the brief and notes for a map (they describe the user's play); writing anything about other players into notes
  or regions.json.
- Deferred: a list of players per map (`query.mjs ... players`), unless it falls out of the work.

## Inputs and outputs
- Folder: `data/runs/<map>/others/<player>/` holds only `.lmp` files written by that player; the map folder's own `.lmp`
  files stay the user's. Demo files carry no player name; the folder marks them.
- Player names are lower-case in everything the tools write (owner column, run folder names, query names), matching the
  rule for everything the tools write. The folder name is lower-cased on read.
- Run folders: `runs/<player>_<m><ss.cc>_<stem>/` next to the user's runs in the map's `runs/` folder, so one folder holds
  every demo of the map. The owner column says whose each is.
- `index.csv`: a new `owner` column, empty for the user.
- Attempts: each player has their own attempts file, the same columns as the user's `attempts.csv` (user, 2026-12-07:
  "a separate attempts.csv for each player makes sense"). The user's stays `attempts.csv`; each other player's sits next to it in
  the map's `runs/` folder, named for them (exact name and layout settled in planning). Their attempt traces are kept under
  their owner's name in `attempts/`. No attempts file is shared, so the user's file never changes.

## Edge cases and errors
- A demo in `others/<player>/` whose WAD or map does not match the map folder → an error, not replayed (the BL18 rule).
- A player folder with a name that differs from another only in case → the same player (lower-cased).
- A user's demo and another player's demo with the same file stem → no collision (the owner prefix is part of the run folder).
- A query naming an unknown player or run → an error naming the player and run.
- A `others/` folder with no `.lmp` files → nothing processed, no error.

## Constraints
- Stats of the user's runs must not change (the test above).
- The existing views, folder identity (BL12) and the trace format do not change.
- `scripts/` may use `sim/` only through `sim/lib/engine-api.mjs` (a test enforces it); nothing here needs `sim/`.

## Testing
- Unit tests build demos and index rows in memory (no real demo folder).
- Integration test: the real STRG MAP04 with one other-player demo copied into a sandbox `others/` folder: the user's views
  are unchanged, and `compare` accepts the player's run.
- Nothing in the user's dsda-doom folder is written.

## Decisions made during the interview
- Scope: all of BL19, every per-run analysis takes a player name (not only compare, outline, route and regions). → user, 2026-12-07
- Route match: an option on `routes`, not a new command. → user asked for the choice; it follows the user's question about
  reusing the old command (recommended, not explicitly confirmed)
- Commits: one per finished AC, with a CHANGELOG line. → user, 2026-12-07
- Player names: lower-case in written data. → user, 2026-12-07
- Run folders: same `runs/` folder, owner prefixed. → user, 2026-12-07
- Exclusion: stats out, traces and attempts kept under the owner. → user, 2026-12-07
- Attempts: one attempts file per player, the user's is attempts.csv. → user, 2026-12-07 (layout settled in planning)
- Other players' demos are not counted in the brief or in notes. → user confirmed the interview, 2026-12-07
