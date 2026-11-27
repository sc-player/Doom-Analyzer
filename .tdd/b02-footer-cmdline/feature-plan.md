# WAD complevel in the registry (B-02, rescoped) — feature plan

Source: `interview.md` (confirmed 2026-11-27; rescoped after feature planning the same day, see its last section).

## Summary
`data/wads.json` entries get an optional `complevel`. IWAD-only runs use plain entries keyed by the id
`identifyWad` returns (`"doom": { "files": [], "complevel": 3 }`). The registry is seeded from the most common
`-complevel` recorded in the user's demo footers per id. Triage's `wadFlag` notes a demo whose footer
`-complevel` differs from its WAD's. Replays don't change: dsda-doom already applies the footer's options on
playback, and CLAUDE.md will say so.

## Background
dsda-doom's `dsda/exdemo.c` (`DemoEx_GetParams`, ~lines 148–210) applies the footer's `-complevel`, every `-set`,
`-fast`/`-respawn`/`-nomonsters`, `-solo-net`, `-coop_spawns`, `-chain_episodes`, `-emulate` and `-spechit` on
playback, unless the command line gives them. The runner never passes them, so the footer always wins.

## Seed data: footer scan (read-only, 2026-11-27)
All `.lmp` under `demos\`: 59,277 demos, 22,505 with a readable footer CMDLINE, grouped by the id `identifyWad`
returns with the current `data/wads.json`. "none" = footer without `-complevel`.

| id | recorded `-complevel` counts | header format | proposed `complevel` |
|---|---|---|---|
| strg | 2: 4,021 | vanilla | 2 |
| doom (IWAD only, new entry) | 3: 2,021 · 2: 1 | vanilla | 3 |
| scythe2 | 2: 1,924 | vanilla | 2 |
| scythe | 2: 682 | vanilla | 2 |
| hr | 2: 370 | vanilla | 2 |
| doom2 (IWAD only, new entry) | 2: 297 | vanilla | 2 |
| av | 2: 36 | vanilla | 2 |
| btsx_e1 | 2: 10 | vanilla | 2 |
| plutonia (existing entry, used as IWAD) | 4: 8 | vanilla | 4 |
| lor | 2: 3 | vanilla | 2 |
| sunlust | none: 2,079 · 2: 1 (the one vanilla-format demo) | boom/mbf 2,079, vanilla 1 | 2 by the rule (see Open question 1) |
| mscp | none: 3,966 | boom/mbf | — |
| haste | none: 1,783 | boom/mbf | — |
| sodfinal | none: 1,297 | boom/mbf | — |
| 10x10 | none: 1,146 | boom/mbf | — |
| holyhell | none: 1,136 | boom/mbf | — |
| nosp2 | none: 542 | boom/mbf | — |
| dv | none: 306 | boom/mbf | — |
| eviternity | none: 158 | boom/mbf | — |
| aaliens | none: 146 | boom/mbf | — |
| dv2 | none: 140 | boom/mbf | — |
| sms | none: 121 | boom/mbf | — |
| wormwood4 | none: 121 | boom/mbf | — |
| valiant | none: 97 | boom/mbf | — |
| sunder | none: 38 | boom/mbf | — |
| 20x6 | none: 25 | boom/mbf | — |
| gd | none: 23 | boom/mbf | — |
| capybara | none: 7 | boom/mbf | — |

Once seeded, the one `doom` demo with `-complevel 2` becomes the first real mismatch note.

## Acceptance criteria
Built in order. Each depends only on earlier ones.

### AC1 — Registry entries accept an optional complevel
- **Given** registry JSON with `"strg": { "files": ["strg.wad"], "complevel": 2 }` and an entry without `complevel`
- **When** `loadRegistry` reads it
- **Then** a lookup by id (proposed `wadComplevel(registry, id)`) returns 2 for `strg` and `null` for the entry
  without one or an unknown id. A complevel that is not a non-negative integer (`"2"`, `2.5`, `-1`) is an error
  naming the id. Existing registries load unchanged.
- Tier: unit (`test/unit/wads-registry.test.mjs`)
- Touches: `scripts/lib/wads-registry.mjs`
- Depends on: —

### AC2 — IWAD-only ids carry a complevel through plain entries keyed by id
- **Given** a registry with `"doom": { "files": [], "complevel": 3 }` and `"plutonia": { "files": ["plutonia.wad"], "complevel": 4 }`
- **When** demos with footer `-iwad "doom.wad"` (no `-file`) and `-iwad "plutonia.wad"` (no `-file`) are
  identified, and their ids looked up
- **Then** `identifyWad` returns `doom` and `plutonia`, both known, as today. `wadComplevel` gives 3 and 4.
  An entry with `files: []` never matches a PWAD set, and a demo with `-file plutonia.wad` still maps to `plutonia`.
- Tier: unit
- Touches: `scripts/lib/wads-registry.mjs` (perhaps only tests, if empty `files` already loads)
- Depends on: AC1

### AC3 — data/wads.json seeded with WAD complevels
- **Given** the footer scan above (most common recorded `-complevel` per id, values confirmed by the user)
- **When** `data/wads.json` gets `complevel` on the listed entries and new `doom`/`doom2` entries with `files: []`
- **Then** the committed registry loads, and a unit test on it checks: strg 2, doom 3, doom2 2, scythe 2,
  scythe2 2, hr 2, av 2, btsx_e1 2, lor 2, plutonia 4, and no complevel for a Boom/MBF WAD such as haste.
  The existing "maps the user's real WAD sets" test still passes.
- Tier: unit (`test/unit/wads-registry.test.mjs`, committed `data/wads.json`)
- Touches: `data/wads.json`, `test/unit/wads-registry.test.mjs`
- Depends on: AC2

### AC4 — Triage notes a footer complevel that differs from the WAD's
- **Given** a sandbox registry where `doom` has complevel 3, and demos with footers `-iwad doom.wad -complevel 2`,
  `-iwad doom.wad -complevel 3` and `-iwad doom.wad` (none)
- **When** `node scripts/demo.mjs triage <folder> --csv out.csv` runs
- **Then** only the first row's `wadFlag` is `complevel 2 (doom: 3)`. The others stay `''`. A WAD with no
  registry complevel never gets the note.
- Tier: unit (`test/unit/demo-cli.test.mjs`)
- Touches: `scripts/demo.mjs` (`triageOne`, `wadFlag`), `scripts/lib/wads-registry.mjs`
- Depends on: AC1

### AC5 — Mismatch and unknown notes combine
- **Given** a demo for a registered WAD with a mismatched footer complevel plus an extra PWAD that is not
  registered and can't be inspected (so the row is also `unknown`)
- **When** triage runs
- **Then** `wadFlag` holds both notes joined with `; `: the existing `unknown…` text first and unchanged, then
  `complevel N (<id>: M)`. A row whose id has no registry complevel gets only the unknown note.
- Tier: unit
- Touches: `scripts/demo.mjs`
- Depends on: AC4

### AC6 — CLAUDE.md documents complevel and footer handling
- **Given** the finished feature
- **When** CLAUDE.md is updated
- **Then** the `data/wads.json` bullet mentions the optional `complevel` (IWAD-only runs as plain entries
  keyed by id, e.g. `doom`) and the triage mismatch note. The Pipeline playback step states that dsda-doom applies
  the footer's `-complevel`, `-set` and gameplay flags on playback (`dsda/exdemo.c` `DemoEx_GetParams`), so
  replays pass only `-iwad`/`-file`/`-deh` and should not pass them.
- Tier: doc (no test)
- Touches: `CLAUDE.md`
- Depends on: AC5

## Out of scope
- Footer option pass-through, extras column, complevel fallback, real-replay checks, the full Success replay
  (dropped in the rescope: replays don't change).
- Why kditd E1M2-0150/0155 and tsoh E1M1-0146-2 don't finish: new backlog item at close.
- Renamed WADs (B-05), timeouts (B-04), MBF21 footers (B-08). The 36,772 demos without a readable footer get no mismatch check.

## Risks
- Under the "most common recorded" rule, sunlust's single vanilla demo would give a Boom/MBF WAD complevel 2 →
  the user decides (Open question 1).
- New `doom`/`doom2` entries with `files: []` might trip the owner/duplicate checks or match oddly → AC2 tests it.
- `wadFlag` is free text that people and maybe scripts read → keep the existing `unknown…` text unchanged and only append.

## Open questions
1. sunlust: 2,079 Boom/MBF demos have no `-complevel`, and one vanilla-format demo recorded `-complevel 2`. Under
   the "most common recorded" rule sunlust gets 2. Should it get no complevel instead (seed only when most of the
   id's footers record one)?
2. Should the triage console summary also print a count of mismatched demos, or is the CSV column enough?

## Decisions at approval (user, 2026-11-27: "1. B 2. Yes. Approved.")
1. A demo's recorded complevel = the footer `-complevel`, else (Boom/MBF formats) the level its header implies, per
   g_game.c G_ReadDemoHeader: v200/201 → boom_compatibility_compatibility (or boom_201), v202 → boom_202 (compat
   byte 0) / boom_compatibility_compatibility (byte 1), v203 'M' signature → mbf, 'B' → lxdoom_1. Check the enum
   values (7/8/9/10/11) in the engine headers. Vanilla demos without -complevel have none (engine infers from IWAD).
   - AC3 seeds every id from its most common recorded complevel under this rule (sunlust etc. get their header value).
   - AC4 compares this recorded complevel with the WAD's.
2. Triage's console summary also prints the number of complevel-mismatched demos.
