# AC1 code plan: route id

- New `scripts/lib/routecatalogue.mjs` (pure, ESM), exporting `routeId(cat, units)`.
- id = sha1 (node:crypto) of `JSON.stringify([cat, units])`, hex, first 8 characters.
- JSON encoding keeps category/unit boundaries unambiguous; no state, no input mutation.
