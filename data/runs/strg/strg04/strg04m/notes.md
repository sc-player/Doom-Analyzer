# STRG MAP04 UV Max notes

UV Max findings, decisions and open questions (the map's notes are in `../notes.md`). Format and rules: workflow.md,
step 14. Start with `node scripts/query.mjs strg/strg04 brief --cat m`.

## Decisions (the user's)
- 2026-12-06: early deaths are not a big deal: runs lost early cost little, and the ones that get through the record
  route's opening are faster (the record route's opening deaths cost about 28 s of play each).
- 2026-12-06: the route as run is good; the one macro change worth making is going from the terraces straight to the
  riverbed and the red key area.

## Findings
### 2026-12-06: route analysis (report: https://claude.ai/artifact/SsNMDTRdhR8b7VUMPwmjL5)
- Superseded (by "the PB won on canyon execution" below): ~~the PB won mainly on the route change at the front~~. It was
  11.4 s ahead of 00189 at the hell knight switch, but the late SSG trip gives almost all of it back.
- The PB won on canyon execution: it left the lower base 2.2 s ahead of 00189 (2:08.86 against 2:11.09; 2.1 s of that
  the faster opening) and reached the blue key 10 s ahead (base exit to blue key 73.3 s against 83.3 s).
  (`query groups 01114`, `query groups 00189`, `query compare 01114 00189`)
- The route change is a wash by the canyon: the record route is faster to the hell knight switch but its SSG trip after
  the central hall secret costs about 11.6 s (secret to base exit, median 20.3 s against 9.0 s over attempts). The
  earliest base exit of any finished run is 00902 (record, 2:02.9), next 00203 (old, 2:03.2); the earliest of all is a
  record attempt (00920, 1:58.0). (`query groups`; attempt medians: ad hoc script)
- The canyon (base exit to blue key) takes the same time on both routes: median 80.5 s record, 79.8 s old; best finished
  73.1 s (00709), 73.3 s (PB); the best attempt 62.9 s (00045). (ad hoc script over `query route`)
- 00189's canyon (83.3 s) was 17th of 24 finished runs; the PB's tied 3rd.
- Blue key to red key is the steadiest stretch: median 47.1 s, half the runs 45.4-52.0 s; times follow where kills were
  placed. Going from the terraces straight to the riverbed (no stop in the south canyon river) is the better path: median
  68.5 s against 74.4 s to the end of the red key pool (4 finished runs against 20); the PB went through the river (69.7 s).
  (ad hoc script over `query outline --weapons` and `query route`)
- Red key to exit: median 122.6 s; the final fight is half of it. The final fight is the arena clear (median 45.8 s, best
  38.3 s 00709, PB 49.3 s, 20th of 24), the run to the exit cacodemons (median 7.8 s) and the exit (2.7 s). The PB's last
  arena kill to the exit was the fastest of all (7.7 s). (ad hoc script over `query outline --weapons`)
- Superseded (by the line below): ~~the PB's soulsphere-room shortcut (2 kills, the two revenants left for the arena) gained
  about 8 s~~. It gained 8 s against 00902 only.
- The soulsphere-room shortcut is a different split of the same work, not a gain: soulsphere room plus final fight was
  67.0-70.6 s for the best runs (00352 67.0, 00697 68.7, 00709 69.2, PB 70.0, 00189 70.6). (ad hoc script over `query outline`)
- In the final fight the PB had 21 blasts for 28 grenade kills; trigger time 45.9 s, with every attack landing 43.4 s
  (efficiency 90%). (`query outline pb --weapons`)

### 2026-12-06: deaths (through against died, per problem fight; ad hoc script over the traces)
- Health going in decides most fights: in 6 of 8 problem fights the dying attempts entered with much less health (record
  switch cave 32 against 62, old hell knight switch cave 35.5 against 72, north gorge 30 against 48).
- Record route, switch cave from the chaingun (40% death rate): only 4 of 57 deaths are in the switch cave; 43 are on the
  way back from the chaingun (central hall 22, chaingun room 14, brick junction 7), arriving hurt.
- Central hall to the chaingun (record) and the brick junction (old) both lose about 1 in 4 entries, but the record route
  loses them about 10 s in (to the chaingun room's chaingunner, demons, shotgun guys) and the old route about 68 s in (to
  the revenants and hell knights that have come down). (`query brief --cat m` for the rates)
- Hell knight switch cave: a third of entries die on both routes, late in the fight, to the hell knights and revenants.
  Old route: 44 of 144 deaths come after backing out into the brick junction or chaingun room. Record route: the chainsaw
  is out in 25% of deaths against 5% of survivors.
- The canyon (base exit to blue key) ends 61-65% of entries on both routes: the record route dies most in the south canyon
  river, where own grenades are the top killer; the old route at the north gorge (revenants, chaingunner, arch-vile).
  Own grenades are about a fifth of the damage in the canyon on both routes.
- Play time lost per stage: on the record route the canyon is 42% of all lost time (33 attempts, about 3 min each); the
  opening is 69 min over 149 attempts (28 s each). On the old route the final fight cost 134 min over 20 attempts.

## Open questions
- Does the SSG earn its trip on the record route? The PB fired 13 SSG blasts all run (3 on the platform, 6 in the north
  gorge, 2 soulsphere room, 2 final fight). The "record without the SSG platform switch" branch has too few attempts.
- How to make the canyon river (record route) survivable: split it the old route's way (high ledge first, then the
  river), or fewer grenades at close range?
- What makes a 38 s arena clear against the PB's 49 s: wave timing, grouping, or aim? (the arena timeline: line crosses
  and switch uses, kill order, catches per grenade)
- Does the trench switch skip pay off for UV Max?
