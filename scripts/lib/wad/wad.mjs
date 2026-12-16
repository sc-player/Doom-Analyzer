// WAD reading and Doom-format map parsing.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { basename } from 'node:path';

export function parseWad(buffer, path) {
  if (buffer.length < 12) throw new Error(`${path}: truncated WAD header (${buffer.length} bytes)`);
  const ident = buffer.toString('latin1', 0, 4);
  if (ident !== 'IWAD' && ident !== 'PWAD') throw new Error(`${path}: not a WAD (${ident})`);
  const count = buffer.readInt32LE(4);
  const dirOfs = buffer.readInt32LE(8);
  if (count < 0) throw new Error(`${path}: corrupt WAD directory (lump count ${count})`);
  if (count > 0 && (dirOfs < 0 || dirOfs + 16 * count > buffer.length)) {
    throw new Error(`${path}: corrupt WAD directory (offset ${dirOfs}, ${count} lumps, file is ${buffer.length} bytes)`);
  }
  const lumps = [];
  for (let i = 0; i < count; i++) {
    const e = dirOfs + 16 * i;
    const pos = buffer.readInt32LE(e);
    const size = buffer.readInt32LE(e + 4);
    const name = name8(buffer, e + 8);
    // zero-size markers may carry any pos. A lump outside the file is kept (flagged) and only fails when
    // read, so one bogus entry doesn't reject a WAD whose other lumps are fine.
    const lump = { index: i, pos, size, name };
    if (size < 0 || (size > 0 && (pos < 0 || pos + size > buffer.length))) {
      lump.corrupt = `${path}: corrupt lump ${i} ${name || '(unnamed)'} (pos ${pos}, size ${size}, file is ${buffer.length} bytes)`;
    }
    lumps.push(lump);
  }
  const check = lump => { if (lump.corrupt) throw new Error(lump.corrupt); return lump; };
  return {
    path,
    file: basename(path),
    ident,
    lumps,
    sha1: createHash('sha1').update(buffer).digest('hex'),
    bytes(lump) { check(lump); return buffer.subarray(lump.pos, lump.pos + lump.size); },
    text(lump) { check(lump); return buffer.toString('latin1', lump.pos, lump.pos + lump.size); },
    // last lump with that name wins, as in the engine
    find(name) {
      for (let i = lumps.length - 1; i >= 0; i--) if (lumps[i].name === name) return lumps[i];
      return null;
    },
  };
}

export function readWad(path) {
  return parseWad(readFileSync(path), path);
}

const MAP_LUMPS = ['THINGS', 'LINEDEFS', 'SIDEDEFS', 'VERTEXES', 'SEGS', 'SSECTORS', 'NODES',
  'SECTORS', 'REJECT', 'BLOCKMAP', 'BEHAVIOR', 'TEXTMAP', 'ZNODES', 'ENDMAP', 'SCRIPTS'];

// Returns { wad, marker, lumps: {THINGS: lump, ...}, format } for the map, searching the
// given WADs last-to-first (PWAD overrides IWAD).
export function findMap(wads, mapName) {
  const name = mapName.toUpperCase();
  for (let w = wads.length - 1; w >= 0; w--) {
    const wad = wads[w];
    const marker = wad.lumps.findLast(l => l.name === name);
    if (!marker) continue;
    const lumps = {};
    for (let i = marker.index + 1; i < wad.lumps.length; i++) {
      const l = wad.lumps[i];
      if (!MAP_LUMPS.includes(l.name) || lumps[l.name]) break;
      lumps[l.name] = l;
    }
    const format = lumps.TEXTMAP ? 'udmf' : lumps.BEHAVIOR ? 'hexen' : 'doom';
    return { wad, marker, lumps, format };
  }
  throw new Error(`map ${name} not found in ${wads.map(w => w.file).join(', ')}`);
}

function name8(buf, ofs) {
  return buf.toString('latin1', ofs, ofs + 8).replace(/\0.*$/s, '').toUpperCase();
}

