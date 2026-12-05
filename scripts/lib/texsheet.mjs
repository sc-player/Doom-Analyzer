// Texture contact sheets (user, 2026-12-05: textures are judged from their pictures): numbered cells, each picture scaled
// to fit (nearest neighbour, at most 2x), transparent pixels on a grey checker. The numbers key a legend printed beside it.

// 5 x 7 digits
const DIGITS = ['01110100011001110101110011000101110', '00100011000010000100001000010001110', '01110100010000100010001000100011111',
  '11111000100010000010000011000101110', '00010001100101010010111110001000010', '11111100001111000001000011000101110',
  '00110010001000011110100011000101110', '11111000010001000100010000100001000', '01110100011000101110100011000101110',
  '01110100011000101111000010001001100'];

// items: [{ n, picture: { width, height, pixels } }]; rgb(index) -> [r, g, b].
// -> { width, height, rgb: Buffer, labelHeight }
export function contactSheet(items, rgb, { cols = 6, cell = 128, pad = 4, scale = 2 } = {}) {
  const labelHeight = 7 * scale + 2 * pad;
  const cw = cell + 2 * pad, ch = cell + labelHeight + pad;
  const rows = Math.ceil(items.length / cols);
  const width = cols * cw, height = rows * ch;
  const out = Buffer.alloc(width * height * 3, 24);
  const set = (x, y, c) => { if (x < 0 || y < 0 || x >= width || y >= height) return; out[(y * width + x) * 3] = c[0]; out[(y * width + x) * 3 + 1] = c[1]; out[(y * width + x) * 3 + 2] = c[2]; };
  items.forEach((it, i) => {
    const x0 = (i % cols) * cw, y0 = Math.floor(i / cols) * ch;
    // label
    let lx = x0 + pad;
    for (const d of String(it.n)) {
      const g = DIGITS[Number(d)];
      if (g) for (let r = 0; r < 7; r++) for (let c = 0; c < 5; c++) if (g[r * 5 + c] === '1') {
        for (let sy = 0; sy < scale; sy++) for (let sx = 0; sx < scale; sx++) set(lx + c * scale + sx, y0 + pad + r * scale + sy, [255, 255, 255]);
      }
      lx += 6 * scale;
    }
    // picture
    const p = it.picture;
    if (!p) return;
    const k = Math.min(2, cell / p.width, cell / p.height);
    const w = Math.max(1, Math.floor(p.width * k)), h = Math.max(1, Math.floor(p.height * k));
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const v = p.pixels[Math.min(p.height - 1, Math.floor(y / k)) * p.width + Math.min(p.width - 1, Math.floor(x / k))];
      set(x0 + pad + x, y0 + labelHeight + y, v < 0 ? (((x >> 3) + (y >> 3)) & 1 ? [90, 90, 90] : [140, 140, 140]) : rgb(v));
    }
  });
  return { width, height, rgb: out, labelHeight };
}
