# STRG MAP04 notes

What analyses learned about this map, for every category (each category's own notes are in its view folder).

## Decisions (the user's)
- 2026-12-06: region cuts follow pathing, not textures (the blue key plate is part of the north gorge); the water pocket
  and the pillars stay standalone regions.
- 2026-12-06: region groups: lower base (the base up to, not including, the covered bridge), lower canyon (the southern
  canyon from the covered bridge to where the terraces meet the upper base), upper base (north of the covered bridge to
  the side stairs and their foot, the exit, the final arena), upper canyon (the canyons around the final arena). The
  trench walkway is upper base: a drop-off into the lower canyon that the canyon can't reach (`regions.json`).

## Known tricks
- Final switch from the trench (2026-12-06): line 5663 (the final switch) can be pressed from the trench, without the
  arena lock-in. Confirmed by the user in a run.
- Exit cacodemons (2026-12-06): the two cacodemons by the exit cave (ids 748, 749) can be woken early from deep in the
  stone corridor so they wait at the red door; or killed at their spawn while running past. Killing them in passing was
  faster in the finished runs (see `strg04m/notes.md`).

## Findings
### 2026-12-06: map structure
- Picking up the SSG teleports monsters in, so a run that kills everything has to take it (user, 2026-12-06).
- The red key is needed for the soulsphere room, spiral stairs, cacodemon nook, side stairs, final arena and exit cave;
  the blue key for nothing on the way to the exit (`query brief`, from the access layer).
- The side stairs door (line 4117, D1, door sector 373) opens only from the stairs: the gorge side can't reach the stairs
  without going round through the red key and the bars (`regions.mjs strg/strg04 --reach "side stairs down to the blue key"
  --from "foot of the side stairs"`).
- The bars between the vile room and the arena antechamber are closed red key door posts (sector 220) inside sector 406,
  with 8-16 wide gaps: passable only with the red key (`regions.mjs strg/strg04 --reach "final arena" --without key:red`:
  not reachable).

### 2026-12-16: UV Max by quarter (PB 6:02.94, sapphics 6:07.20, 6:10.17 run; from traces and region times, nothing replay-tested)
Quarters: Q1 start to the lower base exit, Q2 to the blue key, Q3 to the red key, Q4 to the exit. Times in seconds.

| Quarter | Best | Time | Best explanation so far |
|---|---|---|---|
| Q1 | sapphics | 122.3 (PB 128.7, 6:10 131.1) | tag 8 pressed at 10.6 s; the chaingun and SSG are picked up on the way to the loft; tag 7 last. No separate chaingun trip (19 s). The PB's chaingun-first opening still kills about 10 more by 45 s; the gap closes by 120 s. |
| Q2 | PB | 73.4 (sapphics 74.7, 6:10 83.3) | The PB shoots the north gorge from the ledge and walks in (15.4 s ledge to key); sapphics fights in the gorge (20.3 s), the 6:10 run 24.1 s. The cost: the PB reaches the key with 0 bullets. |
| Q3 | 6:10 run | 42.2 (PB 46.8, sapphics 52.5) | It cleared the gorge before the key, so 14 kills and 8 damage after it. The PB starts Q3 with 0 bullets and takes 91 damage in 4 s (95 to 4 health). Q2 plus Q3: PB 120.2, 6:10 125.5, sapphics 127.2. |
| Q4 | 6:10 run | 113.5 (PB 114.0, sapphics 117.7) | It enters the final arena with 18 grenades (it spent 3 earlier, the PB 15) and takes 58 arena damage (PB 128, sapphics 194). sapphics' 300 bullets do not help in a 61.7 s arena fight. |

Totals: PB 362.9, sapphics 367.2, 6:10 370.1. The PB's lead is Q2.
Routes: the PB takes the chaingun first, then tag 8, 7, 16, secret 103, SSG last. sapphics: tag 8, SSG, chaingun, tag 16, secret 103, tag 7
(route `a25edeba`, "backpack nook switch first"). The 6:10 run: tag 8, SSG, chaingun, tag 7, tag 16, secret 103, leaving by the east side
(`unnamed 1`, about 10 s slower than the main hall entrance).
Caveats: three runs only; pieces are cut at region boundaries chosen by hand and fights inside a region count in the piece; a
lower-base monster is counted by its spawn region.

## Open questions
- Untested: sapphics' Q1 order with the PB's Q2 ledge approach and the 6:10 run's grenade saving in Q3 and Q4 (on paper about 5:48 to 5:58).
- Does the empty chaingun at the blue key explain resets after it? Not checked against the attempts.
- Can sapphics' route use the chaingun earlier without the PB's detour?
- Archvile launches clip sectors 155, 217, 519 and 520 for 1 to 9 tics; they stay out of `reached` (user, 2026-12-16).
