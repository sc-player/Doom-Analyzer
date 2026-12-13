# AC12 test plan: stats attempts

Command: `stats attempts [--cat c] [--owner p] [--json|--csv]` = today's flat `attempts` output (the fight data's view); the flat `attempts` becomes a moved usage error.

## Migrated (command word only, assertions unchanged)
- query-fights.test.mjs: 'attempts and finished runs on the declared fights ...' and '--route adds a run's route ...' (`q('stats','attempts', ...)`)
- query-attempts-as-runs.test.mjs: `attempts --json` / `deaths --json` user-only test; `--owner someplayer` JSON and qualified-names tests
- query-cli.test.mjs: zero-user-map command table and its `attempts --json` call
- bl19-end-to-end (slow): no flat `attempts` call, nothing to migrate

## New (query-cli.test.mjs, in the AC4 block)
1. The old 'the flat attempts still works in this step' becomes 'the flat attempts is a usage error saying it moved to map attempts and stats attempts': plain, --json and --owner; exit 1, stderr has `attempts moved`, `map attempts`, `stats attempts`, stdout empty.
2. `stats attempts` without fights.json: exit 1, 'no fights.json', 'routes fights --propose --write'.
3. `stats` with no command lists attempts in its commands line.
(--owner qualified names: covered by the migrated test.)

## Expected RED
Migrated and new stats tests: `unknown command: stats attempts`; flat-moved: flat still works. Everything else passes.
