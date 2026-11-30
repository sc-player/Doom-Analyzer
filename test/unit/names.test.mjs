// BL15 (a): readable thing names for query output. The trace logs things by sprite (kill/pickup rows also carry the
// mobj type index = things.json mtIndex); thingNamer turns both into the map's own names (DEHACKED renames included).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import * as lib from '../../scripts/lib/names.mjs';
import { realEngine } from '../helpers/engine-src.mjs';

const thingNamer = (...a) => lib.thingNamer(...a);
const kill = (thing, type) => ({ tic: 1, type: 'kill', detail: { thing, type: String(type), tx: '0', ty: '0' } });

// things.json rows (only the fields the namer reads); STRG renames the spectre (mtIndex 13) 'Spectrocaco', and it
// uses the cacodemon sprite
const THINGS = [
  { name: 'Demon', mtIndex: 12 }, { name: 'Hell knight', mtIndex: 17 }, { name: 'Spectrocaco', mtIndex: 13 },
  { name: 'Cacodemon', mtIndex: 14 }, { name: 'Player 1 start', mtIndex: null }, { name: 'Rocket', mtIndex: 65 },
];

describe('thingNamer (BL15 a)', () => {
  test('a mobj type index is named from things.json, in lower case', () => {
    const n = thingNamer({ things: THINGS });
    assert.equal(n.type(12), 'demon');
    assert.equal(n.type('17'), 'hell knight');
    assert.equal(n.type(13), 'spectrocaco');
    assert.equal(n.type(65), 'rocket');
  });

  test('a type the map does not place falls back to the vanilla name, then to the sprite', () => {
    const n = thingNamer({ things: THINGS });
    assert.equal(n.type(5), 'revenant');
    assert.equal(n.type(999, 'XYZ1'), 'XYZ1');
    assert.equal(n.type(null, 'SKEL'), 'revenant');
  });

  test('a sprite is named by the types kill rows pair it with; a shared sprite lists every name', () => {
    const n = thingNamer({ things: THINGS, events: [kill('SARG', 12), kill('BOS2', 17), kill('HEAD', 14), kill('HEAD', 13), kill('HEAD', 14)] });
    assert.equal(n.sprite('SARG'), 'demon');
    assert.equal(n.sprite('BOS2'), 'hell knight');
    assert.equal(n.sprite('HEAD'), 'spectrocaco or cacodemon');
  });

  test('pickup rows pair item sprites with their type the same way', () => {
    const n = thingNamer({ things: THINGS, events: [{ tic: 1, type: 'pickup', detail: { thing: 'ROCK', type: '65' } }] });
    assert.equal(n.sprite('ROCK'), 'rocket');
  });

  test('a sprite no kill row pairs falls back to the vanilla monster and projectile names', () => {
    const n = thingNamer({ things: THINGS });
    assert.deepEqual(['SARG', 'BOS2', 'HEAD', 'SKEL', 'TROO', 'POSS', 'SPOS', 'CPOS', 'VILE', 'SKUL', 'FATT', 'BAL1', 'FATB'].map(n.sprite), [
      'demon', 'hell knight', 'cacodemon', 'revenant', 'imp', 'zombieman', 'shotgun guy', 'chaingunner', 'arch-vile',
      'lost soul', 'mancubus', 'imp fireball', 'revenant rocket',
    ]);
    assert.equal(n.sprite('XYZ1'), 'XYZ1');
  });

  test("special sources: 'player' is the player's own attack, 'none' the environment, empty stays empty", () => {
    const n = thingNamer({ things: THINGS });
    assert.equal(n.sprite('player'), 'own attack');
    assert.equal(n.sprite('none'), 'environment');
    assert.equal(n.sprite(''), '');
    assert.equal(n.sprite(undefined), '');
  });

  test('the vanilla fallback tables match the engine: type index -> MT name, monster spawn sprites', () => {
    const { engine } = realEngine();
    for (const [i, mt] of Object.entries(lib.VANILLA_MT)) assert.equal(engine.entries[i].mt, mt, `type ${i}`);
    for (const [i, name] of Object.entries(lib.VANILLA_TYPE_NAMES)) {
      const sprite = engine.entries[i].sprite;
      if (lib.VANILLA_SPRITE_NAMES[sprite] && sprite !== 'SARG') assert.equal(lib.VANILLA_SPRITE_NAMES[sprite], name, `${sprite}`);
    }
  });
});
