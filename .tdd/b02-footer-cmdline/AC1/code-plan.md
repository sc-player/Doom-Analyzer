# AC1+AC2 code plan (orchestrator, fast mode)
`loadRegistry` validates an optional `complevel` per entry (own key; integer >= 0, else an error naming the id) and stores it; new `wadComplevel(registry, id)` returns it by exact id or null. `files: []` entries already load and never match a PWAD set, so `identifyWad` is unchanged.
