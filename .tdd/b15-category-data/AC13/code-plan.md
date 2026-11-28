# AC13-AC19 code plan
No separate plan: implemented from AC13/test-plan.md (new I/O module scripts/lib/category-run.mjs, processDemos). Deviation: dsda.mjs playDemo reports the exit message, not "no trace written", after a non-zero exit (case 18).
Test fix during GREEN (orchestrator): FINISH/ATTEMPT scenario builders needed exitCode: 0, they inherited useFake's top-level exit 98 (shallow merge); found by the code-implementer, verified 24/24 on a copy.
