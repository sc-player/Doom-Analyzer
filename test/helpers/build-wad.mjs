// Test helper: builds synthetic WAD files in memory.
// Layout: 12-byte header ("IWAD"/"PWAD", lump count, directory offset), lump data in order,
// then the directory (16 bytes per entry: pos, size, 8-byte name) at the end.
// No dependencies, no file I/O.

export const DOOM_MAP_LUMPS = ['THINGS', 'LINEDEFS', 'SIDEDEFS', 'VERTEXES', 'SEGS', 'SSECTORS',
  'NODES', 'SECTORS', 'REJECT', 'BLOCKMAP'];

const toBuf = (data) => (data == null ? Buffer.alloc(0)
  : Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'latin1'));

function nameBuf(name) {
  const src = Buffer.isBuffer(name) ? name : Buffer.from(String(name), 'latin1');
  if (src.length > 8) throw new Error(`lump name longer than 8 bytes: ${src.toString('latin1')}`);
  const out = Buffer.alloc(8);
  src.copy(out);
  return out;
}

export function buildWad({ ident = 'PWAD', lumps = [] } = {}) {
  const datas = lumps.map(l => toBuf(l.data));
  const dataLen = datas.reduce((n, d) => n + d.length, 0);
  const dirOfs = 12 + dataLen;
  const buf = Buffer.alloc(dirOfs + 16 * lumps.length);
  buf.write(String(ident).slice(0, 4).padEnd(4, '\0'), 0, 4, 'latin1');
  buf.writeInt32LE(lumps.length, 4);
  buf.writeInt32LE(dirOfs, 8);
  let pos = 12;
  lumps.forEach((l, i) => {
    const d = datas[i];
    d.copy(buf, pos);
    const e = dirOfs + 16 * i;
    buf.writeInt32LE(pos, e);
    buf.writeInt32LE(d.length, e + 4);
    nameBuf(l.name).copy(buf, e + 8);
    pos += d.length;
  });
  return buf;
}

// The marker (empty), then the given lumps: DOOM_MAP_LUMPS order first, then the rest
// (BEHAVIOR, TEXTMAP, ENDMAP, ...) in insertion order.
export function mapLumps(marker, lumps = {}) {
  const out = [{ name: marker }];
  for (const n of DOOM_MAP_LUMPS) if (Object.hasOwn(lumps, n)) out.push({ name: n, data: lumps[n] });
  for (const [n, data] of Object.entries(lumps)) if (!DOOM_MAP_LUMPS.includes(n)) out.push({ name: n, data });
  return out;
}

export function dirEntryOffset(buf, index) {
  return buf.readInt32LE(8) + 16 * index;
}

// ---- Doom-format map struct encoders (little-endian, vanilla layout) ----

// Texture/flat names are encoded like lump names: latin1, NUL-padded to 8.
function writeName(buf, ofs, name) {
  nameBuf(name).copy(buf, ofs);
}

const sideRef = (v) => (v == null ? 0xffff : v);

function encode(items, size, write) {
  const buf = Buffer.alloc(size * items.length);
  items.forEach((it, i) => write(buf, i * size, it));
  return buf;
}

export function encodeVertexes(vs) {
  return encode(vs, 4, (b, o, { x, y }) => { b.writeInt16LE(x, o); b.writeInt16LE(y, o + 2); });
}

export function encodeLinedefs(ls) {
  return encode(ls, 14, (b, o, { v1, v2, flags = 0, special = 0, tag = 0, right, left = null }) => {
    b.writeUInt16LE(v1, o); b.writeUInt16LE(v2, o + 2);
    b.writeUInt16LE(flags, o + 4); b.writeUInt16LE(special, o + 6); b.writeInt16LE(tag, o + 8);
    b.writeUInt16LE(sideRef(right), o + 10); b.writeUInt16LE(sideRef(left), o + 12);
  });
}

export function encodeSidedefs(ss) {
  return encode(ss, 30, (b, o, { xOfs = 0, yOfs = 0, upper = '-', lower = '-', middle = '-', sector }) => {
    b.writeInt16LE(xOfs, o); b.writeInt16LE(yOfs, o + 2);
    writeName(b, o + 4, upper); writeName(b, o + 12, lower); writeName(b, o + 20, middle);
    b.writeUInt16LE(sector, o + 28);
  });
}

export function encodeSectors(ss) {
  return encode(ss, 26, (b, o, { floor = 0, ceiling = 128, floorTex = 'FLOOR4_8', ceilingTex = 'CEIL3_5',
    light = 160, special = 0, tag = 0 } = {}) => {
    b.writeInt16LE(floor, o); b.writeInt16LE(ceiling, o + 2);
    writeName(b, o + 4, floorTex); writeName(b, o + 12, ceilingTex);
    b.writeInt16LE(light, o + 20); b.writeInt16LE(special, o + 22); b.writeInt16LE(tag, o + 24);
  });
}

