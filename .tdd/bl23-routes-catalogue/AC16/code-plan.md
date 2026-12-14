# AC16 code plan
- query.mjs usage guard for `stats fights`: refuses `--propose` / `--write` only; `--route` no longer needs `--build`.
- PB view: `routeScope(doc)` (category filter, or `--route` limit; a file with no routes array stays one implicit route); `--route` on a route with no fights prints `no fights on <id>: routes fights --propose <run> --route <id> --write` (stdout; with `--json` stdout `[]` and the text on stderr). `--describe --route` already goes through `routeScope`, so the guard change is all it needed.
