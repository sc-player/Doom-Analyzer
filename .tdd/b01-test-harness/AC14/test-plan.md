# AC14 test plan: integration skip helper, triage and playback of strg04m

The plan follows the orchestrator's updates, which override `feature-plan.md`:
- Playback uses the analyzer's fork. That is `getConfig().dsdaExe`, which defaults to
  `dsda-doom/build/Release/dsda-doom.exe` in the submodule. It never uses the user's build (R1).
- The fixed demo list replaces the 708 folder total.
- Triage now has the category, wad and wadFlag columns.
- The user's dsda-doom folder is read-only, and the tests assert that it stays untouched.

## What I checked (read-only, 2026-11-26)

**Triage.** I ran `node scripts/demo.mjs triage <user>/demos/strg/strg04 --filter "strg04m-*.lmp"`
with the CSV written to the scratchpad. Result: `713 demos, 0 errors` in 0.5 s. Every row has wad
`strg`, wadFlag `''`, category `m`, map `MAP04` and skill `UV`. No strg04m footer names
sod/MSCP. These are the fixed demos:

  | file | number | tics | time |
  |---|---|---|---|
  | strg04m-00002.lmp | 2 | 191 | 0:05.46 |
  | strg04m-00100.lmp | 100 | 4158 | 1:58.80 |
  | strg04m-00189.lmp | 189 | 13331 | 6:20.89 |
  | strg04m-00257.lmp | 257 | 3249 | 1:32.83 |
  | strg04m-00500.lmp | 500 | 7874 | 3:44.97 |
  | strg04m-00688.lmp | 688 | 19508 | 9:17.37 |

  All six have version 109, players 1, port `dsda-doom 0.29.4`, and cmdline
  `-iwad "doom2.wad" -file "strg.wad" -complevel 2`.

**Playback.** I played 189 with the fork through the CLI, with `DRA_DATA_DIR` set to a scratch
folder. It took 1.3 s. The CSV row was
`strg04m-00189.lmp,true,MAP04,6:10.17,12956,224/224,43/114,3/3,UV Max,`.

I also played 00002. It took 0.1 s and exited 0. The CSV row was
`strg04m-00002.lmp,false,,,,,,,Pacifist,`, so it did not finish and has no message.

