# BL6 — Run timelines and comparison infrastructure

Goal (user, 2026-11-29): not a fixed report but infrastructure to answer questions:
(a) where the PB can save time, (b) whether a different section configuration (route) saves time, judged on the
differing sections only, (c) notable non-PB runs to learn from (fast kill groups, skipped items, ...).

Inputs: finished runs' `runs/<run>/trace.csv` + `map/lines.json`. Computed on the fly; nothing new stored.
Out of scope: attempts (BL8), named regions (BL5), automatic report generation, processDemos hook.

- AC1 `timeline(traceText)` (scripts/lib/timeline.mjs, pure): sector visits (enter/leave tic), first entry per sector,
  normalized events (kill, pickup, key, secret, line_*, damage, death, exit) with tic, sector, x, y, detail.
- AC2 `milestones(timeline, lines)`: key pickups (`key:<colour>`), secrets (`secret:<sector>`), first activation of each
  line whose trigger is W1/S1/G1/WR/SR/GR incl. Boom generalized (`line:<id>`; DR/D1 and '-' excluded), exit. Ordered by tic,
  each with a readable label.
- AC3 `compareRuns(a, b)`: LCS alignment of milestone ids -> segments between shared anchors: `same` (durations, delta)
  or `route` (each run's own milestones + duration); cumulative delta.
- AC4 `sectionTable(runs, pb)`: anchors shared by runs, per-run section times, PB / best / median, best holder,
  sum of best.
- AC5 `routeGroups(runs)`: runs grouped by milestone order; differing blocks with each variant's time (shared trimmed).
- AC6 notable: `killBursts(runs, n)` fastest n kills per sector across runs; `pickupDiff(run, pb)` items one takes and the
  other skips, with the surrounding section times.
- AC7 CLI `node scripts/query.mjs <map path> <code> <command>`: runs, milestones, compare, sections, routes, bursts,
  pickups, sectors (--from/--to milestones); text tables, --csv / --json.
- AC8 real data: integration test on strg04m traces; answer "where 189 loses 13.5 s to 239 (secret 2 -> blue key)";
  docs (CLAUDE.md, CHANGELOG, backlog: remove BL6).
