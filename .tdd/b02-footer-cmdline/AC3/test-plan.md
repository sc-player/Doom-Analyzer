# AC3 + AC4 + AC5 test plan: recorded complevel, seeded registry, triage mismatch note

Covers, planned together:
- **Recorded complevel** (shared by AC3's seed rule and AC4's comparison): `parseDemo` reports `complevel`.
- **AC3**: `data/wads.json` seeded with a complevel per id (+ new `doom`/`doom2` entries), unit test on the committed file.
- **AC4**: triage `wadFlag` note `complevel N (<id>: M)`, plus a console line with the mismatch count.
- **AC5**: the note is appended to the existing `unknown…` text with `; `.

Baseline: `npm test` = 373 passing. This plan adds 15 tests (10 in `demo.test.mjs`, 1 in `wads-registry.test.mjs`,
4 in `demo-cli.test.mjs`). No existing test changes.

## Engine facts checked (read-only, dsda-doom source)
- `complevel_t_e` in `prboom2/src/doomtype.h` (same in the submodule): doom_12=0 … tasdoom=6,
  **boom_compatibility_compatibility=7, boom_201=8, boom_202=9, lxdoom_1=10, mbf=11**, prboom_1=12 … mbf21=21.
- `g_game.c` `G_ReadDemoHeader` (~3756-3800), for versions >= 200: skip the 6-byte signature (`buf[1..6]`), then
  - 200/201: compat byte `buf[7]`: 0 → boom_201 (8), non-zero → boom_compatibility_compatibility (7)
  - 202: `buf[7]`: 0 → boom_202 (9), non-zero → 7
  - 203: decided by `buf[2]` (2nd signature char): `'M'` → mbf (11) and skip the compat byte; `'B'` → lxdoom_1 (10),
    **no compat byte**. So an LxDoom 203 header is one byte shorter than `parseHeader` assumes (skill at offset 7,
    not 8). Out of scope (no such demo exists, see scan); `recordedComplevel` only needs `buf[0]` and `buf[2]`.
  - The Boom/MBF branch sets `compatibility_level` from the header without consulting `-complevel`
    (`dsda_CompatibilityLevel()` is only used for vanilla in `G_GetOriginalDoomCompatLevel`). So on playback the
    header wins over a footer `-complevel` for Boom/MBF demos. The approved rule says "footer, else header";
    the scan found 0 demos where both exist, so the plan pins the approved rule (case R8) and flags it.
- `parseHeader` offsets for 200-202 and 203 'M' match the engine (sig 1-6, compat 7, skill 8 … consoleplayer 12,
  options 13-76, players 77-80, headerSize 109).

## Probe: footer scan with the new rule (read-only, 2026-11-27)
Script: `C:\Users\phili\AppData\Local\Temp\claude\4c9a46ba044311b1\959dbfa1-2453-4736-bcea-48c2e7a63b0b\scratchpad\ac3\scan2.mjs`
(output `...\scratchpad\ac3\out.json`). 59,277 demos, 22,505 with a readable footer CMDLINE, ids from
`identifyWad` with the current `data/wads.json`. Recorded = footer `-complevel`, else header-implied.
- Boom/MBF headers seen in the whole folder: `202 'B' compat 0`: 12,876, `203 'M' compat 0`: 255. No 200/201,
  no 203 LxDoom, no compat byte 1.
- Demos with both a footer `-complevel` and a Boom/MBF header: **0**.

### Seed values (the test-implementer writes these into `data/wads.json`)

