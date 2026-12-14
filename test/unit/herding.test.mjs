// BL14: monster herding (scripts/lib/herding.mjs). Events are the shape timeline() returns: { tic, type, detail }.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
  HERDING_DEFAULTS, hitKind, monsterKills, killFights, isStray, herding, herdingAcross,
} from '../../scripts/lib/herding.mjs';
import * as H from '../../scripts/lib/herding.mjs';
import { raycastSectorLocator } from '../../scripts/lib/wad/wad.mjs';

const hit = (tic, id, amount, health, source = 'player', inflictor = 'player', target = 'TROO') =>
  ({ tic, type: 'hit', detail: { target, id: String(id), amount: String(amount), source, inflictor, target_health: String(health) } });
const kill = (tic, id, tx, ty, thing = 'TROO', type = 11) =>
  ({ tic, type: 'kill', detail: { thing, type: String(type), tx: String(tx), ty: String(ty), id: String(id) } });

// regions by x: x < 1000 is 'west', x >= 1000 'east'; a thing in sector 99 (a closet) has no region
const regionAt = ({ x, sector }) => (sector === 99 ? null : x < 1000 ? 'west' : 'east');
const thing = (id, x, y, sector = 0) => ({ id, x, y, sector, name: 'Imp', mtIndex: 11 });

describe('hitKind (BL14)', () => {
  test('player hitscan is direct, a player projectile is projectile, a monster source is infight, none is other', () => {
    assert.equal(hitKind({ source: 'player', inflictor: 'player' }), 'direct');
    assert.equal(hitKind({ source: 'player', inflictor: 'MISL' }), 'projectile');
    assert.equal(hitKind({ source: 'player', inflictor: 'BEXP' }), 'projectile');
    assert.equal(hitKind({ source: 'TROO', inflictor: 'BAL1' }), 'infight');
    assert.equal(hitKind({ source: 'SARG', inflictor: 'SARG' }), 'infight');
    assert.equal(hitKind({ source: 'none', inflictor: 'none' }), 'other');
  });
});

describe('monsterKills (BL14)', () => {
  const things = [thing(0, 100, 0), thing(1, 200, 0), thing(2, 300, 0, 99), thing(3, 400, 0)];

  test('spawn and death region, distance moved, damage split capped at the target health, killing blow', () => {
    const ev = [
      hit(10, 0, 20, 60, 'player', 'player'),
      hit(12, 0, 30, 40, 'TROO', 'BAL1'),
      hit(14, 0, 128, 10, 'player', 'MISL'), // overkill: counts 10
      kill(14, 0, 1300, 400),
    ];
    const [k] = monsterKills(ev, { things, regionAt });
    assert.equal(k.tic, 14);
    assert.equal(k.id, 0);
    assert.equal(k.thing, 'TROO');
    assert.deepEqual(k.spawn, { x: 100, y: 0, region: 'west' });
    assert.deepEqual(k.death, { x: 1300, y: 400, region: 'east' });
    assert.equal(k.moved, 1265); // hypot(1200, 400) rounded
    assert.deepEqual(k.damage, { direct: 20, projectile: 10, infight: 30, other: 0, total: 60 });
    assert.deepEqual(k.share, { direct: 20 / 60, projectile: 10 / 60, infight: 30 / 60, other: 0 });
    assert.deepEqual(k.blow, { kind: 'projectile', source: 'player', inflictor: 'MISL' });
  });

  test('lost souls and monsters spawned during play (id -) are left out; a closet monster has no spawn region', () => {
    const ev = [
      kill(5, 1, 200, 0, 'SKUL', 18),
      { tic: 6, type: 'kill', detail: { thing: 'TROO', type: '11', tx: '0', ty: '0', id: '-' } },
      hit(7, 2, 60, 60), kill(7, 2, 1500, 0),
    ];
    const ks = monsterKills(ev, { things, regionAt });
    assert.deepEqual(ks.map(k => k.id), [2]);
    assert.equal(ks[0].spawn.region, null);
    assert.equal(ks[0].death.region, 'east');
  });

  test('a thing killed twice (revived) counts the hits since its previous death; no hits = no killing blow', () => {
    const ev = [
      hit(1, 3, 60, 60, 'player', 'player'), kill(1, 3, 400, 0),
      hit(9, 3, 60, 60, 'SKEL', 'FATB'), kill(9, 3, 500, 0),
      kill(20, 0, 100, 0),
    ];
    const ks = monsterKills(ev, { things, regionAt });
    assert.deepEqual(ks.map(k => [k.id, k.damage.direct, k.damage.infight, k.blow?.kind ?? null]),
      [[3, 60, 0, 'direct'], [3, 0, 60, 'infight'], [0, 0, 0, null]]);
    assert.deepEqual(ks[2].share, { direct: 0, projectile: 0, infight: 0, other: 0 });
  });

  test('death region is null when the death point is in no region', () => {
    const ev = [hit(1, 0, 60, 60), kill(1, 0, 5000, 0)];
    const ks = monsterKills(ev, { things, regionAt: p => (p.x > 4000 ? null : regionAt(p)) });
    assert.equal(ks[0].death.region, null);
  });
});

