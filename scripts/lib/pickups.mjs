// BL25 AC1: the pickups a map places, per region and kind (pure: things.json rows in, items and counts out).
const KINDS = ['weapon', 'ammo', 'health', 'armor', 'powerup', 'key'];

const byRegion = (a, b) => (a === b ? 0 : a === null ? 1 : b === null ? -1 : a.localeCompare(b));

// things: map/things.json rows; regionOfSector(sector) -> region name | null; secretSectors: Set of secret sector ids
export function placedPickups(things, regionOfSector, secretSectors) {
  const items = [];
  for (const t of things) {
    if (t.spawns === false || !KINDS.includes(t.category)) continue;
    items.push({ id: t.id, name: t.name, kind: t.category, x: t.x, y: t.y,
      region: regionOfSector(t.sector) ?? null, secret: secretSectors.has(t.sector) });
  }
  items.sort((a, b) => byRegion(a.region, b.region) || KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || a.id - b.id);
  const counts = [];
  for (const i of items) {
    const last = counts[counts.length - 1];
    if (last && last.region === i.region && last.kind === i.kind) { last.count++; if (i.secret) last.secret++; }
    else counts.push({ region: i.region, kind: i.kind, count: 1, secret: i.secret ? 1 : 0 });
  }
  return { items, counts };
}

const median = a => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// BL25 AC4: per placed item, how many runs took it and when (pure). placed: placedPickups items; runs: [{ name, events }].
// A pickup matches an item by position only; a run's take time is its first matching pickup; unplaced pickups are ignored.
export function pickupStats(placed, runs) {
  const perRun = runs.map(r => {
    const m = new Map();
    for (const e of r.events ?? []) {
      if (e.type !== 'pickup') continue;
      const k = `${Number(e.detail?.tx)},${Number(e.detail?.ty)}`;
      if (!m.has(k) || e.tic < m.get(k)) m.set(k, e.tic);
    }
    return m;
  });
  return placed.map(item => {
    const k = `${item.x},${item.y}`;
    const tics = perRun.filter(m => m.has(k)).map(m => m.get(k));
    return { ...item, took: tics.length, runs: runs.length,
      medianTic: tics.length ? median(tics) : null, firstTic: tics.length ? Math.min(...tics) : null, lastTic: tics.length ? Math.max(...tics) : null };
  });
}
