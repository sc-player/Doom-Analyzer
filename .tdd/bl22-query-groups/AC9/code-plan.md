# BL22 AC9 code plan: herding and groups split by scope

- scripts/query.mjs GROUPS: add `herding` and `groups` to `stats` and `run`, both mapped to the existing internal cases.
- Dispatcher: after resolving (group, command), arity check for these two: `stats <cmd> <run>` -> usage error pointing to
  `run <cmd> <run>`; `run <cmd>` without a run -> usage error pointing to `stats <cmd>`. `--owner` stays a usage error on `run`.
- Cases `herding` and `groups` read the dispatcher's `group` as scope (`stats` = all runs, `run` = one run); `--all` is accepted
  and ignored. Removed `herding`, `groups` from LEGACY_FLAT and OWNER_COMMANDS (flat forms give the MOVED usage error, whose
  text already names both new places).
- Usage text and header comment, scripts/lib/brief.mjs detail hints, scripts/CLAUDE.md, workflow.md updated to the new names.
