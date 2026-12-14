# AC1 test plan: declared options for `map` and `run` (the master table is here; AC2, AC3 reuse it)

## Files
- NEW `test/unit/query-options.test.mjs` (CLI via `spawnSync`, as `query-groups.test.mjs`: `withSandbox` + `mapWithOthers`, `MAP = 'strg/strg04'`, same `cli()` helper). Holds the one `OPTIONS` expectation table below (exported helper-free const; AC2 and AC3 add tests to the same file).
- Deliberate fixes of existing tests, only where they pass an option the new table refuses: `query-groups.test.mjs` "bad --owner name" passes `--cat m` to `map brief` (drop `--cat` for that entry, or the owner-format check must come first: the code planner picks; the test plan prefers fixing the test). Run `npm test` once and list any other `--cat m` on `map regions|weapons|pickups` / `--finished` on map-level commands; fix each deliberately.
- No new helper. Accept checks only look at stderr, so the sandbox needs no runs.

## Final table (hand-checked against `main()` and the command bodies; json/csv are taken by all)
Columns = options a command takes. `?` = undecided, neutral: tests assert neither accepted nor refused.

| command | takes |
|---|---|
| map runs | cat finished detail owner |
| map deaths | cat owner (finished no: reads attempts.csv; detail ?) |
| map attempts | cat detail owner (finished no) |
| map regions | none (map-level) |
| map brief | owner (cat no: `stats brief` has it; the map part returns before `o.cat`) |
| map weapons | none |
| map pickups | none |
| run milestones / route / ammo / herding / groups / weapons | cat finished detail |
| run compare | cat finished detail by |
| run pickups | cat finished detail all |
| run sectors | cat finished detail from to |
| run outline | cat finished detail weapons route |

(Full table, routes and stats rows, is in AC2/test-plan.md.) All `run` commands refuse `--owner` (AC3).

## Cases
Table-driven; `ARG` supplies a value for value options: cat m, by regions, n 3, things 710, from start, to x, route r, match x, owner p, min-kills 1; booleans bare. Run commands get a run arg `st04m601`. "refuse" = exit 1, stdout empty, stderr starts `<group> <command> takes no --<opt>` and contains the USAGE text (`usage: node scripts/query.mjs`). "accept" = stderr does not match `/takes no --/` (later errors such as no data are fine).

| test | setup | action | assertion |
|---|---|---|---|
| map and run commands take their declared options | sandbox | per (map\|run command): one spawn with every option in its `takes` row except json/csv (`map runs --cat m --finished --detail --owner p`, ...) | accept |
| map and run commands refuse an undeclared option | sandbox | per command: spawn with `--n 3` (`--by regions` for none of these; `run compare` and others use `--n`) | refuse, names `--n` |
| each AC1 example is refused | sandbox | `map regions --cat m`, `map brief --finished`, `map pickups --by regions`, `run milestones st04m601 --by regions`, `map weapons --detail`, `run sectors st04m601 --weapons` | refuse naming that option |
| every run command refuses an option of another run command | sandbox | `run route st04m601 --all`, `run ammo st04m601 --from start`, `run compare st04m601 --route r`, `run pickups st04m601 --to x` | refuse |
| an explicit `--cat ''` counts as given | sandbox | `map regions --cat ''`, and `map regions --cat=`, `map regions --cat=m` | refuse naming `--cat` (default `''` must not hide it) |
| no `--cat` is not "given" | sandbox | `map regions` (no flags), `map weapons --json` | no `takes no` error |
| json and csv are taken by every command | sandbox | each map/run command with `--json`, then `--csv` | accept |
| the usage error is raised before any data is read | sandbox with no map data | `map regions --cat m` on a map path with no index.csv | stderr `takes no --cat`, not `no map data` |

## Expected RED
- "take their declared options": passes today (nothing refuses). Kept as the guard that the table is not too strict; it is GREEN before and after on purpose, and is not a planning error (the refuse tests carry the RED).
- All refuse tests: today the option is silently accepted; the command runs, so `assert.equal(code, 1)` fails ("expected 1, got 0", or a different error such as `no finished runs`) and the stderr match fails.
- "--cat '' counts as given": same failure (`map regions --cat ''` exits 0).
- "no --cat is not given": GREEN today (guard against over-detecting the `''` default).
- "raised before any data is read": today `no map data for ...`, assertion on `takes no --cat` fails.

## Interfaces assumed
- CLI only: `query.mjs <map> <group> <command> [args] [options]`; error text `<group> <command> takes no --<opt>` (opt printed without value, one error for the first undeclared option), written to stderr with USAGE after, exit 1, empty stdout. Check order: unknown group/command first, then option table, then the data. `--cat` given = `--cat` or `--cat=...` in `process.argv`.
