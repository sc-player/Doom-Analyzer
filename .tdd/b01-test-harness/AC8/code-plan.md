# AC8 code plan: `parseWad` split + corrupt-WAD validation

## Changes

### `scripts/lib/wad/wad.mjs`
1. Rename the body of `readWad` to `export function parseWad(buffer, path)`. Use `buffer` where the
   code now uses `data`. Return the same object: `path`, `file: basename(path)`, `ident`, `lumps`,
   `sha1` (SHA-1 of `buffer`), `bytes`, `text`, `find`. Keep the shape and the key order.
2. `export function readWad(path) { return parseWad(readFileSync(path), path); }`
3. Validation inside `parseWad`, in this order. Every throw is `new Error(...)` with the message
   starting `${path}: `:
   - `buffer.length < 12` -> `${path}: truncated WAD header (${buffer.length} bytes)`. Do this before
     any `readInt32LE`. T5 (16 bytes) and T12 (12 bytes) still reach the ident check.
   - The ident check stays as it is: `${path}: not a WAD (${ident})`.
   - `count < 0` -> `${path}: corrupt WAD directory (lump count ${count})`
   - `dirOfs < 0 || dirOfs + 16 * count > buffer.length` ->
     `${path}: corrupt WAD directory (offset ${dirOfs}, ${count} lumps, file is ${buffer.length} bytes)`.
     This must come before the loop so `readInt32LE` can't throw `ERR_OUT_OF_RANGE`.
   - In the loop, after reading `pos`, `size` and `name`:
     `if (size < 0 || (size > 0 && (pos < 0 || pos + size > buffer.length)))` ->
     `${path}: corrupt lump ${i} ${name || '(unnamed)'} (pos ${pos}, size ${size}, file is ${buffer.length} bytes)`.
     A zero-size lump is never checked against `pos` (T10).
     Note: the brief says "reject negative pos". The rule above only rejects a negative `pos` when
     `size > 0`, because the zero-size marker rule takes priority. For a zero-size lump `bytes()`/
     `text()` still return empty (`subarray(-5,-5)` is empty), so allowing it is harmless.
   - `name8` already exists further down the file. You can reuse it for the directory name (it
     does the same `replace(/\0.*$/s,'')` + `toUpperCase`). It's a hoisted function declaration,
     so it works.
4. `findMap`, `parseDoomMap` and the rest stay unchanged.

### `scripts/prepare-map.mjs`
No change. It only calls `readWad(path)` and `findMap`, and both keep their signatures. A corrupt
WAD now throws a named `Error` instead of a `RangeError`, or instead of silently truncated data.

### `CHANGELOG.md` (under `[Unreleased]`)
- **Added**: `parseWad(buffer, path)` in `scripts/lib/wad/wad.mjs` (`readWad` is now a thin
  wrapper); synthetic WAD builder `test/helpers/build-wad.mjs` (`buildWad`, `mapLumps`,
  `DOOM_MAP_LUMPS`, `dirEntryOffset`); `parseWad`/`readWad`/`findMap` tests in
  `test/unit/wad/wad.test.mjs` (B-01 AC8).
- **Fixed**: `readWad`/`parseWad` (B-01 AC8): a truncated header, a directory past EOF, a negative
  lump count, or a lump with negative size or data past EOF now throws
  `<path>: truncated/corrupt ...` (naming the lump). Before, it was a bare `ERR_OUT_OF_RANGE`
  RangeError, or the WAD was accepted silently with truncated lump data or as empty. Zero-size
  markers are still accepted at any offset.

## Minimal
No other format checks (directory overlapping the header, overlapping lumps, name charset). The
map-struct encoders and map parsing tests belong to AC9.

## Risks
- Over-strict checks could break real WADs: zero-size markers with an arbitrary `pos` are allowed
  (T10). `dirOfs + 16*count == length` is allowed (`>` not `>=`), which is the builder's layout.
- `count = 0` with any `dirOfs` within the file: allowed. If `dirOfs > length` with `count = 0`,
  it is rejected. Real WADs don't have that, but if it is a concern, check
  `count > 0 && dirOfs + 16*count > length` instead. The tests pass either way. Recommended: only
  check `dirOfs` when `count > 0`, to stay lenient.
- Existing suite: nothing else imports `parseWad`. `readWad` behaviour is unchanged for valid files.

## Order
1. Split `parseWad` out and make `readWad` a wrapper. Run `npm test`: everything passes except T6,
   T7, T8, T9.
2. Add the header length check and the count/directory checks. T6, T7 and T8 go green.
3. Add the per-lump check. T9 goes green and T10 stays green. Full `npm test` must be green
   (194/194).
4. Update CHANGELOG.md.
