// Run queries (BL6): answer questions about a map's finished runs from their stored traces.
//   node scripts/query.mjs <map path> <command> [args] [--cat <code>] [--json | --csv]
// <map path>: the map's folder under data/ (same as the demo folder), e.g. strg/strg04. --cat: a category code (m, o,
// os, ...); default UV Speed (every finished run). Runs are named by file stem; a unique part of it (189) or 'pb' works.
// Commands:
//   runs                          finished runs of the category, fastest first
//   milestones <run>              keys, secrets, trigger lines (by tag), exit
//   compare <a> [<b>=pb]          segments between shared milestones: same section or route difference, running total
//   sections [--all]              per-section PB / best / median over runs, sum of best (--all: off-PB-route sections too)
//   routes                        route variants where runs differ, whole-run routes
//   bursts [--n 5]                fastest n kills per section by a non-PB run vs the PB
//   pickups <run> [<b>=pb] [--all] items one takes and the other skips (placed items only unless --all)
//   sectors <a> [<b>=pb] [--from M] [--to M]  first sector entries after milestone M (default start), relative times
// Times in text output are seconds; --json / --csv print the raw rows (tics).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { getConfig } from './lib/config.mjs';
import { countsFor, runFolderName } from './lib/category.mjs';
import { parseCsv, toCsv, formatTics } from './lib/demo.mjs';
import {
  timeline, milestones, compareRuns, sectionTable, routeGroups, killBursts, pickupDiff, sectorDeltas,
} from './lib/timeline.mjs';

const USAGE = 'usage: node scripts/query.mjs <map path> <command> [args] [--cat <code>] [--json | --csv]\n' +
  '  commands: runs | milestones <run> | compare <a> [b] | sections [--all] | routes | bursts [--n N]\n' +
  '            | pickups <run> [b] [--all] | sectors <a> [b] [--from M] [--to M]   (b defaults to the PB)';

const fail = msg => { console.error(msg); process.exit(1); };
const usage = msg => fail(`${msg ? msg + '\n' : ''}${USAGE}`);
const sec = t => (t == null ? '-' : (t / 35).toFixed(2));
const stem = file => file.replace(/\.lmp$/i, '');

function table(rows, cols) {
  const w = cols.map(c => Math.max(c.length, ...rows.map(r => String(r[c] ?? '').length)));
  const line = r => cols.map((c, i) => String(r[c] ?? '').padEnd(w[i])).join('  ').trimEnd();
  return [line(Object.fromEntries(cols.map(c => [c, c]))), ...rows.map(line)].join('\n');
}

function load(mapPath, code) {
  const { dataDir } = getConfig();
  const parts = mapPath.split(/[\\/]+/).filter(Boolean);
  const dir = join(dataDir, ...parts);
  if (!existsSync(join(dir, 'index.csv'))) fail(`no map data for ${mapPath} (no ${join(dir, 'index.csv')})`);
  const index = parseCsv(readFileSync(join(dir, 'index.csv'), 'utf8'));
  const lines = existsSync(join(dir, 'map', 'lines.json')) ? JSON.parse(readFileSync(join(dir, 'map', 'lines.json'), 'utf8')) : [];
  const thingsRaw = existsSync(join(dir, 'map', 'things.json')) ? JSON.parse(readFileSync(join(dir, 'map', 'things.json'), 'utf8')) : [];
  const things = Array.isArray(thingsRaw) ? thingsRaw : thingsRaw.things ?? [];
  const view = parts.at(-1) + code;
  const pbPath = join(dir, view, 'analysis', 'pb.json');
  const pbFile = existsSync(pbPath) ? JSON.parse(readFileSync(pbPath, 'utf8')).file : null;
  const runs = index
    .filter(r => r.time !== '' && countsFor(r, code))
    .map(r => {
      const tp = join(dir, 'runs', runFolderName(r.time, r.file), 'trace.csv');
      if (!existsSync(tp)) return null;
      const tl = timeline(readFileSync(tp, 'utf8'));
      return { name: stem(r.file).toLowerCase(), file: r.file, time: r.time, timeTics: Number(r.timeTics), tl,
        milestones: milestones(tl, lines), events: tl.events, pb: !!pbFile && r.file.toLowerCase() === pbFile.toLowerCase() };
    })
    .filter(Boolean)
    .sort((a, b) => a.timeTics - b.timeTics || a.name.localeCompare(b.name));
  return { runs, things, pbRun: runs.find(r => r.pb) ?? null };
}

function pick(runs, pbRun, name) {
  if (name === undefined || name === 'pb') {
    if (!pbRun) fail('no PB for this category');
    return pbRun;
  }
  const q = String(name).toLowerCase();
  const exact = runs.find(r => r.name === q);
  if (exact) return exact;
  const hits = runs.filter(r => r.name.includes(q));
  if (!hits.length) fail(`no run matching ${name}`);
  if (hits.length > 1) fail(`ambiguous run ${name}: ${hits.map(r => r.name).join(', ')}`);
  return hits[0];
}

