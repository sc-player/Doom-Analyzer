// Fight data (user, 2026-12-06): the data analysis reads, generated from the runs and the map's fights.json; not analysis
// itself. A route is an ordered list of milestones and fights. Each milestone and fight is a catalogue entry with totals
// over every run and attempt (an attempt counts once), and each (route, item) instance has the data of the runs on that
// route: an attempt is on every route its completed milestone units match in order (the stretch it ended in does not
// count against it), finished routes first. Pure: runs in, data out.
import { attemptProgress } from './attempts.mjs';
import { routesOf } from './fights.mjs';
import { mergeUnits, attemptsByRoute } from './routetree.mjs';

// The player's state at any tic from a trace (event log or detail trace): the last row at or before the tic gives health,
// armor, the weapon in hand (slot) and ammo; weapons owned: fist and pistol plus every got:<weapon> milestone before it.
// text: trace CSV; ms: routeMilestones. -> tic => { health, armor, weapon, ammo: { clip, shell, misl, cell }, weapons } | null
// Kept compactly (BR10): a row that repeats the state before it is dropped, and the rest are 32-bit columns (a missing value is
// NONE), so thousands of attempts' states fit in memory together.
export function stateFromTrace(text, ms = []) {
  const lines = String(text).split(/\r?\n/).filter(Boolean);
  const head = (lines.shift() ?? '').split(',');
  const col = k => head.indexOf(k);
  const c = { tic: col('tic'), health: col('health'), armor: col('armor'), weapon: col('weapon'),
    clip: col('ammo_clip'), shell: col('ammo_shell'), misl: col('ammo_misl'), cell: col('ammo_cell') };
  const NONE = -2147483648, KEYS = ['health', 'armor', 'weapon', 'clip', 'shell', 'misl', 'cell'];
  const cols = [c.health, c.armor, c.weapon, c.clip, c.shell, c.misl, c.cell];
  const tics = [], vals = KEYS.map(() => []);
  let last = null;
  for (const l of lines) {
    const f = l.split(',');
    const num = i => (i < 0 || f[i] === '' || f[i] == null ? NONE : Number(f[i]));
    if (num(c.health) === NONE) continue;
    const v = cols.map(num);
    if (last && v.every((x, k) => x === last[k])) continue;
    last = v;
    tics.push(num(c.tic)); v.forEach((x, k) => vals[k].push(x));
  }
  const T = Int32Array.from(tics), V = vals.map(a => Int32Array.from(a));
  const at = i => { const g = k => (V[k][i] === NONE ? null : V[k][i]);
    return { health: g(0), armor: g(1), weapon: g(2), ammo: { clip: g(3), shell: g(4), misl: g(5), cell: g(6) } }; };
  const got = ms.filter(m => m.id.startsWith('got:')).map(m => ({ tic: m.tic, weapon: m.id.slice(4) }));
  return tic => {
    let lo = 0, hi = T.length - 1, found = -1;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (T[mid] <= tic) { found = mid; lo = mid + 1; } else hi = mid - 1; }
    if (found < 0) return null;
    return { ...at(found), weapons: ['fist', 'pistol', ...got.filter(g => g.tic <= tic).map(g => g.weapon)] };
  };
}

const median = xs => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };
const isFinished = route => route.units.at(-1)?.split('+').includes('exit') ?? false;

