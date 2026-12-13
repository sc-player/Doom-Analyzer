# BL22 AC14 test plan: weapons split by scope

Files: test/unit/query-cli.test.mjs (migrations + new describe at the end), test/unit/query-attempts-as-runs.test.mjs,
test/unit/query-fights.test.mjs (q('weapons', ...) -> q('run', 'weapons', ...)). Integration and slow: no flat weapons use.

## Migration (assertions unchanged)
- `weapons` (no run) -> `stats weapons`; `weapons <run>` -> `run weapons <run>`.
- `weapons st04m603 --owner someplayer` -> `run weapons someplayer/st04m603` (also st04m60 ambiguity, the resolve-once test);
  `weapons --owner someplayer` -> `stats weapons --owner someplayer`.
- STATS and zero-user lists -> `stats weapons`; ANY_RUN loop runs weapons as `run weapons <player>/<run>`.
- AC13's "flat weapons still works" test becomes `run weapons 239`. `map weapons` tests untouched.

## New (describe "stats and run weapons (BL22 AC14)")
1. `stats weapons <run>`: exit 1, names `run weapons`, not unknown command.
2. `run weapons` without a run: exit 1, names `stats weapons`.
3. Flat `weapons` plain / with a run / with --owner: exit 1, "moved", names `map weapons`, `stats weapons`, `run weapons <run>`.
4. `stats weapons --owner someplayer` and `run weapons someplayer/st04m603` work.
5. `run weapons st04m603 --owner someplayer`: exit 1, mentions --owner and <player>/<run>.
6. `stats` / `run` with no command list weapons.

Expected RED: migrated and new working-form tests fail with `unknown command`; flat-moved fails (flat still works);
the rest of the suite passes.
