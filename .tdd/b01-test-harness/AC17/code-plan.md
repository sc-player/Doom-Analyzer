# AC17 code plan: demo identity from file contents

Spec: `test/unit/demo.test.mjs`, describes `parseDemo identity from the footer` and `demoCategory`
(10 tests, RED). Baseline 120 green.

## Changes

### `scripts/lib/demo.mjs`
1. Private helper next to `stripBom`:
   ```js
   // "C:\wads\Sunder 2512.WAD" → "sunder 2512" (folder and last extension dropped, lower case)
   const wadBase = p => p.split(/[\\/]/).pop().replace(/\.[^.]*$/, '').toLowerCase();
   const DOOM1_IWADS = new Set(['doom', 'doom1', 'doomu']);
   ```
2. `parseDemo`:
   - Add `wad: null` to the initial `r` object (so the unsupported-version early return and the
     no-footer path both give `null`).
   - After `Object.assign(r, parseFooter(...))`, if `r.cmdline` is non-empty:
     ```js
     const { iwad, files } = parseCmdline(r.cmdline);
     const src = files[0] ?? iwad;
     if (src) r.wad = wadBase(src);
     if (iwad) r.map = DOOM1_IWADS.has(wadBase(iwad)) ? `E${h.episode}M${h.map}` : `MAP${String(h.map).padStart(2, '0')}`;
     ```
     No `-iwad` keeps today's `mapName` fallback. `parseCmdline` is a hoisted function declaration,
     so calling it from `parseDemo` (defined above it) is fine.
3. New export, after `demoNumber`:
   ```js
   const CATEGORY_RE = /^(|m|f|r|t|p|n|s|o|os|str|col)(x|c|reality|cspwn|sn|tu)*$/;
   // "strg04m-00189.lmp" → "m", "strg04-0257.lmp" → "" (speed), "kditd-01367.lmp" → null.
   // Only the file name is read. "30uv" (D2ALL UV-Max movie) → "m".
   export function demoCategory(fileName) {
     const stem = fileName.split(/[\\/]/).pop().replace(/\.lmp$/i, '').split('-')[0];
     if (/^30uv$/i.test(stem)) return 'm';
     const m = /\d([a-z]*)$/i.exec(stem);
     if (!m) return null;
     const s = m[1].toLowerCase();
     return CATEGORY_RE.test(s) ? s : null;
   }
   ```
   Checked by hand against every row: `mm`/`q` → null; `sn`, `tu`, `cspwn`, `reality` match via the
   empty category plus a modifier; `ntu`, `mx`, `ox`, `mc` via category plus modifier; `E1M1-0146-2`,
   `strg04o-0124.6` work because only the part before the first `-` is used.

### `scripts/demo.mjs` (optional extra, no test pins it)
- Import `demoCategory`; in `triageOne` add `category: demoCategory(basename(path))`.
- `TRIAGE_COLS`: insert `'category', 'wad'` after `'map'`.
- Note: `toCsv` writes both `''` (speed) and `null` (unknown) as an empty field. That is acceptable
  for now; mention it rather than invent a marker.

### `CHANGELOG.md`, under `[Unreleased]`, new `### Added` group above `### Fixed`
- Demo identity from file contents (B-01 AC17): `parseDemo` now returns `wad` (first `-file` PWAD,
  else the IWAD, base name in lower case; `null` without a footer command line) and names Doom 1
  maps `ExMy` when the footer IWAD is `doom`/`doom1`/`doomu`. New `demoCategory(fileName)` reads
  the DSDA category code from the file name (`''` = UV-Speed, `30uv` → `m`). `demo.mjs triage`
  output gains `category` and `wad` columns.

## Minimal / left for later
- No movie handling for `30uv` (backlog, with B-03). No `freedoom1`/`bfgdoom1` IWADs. No btsx
  split-PWAD merging. Test file keeps `import * as demoLib`; switching to a named import is a
  refactor-step option.

## Risks
- Existing test "parseDemo names maps MAPxx for episode 1 and ExMy..." uses no footer, so the
  fallback is untouched. Footer tests that check `cmdline` text are unaffected (`r.cmdline` is
  not modified). No test deep-equals a whole `parseDemo` result, so the new `wad` key is safe.
- `playDemo` rows do not spread `parseDemo`, so `category` in triage rows cannot collide with the
  playback `category`.

## Order
1. `wadBase` + `wad` in `parseDemo` → `npm test` (tests 2-5 green).
2. IWAD-based map naming → test 1 green.
3. `demoCategory` → tests 6-10 green (130/130).
4. Triage columns + CHANGELOG → `npm test` still 130/130.

## Orchestrator amendment
In the triage CSV, write an unknown category (null) as `?` so it can't be confused with speed (`''`):
`category: demoCategory(basename(path)) ?? '?'`. `demoCategory` itself still returns null.
