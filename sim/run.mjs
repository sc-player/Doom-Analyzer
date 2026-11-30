// Weapon simulator (sim/, BL16): run a scenario set (sim/scenarios/<set>.json) and write output/sim/<set>.json and .html.
//   node sim/run.mjs [berserk] [--trials N] [--out <dir>]
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { WEAPONS, TICRATE, runScenario, loadSet } from './lib/engine.mjs';

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// one cell: mean seconds, rank in its row, p10-p90, and the clean multi-kill / one-shot share where it means something
function cell(r, rank, best) {
  const range = `${(r.p10 / TICRATE).toFixed(2)}–${(r.p90 / TICRATE).toFixed(2)}`;
  const clean = r.weapon === 'chaingun' ? '' : ` · ${Math.round(r.oneAttackShare * 100)}% clean`;
  const behind = rank === 1 ? 'best' : `+${(r.seconds - best).toFixed(2)}`;
  return `<td class="r${rank === 1 ? ' best' : ''}"><b>${r.seconds.toFixed(2)}</b><span class="rank">${rank}</span>` +
    `<small>${behind} · ${range}${clean} · ${r.attacks} att</small></td>`;
}

export function renderHtml(set, results, { trials }) {
  const weaponRows = Object.entries(WEAPONS).map(([, w]) => {
    const avg = w.name === 'berserk fist' ? 108 : 10.35 * w.pellets;
    const dps = avg * TICRATE / w.cycle;
    return `<tr><td>${esc(w.name)}</td><td>${w.cycle}</td><td>${w.firstHit}</td><td>${w.pellets}</td>` +
      `<td>${Math.round(avg)}</td><td>${Math.round(dps)}</td><td>${w.ammo || '–'}</td></tr>`;
  }).join('');
  const sections = results.map(sc => {
    const labels = sc.rows[0].results.map(r => r.label);
    const pens = sc.rows[0].results.map(r => (r.penalty ? `${Math.round(r.penalty * 100)}%` : '0'));
    const body = sc.rows.map(row => {
      const order = [...row.results].sort((a, b) => a.seconds - b.seconds);
      const best = order[0].seconds;
      const label = sc.rows.some(x => x.monster !== row.monster) ? `${esc(row.monster)}` : `${row.count}`;
      return `<tr><th scope="row">${label}</th>${row.results.map(r => cell(r, order.indexOf(r) + 1, best)).join('')}</tr>`;
    }).join('');
    const first = sc.rows[0];
    const head = sc.rows.some(x => x.monster !== first.monster) ? 'monster' : `${esc(first.monster)}s (${first.health})`;
    return `<section><h2>${esc(sc.title)}</h2><p class="note">${esc(sc.note)}</p>
<div class="scroll"><table><thead><tr><th>${head}</th>${labels.map(l => `<th>${esc(l)}</th>`).join('')}</tr>
<tr class="pen"><th>penalty</th>${pens.map(p => `<th>${p}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div></section>`;
  }).join('\n');
  return `<title>${esc(set.title)}</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@500;600&family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500&display=swap">
<style>
/* Layout: one column of scenario tables; each cell is a clear time with its rank in the row. */
:root { --bg:#f5f6f4; --surface:#fff; --fg:#1c211d; --muted:#5d665f; --line:#d8ddd7; --best:#e2f1e4; --best-fg:#1d6b33; --accent:#8a2a1c;
  --display:"Space Grotesk",system-ui,sans-serif; --body:"Inter",system-ui,sans-serif; --mono:"JetBrains Mono",Consolas,monospace; }
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { --bg:#141815; --surface:#1b201c; --fg:#e4e9e4; --muted:#9aa49c;
  --line:#2e3630; --best:#1d3423; --best-fg:#7fd497; --accent:#ff8a73; color-scheme:dark } }
:root[data-theme="dark"] { --bg:#141815; --surface:#1b201c; --fg:#e4e9e4; --muted:#9aa49c; --line:#2e3630; --best:#1d3423; --best-fg:#7fd497; --accent:#ff8a73; color-scheme:dark }
body { background:var(--bg); color:var(--fg); font:15px/1.55 var(--body); }
.wrap { max-width:1100px; margin:0 auto; padding-block:36px 60px; padding-left:max(16px, env(safe-area-inset-left, 0px)); padding-right:max(16px, env(safe-area-inset-right, 0px)); }
h1,h2 { font-family:var(--display); text-wrap:balance; margin:0; line-height:1.2; }
h1 { font-size:2rem; } h2 { font-size:1.3rem; margin-top:40px; }
p { max-width:72ch; margin:10px 0 0; } .note { color:var(--muted); font-size:.9rem; }
ul { max-width:72ch; padding-left:20px; } li+li { margin-top:4px; }
.scroll { overflow-x:auto; margin-top:12px; }
table { border-collapse:collapse; background:var(--surface); font-variant-numeric:tabular-nums; }
th, td { border:1px solid var(--line); padding:6px 10px; text-align:right; vertical-align:top; }
thead th { font:600 .78rem var(--body); text-transform:uppercase; letter-spacing:.04em; color:var(--muted); white-space:nowrap; }
tr.pen th { font:400 .75rem var(--mono); text-transform:none; letter-spacing:0; }
tbody th { font-weight:600; text-align:left; white-space:nowrap; }
td.r b { font:500 1rem var(--mono); } td.r small { display:block; color:var(--muted); font-size:.72rem; white-space:nowrap; }
td.best { background:var(--best); } td.best b { color:var(--best-fg); }
.rank { display:inline-block; margin-left:6px; min-width:1.4em; font:500 .7rem var(--mono); color:var(--muted); border:1px solid var(--line); border-radius:999px; text-align:center; }
.facts td, .facts th { font-size:.85rem; }
</style>
<div class="wrap">
<h1>${esc(set.title)}</h1>
<p>Time to clear each group, in seconds, from the first trigger pull to the hit that kills the last monster. Each cell is the mean of
${trials.toLocaleString('en')} simulated fights. The small number is its rank in that row; below it: seconds behind the best, the 10th–90th
percentile range, how often the ideal attack count was enough ("clean": one-shots, or every multi-kill landing), and attacks used.
Read across a row for the weapons you have.</p>
<h2>How it is simulated</h2>
<ul>
<li>Damage and timing come from the engine source: <code>A_Punch</code>, <code>P_GunShot</code>, <code>A_FireShotgun</code>, <code>A_FireShotgun2</code> in p_pspr.c and the weapon frames in info.c. Random rolls are drawn from Doom's own random table (m_random.c), which makes a bullet or pellet average 10.35 and a berserk punch 108. As in vanilla (complevel 2, your runs), one blast's pellets read the table in order, every 8th entry for the shotgun and every 10th for the SSG; this reproduces Billa's Kill Chances Datadump exactly (see the kill chances reference).</li>
<li>Every attack hits. Overkill is wasted. A multi-kill blast (ssg xN, shotgun xN) spreads its pellets at random over the next N monsters; anything left alive takes later attacks, so a failed multi-kill costs time.</li>
<li>A penalty stretches the attack time (20% = each attack takes 1.2× as long) for aiming, lining up and dodging. Moving between monsters, switching weapons and the monsters' own movement are not counted.</li>
</ul>
<div class="scroll"><table class="facts"><thead><tr><th>weapon</th><th>tics / attack</th><th>first hit</th><th>pellets</th><th>avg dmg / attack</th><th>dps (all hit)</th><th>ammo</th></tr></thead>
<tbody>${weaponRows}</tbody></table></div>
${sections}
</div>
`;
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('sim/run.mjs')) {
  const { values: o, positionals } = parseArgs({ allowPositionals: true, options: { trials: { type: 'string', default: '10000' }, out: { type: 'string', default: 'output/sim' } } });
  const name = positionals[0] ?? 'berserk';
  let set;
  try { set = loadSet(name); } catch (e) { console.error(e.message); process.exit(1); }
  const trials = Number(o.trials);
  const results = set.scenarios.map(s => runScenario(s, { trials }));
  mkdirSync(o.out, { recursive: true });
  writeFileSync(join(o.out, `${name}.json`), JSON.stringify(results, null, 1));
  writeFileSync(join(o.out, `${name}.html`), renderHtml(set, results, { trials }));
  console.log(`wrote ${join(o.out, `${name}.json`)} and ${name}.html`);
}
