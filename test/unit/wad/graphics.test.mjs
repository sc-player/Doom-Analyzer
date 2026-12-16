// WAD graphics (user, 2026-12-05: judge textures from the picture): palette, flats, patches and wall textures composed
// from TEXTURE1/2 + PNAMES, with later WADs (PWADs) overriding earlier ones (the IWAD), as the engine does.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { parseWad } from '../../../scripts/lib/wad/wad.mjs';
import { wadGraphics } from '../../../scripts/lib/wad/graphics.mjs';

// a WAD buffer from [name, Buffer] lumps
function wad(lumps, ident = 'PWAD') {
  const data = Buffer.concat(lumps.map(([, b]) => b));
  const dir = Buffer.alloc(16 * lumps.length);
  let pos = 12;
  lumps.forEach(([name, b], i) => {
    dir.writeInt32LE(b.length ? pos : 0, i * 16); dir.writeInt32LE(b.length, i * 16 + 4); dir.write(name.padEnd(8, '\0'), i * 16 + 8, 'latin1');
    pos += b.length;
  });
  const head = Buffer.alloc(12);
  head.write(ident, 0, 'latin1'); head.writeInt32LE(lumps.length, 4); head.writeInt32LE(12 + data.length, 8);
  return parseWad(Buffer.concat([head, data, dir]), `${ident}.wad`);
}
const E = Buffer.alloc(0);
// palette: index i = (i, 2i, 3i) mod 256
const PLAYPAL = Buffer.from(Array.from({ length: 768 }, (_, k) => ((Math.floor(k / 3) * ((k % 3) + 1)) % 256)));
const flat = v => Buffer.alloc(4096, v);
// a 2 x 2 patch: column 0 = [1, 2], column 1 = one post at row 1 = [3] (row 0 transparent)
function patch2() {
  const b = [];
  const head = Buffer.alloc(8 + 2 * 4);
  head.writeInt16LE(2, 0); head.writeInt16LE(2, 2);
  const col0 = Buffer.from([0, 2, 0, 1, 2, 0, 0xff]);
  const col1 = Buffer.from([1, 1, 0, 3, 0, 0xff]);
  head.writeInt32LE(16, 8); head.writeInt32LE(16 + col0.length, 12);
  b.push(head, col0, col1);
  return Buffer.concat(b);
}
const pnames = names => { const b = Buffer.alloc(4 + 8 * names.length); b.writeInt32LE(names.length, 0); names.forEach((n, i) => b.write(n.padEnd(8, '\0'), 4 + i * 8, 'latin1')); return b; };
// TEXTURE1 with textures [{ name, width, height, patches: [{ x, y, patch index }] }]
function texture1(texs) {
  const bodies = texs.map(t => {
    const b = Buffer.alloc(22 + 10 * t.patches.length);
    b.write(t.name.padEnd(8, '\0'), 0, 'latin1'); b.writeInt16LE(t.width, 12); b.writeInt16LE(t.height, 14); b.writeInt16LE(t.patches.length, 20);
    t.patches.forEach((p, i) => { b.writeInt16LE(p.x, 22 + i * 10); b.writeInt16LE(p.y, 24 + i * 10); b.writeInt16LE(p.patch, 26 + i * 10); });
    return b;
  });
  const head = Buffer.alloc(4 + 4 * texs.length);
  head.writeInt32LE(texs.length, 0);
  let o = head.length;
  bodies.forEach((b, i) => { head.writeInt32LE(o, 4 + i * 4); o += b.length; });
  return Buffer.concat([head, ...bodies]);
}

const IWAD = wad([['PLAYPAL', PLAYPAL], ['PNAMES', pnames(['PAT1'])], ['TEXTURE1', texture1([{ name: 'WALL1', width: 4, height: 2, patches: [{ x: 0, y: 0, patch: 0 }, { x: 2, y: 0, patch: 0 }] }])],
  ['P_START', E], ['PAT1', patch2()], ['P_END', E], ['F_START', E], ['FLOOR1', flat(5)], ['SLIME01', flat(6)], ['F_END', E]], 'IWAD');

describe('wadGraphics', () => {
  test('palette, flats and a composed wall texture (transparent pixels are -1)', () => {
    const g = wadGraphics([IWAD]);
    assert.deepEqual(g.rgb(2), [2, 4, 6]);
    assert.equal(g.flat('FLOOR1').length, 4096);
    assert.equal(g.flat('floor1')[0], 5);
    assert.equal(g.flat('NOPE'), null);
    const t = g.texture('WALL1');
    assert.deepEqual([t.width, t.height], [4, 2]);
    assert.deepEqual([...t.pixels], [1, -1, 1, -1, 2, 3, 2, 3]);
    assert.equal(g.texture('NOPE'), null);
  });

  test('a PWAD overrides flats, patches and texture lists; where each came from is reported', () => {
    const pw = wad([['P_START', E], ['PAT1', (() => { const p = patch2(); p[16 + 3] = 9; return p; })()], ['P_END', E],
      ['FF_START', E], ['SLIME01', flat(7)], ['FF_END', E]]);
    const g = wadGraphics([IWAD, pw]);
    assert.equal(g.flat('SLIME01')[0], 7);
    assert.equal(g.flat('FLOOR1')[0], 5);
    assert.deepEqual([...g.texture('WALL1').pixels], [9, -1, 9, -1, 2, 3, 2, 3]);
    assert.deepEqual(g.origin('flat', 'SLIME01'), { wad: 'PWAD.wad', replaced: true });
    assert.deepEqual(g.origin('flat', 'FLOOR1'), { wad: 'IWAD.wad', replaced: false });
    assert.deepEqual(g.origin('texture', 'WALL1'), { wad: 'IWAD.wad', replaced: true });     // its patch comes from the PWAD
    const pw2 = wad([['PNAMES', pnames(['PAT1'])], ['TEXTURE1', texture1([{ name: 'WALL2', width: 2, height: 2, patches: [{ x: 0, y: 0, patch: 0 }] }])]]);
    const g2 = wadGraphics([IWAD, pw2]);
    assert.equal(g2.texture('WALL1'), null);           // a PWAD's TEXTURE1 replaces the IWAD's list
    assert.deepEqual([...g2.texture('WALL2').pixels], [1, -1, 2, 3]);
    assert.deepEqual(g2.origin('texture', 'WALL2'), { wad: 'PWAD.wad', replaced: false });
  });
});

describe('wadGraphics: patches outside the patch markers (BR3 coverage)', () => {
  const tex = (patchName) => wad([['PLAYPAL', PLAYPAL], ['PNAMES', pnames([patchName])],
    ['TEXTURE1', texture1([{ name: 'WALL2', width: 2, height: 2, patches: [{ x: 0, y: 0, patch: 0 }] }])],
    ['LOOSE', patch2()]], 'IWAD');

  test('a texture patch stored as a plain lump (no P_START) is still drawn', () => {
    const t = wadGraphics([tex('LOOSE')]).texture('WALL2');
    assert.deepEqual([...t.pixels], [1, -1, 2, 3]);
  });

  test('a texture whose patch lump exists nowhere is left transparent', () => {
    const t = wadGraphics([tex('MISSING')]).texture('WALL2');
    assert.deepEqual([...t.pixels], [-1, -1, -1, -1]);
  });
});
