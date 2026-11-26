# AC3: Synthetic demo builder and binary demo parsing

Test plan. Tier: unit. Runner: `node:test` + `node:assert/strict`, no dependencies, Node 24.
Single file: `node --test test/unit/demo.test.mjs`.

## Findings that shape the plan (checked on this machine against `scripts/lib/demo.mjs` and the dsda-doom submodule)
- **The footer format is defined by** `dsda-doom/prboom2/src/dsda/exdemo.c` `dsda_WriteExDemoFooter`
  and `wadtbl.c` `AddPWADTableLump`. Straight after the 0x80 marker comes a PWAD:
  `"PWAD"`, int32 numlumps, int32 infotableofs. Then the lump data in this order: `"\n"`, `"\n"`,
  FEATURES, `"\n"`, PORTNAME, `"\n"`, CMDLINE, `"\n"`. The `"\n"` separators are data only and get
  **no directory entry**. Last comes the directory: 3 entries of 16 bytes (`filepos`, `size`,
  name[8]), in the order FEATURES, PORTNAME, CMDLINE. `filepos` counts from the start of the
  footer. FEATURES is `<description>\n0x<hex>-<32-char checksum>` followed by NUL padding (it is
  calloc'd larger than its text). CMDLINE looks like
  `-iwad "DOOM2.WAD" -file "A.wad" "B c.wad" -deh "x.deh" -complevel 2 ` (one `-file` followed by
  every PWAD, all quoted, with a trailing space; `-complevel` is written only for
  vanilla-compatible demos).
- **The header layout is defined by** `g_game.c` `G_ReadDemoHeaderEx`.
  - Vanilla 104-111: ver, skill, ep, map, dm, respawn, fast, nomonsters, consoleplayer,
    players[4]. That is 13 bytes. Version 111 = longtics: 5-byte tics.
  - Boom 202 / MBF 203: ver, sig[6], compat, skill(8), ep(9), map(10), dm(11),
    consoleplayer(12), options[64] (13..76), players[32] (77..108). That is 109 bytes, with
    4-byte tics.
  - `parseHeader` matches this layout.
- Per-tic stride: one cmd per player in the game, `ticSize` bytes each. `parseDemo` checks for
  the marker only on the first byte of each whole tic (stride `ticSize * players`). dsda's own
  `dsda_DemoMarkerPosition` steps per player cmd instead. The two differ only when a non-first
  player's forwardmove byte is 0x80 (-128), which `G_BuildTiccmd` cannot produce (clamped to
  ±MAXPLMOVE). So the tests below never put 0x80 on a player-cmd boundary. They check the
  stride by counting tics instead (see Ambiguities).
- **Probed current behaviour** with a scratch builder (no repo files touched). These cases already
  behave correctly: header fields for 109/111/202/203, tic counts for every format with 1-4 players
  and with 0x80 in the non-first bytes of every cmd, non-contiguous players `[1,0,0,1]`, 0x80
  bytes in the Boom options block, the missing marker (`error: 'no end marker (truncated?)'`),
  unsupported versions (an error, no throw), an empty buffer, a footer read from a
  dsda-layout PWAD, no footer, a non-PWAD tail, a directory offset past the end of the buffer,
  numlumps larger than the directory, negative numlumps, a lump that runs past the end, and every
  parseCmdline case below.
