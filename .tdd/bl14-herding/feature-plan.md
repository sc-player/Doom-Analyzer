# BL14 — monster herding analysis: feature plan

Decisions in interview.md. Pure code in `scripts/lib/herding.mjs`; I/O in `scripts/query.mjs`.

- AC1 `hitKind(detail)` and `monsterKills(events, { things, regionAt }, opts)`: per counted kill (no SKUL, no `id=-`)
  { tic, id, thing, type, spawn {x, y, region}, death {x, y, region}, moved, damage {direct, projectile, infight, other,
  total}, share {...}, blow {kind, source, inflictor} | null }. Damage capped at target_health; hits since the thing's
  previous death. `raycastSectorLocator(geo)` exported from `wad.mjs`.
- AC2 `killFights(kills, opts)`: gap clustering (> fightGap tics splits), fights with >= minFightKills kills, each
  { start, end, region, regions, kills }. `isStray(kill, opts)`: the four rules.
- AC3 `herding(events, ctx, opts)` -> { params, fights: [{ ..., strays }], strays, summary { kills, bigFights,
  inBigFights, strays, byBlow } }; `herdingAcross(results)` -> { regions, runs: [{ name, time, timeTics, strays, byRegion }] }.
- AC4 CLI `herding <run>` (text + --json); needs regions and map.json.
- AC5 CLI `herding --all [--things a,b]`.
- AC6 real data (integration: 189's trench cacos are strays; 239 kills both in the trench), docs, backlog, close BL14.
