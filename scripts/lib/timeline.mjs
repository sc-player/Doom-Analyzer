// Run timelines (BL6): a finished run's fork -trace CSV -> sector visits, events and milestones; comparisons between
// runs. Pure functions (text / data in, data out); the query CLI (scripts/query.mjs) does the I/O.

const NUM_FIELDS = ['sector', 'x', 'y', 'health', 'kills', 'items', 'secrets'];

// 'k=v;k=v' -> { k: v } (a value may contain '=')
export function parseDetail(text) {
  const out = {};
  for (const kv of String(text ?? '').split(';')) {
    if (!kv) continue;
    const i = kv.indexOf('=');
    if (i < 0) out[kv] = '';
    else out[kv.slice(0, i)] = kv.slice(i + 1);
  }
  return out;
}

// Rows that track the player's state rather than an event: the event log's end-of-tic 'state' rows (written when the
// sector, weapon, ammo, health, armor, kills, items or secrets changed), 'teleport' and the closing 'end' row.
export const STATE_ROWS = new Set(['state', 'teleport', 'end']);

// Trace CSV text -> { lastTic, visits: [{ sector, enter, leave }], firstEntry: { sector: tic }, events }.
// visits come from the 'tic' rows of a detail trace (consecutive tics in one sector merge; leave = the last tic there),
// or, in the event log (no tic rows), from the sector on its state and teleport rows (a visit lasts until the next
// change; the last one until the last tic: the end row's, or the last row's). events are the other rows in file order:
// { tic, type, sector, x, y, health, kills, items, secrets, detail } (state rows are not events). Columns by header name.
export function timeline(traceText) {
  const lines = String(traceText ?? '').split(/\r?\n/).filter(l => l.trim() !== '');
  const out = { lastTic: null, visits: [], firstEntry: {}, events: [] };
  if (lines.length < 2) return out;
  const cols = lines[0].split(',');
  const at = c => cols.indexOf(c);
  const iTic = at('tic'), iType = at('type'), iDetail = at('detail'), iSector = at('sector');
  const iNum = NUM_FIELDS.map(c => [c, at(c)]);
  let cur = null, change = null, lastRow = null;
  const changes = [];
  for (let n = 1; n < lines.length; n++) {
    const f = lines[n].split(',');
    const tic = Number(f[iTic]);
    const type = f[iType];
    lastRow = tic;
    if (type === 'tic') {
      const sector = Number(f[iSector]);
      if (cur && cur.sector === sector) cur.leave = tic;
      else {
        cur = { sector, enter: tic, leave: tic };
        out.visits.push(cur);
        if (!(sector in out.firstEntry)) out.firstEntry[sector] = tic;
      }
      out.lastTic = tic;
    } else if (STATE_ROWS.has(type)) {
      const sector = Number(f[iSector]);
      if (type !== 'end' && (!change || change.sector !== sector)) {
        if (change) change.leave = tic - 1;
        change = { sector, enter: tic, leave: tic };
        changes.push(change);
      }
      if (type === 'end') out.endTic = tic;
    } else {
      const e = { tic, type };
      for (const [c, i] of iNum) e[c] = i < 0 ? null : Number(f[i]);
      e.detail = parseDetail(iDetail < 0 ? '' : f[iDetail]);
      out.events.push(e);
    }
  }
  // the event log: visits from the sector changes
  if (!out.visits.length && changes.length) {
    out.lastTic = out.endTic ?? lastRow;
    changes.at(-1).leave = out.lastTic;
    out.visits = changes.filter(v => v.leave >= v.enter);
    for (const v of out.visits) if (!(v.sector in out.firstEntry)) out.firstEntry[v.sector] = v.enter;
  }
  delete out.endTic;
  return out;
}

const KEY_NAMES = [
  ['blue-card', 'blue keycard'], ['yellow-card', 'yellow keycard'], ['red-card', 'red keycard'],
  ['blue-skull', 'blue skull key'], ['yellow-skull', 'yellow skull key'], ['red-skull', 'red skull key'],
];
// one-shot switches you press or shoot: a deliberate action. Walk-overs (W1, WR), repeatable switches (SR, GR: lifts,
// doors), manual doors (DR, D1) and - (no activation) are left out; so are exit lines (the exit milestone covers them)
const MILESTONE_TRIGGERS = new Set(['S1', 'G1']);