export function encodeThings(ts) {
  return encode(ts, 10, (b, o, { x, y, angle = 0, type, flags = 7 }) => {
    b.writeInt16LE(x, o); b.writeInt16LE(y, o + 2); b.writeInt16LE(angle, o + 4);
    b.writeUInt16LE(type, o + 6); b.writeUInt16LE(flags, o + 8);
  });
}

export function encodeSegs(ss) {
  return encode(ss, 12, (b, o, { v1, v2, angle = 0, line, side = 0, offset = 0 }) => {
    b.writeUInt16LE(v1, o); b.writeUInt16LE(v2, o + 2); b.writeUInt16LE(angle & 0xffff, o + 4);
    b.writeUInt16LE(line, o + 6); b.writeInt16LE(side, o + 8); b.writeInt16LE(offset, o + 10);
  });
}

export function encodeSsectors(ss) {
  return encode(ss, 4, (b, o, { count, first }) => { b.writeUInt16LE(count, o); b.writeUInt16LE(first, o + 2); });
}

// Boxes are [top, bottom, left, right]. right/left: child node index, or ss(n) for a subsector.
export function encodeNodes(ns) {
  return encode(ns, 28, (b, o, { x, y, dx, dy, rightBox = [0, 0, 0, 0], leftBox = [0, 0, 0, 0], right, left }) => {
    b.writeInt16LE(x, o); b.writeInt16LE(y, o + 2); b.writeInt16LE(dx, o + 4); b.writeInt16LE(dy, o + 6);
    rightBox.forEach((v, i) => b.writeInt16LE(v, o + 8 + 2 * i));
    leftBox.forEach((v, i) => b.writeInt16LE(v, o + 16 + 2 * i));
    b.writeUInt16LE(right, o + 24); b.writeUInt16LE(left, o + 26);
  });
}

// Subsector child reference for a node.
export const ss = (n) => 0x8000 | n;

// ---- Map fixtures (lump objects for mapLumps()) ----

const TWO_ROOM_THINGS = [
  { x: 64, y: 64, angle: 90, type: 1, flags: 7 },
  { x: 192, y: 64, angle: 180, type: 3001, flags: 4 },
  { x: 192, y: 96, angle: 0, type: 9, flags: 0x17 },
  { x: -32, y: -48, angle: 270, type: 2015, flags: 0x0F },
];

const TWO_ROOM_SECTORS = [
  {},
  { floor: -16, ceiling: 96, floorTex: 'NUKAGE1', ceilingTex: 'F_SKY1', light: 255, special: 9, tag: 7 },
];