| id | recorded complevel counts | seed `complevel` |
|---|---|---|
| strg | 2: 4,021 | 2 |
| mscp | 9: 3,966 | 9 |
| sunlust | 9: 2,079 · 2: 1 | 9 |
| doom (new, `files: []`) | 3: 2,021 · 2: 1 | 3 |
| scythe2 | 2: 1,924 | 2 |
| haste | 9: 1,783 | 9 |
| sodfinal | 9: 1,297 | 9 |
| 10x10 | 9: 1,146 | 9 |
| holyhell | 9: 1,136 | 9 |
| scythe | 2: 682 | 2 |
| nosp2 | 9: 542 | 9 |
| hr | 2: 370 | 2 |
| dv | 9: 306 | 9 |
| doom2 (new, `files: []`) | 2: 297 | 2 |
| eviternity | 11: 158 | 11 |
| aaliens | 9: 146 | 9 |
| dv2 | 9: 140 | 9 |
| sms | 9: 121 | 9 |
| wormwood4 | 9: 121 | 9 |
| valiant | 11: 97 | 11 |
| sunder | 9: 38 | 9 |
| av | 2: 36 | 2 |
| 20x6 | 9: 25 | 9 |
| gd | 9: 23 | 9 |
| btsx_e1 | 2: 10 | 2 |
| plutonia | 4: 8 | 4 |
| capybara | 9: 7 | 9 |
| lor | 2: 3 | 2 |

All 26 existing entries get a complevel; `doom` and `doom2` are appended as `{ "files": [], "complevel": N }`.
Keep the file's one-entry-per-line style; `cosmetic` unchanged. After seeding, exactly 2 real demos mismatch:
one `doom` demo (`-complevel 2` vs 3) and sunlust's one vanilla demo (2 vs 9).

Note: AC3's text in feature-plan.md ("no complevel for a Boom/MBF WAD such as haste") predates decision 1 at
approval; under that decision haste gets 9. This plan follows the decision.

## Interfaces assumed (contract for the code planner)

```js
// scripts/lib/demo.mjs
parseDemo(buf) -> { ...existing fields, complevel: number | null }
//   complevel = the demo's recorded complevel:
//     1. footer CMDLINE -complevel, when it parses as an integer >= 0 (parseCmdline already extracts it);
//     2. else the Boom/MBF header-implied level (complevel_t values):
//          v200/v201: buf[7] === 0 ? 8 : 7
//          v202:      buf[7] === 0 ? 9 : 7
//          v203:      buf[2] === 0x4D ('M') ? 11 : buf[2] === 0x42 ('B') ? 10 : null
//     3. else null (vanilla/longtics without footer -complevel; unsupported version; empty file).
//   The key is present (null, not undefined) on every result, including the early unsupported-version return.
//   A non-numeric footer value ("-complevel x") counts as absent.
//   The header-implied level does not need an end marker or footer.
//   (A helper such as an exported headerComplevel(buf) is allowed but not required; tests use parseDemo only.)

// scripts/demo.mjs triage
wadFlag column:
  ''                                        registered set, no mismatch (unchanged)
  'unknown' / 'unknown; not inspected: a b' (unchanged)
  'complevel N (<id>: M)'                   N = row's recorded complevel, M = wadComplevel(registry, id),
                                            only when both are non-null and N !== M
  '<unknown text>; complevel N (<id>: M)'   both (AC5), unknown text first and unchanged
  id = identifyWad(...).id, also when the row is unknown (e.g. 'strg' for strg.wad + an uninspectable extra.wad)
console: after the existing line "<n> demos, <e> errors" (unchanged), a new line
  "complevel mismatches: <k>"               k = rows whose wadFlag carries the complevel note; printed always
                                            (also 0), before the --quiet-controlled top-15 list
CSV columns: unchanged (no complevel column; TRIAGE_HEADER stays as is).

// data/wads.json: every id in the seed table has "complevel"; new "doom"/"doom2" with "files": [].
```

## Files
- Extend `test/unit/demo.test.mjs`: new `describe('parseDemo recorded complevel', ...)` after `describe('parseDemo')`.
  Add `import { engineSource } from '../helpers/engine-src.mjs';`. Local helpers inside the describe:
  ```js
  const withCl = (cmdline, opts = {}) => buildDemo({ tics: 2, ...opts, footer: { cmdline } });
  const LXDOOM_SIG = [0x1d, 0x42, 0x6f, 0x6f, 0x6d, 0xe6];
  const lxdoom = () => { const b = buildDemo({ version: 203, tics: 2 }); Buffer.from(LXDOOM_SIG).copy(b, 1); return b; };
  // complevel_t names -> values, from dsda-doom's doomtype.h (enum order)
  const complevels = () => {
    const src = engineSource('doomtype.h');
    const body = src.slice(src.indexOf('typedef enum {'), src.indexOf('} complevel_t_e'));
    const names = [...body.matchAll(/^\s*(\w+_compatibility)\s*,/gm)].map((m) => m[1]);
    return Object.fromEntries(names.map((n, i) => [n, i]));
  };
  ```
  (`lxdoom()` keeps the MBF-length body; only `buf[0]`/`buf[2]` matter for the complevel. No change to
  `build-demo.mjs`.)
