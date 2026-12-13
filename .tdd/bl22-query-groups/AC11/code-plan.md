# BL22 AC11 code plan: stats fights --build

- scripts/query.mjs: `fights` leaves LEGACY_FLAT (now ['attempts', 'weapons']); the flat-fights special cases and the
  `fights` entry of ownerOk are removed, so every flat `fights ...` hits the MOVED message ("fights moved: query.mjs <map>
  routes fights (--propose, --write, --route) and stats fights"). `stats fights --build` reaches the existing build code
  (`case 'fights'`, o.build); `--owner` is a usage error with `stats fights` unless `--build` is given. Usage text lists
  `stats fights --build [--cat c] [--owner <player>]` and drops the flat line.
- scripts/category.mjs `buildFightData`: spawns `[QUERY, key, 'stats', 'fights', '--build', '--cat', cat, ...owner]`; the
  warning on failure is unchanged.
- Docs: scripts/CLAUDE.md (owner list, command heading) and workflow.md step 12b name `stats fights --build`.
  docs/*.html and CHANGELOG are AC16.
- The bad-owner-name message at the map/stats group keeps "only the statistics commands and fights --build" (a test matches it).
