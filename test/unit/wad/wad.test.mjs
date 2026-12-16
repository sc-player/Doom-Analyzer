import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import * as wadLib from '../../../scripts/lib/wad/wad.mjs';
import { buildWad, mapLumps, dirEntryOffset } from '../../helpers/build-wad.mjs';
// Namespace import for the map encoders/fixtures: a missing export fails only the tests that use it.
import * as wadBuild from '../../helpers/build-wad.mjs';

// Namespace import: a missing export fails only the tests that call it.
const parseWad = (...args) => wadLib.parseWad(...args);
const readWad = (...args) => wadLib.readWad(...args);
const findMap = (...args) => wadLib.findMap(...args);
const parseDoomMap = (...args) => wadLib.parseDoomMap(...args);
const spawnsOnSkill = (...args) => wadLib.spawnsOnSkill(...args);
const buildSectorLocator = (...args) => wadLib.buildSectorLocator(...args);

const P = 'x/test.wad';

function tempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), 'dra-wad-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function assertCorrupt(fn, { lumpName } = {}) {
  assert.throws(fn, (err) => {
    assert.ok(err instanceof Error, 'expected an Error');
    assert.equal(err.code, undefined, `expected a plain Error, got code ${err.code}: ${err.message}`);
    assert.ok(err.message.startsWith(`${P}: `), `message should start with "${P}: ", got: ${err.message}`);
    assert.match(err.message, /corrupt|truncated/i);
    if (lumpName) assert.ok(err.message.includes(lumpName), `message should name ${lumpName}: ${err.message}`);
    return true;
  });
}

