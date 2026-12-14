# BL26: monster sprites from the map data, not a hand-kept table

## From the backlog
`map weapons` needs each placed monster's sprite to find its health and advice, and `things.json` carries only the editor number, so
`scripts/query.mjs` keeps a hand-written table (`MONSTER_SPRITE`, 18 vanilla Doom II monsters). A monster outside it (an MBF dog, a custom
monster) is skipped without a word. Have `prepare-map` write the sprite into `things.json` from the engine's `info.c` (it already reads
it), delete the table, and warn about a placed monster with no sprite. Regenerating the map data changes what the trace test compares.

## Decisions (orchestrator, from the backlog item; the thing table already carries `sprite` per entry, DEHACKED applied)
- `prepare-map.mjs` writes `sprite` (the spawn sprite, e.g. `POSS`; `null` for markers and unknown types) into every `things.json` row.
- `map weapons` reads `t.sprite`; `MONSTER_SPRITE` is deleted. A placed counting monster whose row has no sprite (an old things.json, or a
  type with none) is not skipped silently: the output carries a note (text line, JSON `notes`) naming the type and count and telling to rerun prepare-map.
- Regenerating `data/runs/strg/strg04/map` (tracked real data) is asked of the user before it is written; the trace integration test compares it.
- Cowboy mode as before (no step approvals, commit per AC, stop on a test problem or ambiguous AC).
