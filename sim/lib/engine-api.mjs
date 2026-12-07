// The simulator's engine API (user, 2026-12-06): the one file scripts/ may import from sim/. The simulator has two jobs:
// set up each WAD's base data (sim/build-game-data.mjs -> data/game/<wad>/, which scripts read as data) and answer
// engine questions that depend on the case and cannot be precomputed (attacks to kill a monster at part health, ...).
// Everything here is a pure function: game data and the case in, numbers out; no files, no process. Add an export only
// when the analysis needs it; the rest of sim/lib stays internal. Other consumers get their own *-api.mjs.
//   killDistribution(dmg, health, opts) -> { first, p, mean }: attacks to kill `health` with per-attack damage
//                                          rolls `dmg` ([[damage, probability], ...]), every attack hitting
export { killDistribution } from './gamedata.mjs';