**User folder untouched.** For both runs, the mtimes of the user's `dsda-doom.cfg` and of
`dsda_doom_data/**` (1075 entries) were identical before and after. The fork folder's
`dsda-doom.cfg` was unchanged too. The STRG.wad and DOOM2.WAD files used come from the user's
`wads\`. A sandboxed data dir has no `strg/wads`, and this still resolves correctly.

**Renamed WADs.** Real footers: `sodfinal/sod23/sod23m-00002.lmp` has files `["sod.wad"]`, and
`MSCP/MSCP02/lor02m-02406.lmp` has `["MSCP_v1a.wad"]`. The second is the original name, so it is
not excluded.

## Files

**New: `test/helpers/paths.mjs`.** It is integration-only and imports nothing from `test/` except
`sandbox.mjs`. Contract below.

**New: `test/integration/demo-cli.test.mjs`.** Triage tests I1 to I3, run through the CLI as a
child process. `cli(sb, args)` is the same pattern as in `test/unit/demo-cli.test.mjs`:
`spawnSync(process.execPath, [DEMO_CLI, ...args], { cwd: sb.root, env: { ...process.env, ...sb.env }, encoding: 'utf8', timeout: 60000 })`.

**New: `test/integration/playback.test.mjs`.** Tests I4 to I7. Playback runs once, in a `before`
hook of a `describe`. It replays exactly 2 demos (189 and 00002) with `--jobs 2`. That is about
1.5 s of engine time.

**New: `test/unit/paths.test.mjs`.** Unit tests U1 to U6 for the helper's pure parts:
- the skip logic, using a fake `t` and sandbox files
- the excluded-footer check, using `buildDemo`
- the env lookup

None of these read real files.

**Reused:**
- `test/helpers/sandbox.mjs` (`withSandbox`/`makeSandbox`)
- `test/helpers/build-demo.mjs` (`buildDemo({ footer: { cmdline } })`)
- `parseCsv` from `scripts/lib/demo.mjs`
- `footerWads` from `scripts/lib/dsda.mjs`

**No fixtures copied into the repo.** The real demos are read from the user's folder, or copied
into the sandbox, at test time.

## Cases

`FIXED` is the six-row table above, as `{ file, number, tics, time }` in `paths.mjs` (exported
`STRG04M_KNOWN`). Every integration test first calls `skipUnless(t, ...)` with exactly the files it
needs, and returns if that call returns false.

### Unit: `test/unit/paths.test.mjs`

| # | Test name | Setup | Action | Assertion |
|---|---|---|---|---|
| U1 | `skipUnless returns true and does not skip when every file exists` | sandbox with `wads/DOOM2.WAD`; fake `t = { skip: (m) => calls.push(m) }` | `skipUnless(t, [{ what: 'IWAD DOOM2.WAD', path: <that file> }])` | returns `true`; `calls` is `[]` |
| U2 | `skipUnless skips with a message naming the missing file and its path` | sandbox; missing path `<root>/no-dsda-doom.exe` | `skipUnless(t, [{ what: 'dsda-doom exe', path: missing }])` | returns `false`; `calls.length === 1`; message contains `dsda-doom exe` and the full path, and starts with `missing ` |
| U3 | `skipUnless names every missing file in one skip message` | one existing file plus two missing (`STRG.wad`, `strg04m-00189.lmp`) | `skipUnless` with all three | one skip call; the message contains both missing `what` labels and paths, and does not contain the existing one's label |
| U4 | `excludedFooterWad names a renamed WAD in the demo footer, ignoring case` | `buildDemo` footers with cmdline `-iwad "doom2.wad" -file "sod.wad"`, `... -file "MSCP.wad"`, and `... -file "x.wad" "Mscp.WAD"` | `excludedFooterWad(buf)` | returns `'sod.wad'`, `'MSCP.wad'` and `'Mscp.WAD'` (the name as written) |
| U5 | `excludedFooterWad returns null for other WADs and for demos without a footer` | footers with `-file "strg.wad"`, `-file "SODfinal.wad"` and `-file "MSCP_v1a.wad"`; also `buildDemo({})` with no footer | `excludedFooterWad(buf)` | `null` for every case |
| U6 | `realPaths takes the exe, wad and demo dirs from config` | `withSandbox(t, { dsdaExe: <root>/x.exe })` | `realPaths()` | `.exe === <root>/x.exe`; `.wadDir === sb.paths.wads`; `.strg04Dir === join(sb.paths.demos, 'strg', 'strg04')`; `.userDsdaDir === dirname(sb.paths.wads)` |

### Integration: `test/integration/demo-cli.test.mjs` (triage)

| # | Test name | Setup | Action | Assertion |
|---|---|---|---|---|
| I1 | `triage of the known strg04m demos gives their tics, category and wad` | `skipUnless` on the six FIXED demo paths. `realSandbox(t)`, then copy the six into `sb.root/demos-copy/` | `triage <demos-copy> --csv <root>/triage.csv` | exit 0; stdout has the line `6 demos, 0 errors`; for each FIXED row, the CSV row by `file` has: `number`, `tics`, `time` as in the table; `map` `MAP04`; `skill` `UV`; `category` `m`; `wad` `strg`; `wadFlag` `''`; `error` `''`; for 189 specifically, `tics` `13331` and `time` `6:20.89` |
| I2 | `triage of the user's strg04 folder parses every strg04m demo and includes the known ones` | `skipUnless` on `strg04Dir` and 189; `realSandbox(t)` | `triage <strg04Dir> --filter "strg04m-*.lmp" --csv <root>/all.csv --quiet` | exit 0; stdout matches `/^(\d+) demos, 0 errors$/m` with n >= 6; every CSV row has `error === ''`, `wad === 'strg'` and `category === 'm'`; each FIXED file is present with its `tics`. Nothing asserts the folder total |
| I3 | `the known strg04m demos do not name a renamed WAD, and a real sod.wad demo is detected` | `skipUnless` on the six FIXED demos (the sod demo is checked separately: when `<demoDir>/sodfinal/sod23/sod23m-00002.lmp` is missing, only that assertion is skipped, via a subtest `t.test(..., st => skipUnless(st, ...))`) | `excludedFooterWad(readFileSync(p))` for each | `null` for all six FIXED; `'sod.wad'` for the sod demo |

### Integration: `test/integration/playback.test.mjs`

Shared `before` (inside `describe('playback of strg04m with the fork')`):

1. Compute `need`, the list of files the tests need: the fork exe, `DOOM2.WAD`, `STRG.wad`,
   189 and 00002.
2. If any of them is missing, set `missing` and stop. Each test then calls `skipUnless(t, need)`.
3. Otherwise:
   - `snapBefore = snapshotUserDsda([realPaths().userDsdaDir, dirname(realPaths().exe)])`
   - `sb = makeSandbox(realSandboxSpec())`. Clean it up in `after`.
   - `res = cli(sb, ['playback', p189, p002, '--jobs', '2', '--csv', <root>/pb.csv])`
   - `snapAfter = snapshotUserDsda(...)`, taken over the same dirs.

