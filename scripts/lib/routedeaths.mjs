// Finish rate and deaths per catalogue route (BL25 AC7; pure: the `routes deaths` command feeds it).
import { followsRoute } from './routetree.mjs';
import { deathsByRegion } from './timeline.mjs';

// routes: catalogueRoutes output; runs: finished runs [{ name, units: [key] }]; attempts: [{ name, units: [key], cause,
// killer, endSector, endX, endY, deathX, deathY, endTic }]; regionAt(sector, x, y) -> region id | null.
// A run counts on a route it follows exactly; an attempt on every route its units so far match (an attempt with no units
// on none). -> one row per route with units, in input order:
// { id, name, finished, attempts, finishRate, deaths, resets, topRegion, topRegionDeaths, topKiller, topKillerN }
export function routeDeaths(routes, runs, attempts, regionAt) {
  const asUnits = u => u.map(key => ({ key }));
  return routes.filter(r => !r.noUnits).map(route => {
    const finished = runs.filter(r => followsRoute(asUnits(r.units), route.units).match).length;
    const mine = attempts.filter(a => a.units.length && followsRoute(asUnits(a.units), route.units, { attempt: true }).match);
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
