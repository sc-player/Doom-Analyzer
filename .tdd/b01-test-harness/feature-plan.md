# Test harness and unit tests (B-01) — feature plan

Source: `interview.md` (confirmed 2026-11-26). Design reference: `docs/test-plan.html`, Testing
section of `CLAUDE.md`.

## Summary
The analyzer gets a `node:test` harness with no dependencies: `npm test` runs a fast unit tier on
synthetic demos/WADs, a sandboxed mock tree and a fake dsda-doom; `npm run test:integration` checks
the known strg04m answers against the real exe, WADs and demos (skipping when files are missing);
`test:all`, an opt-in `test:slow` batch check and a `coverage` report complete the set. A new
`scripts/lib/config.mjs` holds every external location with `DRA_*` environment overrides, so no
module hard-codes a path and `prepare-map` writes `wad.json` under the configured data dir. Every
bug in the test plan's regression table has a `regression: <what broke>` test.

## Interface decisions (made here, binding on later ACs)
- **Config is read at call time.** `config.mjs` exports a function (e.g. `getConfig()`) that reads
  `process.env` on every call and returns `{ dataDir, dsdaExe, traceExe, wadDir, demoDir }`,
  defaulting to today's paths. Reading at call time lets several sandboxes in one test file point
  config at different trees without re-importing modules. `PATHS` in `lib/dsda.mjs` is replaced
  by (or becomes a thin view over) the config; nothing else hard-codes a path. The submodule
  source dir (`dsda-doom/prboom2/src`) stays repo-relative (it is part of the repo, not external).
- **Launching a Node stub as "the exe" on Windows.** `spawn()` cannot execute a `.mjs` file
  directly without a shell. Decision: when an exe setting (config value or `playDemo`'s
  `opts.exe`) ends in `.mjs` / `.js`, the runner spawns `process.execPath` with the script as
  the first argument, followed by the normal dsda-doom arguments. Every other value is spawned
  as today. This avoids parsing command strings (paths contain spaces) and needs no shell. The
  rule lives in one small helper in `lib/dsda.mjs` (e.g. `resolveCommand(exe)` returning
  `{ command, args }`) so it is unit-testable itself.
- **Fake dsda-doom contract.** `test/helpers/fake-dsda.mjs` is the stub script. It reads a
  scenario from `fake-dsda.json` in its working directory's parent sandbox (the sandbox helper
  writes it; path passed via an env var such as `DRA_FAKE_DSDA_SCENARIO`, which the spawned
  child inherits). A scenario can: write given `levelstat.txt` / `analysis.txt` / `trace.csv`
  contents into its cwd (playDemo's work dir), exit with a chosen code and stderr, or hang until
  killed. It always records the argv it received to a file in the sandbox so tests can assert
  the arguments `playDemo` built.
- **Text-in parse functions alongside file readers** (behaviour of existing functions unchanged):
  `lib/wad/wad.mjs` gains `parseWad(buffer, path)` used by `readWad(path)`;
  `lib/wad/engine-info.mjs` gains text-taking variants (e.g. `parseMobjFlags(text)`,
  `parseSpriteNames(text)`, `parseMobjInfo(infoText, flags)`) used by the existing `read*`
  functions.
- **Test helpers** (all in `test/helpers/`): `build-demo.mjs`, `build-wad.mjs`, `sandbox.mjs`
  (temp tree `data/ wads/ demos/`, sets `DRA_*` env to it, removes it after the test),
  `fake-dsda.mjs`, `paths.mjs` (real-file locations from config + skip helpers for integration).
- **CLI scripts** (`scripts/demo.mjs`, `scripts/prepare-map.mjs`) are tested by spawning
  `node <script>` with the sandbox env; they are not refactored into importable modules.

## Acceptance criteria
Built in order; each depends only on earlier ones.

### AC1 — Harness runs: `npm test` executes unit tests (time and demo-number helpers)
- **Given** a `package.json` (`"type": "module"`, `engines.node >= 24`, scripts `test`,
  `test:integration`, `test:all`) and `test/unit/demo.test.mjs`
- **When** `npm test` (or `node --test test/unit/demo.test.mjs`) runs
- **Then** the unit tier runs and passes: `formatTics(12956)` = `6:10.17`, `parseTime`
  round-trips, 0 tics / exactly one minute / over ten minutes; `demoNumber('strg04m-00189.lmp')`
  = 189, names without a number give null. `npm run test:integration` runs (empty tier passes)
  and `test:all` runs both.
- Tier: unit
- Touches: `package.json`, `test/unit/demo.test.mjs`, `scripts/lib/demo.mjs` (read only)
- Depends on: —

### AC2 — Config module with environment overrides
- **Given** `scripts/lib/config.mjs`
- **When** it is read with no `DRA_*` variables set, and again with each of `DRA_DATA_DIR`,
  `DRA_DSDA_EXE`, `DRA_TRACE_EXE`, `DRA_WAD_DIR`, `DRA_DEMO_DIR` set
- **Then** defaults equal today's paths (repo `data/`, user's dsda-doom exe, submodule trace exe,
  user's wads dir, user's demos dir); each variable overrides only its own value; values are read
  at call time. `lib/dsda.mjs`, `scripts/demo.mjs` and `scripts/prepare-map.mjs` take their
  locations from config (no hard-coded `C:\Users\...` left outside config).
