# BL22 AC15 test plan: the flat commands are gone, the dispatcher is checked as a whole

File: `test/unit/query-groups.test.mjs`, describe `query CLI: the grouped command surface (BL22 AC15)`. Fixture:
`mapWithOthers` (the others fixture, map `strg/strg04`); CLI helper copied locally (query-cli.test.mjs does not export it).

1. Old flat names: the 18 old command names plus `routes --cat m` (a group name now: the AC2 "needs a command" usage error).
   Each: exit 1, stdout empty, stderr has `moved` and the new place names (`routes` case: `needs a command`).
2. Table of every (group, command) in the final tables, least arguments: stderr never matches /unknown command/ or /moved/.
3. `--owner` table: accepted (no `--owner` usage error) for map runs/deaths/attempts/brief, routes list, stats
   regions/brief/sections/bursts/herding/groups/attempts/weapons, stats fights --build; refused (exit 1, stderr mentions
   `--owner`, not `unknown command`) for map regions, map weapons, routes fights, stats fights (no --build), every run command;
   routes list --match refuses it too.
4. `<group>` alone: the `needs a command` line lists exactly the group's command names; the no-argument usage text
   names every `<group> <command>` pair.
5. Source check: `LEGACY_FLAT` and `OWNER_COMMANDS` no longer appear in scripts/query.mjs.

Expected RED: only 5 fails (both identifiers still in scripts/query.mjs). 1-4 describe behaviour AC1-AC14 already built and
are expected to pass.
