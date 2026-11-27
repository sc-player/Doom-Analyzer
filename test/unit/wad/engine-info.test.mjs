import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as lib from '../../../scripts/lib/wad/engine-info.mjs';

// Namespace import: a missing export fails only the tests that call it.
const parseMobjFlags = (...a) => lib.parseMobjFlags(...a);
const parseSpriteNames = (...a) => lib.parseSpriteNames(...a);
const parseMobjInfo = (...a) => lib.parseMobjInfo(...a);
const readMobjInfo = (...a) => lib.readMobjInfo(...a);
const readSpriteNames = (...a) => lib.readSpriteNames(...a);

// Real engine source from the dsda-doom submodule (read only, never written).
const SRC = fileURLToPath(new URL('../../../dsda-doom/prboom2/src/', import.meta.url));
const MISSING = 'dsda-doom submodule not checked out (git submodule update --init)';
const haveSrc = existsSync(join(SRC, 'info.c')) && existsSync(join(SRC, 'p_mobj.h'));
const infoRawText = haveSrc ? readFileSync(join(SRC, 'info.c'), 'latin1') : null;
const mobjRawText = haveSrc ? readFileSync(join(SRC, 'p_mobj.h'), 'latin1') : null;

function real() {
  if (!haveSrc) throw new Error(MISSING);
  return { infoRaw: infoRawText, mobjRaw: mobjRawText };
}

// Build LF and CRLF variants ourselves, independent of how git checked the file out.
const toLf = (s) => s.replace(/\r\n/g, '\n');
const toCrlf = (s) => toLf(s).replace(/\n/g, '\r\n');

function realTable() {
  const { infoRaw, mobjRaw } = real();
  const flags = parseMobjFlags(mobjRaw);
  return { flags, table: parseMobjInfo(infoRaw, flags) };
}

const countsKill = (entry, flags) => (entry.flags & flags.MF_COUNTKILL) !== 0n;

// Synthetic imp: copies the real MT_TROOP entry line for line, including the two-comment flags line.
const IMP_LINES = [
  'const char *doom_sprnames[] = {',
  '  "TROO",',
  '  NULL',
  '};',
  '',
  'state_t doom_states[2] = {',
  '  {SPR_TROO,0,10,A_Look,S_TROO_STND2,0,0},  // S_TROO_STND',
  '  {SPR_TROO,1,10,A_Look,S_TROO_STND,0,0}, // S_TROO_STND2',
  '};',
  '',
  'doom_mobjinfo_t doom_mobjinfo[1] = {',
  '  {   // MT_TROOP',
  '    3001,   // doomednum',
  '    S_TROO_STND,    // spawnstate',
  '    60,   // spawnhealth',
  '    S_TROO_RUN1,    // seestate',
  '    sfx_bgsit1,   // seesound',
  '    8,    // reactiontime',
  '    0,    // attacksound',
  '    S_TROO_PAIN,    // painstate',
  '    200,    // painchance',
  '    sfx_popain,   // painsound',
  '    S_TROO_ATK1,    // meleestate',
  '    S_TROO_ATK1,    // missilestate',
  '    S_TROO_DIE1,    // deathstate',
  '    S_TROO_XDIE1,   // xdeathstate',
  '    sfx_bgdth1,   // deathsound',
  '    8,    // speed',
  '    20*FRACUNIT,    // radius',
  '    56*FRACUNIT,    // height',
  '    100,    // mass',
  '    0,    // damage',
  '    sfx_bgact,    // activesound',
  '    MF_SOLID|MF_SHOOTABLE|MF_COUNTKILL, // killough |MF_TRANSLUCENT,   // flags     // phares',
  '    S_TROO_RAISE1   // raisestate',
  '  },',
  '};',
  '',
];
const IMP_INFO = IMP_LINES.join('\n');
// MF_TRANSLUCENT is included on purpose: parsing the commented-out "|MF_TRANSLUCENT" would show up.
const IMP_FLAGS = { MF_SOLID: 0x2n, MF_SHOOTABLE: 0x4n, MF_COUNTKILL: 0x400000n, MF_TRANSLUCENT: 0x80000000n };

describe('parseMobjFlags', () => {
  test('parseMobjFlags reads MF_ bit values from p_mobj.h, including bits above 32', () => {
    const { mobjRaw } = real();
    const flags = parseMobjFlags(mobjRaw);
    assert.equal(flags.MF_SOLID, 0x2n);
    assert.equal(flags.MF_SHOOTABLE, 0x4n);
    assert.equal(flags.MF_COUNTKILL, 0x400000n);
    assert.equal(flags.MF_TOUCHY, 0x100000000n);
    assert.equal(Object.keys(flags).filter((k) => k.includes('free')).length, 0,
      'the commented "// this is free 0x..." line must not add a key');
  });
});

describe('parseSpriteNames', () => {
  test('parseSpriteNames lists sprites in SPR_ order', () => {
    const { infoRaw } = real();
    const names = parseSpriteNames(infoRaw);
    assert.equal(names[0], 'TROO');
    assert.equal(names[29], 'POSS');
    assert.equal(names.length, 245);
  });
});

