import { describe, test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { getConfig } from '../../scripts/lib/config.mjs';

// DEHACKED game data (user, 2026-12-04): `node sim/build-game-data.mjs strg` applies STRG.wad's DEHACKED to the engine
// model and writes data/game/strg. The check is what the STRG traces measured (query weapons, 2026-12-01): shotgun 32
// tics per attack, dual-wield (the chaingun slot) 5, SSG 51, grenade launcher (the rocket slot) 35; the 40mm grenade is
// MT_ROCKET at speed 30, radius 12, 50-400 on contact; ammo caps 180 / 36 / 160 / 18 (12 bullets and 2 shells a pickup);
// the leichenfaust (BFG slot) fires 40mm, 6 a shot. Skips without STRG.wad.
const CLI = fileURLToPath(new URL('../../sim/build-game-data.mjs', import.meta.url));
const { runsDir } = getConfig();
const STRG = join(runsDir, 'strg', 'wads', 'STRG.wad');

describe('game data for a WAD with DEHACKED (STRG)', () => {
  const out = mkdtempSync(join(tmpdir(), 'dra-gamewad-'));
  after(() => rmSync(out, { recursive: true, force: true }));
  let ran = null;
  const run = () => (ran ??= spawnSync(process.execPath, [CLI, 'strg', '--out', out], { encoding: 'utf8', timeout: 600000 }));
  const read = f => JSON.parse(readFileSync(join(out, 'strg', f), 'utf8'));

  test('writes weapons, monsters, damage and kills for strg, naming the DEHACKED it applied', (t) => {
    if (!existsSync(STRG)) return t.skip(`missing ${STRG}`);
    const r = run();
    assert.equal(r.status, 0, r.stderr);
    assert.ok(['weapons', 'monsters', 'damage', 'kills'].every(f => existsSync(join(out, 'strg', `${f}.json`))));
    assert.deepEqual(read('weapons.json').dehacked, ['STRG.wad:DEHACKED']);
  });

  test('weapon cycles match the traces: shotgun 32, dual-wield 5, SSG 51, grenade launcher 35', (t) => {
    if (!existsSync(STRG)) return t.skip(`missing ${STRG}`);
    run();
    const w = read('weapons.json').weapons;
    assert.deepEqual([w.shotgun.heldCycle, w.chaingun.heldCycle, w.ssg.heldCycle, w.rocket.heldCycle], [32, 5, 51, 35]);
  });

  test('the 40mm grenade: speed 30, radius 12, 50-400 on contact', (t) => {
    if (!existsSync(STRG)) return t.skip(`missing ${STRG}`);
    run();
    const p = read('weapons.json').weapons.rocket.projectile;
    assert.deepEqual([p.speed, p.radius, p.damage], [30, 12, 50]);
    const c = read('damage.json').vanilla.rocket.contact;
    assert.deepEqual([c.min, c.max], [50, 400]);
  });

  test('ammo caps and pickups, and the leichenfaust firing 40mm (6 a shot)', (t) => {
    if (!existsSync(STRG)) return t.skip(`missing ${STRG}`);
    run();
    const g = read('weapons.json');
    assert.deepEqual([g.ammo.clip, g.ammo.shell, g.ammo.cell.max, g.ammo.misl.max], [{ max: 180, perClip: 12 }, { max: 36, perClip: 2 }, 160, 18]);
    assert.deepEqual([g.weapons.bfg.ammo, g.weapons.bfg.ammoPerAttack], ['misl', 6]);
  });
});
