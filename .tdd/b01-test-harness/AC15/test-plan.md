# AC15 test plan: trace build sync and STRG MAP04 map prep (integration)

Builds on AC14 (`test/helpers/paths.mjs`, `test/helpers/sandbox.mjs`). Planned 2026-11-27.

## What I checked (read-only, 2026-11-27)

- **Trace.** I ran `DRA_DATA_DIR=<scratch>/data node scripts/demo.mjs trace <user>/demos/strg/strg04/strg04m-00189.lmp --out <scratch>/t189.csv`, using the default
  traceExe (the fork, `dsda-doom/build/Release/dsda-doom.exe`, built from submodule 506ee5e58 on top of c6fa4c30b). It took 1.4 s and exited 0. Stdout was
  `strg04m-00189.lmp: finished 6:10.17  K 224/224  I 43/114  S 3/3  UV Max` followed by `  trace → <path>`.
  - The CSV has 12,956 `tic` rows, for tics 0 to 12,955, each exactly once.
  - It has 579 event rows: pickup 229, kill 224, line_cross 60, damage 39, line_use 21, secret 3, key 2, exit 1.
  - The single `exit` row is at tic 12,955 with `secret=0`. The last row is the tic-12,955 `tic` row.
  - The CSV is byte-identical to the cached `data/strg/strg04/strg04m/runs/0610.17_00189/trace.csv`.
  - The user's `dsda-doom.cfg` mtime did not change.
- **Map prep.** I ran `DRA_DATA_DIR=<scratch>/data node scripts/prepare-map.mjs --iwad DOOM2.WAD --pwad STRG.wad --map MAP04 --out <scratch>/map --trace <scratch>/t189.csv`. It took 0.25 s and exited 0.
  - Stdout contains `kills 224, items 114, secrets 3, special lines 159`.
  - There are 9 checks, all `[ok]`: 6 trace checks and 3 static ones. One of them is `every traced line exists with same special+tag — 81 line events, 0 mismatches`.
  - `wad.json` went to `<scratch>/data/strg/wad.json`. `git status` of the repo stayed clean.
- **Compared with the cache.** `map.json`, `things.json`, `lines.json` and `sectors.json` are byte-identical to `data/strg/strg04/map/`.
  `validation.json` differs, because the cached copy was made without `--trace` and has only the 3 static checks.
- **Line tags.** I checked the 81 line events against `lines.json` by `id`:
  - All 81 are present, with the same special and the same tag.
  - 49 events carry a non-zero tag, spread over 28 distinct tags and 58 distinct lines.
  - No event has tag == line id.
  - The fork prints `tag=%d` from `line->id`. In dsda-doom, `line_t` has `short id` (the map tag) and no `tag` member (`r_defs.h:321`).
- **No trace exe in the sandbox by default.** `realSandboxSpec()` sets `dsdaExe` only. `makeSandbox` therefore points `DRA_TRACE_EXE` at a missing exe. So the trace
  test must pass `traceExe` itself (see D2).

## Files

- **New: `test/integration/trace.test.mjs`.** All AC15 tests go here, in one `describe`, with one `before` hook that runs the trace once and then prepare-map once (D1).
  No `test/integration/prepare-map.test.mjs` is created. This is a deviation from the feature plan's "Touches": two files would mean two replays, or a prep
  test that reads the cached trace instead of "that trace".
- **Reused:**
  - from `paths.mjs`: `realPaths`, `realSandboxSpec`, `skipUnless`, `need`, `snapshotUserDsda`
  - from `sandbox.mjs`: `makeSandbox`
  - from `scripts/lib/trace.mjs`: `parseTrace`. It is used for the event rows. Tic rows are counted from the raw CSV, because `parseTrace` returns every row as an event-shaped object. That is fine: filter by `type`.
- The local `cli(sb, script, args)` spawn helper uses the same pattern as `playback.test.mjs`, parameterised on the script (`scripts/demo.mjs` or `scripts/prepare-map.mjs`).
- No new helpers or fixtures. Nothing is copied into the repo.

