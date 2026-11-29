import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as ls from '../../../scripts/lib/wad/linespecials.mjs';
import { engineSource, engineDefines } from '../../helpers/engine-src.mjs';

// Namespace import: a missing export fails only the tests that call it.
const describeSpecial = (...a) => ls.describeSpecial(...a);
const usesTag = (...a) => ls.usesTag(...a);
const d = (n) => describeSpecial(n);

const hex = (n) => `0x${n.toString(16).toUpperCase()}`;

// Generalized linedef layout, read from the engine so values follow p_spec.h.
const defs = () => engineDefines('p_spec.h');

// triggertype_e order, p_spec.h lines 228-237 (WalkOnce .. PushMany).
const TRIG = ['W1', 'WR', 'S1', 'SR', 'G1', 'GR', 'D1', 'DR'];
// keykind_e, p_spec.h lines 338-345.
const KEYKIND = { AnyKey: 0, RCard: 1, BCard: 2, YCard: 3, RSkull: 4, BSkull: 5, YSkull: 6, AllKeys: 7 };

const GEN_BASES = ['GenCrusherBase', 'GenStairsBase', 'GenLiftBase', 'GenLockedBase', 'GenDoorBase', 'GenCeilingBase', 'GenFloorBase'];

function lock(kind, trig, nkeys = 0) {
  const G = defs();
  return G.GenLockedBase + (nkeys << G.LockedNKeysShift) + (KEYKIND[kind] << G.LockedKeyShift) + TRIG.indexOf(trig);
}

// Slice of src from startMarker up to endMarker (after it). Throws naming a missing marker.
function between(src, startMarker, endMarker) {
  const start = src.indexOf(startMarker);
  if (start < 0) throw new Error(`marker not found in engine source: ${startMarker}`);
  const end = src.indexOf(endMarker, start + startMarker.length);
  if (end < 0) throw new Error(`marker not found in engine source: ${endMarker}`);
  return src.slice(start, end);
}

// N of every `case N:` in text.
function caseNumbers(text) {
  return [...text.matchAll(/\bcase\s+(\d+)\s*:/g)].map((m) => Number(m[1]));
}

const vanillaNumbers = () => Object.keys(ls.VANILLA_SPECIALS).map(Number);

test('special 11 is a switch-once level exit that ignores its tag', () => {
  const s = d(11);
  assert.equal(s.special, 11);
  assert.equal(s.trigger, 'S1');
  assert.equal(s.category, 'exit');
  assert.ok(!usesTag(s));
});

test('special 26 is a repeatable blue-key door opened on the line itself', () => {
  const s = d(26);
  assert.equal(s.trigger, 'DR');
  assert.equal(s.category, 'door');
  assert.equal(s.key, 'blue');
  assert.ok(!usesTag(s));
});

test('special 126 is a repeatable monster-only teleport that uses its tag', () => {
  const s = d(126);
  assert.equal(s.trigger, 'WR');
  assert.equal(s.category, 'teleport');
  assert.equal(s.monstersOnly, true);
  assert.equal(usesTag(s), true);
});

test('vanilla keyed doors need the colour the engine checks', () => {
  // p_doors.c lines 465-489 (EV_DoLockedDoor) and 629-659 (EV_VerticalDoor).
  const expected = {
    26: 'blue', 27: 'yellow', 28: 'red', 32: 'blue', 33: 'red', 34: 'yellow',
    99: 'blue', 133: 'blue', 134: 'red', 135: 'red', 136: 'yellow', 137: 'yellow',
  };
  for (const [n, colour] of Object.entries(expected)) {
    assert.equal(d(Number(n)).key, colour, `special ${n} key`);
  }
  for (const n of [1, 31, 29, 117]) assert.equal(d(n).key, undefined, `special ${n} has no key`);
});

test("manual doors don't use tags", () => {
  for (const n of [1, 26, 27, 28, 31, 32, 33, 34, 117, 118]) {
    const s = d(n);
    assert.ok(!usesTag(s), `special ${n} usesTag`);
    assert.ok(s.trigger.startsWith('D'), `special ${n} trigger ${s.trigger}`);
  }
});

test('doors triggered from elsewhere use their tag', () => {
  for (const n of [2, 29, 46, 63, 99, 133]) assert.equal(usesTag(d(n)), true, `special ${n} usesTag`);
});

