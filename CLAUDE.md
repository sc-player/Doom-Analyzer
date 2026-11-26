# doom-run-analyzer

Tools for analyzing Doom speedrun demos (.lmp) recorded with dsda-doom.

## Layout
- `scripts/` — PowerShell scripts (triage, headless playback, trace analysis)
- `.claude/agents/` — subagent definitions for this workflow
- `.claude/skills/` — skills for this workflow
- `data/` — all analysis data: `data/<wad>/<wad><map#>/{map,<wad><map#><cat>}/` (see `docs/data-layout.html`)
- `output/` — scratch output (not source)
- `docs/` — HTML docs, also published as private artifacts:
  - `docs/data-layout.html` — https://claude.ai/artifact/VnLRz1nCH8B8YCafSzq5sf
  - `docs/wad-analyzer-plan.html` — https://claude.ai/artifact/QvsBDeRsFLvDRMmNNEmKzD
  When editing a doc, republish it to the same artifact. CLAUDE.md stays markdown.
- Reports are self-contained HTML (publishable as private artifacts), not markdown

## Environment
- dsda-doom source: `C:\Users\phili\source\repos\dsda-doom`
- dsda-doom exe, WADs and demos: `C:\Users\phili\source\repos\dsda-doom\build\Release`
  - WADs: `wads\`
  - Demos: `demos\<wad>\<wad><map>\<wad><map><category>-NNNNN.lmp`
    (category suffix: none = UV-Speed, `m` = UV-Max, `o` = NoMo, `os` = NoMo 100% secrets; `Success\` holds known finished runs)
- Windows, PowerShell 7. Python is NOT installed; Node is.

## Pipeline
**Per map (once, before runs; cached in `data/<wad>/<wad><map#>/map/`, redo only if the WAD changes):**
0. Map prep (Node, `scripts/wad/`): parse geometry/things/line specials, resolve tag → sector
   effects, find teleport closets + their triggers, keys/secrets/exit, group sectors into regions
   (user names the key ones), render a base map image.

**Per demo (as each run comes in):**
1. Static triage (`Get-DemoInfo.ps1`): header + tic count, discard runs too short to finish.
2. Headless playback (`Invoke-DemoPlayback.ps1`): finished? real level time, K/I/S, category.
3. Trace + analysis: replay with `-trace` (trace build below), join against step-0 map data →
   region splits, trigger order, kill-group timing, comparison vs PB.

## Trace build (submodule `dsda-doom/`)
Submodule of the user's fork https://github.com/sc-player/dsda-doom-trace-analyzer, branch
`run-trace`; remote `upstream` = kraflab/dsda-doom. Exe: `dsda-doom\build\Release\dsda-doom.exe`
(own build dir; the user's normal build in `repos\dsda-doom` is never touched).
Adds `-trace <file.csv>`: one row per tic plus event rows
(kill, pickup, line_cross/use/shoot, damage, secret, key, exit). Code: `prboom2/src/dsda/trace.c`.

Build: `cmake --build build --config Release --target dsda-doom -- -m -v:minimal` (run from Bash;
PowerShell mangles the `-v:` flag).

Updating from upstream: in `dsda-doom/`: `git fetch upstream && git merge upstream/master`,
rebuild, re-verify sync (strg04m-00189 must still finish 6:10.17), `git push`, then commit the
new submodule pointer in this repo. Pinned to the user's recording build (c6fa4c30b) until then.

Current focus: STRG MAP04 UV-Max (`demos\strg\strg04\strg04m-*.lmp`, ~865 demos).
