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

// The fight's initial state (user, 2026-12-06): you (health, armour, weapon in hand, ammo) and every monster the fight
// touches at the health it had when the fight started (a hit row's target_health is the health before that hit; the
// first hit in the fight gives it; a monster killed with no hit in the fight has none). Damage landed per weapon, overkill
// included (aim, not kills); a projectile's hit counts for the last projectile weapon fired.
describe('fightStats: initial state and damage landed', () => {
  const r = (tic, type, weapon, detail, extra = {}) => ({ tic, type, weapon, ammo: null, detail, ...extra });
  const rows = [
    r(90, 'tic', 3, {}, { health: 80, armor: 25 }),
    r(95, 'fire', 4, { weapon: '4', refire: '0' }),
    r(99, 'tic', 3, {}, { health: 77, armor: 20 }),
    r(105, 'hit', 4, { target: 'BOS2', id: '7', amount: '100', source: 'player', inflictor: 'MISL', target_health: '370' }),
    r(110, 'hit', 3, { target: 'BOS2', id: '7', amount: '10', source: 'player', inflictor: 'player', target_health: '270' }),
    r(120, 'hit', 3, { target: 'TROO', id: '1', amount: '5', source: 'SARG', inflictor: 'SARG', target_health: '60' }),
    r(121, 'hit', 3, { target: 'TROO', id: '1', amount: '15', source: 'player', inflictor: 'player', target_health: '55' }),
    r(122, 'hit', 3, { target: 'TROO', id: '1', amount: '15', source: 'player', inflictor: 'player', target_health: '40' }),
    r(123, 'hit', 3, { target: 'TROO', id: '1', amount: '15', source: 'player', inflictor: 'player', target_health: '25' }),
    r(124, 'hit', 3, { target: 'TROO', id: '1', amount: '15', source: 'player', inflictor: 'player', target_health: '10' }),
    r(124, 'kill', 3, { thing: 'TROO', id: '1' }),
    r(140, 'kill', 3, { thing: 'SARG', id: '9' }),
  ];

  test('you at the start (the last tic row before it) and each monster at the health it had when the fight started', () => {
    const s = fightStats(rows, { start: 100, end: 200 });
    assert.deepEqual(s.stateIn.player, { health: 77, armor: 20, weapon: 3 });
    assert.deepEqual(s.stateIn.monsters, [
      { id: '7', thing: 'BOS2', health: 370, killed: false },
      { id: '1', thing: 'TROO', health: 60, killed: true },
      { id: '9', thing: 'SARG', health: null, killed: true },
    ]);
  });

  test('damage landed per weapon, overkill included; the rocket\'s hit counts for the rocket launcher fired before', () => {
    const s = fightStats(rows, { start: 100, end: 200 });
    assert.deepEqual(s.landed, { 3: 70, 4: 100 });
    assert.equal(s.kills.find(k => k.id === '1').weapon, 3);
  });
});

// Splash weapons count blasts, not kills (user, 2026-12-06): the fight's blasts from the explosion reader
// (scripts/lib/explosions.mjs), each with the monsters it touched (direct hit and splash) and how many it killed.
describe('fightStats: blasts', () => {
  const r = (tic, type, detail) => ({ tic, type, weapon: 4, ammo: null, detail });
  const rows = [
    r(100, 'explode', { blast: '5', spot: 'MISL', source: 'player', kind: 'radius', bx: '0', by: '0' }),
    r(100, 'hit', { target: 'TROO', id: '1', amount: '60', source: 'player', inflictor: 'MISL', target_health: '60', blast: '5', part: 'direct' }),
    r(100, 'hit', { target: 'TROO', id: '2', amount: '80', source: 'player', inflictor: 'MISL', target_health: '60', blast: '5', part: 'splash' }),
    r(100, 'kill', { thing: 'TROO', id: '1' }),
    r(100, 'kill', { thing: 'TROO', id: '2' }),
    r(140, 'explode', { blast: '6', spot: 'MISL', source: 'player', kind: 'radius', bx: '0', by: '0' }),
    r(140, 'hit', { target: 'SARG', id: '3', amount: '40', source: 'player', inflictor: 'MISL', target_health: '150', blast: '6', part: 'splash' }),
    r(150, 'explode', { blast: '7', spot: 'BAR1', source: 'player', kind: 'radius', bx: '0', by: '0' }),   // a barrel: not yours
  ];

  test('one entry per blast of yours: the monsters it touched and how many it killed', () => {
    const s = fightStats(rows, { start: 50, end: 200 });
    assert.deepEqual(s.blasts, [{ tic: 100, ids: ['1', '2'], kills: 2 }, { tic: 140, ids: ['3'], kills: 0 }]);
  });
});

