// Attempts on the route (user, 2026-12-05). An attempt (or a finished run) maps onto the map's declared fights
// (fights.json, in route order) by its milestones and region visits: the fights it got through, the fight it ended in
// (death or reset) with how far in it got, and whether it went off the route. Pure: data in, data out.

// One attempt. ms: its route milestones ([{ id, tic }], fights.mjs routeMilestones); fights: in route order
// ({ id, from, to, startAt?, endAt? }); visits: its region visits ([{ region, enter }]); kills: kill tics; end: its
// last tic; cause: 'death' | 'reset' | 'exit'.
// A fight starts at its 'from' milestone (or the first entry into startAt after it) and is got through at its 'to'
// milestone (or the first entry into endAt after its 'from'); before 'to' is reached, regions are looked for up to the
// end of the attempt. Fights are taken in order until one is not got through: if it started, the attempt ended in it;
// if it never started, the attempt ended between fights (endedIn: that fight, as the one it was heading into).
// offRoute: a fight it did not get through never started while a later fight did.
// -> { completed: [{ id, start, end }], endedIn: { id, start, tics, kills, cause } | null, offRoute }
export function attemptProgress(ms, fights, { visits = [], kills = [], end, cause = null } = {}) {
  const at = new Map([['start', 0], ...(ms ?? []).map(m => [m.id, m.tic])]);
  const limit = f => at.get(f.to) ?? end + 1;
  const entry = (region, lo, hi) => visits.find(v => v.region === region && v.enter >= lo && v.enter < hi)?.enter ?? null;
  const startOf = f => {
    const a = at.get(f.from);
    if (a == null) return null;
    return f.startAt ? entry(f.startAt, a, limit(f)) : a;
  };
  const endOf = f => {
    const a = at.get(f.from);
    if (a == null) return null;
    return f.endAt ? entry(f.endAt, a, limit(f)) : at.get(f.to) ?? null;
  };
  const completed = [];
  for (let i = 0; i < fights.length; i++) {
    const f = fights[i], s = startOf(f), e = endOf(f);
    if (s != null && e != null && s < e) { completed.push({ id: f.id, start: s, end: e }); continue; }
    const offRoute = fights.slice(i + 1).some(g => startOf(g) != null);
    if (s == null) {
      const prev = completed.at(-1)?.end ?? 0;
      return { completed, endedIn: { id: f.id, start: prev, tics: Math.max(0, end - prev),
        kills: kills.filter(t => t >= prev && t <= end).length, cause }, offRoute };
    }
    return { completed, endedIn: { id: f.id, start: s, tics: Math.max(0, end - s), kills: kills.filter(t => t >= s && t <= end).length, cause },
      offRoute };
  }
  return { completed, endedIn: null, offRoute: false };
}

const median = xs => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };

// Per fight over many attempts and runs (attemptProgress results; off-route ones are left out): entered (got through
// or ended there), through, died / reset there, best and median tics of those got through.
// -> [{ id, entered, through, died, reset, best, median }]
export function fightFunnel(fights, progress) {
  const on = progress.filter(p => !p.offRoute);
  return fights.map(f => {
    const spans = on.flatMap(p => p.completed.filter(c => c.id === f.id).map(c => c.end - c.start));
    const ended = on.filter(p => p.endedIn?.id === f.id);
    return { id: f.id, entered: spans.length + ended.length, through: spans.length,
      died: ended.filter(p => p.endedIn.cause === 'death').length, reset: ended.filter(p => p.endedIn.cause === 'reset').length,
      best: spans.length ? Math.min(...spans) : null, median: median(spans) };
  });
}

// The route an attempt or run fits (routes: routesOf; progressFor(route) -> attemptProgress): on route before off
// route, then the most fights got through, then the earlier route. -> { route, progress }
export function bestRoute(routes, progressFor) {
  let best = null;
  for (const route of routes) {
    const progress = progressFor(route);
    const better = !best || (best.progress.offRoute && !progress.offRoute)
      || (best.progress.offRoute === progress.offRoute && progress.completed.length > best.progress.completed.length);
    if (better) best = { route, progress };
  }
  return best;
}
