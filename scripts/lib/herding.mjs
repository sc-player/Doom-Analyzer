// Monster herding (BL14): strays a runner pulls into big fights so grenades/rockets (splash) or infighting kill them,
// instead of being shot where they stand. Pure functions over a run's trace events (timeline() shape: { tic, type,
// detail }); scripts/query.mjs does the I/O. Decisions and thresholds: .tdd/bl14-herding/interview.md.
//
// fightGap        a gap of more than this many tics between two kills starts a new fight (105 = 3 s)
// minFightKills   a big fight has at least this many counted kills
// minMove         a stray moved at least this far from its spawn point (map units; rules out border shuffles)
// maxDirectShare  a stray took less than this share of its damage from the player's direct fire (hitscan, melee)
export const HERDING_DEFAULTS = Object.freeze({ fightGap: 105, minFightKills: 6, minMove: 256, maxDirectShare: 0.5 });

// lost souls are incidental: never counted
const IGNORED = new Set(['SKUL']);
const KINDS = ['direct', 'projectile', 'infight', 'other'];

// A hit row's kind: direct (the player's hitscan or melee), projectile (the player's grenade/rocket, plasma, BFG, or a
// barrel the player set off; a rocket's impact cannot be told from its splash), infight (a monster's attack), other
// (no source: crushers, environment).
export function hitKind(detail) {
  const { source, inflictor } = detail ?? {};
  if (source === 'player') return inflictor === 'player' ? 'direct' : 'projectile';
  if (!source || source === 'none') return 'other';
  return 'infight';
}

// Counted kills (placed monsters: kill rows with a thing id; lost souls and monsters spawned during play left out),
// each with where it spawned and died and how it died.
// ctx.things: things.json rows by id ({ id, x, y, sector }); ctx.regionAt({ x, y, sector? }) -> region id | null (the
// spawn point passes its things.json sector, the death point only x, y).
// Damage counts up to the target's health before the hit; a thing killed again (revived) counts the hits since its
// previous death. blow = the last hit on it at or before the kill (null without hits).
// -> [{ tic, id, thing, type, spawn: { x, y, region }, death: { x, y, region }, moved, damage: { direct, projectile,
//      infight, other, total }, share: { direct, projectile, infight, other }, blow: { kind, source, inflictor } | null }]
export function monsterKills(events, ctx) {
  const thingById = new Map((ctx.things ?? []).map(t => [Number(t.id), t]));
  const hits = new Map();
  const out = [];
  for (const e of events) {
    if (e.type === 'hit') {
      const id = e.detail.id;
      if (id == null || id === '-' || id === '') continue;
      if (!hits.has(id)) hits.set(id, []);
      hits.get(id).push(e.detail);
    } else if (e.type === 'kill') {
      const id = e.detail.id;
      if (id == null || id === '-' || id === '') continue;
      const list = hits.get(id) ?? [];
      hits.delete(id);
      if (IGNORED.has(e.detail.thing)) continue;
      const t = thingById.get(Number(id));
      if (!t) continue;
      const damage = { direct: 0, projectile: 0, infight: 0, other: 0, total: 0 };
      for (const h of list) {
        const n = Math.max(0, Math.min(Number(h.amount) || 0, Number(h.target_health) || 0));
        damage[hitKind(h)] += n;
        damage.total += n;
      }
      const share = Object.fromEntries(KINDS.map(c => [c, damage.total ? damage[c] / damage.total : 0]));
      const last = list.at(-1);
      const tx = Number(e.detail.tx), ty = Number(e.detail.ty);
      out.push({
        tic: e.tic, id: Number(id), thing: e.detail.thing, type: e.detail.type == null ? null : Number(e.detail.type),
        spawn: { x: t.x, y: t.y, region: ctx.regionAt({ x: t.x, y: t.y, sector: t.sector }) ?? null },
        death: { x: tx, y: ty, region: ctx.regionAt({ x: tx, y: ty }) ?? null },
        moved: Math.round(Math.hypot(tx - t.x, ty - t.y)),
        damage, share,
        blow: last ? { kind: hitKind(last), source: last.source, inflictor: last.inflictor } : null,
      });
    }
  }
  return out;
}

