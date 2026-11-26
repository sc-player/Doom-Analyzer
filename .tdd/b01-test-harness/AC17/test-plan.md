# AC17: Demo identity from file contents

Test plan. Tier: unit. File: `test/unit/demo.test.mjs` (extend). Helper: `test/helpers/build-demo.mjs`
(AC3), unchanged. Single run: `node --test test/unit/demo.test.mjs`. Baseline: `npm test` = 120 passing.

## Findings that shape the plan
I checked the real demo footers once, read-only, with a scratch script. The tests do not read them.
- Doom 1 footers: `-iwad "doom.wad" -complevel 3` (kditd, tsoh, lor.lmp). The header has episode 1
  for kditd, so today it is named `MAP04`. tsoh `E1M1-0146-2.lmp` has episode 2 / map 1 in its header,
  so the file name is wrong and the header is right.
- Doom 2 footers: always `-iwad "doom2.wad"`. Plutonia is loaded as `-file "plutonia.wad"` with the
  doom2 IWAD, so its WAD comes from the PWAD rule.
- **Several PWADs: the last `-file` is the wrong choice.** Real command lines:
  - `-file "sunlust.wad" "Evit2_demo.wad"` (sunlust19, also dv05): the last file gives `evit2_demo`,
    which is wrong.
  - `-file "id1.wad" "id1-res.wad" … "iddm1.wad"` (lor): the last file gives `iddm1`, which is wrong.
  - `-file "btsx_e1a.wad" "btsx_e1b.wad"` (folder `btsx_e1`): neither file gives `btsx_e1`.

  **Proposed rule: use the first `-file` PWAD.** That gives sunlust, dv, id1 and `btsx_e1a`.
  This differs from the AC text ("last") and needs the user's OK.
- File stems in the real folder: `strg04m`, `strg04os`, `strg04o-0124.6`, `E1M1-0034-goal`,
  `E1M1-0146-2`, `Eviternity II14m` (has a space), `lor16m` (no `-number`), `lor-00002`,
  `kditd-01367`, `30uv`, `10X1006m`, `1x104m`.
- No existing test pins the old naming for a doom.wad footer. The existing test "parseDemo names
  maps MAPxx for episode 1 and ExMy for later episodes" uses no footer, so it stays valid as the
  fallback test. **No existing test changes.**
- `parseDemo` results are never compared whole with deepEqual, so adding `wad` breaks nothing.
  `scripts/demo.mjs` triage uses a fixed `TRIAGE_COLS` list. Adding `wad` to the CSV is not part of
  this AC.

## Cases

### describe('parseDemo identity from the footer')
| # | Test name | Setup | Action | Assertion |
|---|---|---|---|---|
| 1 | parseDemo names the map by the footer IWAD | Table of `buildDemo({ episode, map, tics: 1, footer: { cmdline } })`: `-iwad "doom.wad" -complevel 3` with (1,4)→`E1M4`, (2,1)→`E2M1`, (4,9)→`E4M9`. `-iwad "DOOM.WAD"` (1,1)→`E1M1`. `-iwad "C:\Doom WADs\doom1.wad"` (1,9)→`E1M9`. `-iwad "doomu.wad"` (1,2)→`E1M2`. `-iwad "doom2.wad" -file "strg.wad"` (1,4)→`MAP04`. `-iwad "DOOM2.WAD"` (1,32)→`MAP32`. `-iwad "plutonia.wad"` (1,1)→`MAP01`. `-iwad "tnt.wad"` (1,7)→`MAP07`. `-iwad "freedoom2.wad"` (1,5)→`MAP05`. Footer with no `-iwad` (`-file "x.wad"`): (1,4)→`MAP04` and (3,2)→`E3M2` (fallback). | `parseDemo(buf).map` for each row | `deepEqual(actual names, expected names)` |
| 2 | parseDemo reads the WAD from the first -file PWAD in lower case without extension | `-iwad "doom2.wad" -file "STRG.wad" -complevel 2` | `parseDemo(buf).wad` | `'strg'` |
| 3 | parseDemo takes the first of several PWADs and drops the folder path | Table: `-file "sunlust.wad" "Evit2_demo.wad"`→`sunlust`. `-file "btsx_e1a.wad" "btsx_e1b.wad" -deh "btsx_e1.deh"`→`btsx_e1a`. `-file "C:\wads\Sunder 2512.WAD"`→`sunder 2512`. `-file "wads/MSCP_v1a.wad"`→`mscp_v1a`. Each with `-iwad "doom2.wad"`. | `.wad` | deepEqual list |
| 4 | parseDemo uses the IWAD as the WAD when there is no PWAD | Table: `-iwad "doom.wad" -complevel 3`→`doom`. `-iwad "DOOM2.WAD" -deh "x.deh"`→`doom2`. `-iwad "C:\iwads\Plutonia.wad"`→`plutonia`. | `.wad` | deepEqual list |
| 5 | parseDemo reports no WAD without a footer command line | (a) `buildDemo({ tics: 3 })` with no footer. (b) A footer with `cmdline: null` (no CMDLINE lump). (c) An empty CMDLINE `''`. (d) Unsupported version `Buffer.from([221,0,0,0])`. | `.wad` | `strictEqual(…, null)` for each |

