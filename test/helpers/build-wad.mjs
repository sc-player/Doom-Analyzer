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
