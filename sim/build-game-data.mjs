// Game data generator: engine facts and exact distributions from the dsda-doom submodule source into
// data/game/<source>/ (weapons.json, monsters.json, damage.json, kills.json). Only doom2 (the base values) for now; a WAD's
// folder will hold what its DEHACKED changes.
//   node sim/build-game-data.mjs [doom2] [--out <dir>]   (default dir: the config's gameDir, data/game)
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { buildGameData } from './lib/gamedata.mjs';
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
  const source = positionals[0] ?? 'doom2';
  if (source !== 'doom2') { console.error(`unknown source: ${source} (only doom2 so far)`); process.exit(1); }
  const dir = join(o.out ?? getConfig().gameDir, source);
  mkdirSync(dir, { recursive: true });
  const g = buildGameData();
  for (const [name, data] of Object.entries(g)) {
    const body = { about: ABOUT[name], ...data };
    writeFileSync(join(dir, `${name}.json`), JSON.stringify(body, null, 1) + '\n');
  }
  console.log(`wrote ${Object.keys(g).map(n => `${n}.json`).join(', ')} to ${dir}`);
}
