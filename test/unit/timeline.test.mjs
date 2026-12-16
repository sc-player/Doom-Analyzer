// BL6 AC1-AC2: timeline(traceText) and milestones(timeline, lines) in scripts/lib/timeline.mjs (pure).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

const load = () => import('../../scripts/lib/timeline.mjs');

const HEADER = 'tic,type,x,y,z,angle,speed,sector,health,armor,weapon,kills,items,secrets,fwd,side,turn,buttons,detail';
const row = ({ tic, type = 'tic', x = 0, y = 0, sector = 0, health = 100, kills = 0, items = 0, secrets = 0, detail = '' }) =>
  `${tic},${type},${x.toFixed(2)},${y.toFixed(2)},0.00,90.00,0.000,${sector},${health},0,1,${kills},${items},${secrets},0,0,0,0,${detail}`;
const trace = (rows, eol = '\n') => [HEADER, ...rows.map(row)].join(eol) + eol;

// lines.json entries (only the fields milestones read)
const line = (id, trigger, action = 'Floor lower to lowest adjacent', tag = 3, special = 38) =>
  ({ id, special, tag, trigger, action });
const LINES = [
  line(10, 'W1'), line(11, 'S1', 'Door open stay', 4, 103), line(12, 'WR', 'Teleport', 0, 97),
  line(13, 'SR', 'Lift lower, wait, raise (fast)', 1, 123), line(14, 'DR', 'Door open, wait, close', 0, 1),
  line(15, 'D1', 'Door open stay', 0, 31), line(16, 'G1', 'Door open stay', 5, 46), line(17, 'GR', 'Floor raise', 6, 24),
  line(18, '-', 'Scroll texture left', 0, 48), line(19, 'W1', 'Generalized floor', 7, 24600),
];

describe('timeline (BL6 AC1)', () => {
  test('timeline merges consecutive tics in a sector into visits', async () => {
    const { timeline } = await load();
    const tl = timeline(trace([
      { tic: 0, sector: 5 }, { tic: 1, sector: 5 }, { tic: 2, sector: 6 }, { tic: 3, sector: 6 },
      { tic: 4, sector: 5 }, { tic: 5, sector: 7 },
    ]));
    assert.deepEqual(tl.visits, [
      { sector: 5, enter: 0, leave: 1 }, { sector: 6, enter: 2, leave: 3 },
      { sector: 5, enter: 4, leave: 4 }, { sector: 7, enter: 5, leave: 5 },
    ]);
    assert.deepEqual(tl.firstEntry, { 5: 0, 6: 2, 7: 5 });
    assert.equal(tl.lastTic, 5);
  });

  test('timeline keeps event rows in file order with tic, sector, position, health and detail', async () => {
    const { timeline } = await load();
    const tl = timeline(trace([
      { tic: 0, sector: 1 },
      { tic: 1, type: 'kill', x: 10.5, y: -20, sector: 1, kills: 1, detail: 'thing=TROO;type=11;tx=64;ty=-32' },
      { tic: 1, sector: 1, kills: 1 },
      { tic: 2, type: 'pickup', sector: 2, items: 1, detail: 'thing=MEDI;type=60;counted=1;tx=0;ty=0' },
      { tic: 2, sector: 2, kills: 1, items: 1 },
    ]));
    assert.deepEqual(tl.events.map(e => [e.tic, e.type]), [[1, 'kill'], [2, 'pickup']]);
    const k = tl.events[0];
    assert.deepEqual([k.sector, k.x, k.y, k.health, k.kills, k.items, k.secrets], [1, 10.5, -20, 100, 1, 0, 0]);
    assert.deepEqual(k.detail, { thing: 'TROO', type: '11', tx: '64', ty: '-32' });
  });

  test('event rows do not create or split visits', async () => {
    const { timeline } = await load();
    const tl = timeline(trace([
      { tic: 0, sector: 1 }, { tic: 1, type: 'damage', sector: 9, detail: 'amount=3;source=POSS;inflictor=POSS' },
      { tic: 1, sector: 1 },
    ]));
    assert.deepEqual(tl.visits, [{ sector: 1, enter: 0, leave: 1 }]);
    assert.deepEqual(tl.firstEntry, { 1: 0 });
  });

  test('timeline reads CRLF, blank lines and columns by header name', async () => {
    const { timeline } = await load();
    const text = trace([{ tic: 0, sector: 3 }, { tic: 1, sector: 4 }], '\r\n') + '\r\n';
    assert.deepEqual(timeline(text).visits, [{ sector: 3, enter: 0, leave: 0 }, { sector: 4, enter: 1, leave: 1 }]);
    const swapped = 'tic,sector,type,x,y,health,kills,items,secrets,detail\n0,8,tic,0,0,100,0,0,0,\n1,8,tic,0,0,100,0,0,0,\n';
    assert.deepEqual(timeline(swapped).visits, [{ sector: 8, enter: 0, leave: 1 }]);
  });

  test('timeline splits a detail value at the first = only', async () => {
    const { timeline } = await load();
    const tl = timeline(trace([{ tic: 0, type: 'death', detail: 'killer=A=B;inflictor=none;damage=4' }]));
    assert.deepEqual(tl.events[0].detail, { killer: 'A=B', inflictor: 'none', damage: '4' });
  });

  test('an empty or header-only trace gives an empty timeline', async () => {
    const { timeline } = await load();
    for (const text of ['', HEADER + '\n']) {
      assert.deepEqual(timeline(text), { lastTic: null, visits: [], firstEntry: {}, events: [] });
    }
  });
});