describe('parseWad', () => {
  test('parseWad reads the ident and lump directory', () => {
    const buf = buildWad({
      ident: 'IWAD',
      lumps: [
        { name: 'PLAYPAL', data: Buffer.alloc(768, 1) },
        { name: 'F_START' },
        { name: 'DEHACKED', data: 'Patch File' },
      ],
    });
    const w = parseWad(buf, 'dir/doom2.wad');
    assert.equal(w.ident, 'IWAD');
    assert.equal(w.file, 'doom2.wad');
    assert.equal(w.path, 'dir/doom2.wad');
    assert.deepEqual(w.lumps.map(({ index, name, size }) => ({ index, name, size })), [
      { index: 0, name: 'PLAYPAL', size: 768 },
      { index: 1, name: 'F_START', size: 0 },
      { index: 2, name: 'DEHACKED', size: 10 },
    ]);
    assert.deepEqual(w.bytes(w.lumps[0]), Buffer.alloc(768, 1));
    assert.equal(w.text(w.lumps[2]), 'Patch File');
  });

  test('parseWad reads a PWAD ident', () => {
    const w = parseWad(buildWad({ lumps: [{ name: 'A', data: 'x' }] }), P);
    assert.equal(w.ident, 'PWAD');
  });

  test('parseWad upper-cases lump names and drops bytes after the first NUL', () => {
    const buf = buildWad({
      lumps: [
        { name: 'dehacked' },
        { name: Buffer.from('MAP01\0zz', 'latin1') },
        { name: 'ABCDEFGH' },
      ],
    });
    const w = parseWad(buf, P);
    assert.deepEqual(w.lumps.map(l => l.name), ['DEHACKED', 'MAP01', 'ABCDEFGH']);
  });

  test('find returns the last lump with a name, or null', () => {
    const w = parseWad(buildWad({
      lumps: [
        { name: 'DEHACKED', data: 'one' },
        { name: 'PLAYPAL' },
        { name: 'DEHACKED', data: 'two' },
      ],
    }), P);
    const l = w.find('DEHACKED');
    assert.equal(l.index, 2);
    assert.equal(w.text(l), 'two');
    assert.equal(w.find('NOPE'), null);
  });

  test('parseWad rejects a buffer that is not a WAD', () => {
    assert.throws(() => parseWad(Buffer.from('JUNKxxxxxxxxxxxx', 'latin1'), P),
      { message: 'x/test.wad: not a WAD (JUNK)' });
  });

  test('regression: parseWad rejects a truncated header with a clear error', () => {
    assertCorrupt(() => parseWad(Buffer.from('PWAD\x01\x00', 'latin1'), P));
  });

  test('regression: parseWad rejects a directory that runs past the end of the file', () => {
    const buf = buildWad({ lumps: [{ name: 'THINGS', data: 'abcd' }] });
    buf.writeInt32LE(5, 4);
    assertCorrupt(() => parseWad(buf, P));
  });

  test('regression: parseWad rejects a negative lump count', () => {
    const buf = buildWad({ lumps: [{ name: 'THINGS', data: 'abcd' }] });
    buf.writeInt32LE(-1, 4);
    assertCorrupt(() => parseWad(buf, P));
  });

  // Changed after the B-01 code review: a bad lump fails only when it is read, so one bogus directory entry
  // doesn't reject a WAD whose other lumps are fine.
  test('regression: a lump that extends past the end of the file fails when read, not when the WAD loads', () => {
    const buf = buildWad({ lumps: [{ name: 'THINGS', data: 'abcd' }, { name: 'LINEDEFS', data: 'efgh' }] });
    buf.writeInt32LE(1000, dirEntryOffset(buf, 0) + 4);
    const wad = parseWad(buf, P);
    assert.equal(wad.lumps.length, 2);
    assert.equal(wad.text(wad.find('LINEDEFS')), 'efgh');
    assertCorrupt(() => wad.bytes(wad.find('THINGS')), { lumpName: 'THINGS' });
    assertCorrupt(() => wad.text(wad.find('THINGS')), { lumpName: 'THINGS' });
  });

  test('parseWad accepts zero-size markers whatever their offset', () => {
    const buf = buildWad({ lumps: [{ name: 'MAP01' }, { name: 'THINGS', data: 'abcd' }] });
    const atZero = Buffer.from(buf);
    atZero.writeInt32LE(0, dirEntryOffset(atZero, 0));
    const pastEnd = Buffer.from(buf);
    pastEnd.writeInt32LE(pastEnd.length + 100, dirEntryOffset(pastEnd, 0));
    for (const b of [atZero, pastEnd]) {
      let w;
      assert.doesNotThrow(() => { w = parseWad(b, P); });
      assert.equal(w.lumps[0].size, 0);
    }
  });
});

describe('readWad', () => {
  test('readWad matches parseWad of the same bytes, including sha1', (t) => {
    const dir = tempDir(t);
    const buf = buildWad({
      lumps: [
        { name: 'MAP01' },
        { name: 'THINGS', data: Buffer.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) },
        { name: 'DEHACKED', data: 'Patch File' },
      ],
    });
    const file = join(dir, 'Map.wad');
    writeFileSync(file, buf);
    const r = readWad(file);
    const p = parseWad(readFileSync(file), file);
    assert.equal(r.sha1, createHash('sha1').update(buf).digest('hex'));
    assert.equal(r.sha1, p.sha1);
    assert.equal(r.file, 'Map.wad');
    assert.equal(r.path, file);
    assert.deepEqual(r.lumps, p.lumps);
    assert.equal(r.ident, p.ident);
    assert.deepEqual(r.bytes(r.lumps[1]), p.bytes(p.lumps[1]));
  });

  test('readWad still rejects a non-WAD file', (t) => {
    const dir = tempDir(t);
    const file = join(dir, 'bad.wad');
    writeFileSync(file, 'hello world!', 'latin1');
    assert.throws(() => readWad(file), /bad\.wad: not a WAD \(hell\)/);
  });
});

