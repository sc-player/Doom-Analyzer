# BL24: audit the query command surface

## From the backlog
Audit every command of `query.mjs` (and the entry points that overlap it) for redundancy and refactors, in the vein of BL22. Output: a table of
every command and a proposal of what to merge, rename or remove. The audit is `docs/query-audit.html` (artifact https://claude.ai/artifact/HLYX5vccHS6cDYTP1zqVWU);
read it: the findings F1..F10 are the scope.

## Decisions (user, 2026-12-14): "implement, with your recommendations"
Scope is a plain audit-driven refactor. No composition layer, no joins, no database work (that is BS5; the user does not want BS updated).
Names aim at what the BS schema will need (run, region, route id, fight, pickup id, owner).
- **F1** one attempt rule everywhere: an attempt counts on every route it prefix-matches (BL23); `routes list` changes its counts (one shared function);
  `routes deaths` gets a de-duplicated total row (attempts counted once) .
- **F2** `region` is always the id and `regionName` (or the existing `name` beside it) the display name, in JSON and CSV; text tables keep names.
  Changes the JSON of `map pickups`, `stats pickups`, `run milestones`, `run sectors`, `stats bursts`.
- **F3** every command returns `{ rows: [...], ...extras }` in JSON (extras keep their names: total, notes, labels, note...); commands with two tables keep their
  own names beside `rows` for the main one. Do it now (user: "with your recommendations").
- **F4** `stats groups` becomes rows with a `group` column (one row per run and group); `stats herding` and `run herding` share the same fight row fields; the
  rest stays.
- **F5** every command declares the options it takes (one table for --cat, --by, --finished, --detail, --owner, --json/--csv); an option a command does not take is a
  usage error naming the command ("map regions takes no --cat").
- **F6** `routes list --by regions` becomes its own command `routes regions` and `--by` is dropped from `routes list` (`--by` then exists only on `run compare`).
- **F8** `map runs` stops replaying every trace: the milestone count is written at processing time (run.json or index.csv, planner to check what is tracked) and read
  from there; a run without it falls back to the trace, so no real data has to be rewritten. Writing real data (backfill of `data/runs`) is asked of the user first.
- **F10** tic columns end in `Tic`/`Tics`; ammo columns `Spent`/`PickedUp`; display strings stay text-only. Done together with F2/F3.
- **Not changed**: F7 (writers in read groups), F9 (regions.mjs tools).
- Order (user accepted): F5+F1, then F6 and F8, then F2/F3/F4/F10 together with before/after outputs diffed as in BL22 (output/bl22-baseline, `after.sh`).
- Cowboy mode as before: no step approvals, commit per AC, stop on a test problem or ambiguous AC.
