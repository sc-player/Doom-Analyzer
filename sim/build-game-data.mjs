// Game data generator: engine facts and exact distributions from the dsda-doom submodule source into
// data/game/<source>/ (weapons.json, monsters.json, damage.json, kills.json). Only doom2 (the base values) for now; a WAD's
// folder holds what its DEHACKED changes.
//   node sim/build-game-data.mjs [doom2 | <wad>] [--out <dir>]   (default dir: the config's gameDir, data/game)
// <wad>: a registered WAD with a prepared map (data/runs/<wad>/wad.json); its PWADs' DEHACKED lumps are applied in load
// order to the engine model, and the whole set is rebuilt from it into data/game/<wad>/.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { buildGameData, readEngine, patchEngine } from './lib/gamedata.mjs';
import { readWad } from '../scripts/lib/wad/wad.mjs';
import { getConfig } from '../scripts/lib/config.mjs';

const ABOUT = {
  weapons: 'weapon timing from the engine frames (tics): hits = tics from the trigger to each damaging action; heldCycle = tics per attack '
    + 'while the trigger is held (A_ReFire starts the next attack at once); releasedCycle = tics until ready again when released (the '
    + 'A_ReFire frame plays out); ammoPerAttack from P_SubtractAmmo; switch = lower + raise tics; bfg.spray: tics from the ball touching to the tracers, tracer count, fan and range.',
  monsters: 'monster facts from the mobj table: health, painchance (of 256), speed (units per A_Chase step), size; painTics = pain '
    + 'frames until the monster chases again; melee/missile = attack frames (actions with the tic they run), total tics, first attack action.',
  damage: 'damage per attack, exact. rocket: contact is the roll only; splashOnTarget gives the splash on the rocket\x27s own target per monster (head-on and averaged over 0-45 degrees, see rocketSplash); bfg: ball (contact), one tracer, and 40 tracers in one spray (vanilla: a walk through the table, 17 entries per tracer). rocket neighbours: splash on anything else near the blast per monster and the player (128 - gap, gap = larger of x, y distance minus radius; needs sight, ignores height): reach, a table by distance (axis, diagonal), average splash within a packing distance, and the distance inside which the splash alone kills (100 health for the player, no armour). vanilla (complevel below 7): rolls from the engine\'s rndtable; one blast\'s pellets walk it with '
    + 'stride 8 (shotgun) / 10 (SSG). boom (7 and up): every roll an independent uniform byte.',
  kills: 'attacks to kill from full health, exact, every attack hits: first = fewest attacks, p = probabilities of first, first+1, ...; '
    + 'mean. Per RNG model, weapon, monster (counted monsters and the lost soul). rocket: contact + splash on the target, averaged over approach angles; meanHeadOn is the datadump\x27s head-on model. bfg: full shots (ball + 40 tracers on the one target), balls only, tracers drawn independently (the datadump\x27s columns), and byDistance: tracers on the target from the player\x27s distance (how wide it looks, averaged over view angles) and the chance one shot kills with and without the ball.',
};

if (process.argv[1]?.replace(/\\/g, '/').endsWith('sim/build-game-data.mjs')) {
  const { values: o, positionals } = parseArgs({ allowPositionals: true, options: { out: { type: 'string' } } });
  const source = (positionals[0] ?? 'doom2').toLowerCase();
  const dir = join(o.out ?? getConfig().gameDir, source);
  try {
    if (source === 'doom2') write(dir, buildGameData());
    else {
      // a WAD: its DEHACKED on top of the engine (Doom II) model; without DEHACKED its game data is doom2's
      const patches = wadDehacked(source);
      if (!patches.length) { console.log(`${source} has no DEHACKED: it uses data/game/doom2`); process.exit(0); }
      let eng = readEngine();
      for (const p of patches) eng = patchEngine(eng, p.text);
      write(dir, buildGameData(eng), { dehacked: patches.map(p => p.from) });
    }
  } catch (e) { console.error(e.message); process.exit(1); }
}

// A WAD's DEHACKED patches in load order: every PWAD's DEHACKED lump (data/runs/<wad>/wad.json from map prep; a PWAD is
// looked for at its recorded path, then data/runs/<wad>/wads/, then the WAD directory). -> [{ from, text }]
export function wadDehacked(wad) {
  const { runsDir, wadDir } = getConfig();
  const manifest = join(runsDir, wad, 'wad.json');
  if (!existsSync(manifest)) throw new Error(`no ${manifest}: prepare a map of ${wad} first (node scripts/prepare-map.mjs)`);
  const m = JSON.parse(readFileSync(manifest, 'utf8'));
  const out = [];
  for (const p of m.pwads ?? []) {
    const path = [p.path, join(runsDir, wad, 'wads', p.file), join(wadDir, p.file)].find(x => x && existsSync(x));
    if (!path) throw new Error(`${wad}: cannot find ${p.file}`);
    const w = readWad(path), lump = w.find('DEHACKED');
    if (lump) out.push({ from: `${p.file}:DEHACKED`, text: w.text(lump) });
  }
  return out;
}

function write(dir, g, extra = {}) {
  mkdirSync(dir, { recursive: true });
  for (const [name, data] of Object.entries(g)) {
    const body = { about: ABOUT[name], ...extra, ...data };
    writeFileSync(join(dir, `${name}.json`), JSON.stringify(body, null, 1) + '\n');
  }
  console.log(`wrote ${Object.keys(g).map(n => `${n}.json`).join(', ')} to ${dir}`);
}