describe('milestones (BL6 AC2)', () => {
  test('milestones: keys, secrets, switches and the exit, in tic order with ids and labels', async () => {
    const { timeline, milestones } = await load();
    const tl = timeline(trace([
      { tic: 0, sector: 1 },
      { tic: 5, type: 'line_cross', sector: 1, detail: 'line=10;special=38;tag=3' },
      { tic: 9, type: 'key', sector: 2, detail: 'card=0' },
      { tic: 12, type: 'secret', sector: 193 },
      { tic: 20, type: 'line_use', sector: 3, detail: 'line=11;special=103;tag=4' },
      { tic: 30, type: 'exit', sector: 4, detail: 'secret=0' },
    ]));
    assert.deepEqual(milestones(tl, LINES), [
      { id: 'key:blue-card', tic: 9, kind: 'key', label: 'blue keycard' },
      { id: 'secret:193', tic: 12, kind: 'secret', label: 'secret sector 193' },
      { id: 'tag:4', tic: 20, kind: 'line', label: 'S1 Door open stay (tag 4, line 11)' },
      { id: 'exit', tic: 30, kind: 'exit', label: 'exit' },
    ]);
  });

  test('tagged lines are keyed by tag: the first activation of any line with that tag counts', async () => {
    const { timeline, milestones } = await load();
    const lines = [...LINES, line(20, 'S1', 'Floor lower to lowest adjacent', 4, 23), line(21, 'S1', 'Door open stay', 0, 103),
      line(22, 'S1', 'Door open stay', 0, 103)];
    const tl = timeline(trace([
      { tic: 1, type: 'line_use', detail: 'line=20;special=23;tag=4' },
      { tic: 2, type: 'line_use', detail: 'line=11;special=103;tag=4' },
      { tic: 3, type: 'line_use', detail: 'line=21;special=103;tag=0' },
      { tic: 4, type: 'line_use', detail: 'line=22;special=103;tag=0' },
    ]));
    assert.deepEqual(milestones(tl, lines).map(m => [m.id, m.tic, m.label]), [
      ['tag:4', 1, 'S1 Floor lower to lowest adjacent (tag 4, line 20)'],
      ['line:21', 3, 'S1 Door open stay (line 21)'], ['line:22', 4, 'S1 Door open stay (line 22)'],
    ]);
  });

  test('only one-shot switches you press or shoot (S1, G1) are milestones: walk-overs (W1, WR) and repeatable switches (SR, GR) are not', async () => {
    const { timeline, milestones } = await load();
    const tl = timeline(trace([
      { tic: 1, type: 'line_cross', detail: 'line=10;special=38;tag=3' },
      { tic: 2, type: 'line_cross', detail: 'line=12;special=97;tag=0' },
      { tic: 3, type: 'line_use', detail: 'line=13;special=123;tag=1' },
      { tic: 4, type: 'line_shoot', detail: 'line=17;special=24;tag=6' },
      { tic: 5, type: 'line_use', detail: 'line=11;special=103;tag=4' },
      { tic: 6, type: 'line_shoot', detail: 'line=16;special=46;tag=5' },
    ]));
    assert.deepEqual(milestones(tl, LINES).map(m => m.id), ['tag:4', 'tag:5']);
  });

  test('an exit switch is not a line milestone: the exit milestone covers it', async () => {
    const { timeline, milestones } = await load();
    const lines = [...LINES, { id: 30, special: 11, tag: 0, trigger: 'S1', category: 'exit', action: 'Exit level' }];
    const tl = timeline(trace([
      { tic: 1, type: 'line_use', detail: 'line=30;special=11;tag=0' },
      { tic: 1, type: 'exit', detail: 'secret=0' },
    ]));
    assert.deepEqual(milestones(tl, lines).map(m => m.id), ['exit']);
  });

  test('manual doors (DR, D1), untriggered specials and unknown lines are not milestones', async () => {
    const { timeline, milestones } = await load();
    const tl = timeline(trace([
      { tic: 1, type: 'line_use', detail: 'line=14;special=1;tag=0' },
      { tic: 2, type: 'line_use', detail: 'line=15;special=31;tag=0' },
      { tic: 3, type: 'line_cross', detail: 'line=18;special=48;tag=0' },
      { tic: 4, type: 'line_cross', detail: 'line=999;special=38;tag=1' },
      { tic: 5, type: 'line_cross', detail: 'line=19;special=24600;tag=7' },
    ]));
    assert.deepEqual(milestones(tl, LINES).map(m => m.id), []);
  });

  test('key colours and kinds: cards and skulls are distinct ids', async () => {
    const { timeline, milestones } = await load();
    const tl = timeline(trace([0, 1, 2, 3, 4, 5].map(card => ({ tic: card, type: 'key', detail: `card=${card}` }))));
    assert.deepEqual(milestones(tl, LINES).map(m => [m.id, m.label]), [
      ['key:blue-card', 'blue keycard'], ['key:yellow-card', 'yellow keycard'], ['key:red-card', 'red keycard'],
      ['key:blue-skull', 'blue skull key'], ['key:yellow-skull', 'yellow skull key'], ['key:red-skull', 'red skull key'],
    ]);
  });

  test('a secret exit has its own id; a secret sector counts once', async () => {
    const { timeline, milestones } = await load();
    const tl = timeline(trace([
      { tic: 1, type: 'secret', sector: 7 }, { tic: 2, type: 'secret', sector: 7 },
      { tic: 3, type: 'exit', detail: 'secret=1' },
    ]));
    assert.deepEqual(milestones(tl, LINES).map(m => [m.id, m.label]),
      [['secret:7', 'secret sector 7'], ['exit:secret', 'secret exit']]);
  });

  test('milestones accepts lines.json as an array or as { lines }', async () => {
    const { timeline, milestones } = await load();
    const tl = timeline(trace([{ tic: 1, type: 'line_cross', detail: 'line=10;special=38;tag=3' }]));
    assert.deepEqual(milestones(tl, { lines: LINES }), milestones(tl, LINES));
  });
});