// Milestones of a run: stable anchors with the same id in every run, in tic order (file order on ties).
//   key:<colour>-card|skull   key pickups        secret:<sector>   secret sectors (once each)
//   tag:<tag> | line:<id>     first activation of an S1/G1 line, not an exit line (lines.json: an array or { lines }); lines
//                             sharing a tag trigger the same effect, so a tagged line is keyed by its tag (the first
//                             line with that tag counts); untagged lines (tag 0) by line id
//   exit | exit:secret
// -> [{ id, tic, kind, label }]
export function milestones(tl, lines) {
  const byId = new Map((Array.isArray(lines) ? lines : lines?.lines ?? []).map(l => [Number(l.id), l]));
  const seen = new Set();
  const out = [];
  const add = (id, tic, kind, label) => {
    if (seen.has(id)) return;
    seen.add(id);
    out.push({ id, tic, kind, label });
  };
  for (const e of tl.events) {
    if (e.type === 'key') {
      const k = KEY_NAMES[Number(e.detail.card)];
      if (k) add(`key:${k[0]}`, e.tic, 'key', k[1]);
    } else if (e.type === 'secret') {
      add(`secret:${e.sector}`, e.tic, 'secret', `secret sector ${e.sector}`);
    } else if (e.type.startsWith('line_')) {
      const l = byId.get(Number(e.detail.line));
      if (l && MILESTONE_TRIGGERS.has(l.trigger) && l.category !== 'exit') {
        const tag = Number(l.tag) || 0;
        if (tag) add(`tag:${tag}`, e.tic, 'line', `${l.trigger} ${l.action} (tag ${tag}, line ${l.id})`);
        else add(`line:${l.id}`, e.tic, 'line', `${l.trigger} ${l.action} (line ${l.id})`);
      }
    } else if (e.type === 'exit') {
      const secret = e.detail.secret === '1';
      add(secret ? 'exit:secret' : 'exit', e.tic, 'exit', secret ? 'secret exit' : 'exit');
    }
  }
  return out.sort((a, b) => a.tic - b.tic);
}

// How many milestones a trace reaches (BL24 AC8): the one rule behind the count stored at processing time and the fallback.
export function milestoneCount(traceText, lines) {
  return milestones(timeline(traceText), lines).length;
}

// Longest common subsequence of two id lists -> [[i, j], ...] index pairs (deterministic).
function lcsPairs(x, y) {
  const n = x.length, m = y.length;
  const L = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  }
  const out = [];
  for (let i = 0, j = 0; i < n && j < m;) {
    if (x[i] === y[j]) { out.push([i, j]); i++; j++; }
    else if (L[i + 1][j] >= L[i][j + 1]) i++;
    else j++;
  }
  return out;
}

// Adjacent route segments become one block (a swap of x and y is one difference, not two): the anchors between them
// join each side's ids.
function mergeRoutes(segments) {
  const out = [];
  for (const s of segments) {
    const p = out.at(-1);
    if (p && p.kind === 'route' && s.kind === 'route' && s.to !== 'end') {
      const join = (x, y) => ({ startTic: x.startTic, endTic: y.endTic, tics: y.endTic - x.startTic, ids: [...x.ids, s.from, ...y.ids] });
      const a = join(p.a, s.a), b = join(p.b, s.b);
      out[out.length - 1] = { ...p, to: s.to, a, b, deltaTics: b.tics - a.tics, cumulativeTics: s.cumulativeTics };
    } else out.push(s);
  }
  return out;
}

