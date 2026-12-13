# BL22 AC1 code plan (as built)

`scripts/query.mjs` only. `main()` parses `[mapPath, first, ...rest]`. Tables near the top: `GROUPS` (group -> command -> internal
case name; only `run` filled), `MOVED` (all 19 old flat names -> new place text), `LEGACY_FLAT` (temporary, AC15 deletes it).
A first word in LEGACY_FLAT runs as before; a moved flat name is a usage error `<name> moved: query.mjs <map> <place>`; a group
dispatches to the internal case name (`command` is reassigned so the switch, OWNER_COMMANDS and noPb are unchanged); unknown
group/command and missing command are usage errors listing the choices. `--owner` with a group is a usage error (the old
statistics-command check is skipped for groups). USAGE lists the groups and run commands; header comment updated minimally.
No other script spawned the seven moved commands (category.mjs only spawns `fights --build`).
Note for AC2: `routes` is both a legacy flat name and a group name; LEGACY_FLAT is checked first, so AC2 must remove `routes`
from LEGACY_FLAT (or dispatch on the second word) when it adds the group's commands.
