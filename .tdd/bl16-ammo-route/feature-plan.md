# BL16 step 2 — ammo across the route

Decided 2026-11-30 (cowboy mode; see interview.md).
- AC1 `scripts/lib/ammo.mjs` (pure): `ammoStretch(rows, start, end)` -> { entry, exit, spent, pickedUp, fires, weaponTics }
  (ammo objects keyed clip/shell/misl/cell; fires and weaponTics keyed by weapon number); `ammoByVisit(rows, visits)`
  -> { visits: [{ ...visit, end, ...stretch }], total }; `ammoLabels(wad)`, `WEAPON_NAMES`.
- AC2 query CLI `ammo <run> [--json]`: per visit table and run totals.
- AC3 `compare <a> <b> --by regions`: ammo spent per stretch for both runs (text + --json).
- AC4 real data (189, 239): integration check (ammo balances; red key lower switch fight), docs, backlog BL16 step 2
  marked done, CHANGELOG.
