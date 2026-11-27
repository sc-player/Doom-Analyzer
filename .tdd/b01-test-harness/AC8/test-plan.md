# AC8 test plan: synthetic WAD builder, `parseWad` / `readWad`, `findMap`

All tests are unit tests on in-memory buffers. One test writes a temp file (os.tmpdir) to compare
`readWad` with `parseWad`. No real WADs and nothing under `data/`.

I checked these gaps by hand against the current `readWad` (2026-11-26, Node 24). Each one is a real bug:
- **Header or directory truncated** (file shorter than 12 bytes, or `dirOfs + 16*count` past EOF):
  throws a bare `RangeError [ERR_OUT_OF_RANGE] The value of "offset" is out of range` that doesn't
  name the file.
- **Lump extends past EOF** (`pos + size > length`): accepted silently. `bytes()` then returns a
  truncated buffer (28 bytes for a lump declared as 1000). Map parsing would read short data and
  not notice.
- **Negative lump count**: accepted silently as an empty WAD.

Lowercase names and junk after the NUL are already handled (`replace(/\0.*$/s,'')` + `toUpperCase`).
Those tests are characterisation tests. They are RED only because `parseWad` doesn't exist yet.

## Files
- **New helper:** `test/helpers/build-wad.mjs` (pure, no I/O, no dependencies)
- **New tests:** `test/unit/wad/wad.test.mjs` (the existing `test/unit/**/*.test.mjs` glob picks it up)
- **Production:** `scripts/lib/wad/wad.mjs`: export `parseWad`. `readWad(path)` becomes
  `parseWad(readFileSync(path), path)`. Add validation for the three bugs.
- Temp files: `mkdtempSync(join(tmpdir(), 'dra-wad-'))`, removed in `t.after` with
  `rmSync(dir, { recursive: true, force: true })`.

## Interfaces assumed

```js
// test/helpers/build-wad.mjs
export function buildWad({ ident = 'PWAD', lumps = [] } = {}) // -> Buffer
//   lumps: [{ name: string | Buffer, data?: Buffer | string }]  (data defaults to empty, string = latin1)
//   Layout: 12-byte header, then lump data in order, then the directory (16 bytes per entry) at the end.
//   A string name is written as latin1, NUL-padded to 8 bytes, case kept as given (no upper-casing).
//   A Buffer name (at most 8 bytes) is copied verbatim, then NUL-padded. Use it for junk-after-NUL names.
//   A zero-size lump gets pos = the current data offset.
export const DOOM_MAP_LUMPS = ['THINGS','LINEDEFS','SIDEDEFS','VERTEXES','SEGS','SSECTORS','NODES','SECTORS','REJECT','BLOCKMAP'];
export function mapLumps(marker, lumps) // -> [{ name, data }]
//   Returns the marker (empty), then the given lumps: first any in DOOM_MAP_LUMPS order, then
//   the rest (BEHAVIOR, TEXTMAP, ENDMAP, ...) in insertion order.
//   Example: buildWad({ lumps: [...mapLumps('MAP01', { THINGS: t, VERTEXES: v }), { name: 'DEHACKED', data: '...' }] })
export function dirEntryOffset(buf, index) // -> buf.readInt32LE(8) + 16 * index, for corrupting entries
```
AC9 adds struct encoders (vertex/linedef/... to Buffer) to this helper and passes their output to
`mapLumps`. AC18 builds cosmetic PWADs (e.g. `PLAYPAL`, `S_START`..`S_END`) and gameplay PWADs
(map markers, `DEHACKED`, `MAPINFO`) with `buildWad` directly.

```js
// scripts/lib/wad/wad.mjs
export function parseWad(buffer, path)
//   -> { path, file: basename(path), ident, lumps: [{index,pos,size,name}], sha1, bytes(l), text(l), find(name) }
//   Same shape as readWad today. sha1 is the SHA-1 of `buffer`.
export function readWad(path)            // = parseWad(readFileSync(path), path); unchanged behaviour
export function findMap(wads, mapName)   // unchanged
```
Error contract (new):
- Not a WAD: `Error` with message `${path}: not a WAD (${ident})`, as today.
- Truncated header (< 12 bytes), directory past EOF, negative count, or a lump with `pos < 0`,
  `size < 0`, or `size > 0 && pos + size > buffer.length`: a plain `Error` (not `ERR_OUT_OF_RANGE`).
  The message starts with `${path}: ` and matches `/corrupt|truncated/i`. For a bad lump, the
  message also contains the lump name.