// BL6 AC3: compareRuns(a, b), runs as { name, milestones: [{ id, tic }] }; a virtual 'start' anchor at tic 0.
const ms = (...pairs) => pairs.map(([id, tic]) => ({ id, tic, kind: 'x', label: id }));
const R = (name, ...pairs) => ({ name, milestones: ms(...pairs) });

describe('compareRuns (BL6 AC3)', () => {
  test('identical routes: one same segment per anchor with deltas and the running total', async () => {
    const { compareRuns } = await load();
    const a = R('a', ['k', 100], ['s', 250], ['exit', 400]);
    const b = R('b', ['k', 120], ['s', 260], ['exit', 450]);
    const c = compareRuns(a, b);
    assert.deepEqual(c.segments, [
      { from: 'start', to: 'k', kind: 'same', a: { startTic: 0, endTic: 100, tics: 100, ids: [] },
        b: { startTic: 0, endTic: 120, tics: 120, ids: [] }, deltaTics: 20, cumulativeTics: 20 },
      { from: 'k', to: 's', kind: 'same', a: { startTic: 100, endTic: 250, tics: 150, ids: [] },
        b: { startTic: 120, endTic: 260, tics: 140, ids: [] }, deltaTics: -10, cumulativeTics: 10 },
      { from: 's', to: 'exit', kind: 'same', a: { startTic: 250, endTic: 400, tics: 150, ids: [] },
        b: { startTic: 260, endTic: 450, tics: 190, ids: [] }, deltaTics: 40, cumulativeTics: 50 },
    ]);
    assert.deepEqual(c.total, { aTics: 400, bTics: 450, deltaTics: 50 });
  });

  test('a swapped pair becomes one route segment listing each run\'s milestones in between', async () => {
    const { compareRuns } = await load();
    const a = R('a', ['k', 100], ['x', 150], ['y', 200], ['s', 300], ['exit', 500]);
    const b = R('b', ['k', 100], ['y', 140], ['x', 190], ['s', 280], ['exit', 490]);
    const c = compareRuns(a, b);
    const route = c.segments.filter(s => s.kind === 'route');
    assert.equal(route.length, 1);
    const r = route[0];
    assert.equal(r.from, 'k');
    assert.equal(r.to, 's');
    assert.equal(r.a.tics, 200);
    assert.equal(r.b.tics, 180);
    assert.equal(r.deltaTics, -20);
    // adjacent route segments merge: the anchor LCS kept (x or y) is listed in between too
    assert.deepEqual([r.a.ids, r.b.ids], [['x', 'y'], ['y', 'x']]);
    assert.deepEqual(c.segments.map(s => s.to).at(-1), 'exit');
  });

  test('a milestone only one run hits makes a route segment', async () => {
    const { compareRuns } = await load();
    const a = R('a', ['k', 100], ['exit', 300]);
    const b = R('b', ['k', 90], ['sec', 150], ['exit', 320]);
    const c = compareRuns(a, b);
    assert.deepEqual(c.segments.map(s => [s.from, s.to, s.kind, s.a.ids, s.b.ids, s.deltaTics, s.cumulativeTics]), [
      ['start', 'k', 'same', [], [], -10, -10],
      ['k', 'exit', 'route', [], ['sec'], 30, 20],
    ]);
  });

  test('the running total always ends at the difference in final tics', async () => {
    const { compareRuns } = await load();
    const a = R('a', ['p', 10], ['q', 20], ['r', 30], ['exit', 40]);
    const b = R('b', ['r', 15], ['q', 25], ['p', 35], ['exit', 55]);
    const c = compareRuns(a, b);
    assert.equal(c.segments.at(-1).cumulativeTics, 15);
    assert.equal(c.segments.reduce((s, x) => s + x.deltaTics, 0), 15);
    assert.deepEqual(c.total, { aTics: 40, bTics: 55, deltaTics: 15 });
  });
});