// Two runs ({ name, milestones }) aligned on their milestone ids (LCS; a virtual 'start' anchor at tic 0).
// Between consecutive shared anchors a segment is 'same' (no other milestone in between in either run) or 'route'
// (ids: the milestones each run hits in between); adjacent route segments are merged into one. delta = b.tics - a.tics (positive: b is slower there); cumulative =
// b.endTic - a.endTic. -> { segments: [{ from, to, kind, a: { startTic, endTic, tics, ids }, b: {...}, deltaTics, cumulativeTics }],
//    total: { aTics, bTics, deltaTics } } (total: the last milestone's tic of each run)
export function compareRuns(a, b) {
  const ma = [{ id: 'start', tic: 0 }, ...a.milestones];
  const mb = [{ id: 'start', tic: 0 }, ...b.milestones];
  const pairs = lcsPairs(ma.map(m => m.id), mb.map(m => m.id));
  const segments = [];
  for (let k = 1; k < pairs.length; k++) {
    const [i0, j0] = pairs[k - 1], [i1, j1] = pairs[k];
    const side = (list, s, e) => ({
      startTic: list[s].tic, endTic: list[e].tic, tics: list[e].tic - list[s].tic, ids: list.slice(s + 1, e).map(m => m.id),
    });
    const sa = side(ma, i0, i1), sb = side(mb, j0, j1);
    segments.push({
      from: ma[i0].id, to: ma[i1].id, kind: sa.ids.length || sb.ids.length ? 'route' : 'same',
      a: sa, b: sb, deltaTics: sb.tics - sa.tics, cumulativeTics: sb.endTic - sa.endTic,
    });
  }
  // milestones after the last shared anchor (normally none: both end at the exit)
  const [il, jl] = pairs.at(-1);
  if (il < ma.length - 1 || jl < mb.length - 1) {
    const sa = { startTic: ma[il].tic, endTic: ma.at(-1).tic, tics: ma.at(-1).tic - ma[il].tic, ids: ma.slice(il + 1).map(m => m.id) };
    const sb = { startTic: mb[jl].tic, endTic: mb.at(-1).tic, tics: mb.at(-1).tic - mb[jl].tic, ids: mb.slice(jl + 1).map(m => m.id) };
    segments.push({ from: ma[il].id, to: 'end', kind: 'route', a: sa, b: sb, deltaTics: sb.tics - sa.tics,
      cumulativeTics: sb.endTic - sa.endTic });
  }
  const ta = ma.at(-1).tic, tb = mb.at(-1).tic;
  return { segments: mergeRoutes(segments), total: { aTics: ta, bTics: tb, deltaTics: tb - ta } };
}

const median = xs => {
  const s = [...xs].sort((a, b) => a - b), n = s.length;
  return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
};

// Section times across runs ({ name, milestones }). A section is a pair of consecutive milestones (from a virtual
// 'start' at tic 0); a run has a time for it only when it hits the two in a row. Sections of the PB's route come first
// in its order, then the others in order of first appearance (runs in input order).
// -> { sections: [{ from, to, runs, pbTics, bestTics, bestRun, medianTics, pbLossTics, onPbRoute }],
//      pbRoute: { pbTics, sumOfBestTics, lossTics } }   (pbTics / pbLossTics null off the PB route; ties: the first run listed is best)
export function sectionTable(runs, pbName) {
  const pbRun = runs.find(r => r.name === pbName);
  if (!pbRun) throw new Error(`no run named ${pbName}`);
  const sections = new Map();
  const pairsOf = r => {
    const m = [{ id: 'start', tic: 0 }, ...r.milestones];
    return m.slice(1).map((x, i) => ({ from: m[i].id, to: x.id, tics: x.tic - m[i].tic }));
  };
  const pbKeys = new Set(pairsOf(pbRun).map(p => `${p.from}>${p.to}`));
  for (const r of [pbRun, ...runs.filter(x => x !== pbRun)]) {
    for (const p of pairsOf(r)) {
      const key = `${p.from}>${p.to}`;
      if (!sections.has(key)) sections.set(key, { from: p.from, to: p.to, times: [] });
      sections.get(key).times.push({ run: r.name, tics: p.tics });
    }
  }
  // best ties go to the first run in input order, whatever the PB's position
  const order = new Map(runs.map((r, i) => [r.name, i]));
  const rows = [...sections.entries()].map(([key, s]) => {
    const best = s.times.reduce((b, t) => (t.tics < b.tics || (t.tics === b.tics && order.get(t.run) < order.get(b.run)) ? t : b));
    const pb = s.times.find(t => t.run === pbName)?.tics ?? null;
    return { from: s.from, to: s.to, runs: s.times.length, pbTics: pb, bestTics: best.tics, bestRun: best.run,
      medianTics: median(s.times.map(t => t.tics)), pbLossTics: pb === null ? null : pb - best.tics, onPbRoute: pbKeys.has(key) };
  });
  const onRoute = rows.filter(r => r.onPbRoute);
  const pbTotal = pbRun.milestones.at(-1)?.tic ?? 0;
  const sumOfBest = onRoute.reduce((s, r) => s + r.bestTics, 0);
  return { sections: [...onRoute, ...rows.filter(r => !r.onPbRoute)], pbRoute: { pbTics: pbTotal, sumOfBestTics: sumOfBest, lossTics: pbTotal - sumOfBest } };
}