- Tier: unit
- Touches: `scripts/lib/config.mjs` (new), `scripts/lib/dsda.mjs`, `scripts/demo.mjs`,
  `scripts/prepare-map.mjs`, `test/unit/config.test.mjs`
- Depends on: AC1

### AC3 — Synthetic demo builder and binary demo parsing
- **Given** `test/helpers/build-demo.mjs` producing vanilla (109), longtics (111), Boom (202) /
  MBF (203) demos with N tics, 1–4 players and an optional dsda footer
- **When** `parseHeader`, `parseDemo`, `parseFooter` and `parseCmdline` run on built demos
- **Then** header offsets and fields are right per format; tics count to the 0x80 marker at a tic
  boundary (a 0x80 byte inside a tic is not the marker; player stride respected); a missing marker
  is reported as truncated; an unsupported version gives an error, not a crash; footer
  PORTNAME / CMDLINE / FEATURES are read, no footer and corrupt directory offsets are tolerated;
  the command line handles quoted paths with spaces, several `-file` WADs, `-deh`, `-complevel`.
- Tier: unit
- Touches: `test/helpers/build-demo.mjs` (new), `test/unit/demo.test.mjs`, `scripts/lib/demo.mjs`
- Depends on: AC1

### AC4 — levelstat, analysis and CSV text parsing
- **Given** small real samples in `test/fixtures/` (`levelstat.txt`, multi-level levelstat,
  `analysis.txt`)
- **When** `parseLevelstat`, `parseAnalysis`, `toCsv` and `parseCsv` run on them
- **Then** 189's sample gives 6:10.17, K 224/224, I 43/114, S 3/3, category "UV Max"; a
  multi-level levelstat takes the last line; CSV round-trips fields containing commas, quotes,
  newlines, and parses CRLF input.
- Tier: unit
- Touches: `test/fixtures/*`, `test/unit/demo.test.mjs`, `scripts/lib/demo.mjs`
- Depends on: AC1

### AC5 — Sandbox helper; WAD lookup, footer WADs and worker pool in `lib/dsda.mjs`
- **Given** `test/helpers/sandbox.mjs` creating a temp tree (`data/`, `wads/`, `demos/`), pointing
  config at it and removing it afterwards
- **When** `resolveWad`, `footerWads` and `mapPool` run
- **Then** `resolveWad` matches case-insensitively (`doom2.wad` finds `DOOM2.WAD`), honours search
  order, and its error names the folders searched; `footerWads` returns IWAD, PWADs and DEH from a
  built demo's footer (null without footer); `mapPool` keeps input order, never exceeds `jobs` in
  flight, fires the progress callback once per item, and handles empty input. The sandbox leaves
  no files behind and never touches the real `data/`.
- Tier: unit
- Touches: `test/helpers/sandbox.mjs` (new), `test/unit/dsda.test.mjs`, `scripts/lib/dsda.mjs`
- Depends on: AC2, AC3

### AC6 — Fake dsda-doom and `playDemo`
- **Given** `test/helpers/fake-dsda.mjs` and a sandbox with a built demo and stub WADs; the exe
  setting points at the stub (launched via `process.execPath` per the interface decision)
- **When** `playDemo` replays the demo under different scenarios
- **Then** a scenario writing levelstat + analysis gives `finished: true` with time, K/I/S and
  category; the stub received `-iwad`/`-file` resolved from the footer and the `-fastdemo` flags;
  with `traceTo` the trace file is copied (and a missing trace gives the "no trace written"
  message); a non-zero exit gives an `exit <code>: <stderr>` message; a hanging stub is killed and
  reported as a timeout; a demo without a footer gives the "no footer CMDLINE" message. The work
  dir is removed afterwards.
