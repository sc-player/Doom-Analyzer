# BL25: cross commands between the query groups

## From the backlog
With the commands grouped (BL22: map, routes, stats, run) the topics form a table, topic by group; its empty cells are possible
new commands. Work through the table (data-flow page https://claude.ai/artifact/YGBTsH3kgKhWdtAjj112dT): for each empty cell say what
it would answer and who would use it, then build the ones worth having. Also look at whether `map` should take on more map-level data.

## Decisions (user, 2026-12-14)
The user picked these four of the candidate cells; the rest of the table is dropped as not useful (recorded in the changelog):
1. **`map pickups`** (map-level like `map regions`/`map weapons`: no `--owner`, needs no runs): every item placed on the map by region
   (weapons, ammo, health, armor, powerups, keys; secrets marked), counts per region and kind. Today only `map brief` and `map weapons` carry parts.
2. **`stats pickups`** (one owner, `--owner`; the bulk next to `run pickups`): per placed pickup, how many of the owner's finished
   runs took it, median time taken, so skipped and late pickups show.
3. **`stats ammo`** (one owner; the bulk next to `run ammo`): ammo spent / picked up / held per region and ammo type across the owner's
   runs: PB value, best, median, runs. Answers "where do I waste ammo".
4. **`routes deaths`** (the route axis of `map deaths` and `stats attempts`): per catalogue route (BL23): finished runs, attempts that
   follow it (prefix match), finish rate, deaths, and where its attempts died (top region and killer).
- `map` scope: only what the picked commands need (`map pickups`); no map milestones / keys commands.
- New commands are added to GROUPS, the usage text, `scripts/CLAUDE.md` command table, workflow.md if it lists commands, changelog; BL25 removed from the backlog.
- All new commands support `--json`/`--csv` like the others, use the owner rules (OWNER_RULES / OWNER_REFUSED tables) of their group,
  and never pool other players' data.