describe('findMap', () => {
  const iwadBuf = () => buildWad({ ident: 'IWAD', lumps: mapLumps('MAP01', { THINGS: 'iwad' }) });

  test("findMap prefers the PWAD's map over the IWAD's", () => {
    const iwad = parseWad(iwadBuf(), 'doom2.wad');
    const pwad = parseWad(buildWad({ lumps: mapLumps('MAP01', { THINGS: 'pwad' }) }), 'pwad.wad');
    const m = findMap([iwad, pwad], 'map01');
    assert.equal(m.wad, pwad);
    assert.equal(m.marker.name, 'MAP01');
    assert.equal(pwad.text(m.lumps.THINGS), 'pwad');
  });

  test('findMap falls back to the IWAD when the PWAD lacks the map', () => {
    const iwad = parseWad(iwadBuf(), 'doom2.wad');
    const pwad = parseWad(buildWad({ lumps: mapLumps('MAP02', { THINGS: 'p' }) }), 'pwad.wad');
    const m = findMap([iwad, pwad], 'MAP01');
    assert.equal(m.wad, iwad);
  });

  test('findMap throws naming the WADs when the map is missing', () => {
    const iwad = parseWad(iwadBuf(), 'doom2.wad');
    const pwad = parseWad(buildWad({ lumps: mapLumps('MAP02', { THINGS: 'p' }) }), 'pwad.wad');
    assert.throws(() => findMap([iwad, pwad], 'MAP09'), /map MAP09 not found in doom2\.wad, pwad\.wad/);
  });

  test('findMap stops collecting map lumps at the next marker', () => {
    const w = parseWad(buildWad({
      lumps: [
        ...mapLumps('MAP01', { THINGS: 'a', LINEDEFS: 'b' }),
        ...mapLumps('MAP02', { THINGS: 'c', SECTORS: 'd' }),
      ],
    }), P);
    const m = findMap([w], 'MAP01');
    assert.deepEqual(Object.keys(m.lumps), ['THINGS', 'LINEDEFS']);
    assert.equal(w.text(m.lumps.THINGS), 'a');
  });

  test('findMap stops at the first non-map lump after the marker', () => {
    const w = parseWad(buildWad({
      lumps: [
        ...mapLumps('MAP01', { THINGS: 'a' }),
        { name: 'DEHACKED', data: 'x' },
        { name: 'SECTORS', data: 's' },
      ],
    }), P);
    const m = findMap([w], 'MAP01');
    assert.deepEqual(Object.keys(m.lumps), ['THINGS']);
  });

  test('findMap detects doom, hexen and udmf map formats', () => {
    const w = parseWad(buildWad({
      lumps: [
        ...mapLumps('MAP01', { THINGS: 't', VERTEXES: 'v' }),
        ...mapLumps('MAP02', { THINGS: 't', BEHAVIOR: 'b' }),
        ...mapLumps('MAP03', { TEXTMAP: 'namespace="zdoom";', ENDMAP: '' }),
      ],
    }), P);
    assert.equal(findMap([w], 'MAP01').format, 'doom');
    assert.equal(findMap([w], 'MAP02').format, 'hexen');
    const m3 = findMap([w], 'MAP03');
    assert.equal(m3.format, 'udmf');
    assert.deepEqual(Object.keys(m3.lumps).sort(), ['ENDMAP', 'TEXTMAP']);
  });
});

// ---- Doom-format map parsing, skill filter, point-in-sector (AC9) ----

const loadMap = (lumps) => findMap([parseWad(buildWad({ lumps: mapLumps('MAP01', lumps) }), P)], 'MAP01');
const locator = (m) => buildSectorLocator(m, parseDoomMap(m));

const DEFAULT_SECTOR = { floor: 0, ceiling: 128, floorTex: 'FLOOR4_8', ceilingTex: 'CEIL3_5', light: 160, special: 0, tag: 0 };

