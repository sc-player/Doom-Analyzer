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
