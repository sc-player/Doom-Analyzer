# AC10 code plan
- `scripts/lib/routetree.mjs`: `matchRoutes(routes, units, { prefix })`: with prefix, a non-empty run whose units are a prefix of (or equal to) the route's matches; a finished run keeps equality.
- `scripts/query.mjs` `routes list --match`: read routes with `catalogueRoutes(doc)`; `--route` picks one through `pickRoute` (any category, error from pickRoute), else the category's routes; routes without units are left out with the note; `prefix: r.kind === 'attempt'`.
- Output gains `finished` and `furthest` (JSON keys; text/CSV columns `route units finished furthest match differs`; text furthest is `exit` for a finished route). The branch table of plain `routes list` stays live.
