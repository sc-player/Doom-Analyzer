# AC18 test plan: WAD identity via registry

Baseline: `npm test` has 211 passing tests. This plan adds 34 tests and updates one constant.

## Interfaces assumed (contract for the code planner)

```js
// scripts/lib/wads-registry.mjs  (new, pure: no fs, no config)
export const GAMEPLAY_LUMPS // Set of upper-case lump names. Any one of them makes a WAD gameplay:
//   DEHACKED DSDHACKED MAPINFO UMAPINFO ZMAPINFO EMAPINFO DMAPINFO DECORATE ZSCRIPT
//   OPTIONS COMPLVL GAMECONF   (MBF21 options, complevel lump, ID24 game config)
//   THINGS LINEDEFS SIDEDEFS VERTEXES SECTORS SEGS SSECTORS NODES TEXTMAP BEHAVIOR (map data)
// Map markers MAPxx (/^MAP\d\d$/) and ExMy (/^E\dM\d$/) also count as gameplay.
// Everything else is not gameplay (PLAYPAL, COLORMAP, sprites, flats, sounds, music, TEXTURE1, PNAMES,
//   ANIMATED, SWITCHES, STBAR, DSDAPREF, MUSINFO, SBARDEF, LANGUAGE, DECOHACK, ...).

export function isGameplayWad(parsedWad) // -> boolean
//   parsedWad = the result of parseWad(...). Only .lumps[].name is used, compared case-insensitively.

export function loadRegistry(textOrObject) // -> registry (opaque; only passed to identifyWad)
//   JSON format of data/wads.json:
//   { "wads": { "<id>": { "files": ["a.wad", ...], "aliases": ["x.wad", ...] } },   // aliases optional
//     "cosmetic": ["Evit2_demo.wad", ...] }
//   File names are compared as base names: the path is stripped at / or \, the last extension is
//   removed, and the name is lower-cased.
//   Throws with a message that names the problem when: the JSON text is invalid; a file appears in two
//   entries (in files or aliases); a file is both cosmetic and in an entry.

export function identifyWad({ iwad, pwads }, registry, { inspect } = {})
//   -> { id: string|null, known: boolean, cosmetic: string[], unknownFiles: string[] }
//   pwads: the footer's -file entries as written, in order. cosmetic and unknownFiles keep the
//   names as written.
//   inspect(fileAsWritten) -> parsedWad | null (null = not found or unreadable). No inspect => null.
//   Steps:
//   1. A PWAD listed in registry.cosmetic -> cosmetic (not inspected).
//   2. A PWAD named in any entry's files/aliases -> gameplay (not inspected, even with no gameplay lumps).
//   3. Any other PWAD -> inspect it. null -> added to unknownFiles AND kept in the gameplay set (never
//      guessed cosmetic). !isGameplayWad -> cosmetic. Otherwise gameplay.
//   4. Gameplay set empty -> id = IWAD base name, known = true (id null, known false if there is no IWAD).
//   5. An entry matches when the gameplay set (base names, order and case ignored) equals its files,
//      or when the set is exactly one file equal to one of its aliases -> { id: key, known: true }.
//   6. No match -> id = base name of the first gameplay PWAD in footer order, known = false.

// scripts/lib/demo.mjs
parseDemo(buf).pwads // string[]: every -file entry of the footer CMDLINE, as written, in order;
                     // [] with no footer, no CMDLINE or no -file. `wad` (AC17) is unchanged.

// scripts/demo.mjs triage
// Columns: ... 'wad', 'wadFlag', 'players', ...  (wadFlag goes right after wad)
// wad = identifyWad(...).id (iwad from parseCmdline(r.cmdline).iwad, pwads from parseDemo).
// Registry = <getConfig().dataDir>/wads.json; a missing file means an empty registry.
// inspect = find the file's base name (case-insensitive) in wadDirs() and readWad it; null if it is
//   absent or unreadable.
// wadFlag = '' when known and unknownFiles is empty. Otherwise it starts with 'unknown' and names
//   every unknownFiles entry (suggested: 'unknown' or 'unknown; not inspected: a.wad b.wad').
```