// Route variants (runs: { name, milestones }). blocks: the route segments of every run compared with the PB
// (compareRuns(pb, run)), unique by from/to, in the PB's order of 'from'. For each block, every run that hits both
// anchors (from before to) has a variant = the milestone ids it hits in between; variants group runs with the same ids,
// fastest best first. routes: runs grouped by their whole milestone order, fastest first.
// -> { blocks: [{ from, to, variants: [{ ids, runs: [{ name, tics }], bestTics, medianTics, pb }] }],
//      routes: [{ ids, runs: [names], bestTics }] }
export function routeGroups(runs, pbName) {
  const pbRun = runs.find(r => r.name === pbName);
  if (!pbRun) throw new Error(`no run named ${pbName}`);
  const pbOrder = new Map([['start', -1], ...pbRun.milestones.map((m, i) => [m.id, i])]);
  const keys = new Map();
  for (const r of runs) {
    if (r === pbRun) continue;
    for (const s of compareRuns(pbRun, r).segments) {
      if (s.kind === 'route' && s.to !== 'end') keys.set(`${s.from}>${s.to}`, { from: s.from, to: s.to });
    }
  }
  const blocks = [...keys.values()]
    .sort((x, y) => (pbOrder.get(x.from) ?? 1e9) - (pbOrder.get(y.from) ?? 1e9) || (pbOrder.get(x.to) ?? 1e9) - (pbOrder.get(y.to) ?? 1e9))
    .map(({ from, to }) => {
      const variants = new Map();
      for (const r of runs) {
        const m = [{ id: 'start', tic: 0 }, ...r.milestones];
        const i = m.findIndex(x => x.id === from), j = m.findIndex(x => x.id === to);
        if (i < 0 || j <= i) continue;
        const ids = m.slice(i + 1, j).map(x => x.id);
        const key = ids.join(' ');
        if (!variants.has(key)) variants.set(key, { ids, runs: [] });
        variants.get(key).runs.push({ name: r.name, tics: m[j].tic - m[i].tic });
      }
      const vs = [...variants.values()].map(v => {
        const t = v.runs.map(x => x.tics);
        return { ids: v.ids, runs: v.runs, bestTics: Math.min(...t), medianTics: median(t), pb: v.runs.some(x => x.name === pbName) };
      }).sort((a, b) => a.bestTics - b.bestTics);
      return { from, to, variants: vs };
    });
  const routes = new Map();
  for (const r of runs) {
    const ids = r.milestones.map(m => m.id), key = ids.join(' ');
    if (!routes.has(key)) routes.set(key, { ids, runs: [], bestTics: Infinity });
    const g = routes.get(key);
    g.runs.push(r.name);
    g.bestTics = Math.min(g.bestTics, r.milestones.at(-1)?.tic ?? 0);
  }
  return { blocks, routes: [...routes.values()].sort((a, b) => a.bestTics - b.bestTics) };
}

// The section (consecutive milestone pair, from a virtual 'start' at tic 0) a tic falls in: from.tic <= tic < to.tic.
function sectionAt(run, tic) {
  const m = [{ id: 'start', tic: 0 }, ...run.milestones];
  for (let i = 1; i < m.length; i++) if (tic < m[i].tic) return { from: m[i - 1].id, to: m[i].id, tics: m[i].tic - m[i - 1].tic };
  return null;
}
// a run's time for the section from -> to (null unless it hits the two in a row)
function sectionTics(run, from, to) {
  const m = [{ id: 'start', tic: 0 }, ...run.milestones];
  const i = m.findIndex(x => x.id === from);
  return i >= 0 && m[i + 1]?.id === to ? m[i + 1].tic - m[i].tic : null;
}

