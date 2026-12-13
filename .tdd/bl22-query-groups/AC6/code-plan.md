# AC6 code plan: stats regions

All in `scripts/query.mjs` (plus one workflow.md line).

1. `GROUPS.stats = { regions: 'regions' }`: the existing flat `regions` case (PB-based time per region) is reused.
2. Remove `regions` from `LEGACY_FLAT`: the flat form now hits the `MOVED.regions` usage error (names `map regions` and `stats regions`).
3. `--owner`: the allowed-owner check now covers the `stats` group (name `[a-z0-9-]+`). `load(..., { owner })` already makes the owner's PB drive the case.
4. `noPb`: the regions-specific 'no PB of yours' note applies only without `--owner`; with `--owner` the generic 'no finished run of <player> ...' note is used (exit 0).
5. Group errors: with `stats` non-empty, the existing code lists its commands (`stats commands: regions`); no 'no commands yet' text.
6. Usage text: added `stats <command>` line, dropped `regions` from the still-flat list. Header comment line for `regions` and workflow.md step 14 updated.