// BL6 AC4: sectionTable(runs, pbName). A section is a pair of consecutive milestones (a virtual 'start' at tic 0 first);
// a run has a time for it only when it hits the two in a row.
describe('sectionTable (BL6 AC4)', () => {
  const runs = () => [
    R('pb', ['k', 100], ['s', 300], ['exit', 500]),
    R('r2', ['k', 90], ['s', 320], ['exit', 520]),
    R('r3', ['k', 110], ['s', 280], ['exit', 470]),
  ];

  test('every section of the PB route with PB, best, best run, median and the PB loss', async () => {
    const { sectionTable } = await load();
    const t = sectionTable(runs(), 'pb');
    assert.deepEqual(t.sections, [
      { from: 'start', to: 'k', runs: 3, pbTics: 100, bestTics: 90, bestRun: 'r2', medianTics: 100, pbLossTics: 10, onPbRoute: true },
      { from: 'k', to: 's', runs: 3, pbTics: 200, bestTics: 170, bestRun: 'r3', medianTics: 200, pbLossTics: 30, onPbRoute: true },
      { from: 's', to: 'exit', runs: 3, pbTics: 200, bestTics: 190, bestRun: 'r3', medianTics: 200, pbLossTics: 10, onPbRoute: true },
    ]);
    assert.deepEqual(t.pbRoute, { pbTics: 500, sumOfBestTics: 450, lossTics: 50 });
  });

  test('sections off the PB route follow, in order of first appearance, with pb null', async () => {
    const { sectionTable } = await load();
    const rs = [...runs(), R('alt', ['k', 95], ['x', 150], ['s', 290], ['exit', 480])];
    const t = sectionTable(rs, 'pb');
    assert.deepEqual(t.sections.map(s => [s.from, s.to, s.runs, s.pbTics, s.onPbRoute]), [
      ['start', 'k', 4, 100, true], ['k', 's', 3, 200, true], ['s', 'exit', 4, 200, true],
      ['k', 'x', 1, null, false], ['x', 's', 1, null, false],
    ]);
    assert.equal(t.sections[3].pbLossTics, null);
    assert.equal(t.sections[3].bestRun, 'alt');
  });

  test('median of an even count is the mean of the middle two; ties go to the first run listed', async () => {
    const { sectionTable } = await load();
    const rs = [R('pb', ['exit', 100]), R('b', ['exit', 80]), R('c', ['exit', 80]), R('d', ['exit', 130])];
    const s = sectionTable(rs, 'pb').sections[0];
    assert.equal(s.medianTics, 90);
    assert.equal(s.bestRun, 'b');
  });

  test('an unknown PB name is an error', async () => {
    const { sectionTable } = await load();
    assert.throws(() => sectionTable(runs(), 'nope'), /no run named nope/);
  });
});

// BL6 AC5: routeGroups(runs, pbName). Blocks = the route segments of every run compared with the PB; per block, each
// run that hits both anchors (from before to) has a variant: the milestones it hits in between.
describe('routeGroups (BL6 AC5)', () => {
  test('a swap gives one block with two variants, each with its runs, best and median', async () => {
    const { routeGroups } = await load();
    const rs = [
      R('pb', ['k', 100], ['x', 150], ['y', 200], ['s', 300], ['exit', 500]),
      R('r2', ['k', 100], ['y', 140], ['x', 190], ['s', 270], ['exit', 480]),
      R('r3', ['k', 90], ['x', 140], ['y', 190], ['s', 280], ['exit', 470]),
      R('r4', ['k', 95], ['y', 130], ['x', 180], ['s', 255], ['exit', 470]),
    ];
    const g = routeGroups(rs, 'pb');
    assert.deepEqual(g.blocks, [{
      from: 'k', to: 's',
      variants: [
        { ids: ['y', 'x'], runs: [{ name: 'r2', tics: 170 }, { name: 'r4', tics: 160 }], bestTics: 160, medianTics: 165, pb: false },
        { ids: ['x', 'y'], runs: [{ name: 'pb', tics: 200 }, { name: 'r3', tics: 190 }], bestTics: 190, medianTics: 195, pb: true },
      ],
    }]);
  });

  test('whole-run routes group runs with the same milestone order', async () => {
    const { routeGroups } = await load();
    const rs = [
      R('pb', ['a', 1], ['b', 2], ['exit', 3]), R('r2', ['b', 1], ['a', 2], ['exit', 4]), R('r3', ['a', 1], ['b', 3], ['exit', 5]),
    ];
    assert.deepEqual(routeGroups(rs, 'pb').routes, [
      { ids: ['a', 'b', 'exit'], runs: ['pb', 'r3'], bestTics: 3 },
      { ids: ['b', 'a', 'exit'], runs: ['r2'], bestTics: 4 },
    ]);
  });

  test('a run missing an anchor of a block has no variant there', async () => {
    const { routeGroups } = await load();
    const rs = [
      R('pb', ['k', 100], ['x', 150], ['s', 300], ['exit', 500]),
      R('r2', ['k', 100], ['z', 150], ['s', 290], ['exit', 490]),
      R('r3', ['x', 100], ['s', 200], ['exit', 400]),
    ];
    const b = routeGroups(rs, 'pb').blocks;
    // r3 skips k: its own block start -> x
    assert.deepEqual(b.map(x => `${x.from}>${x.to}`), ['start>x', 'k>s']);
    assert.deepEqual(b[1].variants.flatMap(v => v.runs.map(r => r.name)).sort(), ['pb', 'r2']);
  });

  test('runs on the same route as the PB give no blocks', async () => {
    const { routeGroups } = await load();
    const rs = [R('pb', ['k', 100], ['exit', 300]), R('r2', ['k', 90], ['exit', 320])];
    assert.deepEqual(routeGroups(rs, 'pb').blocks, []);
  });
});

