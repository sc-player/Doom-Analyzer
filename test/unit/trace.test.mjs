import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as tr from '../../scripts/lib/trace.mjs';

// Namespace import: a missing export fails only the tests that call it.
const parseTrace = (...a) => tr.parseTrace(...a);
const checkTrace = (...a) => tr.checkTrace(...a);

const HEADER = 'tic,type,x,y,z,angle,speed,sector,health,armor,weapon,kills,items,secrets,fwd,side,turn,buttons,detail';
// Fork row: constant player filler around the columns the parser reads.
const row = ({ tic, type, sector = 0, kills = 0, items = 0, secrets = 0, detail = '' }) =>
  `${tic},${type},64.00,64.00,0.00,90.00,0.000,${sector},100,0,1,${kills},${items},${secrets},0,0,0,0,${detail}`;
const KILL_ROW = row({ tic: 12, type: 'kill', sector: 1, kills: 3, items: 2, secrets: 1, detail: 'thing=POSS;type=1;tx=190;ty=30' });

// Synthetic engine table: indices deliberately differ from the real engine (63/77/73),
// so a hard-coded mobjtype index fails.
const ENTRIES = [{ mt: 'MT_PLAYER' }, { mt: 'MT_POSSESSED' }, { mt: 'MT_CLIP' }, { mt: 'MT_SHOTGUN' }, { mt: 'MT_CHAINGUN' }, { mt: 'MT_MISC10' }];
const T = { POSSESSED: 1, CLIP: 2, SHOTGUN: 3, CHAINGUN: 4, MISC10: 5 };

const NAMES = [
  'trace kills == map UV kill total',
  'trace secrets <= map secret total',
  'every traced line exists with same special+tag',
  'kills per monster type match placed monsters',
  'traced secret events happen in secret sectors',
  'traced pickups match placed things or monster drops',
];

function ctx({ extraThings = [] } = {}) {
  return {
    stats: { totalKills: 1, totalSecrets: 1 },
    things: [
      { x: 64, y: 64, spawns: true, countKill: false, mtIndex: 0 },
      { x: 32, y: 96, spawns: true, countKill: false, mtIndex: T.CLIP },
      { x: 200, y: 32, spawns: true, countKill: true, mtIndex: T.POSSESSED },
      ...extraThings,
    ],
    sectors: [{ id: 0, secret: false }, { id: 1, secret: true }],
    lines: [{ id: 4, special: 97, tag: 7 }],
    entries: ENTRIES,
  };
}

// An event in parseTrace's output shape, built directly (no parseTrace dependency).
let nextTic = 1;
const ev = (type, { tic = nextTic++, sector = 0, kills = 1, items = 0, secrets = 1, detail = {} } = {}) =>
  ({ tic, type, sector, kills, items, secrets, detail });
const pickup = (thing, type, tx, ty) =>
  ev('pickup', { detail: { thing, type: String(type), counted: '0', tx: String(tx), ty: String(ty) } });
const kill = (type, extra = {}) => ev('kill', { sector: 1, detail: { thing: 'POSS', type: String(type), tx: '190', ty: '30' }, ...extra });
const lineCross = (line, special, tag) =>
  ev('line_cross', { detail: { line: String(line), special: String(special), tag: String(tag) } });

const consistentEvents = () => [
  pickup('CLIP', T.CLIP, 32, 96),
  kill(T.POSSESSED),
  lineCross(4, 97, 7),
  ev('secret', { sector: 1, kills: 1, secrets: 1 }),
];
const byName = (checks, name) => {
  const c = checks.find((x) => x.name === name);
  assert.ok(c, `check '${name}' missing; got ${checks.map((x) => x.name).join(' | ')}`);
  return c;
};
const DROP_PICKUPS = () => [
  pickup('CLIP', T.CLIP, 32, 96),
  pickup('CLIP', T.CLIP, 190, 30),
  pickup('SHOT', T.SHOTGUN, 210, 60),
  pickup('MGUN', T.CHAINGUN, 205, 110),
];

// ---- parseTrace

test('parseTrace reads tic, type, sector and counts by header name', () => {
  const events = parseTrace([HEADER, KILL_ROW].join('\n'));
  assert.equal(events.length, 1);
  const [e] = events;
  assert.equal(e.tic, 12);
  assert.equal(e.type, 'kill');
  assert.equal(e.sector, 1);
  assert.equal(e.kills, 3);
  assert.equal(e.items, 2);
  assert.equal(e.secrets, 1);
});