// Two square rooms (sector 0 = A, sector 1 = B) sharing one two-sided line.
// 'vertical': A is x 0..128, B is x 128..256 (both y 0..128); one node at x=128 (dx 0, dy -128).
// 'horizontal': A is y 0..128, B is y 128..256 (both x 0..128); one node at y=128 (dx 128, dy 0).
// nodes:false leaves out SEGS, SSECTORS and NODES.
export function twoRoomMap({ split = 'vertical', nodes = true } = {}) {
  const wall = (sector) => ({ middle: 'STARTAN3', sector });
  let vertices, lines, sides, segs, node;
  if (split === 'vertical') {
    vertices = [{ x: 0, y: 0 }, { x: 128, y: 0 }, { x: 256, y: 0 }, { x: 256, y: 128 }, { x: 128, y: 128 }, { x: 0, y: 128 }];
    lines = [
      { v1: 0, v2: 5, flags: 1, right: 0 },
      { v1: 5, v2: 4, flags: 1, right: 1 },
      { v1: 4, v2: 1, flags: 4, right: 2, left: 3 },
      { v1: 1, v2: 0, flags: 1, right: 4 },
      { v1: 4, v2: 3, flags: 1, special: 97, tag: 7, right: 5 },
      { v1: 3, v2: 2, flags: 1, right: 6 },
      { v1: 2, v2: 1, flags: 1, right: 7 },
    ];
    sides = [wall(0), wall(0), { xOfs: 16, yOfs: -8, upper: 'STARTAN3', lower: 'STEP1', middle: '-', sector: 0 },
      wall(1), wall(0), wall(1), wall(1), wall(1)];
    // ss0 starts with the shared line front; ss1 starts with its back (side 1).
    segs = [
      { v1: 4, v2: 1, line: 2, side: 0 }, { v1: 0, v2: 5, line: 0 }, { v1: 5, v2: 4, line: 1 }, { v1: 1, v2: 0, line: 3 },
      { v1: 1, v2: 4, line: 2, side: 1 }, { v1: 4, v2: 3, line: 4 }, { v1: 3, v2: 2, line: 5 }, { v1: 2, v2: 1, line: 6 },
    ];
    node = { x: 128, y: 128, dx: 0, dy: -128, rightBox: [128, 0, 0, 128], leftBox: [128, 0, 128, 256], right: ss(0), left: ss(1) };
  } else if (split === 'horizontal') {
    vertices = [{ x: 0, y: 0 }, { x: 128, y: 0 }, { x: 128, y: 128 }, { x: 128, y: 256 }, { x: 0, y: 256 }, { x: 0, y: 128 }];
    lines = [
      { v1: 0, v2: 5, flags: 1, right: 0 },
      { v1: 5, v2: 2, flags: 4, right: 1, left: 2 },
      { v1: 2, v2: 1, flags: 1, right: 3 },
      { v1: 1, v2: 0, flags: 1, right: 4 },
      { v1: 5, v2: 4, flags: 1, right: 5 },
      { v1: 4, v2: 3, flags: 1, right: 6 },
      { v1: 3, v2: 2, flags: 1, right: 7 },
    ];
    sides = [wall(0), { upper: 'STARTAN3', lower: 'STEP1', sector: 0 }, wall(1), wall(0), wall(0), wall(1), wall(1), wall(1)];
    segs = [
      { v1: 5, v2: 2, line: 1, side: 0 }, { v1: 0, v2: 5, line: 0 }, { v1: 2, v2: 1, line: 2 }, { v1: 1, v2: 0, line: 3 },
      { v1: 2, v2: 5, line: 1, side: 1 }, { v1: 5, v2: 4, line: 4 }, { v1: 4, v2: 3, line: 5 }, { v1: 3, v2: 2, line: 6 },
    ];
    node = { x: 0, y: 128, dx: 128, dy: 0, rightBox: [128, 0, 0, 128], leftBox: [256, 128, 0, 128], right: ss(0), left: ss(1) };
  } else {
    throw new Error(`twoRoomMap: unknown split ${split}`);
  }
  const out = {
    THINGS: encodeThings(TWO_ROOM_THINGS),
    LINEDEFS: encodeLinedefs(lines),
    SIDEDEFS: encodeSidedefs(sides),
    VERTEXES: encodeVertexes(vertices),
  };
  if (nodes) {
    out.SEGS = encodeSegs(segs);
    out.SSECTORS = encodeSsectors([{ count: 4, first: 0 }, { count: 4, first: 4 }]);
    out.NODES = encodeNodes([node]);
  }
  out.SECTORS = encodeSectors(TWO_ROOM_SECTORS);
  return out;
}

// Outer sector 0 (square 0..256, one-sided walls) around inner sector 1 (square 96..160,
// two-sided lines, front = inner, back = outer), plus one self-referencing two-sided line
// (16,16)->(16,64) with both sides in sector 0. No SEGS/SSECTORS/NODES (ray casting only).
export function nestedRoomMap() {
  const vertices = [
    { x: 0, y: 0 }, { x: 0, y: 256 }, { x: 256, y: 256 }, { x: 256, y: 0 },
    { x: 96, y: 96 }, { x: 96, y: 160 }, { x: 160, y: 160 }, { x: 160, y: 96 },
    { x: 16, y: 16 }, { x: 16, y: 64 },
  ];
  const lines = [
    // outer walls, clockwise (front = inside the outer square)
    { v1: 0, v2: 1, flags: 1, right: 0 },
    { v1: 1, v2: 2, flags: 1, right: 1 },
    { v1: 2, v2: 3, flags: 1, right: 2 },
    { v1: 3, v2: 0, flags: 1, right: 3 },
    // inner square, clockwise (front = inner sector 1, back = outer sector 0)
    { v1: 4, v2: 5, flags: 4, right: 4, left: 5 },
    { v1: 5, v2: 6, flags: 4, right: 6, left: 7 },
    { v1: 6, v2: 7, flags: 4, right: 8, left: 9 },
    { v1: 7, v2: 4, flags: 4, right: 10, left: 11 },
    // self-referencing line inside the outer ring
    { v1: 8, v2: 9, flags: 4, right: 12, left: 13 },
  ];
  const sides = [
    ...[0, 0, 0, 0].map(sector => ({ middle: 'STARTAN3', sector })),
    ...[1, 0, 1, 0, 1, 0, 1, 0].map(sector => ({ sector })),
    { sector: 0 }, { sector: 0 },
  ];
  return {
    THINGS: encodeThings([{ x: 32, y: 32, type: 1 }]),
    LINEDEFS: encodeLinedefs(lines),
    SIDEDEFS: encodeSidedefs(sides),
    VERTEXES: encodeVertexes(vertices),
    SECTORS: encodeSectors([{}, { floor: 16 }]),
  };
}
