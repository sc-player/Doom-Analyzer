# Holy Hell MAP01, UV Max (m)

Analysis of 2,176 demos: 1 finished (44:53.57, `holyhell01m-02176`, with `unreachable.json`) and 2,175 attempts.
Names of milestones, units, fights and routes are drafts by Claude, reviewed with the user on 2026-12-17.

## Findings
- 2026-12-17: **Only one run is past the east spectre cave in volume.** Of 1,432 attempts on the finished route, 809 reach the
  temple ring switch, 95 get through the east spectre cave (682 died there, 84%, killers: revenants 198, own attack 60) and
  after that the funnel thins fast: 59 reach the grid pens, 26 the south ring, 7 the revenant pens, 1 the rest. From fight 15
  on the stats are one run, not a distribution.
  `stats attempts --cat m`, `stats brief --cat m`.
- 2026-12-17: **The opening is the second filter.** Central star hall, star hall switch to the plasma rifle: 359 deaths of 1,433
  entered (25%), chaingunners 313 and shotgun guys 138 across the hall; the rocket launcher to the BFG stretch adds 135. 851
  attempts end in that hall in total (579 deaths, 272 resets). `map deaths --cat m`.
- 2026-12-17: Time of the 44:53 run: east spectre cave 4:54 and the final east cave clear 5:24 are the two biggest single
  fights; the right complex south ring to the gallery south door switch takes 5:24 with 620 kills. `stats attempts --cat m`.
- 2026-12-17: Weapons across all attempts: rocket launcher (185,296 attacks, 432 dps) and chaingun (65,379) do most of the work;
  the BFG is fired 17,363 times (about 40 cells each); the super shotgun 8,447 and plasma only 728 times; the shotgun 61.
  `stats weapons --cat m`.
- 2026-12-17: Fights 15 to 17 split one long stretch (revenant pens switch to inner block ring switch) into three pieces after
  5 s kill pauses; named by their goal in `fights.json`. Fights 16, 17, 22, 23, 24 and 28 were renamed for their goal.

## Notes on the tools
- `stats regions` and `stats weapons` still load every attempt in full: on this map they need
  `NODE_OPTIONS=--max-old-space-size=10000` (a 1.5 GB heap runs out). `stats attempts` and `stats fights --build` stream
  (BR10). Worth a backlog item.
- `stats groups` has nothing to show: no `regionGroups` in regions.json yet.

## Open questions
- Region groups for MAP01 (see the map notes).
- 656 of 1,881 attempts end undecided between fights (the routes part where they died).