test('parseTrace splits the detail column into key=value strings', () => {
  const text = [HEADER,
    row({ tic: 5, type: 'pickup', detail: 'thing=CLIP;type=63;counted=0;tx=32;ty=96' }),
    row({ tic: 6, type: 'tic' }),
  ].join('\n');
  const [p, t] = parseTrace(text);
  assert.deepEqual(p.detail, { thing: 'CLIP', type: '63', counted: '0', tx: '32', ty: '96' });
  assert.deepEqual(t.detail, {});
});

test('parseTrace accepts CRLF line endings and skips blank lines', () => {
  const text = [HEADER, row({ tic: 0, type: 'tic' }), '', row({ tic: 30, type: 'exit', detail: 'secret=0' })].join('\r\n') + '\r\n';
  const events = parseTrace(text);
  assert.equal(events.length, 2);
  const last = events.at(-1);
  assert.equal(last.type, 'exit');
  assert.deepEqual(last.detail, { secret: '0' });
  assert.ok(!JSON.stringify(events).includes('\\r'), 'a \\r leaked into the parsed events');
});

test('parseTrace finds columns by name, not position', () => {
  const header = HEADER.replace('tic,type,', 'tic,type,extra,');
  const kill = KILL_ROW.replace('12,kill,', '12,kill,zzz,');
  const [e] = parseTrace([header, kill].join('\n'));
  assert.equal(e.tic, 12);
  assert.equal(e.type, 'kill');
  assert.equal(e.sector, 1);
  assert.equal(e.kills, 3);
  assert.equal(e.items, 2);
  assert.equal(e.secrets, 1);
  assert.deepEqual(e.detail, { thing: 'POSS', type: '1', tx: '190', ty: '30' });
});

// ---- checkTrace

test('checkTrace passes all six checks for a consistent trace', () => {
  const checks = checkTrace(consistentEvents(), ctx());
  assert.deepEqual(checks.map((c) => c.name), NAMES);
  const failing = checks.filter((c) => c.ok !== true);
  assert.deepEqual(failing, [], `failing: ${failing.map((c) => `${c.name} (${c.detail})`).join('; ')}`);
});

test("checkTrace fails the kill total when the last row's kills differ from the map", () => {
  const events = [...consistentEvents(), ev('exit', { kills: 2, secrets: 1, detail: { secret: '0' } })];
  const c = byName(checkTrace(events, ctx()), NAMES[0]);
  assert.equal(c.ok, false);
  assert.equal(c.detail, '2 vs 1');
});

test('checkTrace allows fewer traced secrets than the map has, not more', () => {
  const fewer = byName(checkTrace([...consistentEvents(), ev('exit', { secrets: 0 })], ctx()), NAMES[1]);
  assert.equal(fewer.ok, true);
  assert.equal(fewer.detail, '0 vs 1');
  const more = byName(checkTrace([...consistentEvents(), ev('exit', { secrets: 2 })], ctx()), NAMES[1]);
  assert.equal(more.ok, false);
  assert.equal(more.detail, '2 vs 1');
});

test('checkTrace flags traced lines missing from the map or with another special or tag', () => {
  const events = [lineCross(4, 97, 8), lineCross(99, 97, 7), lineCross(4, 97, 7), kill(T.POSSESSED)];
  const c = byName(checkTrace(events, ctx()), NAMES[2]);
  assert.equal(c.ok, false);
  assert.equal(c.detail, '3 line events, 2 mismatches');
});

test('checkTrace compares kills per monster type with placed monsters on the skill', () => {
  const c0 = ctx({ extraThings: [{ x: 300, y: 300, spawns: false, countKill: true, mtIndex: T.POSSESSED }] });
  const events = [kill(T.POSSESSED, { kills: 1 }), kill(T.POSSESSED, { kills: 2 })];
  const c = byName(checkTrace(events, c0), NAMES[3]);
  assert.equal(c.ok, false);
  assert.equal(c.detail, 'MT_POSSESSED: placed 1, killed 2');
});

test('checkTrace fails a secret event outside a secret sector', () => {
  const events = [kill(T.POSSESSED), ev('secret', { tic: 21, sector: 0, secrets: 1 })];
  const c = byName(checkTrace(events, ctx()), NAMES[4]);
  assert.equal(c.ok, false);
  assert.equal(c.detail, 'tic 21 sector 0');
});

