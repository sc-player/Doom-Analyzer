# BL28 AC2 test plan: stored unit names win and survive rebuilds

Decision: `buildCatalogue` reads `doc.unitNames` itself and passes `{ milestoneName, unitNames: doc.unitNames }` to `autoNames`.
`milestoneName` stays the caller's (no default to `doc.milestones`). `scripts/query.mjs` needs no change (it already hands in
the whole `before` doc; `unitNames` rides inside it).

## Cases

Unit, new `describe('buildCatalogue unit names (BL28 AC2)')` at the end of `test/unit/routecatalogue.test.mjs`.
Shared setup: one group `[{ cat: 'm', runs }]` with a finished run `['tag:3', J]` (J = `'exit+line:12+tag:4'`, one unit key
with tic/end) and an attempt run `['tag:3','tag:4']` (death), so there are two routes of cat `m`; `doc0 = { routes: [] }` plus the
named fields below.

| test | setup | action | assertion |
|------|-------|--------|-----------|
| stored unitNames name a route with a joined unit | doc `unitNames: { 'tag:3': 'door', [J]: 'lift and exit' }` plus `tag:4: 'lift'`; no milestoneName option | buildCatalogue | every route has `autoName: true` and a name that is a non-empty string; no name contains `tag:` or `exit+line`; the finished route's name includes 'lift and exit' or is a label-built name (assert via `autoNames` expectation: equal to `autoNames(catalogueRoutes(result.doc)..., {unitNames})` for the same ids) |
| a single finished route with a joined unit is named "to exit" | one run only `['tag:3', J]`, unitNames for both | buildCatalogue | `routes[0].name === 'to exit'`, `autoName === true` (fails today: joined key unnamed, no name) |
| unitNames beats milestones | doc `milestones: { [J]: 'old label' }`, `unitNames: {...}` naming J 'new label'; caller passes `milestoneName: k => doc.milestones[k]` | buildCatalogue with two routes whose name uses the J label (second route unfinished prefix-different, e.g. attempt `['tag:3','tag:4']` named `adds`/`stops` form) | the generated name that contains the J label contains 'new label' and never 'old label' |
| output keeps unitNames and milestones unchanged | doc with both, plus extra unknown field | buildCatalogue | `JSON.stringify(result.doc.unitNames) === JSON.stringify(doc.unitNames)`, same for `milestones` (and key order of the doc's other top-level fields kept); the input doc is deep-equal to its structuredClone |
| typed names are untouched | stored route typed `name: 'my route'` (no autoName) matching a built route, unitNames present | buildCatalogue | that route's `name` is still 'my route' and `autoName` is undefined; other route gets an auto name |
| a second build changes nothing | take `r1 = buildCatalogue(doc,...)`; `r2 = buildCatalogue(r1.doc, same groups, same opts)` | | `JSON.stringify(r2.doc) === JSON.stringify(r1.doc)`; every `categories[i].changed` is `[]`, `added` `[]`, `removed` `[]` |
| a route with a unit missing from unitNames and milestones stays unnamed | unitNames lacks `tag:4` | buildCatalogue | the route holding `tag:4` has no `name`; the all-named route does (guards AC1 behaviour end to end) |

Unit, extend `test/unit/query-routes-build.test.mjs` (spawned CLI, sandbox fixture, still unit tier):

| test | setup | action | assertion |
|------|-------|--------|-----------|
| routes build names a route with a joined key from unitNames in fights.json | `setup(t, { user: true, others: false, fights: { map: MAP, fights: [], unitNames: UNIT_NAMES, routes: [] } })`: no `milestones` at all | `s.q('routes','build')` | status 0; the one route (units REC contains `exit+line:12+tag:4`) is `name: 'to exit'`, `autoName: true`; `d.unitNames` deep-equals UNIT_NAMES |
| with every owner, unitNames alone name all routes | same fights, `others: true` | build | 3 `m` routes, all `autoName`, unique names, none contains `tag:` or `exit+line` |
| a second routes build with unitNames says unchanged | as above | build twice | bytes identical; second stdout matches `/unchanged \(1 route\)/`, no `wrote` |

## Files
- extend `C:/Users/phili/source/repos/doom-run-analyzer/test/unit/routecatalogue.test.mjs` (local `U(key, tic)` unit builder
  `{ key, tic, end: tic }`; no new helper file)
- extend `C:/Users/phili/source/repos/doom-run-analyzer/test/unit/query-routes-build.test.mjs` (reuse `setup`, `UNIT_NAMES`, `MAP`)

## Expected RED
- stored unitNames / "to exit" / second-build-with-names / CLI tests: `buildCatalogue` does not pass `unitNames`, and with no
  `milestoneName` a joined key is unnamed, so the route has no `name` (assertion: expected 'to exit', got undefined).
- unitNames beats milestones: name contains 'old label' (milestoneName is the only source today).
- unitNames/milestones kept byte-identical, typed names untouched, input not mutated: likely already GREEN (spread keeps
  fields). They are guard tests; acceptable, but note they pass now. The typed-name case is made RED by also asserting the other
  route gets an auto name (undefined today).
- unnamed-unit test: the route holding `tag:4` unnamed passes today; the same test also asserts the all-named route has a name,
  which fails today (RED via that assertion).
- Idempotence test: RED via its first assertion only if names expected; assert `r1` routes carry names first so it fails today.

## Interfaces assumed
- `buildCatalogue(doc, groups, { milestoneName? })` reads `doc.unitNames` (object key -> non-empty string); returns
  `{ doc, categories }` unchanged in shape.
- `autoNames(routes, { milestoneName, unitNames })` (exists, AC1).
- CLI: `query.mjs <map> routes build`, no new flags; `fights.json` field `unitNames`.
