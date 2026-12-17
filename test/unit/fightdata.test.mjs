// Fight data (user, 2026-12-06): generated data for analysis, not analysis. A route is an ordered list of milestones and
// fights; each milestone and fight is a catalogue entry with totals over every run and attempt (an attempt counts once),
// and each (route, item) instance has the data of the runs on that route (an attempt counts on every route its completed
// milestones match). Pure: runs in, data out.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

const load = () => import('../../scripts/lib/fightdata.mjs');

// two routes from the start: a > b > exit and a > c > exit; fights: f0 start->a (shared), fb a->b, fb2 b->exit, fc a->c, fc2 c->exit
const doc = {
  fights: [
    { id: 'f0', name: 'opening', from: 'start', to: 'a' },
    { id: 'fb', name: 'to b', from: 'a', to: 'b' }, { id: 'fb2', name: 'b to exit', from: 'b', to: 'exit' },
    { id: 'fc', name: 'to c', from: 'a', to: 'c' }, { id: 'fc2', name: 'c to exit', from: 'c', to: 'exit' },
  ],
  routes: [
    { id: 'rb', reference: 'run1', units: ['a', 'b', 'exit'], fights: ['f0', 'fb', 'fb2'] },
    { id: 'rc', reference: 'run2', units: ['a', 'c', 'exit'], fights: ['f0', 'fc', 'fc2'] },
  ],
};
// a run: milestones [[id, tic]], how it ended, kills [[tic, id, thing]]; state: health = 100 - tic / 10
const run = (name, kind, end, endTic, ms, kills = []) => ({
  name, kind, end, endTic,
  ms: ms.map(([id, tic]) => ({ id, tic })),
  units: ms.map(([id, tic]) => ({ key: id, tic, end: tic })),
  visits: [], kills: kills.map(([tic, id, thing]) => ({ tic, id, thing })),
  stateAt: tic => ({ health: 100 - Math.floor(tic / 10), armor: 0, weapon: 2, ammo: { clip: 50, shell: 0, misl: 0, cell: 0 },
    weapons: ['pistol'] }),
});
const runs = () => [
  run('run1', 'run', 'exit', 300, [['a', 100], ['b', 200], ['exit', 300]], [[50, 1, 'POSS'], [150, 2, 'TROO']]),
  run('run2', 'run', 'exit', 280, [['a', 90], ['c', 180], ['exit', 280]], [[40, 1, 'POSS'], [120, 3, 'SARG']]),
  run('d0', 'attempt', 'death', 60, []),                                  // died in the opening (shared): on both routes
  run('d1', 'attempt', 'death', 150, [['a', 95]]),                        // past a, before b or c: undecided between fb and fc
  run('d2', 'attempt', 'reset', 250, [['a', 99], ['b', 210]]),           // on rb, reset in fb2
  run('d3', 'attempt', 'death', 230, [['a', 92], ['c', 190]]),           // on rc, died in fc2
  run('x', 'attempt', 'death', 40, [['q', 20]]),                          // matches no route
];