// Route model (user, 2026-12-05): cut at milestones; milestones under 2 s apart are one unit; inside a stretch, a pause
// in killing of 5 s or more cuts at the first region entered for the first time in the stretch; pieces with fewer than
// 3 kills or under 8 s merge into a neighbour.
describe('milestoneUnits', () => {
  test('milestones less than 70 tics after the previous one join its unit (chained); the start is never joined', async () => {
    const { milestoneUnits } = await import('../../scripts/lib/fights.mjs');
    const ms = [{ id: 'a', tic: 30 }, { id: 'b', tic: 100 }, { id: 'c', tic: 150 }, { id: 'd', tic: 210 }, { id: 'e', tic: 400 }];
    assert.deepEqual(milestoneUnits(ms).map(u => [u.ids, u.start, u.end]),
      [[['a'], 30, 30], [['b', 'c', 'd'], 100, 210], [['e'], 400, 400]]);
  });
});

describe('proposeFights with units and pause splits', () => {
  const K = tic => ev(tic, 'kill', { thing: 'TROO', id: String(tic) });
  const MS = [{ id: 'got:shotgun', tic: 100 }, { id: 'tag:4', tic: 3000 }, { id: 'secret:9', tic: 3040 }, { id: 'exit', tic: 4000 }];
  // A at the start; kills 200-300 in B; back through A (seen) then C (new) in the pause; kills 700-800 in C;
  // D in the next pause, one kill there (too small: merges back)
  const VISITS = [{ region: 'A', enter: 0 }, { region: 'B', enter: 150 }, { region: 'A', enter: 400 }, { region: 'C', enter: 550 },
    { region: 'D', enter: 1500 }, { region: 'E', enter: 3050 }];
  const EV = [K(200), K(250), K(300), K(700), K(750), K(800), K(2000), K(3020), K(3500), K(3600), K(3700)];
  const regionAt = tic => VISITS.filter(v => v.enter <= tic).at(-1).region;

  test('a pause cuts at the first new region entered in it; small pieces merge; a unit is not split by a fight', async () => {
    const f = proposeFights(MS, EV, { minKills: 1, regionAt, visits: VISITS });
    assert.deepEqual(f, [
      { id: 'b-fight', name: 'B fight', from: 'got:shotgun', to: 'tag:4', endAt: 'C' },
      { id: 'c-fight', name: 'C fight', from: 'got:shotgun', to: 'tag:4', startAt: 'C' },
      { id: 'e-fight', name: 'E fight', from: 'secret:9', to: 'exit' }]);
  });

  test('without visits there are no splits; every stretch is a fight by default (minKills 0)', async () => {
    const f = proposeFights(MS, EV, { regionAt });
    assert.deepEqual(f.map(x => [x.from, x.to, x.startAt ?? null, x.endAt ?? null]), [
      ['start', 'got:shotgun', null, null], ['got:shotgun', 'tag:4', null, null], ['secret:9', 'exit', null, null]]);
  });
});

describe('fightSpans with region boundaries', () => {
  test('startAt / endAt resolve to the first entry into that region between the two milestones', () => {
    const ms = [{ id: 'got:shotgun', tic: 100 }, { id: 'tag:4', tic: 3000 }];
    const fights = [{ id: 'b', from: 'got:shotgun', to: 'tag:4', endAt: 'C' }, { id: 'c', from: 'got:shotgun', to: 'tag:4', startAt: 'C' }];
    const visits = [{ region: 'C', enter: 50 }, { region: 'B', enter: 150 }, { region: 'C', enter: 900 }, { region: 'C', enter: 1200 }];
    assert.deepEqual(fightSpans(ms, fights, visits).map(s => [s.id, s.start, s.end]), [['b', 100, 900], ['c', 900, 3000]]);
    // a run that never enters C between them: neither piece has a span
    assert.deepEqual(fightSpans(ms, fights, [{ region: 'B', enter: 150 }]).map(s => [s.start, s.end]), [[null, null], [null, null]]);
  });
});

