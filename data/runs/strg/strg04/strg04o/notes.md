# STRG MAP04 NoMo notes

NoMo findings, decisions and open questions (the map's notes are in `../notes.md`). NoMo runs inform the UV Speed route.

## Decisions (the user's)
- 2026-12-06: NoMo 100S is set aside for now; its routes (the os runs that also count for NoMo) are not declared.
- 2026-12-06: routes `nomo` (the old route, through the red key and the arena) and `skip` (the trench press of the final
  switch); NoMo stretches are named "<from> to the <to>".

## Findings
### 2026-12-06: the trench skip
- The skip route: start straight to the blue key, press the final switch (line 5663) from the north-east water trench,
  then the covered bridge switch, the vile room lift and the stone corridor to the exit, which the press has opened. No
  shotgun, no hell knight switch, no red key, no arena. PB 0:42.91 (strg04o-00089) against 1:37.20 on the old route.
  (`query routes --cat o`, `query milestones 00089 --cat o`)
- Where the old route's time went: the final switch to the exit was 38.3-39.0 s, 29.7 s of it in the arena antechamber
  waiting out the lock-in (W1 line 5685: the posts close, wait 30 s, open). (`query fights --describe --cat o`,
  `query route 00049 --cat o`)
- With the press, the exit is reachable without the red key (the vile room lift has a walk-over line on the vile room side).
  (ad hoc: the access layer with line 5663 counted as pressed)
- The press decides the run: every skip finish takes 11.7-12.7 s to the blue key and 7.4-8.1 s from the covered bridge
  switch to the exit, but 5.2-22.7 s from the blue key to the press; the finish times follow the press (7.3 s: 0:42.91,
  10.5: 0:45.37, 11.6: 0:46.74, 14.2: 0:49.29, 22.7: 0:58.94). (`query attempts --cat o`; fight data per run)
- The 5 resets between the press and the covered bridge switch all came 1-4 s after a slow press (pressed at 0:26-0:54
  against 0:19 in the PB): pace resets, not trouble in that stretch. (fight data, attempts' end tics)
- Getting out of the trench can go wrong: 00064 pressed in 5.2 s, then spent 37.9 s in the north-east water trench (the
  PB: 6.2 s there, the press included) and finished 1:14.60. (`query route 00064 --cat o`)
- Sum of the best stretches on the skip route: 37.94 s (start to the blue key 11.63, to the press 5.20, to the covered
  bridge switch 13.74, to the exit 7.37), against the PB's 42.89. (`query attempts --cat o`)

- The covered bridge switch is needed: the bridge span (sector 77, 128 wide) starts lowered to -216, near riverbed level,
  with river and riverbed on both sides; the switch (tag 2) raises it 104 to -112, level with both ends, at 1 unit a tic,
  so about 3 s of each run's 4.3 s on the bridge is the deck rising. With the red door shut it is the only way into the
  upper base (user, 2026-12-06). (map.json sectors 77/79/80 and lines 2155, 718-731; `query route 00089 --cat o`)
- The covered bridge switch (line 2155) can't be pressed from below the way the final switch is: it is a wall switch
  facing east into a 16-wide alcove off the walkway (x -1136, y 1408-1472), and the low floors nearest it (backpack slope,
  riverbed sectors 504/526, 20-24 units) are behind its wall; the nearest low floor on its front side (sector 30) is 66
  units from the line, past the 64-unit use range before the player's 16 radius. (ad hoc: use-trace check over map.json)

## Open questions
- Superseded (by the line below): ~~the direct step from the canyon terraces into the main hall entrance (three 96-wide
  openings, lines 691/695/698, 16 up) could save about 4 s over the riverbed loop~~.
- After the press, every skip finish goes terraces > south canyon river > riverbed > backpack slope > main hall entrance
  (6.8 s in the PB). The openings into the main hall entrance are on the far side of the river, which can't be crossed
  and climbed back out of (user, 2026-12-06), so the riverbed loop is the way. The model's two "jumps" there were not
  crossings: one is a corner between terrace sectors 360 and 40, the other hops a small inlet (sector 69) between two
  pieces of the same east-side terraces (straight-line trace over the map; see BL21 for why the model suggested them).
- What makes the press slow or fast, and what went wrong in 00064's 37.9 s in the trench?
