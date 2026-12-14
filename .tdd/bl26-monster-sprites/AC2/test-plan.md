# AC2 test plan: `map weapons` reads `t.sprite`

## Existing tests to adjust deliberately (test/unit/query-cli.test.mjs, describe 'map weapons (BL22 AC13)', ~line 1996)
Only the `T` helper and `THINGS_MAP` fixtures; no other describe calls `map weapons` with its own things (query-groups.test.mjs only runs usage/routing checks with whatever map data its sandbox has: its things.json is `[]`-style, no change; re-run to confirm).
- `T(id, type, name, category)` gets a 5th parameter `sprite` and puts `sprite` on the row: `T = (id,type,name,category,sprite) => ({..., sprite})`.
- THINGS_MAP rows: ids 0,1,3 (type 3001 Imp) gain `'TROO'`; ids 2,5 (type 9 Shotgun guy) gain `'SPOS'`; id 4 (type 2012 Medikit, health) gains `'MEDI'` (ignored; not a monster). With these, all 11 existing tests keep their expectations unchanged (TROO 3, SPOS 2, health 60/30, advice doom2, notes still an array).
- Without the field the old tests would turn red after the change (rows have no sprite -> notes, no monsters). That is the intended contract change.

## New tests (same describe; use `putMap(sb, things)`, `balanceFor`, `gameFor`, `bare`-style setup, `json`, `cli`, `MW`)
| test | setup | action | assertion |
|---|---|---|---|
| map weapons counts a monster with a sprite the old table lacked (dog) | things: 2x `T(0,888,'Dog','monster','DOGS')`, 1x imp TROO; doom2 game data | `--json` | monsters contains `{sprite:'DOGS', name:'dog', count:2, health:null, use:[], advice:'doom2'}` (check fields individually: no balance entry and no game health for DOGS); imps still `count 1`; order: DOGS (2) before TROO (1) (count desc) |
| map weapons takes the sprite from the row, not the type | one row type 3001 with `sprite:'SPOS'` (type/sprite disagree on purpose), plus one real shotgun guy 9/SPOS | `--json` | single monster entry `SPOS` count 2, no `TROO` (proves the doomednum table is gone) |
| map weapons notes a placed monster that has no sprite and does not count it | things: imp TROO x1, `T(7,3004,'Zombieman','monster')` (no sprite key, spawns true) and `{...T(8,3004,...), sprite:null}` | `--json` | monsters = `[TROO 1]` only; `d.notes` has an entry matching `/2 .*no sprite/i` |
| map weapons text prints the no-sprite note | same map | text | stdout matches `/^note: .*no sprite/m`; exit 0; imp row present |
| map weapons does not note rows that never spawn or are not monsters | `T(9,3004,'Zombieman','monster')` with `spawns:false` and no sprite, a medikit with no sprite | `--json` | `d.notes` has no entry matching `/no sprite/i` (existing balance notes, if any, untouched: assert `!d.notes.some(n=>/no sprite/i.test(n))`) |
| map weapons has no note when every placed monster has a sprite | default THINGS_MAP | `--json` | `!d.notes.some(n=>/no sprite/i.test(n))` |
| the hand-kept doomednum table is gone from query.mjs | read `scripts/query.mjs` source (fs, repo-relative via import.meta.url; allowed: it is repo code) | | `assert.doesNotMatch(src, /MONSTER_SPRITE/)` |

Unique count rule note: a no-sprite note counts rows, counted once per row.

## Files
- Extend `test/unit/query-cli.test.mjs` (the existing map weapons describe; new tests there so helpers are reused). No new helpers. `readFileSync`/`fileURLToPath` already imported in that file (verify; add import if not).

## Expected RED
- Dog test: `monsters` lacks DOGS (MONSTER_SPRITE has no 888), assertion `undefined`/length mismatch.
- Type-vs-sprite test: got `[TROO 1, SPOS 1]`, expected `[SPOS 2]` (type 3001 maps to TROO today).
- No-sprite tests: rows with type 3004 currently map to POSS via the table, so monsters includes POSS 2 (expected absent) and notes has no match (assertion failures).
- Text note test: stdout lacks the note.
- Does-not-note and no-note-when-all-have-sprites tests PASS today (no such note exists): planning flag, they are regression guards for the new note, not RED drivers; acceptable because they are guarded by the failing no-sprite tests above (a note-everything implementation would fail them). Keep, but expect them green at RED.
- Table-gone test: `MONSTER_SPRITE` present, assertion fails.
- Adjusted existing tests stay green before and after (extra `sprite` field ignored today).

## Interfaces assumed
- things.json rows: `sprite: string | null | absent`. Monster = `category === 'monster' && spawns !== false` (unchanged).
- `map weapons` JSON: unchanged shape; `notes: string[]` gains one entry when >=1 counted-eligible monster row has no sprite (text must contain the row count and the words "no sprite"; suggested: `2 placed monsters have no sprite in things.json: regenerate the map data with prepare-map`). Text prints it as `note: ...` (existing mechanism).
- Sprite not in the balance is not an error or a note: counted with the thing name lower-cased, no advice.

## Ambiguities
- "Unrecognised sprite gives a note" in the task vs. the feature plan: the plan counts a custom sprite (DOGS) silently. This plan follows the feature plan: only a missing/null sprite is noted. Confirm.
- Wording of the note is free beyond `/no sprite/` and the count.
