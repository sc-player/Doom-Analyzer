# doom-run-analyzer

Tools for analyzing Doom speedrun demos (.lmp) recorded with dsda-doom.

## Layout
- `scripts/` — Node.js (ESM, no build step). Entry points: `demo.mjs` (triage | playback | trace), `prepare-map.mjs`, `category.mjs` (add | update), `query.mjs`, `regions.mjs`. Shared code in `scripts/lib/` (`demo.mjs` parsing, `dsda.mjs` runner, `wad/`)
- `sim/` — weapon simulator (BL16), engine knowledge independent of demos: `sim/lib/engine.mjs` (Doom II weapon damage and
  timing from p_pspr.c / info.c, Doom's rndtable, `simulate` / `summarize` / `runScenario`), scenario sets as data in
  `sim/scenarios/<set>.json` (monsters, group sizes, weapons with penalties), `node sim/run.mjs <set>` writes
  `output/sim/<set>.json` ({ vanilla, boom }) and `.html` (switch between them); RNG model per complevel: `complevelRng` (vanilla below 7: Doom II 2, Ultimate 3, Final 4; boom from 7: 9, 11, 21; m_random.c demo_compatibility); tests in `sim/test/` (run by `npm test`). Weapon facts are verified against the
  engine source with the user, one weapon at a time.
- `.claude/agents/` — subagent definitions for this workflow
- `.claude/skills/` — skills for this workflow
- `data/` — all analysis data: `data/<demo folder path>/` (e.g. `data/strg/strg04/`, the same path as the demo folder) holds
  `map/`, the map-level demo index (`index.csv`, `attempts.csv`, `runs/`, optional `intent.csv`) and one view folder per
  category (`<folder name><code>/`) (see `docs/data-layout.html`)
  - `data/wads.json` — tracked WAD registry: id -> footer -file set (+ aliases for renamed files),
    plus cosmetic PWADs. Add an entry when a new WAD shows up flagged in triage's wadFlag column.
    Ids are returned as written; file names match case-insensitively without extension.
    Each entry may carry the WAD's `complevel`; IWAD-only runs are plain entries keyed by id
    (`"doom": {"files": [], "complevel": 3}`). A demo's recorded complevel is its Boom/MBF header level,
    else its footer `-complevel`; triage's wadFlag notes `complevel N (<id>: M)` when it differs.
- `output/` — scratch output (not source)
- `docs/` — HTML docs, also published as private artifacts:
  - `docs/data-layout.html` — https://claude.ai/artifact/VnLRz1nCH8B8YCafSzq5sf
  - `docs/wad-analyzer-plan.html` — https://claude.ai/artifact/QvsBDeRsFLvDRMmNNEmKzD
  - `docs/test-plan.html` — https://claude.ai/artifact/M9jZM3pTDBVRi9jcMKyqzH
  - `docs/backlog.html` — https://claude.ai/artifact/WB9RmtgtKcL1oZQDDh7QXW (ids by section: BL analysis loop, BW watcher and launcher, BB breadth, BM maps and reports, BR reliability and tooling, e.g. BL6; done items before 2026-11-27 used B-nn)
  - `docs/analysis-flow.html` — https://claude.ai/artifact/GBMSzx152VA8gcrnMvUFkP (launcher → map prep → per-demo flow)
- `CHANGELOG.md` — every change, newest first (Keep a Changelog groups). Add an entry under
  `[Unreleased]` in the same commit as the change; when a backlog item is done, remove it from
  `docs/backlog.html` (republish) and reference its id in the changelog entry.
  When editing a doc, republish it to the same artifact. CLAUDE.md stays markdown.
- Reports are self-contained HTML (publishable as private artifacts), not markdown

## Environment
- dsda-doom source: `C:\Users\phili\source\repos\dsda-doom`
- dsda-doom exe, WADs and demos: `C:\Users\phili\source\repos\dsda-doom\build\Release`
  - WADs: `wads\`
  - Demos: `demos\<wad>\<wad><map>\<wad><map><category>-NNNNN.lmp`
    (category suffix: none = UV-Speed, `m` = UV-Max, `o` = NoMo, `os` = NoMo 100% secrets; `Success\` holds known finished runs)
- Windows. Python is NOT installed; Node 24 is (all tooling is Node).

## Pipeline
**Per map (once, before runs; cached in `data/<wad>/<wad><map#>/map/`, redo only if the WAD changes):**
0. Map prep (`node scripts/prepare-map.mjs`): parse geometry/things/line specials, resolve tag → sector
   effects, find teleport closets + their triggers, keys/secrets/exit, group sectors into regions
   (user names the key ones), render a base map image.
   Regions (BL5): `node scripts/regions.mjs <map path> [--no-runs]` (`scripts/lib/regions.mjs`, pure). Graph nodes are
   areas (the disjoint pieces of a sector). Only playable areas count: reachable from the start on foot or by a jump across
   a lower sector (gap links), plus areas runs entered. Regions are passability sections: cut at one-way passages, keyed
   doors and narrow openings (< 128, or < 15% of the smaller side's outline); stairs, plain doors and floor detail do not
   cut; small ledges join the neighbour nearest their height. Landmark seeds (start, keys, weapons, big items, secrets, S1
   switches, exit) name the section they are in. `data/<map path>/regions.json` (tracked) is created from the auto seeds,
   then it decides: names, own seeds by sector (to name a section), `exclude`, sector pins. Writes `map/region-map.json`
   (+ trigger table) and `map/regions.html` (filled by region). Map pictures: filled sections, thin walls, hidden walls
   dashed, no labels.

**Per demo (as each run comes in):**
1. Static triage (`node scripts/demo.mjs triage <folder> --filter ...`): header + tic count, discard runs too short to finish.
2. Headless playback (`node scripts/demo.mjs playback <folder> --min-tics N`, parallel `--jobs`): finished? real level time, K/I/S, category.
   Uses the analyzer's fork (submodule build, below); the user's exe only via `DRA_DSDA_EXE`.
   Each replay runs with its own `-config`/`-data`/`-save` in a temp work folder: replays must
   never write the user's dsda-doom folder (or next to any exe).
   Replays pass only `-iwad`/`-file`/`-deh`: dsda-doom itself applies the footer's `-complevel`, `-set` and
   gameplay flags on playback (`dsda/exdemo.c`), so passing them would change nothing (B-02).
3. Demo data (`node scripts/category.mjs add <demo...>` / `update <path>`, B-15 + BL11 + BL12): one routine over a
   list of demos (`scripts/lib/category-run.mjs` `processDemos`; pure logic in `scripts/lib/category.mjs`). Each demo
   belongs to its folder (the folder is the map; outside the demo dir: by its recorded WAD/map), skipped if already in the map's `index.csv` (SHA1), still being recorded
   or incomplete, else replayed once with the trace build → map-level `index.csv` (intended code + every category it
   satisfies, from dsda-doom's analysis flags), `runs/<m><ss.cc>_<file stem>/`, flat `attempts.csv`; then every
   category view of the map (`<map><code>/`: category.json, analysis/pb.json, analysis/progress.csv) is recomputed.
   Codes are DSDA letters; UV Speed has none and is implied. The file name is the identifier; the intended code is the
   letters after the map number (`?` if none), fixable in `intent.csv`. A new demo is a list of one; `update strg/strg04`
   = the .lmp files directly in that folder.
4. Analysis (BL6): `node scripts/query.mjs <map path> <command> [--cat <code>] [--json|--csv]` answers questions over a
   map's finished runs from their traces (`scripts/lib/timeline.mjs`, pure): milestones (keys, secrets, first activation
   of W1/S1/G1/WR/SR/GR lines keyed by tag, exit), `compare <a> [b]`, `sections` (PB/best/median, sum of best), `routes`,
   `bursts`, `pickups`, `sectors`, `regions` (time per region), `route <run>`, `routes --by regions` (named regions only
   unless `--all`), `deaths` (where attempts end, per region; needs attempts.csv end/death positions), `ammo <run>` (BL16: per region visit ammo held
   at entry/exit, spent, picked up, time and attacks per weapon; `scripts/lib/ammo.mjs`, pure, over `parseTrace` rows; generic
   keys clip/shell/misl/cell, labelled per WAD in text, e.g. STRG 40mm/.223); `compare --by regions` adds kills, damage taken
   and ammo spent per stretch. Computed on the fly; nothing stored. With
   `map/region-map.json` the output names regions. Attempts (BL8) come later.
   Herding (BL14, `scripts/lib/herding.mjs`, pure): `herding <run>` = big fights (6+ kills, gaps <= 3 s; lost souls and
   `id=-` kills ignored) and the herded strays each collected: killed away from a known spawn region (closet monsters
   never count), moved 256+, killing blow not the player's direct fire and under 50% of its damage direct (hit rows:
   direct = source and inflictor player, splash/projectile = player source, infight = monster source). `herding --all
   [--things 710,711]` = strays per run and fight region, fastest first, and when/where/how those things died. Thresholds:
   `HERDING_DEFAULTS`; decisions in `.tdd/bl14-herding/interview.md`. Death points find their sector by ray casting
   over `map.json` (`raycastSectorLocator`).
   Weapons (BL16 step 3, `scripts/lib/balance.mjs`): `weapons [<run>]` = each weapon measured from the traces (attacks, the
   ammo type it spends, ammo and tics per attack, damage per attack capped at the target's health, dps, damage per ammo and
   per ammo worth) and the monsters killed with health and suited weapons, each with a reason. Names, ammo worth and
   pairings: `DOOM2_BALANCE`, with the hand-written `data/<wad>/balance.json` over it (tracked; STRG: 9mm/shells/40mm/.223,
   worth by max ammo, dual-wield, grenade launcher, assault rifle, leichenfaust, drill).

## Trace build (submodule `dsda-doom/`)
Submodule of the user's fork https://github.com/sc-player/dsda-doom-trace-analyzer, branch
`run-trace`; remote `upstream` = kraflab/dsda-doom. Exe: `dsda-doom\build\Release\dsda-doom.exe`
(own build dir; the user's normal build in `repos\dsda-doom` is never touched).
Adds `-trace <file.csv>`: one row per tic plus event rows
(kill, pickup, line_cross/use/shoot, damage, hit, fire, death, secret, key, exit; `death` = the player's health reached 0,
with killer, inflictor and damage). Columns: `tic,type,x,y,z,angle,speed,sector,health,armor,weapon,kills,items,secrets,
fwd,side,turn,buttons,ammo_clip,ammo_shell,ammo_misl,ammo_cell,detail` (parse by header name; `detail` stays last,
`key=value;...`). `kill`: `thing;type;tx;ty;id` with `id` = the THINGS lump index (= `id` in `map/things.json`), `-` for
monsters spawned during play (BL13). `damage` = damage to the player; `hit` = damage to anything else (monsters,
barrels): `target;id;amount;source;inflictor;target_health` (health before the hit). `fire`: one per attack started in
`P_FireWeapon` (trigger pull or refire, not per bullet): `weapon` (readyweapon), `refire`; ammo columns are before the
shot's ammo is taken (BL16 step 1). Code: `prboom2/src/dsda/trace.c`. The fork's `analysis.txt` also prints `any_secrets`,
`any_counted_monsters`, `any_monsters` (BL1). After a trace build change: `node scripts/category.mjs update <path> --retrace`.

Build: `cmake --build build --config Release --target dsda-doom -- -m -v:minimal` (run from Bash;
PowerShell mangles the `-v:` flag).

Updating from upstream: in `dsda-doom/`: `git fetch upstream && git merge upstream/master`,
rebuild, re-verify sync (strg04m-00189 must still finish 6:10.17), `git push`, then commit the
new submodule pointer in this repo. Pinned to the user's recording build (c6fa4c30b) until then.

## Testing
Plan: `docs/test-plan.html`. Built in B-01 (`.tdd/b01-test-harness/`).
- Runner: Node's built-in `node:test` + `node:assert/strict`. No test dependencies.
- Commands: `npm test` (unit, ~2 s), `npm run test:integration` (real files, ~2 s), `npm run test:all`,
  `npm run test:slow` (opt-in: replays the 67 demos in `test/fixtures/strg04m-playback-baseline.csv`,
  ~15 s; on a mismatch it writes `output/test-slow/strg04m-playback.csv` to copy over the baseline if
  intended), `npm run coverage` (unit tier, report only). Single file: `node --test test/unit/demo.test.mjs`.
- Layout: `test/unit/**/*.test.mjs` mirrors `scripts/lib/` (e.g. `test/unit/wad/dehacked.test.mjs`);
  `test/integration/*.test.mjs`; `test/slow/`; builders in `test/helpers/` (sandbox, fake dsda-doom,
  demo/WAD builders, `engine-src.mjs`, `paths.mjs`); small text samples in `test/fixtures/`.
- Replaying tests use the fork only and refuse an exe inside the user's dsda-doom folder; they check
  that the user's `dsda-doom.cfg` and `dsda_doom_data` are unchanged afterwards.
- Unit tests build demos/WADs in memory with the helpers. They never read the user's demo folder,
  `data/` (except the tracked `data/wads.json`), or real WADs; reading the dsda-doom submodule source (`info.c`, `p_mobj.h`) is allowed.
- Integration tests use real files (dsda-doom exe, STRG.wad, strg04m demos) and must skip with a
  clear message when a file is missing (`test/helpers/paths.mjs`). Known answers:
  strg04m-00189 = 6:10.17, K 224/224, I 43/114, S 3/3, UV Max (13,331 tics statically; trace 12,956
  tic rows, 3,007 events: 579 + 1,691 hit + 737 fire). The strg04m folder grows, so tests use fixed demo lists, never a folder total.
  A change to prepare-map output means regenerating `data/strg/strg04/map` (the trace test compares it).
- Demos whose footer names a renamed WAD (`sod.wad`, `MSCP.wad`, `mscp.wad`: the user renamed
  SODfinal.wad / MSCP_v1a.wad) are identified through aliases in `data/wads.json`, but stay excluded
  from integration tests and analysis (DSDA verifiers match runs by WAD file name; backlog BB4).
- Name tests after behaviour (`parseDemo stops at the end marker`). Bug tests are named
  `regression: <what broke>`.
- Parsing stays pure (buffer/text in, data out) so it can be unit-tested; keep I/O thin.

## Development workflow
- New features: `/tdd` (user-level skill). Interview → feature plan → per AC: test plan → RED →
  code plan → GREEN → refactor, approval at each step. State in `.tdd/<slug>/state.json`.
  `/tdd next` or `/tdd <id>` (e.g. `/tdd BL6`) starts from the backlog (`docs/backlog.html`): the item's chip becomes
  `<span class="chip progress">In progress</span>` with a link to its `.tdd/` folder (republish);
  when done the item is removed from the backlog and its id cited in `CHANGELOG.md`; follow-ups
  are proposed as new items with the section prefix (BL, BW, BB, BM, BR).
- Bugs: `/regression <bug>`. Failing test first, then fix. Log in `.tdd/regressions.json`.
- `.tdd/` is committed: it records how each feature was built.

Current focus: STRG MAP04 UV-Max (`demos\strg\strg04\strg04m-*.lmp`). Map data in `data/strg/strg04/` (all
categories, ~920 demos; views strg04, strg04m, strg04o, strg04os); refresh with `node scripts/category.mjs update strg/strg04`.
