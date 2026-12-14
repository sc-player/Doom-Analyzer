// Finish rate and deaths per catalogue route (BL25 AC7; pure: the `routes deaths` command feeds it).
import { followsRoute, attemptsByRoute } from './routetree.mjs';
import { deathsByRegion } from './timeline.mjs';

// routes: catalogueRoutes output; runs: finished runs [{ name, units: [key] }]; attempts: [{ name, units: [key], cause,
// killer, endSector, endX, endY, deathX, deathY, endTic }]; regionAt(sector, x, y) -> region id | null.
// A run counts on a route it follows exactly; an attempt on every route its units so far match (an attempt with no units
// on none). -> one row per route with units, in input order:
// { id, name, finished, attempts, finishRate, deaths, resets, topRegion, topRegionDeaths, topKiller, topKillerN }
export function routeDeaths(routes, runs, attempts, regionAt) {
  const asUnits = u => u.map(key => ({ key }));
  const on = attemptsByRoute(routes, attempts.map(a => ({ name: a.name, units: asUnits(a.units) })));
  return routes.filter(r => !r.noUnits).map(route => {
    const finished = runs.filter(r => followsRoute(asUnits(r.units), route.units).match).length;
    const names = new Set(on.byRoute.get(route.id));
    const mine = attempts.filter(a => names.has(a.name));
    const deaths = mine.filter(a => a.cause === 'death').length;
    let topRegion = null, topRegionDeaths = 0;
    const killers = new Map();
    for (const row of deathsByRegion(mine, regionAt)) {
      if (row.deaths > topRegionDeaths) { topRegion = row.region; topRegionDeaths = row.deaths; }
      for (const k of row.killers) killers.set(k.killer, (killers.get(k.killer) ?? 0) + k.n);
    }
    const top = [...killers].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
    const total = finished + mine.length;
    return { id: route.id, name: route.name, finished, attempts: mine.length, finishRate: total ? finished / total : null,
      deaths, resets: mine.length - deaths, topRegion, topRegionDeaths, topKiller: top ? top[0] : null, topKillerN: top ? top[1] : 0 };
  });
}

// BL24 AC5: the total over the given routes, each run and attempt once however many routes it is on. A finished run counts if
// it follows at least one route, an attempt if it is on at least one. -> { finished, attempts, finishRate, deaths, resets }
export function routeDeathsTotal(routes, runs, attempts) {
  const usable = routes.filter(r => !r.noUnits);
  const asUnits = u => u.map(key => ({ key }));
  const finished = runs.filter(r => usable.some(route => followsRoute(asUnits(r.units), route.units).match)).length;
  const on = attemptsByRoute(usable, attempts.map(a => ({ name: a.name, units: asUnits(a.units) })));
  const names = new Set([...on.byRoute.values()].flat());
  const mine = attempts.filter(a => names.has(a.name));
  const deaths = mine.filter(a => a.cause === 'death').length;
  const all = finished + mine.length;
  return { finished, attempts: mine.length, finishRate: all ? finished / all : null, deaths, resets: mine.length - deaths };
}