| # | Test name | Assertion |
|---|---|---|
| I4 | `playback of strg04m-00189 with the fork finishes 6:10.17 with full kills and secrets, UV Max` | `res.code === 0`; the CSV row for `strg04m-00189.lmp` deep-equals `{ file, finished: 'true', map: 'MAP04', time: '6:10.17', timeTics: '12956', kills: '224/224', items: '43/114', secrets: '3/3', category: 'UV Max', message: '' }`; stdout contains `2 demos in`, `1 finished, 0 errors` and a line with `strg04m-00189.lmp`, `6:10.17`, `K 224/224`, `I 43/114`, `S 3/3`, `UV Max` |
| I5 | `playback reports a demo that ends before the exit as not finished, without an error` | the `strg04m-00002.lmp` row has `finished === 'false'`, `time === ''`, `message === ''` (its category is not asserted: it is `Pacifist` today, which says nothing about the run) |
| I6 | `playback never writes the user's dsda-doom config or data, nor the fork's` | `assert.deepEqual(snapAfter, snapBefore)`. Both snapshots are path→mtimeMs maps over `dsda-doom.cfg` (null when absent) and every file/dir under `dsda_doom_data/`, for the user dir and the fork dir. Also `Object.keys(snapBefore).length > 1`, so that a wrong dir fails instead of comparing two empty maps |
| I7 | `regression: integration playback uses the analyzer's fork, never the user's dsda-doom build` | `realPaths().exe` resolved does not start with `realPaths().userDsdaDir` (case-insensitive on win32). The message names both paths and says to unset `DRA_DSDA_EXE`. This test does not skip when files are missing: it only compares paths |

7 integration tests and 6 unit tests, 13 in total. The integration tier spawns 3 CLI processes, 1
of which replays 2 demos. Expected wall time is about 3 s.

## Expected RED

- **All four files:** `ERR_MODULE_NOT_FOUND` for `test/helpers/paths.mjs`, because the helper does
  not exist yet. `node --test` reports each file as one failed test with that error. This is the
  real RED: the helper is what AC14 delivers.
- **U1 to U6:** they fail at import, as above. Once a stub `paths.mjs` exports only `realPaths`,
  they fail as `skipUnless is not a function` or `excludedFooterWad is not a function`. Each also
  goes RED for a specific mistake:
  - U3 if the helper skips on the first missing file only
  - U4 if the check matches case-sensitively. With `'MSCP.wad'` and `'Mscp.WAD'`, it gets `null`
  - U5 if it matches by substring. `SODfinal.wad` contains `sod`, and `MSCP_v1a.wad` contains
    `mscp`, so both would return a value instead of `null`
- **I1 to I7: characterisation.** Triage and playback already behave as the tests describe (see
  "What I checked"). Once the helper exists, they pass. The test writer must show that each one
  can fail by breaking it on purpose, then restoring it:
  - I1, I2: expect `13330` for 189. Assertion error: expected '13330', got '13331'.
  - I1: copy without `wads.json` into the sandbox data. Gets wad `''` and wadFlag `unknown...`.
    This also proves that `realSandboxSpec` must copy the registry.
  - I4: expect `6:10.18`.
  - I6: touch a scratch file, not the user's, inside a snapshot dir copy. Or check `deepEqual`
    on a hand-modified snapAfter. Never touch the user's folder.
  - I7: run with `DRA_DSDA_EXE=<user>\dsda-doom.exe` set. Do this without running playback, for
    example with `node --test --test-name-pattern "regression: integration playback"`. I4 to I6
    would otherwise replay with the user exe, so the safe way is to break the comparison in the
    test instead of setting the env.
- **Skip path:** run `DRA_DSDA_EXE=C:\nope.exe npm run test:integration`. I4 to I6 must report
  `# SKIP missing dsda-doom exe: C:\nope.exe`, and I7 passes. Run it the same way with
  `DRA_DEMO_DIR=<empty scratch dir>`: I1 to I6 skip, naming the demo files.

## Interfaces assumed (contract for `test/helpers/paths.mjs`)