// BL6 AC6: killBursts(runs, pbName, n) and pickupDiff(run, pb). Runs carry { name, milestones, events }.
const kill = (tic, thing = 'TROO') => ({ tic, type: 'kill', sector: 1, x: 0, y: 0, detail: { thing, type: '11', tx: '0', ty: '0' } });
const pickup = (tic, thing, tx, ty) => ({ tic, type: 'pickup', sector: 1, x: 0, y: 0,
  detail: { thing, type: '0', counted: '0', tx: String(tx), ty: String(ty) } });
const RE = (name, events, ...pairs) => ({ ...R(name, ...pairs), events });

describe('killBursts (BL6 AC6)', () => {
  test('per section, the fastest n kills of any run against the PB\'s fastest n there, biggest gain first', async () => {
    const { killBursts } = await load();
    const rs = [
      RE('pb', [kill(10), kill(20), kill(40), kill(110), kill(150), kill(190)], ['k', 100], ['exit', 300]),
      RE('r2', [kill(10), kill(15), kill(18), kill(120), kill(125), kill(200)], ['k', 100], ['exit', 300]),
    ];
    const b = killBursts(rs, 'pb', 3);
    assert.deepEqual(b, [
      { from: 'k', to: 'exit', n: 3, best: { run: 'r2', startTic: 120, tics: 80, things: ['TROO', 'TROO', 'TROO'] },
        pb: { startTic: 110, tics: 80 }, gainTics: 0 },
      { from: 'start', to: 'k', n: 3, best: { run: 'r2', startTic: 10, tics: 8, things: ['TROO', 'TROO', 'TROO'] },
        pb: { startTic: 10, tics: 30 }, gainTics: 22 },
    ].sort((x, y) => y.gainTics - x.gainTics));
  });

  test('a section where the PB kills fewer than n has pb null and no gain', async () => {
    const { killBursts } = await load();
    const rs = [
      RE('pb', [kill(10)], ['exit', 100]),
      RE('r2', [kill(10, 'SKEL'), kill(12, 'SKEL')], ['exit', 100]),
    ];
    assert.deepEqual(killBursts(rs, 'pb', 2), [
      { from: 'start', to: 'exit', n: 2, best: { run: 'r2', startTic: 10, tics: 2, things: ['SKEL', 'SKEL'] }, pb: null, gainTics: null },
    ]);
  });

  test('BL15: with opts.nameOf each burst also names its kills (best.names), in kill order', async () => {
    const { killBursts } = await load();
    const rs = [
      RE('pb', [kill(10)], ['exit', 100]),
      RE('r2', [kill(10, 'SKEL'), kill(12, 'SARG')], ['exit', 100]),
    ];
    const nameOf = e => ({ SKEL: 'revenant', SARG: 'demon' })[e.detail.thing];
    assert.deepEqual(killBursts(rs, 'pb', 2, { nameOf })[0].best,
      { run: 'r2', startTic: 10, tics: 2, things: ['SKEL', 'SARG'], names: ['revenant', 'demon'] });
  });
});

describe('pickupDiff (BL6 AC6)', () => {
  test('items one run takes and the other skips, keyed by thing and position, with the section', async () => {
    const { pickupDiff } = await load();
    const pb = RE('pb', [pickup(50, 'MEDI', 64, 32), pickup(150, 'SHEL', 0, 0)], ['k', 100], ['exit', 300]);
    const run = RE('r2', [pickup(40, 'MEDI', 64, 32), pickup(130, 'MEGA', -96, 512)], ['k', 90], ['exit', 280]);
    assert.deepEqual(pickupDiff(run, pb), {
      onlyRun: [{ thing: 'MEGA', tx: -96, ty: 512, tic: 130, from: 'k', to: 'exit', runTics: 190, pbTics: 200 }],
      onlyPb: [{ thing: 'SHEL', tx: 0, ty: 0, tic: 150, from: 'k', to: 'exit', runTics: 190, pbTics: 200 }],
    });
  });

  test('an item taken after the last milestone has no section (from and to are null)', async () => {
    const { pickupDiff } = await load();
    const pb = RE('pb', [], ['k', 100], ['exit', 300]);
    const run = RE('r2', [pickup(400, 'MEGA', 1, 2)], ['k', 90], ['exit', 280]);
    assert.deepEqual(pickupDiff(run, pb).onlyRun, [{ thing: 'MEGA', tx: 1, ty: 2, tic: 400, from: null, to: null, runTics: null, pbTics: null }]);
  });

  test('a section the other run does not have gives null for its time', async () => {
    const { pickupDiff } = await load();
    const pb = RE('pb', [], ['k', 100], ['exit', 300]);
    const run = RE('r2', [pickup(130, 'MEGA', 1, 2)], ['x', 90], ['exit', 280]);
    const d = pickupDiff(run, pb);
    assert.deepEqual([d.onlyRun[0].from, d.onlyRun[0].to, d.onlyRun[0].runTics, d.onlyRun[0].pbTics], ['x', 'exit', 190, null]);
  });
});

