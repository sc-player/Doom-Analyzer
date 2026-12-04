// Fights (user, 2026-12-04): a route is milestones and fights. A fight is the stretch between two milestones where the
// killing happens: declared per map (data/runs/<wad>/<map>/fights.json: { fights: [{ id, name, from, to }] }, hand-edited
// from a proposal), not a fixed list of monsters, so every run is measured on the same fights (the span between its two
// milestones in that run) whatever it killed there. UV Max first. Pure: timeline / parseTrace data in, data out.
import { milestones, WEAPON_SPRITES } from './timeline.mjs';
import { ammoStretch } from './ammo.mjs';

// The timeline's milestones (keys, secrets, line triggers, exit) plus the first pickup of each weapon (got:<weapon>,
// as in routeIds), in tic order (file order on ties). -> [{ id, tic, kind, label }]
export function routeMilestones(tl, lines) {
  const out = milestones(tl, lines);
  const got = new Set();
  for (const e of tl.events ?? []) {
    if (e.type !== 'pickup') continue;
    const w = WEAPON_SPRITES[e.detail?.thing];
    if (!w || got.has(w)) continue;
    got.add(w);
    out.push({ id: `got:${w}`, tic: e.tic, kind: 'weapon', label: `got ${w}` });
  }
  return out.sort((a, b) => a.tic - b.tic);
}

const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// A first draft of a map's fights from one run (usually the PB): every stretch between consecutive milestones (from
// the start) with at least minKills kills becomes a fight, named after the region of its middle kill ('<region> fight',
// repeats numbered) or 'fight <n>' without regions. -> [{ id, name, from, to }]
export function proposeFights(ms, events, { minKills = 3, regionAt = null } = {}) {
  const anchors = [{ id: 'start', tic: 0 }, ...ms];
  const kills = (events ?? []).filter(e => e.type === 'kill').map(e => e.tic).sort((a, b) => a - b);
  const out = [], used = new Map();
  for (let i = 0; i + 1 < anchors.length; i++) {
    const a = anchors[i], b = anchors[i + 1];
    const inside = kills.filter(t => t >= a.tic && t < b.tic);
    if (inside.length < minKills) continue;
    let name = regionAt ? `${regionAt(inside[Math.floor(inside.length / 2)]) ?? 'unnamed'} fight` : `fight ${out.length + 1}`;
    const n = (used.get(name) ?? 0) + 1;
    used.set(name, n);
    if (n > 1) name = `${name} ${n}`;
    out.push({ id: slug(name), name, from: a.id, to: b.id });
  }
  return out;
}

// Each fight's span in one run: from its 'from' milestone to its 'to' milestone ('start' = tic 0); null when the run
// misses either or hits them in the other order. -> [{ ...fight, start, end }]
export function fightSpans(ms, fights) {
  const at = new Map([['start', 0], ...ms.map(m => [m.id, m.tic])]);
  return (fights ?? []).map(f => {
    const s = at.get(f.from), e = at.get(f.to);
    return s != null && e != null && s < e ? { ...f, start: s, end: e } : { ...f, start: null, end: null };
  });
}

// What happened in a span (rows: parseTrace rows in file order; start <= tic < end): kills (id, thing) and by type,
// damage taken, attacks and tics per weapon, ammo (entry, exit, spent, pickedUp).
// A kill's weapon: the one in your hand (weapon column) that did most of its damage in the span, from your hit rows;
// null if you did none (infighting, crushers).
export function fightStats(rows, { start, end }) {
  const kills = [], killsByType = {};
  const dealt = new Map();      // id -> { slot: damage }
  let damage = 0;
  for (const r of rows ?? []) {
    if (r.tic < start || r.tic >= end) continue;
    if (r.type === 'hit' && r.detail?.source === 'player') {
      const d = dealt.get(r.detail.id) ?? {};
      d[r.weapon] = (d[r.weapon] ?? 0) + (Number(r.detail.amount) || 0);
      dealt.set(r.detail.id, d);
    } else if (r.type === 'kill') {
      const d = Object.entries(dealt.get(r.detail?.id) ?? {}).sort((a, b) => b[1] - a[1]);
      kills.push({ id: r.detail?.id ?? null, thing: r.detail?.thing ?? null, tic: r.tic, weapon: d.length ? Number(d[0][0]) : null });
      killsByType[r.detail?.thing] = (killsByType[r.detail?.thing] ?? 0) + 1;
    } else if (r.type === 'damage') damage += Number(r.detail?.amount) || 0;
  }
  const a = ammoStretch(rows, start, end);
  return { tics: end - start, kills, killsByType, damage, attacks: a.fires, weaponTics: a.weaponTics,
    ammo: { entry: a.entry, exit: a.exit, spent: a.spent, pickedUp: a.pickedUp } };
}

// The route as milestones and fights: start, every milestone, and each fight (with a span in this run) right after its
// 'from' milestone. -> [{ kind: 'milestone', id, tic, label } | { kind: 'fight', id, name, from, to, start, end }]
export function outline(ms, fights) {
  const steps = [{ kind: 'milestone', id: 'start', tic: 0, label: 'start', order: 0 },
    ...ms.map(m => ({ kind: 'milestone', id: m.id, tic: m.tic, label: m.label, order: 0 }))];
  for (const f of fightSpans(ms, fights)) if (f.start != null) steps.push({ kind: 'fight', ...f, tic: f.start, order: 1 });
  return steps.sort((a, b) => a.tic - b.tic || a.order - b.order).map(({ order, ...s }) => s);
}
