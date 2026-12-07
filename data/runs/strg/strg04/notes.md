# STRG MAP04 notes

What analyses learned about this map, for every category (each category's own notes are in its view folder, e.g.
`strg04m/notes.md`). Format and rules: workflow.md, step 14. Start with `node scripts/query.mjs strg/strg04 brief`.

## Decisions (the user's)
- 2026-12-06: region cuts follow pathing, not textures (the blue key plate is part of the north gorge); the water pocket
  and the pillars stay standalone regions.
- 2026-12-06: region groups: lower base (the base up to, not including, the covered bridge), lower canyon (the southern
  canyon from the covered bridge to where the terraces meet the upper base), upper base (north of the covered bridge to
  the side stairs and their foot, the exit, the final arena), upper canyon (the canyons around the final arena). The
  trench walkway is upper base: a drop-off into the lower canyon that the canyon can't reach (`regions.json`).
- 2026-12-06: the monster-weapon advice for STRG waits for the DEHACKED work (BD11); `query weapons` marks Doom II advice.

## Known tricks
- Final switch from the trench (2026-12-06): line 5663 (the final switch) can be pressed from the trench, without the
  arena lock-in. Confirmed by the user in a run.
- Exit cacodemons (2026-12-06): the two cacodemons by the exit cave (ids 748, 749) can be woken early from deep in the
  stone corridor so they wait at the red door; or killed at their spawn while running past. Killing them in passing was
  faster in the finished runs (see `strg04m/notes.md`).

## Findings
### 2026-12-06: map structure (BL17, BL20)
- The red key is needed for the soulsphere room, spiral stairs, cacodemon nook, side stairs, final arena and exit cave;
  the blue key for nothing on the way to the exit (`query brief`, from the access layer).
- The side stairs door (line 4117, D1, door sector 373) opens only from the stairs: the gorge side can't reach the stairs
  without going round through the red key and the bars (`regions.mjs strg/strg04 --reach "side stairs down to the blue key"
  --from "foot of the side stairs"`).
- The bars between the vile room and the arena antechamber are closed red key door posts (sector 220) inside sector 406,
  with 8-16 wide gaps: passable only with the red key (`regions.mjs strg/strg04 --reach "final arena" --without key:red`:
  not reachable).

## Open questions
- None yet for the map as a whole.
