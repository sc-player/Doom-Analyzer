// Fights (user, 2026-12-04): a route is milestones and fights. A fight is the stretch between two milestones where the
// killing happens, declared per map (fights.json: { fights: [{ id, name, from, to }] }), not a fixed list of monsters;
// every run is measured on the same fights (the span between its two milestones in that run). Milestones are the
// timeline's (keys, secrets, line triggers, exit) plus the first pickup of each weapon (got:<weapon>). UV Max first.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { routeMilestones, proposeFights, fightSpans, fightStats, outline } from '../../scripts/lib/fights.mjs';

const LINES = [{ id: 10, trigger: 'S1', action: 'Floor lower', tag: 3 }, { id: 20, trigger: 'W1', action: 'Door open', tag: 0 }];
const ev = (tic, type, detail = {}, extra = {}) => ({ tic, type, sector: 0, detail, ...extra });
// start, grab shotgun at 100, 4 kills in the center, grab chaingun at 900, 3 kills, the switch (tag 3) at 1500, exit
const EVENTS = [
  ev(100, 'pickup', { thing: 'SHOT' }),
  ev(300, 'kill', { thing: 'TROO', id: '1' }), ev(320, 'kill', { thing: 'TROO', id: '2' }),
  ev(400, 'kill', { thing: 'POSS', id: '3' }), ev(500, 'kill', { thing: 'SARG', id: '4' }),
  ev(450, 'damage', { amount: '12', source: 'TROO', inflictor: 'BAL1' }),
  ev(900, 'pickup', { thing: 'MGUN' }), ev(950, 'pickup', { thing: 'SHOT' }),     // a second shotgun is not a milestone
  ev(1000, 'kill', { thing: 'SPOS', id: '5' }), ev(1100, 'kill', { thing: 'SPOS', id: '6' }), ev(1200, 'kill', { thing: 'CPOS', id: '7' }),
  ev(1500, 'line_use', { line: '10' }),
  ev(1600, 'kill', { thing: 'TROO', id: '8' }),
  ev(2000, 'exit', {}),
].sort((a, b) => a.tic - b.tic);
const TL = { events: EVENTS };

describe('routeMilestones', () => {
  test('timeline milestones plus the first pickup of each weapon, in tic order', () => {
    assert.deepEqual(routeMilestones(TL, LINES).map(m => [m.id, m.tic]),
      [['got:shotgun', 100], ['got:chaingun', 900], ['tag:3', 1500], ['exit', 2000]]);
  });
});

describe('proposeFights', () => {
  test('a fight between consecutive milestones with enough kills, named by region (repeat names numbered)', () => {
    const ms = routeMilestones(TL, LINES);
    const region = tic => (tic < 800 ? 'center' : 'ssg switch');
    const f = proposeFights(ms, EVENTS, { minKills: 3, regionAt: region });
    assert.deepEqual(f, [
      { id: 'center-fight', name: 'center fight', from: 'got:shotgun', to: 'got:chaingun' },
      { id: 'ssg-switch-fight', name: 'ssg switch fight', from: 'got:chaingun', to: 'tag:3' }]);
  });

  test('without regions: fight 1, fight 2; the stretch after the last milestone before the exit counts too', () => {
    const f = proposeFights(routeMilestones(TL, LINES), EVENTS, { minKills: 1 });
    assert.deepEqual(f.map(x => [x.name, x.from, x.to]),
      [['fight 1', 'got:shotgun', 'got:chaingun'], ['fight 2', 'got:chaingun', 'tag:3'], ['fight 3', 'tag:3', 'exit']]);
  });
});

describe('fightSpans', () => {
  test("a fight's span in a run is between its two milestones; missing or out of order gives no span", () => {
    const ms = routeMilestones(TL, LINES);
    const fights = [{ id: 'a', from: 'got:shotgun', to: 'got:chaingun' }, { id: 'b', from: 'start', to: 'got:shotgun' },
      { id: 'c', from: 'tag:3', to: 'got:shotgun' }, { id: 'd', from: 'key:red-card', to: 'exit' }];
    assert.deepEqual(fightSpans(ms, fights).map(s => [s.id, s.start, s.end]), [['a', 100, 900], ['b', 0, 100], ['c', null, null], ['d', null, null]]);
  });
});