describe('fightData', () => {
  test('the catalogue: every fight once, with totals over every run and attempt (an attempt counts once)', async () => {
    const { fightData } = await load();
    const d = fightData({ doc, runs: runs() });
    const f = id => d.fights.find(x => x.id === id);
    // f0: through by run1, run2, d1, d2, d3 (5); d0 completed no unit, so it is credited with no fight (BL27)
    assert.deepEqual([f('f0').entered, f('f0').through, f('f0').died, f('f0').reset], [5, 5, 0, 0]);
    assert.deepEqual([f('f0').best, f('f0').bestRun], [90, 'run2']);
    // d1 died after a: fb on one route, fc on the other; counted as undecided on both, died on neither
    assert.deepEqual([f('fb').died, f('fb').undecided, f('fc').died, f('fc').undecided], [0, 1, 0, 1]);
    assert.deepEqual([f('fb2').reset, f('fc2').died], [1, 1]);
    // cast: the things killed in the fight, with how many runs killed each there
    assert.deepEqual(f('f0').cast, [{ id: 1, thing: 'POSS', runs: 2 }]);
  });

  test('milestones: reached by how many runs and attempts, best and median time', async () => {
    const { fightData } = await load();
    const d = fightData({ doc, runs: runs() });
    const a = d.milestones.find(m => m.id === 'a');
    assert.deepEqual([a.reached, a.best, a.bestRun], [5, 90, 'run2']);   // d0 died before it
    assert.equal(d.milestones.find(m => m.id === 'q'), undefined);    // only milestones on a route
  });

  test('routes: ordered milestones and fights, each instance with the runs on that route (died here per route)', async () => {
    const { fightData } = await load();
    const d = fightData({ doc, runs: runs() });
    const rb = d.routes.find(r => r.id === 'rb');
    assert.deepEqual(rb.items.map(i => `${i.kind}:${i.id}`), ['milestone:start', 'fight:f0', 'milestone:a', 'fight:fb', 'milestone:b', 'fight:fb2', 'milestone:exit']);
    assert.deepEqual([rb.finished, rb.runs, rb.attempts], [true, ['run1'], ['d1', 'd2']]);
    const it = id => rb.items.find(i => i.kind === 'fight' && i.id === id);
    // on this route d1 died in fb (unambiguous per route); d2 reset in fb2; d0 completed no unit and is on no route (BL27)
    assert.deepEqual([it('f0').entered, it('f0').through, it('f0').died], [3, 3, 0]);
    assert.deepEqual([it('fb').entered, it('fb').through, it('fb').died, it('fb').reset], [3, 2, 1, 0]);
    assert.deepEqual([it('fb2').entered, it('fb2').through, it('fb2').reset], [2, 1, 1]);
    // the state going in, from the fastest run through it and as medians over every run that entered
    assert.deepEqual(it('fb').stateIn.best, { run: 'run1', health: 90, armor: 0, weapon: 2, ammo: { clip: 50, shell: 0, misl: 0, cell: 0 }, weapons: ['pistol'] });
    assert.equal(it('fb').stateIn.median.health, 91);                 // entered at 100 (run1), 95 (d1), 99 (d2): 90, 91, 91
    assert.deepEqual(rb.items.find(i => i.kind === 'milestone' && i.id === 'b').reached, 2);
    assert.equal(rb.items.find(i => i.kind === 'milestone' && i.id === 'start').reached, 3);   // run1, d1, d2
  });

  test('attempts: the routes each matches, the fights it got through, and where it ended', async () => {
    const { fightData } = await load();
    const d = fightData({ doc, runs: runs() });
    const at = n => d.attempts.find(a => a.name === n);
    // d0 completed no unit: on no route, through no fight, ended in none (BL27)
    assert.deepEqual([at('d0').routes, at('d0').through, at('d0').endedIn], [[], [], null]);
    // where it ended: the fight, when it entered it, its time and kills there
    assert.deepEqual(at('d1').endedIn, { fight: null, undecided: ['fb', 'fc'], tic: 150, cause: 'death' });
    assert.deepEqual(at('d3').through.map(c => c.fight), ['f0', 'fc']);
    assert.deepEqual(at('x').routes, []);
    assert.deepEqual(d.summary, { runs: 2, attempts: 5, onRoutes: 3, noRoute: 2, undecided: 1, pastRoute: 0 });
  });

  test('an attempt with milestones reached but no completed unit is on no route and credited with no fight', async () => {
    const { fightData } = await load();
    const m1 = run('m1', 'attempt', 'death', 150, [['a', 100]]);
    m1.units = [];
    const d = fightData({ doc, runs: [run('run1', 'run', 'exit', 300, [['a', 100], ['b', 200], ['exit', 300]]),
      run('run2', 'run', 'exit', 280, [['a', 90], ['c', 180], ['exit', 280]]), m1] });
    const a = d.attempts.find(x => x.name === 'm1');
    assert.deepEqual([a.routes, a.through, a.endedIn], [[], [], null]);
    assert.deepEqual(d.routes.map(r => r.attempts), [[], []]);
    const f0 = d.fights.find(f => f.id === 'f0');
    assert.deepEqual([f0.entered, f0.through, f0.died, f0.reset, f0.undecided], [2, 2, 0, 0, 0]);
    assert.deepEqual(d.summary, { runs: 2, attempts: 1, onRoutes: 0, noRoute: 1, undecided: 0, pastRoute: 0 });
  });

  test('with no finished route an attempt with no completed unit is on no route either', async () => {
    const { fightData } = await load();
    const d2 = { fights: [{ id: 'g0', from: 'start', to: 'a' }, { id: 'g1', from: 'a', to: 'z' }],
      routes: [{ id: 'rz', units: ['a', 'z'], fights: ['g0', 'g1'] }] };
    const d = fightData({ doc: d2, runs: [run('e', 'attempt', 'reset', 30, [])] });
    assert.deepEqual([d.attempts[0].routes, d.attempts[0].endedIn], [[], null]);
    assert.deepEqual(d.routes[0].attempts, []);
    const g0 = d.fights.find(f => f.id === 'g0');
    assert.deepEqual([g0.entered, g0.died, g0.reset], [0, 0, 0]);
    assert.deepEqual(d.summary, { runs: 0, attempts: 1, onRoutes: 0, noRoute: 1, undecided: 0, pastRoute: 0 });
  });

  // an attempt that died right after routes part matches both: the regions it went through after its last milestone,
  // against the regions each candidate fight covers in the runs through it, decide where it was going
  test('an ending undecided by milestones is decided by the regions it went through, when they tell the fights apart', async () => {
    const { fightData } = await load();
    const rs = runs();
    const v = (name, visits) => { rs.find(r => r.name === name).visits = visits.map(([region, enter]) => ({ region, enter })); };
    v('run1', [['hall', 0], ['b-room', 120]]);
    v('run2', [['hall', 0], ['c-room', 110]]);
    v('d1', [['hall', 0], ['b-room', 130]]);                   // after a it went into b-room: on its way to b
    const d = fightData({ doc, runs: rs });
    const d1 = d.attempts.find(a => a.name === 'd1');
    assert.deepEqual(d1.endedIn, { fight: 'fb', tic: 150, cause: 'death', start: 95, tics: 55, kills: 0, decidedBy: 'regions' });
    assert.deepEqual([d.fights.find(f => f.id === 'fb').died, d.fights.find(f => f.id === 'fb').undecided], [1, 0]);
    assert.equal(d.summary.undecided, 0);
  });

  test('an attempt that died after the last milestone of an attempts-only route ended past the route', async () => {
    const { fightData } = await load();
    const d2 = { fights: [{ id: 'g0', from: 'start', to: 'a' }, { id: 'g1', from: 'a', to: 'z' }],
      routes: [{ id: 'rz', units: ['a', 'z'], fights: ['g0', 'g1'] }] };
    const d = fightData({ doc: d2, runs: [run('p', 'attempt', 'death', 300, [['a', 50], ['z', 200]])] });
    assert.deepEqual(d.attempts[0].endedIn, { fight: null, pastRoute: true, tic: 300, cause: 'death' });
    assert.deepEqual([d.summary.undecided, d.summary.pastRoute], [0, 1]);
  });

  test('a milestone unit of several milestones another route has as one counts as one (the same route)', async () => {
    const { fightData } = await load();
    const d2 = { fights: [{ id: 'g0', from: 'start', to: 'a' }, { id: 'g1', from: 'b', to: 'exit' }],
      routes: [{ id: 'r', units: ['a+b', 'exit'], fights: ['g0', 'g1'] }] };
    const r = run('y', 'attempt', 'death', 200, [['a', 10], ['b', 90]]);
    r.units = [{ key: 'a', tic: 10, end: 10 }, { key: 'b', tic: 90, end: 90 }];
    const d = fightData({ doc: d2, runs: [r] });
    assert.deepEqual(d.attempts[0].routes, ['r']);
  });

  // R10 (user, 2026-12-17; Holy Hell MAP01): another route's joined unit must not merge a run's separate units into a stranger
  test('regression: a finished run stays on its route when another route joins two units the run keeps apart', async () => {
    const { fightData } = await load();
    const d3 = { fights: [{ id: 'g0', from: 'start', to: 'a' }, { id: 'g1', from: 'a', to: 'b' }, { id: 'g2', from: 'b', to: 'exit' }, { id: 'h1', from: 'a', to: 'exit' }],
      routes: [{ id: 'sep', units: ['a', 'b', 'exit'], fights: ['g0', 'g1', 'g2'] },    // a and b apart: the finished route
        { id: 'joined', units: ['a+b', 'exit'], fights: ['g0', 'h1'] }] };         // a and b under 2 s apart in some attempt
    const fin = run('fin', 'run', 'exit', 300, [['a', 100], ['b', 200], ['exit', 300]]);
    const d = fightData({ doc: d3, runs: [fin] });
    assert.deepEqual(d.runs[0].routes, ['sep'], 'the run is on the route with its own units');
    assert.deepEqual(d.routes.find(r => r.id === 'sep').runs, ['fin']);
  });

  test('a finished run that joined two units is on the route that has them apart (the run\'s joins apply to the route)', async () => {
    const { fightData } = await load();
    const d3 = { fights: [{ id: 'g0', from: 'start', to: 'a' }, { id: 'g1', from: 'b', to: 'exit' }],
      routes: [{ id: 'sep', units: ['a', 'b', 'exit'], fights: ['g0', 'g1'] }] };
    const fin = run('fin', 'run', 'exit', 300, [['a', 100], ['b', 130], ['exit', 300]]);
    fin.units = [{ key: 'a+b', tic: 100, end: 130 }, { key: 'exit', tic: 300, end: 300 }];
    const d = fightData({ doc: d3, runs: [fin] });
    assert.deepEqual(d.runs[0].routes, ['sep']);
  });
});