test("vanilla manual specials are exactly the engine's EV_VerticalDoor cases", () => {
  const src = engineSource('p_switch.c');
  const engine = caseNumbers(between(src, 'Dispatch to handler according to linedef type', 'EV_VerticalDoor'))
    .sort((a, b) => a - b);
  const ours = vanillaNumbers().filter((n) => ls.VANILLA_SPECIALS[n].trigger.startsWith('D')).sort((a, b) => a - b);
  assert.deepEqual(ours, engine);
  assert.deepEqual(ours, [1, 26, 27, 28, 31, 32, 33, 34, 117, 118]);
});

test('every vanilla special that ignores its tag is one the engine allows with tag 0', () => {
  const body = between(engineSource('p_spec.c'), 'int P_CheckTag(line_t *line)', 'zero tag not allowed');
  const allowed = new Set(caseNumbers(body));
  const tagless = vanillaNumbers().filter((n) => !usesTag(d(n)));
  assert.ok(tagless.length > 0, 'some vanilla specials ignore their tag');
  for (const n of [11, 26, 48, 52]) assert.ok(tagless.includes(n), `special ${n} ignores its tag`);
  const missing = tagless.filter((n) => !allowed.has(n));
  assert.deepEqual(missing, [], `tagless specials not in P_CheckTag's zero-tag list: ${missing.join(', ')}`);
});

test('vanilla triggers match the engine for a sample', () => {
  // Checked against the case labels in p_switch.c / p_spec.c.
  const expected = { 7: 'S1', 10: 'W1', 24: 'G1', 46: 'GR', 47: 'G1', 51: 'S1', 52: 'W1', 62: 'SR', 88: 'WR', 124: 'W1', 141: 'W1' };
  for (const [n, trig] of Object.entries(expected)) assert.equal(d(Number(n)).trigger, trig, `special ${n} trigger`);
});

test('generalized trigger is the low three bits', () => {
  const G = defs();
  for (const name of GEN_BASES) {
    for (let t = 0; t < 8; t++) {
      const n = G[name] + t;
      assert.equal(d(n).trigger, TRIG[t], `${hex(n)} (${name}+${t}) trigger`);
    }
  }
});

test('generalized category follows the engine ranges, first and last value of each', () => {
  const G = defs();
  const ranges = [
    [G.GenCrusherBase, G.GenStairsBase - 1, 'crusher'],
    [G.GenStairsBase, G.GenLiftBase - 1, 'stairs'],
    [G.GenLiftBase, G.GenLockedBase - 1, 'lift'],
    [G.GenLockedBase, G.GenDoorBase - 1, 'door'],
    [G.GenDoorBase, G.GenCeilingBase - 1, 'door'],
    [G.GenCeilingBase, G.GenFloorBase - 1, 'ceiling'],
    [G.GenFloorBase, G.GenEnd - 1, 'floor'],
  ];
  for (const [lo, hi, cat] of ranges) {
    assert.equal(d(lo).category, cat, `${hex(lo)} category`);
    assert.equal(d(hi).category, cat, `${hex(hi)} category`);
  }
});

test('generalized locked door needs the key colour it encodes', () => {
  const cases = [
    ['BCard', 'S1', 'blue'], // 0x3882
    ['RCard', 'W1', 'red'],
    ['YCard', 'G1', 'yellow'],
    ['RSkull', 'DR', 'red'], // 0x3907
    ['BSkull', 'SR', 'blue'],
    ['YSkull', 'WR', 'yellow'],
  ];
  for (const [kind, trig, colour] of cases) {
    const n = lock(kind, trig);
    const s = d(n);
    assert.equal(s.category, 'door', `${hex(n)} category`);
    assert.equal(s.key, colour, `${hex(n)} (${kind}) key: expected '${colour}', got '${s.key}'`);
    assert.equal(s.trigger, trig, `${hex(n)} trigger`);
  }
});

test('generalized locked door with skull-is-card set keeps its colour', () => {
  const cases = [
    ['YCard', 'D1', 'yellow'], // 0x3AC6
    ['RSkull', 'S1', 'red'],
  ];
  for (const [kind, trig, colour] of cases) {
    const n = lock(kind, trig, 1);
    const s = d(n);
    assert.equal(s.key, colour, `${hex(n)} (${kind}, nkeys) key: expected '${colour}', got '${s.key}'`);
    assert.equal(s.trigger, trig, `${hex(n)} trigger`);
  }
});

test('generalized locked door can open with any key or need all keys', () => {
  const G = defs();
  const cases = [
    [lock('AnyKey', 'WR'), 'any'], // 0x3801
    [lock('AllKeys', 'SR'), 'all'], // 0x39C3
    [G.GenDoorBase - 1, 'all'], // 0x3BFF: AllKeys, nkeys, DR
  ];
  for (const [n, key] of cases) {
    const got = d(n).key;
    assert.equal(got, key, `${hex(n)} key: expected '${key}', got '${got}'`);
  }
});

