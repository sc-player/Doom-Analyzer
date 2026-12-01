// Weapon simulator (sim/, BL16): run a scenario set (sim/scenarios/<set>.json) under both RNG models (vanilla: complevel
// 0-6; boom: 7 and up) and write output/sim/<set>.json ({ vanilla, boom }) and .html (a switch between the two).
//   node sim/run.mjs [weapons] [--trials N] [--out <dir>]
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { WEAPONS, TICRATE, runScenario, loadSet } from './lib/engine.mjs';

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// one cell: last-kill seconds and rank in its row, then ready again (and its rank), behind the best, p10-p90, the clean
// multi-kill / one-shot share where it means something, attacks
function cell(r, rank, best, readyRank) {
  const range = `${(r.p10 / TICRATE).toFixed(2)}–${(r.p90 / TICRATE).toFixed(2)}`;
  const clean = r.windows != null ? ` · ${r.windows} ${r.weapon === 'berserk' ? 'windows' : 'blasts hidden'}`
    : r.weapon === 'chaingun' ? '' : ` · ${Math.round(r.oneAttackShare * 100)}% clean`;
  const behind = rank === 1 ? 'best' : `+${(r.seconds - best).toFixed(2)}`;
  return `<td class="r${rank === 1 ? ' best' : ''}"><b>${r.seconds.toFixed(2)}</b><span class="rank">${rank}</span>` +
    `<span class="ready${readyRank === 1 ? ' top' : ''}">ready ${r.readySeconds.toFixed(2)} <i>${readyRank}</i></span>` +
    `<small>${behind} · ${range}${clean} · ${r.attacks} att</small></td>`;
}
// one cell when every column is the same weapon (an efficiency comparison): times, and the change against the first column
function effCell(r, base) {
  const range = `${(r.p10 / TICRATE).toFixed(2)}–${(r.p90 / TICRATE).toFixed(2)}`;
  const d = (x, y) => (x === y ? '' : ` <i>${x > y ? '+' : '−'}${Math.abs(x - y).toFixed(2)}</i>`);
  const extra = r.windows ? ` · ${r.windows} windows` : ` · ${Math.round(r.oneAttackShare * 100)}% clean`;
  return `<td class="r"><b>${r.seconds.toFixed(2)}</b>${r === base ? '' : d(r.seconds, base.seconds)}` +
    `<span class="ready">ready ${r.readySeconds.toFixed(2)}${r === base ? '' : d(r.readySeconds, base.readySeconds)}</span>` +
    `<small>${range}${extra} · ${r.attacks} att</small></td>`;
}
const penText = p => (typeof p === 'number' || p == null ? (p ? `${Math.round(p * 100)}%` : '0')
  : Object.entries(p).map(([m, v]) => `${m} ${v ? `${Math.round(v * 100)}%` : '0'}`).join(', '));

export const MODELS = { vanilla: 'Vanilla (complevel 0-6: Doom II 2, Ultimate Doom 3, Final Doom 4)', boom: 'Boom (complevel 7 and up: 9, 11, 21)' };
// average damage per attack (Kill Chances Datadump, reproduced by the engine model)
const AVG = { vanilla: { berserk: 107.97, chaingun: 10.35, shotgun: 72.46, ssg: 207.03 }, boom: { berserk: 109.06, chaingun: 9.98, shotgun: 69.86, ssg: 199.61 } };

