import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as lib from '../../../scripts/lib/wad/dehacked.mjs';
import { realEngine } from '../../helpers/engine-src.mjs';

// Namespace import: a missing export fails only the tests that call it.
const parseDehacked = (...a) => lib.parseDehacked(...a);
const applyDehacked = (...a) => lib.applyDehacked(...a);

const SAMPLE = readFileSync(new URL('../../fixtures/sample.deh', import.meta.url), 'latin1');

const toLf = (s) => s.replace(/\r\n/g, '\n');
const toCrlf = (s) => toLf(s).replace(/\n/g, '\r\n');

// Parse + apply a patch on the real engine table (inside each test, so a missing submodule
// fails the test, not the file).
function patched(text) {
  const { engine, spriteNames } = realEngine();
  const patch = parseDehacked(text);
  const entries = applyDehacked(engine, patch, spriteNames);
  const byMt = (mt) => entries.find((e) => e.mt === mt);
  return { engine, spriteNames, patch, entries, byMt };
}

function assertHeadPreconditions(engine) {
  assert.equal(engine.entries[14].mt, 'MT_HEAD', 'sample.deh assumes DEH Thing 15 is MT_HEAD');
  assert.equal(engine.entries[14].flags, 0x404206n, 'sample.deh assumes MT_HEAD flags 0x404206');
}