test('generalized specials other than locked doors carry no key', () => {
  const G = defs();
  for (const n of [G.GenDoorBase, G.GenDoorBase + 7, G.GenFloorBase, G.GenCeilingBase + 2, G.GenLiftBase + 4, G.GenStairsBase, G.GenCrusherBase]) {
    assert.equal(d(n).key, undefined, `${hex(n)} key`);
  }
});

test('generalized push specials act on the line itself, the rest use their tag', () => {
  const G = defs();
  for (const name of GEN_BASES) {
    for (let t = 0; t < 8; t++) {
      const n = G[name] + t;
      if (t >= 6) assert.ok(!usesTag(d(n)), `${hex(n)} (${TRIG[t]}) should not use its tag`);
      else assert.ok(usesTag(d(n)), `${hex(n)} (${TRIG[t]}) should use its tag`);
    }
  }
});

test('an unknown special has category unknown', () => {
  const s = d(0x2f7f);
  assert.equal(s.special, 0x2f7f);
  assert.equal(s.category, 'unknown');
  assert.equal(typeof s.action, 'string');
  assert.ok(s.action.length > 0, 'action non-empty');
});

test('regression: specials past the generalized range are unknown, not floors', () => {
  const G = defs();
  for (const n of [G.GenEnd, 0xffff]) {
    const got = d(n).category;
    assert.equal(got, 'unknown', `${hex(n)} category: expected 'unknown', got '${got}'`);
  }
});

test('special 0 has no description and no tag use', () => {
  assert.equal(d(0), null);
  assert.ok(!usesTag(null));
  assert.ok(!usesTag(undefined));
});

// ---- BL4: 78, 85 and the Boom extended specials (142-272)

// Body of the C function starting at `signature`, up to its closing `}` at column 0 (sources are CRLF).
function functionBody(src, signature) {
  const start = src.indexOf(signature);
  if (start < 0) throw new Error(`marker not found in engine source: ${signature}`);
  const m = /\r?\n\}\r?\n/.exec(src.slice(start));
  if (!m) throw new Error(`end of function not found in engine source: ${signature}`);
  return src.slice(start, start + m.index + m[0].length);
}

const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

// Where each special sits in the engine: W1/WR/G1 blocks of P_CrossCompatibleSpecialLine /
// P_ShootCompatibleSpecialLine (p_spec.c), S1/SR blocks of P_UseSpecialLine (p_switch.c), and '-' for
// the static spawn functions (p_spec.c P_SpawnCompatible*, p_setup.c P_PostProcessCompatibleLineSpecial).
const TRIGGER_BLOCKS = {
  W1: "p_spec.c 'Extended walk once triggers' .. 'end of added W1 linedef types'",
  WR: "p_spec.c 'Extended walk many retriggerable' .. 'end of added WR linedef types'",
  G1: "p_spec.c 'added new gun linedefs here' .. 'end addition of new gun linedefs'",
  S1: "p_switch.c 'added linedef types to fill all functions out' .. 'end of added S1 linedef types'",
  SR: "p_switch.c 'end of added S1 linedef types' .. 'end of added SR linedef types'",
  '-': 'p_spec.c P_SpawnCompatibleExtra/Scroller/Friction/Pusher, p_setup.c P_PostProcessCompatibleLineSpecial',
};
let triggersCache = null;
function engineTriggers() {
  if (triggersCache) return triggersCache;
  const spec = engineSource('p_spec.c');
  const sw = engineSource('p_switch.c');
  const setup = engineSource('p_setup.c');
  const out = new Map();
  const add = (nums, trig) => { for (const n of nums) if (!out.has(n)) out.set(n, trig); };
  add(caseNumbers(between(spec, 'Extended walk once triggers', 'end of added W1 linedef types')), 'W1');
  add(caseNumbers(between(spec, 'Extended walk many retriggerable', 'end of added WR linedef types')), 'WR');
  add(caseNumbers(between(spec, 'added new gun linedefs here', 'end addition of new gun linedefs')), 'G1');
  add(caseNumbers(between(sw, 'added linedef types to fill all functions out so that', 'end of added S1 linedef types')), 'S1');
  add(caseNumbers(between(sw, 'end of added S1 linedef types', 'end of added SR linedef types')), 'SR');
  const scroller = functionBody(spec, 'void P_SpawnCompatibleScroller(');
  const friction = functionBody(spec, 'void P_SpawnCompatibleFriction(');
  add([
    ...caseNumbers(functionBody(spec, 'void P_SpawnCompatibleExtra(')),
    ...caseNumbers(scroller),
    ...caseNumbers(functionBody(spec, 'void P_SpawnCompatiblePusher(')),
    ...caseNumbers(functionBody(setup, 'void P_PostProcessCompatibleLineSpecial(')),
  ], '-');
  for (const [marker, lo, hi] of [['special >= 245 && special <= 249', 245, 249], ['special >= 214 && special <= 218', 214, 218]]) {
    if (!scroller.includes(marker)) throw new Error(`marker not found in engine source: ${marker}`);
    for (let n = lo; n <= hi; n++) add([n], '-');
  }
  if (!friction.includes('l->special == 223')) throw new Error('marker not found in engine source: l->special == 223');
  add([223], '-');
  triggersCache = out;
  return out;
}

