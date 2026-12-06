// Route tree (user, 2026-12-05: attempts are runs that end at a death; how many routes are there, which collapse). Pure.
// Every run, finished or not, is its order of milestone units (milestoneUnits keys: milestones under 2 s apart are one
// unit). The finished runs' orders are the routes; the tree shows where runs split, attempts included.

// runs: [{ name, end: 'exit' | 'death' | 'reset', units: [{ key, tic }] }] (units in order; tic: when it was reached)
// -> { routes: [{ units: [key], runs: [names], best, attempts: [names] }]   finished orders, fastest best first; an
//        attempt is on a route when the furthest unit it reached lies on that route and no other
//      branches: [{ after: [key], reached, endedHere, sides: [{ key, reached, finished, endedHere, best, route }] }]
//        every point where runs split (sides in the order first seen; route: some finished run went that way)
//      shared: [names]     attempts that ended before the routes part (or reached nothing)
//      offRoute: [names] } attempts that left every route
export function routeTree(input) {
  // the same route split differently: consecutive units whose milestones together make a unit some finished run has are
  // merged into it (unit keys are milestone ids joined with '+'), so a run that reached two milestones a bit over 2 s
  // apart is on the route of a run that had them as one unit
  const known = new Set(input.filter(r => r.end === 'exit').flatMap(r => r.units.map(u => u.key)).filter(k => k.includes('+')));
  const merge = units => {
    const out = [];
    for (let i = 0; i < units.length;) {
      let j = i, key = units[i].key;
      for (let k = i + 1; k < units.length; k++) {
        const union = units.slice(i, k + 1).flatMap(u => u.key.split('+')).sort().join('+');
        if (known.has(union)) { j = k; key = union; }
      }
      out.push({ key, tic: units[i].tic });
      i = j + 1;
    }
    return out;
  };
  const runs = input.map(r => ({ ...r, units: merge(r.units) }));
  const node = () => ({ children: new Map(), reached: 0, finished: 0, endedHere: 0, best: Infinity, routes: new Set() });
  const root = node();
  const finished = runs.filter(r => r.end === 'exit');
  // routes: distinct finished orders
  const routes = new Map();
  for (const r of finished) {
    const key = r.units.map(u => u.key).join('\u0001');
    if (!routes.has(key)) routes.set(key, { units: r.units.map(u => u.key), runs: [], best: Infinity, attempts: [] });
    const g = routes.get(key);
    g.runs.push(r.name);
    g.best = Math.min(g.best, r.units.at(-1)?.tic ?? 0);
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
      n.best = Math.min(n.best, u.tic);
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
  const shared = [], offRoute = [];
  for (const r of runs) {
    if (r.end === 'exit') continue;
    const n = deepest.get(r.name);
    if (n === root || n.routes.size > 1) shared.push(r.name);
    else if (n.routes.size === 1) routeList[[...n.routes][0]].attempts.push(r.name);
    else offRoute.push(r.name);
  }
  const branches = [];
  const walk = (n, after) => {
    if (n.children.size > 1) {
      branches.push({ after, reached: n.reached, endedHere: n.endedHere,
        sides: [...n.children].map(([key, c]) => ({ key, reached: c.reached, finished: c.finished, endedHere: c.endedHere,
          best: c.best, route: c.routes.size > 0 })) });
    }
    for (const [key, c] of n.children) walk(c, [...after, key]);
  };
  walk(root, []);
  return { routes: routeList.sort((a, b) => a.best - b.best), branches, shared, offRoute };
}
