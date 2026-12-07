// What the player's rockets did in one or more traces (rocket layer 3, Doom II defaults; see sim/lib/explosions.mjs).
//   node sim/explosions.mjs <trace.csv...> [--json]
// Things are sized from data/game/doom2/monsters.json (by sprite) plus barrels (radius 10).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { readExplosions, summarizeExplosions, readSprays, summarizeSprays } from '../scripts/lib/explosions.mjs';

const monsters = JSON.parse(readFileSync(fileURLToPath(new URL('../data/game/doom2/monsters.json', import.meta.url)), 'utf8')).monsters;
const RADIUS = { BAR1: 10, ...Object.fromEntries(Object.values(monsters).filter(m => m.sprite).map(m => [m.sprite, m.radius])) };
const NAME = Object.fromEntries(Object.entries(monsters).filter(([, m]) => m.sprite).map(([n, m]) => [m.sprite, n]));

export function readTraceRows(text) {
  const lines = text.split(/\r?\n/).filter(Boolean);
  const h = lines[0].split(','), ix = n => h.indexOf(n), di = ix('detail');
  const out = [];
  for (const l of lines.slice(1)) {
    const c = l.split(','), type = c[ix('type')];
    if (type !== 'hit' && type !== 'kill' && type !== 'damage' && type !== 'explode') continue;
    const d = Object.fromEntries(c.slice(di).join(',').split(';').filter(Boolean).map(kv => kv.split('=')));
    out.push({ tic: +c[0], type, target: d.target ?? d.thing, id: d.id, amount: d.amount, targetHealth: d.target_health,
      source: d.source, inflictor: d.inflictor, blast: d.blast, part: d.part, spot: d.spot, bx: d.bx, by: d.by,
      kind: d.kind, px: c[ix('x')], py: c[ix('y')], tx: d.tx, ty: d.ty });
  }
  return out;
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('sim/explosions.mjs')) {
  const { values: o, positionals: files } = parseArgs({ allowPositionals: true, options: { json: { type: 'boolean' } } });
  if (!files.length) { console.error('usage: node sim/explosions.mjs <trace.csv...> [--json]'); process.exit(1); }
  const perFile = files.map(f => readTraceRows(readFileSync(f, 'utf8')));
  const all = perFile.flatMap(rows => readExplosions(rows, s => RADIUS[s]));
  const sprays = perFile.flatMap(rows => readSprays(rows));
  const s = { files: files.length, ...summarizeExplosions(all), bfg: summarizeSprays(sprays) };
  if (o.json) { console.log(JSON.stringify(s, null, 1)); process.exit(0); }
  const f1 = x => (Math.round(x * 100) / 100).toString();
  console.log(`${s.files} traces, ${s.rockets} rocket explosions (${f1(100 * s.withContact / s.rockets)}% with a direct hit)`);
  console.log(`per rocket: ${f1(s.caughtPerRocket)} things caught by splash, ${f1(s.killsPerRocket)} kills, ${f1(s.damagePerRocket)} damage, ${f1(s.overkillPerRocket)} past dead`);
  console.log(`things caught per rocket: ${Object.entries(s.caughtHistogram).map(([k, v]) => `${k}: ${v}`).join(', ')}`);
  console.log(`your own splash: ${s.selfDamage} damage over ${s.selfHits} rockets`);
  console.log('by thing caught (splash, gap from the blast = 128 - splash):');
  for (const [k, t] of Object.entries(s.byTarget).sort((a, b) => b[1].splash.n - a[1].splash.n))
    console.log(`  ${(NAME[k] ?? k).padEnd(18)} ${String(t.splash.n).padStart(5)} hits  splash avg ${f1(t.splash.mean)} (${t.splash.min}-${t.splash.max})  gap avg ${f1(t.gap.mean)}  kills ${t.kills}`);
  const b = s.bfg;
  if (b.sprays) {
    console.log(`
BFG: ${b.sprays} sprays, the ball hit something first in ${b.ballHits} (${f1(100 * b.ballHits / b.sprays)}%)`);
    console.log(`per spray: ${f1(b.tracersPerSpray)} of 40 tracers hit, ${f1(b.targetsPerSpray)} things, ${f1(b.killsPerSpray)} kills, ${f1(b.damagePerSpray)} damage, ${f1(b.overkillPerSpray)} past dead`);
    console.log('tracers per thing hit, by type:');
    for (const [k, t] of Object.entries(b.byTarget).sort((x, y) => y[1].tracers.n - x[1].tracers.n))
      console.log(`  ${(NAME[k] ?? k).padEnd(18)} ${String(t.tracers.n).padStart(5)} times  tracers avg ${f1(t.tracers.mean)} (${t.tracers.min}-${t.tracers.max})  kills ${t.kills}`);
  }
}
