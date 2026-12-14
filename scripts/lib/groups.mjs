// Region groups (BL20, user, 2026-12-06): named areas made of regions, kept in regions.json `regionGroups`
// ({ name: [region names] }) and resolved into region-map.json `regionGroups` ([{ name, regions: [region ids] }]). A region
// can belong to several groups (STRG MAP04: lower base, lower canyon, upper base, upper canyon). Pure.

// A run's time in each group: every stretch of consecutive visits to the group's regions is one span, each group on its
// own, in time order. visits: regionRoute's [{ region, enter, tics }] in order; groups: [{ name, regions }].
// -> [{ group, enter, leave, tics }]
export function groupSpans(visits, groups) {
  const out = [];
  for (const g of groups) {
    const ids = new Set(g.regions);
    let span = null;
    for (const v of visits) {
      if (ids.has(v.region)) {
        if (!span) span = { group: g.name, enter: v.enter, leave: v.enter + v.tics };
        else span.leave = v.enter + v.tics;
      } else if (span) { out.push(span); span = null; }
    }
    if (span) out.push(span);
  }
  return out.map(s => ({ ...s, tics: s.leave - s.enter }))
    .sort((a, b) => a.enter - b.enter || groups.findIndex(g => g.name === a.group) - groups.findIndex(g => g.name === b.group));
}

// regions.json regionGroups resolved against the regions: names to ids, unknown names warned about.
// -> { groups: [{ name, regions }], warnings }
export function resolveGroups(config, regions) {
  const warnings = [], groups = [];
  const byName = new Map(regions.map(r => [r.name, r.id]));
  for (const [name, list] of Object.entries(config?.regionGroups ?? {})) {
    const ids = [];
    for (const n of Array.isArray(list) ? list : []) {
      if (byName.has(n)) ids.push(byName.get(n));
      else warnings.push(`regionGroups "${name}": no region named "${n}"`);
    }
    groups.push({ name, regions: ids });
  }
  return { groups, warnings };
}

// Per group over all its spans: the first entry and the total time, one row per group in the groups' order (dense: a
// group never entered has firstTic null and tics 0). spans: groupSpans()'s result.
// -> [{ group, firstTic, tics }]
export function groupTotals(spans, groups) {
  return groups.map(g => {
    const mine = spans.filter(s => s.group === g.name);
    return { group: g.name, firstTic: mine.length ? Math.min(...mine.map(s => s.enter)) : null, tics: mine.reduce((n, s) => n + s.tics, 0) };
  });
}
