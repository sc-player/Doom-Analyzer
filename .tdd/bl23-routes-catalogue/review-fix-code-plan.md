# BL23 review fix: code plan
1. scripts/query.mjs `stats fights --build|--describe`: after routeScope, drop routes without a `units` array (like followedRoutes), so followed/fits/routeKeys never see them.
2. scripts/lib/routecatalogue.mjs: a stored route with no `cat` is UV Max: `?? 'm'` in mergeRoutes (key, auth check), catalogueRoutes, buildCatalogue (catOf, route count). buildRoutes keeps its '' default for an explicit UV Speed build; no cat key is added to a merged route.
3. Checked scripts/ for other `cat ?? ''` uses: none left (category.mjs and query.mjs already use 'm').
