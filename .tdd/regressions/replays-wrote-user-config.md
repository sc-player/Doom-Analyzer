# R1 — Replays wrote the user's dsda-doom config

## Root cause
- `scripts/lib/config.mjs:12`: the default replay exe (`dsdaExe`) is the user's own build
  (`...\dsda-doom\build\Release\dsda-doom.exe`).
- `scripts/lib/dsda.mjs:71-75`: `playDemo` builds dsda-doom's arguments with no `-config`,
  `-data` or `-save`, so dsda-doom uses the files next to the exe.
- dsda-doom saves `dsda-doom.cfg` beside the exe and rewrites `dsda_doom_data/**/stats.txt` on
  every exit. Up to 19 parallel replays read a half-written config, fell back to defaults and
  saved them, resetting the user's settings.

## Decision (agreed with the user)
The analyzer replays with its own fork only (`dsda-doom/` submodule build, same commit as the
user's build plus the read-only trace code). The user's exe is used only when explicitly
configured with `DRA_DSDA_EXE`. Every replay also gets its own temporary config, data and save
locations inside its work folder, so parallel replays can't collide and no replay writes outside
its work folder.

## Test plan (RED)
Name: tests start with `regression: ` so they're easy to find.

1. **`test/unit/config.test.mjs`** (extend; AC2 file)
   - `regression: default replay exe was the user's own dsda-doom build`:
     with no `DRA_*` set, `getConfig().dsdaExe` equals `getConfig().traceExe` (the fork, under the
     repo's `dsda-doom/build/Release/`) and does not start with the user's dsda-doom folder.
   - Update the existing "returns today's paths" test: its expected `dsdaExe` becomes the fork exe
     (this is the requirement change). Other defaults unchanged.
   - Expected RED: `dsdaExe` is still the user exe.

2. **`test/unit/dsda.test.mjs`** (new file; later ACs add to it)
   - `regression: replays wrote the user's dsda-doom config`: a new pure export
     `replayArgs({ demo, iwad, pwads, deh, workDir, trace })` returns the dsda-doom argument list.
     It contains `-config <workDir>/dsda-doom.cfg`, `-data <workDir>/data` and `-save <workDir>/save`;
     all three paths are inside `workDir`. It still contains `-iwad`, `-file`, `-deh` (when given),
     `-fastdemo <demo>`, `-nodraw -nosound -nomusic -levelstat -analysis`, and `-trace trace.csv`
     only when `trace` is set.
   - Expected RED: `replayArgs` is not exported from `scripts/lib/dsda.mjs`.

No test launches any dsda-doom exe (real isolation on disk is checked by the integration tests in
B-01 AC14/AC15 with the fork). Full suite must otherwise stay green (35 tests today).

## Fix plan (GREEN)
1. `config.mjs`: default `dsdaExe` = the fork exe (same path as `traceExe`). User paths remain only
   for the read-only `wadDir` and `demoDir`.
2. `dsda.mjs`: extract argument building into exported `replayArgs(...)`, adding
   `-config`, `-data`, `-save` pointing into the replay's work folder (created by `mkdtemp`, removed
   afterwards as today). `playDemo` uses it.
3. `CHANGELOG.md` (Fixed, cite R1), `CLAUDE.md` (playback now uses the fork; user exe only via
   `DRA_DSDA_EXE`), backlog B-22 note (keep the fork in step with the user's build).
