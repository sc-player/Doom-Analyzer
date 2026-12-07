// Explosion reader (rocket layer 3, user 2026-12-04): what each of the player's Doom II rockets did, from trace rows only.
// Pure: rows in, explosions out. Doom II defaults: contact (P_Random % 8 + 1) * 20, splash 128 - gap (PIT_RadiusAttack).
//   one explosion   = the player's hit rows with inflictor MISL on one tic (rockets fire 20 tics apart, so two rockets
//                     exploding on the same tic are rare and are read as one)
//   contact hit     = the first row of a target when its amount is a multiple of 20 up to 160 and either a splash row
//                     follows for it or it died from it (PIT_CheckThing damages the touched thing before the explosion)
//   splash          = every other row; splash s means gap = 128 - s, distance from the blast = gap + radius
//                     (larger of x and y; the trace does not log monster positions, the splash gives them back)
// Rows: { tic, type: 'hit' | 'kill' | 'damage', target, id, amount, targetHealth, source, inflictor }.
export const CONTACT_STEP = 20, CONTACT_MAX = 160, SPLASH = 128;

export function readExplosions(rows, radiusOf) {
  if (rows.some(r => r.type === 'explode')) return readLinkedExplosions(rows, radiusOf);
  const byTic = new Map();
  const at = tic => byTic.get(tic) ?? byTic.set(tic, { hits: [], kills: new Set(), self: 0 }).get(tic);
  for (const r of rows) {
    if (r.type === 'hit' && r.source === 'player' && r.inflictor === 'MISL') at(r.tic).hits.push(r);
    else if (r.type === 'damage' && r.source === 'player' && r.inflictor === 'MISL') at(r.tic).self += +r.amount;
  }
  for (const r of rows) if (r.type === 'kill' && byTic.has(r.tic)) byTic.get(r.tic).kills.add(String(r.id));
  const out = [];
  for (const [tic, g] of [...byTic].sort((a, b) => a[0] - b[0])) {
    if (!g.hits.length) continue;
    const first = g.hits[0], amount = +first.amount;
    const isContact = amount % CONTACT_STEP === 0 && amount <= CONTACT_MAX
      && (g.hits.some((h, i) => i > 0 && h.id === first.id) || g.kills.has(String(first.id)));
    const contact = isContact ? { id: String(first.id), target: first.target, amount } : null;
    const caught = g.hits.slice(isContact ? 1 : 0).map(h => {
      const splash = +h.amount, gap = SPLASH - splash, radius = radiusOf(h.target);
      return { id: String(h.id), target: h.target, splash, gap, distance: radius == null ? null : gap + radius, killed: g.kills.has(String(h.id)) };
    });
    // damage this explosion did to each thing, against its health before the first hit
    const per = new Map();
    for (const h of g.hits) {
      const p = per.get(h.id) ?? { health: +h.targetHealth, dealt: 0 };
      p.dealt += +h.amount;
      per.set(h.id, p);
    }
    const killedIds = [...per.keys()].filter(id => g.kills.has(String(id)));
    out.push({ tic, contact, caught, kills: killedIds.length, self: g.self,
      damage: g.hits.reduce((s, h) => s + +h.amount, 0),
      overkill: killedIds.reduce((s, id) => s + Math.max(0, per.get(id).dealt - per.get(id).health), 0) });
  }
  return out;
}

// Traces with explode rows (fork fbb3c263c): each explode row is one blast; the hits and player damage carrying its
// blast number are its direct hit (part=direct) and splash (part=splash), so grouping is exact. Only the player's
// missile blasts (spot MISL, source player) are rockets; barrels and monsters' rockets are left out here.
function readLinkedExplosions(rows, radiusOf) {
  const blasts = new Map();
  for (const r of rows) if (r.type === 'explode' && r.spot === 'MISL' && r.source === 'player')
    blasts.set(String(r.blast), { tic: r.tic, blast: +r.blast, bx: +r.bx, by: +r.by, rows: [], self: 0 });
  const killTic = new Map();
  for (const r of rows) if (r.type === 'kill') killTic.set(String(r.id), r.tic);
  for (const r of rows) {
    const b = r.blast != null && blasts.get(String(r.blast));
    if (!b) continue;
    if (r.type === 'hit') b.rows.push(r);
    else if (r.type === 'damage') b.self += +r.amount;
  }
  const out = [];
  for (const b of blasts.values()) {
    const directRow = b.rows.find(r => r.part === 'direct');
    const contact = directRow ? { id: String(directRow.id), target: directRow.target, amount: +directRow.amount } : null;
    const died = id => killTic.get(String(id)) === b.tic;
    const caught = b.rows.filter(r => r.part === 'splash').map(r => {
      const splash = +r.amount, gap = SPLASH - splash, radius = radiusOf(r.target);
      return { id: String(r.id), target: r.target, splash, gap, distance: radius == null ? null : gap + radius, killed: died(r.id) };
    });
    const per = new Map();
    for (const r of b.rows) {
      const p = per.get(r.id) ?? { health: +r.targetHealth, dealt: 0 };
      p.dealt += +r.amount;
      per.set(r.id, p);
    }
    // a kill belongs to this blast if the thing died on its tic after a hit from it (killed by its last damage)
    const killedIds = [...per.keys()].filter(id => died(id) && per.get(id).dealt >= per.get(id).health);
    out.push({ tic: b.tic, blast: b.blast, bx: b.bx, by: b.by, contact, caught, kills: killedIds.length, self: b.self,
      damage: b.rows.reduce((s, r) => s + +r.amount, 0),
      overkill: killedIds.reduce((s, id) => s + Math.max(0, per.get(id).dealt - per.get(id).health), 0) });
  }
  return out.sort((a, b) => a.blast - b.blast);
}