// Doom-format map → plain JS arrays. Indices are the ids the engine uses
// (line iLineID, sector iSectorID).
export function parseDoomMap(map) {
  if (map.format !== 'doom') throw new Error(`map format ${map.format} not supported yet`);
  const b = n => {
    const lump = map.lumps[n];
    if (!lump) throw new Error(`${map.marker.name}: missing ${n} lump`);
    return map.wad.bytes(lump);
  };

  const vb = b('VERTEXES');
  const vertices = [];
  for (let o = 0; o + 4 <= vb.length; o += 4) vertices.push({ x: vb.readInt16LE(o), y: vb.readInt16LE(o + 2) });

  const sb = b('SECTORS');
  const sectors = [];
  for (let o = 0, i = 0; o + 26 <= sb.length; o += 26, i++) {
    sectors.push({
      id: i,
      floor: sb.readInt16LE(o), ceiling: sb.readInt16LE(o + 2),
      floorTex: name8(sb, o + 4), ceilingTex: name8(sb, o + 12),
      light: sb.readInt16LE(o + 20), special: sb.readInt16LE(o + 22), tag: sb.readInt16LE(o + 24),
    });
  }

  const sdb = b('SIDEDEFS');
  const sides = [];
  for (let o = 0; o + 30 <= sdb.length; o += 30) {
    sides.push({
      xOfs: sdb.readInt16LE(o), yOfs: sdb.readInt16LE(o + 2),
      upper: name8(sdb, o + 4), lower: name8(sdb, o + 12), middle: name8(sdb, o + 20),
      sector: sdb.readUInt16LE(o + 28),
    });
  }

  const lb = b('LINEDEFS');
  const lines = [];
  for (let o = 0, i = 0; o + 14 <= lb.length; o += 14, i++) {
    const right = lb.readUInt16LE(o + 10), left = lb.readUInt16LE(o + 12);
    const rs = right === 0xffff ? null : sides[right];
    const ls = left === 0xffff ? null : sides[left];
    lines.push({
      id: i,
      v1: lb.readUInt16LE(o), v2: lb.readUInt16LE(o + 2),
      flags: lb.readUInt16LE(o + 4), special: lb.readUInt16LE(o + 6), tag: lb.readInt16LE(o + 8),
      right: rs ? right : null, left: ls ? left : null,
      frontSector: rs ? rs.sector : null, backSector: ls ? ls.sector : null,
    });
  }

  const tb = b('THINGS');
  const things = [];
  for (let o = 0, i = 0; o + 10 <= tb.length; o += 10, i++) {
    things.push({
      id: i,
      x: tb.readInt16LE(o), y: tb.readInt16LE(o + 2), angle: tb.readInt16LE(o + 4),
      type: tb.readUInt16LE(o + 6), flags: tb.readUInt16LE(o + 8),
    });
  }

  return { vertices, sectors, sides, lines, things };
}

export const LINE_FLAGS = {
  BLOCKING: 0x0001, BLOCKMONSTERS: 0x0002, TWOSIDED: 0x0004, DONTPEGTOP: 0x0008,
  DONTPEGBOTTOM: 0x0010, SECRET: 0x0020, SOUNDBLOCK: 0x0040, DONTDRAW: 0x0080, MAPPED: 0x0100,
  PASSUSE: 0x0200, // Boom
};

export const THING_FLAGS = {
  EASY: 0x0001, NORMAL: 0x0002, HARD: 0x0004, AMBUSH: 0x0008, MULTIPLAYER: 0x0010,
  NOT_DM: 0x0020, NOT_COOP: 0x0040, FRIEND: 0x0080,
};

// Skill 1-5 → thing flag bit (ITYTD/HNTR share EASY, UV/NM share HARD).
export function spawnsOnSkill(thing, skill, { multiplayer = false } = {}) {
  const bit = skill <= 2 ? THING_FLAGS.EASY : skill === 3 ? THING_FLAGS.NORMAL : THING_FLAGS.HARD;
  if (!(thing.flags & bit)) return false;
  if (!multiplayer && (thing.flags & THING_FLAGS.MULTIPLAYER)) return false;
  return true;
}

// 16.16 fixed-point helpers matching the engine's fixed_t arithmetic.
const FRAC = 65536;
const toFixed = v => Math.floor(v * FRAC) | 0;          // engine fixed_t (int32)
const fixedMul = (a, b) => Math.floor((a * b) / FRAC); // (int64)a*b >> 16; |a*b| < 2^47, exact in a double