// Big fights: kills in tic order, split where two kills are more than fightGap tics apart; groups of at least
// minFightKills. region = the death region most of its kills share (ties: the one reached first); regions = every
// death region in it, in order reached (null left out).
// -> [{ start, end, region, regions, kills }]
export function killFights(kills, opts = {}) {
  const { fightGap, minFightKills } = { ...HERDING_DEFAULTS, ...opts };
  const groups = [];
  let cur = null;
  for (const k of [...kills].sort((a, b) => a.tic - b.tic)) {
    if (!cur || k.tic - cur.at(-1).tic > fightGap) groups.push(cur = []);
    cur.push(k);
  }
  return groups.filter(g => g.length >= minFightKills).map(g => {
    const count = new Map();
    for (const k of g) if (k.death.region != null) count.set(k.death.region, (count.get(k.death.region) ?? 0) + 1);
    let region = null;
    for (const [r, n] of count) if (region === null || n > count.get(region)) region = r;
    return { start: g[0].tic, end: g.at(-1).tic, region, regions: [...count.keys()], kills: g };
  });
}

// A herded stray (given it died in a big fight): spawned in a known region (not a closet), died in another region at
// least minMove away, and was not aimed at: the killing blow was not the player's direct fire and direct fire did less
// than maxDirectShare of its damage.
export function isStray(kill, opts = {}) {
  const { minMove, maxDirectShare } = { ...HERDING_DEFAULTS, ...opts };
  if (kill.spawn.region == null || kill.death.region == null || kill.spawn.region === kill.death.region) return false;
  if (kill.moved < minMove) return false;
  if (!kill.blow || kill.blow.kind === 'direct') return false;
  return kill.share.direct < maxDirectShare;
}

// A run's herding: its big fights, each with the strays it collected, and a summary. ctx as monsterKills.
// -> { params, kills (every counted kill), fights: [{ start, end, region, regions, kills, strays }], strays, summary: { kills, bigFights,
//      inBigFights, strays, byBlow: { projectile, infight, other } } }
export function herding(events, ctx, opts = {}) {
  const params = { ...HERDING_DEFAULTS, ...opts };
  const kills = monsterKills(events, ctx);
  const fights = killFights(kills, params).map(f => ({ ...f, strays: f.kills.filter(k => isStray(k, params)) }));
  const strays = fights.flatMap(f => f.strays);
  const byBlow = { projectile: 0, infight: 0, other: 0 };
  for (const s of strays) byBlow[s.blow.kind]++;
  return { params, kills, fights, strays, summary: { kills: kills.length, bigFights: fights.length,
    inBigFights: fights.reduce((n, f) => n + f.kills.length, 0), strays: strays.length, byBlow } };
}

// Runs side by side (runs: { name, time, timeTics, end?, herding: herding()'s result }), finished runs fastest first, then
// attempts (end 'death' | 'reset': their time is when they ended) in the order given: strays per run and per fight
// region. regions = regions where any run's big fight collected a stray, by total strays (most first).
// -> { regions, runs: [{ name, time, timeTics, strays, byRegion: { region: n } }] }
export function herdingAcross(runs) {
  const total = new Map();
  const fin = r => (r.end && r.end !== 'exit' ? 1 : 0);
  const order = new Map(runs.map((r, i) => [r, i]));
  const rows = [...runs].sort((a, b) => fin(a) - fin(b) || (fin(a) ? order.get(a) - order.get(b) : a.timeTics - b.timeTics || a.name.localeCompare(b.name))).map(r => {
    const by = new Map();
    for (const f of r.herding.fights) {
      if (!f.strays.length) continue;
      by.set(f.region, (by.get(f.region) ?? 0) + f.strays.length);
      total.set(f.region, (total.get(f.region) ?? 0) + f.strays.length);
    }
    return { r, by };
  });
  const regions = [...total.keys()].sort((a, b) => total.get(b) - total.get(a) || String(a).localeCompare(String(b)));
  return {
    regions,
    runs: rows.map(({ r, by }) => ({ name: r.name, time: r.time, timeTics: r.timeTics,
      strays: [...by.values()].reduce((a, b) => a + b, 0),
      byRegion: Object.fromEntries(regions.map(g => [g, by.get(g) ?? 0])) })),
  };
}

// The fight rows of one run, as both herding commands print them (ids only; the command adds region names).
// h: herding()'s result. -> [{ run, fight (1-based), region, regions, startTic, endTic, kills (count), strays (count) }]
export function fightRows(name, h) {
  return h.fights.map((f, i) => ({ run: name, fight: i + 1, region: f.region, regions: f.regions, startTic: f.start,
    endTic: f.end, kills: f.kills.length, strays: f.strays.length }));
}