// Fastest n consecutive kills inside one section, per section: the best of the runs other than the PB against the
// PB's own fastest n there (runs: { name, milestones, events }). gain = pb.tics - best.tics (null when the PB has fewer
// than n kills there). Sections no other run has n kills in are left out. Biggest gain first (null last).
// opts.nameOf(kill event) -> name: when given, best.names lists the kills by name (things are the trace's sprites).
// -> [{ from, to, n, best: { run, startTic, tics, things, names? }, pb: { startTic, tics } | null, gainTics }]
export function killBursts(runs, pbName, n = 5, opts = {}) {
  const fastest = run => {
    const out = new Map();
    const kills = run.events.filter(e => e.type === 'kill');
    for (let i = 0; i + n - 1 < kills.length; i++) {
      const a = kills[i], b = kills[i + n - 1];
      const s = sectionAt(run, a.tic);
      if (!s || sectionAt(run, b.tic)?.from !== s.from) continue;
      const key = `${s.from}>${s.to}`, tics = b.tic - a.tic;
      if (!out.has(key) || tics < out.get(key).tics) {
        const ks = kills.slice(i, i + n);
        out.set(key, { from: s.from, to: s.to, startTic: a.tic, tics, things: ks.map(k => k.detail.thing),
          ...(opts.nameOf ? { names: ks.map(opts.nameOf) } : {}) });
      }
    }
    return out;
  };
  const pbRun = runs.find(r => r.name === pbName);
  if (!pbRun) throw new Error(`no run named ${pbName}`);
  const pbBest = fastest(pbRun);
  const best = new Map();
  for (const r of runs) {
    if (r === pbRun) continue;
    for (const [key, w] of fastest(r)) if (!best.has(key) || w.tics < best.get(key).tics) best.set(key, { run: r.name, ...w });
  }
  return [...best.entries()].map(([key, w]) => {
    const p = pbBest.get(key);
    return { from: w.from, to: w.to, n, best: { run: w.run, startTic: w.startTic, tics: w.tics, things: w.things,
      ...(w.names ? { names: w.names } : {}) },
      pb: p ? { startTic: p.startTic, tics: p.tics } : null, gainTics: p ? p.tics - w.tics : null };
  }).sort((a, b) => (b.gainTics ?? -Infinity) - (a.gainTics ?? -Infinity));
}

// Pickups one run makes and the other does not (runs: { name, milestones, events }), keyed by thing and position
// (dropped items rarely match: they land where the monster died). Each item with the section it was taken in (in the
// run that took it) and both runs' times for that section (null when a run does not have it).
// -> { onlyRun: [{ thing, tx, ty, tic, from, to, runTics, pbTics }], onlyPb: [...] }
export function pickupDiff(run, pb) {
  const items = r => r.events.filter(e => e.type === 'pickup')
    .map(e => ({ key: `${e.detail.thing}@${e.detail.tx},${e.detail.ty}`, thing: e.detail.thing, tx: Number(e.detail.tx),
      ty: Number(e.detail.ty), tic: e.tic }));
  const only = (taker, other) => {
    const keys = new Set(items(other).map(i => i.key));
    return items(taker).filter(i => !keys.has(i.key)).map(({ key, ...i }) => {
      const s = sectionAt(taker, i.tic);
      return { ...i, from: s?.from ?? null, to: s?.to ?? null,
        runTics: s ? sectionTics(run, s.from, s.to) : null, pbTics: s ? sectionTics(pb, s.from, s.to) : null };
    });
  };
  return { onlyRun: only(run, pb), onlyPb: only(pb, run) };
}

