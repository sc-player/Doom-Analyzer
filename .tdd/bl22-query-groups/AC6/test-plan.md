# AC6 test plan: stats regions

Files: `test/unit/query-cli.test.mjs`, `test/unit/query-attempts-as-runs.test.mjs`, `test/integration/query.test.mjs`.

Migrated (command word `regions` -> `stats regions`, assertions unchanged): the BL5 AC7 regions tests (2), the no-PB
note test (the `['regions']` entry), the pb-names-user test, the `regions (no run argument)` test, the AC5 "flat regions
still works" test (now `stats regions ... lists the regions in the PB order`), the attempts-as-runs regions test, and the
two integration calls in `attempts that entered areas outside every region ...`. The migrated BL5 test covers the known
`--json` output; the text form has its own check below.

New, in `describe('... stats regions (BL22 AC6)')`:
1. text prints the three region names, exit 0.
2. `--owner someplayer` (others fixture): exit 0, rows for yard, hall, exit, different from the user's rows.
3. `--owner nobody`: exit 0, note `no finished run of nobody` in text and JSON.
4. zero-user map: exit 0, note `no PB of yours`, no player named.
5. flat `regions`: exit 1, stderr says moved and names `map regions` and `stats regions`, empty stdout.
6. `stats` alone and `stats nocommand`: exit 1, stderr lists `regions` (not "no commands yet").

Expected RED: migrated and new stats tests fail with `unknown command: stats regions (the stats group has no
commands yet)`; flat-moved fails (flat still runs, no `moved`); the two stats-usage tests fail on listing `regions`.