// switch-cost table: monsters down, group sizes across; the switch's share of the fight at the first efficiency, the times
// (weapon already out -> switched in and back, to ready again) and the share at the other efficiencies
function switchCostSection(sc) {
  const pct = x => `${Math.round(x * 100)}%`;
  const effs = sc.efficiencies.map(pct);
  const body = sc.rows.map(row => `<tr><th scope="row">${esc(row.monster)}</th>${row.cells.map(c => {
    if (!c) return '<td class="r na">–</td>';
    const [e0, ...rest] = c.byEfficiency;
    return `<td class="r${e0.share < 0.2 ? ' best' : ''}"><b>${pct(e0.share)}</b>` +
      `<span class="ready">${e0.readySeconds.toFixed(2)} → ${e0.switchedReadySeconds.toFixed(2)} s</span>` +
      `<small>${rest.map(e => `${pct(e.penalty)}: ${pct(e.share)}`).join(' · ')}</small></td>`;
  }).join('')}</tr>`).join('');
  return `<section><h2>${esc(sc.title)}</h2><p class="note">${esc(sc.note)}</p>
<p class="note">Big number: the switch's share ${sc.efficiencies[0] ? `at ${effs[0]} efficiency` : 'at full efficiency'} (shaded under 20%). Below: ready again with the ${esc(WEAPONS[sc.weapon]?.name ?? sc.weapon)} already out → switching to it and back${effs.length > 1 ? `, then the share at ${effs.slice(1).join(', ')}` : ''}.</p>
<div class="scroll"><table><thead><tr><th>monster</th>${sc.counts.map(n => `<th>${n}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div></section>`;
}

function sectionsFor(results) {
  return results.map(sc => {
    if (sc.kind === 'switch-cost') return switchCostSection(sc);
    const labels = sc.rows[0].results.map(r => r.label);
    const pens = sc.rows[0].results.map(r => penText(r.penalty));
    const first = sc.rows[0];
    const grouped = first.monster === null;
    const manyMonsters = !grouped && sc.rows.some(x => x.monster !== first.monster);
    const oneWeapon = first.results.every(r => r.weapon === first.results[0].weapon);
    const body = sc.rows.map(row => {
      const manyCounts = manyMonsters && sc.rows.some(x => x.count !== first.count);
      const label = grouped ? esc(row.label) : manyCounts ? `${row.count} × ${esc(row.monster)}` : manyMonsters ? esc(row.monster) : `${row.count}`;
      if (oneWeapon) return `<tr><th scope="row">${label}</th>${row.results.map(r => effCell(r, row.results[0])).join('')}</tr>`;
      const order = [...row.results].sort((a, b) => a.seconds - b.seconds);
      const readyOrder = [...row.results].sort((a, b) => a.readySeconds - b.readySeconds);
      const best = order[0].seconds;
      return `<tr><th scope="row">${label}</th>${row.results.map(r => cell(r, order.indexOf(r) + 1, best, readyOrder.indexOf(r) + 1)).join('')}</tr>`;
    }).join('');
    const head = grouped ? 'group' : manyMonsters ? 'monster' : `${esc(first.monster)}s (${first.health})`;
    return `<section><h2>${esc(sc.title)}</h2><p class="note">${esc(sc.note)}</p>
<div class="scroll"><table><thead><tr><th>${head}</th>${labels.map(l => `<th>${esc(l)}</th>`).join('')}</tr>
<tr class="pen"><th>penalty</th>${pens.map(p => `<th>${p}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div></section>`;
  }).join('\n');
}

