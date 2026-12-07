// dsda-doom fork -trace CSV: parsing and cross-checks against prepared map data (pure functions).

const AMMO = ['clip', 'shell', 'misl', 'cell'];

// Trace CSV text → events [{ tic, type, sector, kills, items, secrets, weapon, ammo, detail: { key: string } }].
// ammo = { clip, shell, misl, cell } from the ammo_* columns (BL16), null for traces written before them.
// Columns are found by header name; LF or CRLF; blank lines skipped. Empty or header-only text → [].
// A detail trace is returned row for row. The event log (no 'tic' rows) gets a 'tic' row for every tic, with the
// end-of-tic state carried from its state rows, after that tic's events, as a detail trace has it; its state, teleport
// and end rows are left out.
export function parseTrace(text) {
  const rows = text.split(/\r?\n/).filter(r => r.trim());
  if (rows.length < 2) return [];
  const header = rows.shift().split(',');
  const col = Object.fromEntries(header.map((h, i) => [h, i]));
  const ammoCols = AMMO.every(a => `ammo_${a}` in col);
  const parsed = rows.map(r => {
    const f = r.split(',');
    const detail = Object.fromEntries((f[col.detail] || '').split(';').filter(Boolean).map(kv => kv.split('=')));
    return { tic: +f[col.tic], type: f[col.type], sector: +f[col.sector], kills: +f[col.kills], health: +f[col.health], armor: +f[col.armor],
      items: +f[col.items], secrets: +f[col.secrets], weapon: +f[col.weapon],
      ammo: ammoCols ? Object.fromEntries(AMMO.map(a => [a, +f[col[`ammo_${a}`]]])) : null, detail };
  });
  if (!parsed.some(r => r.type === 'state') || parsed.some(r => r.type === 'tic')) return parsed;
  // the event log: rebuild the per-tic rows
  const out = [];
  let state = null, next = null;
  const tick = t => ({ tic: t, type: 'tic', sector: state.sector, kills: state.kills, health: state.health, armor: state.armor, items: state.items, secrets: state.secrets,
    weapon: state.weapon, ammo: state.ammo, detail: {} });
  const until = t => { if (state) for (; next < t; next++) out.push(tick(next)); };
  let through = parsed.at(-1).tic;
  for (const r of parsed) {
    until(r.tic);
    if (r.type === 'end') { through = r.tic; continue; }
    if (r.type === 'state' || r.type === 'teleport') {
      if (r.type === 'state' || state) state = r.type === 'state' ? r : { ...state, sector: r.sector };
      if (next === null) next = r.tic;
      continue;
    }
    out.push(r);
  }
  until(through + 1);
  return out;
}

// Checks a run's trace events against the map: stats (totalKills, totalSecrets), things (with id, spawns,
// countKill, mtIndex, x, y), sectors (indexed by id, with secret), lines (id, special, tag) and the engine
// mobjinfo entries (index = trace "type"). Returns [{ name, ok, detail }]; a trace without events gives
// only a failed 'trace has events' check. The kill id check is added only when kill rows carry ids (BL13 builds).
export function checkTrace(ev, ctx) {
  if (!ev.length) return [{ name: 'trace has events', ok: false, detail: '0 events' }];
  const { stats, things, sectors, lines, entries } = ctx;
  const checks = [];
  const check = (name, ok, detail) => checks.push({ name, ok, detail });
  const uv = things.filter(t => t.spawns);

  const last = ev.at(-1);
  check('trace kills == map UV kill total', last.kills === stats.totalKills, `${last.kills} vs ${stats.totalKills}`);
  check('trace secrets <= map secret total', last.secrets <= stats.totalSecrets, `${last.secrets} vs ${stats.totalSecrets}`);

  const lineById = new Map(lines.map(l => [l.id, l]));
  const lineEvents = ev.filter(e => e.type.startsWith('line_'));
  const badLines = lineEvents.filter(e => lineById.get(+e.detail.line)?.special !== +e.detail.special ||
    lineById.get(+e.detail.line)?.tag !== +e.detail.tag);
  check('every traced line exists with same special+tag', badLines.length === 0,
    `${lineEvents.length} line events, ${badLines.length} mismatches`);

  // kills by engine type vs monsters placed on the map
  const placedByMt = {};
  for (const t of uv.filter(t => t.countKill)) placedByMt[t.mtIndex] = (placedByMt[t.mtIndex] || 0) + 1;
  const killedByMt = {};
  for (const e of ev.filter(e => e.type === 'kill')) killedByMt[e.detail.type] = (killedByMt[e.detail.type] || 0) + 1;
  const killMismatch = Object.keys({ ...placedByMt, ...killedByMt })
    .filter(mt => (placedByMt[mt] || 0) !== (killedByMt[mt] || 0))
    .map(mt => `${entries[mt]?.mt}: placed ${placedByMt[mt] || 0}, killed ${killedByMt[mt] || 0}`);
  check('kills per monster type match placed monsters', killMismatch.length === 0, killMismatch.join('; ') || 'all match');

  // kill rows from builds with BL13 carry the monster's thing id (THINGS lump index; '-' = spawned during play)
  const kills = ev.filter(e => e.type === 'kill' && 'id' in e.detail);
  if (kills.length) {
    const thingById = new Map(things.map(t => [t.id, t]));
    const withId = kills.filter(e => e.detail.id !== '-');
    const bad = withId.filter(e => String(thingById.get(+e.detail.id)?.mtIndex) !== e.detail.type);
    check('kill ids are placed monsters of the same type', bad.length === 0,
      `${withId.length} kills with an id, ${kills.length - withId.length} spawned during play, ${bad.length} mismatches` +
      (bad.length ? ` (${bad.map(e => `id ${e.detail.id} type ${e.detail.type}`).join(', ')})` : ''));
  }

  // secrets entered: trace sector == map secret sector
  const secretEvents = ev.filter(e => e.type === 'secret');
  const notSecret = secretEvents.filter(e => !sectors[e.sector]?.secret);
  check('traced secret events happen in secret sectors', notSecret.length === 0,
    secretEvents.map(e => `tic ${e.tic} sector ${e.sector}`).join(', '));

  // pickups: each matches a placed thing, or is a monster drop (clip / shotgun / chaingun)
  const pickupEvents = ev.filter(e => e.type === 'pickup');
  const placedAt = new Set(uv.map(t => `${t.x},${t.y}`));
  const dropTypes = new Set(['MT_CLIP', 'MT_SHOTGUN', 'MT_CHAINGUN'].map(mt => String(entries.findIndex(e => e.mt === mt))));
  const unplaced = pickupEvents.filter(e => !placedAt.has(`${e.detail.tx},${e.detail.ty}`));
  const drops = unplaced.filter(e => dropTypes.has(e.detail.type));
  const unexplained = unplaced.filter(e => !dropTypes.has(e.detail.type));
  check('traced pickups match placed things or monster drops', unexplained.length === 0,
    `${pickupEvents.length} pickups: ${pickupEvents.length - unplaced.length} placed, ${drops.length} drops, ` +
    `${unexplained.length} unexplained${unexplained.length ? ' (' + unexplained.map(e => e.detail.thing).join(',') + ')' : ''}`);
  return checks;
}
