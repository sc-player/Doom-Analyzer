# BL22 AC4 code plan: the map group

All in `scripts/query.mjs`.
1. `GROUPS.map = { runs: 'runs', deaths: 'deaths', attempts: 'map-attempts' }` (the flat `attempts` keeps the case `attempts`).
2. `LEGACY_FLAT` loses `runs` and `deaths`; the flat forms now hit MOVED (`map runs`, `map deaths`).
3. New case `map-attempts`: rows of the owner's attempts.csv (`attemptsFile(o.owner)`) with `intended === --cat`; `file` qualified
   by owner; `trace` = the kept trace file exists (same path test as the loader). Text: file, endTime, cause, killer, trace yes/no.
   JSON `{ attempts: [...] }`. No rows: note (`no attempts file ...` / `no attempts in category`), exit 0.
4. The `hasRuns` guard is skipped for `map-attempts` (it needs no finished runs).
5. `--owner` name check for the map group (the flat check only ran for flat commands); OWNER_COMMANDS drops runs/deaths.
6. Usage text lists the map group.