// BL7+BL8 AC2 (every visit): regionRoute(regionByTic): every visit to a region in order. Visits under 18 tics are left out,
// except for a region that is only ever visited briefly (its first brief visit stays); visits to the same region that
// end up next to each other join.
const ticsOf = spec => spec.flatMap(([r, n]) => Array(n).fill(r));

describe('regionRoute (BL7+BL8 AC2)', () => {
  test('regions in the order they are entered, with entry tic and the tics of that visit', async () => {
    const { regionRoute } = await load();
    assert.deepEqual(regionRoute(ticsOf([['a', 30], ['b', 40], ['c', 20]])), [
      { region: 'a', enter: 0, tics: 30 }, { region: 'b', enter: 30, tics: 40 }, { region: 'c', enter: 70, tics: 20 },
    ]);
  });

  test('a brief visit (under 18 tics) to a region visited for real later is left out', async () => {
    const { regionRoute } = await load();
    // a, cuts through the corner of c for 5 tics, b, then c for real
    const r = regionRoute(ticsOf([['a', 30], ['c', 5], ['b', 40], ['c', 30]]));
    assert.deepEqual(r.map(x => [x.region, x.enter, x.tics]), [['a', 0, 30], ['b', 35, 40], ['c', 75, 30]]);
  });

  test('a region only ever visited briefly keeps its brief visit', async () => {
    const { regionRoute } = await load();
    const r = regionRoute(ticsOf([['a', 30], ['c', 5], ['b', 40]]));
    assert.deepEqual(r.map(x => [x.region, x.enter]), [['a', 0], ['c', 30], ['b', 35]]);
  });

  test('every return to a region is a new visit; tics without a region are skipped', async () => {
    const { regionRoute } = await load();
    const r = regionRoute(ticsOf([['a', 20], [null, 3], ['b', 20], ['a', 20], ['b', 25]]));
    assert.deepEqual(r.map(x => [x.region, x.enter, x.tics]), [['a', 0, 20], ['b', 23, 20], ['a', 43, 20], ['b', 63, 25]]);
  });

  test('a visit to the same region on both sides of a left-out brief visit is one visit', async () => {
    const { regionRoute } = await load();
    // a, brushes b for 4 tics, back in a; b is visited for real later
    const r = regionRoute(ticsOf([['a', 20], ['b', 4], ['a', 20], ['b', 30]]));
    assert.deepEqual(r.map(x => [x.region, x.enter, x.tics]), [['a', 0, 44], ['b', 44, 30]]);
  });
});

// AC3: regionRouteGroups(runs, pbName): runs { name, regionByTic, milestones }
describe('regionRouteGroups (BL7+BL8 AC3)', () => {
  test('runs grouped by region route, fastest group first, each with its best time and sum of best', async () => {
    const { regionRouteGroups } = await load();
    const run = (name, spec, ms) => ({ name, regionByTic: ticsOf(spec), milestones: ms.map(([id, tic]) => ({ id, tic })) });
    const runs = [
      run('pb', [['a', 30], ['b', 40], ['c', 30]], [['k', 30], ['exit', 100]]),
      run('r2', [['a', 20], ['c', 40], ['b', 45]], [['k', 20], ['exit', 105]]),
      run('r3', [['a', 25], ['b', 45], ['c', 32]], [['k', 25], ['exit', 102]]),
    ];
    const g = regionRouteGroups(runs, 'pb');
    assert.deepEqual(g.routes.map(x => [x.regions, x.runs, x.bestTics, x.sumOfBestTics]), [
      [['a', 'b', 'c'], ['pb', 'r3'], 100, 95], [['a', 'c', 'b'], ['r2'], 105, 105],
    ]);
    // the routes differ after region a: one block from a, with both variants
    assert.equal(g.blocks.length, 1);
    assert.equal(g.blocks[0].from, 'a');
    assert.equal(g.blocks[0].variants.length, 2);
  });
});