- Tier: unit
- Touches: `test/helpers/fake-dsda.mjs` (new), `test/helpers/sandbox.mjs`,
  `test/unit/dsda.test.mjs`, `scripts/lib/dsda.mjs` (command-resolution helper)
- Depends on: AC5

### AC7 — `scripts/demo.mjs` subcommands against the sandbox
- **Given** a sandbox with built demos, `data/<wad>/wads/` and the fake exe configured via env
- **When** `node scripts/demo.mjs triage|playback|trace ...` runs as a child process
- **Then** triage prints the demo/error count and writes the CSV with the triage columns
  (`--filter` applied); playback honours `--min-tics`, finds WADs in `data/<wad>/wads` before the
  configured wads dir, and reports finished runs and errors; trace writes the trace CSV via the
  configured trace exe and exits non-zero with a clear message when that exe is missing; an
  unknown subcommand prints usage with exit code 2.
- Tier: unit
- Touches: `test/unit/demo-cli.test.mjs`, `scripts/demo.mjs`
- Depends on: AC6

### AC8 — Synthetic WAD builder; WAD reader and map lookup
- **Given** `test/helpers/build-wad.mjs` producing IWAD/PWAD buffers with arbitrary lumps and
  map markers, and `parseWad(buffer, path)` split out of `readWad`
- **When** `parseWad` / `readWad` and `findMap` run on built WADs
- **Then** ident and lump directory are read; `find` returns the last lump with a name; a non-WAD
  is rejected; a PWAD map overrides the IWAD's; map lumps stop at the next marker; format is
  detected as doom / hexen / udmf. `readWad` behaviour (incl. sha1) is unchanged.
- Tier: unit
- Touches: `test/helpers/build-wad.mjs` (new), `test/unit/wad/wad.test.mjs`,
  `scripts/lib/wad/wad.mjs`
- Depends on: AC1

### AC9 — Map parsing, skill filter and point-in-sector
- **Given** a built two-room Doom-format map (with a nested room variant), including NODES /
  SSECTORS / SEGS for BSP lookup
- **When** `parseDoomMap`, `spawnsOnSkill` and `buildSectorLocator` run
- **Then** vertex, line, side, sector and thing fields are right and one-sided lines have no back
  sector; easy/normal/hard bits map to skills 1–5 and multiplayer-only things are excluded; BSP
  lookup and ray casting agree, and a point in a room inside a room resolves to the inner sector.
- Tier: unit
- Touches: `test/helpers/build-wad.mjs`, `test/unit/wad/wad.test.mjs`, `scripts/lib/wad/wad.mjs`
- Depends on: AC8

### AC10 — Engine info from the submodule source, with its regressions
- **Given** text-taking parse functions in `engine-info.mjs` and the submodule's `info.c` /
  `p_mobj.h`
- **When** the engine table is built from the real source and from synthetic snippets
- **Then** zombieman = doomednum 3004, 20 hp, counts as a kill; 145 entries; all 19 kill-counting
  monsters found; `regression: CRLF info.c broke comment stripping` (CRLF text gives the same
  table as LF); `regression: imp flags line with two // comments parsed as 0` (imp counts as a
  kill; positional parsing of a synthetic entry with trailing comments).
- Tier: unit
- Touches: `test/unit/wad/engine-info.test.mjs`, `scripts/lib/wad/engine-info.mjs`
- Depends on: AC1

### AC11 — DEHACKED and the thing table, with their regressions
- **Given** a sample DEHACKED patch in `test/fixtures/` and the engine table from AC10
- **When** `parseDehacked`, `applyDehacked` and `buildThingTable` run
- **Then** thing names, numeric and named Bits, fixed-point width/height and Frame sprite overrides
  apply; comments and unknown blocks are ignored; keys, weapons, ammo, markers and barrels get
  their categories; a real rename ("Spectrocaco") is kept;
  `regression: DeHackEd default labels shown as monster names` ("Trooper" / "Sargeant" →
  Zombieman / Shotgun guy); `regression: player starts reported as unknown things` (types 1–4
  are markers).
- Tier: unit
- Touches: `test/fixtures/*.deh`, `test/unit/wad/dehacked.test.mjs`,
  `test/unit/wad/things.test.mjs`, `scripts/lib/wad/dehacked.mjs`, `scripts/lib/wad/things.mjs`
- Depends on: AC10