## Shared setup (`describe('STRG MAP04: trace of strg04m-00189 and map prep')`)

At describe time:
1. `p = realPaths()` and `traceExe = getConfig().traceExe`.
2. `needed = need({ exe: traceExe, iwad: p.wad('DOOM2.WAD'), pwad: p.wad('STRG.wad'), demos: [p.demo('strg04m-00189.lmp')] })`

In `before`:
1. If `traceExe`, resolved, starts with `p.userDsdaDir` (case-insensitive on win32), set
   `refused = 'refusing to trace with the user build: <exe>'` and return (D7, as in AC14).
2. If `!skipUnless({ skip() {} }, needed)`, return.
3. `dirs = [p.userDsdaDir, dirname(traceExe)]`, then `snapBefore = snapshotUserDsda(dirs)`.
4. `repoWadJsonMtime = statSync('<repo>/data/strg/wad.json').mtimeMs` (or null if absent).
5. `sb = makeSandbox({ ...realSandboxSpec(), traceExe })` (D2).
6. `tr = cli(sb, DEMO_CLI, ['trace', p189, '--out', join(sb.root, 't189.csv')])`
7. `snapAfter = snapshotUserDsda(dirs)`
8. `traceText = readFileSync(t189.csv, 'latin1')` (try/catch: on failure set `''`, and the tests report it).
9. `prep = cli(sb, PREPARE_MAP, ['--iwad', 'DOOM2.WAD', '--pwad', 'STRG.wad', '--map', 'MAP04', '--out', join(sb.root, 'map'), '--trace', join(sb.root, 't189.csv')])`.
   Skip this step if the trace file is missing.
10. Read `validation.json` and `lines.json` from `<root>/map` (try/catch).

`after` runs `sb?.cleanup()`. Each test starts with `ready(t)`: it skips with `refused` if that is set, else returns `skipUnless(t, needed)`.
Timeouts: trace spawn 120 s, prep 60 s.

## Cases

| # | Test name | Setup | Action | Assertion |
|---|---|---|---|---|
| T1 | `trace of strg04m-00189 with the fork still finishes 6:10.17 with full kills and secrets` | shared | `tr` | `tr.code === 0` (msg: stderr). There is a stdout line containing `strg04m-00189.lmp: finished 6:10.17`, `K 224/224`, `I 43/114`, `S 3/3` and `UV Max`. Stdout contains `trace →`. Stdout has no `! ` line |
| T2 | `trace of strg04m-00189 has one row per tic, 579 events and the exit on tic 12,955` | shared | split `traceText` into rows. Header = first line. `tic` rows are rows whose `type` column is `tic`. Events = `parseTrace(traceText).filter(e => e.type !== 'tic')` | the header equals the fork's 19-column header. There are 12,956 tic rows, whose tic values sorted are exactly `0..12955` (no gaps or duplicates). `events.length === 579`; on failure the message lists the counts per type. Events contain exactly 224 `kill`, 3 `secret` and 1 `exit`. The exit event has `tic === 12955` and `detail.secret === '0'`. Its kills/items/secrets are `224/43/3`. The tic of the last tic row is 12955 |
| T3 | `tracing never writes the user's dsda-doom config or data, nor the fork's` | shared | compare snapshots | `Object.keys(snapBefore).length > 1`; `assert.deepEqual(snapAfter, snapBefore)` |
| T4 | `prepare-map of STRG MAP04 with the 189 trace reports 224 kills, 114 items, 3 secrets and passes every check` | shared | `prep`, then `validation.json` | `prep.code === 0` (msg: stderr). Stdout contains `kills 224, items 114, secrets 3` and no `[FAIL]`. `validation.stats` includes `{ map: 'MAP04', totalKills: 224, totalItems: 114, totalSecrets: 3 }`. `validation.checks.length === 9`. Every check has `ok === true`; on failure the message lists the failing names and details. The check names include `trace kills == map UV kill total` and `every traced line exists with same special+tag` (proves the trace was applied). `<sb>/data/strg/wad.json` exists. The repo's `data/strg/wad.json` mtime is unchanged (null stays null) |
| T5 | `regression: line tag field is id in dsda-doom, not tag` | shared | line events = `parseTrace(traceText).filter(e => e.type.startsWith('line_'))`; `byId` = `lines.json` (prepared, special lines only) by `id` | there are at least 50 line events (81 today) and at least 20 have `+detail.tag !== 0` (49 today), so the check can't pass trivially. For every event, `byId.get(+detail.line)` exists, `.special === +detail.special` and `.tag === +detail.tag`. On failure the message lists the first 5 mismatches as `line L: traced tag X, map tag Y` |
| T6 | `prepared STRG MAP04 data matches the cached data/strg/strg04/map` | shared; also skip (via `skipUnless`) when `<repo>/data/strg/strg04/map/lines.json` is missing | read-only `readFileSync` of the 4 files in both dirs | `map.json`, `things.json`, `lines.json` and `sectors.json` are byte-equal (`Buffer.equals`). The failure message names the file and says: "re-run prepare-map into data/strg/strg04/map if the change is intended". `validation.json` is excluded (the cache was made without `--trace`) |
| T7 | `regression: integration trace uses the analyzer's fork, never the user's dsda-doom build` | none | compare `traceExe` with `p.userDsdaDir` | `traceExe` resolved does not start with `userDsdaDir` (case-insensitive on win32). The message names both paths and says to unset `DRA_TRACE_EXE`. This test never skips |