// First sector entries of two runs ({ name, milestones, tl }) between milestones from and to (default: start and the
// run's last tic), relative to each run's from tic: sectors both runs first enter inside their window (from <= tic <= to),
// in a's order. delta = b - a. A missing milestone is an error.
// -> [{ sector, aTic, bTic, deltaTics }]
export function sectorDeltas(a, b, from = 'start', to) {
  const window = r => {
    const at = id => {
      if (id === 'start') return 0;
      const m = r.milestones.find(x => x.id === id);
      if (!m) throw new Error(`${r.name} has no milestone ${id}`);
      return m.tic;
    };
    return [at(from), to ? at(to) : r.tl.lastTic];
  };
  const [a0, a1] = window(a), [b0, b1] = window(b);
  const rows = [];
  for (const [s, ta] of Object.entries(a.tl.firstEntry)) {
    const tb = b.tl.firstEntry[s];
    if (ta < a0 || ta > a1 || tb === undefined || tb < b0 || tb > b1) continue;
    rows.push({ sector: Number(s), aTic: ta - a0, bTic: tb - b0, deltaTics: (tb - b0) - (ta - a0) });
  }
  return rows.sort((x, y) => x.aTic - y.aTic || x.sector - y.sector);
}

// The player's position on every tic: [{ tic, sector, x, y }] (columns by header name). A detail trace has a 'tic' row
// for each; in the event log every tic takes the sector and position of the last state or teleport row (where the
// player entered that sector), through the last tic (the end row's, or the last row's).
export function ticPositions(traceText) {
  const lines = String(traceText ?? '').split(/\r?\n/).filter(l => l.trim() !== '');
  if (lines.length < 2) return [];
  const cols = lines[0].split(',');
  const [it, ity, is, ix, iy] = ['tic', 'type', 'sector', 'x', 'y'].map(c => cols.indexOf(c));
  const out = [], changes = [];
  let last = null, endTic = null;
  for (let n = 1; n < lines.length; n++) {
    const f = lines[n].split(',');
    const type = f[ity];
    last = Number(f[it]);
    if (type === 'tic') out.push({ tic: last, sector: Number(f[is]), x: Number(f[ix]), y: Number(f[iy]) });
    else if (type === 'state' || type === 'teleport') changes.push({ tic: last, sector: Number(f[is]), x: Number(f[ix]), y: Number(f[iy]) });
    else if (type === 'end') endTic = last;
  }
  if (out.length || !changes.length) return out;
  const through = endTic ?? last;
  for (let i = 0; i < changes.length; i++) {
    const c = changes[i], next = changes[i + 1]?.tic ?? through + 1;
    // a later change on the same tic (a teleport, then the end-of-tic state) takes over that tic
    if (next === c.tic) continue;
    for (let t = c.tic; t < next; t++) out.push({ tic: t, sector: c.sector, x: c.x, y: c.y });
  }
  return out;
}

// Time spent per region (runs: { name, regionByTic: [region id | null per tic row] }; regions: [{ id, name }]): the PB's
// tics in the region and its first tic there, the best and median over runs that enter it, loss = pb - best. Regions in
// the order the PB first enters them; regions the PB never enters follow (pb, pbFirst, loss null).
// opts.include(run, regionId): false leaves that run out of the region (an attempt that was not done with it yet).
// -> [{ region, name, pbFirstTic, pbTics, bestTics, bestRun, medianTics, runs, lossTics }]
export function regionTimes(runs, pbName, regions, opts = {}) {
  const { include = () => true } = opts;
  const pbRun = runs.find(r => r.name === pbName);
  if (!pbRun) throw new Error(`no run named ${pbName}`);
  const count = r => {
    const m = new Map();
    for (const id of r.regionByTic) if (id != null) m.set(id, (m.get(id) ?? 0) + 1);
    return m;
  };
  const counts = new Map(runs.map(r => [r.name, count(r)]));
  const first = id => { const i = pbRun.regionByTic.indexOf(id); return i < 0 ? null : i; };
  const order = new Map(runs.map((r, i) => [r.name, i]));
  const rows = regions.map(g => {
    const times = runs.filter(r => include(r, g.id)).map(r => ({ run: r.name, tics: counts.get(r.name).get(g.id) })).filter(x => x.tics != null);
    if (!times.length) return null;
    const best = times.reduce((b, x) => (x.tics < b.tics || (x.tics === b.tics && order.get(x.run) < order.get(b.run)) ? x : b));
    const pb = counts.get(pbName).get(g.id) ?? null;
    return { region: g.id, name: g.name, pbFirstTic: pb == null ? null : first(g.id), pbTics: pb, bestTics: best.tics, bestRun: best.run,
      medianTics: median(times.map(x => x.tics)), runs: times.length, lossTics: pb == null ? null : pb - best.tics };
  }).filter(Boolean);
  return rows.sort((a, b) => (a.pbFirstTic ?? Infinity) - (b.pbFirstTic ?? Infinity));
}