// AC4: deathsByRegion(attempts, regionAt)
describe('deathsByRegion (BL7+BL8 AC4)', () => {
  const att = (o) => ({ file: 'x.lmp', endTic: '100', endSector: '1', cause: 'death', killer: 'TROO', endX: '0', endY: '0',
    deathX: '0', deathY: '0', deathTic: '90', ...o });
  test('per region: attempts ended, deaths, resets, top killers and the median end time, most attempts first', async () => {
    const { deathsByRegion } = await load();
    const at = (sector, x) => (x >= 100 ? 'hall' : 'yard');
    const rows = [
      att({ deathX: '150', killer: 'SKEL', endTic: '300' }), att({ deathX: '120', killer: 'SKEL', endTic: '500' }),
      att({ deathX: '110', killer: 'TROO', endTic: '400' }), att({ cause: 'reset', killer: '', deathX: '', deathY: '', endX: '10', endTic: '50' }),
      att({ deathX: '20', killer: 'player', endTic: '70' }),
    ];
    assert.deepEqual(deathsByRegion(rows, at), [
      { region: 'hall', attempts: 3, deaths: 3, resets: 0, killers: [{ killer: 'SKEL', n: 2 }, { killer: 'TROO', n: 1 }], medianEndTic: 400 },
      { region: 'yard', attempts: 2, deaths: 1, resets: 1, killers: [{ killer: 'player', n: 1 }], medianEndTic: 60 },
    ]);
  });

  test('a death without a position (older traces) uses the end position; no region at all is region null', async () => {
    const { deathsByRegion } = await load();
    const rows = [att({ deathX: '', deathY: '', endX: '150' })];
    assert.equal(deathsByRegion(rows, (s, x) => (x >= 100 ? 'hall' : null))[0].region, 'hall');
    assert.equal(deathsByRegion([att({ deathX: '5' })], () => null)[0].region, null);
  });
});

describe('regionRouteGroups with only some regions (BL7+BL8 AC3)', () => {
  test('opts.only: routes count only those regions (e.g. the named ones); others are ignored', async () => {
    const { regionRouteGroups } = await load();
    const run = (name, spec, end) => ({ name, regionByTic: ticsOf(spec), milestones: [{ id: 'exit', tic: end }] });
    // the runs differ only in the order of the unnamed regions x and y
    const runs = [run('pb', [['a', 20], ['x', 20], ['y', 20], ['b', 20]], 80), run('r2', [['a', 20], ['y', 20], ['x', 20], ['b', 20]], 82)];
    assert.equal(regionRouteGroups(runs, 'pb').routes.length, 2);
    const g = regionRouteGroups(runs, 'pb', { only: new Set(['a', 'b']) });
    assert.deepEqual(g.routes.map(x => [x.regions, x.runs]), [[['a', 'b'], ['pb', 'r2']]]);
    assert.deepEqual(g.blocks, []);
  });
});

describe('regionRouteGroups with repeat visits (BL7+BL8 AC3)', () => {
  test('a route that goes back through a region is its own route; blocks number repeat visits', async () => {
    const { regionRouteGroups } = await load();
    const run = (name, spec, end) => ({ name, regionByTic: ticsOf(spec), milestones: [{ id: 'exit', tic: end }] });
    const runs = [run('pb', [['a', 20], ['b', 20], ['c', 20]], 60), run('r2', [['a', 20], ['b', 20], ['a', 20], ['c', 20]], 80)];
    const g = regionRouteGroups(runs, 'pb');
    assert.deepEqual(g.routes.map(x => [x.regions, x.runs]), [[['a', 'b', 'c'], ['pb']], [['a', 'b', 'a', 'c'], ['r2']]]);
    assert.equal(g.blocks.length, 1);
    assert.deepEqual(g.blocks[0].variants.map(v => v.ids), [[], ['a#2']]);
  });
});

// Routes with items: routeWithItems(regionByTic, events): the visits of regionRoute plus a step for the first time each
// weapon is obtained and for every key, in tic order (an item at the same tic as a visit's entry comes after it).
describe('routeWithItems', () => {
  const pick = (tic, thing) => ({ tic, type: 'pickup', detail: { thing } });
  const key = (tic, card) => ({ tic, type: 'key', detail: { card: String(card) } });

  test('weapons (first time per weapon) and keys become steps between the visits', async () => {
    const { routeWithItems } = await load();
    const r = routeWithItems(ticsOf([['a', 30], ['b', 40], ['c', 30]]), [
      pick(10, 'SGN2'), pick(12, 'SHEL'), pick(40, 'SGN2'), key(50, 0), pick(80, 'MGUN'), key(85, 3),
    ]);
    assert.deepEqual(r.map(x => x.kind === 'visit' ? ['visit', x.region, x.enter] : [x.kind, x.item, x.tic]), [
      ['visit', 'a', 0], ['weapon', 'super shotgun', 10], ['visit', 'b', 30], ['key', 'blue keycard', 50],
      ['visit', 'c', 70], ['weapon', 'chaingun', 80], ['key', 'blue skull key', 85],
    ]);
  });

  test('every weapon sprite has a name; unknown pickups and ammo are not steps', async () => {
    const { routeWithItems } = await load();
    const r = routeWithItems(ticsOf([['a', 100]]), ['SHOT', 'SGN2', 'MGUN', 'LAUN', 'PLAS', 'BFUG', 'CSAW', 'CLIP', 'MEDI'].map((s, i) => pick(i + 1, s)));
    assert.deepEqual(r.filter(x => x.kind === 'weapon').map(x => x.item),
      ['shotgun', 'super shotgun', 'chaingun', 'rocket launcher', 'plasma rifle', 'BFG9000', 'chainsaw']);
  });
});

