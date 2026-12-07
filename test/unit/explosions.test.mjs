// Explosion reader (rocket layer 3, user 2026-12-04): Doom II rockets from trace hit rows only. One explosion = the player's
// MISL hits on one tic; the contact hit is the target's first row if it is a multiple of 20 up to 160 and a splash row
// follows for it or it died from it; every other row is splash, and splash s gives the gap 128 - s (distance from the blast
// = gap + radius, larger of x and y).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { readExplosions, summarizeExplosions } from '../../scripts/lib/explosions.mjs';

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
      const cli = fileURLToPath(new URL('../../sim/explosions.mjs', import.meta.url));
      const r = spawnSync(process.execPath, [cli, join(dir, 'a.csv'), '--json'], { encoding: 'utf8' });
      assert.equal(r.status, 0, r.stderr);
      const s = JSON.parse(r.stdout);
      assert.deepEqual([s.rockets, s.withContact, s.killsPerRocket], [1, 1, 2]);
      assert.equal(s.byTarget.TROO.gap.mean, 68);
      assert.equal(s.files, 1);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

// traces with explode rows (fork fbb3c263c): grouping and direct hits come from blast / part, no guessing
describe('readExplosions with explode rows', () => {
  const ex = (tic, blast, extra = {}) => ({ tic, type: 'explode', blast: String(blast), spot: 'MISL', source: 'player', bx: '0', by: '0', ...extra });
  const h = (tic, target, id, amount, health, blast, part, extra = {}) => ({ ...hit(tic, target, id, amount, health, extra), blast: String(blast), part });

  test('two rockets on one tic stay two explosions; each direct hit links to its own blast', () => {
    const rows = [
      h(2720, 'SKEL', 776, 20, 300, 41, 'direct'), ex(2720, 41, { direct: 'SKEL', direct_id: '776' }),
      h(2720, 'SKEL', 802, 86, 15, 41, 'splash'), { tic: 2720, type: 'kill', id: '802' },
      h(2720, 'SKEL', 776, 103, 28, 41, 'splash'),
      h(2720, 'SKEL', 782, 140, 21, 42, 'direct'), ex(2720, 42, { direct: 'SKEL', direct_id: '782' }),
      h(2720, 'SKEL', 782, 105, 75, 42, 'splash'), { tic: 2720, type: 'kill', id: '782' },
    ];
    const e = readExplosions(rows, s => RADIUS[s] ?? 20);
    assert.equal(e.length, 2);
    assert.deepEqual(e.map(x => [x.blast, x.contact?.id, x.contact?.amount, x.caught.map(c => [c.id, c.splash])]), [
      [41, '776', 20, [['802', 86], ['776', 103]]],
      [42, '782', 140, [['782', 105]]]]);
    assert.deepEqual(e.map(x => x.kills), [1, 1]);
    assert.equal(e[0].damage + e[1].damage, 20 + 86 + 103 + 140 + 105);   // nothing counted twice
  });

  test('a direct hit on a cyberdemon (no splash) is still the direct hit; barrels and monster rockets are left out', () => {
    const rows = [
      h(2119, 'CYBR', 6819, 100, 825, 7, 'direct'), ex(2119, 7, { direct: 'CYBR', direct_id: '6819' }),
      h(2119, 'CPOS', 196, 89, 34, 7, 'splash'), { tic: 2119, type: 'kill', id: '196' },
      ex(2200, 8, { spot: 'BEXP', id: '597' }), h(2200, 'POSS', 243, 60, 20, 8, 'splash', { inflictor: 'BEXP' }),
      ex(2300, 9, { source: 'CYBR' }), h(2300, 'TROO', 5, 50, 60, 9, 'splash', { source: 'CYBR' }),
    ];
    const e = readExplosions(rows, s => RADIUS[s] ?? 40);
    assert.equal(e.length, 1);
    assert.deepEqual([e[0].contact, e[0].caught.map(c => c.id)], [{ id: '6819', target: 'CYBR', amount: 100 }, ['196']]);
  });

  test('a rocket into a wall has no direct hit; your own splash is counted by its blast', () => {
    const rows = [ex(500, 3), h(500, 'TROO', 9, 30, 60, 3, 'splash'),
      { tic: 500, type: 'damage', amount: 40, source: 'player', inflictor: 'MISL', blast: '3', part: 'splash' }];
    const [e] = readExplosions(rows, s => RADIUS[s]);
    assert.deepEqual([e.contact, e.caught.length, e.self], [null, 1, 40]);
  });
});

// BFG sprays (fork: explode kind=spray, hits part=tracer; the ball's contact part=direct 12-15 tics earlier)
describe('readSprays', () => {
  test('per spray: the ball hit, tracers per target, kills, damage past dead; distance from you for things killed', async () => {
    const { readSprays, summarizeSprays } = await import('../../scripts/lib/explosions.mjs');
    const t = (tic, target, id, amount, health) => ({ tic, type: 'hit', target, id: String(id), amount, targetHealth: health,
      source: 'player', inflictor: 'player', blast: '5', part: 'tracer' });
    const rows = [
      { tic: 986, type: 'hit', target: 'BOSS', id: '10', amount: 400, targetHealth: 1000, source: 'player', inflictor: 'BFS1', blast: '5', part: 'direct' },
      { tic: 1000, type: 'explode', blast: '5', kind: 'spray', spot: 'BFE1', source: 'player', px: '0', py: '0' },
      t(1000, 'BOSS', 10, 70, 600), t(1000, 'BOSS', 10, 60, 530), t(1000, 'TROO', 11, 65, 60), t(1000, 'BOSS', 10, 80, 470),
      { tic: 1000, type: 'kill', id: '11', tx: '300', ty: '400' },
      { tic: 1001, type: 'hit', target: 'TROO', id: '12', amount: 15, targetHealth: 60, source: 'player', inflictor: 'player' },  // a bullet, not part of it
    ];
    const [s] = readSprays(rows);
    assert.deepEqual(s.ball, { id: '10', target: 'BOSS', amount: 400, ticsBefore: 14 });
    assert.equal(s.tracers, 4);
    assert.deepEqual(s.targets.map(x => [x.id, x.tracers, x.damage, x.killed]), [['10', 3, 210, false], ['11', 1, 65, true]]);
    assert.equal(s.targets[1].distance, 500);       // killed at (300, 400), you at (0, 0)
    assert.equal(s.overkill, 5);
    const sum = summarizeSprays([s]);
    assert.deepEqual([sum.sprays, sum.ballHits, sum.tracersPerSpray, sum.killsPerSpray], [1, 1, 4, 1]);
    assert.deepEqual(sum.byTarget.BOSS, { tracers: { n: 1, mean: 3, min: 3, max: 3 }, kills: 0 });
  });
});
