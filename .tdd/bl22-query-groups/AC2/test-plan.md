# BL22 AC2 test plan: the `routes` group, command `list`

Decisions (feature-plan, 2026-12-13): the listing is `routes list [--match <run>|--by regions] [--cat] [--owner] [--json]`;
`routes fights` is AC3. `routes list` keeps `--owner`; `--match` with `--owner` and `--match` with `--by regions` stay usage errors.

## Migration (command word only, assertions unchanged)
Every CLI call of the flat `routes` in `test/unit/query-cli.test.mjs`, `test/unit/query-attempts-as-runs.test.mjs`,
`test/integration/query.test.mjs` becomes `routes list ...` (plain, `--by regions`, `--match`, `--owner`, the STATS list, the
no-PB and no-regions loops). test/slow and test/helpers call no `routes`.

## New tests (query-cli.test.mjs, describe "the routes group, list (BL22 AC2)")
1. `routes list` text and --json on the setup() map: 1 route, the three runs, no branches.
2. `routes list --by regions` text and --json: same region route values as the migrated test.
3. `routes list --match someplayer/st04m602`: record route `yes`, match true, differs null.
4. `routes list --owner someplayer`: exit 0, qualified names only.
5. `routes` alone: usage error (exit 1) naming `list`. 6. `routes nocommand`: usage error naming it and `list`.
7. Flat `routes --cat m` / `routes --by regions --cat m`: usage error listing `list`, no stdout.
The flat `runs` check already exists (AC1 test).

## Expected RED
Migrated and new `routes list` tests fail: the routes group has no commands yet (usage error, exit 1). Tests 5-7 fail
because `routes` is still in LEGACY_FLAT (flat listing runs, exit 0). Everything else stays green.
