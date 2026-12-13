# AC6 code plan

`scripts/category.mjs` only:
- New `buildRoutes(maps)`, beside `buildFightData` and in its style: per map in `result.maps`, spawn
  `query.mjs <key> routes build` (no --cat, no --owner); status 0 prints its trimmed stdout as is, else
  `warning: routes for <key> not built: <stderr>` on stderr. The exit code is not touched.
- `main` calls `buildRoutes(result.maps ?? [])` just before `buildFightData(...)`.
- `buildFightData` needs no change: it reads fights.json after the build, so a map the build just gave a file is no longer skipped.
