# BL23: routes built during analysis, stored in the catalogue

## From the backlog
`routes list` builds its routes on the fly from the runs (`routeTree`, `scripts/lib/routetree.mjs`) and never stores them. `fights.json`
(the catalogue) holds only the routes written by `routes fights --propose --write`. Build the routes during analysis
(`category.mjs add` / `update`) and store them in the catalogue, so every command reads one list, the same for all owners.
Work everything over to the catalogue.

## Decisions (user, 2026-12-13)
1. **Route id**: a stable key made from the ordered milestone-unit keys (short hash), so the same route keeps its id as runs are
   added. A name (record, old) can be given later and sticks to the id. Existing named routes keep their ids.
2. **Attempts-only routes** are in the same list, flagged `finished: false`, with their furthest unit.
3. **When runs change** (`category.mjs update`): merge. New routes are added; routes with a name or fights are never dropped;
   unnamed routes no run supports any more are removed. The update output reports what changed.
4. **Whose runs build it**: every owner's runs and attempts. A route records which owners followed it. Counts, best times and run
   lists are still per owner and computed from the runs when listed (nothing is pooled).
5. **What is stored** per route: id, optional name, units, cat, `finished`, furthest unit, owners. Not counts or times.
6. **Scope**: every command that touches routes reads the catalogue: `routes list` (and `--match`, `--by regions` unchanged),
   `routes fights --propose`, `stats fights` and `--build`, `stats attempts`, `run outline`, `stats sections`, the fight data.
7. **Finished-agnostic (new principle)**: route, fight and derived data (sections, outline, fights, fight data) work on an
   unfinished route the same as on a finished one. A route ends at its last milestone unit (the exit unit only when finished);
   sections and fights are the stretches between its units; no command may need a finished run to process a route.

## Answers to the open questions (user, 2026-12-13)
- Reference for an unfinished route (sections and the like): the run that got furthest takes priority over the faster run; the
  PB logic stays where a PB exists (the PB will not be much use on unfinished routes).
- A route is chosen with `--route <id>` (finished or not); with no `--route` the commands keep the PB route as today.
- With no catalogue yet, `routes list` says so and names the command that builds it; it does not build on the fly.
