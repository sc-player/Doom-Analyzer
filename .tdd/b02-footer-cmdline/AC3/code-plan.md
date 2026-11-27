# AC3-AC5 code plan (orchestrator, fast mode)
- data/wads.json: complevel per id from the scan (Boom/MBF header level, else footer -complevel; most common per id); doom/doom2 entries with files: [].
- lib/demo.mjs: headerComplevel(buf) (v200/201 → 8|7, v202 → 9|7, v203 M → 11, B → 10); parseDemo.complevel = header level, else a valid footer -complevel, else null.
- demo.mjs triage: wadFlag appends `complevel N (<id>: M)` (joined with "; "); summary prints `complevel mismatches: K`.
Real triage of every demo folder: exactly 2 mismatches (lor/lor01/lor.lmp doom 2 vs 3, sunlust03.lmp 2 vs 9).
