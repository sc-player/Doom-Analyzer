// Naming fights (user, 2026-12-06): names follow the regions and milestones. Milestones are named first (by Claude from
// what the map says about them, the user corrects; names in fights.json `milestones`), then each fight from its profile
// over every run through it. Pure: map data and runs in, data out.

const titleOf = s => String(s ?? '').toLowerCase();

// What the map says about a milestone. ctx: { lines (lines.json), things (things.json), regionOfSector(s) -> name | null }
// -> tag:N  { kind: 'switch', switches: [{ line, trigger, action, pressedIn, moves: [{ sector, region, things }] }] }
//    secret:S { kind: 'secret', sector, region, things }   key:<colour>-<card|skull> / got:<weapon> { kind, at: [{ thing, region }] }
//    exit { kind: 'exit', at: [region] }   anything else { kind: 'other' }
export function describeMilestone(id, { lines = [], things = [], regionOfSector = () => null } = {}) {
  const on = s => things.filter(t => t.sector === s).map(t => t.name);
  let m;
  if ((m = /^tag:(\d+)$/.exec(id))) {
    const tag = Number(m[1]);
    const switches = lines.filter(l => l.tag === tag && /^[SG]1/.test(l.trigger ?? '')).map(l => ({
      line: l.id, trigger: l.trigger, action: l.action, pressedIn: regionOfSector(l.frontSector),
      moves: (l.affects ?? []).map(s => ({ sector: s, region: regionOfSector(s), things: on(s) })) }));
    return { id, kind: 'switch', switches };
  }
  if ((m = /^secret:(\d+)$/.exec(id))) {
    const s = Number(m[1]);
    return { id, kind: 'secret', sector: s, region: regionOfSector(s), things: on(s) };
  }
  if ((m = /^key:([a-z]+)-(card|skull)$/.exec(id))) {
    const [, colour, form] = m;
    const at = things.filter(t => t.category === 'key' && t.key === colour && titleOf(t.name).includes(form === 'card' ? 'card' : 'skull'))
      .map(t => ({ thing: t.name, region: regionOfSector(t.sector) }));
    return { id, kind: 'key', at };
  }
  if ((m = /^got:(.+)$/.exec(id))) {
    const at = things.filter(t => t.category === 'weapon' && titleOf(t.name) === m[1]).map(t => ({ thing: t.name, region: regionOfSector(t.sector) }));
    return { id, kind: 'weapon', at };
  }
  if (id === 'exit') {
    return { id, kind: 'exit', at: [...new Set(lines.filter(l => l.category === 'exit').map(l => regionOfSector(l.frontSector)))] };
  }
  return { id, kind: 'other' };
}

const round1 = x => Math.round(x * 10) / 10;

// A fight over every run through it. spans: [{ run: { name, visits: [{ region, enter }], kills: [{ tic, thing }] }, start, end }]
// -> { runs, tics (mean span), kills (mean), regions: [{ region, runs (that were in it), tics, kills }] (per run through
//    the fight, in the order runs reach them), things: [{ thing, perRun }], mostKills: [regions with the most kills] }
// A kill counts for the region you were in when it died.
export function fightProfile(spans) {
  if (!spans.length) return { runs: 0, tics: null, kills: null, regions: [], things: [], mostKills: [] };
  const n = spans.length;
  const regions = new Map();     // region -> { runs: Set, tics, kills, order: [first entry index per run] }
  const things = new Map();
  let tics = 0, kills = 0;
  for (const { run, start, end } of spans) {
    tics += end - start;
    // the run's stays in the span: [region, from, to)
    const stays = [];
    const before = run.visits.filter(v => v.enter <= start).at(-1);
    if (before) stays.push({ region: before.region, from: start });
    for (const v of run.visits) if (v.enter > start && v.enter < end) stays.push({ region: v.region, from: v.enter });
    stays.forEach((s, i) => { s.to = stays[i + 1]?.from ?? end; });
    const seen = new Map();
    stays.forEach((s, i) => {
      const g = regions.get(s.region) ?? { runs: new Set(), tics: 0, kills: 0, order: [] };
      g.runs.add(run.name);
      g.tics += s.to - s.from;
      if (!seen.has(s.region)) { seen.set(s.region, i); g.order.push(i); }
      regions.set(s.region, g);
    });
    for (const k of run.kills) {
      if (k.tic < start || k.tic >= end) continue;
      kills++;
      things.set(k.thing, (things.get(k.thing) ?? 0) + 1);
      const s = stays.findLast(x => x.from <= k.tic);
      if (s) regions.get(s.region).kills++;
    }
  }
  const avgOrder = g => g.order.reduce((a, b) => a + b, 0) / g.order.length;
  const list = [...regions].map(([region, g]) => ({ region, runs: g.runs.size, tics: round1(g.tics / n), kills: round1(g.kills / n), o: avgOrder(g) }))
    .sort((a, b) => a.o - b.o).map(({ o, ...r }) => r);
  const top = Math.max(0, ...list.map(r => r.kills));
  return { runs: n, tics: round1(tics / n), kills: round1(kills / n), regions: list,
    things: [...things].map(([thing, k]) => ({ thing, perRun: round1(k / n) })).sort((a, b) => b.perRun - a.perRun || a.thing.localeCompare(b.thing)),
    mostKills: top > 0 ? list.filter(r => r.kills === top).map(r => r.region) : [] };
}
