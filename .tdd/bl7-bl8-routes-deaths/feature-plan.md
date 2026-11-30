# BL7 + BL8 — routes by region, deaths and resets per region

Agreed 2026-11-29 (fast mode).
- AC1 attempts.csv gains endX, endY (position on the last tic row) and deathX, deathY (position on the death row);
  attemptSummary returns them.
- AC2 regionRoute(regionByTic, tics): a run's regions in entry order. A region's entry is its first visit of 18+ tics
  (0.5 s); a region only ever visited briefly keeps its brief first visit. -> [{ region, enter, tics }]
- AC3 region route groups: runs grouped by region route; per group the runs, best time and sum of best (milestone
  sections of the group's runs); differing blocks with each variant's time (routeGroups over region entries).
- AC4 deathsByRegion(attempts, regionAt): per region attempts ending there (deaths, resets), top killers, median end time;
  ranked by attempts ended.
- AC5 query CLI: `routes --by regions`, `route <run>`, `deaths` (attempts of --cat's intended code).
- AC6 retrace strg04 (positions), real-data checks, docs; close BL7 + BL8.