describe('parseDehacked / applyDehacked', () => {
  test('parseDehacked reads thing numbers and names', () => {
    const { things } = parseDehacked(SAMPLE);
    assert.deepEqual([...things.keys()].sort((a, b) => a - b), [2, 3, 15, 31]);
    assert.equal(things.get(2).name, 'Trooper');
    assert.equal(things.get(3).name, 'Sargeant');
    assert.equal(things.get(15).name, 'Spectrocaco');
    assert.equal(things.get(31).name, null);
  });

  test('comment lines are ignored', () => {
    const { engine, patch, byMt } = patched(SAMPLE);
    assertHeadPreconditions(engine);
    assert.equal(engine.entries[14].health, 400, 'sample.deh assumes MT_HEAD health 400');
    assert.equal(patch.things.has(99), false);
    assert.equal(byMt('MT_HEAD').health, 400);
  });

  test('a # inside a line is not a comment (ID # sets the doomednum)', () => {
    const { engine, byMt } = patched('Thing 12 (Imp)\nID # = 3333\n');
    assert.equal(engine.entries[11].mt, 'MT_TROOP', 'test assumes DEH Thing 12 is MT_TROOP');
    assert.equal(byMt('MT_TROOP').doomednum, 3333);
  });

  test('numeric Bits replace the flags', () => {
    const { engine, byMt } = patched(SAMPLE);
    assertHeadPreconditions(engine);
    assert.equal(byMt('MT_HEAD').flags, 0x400006n);
  });

  test('named Bits combine names joined by + and |', () => {
    const { engine, byMt } = patched(SAMPLE);
    const F = engine.flags;
    assert.equal(engine.entries[2].mt, 'MT_SHOTGUY', 'sample.deh assumes DEH Thing 3 is MT_SHOTGUY');
    const expected = F.MF_SOLID | F.MF_SHOOTABLE | F.MF_COUNTKILL | F.MF_NOGRAVITY;
    assert.equal(expected, 0x400206n);
    assert.equal(byMt('MT_SHOTGUY').flags, expected);
  });

  test('Width and Height are read as fixed point', () => {
    const { engine, byMt } = patched(SAMPLE);
    assertHeadPreconditions(engine);
    assert.equal(byMt('MT_HEAD').radius, 30);
    assert.equal(byMt('MT_HEAD').height, 64);
  });

  test('a Frame block reads its sprite number', () => {
    const { frames } = parseDehacked(SAMPLE);
    assert.deepEqual([...frames.keys()], [502]);
    assert.equal(frames.get(502).sprite, 42);
  });

  test('a Frame sprite override changes the spawn sprite of things using that frame', () => {
    const { engine, spriteNames, byMt } = patched(SAMPLE);
    assertHeadPreconditions(engine);
    assert.equal(engine.entries[14].spawnstate, 502, 'sample.deh assumes MT_HEAD spawnstate 502');
    assert.equal(engine.entries[14].sprite, 'HEAD', 'sample.deh assumes MT_HEAD sprite HEAD');
    assert.equal(spriteNames[42], 'BOSS', 'sample.deh assumes sprite 42 is BOSS');
    assert.equal(byMt('MT_HEAD').sprite, 'BOSS');
    assert.equal(byMt('MT_POSSESSED').sprite, 'POSS');
  });

  describe('unknown blocks are ignored', () => {
    const headers = ['Pointer 0 (Frame 1)', 'Sound 1', 'Ammo 0', 'Weapon 1', 'Cheat 0', 'Misc 0',
      'Text 4 4', 'Sprite 3', '[CODEPTR]', '[STRINGS]'];
    for (const header of headers) {
      test(`${header} ends the Thing block`, () => {
        const { engine, byMt } = patched(
          `Thing 2 (Trooper)\nHit points = 30\n\n${header}\nHit points = 999\nBits = 0\n`);
        assert.equal(engine.entries[1].mt, 'MT_POSSESSED', 'test assumes DEH Thing 2 is MT_POSSESSED');
        assert.equal(byMt('MT_POSSESSED').health, 30);
        assert.equal(byMt('MT_POSSESSED').flags, 0x400006n);
      });
    }
  });

  test('applyDehacked applies hit points and marks only patched things as modified', () => {
    const { engine, byMt } = patched(SAMPLE);
    assert.equal(engine.entries[30].mt, 'MT_BARREL', 'sample.deh assumes DEH Thing 31 is MT_BARREL');
    assert.equal(byMt('MT_POSSESSED').health, 30);
    assert.equal(byMt('MT_POSSESSED').dehModified, true);
    assert.equal(byMt('MT_BARREL').health, 40);
    assert.equal(byMt('MT_TROOP').dehModified, false);
    assert.equal(engine.entries[1].health, 20, 'input entries must not be mutated');
  });

  test('a CRLF patch parses the same as LF', () => {
    const lf = parseDehacked(toLf(SAMPLE));
    const crlf = parseDehacked(toCrlf(SAMPLE));
    assert.deepEqual({ things: crlf.things, frames: crlf.frames }, { things: lf.things, frames: lf.frames });
    assert.equal(crlf.things.get(15).name, 'Spectrocaco');
  });

  // D12: the engine reads values with M_StrToInt (m_misc.c), i.e. sscanf " 0x%x" / " 0X%x" /
  // " 0%o" / " %d": only the leading number counts, trailing text is ignored.
  describe('parseDehacked reads only the leading number of a value, like the engine', () => {
    test('trailing text after a decimal value is ignored', () => {
      const { byMt } = patched('Thing 12 (Imp)\nHit points = 30 # note\n');
      assert.equal(byMt('MT_TROOP').health, 30);
    });

    test('a 0x value is hexadecimal', () => {
      const { byMt } = patched('Thing 12 (Imp)\nSpeed = 0x10\n');
      assert.equal(byMt('MT_TROOP').speed, 16);
    });

    test('a leading 0 makes the value octal', () => {
      const { byMt } = patched('Thing 12 (Imp)\nMass = 010\n');
      assert.equal(byMt('MT_TROOP').mass, 8);
    });
  });
});

// From the B-01 code review: the engine reads block headers with sscanf("%s %i") and ignores the rest.
test('regression: a block header with a trailing comment still starts its block', () => {
  const p = lib.parseDehacked([
    'Thing 1 (Zombieman)', 'Hit points = 50',
    'Thing 12 (Imp) # faster', 'Speed = 20',
    'Frame 3 # new sprite', 'Sprite number = 5',
  ].join('\n'));
  assert.equal(p.things.get(1).fields.speed, undefined, 'Speed went to the previous Thing');
  assert.equal(p.things.get(12).fields.speed, '20');
  assert.equal(p.things.get(12).name, 'Imp');
  assert.equal(p.frames.get(3).sprite, 5);
});