`data/wads.json` is tracked: `.gitignore` gains `!data/wads.json` after the `data/**` line.

## Files
- New `test/unit/wads-registry.test.mjs` (cases 1-26 and 29-31). It uses `buildWad` and `mapLumps` from
  `test/helpers/build-wad.mjs` and `parseWad` from `scripts/lib/wad/wad.mjs`, with no file I/O except
  in cases 29-31. Those read the repo's own tracked `data/wads.json` via
  `new URL('../../data/wads.json', import.meta.url)` (not via config) and run `git check-ignore`.
  Local helpers in the test file:
  - `wad(names)` = `parseWad(buildWad({ lumps: names.map(n => ({ name: n })) }), 'x.wad')`
  - `stubInspect({ base: parsedWad })`: returns the parsed WAD for a base name, or null
  - `noInspect`: throws if called
- Extend `test/unit/demo.test.mjs` (cases 27-28), using `buildDemo({ footer: { cmdline } })`.
- Extend `test/unit/demo-cli.test.mjs` (cases 32-34) and change `TRIAGE_HEADER` to
  `...,category,wad,wadFlag,players,...`.
- No new helpers or fixtures.

The synthetic registry `REG` used by most identifyWad cases:
```json
{ "wads": {
    "lor": { "files": ["id1.wad","id1-res.wad","id1-mus.wad","id1-tex.wad","id1-weap.wad","iddm1.wad"] },
    "btsx_e1": { "files": ["btsx_e1a.wad","btsx_e1b.wad"] },
    "sodfinal": { "files": ["sodfinal.wad"], "aliases": ["sod.wad"] },
    "sunlust": { "files": ["sunlust.wad"] } },
  "cosmetic": ["Evit2_demo.wad"] }
```

## Cases

