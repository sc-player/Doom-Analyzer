# AC7 code plan: map brief and stats brief

- `scripts/lib/brief.mjs`: `briefText` replaced by `briefMapText(map)` (title/owner/warnings/game data/regions/keys/milestones,
  `## Read next` with the map notes, detail hint `stats brief --cat <code>`) and `briefStatsText(categories, cat)`
  (`## Categories`, the category section, `## Read next` with the category notes only with `cat`).
- `scripts/query.mjs`: `brief(mapPath, o, part)` keeps the pre-`load()` shortcut; `map-brief` prints/returns `{ map }`
  (mapData without `categories`), `stats-brief` prints/returns `{ categories, cat }`. GROUPS.map.brief = 'map-brief',
  GROUPS.stats.brief = 'stats-brief'; `brief` leaves LEGACY_FLAT and OWNER_COMMANDS (group commands already accept --owner);
  MOVED text unchanged (`map brief and stats brief`). Usage text, workflow.md step 14 and scripts/CLAUDE.md updated.
