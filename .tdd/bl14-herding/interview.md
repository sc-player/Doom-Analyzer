# BL14 — monster herding: interview (decisions)

Cowboy mode (2026-11-30): the orchestrator gave the idea and the data; every design question below was answered by the
implementing agent and is recorded here as the interview.

**Idea (user).** A runner pulls stray monsters into big fights so 40mm grenades (STRG's rocket slot; later the BFG) kill
them by incidental splash or infighting, instead of spending time and ammo on each where it stands. Lost souls (SKUL)
are incidental: ignored entirely.

**Q: Which kills count?** Kill rows of placed monsters (`id` = THINGS index) except SKUL. Monsters spawned during play
(`id=-`) have no spawn point: left out. A thing killed twice (arch-vile revive) counts per kill; its damage is the hits
since its previous death.

**Q: Where did it spawn / die?** Spawn = its things.json position and sector; death = the kill row's `tx,ty` (checked: a
zombieman that never moved dies at its spawn point). Both map to a region: things.json gives the spawn sector; the death
point's sector comes from a point-in-sector lookup on map.json (ray casting, the smallest sector containing the point:
`raycastSectorLocator` in `wad.mjs`, the fallback prepare-map already had), then the area's region (region-map.json). A
monster in a closet (teleported in, no playable region) has spawn region null: never a stray (the map delivered it).
Distance moved = straight line spawn -> death.

**Q: How did it die?** Each hit row is one of: `direct` (source and inflictor = player: hitscan, melee), `projectile`
(source = player, inflictor another sprite: grenades/rockets MISL, plasma, BFG, a barrel the player set off), `infight`
(source a monster sprite), `other` (source none: crushers, environment). Damage counts up to the target's health before
the hit (overkill is not damage). Killing blow = the last hit on it at or before the kill. Shares = each kind's part of
the counted damage. A rocket's direct impact is also `projectile` (the trace does not tell impact from splash).

**Q: What is a fight?** The run's counted kills in tic order; a gap of more than `fightGap` (105 tics, 3 s) between two
kills starts a new fight. A big fight has at least `minFightKills` (6) kills. Its region is the death region most of its
kills share (ties: the one reached first); it also lists every region kills happened in.

**Q: What is a herded stray?** A kill in a big fight that (1) has a known spawn region, (2) died in another region, (3)
moved at least `minMove` (256 units: rules out monsters standing on a region border), (4) was not aimed at: the killing
blow is not `direct` and direct player damage is under `maxDirectShare` (0.5) of its damage. All four thresholds are
parameters (`HERDING_DEFAULTS`).

**Q: Output?** `query.mjs <map> herding <run>`: per big fight its region, span and kills, the strays it collected (name,
id, from region, distance, killing blow, damage split), a summary. `herding --all`: one row per run (fastest first, with
time): strays total and strays per fight region (regions where any run collected one). `--things 710,711` adds, per run,
when, where and how those things died (stray or not), for questions like the eastern trench cacos.