// The EV_* / ev_teleport calls of the first `case n:` that has calls in the engine's line dispatchers
// (comments stripped, whitespace removed, joined by a space); null when no case of n has calls.
let dispatchCache = null;
function engineCalls(n) {
  if (!dispatchCache) {
    const spec = engineSource('p_spec.c');
    const sw = engineSource('p_switch.c');
    dispatchCache = [
      functionBody(spec, 'void P_CrossCompatibleSpecialLine('),
      functionBody(spec, 'void P_ShootCompatibleSpecialLine('),
      between(sw, '\nP_UseSpecialLine', 'dboolean Heretic_P_UseSpecialLine'),
    ].map(stripComments).join('\n');
  }
  const src = dispatchCache;
  const caseRe = new RegExp(`\\bcase\\s+${n}\\s*:`, 'g');
  const endRe = /\bcase\s+\d+\s*:|\bdefault\s*:|\bbreak\s*;|\breturn\s+[^;\s][^;]*;/g;
  const callRe = /\b(?:EV_\w+|ev_teleport)\s*\((?:[^()]|\([^()]*\))*\)/g;
  for (const m of src.matchAll(caseRe)) {
    const from = m.index + m[0].length;
    endRe.lastIndex = from;
    const end = endRe.exec(src);
    const body = src.slice(from, end ? end.index : undefined);
    const calls = [...body.matchAll(callRe)].map((c) => c[0].replace(/\s+/g, ''));
    if (calls.length) return calls.join(' ');
  }
  return null;
}

const range = (lo, hi) => Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
const BOOM = range(142, 272);
const zeroTagAllowed = () => new Set(caseNumbers(between(engineSource('p_spec.c'), 'int P_CheckTag(line_t *line)', 'zero tag not allowed')));
const LINE_TELEPORTS = [243, 244, 262, 263, 264, 265, 266, 267];

test('special 78 is a repeatable switch that changes texture/type of tagged sectors', () => {
  assert.equal(engineTriggers().get(78), 'SR', `78 not in ${TRIGGER_BLOCKS.SR}`);
  const s = d(78);
  assert.equal(s.trigger, 'SR');
  assert.equal(s.category, 'texture');
  assert.equal(usesTag(s), true);
});

test('special 85 scrolls its wall right and ignores its tag', () => {
  assert.ok(zeroTagAllowed().has(85), "85 not in P_CheckTag's zero-tag list");
  const s = d(85);
  assert.equal(s.trigger, '-');
  assert.equal(s.category, 'scroll');
  assert.ok(String(s.action).includes('right'), `action: ${s.action}`);
  assert.ok(!usesTag(s), '85 usesTag');
});

test('every special 142-272 the engine handles is described, the rest stay unknown', () => {
  const t = engineTriggers();
  const unhandled = BOOM.filter((n) => !t.has(n));
  assert.deepEqual(unhandled, [270], 'engine source changed: unhandled numbers in 142-272');
  for (const n of BOOM) {
    const s = d(n);
    if (t.has(n)) {
      assert.notEqual(s.category, 'unknown', `special ${n} category`);
      assert.equal(typeof s.action, 'string', `special ${n} action`);
      assert.ok(s.action.length > 0, `special ${n} action non-empty`);
    } else {
      assert.equal(s.category, 'unknown', `special ${n} category`);
    }
  }
});

test('Boom extended triggers match the engine dispatcher they sit in', () => {
  const t = engineTriggers();
  for (const n of [...BOOM.filter((x) => t.has(x)), 78, 85]) {
    const want = t.get(n);
    assert.equal(d(n).trigger, want, `special ${n} trigger: engine has it in ${TRIGGER_BLOCKS[want]}`);
  }
});