- Zero-size lumps are never rejected because of `pos`. Some tools write markers with `pos = 0` or
  any other value.

## Cases

`P = 'x/test.wad'` is the path argument everywhere unless stated.

| # | Test name | Setup | Action | Assertion |
|---|-----------|-------|--------|-----------|
| T1 | `parseWad reads the ident and lump directory` | `buildWad({ ident:'IWAD', lumps:[{name:'PLAYPAL',data:Buffer.alloc(768,1)},{name:'F_START'},{name:'DEHACKED',data:'Patch File'}] })` | `parseWad(buf, 'dir/doom2.wad')` | `ident === 'IWAD'`, `file === 'doom2.wad'`, `path === 'dir/doom2.wad'`. The lumps map to `{index,name,size}` = `[{0,'PLAYPAL',768},{1,'F_START',0},{2,'DEHACKED',10}]`. `bytes(lumps[0])` equals `Buffer.alloc(768,1)`. `text(lumps[2]) === 'Patch File'` |
| T2 | `parseWad reads a PWAD ident` | `buildWad({ lumps:[{name:'A',data:'x'}] })` | parseWad | `ident === 'PWAD'` |
| T3 | `parseWad upper-cases lump names and drops bytes after the first NUL` | lumps `{name:'dehacked'}`, `{name: Buffer.from('MAP01\0zz','latin1')}`, `{name:'ABCDEFGH'}` (8 chars, no NUL) | parseWad | names are `['DEHACKED','MAP01','ABCDEFGH']` |
| T4 | `find returns the last lump with a name, or null` | lumps `DEHACKED`='one', `PLAYPAL`, `DEHACKED`='two' | `w.find('DEHACKED')`, `w.find('NOPE')` | `index === 2` and `text(...) === 'two'`. `find('NOPE') === null` |
| T5 | `parseWad rejects a buffer that is not a WAD` | `Buffer.from('JUNKxxxxxxxxxxxx','latin1')` | `parseWad(b, P)` | throws `{ message: 'x/test.wad: not a WAD (JUNK)' }` |
| T6 | `regression: parseWad rejects a truncated header with a clear error` | `Buffer.from('PWAD\x01\x00','latin1')` (6 bytes) | parseWad | throws an Error with `code === undefined`, message starting with `P + ': '` and matching `/corrupt\|truncated/i` |
| T7 | `regression: parseWad rejects a directory that runs past the end of the file` | Valid 1-lump WAD, then `buf.writeInt32LE(5, 4)` (count 5) | parseWad | same as T6 |
| T8 | `regression: parseWad rejects a negative lump count` | Valid WAD, then `buf.writeInt32LE(-1, 4)` | parseWad | same as T6 |
| T9 | `regression: parseWad rejects a lump that extends past the end of the file` | 1 lump `THINGS`='abcd'. Size at `dirEntryOffset(buf,0)+4` set to 1000 | parseWad | same as T6, and the message contains `THINGS` |
| T10 | `parseWad accepts zero-size markers whatever their offset` | lumps `MAP01` (empty), `THINGS`='abcd'. Pos at `dirEntryOffset(buf,0)` set to 0, then (in a copy) to `buf.length + 100` | parseWad on each | no throw. `lumps[0].size === 0` |
| T11 | `readWad matches parseWad of the same bytes, including sha1` | Build a 3-lump WAD and write it to `<tmp>/Map.wad` | `r = readWad(file)`, `p = parseWad(readFileSync(file), file)` | `r.sha1 === createHash('sha1').update(buf).digest('hex')`. `r.sha1 === p.sha1`. `r.file === 'Map.wad'`, `r.path === file`. `deepEqual(r.lumps, p.lumps)`. `r.ident === p.ident`. `deepEqual(r.bytes(r.lumps[1]), p.bytes(p.lumps[1]))` |
| T12 | `readWad still rejects a non-WAD file` | `<tmp>/bad.wad` = `'hello world!'` | readWad | throws, and the message matches `/bad\.wad: not a WAD \(hell\)/` |
| T13 | `findMap prefers the PWAD's map over the IWAD's` | IWAD with `mapLumps('MAP01',{THINGS:'iwad'})`. PWAD with `mapLumps('MAP01',{THINGS:'pwad'})`. Both parsed (paths `doom2.wad`, `pwad.wad`) | `findMap([iwad, pwad], 'map01')` (lowercase on purpose) | `m.wad === pwad`. `m.marker.name === 'MAP01'`. `pwad.text(m.lumps.THINGS) === 'pwad'` |
| T14 | `findMap falls back to the IWAD when the PWAD lacks the map` | Same IWAD. PWAD has only `mapLumps('MAP02',{THINGS:'p'})` | `findMap([iwad,pwad],'MAP01')` | `m.wad === iwad` |
| T15 | `findMap throws naming the WADs when the map is missing` | Same IWAD and PWAD as T14 | `findMap([iwad,pwad],'MAP09')` | throws, and the message matches `/map MAP09 not found in doom2\.wad, pwad\.wad/` |
| T16 | `findMap stops collecting map lumps at the next marker` | One WAD: `mapLumps('MAP01',{THINGS:'a',LINEDEFS:'b'})`, then `mapLumps('MAP02',{THINGS:'c',SECTORS:'d'})` | `findMap([w],'MAP01')` | `Object.keys(m.lumps)` equals `['THINGS','LINEDEFS']`. `text(m.lumps.THINGS) === 'a'` |
| T17 | `findMap stops at the first non-map lump after the marker` | `mapLumps('MAP01',{THINGS:'a'})`, `{name:'DEHACKED',data:'x'}`, `{name:'SECTORS',data:'s'}` | findMap MAP01 | `Object.keys(m.lumps)` equals `['THINGS']` |
| T18 | `findMap detects doom, hexen and udmf map formats` | One WAD: `mapLumps('MAP01',{THINGS:'t',VERTEXES:'v'})`, `mapLumps('MAP02',{THINGS:'t',BEHAVIOR:'b'})`, `mapLumps('MAP03',{TEXTMAP:'namespace="zdoom";',ENDMAP:''})` | findMap for each | formats are `'doom'`, `'hexen'` and `'udmf'`. For MAP03, `m.lumps` has keys `TEXTMAP` and `ENDMAP` |