- Extend `test/unit/wads-registry.test.mjs`, `describe('committed data/wads.json')`: one new test (uses the existing
  `wadComplevel` namespace wrapper and `committed()`).
- Extend `test/unit/demo-cli.test.mjs`, `describe('scripts/demo.mjs triage')`: 4 new tests after
  "triage flags an unknown set…". Reuse `withSandbox`, `buildDemo`, `cli`, `lines`, `parseCsv`. New local helper:
  ```js
  const flags = (sb) => { // file -> wadFlag, plus stdout
    const csv = join(sb.root, 'out', 'triage.csv');
    const r = cli(sb, ['triage', sb.paths.demos, '--csv', csv]);
    assert.equal(r.code, 0, r.stderr);
    return { stdout: r.stdout, byFile: Object.fromEntries(parseCsv(readFileSync(csv, 'utf8')).map((x) => [x.file, x.wadFlag])) };
  };
  const reg = (wads) => ({ 'wads.json': JSON.stringify({ wads }) });
  ```
- Edit `data/wads.json` per the seed table, after recording S1's RED (see Expected RED).
## Cases

### Recorded complevel: `describe('parseDemo recorded complevel')` (test/unit/demo.test.mjs)

| # | Test name | Setup | Action | Assertion |
|---|---|---|---|---|
| R1 | `parseDemo reports the footer -complevel of a vanilla demo` | `withCl('-iwad "DOOM.WAD" -complevel 3')`, `withCl('-iwad "DOOM2.WAD" -file "strg.wad" -complevel 2')` | `parseDemo(...).complevel` | `strictEqual 3`, `strictEqual 2` |
| R2 | `parseDemo reports no complevel for a vanilla demo without -complevel` | `withCl('-iwad "DOOM2.WAD" -file "strg.wad"')`; `buildDemo({ tics: 2 })` (no footer); `buildDemo({ version: 111, tics: 2 })` | same | each `strictEqual null` |
| R3 | `parseDemo reports no complevel for an unsupported version or an empty file` | `Buffer.from([99, 0, 0, 0])`, `Buffer.alloc(0)` | same | each `strictEqual null` (key present on the early-return path) |
| R4 | `parseDemo ignores a footer -complevel that is not a number` | `withCl('-iwad "DOOM.WAD" -complevel x')` | same | `strictEqual null` |
| R5 | `parseDemo derives complevel 9 or 7 from a Boom 202 header's compat byte` | `buildDemo({ version: 202, compat: 0, tics: 2 })` (no footer), `{ version: 202, compat: 1 }`, and `withCl('-iwad "DOOM2.WAD" -file "haste.wad"', { version: 202 })` (footer without -complevel, the user's real case) | same | `9`, `7`, `9` |
| R6 | `parseDemo derives complevel 8 or 7 from a Boom 200/201 header's compat byte` | versions 200 and 201, compat 0 and 1 | same | 200/0 → 8, 200/1 → 7, 201/0 → 8, 201/1 → 7 |
| R7 | `parseDemo derives complevel 11 from an MBF 203 header and 10 from an LxDoom 203 header` | `buildDemo({ version: 203, tics: 2 })`; `lxdoom()` | same | `11`, `10` |
| R8 | `parseDemo prefers the footer -complevel over the header` | `withCl('-iwad "DOOM2.WAD" -file "x.wad" -complevel 11', { version: 202 })` | same | `strictEqual 11` (approved rule; engine would use the header, see Engine facts) |
| R9 | `parseDemo derives the header complevel of a truncated Boom demo` | `buildDemo({ version: 202, tics: 2, marker: false })` | same | `.complevel === 9` and `.error` matches `/truncated/` |
| R10 | `parseDemo's header-implied complevels match complevel_t in dsda-doom` | `const cl = complevels()` (throws MISSING if the submodule is absent, like linespecials.test) | parseDemo on 200/compat 0, 202/compat 0, 202/compat 1, 203 MBF, `lxdoom()` | `deepEqual([..results], [cl.boom_201_compatibility, cl.boom_202_compatibility, cl.boom_compatibility_compatibility, cl.mbf_compatibility, cl.lxdoom_1_compatibility])` |

### AC3: `describe('committed data/wads.json')` (test/unit/wads-registry.test.mjs)

| # | Test name | Setup | Action | Assertion |
|---|---|---|---|---|
| S1 | `the committed registry gives every WAD its seeded complevel` | `const reg = committed()` | `Object.fromEntries(reg.entries.map((e) => [e.id, wadComplevel(reg, e.id)]))`; plus `identifyWad({ iwad: 'DOOM.WAD', pwads: [] }, reg)` and `{ iwad: 'doom2.wad' }` and `{ iwad: 'PLUTONIA.WAD' }` | `deepEqual` the 28-entry map from the seed table (exact: no other ids, no nulls); the three `identifyWad` results have ids `doom`, `doom2`, `plutonia`, known; and `wadComplevel(reg, 'doom')` / `'doom2'` / `'plutonia'` = 3 / 2 / 4. `doom`/`doom2` entries have no files: `reg.entries.find(e => e.id === 'doom').files.size === 0` (same for doom2). |

The existing "maps the user's real WAD sets" and "loads" tests stay unchanged and must keep passing.

### AC4: triage mismatch note (test/unit/demo-cli.test.mjs)

| # | Test name | Setup | Action | Assertion |
|---|---|---|---|---|
| T1 | `triage notes a recorded complevel that differs from the WAD's` | sandbox `data: reg({ doom: { files: [], complevel: 3 }, haste: { files: ['haste.wad'], complevel: 11 }, strg: { files: ['strg.wad'] } })`; demos (vanilla v109 unless said): `e1m1-00001.lmp` `-iwad "DOOM.WAD" -complevel 2`; `e1m1-00002.lmp` `-iwad "DOOM.WAD" -complevel 3`; `e1m1-00003.lmp` `-iwad "DOOM.WAD"`; `haste01-00001.lmp` v202 compat 0, `-iwad "DOOM2.WAD" -file "haste.wad"` (header 9); `strg04-00001.lmp` `-iwad "DOOM2.WAD" -file "strg.wad" -complevel 2` | `flags(sb)` | `deepEqual(byFile, { 'e1m1-00001.lmp': 'complevel 2 (doom: 3)', 'e1m1-00002.lmp': '', 'e1m1-00003.lmp': '', 'haste01-00001.lmp': 'complevel 9 (haste: 11)', 'strg04-00001.lmp': '' })` (equal, none, header-implied, WAD without a registry complevel) |
| T2 | `triage prints the number of complevel mismatches after the demo count` | same registry as T1 (only doom + haste needed); demos 00001 (`-complevel 2`), `e1m1-00004.lmp` (`-complevel 4`), 00002 (`-complevel 3`) | `cli(sb, ['triage', sb.paths.demos])` | stdout lines include `'3 demos, 0 errors'` (unchanged) and `'complevel mismatches: 2'`, and the mismatch line comes right after the demo-count line (`lines.indexOf(...) + 1`) |
| T3 | `triage prints zero complevel mismatches when none differ` | registry without complevels (`strg: { files: ['strg.wad'] }`), one demo `-iwad "DOOM2.WAD" -file "strg.wad" -complevel 2` | `cli(sb, ['triage', sb.paths.demos, '--quiet'])` | stdout lines include `'complevel mismatches: 0'` |

### AC5: combined notes (test/unit/demo-cli.test.mjs)

| # | Test name | Setup | Action | Assertion |
|---|---|---|---|---|
| T4 | `triage appends the complevel note to the unknown note` | `data: reg({ strg: { files: ['strg.wad'], complevel: 3 } })`, empty wads folder (`withSandbox`, not `sbWith`); demos `strg04-00001.lmp` `-iwad "DOOM2.WAD" -file "strg.wad" "extra.wad" -complevel 2`; `myst01-00001.lmp` `-iwad "DOOM2.WAD" -file "mystery.wad" "extra.wad" -complevel 2` (id `mystery`, no registry complevel) | `flags(sb)` | `deepEqual(byFile, { 'strg04-00001.lmp': 'unknown; not inspected: extra.wad; complevel 2 (strg: 3)', 'myst01-00001.lmp': 'unknown; not inspected: mystery.wad extra.wad' })` |


## Expected RED (before any code or data change; `data/wads.json` edited by the test-implementer as part of RED)

| Test | Fails how |
|---|---|
| R1 | `AssertionError: Expected values to be strictly equal: undefined !== 3` (`complevel` not on the result) |
| R2, R3, R4 | `undefined !== null` |
| R5, R6, R7, R8, R9 | `undefined !== 9` / `8` / `11` / `10` / `11` / `9` |
| R10 | `deepEqual` failure: actual `[undefined × 5]`, expected `[8, 9, 7, 11, 10]` (enum values parsed fine; if the submodule is missing it fails with the MISSING message, as linespecials.test does) |
| S1 | If written before the data: `deepEqual` failure, every value `null` (no complevel in the committed file) and `doom`/`doom2` missing. **The test-implementer should commit the test first against the old `data/wads.json` to record this RED, then edit `data/wads.json`**: `wadComplevel` already exists (AC1), so S1 goes GREEN with the data edit alone, no code. That is expected for a data AC. |
| T1 | `deepEqual` failure: `'e1m1-00001.lmp': ''` vs `'complevel 2 (doom: 3)'` and `'haste01-00001.lmp': ''` vs `'complevel 9 (haste: 11)'` |
| T2, T3 | `assert.ok(lines.includes('complevel mismatches: 2' / '0'))` fails: line not printed |
| T4 | `deepEqual` failure: `'unknown; not inspected: extra.wad'` vs `'unknown; not inspected: extra.wad; complevel 2 (strg: 3)'` |

No new test passes today: every R test reads the missing key, S1 needs the seeded values, every CLI test asserts a
note or line that does not exist yet. The "stays empty" rows are inside the same `deepEqual` as a failing row.

## Decisions / ambiguities
1. `complevel` added to `parseDemo`'s result (not a separate function): triage already spreads `parseDemo` into the row,
   and no existing test `deepEqual`s a whole `parseDemo` result (checked), so the extra key breaks nothing. It does not
   become a CSV column.
2. Footer `-complevel` wins over a Boom/MBF header (approved rule), though the engine itself uses the header for
   200-203. Never happens in the user's demos (0 of 22,505). If the user prefers engine-faithful, flip R8's expectation to 9.
3. The count goes on its own line `complevel mismatches: <k>` rather than extending `"<n> demos, <e> errors"`:
   unit (`lines(...).includes('3 demos, 1 errors')`) and integration (`/^6 demos, 0 errors$/m`, `/^(\d+) demos, \d+ errors$/m`)
   tests match that line exactly. Always printed, also with `--quiet` and when 0.
4. Seed values follow decision 1 (Boom/MBF ids get their header level: 9, or 11 for eviternity/valiant), superseding
   AC3's original "no complevel for haste". sunlust = 9.
5. An unknown row still gets the note when its id (first gameplay PWAD) has a registry complevel (T4, AC5's intent).
6. Non-numeric footer `-complevel` = absent (R4); `parseCmdline` itself is unchanged (still returns `NaN`).
7. LxDoom 203 headers lack the compat byte, so `parseHeader` mis-reads their fields by one byte. Not fixed here
   (no such demos); candidate backlog note.

## Decisions at approval (orchestrator, fast mode, 2026-11-27)
1. Follow the engine: for Boom/MBF headers the header level wins over a footer -complevel (R8 expects 9).
   Rule: Boom/MBF header → header level; else footer -complevel; else null.
2-5 as proposed. 6: LxDoom 203 header layout is already backlog B-32.