That makes 7 integration tests, with one trace replay (about 1.4 s) and one prepare-map run (about 0.3 s).

## Expected RED

Everything here is characterisation. The fork, `demo.mjs trace` and `prepare-map` already behave as described ("What I checked"). The real RED is that
`test/integration/trace.test.mjs` does not exist: `npm run test:integration` shows no AC15 tests. Once the file is written, all 7 pass. The test writer
must show that each test can fail by breaking it on purpose in the test, then restoring it. Never touch the fork, the user's folder or `data/`:
- **T1:** expect `6:10.18`. Assertion error: no line containing `finished 6:10.18`.
- **T2:** expect 580 events. Result: `expected 580, got 579 (pickup 229, kill 224, ...)`. Separately, expect the exit at 12954.
- **T3:** compare against a snapshot with one mtime changed by hand. deepEqual fails.
- **T4:** run prep without `--trace`. Result: `checks.length` is 3, not 9, and the trace check names are missing. This proves the trace is really applied.
- **T5:** compare the traced tag against `l.id` instead of `l.tag`. Result: 81 mismatches (no event has tag == line id). Then compare against `0`. Result: 49 mismatches. This
  shows the test would catch a fork that wrote the line id or a zero into `tag=`, which is the original bug.
- **T6:** compare `lines.json` against `things.json` from the cache. It fails, and the message names the file.
- **T7:** run only this test (`--test-name-pattern "integration trace uses"`) with `DRA_TRACE_EXE=<user>\dsda-doom.exe`. It fails. T1 to T6 skip with
  `refusing to trace with the user build`, so nothing is replayed. To check, use the name pattern with `DRA_TRACE_EXE` set: `before` returns early on
  the refusal. Do not run the whole suite this way unless `before` is in place.
- **Skip path:** `DRA_TRACE_EXE=C:\nope.exe npm run test:integration`. T1 to T6 must show
  `# SKIP missing dsda-doom exe: C:\nope.exe`, and T7 passes. With `DRA_DEMO_DIR=<empty scratch dir>`, T1 to T6 skip and name the demo file.

## Interfaces assumed

No new production interfaces. The tests rely on these existing ones:
- `node scripts/demo.mjs trace <demo.lmp> --out <trace.csv>`
  - uses `getConfig().traceExe` and the wad dir from config
  - exit 0 on success
  - stdout: `<file>: finished <time>  K a/b  I a/b  S a/b  <category>`, then `  trace → <path>`
  - on a problem it prints `  ! <message>` and exits 1
