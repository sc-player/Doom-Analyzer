# AC20-AC21 code plan
Thin CLI scripts/category.mjs written by the orchestrator (fast mode): parseArgs (--jobs positive int, default cpus-1), add = resolve paths, update = existing category.json by name under the data dir or defaultCategory written once, then categoryDemos over source + Success/<name>; processDemos; one reportLine per outcome; exit 1 when failed. traceBuild = DRA_TRACE_BUILD or run-trace <git short=7 of dsda-doom>.
Test fix during GREEN: the hand-edited-pattern test used strg04m-00189 as the excluded demo, but strg04m-001*.lmp matches it; renamed to strg04m-00200.
