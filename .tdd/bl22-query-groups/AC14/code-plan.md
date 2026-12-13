# BL22 AC14 code plan: weapons split by scope

scripts/query.mjs:
- GROUPS: `stats.weapons` and `run.weapons` -> the existing `weapons` case (group = scope: stats = every run, run = one).
- The AC9 check (stats takes no run, run needs one) now covers `weapons` too; `--owner` rules unchanged
  (allowed on stats, usage error on run).
- LEGACY_FLAT emptied (structure kept for AC15); `weapons` removed from OWNER_COMMANDS, so flat `weapons` hits MOVED
  ("weapons moved: ... map weapons, stats weapons and run weapons <run>").
- Usage text and header comment updated; scripts/CLAUDE.md, workflow.md, sim/CLAUDE.md name the new forms.