// runs: [{ name, kind: 'run' | 'attempt', end: 'exit' | 'death' | 'reset', endTic, ms: [{ id, tic }] (routeMilestones),
//   units: [{ key, tic, end }] (milestone units; an attempt's possibly incomplete last unit already left out),
//   visits: [{ region, enter }], kills: [{ tic, id, thing }], stateAt(tic) -> { health, armor, weapon, ammo, weapons } }]
// doc: fights.json (routes with units: their milestone-unit keys in order)
// -> { summary, milestones, fights, routes, attempts }
export function fightData({ doc, runs }) {
  const routes = routesOf(doc).map((r, i) => ({ ...r, units: doc.routes?.[i]?.units ?? [] }));
  // which routes each run is on
  const attemptRoutes = attemptsByRoute(routes, runs.filter(r => r.kind !== 'run').map(r => ({ name: r.name, units: r.units })));
  const matched = runs.map(r => {
    let on;   // an attempt with no completed unit is on no route (BL27): attemptsByRoute puts it on none
    if (r.kind === 'run') {
      // a run is on the routes whose units it has exactly; only when there are none, units are joined where the run or
      // the route in question joined them (milestones just over or under 2 s apart), never by another route's joins (R10)
      const keys = r.units.map(u => u.key);
      const same = (x, y) => x.length === y.length && x.every((k, i) => k === y[i]);
      const joins = ks => new Set(ks.filter(k => k.includes('+')));
      const joinedBy = (ks, js) => mergeUnits(ks.map(key => ({ key })), js).map(u => u.key);
      const fits = g => same(joinedBy(keys, joins(g.units)), g.units) || same(joinedBy(g.units, joins(keys)), keys);
      const pick = test => { const fin = routes.filter(g => isFinished(g) && test(g)); return fin.length ? fin : routes.filter(g => !isFinished(g) && test(g)); };
      const exact = pick(g => same(keys, g.units));
      on = exact.length ? exact : pick(fits);
    } else on = routes.filter(g => attemptRoutes.byRoute.get(g.id)?.includes(r.name));
    const kills = r.kills.map(k => k.tic);
    const progress = new Map(on.map(g => [g.id, attemptProgress(r.ms, g.fights, { visits: r.visits, kills, end: r.endTic,
      cause: r.end === 'exit' ? null : r.end })]));
    return { run: r, on, progress };
  });

  const endDetail = new Map();
  // per run: the fights it got through (by id, over its routes) and where it ended (one fight, or undecided between several)
  const records = matched.map(({ run, on, progress }) => {
    const through = new Map();
    for (const p of progress.values()) for (const c of p.completed) if (!through.has(c.id)) through.set(c.id, { fight: c.id, start: c.start, end: c.end });
    const ends = [...new Set([...progress.values()].map(p => p.endedIn?.id).filter(Boolean))].filter(id => !through.has(id));
    // the fight it ended in: when it entered it, its time and kills there (from the route progress that ended there)
    const detail = id => {
      const e = [...progress.values()].map(p => p.endedIn).find(x => x?.id === id);
      return e ? { start: e.start, tics: e.tics, kills: e.kills } : {};
    };
    endDetail.set(run.name, detail);
    let endedIn = null;
    if (run.kind === 'attempt' && on.length) {
      endedIn = ends.length === 1 ? { fight: ends[0], tic: run.endTic, cause: run.end, ...detail(ends[0]) }
        : ends.length ? { fight: null, undecided: ends, tic: run.endTic, cause: run.end }
          // every fight its routes know got through: it ended after the last milestone of an attempts-only route
          : { fight: null, pastRoute: true, tic: run.endTic, cause: run.end };
    }
    return { name: run.name, kind: run.kind, end: run.end, endTic: run.endTic, routes: on.map(g => g.id),
      through: [...through.values()].sort((a, b) => a.start - b.start), endedIn };
  });
  const byName = new Map(runs.map(r => [r.name, r]));

  // the regions a run was in over [s, e): the one it was in at s and every one entered before e
  const regionsIn = (r, s, e) => {
    const out = new Set();
    const at = r.visits.filter(v => v.enter <= s).at(-1);
    if (at) out.add(at.region);
    for (const v of r.visits) if (v.enter > s && v.enter < e) out.add(v.region);
    return out;
  };
  // an ending undecided by milestones (it died right after routes part): the regions it went through after its last
  // milestone, against the regions each candidate fight covers in the runs through it; a region every candidate has
  // tells nothing. The candidate with the most telling regions wins; a tie (or none) stays undecided
  const fightRegions = new Map();
  for (const rec of records) for (const c of rec.through) {
    if (!fightRegions.has(c.fight)) fightRegions.set(c.fight, new Set());
    for (const g of regionsIn(byName.get(rec.name), c.start, c.end)) fightRegions.get(c.fight).add(g);
  }
  for (const rec of records) {
    const cand = rec.endedIn?.undecided;
    if (!cand?.length) continue;
    const r = byName.get(rec.name);
    const from = Math.max(0, ...rec.through.map(c => c.end));
    const went = regionsIn(r, from, rec.endTic + 1);
    const sets = cand.map(id => fightRegions.get(id) ?? new Set());
    const telling = g => sets.some(x => x.has(g)) && !sets.every(x => x.has(g));
    const scores = sets.map(x => [...went].filter(g => telling(g) && x.has(g)).length);
    const top = Math.max(...scores);
    if (top > 0 && scores.filter(x => x === top).length === 1) {
      const fight = cand[scores.indexOf(top)];
      rec.endedIn = { fight, tic: rec.endTic, cause: rec.endedIn.cause, ...endDetail.get(rec.name)(fight), decidedBy: 'regions' };
    }
  }

  // kills in a span, as [{ id, thing }]
  const killsIn = (r, s, e) => r.kills.filter(k => k.tic >= s && k.tic < e);

  // the catalogue: every fight once
  const fights = (doc.fights ?? []).map(f => {
    const spans = records.flatMap(rec => rec.through.filter(c => c.fight === f.id).map(c => ({ run: rec.name, tics: c.end - c.start, ...c })));
    const ended = records.filter(rec => rec.endedIn?.fight === f.id);
    const undecided = records.filter(rec => rec.endedIn?.undecided?.includes(f.id)).length;
    const best = spans.reduce((b, x) => (!b || x.tics < b.tics ? x : b), null);
    const cast = new Map();
    for (const s of spans) for (const k of killsIn(byName.get(s.run), s.start, s.end)) {
      const c = cast.get(k.id) ?? { id: k.id, thing: k.thing, runs: 0 };
      c.runs++;
      cast.set(k.id, c);
    }
    return { id: f.id, name: f.name ?? f.id, from: f.from, to: f.to, ...(f.startAt ? { startAt: f.startAt } : {}), ...(f.endAt ? { endAt: f.endAt } : {}),
      routes: routes.filter(g => g.fights.some(x => x.id === f.id)).map(g => g.id),
      entered: spans.length + ended.length, through: spans.length,
      died: ended.filter(x => x.endedIn.cause === 'death').length, reset: ended.filter(x => x.endedIn.cause === 'reset').length, undecided,
      best: best?.tics ?? null, bestRun: best?.run ?? null, median: median(spans.map(s => s.tics)),
      kills: { median: median(spans.map(s => killsIn(byName.get(s.run), s.start, s.end).length)) },
      cast: [...cast.values()].sort((a, b) => b.runs - a.runs || a.id - b.id) };
  });

  // milestones on any route: reached by how many runs and attempts, and when
  const onRoute = new Set(routes.flatMap(g => g.units.flatMap(u => u.split('+'))));
  const msTimes = new Map();
  for (const r of runs) for (const m of r.ms) {
    if (!onRoute.has(m.id)) continue;
    if (!msTimes.has(m.id)) msTimes.set(m.id, []);
    msTimes.get(m.id).push({ run: r.name, tic: m.tic });
  }
  const msStats = list => {
    const best = list.reduce((b, x) => (!b || x.tic < b.tic ? x : b), null);
    return { reached: list.length, best: best?.tic ?? null, bestRun: best?.run ?? null, median: median(list.map(x => x.tic)) };
  };
  const milestones = [...msTimes].map(([id, list]) => ({ id, name: doc.milestones?.[id] ?? id, ...msStats(list) }));

  // routes: ordered milestone units and fights, each with the data of the runs on that route
  const routeData = routes.map(g => {
    const mine = matched.filter(m => m.on.includes(g));
    const items = [];
    const msItem = key => {
      const ids = key === 'start' ? ['start'] : key.split('+');
      const times = mine.flatMap(({ run }) => {
        if (key === 'start') return [{ run: run.name, tic: 0 }];
        const hit = run.ms.filter(m => ids.includes(m.id));
        return hit.length === ids.length ? [{ run: run.name, tic: Math.min(...hit.map(m => m.tic)) }] : [];
      });
      items.push({ kind: 'milestone', id: key, name: key.split('+').map(id => doc.milestones?.[id] ?? id).join(' + '), ...msStats(times) });
    };
    const fightItem = f => {
      const entries = mine.flatMap(({ run, progress }) => {
        const p = progress.get(g.id);
        const done = p.completed.find(c => c.id === f.id);
        if (done) return [{ run, start: done.start, end: done.end, through: true }];
        if (p.endedIn?.id === f.id) return [{ run, start: p.endedIn.start, end: null, through: false, cause: p.endedIn.cause }];
        return [];
      });
      const through = entries.filter(e => e.through);
      const best = through.reduce((b, x) => (!b || x.end - x.start < b.end - b.start ? x : b), null);
      const states = entries.map(e => e.run.stateAt(e.start)).filter(Boolean);
      const med = k => median(states.map(s => s[k]).filter(v => v != null));
      const stateIn = {
        best: best ? { run: best.run.name, ...best.run.stateAt(best.start) } : null,
        median: states.length ? { health: med('health'), armor: med('armor'),
          ammo: Object.fromEntries(['clip', 'shell', 'misl', 'cell'].map(a => [a, median(states.map(s => s.ammo?.[a]).filter(v => v != null))])) } : null,
      };
      items.push({ kind: 'fight', id: f.id, name: f.name ?? f.id, entered: entries.length, through: through.length,
        died: entries.filter(e => e.cause === 'death').length, reset: entries.filter(e => e.cause === 'reset').length,
        best: best ? best.end - best.start : null, bestRun: best?.run.name ?? null, median: median(through.map(e => e.end - e.start)),
        kills: { best: best ? killsIn(best.run, best.start, best.end).map(k => ({ id: k.id, thing: k.thing })) : [],
          median: median(through.map(e => killsIn(e.run, e.start, e.end).length)) },
        stateIn });
    };
    // a fight follows the unit holding its 'from' milestone; fights of one stretch keep the route's order
    const units = ['start', ...g.units];
    const unitOf = id => units.findIndex(u => (u === 'start' ? id === 'start' : u.split('+').includes(id)));
    units.forEach((u, i) => {
      msItem(u);
      for (const f of g.fights) if (unitOf(f.from) === i) fightItem(f);
    });
    return { id: g.id, name: g.name, reference: g.reference, finished: isFinished(g), units: g.units,
      runs: mine.filter(m => m.run.kind === 'run').map(m => m.run.name), attempts: mine.filter(m => m.run.kind === 'attempt').map(m => m.run.name),
      items };
  });

  const attempts = records.filter(r => r.kind === 'attempt');
  return {
    summary: { runs: records.length - attempts.length, attempts: attempts.length, onRoutes: attempts.filter(a => a.routes.length).length,
      noRoute: attempts.filter(a => !a.routes.length).length, undecided: attempts.filter(a => a.endedIn?.undecided).length,
      pastRoute: attempts.filter(a => a.endedIn?.pastRoute).length },
    milestones, fights, routes: routeData, attempts, runs: records.filter(r => r.kind === 'run'),
  };
}