### describe('demoCategory')
| # | Test name | Setup | Action | Assertion |
|---|---|---|---|---|
| 6 | demoCategory reads the category letters after the map number | Table: `strg04m-00189.lmp`→`m`. `strg04os-0148.lmp`→`os`. `strg04-0257.lmp`→`''`. `E1M2-0150.lmp`→`''`. `Valiant28m-00145.lmp`→`m`. `strg04o-0124.6.lmp`→`o`. `E1M1-0146-2.lmp`→`''`. `E1M1-0034-goal.lmp`→`''`. `lor16m.lmp`→`m`. `Eviternity II14m-00002.lmp`→`m`. `10X1006m-00002.lmp`→`m`. `STRG04M-00189.LMP`→`m`. | `demoCategory(name)` | deepEqual list (`''` means speed) |
| 7 | demoCategory accepts every DSDA category code | For each code of `'' m f r t p n s o os str col`: `map01${code}-00001.lmp` | `demoCategory` | returns `code` |
| 8 | demoCategory accepts type modifiers after the category | `x`, `mx`, `c`, `mc`, `tu`, `ntu`, `sn`, `cspwn`, `reality`, `ox`, as `strg04${s}-00001.lmp` | `demoCategory` | returns `s` (lower case) |
| 9 | demoCategory returns null for names without a map number or with unknown letters | `kditd-01367.lmp`, `lor-00002.lmp`, `30uv-00256.lmp`, `strg04q-00001.lmp`, `strg04mm-00001.lmp` | `demoCategory` | `strictEqual(…, null)` for each |
| 10 | demoCategory reads only the file name, never the folder | `C:/demos/strg/strg04os/strg04m-00189.lmp`→`m`. `C:\demos\strg04m\strg04-0257.lmp`→`''`. `C:/demos/strg04m/kditd-01367.lmp`→`null`. | `demoCategory` | deepEqual list |

10 tests in total.

## Files
- Extend `test/unit/demo.test.mjs` with the two describe blocks above. Place them after
  `describe('parseCmdline')`.
- **Import demoCategory through the module namespace:**
  `import * as demoLib from '../../scripts/lib/demo.mjs';` and call `demoLib.demoCategory(...)`.
  A named import of a missing export fails linking for the whole file, which would turn all 120
  tests red for an unrelated reason. After GREEN, the refactor step may switch it to a named import.
- No new helpers or fixtures. `buildDemo({ …, footer: { cmdline } })` already covers everything.
  For case 5b use `footer: { cmdline: null }`.

## Expected RED
| # | Failure before the code exists |
|---|---|
| 1 | AssertionError: the doom.wad rows give `MAP04`/`MAP01`/`MAP09`/`MAP02` where `E1M4`/`E1M1`/`E1M9`/`E1M2` is expected. The other rows already match, so the whole table fails only because of the Doom 1 rows. |
| 2 | AssertionError: expected `'strg'`, got `undefined` |
| 3 | AssertionError: expected `['sunlust', …]`, got `[undefined, …]` |
| 4 | AssertionError: expected `['doom', 'doom2', 'plutonia']`, got `[undefined ×3]` |
| 5 | AssertionError: expected `null`, got `undefined` (strict) |
| 6–10 | TypeError: `demoLib.demoCategory is not a function` |

Every new test fails. No existing test changes, so 120 stay green.

## Interfaces assumed
- `parseDemo(buf)` returns a new field **`wad: string | null`**. With a CMDLINE: the base name of
  the first `-file` entry (path stripped at `/` or `\`, last extension removed, lower case). With no
  `-file`: the IWAD base name, handled the same way. With no CMDLINE, an empty CMDLINE, or a header
  that is not parsed: `null`.
- `parseDemo(buf).map`: if the CMDLINE IWAD base name (lower case) is `doom.wad`, `doom1.wad` or
  `doomu.wad`, the map is `E${episode}M${map}`. Any other IWAD gives `MAP${map padded to 2}`. With
  no IWAD (no footer, or no `-iwad`), today's fallback stays. This reuses `parseCmdline`.
- New export **`demoCategory(fileName): string | null`** in `scripts/lib/demo.mjs`.
  - Works on the base name only, so a full path is fine. Strips `.lmp` (any case), then takes the
    part before the first `-`.
  - Matches a trailing `digits + letters`. If there are no digits, it returns `null`.
  - The lower-cased letters must parse as `category? modifier*`. Category is one of
    `'' m f r t p n s o os str col`. Modifier is one of `x c reality cspwn sn tu`.
  - Returns the lower-cased letters, with `''` meaning speed. Anything else returns `null`.

## Ambiguities to confirm (flag to the user)
1. **First versus last `-file`.** The AC text says last. The real demos show last is wrong for
   sunlust19 / dv05 (`Evit2_demo.wad` appended) and lor (`id1` pack). The plan uses **first**.
2. **btsx gives `btsx_e1a`, not the folder name `btsx_e1`.** I accepted this, because folder names
   are never used. A "strip a trailing a/b shared by split PWADs" rule would be special-casing for
   one WAD, so the plan leaves it out.
3. **`30uv` gives `null`.** `uv` is not a DSDA code. The other option is treating it as speed.
4. **Modifier order.** Modifiers are only accepted after the category (`mx` is valid; `xm`, `mm`
   are not). Only `mm` is pinned. `xm` is left unpinned.
5. **Doom 1 IWAD set** is `doom`, `doom1`, `doomu`. `freedoom1.wad` / `bfgdoom1.wad` are left out
   (no demos use them). Adding them is a one-line change.

## Decisions at approval (user, 2026-11-26)
1. **WAD = first `-file`** (not last), as this plan proposes; the feature-plan wording "last" is superseded.
2. **`30uv` is a special case:** Doom 2 D2ALL (all 30 maps from MAP01) UV-Max movie. `demoCategory('30uv-00256.lmp')`
   → `'m'`. Add this row to the demoCategory examples test (instead of expecting `null`). Movie handling
   (total time, per-map splits, a movie flag) is out of scope here — a follow-up for the backlog (with B-03).
Everything else as planned (btsx → `btsx_e1a`; Doom 1 IWADs doom/doom1/doomu; modifiers only after the category).