// counted kills shaped like monsterKills' output (only the fields killFights / isStray read)
const k = (tic, { id = tic, death = 'east', spawn = 'west', moved = 1000, direct = 0, blow = 'projectile' } = {}) => ({
  tic, id, thing: 'TROO', spawn: { region: spawn }, death: { region: death }, moved,
  share: { direct, projectile: 1 - direct, infight: 0, other: 0 }, blow: blow ? { kind: blow } : null,
});

describe('killFights (BL14)', () => {
  test('a gap over fightGap tics splits; only fights with minFightKills kills are kept; region = most kills', () => {
    const ks = [
      k(0), k(10), k(20),                                   // 3 kills: too small
      k(200, { death: 'west' }), k(210), k(220, { death: 'west' }), k(325), k(330, { death: 'west' }), k(331, { death: 'north' }),
      k(500),
    ];
    const f = killFights(ks, { fightGap: 105, minFightKills: 6 });
    assert.equal(f.length, 1);
    assert.equal(f[0].start, 200);
    assert.equal(f[0].end, 331);
    assert.equal(f[0].kills.length, 6);
    assert.equal(f[0].region, 'west');
    assert.deepEqual(f[0].regions, ['west', 'east', 'north']);
  });

  test('a tie on the region goes to the region reached first; the defaults are 105 tics and 6 kills', () => {
    assert.equal(HERDING_DEFAULTS.fightGap, 105);
    assert.equal(HERDING_DEFAULTS.minFightKills, 6);
    const ks = [k(0, { death: 'east' }), k(1, { death: 'west' }), k(2, { death: 'west' }), k(3, { death: 'east' }),
      k(4, { death: 'east' }), k(5, { death: 'west' })];
    assert.equal(killFights(ks)[0].region, 'east');
    assert.equal(killFights([...ks.slice(0, 5)]).length, 0);
  });
});

describe('isStray (BL14)', () => {
  test('a stray died away from its known spawn region, moved minMove, and was not aimed at', () => {
    assert.equal(HERDING_DEFAULTS.minMove, 256);
    assert.equal(HERDING_DEFAULTS.maxDirectShare, 0.5);
    assert.equal(isStray(k(0)), true);
    assert.equal(isStray(k(0, { blow: 'infight', direct: 0.3 })), true);
    assert.equal(isStray(k(0, { spawn: null })), false, 'closet monster');
    assert.equal(isStray(k(0, { death: null })), false, 'death point outside the regions');
    assert.equal(isStray(k(0, { spawn: 'east' })), false, 'died where it spawned');
    assert.equal(isStray(k(0, { moved: 255 })), false, 'border shuffle');
    assert.equal(isStray(k(0, { blow: 'direct' })), false, 'killed by the player\'s hitscan');
    assert.equal(isStray(k(0, { direct: 0.5 })), false, 'half its damage aimed');
    assert.equal(isStray(k(0, { blow: null })), false, 'no hits: unknown');
    assert.equal(isStray(k(0, { moved: 100 }), { minMove: 64 }), true, 'thresholds are parameters');
  });
});

describe('herding (BL14)', () => {
  // six imps spawned west die east in one fight (four by grenades, one shot dead, one in the west); one more later
  const things = Array.from({ length: 8 }, (_, i) => thing(i, 100 * i, 0));
  const ev = [];
  for (let i = 0; i < 4; i++) ev.push(hit(100 + i, i, 60, 60, 'player', 'MISL'), kill(100 + i, i, 1500, 0));
  ev.push(hit(110, 4, 60, 60, 'player', 'player'), kill(110, 4, 1500, 0));
  ev.push(hit(120, 5, 60, 60, 'player', 'MISL'), kill(120, 5, 600, 0));
  ev.push(hit(900, 6, 60, 60, 'TROO', 'BAL1'), kill(900, 6, 1500, 0));

  test('big fights with the strays they collected, and a summary', () => {
    const h = herding(ev, { things, regionAt });
    assert.deepEqual(h.params, HERDING_DEFAULTS);
    assert.equal(h.fights.length, 1);
    const f = h.fights[0];
    assert.equal(f.region, 'east');
    assert.equal(f.kills.length, 6);
    assert.deepEqual(f.strays.map(s => s.id), [0, 1, 2, 3]);
    assert.deepEqual(h.strays.map(s => s.id), [0, 1, 2, 3]);
    assert.deepEqual(h.summary, { kills: 7, bigFights: 1, inBigFights: 6, strays: 4,
      byBlow: { projectile: 4, infight: 0, other: 0 } });
  });

  test('options override the defaults', () => {
    const h = herding(ev, { things, regionAt }, { minFightKills: 7, fightGap: 1000 });
    assert.equal(h.params.minFightKills, 7);
    assert.equal(h.fights.length, 1);
    assert.deepEqual(h.strays.map(s => s.id), [0, 1, 2, 3, 6]);
    assert.equal(h.summary.byBlow.infight, 1);
  });
});

