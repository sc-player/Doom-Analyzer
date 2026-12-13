# Interview: BL22 Query commands grouped by data type

## From the backlog
BL22 (user, 2026-12-13): organize `query.mjs` by what the data is, so it's clear whose data a command reads. Data-flow graph:
https://claude.ai/artifact/YGBTsH3kgKhWdtAjj112dT (groups as nodes; inputs: the WAD and the demos).

## Confirmed
- Syntax: `query.mjs <map> <group> <command> [args] [--cat c] [--owner p] [--json|--csv]`. Four groups.
- **map** (the map's own data; `--owner` filters): `runs`, `attempts` rows (the "no kept trace" list), `deaths` (a full analysis of
  deaths by region, read from attempts.csv), `regions` (the region listing, no PB needed), `brief` (the map as a briefing: regions,
  groups, keys, milestones, notes), `weapons` (game data and balance only: ammo caps and worths, engine numbers, monster health,
  advice, notes; new, reads no runs).
- **routes** (the shared catalogue, fights.json): `routes`, `routes --match <run>`, `routes --by regions`, `fights --propose [<run>]`,
  `--write`, `--route`.
- **stats** (one owner's statistics; `--owner` defaults to you; needs a PB where it needs one today): `brief` (a category's numbers),
  `sections`, `bursts`, `weapons` (measured, all runs), `herding` (all runs), `groups` (all runs), `regions` (time per region: PB, best,
  median), `fights` (the PB view), `fights --build|--describe`, `attempts` (per-fight counts).
- **run** (one run, a run knows its owner, no player option): `milestones`, `compare [--by]`, `pickups`, `sectors`, `route`, `ammo`,
  `outline`, `weapons <run>`, `herding <run>`, `groups <run>`.
- The old flat commands are removed (no aliases); tests, docs, `scripts/CLAUDE.md`, usage text and `workflow.md` move in the same
  change. Text and JSON output of every command unchanged, except the commands that split (below).
- Splits of mixed commands: `brief` (map part and statistics part: the JSON already has `map` and `cat`), `regions` (listing vs times),
  `fights` (catalogue vs PB view vs build), `weapons` (game data vs measured; measured keeps its engine columns and advice).
- Commit after each finished AC. Faster pace: docs and tests without asking, plans still approved.

## Out of scope
- New cross commands (BL25), the audit (BL24), the routes listing from the catalogue (BL23), nested player folders.

## Open
- None. The mandatory last question was asked; the user's answer was to start.