// ---- routes by region, deaths per region (BL7 + BL8) ----
const BRIEF_TICS = 18; // a visit shorter than 0.5 s is brief

// Every visit a run makes to a region, in order (regionByTic: region id or null per tic row, tic = index). A visit
// under 18 tics (0.5 s) is left out unless its region is only ever visited briefly (then its first visit stays);
// visits to the same region that end up next to each other join (enter: the first one's, tics: through the last).
// -> [{ region, enter, tics }]
export function regionRoute(regionByTic) {
  const visits = [];
  let cur = null, start = 0;
  regionByTic.forEach((r, i) => {
    if (r === cur) return;
    if (cur != null) visits.push({ region: cur, start, len: i - start });
    cur = r; start = i;
  });
  if (cur != null) visits.push({ region: cur, start, len: regionByTic.length - start });
  const real = new Set(visits.filter(v => v.len >= BRIEF_TICS).map(v => v.region));
  const firstBrief = new Set();
  const kept = visits.filter(v => {
    if (v.len >= BRIEF_TICS) return true;
    if (real.has(v.region) || firstBrief.has(v.region)) return false;
    firstBrief.add(v.region);
    return true;
  });
  const out = [];
  for (const v of kept) {
    const last = out.at(-1);
    if (last && last.region === v.region) last.tics = v.start + v.len - last.enter;
    else out.push({ region: v.region, enter: v.start, tics: v.len });
  }
  return out;
}

export const WEAPON_SPRITES = { SHOT: 'shotgun', SGN2: 'super shotgun', MGUN: 'chaingun', LAUN: 'rocket launcher', PLAS: 'plasma rifle',
  BFUG: 'BFG9000', CSAW: 'chainsaw' };

// A run's route with its items: the visits of regionRoute plus a step for the first time each weapon is obtained
// (pickup events by sprite) and one for every key (key events), in tic order; an item on the same tic as a visit's
// entry comes after it. -> [{ kind: 'visit', region, enter, tics } | { kind: 'weapon' | 'key', item, tic }]
export function routeWithItems(regionByTic, events = []) {
  const steps = regionRoute(regionByTic).map(v => ({ kind: 'visit', ...v, at: v.enter, order: 0 }));
  const got = new Set();
  for (const e of events) {
    if (e.type === 'pickup') {
      const w = WEAPON_SPRITES[e.detail?.thing];
      if (!w || got.has(w)) continue;
      got.add(w);
      steps.push({ kind: 'weapon', item: w, tic: e.tic, at: e.tic, order: 1 });
    } else if (e.type === 'key') {
      const k = KEY_NAMES[Number(e.detail?.card)];
      if (k) steps.push({ kind: 'key', item: k[1], tic: e.tic, at: e.tic, order: 1 });
    }
  }
  return steps.sort((a, b) => a.at - b.at || a.order - b.order).map(({ at, order, ...s }) => s);
}

// Route steps (routeWithItems) as milestones compareRuns can align: a visit is its region (a repeat visit region#2,
// region#3), an item got:<item>. -> [{ id, tic }]
export function routeIds(steps) {
  const seen = new Map();
  return steps.map(s => {
    if (s.kind !== 'visit') return { id: `got:${s.item}`, tic: s.tic };
    const k = (seen.get(s.region) ?? 0) + 1;
    seen.set(s.region, k);
    return { id: k === 1 ? s.region : `${s.region}#${k}`, tic: s.enter };
  });
}

