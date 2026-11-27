# Pass the whole footer command line to replays — interview


Confirmed by the user on 2026-11-27 ("Yup, looks good").
## From the backlog
**B-02 — Pass the whole footer command line to replays** (Replay correctness, size S, priority 1).
The runner drops `-complevel` and `-set`. kditd (complevel 3) and Scythe (`-set overrun_*`) replays may
desync; 3 `Success` demos didn't finish on replay.

## Evidence (read-only scan, 2026-11-27)
- 59,277 demos; 22,505 have a readable footer CMDLINE (the rest are MBF21/v255, B-08).
- Options recorded: `-iwad` 22,505, `-file` 20,186, `-complevel` 9,374 (2: 7,345, 3: 2,021, 4: 8),
  `-set` 205 (`overrun_spechit_emulate=1` 185, `overrun_intercept_emulate=1` 18, `overrun_missedbackside_emulate=0` 1,
  `overrun_reject_emulate=1` 1), `-deh` 10. Nothing else. A footer may hold several `-set` options.
- Unfinished `Success` demos with no error: kditd `E1M2-0150`, `E1M2-0155`, tsoh `E1M1-0146-2`, all `-complevel 3`
  (output/analysis/results/playback.csv).
- Engine (g_game.c `G_GetOriginalDoomCompatLevel`): for vanilla-format demos (v104–111) `-complevel` overrides;
  without it the level is inferred from the IWAD (retail → 3, TNT/Plutonia → 4, else 2). Boom/MBF demos carry
  their compatibility in the header.

## Problem
Replays drop recorded options, so some demos desync and look unfinished.

## Done looks like
- A replay passes the demo's recorded gameplay options: `-complevel`, every `-set`, `-deh`, plus known gameplay
  flags if they ever appear (e.g. `-fast`, `-respawn`, `-nomonsters`). Any other footer option is not passed and
  is named in the playback output (nothing like `-record`, `-warp` or window options reaches a headless replay).
- Complevel belongs to a WAD: `data/wads.json` entries get an optional `complevel` (user: "complevel only matters
  on a wad by wad basis"), seeded from what the user's footers use per WAD (strg 2, kditd/tsoh = doom 3, …).
  IWAD-only runs (doom, doom2) need a place for their complevel too.
  - Mismatch flag: triage's `wadFlag` notes a demo whose footer `-complevel` differs from its WAD's.
  - Fallback: when a demo's footer has no `-complevel`, the replay uses its WAD's complevel.
    Only matters for vanilla-format demos (Boom/MBF demos carry it in the header); the full Success replay below
    shows whether it changes any result.
- Real check (integration): kditd E1M2-0150, E1M2-0155 and tsoh E1M1-0146-2 now finish; one Scythe demo
  recorded with `-set overrun_*` finishes; strg04m-00189 still 6:10.17.
- One-off (not a committed test): replay the whole Success folder (~150 demos) in the background and report
  what changed versus output/analysis/results/playback.csv.

## Scope
- In: footer option pass-through (allowlist), flagged extra options, WAD complevel in the registry, mismatch flag,
  fallback, tests, the one-off Success replay.
- Out: renamed WADs (`sod.wad`, `MSCP.wad`: B-05); replay timeouts on long demos (B-04); MBF21 headers (B-08).

## Constraints
- Same as always: replays use the fork only, isolated -config/-data/-save; the user's dsda-doom folder is read-only.
- The registry stays the user's to edit; ids as written.

## Decisions
- Commit per AC, fast mode (a→f per AC, plan summaries printed, real decisions to the user).
- Option handling: allowlist + flag the rest.
- Real check: the 3 complevel-3 Success demos + a Scythe `-set` demo + 189, plus a one-off full Success replay.
- Complevel attached to the WAD: store it, flag mismatches, and use it as a fallback.

## Rescoped after feature planning (user, 2026-11-27)
Finding: dsda-doom already applies the footer's `-complevel`, every `-set`, `-fast`/`-respawn`/`-nomonsters`
(and -solo-net/-coop_spawns/-chain_episodes/-emulate/-spechit) on playback, unless the command line gives them
(`dsda/exdemo.c` ~148-210); the runner never passes them, so the footer always wins. kditd E1M2-0150 does not finish
even with an explicit `-complevel 3` (DOOM.WAD is Ultimate Doom, so 3 is inferred anyway). The Scythe `-set` demo
already finishes.

User chose: **rescope to WAD complevel + investigate**.
- B-02 is now: complevel attached to each WAD in `data/wads.json` (incl. IWAD-only ids doom/doom2, looked up by the
  id identifyWad returns), seeded from the footers (most common recorded complevel per id), and triage's `wadFlag`
  notes a demo whose recorded `-complevel` differs from its WAD's (e.g. `complevel 2 (doom: 3)`).
- Dropped: footer option pass-through, extras column, complevel fallback, the real-replay checks and the full
  Success replay (nothing in replays changes).
- New backlog item (at close): find out why kditd E1M2-0150/0155 and tsoh E1M1-0146-2 don't finish.
