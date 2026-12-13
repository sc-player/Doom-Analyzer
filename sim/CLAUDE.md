# Commands in sim/

The weapon simulator and game data (BL16): engine knowledge independent of demos. Read a command's section before
running it. Rules marked with a date were settled with the user; add new ones under their command in the same commit.

Engine model: `sim/lib/engine.mjs` (Doom II weapon damage and timing from p_pspr.c / info.c, Doom's rndtable,
`simulate` / `summarize` / `runScenario`). RNG model per complevel: `complevelRng` (vanilla below 7: Doom II 2, Ultimate 3,
Final 4; boom from 7: 9, 11, 21; m_random.c demo_compatibility). Tests in `sim/test/` (run by `npm test`).

Engine API (user, 2026-12-06): `sim/lib/engine-api.mjs` is the only file `scripts/` imports from `sim/`: pure functions
(game data and the case in, numbers out; no files, no process) for engine questions the analysis asks case by case, such
as `killDistribution` (attacks to kill a monster at part health). Export something there only when the analysis needs
it; everything else in `sim/lib` stays internal. What can be precomputed goes into `data/game/<wad>/` instead. Another
consumer later gets its own `*-api.mjs`.

Rules for everything here:
- Weapon facts are checked against the engine source (p_pspr.c, info.c, m_random.c) with the user, one weapon at a time
  (2026-11-30); nothing is written from general knowledge. Reference: `sim/reference/kill-chances.json`.
- Monster notes in `data/game/doom2/behaviour.json` are hand-written (the generator never touches it): the user's
  speedrunning notes per monster and engine rules, each checked against the source.

## run.mjs: scenarios
`node sim/run.mjs <set>` runs `sim/scenarios/<set>.json` (monsters, group sizes, weapons with penalties) and writes
`output/sim/<set>.json` ({ vanilla, boom }) and `.html` (switch between them).

## build-game-data.mjs: game data
`node sim/build-game-data.mjs` (`sim/lib/gamedata.mjs`) writes `data/game/doom2/` (tracked): weapons.json (frame timing:
hit tics, held / released cycle, ammo per attack, pellets, switch 16+16), monsters.json (health, pain chance, speed, size,
pain tics, chase step, attack frames), damage.json and kills.json (exact distributions per RNG model, weapon, monster;
every attack hits). Read from the submodule source; rockets include the splash on their target (`rocketSplash`) and on
neighbours; the BFG has the ball, the tracer walk, full shots and a by-distance table.
`node sim/build-game-data.mjs <wad>` (after map prep wrote `data/runs/<wad>/wad.json`) applies the WAD's DEHACKED lumps
(`patchEngine`: frames, actions via Pointer / BEX [CODEPTR], things, weapons, ammo caps, BFG cells) and writes
`data/game/<wad>/` (tracked); a WAD without DEHACKED uses `data/game/doom2`. Check the result against weapons measured
from the traces (`query.mjs <map> stats weapons`; STRG's cycles 32/5/51/35 match).

## explosions.mjs: rockets in traces
`node sim/explosions.mjs <trace.csv...> [--json]`: what the player's rockets did (rocket layer 3, Doom II defaults; things
sized from data/game/doom2/monsters.json plus barrels). The reader itself is trace analysis, so it lives in
`scripts/lib/explosions.mjs` (moved 2026-12-06 under the engine API rule); `outline --weapons` uses it per fight.
