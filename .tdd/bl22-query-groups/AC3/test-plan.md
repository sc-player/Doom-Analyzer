# BL22 AC3 test plan: `routes fights --propose [<run>] [--write] [--route R] [--min-kills N]`

## Migration (command word only, assertions unchanged)
Flat `fights --propose|--write|--route` calls become `routes fights --propose ...` in `test/unit/query-fights.test.mjs`
(sed on `q('fights', '--propose'` and `runCli(sb, ['fights', '--propose'`), `test/unit/query-attempts-as-runs.test.mjs` (2),
`test/unit/query-cli.test.mjs` (2 plus the ANY_RUN loop, which now builds `routes fights`). test/integration, test/slow and
test/helpers have none (the slow test only uses `fights --build`). `fights --build`, `--describe`, plain `fights` untouched.
The reference-run rule (user's run first, else `<player>/<stem>`) is covered by the migrated query-cli/query-fights tests.

## New tests (query-fights.test.mjs, describe "routes fights (BL22 AC3)")
1. `--propose --json --min-kills 3`: same fights and reference as the flat result. 2. `--propose pb --write`: fights.json written,
reference t01m-00001, second `--write` refused. 3. `--write --route again` adds the route. 4. `routes fights` alone: usage
error (exit 1) naming `stats fights`. 5. `--owner someplayer`: usage error naming --owner and <player>/<run>.
6. Flat `fights --propose`, `--propose --write`, `--propose --write --route`, `--write`, `--route`: exit 1, "moved", names
`routes fights --propose`, nothing written. 7. Plain flat `fights --json` still lists fights.

## Expected RED
Migrated and new `routes fights` tests fail (routes group has no command `fights`: usage error); flat-moved tests fail (the
flat command still proposes, exit 0); plain flat `fights` test fails only through its `routes fights --propose --write` setup.