describe('parseMobjInfo on the real info.c', () => {
  test('parseMobjInfo builds 145 entries from the real info.c', () => {
    const { table } = realTable();
    assert.equal(table.entries.length, 145);
    assert.equal(table.entries[0].mt, 'MT_PLAYER');
    assert.equal(table.entries.at(-1).mt, 'MT_MUSICSOURCE');
  });

  test('zombieman is doomednum 3004 with 20 hp and counts as a kill', () => {
    const { flags, table } = realTable();
    const e = table.entries.find((x) => x.mt === 'MT_POSSESSED');
    assert.ok(e, 'MT_POSSESSED not found');
    assert.equal(e.doomednum, 3004);
    assert.equal(e.health, 20);
    assert.equal(e.radius, 20);
    assert.equal(e.height, 56);
    assert.equal(e.sprite, 'POSS');
    assert.ok(countsKill(e, flags), 'MT_POSSESSED should have MF_COUNTKILL');
  });

  test('all 19 kill-counting monsters are found', () => {
    const { flags, table } = realTable();
    const kills = table.entries.filter((e) => countsKill(e, flags)).map((e) => e.mt).sort();
    const expected = ['MT_POSSESSED', 'MT_SHOTGUY', 'MT_VILE', 'MT_UNDEAD', 'MT_FATSO', 'MT_CHAINGUY',
      'MT_TROOP', 'MT_SERGEANT', 'MT_SHADOWS', 'MT_HEAD', 'MT_BRUISER', 'MT_KNIGHT', 'MT_SPIDER',
      'MT_BABY', 'MT_CYBORG', 'MT_PAIN', 'MT_WOLFSS', 'MT_KEEN', 'MT_DOGS'].sort();
    assert.deepEqual(kills, expected);
    for (const mt of ['MT_SKULL', 'MT_BOSSBRAIN', 'MT_PLAYER']) {
      assert.ok(!kills.includes(mt), `${mt} must not count as a kill`);
    }
  });

  test('readMobjInfo and readSpriteNames give the same result as the parse functions', () => {
    const { infoRaw, mobjRaw } = real();
    assert.deepEqual(readMobjInfo(SRC), parseMobjInfo(infoRaw, parseMobjFlags(mobjRaw)));
    assert.deepEqual(readSpriteNames(SRC), parseSpriteNames(infoRaw));
  });
});

describe('regressions', () => {
  test('regression: CRLF info.c broke comment stripping', () => {
    const { infoRaw, mobjRaw } = real();
    const lf = toLf(infoRaw);
    const crlf = toCrlf(infoRaw);
    const mobjLf = toLf(mobjRaw);
    const mobjCrlf = toCrlf(mobjRaw);

    const flagsCrlf = parseMobjFlags(mobjCrlf);
    assert.deepEqual(flagsCrlf, parseMobjFlags(mobjLf));

    const crlfResult = parseMobjInfo(crlf, flagsCrlf);
    const lfResult = parseMobjInfo(lf, flagsCrlf);
    // Direct check on the CRLF result: two equally broken tables would still deepEqual.
    const zombie = crlfResult.entries.find((e) => e.mt === 'MT_POSSESSED');
    assert.ok(zombie, 'MT_POSSESSED not found in CRLF result');
    assert.equal(zombie.health, 20);
    assert.equal(zombie.doomednum, 3004);
    assert.deepEqual(crlfResult, lfResult);

    assert.deepEqual(parseSpriteNames(crlf), parseSpriteNames(lf));
  });

  test('regression: CRLF info.c broke comment stripping (synthetic entry)', () => {
    const crlfImp = IMP_LINES.join('\r\n');
    const got = parseMobjInfo(crlfImp, IMP_FLAGS).entries[0];
    assert.equal(got.doomednum, 3001);
    assert.equal(got.health, 60);
    assert.equal(got.flags, 0x400006n);
    assert.deepEqual(got, parseMobjInfo(IMP_INFO, IMP_FLAGS).entries[0]);
  });

  test('regression: imp flags line with two // comments parsed as 0', () => {
    const e = parseMobjInfo(IMP_INFO, IMP_FLAGS).entries[0];
    assert.equal(e.flags, 0x400006n, 'flags must be SOLID|SHOOTABLE|COUNTKILL, not 0n and not TRANSLUCENT');
    assert.equal(e.mt, 'MT_TROOP');
    assert.equal(e.doomednum, 3001);
    assert.equal(e.health, 60);
    assert.equal(e.painchance, 200);
    assert.equal(e.speed, 8);
    assert.equal(e.radius, 20);
    assert.equal(e.height, 56);
    assert.equal(e.mass, 100);
    assert.equal(e.spawnstate, 0);
    assert.equal(e.sprite, 'TROO');
  });

  describe('regression: imp flags line with two // comments parsed as 0', () => {
    test('the real imp counts as a kill', () => {
      const { flags, table } = realTable();
      const e = table.entries.find((x) => x.mt === 'MT_TROOP');
      assert.ok(e, 'MT_TROOP not found');
      assert.equal(e.doomednum, 3001);
      assert.equal(e.health, 60);
      assert.equal(e.flags, flags.MF_SOLID | flags.MF_SHOOTABLE | flags.MF_COUNTKILL);
      assert.equal(e.flags, 0x400006n);
    });
  });
});