describe('regionRouteGroups with items', () => {
  test('a weapon taken at a different point is a route difference', async () => {
    const { regionRouteGroups } = await load();
    const run = (name, spec, events, end) => ({ name, regionByTic: ticsOf(spec), events, milestones: [{ id: 'exit', tic: end }] });
    const runs = [
      run('pb', [['a', 30], ['b', 30]], [{ tic: 5, type: 'pickup', detail: { thing: 'SGN2' } }], 60),
      run('r2', [['a', 30], ['b', 30]], [{ tic: 40, type: 'pickup', detail: { thing: 'SGN2' } }], 62),
    ];
    const g = regionRouteGroups(runs, 'pb');
    assert.equal(g.routes.length, 2);
    assert.deepEqual(g.routes.map(x => x.regions), [['a', 'got:super shotgun', 'b'], ['a', 'b', 'got:super shotgun']]);
  });
});

describe('routeIds', () => {
  test('route steps as comparable milestones: repeat visits numbered, items as got:<item>', async () => {
    const { routeIds } = await load();
    const steps = [{ kind: 'visit', region: 'a', enter: 0 }, { kind: 'weapon', item: 'chaingun', tic: 5 },
      { kind: 'visit', region: 'b', enter: 10 }, { kind: 'visit', region: 'a', enter: 20 }];
    assert.deepEqual(routeIds(steps), [{ id: 'a', tic: 0 }, { id: 'got:chaingun', tic: 5 }, { id: 'b', tic: 10 }, { id: 'a#2', tic: 20 }]);
  });
});

// BL15 (b): kills and damage taken per compare stretch
describe('stretchTotals (BL15 b)', () => {
  const dmg = (tic, amount) => ({ tic, type: 'damage', detail: { amount: String(amount), source: 'TROO', inflictor: 'BAL1' } });
  const ev = [kill(5), dmg(8, 3), kill(10), dmg(10, 20), { tic: 12, type: 'pickup', detail: { thing: 'MEDI' } }, kill(20), dmg(25, 7)];

  test('kills and summed damage amounts from start (inclusive) to end (exclusive)', async () => {
    const { stretchTotals } = await load();
    assert.deepEqual(stretchTotals(ev, 0, 10), { kills: 1, damage: 3 });
    assert.deepEqual(stretchTotals(ev, 10, 20), { kills: 1, damage: 20 });
    assert.deepEqual(stretchTotals(ev, 20, 30), { kills: 1, damage: 7 });
    assert.deepEqual(stretchTotals(ev, 30, 40), { kills: 0, damage: 0 });
  });

  test('a damage row without a number counts as 0; no events is all zero', async () => {
    const { stretchTotals } = await load();
    assert.deepEqual(stretchTotals([{ tic: 1, type: 'damage', detail: {} }], 0, 5), { kills: 0, damage: 0 });
    assert.deepEqual(stretchTotals(undefined, 0, 5), { kills: 0, damage: 0 });
  });
});

describe('milestoneCount (BL24 AC8)', () => {
  const MS_LINES = [
    { id: 10, tag: 3, trigger: 'S1', special: 38 },
    { id: 11, tag: 4, trigger: 'S1', special: 103 },
  ];
  const useRow = (tic, id, special, tag) => ({ tic, type: 'line_use', detail: `line=${id};special=${special};tag=${tag}` });
  const tics = n => Array.from({ length: n + 1 }, (_, tic) => ({ tic }));
  const sorted = rows => rows.sort((a, b) => a.tic - b.tic);
  const FULL = trace(sorted([...tics(100), useRow(20, 10, 38, 3), useRow(60, 11, 103, 4),
    { tic: 100, type: 'exit', detail: 'secret=0' }]));

  test('milestoneCount is the length of milestones(timeline(text), lines)', async () => {
    const { milestoneCount, milestones, timeline } = await load();
    assert.equal(milestoneCount(FULL, MS_LINES), 3);
    assert.equal(milestoneCount(FULL, MS_LINES), milestones(timeline(FULL), MS_LINES).length);
  });

  test('milestoneCount counts only what needs no lines when lines is empty', async () => {
    const { milestoneCount } = await load();
    assert.equal(milestoneCount(FULL, []), 1);
  });

  test('milestoneCount takes the { lines } form of lines.json', async () => {
    const { milestoneCount } = await load();
    assert.equal(milestoneCount(FULL, { lines: MS_LINES }), 3);
  });

  test('milestoneCount of a trace with no events is 0', async () => {
    const { milestoneCount } = await load();
    assert.equal(milestoneCount(trace(tics(100)), MS_LINES), 0);
  });

  test('milestoneCount counts a tag once however many lines or times it fires', async () => {
    const { milestoneCount } = await load();
    const text = trace(sorted([...tics(100), useRow(20, 10, 38, 3), useRow(30, 10, 38, 3)]));
    assert.equal(milestoneCount(text, MS_LINES), 1);
  });
});
