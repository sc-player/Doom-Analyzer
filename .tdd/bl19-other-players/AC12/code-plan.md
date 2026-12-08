# AC12 code plan: matching a run to the user's routes (pure)

Test plan: `AC12/test-plan.md`. RED: 13 tests in `test/unit/routetree.test.mjs`, describe `matchRoutes (BL19 AC12)`
(line ~124). Each fails with `matchRoutes is not a function`.

## Changes

### `scripts/lib/routetree.mjs`: new export `matchRoutes(routes, units)`

Append at the end of the file (after `routeTree`, line ~111). Do not change `routeTree` and do not touch its
inner `matches` helper (line ~92, a prefix test on attempts; a different rule).

```js
// BL19 AC12: each route against one run's unit keys. A route matches when its keys are the run's, in the same order and
// count, compared as whole strings. A route that does not match reports its first differing index, the route's unit
// there and the run's (null past that list's end). Returns { routes (input order), none (no route matches) }; pure.
export function matchRoutes(routes, units) {
  const entries = routes.map(route => {
    const want = route.units;
    let at = null;
    for (let i = 0; i < Math.max(want.length, units.length); i++) {
      if (want[i] !== units[i]) { at = i; break; }
    }
    if (at === null) return { route, match: true, at: null, routeUnit: null, runUnit: null };
    return { route, match: false, at, routeUnit: want[at] ?? null, runUnit: units[at] ?? null };
  });
  return { routes: entries, none: !entries.some(e => e.match) };
}
```

Notes on the logic:
- The loop runs to the longer of the two lists, so a run shorter or longer than the route gives a difference at the
  first index past the shorter end (`want[i]` or `units[i]` is `undefined`, which is `!==` the string on the other side).
  Both undefined never happens because `i` stays below the longer length.
- `===`/`!==` is exact string comparison, so `a+b` != `a` and `A` != `a`.
- `route` is the input object (by reference, as the test `e.route === routes[i]` requires). `units` and the route's
  `units` are only read, so no input is mutated.
- An empty route list gives `routes: []`, `none: true`.
- `none` is computed from `entries`, so it is true when no entry matches (including the empty list).

## Minimal

- One export. Not in this AC: the `routes --match` option in `query.mjs` (AC14), any use of `matchRoutes` from
  `query.mjs` or `routeTree`, any change to route building, to the sort, or to `branches`.
- No new helper. The name `matches` stays reserved for routeTree's internal prefix test.

## RED tests turned green

All 13 tests in the describe:
- exact sequence match (at null, routeUnit/runUnit null, none false);
- middle difference (at 1, 'b', 'x'); stops short (at 1, 'b', null); past the end (at 1, null, 'b');
  first unit (at 0); empty run vs empty route (match) and vs `['a']` (at 0, 'a', null);
- whole-string keys (`a+b` vs `a`, `A` vs `a`) at 0;
- no route matches: none true, each route's own first difference;
- one matching route: none false, the other still reports its difference;
- route order and object identity kept; empty route list gives none true;
- inputs not mutated (structuredClone before and after);
- a route from `routeTree` with units `a`,`b` matches the run `['a','b']`.

## Guards (GREEN before and after)

- The 8 existing `routeTree` tests (additive change only; `routeTree` untouched).

## Risks

- Name clash: `matchRoutes` is a new top-level name; `routetree.mjs` exports only `mergeUnits` and `routeTree` today.
  `query.mjs` imports only `routeTree`, so nothing else changes.
- Input shape: `route.units` must be an array of strings. `routeTree` gives exactly that. A route without `units`
  throws on `want.length`; no caller passes such a route yet, so no guard is added.
- Reusing `matches` (prefix test) would be wrong: it accepts a run that stops short. The plan does not reuse it.

## Order

1. Append `matchRoutes` to `scripts/lib/routetree.mjs`.
2. `node --test test/unit/routetree.test.mjs`: expect 13 new tests and the 8 existing ones to pass.
3. `npm test`.

## Choices for the user

- Return shape: the plan returns `{ routes, none }` with `route` as the input object, as the test plan assumes. The
  alternative is a bare array with a separate `none`. AC14's output follows whichever is chosen, so the choice should
  be made now.
- `at` is `null` on a match (the test fixes this).
