# BL22 AC10 test plan: stats fights (PB view and --describe)

Files: test/unit/query-fights.test.mjs (migrations + new describe at the end), test/unit/query-cli.test.mjs,
test/unit/query-attempts-as-runs.test.mjs (command words only; test/integration and test/slow have no plain/--describe use).

## Migration (assertions unchanged)
- `fights --json` -> `stats fights --json` (2 places, query-fights); `fights --describe` -> `stats fights --describe`
  (query-attempts-as-runs, 2); zero-user list `['fights']` -> `['stats','fights']`; `fights <player>/<run>` ->
  `stats fights <player>/<run>` (query-cli). ANY_RUN stays (it uses `routes fights --propose`).

## New (describe "query fights: stats fights (BL22 AC10)")
1. Flat `fights` and flat `fights --describe`: exit 1, "moved", names `stats fights`, stdout empty.
2. `stats fights --propose|--write|--route R|--propose --write`: exit 1, names `routes fights`, not "unknown command", nothing written.
3. `stats fights --owner someplayer` (no --build): exit 1, mentions --owner.
4. `stats fights --describe` exit 0, text starts with `milestones`.
5. `stats` with no command: the "needs a command" line lists fights.
Flat `fights --build` is already covered (query-fights, bl19 slow test); unchanged.

Expected RED: migrated and new tests fail with `unknown command: stats fights`; flat-moved tests fail (flat still works);
the rest pass.