// BFG sprays (fork: explode kind=spray; tracer hits part=tracer on the spray tic; the ball's contact part=direct with
// inflictor BFS1, 12-15 tics earlier). Per spray: the ball hit, how many of the 40 tracers hit, how they split across
// targets, kills, damage past dead; for things killed by the spray, their distance from you (kill position against
// your position on the spray row; the tracers come from where you stand then).
export function readSprays(rows) {
  const sprays = new Map();
  for (const r of rows) if (r.type === 'explode' && r.kind === 'spray' && r.source === 'player')
    sprays.set(String(r.blast), { tic: r.tic, blast: +r.blast, px: +r.px, py: +r.py, ball: null, hits: [] });
  const kills = new Map();
  for (const r of rows) if (r.type === 'kill') kills.set(String(r.id), r);
  for (const r of rows) {
    const s = r.type === 'hit' && r.blast != null && sprays.get(String(r.blast));
    if (!s) continue;
    if (r.part === 'direct') s.ball = { id: String(r.id), target: r.target, amount: +r.amount, ticsBefore: s.tic - r.tic };
    else if (r.part === 'tracer') s.hits.push(r);
  }
  return [...sprays.values()].sort((a, b) => a.blast - b.blast).map(s => {
    const per = new Map();
    for (const h of s.hits) {
      const p = per.get(h.id) ?? { id: String(h.id), target: h.target, tracers: 0, damage: 0, health: +h.targetHealth };
      p.tracers++; p.damage += +h.amount;
      per.set(h.id, p);
    }
    const targets = [...per.values()].map(p => {
      const k = kills.get(p.id);
      const killed = !!k && k.tic === s.tic && p.damage >= p.health;
      return { id: p.id, target: p.target, tracers: p.tracers, damage: p.damage, killed,
        distance: killed && k.tx != null ? Math.round(Math.hypot(+k.tx - s.px, +k.ty - s.py)) : null,
        overkill: killed ? p.damage - p.health : 0 };
    });
    return { tic: s.tic, blast: s.blast, ball: s.ball, tracers: s.hits.length, targets,
      kills: targets.filter(t => t.killed).length, damage: targets.reduce((a, t) => a + t.damage, 0),
      overkill: targets.reduce((a, t) => a + t.overkill, 0) };
  });
}

export function summarizeSprays(sprays) {
  const n = sprays.length, avg = f => n ? sprays.reduce((a, s) => a + f(s), 0) / n : 0;
  const byTarget = {};
  for (const s of sprays) for (const t of s.targets) {
    const b = byTarget[t.target] ??= { tracers: [], kills: 0 };
    b.tracers.push(t.tracers); if (t.killed) b.kills++;
  }
  return { sprays: n, ballHits: sprays.filter(s => s.ball).length, tracersPerSpray: avg(s => s.tracers),
    targetsPerSpray: avg(s => s.targets.length), killsPerSpray: avg(s => s.kills), damagePerSpray: avg(s => s.damage),
    overkillPerSpray: avg(s => s.overkill),
    byTarget: Object.fromEntries(Object.entries(byTarget).map(([k, b]) => [k, { tracers: describe(b.tracers), kills: b.kills }])) };
}

const describe = xs => xs.length ? { n: xs.length, mean: Math.round(xs.reduce((a, b) => a + b, 0) / xs.length * 100) / 100,
  min: Math.min(...xs), max: Math.max(...xs) } : { n: 0 };

export function summarizeExplosions(explosions) {
  const n = explosions.length;
  const byTarget = {};
  for (const e of explosions) for (const c of e.caught) {
    const t = byTarget[c.target] ??= { splashes: [], gaps: [], kills: 0 };
    t.splashes.push(c.splash); t.gaps.push(c.gap); if (c.killed) t.kills++;
  }
  const caughtCounts = explosions.map(e => e.caught.length);
  const hist = {};
  for (const c of caughtCounts) hist[c] = (hist[c] ?? 0) + 1;
  return {
    rockets: n, withContact: explosions.filter(e => e.contact).length,
    caughtPerRocket: n ? caughtCounts.reduce((a, b) => a + b, 0) / n : 0, caughtHistogram: hist,
    killsPerRocket: n ? explosions.reduce((a, e) => a + e.kills, 0) / n : 0,
    damagePerRocket: n ? explosions.reduce((a, e) => a + e.damage, 0) / n : 0,
    overkillPerRocket: n ? explosions.reduce((a, e) => a + e.overkill, 0) / n : 0,
    selfDamage: explosions.reduce((a, e) => a + e.self, 0), selfHits: explosions.filter(e => e.self > 0).length,
    byTarget: Object.fromEntries(Object.entries(byTarget).map(([k, t]) => [k, { splash: describe(t.splashes), gap: describe(t.gaps), kills: t.kills }])),
  };
}
