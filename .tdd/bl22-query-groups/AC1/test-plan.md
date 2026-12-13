# BL22 AC1 test plan: dispatcher and the `run` group

Tier: unit (CLI in a sandbox). New tests: `test/unit/query-cli.test.mjs`, describe "the run group (BL22 AC1)".

## Migration (command-word edit only)
Every call of milestones, compare, pickups, sectors, route, ammo, outline becomes `run <command>` in query-cli,
query-attempts-as-runs, query-fights (helper `q` stays generic), integration/query, slow/bl19-end-to-end. brief.test.mjs and
others-fixture.mjs call no query command (nothing to change). One assertion changes: the `--owner` on a non-statistics
command test now expects the run-group message (a run is named <player>/<run>) for `run milestones`.

## New tests
1. run milestones / run compare equal the known outputs asserted elsewhere (text and --json).
2. run milestones|compare|pickups|sectors work in text and --json.
3. unknown group: usage error listing map, routes, stats, run.
4. unknown run command: usage error listing the seven run commands.
5. `run` without command: usage error.
6. flat milestones|compare|pickups|sectors|route|ammo|outline: usage error containing "moved" and `run <command>`.
7. `--owner` with `run <command>`: usage error naming `<player>/<run>`.
8. usage text (no arguments and a usage error) lists the four groups and the run commands.
9. flat `runs` still works (LEGACY_FLAT).

Expected RED: `run` is not a command yet ("unknown command: run"); flat names still run instead of the moved error.
