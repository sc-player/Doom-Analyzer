# AC9 code plan
- `scripts/query.mjs` `routes list`: after the no-PB check, when `catalogueRoutes(readFights(dir), o.cat)` is empty print the exact build-hint note (category name from `CATEGORIES`), exit 0, nothing written; `--json` is `{ note, routes: [], branches: [], none: [], noUnits: [] }`, `--csv` prints the text.
- `--owner p`: `onlyFollowed` in `listRoutes` lists only routes with a run or attempt of p's rows (AC8 code).
