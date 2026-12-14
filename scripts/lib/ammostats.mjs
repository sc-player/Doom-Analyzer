// BL25 AC5: ammo spent and picked up per region over several runs (pure: ammoByVisit visits in, rows out).
import { AMMO_TYPES } from './ammo.mjs';

const median = a => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const byRegion = (a, b) => (a === b ? 0 : a === null ? 1 : b === null ? -1 : a.localeCompare(b));

// perRun: [{ run, visits: [{ region, entry, spent, pickedUp }] }]; pbName: the PB run's name (pb is null where it did not visit).
// Rows { region, key, pbSpent, pbPickedUp, pbHeld (null where the PB did not visit), bestSpent, medianSpent, medianPickedUp, runs }: per run a region's visits are summed
// (held = ammo at the first entry); bestSpent = lowest spent, medianSpent = median spent, medianPickedUp = median picked up. A (region, key) with no
// spending and no pickup in any run is left out. Sorted by median spent descending, region ascending (null last), ammo order.
export function ammoStats(perRun, pbName) {
  const regions = new Map();   // region -> Map(run name -> { spent, pickedUp, held })
  for (const r of perRun) {
    for (const v of r.visits) {
      const reg = v.region ?? null;
      if (!regions.has(reg)) regions.set(reg, new Map());
      const byRun = regions.get(reg);
      if (!byRun.has(r.run)) {
        byRun.set(r.run, { spent: {}, pickedUp: {}, held: Object.fromEntries(AMMO_TYPES.map(k => [k, v.entry?.[k] ?? 0])) });
        for (const k of AMMO_TYPES) { byRun.get(r.run).spent[k] = 0; byRun.get(r.run).pickedUp[k] = 0; }
      }
      const t = byRun.get(r.run);
      for (const k of AMMO_TYPES) { t.spent[k] += v.spent?.[k] ?? 0; t.pickedUp[k] += v.pickedUp?.[k] ?? 0; }
    }
  }
  const rows = [];
  for (const [region, byRun] of regions) {
    const totals = [...byRun.values()];
    const pbTotal = pbName === undefined ? undefined : byRun.get(pbName);
    for (const k of AMMO_TYPES) {
      const spent = totals.map(t => t.spent[k]), picked = totals.map(t => t.pickedUp[k]);
      if (!spent.some(Boolean) && !picked.some(Boolean)) continue;
      rows.push({ region, key: k,
        pbSpent: pbTotal ? pbTotal.spent[k] : null, pbPickedUp: pbTotal ? pbTotal.pickedUp[k] : null, pbHeld: pbTotal ? pbTotal.held[k] : null,
        bestSpent: Math.min(...spent), medianSpent: median(spent), medianPickedUp: median(picked), runs: totals.length });
    }
  }
  rows.sort((a, b) => b.medianSpent - a.medianSpent || byRegion(a.region, b.region) || AMMO_TYPES.indexOf(a.key) - AMMO_TYPES.indexOf(b.key));
  return rows;
}