// Kills and damage taken in a stretch of a run (events: timeline events), start <= tic < end: 'kill' rows and the summed
// amount of the player's 'damage' rows (BL15). -> { kills, damage }
export function stretchTotals(events = [], start, end) {
  let kills = 0, damage = 0;
  for (const e of events ?? []) {
    if (e.tic < start || e.tic >= end) continue;
    if (e.type === 'kill') kills++;
    else if (e.type === 'damage') damage += Number(e.detail?.amount) || 0;
  }
  return { kills, damage };
}

// Runs ({ name, regionByTic, milestones }) grouped by region route, fastest group first: per group the regions, its runs
// (fastest first), best time (last milestone tic) and sum of best over the group's milestone sections. blocks: where
// region routes differ (routeGroups over region entries), each variant with its time. opts.only (a Set): routes count
// only these regions (e.g. the named ones), so small unnamed sections entered in a different order do not split routes.
// -> { routes: [{ regions, runs, bestTics, sumOfBestTics }], blocks }
export function regionRouteGroups(runs, pbName, opts = {}) {
  const only = opts.only ?? null;
  const keep = x => (only && !only.has(x) ? null : x);
  // a route's steps: region visits, plus weapons obtained and keys (got:<item>) when the run has its events
  const withRoute = runs.map(r => ({ ...r, route: routeWithItems(only ? r.regionByTic.map(keep) : r.regionByTic, r.events ?? [])
    .map(s => (s.kind === 'visit' ? { region: s.region, enter: s.enter } : { region: `got:${s.item}`, enter: s.tic })) }));
  const groups = new Map();
  for (const r of withRoute) {
    const key = r.route.map(e => e.region).join(' ');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  const end = r => r.milestones.at(-1)?.tic ?? Infinity;
  const routes = [...groups.values()].map(list => {
    const sorted = [...list].sort((a, b) => end(a) - end(b));
    return { regions: sorted[0].route.map(e => e.region), runs: sorted.map(r => r.name), bestTics: end(sorted[0]),
      sumOfBestTics: sectionTable(sorted, sorted[0].name).pbRoute.sumOfBestTics };
  }).sort((a, b) => a.bestTics - b.bestTics);
  // repeat visits get their own ids (region#2, region#3) so the alignment can tell them apart
  const asMilestones = withRoute.map(r => {
    const seen = new Map();
    return { name: r.name, milestones: r.route.map(e => {
      const k = (seen.get(e.region) ?? 0) + 1;
      seen.set(e.region, k);
      return { id: k === 1 ? e.region : `${e.region}#${k}`, tic: e.enter };
    }) };
  });
  const { blocks } = routeGroups(asMilestones, pbName);
  return { routes, blocks };
}

// Where attempts end, per region (attempts: attempts.csv rows; regionAt(sector, x, y) -> region id or null). A death is
// placed by its death position (deathX/deathY), else by the end position. Per region: attempts ended there, deaths,
// resets, killers (most first, ties by name) and the median end tic; most attempts first (ties: region id).
// -> [{ region, attempts, deaths, resets, killers: [{ killer, n }], medianEndTic }]
export function deathsByRegion(attempts, regionAt) {
  const by = new Map();
  for (const a of attempts) {
    const death = a.cause === 'death';
    const useDeath = death && a.deathX !== '' && a.deathX != null;
    const x = Number(useDeath ? a.deathX : a.endX), y = Number(useDeath ? a.deathY : a.endY);
    const region = regionAt(Number(a.endSector), x, y) ?? null;
    if (!by.has(region)) by.set(region, { region, attempts: 0, deaths: 0, resets: 0, k: new Map(), ends: [] });
    const r = by.get(region);
    r.attempts++;
    if (death) {
      r.deaths++;
      if (a.killer) r.k.set(a.killer, (r.k.get(a.killer) ?? 0) + 1);
    } else r.resets++;
    r.ends.push(Number(a.endTic));
  }
  return [...by.values()].map(r => ({
    region: r.region, attempts: r.attempts, deaths: r.deaths, resets: r.resets,
    killers: [...r.k].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([killer, n]) => ({ killer, n })),
    medianEndTic: median(r.ends),
  })).sort((a, b) => b.attempts - a.attempts || String(a.region).localeCompare(String(b.region)));
}
