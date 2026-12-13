# AC2 code plan: routes list
- scripts/query.mjs: `GROUPS.routes = { list: 'routes' }` (table edit; internal case 'routes' unchanged, so --match, --by regions, --owner work as before).
- Remove 'routes' from LEGACY_FLAT: flat `routes ...` now hits the group dispatcher (bare/unknown command lists the group's commands).
- OWNER_COMMANDS needs no change: a grouped command skips the flat --owner check (only `run` rejects --owner).
- MOVED.routes stays (unused while routes is a group).
- Usage text: add `routes list ...` line, drop routes from the flat list.
- workflow.md step 11 command updated. No other script spawns query.mjs routes.