test('Boom specials doing the same engine call as a vanilla special share its category and action', () => {
  const pairs = [
    [142, 140], [147, 140], [178, 140], [143, 66], [148, 66], [144, 67], [149, 67], [145, 41], [152, 41],
    [146, 9], [155, 9], [191, 9], [150, 141], [165, 141], [185, 141], [156, 17], [172, 17], [193, 17],
    [157, 104], [173, 104], [194, 104], [158, 30], [176, 30], [159, 37], [177, 37], [160, 59], [179, 59],
    [161, 58], [180, 58], [162, 53], [181, 53], [163, 54], [182, 54], [164, 6], [183, 6], [184, 25],
    [167, 44], [187, 44], [168, 57], [188, 57], [169, 12], [192, 12], [170, 35], [171, 13], [174, 39],
    [195, 39], [175, 16], [196, 16], [256, 8], [258, 8], [257, 100], [259, 100],
  ];
  for (const [n, twin] of pairs) {
    const calls = engineCalls(n);
    assert.ok(calls, `no engine call found for special ${n}`);
    assert.equal(calls, engineCalls(twin), `engine: ${n} and ${twin} do different calls`);
    assert.equal(d(n).category, d(twin).category, `special ${n} category (twin ${twin})`);
    assert.equal(d(n).action, d(twin).action, `special ${n} action (twin ${twin})`);
  }
});

test('Boom extended categories follow the table', () => {
  const expected = [
    [[153, 154, 189, 190, 239, 240, 241], 'texture'],
    [range(199, 206), 'ceiling'],
    [[...range(207, 210), 243, 244, ...range(262, 269)], 'teleport'],
    [[211, 212, ...range(219, 222)], 'floor'],
    [range(227, 238), 'lift'],
    [[197, 198], 'exit'],
    [[...range(250, 255), ...range(245, 249), ...range(214, 218)], 'scroll'],
    [[213, 261], 'light'],
    [[242, 271, 272], 'transfer'],
    [[223], 'friction'],
    [range(224, 226), 'pusher'],
    [[260], 'translucent'],
  ];
  for (const [nums, cat] of expected) {
    for (const n of nums) assert.equal(d(n).category, cat, `special ${n} category`);
  }
});

test('Boom teleports that monsters can use are marked, monster-only ones too', () => {
  const cross = caseNumbers(between(engineSource('p_spec.c'), 'teleporters are blocked for boss actions', 'ok = 1;'));
  const use = caseNumbers(between(engineSource('p_switch.c'), 'never open secret doors', 'default:'));
  const listed = [...new Set([...cross, ...use])].filter((n) => n >= 142).sort((a, b) => a - b);
  assert.deepEqual(listed, [174, 195, 207, 208, 209, 210, 243, 244, ...range(262, 269)], 'engine monster-usable lists changed');
  const monsterOnly = range(264, 269);
  for (const n of monsterOnly) assert.equal(d(n).monstersOnly, true, `special ${n} monstersOnly`);
  for (const n of BOOM.filter((x) => !monsterOnly.includes(x))) {
    assert.ok(!d(n).monstersOnly, `special ${n} is not monster-only`);
  }
  for (const n of listed.filter((x) => !monsterOnly.includes(x))) {
    assert.equal(d(n).monsters, true, `special ${n} monsters`);
  }
});

test('Boom specials use their tag when they act on tagged sectors', () => {
  const yes = [142, 147, 151, 153, 156, 169, 174, 199, 207, 211, 219, 227, 235, 239, 256, 268,
    213, 223, 224, 226, 242, 245, 250, 251, 252, 253, 214, 261, 271, 272];
  const no = [197, 198, 243, 244, 262, 263, 264, 265, 266, 267, 249, 254, 218, 255, 260];
  for (const n of yes) assert.equal(usesTag(d(n)), true, `special ${n} usesTag`);
  for (const n of no) assert.equal(usesTag(d(n)), false, `special ${n} usesTag`);
  const allowed = zeroTagAllowed();
  const t = engineTriggers();
  const odd = BOOM.filter((n) => t.has(n) && d(n).trigger !== '-' && !usesTag(d(n)))
    .filter((n) => !allowed.has(n) && !LINE_TELEPORTS.includes(n));
  assert.deepEqual(odd, [], `triggered specials ignoring their tag but not allowed tag 0: ${odd.join(', ')}`);
});