// fights.json (user, 2026-12-05): a catalogue of every fight on the map, and routes that list fight ids in order
// (an entry may override from/to/startAt/endAt for that route). A file without routes is one route of all its fights.
describe('routesOf / addRoute', () => {
  const CAT = [{ id: 'a', name: 'a', from: 'start', to: 'x' }, { id: 'b', name: 'b', from: 'x', to: 'y', endAt: 'R' },
    { id: 'c', name: 'c', from: 'x', to: 'y', startAt: 'R' }];

  test('routes resolve their fight ids against the catalogue; an entry may override boundaries', async () => {
    const { routesOf } = await import('../../scripts/lib/fights.mjs');
    const doc = { fights: CAT, routes: [{ id: 'new', reference: 'r1', fights: ['a', 'b', 'c'] },
      { id: 'old', reference: 'r2', fights: ['a', { fight: 'c', from: 'z' }] }] };
    const rs = routesOf(doc);
    assert.deepEqual(rs.map(r => [r.id, r.reference, r.fights.map(f => f.id)]), [['new', 'r1', ['a', 'b', 'c']], ['old', 'r2', ['a', 'c']]]);
    assert.deepEqual(rs[1].fights[1], { id: 'c', name: 'c', from: 'z', to: 'y', startAt: 'R' });
    assert.throws(() => routesOf({ fights: CAT, routes: [{ id: 'bad', fights: ['nope'] }] }), /unknown fight nope/);
  });

  test('a file without routes is one route of all its fights, in order', async () => {
    const { routesOf } = await import('../../scripts/lib/fights.mjs');
    const rs = routesOf({ reference: 'r1', fights: CAT });
    assert.deepEqual(rs.map(r => [r.id, r.reference, r.fights.map(f => f.id)]), [['route', 'r1', ['a', 'b', 'c']]]);
  });

  test('addRoute reuses catalogue fights with the same boundaries and adds the rest (names kept unique)', async () => {
    const { addRoute, routesOf } = await import('../../scripts/lib/fights.mjs');
    const doc = { fights: CAT, routes: [{ id: 'new', reference: 'r1', fights: ['a', 'b', 'c'] }] };
    // a route through x then z (not y): a is reused, x -> z is new and named apart from b
    const proposed = [{ id: 'a', name: 'a', from: 'start', to: 'x' }, { id: 'b', name: 'b', from: 'x', to: 'z' }];
    const next = addRoute(doc, { id: 'old', reference: 'r2', fights: proposed });
    assert.deepEqual(next.fights.map(f => f.id), ['a', 'b', 'c', 'b-2']);
    assert.deepEqual(next.fights[3], { id: 'b-2', name: 'b 2', from: 'x', to: 'z' });
    assert.deepEqual(next.routes.map(r => [r.id, r.fights]), [['new', ['a', 'b', 'c']], ['old', ['a', 'b-2']]]);
    assert.throws(() => addRoute(next, { id: 'old', reference: 'r3', fights: [] }), /route old already exists/);
    // a file without routes becomes the catalogue plus its one route
    const legacy = addRoute({ reference: 'r1', fights: CAT }, { id: 'old', reference: 'r2', fights: proposed.slice(0, 1) });
    assert.deepEqual(routesOf(legacy).map(r => [r.id, r.fights.map(f => f.id)]), [['route', ['a', 'b', 'c']], ['old', ['a']]]);
  });

  // user, 2026-12-06: the same start and end milestone is the same fight, so a stretch the catalogue already has keeps its
  // fights (however the new route's reference run paused in it); a route keeps its milestone units
  // a stretch is between milestone units: the first milestone of a unit differs between runs (the rocket launcher or the
  // shotgun first), so start -> got:shotgun and start -> got:rocket-launcher in a unit of both are the same stretch
  test('addRoute matches stretches by milestone unit, not by which milestone of the unit came first', async () => {
    const { addRoute } = await import('../../scripts/lib/fights.mjs');
    const doc = { fights: [{ id: 'o', name: 'opening', from: 'start', to: 'rl' }],
      routes: [{ id: 'one', units: ['rl+sg', 'x'], fights: ['o'] }] };
    const next = addRoute(doc, { id: 'two', units: ['rl+sg', 'y'], fights: [{ id: 'o2', name: 'opening 2', from: 'start', to: 'sg' }] });
    assert.deepEqual(next.routes.at(-1).fights, ['o']);
    assert.equal(next.fights.length, 1);
  });

  test('addRoute: a stretch the catalogue has keeps its fights, whatever the new run split it into; units are kept', async () => {
    const { addRoute } = await import('../../scripts/lib/fights.mjs');
    const doc = { fights: CAT, routes: [{ id: 'new', reference: 'r1', units: ['x', 'y'], fights: ['a', 'b', 'c'] }] };
    // the new run cut x -> y in one piece (no pause): it is still fights b and c
    const proposed = [{ id: 'a', name: 'a', from: 'start', to: 'x' }, { id: 'q', name: 'q', from: 'x', to: 'y' },
      { id: 'w', name: 'w', from: 'y', to: 'exit' }];
    const next = addRoute(doc, { id: 'old', reference: 'r2', units: ['x', 'y', 'exit'], fights: proposed });
    assert.deepEqual(next.routes.at(-1), { id: 'old', reference: 'r2', units: ['x', 'y', 'exit'], fights: ['a', 'b', 'c', 'w'] });
    assert.deepEqual(next.fights.map(f => f.id), ['a', 'b', 'c', 'w']);
  });

  // regression: UV Speed's code is '' (2026-12-07); a route without cat is UV Max, so '' must be written
  test('regression: addRoute keeps an empty category code (UV Speed)', async () => {
    const { addRoute } = await import('../../scripts/lib/fights.mjs');
    const next = addRoute({ fights: CAT, routes: [] }, { id: 's', category: '', fights: [{ id: 'a', name: 'a', from: 'start', to: 'x' }] });
    assert.equal(next.routes.at(-1).cat, '');
    assert.equal(addRoute({ fights: CAT, routes: [] }, { id: 't', fights: [] }).routes.at(-1).cat, undefined);
  });
});
