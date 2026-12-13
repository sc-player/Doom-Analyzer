# AC7 test plan: map brief and stats brief

Files: `test/unit/brief.test.mjs`, `test/unit/query-cli.test.mjs`, `test/unit/query-attempts-as-runs.test.mjs`.
Integration and slow tests do not call `brief`.

Migrated (semantic, not loosened):
- `brief.test.mjs`: `briefText(map, cat)` -> `briefMapText(map)` (title, owner line, warnings, game data, regions, keys,
  milestones, map notes pointer, detail hint) and `briefStatsText(categories, cat)` (`## Categories`, category section,
  its notes pointer). Each part also asserts it does not contain the other's lines.
- CLI: map-part assertions (title, regions, notes, `unprocessed`, `unprocessedOthers`, complevels) -> `map brief`;
  category assertions (category lines, `cat.*`, PB, attempts, `--owner` PB names) -> `stats brief [--cat m]`.
  Helper `briefJson` -> `mapBriefJson` (`{ map }`) and `statsBriefJson` (`{ categories, cat }`).

New (`describe('query CLI: map brief and stats brief (BL22 AC7)')`, plus pure tests):
1. `map brief --json` = `{ map }`, no `categories`, fixed key set.
2. `stats brief --json` = `{ categories, cat: null }`; with `--cat m` `cat` has routes/pbGroups/fights/funnel/notes.
3. Text: map lines only in `map brief`, category lines only in `stats brief`.
4. `--owner` on both (owner line and complevels; player counts).
5. Zero-user map: both exit 0, overview lists what exists.
6. Flat `brief` (also with `--cat`, `--json`): exit 1, `moved`, names `map brief` and `stats brief`, empty stdout.
7. `map` and `stats` with no command list `brief`.

Expected RED: `unknown command: map brief` / `stats brief`; brief.test.mjs fails to import `briefMapText`;
flat-moved test fails (flat still runs). Everything else passes.