describe('fightStats', () => {
  test('kills by type, damage taken, attacks per weapon, time per weapon and ammo in the span', () => {
    const rows = [
      { tic: 99, type: 'tic', weapon: 1, ammo: { clip: 50, shell: 0, misl: 0, cell: 0 }, detail: {} },
      { tic: 100, type: 'pickup', weapon: 1, ammo: { clip: 50, shell: 8, misl: 0, cell: 0 }, detail: { thing: 'SHOT' } },
      { tic: 200, type: 'tic', weapon: 2, ammo: { clip: 50, shell: 8, misl: 0, cell: 0 }, detail: {} },
      { tic: 210, type: 'fire', weapon: 2, ammo: { clip: 50, shell: 8, misl: 0, cell: 0 }, detail: { weapon: '2', refire: '0' } },
      { tic: 211, type: 'tic', weapon: 2, ammo: { clip: 50, shell: 7, misl: 0, cell: 0 }, detail: {} },
      { tic: 300, type: 'kill', weapon: 2, ammo: { clip: 50, shell: 7, misl: 0, cell: 0 }, detail: { thing: 'TROO', id: '1' } },
      { tic: 320, type: 'kill', weapon: 2, ammo: { clip: 50, shell: 7, misl: 0, cell: 0 }, detail: { thing: 'TROO', id: '2' } },
      { tic: 450, type: 'damage', weapon: 2, ammo: { clip: 50, shell: 7, misl: 0, cell: 0 }, detail: { amount: '12' } },
      { tic: 900, type: 'pickup', weapon: 2, ammo: { clip: 70, shell: 7, misl: 0, cell: 0 }, detail: { thing: 'MGUN' } },
    ];
    const s = fightStats(rows, { start: 100, end: 900 });
    assert.equal(s.tics, 800);
    assert.deepEqual(s.killsByType, { TROO: 2 });
    assert.deepEqual(s.kills.map(k => k.id), ['1', '2']);
    assert.equal(s.damage, 12);
    assert.deepEqual(s.attacks, { 2: 1 });
    assert.deepEqual(s.ammo.spent, { clip: 0, shell: 1, misl: 0, cell: 0 });
    // entry is the ammo just before the span; the shotgun pickup on its first tic counts as picked up in the fight
    assert.deepEqual(s.ammo.entry, { clip: 50, shell: 0, misl: 0, cell: 0 });
    assert.deepEqual(s.ammo.pickedUp, { clip: 0, shell: 8, misl: 0, cell: 0 });
  });
});

describe('outline', () => {
  test('the route as milestones and fights, each fight after its from milestone, with its span', () => {
    const ms = routeMilestones(TL, LINES);
    const fights = [{ id: 'center-fight', name: 'center fight', from: 'got:shotgun', to: 'got:chaingun' },
      { id: 'ssg-switch-fight', name: 'ssg switch fight', from: 'got:chaingun', to: 'tag:3' }];
    assert.deepEqual(outline(ms, fights).map(s => (s.kind === 'fight' ? `[${s.name}] ${s.start}-${s.end}` : `${s.id}@${s.tic}`)),
      ['start@0', 'got:shotgun@100', '[center fight] 100-900', 'got:chaingun@900', '[ssg switch fight] 900-1500', 'tag:3@1500', 'exit@2000']);
  });
});

describe('fightStats: the weapon of each kill', () => {
  test('the weapon in hand that did most of the monster\'s damage in the span (your hits only)', () => {
    const r = (tic, type, weapon, detail) => ({ tic, type, weapon, ammo: null, detail });
    const rows = [
      r(110, 'hit', 3, { target: 'SARG', id: '4', amount: '20', source: 'player', inflictor: 'player' }),
      r(120, 'hit', 8, { target: 'SARG', id: '4', amount: '130', source: 'player', inflictor: 'player' }),
      r(121, 'hit', 8, { target: 'SARG', id: '4', amount: '5', source: 'TROO', inflictor: 'BAL1' }),
      r(121, 'kill', 8, { thing: 'SARG', id: '4' }),
      r(130, 'hit', 3, { target: 'TROO', id: '1', amount: '60', source: 'player', inflictor: 'player' }),
      r(130, 'kill', 3, { thing: 'TROO', id: '1' }),
      r(140, 'kill', 3, { thing: 'TROO', id: '9' }),                 // died to infighting: no weapon
    ];
    const s = fightStats(rows, { start: 100, end: 200 });
    assert.deepEqual(s.kills.map(k => [k.id, k.weapon]), [['4', 8], ['1', 3], ['9', null]]);
  });
});