// ---- BL3: patches from several DEH sources accumulate (prepare-map chains them in load order)

// Apply A on the real engine, then B on { ...engine, entries: A } the way prepare-map does.
function patchedTwice(textA, textB) {
  const { engine, spriteNames } = realEngine();
  const first = applyDehacked(engine, parseDehacked(textA), spriteNames);
  const entries = applyDehacked({ ...engine, entries: first }, parseDehacked(textB), spriteNames);
  const byMt = (mt) => entries.find((e) => e.mt === mt);
  return { engine, first, entries, byMt };
}

const A1 = 'Thing 15 (Spectrocaco)\nHit points = 999\n';
const B1 = 'Thing 2 (Trooper)\nHit points = 30\n';
const A2 = 'Thing 12 (Fast Imp)\nHit points = 100\nSpeed = 20\n';
const B2 = 'Thing 12\nHit points = 200\n';
const A3 = 'Thing 12 (Fast Imp)\nThing 15 (Spectrocaco)\n';
const B3 = 'Thing 12 (Slow Imp)\n';
const A4 = 'Frame 502\nSprite number = 42\n';

describe('applyDehacked accumulates patches', () => {
  test('regression: a later DEH patch dropped the thing names of an earlier one', () => {
    const { engine, first, byMt } = patchedTwice(A1, B1);
    assertHeadPreconditions(engine);
    assert.equal(engine.entries[1].mt, 'MT_POSSESSED', 'test assumes DEH Thing 2 is MT_POSSESSED');
    assert.equal(byMt('MT_HEAD').dehName, 'Spectrocaco');
    assert.equal(byMt('MT_HEAD').health, 999);
    assert.equal(byMt('MT_HEAD').dehModified, true);
    assert.equal(byMt('MT_POSSESSED').health, 30);
    assert.equal(first.find((e) => e.mt === 'MT_HEAD').dehName, 'Spectrocaco', "the first patch's result was mutated");
  });

  test('a later patch overrides only the fields it sets and keeps the earlier name', () => {
    const { engine, byMt } = patchedTwice(A2, B2);
    assert.equal(engine.entries[11].mt, 'MT_TROOP', 'test assumes DEH Thing 12 is MT_TROOP');
    const imp = byMt('MT_TROOP');
    assert.equal(imp.health, 200);
    assert.equal(imp.speed, 20);
    assert.equal(imp.dehName, 'Fast Imp');
    assert.equal(imp.dehModified, true);
  });

  test("a later rename replaces only that thing's name", () => {
    const { engine, byMt } = patchedTwice(A3, B3);
    assertHeadPreconditions(engine);
    assert.equal(engine.entries[11].mt, 'MT_TROOP', 'test assumes DEH Thing 12 is MT_TROOP');
    assert.equal(byMt('MT_TROOP').dehName, 'Slow Imp');
    assert.equal(byMt('MT_HEAD').dehName, 'Spectrocaco');
  });

  test('a Frame sprite override survives a later patch that does not touch the frame', () => {
    const { engine, byMt } = patchedTwice(A4, B1);
    const { spriteNames } = realEngine();
    assertHeadPreconditions(engine);
    assert.equal(engine.entries[14].spawnstate, 502, 'test assumes MT_HEAD spawnstate 502');
    assert.equal(engine.entries[14].sprite, 'HEAD', 'test assumes MT_HEAD sprite HEAD');
    assert.equal(spriteNames[42], 'BOSS', 'test assumes sprite 42 is BOSS');
    assert.equal(byMt('MT_HEAD').sprite, 'BOSS');
    assert.equal(byMt('MT_POSSESSED').sprite, 'POSS');
  });
});

