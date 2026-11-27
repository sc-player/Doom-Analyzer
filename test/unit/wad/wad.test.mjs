import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import * as wadLib from '../../../scripts/lib/wad/wad.mjs';
import { buildWad, mapLumps, dirEntryOffset } from '../../helpers/build-wad.mjs';

// Namespace import: a missing export fails only the tests that call it.
const parseWad = (...args) => wadLib.parseWad(...args);
const readWad = (...args) => wadLib.readWad(...args);
const findMap = (...args) => wadLib.findMap(...args);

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

  test('regression: parseWad rejects a lump that extends past the end of the file', () => {
    const buf = buildWad({ lumps: [{ name: 'THINGS', data: 'abcd' }] });
    buf.writeInt32LE(1000, dirEntryOffset(buf, 0) + 4);
    assertCorrupt(() => parseWad(buf, P), { lumpName: 'THINGS' });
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