```js
export const STRG04M_KNOWN   // [{ file: 'strg04m-00189.lmp', number: 189, tics: 13331, time: '6:20.89' }, ...6 rows]
export const EXCLUDED_FOOTER_WADS // ['sod.wad', 'mscp.wad'] matched case-insensitively against the footer's -file names (leaf)

// Real locations, read from getConfig() at call time (so DRA_* overrides apply):
export function realPaths()
// -> { exe, wadDir, demoDir, strg04Dir, userDsdaDir,
//      wad(name)  -> path in wadDir, matched case-insensitively; join(wadDir, name) if absent,
//      demo(file) -> join(strg04Dir, file) }
// strg04Dir = join(demoDir, 'strg', 'strg04'); userDsdaDir = dirname(wadDir)

// Skip the test unless every entry exists. Calls t.skip(msg) once, naming each missing
// 'what: path', and returns false. Returns true otherwise.
export function skipUnless(t, entries /* [{ what, path }] */)

// Convenience entries for skipUnless:
export function need({ exe, iwad, pwad, demos = [], dirs = [] })
// -> [{ what: 'dsda-doom exe', path }, { what: 'IWAD DOOM2.WAD', path }, { what: 'PWAD STRG.wad', path },
//     { what: 'demo strg04m-00189.lmp', path }, ...]

// The footer -file name that is a renamed WAD (as written), or null. Uses footerWads().
export function excludedFooterWad(buf)

// Sandbox spec for real runs:
//   dsdaExe = realPaths().exe
//   env     = { DRA_WAD_DIR: real wadDir, DRA_DEMO_DIR: real demoDir }
//   data    = { 'wads.json': contents of the tracked data/wads.json }
// The data dir is always the sandbox's own. Capture realPaths() BEFORE creating the sandbox.
export function realSandboxSpec()
export function realSandbox(t)   // withSandbox(t, realSandboxSpec())

// mtimeMs map over <dir>/dsda-doom.cfg (null if absent) and everything under <dir>/dsda_doom_data,
// for each dir. Read-only: stat/readdir only.
export function snapshotUserDsda(dirs)
```

No production code changes are expected. `scripts/demo.mjs`, `scripts/lib/dsda.mjs` and
`scripts/lib/config.mjs` already meet everything here.

## Ambiguities and decisions

- **D1: fixed list, not a folder total.** The plan uses the six demos 00002, 00100, 00189, 00257,
  00500 and 00688 (the longest today), plus "every strg04m row parses with 0 errors" over the live
  folder (I2).
  - Risk: a broken demo that the user adds later fails I2. I count that as a real finding. If not,
    drop the `0 errors` part of I2.
- **D2: the triage sandbox copies the tracked `data/wads.json`.** CLAUDE.md allows tests to read
  it. Without it, triage reports wad `''` and wadFlag `unknown`.
- **D3: WADs come from the user's `wads\`, read-only.** A sandboxed data dir drops
  `data/strg/wads`. The user's folder has `STRG.wad` and `DOOM2.WAD`, so nothing extra goes on the
  search path.
- **D4: playback goes through the CLI.** `playDemo` is not called directly, because the CLI path
  covers `wadDirs()`, the CSV and the summary in one spawn. It replays only 189 and 00002.
  00002 is the cheap "not finished" counterpart (0.1 s).
- **D5: renamed-WAD demos are excluded by a helper and an assertion.** No strg04m demo names
  sod/MSCP today, so in AC14 the exclusion is a guard: `excludedFooterWad` is unit-tested and
  asserted on the fixed list. AC16, which picks demos by glob, will use it to filter.
  `MSCP_v1a.wad` and `SODfinal.wad` (the original names) are NOT excluded. Only `sod.wad`,
  `MSCP.wad` and `mscp.wad` are excluded, case-insensitively.
- **D6: the untouched check also covers the fork folder's cfg and data.** This matches the R1
  green evidence. It uses mtimes only. It does not hash file contents, because hashing 1075 files
  is too slow.
- **D7: I7 is a guard test.** It fails loudly if someone points `DRA_DSDA_EXE` at the user's exe.
  Open question: should it skip I4 to I6 in that case instead of letting them run? This plan says
  the `before` hook must not replay when the I7 condition fails. It then sets
  `missing = 'refusing to replay with the user build'`, and I4 to I6 skip with that message.
- **Superseded parts of the feature plan:** "708 demos" and "with the user's build" are no longer
  asserted. The playback tests assert "with the fork" instead.

## Decisions at approval (orchestrator, fast mode, 2026-11-26)
- D7 as proposed (refuse to replay with an exe inside the user's folder: safety first).
- I2: drop the "0 errors across the live folder" assertion. New demos the user records (e.g. a crash
  mid-recording) must not fail the suite. I2 keeps: at least 6 demos, the known demos present with their tics,
  error-free, wad `strg`, category `m`.
- CLAUDE.md "708 demos" / "user's build" lines are updated at B-01 close.
- Everything else as proposed.
