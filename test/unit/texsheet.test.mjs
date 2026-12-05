// Texture contact sheets: numbered cells, each texture scaled to fit its cell, transparent pixels on a grey checker.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { contactSheet } from '../../scripts/lib/texsheet.mjs';

describe('contactSheet', () => {
  test('a grid of cells, each with its number above the picture; pictures scaled to fit', () => {
    const red = { width: 64, height: 64, pixels: new Int16Array(64 * 64).fill(1) };
    const blue = { width: 256, height: 128, pixels: new Int16Array(256 * 128).fill(2) };
    const rgb = i => (i === 1 ? [255, 0, 0] : i === 2 ? [0, 0, 255] : [0, 0, 0]);
    const s = contactSheet([{ n: 1, picture: red }, { n: 12, picture: blue }], rgb, { cols: 2, cell: 128 });
    assert.equal(s.width, 2 * (128 + 8));
    assert.ok(s.height >= 128 + 16);
    const px = (x, y) => [...s.rgb.subarray((y * s.width + x) * 3, (y * s.width + x) * 3 + 3)];
    // cell 0: the 64 x 64 texture drawn at 2x fills the 128 box; cell 1: 256 wide drawn at 0.5x
    assert.deepEqual(px(4 + 64, s.labelHeight + 64), [255, 0, 0]);
    assert.deepEqual(px(136 + 4 + 64, s.labelHeight + 30), [0, 0, 255]);
    // a label pixel is white somewhere in the label strip of cell 1
    let white = false;
    for (let y = 0; y < s.labelHeight; y++) for (let x = 136; x < 272; x++) if (px(x, y).every(v => v === 255)) white = true;
    assert.ok(white);
  });
});