- **Real gaps found (these drive this AC's genuine RED):**
  1. **A negative footer directory offset crashes.** `parseFooter` checks `e + 16 > buf.length`
     but not `e < 0`, so `buf.readInt32LE(e)` throws
     `RangeError [ERR_OUT_OF_RANGE]: The value of "offset" is out of range`. `parseDemo` calls
     `parseFooter`, so one corrupt demo throws out of `parseDemo` and aborts the whole
     `demo.mjs triage` run (`scripts/demo.mjs:57`). `footerWads` in `lib/dsda.mjs` calls it the
     same way.
  2. **A negative lump `filepos` reads bytes from before the footer.** The guard
     `start + pos + size > buf.length` lets a negative `pos` through. The lump text is then taken
     from the demo body or header (probe: PORTNAME came back as raw header bytes). So "corrupt
     offsets tolerated" does not hold: the result is wrong, even though nothing throws.
  3. **A file cut inside its header gives negative tics.** For a 5-byte v109 file,
     `tics = floor((5 - 13) / 4) = -2` and `time = '-1:59.94'`. For a 50-byte v202 file the result
     is `tics = -15`. The "truncated" error is set, but the count is nonsense.
- Everything else in this AC **characterises existing behaviour**. Those tests pass as soon as the
  helper exists. See Expected RED.

## Cases

All new tests go in `test/unit/demo.test.mjs`, in new `describe` blocks added after the existing
three. The existing tests and the existing import line stay as they are. Add a second import line
for the new names:
`import { parseHeader, parseDemo, parseFooter, parseCmdline } from '../../scripts/lib/demo.mjs';`
and `import { buildDemo, buildFooter } from '../helpers/build-demo.mjs';`.

Notation: `cmd` is the per-player tic bytes passed to the builder. `N` = 10 unless stated.

### `describe('build-demo helper')`: checks that the builder itself is right (AC5/AC6 reuse it)
| Test name | Setup | Action | Assertion |
|---|---|---|---|
| `buildDemo lays out header, tics and end marker per format` | for (version, headerSize, ticSize) in (109,13,4), (111,13,5), (202,109,4), (203,109,4); players 1..4; tics 3 | `buf = buildDemo({ version, players, tics: 3 })` | `buf.length === headerSize + 3*ticSize*players + 1`; `buf[0] === version`; `buf.at(-1) === 0x80`; with `marker: false` the length is 1 less |
| `buildDemo writes Boom and MBF signatures and the player slots at their offsets` | — | `buildDemo({ version: 202, players: [1,0,0,1] })` and `({ version: 203 })` | 202: bytes 1..6 = `1D 42 6F 6F 6D E6` ("\x1DBoom\xE6"); 203: bytes 1..6 = `1D 4D 42 46 E6 00`; byte 7 = compat (0); 202 bytes 77..80 = `1,0,0,1`, bytes 81..108 all 0; vanilla `buildDemo({ players: [1,0,1,0] })` bytes 9..12 = `1,0,1,0` |
| `buildFooter writes a PWAD the way dsda-doom does` | — | `f = buildFooter({ port: 'P', cmdline: 'C ', features: 'F\n0x00-abc' })` | `f.toString('latin1',0,4) === 'PWAD'`; numlumps (`readInt32LE(4)`) = 3; `dir = readInt32LE(8)`; `f.length === dir + 3*16`; `f.toString('latin1',12,14) === '\n\n'`; entry names in order `FEATURES`, `PORTNAME`, `CMDLINE` (NUL-padded to 8); each entry's `filepos`/`size` slice of `f` equals that lump's data (`'P'`, `'C '`, FEATURES text + NUL padding); the byte right after each lump is `'\n'` |

### `describe('parseHeader')`
| Test name | Setup | Action | Assertion |
|---|---|---|---|
| `parseHeader reads every vanilla 1.9 header field` | `buildDemo({ version: 109, skill: 2, episode: 3, map: 7, deathmatch: 1, respawn: 1, fast: 1, nomonsters: 1, consoleplayer: 2, players: [1,0,1,0] })` | `parseHeader(buf)` | deepEqual `{ format:'vanilla', version:109, ticSize:4, skill:2, episode:3, map:7, deathmatch:1, respawn:1, fast:1, nomonsters:1, consoleplayer:2, players:[1,0,1,0], headerSize:13 }` |
| `parseHeader treats versions 104 to 110 as vanilla with 4-byte tics` | for v in 104..110 | `parseHeader(buildDemo({ version: v }))` | `format === 'vanilla'`, `ticSize === 4`, `headerSize === 13`, `version === v` |
| `parseHeader reads version 111 as longtics with 5-byte tics` | `buildDemo({ version: 111, skill: 4, map: 4 })` | `parseHeader` | `format === 'longtics'`, `ticSize === 5`, `headerSize === 13`, `skill === 4`, `map === 4` |
| `parseHeader reads Boom 202 fields at the Boom offsets` | `buildDemo({ version: 202, skill: 4, episode: 1, map: 12, deathmatch: 2, consoleplayer: 1, players: [1,1,0,0], options: Buffer.alloc(64, 0xEE) })` (the 0xEE fill makes any wrong offset show up) | `parseHeader` | deepEqual `{ format:'boom/mbf', version:202, ticSize:4, skill:4, episode:1, map:12, deathmatch:2, consoleplayer:1, players:[1,1,0,0], headerSize:109 }` |
| `parseHeader reads MBF 203 fields at the same offsets` | as above with `version: 203` | `parseHeader` | same object with `version: 203` |
| `parseHeader returns null for unsupported versions` | for v in `[0, 4, 103, 112, 199, 204, 210, 214, 221, 255]` (4 = a Doom 1.2 demo, whose first byte is the skill) | `parseHeader(Buffer.from([v, ...Array(120).fill(0)]))` | `=== null` (message names v) |

### `describe('parseDemo')`
| Test name | Setup | Action | Assertion |
|---|---|---|---|
| `parseDemo reports format, skill, map, players, tics and time` | `buildDemo({ version: 109, skill: 3, episode: 1, map: 4, tics: 350 })` | `parseDemo` | `format 'vanilla'`, `version 109`, `skill 'UV'`, `map 'MAP04'`, `players 1`, `tics 350`, `time '0:10.00'`, `error ''`, `nomonsters false` |
| `parseDemo names maps MAPxx for episode 1 and ExMy for later episodes` | episode/map (1,4), (2,3), (4,1) | `parseDemo(buildDemo({ episode, map })).map` | `'MAP04'`, `'E2M3'`, `'E4M1'` |
| `parseDemo names skills ITYTD to NM and shows unknown skills as numbers` | skill 0..5 | `.skill` | `['ITYTD','HNTR','HMP','UV','NM','5']` |
| `parseDemo reports nomonsters from a vanilla header` | `nomonsters: 1` | `.nomonsters` | `true` |
| `parseDemo stops at the end marker right after the header` | `buildDemo({ tics: 0 })` for 109 and 202 | `parseDemo` | `tics 0`, `time '0:00.00'`, `error ''` |
| `parseDemo ignores 0x80 bytes inside a tic` | versions 109, 202; `cmd: [0x19, 0x80, 0x80, 0x80]`; N = 10 | `parseDemo` | `tics 10`, `error ''` |
| `parseDemo steps 5 bytes per tic in longtics demos` | `version: 111`, `cmd: [0, 0, 0, 0, 0x80]` (buttons byte = 0x80; a 4-byte stride would land on it at tic 0); N = 10 | `parseDemo` | `tics 10`, `error ''`, `format 'longtics'` |
| `parseDemo counts one tic per round of player commands` | versions 109, 111, 202, 203 × players 1..4; `cmd: [0x19, 0x80, 0x80, 0x80(, 0x80)]`; N = 10 | `parseDemo` | `tics 10`, `players p`, `error ''` (a per-player stride would report 10×p) |
| `parseDemo counts only players in the game when slots are not contiguous` | `version: 109`, `players: [1,0,0,1]`, N = 7 | `parseDemo` | `players 2`, `tics 7` |
| `parseDemo ignores 0x80 bytes inside the Boom options block` | `version: 202`, `options: Buffer.alloc(64, 0x80)`, N = 7 | `parseDemo` | `tics 7`, `error ''` |
| `parseDemo reports a missing end marker as truncated` | `buildDemo({ tics: 5, marker: false })` | `parseDemo` | `error` matches `/truncated/`, `tics 5`, `port ''`, `cmdline ''` |
| `parseDemo counts whole tics when the file ends inside a tic` | `Buffer.concat([buildDemo({ tics: 5, marker: false }), Buffer.from([1, 2])])` | `parseDemo` | `error` matches `/truncated/`, `tics 5` |
| `parseDemo reports a file cut inside its header as truncated with 0 tics` | `buildDemo({ version: 109 }).subarray(0, 5)`; `buildDemo({ version: 202 }).subarray(0, 50)` | `parseDemo` | both: `error` matches `/truncated/`, `tics === 0`, `time === '0:00.00'` (**exposes gap 3**) |
| `parseDemo gives an error, not a crash, for unsupported versions` | `Buffer.from([v, 0, 0, 0])` for v in 221, 214, 0 | `assert.doesNotThrow`, then `parseDemo` | `error === 'unsupported demo version ' + v`, `tics === null`, `format === ''` |
| `parseDemo gives an error, not a crash, for an empty file` | `Buffer.alloc(0)` | `parseDemo` | no throw; `error` matches `/unsupported demo version/`; `tics === null` |
| `parseDemo reads the dsda-doom footer after the end marker` | `buildDemo({ version: 109, tics: 3, footer: { port: 'dsda-doom v0.29.4', cmdline: '-iwad "DOOM2.WAD" -file "Sunder 2512.wad" -complevel 2 ', features: 'Turbo\n0x0000000000000004-0123456789abcdef0123456789abcdef' } })` | `parseDemo` | `port 'dsda-doom v0.29.4'`, `cmdline '-iwad "DOOM2.WAD" -file "Sunder 2512.wad" -complevel 2'` (trailing space trimmed), `features 'Turbo'`, `tics 3`, `error ''` |
| `parseDemo leaves footer fields empty when the demo has no footer` | `buildDemo({ tics: 3 })` (marker is the last byte) | `parseDemo` | `port ''`, `cmdline ''`, `features ''`, `error ''`, `tics 3` |
| `parseDemo ignores bytes after the marker that are not a PWAD` | `buildDemo({ tics: 3, footer: Buffer.from('JUNKJUNKJUNKJUNK') })` | `parseDemo` | footer fields `''`, `tics 3`, `error ''` |
| `parseDemo survives a footer with a negative directory offset` | `buildDemo({ tics: 3, footer: { dirOffset: -100000 } })` | `parseDemo` | no throw; `tics 3`; `error ''`; `port ''`, `cmdline ''`, `features ''` (**exposes gap 1**) |

### `describe('parseFooter')`
Setup for most rows: `prefix = Buffer.from('XXXXXXXXXXXXXXXX')` (16 bytes); `buf = Buffer.concat([prefix, buildFooter(opts)])`; `start = 16`.
`EMPTY = { port: '', cmdline: '', features: '' }`.

| Test name | Setup | Action | Assertion |
|---|---|---|---|
| `parseFooter reads PORTNAME, CMDLINE and FEATURES from the footer at start` | default `buildFooter()` behind prefix | `parseFooter(buf, 16)` | deepEqual `{ port: <default port>, cmdline: <default cmdline, trimmed>, features: <first line of default features> }`, using the exported defaults (see Interfaces) |
| `parseFooter trims NUL padding and whitespace and keeps the first FEATURES line` | `buildFooter({ port: '  dsda-doom v0.29.4\n', cmdline: '-file "a b.wad" ', features: 'Pacifist\n0x01-ffff' })` (FEATURES gets NUL padding from the builder) | `parseFooter(buf, 16)` | `port 'dsda-doom v0.29.4'`, `cmdline '-file "a b.wad"'`, `features 'Pacifist'` |
| `parseFooter finds lumps by name in any order and ignores unknown lumps` | `buildFooter({ lumps: [{ name: 'CMDLINE', data: '-file x.wad' }, { name: 'EXTRA', data: 'zzz' }, { name: 'PORTNAME', data: 'P' }] })` | `parseFooter(buf, 16)` | deepEqual `{ port: 'P', cmdline: '-file x.wad', features: '' }` |
| `parseFooter returns empty fields when there is no PWAD at start` | (a) `start` = `buf.length`; (b) `start` beyond the end; (c) `Buffer.from('PWAD\x01\x00')` at 0 (shorter than the 12-byte header); (d) `Buffer.from('IWAD' + '\0'.repeat(20))` at 0 | `parseFooter` | each deepEqual `EMPTY`, no throw |
| `parseFooter tolerates a directory offset past the end of the buffer` | `buildFooter({ dirOffset: 0x7fffffff })` | `parseFooter(buf, 16)` | deepEqual `EMPTY`, no throw |
| `parseFooter reads the entries that exist when numlumps is too large` | `buildFooter({ numlumps: 0x7fffffff })` | `parseFooter(buf, 16)` | equals the default-footer result (all three fields read), no throw |
| `parseFooter reads nothing when numlumps is negative` | `buildFooter({ numlumps: -1 })` | `parseFooter(buf, 16)` | deepEqual `EMPTY` |
| `parseFooter skips a lump that runs past the end and still reads the others` | `buildFooter({ lumps: [{ name: 'PORTNAME', data: 'P' }, { name: 'CMDLINE', data: '-file a.wad', size: 1_000_000 }] })` | `parseFooter(buf, 16)` | `port 'P'`, `cmdline ''` |
| `parseFooter tolerates a negative directory offset` | `buildFooter({ dirOffset: -1000 })` | `parseFooter(buf, 16)` | no throw; deepEqual `EMPTY` (**exposes gap 1**) |
| `parseFooter ignores a lump whose position points before the footer` | `buildFooter({ lumps: [{ name: 'PORTNAME', data: 'P', pos: -8, size: 8 }, { name: 'CMDLINE', data: '-file a.wad' }] })` (pos -8 points into the `X` prefix) | `parseFooter(buf, 16)` | `port === ''` (not `'XXXXXXXX'`); `cmdline '-file a.wad'` (**exposes gap 2**) |

### `describe('parseCmdline')`
| Test name | Setup | Action | Assertion |
|---|---|---|---|
| `parseCmdline reads a command line written by dsda-doom` | `'-iwad "DOOM2.WAD" -file "Sunder 2512.wad" "extra.wad" -deh "fix.deh" -complevel 2 '` | `parseCmdline` | deepEqual `{ iwad: 'DOOM2.WAD', files: ['Sunder 2512.wad', 'extra.wad'], deh: ['fix.deh'], complevel: 2 }` |
| `parseCmdline keeps quoted paths with spaces whole` | `'-iwad "C:\\Doom WADs\\DOOM2.WAD" -file "Sunder 2512.wad" "My Map Pack v1.wad"'` | `parseCmdline` | `iwad 'C:\\Doom WADs\\DOOM2.WAD'`, `files ['Sunder 2512.wad', 'My Map Pack v1.wad']` |
| `parseCmdline collects files from several -file flags in order` | `'-file a.wad -file "b c.wad" d.wad'` | `parseCmdline` | `files ['a.wad', 'b c.wad', 'd.wad']` |
| `parseCmdline collects several -deh patches` | `'-deh a.deh -deh "b c.deh"'` | `parseCmdline` | `deh ['a.deh', 'b c.deh']` |
| `parseCmdline reads -complevel as a number and null when absent` | `'-complevel 21'`; `'-iwad DOOM2.WAD'` | `.complevel` | `21` (number, strictEqual); `null` |
| `parseCmdline ignores other flags and their values` | `'-file a.wad -solo-net -emulate 1.9 -set spechit=1 -spechit 123 -skill 4 -coop_spawns'` | `parseCmdline` | deepEqual `{ iwad: null, files: ['a.wad'], deh: [], complevel: null }` |
| `parseCmdline returns empty results for an empty command line` | `''` | `parseCmdline` | deepEqual `{ iwad: null, files: [], deh: [], complevel: null }` |
| `parseCmdline reads the CMDLINE of a built demo` | `buildDemo({ tics: 1, footer: { cmdline: '-iwad "DOOM2.WAD" -file "Sunder 2512.wad" "b.wad" -deh "x y.deh" -complevel 2 ' } })` | `parseCmdline(parseDemo(buf).cmdline)` | deepEqual `{ iwad: 'DOOM2.WAD', files: ['Sunder 2512.wad', 'b.wad'], deh: ['x y.deh'], complevel: 2 }` |

Totals: 3 builder + 6 parseHeader + 19 parseDemo + 10 parseFooter + 8 parseCmdline = **46 new
tests**. With the existing 15, `demo.test.mjs` has 61 tests. Everything is built in memory. No
file I/O, so the whole file runs in milliseconds.

## Files
- **Create** `test/helpers/build-demo.mjs`. This is a test helper written by the test implementer
  in the RED step, with no dependencies (only `node:buffer`'s global `Buffer`). See Interfaces.
- **Extend** `test/unit/demo.test.mjs`: add one import line for the new `demo.mjs` names, one
  import for the helper, and five new `describe` blocks after the existing ones. Existing tests
  and their import line do not change.
- No fixtures (`test/fixtures/` belongs to AC4). Do not touch `test/unit/dsda.test.mjs`.

## Expected RED
The helper is test code, so it exists when RED is run. RED is therefore measured **with the
helper written**. Only the 4 tests exposing gaps 1-3 may fail. Every other new test is
characterisation and passes against the current `scripts/lib/demo.mjs`.

| Test | Expected failure before the code change |
|---|---|
| `parseDemo reports a file cut inside its header as truncated with 0 tics` | `AssertionError: Expected values to be strictly equal: -2 !== 0` (v109, 5 bytes). The v202/50-byte half would give `-15`. |
| `parseDemo survives a footer with a negative directory offset` | `RangeError [ERR_OUT_OF_RANGE]: The value of "offset" is out of range. It must be >= 0 and <= ... Received -99...` thrown from `parseFooter` via `parseDemo` |
| `parseFooter tolerates a negative directory offset` | same `RangeError [ERR_OUT_OF_RANGE]` from `buf.readInt32LE` |
| `parseFooter ignores a lump whose position points before the footer` | `AssertionError: Expected values to be strictly equal: 'XXXXXXXX' !== ''` |
| all other 42 new tests | **pass** (characterisation of existing behaviour, probed beforehand) |
| existing 15 tests | pass |

Expected run: `node --test test/unit/demo.test.mjs` gives `tests 61, pass 57, fail 4`. `npm test`
gives the same 4 failures and no others.

Guarding against vacuous passes and a buggy builder:
- The three builder tests check the byte layout on their own, without going through the parser.
  If any of them fails at RED, the helper is wrong. Fix the helper, not the plan.
- The RED step should briefly confirm that the characterisation tests can fail. Run once with a
  wrong expectation in a scratch copy, e.g. `node -e` with
  `parseDemo(buildDemo({ version: 111, tics: 10, cmd: [0,0,0,0,0x80] })).tics` and
  `ticSize` forced to 4 in a scratch copy of `demo.mjs` (outside the repo). This is optional, and
  repo source files must not be edited for it.

If the helper file is missing (for example, the test file is written before the helper), the
whole file fails to load with `ERR_MODULE_NOT_FOUND ... test/helpers/build-demo.mjs`, and that
takes the existing 15 tests down too. That is not this AC's RED. Write the helper first.

GREEN (after the code fix): `tests 61, pass 61`. `npm test`: all unit files pass.

## Interfaces assumed

### Test helper `test/helpers/build-demo.mjs` (written in the RED step; AC5/AC6/AC7 reuse it)
```js
export const DEFAULT_PORT = 'dsda-doom v0.29.4';
export const DEFAULT_CMDLINE = '-iwad "DOOM2.WAD" -file "Sunder 2512.wad" ';
export const DEFAULT_FEATURES = 'Vanilla\n0x0000000000000000-0123456789abcdef0123456789abcdef';

// Returns a Buffer: header + tics + (0x80 marker) + (footer).
export function buildDemo({
  version = 109,            // 104-111 vanilla layout (111 = 5-byte tics), 200-203 Boom/MBF layout
  skill = 3, episode = 1, map = 1, deathmatch = 0, consoleplayer = 0,
  respawn = 0, fast = 0, nomonsters = 0,   // vanilla bytes 5-7 (ignored for Boom/MBF)
  compat = 0,               // Boom/MBF byte 7
  options = Buffer.alloc(64), // Boom/MBF bytes 13-76 (exactly 64 bytes)
  players = 1,              // 1-4 => slots 0..n-1 in game, or an array of 4 flags
  tics = 0,                 // whole tics
  cmd,                      // bytes of each player cmd: array (same every time) or (tic, player) => array;
                            // padded with 0 / cut to ticSize (5 for 111, else 4); default all 0
  marker = true,            // append 0x80
  footer,                   // undefined = none; object => buildFooter(object); Buffer => appended as is
} = {}) { ... }

// dsda-doom footer PWAD (layout as in exdemo.c). filepos is counted from the footer start.
export function buildFooter({
  port = DEFAULT_PORT, cmdline = DEFAULT_CMDLINE, features = DEFAULT_FEATURES,
  // default layout: "\n" "\n" FEATURES(+8 NUL bytes) "\n" PORTNAME "\n" CMDLINE "\n" + directory
  // [FEATURES, PORTNAME, CMDLINE]; a field set to null leaves out that lump and its entry
  lumps,      // optional [{ name, data: string|Buffer, pos?, size? }] replacing the default layout
              // (no separators); pos/size override that directory entry (to corrupt it)
  numlumps,   // override the header's numlumps (default = number of entries)
  dirOffset,  // override the header's directory offset (default = real offset)
} = {}) { ... }
```
Strings are written as latin1. Boom signatures: 200-202 `1D 'B' 'o' 'o' 'm' E6`, 203
`1D 'M' 'B' 'F' E6 00`. Boom/MBF players: 32 bytes at 77, of which the first 4 come from
`players`.

### Production (`scripts/lib/demo.mjs`, existing signatures, unchanged)
- `parseHeader(buf: Buffer) => { format, version, ticSize, skill, episode, map, deathmatch,
  [respawn, fast, nomonsters,] consoleplayer, players: number[4], headerSize } | null`
- `parseDemo(buf: Buffer) => { format, version, skill, map, players, tics, time, port, cmdline,
  features, error, [nomonsters] }`
- `parseFooter(buf: Buffer, start: number) => { port, cmdline, features }`
- `parseCmdline(cmdline: string) => { iwad, files[], deh[], complevel }`

### Behaviour contract for the code step (the only changes needed)
- `parseFooter` never throws on any buffer or offsets. A directory entry outside the buffer
  (negative or past the end) stops the directory scan or is skipped. A lump whose range is not
  fully inside `[start, buf.length)` is ignored. With a negative directory offset the result is
  all empty.
- `parseDemo` on a buffer shorter than the header: `error` matches `/truncated/` (the existing
  `'no end marker (truncated?)'` is fine), `tics === 0`, `time === '0:00.00'`. `tics` is never
  negative.

## Ambiguities / notes for the code planner
- **Marker checked per tic, not per player cmd.** The AC says "player stride respected", and the
  code steps whole tics. dsda's `dsda_DemoMarkerPosition` (and vanilla's `G_ReadDemoTiccmd`)
  check every player cmd. The difference only shows for a forwardmove of -128 in a non-first
  player's cmd, which the engine cannot record. No test pins either behaviour on that boundary.
  Stride is checked by tic counts with 2-4 players instead.
- **The footer must start straight after the marker.** dsda's `PartitionDemo` scans forward for
  `"PWAD"` after the marker. `parseFooter` needs it at `marker + 1`. dsda always writes it
  there, so this is not tested and not changed.
- **Out of scope, noted only:**
  - Boom v200 has a 256-byte options block, so its players sit at 269, not 77.
  - LxDoom-signed v203 (signature byte 2 = `'B'`) has no compat byte, so skill sits at 7.
  - `parseHeader` treats 200/201 and LxDoom-203 like 202/MBF-203, and would misread both.
  - MBF21 (221) and PrBoom+ (210-214) are reported as unsupported.
  - None of these is in the AC, and the strg04m demos are 202/203-MBF. A backlog item could
    cover them.
- `mapName(1, 4)` gives `MAP04`. A Doom 1 E1M4 demo cannot be told apart from Doom 2 MAP04 by
  the header alone. The test pins the current behaviour.
- Gap 2 (negative lump `filepos`) is read as falling under "corrupt directory offsets are
  tolerated": tolerated means no garbage result as well as no crash. If the user disagrees,
  drop that one test and the rest stand.
- The same negative-offset weakness exists in `footerWads` in `lib/dsda.mjs` only because it
  calls `parseFooter`. Fixing `parseFooter` covers it. `footerWads` itself is AC5's.