describe('herdingAcross (BL14)', () => {
  test('one row per run with strays per fight region; regions are those any run collected a stray in', () => {
    const fight = (region, n) => ({ region, strays: Array.from({ length: n }, (_, i) => ({ id: i })) });
    const a = { name: 'a', time: '6:10.17', timeTics: 12956, herding: { fights: [fight('final', 2), fight('canyon', 1), fight('final', 1), fight('start', 0)] } };
    const b = { name: 'b', time: '6:12.11', timeTics: 13024, herding: { fights: [fight('canyon', 3)] } };
    const x = herdingAcross([b, a]);
    assert.deepEqual(x.regions, ['canyon', 'final']);
    assert.deepEqual(x.runs, [
      { name: 'a', time: '6:10.17', timeTics: 12956, strays: 4, byRegion: { canyon: 1, final: 3 } },
      { name: 'b', time: '6:12.11', timeTics: 13024, strays: 3, byRegion: { canyon: 3, final: 0 } },
    ]);
  });
});

// BL24 AC17: the fight row both herding commands share (ids only; the CLI adds the region names)
describe('fightRows (BL24 AC17)', () => {
  // fight 1: six imps spawned west rocketed east (six strays); fight 2: six imps shot where they stand in the west (none)
  const things = Array.from({ length: 12 }, (_, i) => thing(i, 100 * (i % 6), 0));
  const ev = [];
  for (let i = 0; i < 6; i++) ev.push(hit(100 + i, i, 60, 60, 'player', 'MISL'), kill(100 + i, i, 1500, 0));
  for (let i = 6; i < 12; i++) ev.push(hit(500 + i, i, 60, 60, 'player', 'player'), kill(500 + i, i, 100 * (i % 6) + 10, 0));
  const ctx = { things, regionAt };

  test('fightRows names the run, numbers fights from 1 and counts kills and strays', () => {
    const h = herding(ev, ctx);
    assert.equal(h.fights.length, 2);
    const rows = H.fightRows('r', h);
    assert.deepEqual(rows, [
      { run: 'r', fight: 1, region: 'east', regions: ['east'], startTic: h.fights[0].start, endTic: h.fights[0].end, kills: 6, strays: 6 },
      { run: 'r', fight: 2, region: 'west', regions: ['west'], startTic: h.fights[1].start, endTic: h.fights[1].end, kills: 6, strays: 0 },
    ]);
    assert.deepEqual([rows[0].startTic, rows[0].endTic, rows[1].startTic, rows[1].endTic], [100, 105, 506, 511]);
    for (const r of rows) {
      assert.deepEqual(Object.keys(r).sort(), ['endTic', 'fight', 'kills', 'region', 'regions', 'run', 'startTic', 'strays']);
      assert.equal(typeof r.kills, 'number');
      assert.equal(typeof r.strays, 'number');
    }
  });

  test('fightRows of a run with no big fight is empty', () => {
    assert.deepEqual(H.fightRows('r', herding([], ctx)), []);
  });
});

describe('raycastSectorLocator (BL14)', () => {
  // sector 0: a 0..100 square; sector 1: a 200..300 square
  const sq = (o, s) => [[o, 0], [o + 100, 0], [o + 100, 100], [o, 100]].map(([x, y]) => ({ x, y })).map((v, i, a) => [v, a[(i + 1) % 4], s]);
  const vertices = [], lines = [];
  for (const [a, b, s] of [...sq(0, 0), ...sq(200, 1)]) {
    vertices.push(a, b);
    lines.push({ v1: vertices.length - 2, v2: vertices.length - 1, frontSector: s, backSector: null });
  }
  test('finds the sector a point is in from map.json-shaped geometry; null outside', () => {
    const at = raycastSectorLocator({ vertices, lines });
    assert.equal(at(50, 50), 0);
    assert.equal(at(250, 50), 1);
    assert.equal(at(150, 50), null);
  });
});
