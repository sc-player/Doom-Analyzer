# AC8 code plan: stats sections and stats bursts

- scripts/query.mjs: GROUPS.stats gains `sections` and `bursts` (internal cases unchanged, `--owner` accepted through the stats group check).
- Remove `sections`, `bursts` from LEGACY_FLAT and OWNER_COMMANDS; flat names fall to MOVED (usage error naming `stats sections` / `stats bursts`).
- Usage text and header comment lines updated; stats command lists derive from GROUPS.
- scripts/CLAUDE.md and workflow.md: flat names replaced by `stats sections` / `stats bursts`.