describe('stateFromTrace', () => {
  test('the last row at or before a tic gives health, armor, weapon and ammo; weapons owned from the got: milestones', async () => {
    const { stateFromTrace } = await load();
    const text = ['tic,type,health,armor,weapon,ammo_clip,ammo_shell,ammo_misl,ammo_cell,detail',
      '0,state,100,0,1,50,0,0,0,', '40,pickup,100,0,1,50,8,0,0,thing=SHOT', '60,state,80,25,2,50,8,0,0,'].join('\n');
    const at = stateFromTrace(text, [{ id: 'got:shotgun', tic: 40 }]);
    assert.deepEqual(at(10), { health: 100, armor: 0, weapon: 1, ammo: { clip: 50, shell: 0, misl: 0, cell: 0 }, weapons: ['fist', 'pistol'] });
    assert.deepEqual(at(60), { health: 80, armor: 25, weapon: 2, ammo: { clip: 50, shell: 8, misl: 0, cell: 0 }, weapons: ['fist', 'pistol', 'shotgun'] });
    assert.equal(stateFromTrace(text.split('\n')[0])(5), null);
  });
});

// BL24 AC4: fightData uses the shared prefix rule: an attempt is on an unfinished route too when it starts it.
describe('fightData attempts on finished and unfinished routes (BL24 AC4)', () => {
  test('an attempt is on an unfinished route as well as on the finished one it starts', async () => {
    const { fightData } = await load();
    const d2 = { fights: [{ id: 'g0', from: 'start', to: 'a' }, { id: 'g1', from: 'a', to: 'b' }, { id: 'g2', from: 'b', to: 'exit' }],
      routes: [{ id: 'rf', units: ['a', 'b', 'exit'], fights: ['g0', 'g1', 'g2'] }, { id: 'ru', units: ['a', 'b'], fights: ['g0', 'g1'] }] };
    const rs = [run('run1', 'run', 'exit', 400, [['a', 50], ['b', 200], ['exit', 400]]),
      run('p', 'attempt', 'death', 300, [['a', 50], ['b', 200]])];
    const d = fightData({ doc: d2, runs: rs });
    assert.deepEqual(d.attempts.find(a => a.name === 'p').routes, ['rf', 'ru']);
    assert.deepEqual(d.routes.find(r => r.id === 'ru').attempts, ['p']);
    assert.equal(d.summary.onRoutes, 1);
  });
});