describe('parseDoomMap', () => {
  test('parseDoomMap reads vertices, sectors and sidedefs', () => {
    const g = parseDoomMap(loadMap(wadBuild.twoRoomMap()));
    assert.deepEqual(g.vertices, [
      { x: 0, y: 0 }, { x: 128, y: 0 }, { x: 256, y: 0 }, { x: 256, y: 128 }, { x: 128, y: 128 }, { x: 0, y: 128 },
    ]);
    assert.deepEqual(g.sectors, [
      { id: 0, ...DEFAULT_SECTOR },
      { id: 1, floor: -16, ceiling: 96, floorTex: 'NUKAGE1', ceilingTex: 'F_SKY1', light: 255, special: 9, tag: 7 },
    ]);
    assert.equal(g.sides.length, 8);
    assert.deepEqual(g.sides[2], { xOfs: 16, yOfs: -8, upper: 'STARTAN3', lower: 'STEP1', middle: '-', sector: 0 });
    assert.equal(g.sides[3].sector, 1);
  });

  test('parseDoomMap resolves a two-sided line to front and back sectors', () => {
    const g = parseDoomMap(loadMap(wadBuild.twoRoomMap()));
    assert.deepEqual(g.lines[2],
      { id: 2, v1: 4, v2: 1, flags: 4, special: 0, tag: 0, right: 2, left: 3, frontSector: 0, backSector: 1 });
    assert.equal(g.lines[4].special, 97);
    assert.equal(g.lines[4].tag, 7);
    assert.equal(g.lines[4].frontSector, 1);
  });

  test('parseDoomMap gives one-sided lines no back side or back sector', () => {
    const g = parseDoomMap(loadMap(wadBuild.twoRoomMap()));
    for (const i of [0, 1, 3, 4, 5, 6]) {
      assert.equal(g.lines[i].left, null, `line ${i} left`);
      assert.equal(g.lines[i].backSector, null, `line ${i} backSector`);
    }
    assert.equal(g.lines[0].right, 0);
    assert.equal(g.lines[0].frontSector, 0);
  });

  test('parseDoomMap reads thing fields, including negative coordinates', () => {
    const g = parseDoomMap(loadMap(wadBuild.twoRoomMap()));
    assert.deepEqual(g.things, [
      { id: 0, x: 64, y: 64, angle: 90, type: 1, flags: 7 },
      { id: 1, x: 192, y: 64, angle: 180, type: 3001, flags: 4 },
      { id: 2, x: 192, y: 96, angle: 0, type: 9, flags: 0x17 },
      { id: 3, x: -32, y: -48, angle: 270, type: 2015, flags: 0x0F },
    ]);
  });

  test('regression: parseDoomMap names a missing map lump', () => {
    const l = wadBuild.twoRoomMap();
    delete l.SECTORS;
    const m = loadMap(l);
    assert.throws(() => parseDoomMap(m), (err) => {
      assert.ok(err instanceof Error, 'expected an Error');
      assert.ok(!(err instanceof TypeError), `expected a clear error, got TypeError: ${err.message}`);
      assert.match(err.message, /MAP01/);
      assert.match(err.message, /SECTORS/);
      return true;
    });
  });
});

describe('spawnsOnSkill', () => {
  const skills = [1, 2, 3, 4, 5];
  const on = (t, opts) => skills.map(s => spawnsOnSkill(t, s, opts));

  test('spawnsOnSkill maps easy, normal and hard bits to skills 1-5', () => {
    assert.deepEqual(on({ flags: 1 }), [true, true, false, false, false]);
    assert.deepEqual(on({ flags: 2 }), [false, false, true, false, false]);
    assert.deepEqual(on({ flags: 4 }), [false, false, false, true, true]);
  });

  test('spawnsOnSkill excludes multiplayer-only things in single player', () => {
    const t = { flags: 0x17 };
    assert.deepEqual(on(t), [false, false, false, false, false]);
    assert.deepEqual(on(t, { multiplayer: true }), [true, true, true, true, true]);
  });

  test('spawnsOnSkill ignores the ambush and not-in-dm/coop bits in single player', () => {
    assert.deepEqual(on({ flags: 0x07 | 0x08 | 0x20 | 0x40 }), [true, true, true, true, true]);
  });

  test('spawnsOnSkill uses the flags of things from parseDoomMap', () => {
    const g = parseDoomMap(loadMap(wadBuild.twoRoomMap()));
    assert.deepEqual(g.things.map(t => spawnsOnSkill(t, 4)), [true, true, false, true]);
  });
});

