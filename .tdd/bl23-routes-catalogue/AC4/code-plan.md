# AC4 code plan: catalogueRoutes(doc, cat)

- `scripts/lib/routecatalogue.mjs`: add pure `catalogueRoutes(doc, cat)` and a private `isExitUnit(key)` (a `+` part equal to `exit`).
- Select by `(stored.cat ?? '') === cat` (all when cat is undefined), keep file order, copy stored keys (structuredClone),
  then set cat, units, finished, furthest, owners, fights, hasName, name; `noUnits: true` only when units is not an array.
- Stored finished/furthest/owners win; else derived. mergeRoutes needs no change (it does not derive the exit rule).
