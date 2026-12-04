// Explosion reader (rocket layer 3, user 2026-12-04): Doom II rockets from trace hit rows only. One explosion = the player's
// MISL hits on one tic; the contact hit is the target's first row if it is a multiple of 20 up to 160 and a splash row
// follows for it or it died from it; every other row is splash, and splash s gives the gap 128 - s (distance from the blast
// = gap + radius, larger of x and y).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { readExplosions, summarizeExplosions } from '../lib/explosions.mjs';

const RADIUS = { TROO: 20, SARG: 30, HEAD: 31, BAR1: 10 };
const hit = (tic, target, id, amount, health, extra = {}) =>
  ({ tic, type: 'hit', target, id: String(id), amount, targetHealth: health, source: 'player', inflictor: 'MISL', ...extra });

describe('readExplosions', () => {
  test('a direct hit: contact then splash on the target, splash on two neighbours, gaps from the splash', () => {
    const rows = [
      hit(100, 'SARG', 1, 80, 150), hit(100, 'SARG', 1, 117, 70),   // contact 80, then splash 117 (kills: 70 left)
      hit(100, 'TROO', 2, 60, 60), hit(100, 'TROO', 3, 30, 60),     // neighbours
      { tic: 100, type: 'kill', id: '1' }, { tic: 100, type: 'kill', id: '2' },
    ];
    const [e] = readExplosions(rows, s => RADIUS[s]);
    assert.deepEqual(e.contact, { id: '1', target: 'SARG', amount: 80 });
    assert.deepEqual(e.caught.map(c => [c.id, c.splash, c.gap, c.distance, c.killed]), [
      ['1', 117, 11, 41, true], ['2', 60, 68, 88, true], ['3', 30, 98, 118, false]]);
    assert.equal(e.kills, 2);
    assert.equal(e.damage, 80 + 117 + 60 + 30);
    assert.equal(e.overkill, (80 + 117 - 150) + 0);                    // damage past the target's health
  });

  test('a rocket that hits a wall: splash only, no contact', () => {
    const [e] = readExplosions([hit(200, 'TROO', 5, 40, 60), hit(200, 'TROO', 6, 100, 60), { tic: 200, type: 'kill', id: '6' }], s => RADIUS[s]);
    assert.equal(e.contact, null);
    assert.equal(e.caught.length, 2);
  });

  test('a contact hit that kills outright has no splash row; other sources and inflictors are ignored', () => {
    const rows = [hit(300, 'TROO', 7, 120, 60), { tic: 300, type: 'kill', id: '7' },
      hit(300, 'TROO', 8, 20, 60, { inflictor: 'BEXP' }), hit(300, 'TROO', 9, 20, 60, { source: 'TROO', inflictor: 'BAL1' })];
    const [e] = readExplosions(rows, s => RADIUS[s]);
    assert.deepEqual(e.contact, { id: '7', target: 'TROO', amount: 120 });
    assert.deepEqual(e.caught, []);
  });

  test('self damage from your own rocket is counted on the explosion', () => {
    const rows = [hit(400, 'TROO', 10, 60, 60), { tic: 400, type: 'damage', amount: 35, source: 'player', inflictor: 'MISL' }];
    const [e] = readExplosions(rows, s => RADIUS[s]);
    assert.equal(e.self, 35);
  });
});

describe('summarizeExplosions', () => {
  test('per rocket: contact share, monsters caught, kills; per monster type: splash and gaps', () => {
    const rows = [
      hit(100, 'SARG', 1, 80, 150), hit(100, 'SARG', 1, 117, 70), hit(100, 'TROO', 2, 60, 60), { tic: 100, type: 'kill', id: '1' }, { tic: 100, type: 'kill', id: '2' },
      hit(200, 'TROO', 5, 40, 60),
    ];
    const s = summarizeExplosions(readExplosions(rows, x => RADIUS[x]));
    assert.equal(s.rockets, 2);
    assert.equal(s.withContact, 1);
    assert.equal(s.caughtPerRocket, 1.5);           // 2 then 1 monsters caught by splash
    assert.equal(s.killsPerRocket, 1);
    assert.deepEqual(s.byTarget.TROO.splash, { n: 2, mean: 50, min: 40, max: 60 });
  });
});

describe('sim/explosions.mjs', () => {
  test('reads trace CSVs, sizes things from the Doom II game data, prints a JSON summary', async () => {
    const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { spawnSync } = await import('node:child_process');
    const { fileURLToPath } = await import('node:url');
    const dir = mkdtempSync(join(tmpdir(), 'dra-expl-'));
    try {
      const header = 'tic,type,x,y,z,angle,speed,sector,health,armor,weapon,kills,items,secrets,fwd,side,turn,buttons,ammo_clip,ammo_shell,ammo_misl,ammo_cell,detail';
      const row = (tic, type, detail) => `${tic},${type},0,0,0,0,0,0,100,0,4,0,0,0,0,0,0,0,0,0,10,0,${detail}`;
      writeFileSync(join(dir, 'a.csv'), [header,
        row(100, 'hit', 'target=SARG;id=1;amount=80;source=player;inflictor=MISL;target_health=150'),
        row(100, 'hit', 'target=SARG;id=1;amount=117;source=player;inflictor=MISL;target_health=70'),
        row(100, 'hit', 'target=TROO;id=2;amount=60;source=player;inflictor=MISL;target_health=60'),
        row(100, 'kill', 'thing=SARG;type=8;tx=0;ty=0;id=1'), row(100, 'kill', 'thing=TROO;type=11;tx=0;ty=0;id=2')].join('\n') + '\n');
      const cli = fileURLToPath(new URL('../explosions.mjs', import.meta.url));
      const r = spawnSync(process.execPath, [cli, join(dir, 'a.csv'), '--json'], { encoding: 'utf8' });
      assert.equal(r.status, 0, r.stderr);
      const s = JSON.parse(r.stdout);
      assert.deepEqual([s.rockets, s.withContact, s.killsPerRocket], [1, 1, 2]);
      assert.equal(s.byTarget.TROO.gap.mean, 68);
      assert.equal(s.files, 1);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