describe('buildSectorLocator', () => {
  function assertAgree(bsp, ray, points, expected) {
    for (const [x, y] of points) {
      const want = expected(x, y);
      assert.equal(bsp(x, y), want, `BSP at (${x}, ${y})`);
      assert.equal(ray(x, y), want, `ray casting at (${x}, ${y})`);
    }
  }
  const grid = (xs, ys) => xs.flatMap(x => ys.map(y => [x, y]));
  const steps = (from, to) => { const r = []; for (let v = from; v <= to; v += 16) r.push(v); return r; };

  test('buildSectorLocator BSP and ray casting agree across the two-room map', () => {
    const bsp = locator(loadMap(wadBuild.twoRoomMap()));
    const ray = locator(loadMap(wadBuild.twoRoomMap({ nodes: false })));
    const points = [...grid(steps(8, 248), steps(8, 120)), [127.5, 64], [128.5, 64]];
    assert.equal(points.length, 130);
    assertAgree(bsp, ray, points, (x) => (x < 128 ? 0 : 1));
  });

  test('buildSectorLocator BSP and ray casting agree on the horizontally split map', () => {
    const bsp = locator(loadMap(wadBuild.twoRoomMap({ split: 'horizontal' })));
    const ray = locator(loadMap(wadBuild.twoRoomMap({ split: 'horizontal', nodes: false })));
    assertAgree(bsp, ray, grid(steps(8, 120), steps(8, 248)), (x, y) => (y < 128 ? 0 : 1));
  });

  test('buildSectorLocator resolves a point in a room inside a room to the inner sector', () => {
    const loc = locator(loadMap(wadBuild.nestedRoomMap()));
    for (const [x, y] of [[128, 128], [100, 150], [150, 100]]) assert.equal(loc(x, y), 1, `at (${x}, ${y})`);
  });

  test('buildSectorLocator puts points in the outer ring, beside a self-referencing line, in the outer sector', () => {
    const loc = locator(loadMap(wadBuild.nestedRoomMap()));
    for (const [x, y] of [[32, 32], [200, 200], [128, 40], [8, 40], [24, 40]]) {
      assert.equal(loc(x, y), 0, `at (${x}, ${y})`);
    }
  });

  test('buildSectorLocator returns null outside every sector when ray casting', () => {
    const nested = locator(loadMap(wadBuild.nestedRoomMap()));
    for (const [x, y] of [[-10, 50], [300, 128], [128, -1]]) assert.equal(nested(x, y), null, `nested at (${x}, ${y})`);
    const two = locator(loadMap(wadBuild.twoRoomMap({ nodes: false })));
    assert.equal(two(300, 64), null, 'two-room at (300, 64)');
  });

  test('buildSectorLocator falls back to ray casting without usable nodes', () => {
    const fakeNodes = (sig) => {
      const b = Buffer.alloc(28);
      b.write(sig, 0, 4, 'latin1');
      b.writeUInt16LE(wadBuild.ss(0), 24);
      b.writeUInt16LE(wadBuild.ss(0), 26);
      return b;
    };
    const variants = {
      'no NODES': (l) => { delete l.NODES; },
      'empty NODES': (l) => { l.NODES = Buffer.alloc(0); },
      'ZNOD NODES': (l) => { l.NODES = fakeNodes('ZNOD'); },
      'XNOD NODES': (l) => { l.NODES = fakeNodes('XNOD'); },
      'no SSECTORS': (l) => { delete l.SSECTORS; },
    };
    for (const [name, mutate] of Object.entries(variants)) {
      const l = wadBuild.twoRoomMap();
      mutate(l);
      const loc = locator(loadMap(l));
      assert.equal(loc(200, 64), 1, `${name}: (200, 64)`);
      assert.equal(loc(300, 64), null, `${name}: (300, 64)`);
    }
  });

  test('regression: BSP lookup matches the engine for a point on a vertical partition', () => {
    const loc = locator(loadMap(wadBuild.twoRoomMap()));
    assert.equal(loc(128, 64), 0, 'at (128, 64)');
    assert.equal(loc(128, 8), 0, 'at (128, 8)');
  });

  test('regression: BSP lookup matches the engine for a point on a horizontal partition', () => {
    const loc = locator(loadMap(wadBuild.twoRoomMap({ split: 'horizontal' })));
    assert.equal(loc(64, 128), 0, 'at (64, 128)');
  });
});