### AC12 — Line specials
- **Given** `linespecials.mjs`
- **When** `describeSpecial` and `usesTag` are called
- **Then** spot checks hold (11 = S1 exit, 26 = blue door, 126 = monster-only teleport); Boom
  generalized specials decode (trigger, category, key); door types don't use tags; an unknown
  special has category `unknown`.
- Tier: unit
- Touches: `test/unit/wad/linespecials.test.mjs`, `scripts/lib/wad/linespecials.mjs`
- Depends on: AC1

### AC13 — `prepare-map` on a synthetic WAD in the sandbox
- **Given** a sandbox with a built IWAD + PWAD (small map with a monster, a placed clip, a secret
  sector) in the configured wads dir, and a synthetic trace CSV
- **When** `node scripts/prepare-map.mjs --iwad ... --pwad ... --map MAP01 [--out ...] --trace ...`
  runs with `DRA_DATA_DIR` / `DRA_WAD_DIR` pointing at the sandbox
- **Then** `wad.json` is written under the configured data dir (also when `--out` is given) and
  the real `data/` is untouched; map/things/lines/sectors/validation JSON land in the output dir;
  `regression: monster drops flagged as unexplained pickups` (clip / shotgun / chaingun pickups
  away from placed things count as drops and the pickup check passes).
- Tier: unit (synthetic data; reads submodule `info.c` / `p_mobj.h`)
- Touches: `test/unit/prepare-map.test.mjs`, `scripts/prepare-map.mjs`
- Depends on: AC2, AC5, AC9, AC11, AC12

### AC14 — Integration: skip helper, triage and playback of strg04m
- **Given** `test/helpers/paths.mjs` locating the user's exe, WADs and demos from config, with the
  data dir pointed at a sandbox
- **When** `npm run test:integration` runs
- **Then** a missing exe / WAD / demo makes the test skip with a message naming what is missing;
  triage of the strg04m folder gives 708 demos, 0 errors, and 189 has 13,331 tics (6:20.89);
  playback of strg04m-00189 with the user's build gives finished, 6:10.17, K 224/224, I 43/114,
  S 3/3, UV Max. Demos whose footer names `sod.wad`, `MSCP.wad` or `mscp.wad` are excluded.
- Tier: integration
- Touches: `test/helpers/paths.mjs` (new), `test/integration/demo-cli.test.mjs`,
  `test/integration/playback.test.mjs`
- Depends on: AC7

### AC15 — Integration: trace build sync and STRG MAP04 map prep
- **Given** the trace build, STRG.wad, DOOM2.WAD and strg04m-00189, data dir sandboxed
- **When** 189 is traced and `prepare-map --pwad STRG.wad --map MAP04 --trace <that trace>` runs
- **Then** 189 still finishes 6:10.17 with 12,956 tic rows, 579 events and exit on tic 12,955;
  map prep reports 224 kills, 114 items, 3 secrets and every validation check passes;
  `regression: line tag field is id in dsda-doom, not tag` (traced line events carry the map's
  tag). Skips cleanly when any file is missing.
- Tier: integration
- Touches: `test/integration/trace.test.mjs`, `test/integration/prepare-map.test.mjs`
- Depends on: AC13, AC14

### AC16 — Opt-in slow batch check and coverage report
- **Given** a committed baseline of the 67 longest strg04m demos' playback results
- **When** `npm run test:slow` runs, and separately `npm run coverage`
- **Then** test:slow replays the 67 demos and gets the same 22 finished runs and times as the
  baseline (skipping when files are missing), and is not part of `test`, `test:integration` or
  `test:all`; coverage runs the unit tier with `--experimental-test-coverage` and prints a report
  without enforcing a threshold.
- Tier: integration
- Touches: `package.json`, `test/slow/playback-batch.test.mjs`, `test/fixtures/` (baseline)
- Depends on: AC14

## Out of scope
- One-off scripts in `output/analysis/`.
- dsda-doom C code (covered only indirectly by the AC15 trace-sync test).
- CI (no remote yet); coverage threshold enforcement (deferred).
- Aliasing renamed WADs (B-05); those demos are simply excluded.
- Refactoring the CLI scripts beyond config use and the `wad.json` location fix.

## Risks
- Spawned child processes (AC7, AC13 CLI tests, fake exe in AC6) push the unit tier past "well
  under a second" → keep CLI tests few, rely on `node --test` running files in parallel, keep the
  hang/timeout test on a short `timeoutMs`.