| # | Test name | Setup | Action | Assertion |
|---|-----------|-------|--------|-----------|
| 1 | isGameplayWad: palette and sprites only is cosmetic | wad(PLAYPAL, S_START, TROOA1, S_END) | isGameplayWad | false |
| 2 | isGameplayWad: a lone DSDAPREF lump is cosmetic | wad(DSDAPREF), which is what Evit2_demo.wad contains | isGameplayWad | false |
| 3 | isGameplayWad: names that only look like maps are not maps | wad(MAPTITLE, INTERPIC, D_RUNNIN, CWILV00) | isGameplayWad | false |
| 4 | isGameplayWad: a MAPxx or ExMy map is gameplay | buildWad(mapLumps('MAP01', {THINGS})); a bare 'E1M1' marker | isGameplayWad | true for both |
| 5 | isGameplayWad: each gameplay lump alone makes it gameplay | one subtest per name in GAMEPLAY_LUMPS as listed above (literal list in the test) | isGameplayWad(wad([name])) | true |
| 6 | isGameplayWad: lump names are compared case-insensitively | wad(['dehacked']) | isGameplayWad | true |
| 7 | loadRegistry accepts JSON text or an object | REG as text and as an object | identifyWad({iwad:'doom2.wad', pwads:['sod.wad']}) with each | both give id 'sodfinal', known true |
| 8 | loadRegistry rejects invalid JSON | '{ "wads": ' | loadRegistry | throws |
| 9 | loadRegistry rejects a file listed in two entries | a:{files:[x.wad]}, b:{files:[y.wad], aliases:[X.WAD]} | loadRegistry | throws, message matches /x/i |
| 10 | loadRegistry rejects a file that is both cosmetic and in an entry | a:{files:[x.wad]}, cosmetic:[x.wad] | loadRegistry | throws, message matches /x/i |
| 11 | identifyWad maps a single registered PWAD to its id | REG, pwads ['sunlust.wad'], noInspect | identifyWad | deepEqual {id:'sunlust', known:true, cosmetic:[], unknownFiles:[]} |
| 12 | identifyWad matches a multi-file set in any order, case and path | pwads ['C:\\w\\IDDM1.WAD','id1-weap.wad','ID1.wad','id1-tex.wad','id1-mus.wad','id1-res.wad'], noInspect | identifyWad | id 'lor', known true |
| 13 | identifyWad matches btsx_e1 from its two PWADs | ['btsx_e1a.wad','btsx_e1b.wad'] | identifyWad | id 'btsx_e1', known true |
| 14 | identifyWad does not match part of a set | ['btsx_e1a.wad'] | identifyWad | id 'btsx_e1a', known false, unknownFiles [] |
| 15 | identifyWad does not match a superset | ['sunlust.wad','btsx_e1a.wad'] | identifyWad | id 'sunlust', known false |
| 16 | identifyWad resolves a renamed file through an alias | ['SOD.WAD'] | identifyWad | id 'sodfinal', known true |
| 17 | identifyWad ignores a PWAD listed as cosmetic without inspecting it | ['sunlust.wad','Evit2_demo.wad'], noInspect | identifyWad | deepEqual {id:'sunlust', known:true, cosmetic:['Evit2_demo.wad'], unknownFiles:[]} |
| 18 | identifyWad ignores an unlisted PWAD with no gameplay lumps | ['sunlust.wad','hud.wad']; inspect hud -> wad(PLAYPAL, STBAR) | identifyWad | deepEqual {id:'sunlust', known:true, cosmetic:['hud.wad'], unknownFiles:[]} |
| 19 | identifyWad counts an unlisted PWAD with gameplay lumps | ['sunlust.wad','fix.wad']; inspect fix -> wad(DEHACKED) | identifyWad | id 'sunlust', known false, cosmetic [], unknownFiles [] |
| 20 | identifyWad falls back to the first gameplay PWAD, skipping cosmetic ones | ['hud.wad','Sunder 2512.wad']; hud cosmetic, sunder has a map | identifyWad | id 'sunder 2512', known false, cosmetic ['hud.wad'] |
| 21 | identifyWad flags an unlisted PWAD it cannot inspect instead of guessing | ['sunlust.wad','missing.wad']; inspect -> null | identifyWad | id 'sunlust', known false, unknownFiles ['missing.wad'], cosmetic [] |
| 22 | identifyWad without inspect flags every unlisted PWAD | ['strg.wad'], no options | identifyWad | id 'strg', known false, unknownFiles ['strg.wad'] |
| 23 | identifyWad never inspects registered set members | lor set, noInspect (the real id1-mus.wad holds only music) | identifyWad | id 'lor', no throw |
| 24 | identifyWad uses the IWAD base name when there are no PWADs | {iwad:'C:\\iwads\\DOOM2.WAD', pwads:[]}; {iwad:'plutonia.wad', pwads:[]} | identifyWad | 'doom2' known true; 'plutonia' known true |
| 25 | identifyWad uses the IWAD when every PWAD is cosmetic | {iwad:'doom2.wad', pwads:['Evit2_demo.wad']} | identifyWad | id 'doom2', known true, cosmetic ['Evit2_demo.wad'] |
| 26 | identifyWad returns null without an IWAD or PWADs | {iwad:null, pwads:[]} | identifyWad | id null, known false |
| 27 | parseDemo returns every PWAD in footer order as written | footer cmdline `-iwad "DOOM2.WAD" -file "sunlust.wad" "Evit2_demo.wad"` | parseDemo | pwads deepEqual ['sunlust.wad','Evit2_demo.wad'] (wad still 'sunlust') |
| 28 | parseDemo pwads is empty without a footer or -file | a demo with no footer; footer `-iwad "DOOM2.WAD"` | parseDemo | pwads deepEqual [] for both |
| 29 | the committed data/wads.json loads | read the repo's data/wads.json | loadRegistry | no throw |
| 30 | the committed registry maps the user's real WAD sets | registry from case 29, no inspect | identifyWad over a table | id1 set shuffled -> 'lor'; btsx_e1a+btsx_e1b -> 'btsx_e1'; sod.wad and sodfinal.wad -> 'sodfinal'; sunlust.wad+Evit2_demo.wad -> 'sunlust' (cosmetic ['Evit2_demo.wad']); strg.wad -> 'strg'; MSCP.wad, mscp.wad and mscp_v1a.wad -> one shared id. All known true, unknownFiles [] |
| 31 | data/wads.json is not git-ignored | spawnSync('git', ['check-ignore','-q','data/wads.json'], {cwd: repo}); skip if git is missing | - | exit status 1 |
| 32 | triage writes the registry id and an empty flag | sandbox data/wads.json = {wads:{sodfinal:{files:[sodfinal.wad], aliases:[sod.wad]}}}; demo `-iwad "DOOM2.WAD" -file "sod.wad"` | triage --csv | row.wad 'sodfinal', row.wadFlag '' |
| 33 | triage ignores a cosmetic PWAD found in the wads folder | registry {strg:{files:[strg.wad]}}; sandbox wads/hud.wad = buildWad with PLAYPAL only; demo `-file "STRG.wad" "hud.wad"` | triage | wad 'strg', wadFlag '' |
| 34 | triage flags an unknown set and a PWAD it cannot inspect | no wads.json; demo `-file "mystery.wad"`, no such file | triage | wad 'mystery', wadFlag matches /^unknown/ and /mystery\.wad/ |

