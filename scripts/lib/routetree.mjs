// Route tree (user, 2026-12-05: attempts are runs that end at a death; how many routes are there, which collapse). Pure.
// Every run, finished or not, is its order of milestone units (milestoneUnits keys: milestones under 2 s apart are one
// unit). Routes come from attempts as well (user, 2026-12-06): every finished order is a route, and so is every place
// attempts went that no other run continued past (an attempts-only route, as far as its attempts got).

// runs: [{ name, end: 'exit' | 'death' | 'reset', units: [{ key, tic }] }] (units in order; tic: when it was reached)
// -> { routes: [{ units: [key], finished, runs: [names], best, furthest, attempts: [names] }]   finished routes fastest
//        first (best: the exit tic), then attempts-only routes, most attempts first (best null; furthest: the fastest tic
//        to their last unit, furthestRun: the attempt that got there). An attempt is on a route when every unit it completed matches that route in order (user,
//        2026-12-06: the stretch it died in does not count against it): on every finished route it matches (before
//        routes part that is several), else on the attempts-only routes it matches
//      branches: [{ after: [key], reached, endedHere, sides: [{ key, reached, finished, endedHere, best, route }] }]
//        every point where runs split (sides in the order first seen; route: some finished run went that way)
//      none: [names] }   early resets: attempts that completed no unit, or only a first unit no route has
// Consecutive units whose milestones together make a known unit (a key with '+') are merged into it: the same route
// split differently (two milestones a bit over 2 s apart in one run, under in another). units: [{ key, tic }]
export function mergeUnits(units, known) {
  const out = [];
  for (let i = 0; i < units.length;) {
    let j = i, key = units[i].key;
    for (let k = i + 1; k < units.length; k++) {
      const union = units.slice(i, k + 1).flatMap(u => u.key.split('+')).sort().join('+');
      if (known.has(union)) { j = k; key = union; }
    }
    out.push({ ...units[i], key, end: units[j].end ?? units[j].tic });
    i = j + 1;
  }
  return out;
}

// The same route split differently, the other way (BL23 AC15): a run's unit whose milestones together are the milestones of
// several consecutive route units (the run did them under 2 s apart, the route's run did not) counts as those units. Only
// when the route has them at that place; other units pass through. Pure.
export function splitUnits(units, routeUnits) {
  const out = [];
  let at = 0;
  for (const u of units) {
    const ids = u.key.split('+').sort().join('+');
    let take = 0;
    if (routeUnits[at] !== u.key && u.key.includes('+')) {
      for (let n = 2; n <= routeUnits.length - at; n++) {
        const union = routeUnits.slice(at, at + n).flatMap(k => k.split('+')).sort().join('+');
        if (union === ids) { take = n; break; }
      }
    }
    if (take) { for (const key of routeUnits.slice(at, at + take)) out.push({ ...u, key }); at += take; } else { out.push(u); at++; }
  }
  return out;
}

