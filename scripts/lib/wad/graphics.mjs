// WAD graphics (user, 2026-12-05: textures are judged from their pictures, names only a hint). Reads the palette, flats,
// patches and wall textures (TEXTURE1/2 + PNAMES) of a WAD stack (parseWad results, IWAD first), later WADs overriding
// earlier ones as the engine does: the last PLAYPAL, the last flat or patch of a name between its markers, the last
// TEXTURE1 / TEXTURE2 / PNAMES lumps.

const FLAT_MARKERS = [['F_START', 'F_END'], ['FF_START', 'FF_END']];
const PATCH_MARKERS = [['P_START', 'P_END'], ['PP_START', 'PP_END']];

// lumps between marker pairs of one WAD -> Map(NAME -> lump), later ones of a name win
function between(w, pairs) {
  const out = new Map();
  const names = w.lumps.map(l => l.name);
  for (const [a, b] of pairs) {
    let i = names.indexOf(a);
    while (i >= 0) {
      const j = names.indexOf(b, i + 1);
      if (j < 0) break;
      for (const l of w.lumps.slice(i + 1, j)) if (l.size > 0) out.set(l.name.toUpperCase(), l);
      i = names.indexOf(a, j + 1);
    }
  }
  return out;
}

const name8 = (b, o) => b.toString('latin1', o, o + 8).replace(/\0.*$/s, '').toUpperCase();

function readPnames(b) {
  const n = b.readInt32LE(0);
  return Array.from({ length: n }, (_, i) => name8(b, 4 + i * 8));
}

// TEXTURE1/2 -> Map(NAME -> { width, height, patches: [{ x, y, patch: NAME }] })
function readTextures(b, pnames, out) {
  const n = b.readInt32LE(0);
  for (let i = 0; i < n; i++) {
    const o = b.readInt32LE(4 + i * 4);
    const count = b.readInt16LE(o + 20);
    out.set(name8(b, o), {
      width: b.readInt16LE(o + 12), height: b.readInt16LE(o + 14),
      patches: Array.from({ length: count }, (_, k) => {
        const p = o + 22 + k * 10;
        return { x: b.readInt16LE(p), y: b.readInt16LE(p + 2), patch: pnames[b.readInt16LE(p + 4)] ?? null };
      }),
    });
  }
}

// Draw a picture-format patch (columns of posts) into a canvas of palette indices (-1 = transparent).
function drawPatch(canvas, width, height, b, ox, oy) {
  const w = b.readInt16LE(0);
  for (let x = 0; x < w; x++) {
    const cx = ox + x;
    let o = b.readInt32LE(8 + x * 4);
    if (cx < 0 || cx >= width) continue;
    while (o < b.length && b[o] !== 0xff) {
      const top = b[o], len = b[o + 1];
      for (let k = 0; k < len; k++) {
        const cy = oy + top + k;
        if (cy >= 0 && cy < height) canvas[cy * width + cx] = b[o + 3 + k];
      }
      o += len + 4;
    }
  }
}

// -> { rgb(index) -> [r, g, b], flat(name) -> Uint8Array(4096) | null, texture(name) -> { width, height, pixels:
//      Int16Array (palette index, -1 transparent) } | null, origin(kind 'flat' | 'texture', name) -> { wad, replaced }
//      | null (replaced: a stock name, from the first WAD, whose art a later WAD changes), textureNames(), flatNames() }
export function wadGraphics(wads) {
  const palWad = [...wads].reverse().find(w => w.find('PLAYPAL'));
  const pal = palWad ? palWad.bytes(palWad.find('PLAYPAL')) : null;
  const flats = new Map(), patches = new Map(), firstFlats = new Map(), firstPatches = new Map();
  wads.forEach((w, i) => {
    for (const [n, l] of between(w, FLAT_MARKERS)) { flats.set(n, { w, l }); if (i === 0) firstFlats.set(n, { w, l }); }
    for (const [n, l] of between(w, PATCH_MARKERS)) { patches.set(n, { w, l }); if (i === 0) firstPatches.set(n, { w, l }); }
  });
  // texture lists: the last PNAMES, and the last TEXTURE1 / TEXTURE2 (each read with the PNAMES of the stack at that point)
  const texSource = new Map(), firstTex = new Map();
  for (const tn of ['TEXTURE1', 'TEXTURE2']) {
    let last = null;
    wads.forEach((w, i) => {
      const l = w.find(tn);
      if (!l) return;
      const pw = [...wads.slice(0, i + 1)].reverse().find(x => x.find('PNAMES'));
      if (!pw) return;
      const defs = new Map();
      readTextures(w.bytes(l), readPnames(pw.bytes(pw.find('PNAMES'))), defs);
      last = { w, defs };
      if (i === 0) for (const [n, d] of defs) firstTex.set(n, d);
    });
    if (last) for (const [n, d] of last.defs) texSource.set(n, { w: last.w, d });
  }
  const patchLump = name => {
    if (patches.has(name)) return patches.get(name);
    for (let i = wads.length - 1; i >= 0; i--) { const l = wads[i].find(name); if (l) return { w: wads[i], l }; }
    return null;
  };
  const same = (a, b) => a && b && a.w.bytes(a.l).equals(b.w.bytes(b.l));
  return {
    rgb: i => (pal ? [pal[i * 3], pal[i * 3 + 1], pal[i * 3 + 2]] : [i, i, i]),
    flat(name) {
      const f = flats.get(String(name).toUpperCase());
      return f ? new Uint8Array(f.w.bytes(f.l)) : null;
    },
    texture(name) {
      const t = texSource.get(String(name).toUpperCase());
      if (!t) return null;
      const { width, height } = t.d;
      const pixels = new Int16Array(width * height).fill(-1);
      for (const p of t.d.patches) {
        const pl = p.patch ? patchLump(p.patch) : null;
        if (pl) drawPatch(pixels, width, height, pl.w.bytes(pl.l), p.x, p.y);
      }
      return { width, height, pixels };
    },
    origin(kind, name) {
      const n = String(name).toUpperCase();
      if (kind === 'flat') {
        const f = flats.get(n);
        if (!f) return null;
        return { wad: f.w.file, replaced: firstFlats.has(n) && f.w !== wads[0] && !same(f, firstFlats.get(n)) };
      }
      const t = texSource.get(n);
      if (!t) return null;
      const stock = firstTex.get(n);
      const replaced = !!stock && (JSON.stringify(stock) !== JSON.stringify(t.d)
        || t.d.patches.some(p => { const pl = p.patch && patchLump(p.patch); return pl && pl.w !== wads[0] && !same(pl, firstPatches.get(p.patch)); }));
      return { wad: t.w.file, replaced };
    },
    textureNames: () => [...texSource.keys()],
    flatNames: () => [...flats.keys()],
  };
}