The existing test `triage prints the demo and error count...` keeps `wad === 'strg'` (the fallback, now
flagged). Only TRIAGE_HEADER changes.

## Expected RED
- Cases 1-26: the whole file fails to import because `scripts/lib/wads-registry.mjs` does not exist.
  With stub exports in place, each case fails on its assertion.
- Case 27: `expected ['sunlust.wad','Evit2_demo.wad'], got undefined`. Case 28: `expected [], got undefined`.
- Cases 29-30: the same import failure. Once the module exists: `ENOENT data/wads.json`.
- Case 31: `expected 1, got 0`, because `data/**` ignores the file today.
- Case 32: `wad: expected 'sodfinal', got 'sod'`. Case 33: `wadFlag: expected '', got undefined` (wad is
  already 'strg' today, so the flag assertion carries the RED). Case 34: an undefined `wadFlag` does not match.
- The existing triage header assertion fails because the header lacks `wadFlag`. This is planned, via
  the constant change.
- None of these can pass today: there is no module, no `pwads`, no `wadFlag` column and no data/wads.json.

## Data step (not a test): seeding data/wads.json
During planning I ran a read-only footer scan of
`C:\Users\phili\source\repos\dsda-doom\build\Release\demos` (scratch script; nothing written).
Distinct -file sets per top folder:

