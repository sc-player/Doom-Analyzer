// BL23 AC14: the sections of a catalogue route: the stretches between the route's units, measured against the route's
// reference run (referenceFor). Pure: the caller loads the runs and passes each one's raw units.
import { mergeUnits } from './routetree.mjs';
import { referenceFor } from './routecatalogue.mjs';
import { sectionTable } from './timeline.mjs';

// route: a catalogue route. runs: [{ name, kind: 'run' | 'attempt', end, endTic, timeTics, pb, events, units: [{ key, tic, end? }] }]
// in the order the command holds them (finished runs fastest first, then attempts); pb = the owner's PB (a player's fastest run
// stands in). all: also list the stretches off the route, after the route's. Returns null when no run is a reference, else
// { reference: { name, kind, pb, tics }, sections, total: { referenceTics, sumOfBestTics, lossTics } } (section keys as sectionTable's plus
// deaths, resets, pbKills, bestKills; pbLossTics and total.lossTics are null when the reference is not a PB).
export function routeSections(route, runs, { all = false } = {}) {
  const known = new Set(route.units.filter((k) => k.includes('+')));
  const ref = referenceFor(route, runs.map((r) => ({ name: r.name, owner: '', end: r.end, pb: !!r.pb, tics: r.timeTics, units: r.units, run: r })));
  if (!ref) return null;
  const standIns = runs.map((r) => ({ name: r.name, kind: r.kind, end: r.end, endTic: r.endTic, events: r.events,
    milestones: mergeUnits(r.units, known).map((u) => ({ id: u.key, tic: u.end ?? u.tic })) }));
  const table = sectionTable(standIns, ref.name);
  const pairs = ['start', ...route.units].slice(1).map((to, i) => `${['start', ...route.units][i]}>${to}`);
  const inRoute = new Set(pairs);
  const keyOf = (s) => `${s.from}>${s.to}`;
  const byKey = new Map(table.sections.map((s) => [keyOf(s), s]));
  const ended = new Map();
  for (const r of standIns) {
    if (r.kind !== 'attempt') continue;
    const last = r.milestones.at(-1)?.id ?? 'start';
    const cands = table.sections.filter((s) => s.from === last);
    const s = cands.find((x) => inRoute.has(keyOf(x))) ?? (last === route.units.at(-1) ? undefined : cands[0]);
    if (!s) continue;
    const e = ended.get(keyOf(s)) ?? { deaths: 0, resets: 0 };
    if (r.end === 'death') e.deaths++; else e.resets++;
    ended.set(keyOf(s), e);
  }
  const byName = new Map(standIns.map((r) => [r.name, r]));
  const kills = (r, from, to) => {
    const m = [{ id: 'start', tic: 0 }, ...(r?.milestones ?? [])];
    const i = m.findIndex((x) => x.id === from);
    if (i < 0 || m[i + 1]?.id !== to) return null;
    return r.events.filter((e) => e.type === 'kill' && e.tic >= m[i].tic && e.tic < m[i + 1].tic).length;
  };
  const refStand = byName.get(ref.name);
  const refPb = !!ref.pb;
  const decorate = (s) => ({ ...s, pbLossTics: refPb ? s.pbLossTics : null, ...(ended.get(keyOf(s)) ?? { deaths: 0, resets: 0 }),
    pbKills: kills(refStand, s.from, s.to), bestKills: kills(byName.get(s.bestRun), s.from, s.to) });
  const listed = [...pairs.filter((p) => byKey.has(p)).map((p) => byKey.get(p)),
    ...(all ? table.sections.filter((s) => !inRoute.has(keyOf(s))) : [])];
  return {
    reference: { name: ref.name, kind: ref.run.kind === 'run' ? 'run' : 'attempt', pb: refPb, tics: table.pbRoute.pbTics },
    sections: listed.map(decorate),
    total: { referenceTics: table.pbRoute.pbTics, sumOfBestTics: table.pbRoute.sumOfBestTics, lossTics: refPb ? table.pbRoute.lossTics : null },
  };
}