## Expected RED
- **All tests (T1-T18)**: before the change, the test file fails to load with
  `SyntaxError: The requested module '../../../scripts/lib/wad/wad.mjs' does not provide an export named 'parseWad'`.
  `test/helpers/build-wad.mjs` is written in the RED step together with the tests. It is test
  code and does not count as the feature.
- **After `parseWad` is split out but before validation is added** (the bugs above):
  - T6, T7: `RangeError [ERR_OUT_OF_RANGE]`. The check `code === undefined` / the message match fails.
  - T8: "Missing expected exception" (returns an empty WAD).
  - T9: "Missing expected exception" (returns the lump with size 1000).
  - All other tests pass.
- T10 guards against over-strict validation. It passes after the split and must still pass after
  the fix.

## Ambiguities / decisions for the code planner
- The exact wording of the corrupt-WAD error is free. Tests only need the `${path}: ` prefix,
  `/corrupt|truncated/i`, and the lump name for a bad lump.
- `findMap` takes the `findLast` marker in each WAD. That matches the engine, so it isn't tested
  as a bug.
- No test covers a negative `pos`/`size` on its own (it falls under the same rule as T9). The code
  planner should still check `pos < 0 || size < 0`.
- `prepare-map.mjs` is the only production caller of `readWad`/`findMap`. Its behaviour doesn't
  change, except that corrupt WADs now get a clear error.
