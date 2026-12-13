# AC7 code plan
- `scripts/lib/routecatalogue.mjs`: add pure `pickRoute(routes, id)`: null for undefined/null id; first hit of exact id, unique exact name, unique id prefix (3+ chars); errors `no route <id> in fights.json (routes: ...)` and `route <id> is ambiguous: ...` with a shared `<id>` / `<id> (<name>)` label.
- query.mjs is not changed (AC11, AC12, AC15 wire it).
