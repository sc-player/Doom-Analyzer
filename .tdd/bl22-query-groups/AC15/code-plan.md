# BL22 AC15 code plan

scripts/query.mjs only.
1. Delete LEGACY_FLAT, OWNER_COMMANDS, the flat dispatch branch and the dead COMMANDS list (GROUPS already decides what exists).
2. One --owner table next to GROUPS: OWNER_RULES (the '<group> <command>' pairs that take it) and OWNER_REFUSED (reasons for
   map regions / map weapons / routes fights); run commands refuse it as a group. Special cases in main(): stats fights only
   with --build, routes list not with --match (moved out of the routes case). Messages unchanged.
3. Comment above GROUPS and the header describe the final design.
4. USAGE order map, routes, stats, run; each pair once; stats attempts/weapons sit with the stats lines; run herding/groups/weapons
   on one run line.
5. MONSTER_SPRITE kept (no doomednum->sprite source in scripts/: things.json has no sprite); commented.