describe('BSP and ray-cast lookups (BR3 coverage)', () => {
  test('pointOnSide on a slanted node: 0 below the line (front), 1 above it, with and without the sign shortcut', () => {
    const node = { x: 0, y: 0, dx: 2, dy: 1 }; // the line y = x / 2, heading right and up
    assert.equal(wadLib.pointOnSide(4, 0, node), 0);
    assert.equal(wadLib.pointOnSide(0, 4, node), 1);
    assert.equal(wadLib.pointOnSide(-4, 1, node), 1); // fx and fy differ in sign: shortcut
    assert.equal(wadLib.pointOnSide(4, -1, node), 0);
    assert.equal(wadLib.pointOnSide(-4, -5, node), 0); // same signs: the cross-product test
    assert.equal(wadLib.pointOnSide(-4, -1, node), 1);
  });

  test('a two-level node tree is walked down to the subsector (the sector of its first seg)', () => {
    const i16 = (...v) => { const b = Buffer.alloc(2 * v.length); v.forEach((x, i) => b.writeInt16LE(x, 2 * i)); return b; };
    const node = (x, y, dx, dy, right, left) => Buffer.concat([i16(x, y, dx, dy), Buffer.alloc(16), Buffer.from([right & 255, right >> 8, left & 255, left >> 8])]);
    const seg = side => i16(0, 0, 0, 0, side, 0); // v1 v2 angle linedef side offset
    const segs = Buffer.concat([seg(0), seg(1)]);
    const ss = Buffer.concat([i16(1, 0), i16(1, 1)]); // numsegs, firstseg: subsector 0 -> seg 0 (front, sector 7), 1 -> seg 1 (back, 8)
    // node 0 splits at x = 0 (x > 0 gives subsector 0); the root (the last node) splits at x = 10 (x > 10 gives subsector 1,
    // else node 0)
    const nodes = Buffer.concat([node(0, 0, 0, 1, 0x8000, 0x8001), node(10, 0, 0, -1, 0, 0x8001)]);
    const bytes = { 1: nodes, 2: ss, 3: segs };
    const map = { lumps: { NODES: 1, SSECTORS: 2, SEGS: 3 }, wad: { bytes: l => bytes[l] } };
    const where = wadLib.buildSectorLocator(map, { lines: [{ frontSector: 7, backSector: 8 }] });
    assert.equal(where(5, 0), 7);
    assert.equal(where(-5, 0), 8);
    assert.equal(where(50, 0), 8);
  });

  test('nested sectors: the ray-cast locator answers with the smaller one', () => {
    const vertices = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }, { x: 40, y: 40 }, { x: 60, y: 40 }, { x: 60, y: 60 }, { x: 40, y: 60 }];
    const ring = (a, front, back) => [0, 1, 2, 3].map(i => ({ v1: a + i, v2: a + ((i + 1) % 4), frontSector: front, backSector: back }));
    const lines = [...ring(0, 1, null), ...ring(4, 2, null)]; // two sectors that both contain (50, 50)
    const where = wadLib.raycastSectorLocator({ vertices, lines });
    assert.equal(where(10, 10), 1);
    assert.equal(where(50, 50), 2);
    assert.equal(where(500, 500), null);
  });
});