| Folder | Footer PWAD sets (count) | Proposed entry |
|---|---|---|
| lor | id1, id1-res, id1-mus, id1-tex, id1-weap, iddm1 (3); also MSCP_v1a (11), doom2 only (2), doom.wad (1), no footer (35754) | `lor`: the 6 id1 files |
| btsx_e1 | btsx_e1a + btsx_e1b, -deh btsx_e1.deh (9) | `btsx_e1`: [btsx_e1a, btsx_e1b] (the deh is not a -file, so it is not in the set) |
| sodfinal | sod.wad (1039), sodfinal.wad (255) | `sodfinal`: [sodfinal], aliases [sod] |
| MSCP | mscp.wad (3341), MSCP.wad (68), mscp_v1a.wad (120), MSCP_v1a.wad (10) | **User decision**: one id for both folders. Proposed: `mscp` = [mscp_v1a], aliases [mscp] |
| mscp_v1a | mscp_v1a.wad (406) | same id as MSCP |
| sunlust | sunlust (1244), sunlust + Evit2_demo (830) | `sunlust`: [sunlust]; Evit2_demo.wad goes in `cosmetic` |
| dv | dv (304), dv + Evit2_demo (1) | `dv`: [dv] |
| strg, haste, scythe, scythe2, nosp2, sms, wormwood4, valiant, capybara, gd, hr, plutonia, sunder | one PWAD with the folder's name | one entry each; id = folder name in lower case |
| 10X10 | 10X10.wad / 10x10.wad | `10x10` |
| holyhell | HolyHell.wad / holyhell.wad | `holyhell` |
| Eviternity | Eviternity.wad / eviternity.wad | `eviternity` |
| AAliens, av | AAliens.wad, AV.wad | `aaliens`, `av` |
| 20x6 | stardate20x6.wad | `20x6`: [stardate20x6] |
| dv2 | dvii-1i.wad | `dv2`: [dvii-1i] |
| sunder | sunder_old.wad (1) | **User decision**. Proposed: a separate id `sunder_old` (a different map version), not an alias |
| scythe | scythe2.wad (75, misfiled; the footer wins) | none |
| 1x1, Evit2, NoSp3, disarray | no footers | none (wad stays null) |
| kditd, tsoh, doom2 | IWAD only | none: the IWAD fallback gives `doom` / `doom2` |

Evit2_demo.wad, checked read-only in the user's wads folder, contains one lump: `DSDAPREF` (DSDA-Doom
preferences). It has no gameplay lumps, so it is cosmetic both by registry listing and by detection.
Other facts from the real WADs: id1-mus.wad holds only music, and id1-tex.wad holds only textures plus
ANIMATED/SWITCHES. Detection alone would call both cosmetic. That is why rule 2 exists (registered set
members are never inspected), and case 23 pins it.

## Ambiguities to flag
1. MSCP id: the folders `MSCP` and `mscp_v1a` hold the same WAD. Proposed id: `mscp`. Case 30 only
   asserts that all four spellings share one id.
2. Id casing: folder names are mixed case (`10X10`, `AAliens`, `HR`). Proposed: lower-case ids.
3. `sunder_old.wad`: a separate id, or an alias of `sunder`?
4. Cases 29-31 read the repo's own tracked `data/wads.json`. The B-01 constraint says unit tests must
   not read data/. That rule targets generated, user-specific data. This file is tracked and
   deterministic, so the plan keeps these cases in the unit tier. The alternative is to move them to
   integration.
5. Gameplay lump list: ANIMATED, SWITCHES, TEXTURE1, DECOHACK (source only) and DSDAPREF are treated
   as cosmetic. DSDA allows Evit2_demo.wad, which contains DSDAPREF.
6. Plutonia: the `plutonia` folder plays plutonia.wad as a PWAD on doom2. The IWAD fallback for a real
   plutonia IWAD gives the same id. This is intended.

## Decisions at approval (user, 2026-11-26)
1. MSCP: one id, `mscp`, covering MSCP.wad, mscp.wad, mscp_v1a.wad and MSCP_v1a.wad.
2. Id casing: up to the user. The registry's ids are returned exactly as written (no case change);
   file matching stays case-insensitive. The seed uses lower-case ids. Add case 35:
   `identifyWad returns the registry id exactly as written` (registry id `AAliens` -> 'AAliens').
3. `sunder_old.wad` is an alias of `sunder`. Case 30 adds sunder_old.wad -> 'sunder'.
4. IWAD-only runs are named by the WAD: doom.wad -> `doom`, doom2.wad -> `doom2`. No episode mapping
   (kditd/tsoh folders were early, unorganized runs).
5. Ambiguities 4-6: as proposed (registry cases stay in the unit tier).