function main() {
  let parsed;
  try {
    parsed = parseArgs({ allowPositionals: true, options: {
      cat: { type: 'string', default: '' }, json: { type: 'boolean' }, csv: { type: 'boolean' }, all: { type: 'boolean' },
      n: { type: 'string', default: '5' }, from: { type: 'string', default: 'start' }, to: { type: 'string' },
    } });
  } catch (e) { usage(e.message); }
  const { values: o, positionals: [mapPath, command, ...args] } = parsed;
  if (!mapPath || !command) usage('');
  const COMMANDS = ['runs', 'milestones', 'compare', 'sections', 'routes', 'bursts', 'pickups', 'sectors'];
  if (!COMMANDS.includes(command)) usage(`unknown command: ${command}`);
  const { runs, things, pbRun } = load(mapPath, o.cat);
  if (!runs.length) fail(`no finished runs for category '${o.cat}' in ${mapPath}`);

  const out = (data, rows, cols, text) => {
    if (o.json) console.log(JSON.stringify(data, null, 2));
    else if (o.csv) process.stdout.write(toCsv(rows, cols));
    else console.log(text ?? table(rows, cols));
  };
  switch (command) {
    case 'runs': {
      const data = runs.map(r => ({ name: r.name, time: r.time, timeTics: r.timeTics, milestones: r.milestones.length, pb: r.pb }));
      out(data, data, ['name', 'time', 'timeTics', 'milestones', 'pb']);
      break;
    }
    case 'milestones': {
      const r = pick(runs, pbRun, args[0]);
      const rows = r.milestones.map(m => ({ ...m, time: formatTics(m.tic) }));
      out(r.milestones, rows, ['tic', 'time', 'id', 'label']);
      break;
    }
    case 'compare': {
      const a = pick(runs, pbRun, args[0]), b = pick(runs, pbRun, args[1]);
      const c = compareRuns(a, b);
      const rows = c.segments.map(s => ({ kind: s.kind, from: s.from, to: s.to, [a.name]: sec(s.a.tics), [b.name]: sec(s.b.tics),
        delta: sec(s.delta), cumulative: sec(s.cumulative), route: s.kind === 'route' ? `${s.a.ids.join(' ')} | ${s.b.ids.join(' ')}` : '' }));
      const cols = ['kind', 'from', 'to', a.name, b.name, 'delta', 'cumulative', 'route'];
      out(c, rows, cols, `${a.name} vs ${b.name} (delta = ${b.name} - ${a.name})\n${table(rows, cols)}\n` +
        `total ${sec(c.total.a)} vs ${sec(c.total.b)}  delta ${sec(c.total.delta)}`);
      break;
    }
    case 'sections': {
      if (!pbRun) fail('no PB for this category');
      const t = sectionTable(runs, pbRun.name);
      const list = o.all ? t.sections : t.sections.filter(s => s.onPbRoute);
      const rows = list.map(s => ({ ...s, pbS: sec(s.pb), bestS: sec(s.best), medianS: sec(s.median), lossS: sec(s.pbLoss) }));
      const cols = ['from', 'to', 'runs', 'pbS', 'bestS', 'bestRun', 'medianS', 'lossS'];
      out(t, rows, cols, `${table(rows, cols)}\nPB ${sec(t.pbRoute.pb)}  sum of best ${sec(t.pbRoute.sumOfBest)}  ` +
        `loss ${sec(t.pbRoute.loss)}`);
      break;
    }
    case 'routes': {
      if (!pbRun) fail('no PB for this category');
      const g = routeGroups(runs, pbRun.name);
      const rows = g.blocks.flatMap(b => b.variants.map(v => ({ block: `${b.from} -> ${b.to}`, pb: v.pb ? '*' : '',
        best: sec(v.best), median: sec(v.median), runs: v.runs.length, via: v.ids.join(' ') })));
      const cols = ['block', 'pb', 'best', 'median', 'runs', 'via'];
      out(g, rows, cols, `${table(rows, cols)}\n${g.routes.length} whole-run routes`);
      break;
    }
    case 'bursts': {
      if (!pbRun) fail('no PB for this category');
      const n = Number(o.n);
      if (!Number.isInteger(n) || n < 2) usage(`--n must be a whole number >= 2 (got ${o.n})`);
      const b = killBursts(runs, pbRun.name, n);
      const rows = b.map(x => ({ section: `${x.from} -> ${x.to}`, run: x.best.run, start: formatTics(x.best.start),
        best: sec(x.best.tics), pb: sec(x.pb?.tics), gain: sec(x.gain), things: [...new Set(x.best.things)].join('/') }));
      out(b, rows, ['section', 'run', 'start', 'best', 'pb', 'gain', 'things']);
      break;
    }
    case 'pickups': {
      const a = pick(runs, pbRun, args[0]), b = pick(runs, pbRun, args[1]);
      const placed = new Set(things.map(t => `${t.x},${t.y}`));
      const d = pickupDiff(a, b);
      const mark = list => list.map(i => ({ ...i, placed: placed.has(`${i.tx},${i.ty}`) })).filter(i => o.all || i.placed);
      const data = { onlyRun: mark(d.onlyRun), onlyPb: mark(d.onlyPb) };
      const rows = [...data.onlyRun.map(i => ({ who: a.name, ...i })), ...data.onlyPb.map(i => ({ who: b.name, ...i }))]
        .map(i => ({ ...i, at: formatTics(i.tic), section: `${i.from} -> ${i.to}`, runS: sec(i.runTics), pbS: sec(i.pbTics) }));
      out(data, rows, ['who', 'thing', 'tx', 'ty', 'at', 'section', 'runS', 'pbS']);
      break;
    }
    case 'sectors': {
      const a = pick(runs, pbRun, args[0]), b = pick(runs, pbRun, args[1]);
      let rows;
      try { rows = sectorDeltas(a, b, o.from, o.to); } catch (e) { fail(e.message); }
      const txt = rows.map(r => ({ sector: r.sector, [a.name]: sec(r.a), [b.name]: sec(r.b), delta: sec(r.delta) }));
      out(rows, rows, ['sector', 'a', 'b', 'delta'], `delta = ${b.name} - ${a.name}, seconds after ${o.from}\n` +
        table(txt, ['sector', a.name, b.name, 'delta']));
      break;
    }
  }
}

main();