export function routeTree(input) {
  // the same route split differently: consecutive units whose milestones together make a unit some finished run has are
  // merged into it (unit keys are milestone ids joined with '+'), so a run that reached two milestones a bit over 2 s
  // apart is on the route of a run that had them as one unit
  const known = new Set(input.filter(r => r.end === 'exit').flatMap(r => r.units.map(u => u.key)).filter(k => k.includes('+')));
  const runs = input.map(r => ({ ...r, units: mergeUnits(r.units, known) }));
  const node = () => ({ children: new Map(), reached: 0, finished: 0, endedHere: 0, best: Infinity, bestRun: null, routes: new Set() });
  const root = node();
  const finished = runs.filter(r => r.end === 'exit');
  // routes: distinct finished orders
  const routes = new Map();
  for (const r of finished) {
    const key = r.units.map(u => u.key).join('\u0001');
    if (!routes.has(key)) routes.set(key, { units: r.units.map(u => u.key), finished: true, runs: [], best: Infinity, furthest: Infinity, attempts: [] });
    const g = routes.get(key);
    g.runs.push(r.name);
    g.best = Math.min(g.best, r.units.at(-1)?.tic ?? 0);
    g.furthest = g.best;
  }
  const routeList = [...routes.values()];
  // the tree: every run walks its units
  const deepest = new Map();
  for (const r of runs) {
    let n = root;
    n.reached++;
    if (r.end === 'exit') n.finished++;
    for (const u of r.units) {
      if (!n.children.has(u.key)) n.children.set(u.key, node());
      n = n.children.get(u.key);
      n.reached++;
      if (r.end === 'exit') n.finished++;
      if (u.tic < n.best) { n.best = u.tic; n.bestRun = r.name; }
    }
    if (r.end !== 'exit') n.endedHere++;
    deepest.set(r.name, n);
  }
  // which routes pass through each node
  routeList.forEach((g, i) => {
    let n = root;
    n.routes.add(i);
    for (const k of g.units) { n = n.children.get(k); n.routes.add(i); }
  });
  // attempts-only routes: every leaf no finished route reaches
  const leaves = (n, path) => {
    if (n.routes.size) { for (const [key, c] of n.children) leaves(c, [...path, key]); return; }
    // one that never got past its first milestone is no route (user, 2026-12-06): its attempts are early resets
    if (!n.children.size) { if (path.length > 1) routeList.push({ units: path, finished: false, runs: [], best: null, furthest: n.best, furthestRun: n.bestRun, attempts: [] }); return; }
    for (const [key, c] of n.children) leaves(c, [...path, key]);
  };
  leaves(root, []);
  routeList.forEach((g, i) => {
    if (g.finished) return;
    let n = root;
    n.routes.add(i);
    for (const k of g.units) { n = n.children.get(k); n.routes.add(i); }
  });
  const none = [];
  for (const r of runs) {
    if (r.end === 'exit') continue;
    if (!r.units.length) { none.push(r.name); continue; }
    const keys = r.units.map(u => u.key);
    const matches = g => keys.length <= g.units.length && keys.every((k, i) => g.units[i] === k);
    const finishedOnes = routeList.filter(g => g.finished && matches(g));
    const on = finishedOnes.length ? finishedOnes : routeList.filter(g => !g.finished && matches(g));
    if (!on.length) none.push(r.name);
    for (const g of on) g.attempts.push(r.name);
  }
  const branches = [];
  const walk = (n, after) => {
    if (n.children.size > 1) {
      branches.push({ after, reached: n.reached, endedHere: n.endedHere,
        sides: [...n.children].map(([key, c]) => ({ key, reached: c.reached, finished: c.finished, endedHere: c.endedHere,
          best: c.best, route: [...c.routes].some(i => routeList[i].finished) })) });
    }
    for (const [key, c] of n.children) walk(c, [...after, key]);
  };
  walk(root, []);
  const order = (a, b) => (a.finished !== b.finished ? (a.finished ? -1 : 1)
    : a.finished ? a.best - b.best : b.attempts.length - a.attempts.length || b.units.length - a.units.length);
  return { routes: routeList.sort(order), branches, none };
}

// BL19 AC12: each route against one run's unit keys. A route matches when its keys are the run's, in the same order and
// count, compared as whole strings. A route that does not match reports its first differing index, the route's unit
// there and the run's (null past that list's end). Returns { routes (input order), none (no route matches) }; pure.
// BL23 AC10: with { prefix: true } (an attempt) a run whose units are a prefix of the route's (or equal) matches too.
export function matchRoutes(routes, units, { prefix = false } = {}) {
  const entries = routes.map(route => {
    const want = route.units;
    let at = null;
    const upTo = prefix && units.length > 0 && units.length <= want.length ? units.length : Math.max(want.length, units.length);
    for (let i = 0; i < upTo; i++) {
      if (want[i] !== units[i]) { at = i; break; }
    }
    if (at === null) return { route, match: true, at: null, routeUnit: null, runUnit: null };
    return { route, match: false, at, routeUnit: want[at] ?? null, runUnit: units[at] ?? null };
  });
  return { routes: entries, none: !entries.some(e => e.match) };
}

// BL23 AC12: does a run follow one route? units: [{ key }] (the run's complete units); the run's units are merged where the
// route joins them (as fightData does). A finished run needs the route's units exactly, an attempt a prefix of them.
// -> a matchRoutes entry { route, match, at, routeUnit, runUnit }
export function followsRoute(units, routeUnits, { attempt = false } = {}) {
  const known = new Set(routeUnits.filter(k => k.includes('+')));
  const keys = splitUnits(mergeUnits(units, known), routeUnits).map(u => u.key);
  return matchRoutes([{ units: routeUnits }], keys, { prefix: attempt }).routes[0];
}

// BL24 AC4: the one attempt-counting rule. An attempt is on every route its completed units are a prefix of (or equal), by
// followsRoute; on none when it has no units or matches no route. routes: [{ id, units: [key], noUnits? }]; attempts:
// [{ name, units: [{ key }] }]. -> { byRoute: Map<id, [names]> (no entry for a noUnits route), none: [names] }, input order. Pure.
export function attemptsByRoute(routes, attempts) {
  const usable = routes.filter(r => !r.noUnits);
  const byRoute = new Map(usable.map(r => [r.id, []]));
  const none = [];
  for (const a of attempts) {
    let on = false;
    if (a.units.length) {
      for (const r of usable) {
        if (followsRoute(a.units, r.units, { attempt: true }).match) { byRoute.get(r.id).push(a.name); on = true; }
      }
    }
    if (!on) none.push(a.name);
  }
  return { byRoute, none };
}
