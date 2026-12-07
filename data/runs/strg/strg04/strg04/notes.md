# STRG MAP04 UV Speed notes

UV Speed findings, decisions and open questions (the map's notes are in `../notes.md`).

## Decisions (the user's)
- 2026-12-06: the UV Speed analysis uses the NoMo findings (`../strg04o/notes.md`) for movement and routing: NoMo runs are
  how the user scouts UV Speed routes, so NoMo's paths, tricks and stretch times are the reference for what the movement
  between fights can be (the trench press of the final switch above all).

## Findings
### 2026-12-07: the trench skip in UV Speed (steps 11-14)
- Routes: `speed-skip` (the trench press; PB 1:17.63, strg04-00064, its only finish), `speed` (the old route through the red
  key and the arena; one finish, 2:57.86, 32 attempts) and `speed-rl-first` (attempts only). The skip is 1:40 faster;
  the old route is history. (`query routes --cat ''`, `query attempts --cat ''`)
- The real skip attempts are the 6 of the last session (00058-00064); 00007 and 00015 match the route's opening but died
  heading for the hell knight switch. Funnel: 6 started, 4 got the blue key, 2 pressed, 1 got the covered bridge switch,
  1 finished. (`query attempts --cat ''`, `query route <run> --cat ''`)
- Against the NoMo PB (0:42.89, the same route with no monsters) the UV Speed PB is 34.7 s slower: start to the blue key
  +23.3 (34.97 against 11.66), blue key to the press +1.6 (8.89 against 7.31), press to the covered bridge switch +10.7
  (26.45 against 15.80), covered bridge switch to the exit -0.8 (7.32 against 8.12, the chaingun grabbed on the way).
  (`query milestones strg04-00064 --cat ''`, `query milestones strg04o-00089 --cat o`)
- Start to the blue key is the fight: NoMo goes terraces (3.1 s) straight into the north gorge (5.5 s); every UV Speed
  attempt fights from the terraces (8-10 s) and the ledge above the north gorge (6-12 s) before dropping in. PB: 33.0 s,
  18 kills (shotgun 14, grenade launcher 4), 54 damage taken. The others: 00060 24.0 s / 11 kills / 65 damage, 00063
  29.0 / 14 / 56, 00062 30.5 / 12 / 107; 00061 died to a cacodemon after 25.0 s (15 kills, 104 damage); 00058 reset at
  0:20.5. The PB was the slowest to the blue key and took the least damage. (`query outline <run> --cat ''`)
- Damage taken before the blue key decides the next stretch: 00060 (65 damage) died 3.8 s after the key to a zombieman,
  00062 (107) died in the north-east water trench before pressing; the two that pressed had taken 54-56. (outline, attempts.csv)
- After the press the PB lost about 5 s getting out of the trench: 10.65 s from the press to the canyon terraces (5.17 s
  of it in the trench bottom) against 6.6 s for 00063 and 5.8 s for the NoMo PB. (`query route`, the three runs)
- Terraces to the covered bridge: 15.06 s in the PB (8 kills, 34 damage) against 9.46 s in the NoMo PB, the same path.
  (`query route`)
- 00063 was 11.6 s ahead of the PB on reaching the terraces after the press (0:42.86 against 0:54.51) and died to a
  cacodemon at the main hall entrance (0:57.69). Two of the four deaths after the opening are cacodemons (00061, 00063).
  (attempts.csv, `query route strg04-00063 --cat ''`)
- Sum of the best stretches on the skip route: 65.06 s against the PB's 77.63 (opening grab 0.80, to the blue key 23.97,
  to the press 6.51, to the covered bridge switch 26.46 (only the PB), to the chaingun 2.86, to the exit 4.46).
  (`query attempts --cat ''`)

### 2026-12-07: the user's answers
- The north gorge fight is mostly waiting: the blue key area's exit is tiny and its monsters clog it, so the run waits for
  them to come out and infight, killing while it waits; probably fewer kills would do (user).
- The PB's 5.17 s in the trench bottom after the press was a detour for health (user): a medikit at 0:51.83 (health 28 to
  53), with rockets, bullets and shells on the way; the health was not needed in the end, about 5 s to save.
  (trace pickups, strg04-00064)
- Cacodemons: 00061 was killed by one of the trench and gorge cacodemons (things 710, 711, 860, 861; last hit at
  (109,4044)), which the PB killed and the route can probably skip (user). 00063 was killed by a main hall cacodemon (last
  hit at (-1227,674), next to thing 641 at (-1280,800); the other is 42): those two spawn either side of the main hall
  and wander everywhere, so the run has to deal with them where they turn up (user). (attempts' damage events, things.json)

### 2026-12-07: the blue key area, all six skip attempts (ad hoc: hits and kills per monster id, scratchpad bluekey.mjs)
- The cast on UV: around the key 3 imps (531, 532, 533) and 3 zombiemen (534, 535, 536); on the ledge 2 imps (471, 472)
  and a zombieman (537); east in the gorge 2 imps (470, 473) and a zombieman (538); in the trench 2 cacodemons (710, 711);
  in the trench bottom 2 demons. Things flagged multiplayer-only (865 imp, 860 and 861 cacodemons) never spawn.
- Not part of the fight: 2 revenants and 2 chaingunners (247-250) sit in four closets south of the key, raised by W1 lines
  3285/3286/3289/3292 on the steps at y 3568, and the arch-vile (603) stands deaf in the strip by them. No skip attempt
  crossed those steps or hurt any of them (one chaingunner hit once, 00062).
- The order is the same in every attempt: the trench cacodemons from the terraces (16-17 s before the key in the PB),
  the ledge monsters (8-13 s before), then the six around the key, the last of them 1-3 s before the pickup. 538 is
  killed by an imp in every attempt that gets that far, 473 is hurt by infighting in every one: the east side of the
  gorge fights itself.
- Killing the trench cacodemons costs about 5-7 s on the terraces: 2.8 s (00060) and 3.3 s (00061) without them, against
  8.1 s (PB, both), 9.0 s (00062, both) and 10.0 s (00063, one); each took 6-7 grenades.
- Own grenades did the damage in the fast attempts: 00060 took 49 from its own splash (the blast that killed three imps,
  4.1 s before the key) and died 3.8 s after the key at the hands of zombiemen; 00061 took 38 + 11 + 23 from its own
  splash and was down to 28 health when a cacodemon killed it. The PB and 00063 took none. (damage events, source player)
- 00060 is the fast version: ledge clear 7.8 s before the key, five of the six key-area monsters dead 2.8 s before it,
  the key at 24.0 s from the opening; the PB took 11.7 s from the ledge to the key and 33.0 s overall.

## Open questions
- Can the gorge be entered with fewer kills if the grenade launcher is kept off close targets? 00060 had the key in 24.0 s
  with the key-area imps grenaded in one blast, but its own splash had left it at 45 health.
- The trench cacodemons: is the 5-7 s saved by leaving them worth the risk they add on the terraces and the gorge? The
  one attempt hurt by them while they were alive (00061, 16 damage) was already at 28 health from its own grenades.
- Monster positions are not in the traces, so how the key-area monsters come out of the clog can't be watched; only when
  and where each one died.
