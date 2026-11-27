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