test('regression: monster drops flagged as unexplained pickups (checkTrace)', () => {
  const events = [kill(T.POSSESSED), ...DROP_PICKUPS()];
  const c = byName(checkTrace(events, ctx()), NAMES[5]);
  assert.equal(c.detail, '4 pickups: 1 placed, 3 drops, 0 unexplained');
  assert.equal(c.ok, true);
});

test('checkTrace reports non-drop pickups away from placed things as unexplained', () => {
  const c0 = ctx({ extraThings: [{ x: 40, y: 40, spawns: false, countKill: false, mtIndex: T.MISC10 }] });
  const events = [kill(T.POSSESSED), ...DROP_PICKUPS(), pickup('STIM', T.MISC10, 100, 100), pickup('STIM', T.MISC10, 40, 40)];
  const c = byName(checkTrace(events, c0), NAMES[5]);
  assert.equal(c.ok, false);
  assert.equal(c.detail, '6 pickups: 1 placed, 3 drops, 2 unexplained (STIM,STIM)');
});

// ---- empty traces (BL2)

test('parseTrace returns no events for an empty or header-only trace', () => {
  for (const text of ['', '\r\n', HEADER, HEADER + '\r\n\r\n']) {
    assert.deepEqual(parseTrace(text), [], `parseTrace(${JSON.stringify(text)})`);
  }
});

test("checkTrace reports a failed 'trace has events' check for a trace without events", () => {
  assert.deepEqual(checkTrace([], ctx()), [{ name: 'trace has events', ok: false, detail: '0 events' }]);
});

// ---- ammo columns and thing ids (BL13, BL16 step 1)

const AMMO_HEADER = HEADER.replace(',detail', ',ammo_clip,ammo_shell,ammo_misl,ammo_cell,detail');
const ammoRow = ({ tic, type, weapon = 1, ammo = [50, 0, 0, 0], detail = '' }) =>
  `${tic},${type},64.00,64.00,0.00,90.00,0.000,0,100,0,${weapon},0,0,0,0,0,0,0,${ammo.join(',')},${detail}`;

test('parseTrace reads the weapon and the four ammo columns by header name', () => {
  const [t, f] = parseTrace([AMMO_HEADER,
    ammoRow({ tic: 3, type: 'tic', weapon: 2, ammo: [40, 8, 2, 0] }),
    ammoRow({ tic: 4, type: 'fire', weapon: 2, ammo: [40, 8, 2, 0], detail: 'weapon=2;refire=0' }),
  ].join('\n'));
  assert.equal(t.weapon, 2);
  assert.deepEqual(t.ammo, { clip: 40, shell: 8, misl: 2, cell: 0 });
  assert.deepEqual(f.detail, { weapon: '2', refire: '0' });
});

test('parseTrace gives ammo null for traces from builds without the ammo columns', () => {
  const [e] = parseTrace([HEADER, KILL_ROW].join('\n'));
  assert.equal(e.ammo, null);
  assert.equal(e.weapon, 1);
});

const KILL_ID_CHECK = 'kill ids are placed monsters of the same type';
const idCtx = () => {
  const c = ctx();
  c.things = c.things.map((t, id) => ({ ...t, id }));
  return c;
};

test('checkTrace adds the kill id check only when kills carry ids', () => {
  assert.ok(!checkTrace(consistentEvents(), idCtx()).some((c) => c.name === KILL_ID_CHECK));
  const events = [kill(T.POSSESSED, { detail: { thing: 'POSS', type: String(T.POSSESSED), tx: '190', ty: '30', id: '2' } })];
  const c = byName(checkTrace(events, idCtx()), KILL_ID_CHECK);
  assert.equal(c.ok, true, c.detail);
  assert.equal(c.detail, '1 kills with an id, 0 spawned during play, 0 mismatches');
});

test('checkTrace flags a kill id that is missing or of another type, and counts kills without one', () => {
  const k = (id, type = T.POSSESSED) => kill(type, { detail: { thing: 'POSS', type: String(type), tx: '0', ty: '0', id } });
  const c = byName(checkTrace([k('2'), k('1'), k('99'), k('-')], idCtx()), KILL_ID_CHECK);
  assert.equal(c.ok, false);
  assert.equal(c.detail, '3 kills with an id, 1 spawned during play, 2 mismatches (id 1 type 1, id 99 type 1)');
});
