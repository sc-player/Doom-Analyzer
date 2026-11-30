# BL1 — Player death event in the trace (+ printed category values, --retrace)

## Fork (dsda-doom submodule, branch run-trace)
- AC1 `death` event row: when a player's health reaches 0 in `dsda_TraceDamage` (player->health is already
  reduced there), write a `death` row after the `damage` row: `detail = killer=<sprite|player|none>;inflictor=<...>;damage=N`.
  Read-only observer; strg04m-00189 still replays to 6:10.17 (sync re-verified).
- AC2 analysis.txt also prints `any_secrets`, `any_counted_monsters`, `any_monsters` (after `coop_spawns`, before `category`).

## Analyzer
- AC3 `attemptSummary`: cause = `death` when the trace has a `death` event, else health <= 0 (traces from older builds),
  else `reset`. attempts.csv gains `killer`, `inflictor`, `damage` (empty for resets / old traces).
  `parseTrace`/`checkTrace` accept the new event type.
- AC4 `satisfiedCategories` uses the printed any_* values when analysis has them; approximations only for older analysis.
- AC5 `category.mjs update <path> --retrace` (and `add --retrace`): replay every demo even if indexed, rewriting its
  index row, run folder and attempts row; views recomputed. Without it, behaviour is unchanged.
- AC6 Rebuild fork, verify sync, retrace data/strg/strg04, docs (CLAUDE.md trace event list, data-layout attempts
  columns, CHANGELOG, backlog: remove BL1).
