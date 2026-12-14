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
