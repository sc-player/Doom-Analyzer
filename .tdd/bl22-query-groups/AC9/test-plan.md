# BL22 AC9 test plan: herding and groups split by scope

Files: test/unit/query-cli.test.mjs (migrations + new describe at the end), test/unit/query-attempts-as-runs.test.mjs,
test/integration/query.test.mjs (command words only).

## Migration (assertions unchanged, except one noted)
- `herding --all [--things]` -> `stats herding [--things]`; `herding <run>` -> `run herding <run>`;
  `groups` -> `stats groups`; `groups <run>` -> `run groups <run>`.
- STATS list, zero-user list, "outputs keep bare names" list, ANY_RUN loop (herding now `run herding`).
- "herding needs regions, and a run or --all": no-run call becomes `run herding`; message regex becomes /stats herding/
  (the usage error now points there).

## New (describe "stats and run herding and groups (BL22 AC9)"), for each of herding and groups
1. `stats <cmd> <run>`: exit 1, stderr names `run <cmd>`, not "unknown command".
2. `run <cmd>` without a run: exit 1, stderr names `stats <cmd>`.
3. Flat `<cmd>` with and without a run: exit 1, "moved", names `stats <cmd>` and `run <cmd> <run>`.
4. `stats <cmd> --owner someplayer --json`: exit 0, JSON.
5. `run <cmd> someplayer/st04m603 --json`: exit 0, JSON.
6. `run <cmd> st04m602 --owner someplayer`: exit 1, mentions --owner and <player>/<run>.
7. `stats` / `run` with no command: "needs a command" line lists herding and groups.

Expected RED: migrated and new tests fail with `unknown command` (or missing output); flat-moved tests fail (flat still
works); usage-error 'run needs a command' lists fail; --owner-on-run tests fail on the message.