- Killing a hanging Node stub on Windows (`child.kill()` with no shell) may leave the stub alive
  if it spawned anything → the stub must not spawn children; test asserts the promise resolves.
- Building a valid BSP (NODES/SSECTORS/SEGS) by hand for AC9 is fiddly → keep maps to one split
  line; the nested-room case can fall back to ray casting if building nodes is impractical, but
  the BSP/ray agreement test needs at least the two-room map with nodes.
- Integration tests with a sandboxed data dir lose `data/strg/wads/STRG.wad` from the WAD search
  path → `paths.mjs` must add the real `data/strg/wads` read-only (or confirm STRG.wad is also in
  the user's wads dir) so the tests don't skip spuriously.
- Moving paths into config could change CLI behaviour silently → AC14/AC15 integration answers
  confirm identical results.
- Engine-info counts (145 entries, 19 monsters) depend on the pinned submodule → tests read the
  submodule, so an upstream merge that changes them shows up as a deliberate test update.

## Open questions
- Fake exe launch: is the "`.mjs`/`.js` exe → `process.execPath <script>`" rule acceptable, or
  should exe settings instead accept a command plus args (e.g. a JSON array in `DRA_DSDA_EXE`)?
- Slow-test baseline: where does the "recorded baseline" for the 67-demo batch come from?
  `output/strg04m-playback.csv` exists but `output/` is untracked scratch; proposal is to copy the
  relevant rows into `test/fixtures/strg04m-playback-baseline.csv`.
- Should `DRA_WAD_DIR` / `DRA_DATA_DIR` also apply to `--wad-dir` default in `prepare-map`
  (proposed: yes, `--wad-dir` default = config wad dir, flag still overrides)?
- `test:slow` location: `test/slow/` (proposed) vs. an env-gated test inside `test/integration/`.
- The monster-drop regression is tested through the `prepare-map` CLI (AC13). Extracting trace
  validation into a pure `lib` function would make it cheaper to test; is that acceptable as a
  "minimal production change", or keep the CLI-level test?

### AC17 — Demo identity from file contents (added 2026-11-26, user request during AC3)
- **Given** built demos with dsda footers (and some without), and file names that may not match their folder
- **When** the demo is parsed (`parseDemo`, plus a category helper for the file name)
- **Then** the map comes from the header and is named by the IWAD in the footer (`doom.wad`/`doom1.wad` → `E1M4` style, Doom 2 / Final Doom IWADs → `MAP04`; no footer → current fallback); the WAD comes from the footer (first `-file` PWAD base name, lower case; the IWAD's when there is none); the category is the only thing read from the file name: the letters right after the map number in the stem (`strg04m-00189` → `m`, `strg04os-…` → `os`, `E1M2-0150` → speed, `Valiant28m-…` → `m`), validated against DSDA codes, otherwise unknown. Folder names are never used.
- Tier: unit
- Touches: `scripts/lib/demo.mjs`, `test/unit/demo.test.mjs`
- Depends on: AC3, AC4

### AC18 — WAD identity via registry (added 2026-11-26, user request after AC17)
- **Given** demos whose footers list an IWAD and any number of PWADs, in any order, possibly including
  cosmetic (non-gameplay) PWADs, renamed copies, or multi-file WAD sets
- **When** the demo's WAD is identified (`identifyWad`) against the registry `data/wads.json`
- **Then** the result is the canonical id from the registry, using the user's own names (demo folder names,
  e.g. `lor` for the id1 set, `strg`, `btsx_e1`, `sodfinal`); matching is on the set of gameplay PWADs, order
  independent; registry aliases cover renamed files (`sod.wad` → `sodfinal`, `MSCP.wad`/`mscp.wad` → MSCP id);
  cosmetic PWADs never affect identity: those listed as cosmetic in the registry, and any PWAD found in the wads
  folder that contains no gameplay lumps (no map markers/data, DEHACKED, *MAPINFO, DECORATE, DSDHACKED, etc.);
  an unlisted set falls back to the first gameplay PWAD's base name and is flagged unknown; a PWAD that can't be
  inspected and isn't listed is flagged, not guessed. Triage writes the canonical id and the flag.
- Tier: unit (registry and WAD inspection on synthetic data; seeding the real registry is a data step)
- Touches: `scripts/lib/wads-registry.mjs` (new), `scripts/lib/demo.mjs`, `scripts/demo.mjs`, `data/wads.json` (tracked)
- Depends on: AC8 (synthetic WAD builder) for the lump inspection tests; AC17