- `node scripts/prepare-map.mjs --iwad <name> --pwad <name> --map MAP04 --out <dir> --trace <csv>`
  - resolves bare WAD names through `<dataDir>/strg/wads`, then `DRA_WAD_DIR`
  - writes `map/things/lines/sectors/validation.json` to `--out`, and `wad.json` to `<DRA_DATA_DIR>/strg/`
  - stdout contains `kills K, items I, secrets S` and one `[ok]` or `[FAIL]` line per check
- Fork trace CSV:
  - header `tic,type,x,y,z,angle,speed,sector,health,armor,weapon,kills,items,secrets,fwd,side,turn,buttons,detail`
  - `tic` rows, plus event rows (`kill`, `pickup`, `line_cross`/`line_use`/`line_shoot`, `damage`, `secret`, `key`, `exit`)
  - line detail is `line=<id>;special=<n>;tag=<map tag>`
- `validation.json`: `{ stats: { map, totalKills, totalItems, totalSecrets, ... }, checks: [{ name, ok, detail }] }`. `lines.json`: `[{ id, special, tag, ... }]`.
- `parseTrace(text)` from `scripts/lib/trace.mjs` and `getConfig()` from `scripts/lib/config.mjs`.
- `paths.mjs` is used as it stands. No new exports are needed. `traceExe` comes from `getConfig()` directly, not from `realPaths()` (D2).

## Decisions

- **D1: one file, one replay.** Trace and prep are chained in a single `before`. Splitting them across `trace.test.mjs` and `prepare-map.test.mjs` would mean two
  node processes, and so either two replays or a prep test fed by the cached run trace.
- **D2: the trace exe goes into the sandbox explicitly.** The spec is `{ ...realSandboxSpec(), traceExe: getConfig().traceExe }`, and `getConfig().traceExe` is read before the
  sandbox exists. Otherwise `DRA_TRACE_EXE` points at the sandbox's missing exe and T1 fails with `trace build not found`. An alternative is to add
  `traceExe` to `realPaths()`/`realSandboxSpec()`. That is a small helper change, so the code planner may choose it, as long as T7's comparison uses the same value.
- **D3: the cached map comparison (T6) is included.** It is read-only and cheap, and it is byte-identical today. It catches silent changes to prepare-map output
  (the feature plan's "moving paths into config" risk), and stale cached map data after an intended change. It compares 4 files and leaves out `validation.json`.
  It skips when the cache is absent. The cost: an intended prepare-map change (for example, new fields in B-xx) means re-running prep into `data/strg/strg04/map`, which keeps the cache honest
  anyway. If the user prefers not to couple tests to `data/`, drop T6. Nothing else depends on it.
- **D4: the cached run trace is not compared.** The trace equals `runs/0610.17_00189/trace.csv` today, but T2's counts are the contract named in the AC. A byte compare
  would fail on any harmless trace.c addition, such as a new column or event type.
- **D5: T5 checks against `lines.json` directly.** It does not rely only on the `checkTrace` result, which T4 already covers. It adds the non-vacuity floors (at least 50 line events,
  at least 20 non-zero tags) so a fork emitting `tag=0`, or no line events at all, cannot pass.
- **D6: exact per-type counts are asserted only for kill/secret/exit.** These tie to K/S and the exit. The full per-type breakdown appears only in the failure
  message, so a deliberate new event type in trace.c changes only the 579 total.
- **D7: refuse the user build**, as in AC14. The same guard applies to `traceExe`.
- **Not owned here:** `regression: monster drops flagged as unexplained pickups` (AC13, unit). Playback CSV values and the slow batch (AC14, AC16).

## Ambiguities

- The feature plan names two files. This plan uses one (D1).
- "Every validation check passes" is read as all 9 checks, with the trace applied. Fixing the count at 9 means a newly added check updates this test. That is deliberate.

## Decisions at approval (orchestrator, fast mode, 2026-11-26)
- D1 one file; D3 keep T6; D4, D6, D7 as proposed.
- D2: add `traceExe` (fork, from getConfig) to `realSandboxSpec()` in test/helpers/paths.mjs instead of
  patching it in the test; AC14 tests must stay green.
