# Holy Hell MAP01 (holyhell.wad)

MAP01 to MAP04 are the four quarters of the one map that is MAP05. Every slot holds the whole geometry (about 98% of the
sectors are identical); the slots differ in thing placement, start and exit. Most of the geometry is unreachable in any one slot.

## Decisions
- 2026-12-16 (user): 24 barons in two small closets (sector 747, tag 51, THINGS ids 2982 to 3005) cannot be killed: the
  walk-over lines that lower them (2116 and 2432) are never reachable, a mapper oversight (checked in the map editor). UV Max
  here is every other monster, so 6,727 of 6,751 kills. Recorded in `unreachable.json`.
- 2026-12-16 (user): the map's one secret (sector 1311) is reachable only from MAP02 and MAP05, so UV Max here is 0 of 1 secrets.
  Items do not count for UV Max.
- 2026-12-16 (user): MAP02 and MAP05 may have impossible kills or secrets too; check them when those maps are done.
- 2026-12-16 (user): demos are processed longest first. The first set is the 86 demos of 20,000 tics or more
  (of 2,177 files in `HolyHell01`, file names in mixed case; the data uses lower-case names).

## Findings
- 2026-12-16: the 44:53.57 run (`holyhell01m-02176`) satisfies UV Max with `unreachable.json` (6,727/6,751 kills, 35/47 items,
  0/1 secrets); without it nothing on this map would. The other 85 of the 86 are attempts that ended in a death.
- 2026-12-16: the run starts at the bottom of the map (a spear-shaped area), then fights through the central complex, a south
  cave, the N-S column hall with a round room at each end, the large right complex, and last the far-right hall.
  (Drawn from the 44:53.57 trace; ad hoc picture, not a command.)

## Open questions
- Region cuts and names are a first draft for review: the hub, the right complex and the far-right hall are cut into rooms by
  position; about 60 small unvisited fillers stay unnamed.
- 476 monsters are outside every region and not covered by the trigger table (sector 288 holds 192).
