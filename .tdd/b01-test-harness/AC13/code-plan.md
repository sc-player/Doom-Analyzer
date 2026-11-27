# AC13 code plan (orchestrator, fast mode)
Move the `--trace` block of `scripts/prepare-map.mjs` verbatim into pure `scripts/lib/trace.mjs`:
`parseTrace(text)` and `checkTrace(events, { stats, things, sectors, lines, entries })` returning the six
checks (same names, order, detail). prepare-map reads the file and pushes the returned checks.
Verified: STRG MAP04 + strg04m-00189 trace gives a byte-identical validation.json before and after.
