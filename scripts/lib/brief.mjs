// The map briefing (BL9, user, 2026-12-06; split in two by BL22 AC7: briefMapText = `map brief`, briefStatsText = `stats brief`): context for Claude at the start of an analysis, not a page for the user.
// It condenses what the other steps already produce and says where the detail and the notes are. Pure: data in, text out.
//   map: { map, owner?, mapName, wad, complevels, gameData, weaponNames, regions, groups: [{ name, regions }], keys: [{ key, region,
//          needed }], milestones: { id: name }, notes: { map, mapExists }, unprocessed, unprocessedOthers?: [{ owner, count }] }
//   categories (stats): [{ code, name, finished, attempts, pb: { file, time } | null, pbRun }]
//   cat (with --cat): { code, name, finished, attempts, pb: { file, time } | null, pbRun, routes: [{ id, finished, attempts, best }],
//          pbGroups: [{ group, enter, leave, time }], fights: [{ name, entered, through, died, best, median }],
//          funnel: [{ route, steps: [[milestone, reached]] }], notes: { path, exists } }
const pct = (a, b) => (b ? `${Math.round(100 * a / b)}%` : '-');
// a PB as text: its time ({ file, time }, BL19 AC13); a bare time string is shown as it is
const pbTime = pb => (pb && typeof pb === 'object' ? pb.time : pb);

export function briefMapText(map) {
  const L = [];
  L.push(`# ${map.map} (${map.mapName}, ${map.wad}, complevel ${map.complevels.join('/') || '?'})`);
  if (map.owner) L.push(`(runs of player ${map.owner})`);
  // demos in the map's demo folder not in index.csv: the analysis would run on stale data (user, 2026-12-06)
  if (map.unprocessed?.count) L.push(`warning: ${map.unprocessed.count} demos in ${map.unprocessed.folder} are not processed yet: run node scripts/category.mjs update ${map.unprocessed.folder} first (workflow step 10)`);
  for (const u of map.unprocessedOthers ?? []) L.push(`warning: ${u.count} ${u.count === 1 ? 'demo' : 'demos'} of player ${u.owner} are not processed yet: run node scripts/category.mjs update ${map.map} first (workflow step 10)`);
  const wn = Object.entries(map.weaponNames ?? {}).map(([s, n]) => `${s} ${n}`).join(', ');
  L.push(`game data: ${map.gameData ? `data/game/${map.gameData}` : 'Doom II defaults'}${wn ? ` (weapons: ${wn})` : ''}`);
  L.push('', `## Regions: ${map.regions}, in ${map.groups.length} groups`);
  for (const g of map.groups) L.push(`- ${g.name} (${g.regions.length}): ${g.regions.join(', ')}`);
  if (map.keys.length) {
    L.push('', '## Keys (what is not reachable without each)');
    for (const k of map.keys) L.push(`- ${k.key} key (${k.region ?? '?'}): needed for ${k.needed.length ? k.needed.join(', ') : 'nothing'}`);
  }
  const ms = Object.entries(map.milestones ?? {});
  if (ms.length) L.push('', '## Milestones', ms.map(([id, n]) => `${id} ${n}`).join('; '));
  L.push('', '## Read next');
  L.push(map.notes.mapExists ? `read next: ${map.notes.map} (the map's notes)` : `no notes yet: ${map.notes.map} (write it at the end of the analysis)`);
  L.push('detail: stats brief --cat <code> for a category; query routes list | stats attempts | stats groups | regions.mjs --reach');
  return L.join('\n');
}

// the statistics part (BL22 AC7): a line per category and, with cat, that category's section and its notes pointer
export function briefStatsText(categories, cat = null) {
  const L = [];
  L.push('## Categories');
  for (const c of categories) L.push(`- ${c.code || "''"} ${c.name}: PB ${pbTime(c.pb) ?? '-'}${c.pbRun ? ` (${c.pbRun})` : ''}, ${c.finished} finished, ${c.attempts} attempts`);
  if (cat) {
    L.push('', `## ${cat.name} (${cat.code || "''"})`, `PB ${pbTime(cat.pb) ?? '-'}${cat.pbRun ? ` (${cat.pbRun})` : ''}; ${cat.finished} finished, ${cat.attempts} attempts`);
    if (cat.routes.length) { L.push('', '### Routes'); for (const r of cat.routes) L.push(`- ${r.id}: ${r.finished} finished, ${r.attempts} attempts, best ${r.best ?? '-'}`); }
    if (cat.unnamedUnits?.length) L.push('', `- ${cat.unnamedUnits.length} unit${cat.unnamedUnits.length === 1 ? '' : 's'} without a name: ${cat.unnamedUnits.map(u => u.unit).join(', ')} (where each happens: stats fights --describe)`);
    if (cat.pbGroups.length) { L.push('', '### PB by region group'); for (const g of cat.pbGroups) L.push(`- ${g.group} ${g.enter}-${g.leave} (${g.time})`); }
    if (cat.fights.length) {
      L.push('', '### Fights, most deaths first');
      for (const f of cat.fights) L.push(`- ${f.name}: ${f.entered} entered, ${f.died} died (${pct(f.died, f.entered)}), ${f.through} through, best ${f.best ?? '-'}, median ${f.median ?? '-'}`);
    }
    if (cat.funnel.length) {
      L.push('', '### Funnel (attempts reaching each milestone)');
      for (const f of cat.funnel) {
        const first = f.steps[0]?.[1] ?? 0;
        L.push(`- ${f.route}: ${f.steps.map(([m, n], i) => (i ? `${m} ${n} (${pct(n, first)})` : `${m} ${n}`)).join(' > ')}`);
      }
    }
  }
  if (cat) {
    L.push('', '## Read next');
    L.push(cat.notes.exists ? `read next: ${cat.notes.path} (${cat.name} notes)` : `no notes yet: ${cat.notes.path} (write it at the end of the analysis)`);
    L.push('detail: query routes list | stats attempts | run outline <run> --weapons | stats groups | map deaths | run compare <a> <b>');
  }
  return L.join('\n');
}
