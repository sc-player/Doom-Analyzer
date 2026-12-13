# AC8 test plan: stats sections and stats bursts

Files: `test/unit/query-cli.test.mjs`, `test/unit/query-attempts-as-runs.test.mjs`, `test/integration/query.test.mjs`.
The slow test and helpers do not call `sections` or `bursts`.

Migrated (command word only, assertions unchanged): every flat `sections` / `bursts` call -> `stats sections` / `stats bursts`,
including the STATS table (BL19 AC13), the no-user-PB loop (`['stats','sections'], ['routes','list'], ['stats','bursts'], ['stats','regions']`),
the `--owner someplayer` tests, the no-PB note test and the integration `sections` test.

New (`describe('query CLI: stats sections and stats bursts (BL22 AC8)')`):
1. Flat `sections` / `bursts`: exit 1, `moved`, names `stats sections` / `stats bursts`, empty stdout.
2. `stats sections|bursts --owner someplayer --json` exits 0 with JSON.
3. `stats` with no command: the `stats needs a command:` line lists sections and bursts.

Expected RED: `unknown command: stats sections|bursts` for migrated and new tests; flat-moved tests fail (flat still runs);
everything else passes.