// BSP side test: literal port of dsda-doom R_CompatiblePointOnSide (r_main.c), the one
// vanilla-format maps use. x, y in map units (may be fractional); node = {x, y, dx, dy} int16
// map units from NODES. Returns 0 = front (right child), 1 = back (left child).
export function pointOnSide(x, y, node) {
  if (!node.dx) return (x <= node.x ? node.dy > 0 : node.dy < 0) ? 1 : 0;
  if (!node.dy) return (y <= node.y ? node.dx < 0 : node.dx > 0) ? 1 : 0;
  const fx = (toFixed(x) - node.x * FRAC) | 0;         // x -= node->x (int32 wrap, as in C)
  const fy = (toFixed(y) - node.y * FRAC) | 0;
  const fdx = (node.dx * FRAC) | 0, fdy = (node.dy * FRAC) | 0;
  if ((fdy ^ fdx ^ fx ^ fy) < 0) return (fdy ^ fx) < 0 ? 1 : 0; // sign-bit shortcut
  return fixedMul(fy, node.dx) >= fixedMul(node.dy, fx) ? 1 : 0; // node->dx>>FRACBITS == int16 dx
}

// Point-in-sector lookup. Uses the map's BSP (same answer as the engine's
// R_PointInSubsector; side test = R_CompatiblePointOnSide) when vanilla NODES are present,
// else falls back to ray casting.
export function buildSectorLocator(map, geo) {
  const nodesLump = map.lumps.NODES, ssLump = map.lumps.SSECTORS, segLump = map.lumps.SEGS;
  const nb = nodesLump && map.wad.bytes(nodesLump);
  const vanillaNodes = nb && nb.length >= 28 && nb.length % 28 === 0 &&
    !['XNOD', 'ZNOD', 'XGLN', 'ZGLN', 'XGL2', 'ZGL2', 'XGL3', 'ZGL3'].includes(nb.toString('latin1', 0, 4));
  if (vanillaNodes && ssLump && segLump) {
    const ssb = map.wad.bytes(ssLump), sgb = map.wad.bytes(segLump);
    const ssSector = [];
    for (let o = 0; o + 4 <= ssb.length; o += 4) {
      const firstSeg = ssb.readUInt16LE(o + 2);
      const so = firstSeg * 12;
      const line = geo.lines[sgb.readUInt16LE(so + 6)];
      const side = sgb.readInt16LE(so + 8);
      ssSector.push(side ? line.backSector : line.frontSector);
    }
    const numNodes = nb.length / 28;
    return (x, y) => {
      if (numNodes === 0) return ssSector[0];
      let n = numNodes - 1;
      for (;;) {
        const o = n * 28;
        const nx = nb.readInt16LE(o), ny = nb.readInt16LE(o + 2);
        const ndx = nb.readInt16LE(o + 4), ndy = nb.readInt16LE(o + 6);
        const child = nb.readUInt16LE(o + 24 + 2 * pointOnSide(x, y, { x: nx, y: ny, dx: ndx, dy: ndy }));
        if (child & 0x8000) return ssSector[child & 0x7fff];
        n = child;
      }
    };
  }
  return raycastSectorLocator(geo);
}

// Point-in-sector lookup by ray casting alone: geo = { vertices, lines with frontSector/backSector } (parseDoomMap's
// geometry, or map.json). (x, y) -> the smallest sector containing the point; null outside every sector.
export function raycastSectorLocator(geo) {
  const bySector = new Map();
  for (const l of geo.lines) {
    for (const s of [l.frontSector, l.backSector]) {
      if (s == null) continue;
      if (!bySector.has(s)) bySector.set(s, []);
      bySector.get(s).push(l);
    }
  }
  function inside(sector, x, y) {
    let c = false;
    for (const l of bySector.get(sector) || []) {
      if (l.frontSector === l.backSector) continue; // self-referencing lines don't bound it
      const a = geo.vertices[l.v1], b = geo.vertices[l.v2];
      if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) c = !c;
    }
    return c;
  }
  // Returns the smallest-area sector containing the point (handles nested sectors).
  const area = new Map();
  function sectorArea(s) {
    if (area.has(s)) return area.get(s);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const l of bySector.get(s) || []) for (const v of [geo.vertices[l.v1], geo.vertices[l.v2]]) {
      minX = Math.min(minX, v.x); maxX = Math.max(maxX, v.x); minY = Math.min(minY, v.y); maxY = Math.max(maxY, v.y);
    }
    const a = (maxX - minX) * (maxY - minY);
    area.set(s, a);
    return a;
  }
  return (x, y) => {
    let best = null;
    for (const s of bySector.keys()) {
      if (inside(s, x, y) && (best === null || sectorArea(s) < sectorArea(best))) best = s;
    }
    return best;
  };
}