export function renderHtml(set, byModel, { trials }) {
  const models = Object.keys(MODELS).filter(m => byModel[m]);
  const used = new Set(Object.values(byModel)[0].flatMap(sc => (sc.kind === 'switch-cost' ? [sc.weapon] : sc.rows[0].results.map(r => r.weapon))));
  const weaponRows = Object.entries(WEAPONS).filter(([id]) => used.has(id)).map(([id, w]) => {
    const avgs = models.map(m => AVG[m][id]);
    return `<tr><td>${esc(w.name)}</td><td>${w.cycle}</td><td>${w.firstHit}</td><td>${w.pellets}</td>` +
      `<td>${avgs.map(a => Math.round(a)).join(' / ')}</td><td>${avgs.map(a => Math.round(a * TICRATE / w.cycle)).join(' / ')}</td>` +
      `<td>${w.ammo || '–'}</td></tr>`;
  }).join('');
  const switcher = `<div class="switch" role="group" aria-label="RNG model">${models.map((m, i) =>
    `<button type="button" id="model-${m}" data-model="${m}" aria-pressed="${i === 0}">${esc(MODELS[m])}</button>`).join('')}</div>`;
  const sections = models.map((m, i) => `<div class="model" data-model="${m}"${i ? ' hidden' : ''}>${sectionsFor(byModel[m])}</div>`).join('\n');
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
td.r .ready { display:block; font:400 .78rem var(--mono); color:var(--fg); white-space:nowrap; } td.r .ready i, td.r > i { font-style:normal; color:var(--muted); font-size:.72rem; margin-left:4px; } td.r .ready.top { font-weight:600; text-decoration:underline; text-decoration-color:var(--best-fg); }
td.best { background:var(--best); } td.na { color:var(--muted); text-align:center; } td.best b { color:var(--best-fg); }
.rank { display:inline-block; margin-left:6px; min-width:1.4em; font:500 .7rem var(--mono); color:var(--muted); border:1px solid var(--line); border-radius:999px; text-align:center; }
.facts td, .facts th { font-size:.85rem; }
.switch { display:flex; flex-wrap:wrap; gap:8px; margin-top:24px; position:sticky; top:env(safe-area-inset-top, 0px); background:var(--bg); padding-block:8px; z-index:1; }
.switch button { font:500 .85rem var(--body); color:var(--fg); background:var(--surface); border:1px solid var(--line); border-radius:999px; padding:6px 14px; cursor:pointer; }
.switch button[aria-pressed="true"] { border-color:var(--best-fg); color:var(--best-fg); background:var(--best); }
.switch button:focus-visible { outline:2px solid var(--best-fg); outline-offset:2px; }
</style>
<div class="wrap">
<h1>${esc(set.title)}</h1>
<p>Time to clear each group, in seconds, from the first trigger pull to the hit that kills the last monster. Each cell is the mean of
${trials.toLocaleString('en')} simulated fights. "Ready" is when you can attack again (or have switched back): the last attack's frames
play out (punch 22 tics, SSG 62, shotgun 44, chaingun 8 for its pair). In tables comparing weapons the small number is the rank in that row
(underlined on "ready" when first); in tables comparing one weapon's efficiency (or the arch-vile's punches per window), "+" / "−" is the change against the first column. Below: the
10th–90th percentile range, how often the ideal attack count was enough ("clean": one-shots, or every multi-kill landing), and attacks
used.</p>
<h2>How it is simulated</h2>
<ul>
<li>Two RNG models, switched below: vanilla (complevel 0-6) draws from Doom's random table; Boom (7 and up) rolls an independent uniform byte every time. <code>m_random.c</code> picks between them by <code>demo_compatibility</code> (complevel &lt; 7).</li>
<li>Damage and timing come from the engine source: <code>A_Punch</code>, <code>P_GunShot</code>, <code>A_FireShotgun</code>, <code>A_FireShotgun2</code> in p_pspr.c and the weapon frames in info.c. Random rolls are drawn from Doom's own random table (m_random.c), which makes a bullet or pellet average 10.35 and a berserk punch 108. As in vanilla (complevel 2, your runs), one blast's pellets read the table in order, every 8th entry for the shotgun and every 10th for the SSG; this reproduces Billa's Kill Chances Datadump exactly (see the kill chances reference).</li>
<li>Every attack hits. Overkill is wasted. A multi-kill blast (ssg xN, shotgun xN) spreads its pellets at random over the next N monsters; anything left alive takes later attacks, so a failed multi-kill costs time.</li>
<li>A penalty stretches the attack time (20% = each attack takes 1.2× as long) for aiming, lining up and dodging. Moving between monsters, switching weapons and the monsters' own movement are not counted.</li>
</ul>
<div class="scroll"><table class="facts"><thead><tr><th>weapon</th><th>tics / attack</th><th>first hit</th><th>pellets</th><th>avg dmg / attack (vanilla / boom)</th><th>dps, all hit (vanilla / boom)</th><th>ammo</th></tr></thead>
<tbody>${weaponRows}</tbody></table></div>
${switcher}
${sections}
</div>
<script>
document.querySelectorAll('.switch button').forEach(b => b.addEventListener('click', () => {
  document.querySelectorAll('.switch button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
  document.querySelectorAll('.model').forEach(d => { d.hidden = d.dataset.model !== b.dataset.model; });
}));
</script>
`;
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('sim/run.mjs')) {
  const { values: o, positionals } = parseArgs({ allowPositionals: true, options: { trials: { type: 'string', default: '10000' }, out: { type: 'string', default: 'output/sim' } } });
  const name = positionals[0] ?? 'weapons';
  let set;
  try { set = loadSet(name); } catch (e) { console.error(e.message); process.exit(1); }
  const trials = Number(o.trials);
  const byModel = Object.fromEntries(Object.keys(MODELS).map(m => [m, set.scenarios.map(s => runScenario(s, { trials, model: m }))]));
  mkdirSync(o.out, { recursive: true });
  writeFileSync(join(o.out, `${name}.json`), JSON.stringify(byModel, null, 1));
  writeFileSync(join(o.out, `${name}.html`), renderHtml(set, byModel, { trials }));
  console.log(`wrote ${join(o.out, `${name}.json`)} and ${name}.html`);
}
