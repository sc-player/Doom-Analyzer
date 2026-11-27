# AC13 test plan: `prepare-map` on a synthetic WAD in the sandbox

Tier: unit. Two new test files. One production change: the `--trace` cross-check moves out of
`scripts/prepare-map.mjs` into a pure module `scripts/lib/trace.mjs` (agreed earlier; this
answers the feature plan's open question with "extract"). The CLI keeps its behaviour and calls the
new functions. The tests read the dsda-doom submodule (`info.c` / `p_mobj.h`) through
`test/helpers/engine-src.mjs`. If the submodule is missing they **fail** with the AC10 message
(`dsda-doom submodule not checked out (git submodule update --init)`), they do not skip.

## Findings from probing the current code (2026-11-27, suite 327/327 green, Node 24.19)

Probe: `C:\Users\phili\AppData\Local\Temp\claude\4c9a46ba044311b1\959dbfa1-2453-4736-bcea-48c2e7a63b0b\scratchpad\ac13\probe13.mjs`
(builds the fixture below, runs `prepare-map` in a sandbox with and without `--out`, then again
with an extra stimpack pickup). Runs in about 0.3 s.

- **The CLI behaviour the AC asks for already works.** AC2 wired `getConfig()` into
  `prepare-map`: `wad.json` goes to `<DRA_DATA_DIR>/<wadKey>/wad.json` with or without `--out`,
  bare WAD names resolve through `DRA_WAD_DIR` (the `--wad-dir` default), and the five JSON files go to
  `--out` or `<dataDir>/<wadKey>/<wadKey><nn>/map/`. Nothing was written outside the sandbox.
- **The monster-drop fix (`82ba577`) is in place.** With 1 placed clip pickup plus clip, shotgun and
  chaingun pickups away from placed things, the check passes with detail
  `4 pickups: 1 placed, 3 drops, 0 unexplained`. An extra `MT_MISC10` (STIM) pickup at (100,100) makes
  it fail: `5 pickups: 1 placed, 3 drops, 1 unexplained (STIM)`.
- Real engine mobjtype indices (which is what the fork's trace `type=` holds, `thing->type` in
  `dsda/trace.c`): MT_POSSESSED 1, MT_SHOTGUY 2, MT_CHAINGUY 10, MT_MISC10 53, MT_CLIP 63,
  MT_CHAINGUN 73, MT_SHOTGUN 77. Tests compute these with
  `entries.findIndex(e => e.mt === name)` and never hard-code them.
- `prepare-map` exits 0 even when a validation check fails (it only prints `[FAIL]`). That is
  outside this AC. The tests read `validation.json` and don't use the exit code to judge checks.
- A header-only trace (no event rows) crashes the CLI (`last` is undefined). Outside this AC and not
  tested (see Ambiguities).

So the CLI tests are **characterisation tests, green on arrival** (as in AC9/AC10/AC11). The RED
for this AC comes from the new `scripts/lib/trace.mjs` module, which doesn't exist yet.

## Fixture (shared by the CLI tests)

Built in memory with `test/helpers/build-wad.mjs`. No new helper exports are needed.

- **IWAD** `DOOM2.WAD`: `buildWad({ ident: 'IWAD', lumps: [{ name: 'PLAYPAL', data: Buffer.alloc(16) }] })`
  (no maps; `findMap` takes MAP01 from the PWAD).
- **PWAD** `Synth.wad`: `buildWad({ lumps: mapLumps('MAP01', { ...twoRoomMap(), THINGS: encodeThings(SYNTH_THINGS) }) })`.
  `twoRoomMap()` (vertical split, with nodes) already has secret sector 1 (special 9, tag 7) and
  line 4 = WR teleport 97, tag 7. `SYNTH_THINGS` (all flags 7):
  | # | type | at | sector | meaning |
  |---|------|----|--------|---------|
  | 0 | 1 | (64,64) | 0 | player 1 start |
  | 1 | 2007 | (32,96) | 0 | placed clip |
  | 2 | 3004 | (200,32) | 1 | zombieman (drops a clip) |
  | 3 | 9 | (220,64) | 1 | shotgun guy (drops a shotgun) |
  | 4 | 65 | (200,100) | 1 | chaingunner (drops a chaingun) |
- Sandbox: `withSandbox(t, { wads: { 'DOOM2.WAD': iwad, 'Synth.wad': pwad } })` (or `makeSandbox` +
  `after(cleanup)` in a `describe`-level `before`). The trace is written with `sb.write('trace.csv', ...)`.
- **Trace** (`traceCsv(extraRows = [])`, a local function in the test file): the fork's header
  `tic,type,x,y,z,angle,speed,sector,health,armor,weapon,kills,items,secrets,fwd,side,turn,buttons,detail`,
  **CRLF** line endings (the fork writes the file in text mode on Windows) and a trailing CRLF. Rows:
  `0 tic` (sector 0) · `5 pickup thing=CLIP;type=<MT_CLIP>;counted=0;tx=32;ty=96` ·
  `10/11/12 kill` for POSS/SPOS/CPOS (`type=` their indices, at (190,30), (210,60), (205,110)), kills
  column 1,2,3 · `20 line_cross line=4;special=97;tag=7` · `21 secret` in sector 1, secrets 1 ·
  `22/23/24 pickup` CLIP/SHOT/MGUN with `type=` MT_CLIP/MT_SHOTGUN/MT_CHAINGUN at the three
  death spots · `30 exit secret=0`. The other player columns are constant filler
  (`64.00,64.00,0.00,90.00,0.000,…,100,0,1,…,0,0,0,0`).
- `prepare(sb, extraArgs)`: `spawnSync(process.execPath, [PREPARE_MAP, '--iwad', 'DOOM2.WAD',
  '--pwad', 'Synth.wad', '--map', 'MAP01', '--trace', tracePath, ...extraArgs], { cwd: sb.root,
  env: { ...process.env, ...sb.env }, encoding: 'utf8', timeout: 20000 })`, the same pattern as
  `cli()` in `demo-cli.test.mjs`. Bare WAD names are deliberate: they must resolve through
  `DRA_WAD_DIR`, since cwd (`sb.root`) doesn't hold them.
- `snapshotTree(dir)`: a local function that walks recursively and returns a sorted list of
  `relpath|dir` for directories and `relpath|size|mtimeMs` for files. It is used on the repo's
  `data/` (`fileURLToPath(new URL('../../data/', import.meta.url))`). It reads metadata only, never
  file contents, so the CLAUDE.md rule "unit tests never read `data/`" holds in spirit (data/ has about 75 files,
  so the walk is cheap).

## Cases

### `test/unit/prepare-map.test.mjs` (CLI, child process; 5 tests, 4 spawns)

`describe('scripts/prepare-map.mjs')`. A `before` builds one sandbox and runs `prepare(sb, [])` once.
Tests 1, 3 and 4 assert on that run.

| # | Test name | Setup | Action | Assertion |
|---|-----------|-------|--------|-----------|
| 1 | `prepare-map writes wad.json under the configured data dir and the map JSON beside it` | shared run (no `--out`) | read files | exit 0 (stderr in message). `<sb.paths.data>/synth/wad.json` exists and its `wad` is `'synth'`, `iwad.file` is `'DOOM2.WAD'`, `iwad.path` is inside `sb.paths.wads`, `iwad.sha1` is the sha1 of the IWAD buffer, `pwads` has one entry with file `'Synth.wad'`, its path inside `sb.paths.wads` and the PWAD's sha1, and `dehacked` is `[]`. `<data>/synth/synth01/map/` holds exactly `lines.json, map.json, sectors.json, things.json, validation.json` |
| 2 | `prepare-map with --out writes the map JSON there and wad.json still under the data dir` | fresh sandbox | `prepare(sb, ['--out', join(sb.root, 'out')])` | exit 0. `out/` holds exactly the five files (no `wad.json`). `<data>/synth/wad.json` exists with `wad: 'synth'`. `<data>/synth/synth01` does **not** exist |
| 3 | `prepare-map output describes the synthetic map` | shared run | parse the five files | `map.json`: `map 'MAP01'`, `source 'Synth.wad'`, 6 vertices, 7 lines, 2 sectors. `things.json`: 5 entries; names `Player 1 start, Clip, Zombieman, Shotgun guy, Chaingunner`; sectors `0,0,1,1,1`; clip has `category 'ammo'`, `mtIndex` = MT_CLIP index, `spawns true`; the three monsters have `countKill true`. `sectors.json`: `secret` is `[false, true]`. `lines.json`: one line, `id 4, special 97, tag 7, category 'teleport', affects [1], destination null`. `validation.json` stats: `totalKills 3, totalItems 0, totalSecrets 1, thingsOnSkill 5, specialLines 1`; there are 9 checks and every one has `ok: true` (failing names listed in the message) |
| 4 | `regression: monster drops flagged as unexplained pickups` | shared run (trace with 1 placed clip pickup and clip/shotgun/chaingun pickups at the death spots, away from any placed thing) | read `validation.json` | the check named `traced pickups match placed things or monster drops` has `ok true` and detail `'4 pickups: 1 placed, 3 drops, 0 unexplained'` |
| 5 | `prepare-map never writes to the repo's data/` | fresh sandbox; `before = snapshotTree(repoData)` | `prepare(sb, [])` then `prepare(sb, ['--out', join(sb.root, 'out')])`, both exit 0 | `snapshotTree(repoData)` deepEquals `before`. Also `<sb.paths.data>/synth/wad.json` exists, which proves the run wrote somewhere and the "untouched" result isn't vacuous |

### `test/unit/trace.test.mjs` (pure functions; 12 tests)

Namespace import plus wrappers, as in `things.test.mjs`
(`import * as tr from '../../scripts/lib/trace.mjs'`; `const parseTrace = (...a) => tr.parseTrace(...a)`;
same for `checkTrace`). `checkTrace` tests use a small **synthetic** context so they need no WAD
and no submodule:
`ENTRIES = [{mt:'MT_PLAYER'}, {mt:'MT_POSSESSED'}, {mt:'MT_CLIP'}, {mt:'MT_SHOTGUN'}, {mt:'MT_CHAINGUN'}, {mt:'MT_MISC10'}]`
(indices 0..5). These deliberately differ from the engine's (63/77/73) so a hard-coded index fails.
`ctx()` builds `{ stats: { totalKills: 1, totalSecrets: 1 }, things: [player, {x:32,y:96,spawns:true,countKill:false,mtIndex:2}, {x:200,y:32,spawns:true,countKill:true,mtIndex:1}],
sectors: [{id:0,secret:false},{id:1,secret:true}], lines: [{id:4,special:97,tag:7}], entries: ENTRIES }`.
`ev(type, fields)` builds an event object directly (`{ tic, type, sector, kills, items, secrets, detail }`)
so the checkTrace tests don't depend on parseTrace.

| # | Test name | Setup | Action | Assertion |
|---|-----------|-------|--------|-----------|
| 1 | `parseTrace reads tic, type, sector and counts by header name` | fork header + one `kill` row (`12,kill,…,sector 1,…,kills 3, items 2, secrets 1,…,thing=POSS;type=1;tx=190;ty=30`) | `parseTrace(text)` | one event; `tic 12` (number), `type 'kill'`, `sector 1`, `kills 3`, `items 2`, `secrets 1` |
| 2 | `parseTrace splits the detail column into key=value strings` | one pickup row and one `tic` row with an empty detail | parse | pickup `detail` deepEquals `{ thing:'CLIP', type:'63', counted:'0', tx:'32', ty:'96' }`; tic `detail` deepEquals `{}` |
| 3 | `parseTrace accepts CRLF line endings and skips blank lines` | header + 2 rows joined by `\r\n`, a trailing `\r\n` and an empty line in between | parse | 2 events; the last is `type 'exit'` with `detail` `{ secret: '0' }` (no `\r` anywhere) |
| 4 | `parseTrace finds columns by name, not position` | header with an extra column `extra` inserted after `type` (each row has a value there) | parse | `sector`, `kills`, `detail` are read correctly (same values as case 1) |
| 5 | `checkTrace passes all six checks for a consistent trace` | `ctx()`; events: placed clip pickup at (32,96) type 2, kill type 1 (kills 1), line 4/97/7, secret in sector 1 (secrets 1) | `checkTrace(events, ctx())` | returns 6 checks, names in order: `trace kills == map UV kill total`, `trace secrets <= map secret total`, `every traced line exists with same special+tag`, `kills per monster type match placed monsters`, `traced secret events happen in secret sectors`, `traced pickups match placed things or monster drops`; all `ok true` |
| 6 | `checkTrace fails the kill total when the last row's kills differ from the map` | last event kills 2, map totalKills 1 | check | kill-total check `ok false`, detail `'2 vs 1'` |
| 7 | `checkTrace allows fewer traced secrets than the map has, not more` | (a) last secrets 0 → ok; (b) last secrets 2 vs totalSecrets 1 | check twice | (a) `ok true`, detail `'0 vs 1'`; (b) `ok false`, detail `'2 vs 1'` |
| 8 | `checkTrace flags traced lines missing from the map or with another special or tag` | line events `line=4;special=97;tag=8` and `line=99;special=97;tag=7` plus one correct | check | line check `ok false`, detail `'3 line events, 2 mismatches'` |
| 9 | `checkTrace compares kills per monster type with placed monsters on the skill` | ctx with an extra zombieman that has `spawns:false`; two kill events of type 1 | check | per-type check `ok false`, detail `'MT_POSSESSED: placed 1, killed 2'` (the non-spawning one isn't counted) |
| 10 | `checkTrace fails a secret event outside a secret sector` | secret event at tic 21 in sector 0 | check | secret-sector check `ok false`, detail `'tic 21 sector 0'` |
| 11 | `regression: monster drops flagged as unexplained pickups (checkTrace)` | pickups: clip type 2 at the placed (32,96); clip type 2 at (190,30), shotgun type 3 at (210,60), chaingun type 4 at (205,110) (no thing placed there) | check | pickup check `ok true`, detail `'4 pickups: 1 placed, 3 drops, 0 unexplained'` |
| 12 | `checkTrace reports non-drop pickups away from placed things as unexplained` | case 11's pickups plus a STIM (type 5) at (100,100), and a STIM at the position of a thing with `spawns:false` (added to ctx at (40,40)) | check | `ok false`, detail `'6 pickups: 1 placed, 3 drops, 2 unexplained (STIM,STIM)'`. Only things that spawn on the skill count as placed |

## Files

- **Create** `test/unit/prepare-map.test.mjs`: the CLI tests, the fixture builders (`SYNTH_THINGS`,
  `traceCsv`), `prepare()` and `snapshotTree()` as local functions. It imports `withSandbox`/`makeSandbox`
  (`test/helpers/sandbox.mjs`), `buildWad, mapLumps, twoRoomMap, encodeThings`
  (`test/helpers/build-wad.mjs`), `realEngine` (`test/helpers/engine-src.mjs`, for mobjtype indices) and
  `node:crypto` `createHash` (sha1 assertions).
- **Create** `test/unit/trace.test.mjs`: the pure tests. It mirrors `scripts/lib/trace.mjs` per the
  CLAUDE.md layout rule.
- **Create** `scripts/lib/trace.mjs` (code step, not the test step). **Change** `scripts/prepare-map.mjs`
  so its `if (args.trace)` block becomes
  `validation.checks.push(...checkTrace(parseTrace(readFileSync(resolve(args.trace), 'latin1')), { stats, things, sectors, lines: geo.lines, entries }))`.
  Output and console text stay identical.
- No new helpers or fixtures files. Nothing is added to `test/fixtures/`, since the trace is built inline.

## Expected RED

Run `node --test test/unit/trace.test.mjs test/unit/prepare-map.test.mjs` before any production change.

| Test(s) | Expected result |
|---------|-----------------|
| `trace.test.mjs`, all 12 | The file fails to load: `ERR_MODULE_NOT_FOUND: Cannot find module '…\scripts\lib\trace.mjs'` (node:test reports the file as one failure). Once an empty module exists, each test fails on its own with `TypeError: tr.parseTrace is not a function` / `tr.checkTrace is not a function`. That is the real per-test RED, and it is a missing interface, not an unrelated error. |
| `prepare-map.test.mjs`, all 5 | **Pass (green on arrival).** Characterisation of behaviour that already works (see Findings), kept because the AC asks for it, as in AC9/AC11/AC12. They guard the extraction: if the refactor changes a check name, detail text, order or output location, they go red. |

Sanity checks the RED step should do once so the green CLI tests aren't vacuous (revert afterwards;
use a scratch copy, never commit):
- In a scratch copy of `prepare-map.mjs`, remove `'MT_CLIP'` from the drop list. Test 4 should then fail with
  `ok false`, detail `'4 pickups: 1 placed, 2 drops, 1 unexplained (CLIP)'`. Simplest way: run the
  fixture through the probe script against the modified copy rather than editing the repo file.
- Test 5 is not sanity-checked by breaking it on purpose (that would write to the real `data/`).
  Its own `wad.json`-exists assertion shows the run really wrote somewhere.

## Interfaces assumed (contract for the code planner)

New module `scripts/lib/trace.mjs`. Pure: no I/O, no `process`, no imports from `config.mjs`.

```js
// text: the whole trace CSV (fork -trace format). Columns are found by header name; CRLF/LF; blank lines skipped.
// -> [{ tic: number, type: string, sector: number, kills: number, items: number, secrets: number,
//       detail: { [key]: string } }]      // detail = the ';'-separated key=value pairs, values unparsed
export function parseTrace(text)

// events: parseTrace output (or the same shape built by hand).
// ctx.stats:    { totalKills, totalSecrets }                    (prepare-map's stats object)
// ctx.things:   annotated things: { x, y, spawns, countKill, mtIndex }
// ctx.sectors:  annotated sectors indexed by id: { secret }
// ctx.lines:    raw map lines (geo.lines): { id, special, tag }
// ctx.entries:  engine entries after DEHACKED; array index = mobjtype, entry.mt = 'MT_*' name
// -> the six checks, in today's order, with today's names and detail strings:
//    [{ name: string, ok: boolean, detail: string }, ...]
export function checkTrace(events, { stats, things, sectors, lines, entries })
```

Rules the tests pin (all today's behaviour): kill total uses the **last** event's `kills`; drop types
are looked up by name (`MT_CLIP`, `MT_SHOTGUN`, `MT_CHAINGUN`) in `ctx.entries`, never by fixed index;
"placed" means a thing with `spawns: true` at exactly `detail.tx,detail.ty`; unexplained pickups are listed
by `detail.thing`, comma-joined, in trace order.

CLI (unchanged): `node scripts/prepare-map.mjs --iwad <name> --pwad <name> --map MAP01 [--out <dir>] --trace <csv>`;
honours `DRA_DATA_DIR` (wad.json + default output) and `DRA_WAD_DIR` (`--wad-dir` default); writes
`wad.json` to `<dataDir>/<wadKey>/`, where wadKey is the last PWAD's lower-case base name.

## Ambiguities / for the user to decide

1. **Module name and place.** I chose `scripts/lib/trace.mjs` (the trace isn't WAD data, and later trace
   tooling can share `parseTrace`). The alternative is `scripts/lib/wad/trace-check.mjs` next to the map code.
   The tests' import path depends on this.
2. **Empty trace / failed checks exit code.** A header-only trace crashes the CLI and failed checks still
   exit 0. Neither is in this AC. I propose them as a follow-up ("prepare-map: empty trace crashes; exit
   non-zero on a failed check") and not adding them here.
3. **Two tests with the regression name.** The CLI test keeps the exact name
   `regression: monster drops flagged as unexplained pickups`. The unit twin adds `(checkTrace)` so the
   names stay unique in the report.
4. **Reading `data/` metadata.** Test 5 stats every file under the repo's `data/` (no contents). This is
   what the AC asks for, but it touches the "unit tests never read `data/`" rule. If that's unwanted, the
   alternative is asserting only that `data/synth/` doesn't exist in the repo (weaker).

## Decisions at approval (orchestrator, fast mode, 2026-11-26)
1. Module: `scripts/lib/trace.mjs`.
2. Header-only trace crash and exit 0 on failed checks: follow-ups.
3. Unit twin named `... (checkTrace)`.
4. The data/ listing test (sizes + mtimes, no contents) stays: it is the AC's own requirement.