// Full DEHACKED for the game data (user, 2026-12-04): every Thing field, Frame durations / next frames, Pointer blocks
// (the frame in brackets takes the original action of the Codep Frame), BEX [CODEPTR], Weapon, Ammo and Misc blocks.
describe('parseDehacked: the rest of the format', () => {
  const TEXT = [
    'Patch File for DeHackEd v3.0', 'Doom version = 21', 'Patch format = 6', '',
    'Thing 34 (Rocket in flight)', 'Width = 786432', 'Speed = 1966080', 'Missile damage = 50', '',
    'Thing 12 (Imp)', 'Hit points = 80', 'Far attack frame = 450', 'Injury frame = 455', '',
    'Frame 52', 'Duration = 2', 'Sprite subnumber = 32769', '',
    'Frame 55', 'Duration = 3', 'Next frame = 56', 'Sprite number = 7', '',
    'Weapon 6 (BFG 9000)', 'Ammo type = 3', 'Firing frame = 795', 'Shooting frame = 100', '',
    'Ammo 0 (Bullets)', 'Max ammo = 180', 'Per ammo = 12', '',
    'Ammo 1 (Shells)', 'Max ammo = 36', '',
    'Misc 0', 'Initial Bullets = 42', 'BFG Cells/Shot = 6', '',
    'Pointer 10 (Frame 16)', 'Codep Frame = 419', '',
    '[CODEPTR]', 'FRAME 20 = FireShotgun2', 'FRAME 21 = NULL', '',
  ].join('\n');

  test('every Thing field, as written, lower-cased keys (fields keeps the old subset)', () => {
    const { things } = parseDehacked(TEXT);
    assert.deepEqual(things.get(34).all, { width: '786432', speed: '1966080', 'missile damage': '50' });
    assert.deepEqual(things.get(12).all, { 'hit points': '80', 'far attack frame': '450', 'injury frame': '455' });
    assert.equal(things.get(12).fields.health, '80');
  });

  test('Frame duration, next frame, sprite and subnumber as numbers', () => {
    const { frames } = parseDehacked(TEXT);
    assert.deepEqual(frames.get(52), { duration: 2, subnumber: 32769 });
    assert.deepEqual(frames.get(55), { duration: 3, next: 56, sprite: 7 });
  });

  test('Pointer blocks and BEX [CODEPTR]', () => {
    const { pointers, codeptrs } = parseDehacked(TEXT);
    assert.deepEqual([...pointers], [[16, 419]]);
    assert.deepEqual([...codeptrs], [[20, 'A_FireShotgun2'], [21, 'NULL']]);
  });

  test('Weapon, Ammo and Misc blocks', () => {
    const { weapons, ammo, misc } = parseDehacked(TEXT);
    assert.deepEqual(weapons.get(6), { ammo: 3, flashstate: 795, atkstate: 100 });
    assert.deepEqual([...ammo], [[0, { max: 180, per: 12 }], [1, { max: 36 }]]);
    assert.deepEqual(misc, { 'initial bullets': 42, 'bfg cells/shot': 6 });
  });
});

describe('dehInt and spawn sprites (BR3 coverage)', () => {
  test('dehInt reads text with no number as 0', () => {
    assert.equal(lib.dehInt('abc'), 0);
    assert.equal(lib.dehInt(''), 0);
    assert.equal(lib.dehInt('0x1F'), 31);
    assert.equal(lib.dehInt('017'), 15);
    assert.equal(lib.dehInt('-5 tics'), -5);
  });

  test('a new Initial frame with no Frame sprite override takes the sprite of that engine frame', () => {
    const { engine, byMt } = patched('Patch File for DeHackEd v3.0\nDoom version = 21\nPatch format = 6\n\nThing 15 (Cacodemon)\nInitial frame = 100\n');
    assert.equal(byMt('MT_HEAD').spawnstate, 100);
    assert.equal(byMt('MT_HEAD').sprite, engine.states[100].sprite);
  });
});
