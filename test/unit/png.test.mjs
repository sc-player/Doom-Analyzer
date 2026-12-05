// PNG writer for texture contact sheets (RGB, 8 bits, no filter).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';

import { encodePng } from '../../scripts/lib/png.mjs';

describe('encodePng', () => {
  test('signature, IHDR and the pixel rows (filter byte 0 + RGB) in IDAT', () => {
    const rgb = Buffer.from([255, 0, 0, 0, 255, 0, 0, 0, 255, 10, 20, 30]);   // 2 x 2
    const png = encodePng(2, 2, rgb);
    assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
    assert.equal(png.toString('latin1', 12, 16), 'IHDR');
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20), png[24], png[25]], [2, 2, 8, 2]);
    const idat = png.indexOf('IDAT', 0, 'latin1');
    const len = png.readUInt32BE(idat - 4);
    assert.deepEqual([...inflateSync(png.subarray(idat + 4, idat + 4 + len))], [0, 255, 0, 0, 0, 255, 0, 0, 0, 0, 255, 10, 20, 30]);
    assert.equal(png.toString('latin1', png.length - 8, png.length - 4), 'IEND');
  });
});
