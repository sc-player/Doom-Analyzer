# AC11 code plan
- `scripts/lib/fights.mjs`: pure `limitToRoute(doc, routeId)`: the doc with that route and the catalogue fights it uses.
- `scripts/query.mjs`: one `routeScope(doc)` helper used by `stats attempts` and `stats fights --build/--describe`: without `--route` the category's routes (failure when none); with `--route` `pickRoute(catalogueRoutes(doc), R)` over all categories, then `limitToRoute`; errors through `fail`.
- `--build --route` skips the owner intersection (`owns = doc.routes`). The usage error now needs `--route` without `--build`.
